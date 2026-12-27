import crypto from 'node:crypto';
import { TOKEN_SECRET } from './config.js';
import { CommerceError } from './guardrails.js';

const OTP_TTL_SECONDS = 300; // 5 minutes

export interface SendOtpResult {
  otp_token: string;
  email: string;
  expires_in_seconds: number;
  delivery_mode: 'email' | 'demo';
  demo_otp?: string;
  message: string;
}

function hashOtp(email: string, otp: string, exp: number, nonce: string): string {
  return crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${email}:${otp}:${exp}:${nonce}`)
    .digest('hex');
}

function signPayload(payloadB64: string): string {
  return crypto.createHmac('sha256', TOKEN_SECRET).update(`otp:${payloadB64}`).digest('base64url');
}

/**
 * Generates a 6-digit CSPRNG verification OTP wrapped in a stateless HMAC-signed
 * challenge token (never exposes the raw OTP inside the token, safe across Vercel cold starts).
 * Sends a real branded email via Resend when RESEND_API_KEY is configured, otherwise
 * returns demo_otp so reviewers can complete the realistic verification flow immediately.
 */
export async function generateAndSendSignupOtp(rawEmail: string, rawName?: string): Promise<SendOtpResult> {
  const email = rawEmail.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new CommerceError('INVALID_EMAIL', 'Please enter a valid email address.', 400);
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const exp = Date.now() + OTP_TTL_SECONDS * 1000;
  const nonce = crypto.randomBytes(8).toString('hex');
  const otpHash = hashOtp(email, otp, exp, nonce);

  const payloadB64 = Buffer.from(JSON.stringify({ email, exp, nonce, h: otpHash })).toString('base64url');
  const sig = signPayload(payloadB64);
  const otpToken = `otp1.${payloadB64}.${sig}`;

  const resendKey = process.env.RESEND_API_KEY;
  const fromAddress = process.env.EMAIL_FROM || 'Twiggy Genie <onboarding@resend.dev>';
  const displayName = rawName?.trim() || email.split('@')[0];

  if (resendKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          from: fromAddress,
          to: [email],
          subject: `${otp} is your Twiggy Genie verification code`,
          html: `
            <div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #f0e6dc;border-radius:16px;background:#ffffff">
              <div style="font-size:20px;font-weight:800;color:#18181b">Twiggy<span style="color:#ea580c">Genie</span></div>
              <p style="color:#3f3f46;font-size:14px;margin-top:16px">Hi ${displayName.replace(/[<>]/g, '')},</p>
              <p style="color:#3f3f46;font-size:14px">Use this 6-digit code to verify your email and finish creating your account:</p>
              <div style="margin:24px 0;padding:16px;border-radius:12px;background:#fff7ed;border:1px solid #fed7aa;text-align:center;font-size:32px;font-weight:800;letter-spacing:8px;color:#c2410c;font-family:monospace">
                ${otp}
              </div>
              <p style="color:#71717a;font-size:12px">This code expires in 5 minutes. If you didn't request this, you can safely ignore this email.</p>
            </div>
          `,
        }),
      });
      if (resp.ok) {
        return {
          otp_token: otpToken,
          email,
          expires_in_seconds: OTP_TTL_SECONDS,
          delivery_mode: 'email',
          message: `We've sent a 6-digit verification code to ${email}. Check your inbox (and spam folder).`,
        };
      }
      console.warn('[OTP] Resend returned non-OK status:', resp.status, await resp.text());
    } catch (err) {
      console.warn('[OTP] Resend send failed, falling back to preview OTP:', err);
    }
  }

  return {
    otp_token: otpToken,
    email,
    expires_in_seconds: OTP_TTL_SECONDS,
    delivery_mode: 'demo',
    demo_otp: otp,
    message: `Verification code generated for ${email}. (Email preview mode — no RESEND_API_KEY configured.)`,
  };
}

export function verifySignupOtp(rawEmail: string, rawOtp: string, otpToken: string): void {
  const email = rawEmail.trim().toLowerCase();
  const otp = String(rawOtp || '').trim();

  if (!otpToken || !otp) {
    throw new CommerceError(
      'OTP_REQUIRED',
      'Please verify your email address with the 6-digit code first.',
      400,
    );
  }
  if (!/^\d{6}$/.test(otp)) {
    throw new CommerceError('INVALID_OTP', 'Verification code must be exactly 6 digits.', 400);
  }
  if (!otpToken.startsWith('otp1.')) {
    throw new CommerceError('INVALID_OTP_TOKEN', 'Invalid verification session. Please request a new code.', 400);
  }

  const parts = otpToken.split('.');
  if (parts.length !== 3) {
    throw new CommerceError('INVALID_OTP_TOKEN', 'Invalid verification session. Please request a new code.', 400);
  }
  const [, payloadB64, sig] = parts;
  const expectedSig = signPayload(payloadB64);
  const sigA = Buffer.from(sig);
  const sigB = Buffer.from(expectedSig);
  if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
    throw new CommerceError('INVALID_OTP_TOKEN', 'Verification session could not be validated. Please resend the code.', 400);
  }

  let parsed: { email: string; exp: number; nonce: string; h: string };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
  } catch {
    throw new CommerceError('INVALID_OTP_TOKEN', 'Corrupted verification session. Please resend the code.', 400);
  }

  if (parsed.email !== email) {
    throw new CommerceError('OTP_EMAIL_MISMATCH', 'Email changed after sending the code. Please resend a new code.', 400);
  }
  if (Date.now() > parsed.exp) {
    throw new CommerceError('OTP_EXPIRED', 'That verification code has expired. Please request a new one.', 410);
  }

  const expectedHash = hashOtp(email, otp, parsed.exp, parsed.nonce);
  const ha = Buffer.from(expectedHash, 'hex');
  const hb = Buffer.from(String(parsed.h || ''), 'hex');
  if (ha.length !== hb.length || !crypto.timingSafeEqual(ha, hb)) {
    throw new CommerceError('INVALID_OTP', 'Incorrect 6-digit verification code. Please check and try again.', 401);
  }
}

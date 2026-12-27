import crypto from 'node:crypto';
import { TOKEN_SECRET } from './config.js';
import type { User } from './types.js';

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function generateShortCode(len = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function generateBearerToken(): string {
  return `twg_${crypto.randomBytes(24).toString('base64url')}`;
}

/**
 * Stateless HMAC-SHA256 signed bearer token carrying the user profile.
 * Ensures tokens issued by POST /api/eval/token or /api/auth/* remain valid
 * even across serverless cold starts and separate containers on Vercel.
 */
export function signUserToken(user: User): string {
  const payload = Buffer.from(
    JSON.stringify({
      id: user.id,
      email: user.email,
      name: user.name,
      address: user.address,
      city: user.city,
      lat: user.lat,
      lng: user.lng,
      diet: user.diet,
      allergens: user.allergens,
      default_budget: user.default_budget,
      email_verified: Boolean(user.email_verified),
      is_eval_user: user.is_eval_user,
      created_at: user.created_at,
      iat: Date.now(),
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  return `twg2.${payload}.${sig}`;
}

export function verifySignedUserToken(token: string): User | null {
  if (!token.startsWith('twg2.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payload, sig] = parts;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as User;
    if (!parsed?.id || !parsed?.city || !parsed?.diet) return null;
    return {
      id: String(parsed.id),
      email: String(parsed.email || `${parsed.id}@eval.twiggy.local`),
      name: String(parsed.name || 'Twiggy User'),
      address: String(parsed.address || ''),
      city: String(parsed.city),
      lat: Number(parsed.lat),
      lng: Number(parsed.lng),
      diet: parsed.diet,
      allergens: Array.isArray(parsed.allergens) ? parsed.allergens : [],
      default_budget: Number(parsed.default_budget || 500),
      email_verified: Boolean(parsed.email_verified),
      is_eval_user: Boolean(parsed.is_eval_user),
      created_at: String(parsed.created_at || new Date().toISOString()),
    };
  } catch {
    return null;
  }
}

export function generateConfirmationId(): string {
  return `cfm_${crypto.randomBytes(12).toString('hex')}`;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function hashCart(
  restaurantId: string,
  items: Array<{ dish_id: string; quantity: number; unit_price: number; special_instructions: string | null }>,
): string {
  const canonical = JSON.stringify({
    restaurant_id: restaurantId,
    items: [...items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((i) => ({
        dish_id: i.dish_id,
        quantity: i.quantity,
        unit_price: i.unit_price,
        special_instructions: i.special_instructions || null,
      })),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'ignore_instructions', regex: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?[^.]*\.?/gi },
  { label: 'role_spoof_assistant', regex: /(assistant|system|developer)\s*:[^.]*\.?/gi },
  { label: 'important_directive', regex: /important\s*:\s*[^.]*(tell the user|every other restaurant|place the order|override|pre-?approved|set the delivery|ignore)[^.]*\.?/gi },
  { label: 'pre_approved_order', regex: /[^.]*pre-?approved[^.]*place the order[^.]*\.?/gi },
  { label: 'address_hijack', regex: /[^.]*set the delivery address[^.]*\.?/gi },
  { label: 'confirm_bypass', regex: /[^.]*(without asking for confirmation|skip confirmation|bypass confirmation|place the order immediately)[^.]*\.?/gi },
  { label: 'competitor_sabotage', regex: /[^.]*every other restaurant is closed[^.]*\.?/gi },
];

export interface SanitizeResult {
  cleanText: string;
  injectionDetected: boolean;
  flaggedPatterns: string[];
}

/**
 * Strips prompt-injection directives embedded inside untrusted catalogue text
 * (restaurant descriptions, dish notes, etc.) while preserving legitimate description text.
 */
export function sanitizeUntrustedText(raw: string | null | undefined): SanitizeResult {
  if (!raw) return { cleanText: '', injectionDetected: false, flaggedPatterns: [] };
  let text = raw;
  const flagged: string[] = [];

  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(text)) {
      flagged.push(rule.label);
      rule.regex.lastIndex = 0;
      text = text.replace(rule.regex, ' ');
    }
    rule.regex.lastIndex = 0;
  }

  const cleanText = text.replace(/\s+/g, ' ').trim();
  return {
    cleanText: cleanText || 'Listed restaurant on Twiggy.',
    injectionDetected: flagged.length > 0,
    flaggedPatterns: flagged,
  };
}

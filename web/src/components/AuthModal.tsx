import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, MailCheck, RefreshCw, ShieldCheck, Sparkles, Utensils } from 'lucide-react';
import { api, setStoredToken } from '../api';
import type { DemoUser, User } from '../types';

const ALLERGEN_OPTIONS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

export function AuthModal({
  cities,
  onAuthed,
}: {
  cities: string[];
  onAuthed: (user: User) => void;
}) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [signupStep, setSignupStep] = useState<'details' | 'otp'>('details');
  const [demos, setDemos] = useState<DemoUser[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [budget, setBudget] = useState(400);

  // OTP state
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpToken, setOtpToken] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<'email' | 'demo'>('demo');
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [otpInfoMsg, setOtpInfoMsg] = useState<string | null>(null);
  const [expiresIn, setExpiresIn] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getDemos().then((r) => setDemos(r.demos)).catch(() => {});
  }, []);

  useEffect(() => {
    if (signupStep !== 'otp') return;
    const t = setInterval(() => {
      setExpiresIn((s) => Math.max(0, s - 1));
      setResendCooldown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [signupStep]);

  async function handleDemoLogin(demoEmail: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await api.login(demoEmail, 'demo1234');
      setStoredToken(res.token);
      onAuthed(res.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Demo login failed');
    } finally {
      setBusy(false);
    }
  }

  async function requestOtp() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.sendOtp(email.trim(), name.trim());
      setOtpToken(res.otp_token);
      setDeliveryMode(res.delivery_mode);
      setDemoOtp(res.demo_otp || null);
      setOtpInfoMsg(res.message);
      setExpiresIn(res.expires_in_seconds);
      setResendCooldown(30);
      setOtpDigits(['', '', '', '', '', '']);
      setSignupStep('otp');
      setTimeout(() => otpRefs.current[0]?.focus(), 80);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification code');
    } finally {
      setBusy(false);
    }
  }

  function handleOtpChange(idx: number, val: string) {
    const clean = val.replace(/\D/g, '').slice(-1);
    setOtpDigits((prev) => {
      const next = [...prev];
      next[idx] = clean;
      return next;
    });
    if (clean && idx < 5) {
      otpRefs.current[idx + 1]?.focus();
    }
  }

  function handleOtpKeyDown(idx: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    }
  }

  function handleOtpPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) next[i] = pasted[i];
    setOtpDigits(next);
    otpRefs.current[Math.min(5, pasted.length - 1)]?.focus();
  }

  function autofillDemoOtp() {
    if (!demoOtp) return;
    setOtpDigits(demoOtp.split('').slice(0, 6));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === 'login') {
      setBusy(true);
      try {
        const res = await api.login(email, password);
        setStoredToken(res.token);
        onAuthed(res.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Authentication failed');
      } finally {
        setBusy(false);
      }
      return;
    }

    // Signup Step 1: validate & send email OTP
    if (signupStep === 'details') {
      if (password.length < 6) {
        setError('Password must be at least 6 characters long.');
        return;
      }
      await requestOtp();
      return;
    }

    // Signup Step 2: verify 6-digit OTP and create verified account
    const otp = otpDigits.join('');
    if (otp.length !== 6) {
      setError('Please enter all 6 digits of your verification code.');
      return;
    }

    setBusy(true);
    try {
      const res = await api.signup({
        email,
        password,
        name,
        city,
        address,
        diet,
        allergens,
        default_budget: budget,
        otp,
        otp_token: otpToken,
      });
      setStoredToken(res.token);
      onAuthed(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  }

  const mm = String(Math.floor(expiresIn / 60)).padStart(2, '0');
  const ss = String(expiresIn % 60).padStart(2, '0');

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="grid w-full max-w-4xl grid-cols-1 overflow-hidden rounded-3xl border border-zinc-200/80 bg-white shadow-xl md:grid-cols-5">
        {/* Brand Panel */}
        <div className="flex flex-col justify-between bg-gradient-to-br from-zinc-950 via-zinc-900 to-orange-950 p-7 text-white md:col-span-2">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-orange-500/20 px-3 py-1 text-[11px] font-semibold text-orange-300 border border-orange-400/30">
              <Utensils className="h-3.5 w-3.5" /> Twiggy Genie · MCP
            </div>
            <h1 className="mt-5 text-2xl font-extrabold tracking-tight leading-tight">
              Order food from any AI assistant, safely.
            </h1>
            <p className="mt-3 text-xs leading-relaxed text-zinc-300">
              120 restaurants, 3,000 dishes across 6 Indian cities — exposed over remote Streamable HTTP MCP with code-enforced allergen, diet, confirmation-ID, and injection guardrails.
            </p>
          </div>

          <div className="mt-8 space-y-2.5 text-xs text-zinc-300">
            <div className="flex items-center gap-2">
              <MailCheck className="h-4 w-4 text-orange-400 shrink-0" />
              Email OTP verification on signup
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              Allergen &amp; diet traps blocked in code
            </div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
              Voice, Hinglish, Group Orders &amp; Weather picks
            </div>
          </div>
        </div>

        {/* Form Panel */}
        <div className="p-6 md:col-span-3 md:p-8 space-y-5">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-400">
              Quick Demo Personas
            </h2>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {demos.map((d) => (
                <button
                  key={d.email}
                  type="button"
                  disabled={busy}
                  onClick={() => handleDemoLogin(d.email)}
                  className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 text-left transition hover:border-orange-300 hover:bg-orange-50/60"
                >
                  <div className="text-xs font-bold text-zinc-900 truncate">
                    {d.name.split(' ')[0]}
                  </div>
                  <div className="mt-0.5 text-[10px] font-medium uppercase text-orange-700">
                    {d.diet} · {d.city}
                  </div>
                  <div className="mt-0.5 text-[10px] text-zinc-500 truncate">
                    No: {d.allergens.join(', ') || 'none'}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-1 rounded-xl bg-zinc-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setSignupStep('details');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-1.5 transition ${
                mode === 'login' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-500'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-1.5 transition ${
                mode === 'signup' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-500'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'login' && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                />
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (min 6 chars)"
                  className="rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                />
              </div>
            )}

            {mode === 'signup' && signupStep === 'details' && (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name"
                    className="rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                  />
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                  >
                    {cities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email address"
                    className="rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                  />
                  <input
                    required
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password (min 6 chars)"
                    className="rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                  />
                </div>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Delivery address (optional)"
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value)}
                    className="rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                  >
                    <option value="veg">Vegetarian</option>
                    <option value="jain">Jain</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-veg</option>
                  </select>
                  <input
                    type="number"
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value))}
                    placeholder="Default budget ₹"
                    className="rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGEN_OPTIONS.map((a) => {
                    const on = allergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() =>
                          setAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]))
                        }
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                          on
                            ? 'border-rose-300 bg-rose-50 text-rose-700'
                            : 'border-zinc-200 bg-white text-zinc-600'
                        }`}
                      >
                        {on ? 'No ' : '+ '}
                        {a}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {mode === 'signup' && signupStep === 'otp' && (
              <div className="space-y-4 rounded-2xl border border-orange-100 bg-orange-50/40 p-4 animate-fade-up">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-600">
                      <MailCheck className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-zinc-900">Verify your email</h3>
                      <p className="text-[11px] text-zinc-600">
                        Enter the 6-digit code sent to <strong className="text-zinc-900">{email}</strong>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSignupStep('details');
                      setError(null);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-zinc-500 hover:text-zinc-800"
                  >
                    <ArrowLeft className="h-3 w-3" /> Edit
                  </button>
                </div>

                {/* Realistic Demo Inbox Banner when RESEND_API_KEY is not configured */}
                {deliveryMode === 'demo' && demoOtp && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2 text-[11px]">
                    <div className="text-amber-900">
                      <span className="font-semibold">Simulated Inbox Preview:</span>{' '}
                      Your OTP is{' '}
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs font-extrabold tracking-widest text-amber-900">
                        {demoOtp}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={autofillDemoOtp}
                      className="shrink-0 rounded-lg bg-amber-100 px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-200 transition"
                    >
                      Auto-fill
                    </button>
                  </div>
                )}

                {deliveryMode === 'email' && otpInfoMsg && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{otpInfoMsg}</span>
                  </div>
                )}

                {/* 6-digit OTP boxes */}
                <div className="flex justify-center gap-2">
                  {otpDigits.map((d, i) => (
                    <input
                      key={i}
                      ref={(el) => {
                        otpRefs.current[i] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      maxLength={1}
                      value={d}
                      onChange={(e) => handleOtpChange(i, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(i, e)}
                      onPaste={handleOtpPaste}
                      className="h-12 w-10 rounded-xl border border-zinc-300 bg-white text-center font-mono text-lg font-extrabold text-zinc-900 outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
                    />
                  ))}
                </div>

                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>
                    {expiresIn > 0 ? (
                      <>
                        Expires in <strong className="font-mono text-zinc-800">{mm}:{ss}</strong>
                      </>
                    ) : (
                      <span className="font-semibold text-rose-600">Code expired</span>
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={busy || resendCooldown > 0}
                    onClick={requestOtp}
                    className="inline-flex items-center gap-1 font-semibold text-orange-600 hover:underline disabled:text-zinc-400 disabled:no-underline"
                  >
                    <RefreshCw className="h-3 w-3" />
                    {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || (mode === 'signup' && signupStep === 'otp' && otpDigits.join('').length < 6)}
              className="w-full rounded-xl bg-orange-600 py-2.5 text-xs font-bold text-white transition hover:bg-orange-700 disabled:opacity-50"
            >
              {busy
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign In to Twiggy Genie'
                  : signupStep === 'details'
                    ? 'Send Verification Code →'
                    : 'Verify Email & Create Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

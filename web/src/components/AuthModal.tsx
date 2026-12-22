import { useEffect, useState } from 'react';
import { ShieldCheck, Sparkles, Utensils } from 'lucide-react';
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
  const [demos, setDemos] = useState<DemoUser[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [budget, setBudget] = useState(400);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getDemos().then((r) => setDemos(r.demos)).catch(() => {});
  }, []);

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.signup({
              email,
              password,
              name,
              city,
              address,
              diet,
              allergens,
              default_budget: budget,
            });
      setStoredToken(res.token);
      onAuthed(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  }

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
              onClick={() => setMode('login')}
              className={`flex-1 rounded-lg py-1.5 transition ${
                mode === 'login' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-500'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('signup')}
              className={`flex-1 rounded-lg py-1.5 transition ${
                mode === 'signup' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-500'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'signup' && (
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
            )}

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

            {mode === 'signup' && (
              <>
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

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-orange-600 py-2.5 text-xs font-bold text-white transition hover:bg-orange-700 disabled:opacity-50"
            >
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign In to Twiggy Genie' : 'Create Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

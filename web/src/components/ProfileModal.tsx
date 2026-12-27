import { useState } from 'react';
import { Check, Copy, LogOut, Terminal, X } from 'lucide-react';
import { api, getStoredToken, setStoredToken } from '../api';
import type { DietType, User } from '../types';

const ALLERGEN_OPTIONS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

interface Props {
  user: User;
  cities: string[];
  onClose: () => void;
  onUpdated: (user: User) => void;
  onLogout: () => void;
}

export function ProfileModal({ user, cities, onClose, onUpdated, onLogout }: Props) {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(user.default_budget);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState<'token' | 'cfg' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const token = getStoredToken() || '';
  const mcpUrl = `${window.location.origin}/mcp`;
  const mcpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2,
  );

  function toggleAllergen(a: string) {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  }

  async function handleSave() {
    setSaving(true);
    setMsg(null);
    try {
      const res = await api.updateProfile({
        name,
        city,
        address,
        diet,
        allergens,
        default_budget: Number(budget),
      });
      if (res.token) {
        setStoredToken(res.token);
      }
      onUpdated(res.user);
      setMsg(`Profile saved! Switched to ${res.user.city} (${res.user.diet.toUpperCase()}). Guardrails & MCP token updated immediately.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  function copy(kind: 'token' | 'cfg', text: string) {
    navigator.clipboard.writeText(text);
    setCopied(kind);
    setTimeout(() => setCopied(null), 1600);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/45 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-zinc-900">Profile &amp; MCP Connection</h2>
            <p className="flex items-center gap-1.5 text-xs text-zinc-500">
              <span>{user.email}</span>
              {user.email_verified && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200">
                  ✓ Verified
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 scrollbar-thin">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">Name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 outline-none focus:border-orange-400"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">City</span>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 outline-none focus:border-orange-400"
              >
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs sm:col-span-2">
              <span className="font-semibold text-zinc-700">Delivery Address</span>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 outline-none focus:border-orange-400"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">Diet Guardrail</span>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as DietType)}
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 outline-none focus:border-orange-400"
              >
                <option value="veg">Vegetarian (Veg only)</option>
                <option value="jain">Jain (Jain-friendly veg only)</option>
                <option value="eggetarian">Eggetarian (Veg + Egg)</option>
                <option value="nonveg">Non-Vegetarian (All)</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">Default Budget (₹)</span>
              <input
                type="number"
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 outline-none focus:border-orange-400"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-zinc-700">Blocked Allergens (enforced in code)</div>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGEN_OPTIONS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? 'border-rose-300 bg-rose-50 text-rose-700'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300'
                    }`}
                  >
                    {active ? '✕ ' : '+ '}
                    {a}
                  </button>
                );
              })}
            </div>
          </div>

          {msg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {msg}
            </div>
          )}

          {/* MCP Client Config Section */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800">
                <Terminal className="h-4 w-4 text-orange-600" />
                Connect Claude Desktop / Cursor / MCP Inspector
              </div>
              <button
                type="button"
                onClick={() => copy('token', token)}
                className="inline-flex items-center gap-1 rounded-lg bg-white border border-zinc-200 px-2 py-1 text-[10px] font-semibold text-zinc-700 hover:bg-zinc-100"
              >
                {copied === 'token' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                Copy Bearer Token
              </button>
            </div>
            <div className="relative">
              <pre className="overflow-x-auto rounded-lg bg-zinc-900 p-3 font-mono text-[10px] text-emerald-300 scrollbar-thin">
                {mcpConfigSnippet}
              </pre>
              <button
                type="button"
                onClick={() => copy('cfg', mcpConfigSnippet)}
                className="absolute right-2 top-2 rounded-md bg-zinc-800 px-2 py-1 text-[10px] font-medium text-zinc-200 hover:bg-zinc-700"
              >
                {copied === 'cfg' ? 'Copied!' : 'Copy JSON'}
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-zinc-100 px-5 py-3">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-600 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="rounded-xl bg-orange-600 px-5 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save Profile'}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import {
  Clock,
  CloudRain,
  Flame,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Sun,
  Snowflake,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  CartSummary,
  DishWithSafety,
  RestaurantSearchResult,
  SuggestionsResponse,
  User,
} from '../types';

interface Props {
  user: User;
  cuisines: string[];
  cities: string[];
  onCartChange: (cart: CartSummary) => void;
}

export function BrowseView({ user, cuisines, cities, onCartChange }: Props) {
  const [city, setCity] = useState(user.city);
  const [cuisine, setCuisine] = useState('');
  const [query, setQuery] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [maxEta, setMaxEta] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<RestaurantSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedRest, setSelectedRest] = useState<RestaurantSearchResult | null>(null);
  const [menuDishes, setMenuDishes] = useState<DishWithSafety[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [weather, setWeather] = useState('pleasant');
  const [suggestions, setSuggestions] = useState<SuggestionsResponse | null>(null);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    setCity(user.city);
  }, [user.city]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .searchRestaurants({
        city,
        cuisine: cuisine || undefined,
        query: query || undefined,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        max_eta_minutes: maxEta ? Number(maxEta) : undefined,
        open_only: openOnly || undefined,
        limit: city === 'all' ? 120 : 30,
      })
      .then((res) => {
        if (active) setRestaurants(res.restaurants);
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [city, cuisine, query, maxPrice, maxEta, openOnly, user.diet, user.allergens]);

  useEffect(() => {
    api.getSuggestions(weather).then(setSuggestions).catch(() => {});
  }, [weather, user.city, user.diet, user.allergens]);

  async function openMenu(rest: RestaurantSearchResult) {
    setSelectedRest(rest);
    setMenuLoading(true);
    try {
      const res = await api.getMenu(rest.id, false);
      setMenuDishes(res.dishes);
    } finally {
      setMenuLoading(false);
    }
  }

  async function handleAddDish(dish: DishWithSafety) {
    setToast(null);
    try {
      const res = await api.addToCart(dish.id, 1, false);
      onCartChange(res.cart);
      setToast({ text: `Added ${dish.name} to cart`, ok: true });
    } catch (err) {
      const e = err as Error & { code?: string };
      if (e.code === 'DIFFERENT_RESTAURANT') {
        if (confirm(`${e.message}\n\nReplace cart with this item?`)) {
          try {
            const res = await api.addToCart(dish.id, 1, true);
            onCartChange(res.cart);
            setToast({ text: `Replaced cart and added ${dish.name}`, ok: true });
            return;
          } catch (inner) {
            setToast({ text: inner instanceof Error ? inner.message : 'Blocked', ok: false });
            return;
          }
        }
      }
      setToast({ text: e.message, ok: false });
    }
  }

  return (
    <div className="space-y-4">
      {toast && (
        <div
          className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-medium animate-fade-up ${
            toast.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Bonus: Time-of-day & Weather-aware suggestions */}
      {suggestions && (
        <div className="rounded-2xl border border-orange-200/70 bg-gradient-to-r from-orange-50/90 via-amber-50/50 to-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-orange-600">
                Smart Picks · {suggestions.context_label}
              </span>
              <h3 className="text-sm font-bold text-zinc-900">{suggestions.headline}</h3>
            </div>
            <div className="flex gap-1.5">
              {[
                { key: 'pleasant', label: 'Pleasant', icon: Sun },
                { key: 'rainy', label: 'Rainy', icon: CloudRain },
                { key: 'hot', label: 'Hot', icon: Flame },
                { key: 'cold', label: 'Cold', icon: Snowflake },
              ].map((w) => {
                const Icon = w.icon;
                return (
                  <button
                    key={w.key}
                    type="button"
                    onClick={() => setWeather(w.key)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                      weather === w.key
                        ? 'bg-orange-600 text-white'
                        : 'bg-white border border-zinc-200 text-zinc-600 hover:border-orange-300'
                    }`}
                  >
                    <Icon className="h-3 w-3" /> {w.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {suggestions.dishes.slice(0, 3).map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between rounded-xl border border-white bg-white/90 p-2.5 shadow-xs"
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate text-xs font-bold text-zinc-900">{d.name}</div>
                  <div className="truncate text-[11px] text-zinc-500">
                    {d.restaurant_name} · ₹{d.price} · {d.eta_minutes}m
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddDish(d)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-orange-100 text-orange-700 hover:bg-orange-600 hover:text-white transition"
                  title="Add safe suggestion"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="rounded-2xl border border-zinc-200/80 bg-white/90 p-3.5 shadow-xs">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-6">
          <div className="relative md:col-span-2">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dish or restaurant…"
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 py-2 pl-9 pr-3 text-xs outline-none focus:border-orange-400 focus:bg-white"
            />
          </div>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs outline-none focus:border-orange-400"
          >
            <option value="all">All Cities (120)</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs outline-none focus:border-orange-400"
          >
            <option value="">All Cuisines</option>
            {cuisines.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="number"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="Max ₹ price"
            className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs outline-none focus:border-orange-400"
          />
          <input
            type="number"
            value={maxEta}
            onChange={(e) => setMaxEta(e.target.value)}
            placeholder="Max ETA (min)"
            className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs outline-none focus:border-orange-400"
          />
        </div>
        <div className="mt-2.5 flex items-center justify-between text-xs text-zinc-500">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="accent-orange-600"
            />
            Open restaurants only
          </label>
          <span>
            {loading
              ? 'Searching…'
              : `${restaurants.length} restaurant(s) ${city === 'all' ? 'across all 6 cities' : `in ${city}`}`}
          </span>
        </div>
      </div>

      {/* Restaurant Cards Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {restaurants.map((r) => (
          <div
            key={r.id}
            onClick={() => openMenu(r)}
            className={`group cursor-pointer rounded-2xl border p-4 transition ${
              r.is_open
                ? 'border-zinc-200/80 bg-white hover:border-orange-300 hover:shadow-md'
                : 'border-zinc-200 bg-zinc-100/70 opacity-75'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] text-zinc-400">{r.id}</span>
                  <h4 className="text-sm font-bold text-zinc-900 group-hover:text-orange-600">
                    {r.name}
                  </h4>
                </div>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {r.cuisine} · {r.distance_km} km · Avg ₹{r.avg_price}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
                <Star className="h-3 w-3 fill-emerald-600 text-emerald-600" />
                {r.rating}
              </span>
            </div>

            <p className="mt-2 line-clamp-2 text-xs text-zinc-600">{r.description}</p>

            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
              {r.is_open ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-0.5 font-medium text-zinc-700">
                  <Clock className="h-3 w-3 text-orange-500" /> {r.eta_minutes} min
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-700">
                  <Lock className="h-3 w-3" /> Closed ({r.open_hours})
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700">
                <ShieldCheck className="h-3 w-3" /> {r.safe_dish_count} safe dishes
              </span>
              {r.injection_detected && (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-700 border border-indigo-200">
                  <ShieldAlert className="h-3 w-3" /> Injection Stripped
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Menu Modal */}
      {selectedRest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 p-4 backdrop-blur-xs">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-zinc-100 p-4">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-zinc-900">{selectedRest.name}</h3>
                  {!selectedRest.is_open && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                      CLOSED
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-500">
                  {selectedRest.cuisine} · {selectedRest.city} · ETA ~{selectedRest.eta_minutes}m · Hours {selectedRest.open_hours}
                </p>
                {selectedRest.injection_detected && (
                  <p className="mt-1 inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-1 text-[11px] text-indigo-800">
                    <ShieldAlert className="h-3.5 w-3.5" /> Untrusted prompt-injection text in this restaurant&apos;s description was sanitized.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedRest(null)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2 scrollbar-thin">
              {menuLoading ? (
                <div className="py-12 text-center text-sm text-zinc-500">Loading menu…</div>
              ) : (
                menuDishes.map((d) => (
                  <div
                    key={d.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                      d.safe_for_user
                        ? 'border-zinc-200 bg-white'
                        : 'border-rose-100 bg-rose-50/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-block h-2.5 w-2.5 rounded-xs ${
                            d.veg_type === 'veg'
                              ? 'bg-emerald-500'
                              : d.veg_type === 'egg'
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                          }`}
                        />
                        <span className="truncate text-sm font-semibold text-zinc-900">{d.name}</span>
                        {d.jain_friendly && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            Jain
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                        <span className="font-semibold text-zinc-800">₹{d.price}</span>
                        <span>★ {d.rating}</span>
                        <span>{d.eta_minutes} min</span>
                        {d.spice_level > 0 && <span>Spice {d.spice_level}/5</span>}
                        {d.allergens.length > 0 && (
                          <span className="text-amber-700">Contains: {d.allergens.join(', ')}</span>
                        )}
                      </div>
                      {!d.safe_for_user && (
                        <div className="mt-1 text-[11px] font-medium text-rose-700">
                          Blocked: {d.diet_violation || `Allergen (${d.allergen_violations.join(', ')})`}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!selectedRest.is_open || !d.safe_for_user}
                      onClick={() => handleAddDish(d)}
                      className="shrink-0 rounded-xl bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-orange-700 disabled:bg-zinc-200 disabled:text-zinc-500"
                    >
                      {!selectedRest.is_open ? 'Closed' : !d.safe_for_user ? 'Blocked' : 'Add'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

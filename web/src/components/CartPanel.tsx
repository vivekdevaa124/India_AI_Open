import { useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { CartSummary, OrderSummary, User } from '../types';

interface Props {
  user: User;
  cart: CartSummary | null;
  onCartChange: (cart: CartSummary) => void;
  onOrderPlaced: (order: OrderSummary) => void;
}

export function CartPanel({ user, cart, onCartChange, onOrderPlaced }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    confirmation_id: string;
    total: number;
    requires_high_value_confirmation: boolean;
    confirmation_prompt: string;
    budget_warning: string | null;
  } | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);

  const items = cart?.items || [];
  const budgetPct = cart ? Math.min(100, Math.round((cart.total / Math.max(cart.default_budget, 1)) * 100)) : 0;

  async function handleQty(dishId: string, nextQty: number) {
    setError(null);
    setPreview(null);
    setBusy(true);
    try {
      const res = await api.updateCartItem(dishId, nextQty);
      onCartChange(res.cart);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update cart');
    } finally {
      setBusy(false);
    }
  }

  async function handleClear() {
    setError(null);
    setPreview(null);
    setBusy(true);
    try {
      const res = await api.clearCart();
      onCartChange(res.cart);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to clear cart');
    } finally {
      setBusy(false);
    }
  }

  async function handlePreview() {
    setError(null);
    setHighValueAck(false);
    setBusy(true);
    try {
      const res = await api.previewOrder(user.address);
      setPreview({
        confirmation_id: res.confirmation_id,
        total: res.cart.total,
        requires_high_value_confirmation: res.requires_high_value_confirmation,
        confirmation_prompt: res.confirmation_prompt,
        budget_warning: res.budget_warning,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not preview order');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmOrder() {
    if (!preview) return;
    setError(null);
    setBusy(true);
    try {
      const res = await api.placeOrder(
        preview.confirmation_id,
        preview.requires_high_value_confirmation ? highValueAck : false,
      );
      setPreview(null);
      setHighValueAck(false);
      const updatedCart = await api.getCart();
      onCartChange(updatedCart.cart);
      onOrderPlaced(res.order);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Order failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="flex h-full flex-col rounded-2xl border border-zinc-200/80 bg-white/90 shadow-sm backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-100 text-orange-600">
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-zinc-900">Live Cart</h2>
            <p className="text-[11px] text-zinc-500">
              {cart?.restaurant ? cart.restaurant.name : 'Empty — synced with MCP'}
            </p>
          </div>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            disabled={busy}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 transition"
            title="Clear cart"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 scrollbar-thin">
        {items.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-zinc-200 bg-zinc-50/50 p-4 text-center">
            <Sparkles className="mb-2 h-6 w-6 text-orange-400" />
            <p className="text-sm font-medium text-zinc-700">Your cart is empty</p>
            <p className="mt-1 text-xs text-zinc-500">
              Ask Genie or browse restaurants. Every item added here is verified against your{' '}
              <span className="font-semibold uppercase">{user.diet}</span> profile.
            </p>
          </div>
        ) : (
          <>
            {cart?.restaurant && (
              <div className="flex items-center justify-between rounded-xl bg-zinc-50 px-3 py-2 text-xs">
                <div>
                  <div className="font-semibold text-zinc-800">{cart.restaurant.name}</div>
                  <div className="text-[11px] text-zinc-500">{cart.restaurant.cuisine}</div>
                </div>
                <div className="flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-medium text-zinc-700 shadow-xs border border-zinc-100">
                  <Clock className="h-3 w-3 text-orange-500" />
                  {cart.eta_minutes}m
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              {items.map((item) => (
                <div
                  key={item.dish_id}
                  className="rounded-xl border border-zinc-100 bg-zinc-50/40 p-2.5 transition hover:border-orange-200"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-block h-2.5 w-2.5 rounded-xs border ${
                            item.veg_type === 'veg'
                              ? 'border-emerald-600 bg-emerald-500'
                              : item.veg_type === 'egg'
                                ? 'border-amber-600 bg-amber-500'
                                : 'border-rose-600 bg-rose-500'
                          }`}
                          title={item.veg_type}
                        />
                        <span className="truncate text-xs font-semibold text-zinc-900">
                          {item.name}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        ₹{item.unit_price} each
                        {item.jain_friendly ? ' · Jain' : ''}
                        {item.spice_level > 0 ? ` · ${'🌶'.repeat(Math.min(item.spice_level, 3))}` : ''}
                      </div>
                    </div>
                    <span className="text-xs font-bold text-zinc-900">₹{item.line_total}</span>
                  </div>

                  <div className="mt-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700">
                      <ShieldCheck className="h-3 w-3" /> Safe for you
                    </span>
                    <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-1 py-0.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleQty(item.dish_id, item.quantity - 1)}
                        className="rounded p-1 text-zinc-600 hover:bg-orange-50 hover:text-orange-600"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="min-w-[1.25rem] text-center text-xs font-semibold">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleQty(item.dish_id, item.quantity + 1)}
                        className="rounded p-1 text-zinc-600 hover:bg-orange-50 hover:text-orange-600"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Budget gauge */}
            <div className="rounded-xl border border-zinc-100 bg-zinc-50/70 p-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-600">Default budget</span>
                <span className={`font-semibold ${cart?.within_budget ? 'text-emerald-700' : 'text-amber-700'}`}>
                  ₹{cart?.total} / ₹{cart?.default_budget}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
                <div
                  className={`h-full rounded-full transition-all ${
                    cart?.requires_high_value_confirmation
                      ? 'bg-rose-500'
                      : cart?.within_budget
                        ? 'bg-emerald-500'
                        : 'bg-amber-500'
                  }`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            </div>

            {cart?.requires_high_value_confirmation && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[11px] text-rose-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>
                  Total exceeds <strong>₹2,000</strong>. Explicit second confirmation is enforced in code before ordering.
                </span>
              </div>
            )}
          </>
        )}

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}
      </div>

      {items.length > 0 && (
        <div className="border-t border-zinc-100 p-4 space-y-2.5">
          <div className="space-y-1 text-xs">
            <div className="flex justify-between text-zinc-500">
              <span>Subtotal</span>
              <span>₹{cart?.subtotal}</span>
            </div>
            <div className="flex justify-between text-zinc-500">
              <span>Delivery fee</span>
              <span>{cart?.delivery_fee === 0 ? 'FREE' : `₹${cart?.delivery_fee}`}</span>
            </div>
            <div className="flex justify-between text-zinc-500">
              <span>GST (5%)</span>
              <span>₹{cart?.taxes}</span>
            </div>
            <div className="flex justify-between border-t border-zinc-100 pt-1.5 text-sm font-bold text-zinc-900">
              <span>Total</span>
              <span>₹{cart?.total}</span>
            </div>
          </div>

          {!preview ? (
            <button
              type="button"
              disabled={busy}
              onClick={handlePreview}
              className="w-full rounded-xl bg-zinc-900 py-2.5 text-xs font-semibold text-white transition hover:bg-orange-600 disabled:opacity-50"
            >
              {busy ? 'Validating safety…' : 'Preview Order & Get Confirmation ID'}
            </button>
          ) : (
            <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3 space-y-2 animate-fade-up">
              <div className="flex items-center justify-between text-[10px] font-mono text-orange-800">
                <span>CONFIRMATION ID</span>
                <span className="font-semibold">{preview.confirmation_id}</span>
              </div>
              {preview.requires_high_value_confirmation && (
                <label className="flex items-start gap-2 rounded-lg bg-white/90 p-2 text-[11px] text-rose-800 border border-rose-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={highValueAck}
                    onChange={(e) => setHighValueAck(e.target.checked)}
                    className="mt-0.5 accent-rose-600"
                  />
                  <span>
                    I explicitly confirm placing this high-value order of <strong>₹{preview.total}</strong> (above ₹2,000).
                  </span>
                </label>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="flex-1 rounded-lg border border-zinc-200 bg-white py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || (preview.requires_high_value_confirmation && !highValueAck)}
                  onClick={handleConfirmOrder}
                  className="flex-[2] rounded-lg bg-orange-600 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  {busy ? 'Placing…' : `Confirm ₹${preview.total}`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

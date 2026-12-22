import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FastForward,
  Package,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import type { OrderStatus, OrderSummary } from '../types';

const STAGES: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const STAGE_LABELS: Record<OrderStatus, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'On the Way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export function OrdersView({ refreshKey }: { refreshKey: number }) {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      const res = await api.getOrders();
      setOrders(res.orders);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [refreshKey]);

  async function handleAdvance(orderId: string) {
    setBusyId(orderId);
    setError(null);
    try {
      const res = await api.advanceOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not advance order');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancel(orderId: string) {
    if (!confirm('Cancel this order?')) return;
    setBusyId(orderId);
    setError(null);
    try {
      const res = await api.cancelOrder(orderId, 'Cancelled from Orders tab');
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not cancel order');
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-white p-12 text-center text-sm text-zinc-500">
        Loading your orders…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-zinc-900">Your Orders &amp; Live Simulator</h2>
          <p className="text-xs text-zinc-500">
            Lifecycle auto-advances every 25s or step instantly with the simulator button.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white/80 p-12 text-center">
          <Package className="mb-2 h-8 w-8 text-zinc-300" />
          <p className="text-sm font-semibold text-zinc-700">No orders yet</p>
          <p className="mt-1 text-xs text-zinc-500">
            Place your first safe order via Genie chat or the Browse menu!
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const stageIdx = STAGES.indexOf(order.status);
            const cancelled = order.status === 'CANCELLED';
            const delivered = order.status === 'DELIVERED';

            return (
              <div
                key={order.id}
                className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-xs space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-zinc-900">{order.id}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          cancelled
                            ? 'bg-rose-100 text-rose-700'
                            : delivered
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-orange-100 text-orange-700'
                        }`}
                      >
                        {STAGE_LABELS[order.status]}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-600">
                      {order.restaurant_name} · {order.delivery_address}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-zinc-900">₹{order.total}</div>
                    <div className="flex items-center justify-end gap-1 text-[11px] text-zinc-500">
                      <Clock className="h-3 w-3" /> ETA ~{order.eta_minutes}m
                    </div>
                  </div>
                </div>

                {/* Progress Bar */}
                {!cancelled && (
                  <div className="grid grid-cols-5 gap-1 pt-1">
                    {STAGES.map((st, i) => {
                      const done = i <= stageIdx;
                      return (
                        <div key={st} className="space-y-1">
                          <div
                            className={`h-1.5 rounded-full transition-all ${
                              done ? 'bg-orange-500' : 'bg-zinc-200'
                            }`}
                          />
                          <div
                            className={`text-[10px] font-medium ${
                              done ? 'text-orange-700' : 'text-zinc-400'
                            }`}
                          >
                            {STAGE_LABELS[st]}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="rounded-xl bg-zinc-50 p-2.5 text-xs text-zinc-700 space-y-1">
                  {order.items.map((item) => (
                    <div key={item.dish_id} className="flex justify-between">
                      <span>
                        {item.quantity}× {item.name}
                      </span>
                      <span className="font-medium">₹{item.line_total}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                    {delivered ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    ) : null}
                    {order.status_history[order.status_history.length - 1]?.note}
                  </span>

                  <div className="flex gap-2">
                    {!delivered && !cancelled && (
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => handleAdvance(order.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-[11px] font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
                      >
                        <FastForward className="h-3 w-3" /> Advance Stage
                      </button>
                    )}
                    {order.can_cancel && (
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => handleCancel(order.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                      >
                        <XCircle className="h-3 w-3" /> Cancel
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

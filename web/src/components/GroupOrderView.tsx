import { useEffect, useState } from 'react';
import { Copy, Check, Plus, ShoppingCart, Users } from 'lucide-react';
import { api } from '../api';
import type { CartSummary, GroupOrderSummary, User } from '../types';

interface Props {
  user: User;
  initialCode?: string | null;
  onCartChange: (cart: CartSummary) => void;
}

export function GroupOrderView({ user, initialCode, onCartChange }: Props) {
  const [groups, setGroups] = useState<GroupOrderSummary[]>([]);
  const [active, setActive] = useState<GroupOrderSummary | null>(null);
  const [title, setTitle] = useState(`${user.name.split(' ')[0]}'s Team Lunch`);
  const [joinCode, setJoinCode] = useState(initialCode || '');
  const [participantName, setParticipantName] = useState('');
  const [participantDiet, setParticipantDiet] = useState('veg');
  const [dishId, setDishId] = useState('D0001');
  const [qty, setQty] = useState(1);
  const [copied, setCopied] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    api.listGroups().then((r) => setGroups(r.groups)).catch(() => {});
    if (initialCode) {
      api.getGroup(initialCode).then((r) => setActive(r.group)).catch(() => {});
    }
  }, [initialCode]);

  async function handleCreate() {
    setStatusMsg(null);
    try {
      const res = await api.createGroup({ title, city: user.city });
      setGroups((prev) => [res.group, ...prev]);
      setActive(res.group);
      setStatusMsg({ text: `Created shareable group order ${res.group.code}!`, ok: true });
    } catch (e) {
      setStatusMsg({ text: e instanceof Error ? e.message : 'Failed to create group', ok: false });
    }
  }

  async function handleJoin() {
    if (!joinCode.trim()) return;
    setStatusMsg(null);
    try {
      const res = await api.getGroup(joinCode.trim());
      setActive(res.group);
    } catch (e) {
      setStatusMsg({ text: e instanceof Error ? e.message : 'Group not found', ok: false });
    }
  }

  async function handleAddFriendItem() {
    if (!active) return;
    setStatusMsg(null);
    try {
      const res = await api.addGroupItem(active.code, {
        participant_name: participantName || 'Friend',
        participant_diet: participantDiet,
        dish_id: dishId.trim().toUpperCase(),
        quantity: qty,
      });
      setActive(res.group);
      setStatusMsg({ text: `Added ${dishId} for ${participantName || 'Friend'}!`, ok: true });
    } catch (e) {
      setStatusMsg({ text: e instanceof Error ? e.message : 'Failed to add item', ok: false });
    }
  }

  async function handleImportToCart() {
    if (!active) return;
    setStatusMsg(null);
    try {
      const res = await api.importGroupToCart(active.code);
      const updated = await api.getCart();
      onCartChange(updated.cart);
      setStatusMsg({
        text: `${res.message}${res.skipped.length ? ` Skipped: ${res.skipped.join(' | ')}` : ''}`,
        ok: true,
      });
    } catch (e) {
      setStatusMsg({ text: e instanceof Error ? e.message : 'Import failed', ok: false });
    }
  }

  function copyLink() {
    if (!active) return;
    const url = `${window.location.origin}${active.share_path}`;
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-zinc-900">Group Orders (Shared Link)</h2>
            <p className="text-xs text-zinc-500">
              Start a shared cart, send the link to friends, and import everyone&apos;s dishes into your cart with safety checks!
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Group order name…"
              className="flex-1 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs outline-none focus:border-violet-400"
            />
            <button
              type="button"
              onClick={handleCreate}
              className="inline-flex items-center gap-1 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-700"
            >
              <Plus className="h-3.5 w-3.5" /> Create
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="Enter group code (e.g. AB12CD)"
              className="flex-1 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs uppercase outline-none focus:border-violet-400"
            />
            <button
              type="button"
              onClick={handleJoin}
              className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Open
            </button>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs font-medium ${
            statusMsg.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {active && (
        <div className="rounded-2xl border border-violet-200 bg-violet-50/40 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-zinc-900">{active.title}</h3>
                <span className="rounded-md bg-violet-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                  {active.code}
                </span>
              </div>
              <p className="text-xs text-zinc-600">
                Hosted by {active.host_name} · {active.restaurant_name || 'Any restaurant (first item locks restaurant)'} · Subtotal ₹{active.subtotal}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={copyLink}
                className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-white px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-50"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Link Copied' : 'Copy Share Link'}
              </button>
              {active.host_user_id === user.id && active.items.length > 0 && (
                <button
                  type="button"
                  onClick={handleImportToCart}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700"
                >
                  <ShoppingCart className="h-3.5 w-3.5" /> Import to My Cart
                </button>
              )}
            </div>
          </div>

          {/* Add friend item form */}
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-violet-100 bg-white p-3 md:grid-cols-5">
            <input
              type="text"
              value={participantName}
              onChange={(e) => setParticipantName(e.target.value)}
              placeholder="Friend's name"
              className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs outline-none"
            />
            <select
              value={participantDiet}
              onChange={(e) => setParticipantDiet(e.target.value)}
              className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs outline-none"
            >
              <option value="veg">Veg</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-veg</option>
            </select>
            <input
              type="text"
              value={dishId}
              onChange={(e) => setDishId(e.target.value.toUpperCase())}
              placeholder="Dish ID (D0001)"
              className="rounded-lg border border-zinc-200 px-2.5 py-1.5 font-mono text-xs outline-none"
            />
            <input
              type="number"
              min={1}
              max={20}
              value={qty}
              onChange={(e) => setQty(Number(e.target.value))}
              className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs outline-none"
            />
            <button
              type="button"
              onClick={handleAddFriendItem}
              className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700"
            >
              Add Item
            </button>
          </div>

          <div className="space-y-1.5">
            {active.items.length === 0 ? (
              <p className="text-xs text-zinc-500">No items added yet. Share the link or add a dish ID like D0001 above!</p>
            ) : (
              active.items.map((it) => (
                <div
                  key={it.id}
                  className="flex items-center justify-between rounded-xl border border-zinc-200/70 bg-white px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-zinc-900">{it.participant_name}</span>{' '}
                    <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] uppercase text-zinc-600">
                      {it.participant_diet}
                    </span>
                    <div className="text-zinc-600">
                      {it.quantity}× {it.dish_name} ({it.dish_id})
                    </div>
                  </div>
                  <span className="font-bold text-zinc-900">₹{it.line_total}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {groups.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Your Recent Groups</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setActive(g)}
                className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white p-3 text-left text-xs hover:border-violet-300"
              >
                <div>
                  <div className="font-bold text-zinc-900">{g.title}</div>
                  <div className="text-zinc-500">
                    {g.participant_count} participant(s) · {g.items.length} item(s)
                  </div>
                </div>
                <span className="rounded bg-violet-50 px-2 py-0.5 font-mono text-[11px] font-bold text-violet-700">
                  {g.code}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

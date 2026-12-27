import { useEffect, useState } from 'react';
import {
  Bot,
  Compass,
  MapPin,
  Package,
  Settings,
  ShieldCheck,
  Users,
  Utensils,
} from 'lucide-react';
import { api, getStoredToken, setStoredToken } from './api';
import { AuthModal } from './components/AuthModal';
import { BrowseView } from './components/BrowseView';
import { CartPanel } from './components/CartPanel';
import { GenieChat } from './components/GenieChat';
import { GroupOrderView } from './components/GroupOrderView';
import { OrdersView } from './components/OrdersView';
import { ProfileModal } from './components/ProfileModal';
import type { CartSummary, ChatMessage, User } from './types';

type Tab = 'genie' | 'browse' | 'orders' | 'group';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [cities, setCities] = useState<string[]>([
    'Bengaluru',
    'Mumbai',
    'Delhi',
    'Hyderabad',
    'Chennai',
    'Pune',
  ]);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [agentMode, setAgentMode] = useState('built-in-mcp-planner');
  const [tab, setTab] = useState<Tab>('genie');
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [showProfile, setShowProfile] = useState(false);
  const [orderRefresh, setOrderRefresh] = useState(0);
  const [groupCodeParam, setGroupCodeParam] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const g = params.get('group');
    if (g) {
      setGroupCodeParam(g);
      setTab('group');
    }

    api
      .getMeta()
      .then((m) => {
        setCities(m.cities);
        setCuisines(m.cuisines);
      })
      .catch(() => {});

    api
      .getChatStatus()
      .then((s) => setAgentMode(s.provider === 'fallback' ? 'built-in-mcp-planner' : `${s.provider}:${s.model}`))
      .catch(() => {});

    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }

    api
      .getProfile()
      .then((res) => {
        setUser(res.user);
        initWelcome(res.user);
        return api.getCart();
      })
      .then((c) => setCart(c.cart))
      .catch(() => setStoredToken(null))
      .finally(() => setBooting(false));
  }, []);

  function initWelcome(u: User) {
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content:
          `Namaste **${u.name.split(' ')[0]}**! I'm **Genie**, powered directly by Twiggy's live **MCP server**.\n` +
          `Your active guardrails: **${u.diet.toUpperCase()}** diet` +
          `${u.allergens.length ? ` · blocking **${u.allergens.join(', ')}**` : ''}` +
          ` · **${u.city}** · default budget **₹${u.default_budget}**.\n\n` +
          `Try typing in **English or Hinglish**, or tap the mic to order by voice!`,
        timestamp: new Date().toISOString(),
      },
    ]);
  }

  function handleAuthed(u: User) {
    setUser(u);
    initWelcome(u);
    api.getCart().then((c) => setCart(c.cart)).catch(() => {});
  }

  function handleLogout() {
    setStoredToken(null);
    setUser(null);
    setCart(null);
    setMessages([]);
    setShowProfile(false);
  }

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm font-medium text-zinc-500">
        Loading Twiggy Genie…
      </div>
    );
  }

  if (!user) {
    return <AuthModal cities={cities} onAuthed={handleAuthed} />;
  }

  const navItems: Array<{ id: Tab; label: string; icon: typeof Bot }> = [
    { id: 'genie', label: 'Genie Chat', icon: Bot },
    { id: 'browse', label: 'Browse', icon: Compass },
    { id: 'orders', label: 'Orders', icon: Package },
    { id: 'group', label: 'Group Order', icon: Users },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-rose-500 text-white shadow-sm">
              <Utensils className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-base font-extrabold tracking-tight text-zinc-900">
                  Twiggy<span className="text-orange-600">Genie</span>
                </span>
                <span className="rounded-md bg-zinc-900 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-white">
                  MCP
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                <MapPin className="h-3 w-3 text-orange-500" />
                {user.city}
              </div>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-xl bg-zinc-100/90 p-1">
            {navItems.map((n) => {
              const Icon = n.icon;
              const active = tab === n.id;
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setTab(n.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{n.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 md:flex">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span className="uppercase">{user.diet}</span>
              {user.allergens.length > 0 && (
                <span className="text-emerald-600">· No {user.allergens.join('/')}</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowProfile(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:border-orange-300 hover:bg-orange-50/40"
            >
              <Settings className="h-3.5 w-3.5 text-zinc-500" />
              <span className="hidden sm:inline">Profile &amp; Token</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        <div className="lg:col-span-8 min-h-[600px] lg:h-[calc(100vh-5.5rem)]">
          {tab === 'genie' && (
            <GenieChat
              user={user}
              agentMode={agentMode}
              messages={messages}
              onMessagesChange={setMessages}
              onCartUpdate={setCart}
              onModeUpdate={setAgentMode}
              onOpenOrders={() => setTab('orders')}
            />
          )}
          {tab === 'browse' && (
            <div className="h-full overflow-y-auto pr-1 scrollbar-thin">
              <BrowseView
                user={user}
                cities={cities}
                cuisines={cuisines}
                onCartChange={setCart}
              />
            </div>
          )}
          {tab === 'orders' && (
            <div className="h-full overflow-y-auto pr-1 scrollbar-thin">
              <OrdersView refreshKey={orderRefresh} />
            </div>
          )}
          {tab === 'group' && (
            <div className="h-full overflow-y-auto pr-1 scrollbar-thin">
              <GroupOrderView
                user={user}
                initialCode={groupCodeParam}
                onCartChange={setCart}
              />
            </div>
          )}
        </div>

        <div className="lg:col-span-4 lg:h-[calc(100vh-5.5rem)]">
          <CartPanel
            user={user}
            cart={cart}
            onCartChange={setCart}
            onOrderPlaced={() => {
              setOrderRefresh((n) => n + 1);
              setTab('orders');
            }}
          />
        </div>
      </main>

      {showProfile && (
        <ProfileModal
          user={user}
          cities={cities}
          onClose={() => setShowProfile(false)}
          onUpdated={(u) => {
            setUser(u);
            api.getCart().then((c) => setCart(c.cart)).catch(() => {});
          }}
          onLogout={handleLogout}
        />
      )}
    </div>
  );
}

import type {
  CartSummary,
  ChatMessage,
  ConfirmationCard,
  DemoUser,
  DishWithSafety,
  GroupOrderSummary,
  OrderSummary,
  RestaurantSearchResult,
  SuggestionsResponse,
  ToolTraceEvent,
  User,
} from './types';

const TOKEN_KEY = 'twiggy_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Request failed (${res.status})`;
    const err = new Error(msg) as Error & { code?: string; status?: number };
    err.code = data?.error?.code;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const api = {
  getMeta: () =>
    apiFetch<{
      cities: string[];
      cuisines: string[];
      stats: { restaurants: number; open_restaurants: number; sanitized_injections: number; dishes: number };
    }>('/api/meta'),

  getDemos: () => apiFetch<{ demos: DemoUser[] }>('/api/auth/demos'),

  login: (email: string, password: string) =>
    apiFetch<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  sendOtp: (email: string, name?: string) =>
    apiFetch<{
      otp_token: string;
      email: string;
      expires_in_seconds: number;
      delivery_mode: 'email' | 'demo';
      demo_otp?: string;
      message: string;
    }>('/api/auth/send-otp', {
      method: 'POST',
      body: JSON.stringify({ email, name }),
    }),

  signup: (payload: {
    email: string;
    password: string;
    name: string;
    city: string;
    address: string;
    diet: string;
    allergens: string[];
    default_budget: number;
    otp: string;
    otp_token: string;
  }) =>
    apiFetch<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getProfile: () => apiFetch<{ user: User }>('/api/profile'),

  updateProfile: (payload: Partial<Pick<User, 'name' | 'city' | 'address' | 'diet' | 'allergens' | 'default_budget'>>) =>
    apiFetch<{ user: User; token?: string }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  searchRestaurants: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '' && v !== false) qs.set(k, String(v));
    }
    return apiFetch<{
      city_searched: string;
      total_matches: number;
      injection_warnings_stripped: number;
      restaurants: RestaurantSearchResult[];
    }>(`/api/restaurants?${qs.toString()}`);
  },

  getMenu: (restaurantId: string, safeOnly = false) =>
    apiFetch<{
      restaurant: RestaurantSearchResult;
      total_dishes: number;
      safe_dishes_count: number;
      dishes: DishWithSafety[];
    }>(`/api/restaurants/${restaurantId}/menu?safe_for_profile_only=${safeOnly}`),

  getSuggestions: (weather?: string, hour?: number) => {
    const qs = new URLSearchParams();
    if (weather) qs.set('weather', weather);
    if (hour !== undefined) qs.set('hour', String(hour));
    return apiFetch<SuggestionsResponse>(`/api/suggestions?${qs.toString()}`);
  },

  getCart: () => apiFetch<{ cart: CartSummary }>('/api/cart'),

  addToCart: (dishId: string, quantity = 1, allowClearCart = false) =>
    apiFetch<{ message: string; cart: CartSummary }>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dish_id: dishId, quantity, allow_clear_cart: allowClearCart }),
    }),

  updateCartItem: (dishId: string, quantity: number) =>
    apiFetch<{ message: string; cart: CartSummary }>(`/api/cart/items/${dishId}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),

  clearCart: () => apiFetch<{ cart: CartSummary }>('/api/cart', { method: 'DELETE' }),

  previewOrder: (deliveryAddress?: string) =>
    apiFetch<{
      confirmation_id: string;
      expires_at: string;
      requires_high_value_confirmation: boolean;
      confirmation_prompt: string;
      high_value_message: string | null;
      budget_warning: string | null;
      cart: CartSummary;
    }>('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({ delivery_address: deliveryAddress }),
    }),

  placeOrder: (confirmationId: string, confirmHighValue = false) =>
    apiFetch<{ message: string; order: OrderSummary }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id: confirmationId, confirm_high_value: confirmHighValue }),
    }),

  getOrders: () => apiFetch<{ orders: OrderSummary[] }>('/api/orders'),

  advanceOrder: (orderId: string) =>
    apiFetch<{ order: OrderSummary }>(`/api/orders/${orderId}/advance`, { method: 'POST' }),

  cancelOrder: (orderId: string, reason?: string) =>
    apiFetch<{ message: string; order: OrderSummary }>(`/api/orders/${orderId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getChatStatus: () =>
    apiFetch<{ provider: string; model: string; mcp_connected: boolean }>('/api/chat/status'),

  listGroups: () => apiFetch<{ groups: GroupOrderSummary[] }>('/api/groups'),

  createGroup: (payload: { title: string; city?: string; restaurant_id?: string }) =>
    apiFetch<{ group: GroupOrderSummary }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getGroup: (code: string) => apiFetch<{ group: GroupOrderSummary }>(`/api/groups/${code}`),

  addGroupItem: (code: string, payload: { participant_name: string; participant_diet: string; dish_id: string; quantity: number }) =>
    apiFetch<{ group: GroupOrderSummary }>(`/api/groups/${code}/items`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importGroupToCart: (code: string) =>
    apiFetch<{ message: string; added: number; skipped: string[] }>(`/api/groups/${code}/import-to-cart`, {
      method: 'POST',
    }),
};

export async function streamGenieChat(
  message: string,
  history: ChatMessage[],
  handlers: {
    onTool: (trace: ToolTraceEvent) => void;
    onDelta: (text: string) => void;
    onDone: (payload: {
      reply: string;
      mode: string;
      tool_calls: ToolTraceEvent[];
      confirmation: ConfirmationCard | null;
      clarifying: boolean;
      latency_ms: number;
      cart: CartSummary;
    }) => void;
    onError: (msg: string) => void;
  },
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      message,
      history: history.map((m) => ({
        role: m.role,
        content: m.content,
        confirmation: m.confirmation || null,
      })),
    }),
  });

  if (!res.ok || !res.body) {
    const errBody = await res.json().catch(() => ({}));
    handlers.onError(errBody?.error?.message || `Chat failed (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';

    for (const part of parts) {
      const lines = part.split('\n');
      let event = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      try {
        const payload = JSON.parse(dataStr);
        if (event === 'tool') handlers.onTool(payload);
        else if (event === 'delta') handlers.onDelta(payload.text || '');
        else if (event === 'done') handlers.onDone(payload);
        else if (event === 'error') handlers.onError(payload.message || 'Error');
      } catch {
        // ignore malformed chunk
      }
    }
  }
}

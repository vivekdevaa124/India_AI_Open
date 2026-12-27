export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type VegType = 'veg' | 'egg' | 'nonveg';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface User {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  default_budget: number;
  email_verified?: boolean;
  created_at: string;
}

export interface DemoUser {
  email: string;
  name: string;
  city: string;
  diet: DietType;
  allergens: string[];
  default_budget: number;
}

export interface DishWithSafety {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  cuisine?: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes?: number;
  distance_km?: number;
  safe_for_user: boolean;
  diet_ok: boolean;
  diet_violation: string | null;
  allergen_violations: string[];
}

export interface RestaurantSearchResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  injection_detected?: boolean;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  avg_prep_minutes: number;
  eta_minutes: number;
  avg_price: number;
  min_price: number;
  max_price: number;
  safe_dish_count: number;
  matching_dishes: DishWithSafety[];
  security_notice: string | null;
}

export interface CartItemView {
  dish_id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
  special_instructions: string | null;
  safe_for_user: boolean;
  violations: string[];
}

export interface CartSummary {
  user_id: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    is_open: boolean;
    open_hours: string;
  } | null;
  items: CartItemView[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  distance_km: number | null;
  eta_minutes: number | null;
  default_budget: number;
  within_budget: boolean;
  budget_delta: number;
  requires_high_value_confirmation: boolean;
  high_value_threshold: number;
  all_items_safe: boolean;
}

export interface ToolTraceEvent {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  error_code?: string;
  duration_ms: number;
  summary: string;
  result?: unknown;
}

export interface ConfirmationCard {
  confirmation_id: string;
  total: number;
  expires_at: string;
  requires_high_value_confirmation: boolean;
  summary: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  tool_calls?: ToolTraceEvent[];
  confirmation?: ConfirmationCard | null;
  clarifying?: boolean;
  latency_ms?: number;
  mode?: string;
}

export interface OrderSummary {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_city: string;
  status: OrderStatus;
  status_history: Array<{ status: OrderStatus; at: string; note: string }>;
  items: Array<{
    dish_id: string;
    name: string;
    veg_type: VegType;
    quantity: number;
    unit_price: number;
    line_total: number;
    special_instructions: string | null;
  }>;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  delivery_address: string;
  notes: string | null;
  eta_minutes: number;
  can_cancel: boolean;
  created_at: string;
  updated_at: string;
}

export interface GroupOrderSummary {
  id: string;
  code: string;
  host_user_id: string;
  host_name: string;
  title: string;
  city: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  status: 'OPEN' | 'LOCKED' | 'ORDERED';
  share_path: string;
  items: Array<{
    id: string;
    participant_name: string;
    participant_diet: DietType;
    dish_id: string;
    dish_name: string;
    veg_type: VegType;
    unit_price: number;
    quantity: number;
    line_total: number;
    added_at: string;
  }>;
  subtotal: number;
  participant_count: number;
  created_at: string;
}

export interface SuggestionsResponse {
  context_label: string;
  time_bucket: string;
  weather: string;
  headline: string;
  dishes: DishWithSafety[];
}

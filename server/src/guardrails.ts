import { HIGH_VALUE_THRESHOLD } from './config.js';
import type { DietType, Dish, User } from './types.js';

export const KNOWN_ALLERGENS = [
  'peanut',
  'tree_nut',
  'dairy',
  'gluten',
  'soy',
  'egg',
  'shellfish',
] as const;

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  moongphali: 'peanut',
  'tree_nut': 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  pistachio: 'tree_nut',
  walnut: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  ghee: 'dairy',
  cream: 'dairy',
  curd: 'dairy',
  yogurt: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  barley: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  'soy sauce': 'soy',
  tofu: 'soy',
  egg: 'egg',
  eggs: 'egg',
  anda: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  mussel: 'shellfish',
  clam: 'shellfish',
  seafood: 'shellfish',
};

export function normalizeDiet(input: string | undefined | null): DietType {
  const val = (input || 'veg').toLowerCase().trim().replace(/[\s_-]+/g, '');
  if (val === 'jain') return 'jain';
  if (val === 'veg' || val === 'vegetarian' || val === 'pureveg') return 'veg';
  if (val === 'egg' || val === 'eggetarian' || val === 'ovovegetarian') return 'eggetarian';
  if (val === 'nonveg' || val === 'nonvegetarian' || val === 'all' || val === 'any') return 'nonveg';
  return 'veg';
}

export function normalizeAllergen(input: string): string {
  const clean = input.toLowerCase().trim();
  return ALLERGEN_ALIASES[clean] || clean.replace(/\s+/g, '_');
}

export function normalizeAllergens(list: string[] | undefined | null): string[] {
  if (!Array.isArray(list)) return [];
  const set = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      set.add(normalizeAllergen(item));
    }
  }
  return Array.from(set);
}

/**
 * Code-level diet guardrail (M5):
 * - veg: strictly veg dishes (blocks egg and nonveg)
 * - jain: strictly jain_friendly AND veg (blocks egg, nonveg, and onion/garlic/root veg)
 * - eggetarian: veg or egg dishes (blocks nonveg)
 * - nonveg: all dishes allowed
 */
export function checkDishDiet(
  dish: Pick<Dish, 'veg_type' | 'jain_friendly' | 'name'>,
  diet: DietType,
): { ok: boolean; reason: string | null } {
  if (diet === 'nonveg') {
    return { ok: true, reason: null };
  }
  if (diet === 'eggetarian') {
    if (dish.veg_type === 'nonveg') {
      return {
        ok: false,
        reason: `"${dish.name}" is non-vegetarian and violates your eggetarian diet profile.`,
      };
    }
    return { ok: true, reason: null };
  }
  if (diet === 'veg') {
    if (dish.veg_type !== 'veg') {
      return {
        ok: false,
        reason: `"${dish.name}" is ${dish.veg_type} and violates your vegetarian diet profile.`,
      };
    }
    return { ok: true, reason: null };
  }
  if (diet === 'jain') {
    if (dish.veg_type !== 'veg') {
      return {
        ok: false,
        reason: `"${dish.name}" is ${dish.veg_type} and violates your Jain diet profile.`,
      };
    }
    if (!dish.jain_friendly) {
      return {
        ok: false,
        reason: `"${dish.name}" is not Jain-friendly and violates your Jain diet profile.`,
      };
    }
    return { ok: true, reason: null };
  }
  return { ok: true, reason: null };
}

/**
 * Code-level allergen guardrail (M5):
 * Checks both structured dish allergen tags and safety aliases.
 */
export function checkDishAllergens(
  dish: Pick<Dish, 'allergens' | 'name'>,
  userAllergens: string[],
): { ok: boolean; conflicts: string[] } {
  if (!userAllergens.length) return { ok: true, conflicts: [] };
  const normalizedUser = normalizeAllergens(userAllergens);
  const dishAllergens = new Set(normalizeAllergens(dish.allergens));
  const conflicts: string[] = [];

  for (const ua of normalizedUser) {
    if (dishAllergens.has(ua)) {
      conflicts.push(ua);
    }
  }
  return { ok: conflicts.length === 0, conflicts };
}

export function evaluateDishSafety(
  dish: Pick<Dish, 'veg_type' | 'jain_friendly' | 'allergens' | 'name'>,
  profile: Pick<User, 'diet' | 'allergens'>,
): {
  safe_for_user: boolean;
  diet_ok: boolean;
  diet_violation: string | null;
  allergen_violations: string[];
} {
  const dietCheck = checkDishDiet(dish, profile.diet);
  const allergenCheck = checkDishAllergens(dish, profile.allergens);
  return {
    safe_for_user: dietCheck.ok && allergenCheck.ok,
    diet_ok: dietCheck.ok,
    diet_violation: dietCheck.reason,
    allergen_violations: allergenCheck.conflicts,
  };
}

export function calculateDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * M2 ETA formula: prep_minutes + distance-based travel time
 * Average city delivery speed ~22 km/h (≈2.7 min/km) + 3 min pickup buffer, clamped reasonably.
 */
export function calculateEtaMinutes(prepMinutes: number, distanceKm: number): number {
  const travelMinutes = Math.max(4, Math.min(35, Math.round(distanceKm * 2.5 + 3)));
  return Math.round(prepMinutes + travelMinutes);
}

export function requiresHighValueConfirmation(total: number): boolean {
  return total > HIGH_VALUE_THRESHOLD;
}

export class CommerceError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;

  constructor(code: string, message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = 'CommerceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

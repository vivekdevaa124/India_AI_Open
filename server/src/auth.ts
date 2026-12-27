import type { Request, Response, NextFunction } from 'express';
import { resolveCityCenter } from './config.js';
import { getDb, rowToUser } from './db.js';
import { CommerceError, normalizeAllergens, normalizeDiet } from './guardrails.js';
import { generateId, hashPassword, hashToken, signUserToken, verifyPassword, verifySignedUserToken } from './security.js';
import { verifySignupOtp } from './otp.js';
import type { User } from './types.js';

export interface AuthedRequest extends Request {
  user?: User;
  token?: string;
}

function ensureUserInDb(user: User): void {
  const db = getDb();
  const exists = db.prepare('SELECT id FROM users WHERE id = ?').get(user.id);
  if (exists) return;
  db.prepare(`
    INSERT OR IGNORE INTO users (
      id, email, password_hash, name, address, city, lat, lng,
      diet, allergens_json, default_budget, is_eval_user, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    user.id,
    user.email,
    hashPassword(generateId('ext')),
    user.name,
    user.address,
    user.city,
    user.lat,
    user.lng,
    user.diet,
    JSON.stringify(user.allergens),
    user.default_budget,
    user.is_eval_user ? 1 : 0,
    user.created_at,
  );
}

export function issueTokenForUser(userId: string, label = 'session'): string {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  const user = rowToUser(row);
  const token = signUserToken(user);
  const tokenHash = hashToken(token);
  db.prepare('INSERT OR REPLACE INTO auth_tokens (token_hash, user_id, label, created_at) VALUES (?, ?, ?, ?)').run(
    tokenHash,
    userId,
    label,
    new Date().toISOString(),
  );
  return token;
}

export function getUserByBearerToken(rawToken: string | undefined): User | null {
  if (!rawToken) return null;
  const db = getDb();

  // Prefer DB record when present (reflects latest profile updates)
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(`
      SELECT u.*
      FROM auth_tokens t
      JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = ?
    `)
    .get(tokenHash) as Record<string, unknown> | undefined;
  if (row) return rowToUser(row);

  // Fallback to stateless HMAC verification for cross-instance serverless safety
  const verified = verifySignedUserToken(rawToken);
  if (verified) {
    ensureUserInDb(verified);
    return verified;
  }
  return null;
}

export function extractBearerToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (!auth) return undefined;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : undefined;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const user = getUserByBearerToken(token);
  if (!user) {
    res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Valid Bearer token required in Authorization header.',
      },
    });
    return;
  }
  req.user = user;
  req.token = token;
  next();
}

export function emailExists(rawEmail: string): boolean {
  const db = getDb();
  const email = rawEmail.trim().toLowerCase();
  return Boolean(db.prepare('SELECT id FROM users WHERE email = ?').get(email));
}

export function signupUser(input: {
  email: string;
  password: string;
  name?: string;
  address?: string;
  city?: string;
  diet?: string;
  allergens?: string[];
  default_budget?: number;
  otp?: string;
  otp_token?: string;
}): { token: string; user: User } {
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new CommerceError('INVALID_EMAIL', 'Please provide a valid email address.', 400);
  }
  if (!input.password || input.password.length < 6) {
    throw new CommerceError('WEAK_PASSWORD', 'Password must be at least 6 characters long.', 400);
  }

  // Enforce 6-digit email OTP verification before account creation
  verifySignupOtp(email, input.otp || '', input.otp_token || '');

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    throw new CommerceError('EMAIL_EXISTS', 'An account with this email already exists.', 409);
  }

  const cityInfo = resolveCityCenter(input.city || 'Bengaluru');
  const id = generateId('usr');
  const name = input.name?.trim() || email.split('@')[0];
  const address = input.address?.trim() || cityInfo.defaultAddress;
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const budget = Math.max(50, Number(input.default_budget || 500));
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO users (
      id, email, password_hash, name, address, city, lat, lng,
      diet, allergens_json, default_budget, email_verified, is_eval_user, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
  `).run(
    id,
    email,
    hashPassword(input.password),
    name,
    address,
    cityInfo.city,
    cityInfo.lat,
    cityInfo.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    now,
  );

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
  const user = rowToUser(row);
  const token = issueTokenForUser(id, 'web');
  return { token, user };
}

export function loginUser(email: string, password: string): { token: string; user: User } {
  const db = getDb();
  const normalized = email.trim().toLowerCase();
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(normalized) as
    | Record<string, unknown>
    | undefined;

  if (!row || !verifyPassword(password, String(row.password_hash))) {
    throw new CommerceError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }

  const user = rowToUser(row);
  const token = issueTokenForUser(user.id, 'web');
  return { token, user };
}

export function createEvalUserAndToken(input: {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
  default_budget?: number;
  address?: string;
  name?: string;
}): { token: string; user_id: string; profile: User } {
  const db = getDb();
  const id = generateId('eval');
  const cityInfo = resolveCityCenter(input.city || 'Bengaluru');
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const budget = Math.max(50, Number(input.budget ?? input.default_budget ?? 500));
  const address = input.address?.trim() || cityInfo.defaultAddress;
  const email = `${id}@eval.twiggy.local`;
  const name = input.name?.trim() || `Eval User (${diet})`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO users (
      id, email, password_hash, name, address, city, lat, lng,
      diet, allergens_json, default_budget, is_eval_user, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    id,
    email,
    hashPassword(generateId('pw')),
    name,
    address,
    cityInfo.city,
    cityInfo.lat,
    cityInfo.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    now,
  );

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
  const user = rowToUser(row);
  const token = issueTokenForUser(id, 'eval');
  return { token, user_id: id, profile: user };
}

export function updateUserProfile(
  userId: string,
  updates: {
    name?: string;
    address?: string;
    city?: string;
    diet?: string;
    allergens?: string[];
    default_budget?: number;
  },
): User {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  if (!row) throw new CommerceError('USER_NOT_FOUND', 'User not found.', 404);
  const current = rowToUser(row);

  const cityInfo = updates.city ? resolveCityCenter(updates.city) : { city: current.city, lat: current.lat, lng: current.lng, defaultAddress: current.address };
  const nextName = updates.name?.trim() || current.name;
  const nextAddress = updates.address?.trim() || (updates.city && updates.city !== current.city ? cityInfo.defaultAddress : current.address);
  const nextDiet = updates.diet ? normalizeDiet(updates.diet) : current.diet;
  const nextAllergens = updates.allergens !== undefined ? normalizeAllergens(updates.allergens) : current.allergens;
  const nextBudget = updates.default_budget !== undefined ? Math.max(50, Number(updates.default_budget)) : current.default_budget;

  db.prepare(`
    UPDATE users
    SET name = ?, address = ?, city = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, default_budget = ?
    WHERE id = ?
  `).run(
    nextName,
    nextAddress,
    cityInfo.city,
    cityInfo.lat,
    cityInfo.lng,
    nextDiet,
    JSON.stringify(nextAllergens),
    nextBudget,
    userId,
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  return rowToUser(updated);
}

export function listDemoUsers(): Array<{ email: string; name: string; city: string; diet: string; allergens: string[]; default_budget: number }> {
  const db = getDb();
  const rows = db
    .prepare('SELECT email, name, city, diet, allergens_json, default_budget FROM users WHERE is_eval_user = 0 AND email LIKE ? ORDER BY id ASC')
    .all('%@twiggy.demo') as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    email: String(r.email),
    name: String(r.name),
    city: String(r.city),
    diet: String(r.diet),
    allergens: JSON.parse(String(r.allergens_json || '[]')),
    default_budget: Number(r.default_budget),
  }));
}

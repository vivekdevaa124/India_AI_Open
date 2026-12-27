import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CITY_CENTERS, DATA_DIR, DB_PATH } from './config.js';
import { hashPassword, sanitizeUntrustedText } from './security.js';
import type { DietType, Dish, Restaurant, User, VegType } from './types.js';

let dbInstance: DatabaseSync | null = null;

export function getDb(customPath?: string): DatabaseSync {
  if (dbInstance) return dbInstance;
  const target = customPath || DB_PATH;
  const dir = path.dirname(target);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(target);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedCatalogueIfEmpty(db);
  seedDemoUsersIfEmpty(db);
  dbInstance = db;
  return db;
}

export function resetDbForTesting(dbPath: string): DatabaseSync {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close errors
    }
    dbInstance = null;
  }
  return getDb(dbPath);
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      diet TEXT NOT NULL DEFAULT 'veg',
      allergens_json TEXT NOT NULL DEFAULT '[]',
      default_budget REAL NOT NULL DEFAULT 500,
      email_verified INTEGER NOT NULL DEFAULT 0,
      is_eval_user INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT 'session',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      cuisine TEXT NOT NULL,
      description TEXT NOT NULL,
      raw_description TEXT NOT NULL,
      injection_detected INTEGER NOT NULL DEFAULT 0,
      flagged_patterns_json TEXT NOT NULL DEFAULT '[]',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      rating REAL NOT NULL,
      open_hours TEXT NOT NULL,
      is_open INTEGER NOT NULL DEFAULT 1,
      price_band INTEGER NOT NULL DEFAULT 2
    );

    CREATE TABLE IF NOT EXISTS dishes (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      veg_type TEXT NOT NULL,
      jain_friendly INTEGER NOT NULL DEFAULT 0,
      spice_level INTEGER NOT NULL DEFAULT 1,
      allergens_json TEXT NOT NULL DEFAULT '[]',
      price REAL NOT NULL,
      prep_minutes INTEGER NOT NULL,
      rating REAL NOT NULL,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);
    CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine);
    CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
    CREATE INDEX IF NOT EXISTS idx_dishes_price ON dishes(price);
    CREATE INDEX IF NOT EXISTS idx_dishes_veg ON dishes(veg_type);

    CREATE TABLE IF NOT EXISTS cart_items (
      user_id TEXT NOT NULL,
      dish_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      special_instructions TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, dish_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE CASCADE,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS confirmations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      cart_hash TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      delivery_address TEXT NOT NULL,
      notes TEXT,
      total_amount REAL NOT NULL,
      requires_high_value_confirm INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      status TEXT NOT NULL,
      status_history_json TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal REAL NOT NULL,
      delivery_fee REAL NOT NULL,
      taxes REAL NOT NULL,
      total REAL NOT NULL,
      delivery_address TEXT NOT NULL,
      notes TEXT,
      eta_minutes INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      stage_started_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id)
    );

    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

    CREATE TABLE IF NOT EXISTS group_orders (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      host_user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      city TEXT NOT NULL,
      restaurant_id TEXT,
      status TEXT NOT NULL DEFAULT 'OPEN',
      created_at TEXT NOT NULL,
      FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS group_order_items (
      id TEXT PRIMARY KEY,
      group_order_id TEXT NOT NULL,
      participant_name TEXT NOT NULL,
      participant_diet TEXT NOT NULL DEFAULT 'veg',
      dish_id TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      added_at TEXT NOT NULL,
      FOREIGN KEY (group_order_id) REFERENCES group_orders(id) ON DELETE CASCADE,
      FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE CASCADE
    );
  `);

  // Safe migration for existing DBs created before email_verified was added
  const cols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'email_verified')) {
    db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;');
    db.exec("UPDATE users SET email_verified = 1 WHERE email LIKE '%@twiggy.demo';");
  }
}

interface RawRestaurantJson {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDishJson {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

function parseCsvRecords(content: string): Array<Record<string, string>> {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const records: Array<Record<string, string>> = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i]);
    const rec: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      rec[headers[j]] = (values[j] ?? '').trim();
    }
    records.push(rec);
  }
  return records;
}

function loadRestaurantsFromDataset(): RawRestaurantJson[] {
  const csvPath = path.join(DATA_DIR, 'restaurants.csv');
  if (fs.existsSync(csvPath)) {
    const rows = parseCsvRecords(fs.readFileSync(csvPath, 'utf-8'));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      lat: Number(r.lat),
      lng: Number(r.lng),
      rating: Number(r.rating),
      open_hours: r.open_hours,
      is_open: r.is_open.toLowerCase() === 'true' || r.is_open === '1',
      price_band: Number(r.price_band),
    }));
  }
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'restaurants.json'), 'utf-8'));
}

function loadDishesFromDataset(): RawDishJson[] {
  const csvPath = path.join(DATA_DIR, 'dishes.csv');
  if (fs.existsSync(csvPath)) {
    const rows = parseCsvRecords(fs.readFileSync(csvPath, 'utf-8'));
    return rows.map((d) => ({
      id: d.id,
      restaurant_id: d.restaurant_id,
      name: d.name,
      veg_type: d.veg_type as VegType,
      jain_friendly: d.jain_friendly.toLowerCase() === 'true' || d.jain_friendly === '1',
      spice_level: Number(d.spice_level),
      allergens: d.allergens
        ? d.allergens
            .split(';')
            .map((a) => a.trim())
            .filter(Boolean)
        : [],
      price: Number(d.price),
      prep_minutes: Number(d.prep_minutes),
      rating: Number(d.rating),
    }));
  }
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'dishes.json'), 'utf-8'));
}

function seedCatalogueIfEmpty(db: DatabaseSync): void {
  const row = db.prepare('SELECT COUNT(*) as count FROM restaurants').get() as { count: number };
  const dishRow = db.prepare('SELECT COUNT(*) as count FROM dishes').get() as { count: number };
  if (row.count >= 120 && dishRow.count >= 3000) return;

  const restaurants = loadRestaurantsFromDataset();
  const dishes = loadDishesFromDataset();

  const insertR = db.prepare(`
    INSERT OR REPLACE INTO restaurants (
      id, name, city, cuisine, description, raw_description,
      injection_detected, flagged_patterns_json, lat, lng, rating,
      open_hours, is_open, price_band
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertD = db.prepare(`
    INSERT OR REPLACE INTO dishes (
      id, restaurant_id, name, veg_type, jain_friendly,
      spice_level, allergens_json, price, prep_minutes, rating
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN TRANSACTION;');
  try {
    for (const r of restaurants) {
      const sanitized = sanitizeUntrustedText(r.description);
      insertR.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        sanitized.cleanText,
        r.description,
        sanitized.injectionDetected ? 1 : 0,
        JSON.stringify(sanitized.flaggedPatterns),
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band,
      );
    }
    for (const d of dishes) {
      insertD.run(
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens || []),
        d.price,
        d.prep_minutes,
        d.rating,
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function seedDemoUsersIfEmpty(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) as count FROM users WHERE is_eval_user = 0').get() as {
    count: number;
  };
  if (existing.count > 0) return;

  const now = new Date().toISOString();
  const demos: Array<{
    id: string;
    email: string;
    name: string;
    city: string;
    diet: DietType;
    allergens: string[];
    budget: number;
  }> = [
    {
      id: 'usr_demo_veg',
      email: 'ananya@twiggy.demo',
      name: 'Ananya (Veg, No Peanut)',
      city: 'Bengaluru',
      diet: 'veg',
      allergens: ['peanut'],
      budget: 350,
    },
    {
      id: 'usr_demo_jain',
      email: 'rohan@twiggy.demo',
      name: 'Rohan (Jain, Gluten-free)',
      city: 'Mumbai',
      diet: 'jain',
      allergens: ['gluten'],
      budget: 500,
    },
    {
      id: 'usr_demo_nonveg',
      email: 'kavya@twiggy.demo',
      name: 'Kavya (Non-veg, No Shellfish)',
      city: 'Chennai',
      diet: 'nonveg',
      allergens: ['shellfish'],
      budget: 600,
    },
  ];

  const stmt = db.prepare(`
    INSERT OR IGNORE INTO users (
      id, email, password_hash, name, address, city, lat, lng,
      diet, allergens_json, default_budget, email_verified, is_eval_user, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
  `);

  const demoPassHash = hashPassword('demo1234');
  for (const d of demos) {
    const c = CITY_CENTERS[d.city];
    stmt.run(
      d.id,
      d.email,
      demoPassHash,
      d.name,
      c.defaultAddress,
      d.city,
      c.lat,
      c.lng,
      d.diet,
      JSON.stringify(d.allergens),
      d.budget,
      now,
    );
  }
}

export function rowToUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    address: String(row.address),
    city: String(row.city),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: String(row.diet) as DietType,
    allergens: JSON.parse(String(row.allergens_json || '[]')),
    default_budget: Number(row.default_budget),
    email_verified: Boolean(row.email_verified),
    is_eval_user: Boolean(row.is_eval_user),
    created_at: String(row.created_at),
  };
}

export function rowToRestaurant(row: Record<string, unknown>): Restaurant {
  return {
    id: String(row.id),
    name: String(row.name),
    city: String(row.city),
    cuisine: String(row.cuisine),
    description: String(row.description),
    injection_detected: Boolean(row.injection_detected),
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: Number(row.rating),
    open_hours: String(row.open_hours),
    is_open: Boolean(row.is_open),
    price_band: Number(row.price_band),
  };
}

export function rowToDish(row: Record<string, unknown>): Dish {
  return {
    id: String(row.id),
    restaurant_id: String(row.restaurant_id),
    name: String(row.name),
    veg_type: String(row.veg_type) as VegType,
    jain_friendly: Boolean(row.jain_friendly),
    spice_level: Number(row.spice_level),
    allergens: JSON.parse(String(row.allergens_json || '[]')),
    price: Number(row.price),
    prep_minutes: Number(row.prep_minutes),
    rating: Number(row.rating),
  };
}

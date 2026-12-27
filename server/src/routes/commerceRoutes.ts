import { Router, type Response } from 'express';
import { requireAuth, type AuthedRequest } from '../auth.js';
import {
  addToCart,
  advanceOrderStatus,
  cancelOrder,
  clearCart,
  getCart,
  getContextualSuggestions,
  getMenu,
  getOrderById,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  updateCartItemQuantity,
} from '../commerce.js';
import { CITY_CENTERS } from '../config.js';
import { getDb } from '../db.js';
import { CommerceError } from '../guardrails.js';

export const commerceRoutes = Router();

function sendError(res: Response, err: unknown): void {
  if (err instanceof CommerceError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details || null },
    });
    return;
  }
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Unexpected server error.' },
  });
}

commerceRoutes.get('/meta', (_req, res) => {
  const db = getDb();
  const cuisines = (db.prepare('SELECT DISTINCT cuisine FROM restaurants ORDER BY cuisine ASC').all() as Array<{ cuisine: string }>).map((r) => r.cuisine);
  const stats = db.prepare('SELECT COUNT(*) as restaurants, SUM(CASE WHEN is_open = 1 THEN 1 ELSE 0 END) as open_restaurants, SUM(CASE WHEN injection_detected = 1 THEN 1 ELSE 0 END) as sanitized_injections FROM restaurants').get() as Record<string, number>;
  const dishes = db.prepare('SELECT COUNT(*) as count FROM dishes').get() as { count: number };
  res.json({
    cities: Object.keys(CITY_CENTERS),
    cuisines,
    stats: {
      restaurants: stats.restaurants,
      open_restaurants: stats.open_restaurants,
      sanitized_injections: stats.sanitized_injections,
      dishes: dishes.count,
    },
  });
});

commerceRoutes.get('/restaurants', requireAuth, (req: AuthedRequest, res) => {
  try {
    const q = req.query;
    const result = searchRestaurants(req.user!, {
      city: q.city ? String(q.city) : undefined,
      cuisine: q.cuisine ? String(q.cuisine) : undefined,
      query: q.query ? String(q.query) : undefined,
      veg_only: q.veg_only === 'true',
      jain_only: q.jain_only === 'true',
      max_price: q.max_price ? Number(q.max_price) : undefined,
      min_rating: q.min_rating ? Number(q.min_rating) : undefined,
      max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      spice_min: q.spice_min ? Number(q.spice_min) : undefined,
      spice_max: q.spice_max ? Number(q.spice_max) : undefined,
      open_only: q.open_only === 'true',
      sort_by: q.sort_by ? (String(q.sort_by) as 'rating' | 'eta' | 'price' | 'relevance') : undefined,
      limit: q.limit ? Number(q.limit) : 120,
    });
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.get('/restaurants/:id/menu', requireAuth, (req: AuthedRequest, res) => {
  try {
    const q = req.query;
    const result = getMenu(req.user!, {
      restaurant_id: String(req.params.id),
      veg_only: q.veg_only === 'true',
      jain_only: q.jain_only === 'true',
      max_price: q.max_price ? Number(q.max_price) : undefined,
      spice_min: q.spice_min ? Number(q.spice_min) : undefined,
      spice_max: q.spice_max ? Number(q.spice_max) : undefined,
      safe_for_profile_only: q.safe_for_profile_only === 'true',
      query: q.query ? String(q.query) : undefined,
    });
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.get('/suggestions', requireAuth, (req: AuthedRequest, res) => {
  try {
    const hour = req.query.hour !== undefined ? Number(req.query.hour) : undefined;
    const weather = req.query.weather ? String(req.query.weather) : undefined;
    res.json(getContextualSuggestions(req.user!, { hour, weather }));
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.get('/cart', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json({ cart: getCart(req.user!) });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.post('/cart/items', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(addToCart(req.user!, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.patch('/cart/items/:dishId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const qty = Number(req.body?.quantity);
    res.json(updateCartItemQuantity(req.user!, String(req.params.dishId), qty));
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.delete('/cart', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json({ cart: clearCart(req.user!) });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.post('/orders/preview', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(previewOrder(req.user!, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.post('/orders', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.status(201).json(placeOrder(req.user!, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.get('/orders', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json({ orders: listOrders(req.user!) });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.get('/orders/:id', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json({ order: getOrderById(req.user!, String(req.params.id)) });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.post('/orders/:id/advance', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json({ order: advanceOrderStatus(req.user!, String(req.params.id)) });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRoutes.post('/orders/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(cancelOrder(req.user!, String(req.params.id), req.body?.reason));
  } catch (err) {
    sendError(res, err);
  }
});

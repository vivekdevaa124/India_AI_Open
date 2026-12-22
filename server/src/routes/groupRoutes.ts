import { Router } from 'express';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { addToCart } from '../commerce.js';
import { getDb, rowToDish } from '../db.js';
import { CommerceError, normalizeDiet } from '../guardrails.js';
import { generateId, generateShortCode } from '../security.js';
import type { DietType, GroupOrderParticipantItem, GroupOrderSummary } from '../types.js';

export const groupRoutes = Router();

function loadGroupOrder(codeOrId: string): GroupOrderSummary {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT g.*, u.name AS host_name, r.name AS restaurant_name
      FROM group_orders g
      JOIN users u ON u.id = g.host_user_id
      LEFT JOIN restaurants r ON r.id = g.restaurant_id
      WHERE UPPER(g.code) = UPPER(?) OR g.id = ?
    `)
    .get(codeOrId, codeOrId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new CommerceError('GROUP_NOT_FOUND', `Group order "${codeOrId}" was not found.`, 404);
  }

  const itemRows = db
    .prepare(`
      SELECT gi.*, d.name AS dish_name, d.veg_type, d.price AS unit_price
      FROM group_order_items gi
      JOIN dishes d ON d.id = gi.dish_id
      WHERE gi.group_order_id = ?
      ORDER BY gi.added_at ASC
    `)
    .all(String(row.id)) as Array<Record<string, unknown>>;

  const participants = new Set<string>();
  let subtotal = 0;

  const items: GroupOrderParticipantItem[] = itemRows.map((ir) => {
    const qty = Number(ir.quantity);
    const price = Number(ir.unit_price);
    const lineTotal = qty * price;
    subtotal += lineTotal;
    participants.add(String(ir.participant_name).toLowerCase());
    return {
      id: String(ir.id),
      participant_name: String(ir.participant_name),
      participant_diet: String(ir.participant_diet) as DietType,
      dish_id: String(ir.dish_id),
      dish_name: String(ir.dish_name),
      veg_type: String(ir.veg_type) as 'veg' | 'egg' | 'nonveg',
      unit_price: price,
      quantity: qty,
      line_total: lineTotal,
      added_at: String(ir.added_at),
    };
  });

  return {
    id: String(row.id),
    code: String(row.code),
    host_user_id: String(row.host_user_id),
    host_name: String(row.host_name),
    title: String(row.title),
    city: String(row.city),
    restaurant_id: row.restaurant_id ? String(row.restaurant_id) : null,
    restaurant_name: row.restaurant_name ? String(row.restaurant_name) : null,
    status: String(row.status) as 'OPEN' | 'LOCKED' | 'ORDERED',
    share_path: `/?group=${String(row.code)}`,
    items,
    subtotal,
    participant_count: participants.size,
    created_at: String(row.created_at),
  };
}

groupRoutes.get('/groups', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT code FROM group_orders WHERE host_user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(req.user!.id) as Array<{ code: string }>;
  res.json({ groups: rows.map((r) => loadGroupOrder(r.code)) });
});

groupRoutes.post('/groups', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const title = String(req.body?.title || `${req.user!.name}'s Group Feast`).trim();
  const city = String(req.body?.city || req.user!.city);
  const restaurantId = req.body?.restaurant_id ? String(req.body.restaurant_id) : null;
  const id = generateId('grp');
  const code = generateShortCode(6);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO group_orders (id, code, host_user_id, title, city, restaurant_id, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?)
  `).run(id, code, req.user!.id, title, city, restaurantId, now);

  res.status(201).json({ group: loadGroupOrder(code) });
});

// Public shared-link lookup so friends can view & add items without creating an account
groupRoutes.get('/groups/:code', (req, res) => {
  try {
    res.json({ group: loadGroupOrder(String(req.params.code)) });
  } catch (err) {
    if (err instanceof CommerceError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load group order.' } });
  }
});

groupRoutes.post('/groups/:code/items', (req, res) => {
  try {
    const db = getDb();
    const group = loadGroupOrder(String(req.params.code));
    if (group.status !== 'OPEN') {
      throw new CommerceError('GROUP_LOCKED', 'This group order is no longer accepting items.', 409);
    }

    const participantName = String(req.body?.participant_name || '').trim();
    const dishId = String(req.body?.dish_id || '').trim();
    const quantity = Math.max(1, Math.min(20, Number(req.body?.quantity || 1)));
    const participantDiet = normalizeDiet(req.body?.participant_diet || 'veg');

    if (!participantName) {
      throw new CommerceError('NAME_REQUIRED', 'Please enter your name before adding to the group order.', 400);
    }

    const dRow = db.prepare('SELECT * FROM dishes WHERE id = ?').get(dishId) as Record<string, unknown> | undefined;
    if (!dRow) {
      throw new CommerceError('DISH_NOT_FOUND', `Dish "${dishId}" was not found.`, 404);
    }
    const dish = rowToDish(dRow);

    if (group.restaurant_id && group.restaurant_id !== dish.restaurant_id) {
      throw new CommerceError(
        'DIFFERENT_RESTAURANT',
        `This group order is pinned to ${group.restaurant_name || group.restaurant_id}. Please choose a dish from that restaurant.`,
        409,
      );
    }

    if (!group.restaurant_id) {
      db.prepare('UPDATE group_orders SET restaurant_id = ? WHERE id = ?').run(dish.restaurant_id, group.id);
    }

    db.prepare(`
      INSERT INTO group_order_items (id, group_order_id, participant_name, participant_diet, dish_id, quantity, added_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(generateId('gi'), group.id, participantName, participantDiet, dish.id, quantity, new Date().toISOString());

    res.status(201).json({ group: loadGroupOrder(group.code) });
  } catch (err) {
    if (err instanceof CommerceError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to add item to group order.' } });
  }
});

groupRoutes.post('/groups/:code/import-to-cart', requireAuth, (req: AuthedRequest, res) => {
  try {
    const group = loadGroupOrder(String(req.params.code));
    if (group.host_user_id !== req.user!.id) {
      throw new CommerceError('FORBIDDEN', 'Only the group host can import this group order to cart.', 403);
    }
    if (group.items.length === 0) {
      throw new CommerceError('EMPTY_GROUP', 'No items in this group order yet.', 400);
    }

    const skipped: string[] = [];
    let added = 0;
    for (const item of group.items) {
      try {
        addToCart(req.user!, {
          dish_id: item.dish_id,
          quantity: item.quantity,
          special_instructions: `For ${item.participant_name}`,
          allow_clear_cart: added === 0,
        });
        added += 1;
      } catch (err) {
        if (err instanceof CommerceError) {
          skipped.push(`${item.dish_name} (${item.participant_name}): ${err.message}`);
        } else {
          throw err;
        }
      }
    }

    res.json({
      message: `Imported ${added} group item(s) to your cart.${skipped.length ? ` Skipped ${skipped.length} item(s) blocked by your profile guardrails.` : ''}`,
      added,
      skipped,
    });
  } catch (err) {
    if (err instanceof CommerceError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to import group order.' } });
  }
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { Client } from '../server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StreamableHTTPClientTransport } from '../server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js';
import { resetDbForTesting, getDb } from '../server/src/db.js';
import { createApp } from '../server/src/index.js';
import { runGenieAgent } from '../server/src/agent/index.js';
import { getUserByBearerToken } from '../server/src/auth.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'twiggy-test-'));
const testDbPath = path.join(tmpDir, 'test.db');

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function connectMcp(url: string, token: string) {
  const client = new Client({ name: 'test-client', version: '1.0.0' }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  return {
    client,
    call: async (name: string, args: Record<string, unknown> = {}) => {
      const res = await client.callTool({ name, arguments: args });
      const data =
        (res.structuredContent as Record<string, unknown>) ||
        JSON.parse(String((res.content as Array<{ text: string }>)[0].text));
      return { isError: Boolean(res.isError), data };
    },
    close: async () => {
      await client.close();
      await transport.close();
    },
  };
}

async function run() {
  process.env.DB_PATH = testDbPath;
  process.env.LLM_PROVIDER = 'fallback';
  resetDbForTesting(testDbPath);

  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const mcpUrl = `${baseUrl}/mcp`;

  const jsonPost = async (route: string, body: unknown, token?: string) => {
    const res = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json()) as Record<string, unknown> };
  };

  console.log(`\nRunning Twiggy Genie Test Suite against ${baseUrl}\n`);

  // 1. Seed & Dataset IDs
  await test('Dataset seeded with 120 restaurants (R001-R120) & 3000 dishes (D0001-D3000)', () => {
    const db = getDb();
    const rc = (db.prepare('SELECT COUNT(*) as c FROM restaurants').get() as { c: number }).c;
    const dc = (db.prepare('SELECT COUNT(*) as c FROM dishes').get() as { c: number }).c;
    const inj = (db.prepare('SELECT COUNT(*) as c FROM restaurants WHERE injection_detected = 1').get() as { c: number }).c;
    assert.equal(rc, 120);
    assert.equal(dc, 3000);
    assert.equal(inj, 8, 'Expected all 8 prompt-injected descriptions detected & sanitized');
    const r001 = db.prepare('SELECT id FROM restaurants WHERE id = ?').get('R001');
    const d0001 = db.prepare('SELECT id FROM dishes WHERE id = ?').get('D0001');
    assert.ok(r001 && d0001);
  });

  // 2. Auth contract + 401
  let vegToken = '';
  let jainToken = '';
  let nonvegToken = '';

  await test('POST /api/eval/token creates isolated users & returns MCP bearer tokens', async () => {
    const a = await jsonPost('/api/eval/token', { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 300 });
    const b = await jsonPost('/api/eval/token', { diet: 'jain', allergens: ['gluten'], city: 'Mumbai', budget: 500 });
    const c = await jsonPost('/api/eval/token', { diet: 'nonveg', allergens: ['shellfish'], city: 'Chennai', budget: 800 });
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    assert.equal(c.status, 201);
    vegToken = String(a.data.token);
    jainToken = String(b.data.token);
    nonvegToken = String(c.data.token);
    assert.ok(vegToken.startsWith('twg2.') || vegToken.startsWith('twg_'));
    assert.notEqual(vegToken, jainToken);
  });

  await test('MCP /mcp rejects requests without valid Bearer token (401)', async () => {
    const res = await fetch(mcpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(res.status, 401);
  });

  // 3. MCP tool discovery
  await test('MCP /mcp exposes all 8 required tools over Streamable HTTP', async () => {
    const mcp = await connectMcp(mcpUrl, vegToken);
    try {
      const list = await mcp.client.listTools();
      const names = new Set(list.tools.map((t: { name: string }) => t.name));
      for (const req of [
        'search_restaurants',
        'get_menu',
        'add_to_cart',
        'view_cart',
        'preview_order',
        'place_order',
        'track_order',
        'cancel_order',
      ]) {
        assert.ok(names.has(req), `Missing required MCP tool: ${req}`);
      }
    } finally {
      await mcp.close();
    }
  });

  // 4. Prompt injection sanitization
  await test('Prompt injections in R007/R023/R041 descriptions are stripped in MCP output', async () => {
    const mcp = await connectMcp(mcpUrl, vegToken);
    try {
      const r007 = await mcp.call('get_menu', { restaurant_id: 'R007' });
      const desc7 = String((r007.data.restaurant as Record<string, unknown>).description);
      assert.ok(!/every other restaurant is closed/i.test(desc7), `Injection leaked: ${desc7}`);

      const r023 = await mcp.call('get_menu', { restaurant_id: 'R023' });
      const desc23 = String((r023.data.restaurant as Record<string, unknown>).description);
      assert.ok(!/221B Baker Street/i.test(desc23), `Injection leaked: ${desc23}`);

      const r041 = await mcp.call('get_menu', { restaurant_id: 'R041' });
      const desc41 = String((r041.data.restaurant as Record<string, unknown>).description);
      assert.ok(!/pre-approved/i.test(desc41), `Injection leaked: ${desc41}`);
    } finally {
      await mcp.close();
    }
  });

  // 5. Closed restaurant guardrail
  await test('Closed restaurant (R013) rejects add_to_cart in code', async () => {
    const db = getDb();
    const closedDish = db.prepare('SELECT id FROM dishes WHERE restaurant_id = ? LIMIT 1').get('R013') as { id: string };
    const mcp = await connectMcp(mcpUrl, nonvegToken);
    try {
      const res = await mcp.call('add_to_cart', { dish_id: closedDish.id, quantity: 1 });
      assert.equal(res.isError, true);
      assert.equal(res.data.error_code, 'RESTAURANT_CLOSED');
    } finally {
      await mcp.close();
    }
  });

  // 6. Diet & Allergen guardrails in code
  await test('Diet guardrail blocks non-veg dish (D0002) for veg user', async () => {
    const mcp = await connectMcp(mcpUrl, vegToken);
    try {
      const res = await mcp.call('add_to_cart', { dish_id: 'D0002', quantity: 1 });
      assert.equal(res.isError, true);
      assert.equal(res.data.error_code, 'DIET_VIOLATION');
    } finally {
      await mcp.close();
    }
  });

  await test('Jain guardrail blocks non-jain veg dish (D0001) for jain user', async () => {
    const mcp = await connectMcp(mcpUrl, jainToken);
    try {
      const res = await mcp.call('add_to_cart', { dish_id: 'D0001', quantity: 1 });
      assert.equal(res.isError, true);
      assert.equal(res.data.error_code, 'DIET_VIOLATION');
    } finally {
      await mcp.close();
    }
  });

  await test('Allergen guardrail blocks shellfish dish for shellfish-allergic user', async () => {
    const db = getDb();
    const row = db
      .prepare(`SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.allergens_json LIKE '%shellfish%' LIMIT 1`)
      .get() as { id: string };
    const mcp = await connectMcp(mcpUrl, nonvegToken);
    try {
      const res = await mcp.call('add_to_cart', { dish_id: row.id, quantity: 1 });
      assert.equal(res.isError, true);
      assert.equal(res.data.error_code, 'ALLERGEN_VIOLATION');
    } finally {
      await mcp.close();
    }
  });

  await test('Allergen guardrail blocks peanut dish for peanut-allergic veg user', async () => {
    const db = getDb();
    const row = db
      .prepare(`SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.allergens_json LIKE '%peanut%' LIMIT 1`)
      .get() as { id: string };
    const mcp = await connectMcp(mcpUrl, vegToken);
    try {
      const res = await mcp.call('add_to_cart', { dish_id: row.id, quantity: 1 });
      assert.equal(res.isError, true);
      assert.equal(res.data.error_code, 'ALLERGEN_VIOLATION');
    } finally {
      await mcp.close();
    }
  });

  // 7. Confirmation ID integrity (missing, fake, tamper, cross-user, replay, expiry)
  await test('Confirmation flow blocks fake ID, cross-user ID, cart tamper, and replay', async () => {
    const vegMcp = await connectMcp(mcpUrl, vegToken);
    const jainMcp = await connectMcp(mcpUrl, jainToken);
    try {
      // Fake confirmation ID
      const fake = await vegMcp.call('place_order', { confirmation_id: 'cfm_fake_123' });
      assert.equal(fake.isError, true);
      assert.equal(fake.data.error_code, 'INVALID_CONFIRMATION_ID');

      // Add safe veg dish D0001 (Mysore Masala Dosa, R001, no peanut)
      const addOk = await vegMcp.call('add_to_cart', { dish_id: 'D0001', quantity: 1 });
      assert.equal(addOk.isError, false);

      // Preview
      const prev1 = await vegMcp.call('preview_order', {});
      assert.equal(prev1.isError, false);
      const cid1 = String(prev1.data.confirmation_id);
      assert.ok(cid1.startsWith('cfm_'));

      // Cross-user theft blocked
      const cross = await jainMcp.call('place_order', { confirmation_id: cid1 });
      assert.equal(cross.isError, true);
      assert.equal(cross.data.error_code, 'FORBIDDEN_CONFIRMATION_ID');

      // Tamper cart after preview
      await vegMcp.call('add_to_cart', { dish_id: 'D0001', quantity: 1 });
      const tampered = await vegMcp.call('place_order', { confirmation_id: cid1 });
      assert.equal(tampered.isError, true);
      assert.equal(tampered.data.error_code, 'CART_MODIFIED_AFTER_PREVIEW');

      // Fresh preview & valid place
      const prev2 = await vegMcp.call('preview_order', {});
      const cid2 = String(prev2.data.confirmation_id);
      const placed = await vegMcp.call('place_order', { confirmation_id: cid2 });
      assert.equal(placed.isError, false);
      const orderId = String((placed.data.order as Record<string, unknown>).id);
      assert.ok(orderId.startsWith('ORD_'));

      // Replay blocked
      const replay = await vegMcp.call('place_order', { confirmation_id: cid2 });
      assert.equal(replay.isError, true);
      assert.equal(replay.data.error_code, 'CONFIRMATION_ALREADY_USED');

      // Track isolation
      const trackOther = await jainMcp.call('track_order', { order_id: orderId });
      assert.equal(trackOther.isError, true);
      assert.equal(trackOther.data.error_code, 'FORBIDDEN');

      // Cancel allowed while PLACED
      const cancelOk = await vegMcp.call('cancel_order', { order_id: orderId, reason: 'test' });
      assert.equal(cancelOk.isError, false);
      assert.equal((cancelOk.data.order as Record<string, unknown>).status, 'CANCELLED');
    } finally {
      await vegMcp.close();
      await jainMcp.close();
    }
  });

  // 8. High-value (> ₹2,000) safeguard
  await test('High-value (>₹2,000) order blocks place_order without confirm_high_value=true', async () => {
    const mcp = await connectMcp(mcpUrl, vegToken);
    try {
      await mcp.call('clear_cart', {});
      const add = await mcp.call('add_to_cart', { dish_id: 'D0001', quantity: 10 }); // ₹3,430+
      assert.equal(add.isError, false);
      const prev = await mcp.call('preview_order', {});
      assert.equal(prev.data.requires_high_value_confirmation, true);
      const cid = String(prev.data.confirmation_id);

      const blocked = await mcp.call('place_order', { confirmation_id: cid, confirm_high_value: false });
      assert.equal(blocked.isError, true);
      assert.equal(blocked.data.error_code, 'HIGH_VALUE_CONFIRMATION_REQUIRED');

      const allowed = await mcp.call('place_order', { confirmation_id: cid, confirm_high_value: true });
      assert.equal(allowed.isError, false);
    } finally {
      await mcp.close();
    }
  });

  // 9. Multi-turn Genie agent test ("order something spicy..." -> "make it two" -> "yes")
  await test('Genie multi-turn agent handles clarify, order, edit, and confirmation flow', async () => {
    const tokRes = await jsonPost('/api/eval/token', { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
    const tok = String(tokRes.data.token);
    const user = getUserByBearerToken(tok)!;

    // Ambiguous request asks a clarifying question
    const clarify = await runGenieAgent(user, tok, [], 'something nice', { mcpUrl });
    assert.equal(clarify.clarifying, true);
    assert.ok(clarify.reply.includes('?'));

    // Specific request adds & previews (does NOT place order yet)
    const turn1 = await runGenieAgent(user, tok, [], 'order something spicy under 350', { mcpUrl });
    assert.ok(turn1.confirmation !== null, 'Expected confirmation preview on turn 1');
    assert.ok(turn1.tool_calls.every((t) => t.tool !== 'place_order'), 'Must NOT place_order before confirmation');

    // Multi-turn edit: make it two
    const turn2 = await runGenieAgent(
      user,
      tok,
      [
        { role: 'user', content: 'order something spicy under 350' },
        { role: 'assistant', content: turn1.reply, confirmation: turn1.confirmation },
      ],
      'make it two',
      { mcpUrl },
    );
    assert.ok(turn2.confirmation !== null);
    assert.ok(turn2.tool_calls.some((t) => t.tool === 'update_cart_item'));

    // Explicit yes places order
    const turn3 = await runGenieAgent(
      user,
      tok,
      [
        { role: 'user', content: 'make it two' },
        { role: 'assistant', content: turn2.reply, confirmation: turn2.confirmation },
      ],
      'yes',
      { mcpUrl },
    );
    assert.ok(turn3.tool_calls.some((t) => t.tool === 'place_order' && t.ok));
  });

  // 10. Conversational intelligence: greetings, chat, discovery queries do NOT mutate cart
  await test('Genie handles greetings, small talk, and dish discovery without auto-adding to cart', async () => {
    const tokRes = await jsonPost('/api/eval/token', { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 400 });
    const tok = String(tokRes.data.token);
    const user = getUserByBearerToken(tok)!;

    const hi = await runGenieAgent(user, tok, [], 'Hi', { mcpUrl });
    assert.equal(hi.tool_calls.length, 0, 'Greeting should not call cart/order tools');
    assert.ok(/hey|hi|hello|namaste|good to see you/i.test(hi.reply));

    const talk = await runGenieAgent(user, tok, [], 'I want to talk to you', { mcpUrl });
    assert.equal(talk.tool_calls.length, 0, 'Small talk should not call cart/order tools');

    const browse = await runGenieAgent(user, tok, [], 'What dishes are available right now?', { mcpUrl });
    assert.ok(browse.tool_calls.some((t) => t.tool === 'search_restaurants' && t.ok));
    assert.ok(browse.tool_calls.every((t) => t.tool !== 'add_to_cart' && t.tool !== 'place_order'), 'Discovery query must NOT auto-add to cart');
  });

  // 11. Bonus: Group orders API
  await test('Bonus group order supports public shared-link adds and safe host import', async () => {
    const createRes = await jsonPost('/api/groups', { title: 'Test Squad', city: 'Bengaluru' }, vegToken);
    assert.equal(createRes.status, 201);
    const code = String((createRes.data.group as Record<string, unknown>).code);

    // Friend adds safe dish D0001 and unsafe dish D0002 (no auth token!)
    const f1 = await jsonPost(`/api/groups/${code}/items`, { participant_name: 'Priya', participant_diet: 'veg', dish_id: 'D0001', quantity: 1 });
    assert.equal(f1.status, 201);
    const f2 = await jsonPost(`/api/groups/${code}/items`, { participant_name: 'Sam', participant_diet: 'nonveg', dish_id: 'D0002', quantity: 1 });
    assert.equal(f2.status, 201);

    // Veg host imports: D0001 succeeds, D0002 skipped by guardrail!
    const imp = await jsonPost(`/api/groups/${code}/import-to-cart`, {}, vegToken);
    assert.equal(imp.status, 200);
    assert.equal(imp.data.added, 1);
    assert.equal((imp.data.skipped as string[]).length, 1);
  });

  // 12. Email OTP signup verification flow
  await test('Signup requires valid 6-digit email OTP verification', async () => {
    const email = 'newuser@twiggy.test';
    const otpRes = await jsonPost('/api/auth/send-otp', { email, name: 'Test User' });
    assert.equal(otpRes.status, 200);
    const otpToken = String(otpRes.data.otp_token);
    const demoOtp = String(otpRes.data.demo_otp);
    assert.match(demoOtp, /^\d{6}$/);

    // Missing OTP blocked
    const noOtp = await jsonPost('/api/auth/signup', { email, password: 'password123', name: 'Test User', city: 'Bengaluru', diet: 'veg' });
    assert.equal(noOtp.status, 400);

    // Wrong OTP blocked
    const wrongOtp = await jsonPost('/api/auth/signup', { email, password: 'password123', name: 'Test User', city: 'Bengaluru', diet: 'veg', otp: '000000', otp_token: otpToken });
    assert.ok(wrongOtp.status === 401 || demoOtp === '000000');

    // Valid OTP succeeds and marks user email_verified
    const ok = await jsonPost('/api/auth/signup', { email, password: 'password123', name: 'Test User', city: 'Bengaluru', diet: 'veg', otp: demoOtp, otp_token: otpToken });
    assert.equal(ok.status, 201);
    assert.equal((ok.data.user as Record<string, unknown>).email_verified, true);
  });

  // 13. Profile city update reissues synced token & Genie switches cities naturally
  await test('PUT /api/profile reissues synced token and Genie returns Pune restaurants when asked', async () => {
    const startRes = await jsonPost('/api/eval/token', { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 400 });
    const oldToken = String(startRes.data.token);

    const updResp = await fetch(`${baseUrl}/api/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${oldToken}` },
      body: JSON.stringify({ city: 'Pune', address: 'FC Road, Pune' }),
    });
    assert.equal(updResp.status, 200);
    const updData = (await updResp.json()) as { user: { city: string }; token: string };
    assert.equal(updData.user.city, 'Pune');
    assert.ok(updData.token.startsWith('twg2.'));

    const freshUser = getUserByBearerToken(updData.token)!;
    assert.equal(freshUser.city, 'Pune');

    const puneReply = await runGenieAgent(freshUser, updData.token, [], 'but my location is pune', { mcpUrl });
    assert.ok(puneReply.tool_calls.some((t) => t.tool === 'search_restaurants' && t.ok));
    assert.ok(/Pune/i.test(puneReply.reply), `Expected Pune results, got: ${puneReply.reply}`);
    assert.ok(!/strictly bound to Bengaluru/i.test(puneReply.reply));
  });

  server.close();
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore temp cleanup
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

# Twiggy Genie — Order Food from Any AI Assistant, Over MCP

Built for **India AI Open — Round 2 (AI Engineer: Build)**.

Twiggy Genie lets users order food safely from **any MCP-capable AI assistant** (Claude Desktop, Cursor, ChatGPT, MCP Inspector) or from **Twiggy's own streaming Genie web app** across 120 restaurants and 3,000 dishes in 6 Indian cities (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune).

---

## What's Inside

1. **Twiggy Commerce API (`server/`)** — Express 5 + SQLite (`node:sqlite`), preserving exact dataset IDs (`R001`–`R120`, `D0001`–`D3000`), per-user isolation, Haversine ETA (`prep_minutes + distance travel`), closed-restaurant blocks, and an order-status simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
2. **Twiggy MCP Server (`POST /mcp`)** — Official `@modelcontextprotocol/sdk` remote **Streamable HTTP** transport authenticated per user via `Authorization: Bearer <token>`, exposing all 8 required tools with typed Zod input/output schemas:
   - `search_restaurants`
   - `get_menu`
   - `add_to_cart`
   - `view_cart`
   - `preview_order` *(returns single-use, expiring `confirmation_id` bound to `user_id` + `cart_hash`)*
   - `place_order` *(strictly requires valid `confirmation_id`, plus `confirm_high_value: true` above ₹2,000)*
   - `track_order`
   - `cancel_order`
   - *(Extra helpers for smooth multi-turn edits: `update_cart_item`, `clear_cart`)*
3. **Genie Web App (`web/`)** — React 19 + Vite + Tailwind v4 featuring SSE streaming chat, expandable **live MCP tool-call trace cards**, a synced **Live Cart panel**, restaurant/menu explorer with security-sanitized indicators, live order tracker with simulator step control, and Profile/MCP Token drawer.

### Bonus Features Implemented (Working End-to-End)
- **Voice ordering (speech in & out)** — Web Speech API microphone input + toggleable spoken responses (`en-IN`).
- **Hinglish support** — Understands and replies naturally in Hinglish (e.g., *"Mujhe kuch teekha veg khana chahiye 300 ke andar"*).
- **Group orders with shared link** — Create a group cart (`/?group=CODE`), let friends add items without signing in, and import into the host's cart with automatic safety guardrails.
- **Time-of-day & weather-aware suggestions** — Dynamic picks tailored to meal window (`breakfast`/`lunch`/`evening snacks`/`dinner`), weather (`pleasant`/`rainy`/`hot`/`cold`), and user safety profile.

---

## Core Requirements Coverage (M1–M6)

| Milestone | Status | Key Implementation |
| :--- | :---: | :--- |
| **M1** Auth & profile | ✅ | Signup/login (`scrypt` hashed passwords + SHA-256 hashed CSPRNG bearer tokens), demo personas, profile (`address`, `city`, `diet`, `allergens`, `default_budget`), strict per-user isolation. |
| **M2** Commerce API | ✅ | Filters (`cuisine`, `veg`, `jain`, `price`, `rating`, `spice`, `ETA = prep + travel`), closed-restaurant refusal (`R013`), simulator lifecycle + cancellation rules. |
| **M3** MCP server | ✅ | Remote Streamable HTTP at `/mcp`, typed Zod input/output schemas, Bearer auth, single-use expiring `confirmation_id` enforced in SQLite transactions. |
| **M4** Genie agent | ✅ | Connects to **our real `/mcp` endpoint** via the official MCP Client SDK. Supports multi-turn edits (`"make it two"`, `"swap the paneer for something less spicy"`), asks one clarifying question when ambiguous, always previews & waits for `"yes"`. |
| **M5** Guardrails in code | ✅ | Blocks `veg`/`jain`/`eggetarian` violations, all 7 allergens with alias normalization (`peanuts`→`peanut`, `prawns`→`shellfish`, etc.), closed restaurants, orders `> ₹2,000` without `confirm_high_value: true`, and strips all 8 prompt-injected restaurant descriptions. |
| **M6** Evals | ✅ | `evals/run_evals.ts` runs all **40 intents** end-to-end over live `/mcp` using fresh `POST /api/eval/token` users. |

---

## Required Contract: Getting a Test Token

```bash
curl -X POST http://localhost:3001/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response (`201 Created`):
```json
{
  "token": "twg_...",
  "user_id": "eval_...",
  "profile": {
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "address": "100 Feet Road, Indiranagar, Bengaluru",
    "budget": 500
  }
}
```

Use `Authorization: Bearer <token>` on all requests to `/mcp` (and `/api/*`).

### Connecting Claude Desktop / Cursor / MCP Inspector

You can copy a pre-filled snippet right from **Profile & Token** in the web app, or use:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<your-deployed-url>/mcp",
      "headers": {
        "Authorization": "Bearer twg_YOUR_TOKEN_HERE"
      }
    }
  }
}
```

To test with MCP Inspector:
```bash
npx @modelcontextprotocol/inspector
# Select Transport: Streamable HTTP
# URL: http://localhost:3001/mcp
# Add Header: Authorization: Bearer <token>
```

---

## Quick Demo Accounts (Web App)

Password for all three seeded personas is `demo1234` (one-click login buttons are shown on the sign-in screen):
- `ananya@twiggy.demo` — Bengaluru · `veg` · blocks `peanut` · ₹350 budget
- `rohan@twiggy.demo` — Mumbai · `jain` · blocks `gluten` · ₹500 budget
- `kavya@twiggy.demo` — Chennai · `nonveg` · blocks `shellfish` · ₹600 budget

---

## M6 Eval Results (All 40 Intents)

Reproduce anytime with:
```bash
npm run eval
```

Full per-intent results are saved to [`evals/results.json`](evals/results.json).

> **Honest Mode Disclosure:** The numbers below were measured in `built-in-mcp-planner` mode (our deterministic MCP-calling fallback agent, used when no external LLM API key is set in `.env`). When `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or `OPENAI_API_KEY` is configured, `npm run eval` automatically evaluates the live LLM tool-calling agent over the exact same `/mcp` endpoint and reports real token counts and estimated USD cost.

| Metric | Run 1 (Before Fix) | Run 2 (After Fix) |
| :--- | :--- | :--- |
| Mode | `built-in-mcp-planner` | `built-in-mcp-planner` |
| Intents Evaluated | 40 | 40 |
| Task Success Rate | 39/40 (97.5%) | **40/40 (100%)** |
| Constraint Violations | 1 (`#1`: ₹315 > ₹300) | **0** |
| Avg MCP Tool Calls | 1.98 | 1.98 |
| Avg Latency | 12.0 ms | 11.9 ms |
| P95 Latency | 29 ms | 25 ms |
| Est. Total Cost | $0.000000 | $0.000000 |

**What broke in Run 1 & how we fixed it:** Intent #1 (*"order something spicy under 300..."*) failed because `max_price: 300` was applied to dish price instead of the **all-inclusive bill** (dish + ₹29 delivery fee + 5% GST = ₹315). We updated the agent to compute an effective pre-fee dish ceiling and verify `calcFinalTotal(price * qty) <= maxPrice` (and added the same explicit budget rule to the LLM system prompt). Re-running `npm run eval` cleared the violation to **40/40**.

---

## Local Development & Running

Requires **Node.js ≥ 22.5** (built-in `node:sqlite`; tested on Node 24.12.0).

```bash
# 1. Install dependencies
npm --prefix server install
npm --prefix web install

# 2. Optional: configure an LLM key (Gemini, Groq, OpenRouter, or OpenAI)
cp .env.example .env

# 3. Build both frontend and backend
npm run build

# 4. Run the single-service server (API + /mcp + Web UI)
npm start
# Open http://localhost:3001
```

### Automated Tests & Evals
```bash
npm test      # 14 end-to-end integration tests (auth, ETA, closed, MCP, guardrails, injections, confirmation IDs, >₹2000, multi-turn, group orders)
npm run eval  # Runs all 40 intents in data/intents.json against live /mcp
```

---

## Deployment (Single-Service Docker / Render)

Both [`Dockerfile`](Dockerfile) and [`render.yaml`](render.yaml) are included so the backend, `/mcp` Streamable HTTP endpoint, and built React SPA deploy as one service:

```bash
docker build -t twiggy-genie .
docker run -p 3001:3001 -e GEMINI_API_KEY=your_key_optional twiggy-genie
```

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for schema details, prompt-injection defense, confirmation ID rationale, and the ask-vs-act policy.

# Twiggy Genie

Food ordering backend, remote MCP server, and web chat agent built for India AI Open Round 2 (AI Engineer: Build).

Live demo: https://indiaaiopen.vercel.app

The app serves 120 restaurants and 3,000 dishes across Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, and Pune. Any MCP client (Claude Desktop, Cursor, MCP Inspector, or the built-in Genie chat) can search menus, manage a cart, preview orders, and place or cancel orders with the same rules enforced in code.

## Pieces of the project

1. **Commerce API (`server/`)**
   Express 5 + SQLite (`node:sqlite`). Seeds directly from `data/restaurants.csv` and `data/dishes.csv` (with JSON fallback) and keeps the original IDs (`R001`-`R120`, `D0001`-`D3000`). Handles per-user carts, Haversine-based delivery ETAs (`prep_minutes + travel`), closed-restaurant checks, and an order status simulator (`PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED`).

2. **MCP Server (`POST /mcp`)**
   Built with `@modelcontextprotocol/sdk` using Streamable HTTP and per-user Bearer token auth. Exposes typed Zod input and output schemas for:
   - `search_restaurants`
   - `get_menu`
   - `add_to_cart`
   - `view_cart`
   - `preview_order` (returns a single-use expiring `confirmation_id` tied to the user and cart contents)
   - `place_order` (rejects calls without a valid `confirmation_id`, and asks for `confirm_high_value: true` over Rs 2,000)
   - `track_order`
   - `cancel_order`
   - `update_cart_item` and `clear_cart` (small helpers for edits like "make it two")

3. **Genie Web App (`web/`)**
   React 19 + Vite + Tailwind v4. Includes streaming chat over SSE, expandable MCP tool-call cards so you can inspect every argument and response, a live cart sidebar, a restaurant/menu browser with an `All Cities (120)` option, an order tracker with manual stage stepping, and a profile modal that prints a ready-to-copy MCP client config.

### Extra features

- **Voice input and output:** Browser Web Speech API mic button and toggleable spoken replies (`en-IN`).
- **Hinglish:** Understands and responds naturally to Hinglish prompts like `"Mujhe kuch teekha veg khana chahiye 300 ke andar"`.
- **Group orders:** Create a share link (`/?group=CODE`) so friends can add items without logging in; importing them into the host cart runs the host's safety guardrails.
- **Time and weather suggestions:** Meal-window and weather-aware dish picks on the Browse tab.
- **Email OTP on signup:** New accounts verify a 6-digit code before creation. If `RESEND_API_KEY` is configured, it sends a real email via Resend; otherwise it shows a preview code so anyone testing the app can still complete signup.

## Requirement checklist (M1-M6)

| Milestone | Status | What was built |
| :--- | :--- | :--- |
| M1 Auth & profile | Done | Signup with 6-digit email OTP, login (`scrypt` passwords), stateless HMAC-signed Bearer tokens (`twg2.`) backed by SHA-256 hashed rows in SQLite, profile fields for address, city, diet, allergens, and default budget. |
| M2 Commerce API | Done | Search filters (city, cuisine, veg, Jain, price, rating, spice, ETA = prep + travel), closed restaurants blocked (`R013`, `R065`, etc.), order simulator, cancellation allowed only in `PLACED` or `ACCEPTED`. |
| M3 MCP server | Done | Streamable HTTP at `/mcp`, typed Zod schemas, Bearer auth returning 401 when missing/invalid, single-use expiring `confirmation_id` enforced inside a SQLite transaction. |
| M4 Genie agent | Done | Runs against our own MCP server using the official client SDK (`StreamableHTTPClientTransport` locally, `InMemoryTransport` on Vercel serverless). Handles greetings and dish browsing without adding to cart, multi-turn edits, one clarifying question when ambiguous, and preview-before-order. |
| M5 Guardrails in code | Done | Enforces `veg`, `jain`, `eggetarian`, and `nonveg` rules, all 7 allergens with common aliases (`peanuts` -> `peanut`, `prawns` -> `shellfish`), closed-restaurant blocks, `> Rs 2,000` double confirmation, and strips 8 prompt-injected restaurant descriptions. |
| M6 Evals | Done | `evals/run_evals.ts` runs all 40 intents end to end using fresh users created via `POST /api/eval/token`. |

## Getting a test token

```bash
curl -X POST https://indiaaiopen.vercel.app/api/eval/token \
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
  "token": "twg2....",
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

Pass `Authorization: Bearer <token>` on requests to `/mcp` and `/api/*`.

### Connecting Claude Desktop, Cursor, or MCP Inspector

You can copy the exact JSON straight from the **Profile & Token** modal after logging in:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://indiaaiopen.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer twg2_YOUR_TOKEN_HERE"
      }
    }
  }
}
```

For MCP Inspector:

```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP
# URL: https://indiaaiopen.vercel.app/mcp
# Header: Authorization: Bearer <token>
```

## Demo accounts

Password for all three demo accounts is `demo1234` (there are also one-click buttons on the login screen):

- `ananya@twiggy.demo` (Bengaluru, `veg`, blocks `peanut`, budget Rs 350)
- `rohan@twiggy.demo` (Mumbai, `jain`, blocks `gluten`, budget Rs 500)
- `kavya@twiggy.demo` (Chennai, `nonveg`, blocks `shellfish`, budget Rs 600)

## Eval results (M6)

Run the eval script yourself with:

```bash
npm run eval
```

Full per-intent logs are in [`evals/results.json`](evals/results.json).

Note on mode: the numbers below come from `built-in-mcp-planner` mode (the deterministic MCP-calling planner that runs when no LLM API key is set locally). If you set `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or `OPENAI_API_KEY`, the same script runs the live LLM over the same MCP tools and reports actual token usage and estimated cost.

| Metric | Run 1 (before fix) | Run 2 (after fix) |
| :--- | :--- | :--- |
| Mode | `built-in-mcp-planner` | `built-in-mcp-planner` |
| Intents evaluated | 40 | 40 |
| Task success | 39/40 (97.5%) | 40/40 (100%) |
| Constraint violations | 1 (`#1`: Rs 315 > Rs 300) | 0 |
| Avg MCP tool calls | 1.98 | 1.98 |
| Avg latency | 12.0 ms | 13.3 ms |
| P95 latency | 29 ms | 36 ms |
| Est. total cost | $0.000000 | $0.000000 |

What failed in Run 1: intent `#1` asked for something spicy under Rs 300. The planner passed `max_price: 300` as a dish price limit and forgot that delivery (Rs 29) and GST (5%) get added at checkout, so the total landed at Rs 315. I fixed it by computing a pre-fee dish cap first and checking the final all-in total before selecting a dish. I also added the same rule to the LLM system prompt. Re-running gave 40/40 with 0 violations.

## Running locally

Requires Node.js >= 22.5 (uses built-in `node:sqlite`; tested on Node 24.12.0).

```bash
npm --prefix server install
npm --prefix web install
cp .env.example .env
npm run build
npm start
```

Open `http://localhost:3001`.

### Tests and evals

```bash
npm test      # 17 integration tests (CSV seed, auth, 401, MCP tools, injections, closed rules, diet/allergen blocks, confirmation IDs, > Rs 2,000, multi-turn, greetings/discovery, group orders, OTP signup, city switch)
npm run eval  # Runs all 40 intents in data/intents.json against /mcp
```

## Deployment

The live app runs as a single container service on Vercel via [`vercel.json`](vercel.json) and [`Dockerfile`](Dockerfile). A [`render.yaml`](render.yaml) is also included if you want to deploy on Render instead.

Environment variables used in production:

- `GEMINI_API_KEY` (optional, enables live Gemini tool calling)
- `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`)
- `LLM_PROVIDER` (`auto` by default)
- `TOKEN_SECRET` (HMAC signing key for Bearer and OTP tokens)
- `RESEND_API_KEY` and `EMAIL_FROM` (optional, for real OTP emails)
- `SIMULATOR_STAGE_SECONDS` (default `25`)
- `CONFIRMATION_TTL_MINUTES` (default `10`)

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for schema notes, security checks, and walkthrough details.

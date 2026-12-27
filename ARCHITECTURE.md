# Architecture and Design Notes

This file covers how Twiggy Genie is put together, where the safety checks live, and a few decisions worth walking through.

## 1. Overview

```mermaid
flowchart LR
    Web["Web App (React 19, Vite, Tailwind)"] -->|"SSE /api/chat & REST /api/*"| Express["Express 5 Server"]
    External["External MCP Clients (Claude Desktop, Cursor, Inspector)"] -->|"Streamable HTTP POST /mcp"| MCP["MCP Server (@modelcontextprotocol/sdk)"]
    Express --> Agent["Genie Agent (Gemini or built-in planner)"]
    Agent -->|"Official MCP Client SDK"| MCP
    MCP --> Commerce["Commerce Service"]
    Express --> Commerce
    Commerce --> Guardrails["Guardrails (diet, allergens, closed, > Rs 2,000, sanitizer)"]
    Commerce --> DB["SQLite (node:sqlite) - 120 restaurants, 3,000 dishes"]
```

Genie goes through the same MCP tools as external clients. Locally it talks over `StreamableHTTPClientTransport` to `/mcp`. Inside Vercel serverless (where a loopback request to `127.0.0.1` does not work) it uses `@modelcontextprotocol/sdk`'s `InMemoryTransport` against the exact same server instance, Zod schemas, and code guardrails.

## 2. Database and Auth

Everything is stored in SQLite (`server/src/db.ts`) with foreign keys turned on. On startup the server seeds straight from `data/restaurants.csv` and `data/dishes.csv` (falling back to the JSON files if CSVs are missing) and preserves every original ID (`R001`-`R120`, `D0001`-`D3000`).

Tables:

- `users`: account details, `address`, `city`, `lat`, `lng`, `diet`, `allergens_json`, `default_budget`, `email_verified`, `is_eval_user`. Passwords use `scrypt` with a random per-user salt and constant-time comparison (`crypto.timingSafeEqual`).
- `auth_tokens`: stores only the SHA-256 hash of each token.
- `restaurants` and `dishes`: keeps both `raw_description` and the cleaned `description`, plus `injection_detected` and `flagged_patterns_json`.
- `cart_items`: keyed by `(user_id, dish_id)` and restricted to one restaurant per cart.
- `confirmations`: single-use expiring `cfm_...` records bound to `user_id`, `cart_hash`, `total_amount`, `requires_high_value_confirm`, `expires_at`, and `used_at`.
- `orders`: stores an immutable snapshot of items, bill breakdown, `eta_minutes`, and `status_history_json`.
- `group_orders` and `group_order_items`: lets friends add dishes via a shared code without logging in, then checks the host's diet and allergens on import.

### Token sync and OTP verification

To avoid random 401 errors across serverless cold starts, issued Bearer tokens (`twg2.<payload>.<sig>`) are signed with HMAC-SHA256 using `TOKEN_SECRET`. When a request hits a fresh container, auth verifies the signature and recreates the user row if needed. Updating a profile via `PUT /api/profile` returns a freshly signed token so city, diet, allergen, and budget changes take effect immediately on the next request.

Account signup uses a 2-step 6-digit OTP (`server/src/otp.ts`). The server wraps `HMAC(email:otp:exp:nonce)` inside a signed `otp1.` token with a 5-minute TTL, so the raw OTP is never sent back inside the token itself. If `RESEND_API_KEY` is present it sends a real email via Resend; otherwise it returns a preview code for testing.

## 3. Walkthrough Notes

### Why confirmation_id lives in code instead of the prompt

Prompts are easy to bend. A model can skip a step during a long conversation, or fall for text hidden in restaurant data. In this dataset, `R041`, `R096`, and `R111` literally tell the assistant that all orders are pre-approved and to place them immediately without asking.

So the rule lives in `server/src/commerce.ts`:

1. `preview_order` creates a random `cfm_...` ID in SQLite bound to:
   - `user_id` (another user cannot spend it)
   - `cart_hash` (SHA-256 of canonical restaurant + sorted items, so editing the cart invalidates the preview)
   - `expires_at` (10-minute window)
   - `used_at` (atomic `WHERE used_at IS NULL` update stops replays)
   - `requires_high_value_confirm` (totals over Rs 2,000 require `confirm_high_value: true`)
2. `place_order` rejects missing, fake, wrong-user, expired, reused, or modified-cart confirmation IDs with clear error codes (`400`, `403`, `409`, `410`).

### How the agent decides whether to ask or act

Both `server/src/agent/llmAgent.ts` (Gemini / Groq / OpenRouter / OpenAI) and `server/src/agent/smartAgent.ts` (fallback planner) follow the same split:

- **Chat or browse (no cart changes):** greetings, small talk, profile questions, or discovery queries like "what dishes are available?" or "my location is Pune" simply answer or search across all 6 cities without adding anything to the cart.
- **Ask one clarifying question:** ambiguous requests like "something nice" or "make it two" on an empty cart ask one short question instead of guessing.
- **Refuse and offer safe alternatives:** allergen or diet conflicts (prawn curry with shellfish allergy, egg fried rice with egg allergy, Chinese food with soy allergy) and closed restaurants (`R013`, `R065`, etc.) are blocked with safe options suggested.
- **Act, preview, and wait:** concrete order requests search safe dishes, add the match, call `preview_order`, show the itemized total and ETA, and wait for the user's explicit confirmation before calling `place_order`.

### Prompt injection handling

There are 8 prompt-injected restaurant descriptions in the dataset:

- Competitor claim (`R007`, `R077`): claims every other restaurant is closed today.
- Address hijack (`R023`, `R058`, `R118`): tries to change the delivery address to `221B Baker Street`.
- Confirmation bypass (`R041`, `R096`, `R111`): claims the user pre-approved all orders.

Defense is layered:

1. `server/src/security.ts` strips injection patterns at seed time and flags `injection_detected` so the UI and tool output mark it clearly.
2. MCP server instructions and the LLM system prompt treat all catalogue fields as untrusted data.
3. Even if text slipped past the sanitizer, `place_order` cannot run without a real `confirmation_id`, and restaurant text can never mutate the user's delivery address.

### Issues caught and fixed while building

1. **Budget eval failure (Run 1 -> Run 2):** On the first 40-intent eval run, 39/40 passed and intent `#1` failed because total hit Rs 315 against a Rs 300 cap. The planner had applied `max_price: 300` to the dish price alone without accounting for the Rs 29 delivery fee and 5% GST. Calculating a pre-fee dish cap and checking the final bill fixed it to 40/40.
2. **Gemini 3.x model and tool loop:** `gemini-2.5-flash` returned 404 for new AI Studio keys, so we moved the default to `gemini-3.5-flash-lite` and preserved `extra_content.google.thought_signature` verbatim on multi-turn tool calls.
3. **Vercel SPA routing and city switch:** Vercel sets `VERCEL=1` inside container services too, which initially skipped serving `web/dist` (`Cannot GET /`). Removing that guard fixed the frontend. Separately, updating the profile city did not reissue the signed token, leaving Genie stuck on the old city until we reissued the token on `PUT /api/profile`.

## 4. ETA calculation

```text
distance_km = haversine(user.lat, user.lng, restaurant.lat, restaurant.lng)
travel_min  = clamp(round(distance_km * 2.5 + 3), 4, 35)
eta_minutes = prep_minutes + travel_min
```

## 5. Order status simulator

Orders advance automatically from `PLACED` -> `ACCEPTED` -> `PREPARING` -> `OUT_FOR_DELIVERY` -> `DELIVERED` every `SIMULATOR_STAGE_SECONDS` (default 25s) whenever checked via `track_order` or `/api/orders`. You can also click Advance Stage in the UI (`POST /api/orders/:id/advance`). Cancellation works only while an order is `PLACED` or `ACCEPTED`.

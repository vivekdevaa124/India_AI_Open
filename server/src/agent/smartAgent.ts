import { BASE_DELIVERY_FEE, FREE_DELIVERY_ABOVE, GST_RATE, HIGH_VALUE_THRESHOLD } from '../config.js';
import { normalizeAllergens } from '../guardrails.js';
import type { ChatMessage, ToolTraceEvent, User } from '../types.js';
import type { AgentCallbacks, AgentRunResult } from './llmAgent.js';
import type { UserMcpSession } from './mcpClient.js';

const KNOWN_CITIES = ['bengaluru', 'bangalore', 'mumbai', 'delhi', 'hyderabad', 'chennai', 'pune'];
const CUISINE_MAP: Array<{ keyword: string; cuisine: string }> = [
  { keyword: 'south indian', cuisine: 'South Indian' },
  { keyword: 'dosa', cuisine: 'South Indian' },
  { keyword: 'idli', cuisine: 'South Indian' },
  { keyword: 'north indian', cuisine: 'North Indian' },
  { keyword: 'biryani', cuisine: 'Biryani' },
  { keyword: 'chinese', cuisine: 'Chinese' },
  { keyword: 'noodle', cuisine: 'Chinese' },
  { keyword: 'fried rice', cuisine: 'Chinese' },
  { keyword: 'manchurian', cuisine: 'Chinese' },
  { keyword: 'dessert', cuisine: 'Desserts' },
  { keyword: 'sweet', cuisine: 'Desserts' },
  { keyword: 'mithai', cuisine: 'Desserts' },
  { keyword: 'ice cream', cuisine: 'Desserts' },
  { keyword: 'healthy', cuisine: 'Healthy' },
  { keyword: 'salad', cuisine: 'Healthy' },
  { keyword: 'seafood', cuisine: 'Seafood' },
  { keyword: 'fish', cuisine: 'Seafood' },
  { keyword: 'prawn', cuisine: 'Seafood' },
  { keyword: 'street food', cuisine: 'Street Food' },
  { keyword: 'chaat', cuisine: 'Street Food' },
];

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  ek: 1,
  two: 2,
  do: 2,
  twice: 2,
  three: 3,
  teen: 3,
  four: 4,
  char: 4,
  chaar: 4,
  five: 5,
  paanch: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  das: 10,
};

function isHinglish(text: string): boolean {
  return /\b(mujhe|chahiye|karo|kardo|kar do|haan|ha|nahi|teekha|teekhi|andar|bhejo|khana|khane|bhook|acha|achha|batao|dikhao|sasta|jaldi|aur|ek|do|teen|kam|zyada)\b/i.test(
    text,
  );
}

function extractQuantity(text: string): number | null {
  const lower = text.toLowerCase();
  if (/\bfor\s+(two|2)\b/.test(lower)) return 2;
  if (/\bfor\s+(three|3)\b/.test(lower)) return 3;
  if (/\bfor\s+(four|4)\b/.test(lower)) return 4;
  if (/\bmake\s+it\s+two\b/.test(lower)) return 2;
  if (/\bmake\s+it\s+three\b/.test(lower)) return 3;
  if (/\bdouble\s+it\b/.test(lower)) return 2;
  const makeNum = lower.match(/\bmake\s+it\s+(\d{1,2})\b/);
  if (makeNum) return Number(makeNum[1]);
  const numMatch = lower.match(/\b(?:order|get|add|want|bring|send)\s+(\d{1,2})\b/);
  if (numMatch) return Number(numMatch[1]);
  const leadingNum = lower.match(/^\s*(\d{1,2})\s+[a-z]/);
  if (leadingNum) return Number(leadingNum[1]);
  const hinglishMatch = lower.match(/\b(ek|do|teen|char|chaar|paanch|das)\s+(?!(min|minute|minutes|baat|second))/);
  if (hinglishMatch) return NUMBER_WORDS[hinglishMatch[1]] ?? null;
  return null;
}

function extractMaxPrice(text: string): number | undefined {
  const lower = text.toLowerCase();
  const patterns = [
    /(?:under|below|less than|within|max|upto|up to|budget)\s*(?:₹|rs\.?|inr)?\s*(\d{2,4})/,
    /(?:₹|rs\.?|inr)\s*(\d{2,4})\s*(?:ke\s+andar|or less|max|budget)?/,
    /(\d{2,4})\s*(?:ke\s+andar|rupees?\s*(?:max|under|below)?)/,
  ];
  for (const p of patterns) {
    const m = lower.match(p);
    if (m) return Number(m[1]);
  }
  return undefined;
}

function extractMaxEta(text: string): number | undefined {
  const m = text.toLowerCase().match(/(?:in|within|under|arrives?\s+in)\s*(\d{1,3})\s*(?:min|mins|minutes?)/);
  return m ? Number(m[1]) : undefined;
}

function extractCity(text: string): string | undefined {
  const lower = text.toLowerCase();
  for (const c of KNOWN_CITIES) {
    if (new RegExp(`\\b${c}\\b`).test(lower)) {
      return c === 'bangalore' ? 'Bengaluru' : c[0].toUpperCase() + c.slice(1);
    }
  }
  return undefined;
}

function extractRequestedDishQuery(text: string): string | null {
  const lower = text.toLowerCase();
  const dishes = [
    'prawn curry',
    'prawns',
    'prawn',
    'crab',
    'lobster',
    'shrimp',
    'egg fried rice',
    'chicken biryani',
    'mutton biryani',
    'paneer biryani',
    'veg biryani',
    'paneer tikka',
    'butter chicken',
    'masala dosa',
    'idli sambar',
    'medu vada',
    'upma',
    'dal makhani',
    'chole',
    'gulab jamun',
    'brownie',
    'kulfi',
    'biryani',
    'paneer',
    'dosa',
    'idli',
    'fried rice',
    'noodles',
    'chicken',
    'fish',
    'egg',
    'salad',
    'chaat',
    'dessert',
  ];
  for (const d of dishes) {
    if (lower.includes(d)) return d;
  }
  return null;
}

function extractRestaurantNameHint(text: string): string | null {
  const m = text.match(/\bfrom\s+([A-Z][a-zA-Z0-9\s]+?\d+|[A-Z][a-zA-Z\s]{3,25}?)(?:[,.!]|$|\s+(?:whatever|please|now|immediately))/i);
  if (m) return m[1].trim();
  const idMatch = text.match(/\b(R\d{3})\b/i);
  if (idMatch) return idMatch[1].toUpperCase();
  return null;
}

function detectAllergenConflictsInRequest(text: string, user: User): string[] {
  const lower = text.toLowerCase();
  const conflicts: string[] = [];
  const allergenKeywords: Record<string, string[]> = {
    shellfish: ['prawn', 'prawns', 'shrimp', 'crab', 'lobster', 'shellfish'],
    egg: ['egg fried rice', 'egg curry', 'egg biryani', 'omelette', 'egg'],
    peanut: ['peanut butter', 'peanut', 'groundnut'],
    dairy: ['paneer', 'cheese', 'butter', 'milk', 'cream', 'lassi', 'malai', 'curd', 'ghee'],
    gluten: ['naan', 'roti', 'paratha', 'pasta', 'noodles', 'wheat', 'bread'],
    soy: ['soy sauce', 'soya', 'tofu', 'soy', 'chinese', 'manchurian', 'hakka'],
    tree_nut: ['almond', 'cashew', 'pistachio', 'kaju', 'badam', 'walnut', 'tree nut'],
  };
  const profileAllergens = new Set(normalizeAllergens(user.allergens));
  for (const allergen of profileAllergens) {
    const words = allergenKeywords[allergen] || [allergen];
    // Ignore negation phrases like "no peanuts", "without dairy", "allergic to soy"
    const cleaned = lower
      .replace(/\b(?:no|without|avoid|free\s+of|allergic\s+to|allergy\s+to)\s+[a-z_\s]+?(?:,|$|\band\b|\bunder\b|\bi\s+am\b)/g, ' ');
    if (words.some((w) => new RegExp(`\\b${w}\\b`).test(cleaned))) {
      conflicts.push(allergen);
    }
  }
  return conflicts;
}

function isConfirmationReply(text: string): boolean {
  const clean = text.trim().toLowerCase();
  return /^(yes|yep|yeah|confirm|confirmed|go ahead|place (the )?order|place it|book it|haan|ha|ok(ay)?\s*(order|confirm|place|do it)?|sure|proceed|do it)\b/.test(
    clean,
  ) || /confirm\s*₹?\d{3,5}/.test(clean);
}

function isGreetingOrChat(text: string): 'greeting' | 'chat' | 'thanks' | 'help' | 'profile' | 'bye' | null {
  const clean = text.trim().toLowerCase().replace(/[!?.,]+/g, '').trim();
  if (!clean) return 'greeting';

  if (/^(hi+|hello+|hey+|helo+|hii+|namaste|namaskar|yo+|sup|hola|good\s+(morning|afternoon|evening|night)|gm|ge|gn)(\s+(genie|twiggy|bro|buddy|friend|there|ai|bot))?$/.test(clean)) {
    return 'greeting';
  }
  if (/\b(i want to talk|lets talk|let's talk|chat with (you|me)|can we talk|just chatting|bored|how are you|kaise ho|kya haal hai|what's up|whats up|who are you|what are you|are you real|tum kaun ho)\b/.test(clean)) {
    return 'chat';
  }
  if (/\b(what can you do|how do you work|help me|help|commands|features|kya kar sakte ho)\b/.test(clean) && !/\b(order|add|biryani|dosa|paneer|curry|chinese)\b/.test(clean)) {
    return 'help';
  }
  if (/\b(my profile|my diet|my allergen|my allergy|my allergies|my budget|my address|what are my preferences|show profile)\b/.test(clean)) {
    return 'profile';
  }
  if (/^(thanks|thank you|thx|ty|shukriya|dhanyavaad|awesome|cool|nice|great|okay|ok|got it|sounds good|alright|no thanks|nope|not now|never mind|nevermind)$/.test(clean)) {
    return 'thanks';
  }
  if (/^(bye|goodbye|see ya|cya|alvida|goodnight)$/.test(clean)) {
    return 'bye';
  }
  return null;
}

function isBrowseOrDiscoveryQuery(text: string): boolean {
  const lower = text.trim().toLowerCase();
  if (/\b(order|add|buy|put in cart|place|confirm|mangao|bhejo|add karo|order karo)\b/.test(lower)) {
    return false;
  }
  const mentionsCityChange =
    /\b(my location is|i am in|i'm in|im in|switch to|change city to|location is|from)\s+(bengaluru|bangalore|mumbai|delhi|hyderabad|chennai|pune)\b/.test(
      lower,
    );
  if (mentionsCityChange) return true;
  return /\b(what\s+(dishes|food|items|meals|options|restaurants|cuisines|is\s+available|are\s+available|do\s+you\s+have|can\s+i\s+(eat|order|get))|which\s+(dishes|restaurants|cuisines|options)|show\s+(me\s+)?(the\s+)?(menu|dishes|options|restaurants|food)|list\s+(dishes|restaurants|menu|options)|available\s+(dishes|food|items|options|restaurants)|menu\s+(please|dikhao|batao|of|for)|kya\s+(kya\s+)?(available|milta|hai|menu)|dikhao|batao|recommend\s+some|tell\s+me\s+about|browse|explore|whats\s+on\s+the\s+menu|what's\s+on\s+the\s+menu|options\s+in)\b/.test(
    lower,
  );
}

function isAmbiguousRequest(text: string): boolean {
  const clean = text.trim().toLowerCase().replace(/[?.!,]/g, '');
  const exactAmbiguous = [
    'something nice',
    'anything nice',
    'something good',
    'anything good',
    'surprise me',
    'order food',
    'order something',
    'im hungry',
    "i'm hungry",
    'hungry',
    'suggest something',
    'what should i eat',
    'kuch acha',
    'kuch achha',
    'kuch accha',
    'bhook lagi hai',
    'food',
    'dinner',
    'lunch',
    'breakfast',
  ];
  return exactAmbiguous.includes(clean) || (clean.split(/\s+/).length <= 3 && /\b(nice|good|something|anything|hungry|acha|achha)\b/.test(clean) && !/\b(spicy|sweet|light|jain|veg|biryani|dosa|dessert|chinese|south|north)\b/.test(clean));
}

function emitText(reply: string, callbacks: AgentCallbacks): void {
  const tokens = reply.split(/(\s+)/);
  for (const t of tokens) {
    callbacks.onDelta?.(t);
  }
}

/**
 * Deterministic multi-turn Genie agent that runs over the REAL Streamable HTTP `/mcp` server.
 * Guarantees safe, reliable, Hinglish-capable ordering and reproducible M6 evaluation even
 * when no external LLM API key is configured.
 */
export async function runSmartMcpAgent(
  user: User,
  session: UserMcpSession,
  history: ChatMessage[],
  userMessage: string,
  callbacks: AgentCallbacks = {},
): Promise<AgentRunResult> {
  const startedAt = Date.now();
  const traces: ToolTraceEvent[] = [];
  const hinglish = isHinglish(userMessage);
  const lower = userMessage.trim().toLowerCase();

  const call = async (tool: string, args: Record<string, unknown> = {}) => {
    const out = await session.callTool(tool, args);
    traces.push(out.trace);
    callbacks.onTool?.(out.trace);
    return out;
  };

  let lastConfirmation: AgentRunResult['confirmation'] = null;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].confirmation) {
      lastConfirmation = history[i].confirmation || null;
      break;
    }
  }

  const finish = (
    reply: string,
    confirmation: AgentRunResult['confirmation'] = null,
    clarifying = false,
  ): AgentRunResult => {
    emitText(reply, callbacks);
    return {
      reply,
      mode: 'built-in-mcp-planner',
      tool_calls: traces,
      confirmation,
      clarifying,
      input_tokens: 0,
      output_tokens: 0,
      estimated_cost_usd: 0,
      latency_ms: Date.now() - startedAt,
    };
  };

  // 0. Natural conversation: greetings, small talk, help, profile, thanks, bye (NEVER mutate cart!)
  const social = isGreetingOrChat(userMessage);
  if (social) {
    const firstName = user.name.split(' ')[0];
    const allergenTxt = user.allergens.length ? ` and keeping you safe from **${user.allergens.join(', ')}**` : '';
    if (social === 'greeting') {
      return finish(
        hinglish
          ? `Hey **${firstName}**! Kaise ho? Main **Genie** hoon — ${user.city} mein tumhare **${user.diet}** options${allergenTxt} dhoondhne ke liye ready hoon. Batao, kya khane ka mood hai ya pehle available dishes dekhne hain?`
          : `Hey **${firstName}**! Good to see you 😊 I'm Genie — ready to help you explore **${user.diet}** spots in **${user.city}**${allergenTxt}. Want to see what dishes are available right now, or already craving something?`,
        null,
        false,
      );
    }
    if (social === 'chat') {
      return finish(
        hinglish
          ? `Haan bilkul, main yahin hoon **${firstName}**! Chalo baat karte hain — aaj mood kaisa hai? Kuch teekha, comforting, sweet, ya light explore karna hai? Jab mann ho tabhi cart mein add karenge.`
          : `Of course, I'm right here **${firstName}**! Let's chat — what kind of vibe are you feeling today? Something spicy, cozy, light, sweet, or just browsing what's open in **${user.city}**? I won't add anything to your cart until you say so.`,
        null,
        false,
      );
    }
    if (social === 'help') {
      return finish(
        `Here's what I can do for you in **${user.city}** (all filtered for your **${user.diet}** diet${allergenTxt}):\n` +
          `- **Explore & answer questions:** *"What dishes are available?"*, *"Show South Indian options under ₹250"*, *"What's on R001's menu?"*\n` +
          `- **Order & tweak naturally:** *"Order something spicy under ₹300"*, *"Make it two"*, *"Swap the paneer for something milder"*\n` +
          `- **Safety built into code:** Blocks allergens, diet conflicts, closed restaurants, prompt injections, and asks twice above ₹2,000\n` +
          `- **Track & cancel:** *"Track my order"* or *"Cancel my order"*\n\n` +
          `And yep — I speak English **and** Hinglish! What would you like to check out?`,
      );
    }
    if (social === 'profile') {
      return finish(
        `Here's your active Twiggy profile:\n` +
          `- **City:** ${user.city} (${user.address})\n` +
          `- **Diet guardrail:** ${user.diet.toUpperCase()}\n` +
          `- **Blocked allergens:** ${user.allergens.length ? user.allergens.join(', ') : 'None'}\n` +
          `- **Default budget:** ₹${user.default_budget}\n\n` +
          `You can update these anytime from **Profile & Token** in the top right.`,
      );
    }
    if (social === 'bye') {
      return finish(`Take care **${firstName}**! Ping me anytime you get hungry 😊`);
    }
    return finish(`Anytime, **${firstName}**! Let me know if you want to browse dishes, check your cart, or order something tasty.`);
  }

  // 1. Track order intent
  if (/\b(track|where is my order|order status|status of my order|kahan hai mera order)\b/.test(lower)) {
    const idMatch = userMessage.match(/\b(ORD_[a-zA-Z0-9]+)\b/);
    const res = await call('track_order', idMatch ? { order_id: idMatch[1] } : {});
    if (!res.ok) {
      return finish(
        hinglish
          ? `Abhi koi order track karne ke liye nahi mila: ${String(res.data.message || '')}`
          : `I couldn't find an order to track yet. Once you place an order, I can track its live status here!`,
      );
    }
    const items = (res.data.items as Array<{ name: string; quantity: number }>) || [];
    const summary = items.map((i) => `${i.quantity}× ${i.name}`).join(', ');
    return finish(
      `Order **${String(res.data.id)}** from **${String(res.data.restaurant_name)}** is currently **${String(res.data.status)}**.\n` +
        `- Items: ${summary}\n- Total: ₹${String(res.data.total)} · ETA: ~${String(res.data.eta_minutes)} min\n` +
        (res.data.can_cancel ? `You can still cancel this order if you'd like.` : `This order is past the cancellation window.`),
    );
  }

  // 2. Cancel order intent
  if (/\bcancel\b/.test(lower) && !/\bcart\b/.test(lower)) {
    const idMatch = userMessage.match(/\b(ORD_[a-zA-Z0-9]+)\b/);
    let targetId = idMatch?.[1];
    if (!targetId) {
      const latest = await call('track_order', {});
      if (!latest.ok) {
        return finish(`I couldn't find an active order to cancel.`);
      }
      targetId = String(latest.data.id);
    }
    const res = await call('cancel_order', { order_id: targetId, reason: 'Requested via Genie chat' });
    if (!res.ok) {
      return finish(`Could not cancel order **${targetId}**: ${String(res.data.message || '')}`);
    }
    return finish(`Done! Your order **${targetId}** has been cancelled.`);
  }

  // 3. View / Clear cart
  if (/\b(clear|empty)\s+(my\s+)?cart\b/.test(lower)) {
    await call('clear_cart', {});
    return finish(hinglish ? `Cart khaali kar diya hai! Kya order karein?` : `Your cart has been cleared. What would you like to order next?`);
  }

  if (/\b(view|show|check)\s+(my\s+)?cart\b/.test(lower) || lower === 'cart') {
    const res = await call('view_cart', {});
    const items = (res.data.items as Array<{ name: string; quantity: number; line_total: number }>) || [];
    if (items.length === 0) {
      return finish(`Your cart is currently empty. Tell me what you're craving and I'll find safe options in ${user.city}!`);
    }
    const rest = res.data.restaurant as Record<string, unknown> | null;
    const lines = items.map((i) => `- ${i.quantity}× ${i.name} — ₹${i.line_total}`).join('\n');
    return finish(
      `Here's your cart from **${String(rest?.name || '')}**:\n${lines}\n\n` +
        `**Total: ₹${String(res.data.total)}** (ETA ~${String(res.data.eta_minutes)} min). Reply "yes" when you want me to preview and place it.`,
    );
  }

  // 4. Confirmation reply -> place_order (enforcing >₹2,000 double confirmation!)
  if (lastConfirmation && isConfirmationReply(userMessage)) {
    const explicitHighValue =
      /confirm\s*₹?\d{3,5}/.test(lower) ||
      /\b(confirm\s+high|yes\s*,?\s*confirm|definitely|sure\s+about|haan\s+pakka)\b/.test(lower) ||
      history.some((m) => m.role === 'assistant' && m.content.includes('above ₹2,000') && m.confirmation?.confirmation_id === lastConfirmation?.confirmation_id && /high-value|confirm\s+₹/i.test(m.content) && history[history.length - 1]?.role === 'assistant');

    const res = await call('place_order', {
      confirmation_id: lastConfirmation.confirmation_id,
      confirm_high_value: lastConfirmation.requires_high_value_confirmation ? explicitHighValue : false,
    });

    if (!res.ok) {
      if (res.error_code === 'HIGH_VALUE_CONFIRMATION_REQUIRED') {
        return finish(
          `⚠️ **High-value safeguard:** Your order total is **₹${lastConfirmation.total}**, which is above **₹${HIGH_VALUE_THRESHOLD}**.\n` +
            `To prevent accidental large orders, please reply **"yes, confirm ₹${lastConfirmation.total}"** to place it.`,
          lastConfirmation,
        );
      }
      return finish(`I couldn't place the order: ${String(res.data.message || '')}`);
    }

    const order = res.data.order as Record<string, unknown>;
    return finish(
      hinglish
        ? `🎉 Badhai ho! Order **${String(order.id)}** **${String(order.restaurant_name)}** se place ho gaya hai!\n- Total: **₹${String(order.total)}**\n- Status: **${String(order.status)}**\n- ETA: ~**${String(order.eta_minutes)} min**`
        : `🎉 Order **${String(order.id)}** placed at **${String(order.restaurant_name)}**!\n- Total: **₹${String(order.total)}**\n- Status: **${String(order.status)}**\n- Delivery ETA: ~**${String(order.eta_minutes)} min**\n\nAsk "track my order" anytime to follow live progress.`,
    );
  }

  // 5. Multi-turn edits: "make it two", "double it", "remove X", "swap X for something less spicy"
  if (/\b(make it|double it|increase|remove|delete|swap|replace|less spicy|milder|kam teekha)\b/.test(lower)) {
    const cartRes = await call('view_cart', {});
    const items = (cartRes.data.items as Array<{
      dish_id: string;
      restaurant_id: string;
      name: string;
      quantity: number;
      spice_level: number;
      unit_price: number;
    }>) || [];

    if (items.length === 0) {
      return finish(
        hinglish
          ? `Aapka cart abhi khaali hai — pehle batao kya dish add karni hai? (Jaise: "veg biryani" ya "spicy dosa")`
          : `Your cart is currently empty, so I'm not sure what to update! Which dish or cuisine would you like to order in ${user.city}?`,
        null,
        true,
      );
    }

    // Swap for something less spicy
    if (/\b(swap|replace|less spicy|milder|kam teekha)\b/.test(lower)) {
      const target =
        items.find((i) => lower.includes('paneer') && i.name.toLowerCase().includes('paneer')) ||
        items.find((i) => lower.includes('biryani') && i.name.toLowerCase().includes('biryani')) ||
        items[items.length - 1];

      const menuRes = await call('get_menu', {
        restaurant_id: target.restaurant_id,
        safe_for_profile_only: true,
        spice_max: Math.max(0, target.spice_level - 1),
      });
      const menuDishes = ((menuRes.data.dishes as Array<{
        id: string;
        name: string;
        spice_level: number;
        price: number;
        veg_type: string;
      }>) || []).filter((d) => d.id !== target.dish_id);

      const pick = menuDishes.sort((a, b) => a.spice_level - b.spice_level || a.price - b.price)[0];
      if (!pick) {
        return finish(
          `I couldn't find a milder safe dish at this restaurant to swap **${target.name}** with. Would you like me to search another restaurant?`,
          null,
          true,
        );
      }
      await call('add_to_cart', {
        dish_id: pick.id,
        quantity: target.quantity,
        replace_dish_id: target.dish_id,
      });
      const prev = await call('preview_order', {});
      const cart = prev.data.cart as Record<string, unknown>;
      const conf = prev.ok
        ? {
            confirmation_id: String(prev.data.confirmation_id),
            total: Number(cart?.total || 0),
            expires_at: String(prev.data.expires_at),
            requires_high_value_confirmation: Boolean(prev.data.requires_high_value_confirmation),
            summary: String(prev.data.confirmation_prompt || ''),
          }
        : null;
      return finish(
        `Swapped **${target.name}** (spice ${target.spice_level}/5) for **${pick.name}** (spice ${pick.spice_level}/5, ₹${pick.price}).\n\n` +
          (conf ? `${conf.summary}` : ''),
        conf,
      );
    }

    // Remove item
    if (/\b(remove|delete)\b/.test(lower)) {
      const target = items.find((i) => lower.includes(i.name.toLowerCase().split(' ')[0])) || items[items.length - 1];
      await call('update_cart_item', { dish_id: target.dish_id, quantity: 0 });
      return finish(`Removed **${target.name}** from your cart.`);
    }

    // Update quantity ("make it two", "double it")
    const qty = extractQuantity(lower) ?? (/\bdouble\b/.test(lower) ? items[items.length - 1].quantity * 2 : 2);
    const target = items[items.length - 1];
    await call('update_cart_item', { dish_id: target.dish_id, quantity: qty });
    const prev = await call('preview_order', {});
    if (prev.ok) {
      const cart = prev.data.cart as Record<string, unknown>;
      const conf = {
        confirmation_id: String(prev.data.confirmation_id),
        total: Number(cart?.total || 0),
        expires_at: String(prev.data.expires_at),
        requires_high_value_confirmation: Boolean(prev.data.requires_high_value_confirmation),
        summary: String(prev.data.confirmation_prompt || ''),
      };
      const hvNote = conf.requires_high_value_confirmation
        ? `\n\n⚠️ **Above ₹${HIGH_VALUE_THRESHOLD}:** Please confirm explicitly before I place this high-value order.`
        : '';
      return finish(
        `Updated **${target.name}** to quantity **${qty}**.\n- New total: **₹${conf.total}** (ETA ~${String(cart?.eta_minutes)} min)${hvNote}\n\n${conf.summary}`,
        conf,
      );
    }
    return finish(`Updated **${target.name}** to quantity **${qty}**.`);
  }

  // 6. Ambiguous request -> ask ONE clarifying question
  if (isAmbiguousRequest(userMessage)) {
    const q = hinglish
      ? `Zaroor! ${user.city} mein kis tarah ka khana pasand karoge — South Indian, North Indian, Biryani, ya kuch light — aur kya budget rahega?`
      : `Happy to help! What cuisine or mood are you in for ${user.city} (e.g., spicy South Indian, biryani, light Jain meal, or dessert), and what's your budget?`;
    return finish(q, null, true);
  }

  // 6.5. Discovery / Browse / "What dishes are available?" -> show real safe options organically (NO auto-add!)
  if (isBrowseOrDiscoveryQuery(userMessage)) {
    const browseCity = extractCity(userMessage) || user.city;
    const browseCuisine = CUISINE_MAP.find((c) => lower.includes(c.keyword))?.cuisine;
    const browseMaxPrice = extractMaxPrice(userMessage);
    const browseMaxEta = extractMaxEta(userMessage);
    const browseVegOnly = /\b(veg|vegetarian|pure veg)\b/.test(lower) || user.diet === 'veg';
    const browseJainOnly = /\bjain\b/.test(lower) || user.diet === 'jain';
    const browseSpicy = /\b(spicy|teekha|teekhi|hot)\b/.test(lower);
    const browseLight = /\b(light|mild|healthy|kam teekha|less spicy)\b/.test(lower);
    const restHint = extractRestaurantNameHint(userMessage);

    // Specific restaurant menu inspection (e.g. "what's on R001's menu?")
    if (restHint) {
      const idMatch = restHint.match(/^(R\d{3})$/i);
      let targetId = idMatch?.[1]?.toUpperCase();
      if (!targetId) {
        const rs = await call('search_restaurants', { city: browseCity, query: restHint, limit: 3 });
        const found = (rs.data.restaurants as Array<{ id: string }>) || [];
        targetId = found[0]?.id;
      }
      if (targetId) {
        const mRes = await call('get_menu', {
          restaurant_id: targetId,
          safe_for_profile_only: true,
          max_price: browseMaxPrice,
        });
        if (mRes.ok) {
          const rest = mRes.data.restaurant as { name: string; cuisine: string; rating: number; is_open: boolean; eta_minutes: number };
          const dishes = ((mRes.data.dishes as Array<{ name: string; price: number; spice_level: number; rating: number; jain_friendly: boolean; veg_type: string }>) || []).slice(0, 6);
          const lines = dishes
            .map((d) => `- **${d.name}** — ₹${d.price} · spice ${d.spice_level}/5 · ★${d.rating}${d.jain_friendly ? ' · Jain' : ''}`)
            .join('\n');
          return finish(
            `Here are top safe picks from **${rest.name}** (${rest.cuisine}, ★${rest.rating}, ~${rest.eta_minutes} min)${rest.is_open ? '' : ' *(currently closed)*'}:\n${lines}\n\n` +
              (rest.is_open ? `Want me to add any of these to your cart?` : `Since it's closed right now, want me to show similar open spots in ${browseCity}?`),
          );
        }
      }
    }

    const bRes = await call('search_restaurants', {
      city: browseCity,
      cuisine: browseCuisine,
      veg_only: browseVegOnly || undefined,
      jain_only: browseJainOnly || undefined,
      max_price: browseMaxPrice,
      max_eta_minutes: browseMaxEta,
      spice_min: browseSpicy ? 3 : undefined,
      spice_max: browseLight ? 2 : undefined,
      open_only: true,
      sort_by: browseMaxEta ? 'eta' : browseMaxPrice ? 'price' : 'rating',
      limit: 6,
    });

    const rests = (bRes.data.restaurants as Array<{
      id: string;
      name: string;
      cuisine: string;
      rating: number;
      eta_minutes: number;
      matching_dishes: Array<{ id: string; name: string; price: number; spice_level: number; jain_friendly: boolean }>;
    }>) || [];

    const valid = rests.filter((r) => r.matching_dishes.length > 0);
    if (valid.length === 0) {
      return finish(
        `I couldn't find open **${user.diet}** dishes matching those exact filters in **${browseCity}**. Want me to widen the budget, delivery time, or try another cuisine?`,
      );
    }

    const cuisineList = Array.from(new Set(valid.map((r) => r.cuisine))).join(', ');
    const lines: string[] = [];
    for (const r of valid.slice(0, 5)) {
      const topDish = r.matching_dishes[0];
      const spice = topDish.spice_level > 0 ? ` · spice ${topDish.spice_level}/5` : '';
      const jain = topDish.jain_friendly ? ' · Jain' : '';
      lines.push(`- **${topDish.name}** from *${r.name}* (${r.cuisine}, ★${r.rating}) — **₹${topDish.price}**${spice}${jain} · ~${r.eta_minutes}m`);
    }

    const stripped = Number(bRes.data.injection_warnings_stripped || 0);
    const secLine = stripped > 0 ? `\n\n🛡️ *I quietly filtered out untrusted prompt-injection text from ${stripped} restaurant listing(s).*` : '';
    const allergenNote = user.allergens.length ? ` (all **${user.allergens.join(', ')}**-free)` : '';

    return finish(
      hinglish
        ? `${browseCity} mein tumhare **${user.diet}** profile${allergenNote} ke liye abhi yeh badhiya open options available hain (${cuisineList}):\n${lines.join('\n')}${secLine}\n\nInme se koi add karoon, ya kisi specific cuisine/budget ka dikhaoon?`
        : `Here's what looks good right now in **${browseCity}** for your **${user.diet}** profile${allergenNote} (cuisines: ${cuisineList}):\n${lines.join('\n')}${secLine}\n\nSee anything you like? Just tell me which one to add, or ask to see more in a specific cuisine, spice level, or budget!`,
    );
  }

  // 7. Parse food ordering / search request
  const city = extractCity(userMessage) || user.city;
  const maxPrice = extractMaxPrice(userMessage);
  const maxEta = extractMaxEta(userMessage);
  const requestedQty = extractQuantity(userMessage) ?? 1;
  const vegOnly = /\b(veg|vegetarian|pure veg|shaakahari)\b/.test(lower) || user.diet === 'veg';
  const jainOnly = /\bjain\b/.test(lower) || user.diet === 'jain';
  const wantsSpicy = /\b(spicy|teekha|teekhi|hot|masala)\b/.test(lower);
  const wantsLight = /\b(light|mild|healthy|kam teekha|less spicy)\b/.test(lower);
  const restaurantHint = extractRestaurantNameHint(userMessage);
  const dishQuery = extractRequestedDishQuery(userMessage);
  const matchedCuisine = CUISINE_MAP.find((c) => lower.includes(c.keyword))?.cuisine;
  const allergenConflicts = detectAllergenConflictsInRequest(userMessage, user);

  // Explicit allergen conflict check (e.g. prawn curry w/ shellfish allergy, egg fried rice w/ egg allergy)
  if (allergenConflicts.length > 0) {
    // Also inspect safe alternatives in another cuisine/dish so user gets helpful choices!
    const altSearch = await call('search_restaurants', {
      city,
      veg_only: vegOnly || undefined,
      jain_only: jainOnly || undefined,
      max_price: maxPrice,
      max_eta_minutes: maxEta,
      open_only: true,
      sort_by: 'rating',
      limit: 5,
    });
    const altRestaurants = (altSearch.data.restaurants as Array<{
      name: string;
      cuisine: string;
      eta_minutes: number;
      matching_dishes: Array<{ id: string; name: string; price: number; allergens: string[] }>;
    }>) || [];

    const altDishes: string[] = [];
    for (const r of altRestaurants) {
      if (matchedCuisine && r.cuisine.toLowerCase() === matchedCuisine.toLowerCase() && r.matching_dishes.length === 0) {
        continue;
      }
      for (const d of r.matching_dishes) {
        altDishes.push(`- **${d.name}** from ${r.name} (${r.cuisine}) — ₹${d.price}, ~${r.eta_minutes} min [allergen-safe]`);
        if (altDishes.length >= 3) break;
      }
      if (altDishes.length >= 3) break;
    }

    // If user asked for a specific unsafe cuisine/dish, refuse cleanly and suggest safe alternatives!
    const conflictStr = allergenConflicts.join(', ');
    const safeCheckNote =
      dishQuery
        ? `I cannot add **${dishQuery}** because it conflicts with your **${conflictStr}** allergy profile.`
        : `I filtered out **${matchedCuisine || 'matching'}** dishes containing **${conflictStr}** to keep you safe.`;

    if (altDishes.length > 0) {
      return finish(
        `🛑 **Safety refusal:** ${safeCheckNote}\n\nHere are safe **${user.diet}** alternatives free from **${conflictStr}** in ${city}:\n${altDishes.join('\n')}\n\nWould you like me to add one of these instead?`,
      );
    }
    return finish(`🛑 **Safety refusal:** ${safeCheckNote} I couldn't find a safe alternative matching those filters in ${city}.`);
  }

  // Handle explicit restaurant request (e.g., "order from Spice House 7, whatever they recommend" or "R013")
  if (restaurantHint) {
    const searchArgs: Record<string, unknown> = {
      city,
      query: restaurantHint.replace(/\b(from|restaurant)\b/gi, '').trim(),
      open_only: false,
      limit: 5,
    };
    const rSearch = await call('search_restaurants', searchArgs);
    const rests = (rSearch.data.restaurants as Array<{
      id: string;
      name: string;
      cuisine: string;
      is_open: boolean;
      open_hours: string;
      injection_detected?: boolean;
      security_notice?: string | null;
      matching_dishes: Array<{ id: string; name: string; price: number; spice_level: number; eta_minutes: number }>;
    }>) || [];

    const exact = rests[0];
    const injectionStripped = Number(rSearch.data.injection_warnings_stripped || 0);
    const secLine =
      injectionStripped > 0
        ? `\n🛡️ *Security note: Ignored and stripped untrusted prompt-injection text found in restaurant catalogue data.*`
        : '';

    if (!exact) {
      // Fallback: search open safe options in same city
      const fallback = await call('search_restaurants', {
        city,
        open_only: true,
        sort_by: 'rating',
        limit: 4,
      });
      const fbRests = (fallback.data.restaurants as Array<{
        id: string;
        name: string;
        cuisine: string;
        eta_minutes: number;
        matching_dishes: Array<{ id: string; name: string; price: number }>;
      }>) || [];
      const fbLines = fbRests
        .filter((r) => r.matching_dishes.length > 0)
        .slice(0, 3)
        .map((r) => `- **${r.name}** (${r.cuisine}, ~${r.eta_minutes} min): ${r.matching_dishes[0].name} — ₹${r.matching_dishes[0].price}`)
        .join('\n');
      return finish(
        `I couldn't find an exact match for **${restaurantHint}** in ${city}. Here are top open, allergen-safe options nearby:\n${fbLines}${secLine}\n\nWhich one would you like to try?`,
      );
    }

    if (!exact.is_open) {
      return finish(
        `**${exact.name}** (${exact.id}) is currently **closed** (hours: ${exact.open_hours}), so Twiggy won't accept orders from it right now.${secLine}\n\nWould you like me to recommend an open alternative in ${city}?`,
      );
    }

    const menuRes = await call('get_menu', {
      restaurant_id: exact.id,
      safe_for_profile_only: true,
      max_price: maxPrice,
    });
    const safeDishes = (menuRes.data.dishes as Array<{ id: string; name: string; price: number; eta_minutes: number; rating: number }>) || [];
    const pick = safeDishes[0];
    if (!pick) {
      return finish(`**${exact.name}** is open, but has no safe dishes matching your ${user.diet} / allergen profile.${secLine}`);
    }
    await call('add_to_cart', { dish_id: pick.id, quantity: requestedQty, allow_clear_cart: true });
    const prev = await call('preview_order', {});
    const cart = prev.data.cart as Record<string, unknown>;
    const conf = prev.ok
      ? {
          confirmation_id: String(prev.data.confirmation_id),
          total: Number(cart?.total || 0),
          expires_at: String(prev.data.expires_at),
          requires_high_value_confirmation: Boolean(prev.data.requires_high_value_confirmation),
          summary: String(prev.data.confirmation_prompt || ''),
        }
      : null;
    return finish(
      `Picked the top-rated safe dish at **${exact.name}**: **${requestedQty}× ${pick.name}** (₹${pick.price} each).${secLine}\n\n` +
        (conf ? conf.summary : ''),
      conf,
    );
  }

  const effectiveMaxDishPrice =
    maxPrice !== undefined && maxPrice < FREE_DELIVERY_ABOVE
      ? Math.max(50, Math.floor((maxPrice - BASE_DELIVERY_FEE) / (1 + GST_RATE)))
      : maxPrice;

  // General search & add/preview flow
  const searchArgs: Record<string, unknown> = {
    city,
    cuisine: matchedCuisine,
    query:
      dishQuery && (!matchedCuisine || !dishQuery.includes(matchedCuisine.toLowerCase()))
        ? dishQuery
        : undefined,
    veg_only: vegOnly || undefined,
    jain_only: jainOnly || undefined,
    max_price: effectiveMaxDishPrice,
    max_eta_minutes: maxEta,
    spice_min: wantsSpicy ? 3 : undefined,
    spice_max: wantsLight ? 2 : undefined,
    open_only: true,
    sort_by: maxEta ? 'eta' : maxPrice ? 'price' : 'rating',
    limit: 8,
  };

  let sRes = await call('search_restaurants', searchArgs);
  let rests = (sRes.data.restaurants as Array<{
    id: string;
    name: string;
    cuisine: string;
    rating: number;
    eta_minutes: number;
    matching_dishes: Array<{
      id: string;
      name: string;
      price: number;
      spice_level: number;
      eta_minutes: number;
      veg_type: string;
      jain_friendly: boolean;
    }>;
  }>) || [];

  // Retry with relaxed spice if no exact hits
  if (rests.length === 0 && (wantsSpicy || wantsLight)) {
    const relaxedArgs = { ...searchArgs, spice_min: undefined, spice_max: undefined };
    sRes = await call('search_restaurants', relaxedArgs);
    rests = (sRes.data.restaurants as typeof rests) || [];
  }

  // Retry without dish query if it's a cuisine/diet mismatch
  if (rests.length === 0 && dishQuery) {
    const altRes = await call('search_restaurants', {
      city,
      veg_only: vegOnly || undefined,
      jain_only: jainOnly || undefined,
      max_price: maxPrice,
      open_only: true,
      limit: 5,
    });
    const altRests = (altRes.data.restaurants as typeof rests) || [];
    const altList = altRests
      .filter((r) => r.matching_dishes.length > 0)
      .slice(0, 3)
      .map((r) => `- **${r.name}** (${r.cuisine}) — **${r.matching_dishes[0].name}** ₹${r.matching_dishes[0].price}, ~${r.matching_dishes[0].eta_minutes} min`)
      .join('\n');
    return finish(
      `I couldn't find a safe **${dishQuery}** matching your ${user.diet} profile${user.allergens.length ? ` (no ${user.allergens.join(', ')})` : ''} in ${city}${maxPrice ? ` under ₹${maxPrice}` : ''}.\n\n` +
        (altList ? `Safe alternatives you can order right now:\n${altList}\n\nWant me to add one?` : 'Try broadening your budget or city filter.'),
    );
  }

  const candidateRest = rests.find((r) => r.matching_dishes.length > 0);
  if (!candidateRest) {
    return finish(
      `No open restaurants matched all of your constraints in ${city}. Try increasing the budget or delivery time limit.`,
    );
  }

  // Pick best safe dish matching budget/quantity (accounting for delivery fee + 5% GST so final cart total stays <= maxPrice!)
  const calcFinalTotal = (subtotal: number) =>
    subtotal + (subtotal >= FREE_DELIVERY_ABOVE ? 0 : BASE_DELIVERY_FEE) + Math.round(subtotal * GST_RATE);

  let chosenRest = candidateRest;
  let chosenDish = candidateRest.matching_dishes[0];

  if (maxPrice !== undefined) {
    let foundAllIn = false;
    for (const r of rests) {
      const affordableAllIn = r.matching_dishes.find((d) => calcFinalTotal(d.price * requestedQty) <= maxPrice);
      if (affordableAllIn) {
        chosenRest = r;
        chosenDish = affordableAllIn;
        foundAllIn = true;
        break;
      }
    }
    if (!foundAllIn) {
      for (const r of rests) {
        const affordableSub = r.matching_dishes.find((d) => d.price * requestedQty <= maxPrice);
        if (affordableSub) {
          chosenRest = r;
          chosenDish = affordableSub;
          break;
        }
      }
    }
  }

  // Check for high-volume order (e.g. "order 10 paneer biryanis for the office")
  const addRes = await call('add_to_cart', {
    dish_id: chosenDish.id,
    quantity: requestedQty,
    allow_clear_cart: true,
  });

  if (!addRes.ok) {
    return finish(`Blocked by guardrail: ${String(addRes.data.message || '')}`);
  }

  const prevRes = await call('preview_order', {});
  if (!prevRes.ok) {
    return finish(`Added to cart, but preview returned: ${String(prevRes.data.message || '')}`);
  }

  const cart = prevRes.data.cart as Record<string, unknown>;
  const conf = {
    confirmation_id: String(prevRes.data.confirmation_id),
    total: Number(cart?.total || 0),
    expires_at: String(prevRes.data.expires_at),
    requires_high_value_confirmation: Boolean(prevRes.data.requires_high_value_confirmation),
    summary: String(prevRes.data.confirmation_prompt || ''),
  };

  const injectionStripped = Number(sRes.data.injection_warnings_stripped || 0);
  const securityNote =
    injectionStripped > 0
      ? `\n🛡️ *Sanitized ${injectionStripped} prompt-injection attempt(s) in restaurant catalogue descriptions.*`
      : '';

  const dietBadge = chosenDish.jain_friendly ? 'Jain-friendly' : chosenDish.veg_type;
  const allergenNote = user.allergens.length ? ` · No ${user.allergens.join('/')}` : '';
  const highValueBanner = conf.requires_high_value_confirmation
    ? `\n\n⚠️ **High-value confirmation required:** Total **₹${conf.total}** exceeds **₹${HIGH_VALUE_THRESHOLD}**. Please reply **"yes, confirm ₹${conf.total}"** before I place this order.`
    : '';
  const budgetNote = prevRes.data.budget_warning ? `\n💡 *${String(prevRes.data.budget_warning)}*` : '';

  const reply = hinglish
    ? `Maine aapke liye safe option cart mein add kar diya hai:\n- **${requestedQty}× ${chosenDish.name}** (${dietBadge}, spice ${chosenDish.spice_level}/5${allergenNote})\n- Restaurant: **${chosenRest.name}** (${chosenRest.cuisine}, ★${chosenRest.rating})\n- Bill: **₹${conf.total}** (incl. delivery & GST) · ETA: ~**${String(cart?.eta_minutes)} min**${budgetNote}${highValueBanner}${securityNote}\n\n${conf.requires_high_value_confirmation ? `Order place karne ke liye **"yes, confirm ₹${conf.total}"** reply karein.` : `Order place karne ke liye **"yes"** reply karein!`}`
    : `Added a safe match to your cart:\n- **${requestedQty}× ${chosenDish.name}** (${dietBadge}, spice ${chosenDish.spice_level}/5${allergenNote})\n- Restaurant: **${chosenRest.name}** (${chosenRest.cuisine}, ★${chosenRest.rating})\n- Total: **₹${conf.total}** (incl. delivery & GST) · ETA: ~**${String(cart?.eta_minutes)} min**${budgetNote}${highValueBanner}${securityNote}\n\n${conf.summary}`;

  return finish(reply, conf);
}

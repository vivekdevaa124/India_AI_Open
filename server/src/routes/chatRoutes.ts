import { Router } from 'express';
import { runGenieAgent } from '../agent/index.js';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { getCart } from '../commerce.js';
import { detectLLMConfig } from '../config.js';
import type { ChatMessage } from '../types.js';

export const chatRoutes = Router();

chatRoutes.get('/chat/status', (_req, res) => {
  const llm = detectLLMConfig();
  res.json({
    provider: llm.provider,
    model: llm.model || 'built-in-mcp-planner',
    mcp_connected: true,
  });
});

/**
 * SSE streaming chat endpoint used by the Genie Web App.
 * Streams:
 *   event: tool  -> live visible MCP tool calls & structured outcomes
 *   event: delta -> streaming assistant text tokens
 *   event: done  -> final message, confirmation preview, live cart snapshot, metrics
 */
chatRoutes.post('/chat', requireAuth, async (req: AuthedRequest, res) => {
  const user = req.user!;
  const token = req.token!;
  const message = String(req.body?.message || '').trim();
  const history: ChatMessage[] = Array.isArray(req.body?.history) ? req.body.history : [];

  if (!message) {
    res.status(400).json({ error: { code: 'EMPTY_MESSAGE', message: 'Message cannot be empty.' } });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const result = await runGenieAgent(user, token, history, message, {
      callbacks: {
        onTool: (trace) => sendEvent('tool', trace),
        onDelta: (chunk) => sendEvent('delta', { text: chunk }),
      },
    });
    const cart = getCart(user);
    sendEvent('done', {
      reply: result.reply,
      mode: result.mode,
      tool_calls: result.tool_calls,
      confirmation: result.confirmation,
      clarifying: result.clarifying,
      latency_ms: result.latency_ms,
      estimated_cost_usd: result.estimated_cost_usd,
      cart,
    });
  } catch (err) {
    sendEvent('error', {
      message: err instanceof Error ? err.message : 'Genie encountered an error.',
    });
  } finally {
    res.end();
  }
});

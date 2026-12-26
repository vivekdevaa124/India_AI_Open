import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { MCP_SELF_URL } from '../config.js';
import { createTwiggyMcpServer } from '../mcp.js';
import { generateId } from '../security.js';
import type { ToolTraceEvent, User } from '../types.js';

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface McpCallOutcome {
  ok: boolean;
  data: Record<string, unknown>;
  error_code?: string;
  trace: ToolTraceEvent;
}

export class UserMcpSession {
  private client: Client;
  private transport: { close: () => Promise<void> };
  private server?: McpServer;
  private onTrace?: (event: ToolTraceEvent) => void;

  private constructor(
    client: Client,
    transport: { close: () => Promise<void> },
    onTrace?: (event: ToolTraceEvent) => void,
    server?: McpServer,
  ) {
    this.client = client;
    this.transport = transport;
    this.onTrace = onTrace;
    this.server = server;
  }

  static async connect(
    bearerToken: string,
    options: { mcpUrl?: string; onTrace?: (event: ToolTraceEvent) => void } = {},
  ): Promise<UserMcpSession> {
    const url = new URL(options.mcpUrl || MCP_SELF_URL);
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: {
        headers: {
          Authorization: `Bearer ${bearerToken}`,
        },
      },
    });
    const client = new Client(
      {
        name: 'twiggy-genie-web-agent',
        version: '1.0.0',
      },
      { capabilities: {} },
    );
    await client.connect(transport);
    return new UserMcpSession(client, transport, options.onTrace);
  }

  /**
   * Connects via official MCP InMemoryTransport for serverless runtimes (e.g. Vercel)
   * where self-HTTP loopback to 127.0.0.1 is unavailable.
   * Executes the exact same MCP JSON-RPC protocol, Zod schemas, and server guardrails.
   */
  static async connectInProcess(
    user: User,
    options: { onTrace?: (event: ToolTraceEvent) => void } = {},
  ): Promise<UserMcpSession> {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createTwiggyMcpServer(user);
    const client = new Client(
      {
        name: 'twiggy-genie-web-agent',
        version: '1.0.0',
      },
      { capabilities: {} },
    );
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return new UserMcpSession(client, clientTransport, options.onTrace, server);
  }

  async listTools(): Promise<McpToolDefinition[]> {
    const res = await this.client.listTools();
    return res.tools.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema as Record<string, unknown>,
    }));
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<McpCallOutcome> {
    const start = Date.now();
    const traceId = generateId('tc');
    try {
      const res = await this.client.callTool({ name, arguments: args });
      const duration = Date.now() - start;
      const isError = Boolean(res.isError);
      let parsed: Record<string, unknown> = {};

      if (res.structuredContent && typeof res.structuredContent === 'object') {
        parsed = res.structuredContent as Record<string, unknown>;
      } else if (Array.isArray(res.content) && res.content[0] && 'text' in res.content[0]) {
        try {
          parsed = JSON.parse(String((res.content[0] as { text: string }).text));
        } catch {
          parsed = { raw: String((res.content[0] as { text: string }).text) };
        }
      }

      const errorCode = isError ? String(parsed.error_code || 'TOOL_ERROR') : undefined;
      const trace: ToolTraceEvent = {
        id: traceId,
        tool: name,
        args,
        ok: !isError,
        error_code: errorCode,
        duration_ms: duration,
        summary: summarizeToolResult(name, !isError, parsed),
        result: parsed,
      };
      this.onTrace?.(trace);

      return {
        ok: !isError,
        data: parsed,
        error_code: errorCode,
        trace,
      };
    } catch (err) {
      const duration = Date.now() - start;
      const message = err instanceof Error ? err.message : 'MCP call failed';
      const data = { error_code: 'MCP_TRANSPORT_ERROR', message };
      const trace: ToolTraceEvent = {
        id: traceId,
        tool: name,
        args,
        ok: false,
        error_code: 'MCP_TRANSPORT_ERROR',
        duration_ms: duration,
        summary: `${name} failed: ${message}`,
        result: data,
      };
      this.onTrace?.(trace);
      return { ok: false, data, error_code: 'MCP_TRANSPORT_ERROR', trace };
    }
  }

  async close(): Promise<void> {
    try {
      await this.client.close();
    } catch {
      // ignore
    }
    try {
      await this.transport.close();
    } catch {
      // ignore
    }
    if (this.server) {
      try {
        await this.server.close();
      } catch {
        // ignore
      }
    }
  }
}

function summarizeToolResult(tool: string, ok: boolean, data: Record<string, unknown>): string {
  if (!ok) {
    return `${tool} blocked (${String(data.error_code || 'ERROR')}): ${String(data.message || '')}`.slice(0, 140);
  }
  if (tool === 'search_restaurants') {
    const count = Array.isArray(data.restaurants) ? data.restaurants.length : 0;
    const stripped = Number(data.injection_warnings_stripped || 0);
    return `Found ${count} restaurant(s) in ${String(data.city_searched || '')}${stripped ? ` · ${stripped} injection(s) sanitized` : ''}`;
  }
  if (tool === 'get_menu') {
    const dishes = Array.isArray(data.dishes) ? data.dishes.length : 0;
    const rest = data.restaurant as Record<string, unknown> | undefined;
    return `Loaded ${dishes} dish(es) from ${String(rest?.name || 'restaurant')}`;
  }
  if (tool === 'add_to_cart' || tool === 'update_cart_item' || tool === 'clear_cart') {
    return String(data.message || `${tool} succeeded`).slice(0, 140);
  }
  if (tool === 'view_cart') {
    return `Cart: ${String(data.item_count || 0)} item(s), ₹${String(data.total || 0)}`;
  }
  if (tool === 'preview_order') {
    return `Confirmation ${String(data.confirmation_id || '')} issued`;
  }
  if (tool === 'place_order') {
    const order = data.order as Record<string, unknown> | undefined;
    return `Order ${String(order?.id || '')} PLACED (₹${String(order?.total || 0)})`;
  }
  if (tool === 'track_order') {
    return `Order ${String(data.id || '')}: ${String(data.status || '')}`;
  }
  if (tool === 'cancel_order') {
    return String(data.message || 'Order cancelled');
  }
  return `${tool} completed`;
}

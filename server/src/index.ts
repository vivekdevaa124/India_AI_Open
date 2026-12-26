import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { detectLLMConfig, IS_VERCEL, PORT, WEB_DIST_DIR } from './config.js';
import { getDb } from './db.js';
import { handleMcpRequest } from './mcp.js';
import { authRoutes } from './routes/authRoutes.js';
import { chatRoutes } from './routes/chatRoutes.js';
import { commerceRoutes } from './routes/commerceRoutes.js';
import { groupRoutes } from './routes/groupRoutes.js';

export function createApp() {
  // Ensure database schema & dataset seed run immediately on startup
  getDb();

  const app = express();
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN || '*',
      exposedHeaders: ['Mcp-Session-Id'],
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    const llm = detectLLMConfig();
    res.json({
      status: 'ok',
      service: 'twiggy-genie',
      mcp_endpoint: '/mcp',
      agent_mode: llm.provider === 'fallback' ? 'built-in-mcp-planner' : `${llm.provider}:${llm.model}`,
      timestamp: new Date().toISOString(),
    });
  });

  // Remote Streamable HTTP MCP endpoint (per-user Bearer token auth)
  app.all('/mcp', (req, res) => {
    handleMcpRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        res.status(500).json({ error: String(err) });
      }
    });
  });

  // REST API routes (including required POST /api/eval/token)
  app.use('/api', authRoutes);
  app.use('/api', commerceRoutes);
  app.use('/api', chatRoutes);
  app.use('/api', groupRoutes);

  // Serve built React SPA when running standalone (Vercel serves web/dist via CDN)
  if (!IS_VERCEL && fs.existsSync(WEB_DIST_DIR)) {
    app.use(express.static(WEB_DIST_DIR));
    app.get(/^(?!\/api|\/mcp|\/health).*/, (_req, res) => {
      res.sendFile(path.join(WEB_DIST_DIR, 'index.html'));
    });
  }

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith(path.join('src', 'index.ts')) ||
  process.argv[1] && path.resolve(process.argv[1]).endsWith(path.join('dist', 'index.js'));

if (isMain) {
  process.on('unhandledRejection', (reason) => {
    console.error('[Twiggy] Unhandled promise rejection:', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[Twiggy] Uncaught exception:', err);
  });

  const app = createApp();
  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    const llm = detectLLMConfig();
    console.log(`Twiggy Genie listening on http://localhost:${PORT}`);
    console.log(`  MCP endpoint : http://localhost:${PORT}/mcp (Streamable HTTP, Bearer auth)`);
    console.log(`  Eval token   : POST http://localhost:${PORT}/api/eval/token`);
    console.log(`  Agent mode   : ${llm.provider === 'fallback' ? 'built-in-mcp-planner' : `${llm.provider}:${llm.model}`}`);
  });

  const shutdown = (signal: string) => {
    console.log(`[Twiggy] Received ${signal}, shutting down gracefully...`);
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

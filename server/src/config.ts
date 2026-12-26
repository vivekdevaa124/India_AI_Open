import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root .env if present
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const IS_VERCEL = Boolean(process.env.VERCEL);
export const PROJECT_ROOT = fs.existsSync(path.resolve(__dirname, '../../data'))
  ? path.resolve(__dirname, '../..')
  : process.cwd();
export const DATA_DIR = path.resolve(PROJECT_ROOT, 'data');
export const WEB_DIST_DIR = path.resolve(PROJECT_ROOT, 'web/dist');

export const PORT = Number(process.env.PORT || 3001);
export const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : IS_VERCEL
    ? '/tmp/twiggy.db'
    : path.resolve(PROJECT_ROOT, 'twiggy.db');

export const TOKEN_SECRET =
  process.env.TOKEN_SECRET ||
  process.env.GEMINI_API_KEY ||
  process.env.GROQ_API_KEY ||
  'twiggy-genie-hmac-secret-change-in-prod';

export const CONFIRMATION_TTL_MINUTES = Number(process.env.CONFIRMATION_TTL_MINUTES || 10);
export const SIMULATOR_STAGE_SECONDS = Number(process.env.SIMULATOR_STAGE_SECONDS || 25);
export const HIGH_VALUE_THRESHOLD = 2000;
export const BASE_DELIVERY_FEE = 29;
export const FREE_DELIVERY_ABOVE = 499;
export const GST_RATE = 0.05;

export const MCP_SELF_URL =
  process.env.MCP_SELF_URL || `http://127.0.0.1:${PORT}/mcp`;

export const CITY_CENTERS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.968, lng: 77.5871, defaultAddress: '100 Feet Road, Indiranagar, Bengaluru' },
  Mumbai: { lat: 19.059, lng: 72.8782, defaultAddress: 'Linking Road, Bandra West, Mumbai' },
  Delhi: { lat: 28.6225, lng: 77.2146, defaultAddress: 'Block C, Connaught Place, New Delhi' },
  Hyderabad: { lat: 17.3892, lng: 78.4804, defaultAddress: 'Road No. 12, Banjara Hills, Hyderabad' },
  Chennai: { lat: 13.0689, lng: 80.2747, defaultAddress: 'Cathedral Road, Gopalapuram, Chennai' },
  Pune: { lat: 18.5116, lng: 73.8745, defaultAddress: 'FC Road, Shivajinagar, Pune' },
};

export function resolveCityCenter(city: string): { city: string; lat: number; lng: number; defaultAddress: string } {
  const normalized = city.trim().toLowerCase();
  const aliases: Record<string, string> = {
    bangalore: 'Bengaluru',
    blr: 'Bengaluru',
    bengaluru: 'Bengaluru',
    bombay: 'Mumbai',
    mumbai: 'Mumbai',
    delhi: 'Delhi',
    'new delhi': 'Delhi',
    ncr: 'Delhi',
    hyd: 'Hyderabad',
    hyderabad: 'Hyderabad',
    madras: 'Chennai',
    chennai: 'Chennai',
    pune: 'Pune',
    poona: 'Pune',
  };
  const canonical = aliases[normalized] || Object.keys(CITY_CENTERS).find((c) => c.toLowerCase() === normalized) || 'Bengaluru';
  return { city: canonical, ...CITY_CENTERS[canonical] };
}

export interface LLMConfig {
  provider: 'gemini' | 'groq' | 'openrouter' | 'openai' | 'fallback';
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export function detectLLMConfig(): LLMConfig {
  const forced = (process.env.LLM_PROVIDER || 'auto').toLowerCase();
  if (forced === 'fallback' || forced === 'local' || forced === 'none') {
    return { provider: 'fallback' };
  }
  if ((forced === 'auto' || forced === 'gemini') && process.env.GEMINI_API_KEY) {
    return {
      provider: 'gemini',
      apiKey: process.env.GEMINI_API_KEY,
      model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    };
  }
  if ((forced === 'auto' || forced === 'groq') && process.env.GROQ_API_KEY) {
    return {
      provider: 'groq',
      apiKey: process.env.GROQ_API_KEY,
      model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
      baseUrl: 'https://api.groq.com/openai/v1',
    };
  }
  if ((forced === 'auto' || forced === 'openrouter') && process.env.OPENROUTER_API_KEY) {
    return {
      provider: 'openrouter',
      apiKey: process.env.OPENROUTER_API_KEY,
      model: process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash-preview',
      baseUrl: 'https://openrouter.ai/api/v1',
    };
  }
  if ((forced === 'auto' || forced === 'openai') && process.env.OPENAI_API_KEY) {
    return {
      provider: 'openai',
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
    };
  }
  return { provider: 'fallback' };
}

// Server-only configuration. Never import this file from src/ (browser bundle).
// Keys are read from login_workspace/server/.env or the process environment and
// are never logged, serialised or returned in any response.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type ProviderName = 'gemini' | 'openai';

export interface ServerConfig {
  provider: ProviderName;
  geminiApiKey: string | null;
  geminiModel: string;
  geminiBaseUrl: string;
  openaiApiKey: string | null;
  openaiModel: string;
  openaiBaseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  liveCallsEnabled: boolean;
  backendUrl: string;
  dbPath: string;
  port: number;
  allowedOrigin: string;
  maxBodyBytes: number;
  /** Binary document uploads (POST .../documents/upload). Default 30 MiB, hard cap 50 MiB. */
  maxUploadBytes: number;
}

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));

export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function loadConfig(env: Record<string, string | undefined> = readDefaultEnv()): ServerConfig {
  const provider = (env.AI_PROVIDER || 'gemini').toLowerCase();
  if (provider !== 'gemini' && provider !== 'openai') {
    throw new Error(`Unsupported AI_PROVIDER "${provider}" (expected gemini | openai)`);
  }
  return {
    provider,
    geminiApiKey: env.GEMINI_API_KEY || null,
    geminiModel: env.GEMINI_MODEL || 'gemini-3-flash-preview',
    geminiBaseUrl: env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta',
    openaiApiKey: env.OPENAI_API_KEY || null,
    openaiModel: env.OPENAI_MODEL || 'gpt-5-mini',
    openaiBaseUrl: env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    timeoutMs: clampInt(env.AI_TIMEOUT_MS, 25000, 1000, 120000),
    maxRetries: clampInt(env.AI_MAX_RETRIES, 2, 0, 3),
    liveCallsEnabled: env.AI_LIVE_CALLS_ENABLED === 'true',
    backendUrl: (env.BACKEND_URL || 'http://localhost:8000').replace(/\/+$/, ''),
    dbPath: resolve(SERVER_DIR, env.AGENT_DB_PATH || 'data/agents.dev.db'),
    port: clampInt(env.AGENT_SERVER_PORT, 8787, 1024, 65535),
    allowedOrigin: env.ALLOWED_ORIGIN || 'http://localhost:5174',
    maxBodyBytes: clampInt(env.AGENT_MAX_BODY_BYTES, 2_000_000, 10_000, 20_000_000),
    maxUploadBytes: clampInt(env.AGENT_MAX_UPLOAD_BYTES, 30 * 1024 * 1024, 1024 * 1024, 50 * 1024 * 1024),
  };
}

function readDefaultEnv(): Record<string, string | undefined> {
  const file = resolve(SERVER_DIR, '.env');
  const fromFile = existsSync(file) ? parseEnvFile(readFileSync(file, 'utf8')) : {};
  return { ...fromFile, ...process.env };
}

/** Safe, key-free view of config for health checks and logs. */
export function describeConfig(cfg: ServerConfig) {
  return {
    provider: cfg.provider,
    model: cfg.provider === 'gemini' ? cfg.geminiModel : cfg.openaiModel,
    keyConfigured: Boolean(cfg.provider === 'gemini' ? cfg.geminiApiKey : cfg.openaiApiKey),
    liveCallsEnabled: cfg.liveCallsEnabled,
    timeoutMs: cfg.timeoutMs,
    maxRetries: cfg.maxRetries,
  };
}

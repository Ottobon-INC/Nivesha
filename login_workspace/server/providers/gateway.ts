import type { ServerConfig } from '../config.ts';
import { GeminiProvider } from './gemini.ts';
import { OpenAiProvider } from './openai.ts';
import { GatewayError, redactSecrets } from './types.ts';
import type { FetchLike, LlmJsonRequest, LlmJsonResult, LlmProvider } from './types.ts';

export interface GatewayOptions {
  timeoutMs: number;
  maxRetries: number;
  liveCallsEnabled: boolean;
  /** Base backoff in ms; attempt n waits base * 2^(n-1). */
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  secrets?: Array<string | null>;
}

export function createProvider(cfg: ServerConfig, fetchImpl: FetchLike = fetch): LlmProvider {
  if (cfg.provider === 'gemini') {
    if (!cfg.geminiApiKey) throw new GatewayError('CONFIG', 'GEMINI_API_KEY is not configured');
    return new GeminiProvider({ apiKey: cfg.geminiApiKey, model: cfg.geminiModel, baseUrl: cfg.geminiBaseUrl, fetchImpl });
  }
  if (!cfg.openaiApiKey) throw new GatewayError('CONFIG', 'OPENAI_API_KEY is not configured');
  return new OpenAiProvider({ apiKey: cfg.openaiApiKey, model: cfg.openaiModel, baseUrl: cfg.openaiBaseUrl, fetchImpl });
}

export class LlmGateway {
  private readonly provider: LlmProvider;
  private readonly opts: GatewayOptions;

  constructor(provider: LlmProvider, opts: GatewayOptions) {
    this.provider = provider;
    this.opts = { ...opts, maxRetries: Math.min(3, Math.max(0, opts.maxRetries)) };
  }

  static fromConfig(cfg: ServerConfig, fetchImpl: FetchLike = fetch): LlmGateway {
    return new LlmGateway(createProvider(cfg, fetchImpl), {
      timeoutMs: cfg.timeoutMs,
      maxRetries: cfg.maxRetries,
      liveCallsEnabled: cfg.liveCallsEnabled,
      secrets: [cfg.geminiApiKey, cfg.openaiApiKey],
    });
  }

  /** Calls the provider with timeout + bounded retries, then parses JSON. Never returns partial data. */
  async generateJson(req: LlmJsonRequest): Promise<LlmJsonResult> {
    if (!this.opts.liveCallsEnabled) {
      throw new GatewayError('LIVE_CALLS_DISABLED', 'Live AI calls are disabled (set AI_LIVE_CALLS_ENABLED=true after approval)');
    }
    const started = Date.now();
    const sleep = this.opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const backoff = this.opts.backoffMs ?? 500;
    let lastError: GatewayError | null = null;

    for (let attempt = 1; attempt <= this.opts.maxRetries + 1; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.opts.timeoutMs);
      try {
        const rawText = await this.provider.completeJson(req, controller.signal);
        const json = parseJsonStrict(rawText);
        return {
          provider: this.provider.name,
          model: this.provider.model,
          rawText,
          json,
          latencyMs: Date.now() - started,
          attempts: attempt,
        };
      } catch (err) {
        lastError = this.normalise(err, controller.signal.aborted);
        if (!lastError.retryable || attempt > this.opts.maxRetries) break;
        await sleep(backoff * 2 ** (attempt - 1));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError ?? new GatewayError('NETWORK', 'Unknown gateway failure');
  }

  private normalise(err: unknown, timedOut: boolean): GatewayError {
    const secrets = this.opts.secrets ?? [];
    if (timedOut) return new GatewayError('TIMEOUT', `Provider timed out after ${this.opts.timeoutMs}ms`, null, true);
    if (err instanceof GatewayError) {
      return new GatewayError(err.code, redactSecrets(err.message, secrets), err.status, err.retryable);
    }
    const msg = err instanceof Error ? err.message : String(err);
    return new GatewayError('NETWORK', redactSecrets(`Network error: ${msg}`, secrets), null, true);
  }
}

/** Accepts a bare JSON object or one fenced in ```json. Anything else is a BAD_RESPONSE. */
export function parseJsonStrict(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1] : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    throw new GatewayError('BAD_RESPONSE', 'Provider output was not valid JSON', null, false);
  }
}

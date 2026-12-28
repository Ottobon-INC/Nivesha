// Provider-neutral contract. Agents depend only on this file, never on a vendor SDK/URL.

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** Binary evidence (PDF page images, slide images, photos) sent alongside the first user message. */
export interface LlmAttachment {
  label: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  dataBase64: string;
}

export const ATTACHMENT_MIME_TYPES: readonly LlmAttachment['mimeType'][] = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

export interface LlmJsonRequest {
  system: string;
  messages: LlmMessage[];
  attachments?: LlmAttachment[];
  temperature?: number;
  maxOutputTokens?: number;
}

export interface LlmJsonResult {
  provider: string;
  model: string;
  rawText: string;
  json: unknown;
  latencyMs: number;
  attempts: number;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  /** Single attempt. Must throw a GatewayError subclass on failure. */
  completeJson(req: LlmJsonRequest, signal: AbortSignal): Promise<string>;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type GatewayErrorCode =
  | 'CONFIG'
  | 'LIVE_CALLS_DISABLED'
  | 'TIMEOUT'
  | 'HTTP'
  | 'BAD_RESPONSE'
  | 'NETWORK';

export class GatewayError extends Error {
  readonly code: GatewayErrorCode;
  readonly status: number | null;
  readonly retryable: boolean;
  constructor(code: GatewayErrorCode, message: string, status: number | null = null, retryable = false) {
    super(message);
    this.name = 'GatewayError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

/** Remove anything that looks like a credential before it can reach logs or clients. */
export function redactSecrets(text: string, secrets: Array<string | null | undefined>): string {
  let out = text;
  for (const s of secrets) {
    if (s && s.length >= 6) out = out.split(s).join('[REDACTED]');
  }
  return out.replace(/([?&]key=)[^&\s"]+/gi, '$1[REDACTED]').replace(/(Bearer\s+)[A-Za-z0-9._-]+/g, '$1[REDACTED]');
}

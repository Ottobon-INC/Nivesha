import { GatewayError, redactSecrets } from './types.ts';
import type { FetchLike, LlmJsonRequest, LlmProvider } from './types.ts';

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini';
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(opts: { apiKey: string; model: string; baseUrl: string; fetchImpl: FetchLike }) {
    this.apiKey = opts.apiKey;
    this.model = opts.model.replace(/^models\//, '');
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = opts.fetchImpl;
  }

  async completeJson(req: LlmJsonRequest, signal: AbortSignal): Promise<string> {
    // Key travels in a header, never in the URL (URLs end up in proxy/access logs).
    const url = `${this.baseUrl}/models/${encodeURIComponent(this.model)}:generateContent`;
    const body = {
      system_instruction: { parts: [{ text: req.system }] },
      contents: req.messages.map((m, i) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [
          { text: m.content },
          // Attachments ride on the first user message only, each preceded by its label for citation.
          ...(i === firstUserIndex(req)
            ? (req.attachments ?? []).flatMap((a) => [{ text: `[Attachment ${a.label}]` }, { inline_data: { mime_type: a.mimeType, data: a.dataBase64 } }])
            : []),
        ],
      })),
      generationConfig: {
        response_mime_type: 'application/json',
        temperature: req.temperature ?? 0.1,
        ...(req.maxOutputTokens ? { maxOutputTokens: req.maxOutputTokens } : {}),
      },
    };
    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) {
      const detail = redactSecrets((await safeText(res)).slice(0, 300), [this.apiKey]);
      throw new GatewayError('HTTP', `Gemini HTTP ${res.status}: ${detail}`, res.status, isRetryableStatus(res.status));
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!text.trim()) {
      throw new GatewayError('BAD_RESPONSE', `Gemini returned no content (finishReason=${data.candidates?.[0]?.finishReason ?? 'none'})`);
    }
    return text;
  }
}

export function firstUserIndex(req: LlmJsonRequest): number {
  return req.messages.findIndex((m) => m.role === 'user');
}

export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}

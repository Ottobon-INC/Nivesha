import { firstUserIndex, isRetryableStatus, safeText } from './gemini.ts';
import { GatewayError, redactSecrets } from './types.ts';
import type { FetchLike, LlmJsonRequest, LlmProvider } from './types.ts';

/** OpenAI Chat Completions adapter (JSON mode). Same contract as GeminiProvider. */
export class OpenAiProvider implements LlmProvider {
  readonly name = 'openai';
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(opts: { apiKey: string; model: string; baseUrl: string; fetchImpl: FetchLike }) {
    this.apiKey = opts.apiKey;
    this.model = opts.model;
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = opts.fetchImpl;
  }

  async completeJson(req: LlmJsonRequest, signal: AbortSignal): Promise<string> {
    const body = {
      model: this.model,
      response_format: { type: 'json_object' },
      temperature: req.temperature ?? 0.1,
      ...(req.maxOutputTokens ? { max_completion_tokens: req.maxOutputTokens } : {}),
      messages: [
        { role: 'system', content: req.system },
        ...req.messages.map((m, i) =>
          i === firstUserIndex(req) && req.attachments?.length
            ? {
                role: m.role,
                content: [
                  { type: 'text', text: m.content },
                  ...req.attachments.flatMap((a) => [
                    { type: 'text', text: `[Attachment ${a.label}]` },
                    a.mimeType === 'application/pdf'
                      ? { type: 'file', file: { filename: `${a.label}.pdf`, file_data: `data:${a.mimeType};base64,${a.dataBase64}` } }
                      : { type: 'image_url', image_url: { url: `data:${a.mimeType};base64,${a.dataBase64}` } },
                  ]),
                ],
              }
            : m,
        ),
      ],
    };
    const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) {
      const detail = redactSecrets((await safeText(res)).slice(0, 300), [this.apiKey]);
      throw new GatewayError('HTTP', `OpenAI HTTP ${res.status}: ${detail}`, res.status, isRetryableStatus(res.status));
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string | null } }> };
    const text = data.choices?.[0]?.message?.content ?? '';
    if (!text.trim()) throw new GatewayError('BAD_RESPONSE', 'OpenAI returned no content');
    return text;
  }
}

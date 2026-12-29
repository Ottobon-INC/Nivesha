// DEVELOPMENT-ONLY mock provider for demonstrations while live AI is disabled.
//
// It performs a generic, deterministic, rule-based reading of the uploaded source text (lines that state an amount or a
// capacity) and returns it in the model output shape. It contains no venture-specific answers. Every fact it returns is
// then validated by the same evidence, financial, mapping and verification pipeline as a real model response, so
// anything it gets wrong is rejected or held for review exactly as a model error would be.
//
// Activation requires AI_PROVIDER=mock AND AGENT_DEV_MOCK_PROVIDER=true AND NODE_ENV !== 'production'. Results are
// labelled provider "mock-dev" and model "rule-based-demo" so they are never mistaken for AI extraction.
import { labelConcept } from '../contracts/mappingRegistry.ts';
import type { JsonGenerator } from '../agents/founderIntelligence.ts';
import type { LlmJsonRequest, LlmJsonResult } from './types.ts';

export const MOCK_PROVIDER = 'mock-dev';
export const MOCK_MODEL = 'rule-based-demo';

export function mockProviderAllowed(env: Record<string, string | undefined>): { allowed: boolean; reason: string } {
  if (env.NODE_ENV === 'production') return { allowed: false, reason: 'the mock provider is never available in production' };
  if (env.AGENT_DEV_MOCK_PROVIDER !== 'true') return { allowed: false, reason: 'AGENT_DEV_MOCK_PROVIDER=true is required to use the development mock provider' };
  return { allowed: true, reason: 'development mock provider explicitly enabled' };
}

const MONEY = /(?:₹|rs\.?|inr)\s?([\d,]+(?:\.\d+)?)\s*(crore|cr|lakh|lac|million|thousand)?/i;
const QUANTITY = /\b([\d,]{2,}(?:\.\d+)?)\s+(units|pairs|tonnes|tons|pieces|sq\.?\s?ft|square feet|users|customers|flats|screens)\b/i;
const FY = /\bFY\s?(\d{2,4})(?:\s?[-–/]\s?(\d{2,4}))?\b/i;

function scaleOf(s: string | undefined): string | null {
  const t = (s ?? '').toLowerCase();
  return t.startsWith('cr') ? 'crore' : t.startsWith('la') ? 'lakh' : t === 'million' ? 'million' : t === 'thousand' ? 'thousand' : null;
}
function kindOf(line: string): string {
  const t = line.toLowerCase();
  if (/\b(seeking|raise|raising|looking to raise|investment sought|capital requirement)\b/.test(t)) return 'proposal';
  if (/\b(expect|projected|forecast|will reach|target|plan to)\b/.test(t)) return 'forecast';
  return 'claimed_actual';
}
function metricOf(line: string): string {
  const t = line.toLowerCase();
  if (/\b(seeking|raise|raising|investment sought|capital requirement)\b/.test(t)) return 'capital sought';
  for (const k of ['net profit', 'ebitda', 'revenue', 'turnover', 'project cost', 'budget', 'capex', 'debt', 'valuation', 'installed capacity', 'capacity', 'users', 'customers']) if (t.includes(k)) return k;
  return 'statement';
}

interface Payload {
  trustedVentureId: string;
  template: { key: string; questions: Array<{ number: string; question: string; points: string[] }> } | null;
  sources: Array<{ id: string; title: string; kind: string; text: string }>;
}

export function mockFounderIntelligence(payload: Payload): Record<string, unknown> {
  const facts: Array<Record<string, unknown>> = [];
  for (const src of payload.sources) {
    src.text.split('\n').forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.length > 400) return;
      const money = line.match(MONEY);
      const qty = money ? null : line.match(QUANTITY);
      if (!money && !qty) return;
      const fy = line.match(FY);
      const firstPerson = /\b(we|our|us|the company)\b/i.test(line);
      facts.push({
        id: `M${facts.length + 1}`, subject: firstPerson ? 'the company' : line.split(/\s+/).slice(0, 4).join(' '), metric: metricOf(line), raw: line,
        value: Number((money ?? qty)![1].replace(/,/g, '')), unit: qty ? qty[2] : null, currency: money ? 'INR' : null, scale: money ? scaleOf(money[2]) : null,
        period: fy ? fy[0] : null, kind: kindOf(line), evidence: [{ sourceId: src.id, location: `Line ${i + 1}`, excerpt: line, sourceAuthor: 'founder' }],
        formula: null, inputFactIds: [],
      });
    });
  }
  const used = new Set<string>();
  const answers = (payload.template?.questions ?? []).map((q) => {
    const points = q.points.map((name) => {
      const want = labelConcept(name, null);
      const hit = want ? facts.find((f) => !used.has(String(f.id)) && (labelConcept(String(f.metric), null) ?? labelConcept(String(f.raw), null)) === want) : undefined;
      if (hit) used.add(String(hit.id));
      return hit ? { name, status: 'provided', factIds: [hit.id], gap: null } : { name, status: 'missing', factIds: [], gap: 'No responsive evidence.' };
    });
    const ids = points.flatMap((p) => p.factIds);
    return { number: q.number, question: q.question, points, status: ids.length ? 'partial' : 'missing', draft: '', factIds: ids };
  });
  return {
    run: { ventureId: payload.trustedVentureId, template: payload.template?.key ?? null, coverage: 'complete', access: 'admin_only', review: 'pending' },
    sources: [], profile: { entity: null, industry: null, stage: null, transaction: null, people: [], factIds: [] },
    facts, answers, unmappedFactIds: facts.map((f) => String(f.id)).filter((id) => !used.has(id)), conflicts: [], story: [], preparation: [], research: [], adminFollowUp: [],
  };
}

export class MockProvider implements JsonGenerator {
  async generateJson(req: LlmJsonRequest): Promise<LlmJsonResult> {
    const content = req.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
    const payload = JSON.parse(content.slice(content.indexOf('{'))) as Payload;
    return { provider: MOCK_PROVIDER, model: MOCK_MODEL, rawText: '', json: mockFounderIntelligence(payload), latencyMs: 0, attempts: 1 };
  }
}

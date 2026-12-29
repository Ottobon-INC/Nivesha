// Contract every agent's model output must satisfy before anything is staged.
//  * The model proposes; the server decides. Confidentiality, review state and verification never come from model output.
//  * Quote / figure / term matching are EVIDENCE-LOCATION checks only. Every accepted AI claim is an unverified draft
//    that requires Admin review.
//  * Unsupported claims are rejected with a reason, never relabelled. Source-located facts that cannot be stored in a
//    typed field are retained as INTERNAL drafts for Admin mapping.
import { getFieldVisibilityPolicy } from '../../src/portal/utils/fieldVisibilityPolicy.ts';
import type { ConditionalArrangementGroup, TemplateQuestion } from '../../src/portal/types/templates.ts';
import { getFieldSpec, METRIC_LEXICON } from './fieldSchema.ts';
import type { FieldSpec, ItemSchema, Metric, PeriodNature } from './fieldSchema.ts';
import { applicableQuestions, getRegisteredTemplate, isValidQuestionPath } from './templateRegistry.ts';
import type { RegisteredTemplate } from './templateRegistry.ts';

export const AGENT_NAMES = ['founder_intelligence', 'due_diligence', 'investor_intelligence', 'matching'] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

// ---------- confidentiality (fail closed) ----------

export const CONFIDENTIALITY_LEVELS = ['INVESTOR_PRE_CONSENT', 'INVESTOR_POST_CONSENT', 'FOUNDER_PRIVATE', 'INTERNAL_ADMIN'] as const;
export type ConfidentialityLevel = (typeof CONFIDENTIALITY_LEVELS)[number];
export const CONFIDENTIALITY_RANK: Record<ConfidentialityLevel, number> = {
  INVESTOR_PRE_CONSENT: 0,
  INVESTOR_POST_CONSENT: 1,
  FOUNDER_PRIVATE: 2,
  INTERNAL_ADMIN: 3,
};
const POLICY_TO_LEVEL: Record<string, ConfidentialityLevel> = {
  PRE_CONSENT_INVESTOR: 'INVESTOR_PRE_CONSENT',
  POST_CONSENT_INVESTOR: 'INVESTOR_POST_CONSENT',
  FOUNDER_AND_ADMIN: 'FOUNDER_PRIVATE',
  ADMIN_INTERNAL_ONLY: 'INTERNAL_ADMIN',
};

/** Unknown or missing level ⇒ INTERNAL_ADMIN. */
export function toKnownLevel(level: unknown): ConfidentialityLevel {
  return (CONFIDENTIALITY_LEVELS as readonly string[]).includes(level as string) ? (level as ConfidentialityLevel) : 'INTERNAL_ADMIN';
}

export function strictestLevel(levels: ConfidentialityLevel[]): ConfidentialityLevel {
  if (levels.length === 0) return 'INTERNAL_ADMIN';
  return levels.reduce((a, b) => (CONFIDENTIALITY_RANK[b] > CONFIDENTIALITY_RANK[a] ? b : a));
}

/** Authoritative: strictest of field policy (default-deny), question default and source level. Model output is never an input. */
export function deriveConfidentiality(path: string, question: TemplateQuestion, source: ContractSource): ConfidentialityLevel {
  return strictestLevel([
    POLICY_TO_LEVEL[getFieldVisibilityPolicy(path)] ?? 'INTERNAL_ADMIN',
    toKnownLevel(question.defaultVisibility),
    toKnownLevel(source.confidentialityLevel),
  ]);
}

// ---------- sources ----------

export const FOUNDER_AUTHORED_SOURCE_KINDS = ['meeting_transcript', 'founder_questionnaire', 'pitch_deck', 'founder_document'] as const;
export const DOCUMENTARY_SOURCE_KINDS = ['financial_statement', 'bank_statement', 'tax_filing', 'certificate', 'contract', 'third_party_report'] as const;
export type SourceKind = (typeof FOUNDER_AUTHORED_SOURCE_KINDS)[number] | (typeof DOCUMENTARY_SOURCE_KINDS)[number];
export const SOURCE_KINDS: readonly SourceKind[] = [...FOUNDER_AUTHORED_SOURCE_KINDS, ...DOCUMENTARY_SOURCE_KINDS];

export interface ContractSource {
  id: string;
  ventureId: string;
  kind: SourceKind;
  confidentialityLevel: ConfidentialityLevel;
  text: string;
}

// ---------- context (trusted, server-resolved) ----------

export type ExtractionMode = 'production' | 'review_only';
export const ARRANGEMENT_GROUPS: readonly ConditionalArrangementGroup[] = ['ALL', 'EQUITY', 'DEBT', 'SECURED_DEBT', 'PROFIT_REV_SHARE', 'BUYOUT_PROJECT'];

export interface ValidationContext {
  agent: AgentName;
  ventureId: string;
  /** Industry derived server-side from the backend venture record (never from the request or model). */
  ventureIndustry: string;
  templateId: string;
  templateVersion: number;
  arrangementGroups: ConditionalArrangementGroup[];
  mode: ExtractionMode;
  /** ISO date used to separate historical from projected periods. */
  asOfDate: string;
  sources: ContractSource[];
}

// ---------- output ----------

export type ModelClassification = 'Founder Declared' | 'Evidence Supported' | 'Projection';
const MODEL_CLASSIFICATIONS: readonly ModelClassification[] = ['Founder Declared', 'Evidence Supported', 'Projection'];
const PERIOD_NATURES: readonly PeriodNature[] = ['Historical', 'Current', 'Projected', 'Proposed Terms', 'Not Applicable'];
export type Scale = 'units' | 'thousand' | 'lakh' | 'crore' | 'million';
export const SCALE_MULTIPLIER: Record<Scale, number> = { units: 1, thousand: 1e3, lakh: 1e5, crore: 1e7, million: 1e6 };

export interface Evidence {
  sourceId: string;
  sourceKind: SourceKind;
  quote: string;
  location: string;
}

/** Result of evidence-location checks. Never a statement that the fact is true. */
export interface EvidenceCheck {
  quoteLocated: true;
  figuresLocated: boolean;
  metricTermsLocated: boolean;
  semanticallyVerified: false;
}

export type TypedValue =
  | { kind: 'money'; amount: number; scale: Scale; currency: 'INR'; amountInr: number }
  | { kind: 'percent'; value: number }
  | { kind: 'integer'; value: number; unit: string | null }
  | { kind: 'enum'; value: string }
  | { kind: 'date'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'text'; value: string }
  | { kind: 'list'; items: unknown[] }
  | { kind: 'object'; value: Record<string, unknown> };

export interface AcceptedClaim {
  questionId: string;
  dataPointIndex: number | null;
  canonicalPath: string;
  fieldLabel: string;
  metric: Metric | null;
  displayValue: string;
  typedValue: TypedValue;
  period: string | null;
  periodNature: PeriodNature;
  classification: ModelClassification;
  coverage: 'full' | 'partial';
  confidentialityLevel: ConfidentialityLevel;
  evidence: Evidence;
  evidenceCheck: EvidenceCheck;
  reviewStatus: 'Draft';
  requiresAdminReview: true;
}

export interface InternalDraftFact {
  proposedQuestionId: string | null;
  dataPointIndex: number | null;
  proposedPath: string | null;
  fieldLabel: string;
  displayValue: string;
  period: string | null;
  periodNature: PeriodNature;
  classification: ModelClassification;
  confidentialityLevel: 'INTERNAL_ADMIN';
  evidence: Evidence;
  evidenceCheck: EvidenceCheck;
  retainReason: string;
  reviewStatus: 'Draft';
  requiresAdminReview: true;
}

export type DataPointState = 'Provided' | 'Partial' | 'Missing' | 'Conflicting';

export interface DataPointCompleteness {
  questionId: string;
  dataPointIndex: number;
  dataPoint: string;
  state: DataPointState;
  claimIndexes: number[];
  missingReason: string | null;
}

export interface AcceptedSummaryStatement {
  text: string;
  claimIndexes: number[];
  /** Strictest level of the supporting claims; applies only after Admin approval. */
  derivedConfidentiality: ConfidentialityLevel;
  /** Until approved, AI summaries are internal. */
  confidentialityLevel: 'INTERNAL_ADMIN';
  reviewState: 'PENDING_ADMIN_APPROVAL';
}

export interface ValidatedAgentOutput {
  agent: AgentName;
  ventureId: string;
  templateKey: string;
  mode: ExtractionMode;
  claims: AcceptedClaim[];
  internalDrafts: InternalDraftFact[];
  completeness: DataPointCompleteness[];
  summary: AcceptedSummaryStatement[];
}

export interface Rejection {
  kind: 'claim' | 'missing' | 'summary';
  index: number;
  reason: string;
  item: unknown;
}

export type ValidationResult =
  | { ok: true; value: ValidatedAgentOutput; rejected: Rejection[] }
  | { ok: false; errors: string[]; rejected: Rejection[] };

// ---------- text helpers ----------

export function normaliseForMatch(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 4000): string | null => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);

const SCALE_WORDS: Array<[RegExp, Scale]> = [
  [/^(cr|crs|crore|crores)\b/, 'crore'],
  [/^(l|lac|lacs|lakh|lakhs)\b/, 'lakh'],
  [/^(mn|million|millions)\b/, 'million'],
  [/^(k|thousand)\b/, 'thousand'],
];

interface NumberMention {
  value: number;
  scale: Scale;
  negative: boolean;
  percent: boolean;
  index: number;
  window: string;
}

/** Numbers in a quote with their scale word, sign cue, percent sign and local clause window. */
export function numberMentions(text: string): NumberMention[] {
  const t = normaliseForMatch(text).replace(/(\d),(?=\d)/g, '$1');
  const out: NumberMention[] = [];
  const re = /(\(?-?)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(%|percent\b)?\s*([a-z]+)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const word = m[4] ?? '';
    const scale = SCALE_WORDS.find(([rx]) => rx.test(word))?.[1] ?? 'units';
    const before = t.slice(0, m.index);
    const clauseStart = Math.max(
      ...[/;\s/g, /\.\s/g, /,\s/g, /\band\b/g, /\bwhile\b/g, /\bbut\b/g, /\bwhereas\b/g].map((rx) => {
        let last = 0;
        let mm: RegExpExecArray | null;
        while ((mm = rx.exec(before))) last = mm.index + mm[0].length;
        return last;
      }),
    );
    out.push({
      value: Number.parseFloat(m[2]),
      scale,
      negative: m[1].includes('-') || m[1].includes('(') || /\b(loss|deficit|negative)\b/.test(t.slice(clauseStart, m.index + 40)),
      percent: Boolean(m[3]),
      index: m.index,
      window: t.slice(clauseStart, Math.min(t.length, m.index + m[0].length + 25)),
    });
  }
  return out;
}

const PROJECTION_CUES = /\b(expect\w*|project\w*|forecast\w*|target\w*|plan\w*|will|estimat\w*|anticipat\w*|aim\w*|budget\w*|next\s+(year|fy|12 months))\b/;

/** FY2024-25 / FY25 / FY2025 / 2025-03 / 2025-03-31 / Q1 FY2025-26 / H1 FY26 → period end (ISO) or null. */
export function periodEndDate(period: string): string | null {
  const p = period.trim().toUpperCase();
  let m = p.match(/^(?:(?:Q[1-4]|H[12])\s+)?FY\s?(\d{2,4})(?:\s*-\s*(\d{2,4}))?$/);
  if (m) {
    const toYear = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
    const end = m[2] ? toYear(m[2]) : toYear(m[1]);
    return `${end}-03-31`;
  }
  m = p.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (m) {
    const d = m[3] ?? String(new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate()).padStart(2, '0');
    return isValidIsoDate(`${m[1]}-${m[2]}-${d}`) ? `${m[1]}-${m[2]}-${d}` : null;
  }
  return null;
}

export function isValidIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

// ---------- location ----------

/** Text span addressed by `location`. Supported: Line N, Lines N-M, Page N, Slide N, [hh:]mm:ss. */
export function resolveLocation(sourceText: string, location: string): { text: string } | { error: string } {
  const loc = location.trim();
  const lines = sourceText.split(/\r?\n/);
  let m = loc.match(/^lines?\s+(\d+)(?:\s*-\s*(\d+))?$/i);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2] ?? m[1]);
    if (a < 1 || b < a || b > lines.length || b - a > 50) return { error: `line range ${loc} is outside the source` };
    return { text: lines.slice(a - 1, b).join(' ') };
  }
  m = loc.match(/^(page|slide)\s+(\d+)$/i);
  if (m) {
    const label = m[1].toLowerCase();
    const n = Number(m[2]);
    const marker = new RegExp(`^\\s*(?:\\[\\s*${label}\\s+(\\d+)\\s*\\]|-{2,}\\s*${label}\\s+(\\d+)\\s*-{2,})\\s*$`, 'i');
    let current: number | null = null;
    let seen = false;
    const buf: string[] = [];
    for (const line of lines) {
      const mm = line.match(marker);
      if (mm) {
        current = Number(mm[1] ?? mm[2]);
        seen ||= current === n;
      } else if (current === n) buf.push(line);
    }
    return seen ? { text: buf.join(' ') } : { error: `source has no ${label} ${n} marker` };
  }
  m = loc.match(/^\[?((?:\d{1,2}:)?\d{1,2}:\d{2})\]?$/);
  if (m) {
    const start = sourceText.indexOf(m[1]);
    if (start < 0) return { error: `timestamp ${m[1]} not present in source` };
    const tsRe = /(?:\d{1,2}:)?\d{1,2}:\d{2}/g;
    tsRe.lastIndex = start + m[1].length;
    const next = tsRe.exec(sourceText);
    return { text: sourceText.slice(start, next ? next.index : undefined) };
  }
  return { error: `unrecognised location "${loc}" (use Line N, Lines N-M, Page N, Slide N or mm:ss)` };
}

// ---------- validation entry point ----------

export function validateAgentOutput(raw: unknown, ctx: ValidationContext): ValidationResult {
  const rejected: Rejection[] = [];
  const ctxErrors = contextErrors(ctx);
  if (ctxErrors.length) return { ok: false, errors: ctxErrors, rejected };
  const reg = getRegisteredTemplate(ctx.templateId, ctx.templateVersion)!;

  if (!isObj(raw)) return { ok: false, errors: ['output is not a JSON object'], rejected };
  const errors: string[] = [];
  if (raw.agent !== ctx.agent) errors.push(`agent must be "${ctx.agent}"`);
  if (raw.ventureId !== ctx.ventureId) errors.push('ventureId does not match the requested venture');
  if (raw.templateId !== undefined && raw.templateId !== ctx.templateId) errors.push('templateId does not match');
  if (raw.templateVersion !== undefined && raw.templateVersion !== ctx.templateVersion) errors.push('templateVersion does not match');
  if (!Array.isArray(raw.claims)) errors.push('claims must be an array');
  if (raw.missing !== undefined && !Array.isArray(raw.missing)) errors.push('missing must be an array');
  if (raw.summary !== undefined && !Array.isArray(raw.summary)) errors.push('summary must be an array of statements');
  if (errors.length) return { ok: false, errors, rejected };

  const questions = applicableQuestions(reg, ctx.arrangementGroups);
  const sources = new Map(ctx.sources.filter((s) => s.ventureId === ctx.ventureId).map((s) => [s.id, s]));
  const claims: AcceptedClaim[] = [];
  const claimIndexMap = new Map<number, number>();
  const internalDrafts: InternalDraftFact[] = [];

  (raw.claims as unknown[]).forEach((c, index) => {
    const outcome = evaluateClaim(c, ctx, questions, sources);
    if ('reason' in outcome) rejected.push({ kind: 'claim', index, reason: outcome.reason, item: c });
    else if ('claim' in outcome) {
      claimIndexMap.set(index, claims.length);
      claims.push(outcome.claim);
    } else internalDrafts.push(outcome.draft);
  });

  const missingByDp = new Map<string, string>();
  ((raw.missing as unknown[] | undefined) ?? []).forEach((m, index) => {
    const reason = missingRejection(m, questions, claims);
    if (reason) rejected.push({ kind: 'missing', index, reason, item: m });
    else missingByDp.set(`${(m as Record<string, unknown>).questionId}#${(m as Record<string, unknown>).dataPointIndex}`, str((m as Record<string, unknown>).reason, 500)!);
  });

  const summary: AcceptedSummaryStatement[] = [];
  ((raw.summary as unknown[] | undefined) ?? []).forEach((s, index) => {
    const r = summaryStatement(s, claimIndexMap, claims);
    if (typeof r === 'string') rejected.push({ kind: 'summary', index, reason: r, item: s });
    else summary.push(r);
  });

  return {
    ok: true,
    value: {
      agent: ctx.agent,
      ventureId: ctx.ventureId,
      templateKey: reg.key,
      mode: ctx.mode,
      claims,
      internalDrafts,
      completeness: computeCompleteness(questions, claims, internalDrafts, missingByDp),
      summary,
    },
    rejected,
  };
}

function contextErrors(ctx: ValidationContext): string[] {
  const errors: string[] = [];
  const reg: RegisteredTemplate | null = getRegisteredTemplate(ctx.templateId, ctx.templateVersion);
  if (!reg) return [`unknown template ${ctx.templateId}@${ctx.templateVersion}`];
  if (ctx.mode === 'production' && reg.status !== 'active') {
    errors.push(`template ${reg.key} is ${reg.status}; only active templates may run production extraction`);
  }
  if (ctx.mode !== 'production' && ctx.mode !== 'review_only') errors.push('invalid extraction mode');
  if (String(reg.template.applicableIndustry) !== ctx.ventureIndustry) {
    errors.push(`template industry "${reg.template.applicableIndustry}" does not match venture industry "${ctx.ventureIndustry}"`);
  }
  for (const g of ctx.arrangementGroups) if (!ARRANGEMENT_GROUPS.includes(g)) errors.push(`invalid arrangement group ${g}`);
  if (!isValidIsoDate(ctx.asOfDate)) errors.push('asOfDate must be YYYY-MM-DD');
  return errors;
}

// ---------- claims ----------

type ClaimOutcome = { reason: string } | { claim: AcceptedClaim } | { draft: InternalDraftFact };

function evaluateClaim(
  c: unknown,
  ctx: ValidationContext,
  questions: Map<string, TemplateQuestion>,
  sources: Map<string, ContractSource>,
): ClaimOutcome {
  const reject = (reason: string) => ({ reason });
  if (!isObj(c)) return reject('claim is not an object');
  if (c.ventureId !== undefined && c.ventureId !== ctx.ventureId) return reject('claim references a different venture');

  const fieldLabel = str(c.fieldLabel, 200);
  const displayValue = str(c.value);
  if (!fieldLabel) return reject('missing fieldLabel');
  if (!displayValue) return reject('missing value');

  const classification = c.classification as ModelClassification;
  if (!MODEL_CLASSIFICATIONS.includes(classification)) return reject(`classification "${String(c.classification)}" is not permitted for model output`);
  const periodNature = (c.periodNature ?? 'Not Applicable') as PeriodNature;
  if (!PERIOD_NATURES.includes(periodNature)) return reject('invalid periodNature');
  if ((classification === 'Projection') !== (periodNature === 'Projected')) {
    return reject('Projection classification and Projected periodNature must be used together');
  }
  const coverage = c.coverage === 'partial' ? 'partial' : c.coverage === 'full' || c.coverage === undefined ? 'full' : null;
  if (!coverage) return reject('coverage must be full or partial');
  const period = str(c.period, 40);

  // Evidence location
  if (typeof c.sourceId !== 'string' || !sources.has(c.sourceId)) return reject('unsupported claim: sourceId is not a source of this venture');
  const source = sources.get(c.sourceId)!;
  const quote = str(c.sourceQuote, 1000);
  if (!quote || normaliseForMatch(quote).length < 8) return reject('unsupported claim: missing or too-short source quote');
  const location = str(c.location, 60);
  if (!location) return reject('unsupported claim: missing source location');
  const span = resolveLocation(source.text, location);
  if ('error' in span) return reject(`unsupported claim: ${span.error}`);
  if (!normaliseForMatch(span.text).includes(normaliseForMatch(quote))) return reject(`unsupported claim: quote not found at ${location}`);
  if (classification === 'Evidence Supported' && (FOUNDER_AUTHORED_SOURCE_KINDS as readonly string[]).includes(source.kind)) {
    return reject(`founder-authored source (${source.kind}) cannot support "Evidence Supported"`);
  }
  const evidence: Evidence = { sourceId: source.id, sourceKind: source.kind, quote, location };

  // Period sanity (independent of field). Forward-looking wording is ambiguity, handled below as an internal draft.
  const quoteNorm = normaliseForMatch(quote);
  const ambiguities: string[] = [];
  if ((periodNature === 'Historical' || periodNature === 'Current') && PROJECTION_CUES.test(quoteNorm)) {
    ambiguities.push(`quote uses forward-looking language; not stored as ${periodNature}`);
  }
  if (period) {
    const end = periodEndDate(period);
    if (!end && !isValidIsoDate(period)) return reject(`unrecognised period "${period}"`);
    const endIso = end ?? period;
    if (periodNature === 'Historical' && endIso > ctx.asOfDate) return reject(`period ${period} ends after ${ctx.asOfDate}; cannot be Historical`);
    if (periodNature === 'Projected' && endIso < ctx.asOfDate) return reject(`period ${period} has ended; cannot be Projected`);
  }

  // Question / data point
  const questionId = c.questionId == null ? null : typeof c.questionId === 'string' ? c.questionId : undefined;
  if (questionId === undefined) return reject('invalid questionId');
  const q = questionId ? questions.get(questionId) ?? null : null;
  if (questionId && !q) return reject(`questionId ${questionId} is not an applicable question of this template`);
  let dataPointIndex: number | null = null;
  if (c.dataPointIndex != null) {
    if (!q || !Number.isInteger(c.dataPointIndex) || (c.dataPointIndex as number) < 1 || (c.dataPointIndex as number) > q.expectedDataPoints.length) {
      return reject('dataPointIndex is out of range for the question');
    }
    dataPointIndex = c.dataPointIndex as number;
  } else if (q && q.expectedDataPoints.length > 0) {
    return reject(`dataPointIndex is required for ${q.questionId}`);
  }

  const path = c.canonicalPath == null ? null : typeof c.canonicalPath === 'string' ? c.canonicalPath : undefined;
  if (path === undefined || (path !== null && !/^[a-z0-9_]+(\.[a-z0-9_]+)*$/.test(path))) return reject('malformed canonicalPath');

  const draft = (retainReason: string, check: Partial<EvidenceCheck> = {}): ClaimOutcome => ({
    draft: {
      proposedQuestionId: questionId,
      dataPointIndex,
      proposedPath: path,
      fieldLabel,
      displayValue,
      period,
      periodNature,
      classification,
      confidentialityLevel: 'INTERNAL_ADMIN',
      evidence,
      evidenceCheck: { quoteLocated: true, figuresLocated: false, metricTermsLocated: false, semanticallyVerified: false, ...check },
      retainReason,
      reviewStatus: 'Draft',
      requiresAdminReview: true,
    },
  });

  // A server-set hold explains why no field was proposed (e.g. a mapping abstention); it is kept as the retain reason.
  const holdReason = str(c.fieldHold, 1000);
  if (!q) return draft(holdReason ?? 'no template question proposed');
  if (!path) return draft(holdReason ?? 'no canonical field proposed');
  if (!isValidQuestionPath(q, path)) return draft(`field "${path}" is not a schema field mapped by ${q.questionId}`);
  // Server-set hold (Founder Intelligence evidence validation): the evidence does not fully support the value, so it
  // may never populate a field; it is preserved as an Admin-only internal draft with the reason.
  const hold = str(c.fieldHold, 1000);
  if (hold) return draft(hold);
  const spec = getFieldSpec(path)!;
  if (spec.reviewerOnly) return reject(`field ${path} is reviewer-owned and cannot be staged by an agent`);
  if (!spec.periodNatures.includes(periodNature)) {
    return reject(`${path} accepts ${spec.periodNatures.join('/')} values, not ${periodNature}`);
  }
  if (spec.perPeriod && !period) return reject(`${path} requires a period (e.g. FY2024-25 or as-of date)`);

  // Metric
  const declared = typeof c.metric === 'string' ? (c.metric as Metric) : null;
  let metric: Metric | null = spec.metric ?? null;
  if (spec.allowedMetrics) {
    if (!declared || !spec.allowedMetrics.includes(declared)) {
      return reject(`${path} requires metric in [${spec.allowedMetrics.join(', ')}]; got ${declared ?? 'none'}`);
    }
    metric = declared;
  } else if (declared && declared !== spec.metric) {
    return reject(`metric mismatch: ${declared} cannot be stored in ${path} (${spec.metric ?? 'non-metric field'})`);
  }

  // Typed value
  const typed = typeValue(c, spec, quote, displayValue);
  if ('reject' in typed) return reject(typed.reject);
  if ('retain' in typed) return draft(typed.retain, { figuresLocated: typed.figuresLocated });

  // Metric vocabulary is ADVISORY: a miss or a competing metric near the figure makes the fact ambiguous
  // (kept as an internal draft for Admin); a hit verifies nothing.
  let metricTermsLocated = true;
  if (metric && METRIC_LEXICON[metric]) {
    const lex = METRIC_LEXICON[metric]!;
    const window = typed.window ?? quoteNorm;
    metricTermsLocated = lex.requires.test(window) || lex.requires.test(quoteNorm);
    if (!metricTermsLocated) ambiguities.push(`quote does not clearly describe ${metric}`);
    if (lex.conflicts && lex.conflicts.test(window)) ambiguities.push(`quote associates this figure with a different metric than ${metric}`);
  }
  if (typed.window && periodNature !== 'Projected' && PROJECTION_CUES.test(typed.window)) {
    ambiguities.push('figure is stated with projection wording in the quote');
  }
  if (ambiguities.length) {
    return draft(`ambiguous: ${[...new Set(ambiguities)].join('; ')}`, { figuresLocated: typed.figuresLocated, metricTermsLocated });
  }

  return {
    claim: {
      questionId: q.questionId,
      dataPointIndex,
      canonicalPath: path,
      fieldLabel,
      metric,
      displayValue,
      typedValue: typed.value,
      period,
      periodNature,
      classification,
      coverage,
      confidentialityLevel: deriveConfidentiality(path, q, source),
      evidence,
      evidenceCheck: { quoteLocated: true, figuresLocated: typed.figuresLocated, metricTermsLocated, semanticallyVerified: false },
      reviewStatus: 'Draft',
      requiresAdminReview: true,
    },
  };
}

type TypedResult =
  | { value: TypedValue; figuresLocated: boolean; window: string | null }
  | { reject: string }
  | { retain: string; figuresLocated: boolean };

function findMention(quote: string, n: number, scale: Scale, percent: boolean): NumberMention | null {
  const target = n * SCALE_MULTIPLIER[scale];
  for (const m of numberMentions(quote)) {
    if (percent !== m.percent) continue;
    if (m.value === n && m.scale === scale) return m;
    if (!percent && m.scale !== scale && Math.abs(m.value * SCALE_MULTIPLIER[m.scale] - target) < 0.5) return m;
  }
  return null;
}

function textFiguresLocated(text: string, quote: string): boolean {
  const vm = numberMentions(text);
  return vm.every((v) => findMention(quote, v.value, v.scale, v.percent) !== null);
}

function typeValue(c: Record<string, unknown>, spec: FieldSpec, quote: string, displayValue: string): TypedResult {
  const num = isObj(c.numeric) ? c.numeric : null;
  switch (spec.kind) {
    case 'money': {
      if (!num) return { reject: `${spec.path} requires numeric { amount, scale, currency }` };
      const amount = num.amount;
      if (typeof amount !== 'number' || !Number.isFinite(amount)) return { reject: 'numeric.amount must be a finite number' };
      if (num.currency !== 'INR') return { reject: `${spec.path} requires currency INR` };
      const scale = num.scale as Scale;
      if (!(scale in SCALE_MULTIPLIER)) return { reject: 'numeric.scale must be units, thousand, lakh, crore or million' };
      const mention = findMention(quote, Math.abs(amount), scale, false);
      if (!mention) return { reject: `figure ${Math.abs(amount)} ${scale} is not stated in the quote (check crore/lakh scale)` };
      if (amount < 0 && !spec.allowNegative) return { reject: `${spec.path} cannot be negative` };
      if (amount < 0 !== mention.negative) return { reject: 'sign of the value does not match the quote' };
      const amountInr = amount * SCALE_MULTIPLIER[scale];
      if (spec.min !== undefined && amountInr < spec.min && !(spec.allowNegative && amountInr < 0)) {
        return { reject: `${spec.path} must be at least ${spec.min}` };
      }
      if (!textFiguresLocated(displayValue, quote)) return { reject: 'display value contains figures not present in the quote' };
      return { value: { kind: 'money', amount, scale, currency: 'INR', amountInr }, figuresLocated: true, window: mention.window };
    }
    case 'percent': {
      const v = num?.value;
      if (typeof v !== 'number' || !Number.isFinite(v)) return { reject: `${spec.path} requires numeric { value } in %` };
      if (num!.unit !== '%') return { reject: `${spec.path} requires unit "%"` };
      if (v < (spec.min ?? 0) || v > (spec.max ?? 100)) return { reject: `${spec.path} must be between ${spec.min ?? 0} and ${spec.max ?? 100}` };
      const mention = findMention(quote, v, 'units', true);
      if (!mention) return { reject: `${v}% is not stated in the quote` };
      return { value: { kind: 'percent', value: v }, figuresLocated: true, window: mention.window };
    }
    case 'integer': {
      const v = num?.value;
      if (typeof v !== 'number' || !Number.isInteger(v)) return { reject: `${spec.path} requires an integer numeric.value` };
      if ((spec.min !== undefined && v < spec.min) || (spec.max !== undefined && v > spec.max)) {
        return { reject: `${spec.path} must be between ${spec.min} and ${spec.max}` };
      }
      const mention = findMention(quote, v, 'units', false);
      if (!mention) return { reject: `${v} is not stated in the quote` };
      return { value: { kind: 'integer', value: v, unit: str(num!.unit, 20) }, figuresLocated: true, window: mention.window };
    }
    case 'enum': {
      const v = c.enumValue;
      if (typeof v !== 'string' || !spec.enumValues?.includes(v)) return { reject: `${spec.path} requires one of ${spec.enumValues?.join(', ')}` };
      return { value: { kind: 'enum', value: v }, figuresLocated: textFiguresLocated(displayValue, quote), window: null };
    }
    case 'date': {
      const v = c.dateValue;
      if (typeof v !== 'string' || !isValidIsoDate(v)) return { reject: `${spec.path} requires dateValue YYYY-MM-DD` };
      return { value: { kind: 'date', value: v }, figuresLocated: true, window: null };
    }
    case 'boolean':
      if (typeof c.booleanValue !== 'boolean') return { reject: `${spec.path} requires booleanValue` };
      return { value: { kind: 'boolean', value: c.booleanValue }, figuresLocated: true, window: null };
    case 'text': {
      if (!textFiguresLocated(displayValue, quote)) return { reject: 'value contains figures not present in the quote (or with a different scale)' };
      return { value: { kind: 'text', value: displayValue }, figuresLocated: true, window: null };
    }
    case 'list':
    case 'object': {
      const figuresLocated = textFiguresLocated(displayValue, quote);
      if (spec.enumValues) {
        const items = c.structured;
        if (!Array.isArray(items) || items.length === 0 || !items.every((i) => typeof i === 'string' && spec.enumValues!.includes(i))) {
          return { reject: `${spec.path} requires structured list of ${spec.enumValues.join(', ')}` };
        }
        return { value: { kind: 'list', items }, figuresLocated, window: null };
      }
      if (!spec.itemSchema) return { retain: `${spec.path} has no structured item schema; kept as internal text draft`, figuresLocated };
      if (c.structured === undefined) return { retain: `${spec.path} needs structured values; kept as internal text draft`, figuresLocated };
      if (!figuresLocated) return { reject: 'value contains figures not present in the quote' };
      const items = spec.kind === 'list' ? c.structured : [c.structured];
      if (!Array.isArray(items) || items.length === 0) return { reject: `${spec.path} requires a non-empty structured ${spec.kind}` };
      for (const item of items) {
        const err = itemError(item, spec.itemSchema, quote);
        if (err) return { reject: `${spec.path}: ${err}` };
      }
      return spec.kind === 'list'
        ? { value: { kind: 'list', items }, figuresLocated, window: null }
        : { value: { kind: 'object', value: c.structured as Record<string, unknown> }, figuresLocated, window: null };
    }
  }
}

function itemError(item: unknown, schema: ItemSchema, quote: string): string | null {
  if (!isObj(item)) return 'item is not an object';
  for (const key of Object.keys(item)) if (!(key in schema)) return `unknown key "${key}"`;
  for (const [key, rule] of Object.entries(schema)) {
    const v = item[key];
    if (v === undefined || v === null) {
      if (rule.required) return `missing required "${key}"`;
      continue;
    }
    switch (rule.kind) {
      case 'text':
        if (typeof v !== 'string' || !v.trim()) return `"${key}" must be text`;
        break;
      case 'enum':
        if (!rule.enumValues?.includes(String(v))) return `"${key}" must be one of ${rule.enumValues?.join(', ')}`;
        break;
      case 'percent':
        if (typeof v !== 'number' || v < 0 || v > 100) return `"${key}" must be 0–100`;
        if (!findMention(quote, v, 'units', true)) return `"${key}" ${v}% not stated in the quote`;
        break;
      case 'money':
        if (typeof v !== 'number' || v < 0) return `"${key}" must be a non-negative INR amount`;
        if (!numberMentions(quote).some((m) => Math.abs(m.value * SCALE_MULTIPLIER[m.scale] - v) < 0.5)) {
          return `"${key}" ₹${v} not stated in the quote`;
        }
        break;
      case 'integer':
        if (typeof v !== 'number' || !Number.isInteger(v)) return `"${key}" must be an integer`;
        break;
      case 'boolean':
        if (typeof v !== 'boolean') return `"${key}" must be boolean`;
        break;
      case 'date':
        if (typeof v !== 'string' || !isValidIsoDate(v)) return `"${key}" must be YYYY-MM-DD`;
        break;
    }
  }
  return null;
}

// ---------- missing / completeness ----------

function missingRejection(m: unknown, questions: Map<string, TemplateQuestion>, claims: AcceptedClaim[]): string | null {
  if (!isObj(m)) return 'missing item is not an object';
  const q = typeof m.questionId === 'string' ? questions.get(m.questionId) : undefined;
  if (!q) return 'missing item must reference an applicable questionId';
  if (!str(m.reason, 500)) return 'missing item requires a reason';
  const idx = m.dataPointIndex;
  if (!Number.isInteger(idx) || (idx as number) < 1 || (idx as number) > q.expectedDataPoints.length) {
    return 'missing item requires a valid dataPointIndex';
  }
  if (claims.some((c) => c.questionId === q.questionId && c.dataPointIndex === idx)) {
    return 'contradiction: an accepted claim covers this data point';
  }
  return null;
}

function valueKey(c: AcceptedClaim): string {
  const t = c.typedValue;
  if (t.kind === 'money') return String(t.amountInr);
  if ('value' in t) return normaliseForMatch(JSON.stringify(t.value));
  return normaliseForMatch(JSON.stringify(t.items));
}

export function computeCompleteness(
  questions: Map<string, TemplateQuestion>,
  claims: AcceptedClaim[],
  drafts: InternalDraftFact[],
  missingByDp: Map<string, string>,
): DataPointCompleteness[] {
  const out: DataPointCompleteness[] = [];
  for (const q of questions.values()) {
    q.expectedDataPoints.forEach((dataPoint, i) => {
      const dp = i + 1;
      const idx = claims.map((c, k) => [c, k] as const).filter(([c]) => c.questionId === q.questionId && c.dataPointIndex === dp);
      const groups = new Map<string, Set<string>>();
      for (const [c] of idx) {
        const key = `${c.canonicalPath}|${c.metric}|${c.period ?? ''}|${c.periodNature}`;
        if (!groups.has(key)) groups.set(key, new Set());
        groups.get(key)!.add(valueKey(c));
      }
      const conflicting = [...groups.values()].some((s) => s.size > 1);
      const hasFull = idx.some(([c]) => c.coverage === 'full');
      const hasDraft = drafts.some((d) => d.proposedQuestionId === q.questionId && d.dataPointIndex === dp);
      const state: DataPointState = conflicting
        ? 'Conflicting'
        : hasFull
          ? 'Provided'
          : idx.length > 0 || hasDraft
            ? 'Partial'
            : 'Missing';
      out.push({
        questionId: q.questionId,
        dataPointIndex: dp,
        dataPoint,
        state,
        claimIndexes: idx.map(([, k]) => k),
        missingReason: state === 'Missing' ? missingByDp.get(`${q.questionId}#${dp}`) ?? null : null,
      });
    });
  }
  return out;
}

// ---------- summary ----------

function summaryStatement(
  s: unknown,
  claimIndexMap: Map<number, number>,
  claims: AcceptedClaim[],
): AcceptedSummaryStatement | string {
  if (!isObj(s)) return 'summary statement is not an object';
  const text = str(s.text, 600);
  if (!text) return 'summary statement requires text';
  if (!Array.isArray(s.claimIndexes) || s.claimIndexes.length === 0) return 'summary statement must cite at least one accepted claim';
  const mapped: number[] = [];
  for (const i of s.claimIndexes) {
    const target = typeof i === 'number' ? claimIndexMap.get(i) : undefined;
    if (target === undefined) return `summary cites claim ${String(i)}, which was not accepted`;
    mapped.push(target);
  }
  const support = mapped.map((i) => `${claims[i].displayValue} ${claims[i].evidence.quote}`).join(' ; ');
  if (!textFiguresLocated(text, support)) return 'summary contains figures not present in its cited claims';
  if (/\b(verified|confirmed|audited|guaranteed|certified)\b/i.test(text)) {
    return 'summary asserts verification; AI claims are unverified drafts';
  }
  const cited = mapped.map((i) => claims[i]);
  if (PROJECTION_CUES.test(normaliseForMatch(text)) === false && cited.some((c) => c.periodNature === 'Projected')) {
    return 'summary presents projected figures without projection wording';
  }
  return {
    text,
    claimIndexes: mapped,
    derivedConfidentiality: strictestLevel(cited.map((c) => c.confidentialityLevel)),
    confidentialityLevel: 'INTERNAL_ADMIN',
    reviewState: 'PENDING_ADMIN_APPROVAL',
  };
}

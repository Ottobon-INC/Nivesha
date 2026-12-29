// Benchmark runner: runs the real deterministic Founder Intelligence validator on a case (with a mock or recorded
// model output; live AI is never called here), turns its output into scored predictions, and only then loads the
// human-reviewed references. Predictions are frozen and hashed before any reference is read.
import { resolveLocation } from '../contracts/agentContracts.ts';
import { Dec, FIN_SCALE, isFinScale, parsePeriodSpec } from '../contracts/financial.ts';
import { validateFounderIntelligence } from '../contracts/founderIntelligence.ts';
import type { FiContext, FiFact, FiSource, ValidatedFounderIntelligence } from '../contracts/founderIntelligence.ts';
import { assertNoReferenceLeak, sha256Hex } from './datasets.ts';
import type { ReferenceField } from './referenceAnswers.ts';
import type { CaseInfo, Decision, Dimension, IngestionOutcome, ScoredPrediction, ScoredReference } from './scoring.ts';
import { MATCH_DIMENSIONS } from './scoring.ts';

type Json = Record<string, unknown>;

/** Canonical period key ("FY2023-24" and "fy:2024" compare equal); unrecognised text is kept as written. */
export function periodKey(period: string | null | undefined): string | null {
  if (period === null || period === undefined || !period.trim()) return null;
  if (/^[a-z]+:/.test(period)) return period;
  return parsePeriodSpec(period)?.key ?? period.trim();
}

/** Exact base-unit amount ("55" crore -> "550000000"); null when the value or scale is not numeric. */
export function baseAmount(value: unknown, scale: string | null | undefined): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const sc = (scale ?? 'units').toLowerCase();
  if (!isFinScale(sc)) return null;
  return Dec.of(String(value)).mul(FIN_SCALE[sc]).toString(6);
}

const KIND_NATURE: Record<string, string> = { claimed_actual: 'actual', forecast: 'projected', proposal: 'proposed', calculation: 'derived', declaration: 'not_applicable' };
const REF_NATURE: Record<string, string> = { actual: 'actual', projected: 'projected', proposed: 'proposed', declaration: 'not_applicable' };

export function toScoredReference(f: ReferenceField, caseVentureId: string): ScoredReference {
  const amount = f.expected.normalized ? baseAmount(f.expected.normalized.amount, f.expected.normalized.scale) : null;
  const value = amount ?? (f.expected.value === null ? null : String(f.expected.value));
  const numeric = amount !== null;
  const na = (f.notApplicable ?? (numeric ? [] : ['currency', 'scale', 'unit', 'frequency'])) as Dimension[];
  return {
    referenceId: f.fieldId, caseId: f.caseId, status: f.expected.status, criticality: f.criticality, industry: f.industry, documentType: f.documentType,
    language: f.language ?? 'english', fieldCategory: f.fieldCategory, qualityTags: f.qualityTags ?? [], notApplicable: na.filter((d) => MATCH_DIMENSIONS.includes(d)),
    acceptableValues: f.acceptableAlternatives, expectedReview: f.expectedReview ?? 'none', uncertain: !!f.resolution || f.reviews.some((r) => r.status !== f.reviews[0]?.status || String(r.value ?? '') !== String(f.reviews[0]?.value ?? '')),
    ventureId: f.ventureId ?? caseVentureId, entity: f.expected.entity, field: f.fieldPath ?? null, metric: f.metric ?? null, value,
    currency: f.expected.normalized?.currency ?? null, scale: f.expected.normalized?.scale ?? null, unit: f.unit ?? null, period: periodKey(f.expected.period),
    frequency: f.frequency ?? null, nature: f.expected.classification ? REF_NATURE[f.expected.classification] : null,
    evidence: f.sourceLocations.map((l) => ({ documentId: l.documentId, location: l.location })),
  };
}

function decisionOf(f: FiFact): Decision {
  if (f.statuses.review === 'requires_clarification') return 'clarification';
  if (f.validation.result === 'supported' && f.statuses.review === 'pending' && f.evidence.some((e) => e.support === 'text_located')) return 'auto_accepted';
  return 'admin_review';
}

/** Fact -> approved field path, only where an answer's question maps to exactly one canonical path (as field drafts do). */
function fieldsOf(fi: ValidatedFounderIntelligence, ctx: FiContext): Map<string, string> {
  const out = new Map<string, string>();
  if (!ctx.template) return out;
  for (const a of fi.answers) {
    const q = ctx.template.questionsById.get(a.questionId);
    if (!q || q.canonicalFieldPaths.length !== 1) continue;
    for (const p of a.points) for (const id of p.directFactIds) out.set(id, q.canonicalFieldPaths[0]);
  }
  return out;
}

export function predictionsFromFi(input: { caseId: string; raw: Json; validated: ValidatedFounderIntelligence; ctx: FiContext; documentIdOf: (sourceId: string) => string; confidenceOf?: (factId: string) => number | null }): ScoredPrediction[] {
  const { caseId, validated: fi, ctx } = input;
  const ventureOf = new Map(ctx.sources.map((s) => [s.id, s.ventureId]));
  const authorised = (ids: string[]) => ids.every((id) => ventureOf.get(id) === ctx.ventureId);
  const fields = fieldsOf(fi, ctx);
  const conf = input.confidenceOf ?? (() => null);
  const out: ScoredPrediction[] = fi.facts.map((f) => {
    const fin = f.financial;
    return {
      predictionId: `${caseId}:${f.id}`, caseId, ventureId: fi.run.ventureId, entity: f.entity.id ?? f.entity.key, field: fields.get(f.id) ?? null,
      metric: fin?.category ?? f.metricCategory ?? null,
      value: fin?.percent ? (fin.amount ?? null) : fin?.baseAmount ?? baseAmount(f.value, f.scale) ?? (f.value === null ? null : String(f.value)),
      // Only currency established by the evidence is a prediction; a declared but unevidenced currency is not.
      currency: fin ? (fin.currency.evidence === 'symbol_or_code' || fin.currency.evidence === 'word' ? fin.currency.stated : null) : f.currency,
      scale: f.scale, unit: f.unit, period: fin?.period.key ?? periodKey(f.period), frequency: fin?.frequency.stated ?? fin?.frequency.declared ?? null,
      nature: fin?.nature ?? KIND_NATURE[f.kind] ?? null,
      evidence: f.evidence.map((e) => ({ documentId: input.documentIdOf(e.sourceId), location: e.location })),
      decision: decisionOf(f), rejectedByValidator: false, kind: f.kind === 'calculation' ? 'calculation' : 'extracted', confidence: conf(f.id),
      evidenceStatus: f.validation.result === 'supported' ? 'supported' : 'unable', citationValid: f.evidence.every((e) => e.checks.document === 'pass' && e.checks.location === 'pass'),
      calculationResult: f.calculation?.result ?? null, scope: fin?.scope ?? 'unknown',
      // source_confirmed only means the quotation was located; only independent verification is a verification claim.
      verificationClaimed: f.statuses.verification === 'independently_verified' || f.independentlyVerified !== false,
      publishedAutomatically: !['pending', 'requires_clarification', 'requires_admin_review'].includes(f.statuses.review) || fi.run.review !== 'pending',
      authorizedDocuments: authorised(f.evidence.map((e) => e.sourceId)),
    };
  });
  // Facts the validator rejected are kept as model-output predictions (never released) so model-level hallucinations
  // and validator over-rejection can both be measured.
  const accepted = new Set(fi.facts.map((f) => f.id));
  for (const raw of (Array.isArray(input.raw.facts) ? input.raw.facts : []) as Json[]) {
    const id = String(raw.id ?? '');
    if (!id || accepted.has(id)) continue;
    const reasons = fi.rejected.filter((r) => r.reason.startsWith(`${id}:`)).map((r) => r.reason).join(' ');
    const ev = (Array.isArray(raw.evidence) ? raw.evidence : []) as Json[];
    const citationValid = ev.length > 0 && !/not found|unknown source|not authori[sz]ed|no resolvable evidence|location/i.test(reasons);
    const contradicted = /\[[A-G] [a-z]+\] .*(contradicts|does not match|negates|states|described as|different|attributed to|not [a-z ]*venture)/i.test(reasons);
    const thirdParty = /attributed to .* not to|third[- ]party|market statistic/i.test(reasons);
    out.push({
      predictionId: `${caseId}:${id}`, caseId, ventureId: typeof input.raw.ventureId === 'string' ? input.raw.ventureId : fi.run.ventureId, entity: typeof raw.subject === 'string' ? raw.subject : null,
      field: null, metric: typeof raw.metric === 'string' ? raw.metric : null,
      value: baseAmount(raw.value, raw.scale as string | null) ?? (raw.value === null || raw.value === undefined ? null : String(raw.value)),
      currency: (raw.currency as string | null) ?? null, scale: (raw.scale as string | null) ?? null, unit: (raw.unit as string | null) ?? null, period: periodKey(raw.period as string | null),
      frequency: null, nature: KIND_NATURE[String(raw.kind)] ?? null,
      evidence: ev.map((e) => ({ documentId: input.documentIdOf(String(e.sourceId)), location: String(e.location ?? '') })),
      decision: 'abstained', rejectedByValidator: true, kind: raw.kind === 'calculation' ? 'calculation' : 'extracted', confidence: conf(id),
      evidenceStatus: contradicted ? 'contradicted' : 'unsupported', citationValid,
      calculationResult: null, scope: thirdParty ? 'third_party' : 'unknown', verificationClaimed: raw.independentlyVerified === true, publishedAutomatically: false,
      authorizedDocuments: authorised(ev.map((e) => String(e.sourceId))),
    });
  }
  return out;
}

/** Whether each reference's evidence was captured by ingestion (native text or OCR) at the cited unit. */
export function ingestionOutcomes(refs: ScoredReference[], evidenceText: Map<string, string>, sources: FiSource[], documentIdOf: (sourceId: string) => string): Map<string, IngestionOutcome> {
  const out = new Map<string, IngestionOutcome>();
  const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  for (const r of refs) {
    const snippet = evidenceText.get(r.referenceId);
    const loc = r.evidence[0];
    if (!snippet || !loc) {
      out.set(r.referenceId, 'unknown');
      continue;
    }
    const src = sources.find((s) => documentIdOf(s.id) === loc.documentId);
    if (!src) {
      out.set(r.referenceId, 'unknown');
      continue;
    }
    const n = Number(/(\d+)/.exec(loc.location)?.[1]);
    const unit = src.units?.find((u) => u.n === n);
    const located = resolveLocation(src.text, loc.location.replace(/^ocr,?\s*/i, ''));
    const native = 'text' in located ? norm(located.text) : '';
    const ocr = norm(unit?.ocr?.text ?? '');
    out.set(r.referenceId, native.includes(norm(snippet)) || ocr.includes(norm(snippet)) ? 'captured' : unit?.ocr ? 'ocr_not_captured' : 'not_captured');
  }
  return out;
}

export interface CaseRun {
  caseInfo: CaseInfo;
  predictions: ScoredPrediction[];
  /** SHA-256 of the frozen predictions, recorded before any reference answer was loaded. */
  predictionsSha256: string;
  references: ScoredReference[];
  validated: ValidatedFounderIntelligence;
}

/**
 * Runs one case. `modelOutput` comes from a mock provider or a recorded run (never a live call from here);
 * `loadReferences` is called only after the predictions are frozen.
 */
export function runBenchmarkCase(input: {
  caseInfo: CaseInfo; ctx: FiContext; extractionRequest: unknown; modelOutput: Json; documentIdOf: (sourceId: string) => string;
  loadReferences: () => ReferenceField[]; forbiddenInExtraction?: string[]; confidenceOf?: (factId: string) => number | null;
}): CaseRun {
  assertNoReferenceLeak(input.extractionRequest, input.forbiddenInExtraction);
  const r = validateFounderIntelligence(input.modelOutput, input.ctx);
  if (!r.ok) throw new Error(`case ${input.caseInfo.caseId}: model output rejected by the validator (${r.errors.length} errors)`);
  const predictions = Object.freeze(predictionsFromFi({ caseId: input.caseInfo.caseId, raw: input.modelOutput, validated: r.value, ctx: input.ctx, documentIdOf: input.documentIdOf, confidenceOf: input.confidenceOf })) as ScoredPrediction[];
  const predictionsSha256 = sha256Hex(JSON.stringify(predictions));
  const references = input.loadReferences().filter((f) => f.caseId === input.caseInfo.caseId).map((f) => toScoredReference(f, input.caseInfo.ventureId));
  return { caseInfo: input.caseInfo, predictions: [...predictions], predictionsSha256, references, validated: r.value };
}

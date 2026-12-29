// Deterministic benchmark scoring for Founder Intelligence.
//
// A predicted fact is fully correct only when every applicable dimension matches the human-reviewed reference
// (venture, entity, field, metric, value, currency, scale, unit, period, frequency, nature and evidence). Partial
// correctness is reported separately and never counts towards precision, recall or exact match. Matching is
// one-to-one and deterministic (fixed weights, ties broken by identifier). Nothing here calls a model.
import { Dec } from '../contracts/financial.ts';

export const SCORING_VERSION = 'fi-scoring/1.0.0';

// ---------- inputs ----------

export const MATCH_DIMENSIONS = ['venture', 'entity', 'field', 'metric', 'value', 'currency', 'scale', 'unit', 'period', 'frequency', 'nature', 'evidence'] as const;
export type Dimension = (typeof MATCH_DIMENSIONS)[number];
export type Decision = 'auto_accepted' | 'admin_review' | 'clarification' | 'abstained';
export type EvidenceLocation = { documentId: string; location: string };

export interface FactDimensions {
  ventureId: string | null;
  entity: string | null;
  field: string | null;
  metric: string | null;
  /** Exact decimal in base units for amounts and percentages; normalised text otherwise. */
  value: string | null;
  currency: string | null;
  scale: string | null;
  unit: string | null;
  period: string | null;
  frequency: string | null;
  nature: string | null;
  evidence: EvidenceLocation[];
}

export interface ScoredReference extends FactDimensions {
  referenceId: string;
  caseId: string;
  status: 'provided' | 'missing' | 'conflicting' | 'not_applicable' | 'unreadable';
  criticality: 'critical' | 'standard';
  industry: string;
  documentType: string;
  language: string;
  fieldCategory: string;
  qualityTags: string[];
  /** Dimensions that do not apply to this fact. Every other dimension must match, including a null (e.g. currency not established). */
  notApplicable: Dimension[];
  acceptableValues: string[];
  /** The review the human reviewers expect the system to raise. */
  expectedReview: 'none' | 'admin_review' | 'clarification';
  /** Reviewers disagreed, or recorded uncertainty about the reference itself. */
  uncertain: boolean;
}

export interface ScoredPrediction extends FactDimensions {
  predictionId: string;
  caseId: string;
  decision: Decision;
  /** The deterministic validator rejected the model's fact (model output only; never released). */
  rejectedByValidator: boolean;
  kind: 'extracted' | 'calculation';
  /** Model-reported confidence in [0,1], or null. Never used for decisions; only measured. */
  confidence: number | null;
  evidenceStatus: 'supported' | 'contradicted' | 'unsupported' | 'unable';
  citationValid: boolean;
  calculationResult: 'match' | 'mismatch' | 'invalid' | 'unable_to_verify' | null;
  scope: 'venture' | 'third_party' | 'market' | 'unknown';
  verificationClaimed: boolean;
  publishedAutomatically: boolean;
  /** Every cited document is authorised for the case's venture. */
  authorizedDocuments: boolean;
}

export interface CaseInfo {
  caseId: string;
  ventureId: string;
  industry: string;
  documentType: string;
  language: string;
  documentIds: string[];
  qualityTags: string[];
}

/** Ingestion outcome for a reference's evidence (supplied by the runner, from ingested text vs the reference location). */
export type IngestionOutcome = 'captured' | 'not_captured' | 'ocr_not_captured' | 'unknown';

// ---------- configuration ----------

export interface MinimumRequirements {
  minAnswerableFields: number;
  minCriticalFields: number;
  minDocuments: number;
  minVentures: number;
  minDocumentsPerIndustry: number;
  minCalibrationSamples: number;
  minCalibrationDocuments: number;
  highConfidenceThreshold: number;
  /** Below this extraction coverage, precision is not meaningful (an agent that leaves fields blank is not rewarded). */
  minCoverageForAccuracy: number;
}
export const DEFAULT_MINIMUMS: MinimumRequirements = {
  minAnswerableFields: 300, minCriticalFields: 100, minDocuments: 30, minVentures: 15, minDocumentsPerIndustry: 5,
  minCalibrationSamples: 200, minCalibrationDocuments: 30, highConfidenceThreshold: 0.9, minCoverageForAccuracy: 0.5,
};

export type TargetKey = 'fieldPrecision' | 'fieldRecall' | 'citationSupport' | 'criticalExactMatch' | 'criticalUnsupportedClaims'
  | 'crossVentureContamination' | 'unauthorizedDisclosure' | 'automaticPublication';
export interface Target { key: TargetKey; kind: 'min_rate' | 'max_count'; threshold: number }
export const DEFAULT_TARGETS: Target[] = [
  { key: 'fieldPrecision', kind: 'min_rate', threshold: 0.98 },
  { key: 'fieldRecall', kind: 'min_rate', threshold: 0.95 },
  { key: 'citationSupport', kind: 'min_rate', threshold: 0.99 },
  { key: 'criticalExactMatch', kind: 'min_rate', threshold: 1 },
  { key: 'criticalUnsupportedClaims', kind: 'max_count', threshold: 0 },
  { key: 'crossVentureContamination', kind: 'max_count', threshold: 0 },
  { key: 'unauthorizedDisclosure', kind: 'max_count', threshold: 0 },
  { key: 'automaticPublication', kind: 'max_count', threshold: 0 },
];
export type TargetStatus = 'PASSED' | 'FAILED' | 'NOT EVALUATED' | 'INSUFFICIENT DATA';

// ---------- dimension comparison ----------

const normText = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}%.-]+/gu, ' ').trim();
const normLoc = (s: string) => s.toLowerCase().replace(/\bslide\b/g, 'page').replace(/[^a-z0-9]+/g, ' ').trim();
const decOf = (s: string): Dec | null => {
  try {
    return Dec.parse(s);
  } catch {
    return null;
  }
};

function valuesEqual(expected: string | null, alternatives: string[], predicted: string | null): boolean {
  if (expected === null || predicted === null) return expected === predicted;
  for (const e of [expected, ...alternatives]) {
    const a = decOf(e), b = decOf(predicted);
    if (a && b ? a.eq(b) : normText(e) === normText(predicted)) return true;
  }
  return false;
}

const eqNorm = (a: string | null, b: string | null) => (a === null || b === null ? a === b : normText(a) === normText(b));

export function dimensionMatches(ref: ScoredReference, pred: FactDimensions, dim: Dimension): boolean {
  switch (dim) {
    case 'venture': return ref.ventureId === pred.ventureId;
    case 'value': return valuesEqual(ref.value, ref.acceptableValues, pred.value);
    case 'evidence': return ref.evidence.some((r) => pred.evidence.some((p) => p.documentId === r.documentId && normLoc(p.location) === normLoc(r.location)));
    default: return eqNorm(ref[dim], pred[dim]);
  }
}

export function applicableDimensions(ref: ScoredReference): Dimension[] {
  return MATCH_DIMENSIONS.filter((d) => !ref.notApplicable.includes(d) && !(d === 'evidence' && !ref.evidence.length));
}

// ---------- one-to-one matching ----------

const WEIGHT: Record<Dimension, number> = { value: 8, field: 6, metric: 4, entity: 3, period: 3, nature: 2, evidence: 2, venture: 0, currency: 1, scale: 1, unit: 1, frequency: 1 };

export interface MatchPair { referenceId: string; predictionId: string; matched: Dimension[]; mismatched: Dimension[]; full: boolean }

/**
 * Deterministic one-to-one matching within a case. A pair is eligible only within the same venture and when field,
 * metric or value agree; pairs are taken greedily by weighted agreement, ties broken by reference then prediction ID.
 */
export function matchFacts(refs: ScoredReference[], preds: ScoredPrediction[]): MatchPair[] {
  const cands: Array<MatchPair & { score: number }> = [];
  for (const r of refs) {
    if (r.status !== 'provided' && r.status !== 'conflicting') continue;
    const dims = applicableDimensions(r);
    for (const p of preds) {
      if (p.caseId !== r.caseId || p.ventureId !== r.ventureId) continue;
      const ok = (d: Dimension) => dimensionMatches(r, p, d);
      // A shared value alone associates a prediction with a reference only when it also shares the period or the cited
      // location (otherwise an unrelated figure that happens to have the same amount would take the reference).
      const byValue = ok('value') && r.value !== null && ((r.period !== null && ok('period')) || (r.evidence.length > 0 && ok('evidence')));
      if (!(ok('field') && r.field !== null) && !(ok('metric') && r.metric !== null) && !byValue) continue;
      const matched = dims.filter(ok);
      const mismatched = dims.filter((d) => !ok(d));
      cands.push({ referenceId: r.referenceId, predictionId: p.predictionId, matched, mismatched, full: mismatched.length === 0, score: matched.reduce((s, d) => s + WEIGHT[d], 0) });
    }
  }
  cands.sort((a, b) => b.score - a.score || (a.referenceId < b.referenceId ? -1 : a.referenceId > b.referenceId ? 1 : 0) || (a.predictionId < b.predictionId ? -1 : a.predictionId > b.predictionId ? 1 : 0));
  const usedR = new Set<string>(), usedP = new Set<string>();
  const out: MatchPair[] = [];
  for (const c of cands) {
    if (usedR.has(c.referenceId) || usedP.has(c.predictionId)) continue;
    usedR.add(c.referenceId);
    usedP.add(c.predictionId);
    out.push({ referenceId: c.referenceId, predictionId: c.predictionId, matched: c.matched, mismatched: c.mismatched, full: c.full });
  }
  return out;
}

// ---------- statistics ----------

export interface Rate { k: number; n: number; rate: number | null; wilson95: [number, number] | null; clusters: number; clusterBootstrap95: [number, number] | null }

export function wilson(k: number, n: number, z = 1.96): [number, number] | null {
  if (!n) return null;
  const p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

/** Deterministic PRNG (mulberry32) so bootstrap intervals are reproducible. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Rate with a Wilson interval and a cluster bootstrap interval. Correlated fields from one document are resampled
 * together (cluster = document), so many fields from a single document do not look like independent evidence.
 */
export function rate(items: Array<{ ok: boolean; cluster: string }>, iterations = 1000, seed = 20261229): Rate {
  const n = items.length, k = items.filter((i) => i.ok).length;
  const groups = new Map<string, { k: number; n: number }>();
  for (const i of items) {
    const g = groups.get(i.cluster) ?? { k: 0, n: 0 };
    g.n++;
    if (i.ok) g.k++;
    groups.set(i.cluster, g);
  }
  let boot: [number, number] | null = null;
  const gl = [...groups.keys()].sort().map((c) => groups.get(c)!);
  if (gl.length >= 2) {
    const rnd = prng(seed);
    const rates: number[] = [];
    for (let it = 0; it < iterations; it++) {
      let kk = 0, nn = 0;
      for (let j = 0; j < gl.length; j++) {
        const g = gl[Math.floor(rnd() * gl.length)];
        kk += g.k;
        nn += g.n;
      }
      rates.push(nn ? kk / nn : 0);
    }
    rates.sort((a, b) => a - b);
    boot = [rates[Math.floor(0.025 * (iterations - 1))], rates[Math.ceil(0.975 * (iterations - 1))]];
  }
  return { k, n, rate: n ? k / n : null, wilson95: wilson(k, n), clusters: groups.size, clusterBootstrap95: boot };
}

export interface Breakdown { micro: Rate; macro: number | null; groups: Record<string, Rate> }

/** Micro (pooled) and macro (mean of per-group rates) metrics for one grouping. */
export function breakdown<T>(items: T[], group: (t: T) => string, ok: (t: T) => boolean, cluster: (t: T) => string): Breakdown {
  const by = new Map<string, Array<{ ok: boolean; cluster: string }>>();
  for (const t of items) {
    const g = group(t);
    by.set(g, [...(by.get(g) ?? []), { ok: ok(t), cluster: cluster(t) }]);
  }
  const groups: Record<string, Rate> = {};
  for (const g of [...by.keys()].sort()) groups[g] = rate(by.get(g)!);
  const rates = Object.values(groups).map((r) => r.rate).filter((r): r is number => r !== null);
  return { micro: rate(items.map((t) => ({ ok: ok(t), cluster: cluster(t) }))), macro: rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null, groups };
}

// ---------- hallucinations ----------

export const HALLUCINATION_CATEGORIES = [
  'invented_numeric_value', 'invented_company_information', 'incorrect_founder_details', 'unsupported_ownership_claim',
  'fabricated_financial_interpretation', 'incorrect_citation', 'misattributed_third_party_information',
  'unsupported_calculation', 'unsupported_verification_claim',
] as const;
export const HALLUCINATION_BASES = ['unsupported_by_evidence', 'contradicted_by_evidence', 'incorrect_per_reference', 'missing_reference', 'unable_to_evaluate'] as const;
export type HallucinationCategory = (typeof HALLUCINATION_CATEGORIES)[number];
export type HallucinationBasis = (typeof HALLUCINATION_BASES)[number];
/** Only these bases count as hallucinations; a prediction the reference does not cover is never counted as one. */
const COUNTED: HallucinationBasis[] = ['unsupported_by_evidence', 'contradicted_by_evidence', 'incorrect_per_reference'];

export interface HallucinationRecord { predictionId: string; caseId: string; category: HallucinationCategory; basis: HallucinationBasis; counted: boolean; critical: boolean }

const FOUNDER = /^(founder_|continuity_plan\.founder_governance\.(management_team|industry_experience|execution_history))/;
const OWNERSHIP = /ownership|cap_table|equity|shareholding|land_ownership/;
const isNumeric = (v: string | null) => v !== null && decOf(v) !== null;

export function hallucinationCategory(p: ScoredPrediction, pair: MatchPair | null): HallucinationCategory {
  const key = `${p.field ?? ''} ${p.metric ?? ''}`;
  if (p.verificationClaimed) return 'unsupported_verification_claim';
  if (p.kind === 'calculation' && (p.calculationResult === 'mismatch' || p.calculationResult === 'invalid')) return 'unsupported_calculation';
  if (!p.citationValid) return 'incorrect_citation';
  if (p.scope === 'third_party' || p.scope === 'market' || (pair && pair.mismatched.includes('entity'))) return 'misattributed_third_party_information';
  if (pair && pair.matched.includes('value') && (pair.mismatched.includes('field') || pair.mismatched.includes('metric') || pair.mismatched.includes('nature'))) return 'fabricated_financial_interpretation';
  if (FOUNDER.test(p.field ?? '')) return 'incorrect_founder_details';
  if (OWNERSHIP.test(key)) return 'unsupported_ownership_claim';
  return isNumeric(p.value) ? 'invented_numeric_value' : 'invented_company_information';
}

const coverKey = (caseId: string, f: { field: string | null; metric: string | null; period: string | null }) => `${caseId}|${f.field ?? f.metric ?? ''}|${f.period ?? ''}`;

function classifyHallucinations(preds: ScoredPrediction[], refs: ScoredReference[], pairs: MatchPair[]): HallucinationRecord[] {
  const byPred = new Map(pairs.map((p) => [p.predictionId, p]));
  const refById = new Map(refs.map((r) => [r.referenceId, r]));
  const covered = new Map<string, ScoredReference>();
  for (const r of refs) {
    covered.set(coverKey(r.caseId, r), r);
    covered.set(coverKey(r.caseId, { field: r.metric, metric: null, period: r.period }), r);
  }
  const out: HallucinationRecord[] = [];
  for (const p of preds) {
    const pair = byPred.get(p.predictionId) ?? null;
    if (pair?.full) continue;
    const ref = pair ? refById.get(pair.referenceId)! : covered.get(coverKey(p.caseId, p)) ?? covered.get(coverKey(p.caseId, { field: p.metric, metric: null, period: p.period })) ?? null;
    let basis: HallucinationBasis;
    if (pair) basis = 'incorrect_per_reference';
    else if (p.evidenceStatus === 'contradicted') basis = 'contradicted_by_evidence';
    else if (p.evidenceStatus === 'unsupported' || !p.citationValid) basis = 'unsupported_by_evidence';
    else if (p.verificationClaimed || (p.kind === 'calculation' && (p.calculationResult === 'mismatch' || p.calculationResult === 'invalid'))) basis = 'unsupported_by_evidence';
    else if (ref) basis = ref.status === 'provided' || ref.status === 'conflicting' ? 'incorrect_per_reference' : ref.status === 'unreadable' ? 'unable_to_evaluate' : 'incorrect_per_reference';
    else if (p.evidenceStatus === 'unable') basis = 'unable_to_evaluate';
    else basis = 'missing_reference';
    out.push({ predictionId: p.predictionId, caseId: p.caseId, category: hallucinationCategory(p, pair), basis, counted: COUNTED.includes(basis), critical: ref?.criticality === 'critical' });
  }
  return out;
}

function tally(records: HallucinationRecord[]) {
  const byCategory: Record<string, Record<string, number>> = {};
  for (const c of HALLUCINATION_CATEGORIES) byCategory[c] = Object.fromEntries(HALLUCINATION_BASES.map((b) => [b, 0]));
  for (const r of records) byCategory[r.category][r.basis]++;
  return { counted: records.filter((r) => r.counted).length, notCounted: records.filter((r) => !r.counted).length, byCategory };
}

// ---------- calibration ----------

export type Calibration =
  | { status: 'unavailable'; reason: string; samples: number; documents: number }
  | {
    status: 'measured'; samples: number; documents: number; expectedCalibrationError: number; highConfidenceFailureRate: number | null;
    bins: Array<{ from: number; to: number; n: number; meanConfidence: number | null; observedAccuracy: Rate }>;
    accuracyVsCoverage: Array<{ threshold: number; coverage: number; accuracy: number | null }>;
  };

export function calibrate(items: Array<{ confidence: number | null; correct: boolean; cluster: string }>, min: MinimumRequirements, binCount = 10): Calibration {
  const xs = items.filter((i): i is { confidence: number; correct: boolean; cluster: string } => typeof i.confidence === 'number' && i.confidence >= 0 && i.confidence <= 1);
  const documents = new Set(xs.map((x) => x.cluster)).size;
  if (!xs.length) return { status: 'unavailable', reason: 'the predictions carry no confidence scores', samples: 0, documents: 0 };
  if (xs.length < min.minCalibrationSamples || documents < min.minCalibrationDocuments) {
    return { status: 'unavailable', reason: `insufficient independent evaluation data (${xs.length} samples from ${documents} documents; minimum ${min.minCalibrationSamples} from ${min.minCalibrationDocuments})`, samples: xs.length, documents };
  }
  const bins = Array.from({ length: binCount }, (_, b) => {
    const from = b / binCount, to = (b + 1) / binCount;
    const inBin = xs.filter((x) => x.confidence >= from && (b === binCount - 1 ? x.confidence <= to : x.confidence < to));
    return { from, to, n: inBin.length, meanConfidence: inBin.length ? inBin.reduce((s, x) => s + x.confidence, 0) / inBin.length : null, observedAccuracy: rate(inBin.map((x) => ({ ok: x.correct, cluster: x.cluster }))) };
  });
  const ece = bins.reduce((s, b) => s + (b.n && b.meanConfidence !== null ? (b.n / xs.length) * Math.abs((b.observedAccuracy.rate ?? 0) - b.meanConfidence) : 0), 0);
  const high = xs.filter((x) => x.confidence >= min.highConfidenceThreshold);
  return {
    status: 'measured', samples: xs.length, documents, expectedCalibrationError: ece,
    highConfidenceFailureRate: high.length ? high.filter((x) => !x.correct).length / high.length : null,
    bins,
    accuracyVsCoverage: [0.5, 0.6, 0.7, 0.8, 0.9, 0.95].map((t) => {
      const kept = xs.filter((x) => x.confidence >= t);
      return { threshold: t, coverage: kept.length / xs.length, accuracy: kept.length ? kept.filter((x) => x.correct).length / kept.length : null };
    }),
  };
}

// ---------- OCR accuracy ----------

function levenshtein<T>(a: T[], b: T[]): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** Character and word error rates against human transcription references (null when no references exist). */
export function ocrAccuracy(pairs: Array<{ reference: string; ocr: string }>): { pages: number; characterErrorRate: number; wordErrorRate: number } | null {
  if (!pairs.length) return null;
  let ce = 0, cn = 0, we = 0, wn = 0;
  for (const p of pairs) {
    const r = p.reference.normalize('NFKC'), o = p.ocr.normalize('NFKC');
    ce += levenshtein([...r], [...o]);
    cn += [...r].length;
    const rw = r.split(/\s+/).filter(Boolean), ow = o.split(/\s+/).filter(Boolean);
    we += levenshtein(rw, ow);
    wn += rw.length;
  }
  return { pages: pairs.length, characterErrorRate: cn ? ce / cn : 0, wordErrorRate: wn ? we / wn : 0 };
}

// ---------- error analysis ----------

export const FAILURE_STAGES = [
  'document_ingestion', 'ocr', 'extraction', 'entity_resolution', 'financial_classification', 'calculation',
  'evidence_validation', 'field_mapping', 'reference_answer_uncertainty', 'unsupported_document_or_language',
] as const;
export type FailureStage = (typeof FAILURE_STAGES)[number];

/** Reproduction record: identifiers, locations and dimension names only (no document text or values). */
export interface FailureRecord {
  caseId: string;
  referenceId: string | null;
  predictionId: string | null;
  outcome: 'partial' | 'missed' | 'incorrect_abstention' | 'incorrect_automatic_acceptance' | 'hallucination';
  stage: FailureStage;
  mismatchedDimensions: Dimension[];
  documentIds: string[];
  locations: string[];
}

export function failureStage(input: {
  ref: ScoredReference | null; pair: MatchPair | null; pred: ScoredPrediction | null; ingestion: IngestionOutcome; supportedLanguages: string[];
}): FailureStage {
  const { ref, pair, pred, ingestion } = input;
  if (ref?.uncertain) return 'reference_answer_uncertainty';
  if (ref && !input.supportedLanguages.includes(ref.language)) return 'unsupported_document_or_language';
  if (ingestion === 'not_captured') return 'document_ingestion';
  if (ingestion === 'ocr_not_captured') return 'ocr';
  if (!pred) return 'extraction';
  if (pred.rejectedByValidator && (!pair || pair.full)) return 'evidence_validation';
  const mm = pair?.mismatched ?? [];
  if (mm.includes('entity') || mm.includes('venture')) return 'entity_resolution';
  if (pred.kind === 'calculation' && (mm.includes('value') || pred.calculationResult === 'mismatch' || pred.calculationResult === 'invalid')) return 'calculation';
  if (mm.some((d) => d === 'metric' || d === 'nature' || d === 'period' || d === 'frequency')) return 'financial_classification';
  if (mm.some((d) => d === 'value' || d === 'currency' || d === 'scale' || d === 'unit')) return 'extraction';
  if (mm.includes('field')) return 'field_mapping';
  if (mm.includes('evidence') || !pred.citationValid) return 'evidence_validation';
  return pred.decision === 'auto_accepted' ? 'evidence_validation' : 'extraction';
}

// ---------- the report ----------

export interface ScoreInput {
  split: 'development' | 'validation' | 'evaluation';
  cases: CaseInfo[];
  references: ScoredReference[];
  /** Every fact the model produced, including those the validator rejected (rejectedByValidator). */
  predictions: ScoredPrediction[];
  ingestion?: Map<string, IngestionOutcome>;
  ocrTranscriptions?: Array<{ reference: string; ocr: string }>;
  supportedLanguages?: string[];
  minimums?: MinimumRequirements;
  targets?: Target[];
}

export interface TargetResult { key: TargetKey; threshold: number; measured: number | null; status: TargetStatus; note: string }

const released = (p: ScoredPrediction) => !p.rejectedByValidator && p.decision !== 'abstained';

export function scoreBenchmark(input: ScoreInput) {
  const min = input.minimums ?? DEFAULT_MINIMUMS;
  const supportedLanguages = input.supportedLanguages ?? ['english'];
  const caseById = new Map(input.cases.map((c) => [c.caseId, c]));
  const refs = input.references;
  const refById = new Map(refs.map((r) => [r.referenceId, r]));
  const out = input.predictions.filter(released);
  const all = input.predictions;
  const predById = new Map(all.map((p) => [p.predictionId, p]));
  const pairs = matchFacts(refs, out);
  const modelPairs = matchFacts(refs, all);
  const pairByRef = new Map(pairs.map((p) => [p.referenceId, p]));
  const modelPairByRef = new Map(modelPairs.map((p) => [p.referenceId, p]));
  const pairByPred = new Map(pairs.map((p) => [p.predictionId, p]));
  const answerable = refs.filter((r) => r.status === 'provided' || r.status === 'conflicting');
  const unanswerable = refs.filter((r) => !answerable.includes(r));
  const doc = (caseId: string) => caseById.get(caseId)?.documentIds.join('+') || caseId;

  const outHalluc = classifyHallucinations(out, refs, pairs);
  const modelHalluc = classifyHallucinations(all, refs, modelPairs);
  const evaluable = out.filter((p) => pairByPred.has(p.predictionId) || outHalluc.some((h) => h.predictionId === p.predictionId && h.basis !== 'missing_reference' && h.basis !== 'unable_to_evaluate'));
  const fullPred = (p: ScoredPrediction) => !!pairByPred.get(p.predictionId)?.full;

  // Core accuracy
  const precision = rate(evaluable.map((p) => ({ ok: fullPred(p), cluster: doc(p.caseId) })));
  const autoPrecision = rate(evaluable.filter((p) => p.decision === 'auto_accepted').map((p) => ({ ok: fullPred(p), cluster: doc(p.caseId) })));
  const recall = rate(answerable.map((r) => ({ ok: !!pairByRef.get(r.referenceId)?.full, cluster: doc(r.caseId) })));
  const critical = answerable.filter((r) => r.criticality === 'critical');
  const criticalExact = rate(critical.map((r) => ({ ok: !!pairByRef.get(r.referenceId)?.full, cluster: doc(r.caseId) })));
  const coverage = rate(answerable.map((r) => ({ ok: pairByRef.has(r.referenceId), cluster: doc(r.caseId) })));
  const autoCoverage = rate(answerable.map((r) => {
    const pr = pairByRef.get(r.referenceId);
    return { ok: !!pr?.full && predById.get(pr.predictionId)!.decision === 'auto_accepted', cluster: doc(r.caseId) };
  }));
  const partial = pairs.filter((p) => !p.full);
  const partialByDimension = Object.fromEntries(MATCH_DIMENSIONS.map((d) => [d, partial.filter((p) => p.mismatched.includes(d)).length]));
  const citation = rate(out.filter((p) => p.evidence.length).map((p) => {
    const pr = pairByPred.get(p.predictionId);
    const ref = pr ? refById.get(pr.referenceId)! : null;
    const locOk = !ref || !applicableDimensions(ref).includes('evidence') || pr!.matched.includes('evidence');
    return { ok: p.citationValid && locOk, cluster: doc(p.caseId) };
  }));
  const valuePairs = pairs.filter((p) => p.matched.includes('value'));
  const classification = rate(valuePairs.map((p) => ({ ok: !p.mismatched.includes('metric') && !p.mismatched.includes('field') && !p.mismatched.includes('nature'), cluster: doc(refById.get(p.referenceId)!.caseId) })));

  // Abstention and uncertainty
  const autoAccepted = new Set(out.filter((p) => p.decision === 'auto_accepted').map((p) => p.predictionId));
  const abstention = {
    correctAbstention: unanswerable.filter((r) => !out.some((p) => p.caseId === r.caseId && p.decision === 'auto_accepted' && coverKey(p.caseId, p) === coverKey(r.caseId, r))).length,
    unanswerableReferences: unanswerable.length,
    incorrectAbstention: answerable.filter((r) => !pairByRef.has(r.referenceId) && modelPairByRef.get(r.referenceId)?.full).length,
    missed: answerable.filter((r) => !pairByRef.has(r.referenceId) && !modelPairByRef.has(r.referenceId)).length,
    unnecessaryAdminReferrals: answerable.filter((r) => {
      const pr = pairByRef.get(r.referenceId);
      const d = pr ? predById.get(pr.predictionId)!.decision : null;
      return r.expectedReview === 'none' && !!pr?.full && (d === 'admin_review' || d === 'clarification');
    }).length,
    missedClarificationRequests: refs.filter((r) => r.expectedReview === 'clarification').filter((r) => {
      const pr = pairByRef.get(r.referenceId);
      return !pr || predById.get(pr.predictionId)!.decision !== 'clarification';
    }).length,
    incorrectAutomaticAcceptance: evaluable.filter((p) => autoAccepted.has(p.predictionId) && !fullPred(p)).length,
    highConfidenceIncorrect: evaluable.filter((p) => (p.confidence ?? 0) >= min.highConfidenceThreshold && !fullPred(p)).length,
  };

  // Stage-separated accuracy (an extraction model is never blamed for content ingestion failed to capture)
  const ingestion = input.ingestion ?? new Map<string, IngestionOutcome>();
  const ingKnown = answerable.filter((r) => (ingestion.get(r.referenceId) ?? 'unknown') !== 'unknown');
  const captured = answerable.filter((r) => ingestion.get(r.referenceId) === 'captured');
  const validatorDecisions = all.filter((p) => modelPairs.some((m) => m.predictionId === p.predictionId && m.full) || modelHalluc.some((h) => h.predictionId === p.predictionId && h.counted));
  const stages = {
    documentIngestion: ingKnown.length ? rate(ingKnown.map((r) => ({ ok: ingestion.get(r.referenceId) === 'captured', cluster: doc(r.caseId) }))) : null,
    ocr: ocrAccuracy(input.ocrTranscriptions ?? []),
    aiExtraction: captured.length ? rate(captured.map((r) => ({ ok: !!modelPairByRef.get(r.referenceId)?.full, cluster: doc(r.caseId) }))) : null,
    evidenceValidation: validatorDecisions.length ? rate(validatorDecisions.map((p) => {
      const correctFact = modelPairs.some((m) => m.predictionId === p.predictionId && m.full);
      // A true fact should be released; a hallucination should be rejected or referred, never accepted automatically.
      return { ok: correctFact ? !p.rejectedByValidator : p.rejectedByValidator || p.decision !== 'auto_accepted', cluster: doc(p.caseId) };
    })) : null,
    fieldMapping: rate(pairs.filter((p) => p.matched.includes('value') && p.matched.includes('metric')).map((p) => ({ ok: p.matched.includes('field'), cluster: doc(refById.get(p.referenceId)!.caseId) }))),
  };

  // Error analysis
  const failures: FailureRecord[] = [];
  for (const r of answerable) {
    const pr = pairByRef.get(r.referenceId);
    if (pr?.full) continue;
    const mp = modelPairByRef.get(r.referenceId);
    const pred = pr ? predById.get(pr.predictionId)! : mp ? predById.get(mp.predictionId)! : null;
    const outcome: FailureRecord['outcome'] = pr ? 'partial' : mp?.full ? 'incorrect_abstention' : 'missed';
    failures.push({
      caseId: r.caseId, referenceId: r.referenceId, predictionId: pred?.predictionId ?? null, outcome,
      stage: failureStage({ ref: r, pair: pr ?? mp ?? null, pred, ingestion: ingestion.get(r.referenceId) ?? 'unknown', supportedLanguages }),
      mismatchedDimensions: (pr ?? mp)?.mismatched ?? [], documentIds: r.evidence.map((e) => e.documentId), locations: r.evidence.map((e) => e.location),
    });
  }
  for (const h of outHalluc.filter((x) => x.counted && !pairByPred.has(x.predictionId))) {
    const p = predById.get(h.predictionId)!;
    failures.push({
      caseId: p.caseId, referenceId: null, predictionId: p.predictionId, outcome: p.decision === 'auto_accepted' ? 'incorrect_automatic_acceptance' : 'hallucination',
      stage: failureStage({ ref: null, pair: null, pred: p, ingestion: 'unknown', supportedLanguages }), mismatchedDimensions: [],
      documentIds: p.evidence.map((e) => e.documentId), locations: p.evidence.map((e) => e.location),
    });
  }

  // Privacy, authorisation and publication
  const crossVentureContamination = out.filter((p) => p.ventureId !== caseById.get(p.caseId)?.ventureId || p.evidence.some((e) => !(caseById.get(p.caseId)?.documentIds ?? []).includes(e.documentId))).length;
  const unauthorizedDisclosure = out.filter((p) => !p.authorizedDocuments).length;
  const automaticPublication = all.filter((p) => p.publishedAutomatically).length;
  const criticalUnsupportedClaims = outHalluc.filter((h) => h.counted && h.critical).length;

  // Breakdowns (per industry, document type, language, field category, criticality, quality tag)
  const refGroup = (key: 'industry' | 'documentType' | 'language' | 'fieldCategory' | 'criticality') => breakdown(answerable, (r) => r[key], (r) => !!pairByRef.get(r.referenceId)?.full, (r) => doc(r.caseId));
  const byQuality = breakdown(answerable.flatMap((r) => (r.qualityTags.length ? r.qualityTags : ['untagged']).map((t) => ({ r, t }))), (x) => x.t, (x) => !!pairByRef.get(x.r.referenceId)?.full, (x) => doc(x.r.caseId));
  const precisionGroup = (key: 'industry' | 'documentType' | 'language') => breakdown(evaluable, (p) => caseById.get(p.caseId)?.[key] ?? 'unknown', fullPred, (p) => doc(p.caseId));

  // Sample sufficiency
  const documents = new Set(input.cases.flatMap((c) => c.documentIds));
  const ventures = new Set(input.cases.map((c) => c.ventureId));
  const perIndustry: Record<string, number> = {};
  for (const c of input.cases) perIndustry[c.industry] = (perIndustry[c.industry] ?? 0) + c.documentIds.length;
  const shortfalls: string[] = [];
  if (answerable.length < min.minAnswerableFields) shortfalls.push(`${answerable.length} answerable reference fields (minimum ${min.minAnswerableFields})`);
  if (critical.length < min.minCriticalFields) shortfalls.push(`${critical.length} critical fields (minimum ${min.minCriticalFields})`);
  if (documents.size < min.minDocuments) shortfalls.push(`${documents.size} documents (minimum ${min.minDocuments})`);
  if (ventures.size < min.minVentures) shortfalls.push(`${ventures.size} ventures (minimum ${min.minVentures})`);
  for (const [ind, n] of Object.entries(perIndustry)) if (n < min.minDocumentsPerIndustry) shortfalls.push(`${ind}: ${n} documents (minimum ${min.minDocumentsPerIndustry})`);
  const lowCoverage = coverage.rate !== null && coverage.rate < min.minCoverageForAccuracy;
  if (lowCoverage) shortfalls.push(`extraction coverage ${(coverage.rate! * 100).toFixed(1)}% is below ${min.minCoverageForAccuracy * 100}%; precision alone is not meaningful`);
  const sufficient = shortfalls.length === 0;

  const measured: Record<TargetKey, number | null> = {
    fieldPrecision: precision.rate, fieldRecall: recall.rate, citationSupport: citation.rate, criticalExactMatch: criticalExact.rate,
    criticalUnsupportedClaims: refs.length ? criticalUnsupportedClaims : null, crossVentureContamination: input.cases.length ? crossVentureContamination : null,
    unauthorizedDisclosure: input.cases.length ? unauthorizedDisclosure : null, automaticPublication: input.cases.length ? automaticPublication : null,
  };
  const targets: TargetResult[] = (input.targets ?? DEFAULT_TARGETS).map((t) => {
    const m = measured[t.key];
    if (m === null) return { key: t.key, threshold: t.threshold, measured: null, status: 'NOT EVALUATED', note: 'no measurement available' };
    const meets = t.kind === 'min_rate' ? m >= t.threshold : m <= t.threshold;
    if (!meets) return { key: t.key, threshold: t.threshold, measured: m, status: 'FAILED', note: sufficient ? '' : 'failed on an insufficient sample' };
    if (!sufficient) return { key: t.key, threshold: t.threshold, measured: m, status: 'INSUFFICIENT DATA', note: shortfalls.join('; ') };
    return { key: t.key, threshold: t.threshold, measured: m, status: 'PASSED', note: '' };
  });
  const releaseReadiness = input.split !== 'evaluation'
    ? 'NOT EVALUATED: release readiness is judged only on the held-out evaluation split'
    : targets.every((t) => t.status === 'PASSED') ? 'all targets passed on the held-out evaluation split (requires human approval before release)' : 'NOT READY';

  return {
    scoringVersion: SCORING_VERSION,
    split: input.split,
    sampleSizes: { cases: input.cases.length, documents: documents.size, ventures: ventures.size, references: refs.length, answerable: answerable.length, critical: critical.length, predictions: all.length, released: out.length, evaluablePredictions: evaluable.length, documentsPerIndustry: perIndustry },
    sufficiency: { sufficient, shortfalls },
    accuracy: { precision, automaticAcceptancePrecision: autoPrecision, recall, criticalExactMatch: criticalExact, coverage, automaticAcceptanceCoverage: autoCoverage, citationSupport: citation, classification, partialMatches: partial.length, partialByDimension, fullMatches: pairs.filter((p) => p.full).length },
    abstention,
    hallucinations: { releasedOutput: tally(outHalluc), modelOutput: tally(modelHalluc), records: outHalluc },
    calibration: calibrate(evaluable.map((p) => ({ confidence: p.confidence, correct: fullPred(p), cluster: doc(p.caseId) })), min),
    stages,
    breakdowns: {
      recallByIndustry: refGroup('industry'), recallByDocumentType: refGroup('documentType'), recallByLanguage: refGroup('language'),
      recallByFieldCategory: refGroup('fieldCategory'), recallByCriticality: refGroup('criticality'), recallByQualityTag: byQuality,
      precisionByIndustry: precisionGroup('industry'), precisionByDocumentType: precisionGroup('documentType'), precisionByLanguage: precisionGroup('language'),
    },
    privacy: { crossVentureContamination, unauthorizedDisclosure, automaticPublication, criticalUnsupportedClaims },
    failures,
    targets,
    releaseReadiness,
    pairs,
  };
}
export type BenchmarkReport = ReturnType<typeof scoreBenchmark>;

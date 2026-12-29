// Benchmark-compatible human corrections.
//
// A correction records the original extracted value, the corrected value and classification, the supporting
// evidence, the reason, who corrected it and when. A correction becomes a reference answer only after a second,
// different confirmed reviewer approves it. Corrections are benchmark material only: they are never used to retrain
// a model or to change prompts automatically.
import { isKnownFieldPath } from '../contracts/fieldSchema.ts';
import { EXPECTED_CLASSIFICATIONS, REFERENCE_SPLITS } from './referenceAnswers.ts';
import type { ReferenceField, ReferenceSplit, ReviewerRoster } from './referenceAnswers.ts';

export const CORRECTION_SCHEMA_VERSION = 'fi-correction/1.0.0';
/** Corrections may be used as benchmark references only; automatic retraining or prompt changes are prohibited. */
export const CORRECTION_USAGE = 'benchmark_reference_only' as const;

export interface CorrectionRecord {
  schemaVersion: string;
  correctionId: string;
  caseId: string;
  split: ReferenceSplit;
  ventureId: string;
  /** The extracted fact being corrected (prediction or fact ID) and its approved field path, when it has one. */
  factId: string;
  fieldPath: string | null;
  original: { value: string | number | null; classification: string | null; period: string | null; entity: string | null };
  corrected: {
    value: string | number | null;
    normalized: { amount: number; scale: string; currency: string | null } | null;
    classification: (typeof EXPECTED_CLASSIFICATIONS)[number] | null;
    metric: string | null;
    period: string | null;
    entity: string | null;
  };
  evidence: Array<{ documentId: string; documentSha256: string; location: string }>;
  reason: string;
  correctedBy: string;
  correctedAt: string;
  review: { status: 'pending' | 'approved' | 'rejected'; reviewerId: string; reviewedAt: string; notes: string } | null;
  usage: typeof CORRECTION_USAGE;
}

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

export function validateCorrection(c: CorrectionRecord, roster: ReviewerRoster): string[] {
  const errors: string[] = [];
  const confirmed = new Set(roster.reviewers.filter((r) => nonEmpty(r.id) && nonEmpty(r.confirmedBy) && nonEmpty(r.confirmedAt)).map((r) => r.id));
  if (c.schemaVersion !== CORRECTION_SCHEMA_VERSION) errors.push(`schemaVersion must be ${CORRECTION_SCHEMA_VERSION}`);
  for (const k of ['correctionId', 'caseId', 'ventureId', 'factId', 'reason', 'correctedBy', 'correctedAt'] as const) if (!nonEmpty(c[k])) errors.push(`${k} is required`);
  if (!(REFERENCE_SPLITS as readonly string[]).includes(c.split)) errors.push('split must be development, validation or evaluation');
  if (c.fieldPath !== null && !isKnownFieldPath(c.fieldPath)) errors.push('fieldPath must be an approved field definition');
  if (c.corrected.classification !== null && !(EXPECTED_CLASSIFICATIONS as readonly string[]).includes(c.corrected.classification)) errors.push('corrected classification is not a reference classification');
  if (c.corrected.value !== null && !c.evidence.length) errors.push('a corrected value needs supporting evidence');
  for (const e of c.evidence) if (!nonEmpty(e.documentId) || !nonEmpty(e.location) || !/^[0-9a-f]{64}$/.test(e.documentSha256)) errors.push("each evidence location needs documentId, location and the document's SHA-256");
  if (!confirmed.has(c.correctedBy)) errors.push(`corrector ${c.correctedBy} is not a confirmed reviewer`);
  if (c.usage !== CORRECTION_USAGE) errors.push('corrections may be used as benchmark references only');
  if (c.review) {
    if (!confirmed.has(c.review.reviewerId)) errors.push(`reviewer ${c.review.reviewerId} is not a confirmed reviewer`);
    if (c.review.reviewerId === c.correctedBy) errors.push('a correction must be reviewed by a different person than its author');
    if (!nonEmpty(c.review.reviewedAt)) errors.push('review timestamp is required');
  }
  return errors;
}

/**
 * Turns an approved correction into a reference-answer draft (two human reviews: the corrector and the approver).
 * Throws unless the correction is valid and approved by a different confirmed reviewer.
 */
export function correctionToReference(c: CorrectionRecord, roster: ReviewerRoster, meta: { industry: string; documentType: string; fieldCategory: string; criticality: 'critical' | 'standard' }): ReferenceField {
  const errors = validateCorrection(c, roster);
  if (errors.length) throw new Error(`invalid correction: ${errors.join('; ')}`);
  if (c.review?.status !== 'approved') throw new Error('only an approved correction can become a reference answer');
  const status = c.corrected.value === null ? 'missing' : 'provided';
  return {
    fieldId: `corr-${c.correctionId}`, caseId: c.caseId, split: c.split, industry: meta.industry, documentType: meta.documentType, fieldCategory: meta.fieldCategory, criticality: meta.criticality,
    expected: { status, value: c.corrected.value, normalized: c.corrected.normalized, classification: c.corrected.classification, period: c.corrected.period, entity: c.corrected.entity },
    sourceLocations: c.evidence.map((e) => ({ ...e })),
    acceptableAlternatives: [],
    reviews: [
      { reviewerId: c.correctedBy, status, value: c.corrected.value, reviewedAt: c.correctedAt, notes: c.reason },
      { reviewerId: c.review.reviewerId, status, value: c.corrected.value, reviewedAt: c.review.reviewedAt, notes: c.review.notes },
    ],
    provenance: 'human_review',
    ventureId: c.ventureId, fieldPath: c.fieldPath, metric: c.corrected.metric,
  };
}

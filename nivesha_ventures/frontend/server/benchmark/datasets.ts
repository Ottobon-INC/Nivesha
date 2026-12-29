// Benchmark dataset manifest, split separation and data-leakage prevention.
//
// Three independent datasets: development (building and tuning), validation (choosing thresholds and comparing
// implementations) and evaluation (final held-out cases, scored only). Documents, ventures and entities may not be
// shared between splits, and exact or likely near-duplicate documents across splits are reported. Cases that have
// already influenced the implementation are pinned to development as regression cases; the pinned case IDs are listed
// in the manifest (kept with the confidential documents outside the repository), never in code.
import { createHash } from 'node:crypto';

export const DATASET_SCHEMA_VERSION = 'fi-dataset/1.0.0';
export const DATASET_SPLITS = ['development', 'validation', 'evaluation'] as const;
export type DatasetSplit = (typeof DATASET_SPLITS)[number];

export const DOCUMENT_QUALITY_TAGS = [
  'native_text_pdf', 'scanned_pdf', 'image_heavy_presentation', 'complex_financial_table', 'broken_currency_symbol',
  'ocr_errors', 'low_resolution_text', 'rotated_pages', 'multi_column_layout', 'missing_pages', 'duplicate_pages',
  'incomplete_document',
] as const;
export const LANGUAGE_TAGS = ['english', 'telugu', 'hindi', 'mixed_language', 'indian_financial_terminology', 'business_abbreviations'] as const;
export const CROSS_DOCUMENT_TAGS = [
  'older_and_newer_decks', 'different_reporting_periods', 'updated_funding_requirement', 'contradictory_founder_statements',
  'different_subsidiaries', 'similar_founder_names', 'third_party_statistics', 'historical_and_projected',
] as const;
export type DocumentQualityTag = (typeof DOCUMENT_QUALITY_TAGS)[number];
export type LanguageTag = (typeof LANGUAGE_TAGS)[number];
export type CrossDocumentTag = (typeof CROSS_DOCUMENT_TAGS)[number];

export interface BenchmarkDocument {
  documentId: string;
  caseId: string;
  split: DatasetSplit;
  /** SHA-256 of the original bytes. */
  sha256: string;
  ventureId: string;
  /** Trusted identifiers of the companies, subsidiaries, projects or properties the document concerns. */
  entityIds: string[];
  industry: string;
  documentType: string;
  /** Date printed on or recorded for the document (null when unknown); never used to rank documents as more accurate. */
  sourceDate: string | null;
  qualityTags: DocumentQualityTag[];
  languageTags: LanguageTag[];
  crossDocumentTags: CrossDocumentTag[];
}

export interface DatasetManifest {
  schemaVersion: string;
  /** Cases that have shaped the rules; they may never be used as validation or held-out evaluation cases. */
  pinnedDevelopmentCases: string[];
  documents: BenchmarkDocument[];
}

export type LeakageKind =
  | 'invalid_entry' | 'duplicate_document_id' | 'exact_duplicate' | 'near_duplicate' | 'venture_overlap' | 'entity_overlap'
  | 'case_overlap' | 'regression_case_not_development';
export interface LeakageIssue { kind: LeakageKind; detail: string; documentIds: string[] }

const SHA = /^[0-9a-f]{64}$/;

/** Word 5-gram fingerprint of a document's extracted text (hashed, so no text is retained). */
export function textFingerprint(text: string, n = 5): Set<string> {
  const words = text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  const out = new Set<string>();
  for (let i = 0; i + n <= words.length; i++) out.add(createHash('sha1').update(words.slice(i, i + n).join(' ')).digest('hex').slice(0, 16));
  if (!out.size && words.length) out.add(createHash('sha1').update(words.join(' ')).digest('hex').slice(0, 16));
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * Every leakage problem in the manifest. `fingerprints` (document ID -> textFingerprint) enables near-duplicate
 * detection; `nearDuplicateThreshold` is the Jaccard similarity at or above which two documents are likely duplicates.
 */
export function checkLeakage(manifest: DatasetManifest, fingerprints: Map<string, Set<string>> = new Map(), nearDuplicateThreshold = 0.8): LeakageIssue[] {
  const issues: LeakageIssue[] = [];
  const docs = manifest.documents;
  const ids = new Set<string>();
  for (const d of docs) {
    if (!d || typeof d.documentId !== 'string' || !(DATASET_SPLITS as readonly string[]).includes(d.split) || !SHA.test(d.sha256 ?? '') || !d.ventureId || !d.caseId) {
      issues.push({ kind: 'invalid_entry', detail: 'each document needs documentId, caseId, a known split, a SHA-256 and a ventureId', documentIds: [String(d?.documentId)] });
      continue;
    }
    if (ids.has(d.documentId)) issues.push({ kind: 'duplicate_document_id', detail: `document ID ${d.documentId} is listed twice`, documentIds: [d.documentId] });
    ids.add(d.documentId);
    if ((manifest.pinnedDevelopmentCases ?? []).includes(d.caseId) && d.split !== 'development') {
      issues.push({ kind: 'regression_case_not_development', detail: `${d.caseId} has influenced the implementation and must stay a development regression case`, documentIds: [d.documentId] });
    }
  }
  const valid = docs.filter((d) => d && SHA.test(d.sha256 ?? '') && (DATASET_SPLITS as readonly string[]).includes(d.split));
  for (let i = 0; i < valid.length; i++) {
    for (let j = i + 1; j < valid.length; j++) {
      const a = valid[i], b = valid[j];
      const pair = [a.documentId, b.documentId];
      if (a.sha256 === b.sha256) issues.push({ kind: 'exact_duplicate', detail: `identical bytes (${a.split} / ${b.split})`, documentIds: pair });
      if (a.split === b.split) continue;
      const where = `${a.split} and ${b.split}`;
      if (a.caseId === b.caseId) issues.push({ kind: 'case_overlap', detail: `case ${a.caseId} appears in ${where}`, documentIds: pair });
      if (a.ventureId === b.ventureId) issues.push({ kind: 'venture_overlap', detail: `venture appears in ${where}`, documentIds: pair });
      const shared = a.entityIds.filter((e) => b.entityIds.includes(e));
      if (shared.length) issues.push({ kind: 'entity_overlap', detail: `${shared.length} shared entit${shared.length === 1 ? 'y' : 'ies'} across ${where}`, documentIds: pair });
      const fa = fingerprints.get(a.documentId), fb = fingerprints.get(b.documentId);
      if (fa && fb && a.sha256 !== b.sha256) {
        const sim = jaccard(fa, fb);
        if (sim >= nearDuplicateThreshold) issues.push({ kind: 'near_duplicate', detail: `text similarity ${sim.toFixed(3)} across ${where}`, documentIds: pair });
      }
    }
  }
  return issues;
}

/** Prompt, rule or threshold tuning is allowed on development and validation cases only, never on held-out evaluation. */
export function assertTuningAllowed(split: DatasetSplit): void {
  if (split === 'evaluation') throw new Error('held-out evaluation cases may be scored but never used to tune prompts, rules or thresholds');
}

/** Keys that only occur in reference answers, reviewer annotations or scoring outputs. */
const REFERENCE_MARKERS = ['"acceptableAlternatives"', '"provenance":"human_review"', '"reviews":[', '"expectedReview"', '"fieldResults"', '"referenceId"', 'reference_answers'];

/**
 * Refuses an extraction request that carries reference answers, reviewer annotations, evaluation outcomes or a path
 * to the reference-answer folder. `extra` lists further forbidden strings (reviewer notes, reviewer IDs).
 */
export function assertNoReferenceLeak(extractionRequest: unknown, extra: string[] = []): void {
  const text = JSON.stringify(extractionRequest).replace(/\\\\/g, '/');
  const hit = [...REFERENCE_MARKERS, ...extra.filter((x) => x.trim().length >= 4)].find((m) => text.includes(m));
  if (hit) throw new Error('reference answers, reviewer annotations or evaluation outcomes must never enter the extraction pipeline');
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

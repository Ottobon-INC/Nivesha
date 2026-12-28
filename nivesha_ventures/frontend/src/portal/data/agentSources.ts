// Founder Intelligence (agent server) shapes and pure helpers for the Admin workspace. Mirrors the agent server's
// contracts (a server test asserts the constants stay identical). Nothing here stores data in the browser.

export const SOURCE_KINDS = [
  'meeting_transcript', 'founder_questionnaire', 'pitch_deck', 'founder_document',
  'financial_statement', 'bank_statement', 'tax_filing', 'certificate', 'contract', 'third_party_report',
] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  meeting_transcript: 'Meeting transcript',
  founder_questionnaire: 'Founder questionnaire',
  pitch_deck: 'Pitch deck / presentation',
  founder_document: 'Founder document',
  financial_statement: 'Financial statement',
  bank_statement: 'Bank statement',
  tax_filing: 'Tax filing',
  certificate: 'Certificate / registration',
  contract: 'Contract / agreement',
  third_party_report: 'Third-party report',
};

export const CONFIDENTIALITY_LEVELS = ['INVESTOR_PRE_CONSENT', 'INVESTOR_POST_CONSENT', 'FOUNDER_PRIVATE', 'INTERNAL_ADMIN'] as const;
export type ConfidentialityLevel = (typeof CONFIDENTIALITY_LEVELS)[number];
export const CONFIDENTIALITY_LABELS: Record<ConfidentialityLevel, string> = {
  INVESTOR_PRE_CONSENT: 'Investor — before consent',
  INVESTOR_POST_CONSENT: 'Investor — after consent',
  FOUNDER_PRIVATE: 'Founder private',
  INTERNAL_ADMIN: 'Internal Admin only',
};

/** File types the agent server can ingest (checked again on the server by content). */
export const ACCEPTED_UPLOAD = '.pdf,.pptx,.png,.jpg,.jpeg,.txt,.vtt,.srt,.md';

export const UNIT_STATUS_LABELS: Record<string, string> = {
  text_extracted: 'Text extracted',
  text_and_visual: 'Text + visual content',
  visual_only: 'Visual only',
  unreadable: 'Unreadable',
  not_selected: 'Not selected',
};

export const FORMAT_LABELS: Record<string, string> = { pdf: 'PDF', pptx: 'PowerPoint', transcript: 'Transcript / text', image: 'Image' };

export interface SourceSummary {
  id: string;
  kind: string;
  confidentialityLevel: ConfidentialityLevel;
  fileName: string;
  sha256: string;
  createdAt: string;
  format: string | null;
  unitLabel: 'page' | 'slide' | null;
  unitCount: number;
  statusCounts: Record<string, number>;
  unreadableUnits: number[];
  visualReviewUnits: number[];
  warnings: string[];
  visualAttachments: number;
  origin: string | null;
}

export interface UploadResult {
  id: string;
  fileName: string;
  format: string;
  bytes: number;
  pageStatus: Record<string, number>;
  warnings: string[];
  visualAttachments: number;
}

export interface Readiness {
  ventureId: string;
  sector: string | null;
  industry: string | null;
  productionTemplate: { key: string; status: string; questionCount: number } | null;
  stagedTemplate: { key: string; status: string; questionCount: number } | null;
  ai: { provider: string; model: string; keyConfigured: boolean; liveCallsEnabled: boolean };
  limits: { maxUploadBytes: number };
  ventureDocumentProcessing: { allowed: boolean; state: string };
}

export interface DraftRow {
  id: string;
  run_id: string | null;
  template_key: string;
  question_id: string;
  data_point_index: number | null;
  canonical_path: string;
  metric: string | null;
  period: string | null;
  period_nature: string;
  display_value: string;
  classification: string;
  coverage: string;
  review_status: 'Draft' | 'Proposed Change' | 'Approved' | 'Rejected';
  conflict_reason: string | null;
  supersedes_draft_id: string | null;
  created_at: string;
  decided_by: string | null;
  decided_at: string | null;
  source_id: string | null;
  quote: string | null;
  location: string | null;
  questionNumber: number | null;
  questionText: string | null;
  fieldLabel: string | null;
}

export interface InternalFactRow {
  id: string;
  run_id: string | null;
  payload_json: string;
  retain_reason: string;
  created_at: string;
}

export interface FiFactLite {
  id: string;
  subject: string;
  metric: string;
  raw: string;
  period: string | null;
  kind: string;
  visualOnly: boolean;
  evidence: Array<{ sourceId: string; location: string; excerpt: string; support: 'text_located' | 'visual_only' }>;
}

export interface FiOutputLite {
  run: { ventureId: string | null; templateKey: string | null; coverage: string; persistable: boolean; blockers: string[] };
  sources: Array<{ id: string; title: string; inspected: string[]; unreadable: string[]; needsVisualReview: string[]; notSelected: string[] }>;
  facts: FiFactLite[];
  answers: Array<{ number: number; questionId: string; question: string; status: string; points: Array<{ index: number; name: string; status: string; gap: string | null }> }>;
  unmappedFactIds: string[];
  adminFollowUp: string[];
}

export interface FiState {
  latest: { runId: string; templateKey: string | null; coverage: string; createdAt: string; output: FiOutputLite } | null;
  conflicts: Array<{ id: string; run_id: string; issue_type: string; issue: string; fact_ids_json: string; resolution_needed: string; status: string; created_at: string }>;
  research: Array<{ id: string; status: string }>;
}

export interface ExtractionRequest {
  mode: 'production';
  sourceIds: string[];
  pages?: Record<string, string>;
}

const PAGE_SPEC = /^\s*\d{1,4}(\s*-\s*\d{1,4})?(\s*,\s*\d{1,4}(\s*-\s*\d{1,4})?)*\s*$/;

/**
 * Builds the Founder Intelligence request from an explicit Admin selection. Nothing is preselected: at least one
 * source must be chosen. Page selections apply only to paged sources and must stay within their page count.
 */
export function buildExtractionRequest(
  sources: SourceSummary[],
  selectedIds: string[],
  pageSpecs: Record<string, string>,
): { ok: true; body: ExtractionRequest } | { ok: false; error: string } {
  const chosen = sources.filter((s) => selectedIds.includes(s.id));
  if (chosen.length === 0) return { ok: false, error: 'Select at least one source document.' };
  if (chosen.length !== new Set(selectedIds).size) return { ok: false, error: 'A selected source is no longer available; refresh the list.' };
  const pages: Record<string, string> = {};
  for (const s of chosen) {
    const spec = (pageSpecs[s.id] ?? '').trim();
    if (!spec) continue;
    if (!s.unitCount) return { ok: false, error: `${s.fileName} has no pages or slides to select.` };
    if (!PAGE_SPEC.test(spec)) return { ok: false, error: `${s.fileName}: page selection must look like "1-5,9".` };
    for (const part of spec.split(',')) {
      const [a, b = a] = part.split('-').map((x) => Number(x.trim()));
      if (a < 1 || b < a || b > s.unitCount) return { ok: false, error: `${s.fileName}: "${part.trim()}" is outside 1–${s.unitCount}.` };
    }
    pages[s.id] = spec.replace(/\s+/g, '');
  }
  return { ok: true, body: { mode: 'production', sourceIds: chosen.map((s) => s.id), ...(Object.keys(pages).length ? { pages } : {}) } };
}

/** Plain-language processing status of a stored source, derived only from the latest stored extraction. */
export function sourceProcessingStatus(source: SourceSummary, fi: FiState | null): string {
  const run = fi?.latest?.output.sources.find((s) => s.id === source.id);
  if (!run) return 'Stored — not yet extracted';
  if (run.unreadable.length) return 'Extracted with unreadable pages';
  if (run.notSelected.length) return 'Partially extracted (pages selected)';
  if (run.needsVisualReview.length) return 'Extracted — visual review needed';
  return 'Extracted';
}

/** Extraction availability. Live AI disabled or no venture permission keeps the action disabled with the reason. */
export function extractionBlocker(r: Readiness | null, sourceCount: number): string | null {
  if (!r) return 'Founder Intelligence service status is not available.';
  if (!r.ai.liveCallsEnabled) return 'Live AI extraction is disabled on the agent server. It will be enabled only after approval.';
  if (!r.ai.keyConfigured) return 'No AI provider credentials are configured on the agent server.';
  if (sourceCount === 0) return 'Upload at least one source document first.';
  return null;
}

// Builds the Admin-only extraction review from stored agent records. Pure and read-only: it never writes, never
// infers a value, and shows only what the agent server stored (drafts, internal facts, the latest FI record).
// Drafts are placed in the venture's structured Label: Value profile using each profile field's
// `questionId:pointIndex` source (pointIndex is 0-based; stored dataPointIndex is 1-based).
import type { VentureDetail } from '../types/nivesha';
import type { DraftRow, FiState, InternalFactRow, SourceSummary } from './agentSources';
import { FIELD_BINDINGS, displayValue, getPath, profileForVenture } from './ventureProfiles';
import type { StorageBinding } from './ventureProfiles';

export interface ReviewRow {
  draftId: string;
  fieldName: string;
  question: string | null;
  extractedValue: string;
  /** Value currently in the venture record (shared backend), shown for comparison only. */
  recordValue: string | null;
  /** For a Proposed Change: the approved draft value it would replace. */
  approvedValue: string | null;
  sourceName: string;
  location: string | null;
  excerpt: string | null;
  classification: string;
  periodNature: string;
  period: string | null;
  coverage: string;
  reviewStatus: DraftRow['review_status'];
  conflict: string | null;
}
export interface ReviewSection {
  title: string;
  historical: ReviewRow[];
  projected: ReviewRow[];
}
export interface MissingItem {
  questionNumber: number;
  question: string;
  point: string;
  status: 'missing' | 'partial';
  gap: string | null;
}
export interface ConflictItem {
  origin: 'agent_conflict' | 'approved_value';
  title: string;
  detail: string;
  status: string;
}
export interface AdditionalItem {
  origin: 'internal_fact' | 'visual_only_fact';
  label: string;
  value: string;
  period: string | null;
  periodNature: string | null;
  classification: string | null;
  sourceName: string;
  location: string | null;
  excerpt: string | null;
  reason: string;
}
export interface ExtractionReview {
  sections: ReviewSection[];
  missing: MissingItem[];
  followUps: string[];
  conflicts: ConflictItem[];
  additional: AdditionalItem[];
  counts: { drafts: number; pending: number; approved: number; rejected: number };
}

const PROJECTED = new Set(['Projected', 'Proposed Terms']);
const STATUS_ORDER: Record<string, number> = { 'Proposed Change': 0, Draft: 1, Approved: 2, Rejected: 3 };
export const OTHER_FIELDS_TITLE = 'Other template fields';

function bindingForPath(path: string, period: string | null): { label: string; binding: StorageBinding } | null {
  const matches = Object.entries(FIELD_BINDINGS).filter(([, b]) => b.origin === 'schema' && b.path === path);
  const best = matches.find(([, b]) => b.periodKey && b.periodKey === period) ?? matches.find(([, b]) => !b.periodKey) ?? matches[0];
  return best ? { label: best[0], binding: best[1] } : null;
}

function recordValue(venture: VentureDetail, path: string, binding: StorageBinding | null): string | null {
  if (binding) return displayValue(venture, binding);
  const raw = getPath(venture, path);
  return typeof raw === 'string' || typeof raw === 'number' ? (String(raw).trim() || null) : null;
}

export function buildExtractionReview(input: {
  venture: VentureDetail;
  drafts: DraftRow[];
  internalFacts: InternalFactRow[];
  fi: FiState | null;
  sources: SourceSummary[];
}): ExtractionReview {
  const { venture, drafts, internalFacts, fi, sources } = input;
  const sourceName = (id: string | null | undefined) => sources.find((s) => s.id === id)?.fileName ?? (id ? 'Source not found' : 'No source');
  const { profile } = profileForVenture(venture);

  // profile field lookup by `questionId:pointIndex(0-based)`
  const fieldBySource = new Map<string, { section: string; label: string }>();
  for (const sec of profile.sections) for (const f of sec.fields) for (const src of f.sources) fieldBySource.set(src, { section: sec.title, label: f.label });

  const sectionOrder = profile.sections.map((s) => s.title);
  const bySection = new Map<string, ReviewSection>();
  const byId = new Map(drafts.map((d) => [d.id, d]));

  for (const d of drafts) {
    const profileField = d.data_point_index ? fieldBySource.get(`${d.question_id}:${d.data_point_index - 1}`) : undefined;
    const bound = bindingForPath(d.canonical_path, d.period);
    const fieldName = profileField?.label ?? bound?.label ?? d.fieldLabel ?? d.questionText ?? d.canonical_path;
    const title = profileField?.section ?? OTHER_FIELDS_TITLE;
    const row: ReviewRow = {
      draftId: d.id,
      fieldName,
      question: d.questionText,
      extractedValue: d.display_value,
      recordValue: recordValue(venture, d.canonical_path, bound?.binding ?? null),
      approvedValue: d.supersedes_draft_id ? byId.get(d.supersedes_draft_id)?.display_value ?? null : null,
      sourceName: sourceName(d.source_id),
      location: d.location,
      excerpt: d.quote,
      classification: d.classification,
      periodNature: d.period_nature,
      period: d.period,
      coverage: d.coverage,
      reviewStatus: d.review_status,
      conflict: d.conflict_reason,
    };
    const sec = bySection.get(title) ?? { title, historical: [], projected: [] };
    (PROJECTED.has(d.period_nature) ? sec.projected : sec.historical).push(row);
    bySection.set(title, sec);
  }
  const sortRows = (rows: ReviewRow[]) => rows.sort((a, b) => (STATUS_ORDER[a.reviewStatus] ?? 9) - (STATUS_ORDER[b.reviewStatus] ?? 9) || a.fieldName.localeCompare(b.fieldName));
  const sections = [...bySection.values()]
    .map((s) => ({ ...s, historical: sortRows(s.historical), projected: sortRows(s.projected) }))
    .sort((a, b) => (sectionOrder.indexOf(a.title) + 1 || 999) - (sectionOrder.indexOf(b.title) + 1 || 999));

  const output = fi?.latest?.output ?? null;
  const missing: MissingItem[] = [];
  for (const a of output?.answers ?? []) {
    for (const p of a.points) {
      if (p.status === 'missing' || p.status === 'partial') missing.push({ questionNumber: a.number, question: a.question, point: p.name, status: p.status, gap: p.gap });
    }
  }

  const conflicts: ConflictItem[] = [
    ...(fi?.conflicts ?? []).map((c) => ({ origin: 'agent_conflict' as const, title: c.issue_type, detail: `${c.issue} — ${c.resolution_needed}`, status: c.status })),
    ...drafts
      .filter((d) => d.review_status === 'Proposed Change' && d.conflict_reason)
      .map((d) => ({ origin: 'approved_value' as const, title: d.fieldLabel ?? d.canonical_path, detail: `New value "${d.display_value}". ${d.conflict_reason}`, status: 'open' })),
  ];

  const additional: AdditionalItem[] = internalFacts.map((f) => {
    const p = JSON.parse(f.payload_json) as {
      fieldLabel?: string; displayValue?: string; period?: string | null; periodNature?: string; classification?: string;
      evidence?: { sourceId?: string; quote?: string; location?: string };
    };
    return {
      origin: 'internal_fact', label: p.fieldLabel ?? 'Unlabelled fact', value: p.displayValue ?? '', period: p.period ?? null,
      periodNature: p.periodNature ?? null, classification: p.classification ?? null, sourceName: sourceName(p.evidence?.sourceId),
      location: p.evidence?.location ?? null, excerpt: p.evidence?.quote ?? null, reason: f.retain_reason,
    };
  });
  // Unmapped facts with text evidence are already retained as internal facts; only visual-only ones are added here.
  for (const id of output?.unmappedFactIds ?? []) {
    const fact = output!.facts.find((x) => x.id === id);
    if (!fact || fact.evidence.some((e) => e.support === 'text_located')) continue;
    const ev = fact.evidence[0];
    additional.push({
      origin: 'visual_only_fact', label: fact.metric || fact.subject || 'Unlabelled fact', value: fact.raw, period: fact.period, periodNature: null, classification: null,
      sourceName: sourceName(ev?.sourceId), location: ev?.location ?? null, excerpt: ev?.excerpt ?? null, reason: 'Visual-only evidence; requires manual Admin check',
    });
  }

  return {
    sections,
    missing,
    followUps: output?.adminFollowUp ?? [],
    conflicts,
    additional,
    counts: {
      drafts: drafts.length,
      pending: drafts.filter((d) => d.review_status === 'Draft' || d.review_status === 'Proposed Change').length,
      approved: drafts.filter((d) => d.review_status === 'Approved').length,
      rejected: drafts.filter((d) => d.review_status === 'Rejected').length,
    },
  };
}

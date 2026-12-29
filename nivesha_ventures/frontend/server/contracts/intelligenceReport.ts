// Founder Intelligence report (Admin-only): the 15 required sections, built deterministically from the stored FI record,
// review drafts and clarification requests. Every statement carries references (fact IDs, source locations or draft
// IDs) and an evidence class; nothing unavailable is invented. No AI call is made to write the report.
import type { ValidatedFounderIntelligence } from './founderIntelligence.ts';

export const REPORT_VERSION = 'fi-report/1.0.0';
export type EvidenceClass = 'founder_claim' | 'source_supported' | 'derived_calculation' | 'admin_approved' | 'independently_verified' | 'not_available';
export interface ReportItem { label: string; value: string; evidenceClass: EvidenceClass; refs: string[] }
export interface ReportSection { number: number; title: string; items: ReportItem[]; note?: string }
export interface FounderIntelligenceReport {
  version: typeof REPORT_VERSION;
  ventureId: string;
  runId: string | null;
  generatedAt: string;
  provider: { name: string | null; model: string | null; developmentMock: boolean };
  confidentiality: 'INTERNAL_ADMIN';
  sections: ReportSection[];
}

const NA = (label: string): ReportItem => ({ label, value: 'Not available in the authorised sources', evidenceClass: 'not_available', refs: [] });
type Row = Record<string, unknown>;

export function buildIntelligenceReport(input: {
  ventureId: string; ventureRecord: Row; runId: string | null; fi: ValidatedFounderIntelligence | null; drafts: Row[]; clarifications: Row[]; research: Row[]; generatedAt?: string;
}): FounderIntelligenceReport {
  const { fi } = input;
  const facts = new Map((fi?.facts ?? []).map((f) => [f.id, f]));
  const cls = (id: string): EvidenceClass => {
    const f = facts.get(id);
    if (!f) return 'not_available';
    if (f.kind === 'calculation') return 'derived_calculation';
    return f.validation.result === 'supported' ? 'source_supported' : 'founder_claim';
  };
  const refsOf = (id: string) => (facts.get(id)?.evidence ?? []).map((e) => `${id} @ ${e.sourceId} ${e.location}`);
  const factItem = (id: string, label?: string): ReportItem => {
    const f = facts.get(id)!;
    return { label: label ?? f.metric, value: f.raw, evidenceClass: cls(id), refs: refsOf(id) };
  };
  const approved = input.drafts.filter((d) => d.review_status === 'Approved');
  const pending = input.drafts.filter((d) => d.review_status === 'Draft' || d.review_status === 'Proposed Change');
  const draftItem = (d: Row): ReportItem => ({
    label: String(d.fieldLabel ?? d.canonical_path), value: `${String(d.display_value)}${d.period ? ` (${String(d.period)})` : ''} — ${String(d.review_status)}`,
    evidenceClass: d.review_status === 'Approved' ? 'admin_approved' : 'source_supported', refs: [`draft ${String(d.id)}`, ...(d.source_id ? [`${String(d.source_id)} ${String(d.location ?? '')}`] : [])],
  });
  const finFacts = (fi?.facts ?? []).filter((f) => f.financial?.category && f.financial.category !== 'funding_requested' && f.financial.scope !== 'third_party' && f.financial.scope !== 'market');
  const fundFacts = (fi?.facts ?? []).filter((f) => f.financial?.category === 'funding_requested' || f.financial?.category === 'equity_offered' || f.financial?.category?.startsWith('valuation'));
  const comp = fi?.informationCompleteness;
  const plan = fi?.clarificationPlan;
  const sec = (number: number, title: string, items: ReportItem[], note?: string): ReportSection => ({ number, title, items: items.length ? items : [NA(title)], ...(note ? { note } : {}) });
  const rec = input.ventureRecord;
  const recordItem = (label: string, v: unknown): ReportItem[] => (typeof v === 'string' && v.trim() ? [{ label, value: v.trim(), evidenceClass: 'admin_approved', refs: ['venture record'] }] : []);
  const missing = comp?.points.filter((p) => p.category === 'missing') ?? [];
  const prepTopics = [
    ...missing.slice(0, 5).map((p) => `How would you evidence "${p.dataPoint}"?`),
    ...(fi?.conflicts ?? []).map((c) => `Which figure is correct: ${c.issue}?`),
    'What independent documents (audited accounts, bank statements, approvals) support the figures you have shared?',
    'What are the main risks to the plan, and how are they mitigated?',
    'How will the capital requested be used, and what milestones will it fund?',
    'What is the expected return path and timeline for investors?',
    'Who are the key people responsible for execution, and what is their track record?',
  ].slice(0, 5);

  const sections: ReportSection[] = [
    sec(1, 'Executive business summary', [
      ...recordItem('Company', rec.company_name ?? rec.name), ...recordItem('Sector', rec.sector),
      ...(comp ? [{ label: 'Information completeness', value: `${comp.counts.available_supported} supported, ${comp.counts.available_unverified} unverified, ${comp.counts.missing} missing of ${comp.points.length - comp.counts.not_applicable} applicable data points`, evidenceClass: 'derived_calculation' as const, refs: ['informationCompleteness'] }] : []),
      { label: 'Review state', value: `${approved.length} approved, ${pending.length} pending Admin review`, evidenceClass: 'derived_calculation', refs: ['drafts'] },
    ], 'Summary statements are counts and record fields only; no narrative is generated.'),
    sec(2, 'Founder and company background', [...recordItem('Company', rec.company_name ?? rec.name), ...(fi?.profile.people ?? []).map((p) => ({ label: p.role || 'Person', value: p.name, evidenceClass: 'founder_claim' as const, refs: p.factIds }))]),
    sec(3, 'Industry and business classification', [
      ...recordItem('Industry (venture record)', fi?.profile.industryRecord ?? rec.sector), ...(fi?.profile.stage ? [{ label: 'Stage', value: fi.profile.stage, evidenceClass: 'founder_claim' as const, refs: fi.profile.factIds }] : []),
      ...(fi ? [{ label: 'Template', value: String(fi.run.templateKey ?? 'none'), evidenceClass: 'derived_calculation' as const, refs: [] }] : []),
    ]),
    sec(4, 'Automatically populated business profile', [...approved.map(draftItem), ...pending.map(draftItem)], 'Values are proposals until an Admin approves them; approved values are marked admin_approved.'),
    sec(5, 'Products and services', (fi?.facts ?? []).filter((f) => /product|service|offering|portfolio/i.test(f.metric)).map((f) => factItem(f.id))),
    sec(6, 'Financial overview', finFacts.map((f) => factItem(f.id, `${f.financial!.category}${f.financial!.period.key ? ` (${f.financial!.period.key})` : ''}`))),
    sec(7, 'Funding requirements', fundFacts.map((f) => factItem(f.id, f.financial!.category ?? f.metric))),
    sec(8, 'Evidence references', (fi?.facts ?? []).slice(0, 200).map((f) => ({ label: f.id, value: f.evidence.map((e) => `${e.sourceId} ${e.location}: "${e.excerpt.slice(0, 160)}"`).join(' | '), evidenceClass: cls(f.id), refs: refsOf(f.id) }))),
    sec(9, 'Information completeness', comp ? Object.entries(comp.counts).map(([k, n]) => ({ label: k.replace(/_/g, ' '), value: String(n), evidenceClass: 'derived_calculation' as const, refs: ['informationCompleteness'] })) : []),
    sec(10, 'Conflicting information', [
      ...(fi?.conflicts ?? []).map((c) => ({ label: c.issueType, value: `${c.issue}${c.relation ? ` [${c.relation}]` : ''}`, evidenceClass: 'founder_claim' as const, refs: c.factIds })),
      ...(fi?.reconciliation ?? []).filter((r) => r.relation !== 'consistent').map((r) => ({ label: `relation: ${r.relation}`, value: r.reason, evidenceClass: 'derived_calculation' as const, refs: r.factIds })),
    ], 'Contradictory values are preserved; none is preferred automatically.'),
    sec(11, 'Missing information', missing.slice(0, 100).map((p) => ({ label: `${p.questionId} #${p.dataPointIndex}`, value: p.dataPoint, evidenceClass: 'not_available' as const, refs: [] }))),
    sec(12, 'Founder clarification requests', [
      ...input.clarifications.map((c) => ({ label: String(c.status), value: String(c.question_text), evidenceClass: 'founder_claim' as const, refs: [`clarification ${String(c.id)}`] })),
      ...(plan ? plan.founderDrafts.flatMap((g) => g.questions.slice(0, 10).map((q) => ({ label: `Suggested draft (${g.section})`, value: q.ask, evidenceClass: 'not_available' as const, refs: [q.key] }))) : []),
    ]),
    sec(13, 'Pending or completed authorised research', input.research.map((r) => ({ label: `${String(r.category)} — ${String(r.status)}`, value: String(r.subject), evidenceClass: 'not_available' as const, refs: [`research ${String(r.id)}`] })),
      'External research is disabled; tasks are prepared for authorised human research only. No research results are reported.'),
    sec(14, 'Five investor preparation questions', prepTopics.map((q, i) => ({ label: `Question ${i + 1}`, value: q, evidenceClass: 'derived_calculation' as const, refs: [] }))),
    sec(15, 'Recommended next actions', [
      ...(pending.length ? [{ label: 'Review proposals', value: `${pending.length} proposed field values await Admin approval or rejection`, evidenceClass: 'derived_calculation' as const, refs: ['drafts'] }] : []),
      ...(plan?.adminQueue.length ? [{ label: 'Admin queue', value: `${plan.adminQueue.length} items need Admin review before any founder question (OCR, mapping, unsupported fields, contradictions)`, evidenceClass: 'derived_calculation' as const, refs: ['clarificationPlan'] }] : []),
      ...(missing.length ? [{ label: 'Clarify', value: `Approve founder clarification drafts for ${Math.min(missing.length, 999)} missing data points`, evidenceClass: 'derived_calculation' as const, refs: ['informationCompleteness'] }] : []),
      ...((fi?.extensions ?? []).length ? [{ label: 'Extension information', value: `${fi!.extensions!.length} items have no approved backend field; review them as Admin-only extension records`, evidenceClass: 'derived_calculation' as const, refs: ['extensions'] }] : []),
      { label: 'Verification', value: 'Request independent documents for key financial claims; extraction never marks a claim independently verified', evidenceClass: 'derived_calculation', refs: [] },
    ]),
  ];
  return {
    version: REPORT_VERSION, ventureId: input.ventureId, runId: input.runId, generatedAt: input.generatedAt ?? new Date().toISOString(),
    provider: { name: fi?.run.provenance.provider ?? null, model: fi?.run.provenance.model ?? null, developmentMock: fi?.run.provenance.provider === 'mock-dev' },
    confidentiality: 'INTERNAL_ADMIN', sections,
  };
}

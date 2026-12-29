// Targeted founder clarification drafts. Before a question is drafted, every authorised source, the approved profile,
// previous founder responses, outstanding requests and field applicability are checked, so a founder is never asked
// for information already available. Problems caused by extraction (OCR, visual-only evidence, mapping, backend gaps)
// go to the Admin queue first. Founder questions are grouped by template section and are drafts only: nothing is sent
// without Admin approval, and no AI call is made.
import type { MappingDecision } from './fieldMapping.ts';
import type { ValidatedFounderIntelligence } from './founderIntelligence.ts';
import type { CompletenessReport } from './informationCompleteness.ts';
import { fieldSemantic, financialConcept, rulesForQuestion } from './mappingRegistry.ts';
import type { RegisteredTemplate } from './templateRegistry.ts';
import { factConcept } from './fieldMapping.ts';

export interface ClarificationInputs {
  /** Approved profile values by canonical path (from Approved drafts or the authoritative venture record). */
  approvedPaths: Set<string>;
  /** Data points (questionId:index) the founder has already answered. */
  previousResponses: Set<string>;
  /** Data points with a request already outstanding. */
  outstanding: Set<string>;
}

export type AdminReason = 'ocr_or_visual_uncertainty' | 'unreadable_source' | 'mapping_review' | 'unsupported_backend_destination' | 'available_in_other_fact' | 'contradiction_review';
export type SuppressReason = 'approved_in_profile' | 'previously_answered' | 'already_outstanding' | 'not_applicable' | 'already_supported';

export interface AdminItem { key: string; questionId: string; dataPointIndex: number; reason: AdminReason; detail: string }
export interface FounderQuestion { key: string; questionId: string; dataPointIndex: number; ask: string; why: string }
export interface FounderDraftGroup { section: string; questions: FounderQuestion[]; status: 'draft'; requiresAdminApproval: true; afterAdminReview: boolean }
export interface ClarificationPlan {
  adminQueue: AdminItem[];
  founderDrafts: FounderDraftGroup[];
  suppressed: Array<{ key: string; reason: SuppressReason }>;
}

export function planClarifications(
  fi: ValidatedFounderIntelligence, template: RegisteredTemplate, decisions: MappingDecision[], completeness: CompletenessReport, inputs: ClarificationInputs,
): ClarificationPlan {
  const industry = String(template.template.applicableIndustry);
  const facts = new Map(fi.facts.map((f) => [f.id, f]));
  const rules = new Map([...template.questionsById.values()].flatMap((q) => rulesForQuestion(template.key, industry, q)).map((r) => [`${r.questionId}:${r.dataPointIndex}`, r]));
  const sections = new Map([...template.questionsById.values()].map((q) => [q.questionId, q.sectionLabel ?? q.questionTitle ?? 'General']));
  const byPoint = new Map<string, MappingDecision[]>();
  for (const d of decisions) if (d.questionId) byPoint.set(`${d.questionId}:${d.dataPointIndex}`, [...(byPoint.get(`${d.questionId}:${d.dataPointIndex}`) ?? []), d]);
  // Concepts present anywhere in the authorised sources (any fact, mapped or not).
  const available = new Map<string, string>();
  for (const f of fi.facts) { const c = factConcept(f, industry).concept ?? financialConcept(f.financial); if (c && !available.has(c)) available.set(c, f.id); }

  const plan: ClarificationPlan = { adminQueue: [], founderDrafts: [], suppressed: [] };
  const founder = new Map<string, { qs: FounderQuestion[]; afterAdmin: boolean }>();
  const ask = (key: string, qid: string, idx: number, text: string, why: string, afterAdmin = false) => {
    const sec = sections.get(qid) ?? 'General';
    const g = founder.get(sec) ?? { qs: [], afterAdmin: false };
    g.qs.push({ key, questionId: qid, dataPointIndex: idx, ask: text, why });
    g.afterAdmin ||= afterAdmin;
    founder.set(sec, g);
  };
  const admin = (key: string, qid: string, idx: number, reason: AdminReason, detail: string) => plan.adminQueue.push({ key, questionId: qid, dataPointIndex: idx, reason, detail });

  for (const p of completeness.points) {
    const key = `${p.questionId}:${p.dataPointIndex}`;
    const rule = rules.get(key);
    const ds = byPoint.get(key) ?? [];
    const cited = ds.map((d) => facts.get(d.factId)).filter((f) => !!f);
    if (p.category === 'not_applicable') { plan.suppressed.push({ key, reason: 'not_applicable' }); continue; }
    if (p.category === 'available_supported') { plan.suppressed.push({ key, reason: 'already_supported' }); continue; }
    if (rule?.candidates.some((c) => inputs.approvedPaths.has(c))) { plan.suppressed.push({ key, reason: 'approved_in_profile' }); continue; }
    if (inputs.previousResponses.has(key)) { plan.suppressed.push({ key, reason: 'previously_answered' }); continue; }
    if (inputs.outstanding.has(key) || p.category === 'awaiting_founder_clarification' && !ds.length) { plan.suppressed.push({ key, reason: 'already_outstanding' }); continue; }
    if (p.category === 'unreadable') { admin(key, p.questionId, p.dataPointIndex, 'unreadable_source', p.reason); continue; }
    if (p.category === 'unsupported_backend_destination') { admin(key, p.questionId, p.dataPointIndex, 'unsupported_backend_destination', p.reason); continue; }
    // Extraction-caused uncertainty is an Admin matter before any founder is asked.
    if (cited.some((f) => f.evidence.every((e) => e.evidenceType !== 'text_quote'))) {
      admin(key, p.questionId, p.dataPointIndex, 'ocr_or_visual_uncertainty', 'evidence is OCR or visual transcription only; Admin to check the source before asking the founder');
      continue;
    }
    if (p.category === 'conflicting' || ds.some((d) => d.outcome === 'clarification')) {
      admin(key, p.questionId, p.dataPointIndex, 'contradiction_review', 'sources disagree; Admin confirms the conflict is genuine before the founder is asked');
      ask(key, p.questionId, p.dataPointIndex, `Your documents give different figures for "${p.dataPoint}". Which figure is correct, and for which period?`, 'conflicting statements', true);
      continue;
    }
    if (p.category === 'missing') {
      const lc = rule?.labelConcept ?? null;
      const elsewhere = lc ? available.get(lc) : undefined;
      if (elsewhere) { admin(key, p.questionId, p.dataPointIndex, 'available_in_other_fact', `fact ${elsewhere} in the authorised sources may answer this; Admin to map it`); continue; }
      if (ds.length) { admin(key, p.questionId, p.dataPointIndex, 'mapping_review', p.reason); continue; }
      ask(key, p.questionId, p.dataPointIndex, `Please provide: ${p.dataPoint}.`, 'not found in any authorised document or approved profile');
      continue;
    }
    // Available but unverified: ask only for the specific missing dimension; everything else is Admin review.
    const failing = ds.flatMap((d) => (['period', 'unit_currency'] as const).filter((c) => d.checks[c].outcome !== 'pass' && d.checks[c].outcome !== 'not_applicable'));
    const dest = ds.find((d) => d.destination)?.destination;
    if (failing.length && dest && fieldSemantic(dest)?.autoPopulate) {
      const dims = [...new Set(failing)].map((c) => (c === 'period' ? 'the period (for example the financial year)' : 'the currency and unit')).join(' and ');
      ask(key, p.questionId, p.dataPointIndex, `For "${p.dataPoint}", please confirm ${dims} of the figure you shared.`, `the stated figure lacks ${dims}`);
    } else {
      admin(key, p.questionId, p.dataPointIndex, 'mapping_review', p.reason);
    }
  }
  plan.founderDrafts = [...founder].map(([section, g]) => ({ section, questions: g.qs, status: 'draft' as const, requiresAdminApproval: true as const, afterAdminReview: g.afterAdmin }));
  return plan;
}

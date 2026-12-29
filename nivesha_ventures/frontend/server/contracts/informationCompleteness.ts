// Information completeness, measured separately from correctness. Each original template data point is counted once,
// in exactly one category; unsupported, duplicated or irrelevant facts never raise completeness.
import type { MappingDecision } from './fieldMapping.ts';
import type { ValidatedFounderIntelligence } from './founderIntelligence.ts';
import { rulesForQuestion } from './mappingRegistry.ts';
import type { RegisteredTemplate } from './templateRegistry.ts';

export const COMPLETENESS_CATEGORIES = [
  'available_supported', 'available_unverified', 'missing', 'not_applicable', 'conflicting', 'unreadable', 'unsupported_backend_destination', 'awaiting_founder_clarification',
] as const;
export type CompletenessCategory = (typeof COMPLETENESS_CATEGORIES)[number];

export interface PointCompleteness { questionId: string; dataPointIndex: number; dataPoint: string; category: CompletenessCategory; reason: string }
export interface CompletenessReport {
  points: PointCompleteness[];
  counts: Record<CompletenessCategory, number>;
  /** Supported data points over applicable ones (not applicable excluded). Not a correctness measure. */
  supportedRate: number | null;
  /** Supported or unverified data points over applicable ones. */
  availableRate: number | null;
}

export function informationCompleteness(
  fi: ValidatedFounderIntelligence, template: RegisteredTemplate, decisions: MappingDecision[], awaitingClarification: Set<string> = new Set(),
): CompletenessReport {
  const industry = String(template.template.applicableIndustry);
  const answers = new Map(fi.answers.map((a) => [a.questionId, a]));
  const facts = new Map(fi.facts.map((f) => [f.id, f]));
  const decisionsByPoint = new Map<string, MappingDecision[]>();
  for (const d of decisions) if (d.questionId) decisionsByPoint.set(`${d.questionId}:${d.dataPointIndex}`, [...(decisionsByPoint.get(`${d.questionId}:${d.dataPointIndex}`) ?? []), d]);
  const points: PointCompleteness[] = [];
  for (const q of template.questionsById.values()) {
    const a = answers.get(q.questionId);
    for (const rule of rulesForQuestion(template.key, industry, q)) {
      const key = `${q.questionId}:${rule.dataPointIndex}`;
      const p = a?.points.find((x) => x.index === rule.dataPointIndex);
      const ds = decisionsByPoint.get(key) ?? [];
      const usable = ds.filter((d) => d.outcome === 'auto_populate' || d.outcome === 'admin_review' || d.outcome === 'clarification');
      const put = (category: CompletenessCategory, reason: string) => points.push({ questionId: q.questionId, dataPointIndex: rule.dataPointIndex, dataPoint: rule.dataPoint, category, reason });
      if (!a || !p) { put('not_applicable', 'question not applicable to this venture'); continue; }
      if (p.completeness === 'not_applicable') { put('not_applicable', p.gap ?? 'not applicable'); continue; }
      if (p.completeness === 'unreadable') { put('unreadable', p.gap ?? 'source content could not be read'); continue; }
      if (awaitingClarification.has(key) || ds.some((d) => d.outcome === 'clarification')) { put('awaiting_founder_clarification', 'a founder clarification is outstanding'); continue; }
      // No approved destination: the information cannot be stored, so it is not counted as missing from the founder.
      if (rule.status === 'unsupported_backend_destination') { put('unsupported_backend_destination', rule.reason); continue; }
      if (p.status === 'conflicting') { put('conflicting', 'sources disagree; Admin review'); continue; }
      if (p.status === 'missing' || !p.directFactIds.length) { put('missing', p.gap ?? 'no fact answers this data point'); continue; }
      // Abstained or rejected mappings mean the cited facts do not answer the data point: they do not count.
      if (ds.length && !usable.length) { put('missing', `cited facts do not answer this data point (${ds.map((d) => d.outcome).join(', ')})`); continue; }
      const supported = p.directFactIds.some((id) => facts.get(id)?.validation.result === 'supported') && usable.some((d) => d.checks.evidence.outcome === 'pass');
      put(supported ? 'available_supported' : 'available_unverified', supported ? 'deterministically supported by located evidence' : 'stated but not deterministically supported');
    }
  }
  const counts = Object.fromEntries(COMPLETENESS_CATEGORIES.map((c) => [c, points.filter((p) => p.category === c).length])) as CompletenessReport['counts'];
  const applicable = points.length - counts.not_applicable;
  return {
    points, counts,
    supportedRate: applicable ? counts.available_supported / applicable : null,
    availableRate: applicable ? (counts.available_supported + counts.available_unverified) / applicable : null,
  };
}

// Cross-document reconciliation: before two differing values are called contradictory, their business meaning and
// dimensions (entity, project, period, nature, scenario, accounting basis) must match. The relation is classified from
// what the evidence states; the newest document is never preferred, and every pair stays visible for human review.
import type { FiFact, FiSource, ValidatedFounderIntelligence } from './founderIntelligence.ts';
import { factConcept } from './fieldMapping.ts';

export const RELATIONS = [
  'consistent', 'update', 'historical', 'forecast', 'alternative_scenario', 'different_accounting_basis', 'different_entity',
  'different_project', 'different_period', 'dimensions_unverified', 'genuine_contradiction',
] as const;
export type Relation = (typeof RELATIONS)[number];

export interface FactRelation {
  factIds: [string, string];
  sourceIds: [string[], string[]];
  concept: string | null;
  relation: Relation;
  reason: string;
  /** Always null: no value is preferred automatically (not the newest, not the larger, not the documentary one). */
  preferredFactId: null;
  requiresReview: boolean;
}

const clause = (f: FiFact) => (f.financial?.located?.sentence ?? f.evidence.map((e) => e.excerpt).join(' ')).toLowerCase();
const ACCOUNTING = /\b(audited|unaudited|provisional|management accounts?|standalone|consolidated|cash basis|accrual basis|gross|net of [a-z]+|ind ?as|gaap)\b/g;
const PROJECT = /\b(phase|tower|block|wing|plant|unit|project|film|season|site)\s+(?:no\.?\s*)?(\d{1,3}|[ivx]{1,4}|[a-h]|one|two|three|four|five)\b/g;
const UPDATE = /\b(revised|updated|restated|now stands at|has (now )?(increased|decreased|changed) to|corrected)\b/;
const EARLIER = /\b(previously|earlier|originally|initially|at inception|used to be|last year)\b/;
const POINT_IN_TIME = new Set<string>(['funding_requested', 'valuation', 'equity_offered', 'ownership_share', 'project_cost', 'property_acquisition', 'area', 'installed_capacity', 'proposed_capacity', 'estimated_budget']);
const set = (t: string, re: RegExp) => new Set([...t.matchAll(re)].map((m) => m[0].replace(/\s+/g, ' ')));
const differ = (a: Set<string>, b: Set<string>) => a.size > 0 && b.size > 0 && ![...a].some((x) => b.has(x));

/** Relation between two facts that carry the same business concept. */
export function classifyRelation(a: FiFact, b: FiFact, industry: string | null): FactRelation {
  const ca = factConcept(a, industry).concept;
  const cb = factConcept(b, industry).concept;
  const r = (relation: Relation, reason: string): FactRelation => ({
    factIds: [a.id, b.id], sourceIds: [[...new Set(a.evidence.map((e) => e.sourceId))], [...new Set(b.evidence.map((e) => e.sourceId))]],
    concept: ca === cb ? ca : null, relation, reason, preferredFactId: null, requiresReview: relation !== 'consistent',
  });
  if (!ca || !cb || ca !== cb) return r('dimensions_unverified', `business meaning differs or is not established (${ca ?? 'unknown'} vs ${cb ?? 'unknown'}); not compared`);
  const ta = clause(a);
  const tb = clause(b);
  const fa = a.financial;
  const fb = b.financial;
  const same = fa?.baseAmount !== null && fa?.baseAmount !== undefined && fa.baseAmount === fb?.baseAmount && fa.percent === fb?.percent;
  if (a.entity.key !== b.entity.key || (fa?.scope ?? 'unknown') !== (fb?.scope ?? 'unknown') && [fa?.scope, fb?.scope].some((s) => s === 'third_party' || s === 'market')) {
    return r('different_entity', `the figures belong to different entities (${a.entity.key} / ${b.entity.key})`);
  }
  if (differ(set(ta, PROJECT), set(tb, PROJECT))) return r('different_project', `different projects are named (${[...set(ta, PROJECT)].join(', ')} / ${[...set(tb, PROJECT)].join(', ')})`);
  const pa = fa?.period.key ?? null;
  const pb = fb?.period.key ?? null;
  if (pa && pb && pa !== pb) return r('different_period', `different reporting periods (${pa} / ${pb})`);
  const na = fa?.nature ?? 'unknown';
  const nb = fb?.nature ?? 'unknown';
  const fwd = (n: string) => n === 'projected' || n === 'estimated' || n === 'proposed';
  if (fwd(na) !== fwd(nb) && na !== 'unknown' && nb !== 'unknown') return r('forecast', `one figure is ${na}, the other ${nb}; a forecast does not contradict an actual`);
  if (fa?.scenario && fb?.scenario && fa.scenario !== fb.scenario) return r('alternative_scenario', `different scenarios (${fa.scenario} / ${fb.scenario})`);
  if (differ(set(ta, ACCOUNTING), set(tb, ACCOUNTING))) return r('different_accounting_basis', `different accounting bases (${[...set(ta, ACCOUNTING)].join(', ')} / ${[...set(tb, ACCOUNTING)].join(', ')})`);
  if (same) return r('consistent', 'same value with matching dimensions');
  if (EARLIER.test(ta) !== EARLIER.test(tb)) return r('historical', 'one statement is expressly an earlier value; both are kept for review');
  if (UPDATE.test(ta) !== UPDATE.test(tb)) return r('update', 'one statement expressly revises the figure; the revision is not accepted automatically and the earlier value is kept');
  // Period-bound measures need both periods; point-in-time terms (an ask, a valuation, a cost) do not.
  if ((pa === null) !== (pb === null) || (!pa && !pb && !POINT_IN_TIME.has(ca))) {
    return r('dimensions_unverified', 'the reporting period of at least one figure is not established; not treated as a contradiction until confirmed');
  }
  return r('genuine_contradiction', 'same entity, concept, period, nature and basis with different values');
}

/** Relations among facts that share a business concept, across all sources. Never resolves; only explains. */
export function reconcileFacts(fi: ValidatedFounderIntelligence, _sources: FiSource[] = []): FactRelation[] {
  const industry = fi.profile.industryRecord;
  const facts = fi.facts.filter((f) => f.financial?.baseAmount);
  const out: FactRelation[] = [];
  for (let i = 0; i < facts.length; i++) {
    for (let j = i + 1; j < facts.length; j++) {
      const ca = factConcept(facts[i], industry).concept;
      if (!ca || ca !== factConcept(facts[j], industry).concept) continue;
      out.push(classifyRelation(facts[i], facts[j], industry));
    }
  }
  return out;
}

/** Facts that must not be populated automatically because a relation is unresolved. */
export function unresolvedFactIds(relations: FactRelation[]): Set<string> {
  return new Set(relations.filter((r) => r.relation === 'genuine_contradiction' || r.relation === 'dimensions_unverified' || r.relation === 'update' || r.relation === 'historical').flatMap((r) => r.factIds));
}

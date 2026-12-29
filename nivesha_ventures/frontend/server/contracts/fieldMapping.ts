// Context-aware field mapping: decides, per extracted fact and template data point, whether the fact may populate an
// approved field automatically, needs Admin review or founder clarification, or must not be mapped at all.
//
// A field is populated automatically only when every check passes: the fact's evidenced business concept equals the
// destination's concept (a matching number or keyword is never enough), the entity is the trusted venture, the
// template applies to the venture's industry, the period, nature (actual / proposed / projected), unit and currency
// fit the destination, the evidence deterministically supports the value, no conflict is open, and every cited source
// is authorised for the venture. Each decision is fully explained and traceable.
import { FOUNDER_AUTHORED_SOURCE_KINDS } from './agentContracts.ts';
import { attributeToVenture } from './attribution.ts';
import { getFieldSpec } from './fieldSchema.ts';
import type { FiFact, ValidatedFounderIntelligence } from './founderIntelligence.ts';
import { industryConcept } from './industrySemantics.ts';
import { fieldSemantic, financialConcept, MAPPING_RULE_VERSION, rulesForQuestion } from './mappingRegistry.ts';
import type { Concept, MappingRule } from './mappingRegistry.ts';
import type { RegisteredTemplate } from './templateRegistry.ts';

export const MAPPING_CHECKS = ['permission', 'industry', 'semantic', 'entity', 'nature', 'period', 'unit_currency', 'evidence', 'context'] as const;
export type MappingCheck = (typeof MAPPING_CHECKS)[number];
export type CheckOutcome = 'pass' | 'fail' | 'unable_to_verify' | 'not_applicable';
export type MappingOutcome = 'auto_populate' | 'admin_review' | 'clarification' | 'abstain' | 'reject';

export interface MappingDecision {
  decisionId: string;
  factId: string;
  ruleId: string | null;
  ruleVersion: string;
  templateKey: string;
  questionId: string | null;
  dataPointIndex: number | null;
  /** Approved destination field, or null when the fact may not be mapped to a field. */
  destination: string | null;
  outcome: MappingOutcome;
  reason: string;
  factConcept: Concept | null;
  checks: Record<MappingCheck, { outcome: CheckOutcome; reason: string | null }>;
  evidence: Array<{ sourceId: string; location: string; evidenceType: string }>;
  entity: { id: string | null; key: string; resolution: string };
  period: string | null;
  reviewRequirements: string[];
}

export interface MappingContext {
  ventureId: string;
  recordIndustry: string | null;
  /** Source ID -> owning venture and kind, for the permission check. */
  sources: Map<string, { ventureId: string; kind: string }>;
  /** Facts that take part in an open conflict. */
  conflictingFactIds: Set<string>;
}

const ok = (reason: string | null = null) => ({ outcome: 'pass' as const, reason });
const fail = (reason: string) => ({ outcome: 'fail' as const, reason });
const unable = (reason: string) => ({ outcome: 'unable_to_verify' as const, reason });
const na = () => ({ outcome: 'not_applicable' as const, reason: null });

const REVENUE = ['annual_revenue', 'monthly_revenue', 'revenue_run_rate', 'revenue_unspecified_period'];
const FUNDING = ['funding_requested', 'funding_received'];
const REFINES: Partial<Record<string, string[]>> = {
  arr: REVENUE, mrr: REVENUE, bookings: REVENUE, recognised_revenue: REVENUE, revenue_projection: REVENUE,
  committed_funding: FUNDING, received_funding: FUNDING, estimated_budget: ['project_cost', 'total_expenses'],
  acquisition_opportunity: ['property_acquisition'], land_ownership: ['property_acquisition'], proposed_development: ['project_cost', 'area'],
  installed_capacity: ['area'], proposed_capacity: ['capex', 'project_cost'],
};

const FIRST_PERSON = /\b(we|our|us|i|my|the company|our company|the business)\b/i;
const ORGANISATION = /\b[A-Z][A-Za-z0-9&]*(?:\s+[A-Z][A-Za-z0-9&]*){0,4}\s+(?:Pvt\.?\s+Ltd\.?|Private Limited|Ltd\.?|Limited|LLP|Inc\.?)/;
/** First-person wording in the venture's own founder-authored sources, naming no organisation, refers to the venture. */
function firstPersonOwnSource(f: FiFact, ctx: MappingContext): boolean {
  return f.evidence.length > 0 && f.evidence.every((e) => {
    const src = ctx.sources.get(e.sourceId);
    return !!src && src.ventureId === ctx.ventureId && isFounderProvided(src.kind) && FIRST_PERSON.test(e.excerpt) && !ORGANISATION.test(e.excerpt)
      && attributeToVenture(f.financial?.located?.sentence ?? e.excerpt).outcome === 'venture';
  });
}

/** The fact's own concept: its deterministic financial meaning, or an industry concept stated in the figure's clause. */
export function factConcept(f: FiFact, industry: string | null): { concept: Concept | null; reason: string | null } {
  const fin = financialConcept(f.financial);
  const clause = f.financial?.located?.sentence ?? f.evidence.map((e) => e.excerpt).join(' ');
  const ind = industryConcept(clause, industry);
  if (ind.outcome === 'unable_to_verify') return { concept: null, reason: ind.reason };
  // An industry concept that refines the financial meaning (ARR is a revenue measure; a film budget is a project cost) wins;
  // an unrelated pair is ambiguous.
  if (fin && ind.concept && !REFINES[ind.concept]?.includes(fin)) return { concept: null, reason: `the evidence reads both as ${fin} and as ${ind.concept}; Admin to confirm` };
  return { concept: ind.concept ?? fin, reason: ind.concept || fin ? null : "the fact's business concept could not be established from its evidence" };
}

function natureOf(f: FiFact): string {
  if (f.financial) return f.financial.nature;
  return f.kind === 'claimed_actual' ? 'actual' : f.kind === 'forecast' ? 'projected' : f.kind === 'proposal' ? 'proposed' : f.kind === 'calculation' ? 'derived' : 'not_applicable';
}

export function decideMapping(f: FiFact, rule: MappingRule | null, template: RegisteredTemplate, ctx: MappingContext): MappingDecision {
  const checks = Object.fromEntries(MAPPING_CHECKS.map((c) => [c, na()])) as MappingDecision['checks'];
  const industry = String(template.template.applicableIndustry);
  const fc = factConcept(f, industry);
  const base = {
    decisionId: `${rule?.ruleId ?? `UNMAPPED:${template.key}`}|${f.id}`, factId: f.id, ruleId: rule?.ruleId ?? null, ruleVersion: MAPPING_RULE_VERSION, templateKey: template.key,
    questionId: rule?.questionId ?? null, dataPointIndex: rule?.dataPointIndex ?? null, factConcept: fc.concept,
    evidence: f.evidence.map((e) => ({ sourceId: e.sourceId, location: e.location, evidenceType: e.evidenceType })),
    entity: { id: f.entity.id, key: f.entity.key, resolution: f.entity.resolution }, period: f.financial?.period.key ?? f.period,
  };
  const finish = (destination: string | null, forced?: MappingOutcome, why?: string): MappingDecision => {
    const failing = MAPPING_CHECKS.filter((c) => checks[c].outcome === 'fail');
    const open = MAPPING_CHECKS.filter((c) => checks[c].outcome === 'unable_to_verify');
    const auto = destination !== null && fieldSemantic(destination)?.autoPopulate === true;
    let outcome: MappingOutcome = forced ?? (checks.permission.outcome === 'fail' ? 'reject'
      : failing.length ? 'abstain'
        : checks.context.outcome === 'unable_to_verify' && ctx.conflictingFactIds.has(f.id) ? 'clarification'
          : open.length || !auto || !destination ? 'admin_review' : 'auto_populate');
    if (outcome !== 'auto_populate' && outcome !== 'admin_review' && outcome !== 'clarification') destination = null;
    if (outcome === 'admin_review' && !destination && !open.length && !forced) outcome = 'abstain';
    const reviewRequirements = [...failing, ...open].map((c) => `${c}: ${checks[c].reason}`);
    if (destination && !auto) reviewRequirements.push(`destination: ${fieldSemantic(destination)!.reason}`);
    const reason = why ?? (outcome === 'auto_populate' ? `all ${MAPPING_CHECKS.length} mapping checks passed for ${destination}` : reviewRequirements.join('; ') || 'no destination');
    return { ...base, destination, outcome, reason, checks, reviewRequirements };
  };

  // Permission: every cited source belongs to the trusted venture (independent of the extraction validator).
  const foreign = f.evidence.filter((e) => ctx.sources.get(e.sourceId)?.ventureId !== ctx.ventureId);
  checks.permission = foreign.length ? fail(`evidence cites ${foreign.length} source(s) not authorised for this venture`) : ok();
  if (foreign.length) return finish(null, 'reject');
  // Industry applicability.
  checks.industry = ctx.recordIndustry === industry ? ok() : fail(`template ${template.key} applies to ${industry}, the venture record says ${ctx.recordIndustry ?? 'no industry'}`);
  if (!rule) return finish(null, checks.industry.outcome === 'fail' ? undefined : 'abstain', 'the fact is not attached to a template data point');
  if (rule.status === 'unsupported_backend_destination') return finish(null, 'abstain', `unsupported backend destination: ${rule.reason}`);

  // Semantic: the fact's evidenced concept selects the destination; the label concept must agree.
  let destination: string | null = null;
  if (fc.concept && rule.labelConcept && fc.concept !== rule.labelConcept) {
    checks.semantic = fail(`the evidence describes ${fc.concept}; data point ${rule.questionId}#${rule.dataPointIndex} asks for ${rule.labelConcept}`);
  } else if (fc.concept) {
    const matches = rule.candidates.filter((p) => fieldSemantic(p)?.concept === fc.concept);
    if (matches.length === 1) {
      destination = matches[0];
      checks.semantic = ok(`evidence concept ${fc.concept} equals the destination concept`);
    } else if (matches.length > 1) {
      checks.semantic = unable(`several destinations hold ${fc.concept} (${matches.join(', ')}); a value is populated only once, by Admin choice`);
    } else if (rule.candidates.length === 1 && fieldSemantic(rule.candidates[0])?.concept === null) {
      destination = rule.candidates[0];
      checks.semantic = unable(`destination ${destination} has no deterministic concept; Admin review`);
    } else {
      checks.semantic = fail(`no destination of ${rule.questionId}#${rule.dataPointIndex} holds ${fc.concept}`);
    }
  } else {
    if (rule.candidates.length === 1) destination = rule.candidates[0];
    checks.semantic = unable(fc.reason ?? 'concept not established');
  }

  // Context checks against the destination's semantics.
  const sem = destination ? fieldSemantic(destination) : null;
  const spec = destination ? getFieldSpec(destination) : null;
  const nature = natureOf(f);
  if (f.entity.resolution === 'ambiguous_similar_name') checks.entity = unable('the subject resembles but does not match the venture; Admin to confirm');
  else if (sem?.entity === 'founder') checks.entity = unable('founder-level facts are attributed by an Admin');
  // The subject must resolve to the trusted venture itself; a quoted subject that is merely stated is not enough.
  else if (f.entity.id && f.entity.id !== ctx.ventureId) checks.entity = fail(`the figure belongs to ${f.entity.description ?? f.entity.key}, not this venture`);
  else if (f.entity.id !== ctx.ventureId && !firstPersonOwnSource(f, ctx)) checks.entity = unable(`the subject "${f.entity.description ?? f.entity.key}" is not resolved to this venture (${f.entity.resolution}); Admin to confirm`);
  else checks.entity = f.validation.checks.entity.outcome === 'pass' ? ok() : f.validation.checks.entity.outcome === 'fail' ? fail(f.validation.checks.entity.reason ?? 'entity') : unable(f.validation.checks.entity.reason ?? 'the quotation does not identify the venture');
  if (sem && sem.natures.length) checks.nature = sem.natures.includes(nature as never) ? ok() : fail(`${destination} holds ${sem.natures.join('/')} values; the evidence states a ${nature} figure`);
  if (spec?.perPeriod) {
    const key = f.financial?.period.key ?? null;
    checks.period = !key && !f.period ? fail(`${destination} needs a reporting period; none is stated`)
      : f.validation.checks.period.outcome === 'pass' && key ? ok() : unable(f.validation.checks.period.reason ?? 'the period is not established by the evidence');
  }
  if (sem?.unit === 'inr') {
    const fin = f.financial;
    if (!fin || fin.percent) checks.unit_currency = fail(`${destination} holds an INR amount`);
    else if (fin.currency.stated && fin.currency.stated !== 'INR') checks.unit_currency = fail(`the evidence states ${fin.currency.stated}; no conversion is made`);
    else checks.unit_currency = fin.currency.stated === 'INR' && (fin.currency.evidence === 'symbol_or_code' || fin.currency.evidence === 'word') ? ok() : unable(`currency not established by the evidence (${fin.currency.evidence})`);
  } else if (sem?.unit === 'percent') checks.unit_currency = f.financial?.percent ? ok() : fail(`${destination} holds a percentage`);
  const located = f.evidence.some((e) => e.support === 'text_located');
  checks.evidence = f.validation.result === 'supported' && located ? ok() : unable(`evidence ${f.validation.result.replace(/_/g, ' ')}${located ? '' : ' (no located text evidence)'}`);
  if (f.financial?.scope === 'third_party' || f.financial?.scope === 'market') checks.context = fail(`the figure concerns ${f.financial.scope === 'market' ? 'the market' : f.financial.thirdParty ?? 'a third party'}, not the venture`);
  else if (ctx.conflictingFactIds.has(f.id) || f.statuses.evidenceValidation === 'conflicting') checks.context = unable('conflicting facts are never accepted automatically');
  else if (f.kind === 'calculation') checks.context = unable('derived values are reviewed by an Admin');
  else checks.context = ok();
  return finish(destination);
}

/** Mapping decisions for every fact referenced by the validated answers (and unmapped facts), in a stable order. */
export function mapFounderIntelligence(fi: ValidatedFounderIntelligence, template: RegisteredTemplate, ctx: MappingContext): MappingDecision[] {
  const rules = new Map<string, MappingRule>();
  for (const q of template.questionsById.values()) for (const r of rulesForQuestion(template.key, String(template.template.applicableIndustry), q)) rules.set(`${r.questionId}:${r.dataPointIndex}`, r);
  const conflicting = new Set([...ctx.conflictingFactIds, ...fi.conflicts.filter((c) => c.issueType === 'contradiction' || c.issueType === 'timing ambiguity').flatMap((c) => c.factIds)]);
  const c2 = { ...ctx, conflictingFactIds: conflicting };
  const out: MappingDecision[] = [];
  const seen = new Set<string>();
  for (const a of fi.answers) for (const p of a.points) {
    if (p.status === 'missing') continue;
    for (const id of p.directFactIds) {
      const f = fi.facts.find((x) => x.id === id);
      if (!f) continue;
      const d = decideMapping(f, rules.get(`${a.questionId}:${p.index}`) ?? null, template, c2);
      if (seen.has(d.decisionId)) continue;
      seen.add(d.decisionId);
      out.push(d);
    }
  }
  for (const id of fi.unmappedFactIds) {
    const f = fi.facts.find((x) => x.id === id);
    if (f) out.push(decideMapping(f, null, template, c2));
  }
  // A destination and period is populated automatically at most once per run (duplicate population is held for review).
  const autoBy = new Map<string, MappingDecision[]>();
  for (const d of out.filter((x) => x.outcome === 'auto_populate')) autoBy.set(`${d.destination}|${d.period ?? ''}`, [...(autoBy.get(`${d.destination}|${d.period ?? ''}`) ?? []), d]);
  for (const ds of autoBy.values()) if (ds.length > 1) for (const d of ds) {
    d.outcome = 'admin_review';
    d.reviewRequirements.push(`duplicate: ${ds.length} facts would populate ${d.destination} for the same period`);
    d.reason = d.reviewRequirements.join('; ');
  }
  return out;
}

/** Founder-provided source kinds (for provenance reporting). */
export const isFounderProvided = (kind: string) => (FOUNDER_AUTHORED_SOURCE_KINDS as readonly string[]).includes(kind);

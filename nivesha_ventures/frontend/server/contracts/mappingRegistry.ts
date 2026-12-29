// Canonical mapping registry: every template data point -> its possible approved destinations, with explicit status.
//
// A destination may be populated automatically only when the fact's own business concept (derived from its evidence,
// never from the field name or a keyword) equals the destination's concept and every context check passes
// (contracts/fieldMapping.ts). Fields whose meaning cannot be established deterministically, and fields covered by
// standing never-infer rules (ownership, founder identity, land title), are review-only. Data points whose template
// paths have no approved field definition are recorded as unsupported backend destinations, never silently dropped.
import { createHash } from 'node:crypto';
import type { TemplateQuestion } from '../../src/portal/types/templates.ts';
import { finCategory } from './financialSemantics.ts';
import type { FiFinancial, Nature } from './financialValidation.ts';
import { getFieldSpec, isKnownFieldPath } from './fieldSchema.ts';
import { industryConcept } from './industrySemantics.ts';
import type { IndustryConcept } from './industrySemantics.ts';
import type { RegisteredTemplate } from './templateRegistry.ts';
import { allRegisteredTemplates } from './templateRegistry.ts';

export const MAPPING_RULE_VERSION = 'fi-mapping/1.0.0';

/** Concepts a fact can carry: refined financial meanings and industry concepts. */
export type FinConcept =
  | 'annual_revenue' | 'monthly_revenue' | 'revenue_run_rate' | 'revenue_unspecified_period'
  | 'gross_profit' | 'operating_profit' | 'ebitda' | 'pbt' | 'net_profit' | 'total_expenses' | 'capex' | 'opex' | 'working_capital' | 'debt'
  | 'funding_requested' | 'funding_received' | 'valuation' | 'equity_offered' | 'ownership_share' | 'investor_return' | 'growth_rate'
  | 'property_acquisition' | 'project_cost' | 'area' | 'market_statistic';
export type Concept = FinConcept | IndustryConcept;

export interface FieldSemantic {
  path: string;
  concept: Concept | null;
  /** False: never populated automatically (always an Admin-reviewed draft). */
  autoPopulate: boolean;
  reason: string;
  natures: Nature[];
  entity: 'venture' | 'founder';
  unit: 'inr' | 'percent' | 'count' | 'text';
  critical: boolean;
}

const A = (path: string, concept: Concept, natures: Nature[], unit: FieldSemantic['unit'] = 'inr'): FieldSemantic =>
  ({ path, concept, autoPopulate: true, reason: `accepts ${concept} only`, natures, entity: 'venture', unit, critical: unit === 'inr' || unit === 'percent' });
const R = (path: string, concept: Concept | null, reason: string, entity: FieldSemantic['entity'] = 'venture', unit: FieldSemantic['unit'] = 'inr'): FieldSemantic =>
  ({ path, concept, autoPopulate: false, reason, natures: [], entity, unit, critical: unit === 'inr' || unit === 'percent' });

/** Semantics of the approved quantitative and industry fields. Every other approved field is a review-only narrative destination. */
export const FIELD_SEMANTICS: FieldSemantic[] = [
  A('capital_target', 'funding_requested', ['proposed']),
  A('operating_track_record.annual_financials.revenue_inr', 'annual_revenue', ['actual']),
  A('operating_track_record.monthly_revenue_inr', 'monthly_revenue', ['actual']),
  A('operating_track_record.annual_financials.net_profit_inr', 'net_profit', ['actual']),
  A('operating_track_record.annual_financials.ebitda_inr', 'ebitda', ['actual']),
  A('operating_track_record.annual_financials.capex_inr', 'capex', ['actual']),
  A('operating_track_record.factory_capacity', 'installed_capacity', ['actual', 'not_applicable'], 'text'),
  R('operating_track_record.annual_turnover', 'annual_revenue', 'duplicates annual revenue; populated only by an Admin to avoid double population'),
  R('ticket_min', null, 'minimum ticket size has no deterministic concept'),
  R('ticket_max', null, 'maximum ticket size has no deterministic concept'),
  R('arrangement_details.capital_and_valuation.min_viable_funding_inr', null, 'minimum viable funding has no deterministic concept'),
  R('operating_track_record.annual_financials.direct_costs_inr', null, 'direct, fixed and variable costs are not distinguished deterministically'),
  R('operating_track_record.annual_financials.fixed_opex_inr', null, 'direct, fixed and variable costs are not distinguished deterministically'),
  R('operating_track_record.annual_financials.variable_opex_inr', null, 'direct, fixed and variable costs are not distinguished deterministically'),
  R('operating_track_record.current_position.total_debt_inr', 'debt', 'total debt and existing debt are not distinguished deterministically'),
  R('operating_track_record.existing_debt_inr', 'debt', 'total debt and existing debt are not distinguished deterministically'),
  R('operating_track_record.current_position.working_capital_requirement_inr', 'working_capital', 'requirement versus position is not distinguished deterministically'),
  R('continuity_plan.founder_governance.founder_ownership_pct', 'ownership_share', 'ownership is never inferred; Admin review required', 'founder', 'percent'),
  R('continuity_plan.founder_governance.personal_capital_invested_inr', null, 'founder personal capital is attributed by an Admin only', 'founder'),
  R('continuity_plan.founder_governance.industry_experience_years', null, 'founder details are attributed by an Admin only', 'founder', 'count'),
  R('operating_track_record.land_ownership', 'land_ownership', 'property ownership is never inferred; Admin review required', 'venture', 'text'),
  R('venture_story.governance_risk_exit.pending_regulatory_approvals', 'regulatory_approval', 'approval status needs Admin confirmation', 'venture', 'text'),
  R('traction_metrics', 'actual_production', 'list entries need a typed metric and period; Admin review', 'venture', 'count'),
  R('founder_name', null, 'founder identity is never inferred', 'founder', 'text'),
  R('company_name', null, 'company identity comes from the authoritative venture record', 'venture', 'text'),
];
const SEMANTICS = new Map(FIELD_SEMANTICS.map((s) => [s.path, s]));

export function fieldSemantic(path: string): FieldSemantic | null {
  if (!isKnownFieldPath(path)) return null;
  return SEMANTICS.get(path) ?? R(path, null, 'narrative or structured destination; populated only through Admin review', 'venture', getFieldSpec(path)?.kind === 'money' ? 'inr' : 'text');
}

/** The refined financial concept of a deterministic financial record (null when none applies). */
export function financialConcept(fin: FiFinancial | null): FinConcept | null {
  if (!fin || !fin.category) return null;
  const c = fin.category;
  if (c === 'revenue') {
    if (fin.basis === 'run_rate' || fin.frequency.stated === 'run_rate' || fin.frequency.declared === 'run_rate') return 'revenue_run_rate';
    if (fin.frequency.stated === 'monthly') return 'monthly_revenue';
    if (fin.frequency.stated === 'annual' || fin.period.type === 'fy' || fin.period.type === 'calendar_year') return 'annual_revenue';
    return 'revenue_unspecified_period';
  }
  if (c === 'valuation_pre' || c === 'valuation_post') return 'valuation';
  if (c === 'profit') return null; // unqualified "profit" is not a specific measure
  if (c === 'capacity') return null; // handled by industry concepts
  return c as FinConcept;
}

/** Concept a template data point label refers to (used only to narrow candidate destinations, never to accept a fact). */
export function labelConcept(label: string, industry: string | null): Concept | null {
  // A minimum, a tranche, a milestone amount or a ticket bound is never the total requirement.
  if (/\b(minimum|min\.?|tranche|milestone|ticket|bounds?)\b/i.test(label)) return null;
  const ind = industryConcept(label, industry);
  if (ind.concept) return ind.concept;
  if (/\b(capital (target|requirement)|investment sought|total raise|total external capital)\b/i.test(label)) return 'funding_requested';
  const cat = finCategory(label);
  if (!cat) return null;
  if (cat === 'revenue') return /\bmonth/i.test(label) ? 'monthly_revenue' : /\b(annual|year|fy)\b/i.test(label) ? 'annual_revenue' : null;
  return financialConcept({ category: cat, basis: 'reported', frequency: { declared: null, stated: null }, period: { declared: null, key: null, type: null, basis: 'not_stated' } } as unknown as FiFinancial);
}

export type RuleStatus = 'auto_capable' | 'review_only' | 'unsupported_backend_destination';
export interface MappingRule {
  ruleId: string;
  version: string;
  templateKey: string;
  questionId: string;
  dataPointIndex: number;
  dataPoint: string;
  /** Approved destinations, narrowed by the data point's label concept when one is stated. */
  candidates: string[];
  /** Template paths that have no approved field definition (unsupported backend destinations). */
  unsupportedPaths: string[];
  labelConcept: Concept | null;
  status: RuleStatus;
  reason: string;
}

export function rulesForQuestion(templateKey: string, industry: string | null, q: TemplateQuestion): MappingRule[] {
  const known = q.canonicalFieldPaths.filter(isKnownFieldPath);
  const unsupportedPaths = q.canonicalFieldPaths.filter((p) => !isKnownFieldPath(p));
  return q.expectedDataPoints.map((dp, i) => {
    const lc = labelConcept(dp, industry);
    const narrowed = lc ? known.filter((p) => fieldSemantic(p)?.concept === lc) : [];
    const candidates = narrowed.length ? narrowed : known;
    // Automatic population needs a data point whose label names a concept that an auto-capable destination holds.
    const auto = narrowed.filter((p) => fieldSemantic(p)?.autoPopulate);
    const status: RuleStatus = !candidates.length ? 'unsupported_backend_destination' : auto.length ? 'auto_capable' : 'review_only';
    const reason = status === 'unsupported_backend_destination'
      ? `${unsupportedPaths.join(', ') || 'this data point'} is not a schema field (no approved field definition)`
      : status === 'review_only' ? candidates.map((p) => `${p}: ${fieldSemantic(p)!.reason}`).join('; ')
        : `automatic population possible for ${auto.join(', ')} when the fact's evidenced concept matches`;
    return { ruleId: `MAP:${templateKey}:${q.questionId}:${i + 1}`, version: MAPPING_RULE_VERSION, templateKey, questionId: q.questionId, dataPointIndex: i + 1, dataPoint: dp, candidates, unsupportedPaths, labelConcept: lc, status, reason };
  });
}

export function buildMappingRegistry(templates: RegisteredTemplate[] = allRegisteredTemplates()): MappingRule[] {
  return templates.flatMap((t) => [...t.questionsById.values()].flatMap((q) => rulesForQuestion(t.key, String(t.template.applicableIndustry), q)));
}

/** Content hash of the registry and the field semantics (changes whenever a rule or a semantic changes). */
export function registryFingerprint(rules: MappingRule[] = buildMappingRegistry()): string {
  return createHash('sha256').update(JSON.stringify({ v: MAPPING_RULE_VERSION, rules, FIELD_SEMANTICS })).digest('hex');
}

export interface TemplateAccounting {
  templateKey: string;
  status: string;
  questions: number;
  dataPoints: number;
  autoCapable: number;
  reviewOnly: number;
  unsupported: number;
  /** Data points not represented by a rule (must be 0: every original data point is accounted for). */
  unaccounted: number;
}

export function accountTemplates(templates: RegisteredTemplate[] = allRegisteredTemplates()): TemplateAccounting[] {
  return templates.map((t) => {
    const qs = [...t.questionsById.values()];
    const rules = qs.flatMap((q) => rulesForQuestion(t.key, String(t.template.applicableIndustry), q));
    const dataPoints = qs.reduce((n, q) => n + q.expectedDataPoints.length, 0);
    const keys = new Set(rules.map((r) => `${r.questionId}:${r.dataPointIndex}`));
    const unaccounted = qs.reduce((n, q) => n + q.expectedDataPoints.filter((_, i) => !keys.has(`${q.questionId}:${i + 1}`)).length, 0);
    return {
      templateKey: t.key, status: t.status, questions: qs.length, dataPoints,
      autoCapable: rules.filter((r) => r.status === 'auto_capable').length, reviewOnly: rules.filter((r) => r.status === 'review_only').length,
      unsupported: rules.filter((r) => r.status === 'unsupported_backend_destination').length, unaccounted,
    };
  });
}

// Canonical venture field registry: a read-only mirror of the shared backend schema, with value constraints.
// Origins:
//   column    – Venture ORM column (backend/app/models/models.py)
//   pydantic  – nested Pydantic sub-schema (backend/app/schemas/schemas.py)
//   validated – nested key the backend validates/redacts (backend/app/api/ventures.py, services/confidentiality_service.py)
//   contract  – agreed integration key (Founder_Deduplicated_Question_Catalogue.md), stored in custom_answers JSON
// A claim path must equal a registered path exactly; unknown nested paths are rejected.

export type FieldKind = 'text' | 'integer' | 'percent' | 'money' | 'enum' | 'date' | 'list' | 'object' | 'boolean';
export type FieldOrigin = 'column' | 'pydantic' | 'validated' | 'contract';
export type PeriodNature = 'Historical' | 'Current' | 'Projected' | 'Proposed Terms' | 'Not Applicable';

/** Semantic metric a numeric field holds. Claims must declare the same metric (e.g. capacity ≠ output). */
export type Metric =
  | 'experience_years' | 'ownership_pct' | 'capital_sought' | 'minimum_funding' | 'ticket_size'
  | 'revenue' | 'direct_costs' | 'fixed_opex' | 'variable_opex' | 'ebitda' | 'interest_expense' | 'net_profit'
  | 'operating_cash_flow' | 'depreciation' | 'tax_expense' | 'capex'
  | 'cash' | 'current_assets' | 'current_liabilities' | 'total_assets' | 'total_liabilities' | 'equity_book_value'
  | 'total_debt' | 'receivables' | 'payables' | 'working_capital_requirement' | 'existing_debt'
  | 'annual_turnover' | 'monthly_revenue' | 'order_book' | 'tenure_months' | 'returns_defect_allowance_pct'
  | 'personal_capital_invested' | 'production_output' | 'sales_volume' | 'installed_capacity';

export interface ItemSchema {
  [key: string]: { kind: Exclude<FieldKind, 'list' | 'object'>; enumValues?: readonly string[]; required?: boolean };
}

export interface FieldSpec {
  path: string;
  kind: FieldKind;
  origin: FieldOrigin;
  metric?: Metric;
  /** For list fields of generic metrics (traction_metrics): metrics allowed in this list. */
  allowedMetrics?: readonly Metric[];
  min?: number;
  max?: number;
  allowNegative?: boolean;
  enumValues?: readonly string[];
  /** Period natures this field may hold. Defaults to ['Not Applicable'] for non-period fields. */
  periodNatures: readonly PeriodNature[];
  /** Value must carry a period label (FY2024-25, Q1 FY2025-26, 2025-03, 2025-03-31). */
  perPeriod?: boolean;
  /** Structured shape for list items / object keys, copied from the backend Pydantic sub-schema. Absent ⇒ no
   *  authoritative item schema; answers are kept as internal text drafts. */
  itemSchema?: ItemSchema;
  /** Backend stores the list inside a dict under this key (e.g. management_team.members). */
  listWrapperKey?: string;
  /** Item keys the server sets itself; the model may never supply them (e.g. TractionMetric.status). */
  serverOwnedItemKeys?: readonly string[];
  reviewerOnly?: boolean;
}

const NA: readonly PeriodNature[] = ['Not Applicable'];
const HIST: readonly PeriodNature[] = ['Historical'];
const CURR: readonly PeriodNature[] = ['Current'];
const PROJ: readonly PeriodNature[] = ['Projected'];
const TERMS: readonly PeriodNature[] = ['Proposed Terms'];

export const ARRANGEMENT_CODES = [
  'EQUITY', 'EARLY_STAGE_EQUITY', 'EQUITY_EXPANSION', 'FRACTIONAL_EQUITY_UNITS', 'GROWTH_EQUITY_WITH_REV_SHARE',
  'EQUITY_REVENUE_SHARE', 'REV_SHARE', 'LOAN', 'DEBT', 'SECURED_DEBT', 'SECURED_COLLATERAL_DEBT', 'HYBRID',
  'PARTIAL_BUYOUT', 'PARTIAL_EQUITY_BUYOUT', 'PROJECT_FINANCING', 'PROJECT_DEVELOPMENT_FINANCING',
] as const;
const LEVEL3 = ['LOW', 'MEDIUM', 'HIGH'] as const;

type Extra = Omit<Partial<FieldSpec>, 'path' | 'kind' | 'origin'>;
const F = (path: string, kind: FieldKind, origin: FieldOrigin, extra: Extra = {}): FieldSpec => ({
  path,
  kind,
  origin,
  periodNatures: NA,
  ...extra,
});
const money = (path: string, origin: FieldOrigin, metric: Metric, periodNatures: readonly PeriodNature[], extra: Extra = {}) =>
  F(path, 'money', origin, { metric, periodNatures, min: 0, ...extra });

const AF = 'operating_track_record.annual_financials';
const CP = 'operating_track_record.current_position';
const FG = 'continuity_plan.founder_governance';
const MM = 'growth_plan.market_model';
const GRE = 'venture_story.governance_risk_exit';
const CV = 'arrangement_details.capital_and_valuation';
const MFG = 'custom_answers.industry_metrics.manufacturing';

export const FIELD_SCHEMA: FieldSpec[] = [
  // Columns
  F('founder_name', 'text', 'column'),
  F('founder_title', 'text', 'column'),
  F('company_name', 'text', 'column'),
  F('tag_line', 'text', 'column'),
  F('business_context', 'text', 'column'),
  F('sector', 'text', 'column'),
  F('location', 'text', 'column'),
  F('stage', 'text', 'column'),
  money('capital_target', 'column', 'capital_sought', TERMS, { min: 1 }),
  money('ticket_min', 'column', 'ticket_size', TERMS),
  money('ticket_max', 'column', 'ticket_size', TERMS),
  F('capital_structures', 'list', 'column', { enumValues: ARRANGEMENT_CODES, periodNatures: TERMS }),
  F('proposed_arrangement', 'enum', 'column', { enumValues: ARRANGEMENT_CODES, periodNatures: TERMS }),
  F('traction_metrics', 'list', 'column', {
    perPeriod: true,
    periodNatures: ['Historical', 'Current'],
    allowedMetrics: ['production_output', 'sales_volume'],
    // TractionMetric: status defaults to VERIFIED in the backend, so the server always writes OPEN_QUESTION.
    itemSchema: { label: { kind: 'text', required: true }, value: { kind: 'text', required: true }, period: { kind: 'text', required: true } },
    serverOwnedItemKeys: ['status'],
  }),
  F('verification_status', 'enum', 'column', { reviewerOnly: true }),
  F('due_diligence_findings', 'object', 'column', { reviewerOnly: true }),
  F('diligence_brief', 'object', 'column', { reviewerOnly: true }),

  // continuity_plan.founder_governance (FounderGovernanceSchema)
  F(`${FG}.industry_experience_years`, 'integer', 'pydantic', { metric: 'experience_years', min: 0, max: 70, periodNatures: CURR }),
  F(`${FG}.execution_history`, 'list', 'pydantic', {
    periodNatures: HIST,
    listWrapperKey: 'items',
    itemSchema: {
      project_or_business: { kind: 'text', required: true }, role: { kind: 'text' }, period: { kind: 'text' },
      outcome_summary: { kind: 'text' }, similarity_to_current_venture: { kind: 'text' },
    },
  }),
  money(`${FG}.personal_capital_invested_inr`, 'pydantic', 'personal_capital_invested', HIST),
  F(`${FG}.founder_ownership_pct`, 'percent', 'pydantic', { metric: 'ownership_pct', min: 0, max: 100, periodNatures: CURR }),
  F(`${FG}.management_team`, 'list', 'pydantic', {
    periodNatures: CURR,
    listWrapperKey: 'members',
    itemSchema: { name: { kind: 'text', required: true }, role: { kind: 'text', required: true }, responsibilities: { kind: 'text' }, full_time: { kind: 'boolean' } },
  }),
  F(`${FG}.succession_plan`, 'object', 'pydantic', {
    periodNatures: CURR,
    itemSchema: { backup_archetype: { kind: 'text' }, interim_operator: { kind: 'text' }, continuity_protocol: { kind: 'text' }, transition_horizon_months: { kind: 'integer' } },
  }),

  // operating_track_record.annual_financials[] — historical only (projections belong in growth_drivers.scenarios)
  money(`${AF}.revenue_inr`, 'pydantic', 'revenue', HIST, { perPeriod: true }),
  money(`${AF}.direct_costs_inr`, 'pydantic', 'direct_costs', HIST, { perPeriod: true }),
  money(`${AF}.fixed_opex_inr`, 'pydantic', 'fixed_opex', HIST, { perPeriod: true }),
  money(`${AF}.variable_opex_inr`, 'pydantic', 'variable_opex', HIST, { perPeriod: true }),
  money(`${AF}.ebitda_inr`, 'pydantic', 'ebitda', HIST, { perPeriod: true, allowNegative: true }),
  money(`${AF}.interest_expense_inr`, 'pydantic', 'interest_expense', HIST, { perPeriod: true }),
  money(`${AF}.net_profit_inr`, 'pydantic', 'net_profit', HIST, { perPeriod: true, allowNegative: true }),
  money(`${AF}.operating_cash_flow_inr`, 'pydantic', 'operating_cash_flow', HIST, { perPeriod: true, allowNegative: true }),
  money(`${AF}.depreciation_amortization_inr`, 'pydantic', 'depreciation', HIST, { perPeriod: true }),
  money(`${AF}.tax_expense_inr`, 'pydantic', 'tax_expense', HIST, { perPeriod: true }),
  money(`${AF}.capex_inr`, 'pydantic', 'capex', HIST, { perPeriod: true }),

  // operating_track_record.current_position (CurrentPositionSchema)
  F(`${CP}.as_of_date`, 'date', 'pydantic', { periodNatures: CURR }),
  money(`${CP}.cash_and_equivalents_inr`, 'pydantic', 'cash', CURR, { perPeriod: true }),
  money(`${CP}.current_assets_inr`, 'pydantic', 'current_assets', CURR, { perPeriod: true }),
  money(`${CP}.current_liabilities_inr`, 'pydantic', 'current_liabilities', CURR, { perPeriod: true }),
  money(`${CP}.total_assets_inr`, 'pydantic', 'total_assets', CURR, { perPeriod: true }),
  money(`${CP}.total_liabilities_inr`, 'pydantic', 'total_liabilities', CURR, { perPeriod: true }),
  money(`${CP}.shareholders_equity_inr`, 'pydantic', 'equity_book_value', CURR, { perPeriod: true, allowNegative: true }),
  money(`${CP}.total_debt_inr`, 'pydantic', 'total_debt', CURR, { perPeriod: true }),
  money(`${CP}.accounts_receivable_inr`, 'pydantic', 'receivables', CURR, { perPeriod: true }),
  money(`${CP}.accounts_payable_inr`, 'pydantic', 'payables', CURR, { perPeriod: true }),
  money(`${CP}.working_capital_requirement_inr`, 'pydantic', 'working_capital_requirement', CURR, { perPeriod: true }),
  F(`${CP}.contingent_liabilities`, 'object', 'validated', { periodNatures: CURR }),
  F(`${CP}.scheduled_debt_repayments`, 'object', 'pydantic', { periodNatures: ['Current', 'Projected'] }),

  // operating_track_record (other keys read by backend/frontend)
  money('operating_track_record.annual_turnover', 'validated', 'annual_turnover', HIST, { perPeriod: true }),
  money('operating_track_record.monthly_revenue_inr', 'validated', 'monthly_revenue', ['Historical', 'Current'], { perPeriod: true }),
  F('operating_track_record.confirmed_purchase_orders', 'text', 'validated', { periodNatures: CURR }),
  F('operating_track_record.factory_capacity', 'text', 'validated', { metric: 'installed_capacity', periodNatures: CURR }),
  money('operating_track_record.existing_debt_inr', 'validated', 'existing_debt', CURR),
  F('operating_track_record.land_ownership', 'text', 'validated', { periodNatures: CURR }),
  F('operating_track_record.operating_history_summary', 'text', 'validated', { periodNatures: HIST }),

  // growth_plan
  F(`${MM}.revenue_breakdown`, 'list', 'pydantic', { perPeriod: true, periodNatures: HIST }),
  F(`${MM}.customer_concentration`, 'object', 'pydantic', { periodNatures: ['Historical', 'Current'] }),
  F(`${MM}.estimated_market_demand`, 'object', 'pydantic', { periodNatures: ['Current', 'Projected'] }),
  F(`${MM}.major_competitors`, 'list', 'pydantic', { periodNatures: CURR }),
  F(`${MM}.competitive_advantages`, 'list', 'pydantic', { periodNatures: CURR }),
  F(`${MM}.research_sources_and_date`, 'object', 'pydantic'),
  F('growth_plan.three_year_vision', 'text', 'validated', { periodNatures: PROJ }),
  F('growth_plan.growth_drivers.scenarios', 'object', 'validated', { periodNatures: PROJ }),
  F('growth_plan.repayment_source', 'text', 'validated', { periodNatures: TERMS }),

  // venture_story
  F('venture_story.venture_overview', 'text', 'validated', { periodNatures: CURR }),
  F('venture_story.opportunity', 'text', 'validated', { periodNatures: CURR }),
  F('venture_story.execution_capability', 'text', 'validated', { periodNatures: CURR }),
  F('venture_story.use_of_capital', 'text', 'validated', { periodNatures: TERMS }),
  F('venture_story.investment_proposal', 'text', 'validated', { periodNatures: TERMS }),
  F('venture_story.risks_and_dependencies', 'text', 'validated', { periodNatures: CURR }),
  F(`${GRE}.risk_register`, 'list', 'pydantic', {
    periodNatures: ['Current', 'Projected'],
    itemSchema: {
      category: { kind: 'text', required: true }, description: { kind: 'text', required: true }, mitigation: { kind: 'text' },
      severity: { kind: 'enum', enumValues: LEVEL3 }, likelihood: { kind: 'enum', enumValues: LEVEL3 },
      financial_impact_inr: { kind: 'money' }, assessment_basis: { kind: 'text' },
    },
  }),
  F(`${GRE}.legal_disputes`, 'object', 'pydantic', { periodNatures: CURR }),
  F(`${GRE}.pending_regulatory_approvals`, 'list', 'pydantic', {
    periodNatures: CURR,
    itemSchema: { permit_name: { kind: 'text', required: true }, authority: { kind: 'text' }, status: { kind: 'text', required: true }, expected_date: { kind: 'date' } },
  }),
  F(`${GRE}.investor_reporting_frequency`, 'text', 'pydantic', { periodNatures: TERMS }),
  F(`${GRE}.info_access_rights`, 'object', 'pydantic', { periodNatures: TERMS }),
  F(`${GRE}.dispute_resolution_mechanism`, 'text', 'pydantic', { periodNatures: TERMS }),
  F(`${GRE}.proposed_exit_mechanism`, 'text', 'pydantic', { periodNatures: TERMS }),
  F(`${GRE}.exit_conditions_and_dependencies`, 'text', 'pydantic', { periodNatures: TERMS }),

  // arrangement_details
  // No backend item schema for these two; answers stay internal text drafts until one is agreed.
  F(`${CV}.cap_table`, 'object', 'validated', { periodNatures: CURR }),
  F(`${CV}.capital_allocation_items`, 'list', 'validated', { periodNatures: TERMS }),
  F(`${CV}.partial_funding_strategy`, 'text', 'validated', { periodNatures: TERMS }),
  money(`${CV}.min_viable_funding_inr`, 'contract', 'minimum_funding', TERMS, { min: 1 }),
  F(`${CV}.deployment_milestones`, 'list', 'validated', { periodNatures: PROJ }),
  F('arrangement_details.returns.additional_capital_obligations', 'object', 'validated', { periodNatures: TERMS }),
  F('arrangement_details.tenure_months', 'integer', 'validated', { metric: 'tenure_months', min: 1, max: 600, periodNatures: TERMS }),
  F('arrangement_details.collateral_offered', 'text', 'validated', { periodNatures: TERMS }),
  F('arrangement_details.collateral_coverage_ratio', 'text', 'validated', { periodNatures: TERMS }),
  F('arrangement_details.existing_obligations', 'object', 'validated', { periodNatures: CURR }),

  // custom_answers
  F('custom_answers.entity_metadata', 'object', 'validated', { periodNatures: CURR }),
  F('custom_answers.founder_evidence.claims', 'list', 'validated', { periodNatures: ['Historical', 'Current', 'Projected'] }),
  money(`${MFG}.order_book_value_inr`, 'contract', 'order_book', CURR),
  F(`${MFG}.oem_vs_d2c_mix`, 'text', 'contract', { periodNatures: CURR }),
  F(`${MFG}.royalty_or_channel_terms`, 'text', 'contract', { periodNatures: TERMS }),
  F(`${MFG}.returns_and_defects_buffer_pct`, 'percent', 'contract', { metric: 'returns_defect_allowance_pct', min: 0, max: 100, periodNatures: ['Historical', 'Current'] }),
];

const BY_PATH = new Map(FIELD_SCHEMA.map((f) => [f.path, f]));

export function getFieldSpec(path: string): FieldSpec | null {
  return BY_PATH.get(path) ?? null;
}

export function isKnownFieldPath(path: string): boolean {
  return BY_PATH.has(path);
}

/** ADVISORY vocabulary only: a miss or conflict makes a fact ambiguous (kept as internal draft); a hit verifies nothing. */
export const METRIC_LEXICON: Partial<Record<Metric, { requires: RegExp; conflicts?: RegExp }>> = {
  installed_capacity: { requires: /\b(capacity|installed)\b/i },
  production_output: { requires: /\b(produc\w*|output|manufactured|pairs|units)\b/i, conflicts: /\binstalled\b|\bcapacity of\b/i },
  sales_volume: { requires: /\b(sold|sales|dispatch\w*)\b/i },
  ownership_pct: { requires: /\b(own\w*|stake|shareholding|holding|equity)\b/i, conflicts: /\b(return|irr|coupon|interest|yield)\b/i },
  capital_sought: { requires: /\b(rais\w*|seek\w*|investment|funding|capital|require\w*)\b/i },
  minimum_funding: { requires: /\b(minimum|at least|min\.?)\b/i },
  revenue: { requires: /\b(revenue|turnover|sales)\b/i, conflicts: /\b(profit|ebitda|margin)\b/i },
  net_profit: { requires: /\b(profit|pat|loss)\b/i },
  ebitda: { requires: /\bebitda\b/i },
  order_book: { requires: /\b(order|purchase order|po|backlog|contract)\w*\b/i },
  experience_years: { requires: /\b(year|yrs|experience)\w*\b/i },
  tenure_months: { requires: /\b(month|year|tenure|period)\w*\b/i },
  returns_defect_allowance_pct: { requires: /\b(return|defect|reject\w*|scrap)\w*\b/i },
};

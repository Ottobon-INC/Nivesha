import type { VentureDetail } from '../../../shared/types';
import { formatINR } from '../../../shared/formatters';
import { isCanonicalV2Venture } from '../../../shared/ventureDisplayHelpers';
import { isRedactedValue } from './adapters/sharedAdapterHelpers';

export type LegacyContainer =
  | 'financial_records'
  | 'custom_answers'
  | 'operating_track_record'
  | 'growth_plan'
  | 'arrangement_details'
  | 'venture_story';

export type LegacyFieldFormat =
  | 'INR'
  | 'INR_OR_TEXT'
  | 'TEXT'
  | 'MONTHS'
  | 'COUNT'
  | 'PERCENT_TEXT'
  | 'YES_NO';

export type LegacySectionNumber = 1 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 11 | 12 | 13 | 14;

export type LegacyRenderMode =
  | 'SNAPSHOT'
  | 'CHANNEL_CARD'
  | 'USE_OF_CAPITAL'
  | 'CREDIT_TIERS'
  | 'WATERFALL'
  | 'HERO_OVERVIEW'
  | 'LABEL_SUFFIX';

export interface LegacySourceRef {
  container: LegacyContainer;
  key: string;
}

export interface LegacyFieldMappingEntry {
  container: LegacyContainer;
  key: string;
  /** Ordered precedence chain (first present key wins, even if its value is null). */
  sources?: readonly LegacySourceRef[];
  section: LegacySectionNumber;
  label: string;
  format: LegacyFieldFormat;
  blockedByCanonical: readonly string[];
  suffixKey?: string;
  labelKey?: string;
  renderMode?: LegacyRenderMode;
}

export const RESTRICTED_REVIEWER_SUBKEYS: ReadonlySet<string> = new Set([
  'internal_notes',
  'reviewer_notes',
  'working_papers',
  'restricted_evidence',
  'private_notes',
  'internal_assessment',
]);

const S3_CANONICAL_BLOCKS = [
  'financial_records.periods',
  'operating_track_record.annual_financials',
  'operating_track_record.current_position.scheduled_debt_repayments',
] as const;

const S4_CANONICAL_BLOCKS = [
  'growth_plan.market_model',
  'growth_plan.growth_drivers',
  'growth_plan.scenarios_redacted',
] as const;

const S5_CANONICAL_BLOCKS = [
  'arrangement_details.capital_and_valuation.funding_mix',
  'arrangement_details.capital_and_valuation.capital_secured_inr',
  'arrangement_details.capital_and_valuation.cap_table',
  'arrangement_details.capital_and_valuation.cap_table_redacted',
] as const;

const S6_CANONICAL_BLOCKS = [
  'arrangement_details.capital_and_valuation.capital_allocation_items',
] as const;

const S7_CANONICAL_BLOCKS = [
  'arrangement_details.arrangement_specific',
  'arrangement_details.funding_components',
] as const;

const S8_CANONICAL_BLOCKS = [
  'arrangement_details.returns.payout_definitions.priority_order',
  'arrangement_details.returns.waterfall_recovery_order',
] as const;

const S9_CANONICAL_BLOCKS = [
  'growth_plan.market_model.revenue_breakdown',
  'arrangement_details.planned_revenue_channels',
] as const;

const S11_CANONICAL_BLOCKS = [
  'continuity_plan.founder_governance.execution_history',
  'continuity_plan.founder_governance.management_team',
  'continuity_plan.founder_governance.founder_ownership_redacted',
] as const;

const S12_CANONICAL_BLOCKS = [
  'custom_answers.industry_metrics',
  'venture_story.governance_risk_exit.pending_regulatory_approvals',
] as const;

const S13_CANONICAL_BLOCKS = [
  'venture_story.governance_risk_exit',
] as const;

const S14_CANONICAL_BLOCKS = [
  'venture_story.governance_risk_exit.risk_register',
  'venture_story.governance_risk_exit.legal_disputes.details_redacted',
] as const;

/**
 * Single explicit allowlist of legacy v1.0 fields permitted to render for non-v2 ventures.
 * Unknown keys in legacy containers (and all keys in `continuity_plan`) are ignored.
 */
export const LEGACY_FIELD_MAP: readonly LegacyFieldMappingEntry[] = [
  // ── financial_records / custom_answers / operating_track_record -> Section 3 (Performance) ──
  {
    container: 'financial_records',
    key: 'annual_turnover',
    sources: [
      { container: 'financial_records', key: 'annual_turnover' },
      { container: 'operating_track_record', key: 'annual_turnover' },
    ],
    section: 3,
    label: 'Annual Turnover (Legacy)',
    format: 'INR_OR_TEXT',
    blockedByCanonical: S3_CANONICAL_BLOCKS,
  },
  {
    container: 'financial_records',
    key: 'historical_annual_revenue',
    sources: [
      { container: 'financial_records', key: 'historical_annual_revenue' },
      { container: 'operating_track_record', key: 'historical_annual_revenue' },
    ],
    section: 3,
    label: 'Historical Annual Revenue (Legacy)',
    format: 'INR_OR_TEXT',
    blockedByCanonical: S3_CANONICAL_BLOCKS,
  },
  {
    container: 'operating_track_record',
    key: 'declared_monthly_revenue',
    sources: [
      { container: 'operating_track_record', key: 'declared_monthly_revenue' },
      { container: 'custom_answers', key: 'declared_monthly_revenue' },
    ],
    section: 3,
    label: 'Declared Monthly Revenue (Legacy)',
    format: 'INR_OR_TEXT',
    suffixKey: 'declared_monthly_revenue_label',
    blockedByCanonical: S3_CANONICAL_BLOCKS,
  },
  {
    container: 'financial_records',
    key: 'profitability_status',
    sources: [
      { container: 'financial_records', key: 'profitability_status' },
      { container: 'operating_track_record', key: 'profitability_status' },
    ],
    section: 3,
    label: 'Profitability Status',
    format: 'TEXT',
    blockedByCanonical: S3_CANONICAL_BLOCKS,
  },
  {
    container: 'financial_records',
    key: 'current_assets',
    sources: [
      { container: 'financial_records', key: 'current_assets' },
      { container: 'operating_track_record', key: 'current_assets' },
    ],
    section: 3,
    label: 'Current Assets (Legacy)',
    format: 'INR_OR_TEXT',
    blockedByCanonical: S3_CANONICAL_BLOCKS,
  },
  {
    container: 'financial_records',
    key: 'current_liabilities',
    sources: [
      { container: 'financial_records', key: 'current_liabilities' },
      { container: 'operating_track_record', key: 'current_liabilities' },
    ],
    section: 3,
    label: 'Current Liabilities (Legacy)',
    format: 'INR_OR_TEXT',
    blockedByCanonical: S3_CANONICAL_BLOCKS,
  },
  {
    container: 'financial_records',
    key: 'total_debt',
    sources: [
      { container: 'financial_records', key: 'total_debt' },
      { container: 'financial_records', key: 'existing_loans_amount' },
      { container: 'operating_track_record', key: 'total_debt' },
      { container: 'operating_track_record', key: 'existing_loans_amount' },
    ],
    section: 3,
    label: 'Total Debt / Existing Loans (Legacy)',
    format: 'INR_OR_TEXT',
    blockedByCanonical: S3_CANONICAL_BLOCKS,
  },
  {
    container: 'financial_records',
    key: 'existing_loans',
    sources: [
      { container: 'financial_records', key: 'existing_loans' },
      { container: 'operating_track_record', key: 'existing_loans' },
    ],
    section: 3,
    label: 'Existing Loans Reported',
    format: 'YES_NO',
    blockedByCanonical: S3_CANONICAL_BLOCKS,
  },
  { container: 'operating_track_record', key: 'existing_bank_debt', section: 3, label: 'Existing Bank Debt (Legacy)', format: 'INR_OR_TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'annual_revenue_fy24', section: 3, label: 'Annual Revenue FY24 (Legacy)', format: 'INR_OR_TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'historical_monthly_revenue', section: 3, label: 'Historical Monthly Revenue (Legacy)', format: 'INR_OR_TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'ebitda_margin', section: 3, label: 'EBITDA Margin (Legacy)', format: 'TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'monthly_gmv', section: 3, label: 'Monthly GMV (Legacy)', format: 'INR_OR_TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'phase_1_sales', section: 3, label: 'Phase 1 Sales (Legacy)', format: 'INR_OR_TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'primary_clients', section: 3, label: 'Primary Clients (Legacy)', format: 'TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'active_orders', section: 3, label: 'Active Orders (Legacy)', format: 'TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'repeat_order_rate', section: 3, label: 'Repeat Order Rate (Legacy)', format: 'TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'active_merchant_tieups', section: 3, label: 'Active Merchant Tieups (Legacy)', format: 'TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'average_monthly_footfall', section: 3, label: 'Average Monthly Footfall (Legacy)', format: 'TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'operational_beds', section: 3, label: 'Operational Beds (Legacy)', format: 'TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'average_occupancy', section: 3, label: 'Average Occupancy (Legacy)', format: 'TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'factory_capacity', section: 3, label: 'Factory Capacity (Legacy)', format: 'TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'current_utilization', section: 3, label: 'Current Utilization (Legacy)', format: 'TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'declared_monthly_revenue_label', section: 3, label: 'Declared Monthly Revenue Label', format: 'TEXT', renderMode: 'LABEL_SUFFIX', blockedByCanonical: S3_CANONICAL_BLOCKS },

  // ── operating_track_record -> Section 4, 9, 11, 12 ──
  { container: 'operating_track_record', key: 'declared_box_office_multipliers', section: 4, label: 'Historical Peer Multipliers (Legacy)', format: 'TEXT', labelKey: 'declared_box_office_label', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'declared_box_office_label', section: 4, label: 'Declared Box Office Label', format: 'TEXT', renderMode: 'LABEL_SUFFIX', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'distribution_loi', section: 9, label: 'Regional Distribution LOI', format: 'TEXT', renderMode: 'CHANNEL_CARD', blockedByCanonical: S9_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'past_projects', section: 11, label: 'Past Projects (Legacy)', format: 'TEXT', blockedByCanonical: S11_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'past_developments', section: 11, label: 'Past Developments (Legacy)', format: 'TEXT', blockedByCanonical: S11_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'empanelment', section: 12, label: 'Institutional Empanelment (Legacy)', format: 'TEXT', blockedByCanonical: S12_CANONICAL_BLOCKS },
  { container: 'operating_track_record', key: 'land_ownership', section: 12, label: 'Land Ownership & Title (Legacy)', format: 'TEXT', blockedByCanonical: S12_CANONICAL_BLOCKS },

  // ── growth_plan -> Section 4, 9, 13 ──
  { container: 'growth_plan', key: 'confirmed_purchase_orders', section: 4, label: 'Confirmed Purchase Orders (Legacy)', format: 'INR_OR_TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'cath_lab_addition', section: 4, label: 'Cath Lab Addition (Legacy)', format: 'TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'target_occupancy', section: 4, label: 'Target Occupancy (Legacy)', format: 'TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'geographic_expansion', section: 4, label: 'Geographic Expansion (Legacy)', format: 'TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'projected_daily_orders', section: 4, label: 'Projected Daily Orders (Legacy)', format: 'TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'expansion_target', section: 4, label: 'Expansion Target (Legacy)', format: 'TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'phase_2_sales_potential', section: 4, label: 'Phase 2 Sales Potential (Legacy)', format: 'TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'projected_net_margin', section: 4, label: 'Projected Net Margin (Legacy)', format: 'INR_OR_TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'd2c_expansion_target', section: 4, label: 'D2C Expansion Target (Legacy)', format: 'TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'projected_revenue_fy26', section: 4, label: 'Projected Revenue FY26 (Legacy)', format: 'INR_OR_TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'theatrical_release_window', section: 4, label: 'Target Release Window (Legacy)', format: 'TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'projected_monthly_revenue', section: 4, label: 'Projected Monthly Revenue (Legacy)', format: 'INR', suffixKey: 'projections_label', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'projections_label', section: 4, label: 'Projections Label', format: 'TEXT', renderMode: 'LABEL_SUFFIX', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'satellite_ott_strategy', section: 9, label: 'OTT & Satellite Rights', format: 'TEXT', renderMode: 'CHANNEL_CARD', blockedByCanonical: S9_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'music_rights_valuation', section: 9, label: 'Audio & Music Rights', format: 'TEXT', renderMode: 'CHANNEL_CARD', blockedByCanonical: S9_CANONICAL_BLOCKS },
  { container: 'growth_plan', key: 'repayment_source', section: 13, label: 'Declared Repayment Source (Legacy)', format: 'TEXT', blockedByCanonical: S13_CANONICAL_BLOCKS },

  // ── arrangement_details -> Section 7 (Arrangement & My Money Snapshot) ──
  { container: 'arrangement_details', key: 'structure_name', section: 7, label: 'Structure Name (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'total_budget', section: 7, label: 'Total Project Budget (Legacy)', format: 'INR', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'capital_sought', section: 7, label: 'External Capital Sought (Legacy)', format: 'INR', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'unit_price', section: 7, label: 'Unit Price (Legacy)', format: 'INR', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'total_units', section: 7, label: 'Total Issued Units (Legacy)', format: 'COUNT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'total_transaction_size', section: 7, label: 'Total Transaction Size (Legacy)', format: 'INR', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'loan_amount', section: 7, label: 'Declared Loan Amount (Legacy)', format: 'INR', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'requested_capital', section: 7, label: 'Requested Capital (Legacy)', format: 'INR', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'requested_amount', section: 7, label: 'Requested Amount (Legacy)', format: 'INR', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'funding_sought', section: 7, label: 'Funding Sought (Legacy)', format: 'INR', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'interest_rate', section: 7, label: 'Stated Interest Rate (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'offered_interest_rate', section: 7, label: 'Offered Interest Rate (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'calculation_basis', section: 7, label: 'Interest Calculation Basis (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'tenure_months', section: 7, label: 'Declared Tenure (Legacy)', format: 'MONTHS', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'total_interest_payable', section: 7, label: 'Declared Total Interest Payable (Legacy)', format: 'INR', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'collateral_valuation', section: 7, label: 'Collateral Valuation (Legacy)', format: 'INR', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'proposed_return', section: 7, label: 'Proposed Return (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'proposed_equity_offered', section: 7, label: 'Proposed Equity Offered (Legacy)', format: 'PERCENT_TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'equity_offered', section: 7, label: 'Equity Offered (Legacy)', format: 'PERCENT_TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'buyout_component', section: 7, label: 'Buyout Component (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'primary_capex_component', section: 7, label: 'Primary Capex Component (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'operational_valuation_basis', section: 7, label: 'Operational Valuation Basis (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'returns_buffer', section: 7, label: 'Returns / Refund Buffer (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'calculated_budget_contribution', section: 7, label: 'Budget Contribution Share (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'calculation_note', section: 7, label: 'Equity / IP Scope Note (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'credit_tiers', section: 7, label: 'Credit Tiers', format: 'TEXT', renderMode: 'CREDIT_TIERS', blockedByCanonical: ['arrangement_details.investor_benefits'] },

  // ── arrangement_details -> Section 8, 9, 12, 13 ──
  { container: 'arrangement_details', key: 'waterfall_recovery_order', section: 8, label: 'Waterfall Recovery Order (Legacy)', format: 'TEXT', renderMode: 'WATERFALL', blockedByCanonical: S8_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'unit_economics', section: 9, label: 'Unit Economics (Legacy)', format: 'TEXT', blockedByCanonical: S9_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'hub_model', section: 9, label: 'Hub & Fulfillment Model (Legacy)', format: 'TEXT', blockedByCanonical: S9_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'shg_engagement', section: 9, label: 'SHG & Delivery Partner Model (Legacy)', format: 'TEXT', blockedByCanonical: S9_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'celebrity_partnership_model', section: 9, label: 'Celebrity Partnership Model (Legacy)', format: 'TEXT', blockedByCanonical: S9_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'calculated_margin_impact', section: 9, label: 'Declared Margin Impact (Legacy)', format: 'TEXT', blockedByCanonical: S9_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'total_plots', section: 12, label: 'Project Inventory / Plots (Legacy)', format: 'TEXT', blockedByCanonical: S12_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'development_timeline', section: 12, label: 'Development Timeline (Legacy)', format: 'TEXT', blockedByCanonical: S12_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'collateral_offered', section: 13, label: 'Collateral Offered (Legacy)', format: 'TEXT', blockedByCanonical: S13_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'collateral_coverage_ratio', section: 13, label: 'Collateral Coverage Ratio (Legacy)', format: 'TEXT', blockedByCanonical: S13_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'equity_conversion_fallback', section: 13, label: 'Equity Conversion Fallback (Legacy)', format: 'TEXT', blockedByCanonical: S13_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'equity_fallback', section: 13, label: 'Equity Conversion Fallback (Legacy)', format: 'TEXT', blockedByCanonical: S13_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'repayment_source', section: 13, label: 'Repayment Source (Legacy)', format: 'TEXT', blockedByCanonical: S13_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'security_structure', section: 13, label: 'Security Structure (Legacy)', format: 'TEXT', blockedByCanonical: S13_CANONICAL_BLOCKS },
  { container: 'arrangement_details', key: 'governance_rights', section: 13, label: 'Governance Rights (Legacy)', format: 'TEXT', blockedByCanonical: S13_CANONICAL_BLOCKS },

  // ── venture_story -> Sections 1, 3, 4, 5, 6, 7, 11, 13, 14 ──
  { container: 'venture_story', key: 'venture_overview', section: 1, label: 'Venture Overview', format: 'TEXT', renderMode: 'HERO_OVERVIEW', blockedByCanonical: [] },
  { container: 'venture_story', key: 'current_position', section: 3, label: 'Current Position (Legacy)', format: 'TEXT', blockedByCanonical: S3_CANONICAL_BLOCKS },
  { container: 'venture_story', key: 'opportunity', section: 4, label: 'Market Opportunity (Legacy)', format: 'TEXT', blockedByCanonical: S4_CANONICAL_BLOCKS },
  { container: 'venture_story', key: 'capital_requirement', section: 5, label: 'Capital Requirement (Legacy)', format: 'TEXT', blockedByCanonical: S5_CANONICAL_BLOCKS },
  { container: 'venture_story', key: 'use_of_capital', section: 6, label: 'Use of Capital (Legacy)', format: 'TEXT', renderMode: 'USE_OF_CAPITAL', blockedByCanonical: S6_CANONICAL_BLOCKS },
  { container: 'venture_story', key: 'investment_proposal', section: 7, label: 'Investment Proposal Summary (Legacy)', format: 'TEXT', blockedByCanonical: S7_CANONICAL_BLOCKS },
  { container: 'venture_story', key: 'execution_capability', section: 11, label: 'Execution Capability (Legacy)', format: 'TEXT', blockedByCanonical: S11_CANONICAL_BLOCKS },
  { container: 'venture_story', key: 'investor_participation', section: 13, label: 'Investor Participation & Rights (Legacy)', format: 'TEXT', blockedByCanonical: S13_CANONICAL_BLOCKS },
  { container: 'venture_story', key: 'risks_and_dependencies', section: 14, label: 'Risks & Dependencies (Legacy)', format: 'TEXT', blockedByCanonical: S14_CANONICAL_BLOCKS },
  { container: 'venture_story', key: 'evidence_and_next_steps', section: 14, label: 'Evidence & Next Steps (Legacy)', format: 'TEXT', blockedByCanonical: S14_CANONICAL_BLOCKS },
];

function isBlockingCanonicalParentValue(val: unknown): boolean {
  if (val === null) return true;
  if (isRedactedValue(val)) return true;
  if (Array.isArray(val)) return val.length === 0;
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return true;
  }
  if (typeof val === 'object') {
    return Object.keys(val as Record<string, unknown>).length === 0;
  }
  return false;
}

/**
 * Checks whether a dotted canonical path is present on the venture.
 * - At the final segment, `'key' in parent` blocks (except `*_redacted`, which blocks only when true).
 * - At intermediate segments below the top-level container (`i >= 1`), any explicitly present
 *   null, redacted value, empty `{}`/`[]`, or scalar status string/number/boolean also blocks.
 */
export function hasCanonicalPathPresent(venture: VentureDetail, dottedPath: string): boolean {
  const parts = dottedPath.split('.');
  let cur: unknown = venture;
  for (let i = 0; i < parts.length; i += 1) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) {
      return false;
    }
    const obj = cur as Record<string, unknown>;
    const segment = parts[i];
    if (!(segment in obj)) {
      return false;
    }
    const val = obj[segment];
    if (i === parts.length - 1) {
      if (segment.endsWith('_redacted')) {
        return val === true;
      }
      return true;
    }
    if (i >= 1 && isBlockingCanonicalParentValue(val)) {
      return true;
    }
    cur = val;
  }
  return false;
}

export function isLegacyEntryBlocked(
  venture: VentureDetail,
  entry: LegacyFieldMappingEntry
): boolean {
  if (isCanonicalV2Venture(venture)) return true;
  if (RESTRICTED_REVIEWER_SUBKEYS.has(entry.key.toLowerCase())) return true;
  return entry.blockedByCanonical.some((path) => hasCanonicalPathPresent(venture, path));
}

export function isLegacySectionBlocked(
  venture: VentureDetail,
  canonicalPaths: readonly string[]
): boolean {
  if (isCanonicalV2Venture(venture)) return true;
  return canonicalPaths.some((path) => hasCanonicalPathPresent(venture, path));
}

/**
 * Resolves the first present `(container, key)` in an entry's precedence chain.
 * If the first present key holds `null` or an invalid/redacted value, precedence stops
 * (never falling through to lower-priority containers).
 */
export function resolveFirstPresentEntrySource(
  venture: VentureDetail,
  entry: LegacyFieldMappingEntry
): { record: Record<string, unknown>; key: string } | null {
  const candidates = entry.sources ?? [{ container: entry.container, key: entry.key }];
  for (const src of candidates) {
    const containerObj = venture[src.container];
    if (!containerObj || typeof containerObj !== 'object' || Array.isArray(containerObj)) {
      continue;
    }
    const record = containerObj as Record<string, unknown>;
    if (src.key in record) {
      return { record, key: src.key };
    }
  }
  return null;
}

/**
 * Strictly formats a scalar legacy value according to its explicit `format` in `LEGACY_FIELD_MAP`.
 * Dicts, lists, redacted envelopes, and non-finite numbers return null.
 */
export function formatLegacyMappedValue(
  format: LegacyFieldFormat,
  raw: unknown
): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'object') {
    if (isRedactedValue(raw)) return null;
    return null;
  }

  if (format === 'YES_NO') {
    return typeof raw === 'boolean' ? (raw ? 'Yes' : 'No') : null;
  }

  if (typeof raw === 'boolean') return null;

  if (format === 'INR' || format === 'INR_OR_TEXT') {
    if (typeof raw === 'number') {
      return Number.isFinite(raw) ? formatINR(raw) : null;
    }
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
    return null;
  }

  if (format === 'MONTHS') {
    if (typeof raw === 'number') {
      return Number.isFinite(raw) ? `${Math.trunc(raw)} months` : null;
    }
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
    return null;
  }

  if (format === 'COUNT') {
    if (typeof raw === 'number') {
      return Number.isFinite(raw) ? String(Math.trunc(raw)) : null;
    }
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
    return null;
  }

  // 'TEXT' | 'PERCENT_TEXT'
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim();
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(raw);
  }
  return null;
}

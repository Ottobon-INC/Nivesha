import type { VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import {
  getProvenanceBadge,
  isCanonicalV2Venture,
} from '../../../../shared/ventureDisplayHelpers';
import type {
  LegacyPerformanceSnapshot,
  LegacySnapshotBlock,
  MyMoneySimulationOutput,
  RevenueEcosystemData,
  UseOfFundsData,
} from '../universalTypes';
import { normalizeRevenueChannelStatus } from '../universalSelection';
import {
  extractInvestorBenefits,
  formatBoundsLabel,
  isRedactedValue,
  makeDisabledMyMoney,
  MY_MONEY_DISCLAIMER,
  resolveTicketBounds,
} from './sharedAdapterHelpers';

function formatLegacyAmount(val: unknown): string | null {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return formatINR(val);
  }
  if (typeof val === 'string' && val.trim()) {
    return val.trim();
  }
  return null;
}

function humanizeLegacyKey(key: string): string {
  return key
    .replace(/_inr$/i, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

const INR_KEY_HINT = /inr|amount|revenue|turnover|debt|assets|liabilities|sales|valuation|budget|gmv|capital|interest_payable|sought|transaction_size/i;

function formatLegacyFieldValue(key: string, val: unknown): string | null {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return INR_KEY_HINT.test(key) ? formatINR(val) : String(val);
  }
  if (typeof val === 'string' && val.trim()) {
    return val.trim();
  }
  return null;
}

/**
 * Legacy v1.0 scalar performance snapshot.
 * Strictly disabled for v2.0 ventures, intentionally cleared period arrays (`[]`),
 * or post-consent redacted performance states.
 */
export function extractLegacyPerformanceSnapshot(
  venture: VentureDetail
): LegacyPerformanceSnapshot | null {
  if (isCanonicalV2Venture(venture)) return null;
  if (Array.isArray(venture.financial_records?.periods)) return null;
  if (Array.isArray(venture.operating_track_record?.annual_financials)) return null;
  if (venture.operating_track_record?.current_position?.scheduled_debt_repayments?.redacted) {
    return null;
  }

  const fr = (venture.financial_records || {}) as Record<string, any>;
  const otr = (venture.operating_track_record || {}) as Record<string, any>;
  const ca = (venture.custom_answers || {}) as Record<string, any>;
  const items: Array<{ label: string; value: string }> = [];

  const pushIfPresent = (label: string, raw: unknown, suffix?: unknown) => {
    const formatted = formatLegacyAmount(raw);
    if (formatted !== null) {
      const note = typeof suffix === 'string' && suffix.trim() ? ` (${suffix.trim()})` : '';
      items.push({ label, value: `${formatted}${note}` });
    }
  };

  pushIfPresent('Annual Turnover (Legacy)', 'annual_turnover' in fr ? fr.annual_turnover : otr.annual_turnover);
  pushIfPresent(
    'Historical Annual Revenue (Legacy)',
    'historical_annual_revenue' in fr ? fr.historical_annual_revenue : otr.historical_annual_revenue
  );
  const declaredMonthly =
    'declared_monthly_revenue' in fr
      ? fr.declared_monthly_revenue
      : 'declared_monthly_revenue' in otr
        ? otr.declared_monthly_revenue
        : ca.declared_monthly_revenue;
  pushIfPresent('Declared Monthly Revenue (Legacy)', declaredMonthly, otr.declared_monthly_revenue_label);
  const prof = 'profitability_status' in fr ? fr.profitability_status : otr.profitability_status;
  if (typeof prof === 'string' && prof.trim()) {
    items.push({ label: 'Profitability Status', value: prof.trim() });
  }
  pushIfPresent('Current Assets (Legacy)', 'current_assets' in fr ? fr.current_assets : otr.current_assets);
  pushIfPresent(
    'Current Liabilities (Legacy)',
    'current_liabilities' in fr ? fr.current_liabilities : otr.current_liabilities
  );
  const debtLegacyRaw =
    'total_debt' in fr
      ? fr.total_debt
      : 'existing_loans_amount' in fr
        ? fr.existing_loans_amount
        : 'total_debt' in otr
          ? otr.total_debt
          : otr.existing_loans_amount;
  pushIfPresent('Total Debt / Existing Loans (Legacy)', debtLegacyRaw);
  const hasLoans = 'existing_loans' in fr ? fr.existing_loans : otr.existing_loans;
  if (typeof hasLoans === 'boolean') {
    items.push({ label: 'Existing Loans Reported', value: hasLoans ? 'Yes' : 'No' });
  }

  // Remaining operating_track_record scalar fields mapped to S3 (skip keys belonging to S4/S9/S11/S12 or already emitted).
  const handledOtrKeys = new Set([
    'schema_version',
    'annual_financials',
    'current_position',
    'product_lines',
    'top_customers_summary',
    'annual_turnover',
    'historical_annual_revenue',
    'declared_monthly_revenue',
    'declared_monthly_revenue_label',
    'profitability_status',
    'current_assets',
    'current_liabilities',
    'total_debt',
    'existing_loans_amount',
    'existing_loans',
    'declared_box_office_multipliers',
    'declared_box_office_label',
    'distribution_loi',
    'past_projects',
    'past_developments',
    'land_ownership',
    'empanelment',
  ]);
  for (const [k, rawVal] of Object.entries(otr)) {
    if (handledOtrKeys.has(k)) continue;
    const formatted = formatLegacyFieldValue(k, rawVal);
    if (formatted !== null) {
      items.push({ label: `${humanizeLegacyKey(k)} (Legacy)`, value: formatted });
    }
  }

  const curPosText = venture.venture_story?.current_position;
  if (typeof curPosText === 'string' && curPosText.trim()) {
    items.push({ label: 'Current Position (Legacy)', value: curPosText.trim() });
  }

  if (items.length === 0) return null;

  return {
    label: 'Founder-reported legacy snapshot',
    items,
  };
}

/**
 * Legacy v1.0 market & growth snapshot (non-v2 only, never feeds projections/calculations).
 */
export function extractLegacyMarketSnapshot(
  venture: VentureDetail
): LegacySnapshotBlock | null {
  if (isCanonicalV2Venture(venture)) return null;
  const gp = (venture.growth_plan || {}) as Record<string, any>;
  const mm = gp.market_model;
  const gd = gp.growth_drivers;
  if (gd?.scenarios?.redacted || gp.scenarios_redacted) return null;
  if (
    mm &&
    (Array.isArray(mm.comparables) ||
      Array.isArray(mm.major_competitors) ||
      Array.isArray(mm.competitive_advantages) ||
      mm.estimated_market_demand !== undefined)
  ) {
    return null;
  }
  if (gd && (gd.scenarios !== undefined || gd.key_growth_assumptions !== undefined)) {
    return null;
  }

  const otr = (venture.operating_track_record || {}) as Record<string, any>;
  const story = (venture.venture_story || {}) as Record<string, any>;
  const items: Array<{ label: string; value: string }> = [];

  if (typeof otr.declared_box_office_multipliers === 'string' && otr.declared_box_office_multipliers.trim()) {
    const lbl =
      typeof otr.declared_box_office_label === 'string' && otr.declared_box_office_label.trim()
        ? otr.declared_box_office_label.trim()
        : 'Historical Peer Multipliers (Legacy)';
    items.push({ label: lbl, value: otr.declared_box_office_multipliers.trim() });
  }
  if (typeof gp.theatrical_release_window === 'string' && gp.theatrical_release_window.trim()) {
    items.push({ label: 'Target Release Window (Legacy)', value: gp.theatrical_release_window.trim() });
  }
  const handledGpKeys = new Set([
    'schema_version',
    'market_model',
    'growth_drivers',
    'theatrical_release_window',
    'satellite_ott_strategy',
    'music_rights_valuation',
    'projections_label',
  ]);
  for (const [k, rawVal] of Object.entries(gp)) {
    if (handledGpKeys.has(k)) continue;
    const formatted = formatLegacyFieldValue(k, rawVal);
    if (formatted !== null) {
      const suffix =
        k === 'projected_monthly_revenue' && typeof gp.projections_label === 'string' && gp.projections_label.trim()
          ? ` (${gp.projections_label.trim()})`
          : '';
      items.push({ label: `${humanizeLegacyKey(k)} (Legacy)`, value: `${formatted}${suffix}` });
    }
  }
  if (typeof story.opportunity === 'string' && story.opportunity.trim()) {
    items.push({ label: 'Market Opportunity (Legacy)', value: story.opportunity.trim() });
  }

  const cp = (venture.continuity_plan || {}) as Record<string, any>;
  for (const [k, rawVal] of Object.entries(cp)) {
    if (k === 'schema_version' || k === 'founder_governance') continue;
    const formatted = formatLegacyFieldValue(k, rawVal);
    if (formatted !== null) {
      items.push({ label: `${humanizeLegacyKey(k)} (Legacy)`, value: formatted });
    }
  }

  if (items.length === 0) return null;
  return { label: 'Founder-reported legacy snapshot', items };
}

/**
 * Legacy v1.0 revenue channels & snapshot (non-v2 only, blocked if canonical revenue_breakdown/planned_revenue_channels defined).
 */
export function extractLegacyRevenueSnapshot(venture: VentureDetail): {
  channels: RevenueEcosystemData['plannedChannels'];
  snapshot: LegacySnapshotBlock | null;
} {
  if (isCanonicalV2Venture(venture)) return { channels: [], snapshot: null };
  const gp = (venture.growth_plan || {}) as Record<string, any>;
  const mm = gp.market_model;
  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  if (mm?.revenue_breakdown !== undefined || Array.isArray(arr.planned_revenue_channels)) {
    return { channels: [], snapshot: null };
  }

  const otr = (venture.operating_track_record || {}) as Record<string, any>;
  const channels: RevenueEcosystemData['plannedChannels'] = [];

  const founderProv = getProvenanceBadge('FOUNDER_REPORTED');

  // Every legacy field mapped into `channels` is omitted from `snapshot` so Section 9
  // never repeats the exact same text inside a "Founder-reported legacy snapshot" card.
  if (typeof gp.theatrical_release_window === 'string' && gp.theatrical_release_window.trim()) {
    const statusLabel = 'Planned Window';
    channels.push({
      id: 'theatrical',
      title: 'Theatrical Box Office',
      detail: `Planned window: ${gp.theatrical_release_window.trim()}`,
      statusLabel,
      status: normalizeRevenueChannelStatus(statusLabel),
      provenance: founderProv,
    });
  }
  if (typeof gp.satellite_ott_strategy === 'string' && gp.satellite_ott_strategy.trim()) {
    const statusLabel = 'Early Talks · Unconfirmed';
    channels.push({
      id: 'ott',
      title: 'OTT & Satellite Rights',
      detail: gp.satellite_ott_strategy.trim(),
      statusLabel,
      status: normalizeRevenueChannelStatus(statusLabel),
      provenance: founderProv,
    });
  }
  if (typeof gp.music_rights_valuation === 'string' && gp.music_rights_valuation.trim()) {
    const statusLabel = 'Projected Value';
    channels.push({
      id: 'music',
      title: 'Audio & Music Rights',
      detail: gp.music_rights_valuation.trim(),
      statusLabel,
      status: normalizeRevenueChannelStatus(statusLabel),
      provenance: founderProv,
    });
  }
  if (typeof otr.distribution_loi === 'string' && otr.distribution_loi.trim()) {
    const statusLabel = 'Non-Binding LOI';
    channels.push({
      id: 'distribution-loi',
      title: 'Regional Distribution LOI',
      detail: otr.distribution_loi.trim(),
      statusLabel,
      status: normalizeRevenueChannelStatus(statusLabel),
      provenance: founderProv,
    });
  }

  // Unit economics & business-model narrative keys in arrangement_details go to Section 9 legacy snapshot.
  const modelItems: Array<{ label: string; value: string }> = [];
  const businessModelKeys: Array<[string, string]> = [
    ['unit_economics', 'Unit Economics (Legacy)'],
    ['hub_model', 'Hub & Fulfillment Model (Legacy)'],
    ['shg_engagement', 'SHG & Delivery Partner Model (Legacy)'],
    ['celebrity_partnership_model', 'Celebrity Partnership Model (Legacy)'],
    ['calculated_margin_impact', 'Declared Margin Impact (Legacy)'],
  ];
  for (const [k, label] of businessModelKeys) {
    const formatted = formatLegacyFieldValue(k, arr[k]);
    if (formatted !== null) {
      modelItems.push({ label, value: formatted });
    }
  }

  return {
    channels,
    snapshot: modelItems.length > 0 ? { label: 'Founder-reported legacy snapshot', items: modelItems } : null,
  };
}

/**
 * Legacy v1.0 capital requirement narrative snapshot for Section 5 (non-v2 only).
 */
export function extractLegacyCapitalSnapshot(venture: VentureDetail): LegacySnapshotBlock | null {
  if (isCanonicalV2Venture(venture)) return null;
  const capVal = (venture.arrangement_details?.capital_and_valuation || {}) as Record<string, any>;
  if (
    capVal.cap_table_redacted ||
    'funding_mix' in capVal ||
    'capital_secured_inr' in capVal
  ) {
    return null;
  }

  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const story = (venture.venture_story || {}) as Record<string, any>;
  const items: Array<{ label: string; value: string }> = [];

  if (typeof story.capital_requirement === 'string' && story.capital_requirement.trim()) {
    items.push({ label: 'Capital Requirement (Legacy)', value: story.capital_requirement.trim() });
  }
  if (
    typeof arr.calculated_budget_contribution === 'string' &&
    arr.calculated_budget_contribution.trim()
  ) {
    items.push({
      label: 'Budget Contribution Share (Legacy)',
      value: arr.calculated_budget_contribution.trim(),
    });
  }
  if (typeof arr.calculation_note === 'string' && arr.calculation_note.trim()) {
    items.push({ label: 'Equity / IP Scope Note (Legacy)', value: arr.calculation_note.trim() });
  }

  const cp = (venture.continuity_plan || {}) as Record<string, any>;
  for (const [k, rawVal] of Object.entries(cp)) {
    if (k === 'schema_version' || k === 'founder_governance') continue;
    const formatted = formatLegacyFieldValue(k, rawVal);
    if (formatted !== null) {
      items.push({ label: `${humanizeLegacyKey(k)} (Legacy)`, value: formatted });
    }
  }

  if (items.length === 0) return null;
  return { label: 'Founder-reported legacy snapshot', items };
}

/**
 * Legacy v1.0 participation / arrangement terms snapshot for Section 7 (non-v2 only).
 * Avoids repeating fields already displayed in `existingSummaryLines`.
 */
export function extractLegacyArrangementSnapshot(
  venture: VentureDetail,
  existingSummaryLines: MyMoneySimulationOutput['summaryLines']
): LegacySnapshotBlock | null {
  if (isCanonicalV2Venture(venture)) return null;
  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  if (isRedactedValue(arr)) return null;

  const existingLabels = new Set(existingSummaryLines.map((l) => l.label.toLowerCase()));
  const existingValues = existingSummaryLines.map((l) => l.value.toLowerCase());
  const hasSummaryRate = existingLabels.has('stated annual rate');
  const hasSummaryTenure = existingLabels.has('tenure');
  const hasCoverageRatio = existingLabels.has('collateral coverage ratio');

  const items: Array<{ label: string; value: string }> = [];
  const arrKeys: Array<[string, string]> = [
    ['structure_name', 'Structure Name (Legacy)'],
    ['total_transaction_size', 'Total Transaction Size (Legacy)'],
    ['loan_amount', 'Declared Loan Amount (Legacy)'],
    ['requested_capital', 'Requested Capital (Legacy)'],
    ['requested_amount', 'Requested Amount (Legacy)'],
    ['funding_sought', 'Funding Sought (Legacy)'],
    ['interest_rate', 'Stated Interest Rate (Legacy)'],
    ['offered_interest_rate', 'Offered Interest Rate (Legacy)'],
    ['calculation_basis', 'Interest Calculation Basis (Legacy)'],
    ['tenure_months', 'Declared Tenure (Legacy)'],
    ['total_interest_payable', 'Declared Total Interest Payable (Legacy)'],
    ['proposed_return', 'Proposed Return (Legacy)'],
    ['proposed_equity_offered', 'Proposed Equity Offered (Legacy)'],
    ['equity_offered', 'Equity Offered (Legacy)'],
    ['buyout_component', 'Buyout Component (Legacy)'],
    ['primary_capex_component', 'Primary Capex Component (Legacy)'],
    ['operational_valuation_basis', 'Operational Valuation Basis (Legacy)'],
    ['returns_buffer', 'Returns / Refund Buffer (Legacy)'],
    ['collateral_offered', 'Collateral Offered (Legacy)'],
    ['collateral_valuation', 'Collateral Valuation (Legacy)'],
    ['collateral_coverage_ratio', 'Collateral Coverage Ratio (Legacy)'],
    ['security_structure', 'Security Structure (Legacy)'],
    ['repayment_source', 'Repayment Source (Legacy)'],
    ['equity_fallback', 'Equity Conversion Fallback (Legacy)'],
    ['equity_conversion_fallback', 'Equity Conversion Fallback (Legacy)'],
    ['governance_rights', 'Governance Rights (Legacy)'],
  ];

  for (const [k, label] of arrKeys) {
    if (k === 'offered_interest_rate' && hasSummaryRate) continue;
    if (k === 'tenure_months' && hasSummaryTenure) continue;
    if (k === 'collateral_coverage_ratio' && hasCoverageRatio) continue;
    if (isRedactedValue(arr[k])) continue;
    const formatted = formatLegacyFieldValue(k, arr[k]);
    if (formatted === null) continue;
    const displayVal = k === 'tenure_months' && typeof arr[k] === 'number' ? `${formatted} months` : formatted;
    if (existingValues.some((v) => v === displayVal.toLowerCase())) continue;
    items.push({ label, value: displayVal });
  }

  const story = (venture.venture_story || {}) as Record<string, any>;
  if (typeof story.investment_proposal === 'string' && story.investment_proposal.trim()) {
    const val = story.investment_proposal.trim();
    if (!existingValues.some((v) => v === val.toLowerCase())) {
      items.push({ label: 'Investment Proposal Summary (Legacy)', value: val });
    }
  }

  if (items.length === 0) return null;
  return { label: 'Founder-reported legacy snapshot', items };
}

/**
 * Legacy v1.0 execution & track-record snapshot (non-v2 only).
 */
export function extractLegacyTeamSnapshot(venture: VentureDetail): LegacySnapshotBlock | null {
  if (isCanonicalV2Venture(venture)) return null;
  const fg = (venture.continuity_plan?.founder_governance || {}) as Record<string, any>;
  if (
    Array.isArray(fg.execution_history?.items) ||
    fg.execution_history?.no_prior_history_na_reason ||
    fg.founder_ownership_redacted
  ) {
    return null;
  }

  const otr = (venture.operating_track_record || {}) as Record<string, any>;
  const story = (venture.venture_story || {}) as Record<string, any>;
  const items: Array<{ label: string; value: string }> = [];

  if (typeof otr.past_projects === 'string' && otr.past_projects.trim()) {
    items.push({ label: 'Past Projects (Legacy)', value: otr.past_projects.trim() });
  }
  if (typeof otr.past_developments === 'string' && otr.past_developments.trim()) {
    items.push({ label: 'Past Developments (Legacy)', value: otr.past_developments.trim() });
  }
  if (typeof story.execution_capability === 'string' && story.execution_capability.trim()) {
    items.push({ label: 'Execution Capability (Legacy)', value: story.execution_capability.trim() });
  }

  const cp = (venture.continuity_plan || {}) as Record<string, any>;
  for (const [k, rawVal] of Object.entries(cp)) {
    if (k === 'schema_version' || k === 'founder_governance') continue;
    const formatted = formatLegacyFieldValue(k, rawVal);
    if (formatted !== null) {
      items.push({ label: `${humanizeLegacyKey(k)} (Legacy)`, value: formatted });
    }
  }

  if (items.length === 0) return null;
  return { label: 'Founder-reported legacy snapshot', items };
}

/**
 * Legacy v1.0 readiness / operational asset snapshot for Section 12 (non-v2 only).
 */
export function extractLegacyReadinessSnapshot(venture: VentureDetail): LegacySnapshotBlock | null {
  if (isCanonicalV2Venture(venture)) return null;
  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const otr = (venture.operating_track_record || {}) as Record<string, any>;
  const items: Array<{ label: string; value: string }> = [];

  if (typeof arr.total_plots === 'string' && arr.total_plots.trim()) {
    items.push({ label: 'Project Inventory / Plots (Legacy)', value: arr.total_plots.trim() });
  }
  if (typeof arr.development_timeline === 'string' && arr.development_timeline.trim()) {
    items.push({ label: 'Development Timeline (Legacy)', value: arr.development_timeline.trim() });
  }
  if (typeof otr.land_ownership === 'string' && otr.land_ownership.trim()) {
    items.push({ label: 'Land Ownership & Title (Legacy)', value: otr.land_ownership.trim() });
  }
  if (typeof otr.empanelment === 'string' && otr.empanelment.trim()) {
    items.push({ label: 'Institutional Empanelment (Legacy)', value: otr.empanelment.trim() });
  }

  const cp = (venture.continuity_plan || {}) as Record<string, any>;
  for (const [k, rawVal] of Object.entries(cp)) {
    if (k === 'schema_version' || k === 'founder_governance') continue;
    const formatted = formatLegacyFieldValue(k, rawVal);
    if (formatted !== null) {
      items.push({ label: `${humanizeLegacyKey(k)} (Legacy)`, value: formatted });
    }
  }

  if (items.length === 0) return null;
  return { label: 'Founder-reported legacy snapshot', items };
}

/**
 * Legacy v1.0 investor participation / rights snapshot (non-v2 only).
 */
export function extractLegacyRightsSnapshot(venture: VentureDetail): LegacySnapshotBlock | null {
  if (isCanonicalV2Venture(venture)) return null;
  const story = (venture.venture_story || {}) as Record<string, any>;
  if (story.governance_risk_exit !== undefined) return null;

  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const items: Array<{ label: string; value: string }> = [];
  if (typeof story.investor_participation === 'string' && story.investor_participation.trim()) {
    items.push({
      label: 'Investor Participation & Rights (Legacy)',
      value: story.investor_participation.trim(),
    });
  }
  const rightsKeys: Array<[string, string]> = [
    ['governance_rights', 'Governance Rights (Legacy)'],
    ['collateral_offered', 'Collateral Offered (Legacy)'],
    ['collateral_valuation', 'Collateral Valuation (Legacy)'],
    ['collateral_coverage_ratio', 'Collateral Coverage Ratio (Legacy)'],
    ['security_structure', 'Security Structure (Legacy)'],
    ['repayment_source', 'Repayment Source (Legacy)'],
    ['equity_fallback', 'Equity Conversion Fallback (Legacy)'],
    ['equity_conversion_fallback', 'Equity Conversion Fallback (Legacy)'],
  ];
  for (const [k, label] of rightsKeys) {
    if (isRedactedValue(arr[k])) continue;
    const formatted = formatLegacyFieldValue(k, arr[k]);
    if (formatted !== null) {
      items.push({ label, value: formatted });
    }
  }

  const cp = (venture.continuity_plan || {}) as Record<string, any>;
  for (const [k, rawVal] of Object.entries(cp)) {
    if (k === 'schema_version' || k === 'founder_governance') continue;
    const formatted = formatLegacyFieldValue(k, rawVal);
    if (formatted !== null) {
      items.push({ label: `${humanizeLegacyKey(k)} (Legacy)`, value: formatted });
    }
  }

  if (items.length === 0) return null;
  return { label: 'Founder-reported legacy snapshot', items };
}

/**
 * Legacy v1.0 risks & evidence snapshot (non-v2 only).
 */
export function extractLegacyTrustSnapshot(venture: VentureDetail): LegacySnapshotBlock | null {
  if (isCanonicalV2Venture(venture)) return null;
  const story = (venture.venture_story || {}) as Record<string, any>;
  const gre = story.governance_risk_exit;
  if (Array.isArray(gre?.risk_register) || gre?.legal_disputes?.details_redacted) return null;

  const items: Array<{ label: string; value: string }> = [];
  if (typeof story.risks_and_dependencies === 'string' && story.risks_and_dependencies.trim()) {
    items.push({
      label: 'Risks & Dependencies (Legacy)',
      value: story.risks_and_dependencies.trim(),
    });
  }
  if (typeof story.evidence_and_next_steps === 'string' && story.evidence_and_next_steps.trim()) {
    items.push({
      label: 'Evidence & Next Steps (Legacy)',
      value: story.evidence_and_next_steps.trim(),
    });
  }

  const cp = (venture.continuity_plan || {}) as Record<string, any>;
  for (const [k, rawVal] of Object.entries(cp)) {
    if (k === 'schema_version' || k === 'founder_governance') continue;
    const formatted = formatLegacyFieldValue(k, rawVal);
    if (formatted !== null) {
      items.push({ label: `${humanizeLegacyKey(k)} (Legacy)`, value: formatted });
    }
  }

  if (items.length === 0) return null;
  return { label: 'Founder-reported legacy snapshot', items };
}

/**
 * Cleans legacy `use_of_capital` fragment labels without rewriting founder wording.
 */
export function cleanLegacyAllocationLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withoutConnector = trimmed
    .replace(/^(?:(?:as\s+well\s+as|and|plus)(?=\s|$)|&)\s*/i, '')
    .trim();
  const withoutTrailingPunct = withoutConnector.replace(/[,;.:]+\s*$/, '').trim();
  if (!withoutTrailingPunct) return '';
  return withoutTrailingPunct.charAt(0).toUpperCase() + withoutTrailingPunct.slice(1);
}

/**
 * Parses legacy `use_of_capital` strings like `"Item (₹40L), Item 2 (₹20Cr)"` ONLY when venture
 * is non-v2.0, `capital_allocation_items` was never set (undefined, not `[]`), and nothing is redacted.
 */
export function parseLegacyUseOfCapitalItems(
  venture: VentureDetail
): UseOfFundsData['allocationItems'] {
  if (isCanonicalV2Venture(venture)) return [];
  const capVal = venture.arrangement_details?.capital_and_valuation;
  if (Array.isArray(capVal?.capital_allocation_items)) {
    return [];
  }
  if (capVal?.partial_funding_redacted || capVal?.deployment_milestones_redacted) {
    return [];
  }

  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const story = (venture.venture_story || {}) as Record<string, any>;
  const rawUse =
    typeof arr.use_of_capital === 'string' && arr.use_of_capital.trim()
      ? arr.use_of_capital
      : typeof capVal?.use_of_proceeds_summary === 'string' && capVal.use_of_proceeds_summary.trim()
        ? capVal.use_of_proceeds_summary
        : typeof story.use_of_capital === 'string'
          ? story.use_of_capital
          : '';
  if (!rawUse.trim()) return [];

  const parsed: UseOfFundsData['allocationItems'] = [];
  const parenRegex = /([^,;()]+?)\s*\((₹[^)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRegex.exec(rawUse)) !== null) {
    const label = cleanLegacyAllocationLabel(match[1]);
    const amountText = match[2].trim();
    if (label && amountText) {
      parsed.push({
        item: label,
        category: 'LEGACY_REPORTED',
        amountINR: null,
        amountDisplay: amountText,
      });
    }
  }

  return parsed;
}

export function evaluateLegacyV1Arrangement(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const bounds = resolveTicketBounds(venture, requestedAmountINR);
  const declaredProv = getProvenanceBadge('FOUNDER_REPORTED');
  const legacyProv = getProvenanceBadge('FOUNDER_REPORTED');
  const arr = (venture.arrangement_details || {}) as Record<string, any>;

  const summaryLines: MyMoneySimulationOutput['summaryLines'] = [
    { label: 'Ticket Range', value: formatBoundsLabel(bounds), provenance: declaredProv },
  ];

  if (typeof arr.instrument === 'string' && arr.instrument.trim()) {
    summaryLines.push({
      label: 'Reported Arrangement Type',
      value: arr.instrument.trim(),
      provenance: legacyProv,
    });
  }
  if (typeof arr.expected_return_profile === 'string' && arr.expected_return_profile.trim()) {
    summaryLines.push({
      label: 'Founder-reported legacy snapshot',
      value: arr.expected_return_profile.trim(),
      provenance: legacyProv,
    });
  }
  if (typeof arr.tenure === 'string' && arr.tenure.trim()) {
    summaryLines.push({
      label: 'Reported Tenure / Horizon',
      value: arr.tenure.trim(),
      provenance: legacyProv,
    });
  }
  if (typeof arr.security_provided === 'string' && arr.security_provided.trim()) {
    summaryLines.push({
      label: 'Reported Security',
      value: arr.security_provided.trim(),
      provenance: legacyProv,
    });
  }

  const out = makeDisabledMyMoney(
    'LEGACY_V1',
    venture,
    bounds,
    'Legacy narrative terms only — structured schedule pending founder disclosure',
    { summaryLines }
  );
  return {
    ...out,
    provenance: legacyProv,
    disclaimer: `${MY_MONEY_DISCLAIMER} Legacy text is displayed as-is and never converted into simulated cashflows.`,
    investorBenefits: extractInvestorBenefits(venture),
  };
}

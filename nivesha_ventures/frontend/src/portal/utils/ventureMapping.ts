import { plainNote } from '../../shared/formatters';
import type { FounderProfile, User, VentureDetail } from '../types/nivesha';
import { formatINR, formatMoneyField, humanizeArrangement } from './formatters';

export type VentureCategory =
  | 'Film Production'
  | 'Manufacturing'
  | 'Real Estate'
  | 'Technology Startups'
  | 'General Enterprise';

export function detectVentureCategory(venture: VentureDetail): VentureCategory {
  const sector = `${venture.sector || ''} ${venture.custom_answers?.business_type || ''}`.toLowerCase();
  if (/film|cinema|entertainment|motion picture|media/.test(sector)) return 'Film Production';
  if (/manufactur|footwear|engineering|industrial|cnc|plant/.test(sector)) return 'Manufacturing';
  if (/real estate|land|plotted|property|housing|township|infrastructure/.test(sector)) return 'Real Estate';
  if (/tech|saas|software|ai|startup|digital|platform|quick delivery|logistics/.test(sector)) {
    return 'Technology Startups';
  }
  return 'General Enterprise';
}

export interface KeyValueRow {
  label: string;
  value: string;
  classification?: 'Founder-declared' | 'Evidence-supported' | 'Verified' | 'Projection' | 'Pending';
}

export function extractCapitalAlreadyInvested(venture: VentureDetail): string {
  const govInvested = formatMoneyField(venture.continuity_plan?.founder_governance?.personal_capital_invested_inr);
  if (govInvested !== 'Not yet provided') return govInvested;

  const arr = venture.arrangement_details || {};
  const totalBudget = Number(arr.total_budget);
  if (Number.isFinite(totalBudget) && totalBudget > venture.capital_target) {
    return `${formatINR(totalBudget - venture.capital_target)} (promoter & deferred commitments vs ${formatINR(totalBudget)} budget)`;
  }

  const secured = formatMoneyField(arr.capital_and_valuation?.capital_secured_inr);
  if (secured !== 'Not yet provided') return secured;

  const customInvested = venture.custom_answers?.capital_already_invested ?? venture.custom_answers?.promoter_capital_invested;
  if (typeof customInvested === 'number' && Number.isFinite(customInvested)) {
    return formatINR(customInvested);
  }
  if (typeof customInvested === 'string' && customInvested.trim()) {
    return customInvested.trim();
  }
  return 'Not yet provided';
}

function safeTextValue(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') {
    const clean = raw.trim();
    return clean ? clean : null;
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? String(raw) : null;
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    if ('status' in obj || 'value' in obj || 'confidentiality' in obj) {
      return formatMoneyField(obj as any);
    }
    return null;
  }
  return null;
}

export function extractTargetCustomers(venture: VentureDetail): string {
  const ops = venture.operating_track_record || {};
  const marketModel = venture.growth_plan?.market_model || {};
  const candidates = [
    ops.top_customers_summary?.description,
    marketModel.customer_concentration?.summary,
    ops.primary_clients,
    ops.empanelment,
    ops.active_merchant_tieups,
  ];
  for (const c of candidates) {
    const resolved = safeTextValue(c);
    if (resolved) return resolved;
  }
  return 'Pending clarification';
}

export function extractHistoricalPerformanceRows(venture: VentureDetail): KeyValueRow[] {
  const ops = venture.operating_track_record || {};
  const currentPos = ops.current_position || {};
  const rows: KeyValueRow[] = [];

  if (typeof ops.declared_monthly_revenue === 'number' && Number.isFinite(ops.declared_monthly_revenue)) {
    rows.push({ label: 'Declared Monthly Revenue', value: formatINR(ops.declared_monthly_revenue) });
  } else {
    const histMonthly = safeTextValue(ops.historical_monthly_revenue);
    if (histMonthly) {
      rows.push({ label: 'Historical Monthly Revenue', value: histMonthly });
    }
  }

  const annualRev = safeTextValue(ops.annual_turnover || ops.annual_revenue_fy24 || ops.historical_annual_revenue);
  if (annualRev) {
    rows.push({ label: 'Annual Revenue', value: annualRev });
  }

  const gmv = safeTextValue(ops.monthly_gmv);
  if (gmv) {
    rows.push({ label: 'Monthly GMV', value: gmv });
  }
  const margin = safeTextValue(ops.ebitda_margin);
  if (margin) {
    rows.push({ label: 'Operating / EBITDA Margin', value: margin });
  }
  const bankDebt = safeTextValue(ops.existing_bank_debt);
  if (bankDebt) {
    rows.push({ label: 'Existing Debt', value: bankDebt });
  } else if (currentPos.total_debt_inr) {
    rows.push({ label: 'Existing Debt', value: formatMoneyField(currentPos.total_debt_inr) });
  } else if (currentPos.total_liabilities_inr) {
    rows.push({ label: 'Total Liabilities', value: formatMoneyField(currentPos.total_liabilities_inr) });
  }

  const confirmedPOs = safeTextValue(ops.confirmed_purchase_orders || venture.growth_plan?.confirmed_purchase_orders);
  if (confirmedPOs) {
    rows.push({
      label: 'Confirmed Purchase Orders',
      value: confirmedPOs,
      classification: 'Evidence-supported',
    });
  }

  return rows;
}

export function extractIndustrySpecificRows(venture: VentureDetail): KeyValueRow[] {
  const category = detectVentureCategory(venture);
  const arr = venture.arrangement_details || {};
  const ops = venture.operating_track_record || {};
  const rows: KeyValueRow[] = [];

  if (category === 'Film Production') {
    if (arr.total_budget) rows.push({ label: 'Total Production Budget', value: formatINR(Number(arr.total_budget)), classification: 'Evidence-supported' });
    if (arr.unit_price && arr.total_units) {
      rows.push({
        label: 'Participation Structure',
        value: `${arr.total_units} fractional units @ ${formatINR(Number(arr.unit_price))} per unit`,
        classification: 'Founder-declared',
      });
    }
    if (ops.past_projects) rows.push({ label: 'Prior Film Credits', value: String(ops.past_projects), classification: 'Founder-declared' });
    if (ops.distribution_loi) rows.push({ label: 'Distribution Interest', value: String(ops.distribution_loi), classification: 'Founder-declared' });
    if (ops.declared_box_office_multipliers) {
      const benchLabel = ops.declared_box_office_label
        ? String(ops.declared_box_office_label)
        : 'Historical Industry Benchmark (Not Guaranteed Return)';
      rows.push({
        label: `Peer Box Office Benchmark`,
        value: `${String(ops.declared_box_office_multipliers)} (${benchLabel})`,
        classification: 'Founder-declared',
      });
    }
  } else if (category === 'Manufacturing') {
    if (ops.factory_capacity) rows.push({ label: 'Plant Capacity', value: String(ops.factory_capacity), classification: 'Evidence-supported' });
    if (ops.current_utilization) rows.push({ label: 'Current Utilization', value: String(ops.current_utilization), classification: 'Founder-declared' });
    if (ops.machine_assets || ops.manufacturing_assets) {
      rows.push({ label: 'Machinery & Plant Assets', value: String(ops.machine_assets || ops.manufacturing_assets), classification: 'Evidence-supported' });
    }
  } else if (category === 'Real Estate') {
    if (arr.total_plots) rows.push({ label: 'Project Inventory', value: String(arr.total_plots), classification: 'Evidence-supported' });
    if (ops.land_ownership) rows.push({ label: 'Title & Ownership', value: String(ops.land_ownership), classification: 'Verified' });
    if (ops.phase_1_sales) rows.push({ label: 'Phase-1 Realization', value: String(ops.phase_1_sales), classification: 'Founder-declared' });
    if (ops.past_developments) rows.push({ label: 'Prior Developments', value: String(ops.past_developments), classification: 'Founder-declared' });
  } else if (category === 'Technology Startups') {
    if (ops.active_orders || ops.monthly_orders || ops.active_users) {
      rows.push({
        label: 'Operating Scale',
        value: String(ops.active_orders || ops.monthly_orders || ops.active_users),
        classification: 'Founder-declared',
      });
    }
    if (ops.repeat_order_rate) {
      rows.push({ label: 'Cohort Retention', value: String(ops.repeat_order_rate), classification: 'Founder-declared' });
    }
  } else {
    if (ops.operational_beds) rows.push({ label: 'Facility Capacity', value: String(ops.operational_beds), classification: 'Evidence-supported' });
    if (ops.average_occupancy) rows.push({ label: 'Occupancy Rate', value: String(ops.average_occupancy), classification: 'Founder-declared' });
    if (ops.average_monthly_footfall) rows.push({ label: 'Customer Footfall', value: String(ops.average_monthly_footfall), classification: 'Founder-declared' });
  }

  return rows;
}

export function extractArrangementTermsRows(venture: VentureDetail): KeyValueRow[] {
  const arr = venture.arrangement_details || {};
  const rows: KeyValueRow[] = [];

  if (arr.structure_name) {
    rows.push({ label: 'Structure Name', value: String(arr.structure_name) });
  }
  if (arr.calculated_budget_contribution) {
    rows.push({ label: 'Budget Contribution Share', value: String(arr.calculated_budget_contribution) });
  }
  const equityOffered = arr.proposed_equity_offered || arr.equity_offered;
  if (equityOffered) {
    rows.push({ label: 'Proposed Equity Terms', value: String(equityOffered) });
  }
  const interestRate = arr.interest_rate || arr.offered_interest_rate;
  if (interestRate) {
    rows.push({ label: 'Proposed Return / Rate', value: String(interestRate) });
  } else if (arr.proposed_return) {
    rows.push({ label: 'Target Return Profile', value: String(arr.proposed_return) });
  }
  if (arr.calculation_basis) {
    rows.push({ label: 'Interest Calculation Basis', value: String(arr.calculation_basis) });
  }
  if (arr.tenure_months != null) {
    rows.push({ label: 'Tenure', value: `${arr.tenure_months} months` });
  } else if (arr.development_timeline) {
    rows.push({ label: 'Horizon / Timeline', value: String(arr.development_timeline) });
  }
  if (typeof arr.total_interest_payable === 'number' && Number.isFinite(arr.total_interest_payable)) {
    rows.push({ label: 'Total Interest Payable', value: formatINR(arr.total_interest_payable) });
  }
  if (arr.payout_frequency || arr.returns?.payout_frequency) {
    rows.push({ label: 'Payout Cadence', value: String(arr.payout_frequency || arr.returns?.payout_frequency) });
  }
  const collateral = arr.collateral_offered || arr.security_structure;
  if (collateral) {
    const cov = arr.collateral_coverage_ratio ? ` (${arr.collateral_coverage_ratio})` : '';
    rows.push({ label: 'Collateral / Security', value: `${collateral}${cov}` });
  }
  if (typeof arr.collateral_valuation === 'number' && Number.isFinite(arr.collateral_valuation)) {
    rows.push({ label: 'Collateral Valuation', value: formatINR(arr.collateral_valuation) });
  }
  const repaymentSource = arr.repayment_source || venture.growth_plan?.repayment_source;
  if (repaymentSource) {
    rows.push({ label: 'Repayment Mechanism', value: String(repaymentSource) });
  }
  if (arr.waterfall_recovery_order) {
    rows.push({ label: 'Recovery Waterfall', value: String(arr.waterfall_recovery_order) });
  }
  if (Array.isArray(arr.credit_tiers) && arr.credit_tiers.length > 0) {
    const summary = arr.credit_tiers
      .map((t: { tier?: string; min_investment?: string }) =>
        t.tier && t.min_investment ? `${t.tier} (${t.min_investment})` : t.tier || '',
      )
      .filter(Boolean)
      .join('; ');
    if (summary) {
      rows.push({ label: 'Producer Credit Tiers', value: summary });
    }
  }
  if (arr.celebrity_partnership_model) {
    rows.push({ label: 'Celebrity Partnership Model', value: String(arr.celebrity_partnership_model) });
  }
  if (arr.returns_buffer) {
    rows.push({ label: 'Returns Allowance / Buffer', value: String(arr.returns_buffer) });
  }
  if (arr.buyout_component) {
    rows.push({ label: 'Secondary Buyout Allocation', value: String(arr.buyout_component) });
  }
  if (arr.primary_capex_component) {
    rows.push({ label: 'Primary Capex Allocation', value: String(arr.primary_capex_component) });
  }
  if (arr.operational_valuation_basis) {
    rows.push({ label: 'Valuation Basis', value: String(arr.operational_valuation_basis) });
  }
  if (arr.governance_rights) {
    rows.push({ label: 'Governance Terms', value: String(arr.governance_rights) });
  }
  if (arr.hub_model) {
    rows.push({ label: 'Micro-Hub Model', value: String(arr.hub_model) });
  }
  if (arr.shg_engagement) {
    rows.push({ label: 'Last-Mile SHG Model', value: String(arr.shg_engagement) });
  }
  if (arr.unit_economics) {
    rows.push({ label: 'Unit Economics', value: String(arr.unit_economics) });
  }
  if (arr.calculated_margin_impact) {
    rows.push({ label: 'Economics Note', value: String(arr.calculated_margin_impact) });
  }
  if (arr.calculation_note) {
    rows.push({ label: 'Participation & IP Note', value: String(arr.calculation_note) });
  }
  if (arr.equity_conversion_fallback || arr.equity_fallback) {
    rows.push({ label: 'Fallback Option', value: String(arr.equity_conversion_fallback || arr.equity_fallback) });
  }
  return rows;
}

const GROWTH_LABEL_ACRONYMS: Array<[RegExp, string]> = [
  [/\bOtt\b/g, 'OTT'],
  [/\bD2c\b/g, 'D2C'],
  [/\bFy(\d+)\b/g, 'FY$1'],
  [/\bB2b\b/g, 'B2B'],
];

function formatProjectionLabel(key: string): string {
  let base = humanizeArrangement(key);
  for (const [pattern, replacement] of GROWTH_LABEL_ACRONYMS) {
    base = base.replace(pattern, replacement);
  }
  if (/\b(projected|projection|target)\b/i.test(base)) {
    return base;
  }
  return `${base} (Projection)`;
}

export function extractGrowthProjectionRows(venture: VentureDetail): KeyValueRow[] {
  const gp = venture.growth_plan || {};
  const rows: KeyValueRow[] = [];

  for (const [key, val] of Object.entries(gp)) {
    if (
      key === 'schema_version' ||
      key === 'market_model' ||
      key === 'growth_drivers' ||
      key === 'confirmed_purchase_orders' ||
      key === 'repayment_source' ||
      key.endsWith('_label')
    ) {
      continue;
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      const formatted = /revenue|margin|inr|amount|budget|valuation|gmv|sales/i.test(key)
        ? formatINR(val)
        : String(val);
      rows.push({
        label: formatProjectionLabel(key),
        value: formatted,
        classification: 'Projection',
      });
    } else if (typeof val === 'string' && val.trim()) {
      rows.push({
        label: formatProjectionLabel(key),
        value: val.trim(),
        classification: 'Projection',
      });
    }
  }

  if (gp.growth_drivers?.key_growth_assumptions) {
    rows.push({
      label: 'Projection Assumptions',
      value: String(gp.growth_drivers.key_growth_assumptions),
      classification: 'Projection',
    });
  }
  return rows;
}

export function extractSupportingDocuments(venture: VentureDetail): Array<{
  name: string;
  docType: string;
  dateLabel: string;
  status: string;
  url?: string | null;
}> {
  const docs: Array<{
    name: string;
    docType: string;
    dateLabel: string;
    status: string;
    url?: string | null;
  }> = [];

  if (venture.pitch_deck_url) {
    docs.push({
      name: 'Founder Pitch Deck',
      docType: 'Presentation',
      dateLabel: 'Uploaded',
      status: 'Founder-declared',
      url: venture.pitch_deck_url,
    });
  }

  if (venture.video_url) {
    docs.push({
      name: 'Venture Walkthrough / Video',
      docType: 'Video Briefing',
      dateLabel: 'Uploaded',
      status: 'Founder-declared',
      url: venture.video_url,
    });
  }

  const claims = venture.custom_answers?.founder_evidence?.claims;
  if (Array.isArray(claims)) {
    for (const claim of claims) {
      docs.push({
        name: String(claim.label || claim.claim_key || 'Supporting Record'),
        docType: String(claim.source || 'Evidence Record'),
        dateLabel: String(claim.reporting_period || 'Period not specified'),
        status: claim.redacted ? 'Shared after approval' : String(claim.submission_status || 'SUBMITTED'),
        url: typeof claim.evidence_ref === 'string' && /^https?:\/\//i.test(claim.evidence_ref) ? claim.evidence_ref : null,
      });
    }
  }

  for (const [key, rawFinding] of Object.entries(venture.due_diligence_findings || {})) {
    const finding = rawFinding as { status?: string; finding?: string };
    docs.push({
      name: humanizeArrangement(key),
      docType: 'Diligence Record',
      dateLabel: 'Current review cycle',
      status: String(finding?.status || 'REVIEW_PENDING'),
      url: null,
    });
  }

  return docs;
}

export function resolveStoryText(venture: VentureDetail, key: string): string {
  const story = venture.venture_story || {};
  const direct = story[key];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const structured = story.structured_summaries?.[key];
  if (typeof structured === 'string' && structured.trim()) return structured.trim();
  const narrative = story.founder_narratives?.[key];
  if (typeof narrative === 'string' && narrative.trim()) return narrative.trim();
  return '';
}

export function extractFounderExpertise(profile: FounderProfile | null, user: User | null): string[] {
  if (profile?.core_expertise && profile.core_expertise.length > 0) {
    return profile.core_expertise;
  }
  if (user?.title) return [user.title];
  return [];
}

export function formatFounderExperience(
  profileExperience: string | number | null | undefined,
  governanceYears: number | null | undefined,
): string {
  if (profileExperience != null) {
    const clean = String(profileExperience).trim();
    if (clean !== '') {
      return /^\d+$/.test(clean) ? `${clean} years` : clean;
    }
  }
  if (governanceYears != null && Number.isFinite(governanceYears)) {
    return `${governanceYears} years`;
  }
  return 'Not yet provided';
}

export interface PendingClarificationItem {
  id: string;
  kind: 'question' | 'missing';
  text: string;
}

function normalizeQuestionKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[?.!,:;]+$/g, '');
}

export function extractCanonicalPendingClarifications(
  venture: VentureDetail,
): PendingClarificationItem[] {
  const seen = new Set<string>();
  const items: PendingClarificationItem[] = [];

  const responsesMap =
    venture.custom_answers?.clarification_responses &&
    typeof venture.custom_answers.clarification_responses === 'object'
      ? (venture.custom_answers.clarification_responses as Record<string, unknown>)
      : {};

  const pushUnique = (kind: 'question' | 'missing', raw: unknown) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const norm = normalizeQuestionKey(clean);
    if (!norm || seen.has(norm)) return;

    const answered = responsesMap[clean] ?? responsesMap[norm];
    if (typeof answered === 'string' && answered.trim()) return;

    seen.add(norm);
    items.push({ id: `${kind}-${norm}`, kind, text: clean });
  };

  for (const q of venture.diligence_brief?.questions_for_founder || []) {
    pushUnique('question', q);
  }
  for (const m of venture.missing_information || []) {
    pushUnique('missing', plainNote(m));
  }

  return items;
}

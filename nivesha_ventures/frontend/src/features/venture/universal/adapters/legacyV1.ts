import type { VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import {
  getProvenanceBadge,
  isCanonicalV2Venture,
} from '../../../../shared/ventureDisplayHelpers';
import type {
  LegacyPerformanceSnapshot,
  MyMoneySimulationOutput,
  UseOfFundsData,
} from '../universalTypes';
import {
  extractInvestorBenefits,
  formatBoundsLabel,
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

  const pushIfPresent = (label: string, raw: unknown) => {
    const formatted = formatLegacyAmount(raw);
    if (formatted !== null) {
      items.push({ label, value: formatted });
    }
  };

  pushIfPresent('Annual Turnover (Legacy)', fr.annual_turnover ?? otr.annual_turnover);
  pushIfPresent('Historical Annual Revenue (Legacy)', fr.historical_annual_revenue ?? otr.historical_annual_revenue);
  pushIfPresent('Declared Monthly Revenue (Legacy)', ca.declared_monthly_revenue);
  const prof = fr.profitability_status ?? otr.profitability_status;
  if (typeof prof === 'string' && prof.trim()) {
    items.push({ label: 'Profitability Status', value: prof.trim() });
  }
  pushIfPresent('Current Assets (Legacy)', fr.current_assets ?? otr.current_assets);
  pushIfPresent('Current Liabilities (Legacy)', fr.current_liabilities ?? otr.current_liabilities);
  pushIfPresent(
    'Total Debt / Existing Loans (Legacy)',
    fr.total_debt ?? fr.existing_loans_amount ?? otr.total_debt ?? otr.existing_loans_amount
  );
  const hasLoans = fr.existing_loans ?? otr.existing_loans;
  if (typeof hasLoans === 'boolean') {
    items.push({ label: 'Existing Loans Reported', value: hasLoans ? 'Yes' : 'No' });
  }

  if (items.length === 0) return null;

  return {
    label: 'Founder-reported legacy snapshot',
    items,
  };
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
    const label = match[1].replace(/^and\s+/i, '').trim();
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

  if (parsed.length === 0 && rawUse.trim()) {
    parsed.push({
      item: rawUse.trim(),
      category: 'LEGACY_REPORTED',
      amountINR: null,
      amountDisplay: 'Amount not itemized in legacy disclosure',
    });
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

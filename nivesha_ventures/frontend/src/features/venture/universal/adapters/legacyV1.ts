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
 * Only used when venture is NOT v2.0 AND structured `financial_records.periods` is absent/empty.
 */
export function extractLegacyPerformanceSnapshot(
  venture: VentureDetail
): LegacyPerformanceSnapshot | null {
  if (isCanonicalV2Venture(venture)) return null;
  const v2Periods = venture.financial_records?.periods;
  if (Array.isArray(v2Periods) && v2Periods.length > 0) return null;

  const fr = (venture.financial_records || {}) as Record<string, any>;
  const ca = (venture.custom_answers || {}) as Record<string, any>;
  const items: Array<{ label: string; value: string }> = [];

  const pushIfPresent = (label: string, raw: unknown) => {
    const formatted = formatLegacyAmount(raw);
    if (formatted !== null) {
      items.push({ label, value: formatted });
    }
  };

  pushIfPresent('Annual Turnover (Legacy)', fr.annual_turnover);
  pushIfPresent('Historical Annual Revenue (Legacy)', fr.historical_annual_revenue);
  pushIfPresent('Declared Monthly Revenue (Legacy)', ca.declared_monthly_revenue);
  if (typeof fr.profitability_status === 'string' && fr.profitability_status.trim()) {
    items.push({ label: 'Profitability Status', value: fr.profitability_status.trim() });
  }
  pushIfPresent('Current Assets (Legacy)', fr.current_assets);
  pushIfPresent('Current Liabilities (Legacy)', fr.current_liabilities);
  pushIfPresent('Total Debt / Existing Loans (Legacy)', fr.total_debt ?? fr.existing_loans_amount);
  if (typeof fr.existing_loans === 'boolean') {
    items.push({ label: 'Existing Loans Reported', value: fr.existing_loans ? 'Yes' : 'No' });
  }

  if (items.length === 0) return null;

  return {
    label: 'Founder-reported legacy snapshot',
    items,
  };
}

/**
 * Parses legacy `use_of_capital` strings like `"Item (₹40L), Item 2 (₹20Cr)"` ONLY when v2.0
 * `capital_allocation_items` is absent/empty and venture is not canonical v2.0.
 */
export function parseLegacyUseOfCapitalItems(
  venture: VentureDetail
): UseOfFundsData['allocationItems'] {
  if (isCanonicalV2Venture(venture)) return [];
  const capVal = venture.arrangement_details?.capital_and_valuation;
  if (Array.isArray(capVal?.capital_allocation_items) && capVal.capital_allocation_items.length > 0) {
    return [];
  }

  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const rawUse =
    typeof arr.use_of_capital === 'string'
      ? arr.use_of_capital
      : typeof capVal?.use_of_proceeds_summary === 'string'
        ? capVal.use_of_proceeds_summary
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

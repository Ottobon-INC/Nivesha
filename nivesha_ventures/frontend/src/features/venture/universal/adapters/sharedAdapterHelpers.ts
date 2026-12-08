import type { InvestorBenefitItem, VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import { getProvenanceBadge } from '../../../../shared/ventureDisplayHelpers';
import type { MyMoneySimulationOutput } from '../universalTypes';

export const MY_MONEY_DISCLAIMER =
  'Illustrative simulation from Founder-declared terms — not an offer, financial commitment, or guaranteed return.';

export interface ResolvedTicketBounds {
  valid: boolean;
  minINR: number | null;
  maxINR: number | null;
  capitalTargetINR: number | null;
  selectedINR: number | null;
}

export function resolveTicketBounds(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): ResolvedTicketBounds {
  const cap = Number.isFinite(venture.capital_target) && venture.capital_target > 0
    ? venture.capital_target
    : null;
  const minRaw = venture.ticket_min;
  const maxRaw = venture.ticket_max;

  const hasValidRange =
    cap !== null &&
    minRaw !== null &&
    minRaw !== undefined &&
    Number.isFinite(minRaw) &&
    minRaw > 0 &&
    maxRaw !== null &&
    maxRaw !== undefined &&
    Number.isFinite(maxRaw) &&
    maxRaw >= minRaw &&
    maxRaw <= cap;

  if (!hasValidRange || cap === null || minRaw == null || maxRaw == null) {
    return {
      valid: false,
      minINR: typeof minRaw === 'number' && Number.isFinite(minRaw) ? minRaw : null,
      maxINR: typeof maxRaw === 'number' && Number.isFinite(maxRaw) ? maxRaw : null,
      capitalTargetINR: cap,
      selectedINR: null,
    };
  }

  const effectiveMax = Math.min(maxRaw, cap);
  const clamped =
    requestedAmountINR !== null &&
    requestedAmountINR !== undefined &&
    Number.isFinite(requestedAmountINR)
      ? Math.min(Math.max(requestedAmountINR, minRaw), effectiveMax)
      : minRaw;

  return {
    valid: true,
    minINR: minRaw,
    maxINR: effectiveMax,
    capitalTargetINR: cap,
    selectedINR: clamped,
  };
}

export function extractInvestorBenefits(venture: VentureDetail): InvestorBenefitItem[] {
  const arr = venture.arrangement_details || {};
  if (Array.isArray(arr.investor_benefits)) {
    return arr.investor_benefits.filter(
      (b): b is InvestorBenefitItem =>
        Boolean(b && typeof b === 'object' && (b.tier_name || b.benefit_summary))
    );
  }
  if (Array.isArray(arr.credit_tiers)) {
    return arr.credit_tiers.map((ct: any, idx: number) => ({
      tier_name: String(ct?.tier || `Tier ${idx + 1}`),
      min_investment_inr:
        typeof ct?.min_investment_inr === 'number' ? ct.min_investment_inr : null,
      benefit_summary: String(ct?.perks || ct?.benefit_summary || 'Non-cash participation privilege'),
    }));
  }
  return [];
}

export function makeDisabledMyMoney(
  kind: MyMoneySimulationOutput['arrangementKind'],
  venture: VentureDetail,
  bounds: ResolvedTicketBounds,
  reason: string = 'Terms pending founder disclosure',
  opts?: {
    unitPriceINR?: number | null;
    totalUnits?: number | null;
    selectedUnits?: number | null;
    mismatchFlag?: string | null;
    summaryLines?: MyMoneySimulationOutput['summaryLines'];
  }
): MyMoneySimulationOutput {
  return {
    arrangementKind: kind,
    mode: 'DISABLED',
    calculationEnabled: false,
    disabledReason: reason,
    disclaimer: MY_MONEY_DISCLAIMER,
    provenance: getProvenanceBadge('MISSING'),
    bounds: {
      minINR: bounds.minINR,
      maxINR: bounds.maxINR,
      capitalTargetINR: bounds.capitalTargetINR,
      unitPriceINR: opts?.unitPriceINR ?? null,
      totalUnits: opts?.totalUnits ?? null,
      selectedINR: bounds.selectedINR,
      selectedUnits: opts?.selectedUnits ?? null,
    },
    summaryLines: opts?.summaryLines ?? [],
    mismatchFlag: opts?.mismatchFlag ?? null,
    investorBenefits: extractInvestorBenefits(venture),
  };
}

export function parseNumericRate(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === 'string') {
    const m = raw.match(/(\d+(?:\.\d+)?)\s*%?/);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
}

export function hasRedactedMoneyInArrangement(venture: VentureDetail): boolean {
  const capVal = venture.arrangement_details?.capital_and_valuation;
  const rets = venture.arrangement_details?.returns;
  return Boolean(
    capVal?.cap_table_redacted ||
      capVal?.partial_funding_redacted ||
      capVal?.deployment_milestones_redacted ||
      rets?.additional_capital_obligations?.redacted ||
      String(rets?.additional_capital_obligations?.amount_inr?.status || '') === 'REDACTED_PRE_CONSENT'
  );
}

export function formatBoundsLabel(bounds: ResolvedTicketBounds): string {
  if (!bounds.valid || bounds.minINR === null || bounds.maxINR === null) {
    return 'Ticket bounds pending disclosure';
  }
  return `${formatINR(bounds.minINR)} – ${formatINR(bounds.maxINR)}`;
}


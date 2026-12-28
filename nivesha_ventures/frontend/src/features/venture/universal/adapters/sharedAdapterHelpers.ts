import type { InvestorBenefitItem, VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import { getProvenanceBadge, isCanonicalV2Venture } from '../../../../shared/ventureDisplayHelpers';
import type { MyMoneySimulationOutput } from '../universalTypes';

export const MY_MONEY_DISCLAIMER =
  'Illustrative simulation from Founder-declared terms — not an offer, financial commitment, or guaranteed return.';

export type InputFieldResult =
  | { state: 'available'; value: number }
  | { state: 'restricted' }
  | { state: 'missing' };

export interface ResolvedTicketBounds {
  valid: boolean;
  hasRestricted: boolean;
  invalidSelection: boolean;
  minINR: number | null;
  maxINR: number | null;
  capitalTargetINR: number | null;
  selectedINR: number | null;
}

export function isRedactedValue(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  if (obj.redacted === true) return true;
  return String(obj.status || '').toUpperCase() === 'REDACTED_PRE_CONSENT';
}

/**
 * Inspect a scalar number or MoneyINRField envelope with strict finite / zero / redaction checks.
 */
export function inspectNumericInput(
  raw: unknown,
  opts?: { allowZero?: boolean; integerOnly?: boolean }
): InputFieldResult {
  if (raw === null || raw === undefined) {
    return { state: 'missing' };
  }
  if (typeof raw === 'object') {
    if (isRedactedValue(raw)) {
      return { state: 'restricted' };
    }
    const obj = raw as Record<string, unknown>;
    const st = String(obj.status || '').toUpperCase();
    if (st === 'NOT_AVAILABLE' || st === 'NOT_APPLICABLE' || st === 'PENDING_EVIDENCE') {
      return { state: 'missing' };
    }
    if ('value' in obj && (st === '' || st === 'PROVIDED')) {
      return inspectNumericInput(obj.value, opts);
    }
    return { state: 'missing' };
  }
  if (typeof raw === 'boolean') {
    return { state: 'missing' };
  }

  let num: number;
  if (typeof raw === 'number') {
    num = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
      return { state: 'missing' };
    }
    num = Number(trimmed);
  } else {
    return { state: 'missing' };
  }

  if (!Number.isFinite(num)) {
    return { state: 'missing' };
  }
  if (opts?.allowZero ? num < 0 : num <= 0) {
    return { state: 'missing' };
  }
  if (opts?.integerOnly && !Number.isInteger(num)) {
    return { state: 'missing' };
  }
  return { state: 'available', value: num };
}

export function resolveTicketBounds(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): ResolvedTicketBounds {
  const capRes = inspectNumericInput(venture.capital_target, { allowZero: false });
  const minRes = inspectNumericInput(venture.ticket_min, { allowZero: false });
  const maxRes = inspectNumericInput(venture.ticket_max, { allowZero: false });

  const hasRestricted =
    capRes.state === 'restricted' || minRes.state === 'restricted' || maxRes.state === 'restricted';

  const invalidSelection =
    requestedAmountINR !== undefined &&
    requestedAmountINR !== null &&
    (typeof requestedAmountINR !== 'number' || !Number.isFinite(requestedAmountINR) || requestedAmountINR <= 0);

  if (
    hasRestricted ||
    capRes.state !== 'available' ||
    minRes.state !== 'available' ||
    maxRes.state !== 'available' ||
    maxRes.value < minRes.value ||
    maxRes.value > capRes.value
  ) {
    return {
      valid: false,
      hasRestricted,
      invalidSelection,
      minINR: minRes.state === 'available' ? minRes.value : null,
      maxINR: maxRes.state === 'available' ? maxRes.value : null,
      capitalTargetINR: capRes.state === 'available' ? capRes.value : null,
      selectedINR: null,
    };
  }

  const effectiveMax = Math.min(maxRes.value, capRes.value);
  const clamped =
    !invalidSelection &&
    requestedAmountINR !== null &&
    requestedAmountINR !== undefined &&
    Number.isFinite(requestedAmountINR)
      ? Math.min(Math.max(requestedAmountINR, minRes.value), effectiveMax)
      : minRes.value;

  return {
    valid: !invalidSelection,
    hasRestricted: false,
    invalidSelection,
    minINR: minRes.value,
    maxINR: effectiveMax,
    capitalTargetINR: capRes.value,
    selectedINR: invalidSelection ? null : clamped,
  };
}

export function extractInvestorBenefits(venture: VentureDetail): InvestorBenefitItem[] {
  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  // Canonical v2 path takes strict precedence; empty array means intentionally cleared/none.
  if (Array.isArray(arr.investor_benefits)) {
    return arr.investor_benefits.filter(
      (b): b is InvestorBenefitItem =>
        Boolean(b && typeof b === 'object' && (b.tier_name || b.benefit_summary))
    );
  }
  if ('investor_benefits' in arr) {
    return [];
  }
  // Legacy credit_tiers[] fallback is allowed ONLY for non-v2 ventures where investor_benefits is absent.
  if (isCanonicalV2Venture(venture)) {
    return [];
  }
  if (Array.isArray(arr.credit_tiers)) {
    return arr.credit_tiers.map((ct: any, idx: number) => {
      const perks = String(ct?.perks || ct?.benefit_summary || 'Non-cash participation privilege');
      const minText =
        typeof ct?.min_investment === 'string' && ct.min_investment.trim()
          ? ` (${ct.min_investment.trim()})`
          : '';
      return {
        tier_name: `${String(ct?.tier || `Tier ${idx + 1}`)}${minText}`,
        min_investment_inr:
          typeof ct?.min_investment_inr === 'number' && Number.isFinite(ct.min_investment_inr)
            ? ct.min_investment_inr
            : null,
        benefit_summary: perks,
      };
    });
  }
  return [];
}

export function makeDisabledMyMoney(
  kind: MyMoneySimulationOutput['arrangementKind'],
  venture: VentureDetail,
  bounds: ResolvedTicketBounds,
  reason: string = 'Terms pending founder disclosure',
  opts?: {
    provenanceKind?: 'MISSING' | 'RESTRICTED';
    unitPriceINR?: number | null;
    totalUnits?: number | null;
    availableUnits?: number | null;
    selectedUnits?: number | null;
    mismatchFlag?: string | null;
    summaryLines?: MyMoneySimulationOutput['summaryLines'];
    tranches?: MyMoneySimulationOutput['tranches'];
    ipRightsText?: string | null;
  }
): MyMoneySimulationOutput {
  const provKind = opts?.provenanceKind ?? (bounds.hasRestricted ? 'RESTRICTED' : 'MISSING');
  return {
    arrangementKind: kind,
    mode: 'DISABLED',
    calculationEnabled: false,
    disabledReason: reason,
    disclaimer: MY_MONEY_DISCLAIMER,
    provenance: getProvenanceBadge(provKind),
    bounds: {
      minINR: bounds.minINR,
      maxINR: bounds.maxINR,
      capitalTargetINR: bounds.capitalTargetINR,
      unitPriceINR: opts?.unitPriceINR ?? null,
      totalUnits: opts?.totalUnits ?? null,
      availableUnits: opts?.availableUnits ?? null,
      selectedINR: null,
      selectedUnits: null,
    },
    summaryLines: opts?.summaryLines ?? [],
    tranches: opts?.tranches,
    ipRightsText: opts?.ipRightsText,
    mismatchFlag: opts?.mismatchFlag ?? null,
    investorBenefits: extractInvestorBenefits(venture),
  };
}

/**
 * Strictly parse an unambiguous annual interest rate percentage (>= 0).
 * Rejects negative values, non-finite inputs, monthly rates, ranges, and composite expressions.
 */
export function parseAnnualRateInput(raw: unknown): InputFieldResult {
  if (raw === null || raw === undefined) {
    return { state: 'missing' };
  }
  if (typeof raw === 'object') {
    if (isRedactedValue(raw)) {
      return { state: 'restricted' };
    }
    const obj = raw as Record<string, unknown>;
    const st = String(obj.status || '').toUpperCase();
    if ('value' in obj && (st === '' || st === 'PROVIDED')) {
      return parseAnnualRateInput(obj.value);
    }
    return { state: 'missing' };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0 || raw > 1000) {
      return { state: 'missing' };
    }
    return { state: 'available', value: raw };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { state: 'missing' };
    if (/\b(?:per\s+month|monthly|p\.?m\.?)\b|\/\s*mo(?:nth)?\b/i.test(trimmed)) {
      return { state: 'missing' };
    }
    const strictAnnual = /^\s*(\d+(?:\.\d+)?)\s*(?:%\s*(?:p\.?a\.?|per\s+annum|annual(?:ly|ized)?)?|p\.?a\.?|per\s+annum)\s*$/i;
    const match = trimmed.match(strictAnnual);
    if (!match) {
      return { state: 'missing' };
    }
    const num = Number(match[1]);
    if (!Number.isFinite(num) || num < 0 || num > 1000) {
      return { state: 'missing' };
    }
    return { state: 'available', value: num };
  }
  return { state: 'missing' };
}

export function parseNumericRate(raw: unknown): number | null {
  const res = parseAnnualRateInput(raw);
  return res.state === 'available' ? res.value : null;
}

export function formatBoundsLabel(bounds: ResolvedTicketBounds): string {
  if (!bounds.valid || bounds.minINR === null || bounds.maxINR === null) {
    return 'Ticket bounds pending disclosure';
  }
  return `${formatINR(bounds.minINR)} – ${formatINR(bounds.maxINR)}`;
}

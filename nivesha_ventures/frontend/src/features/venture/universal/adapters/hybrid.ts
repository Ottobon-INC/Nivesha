import type { FundingComponentItem, VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import { getProvenanceBadge } from '../../../../shared/ventureDisplayHelpers';
import type { HybridTrancheSummary, MyMoneySimulationOutput } from '../universalTypes';
import {
  extractInvestorBenefits,
  formatBoundsLabel,
  hasRedactedMoneyInArrangement,
  makeDisabledMyMoney,
  MY_MONEY_DISCLAIMER,
  resolveTicketBounds,
} from './sharedAdapterHelpers';

export function evaluateHybridParticipation(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const bounds = resolveTicketBounds(venture, requestedAmountINR);
  if (hasRedactedMoneyInArrangement(venture)) {
    return makeDisabledMyMoney('HYBRID', venture, bounds, 'Terms redacted pre-consent');
  }
  if (!bounds.valid || bounds.selectedINR === null || bounds.capitalTargetINR === null) {
    return makeDisabledMyMoney('HYBRID', venture, bounds, 'Terms pending founder disclosure');
  }

  const rawComponents = venture.arrangement_details?.funding_components;
  if (!Array.isArray(rawComponents) || rawComponents.length === 0) {
    return makeDisabledMyMoney('HYBRID', venture, bounds, 'Terms pending founder disclosure');
  }

  const validComponents = rawComponents.filter(
    (c): c is FundingComponentItem & { amount_inr: number } =>
      Boolean(
        c &&
          typeof c === 'object' &&
          typeof c.amount_inr === 'number' &&
          Number.isFinite(c.amount_inr) &&
          c.amount_inr > 0
      )
  );

  const componentSum = validComponents.reduce((acc, c) => acc + c.amount_inr, 0);
  if (validComponents.length === 0 || componentSum <= 0) {
    return makeDisabledMyMoney('HYBRID', venture, bounds, 'Terms pending founder disclosure');
  }

  const declaredProv = getProvenanceBadge('FOUNDER_REPORTED');
  const systemProv = getProvenanceBadge('CALCULATED');

  const tranches: HybridTrancheSummary[] = validComponents.map((comp, idx) => {
    const weight = comp.amount_inr / componentSum;
    const allocatedINR = bounds.selectedINR! * weight;
    const parts: string[] = [];
    const rateVal = comp.rate_pct ?? comp.interest_rate_pct;
    if (typeof rateVal === 'number' && Number.isFinite(rateVal)) {
      parts.push(`Coupon ${rateVal}% p.a.`);
    }
    if (typeof comp.tenure_months === 'number' && Number.isFinite(comp.tenure_months)) {
      parts.push(`${comp.tenure_months} mo`);
    }
    if (typeof comp.equity_stake_pct === 'number' && Number.isFinite(comp.equity_stake_pct)) {
      const proRataStake = (bounds.selectedINR! / bounds.capitalTargetINR!) * comp.equity_stake_pct;
      parts.push(`Pool equity ${comp.equity_stake_pct}% (indicative ${proRataStake.toFixed(3)}%)`);
    }
    if (typeof comp.revenue_share_pct === 'number' && Number.isFinite(comp.revenue_share_pct)) {
      parts.push(`Rev share pool ${comp.revenue_share_pct}%`);
    }
    const compSummary = comp.summary || comp.payout_terms;
    if (compSummary) {
      parts.push(String(compSummary));
    }

    return {
      name: String(comp.component_name || comp.name || `Tranche ${idx + 1}`),
      instrumentType: String(comp.instrument_type || 'HYBRID_COMPONENT'),
      weightPct: Number((weight * 100).toFixed(2)),
      allocatedINR,
      paymentPriority: typeof comp.payment_priority === 'number' ? comp.payment_priority : null,
      summary: parts.length > 0 ? parts.join(' · ') : 'Tranche terms declared separately (no blended return)',
    };
  });

  const mismatchFlag =
    Math.abs(componentSum - bounds.capitalTargetINR) > 1
      ? `Component sum (${formatINR(componentSum)}) differs from external capital target (${formatINR(bounds.capitalTargetINR)}).`
      : null;

  const summaryLines: MyMoneySimulationOutput['summaryLines'] = [
    { label: 'Ticket Range', value: formatBoundsLabel(bounds), provenance: declaredProv },
    { label: 'Total Tranches', value: `${tranches.length} separate instruments (unblended)`, provenance: declaredProv },
    { label: 'Selected Participation', value: formatINR(bounds.selectedINR), provenance: declaredProv },
    ...tranches.map((t) => ({
      label: `${t.name} (${t.weightPct ?? 0}%)`,
      value: `${t.allocatedINR !== null ? formatINR(t.allocatedINR) : 'N/A'} — ${t.summary}`,
      provenance: systemProv,
    })),
  ];

  return {
    arrangementKind: 'HYBRID',
    mode: 'INR_AMOUNT',
    calculationEnabled: true,
    disabledReason: null,
    disclaimer: MY_MONEY_DISCLAIMER,
    provenance: systemProv,
    bounds: {
      minINR: bounds.minINR,
      maxINR: bounds.maxINR,
      capitalTargetINR: bounds.capitalTargetINR,
      unitPriceINR: null,
      totalUnits: null,
      selectedINR: bounds.selectedINR,
      selectedUnits: null,
    },
    summaryLines,
    tranches,
    mismatchFlag,
    investorBenefits: extractInvestorBenefits(venture),
  };
}

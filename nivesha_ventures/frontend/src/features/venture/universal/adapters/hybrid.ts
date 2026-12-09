import type { FundingComponentItem, VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import { getProvenanceBadge } from '../../../../shared/ventureDisplayHelpers';
import type { HybridTrancheSummary, MyMoneySimulationOutput } from '../universalTypes';
import {
  formatBoundsLabel,
  inspectNumericInput,
  isRedactedValue,
  makeDisabledMyMoney,
  resolveTicketBounds,
} from './sharedAdapterHelpers';

export function evaluateHybridParticipation(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const bounds = resolveTicketBounds(venture, requestedAmountINR);
  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const hybridSpec = arr.arrangement_specific?.hybrid;
  const rawComponents = arr.funding_components;

  if (bounds.hasRestricted || isRedactedValue(hybridSpec) || isRedactedValue(rawComponents)) {
    return makeDisabledMyMoney('HYBRID', venture, bounds, 'Terms redacted pre-consent', {
      provenanceKind: 'RESTRICTED',
    });
  }

  if (!Array.isArray(rawComponents) || rawComponents.length === 0) {
    return makeDisabledMyMoney('HYBRID', venture, bounds, 'Terms pending founder disclosure');
  }

  // Validate EVERY component in funding_components[]; never silently discard invalid/missing rows.
  let anyRestricted = false;
  const validated: Array<{ item: FundingComponentItem; amountINR: number }> = [];

  for (const rawComp of rawComponents) {
    if (!rawComp || typeof rawComp !== 'object') {
      return makeDisabledMyMoney(
        'HYBRID',
        venture,
        bounds,
        'Terms pending founder disclosure — invalid or incomplete tranche'
      );
    }
    if (isRedactedValue(rawComp) || isRedactedValue(rawComp.amount_inr) || isRedactedValue(rawComp.rate_pct)) {
      anyRestricted = true;
      continue;
    }
    const amtRes = inspectNumericInput(rawComp.amount_inr, { allowZero: false });
    if (amtRes.state === 'restricted') {
      anyRestricted = true;
      continue;
    }
    if (amtRes.state !== 'available') {
      return makeDisabledMyMoney(
        'HYBRID',
        venture,
        bounds,
        'Terms pending founder disclosure — invalid or incomplete tranche'
      );
    }
    if (!rawComp.instrument_type || typeof rawComp.instrument_type !== 'string' || !rawComp.instrument_type.trim()) {
      return makeDisabledMyMoney(
        'HYBRID',
        venture,
        bounds,
        'Terms pending founder disclosure — invalid or incomplete tranche'
      );
    }
    validated.push({ item: rawComp, amountINR: amtRes.value });
  }

  if (anyRestricted) {
    return makeDisabledMyMoney('HYBRID', venture, bounds, 'Terms redacted pre-consent', {
      provenanceKind: 'RESTRICTED',
    });
  }

  if (!bounds.valid || bounds.selectedINR === null || bounds.capitalTargetINR === null) {
    return makeDisabledMyMoney('HYBRID', venture, bounds, 'Terms pending founder disclosure');
  }

  const componentSum = validated.reduce((acc, entry) => acc + entry.amountINR, 0);
  if (!Number.isFinite(componentSum) || componentSum <= 0) {
    return makeDisabledMyMoney('HYBRID', venture, bounds, 'Terms pending founder disclosure');
  }

  const declaredProv = getProvenanceBadge('FOUNDER_REPORTED');
  const systemProv = getProvenanceBadge('CALCULATED');

  const tranches: HybridTrancheSummary[] = validated.map(({ item: comp, amountINR }, idx) => {
    const weight = amountINR / componentSum;
    const parts: string[] = [`Round pool ${formatINR(amountINR)}`];
    const rateVal = comp.rate_pct ?? comp.interest_rate_pct;
    if (typeof rateVal === 'number' && Number.isFinite(rateVal) && rateVal >= 0) {
      parts.push(`Coupon ${rateVal}% p.a.`);
    }
    if (typeof comp.tenure_months === 'number' && Number.isFinite(comp.tenure_months) && comp.tenure_months > 0) {
      parts.push(`${comp.tenure_months} mo`);
    }
    if (typeof comp.equity_stake_pct === 'number' && Number.isFinite(comp.equity_stake_pct) && comp.equity_stake_pct > 0) {
      parts.push(`Round equity pool ${comp.equity_stake_pct}%`);
    }
    if (typeof comp.revenue_share_pct === 'number' && Number.isFinite(comp.revenue_share_pct) && comp.revenue_share_pct > 0) {
      parts.push(`Rev share pool ${comp.revenue_share_pct}%`);
    }
    const compSummary = comp.summary || comp.payout_terms;
    if (compSummary) {
      parts.push(String(compSummary));
    }

    return {
      name: String(comp.component_name || comp.name || `Tranche ${idx + 1}`),
      instrumentType: String(comp.instrument_type),
      weightPct: Number((weight * 100).toFixed(2)),
      // Individual per-investor tranche allocation requires an agreed canonical allocation rule.
      allocatedINR: null,
      paymentPriority:
        typeof comp.payment_priority === 'number' && Number.isFinite(comp.payment_priority)
          ? comp.payment_priority
          : null,
      summary: parts.join(' · '),
    };
  });

  if (Math.abs(componentSum - bounds.capitalTargetINR) > 1) {
    const mismatchNote = `Component sum (${formatINR(componentSum)}) differs from external capital target (${formatINR(bounds.capitalTargetINR)}).`;
    return makeDisabledMyMoney(
      'HYBRID',
      venture,
      bounds,
      'Hybrid tranche totals inconsistent with capital target',
      {
        mismatchFlag: mismatchNote,
        tranches,
      }
    );
  }

  const summaryLines: MyMoneySimulationOutput['summaryLines'] = [
    { label: 'Ticket Range', value: formatBoundsLabel(bounds), provenance: declaredProv },
    { label: 'Total Tranches', value: `${tranches.length} separate instruments (unblended)`, provenance: declaredProv },
    ...tranches.map((t) => ({
      label: `${t.name} (${t.weightPct ?? 0}%${t.paymentPriority !== null ? ` · Priority #${t.paymentPriority}` : ''})`,
      value: t.summary,
      provenance: declaredProv,
    })),
    {
      label: 'Individual Tranche Allocation',
      value: 'Terms require confirmation of investor tranche allocation rule',
      provenance: systemProv,
    },
  ];

  // Disable individual investor allocation calculation until canonical tranche_allocation_rule is agreed.
  return makeDisabledMyMoney(
    'HYBRID',
    venture,
    bounds,
    'Terms require confirmation of investor tranche allocation rule',
    {
      summaryLines,
      tranches,
    }
  );
}

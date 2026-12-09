import type { VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import { getProvenanceBadge } from '../../../../shared/ventureDisplayHelpers';
import type { MyMoneySimulationOutput } from '../universalTypes';
import {
  MY_MONEY_DISCLAIMER,
  extractInvestorBenefits,
  formatBoundsLabel,
  inspectNumericInput,
  isRedactedValue,
  makeDisabledMyMoney,
  resolveTicketBounds,
} from './sharedAdapterHelpers';

export function evaluateRevenueShareParticipation(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const bounds = resolveTicketBounds(venture, requestedAmountINR);
  const rsSpec = (venture.arrangement_details?.arrangement_specific?.revenue_share || {}) as Record<string, any>;

  if (
    bounds.hasRestricted ||
    isRedactedValue(rsSpec) ||
    isRedactedValue(rsSpec.gross_vs_net_basis) ||
    isRedactedValue(rsSpec.pool_allocation_basis)
  ) {
    return makeDisabledMyMoney('REVENUE_SHARE', venture, bounds, 'Terms redacted pre-consent', {
      provenanceKind: 'RESTRICTED',
    });
  }

  const poolRes = inspectNumericInput(rsSpec.revenue_share_pct, { allowZero: false });
  const capRes =
    rsSpec.payout_cap_multiple !== undefined && rsSpec.payout_cap_multiple !== null
      ? inspectNumericInput(rsSpec.payout_cap_multiple, { allowZero: false })
      : { state: 'missing' as const };

  if (poolRes.state === 'restricted' || capRes.state === 'restricted') {
    return makeDisabledMyMoney('REVENUE_SHARE', venture, bounds, 'Terms redacted pre-consent', {
      provenanceKind: 'RESTRICTED',
    });
  }

  if (
    !bounds.valid ||
    bounds.selectedINR === null ||
    bounds.capitalTargetINR === null ||
    poolRes.state !== 'available' ||
    poolRes.value > 100
  ) {
    return makeDisabledMyMoney('REVENUE_SHARE', venture, bounds, 'Terms pending founder disclosure');
  }

  const poolPct = poolRes.value;
  const declaredProv = getProvenanceBadge('FOUNDER_REPORTED');
  const systemProv = getProvenanceBadge('CALCULATED');
  const rawBasis =
    typeof rsSpec.gross_vs_net_basis === 'string' ? rsSpec.gross_vs_net_basis.trim() : '';
  const hasExplicitGrossNetBasis = /(?:^|[\s_-])(GROSS|NET)(?:$|[\s_-])/i.test(rawBasis);
  const basisLabel = rawBasis || 'Basis not specified';
  const capMult = capRes.state === 'available' ? capRes.value : null;

  const baseLines: MyMoneySimulationOutput['summaryLines'] = [
    { label: 'Ticket Range', value: formatBoundsLabel(bounds), provenance: declaredProv },
    { label: 'Total Investor Pool Share', value: `${poolPct.toFixed(2)}%`, provenance: declaredProv },
    { label: 'Calculation Basis', value: basisLabel, provenance: declaredProv },
    {
      label: 'Payout Cap Multiple',
      value: capMult !== null ? `${capMult.toFixed(2)}x` : 'Not specified',
      provenance: declaredProv,
    },
  ];

  if (!hasExplicitGrossNetBasis) {
    return makeDisabledMyMoney(
      'REVENUE_SHARE',
      venture,
      bounds,
      'Revenue basis (gross/net) not confirmed',
      { summaryLines: baseLines }
    );
  }

  if (rsSpec.pool_allocation_basis !== 'PRO_RATA_BY_COMMITMENT') {
    return makeDisabledMyMoney(
      'REVENUE_SHARE',
      venture,
      bounds,
      'Terms require confirmation for individual share',
      {
        summaryLines: [
          ...baseLines,
          {
            label: 'Individual Allocation Basis',
            value: 'Terms require confirmation for individual share',
            provenance: declaredProv,
          },
        ],
      }
    );
  }

  const investorPoolPct = (bounds.selectedINR / bounds.capitalTargetINR) * poolPct;
  const maxCappedINR = capMult !== null ? bounds.selectedINR * capMult : null;
  if (
    !Number.isFinite(investorPoolPct) ||
    investorPoolPct < 0 ||
    (maxCappedINR !== null && (!Number.isFinite(maxCappedINR) || maxCappedINR < 0))
  ) {
    return makeDisabledMyMoney(
      'REVENUE_SHARE',
      venture,
      bounds,
      'Computed revenue share figures exceed supported numeric bounds',
      { summaryLines: baseLines }
    );
  }

  const summaryLines: MyMoneySimulationOutput['summaryLines'] = [
    ...baseLines,
    { label: 'Pool Allocation Basis', value: 'Pro-rata by commitment', provenance: declaredProv },
    {
      label: 'Selected Participation',
      value: formatINR(bounds.selectedINR),
      provenance: declaredProv,
    },
    {
      label: 'Illustrative Investor Revenue Share',
      value: `${investorPoolPct.toFixed(4)}%`,
      provenance: systemProv,
    },
    {
      label: 'Illustrative Payout Cap',
      value: maxCappedINR !== null ? formatINR(maxCappedINR) : 'No cap specified',
      provenance: maxCappedINR !== null ? systemProv : declaredProv,
    },
  ];

  return {
    arrangementKind: 'REVENUE_SHARE',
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
    investorBenefits: extractInvestorBenefits(venture),
  };
}

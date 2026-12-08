import type { VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import { getProvenanceBadge } from '../../../../shared/ventureDisplayHelpers';
import type { MyMoneySimulationOutput } from '../universalTypes';
import {
  extractInvestorBenefits,
  formatBoundsLabel,
  hasRedactedMoneyInArrangement,
  makeDisabledMyMoney,
  MY_MONEY_DISCLAIMER,
  resolveTicketBounds,
} from './sharedAdapterHelpers';

export function evaluateRevenueShareParticipation(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const bounds = resolveTicketBounds(venture, requestedAmountINR);
  if (hasRedactedMoneyInArrangement(venture)) {
    return makeDisabledMyMoney('REVENUE_SHARE', venture, bounds, 'Terms redacted pre-consent');
  }
  if (!bounds.valid || bounds.selectedINR === null || bounds.capitalTargetINR === null) {
    return makeDisabledMyMoney('REVENUE_SHARE', venture, bounds, 'Terms pending founder disclosure');
  }

  const rsSpec = venture.arrangement_details?.arrangement_specific?.revenue_share;
  const poolPctRaw = rsSpec?.revenue_share_pct;
  const poolPct =
    typeof poolPctRaw === 'number' && Number.isFinite(poolPctRaw) && poolPctRaw > 0
      ? poolPctRaw
      : null;

  if (poolPct === null) {
    return makeDisabledMyMoney('REVENUE_SHARE', venture, bounds, 'Terms pending founder disclosure');
  }

  const declaredProv = getProvenanceBadge('FOUNDER_REPORTED');
  const systemProv = getProvenanceBadge('CALCULATED');
  const basisLabel = rsSpec?.gross_vs_net_basis || 'Basis not specified';
  const capMult =
    typeof rsSpec?.payout_cap_multiple === 'number' &&
    Number.isFinite(rsSpec.payout_cap_multiple) &&
    rsSpec.payout_cap_multiple > 0
      ? rsSpec.payout_cap_multiple
      : null;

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

  if (rsSpec?.pool_allocation_basis !== 'PRO_RATA_BY_COMMITMENT') {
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

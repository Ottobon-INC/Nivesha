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

export function evaluatePartialBuyoutParticipation(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const bounds = resolveTicketBounds(venture, requestedAmountINR);
  if (hasRedactedMoneyInArrangement(venture)) {
    return makeDisabledMyMoney('PARTIAL_BUYOUT', venture, bounds, 'Terms redacted pre-consent');
  }
  if (!bounds.valid || bounds.selectedINR === null || bounds.capitalTargetINR === null) {
    return makeDisabledMyMoney('PARTIAL_BUYOUT', venture, bounds, 'Terms pending founder disclosure');
  }

  const capVal = venture.arrangement_details?.capital_and_valuation;
  const pbSpec = venture.arrangement_details?.arrangement_specific?.partial_buyout;
  const mix = capVal?.funding_mix;

  const primaryRaw = pbSpec?.primary_capex_inr ?? mix?.primary_capex_inr;
  const secondaryRaw = pbSpec?.secondary_buyout_inr ?? mix?.secondary_buyout_inr;
  const stakePctRaw = pbSpec?.buyout_stake_pct;

  const hasPrimary = typeof primaryRaw === 'number' && Number.isFinite(primaryRaw) && primaryRaw >= 0;
  const hasSecondary =
    typeof secondaryRaw === 'number' && Number.isFinite(secondaryRaw) && secondaryRaw >= 0;
  const hasStake =
    typeof stakePctRaw === 'number' &&
    Number.isFinite(stakePctRaw) &&
    stakePctRaw > 0 &&
    stakePctRaw <= 100;

  if (!hasPrimary || !hasSecondary || !hasStake || primaryRaw == null || secondaryRaw == null || stakePctRaw == null) {
    return makeDisabledMyMoney('PARTIAL_BUYOUT', venture, bounds, 'Terms pending founder disclosure');
  }

  const totalSplit = primaryRaw + secondaryRaw;
  const declaredProv = getProvenanceBadge('FOUNDER_REPORTED');
  const systemProv = getProvenanceBadge('CALCULATED');

  if (totalSplit <= 0) {
    return makeDisabledMyMoney('PARTIAL_BUYOUT', venture, bounds, 'Terms pending founder disclosure');
  }

  const primaryShare = primaryRaw / totalSplit;
  const secondaryShare = secondaryRaw / totalSplit;
  const investorPrimaryINR = bounds.selectedINR * primaryShare;
  const investorSecondaryINR = bounds.selectedINR * secondaryShare;
  const investorStakePct = (bounds.selectedINR / bounds.capitalTargetINR) * stakePctRaw;

  const mismatchNote =
    Math.abs(totalSplit - bounds.capitalTargetINR) > 1
      ? `Primary + secondary split (${formatINR(totalSplit)}) differs from external capital target (${formatINR(bounds.capitalTargetINR)}).`
      : null;

  return {
    arrangementKind: 'PARTIAL_BUYOUT',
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
    summaryLines: [
      { label: 'Ticket Range', value: formatBoundsLabel(bounds), provenance: declaredProv },
      { label: 'Total Buyout Stake Offered', value: `${stakePctRaw.toFixed(2)}%`, provenance: declaredProv },
      { label: 'Company Primary Capex Pool', value: formatINR(primaryRaw), provenance: declaredProv },
      { label: 'Founder/Seller Secondary Pool', value: formatINR(secondaryRaw), provenance: declaredProv },
      {
        label: 'Your Capital to Company (Primary)',
        value: `${formatINR(investorPrimaryINR)} (${(primaryShare * 100).toFixed(1)}%)`,
        provenance: systemProv,
      },
      {
        label: 'Your Capital to Sellers (Secondary)',
        value: `${formatINR(investorSecondaryINR)} (${(secondaryShare * 100).toFixed(1)}%)`,
        provenance: systemProv,
      },
      {
        label: 'Indicative Pro-Rata Buyout Stake',
        value: `${investorStakePct.toFixed(3)}%`,
        provenance: systemProv,
      },
    ],
    mismatchFlag: mismatchNote,
    investorBenefits: extractInvestorBenefits(venture),
  };
}

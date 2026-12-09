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

export function evaluatePartialBuyoutParticipation(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const bounds = resolveTicketBounds(venture, requestedAmountINR);
  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const capVal = (arr.capital_and_valuation || {}) as Record<string, any>;
  const pbSpec = (arr.arrangement_specific?.partial_buyout || {}) as Record<string, any>;
  const mix = (capVal.funding_mix || {}) as Record<string, any>;

  if (bounds.hasRestricted || isRedactedValue(pbSpec)) {
    return makeDisabledMyMoney('PARTIAL_BUYOUT', venture, bounds, 'Terms redacted pre-consent', {
      provenanceKind: 'RESTRICTED',
    });
  }

  const primaryRaw =
    pbSpec.primary_capex_inr !== undefined ? pbSpec.primary_capex_inr : mix.primary_capex_inr;
  const secondaryRaw =
    pbSpec.secondary_buyout_inr !== undefined ? pbSpec.secondary_buyout_inr : mix.secondary_buyout_inr;
  const stakePctRaw = pbSpec.buyout_stake_pct;

  const primaryRes = inspectNumericInput(primaryRaw, { allowZero: true });
  const secondaryRes = inspectNumericInput(secondaryRaw, { allowZero: true });
  const stakeRes = inspectNumericInput(stakePctRaw, { allowZero: false });

  if (
    primaryRes.state === 'restricted' ||
    secondaryRes.state === 'restricted' ||
    stakeRes.state === 'restricted'
  ) {
    return makeDisabledMyMoney('PARTIAL_BUYOUT', venture, bounds, 'Terms redacted pre-consent', {
      provenanceKind: 'RESTRICTED',
    });
  }

  if (
    !bounds.valid ||
    bounds.selectedINR === null ||
    bounds.capitalTargetINR === null ||
    primaryRes.state !== 'available' ||
    secondaryRes.state !== 'available' ||
    stakeRes.state !== 'available' ||
    stakeRes.value <= 0 ||
    stakeRes.value > 100
  ) {
    return makeDisabledMyMoney('PARTIAL_BUYOUT', venture, bounds, 'Terms pending founder disclosure');
  }

  const primaryAmt = primaryRes.value;
  const secondaryAmt = secondaryRes.value;
  const stakePct = stakeRes.value;
  const totalSplit = primaryAmt + secondaryAmt;

  if (!Number.isFinite(totalSplit) || totalSplit <= 0) {
    return makeDisabledMyMoney('PARTIAL_BUYOUT', venture, bounds, 'Terms pending founder disclosure');
  }

  // Reconcile primary + secondary pools against external capital target; disable if inconsistent.
  if (Math.abs(totalSplit - bounds.capitalTargetINR) > 1) {
    const mismatchNote = `Primary + secondary split (${formatINR(totalSplit)}) differs from external capital target (${formatINR(bounds.capitalTargetINR)}).`;
    return makeDisabledMyMoney(
      'PARTIAL_BUYOUT',
      venture,
      bounds,
      'Allocation terms inconsistent with capital target',
      { mismatchFlag: mismatchNote }
    );
  }

  const declaredProv = getProvenanceBadge('FOUNDER_REPORTED');
  const systemProv = getProvenanceBadge('CALCULATED');
  const primaryShare = primaryAmt / totalSplit;
  const secondaryShare = secondaryAmt / totalSplit;
  const investorPrimaryINR = bounds.selectedINR * primaryShare;
  const investorSecondaryINR = bounds.selectedINR * secondaryShare;
  const investorStakePct = (bounds.selectedINR / bounds.capitalTargetINR) * stakePct;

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
      { label: 'Total Buyout Stake Offered', value: `${stakePct.toFixed(2)}%`, provenance: declaredProv },
      { label: 'Company Primary Capex Pool', value: formatINR(primaryAmt), provenance: declaredProv },
      { label: 'Founder/Seller Secondary Pool', value: formatINR(secondaryAmt), provenance: declaredProv },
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
    mismatchFlag: null,
    investorBenefits: extractInvestorBenefits(venture),
  };
}

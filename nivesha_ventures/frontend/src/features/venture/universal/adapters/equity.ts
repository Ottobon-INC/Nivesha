import type { VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import { getProvenanceBadge } from '../../../../shared/ventureDisplayHelpers';
import type { MyMoneySimulationOutput } from '../universalTypes';
import {
  MY_MONEY_DISCLAIMER,
  extractInvestorBenefits,
  makeDisabledMyMoney,
  resolveTicketBounds,
} from './sharedAdapterHelpers';

export function evaluateEquityParticipation(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const arr = venture.arrangement_details || {};
  const eq = arr.arrangement_specific?.equity || {};
  const bounds = resolveTicketBounds(venture, requestedAmountINR);

  const preMoney =
    typeof eq.pre_money_valuation_inr === 'number' && eq.pre_money_valuation_inr > 0
      ? eq.pre_money_valuation_inr
      : null;
  const statedDilution =
    typeof eq.primary_dilution_pct === 'number' && eq.primary_dilution_pct > 0 && eq.primary_dilution_pct <= 100
      ? eq.primary_dilution_pct
      : null;
  const capTarget = bounds.capitalTargetINR;

  if (!bounds.valid || bounds.selectedINR === null || !capTarget || (!preMoney && !statedDilution)) {
    return makeDisabledMyMoney('EQUITY', venture, bounds, 'Terms pending founder disclosure');
  }

  if (preMoney && statedDilution) {
    const impliedRoundDilution = (capTarget / (preMoney + capTarget)) * 100;
    if (Math.abs(impliedRoundDilution - statedDilution) > 0.5) {
      return makeDisabledMyMoney('EQUITY', venture, bounds, 'Terms pending founder disclosure', {
        mismatchFlag: `Valuation vs dilution mismatch: ₹${formatINR(preMoney)} pre-money implies ${impliedRoundDilution.toFixed(2)}% dilution vs stated ${statedDilution.toFixed(2)}%.`,
      });
    }
  }

  const effectivePostMoney = preMoney
    ? preMoney + capTarget
    : statedDilution
    ? (capTarget / statedDilution) * 100
    : null;

  if (!effectivePostMoney || effectivePostMoney <= 0) {
    return makeDisabledMyMoney('EQUITY', venture, bounds, 'Terms pending founder disclosure');
  }

  const amount = bounds.selectedINR;
  const investorEquityPct = Math.round((amount / effectivePostMoney) * 10000) / 100;
  const prov = getProvenanceBadge('FOUNDER_REPORTED');
  const calcProv = getProvenanceBadge('CALCULATED');
  const projProv = getProvenanceBadge('PROJECTION');

  return {
    arrangementKind: 'EQUITY',
    mode: 'INR_AMOUNT',
    calculationEnabled: true,
    disclaimer: MY_MONEY_DISCLAIMER,
    provenance: prov,
    bounds: {
      minINR: bounds.minINR,
      maxINR: bounds.maxINR,
      capitalTargetINR: capTarget,
      unitPriceINR: null,
      totalUnits: null,
      selectedINR: amount,
      selectedUnits: null,
    },
    summaryLines: [
      { label: 'Selected Equity Commitment', value: formatINR(amount), provenance: prov },
      { label: 'Post-Money Valuation Basis', value: formatINR(effectivePostMoney), provenance: prov },
      { label: 'Implied Investor Equity Stake', value: `${investorEquityPct}%`, provenance: calcProv },
      { label: 'Exit & Return Timing', value: 'Uncertain / Exit-Dependent', provenance: projProv },
    ],
    investorBenefits: extractInvestorBenefits(venture),
  };
}


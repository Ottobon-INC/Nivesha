import type { VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import { getProvenanceBadge } from '../../../../shared/ventureDisplayHelpers';
import type { MyMoneySimulationOutput } from '../universalTypes';
import {
  inspectNumericInput,
  isRedactedValue,
  makeDisabledMyMoney,
  resolveTicketBounds,
} from './sharedAdapterHelpers';

const NON_PRIMARY_EQUITY_PATTERN = /\b(HYBRID|SECONDARY|BUYOUT|SAFE|CONVERTIBLE|NOTE)\b/i;

export function evaluateEquityParticipation(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const capVal = (arr.capital_and_valuation || {}) as Record<string, any>;
  const eq = (arr.arrangement_specific?.equity || {}) as Record<string, any>;
  const bounds = resolveTicketBounds(venture, requestedAmountINR);

  const hasMultiTranche =
    Array.isArray(arr.funding_components) && arr.funding_components.length > 0;
  const pbObj = (arr.arrangement_specific?.partial_buyout || {}) as Record<string, any>;
  const secondaryRaw = 'secondary_buyout_inr' in pbObj ? pbObj.secondary_buyout_inr : capVal.funding_mix?.secondary_buyout_inr;
  const secondaryBuyoutPool = inspectNumericInput(
    secondaryRaw,
    { allowZero: false }
  );
  const arrangementText = `${venture.proposed_arrangement || ''} ${eq.instrument || ''} ${eq.share_class || ''}`;

  if (
    hasMultiTranche ||
    secondaryBuyoutPool.state === 'available' ||
    NON_PRIMARY_EQUITY_PATTERN.test(arrangementText)
  ) {
    return makeDisabledMyMoney(
      'EQUITY',
      venture,
      bounds,
      'Equity stake calculation applies only to direct primary issuance on uniform round terms.'
    );
  }

  if (bounds.hasRestricted || isRedactedValue(eq)) {
    return makeDisabledMyMoney('EQUITY', venture, bounds, 'Terms redacted pre-consent', {
      provenanceKind: 'RESTRICTED',
    });
  }

  const preMoneyRaw =
    'pre_money_valuation_inr' in eq ? eq.pre_money_valuation_inr : capVal.pre_money_valuation_inr;
  const dilutionRaw =
    'primary_dilution_pct' in eq ? eq.primary_dilution_pct : capVal.primary_dilution_pct;

  const preMoneyRes = inspectNumericInput(preMoneyRaw, { allowZero: false });
  const dilutionRes = inspectNumericInput(dilutionRaw, { allowZero: false });

  if (preMoneyRes.state === 'restricted' || dilutionRes.state === 'restricted') {
    return makeDisabledMyMoney('EQUITY', venture, bounds, 'Terms redacted pre-consent', {
      provenanceKind: 'RESTRICTED',
    });
  }

  const preMoney = preMoneyRes.state === 'available' ? preMoneyRes.value : null;
  const statedDilution =
    dilutionRes.state === 'available' && dilutionRes.value > 0 && dilutionRes.value <= 100
      ? dilutionRes.value
      : null;
  const capTarget = bounds.capitalTargetINR;

  if (!bounds.valid || bounds.selectedINR === null || !capTarget || (!preMoney && !statedDilution)) {
    return makeDisabledMyMoney('EQUITY', venture, bounds, 'Terms pending founder disclosure');
  }

  if (preMoney !== null && statedDilution !== null) {
    const impliedRoundDilution = (capTarget / (preMoney + capTarget)) * 100;
    if (Math.abs(impliedRoundDilution - statedDilution) > 0.5) {
      return makeDisabledMyMoney('EQUITY', venture, bounds, 'Valuation and dilution terms are inconsistent', {
        mismatchFlag: `Valuation vs dilution mismatch: ${formatINR(preMoney)} pre-money implies ${impliedRoundDilution.toFixed(2)}% dilution vs stated ${statedDilution.toFixed(2)}%.`,
      });
    }
  }

  const effectivePostMoney =
    preMoney !== null
      ? preMoney + capTarget
      : statedDilution !== null
        ? (capTarget / statedDilution) * 100
        : null;

  if (effectivePostMoney === null || !Number.isFinite(effectivePostMoney) || effectivePostMoney <= 0) {
    return makeDisabledMyMoney('EQUITY', venture, bounds, 'Terms pending founder disclosure');
  }

  const prov = getProvenanceBadge('FOUNDER_REPORTED');
  const projProv = getProvenanceBadge('PROJECTION');
  const missingProv = getProvenanceBadge('MISSING');

  // Contract does not yet define an explicit field confirming direct primary issuance
  // with uniform investor pricing; display founder-reported valuation/dilution and keep calc disabled.
  const summaryLines: MyMoneySimulationOutput['summaryLines'] = [
    ...(preMoney !== null
      ? [{ label: 'Founder Pre-Money Valuation', value: formatINR(preMoney), provenance: prov }]
      : []),
    ...(statedDilution !== null
      ? [{ label: 'Founder Stated Primary Dilution', value: `${statedDilution}%`, provenance: prov }]
      : []),
    { label: 'Exit & Return Timing', value: 'Uncertain / Exit-Dependent', provenance: projProv },
    {
      label: 'Issuance & Uniform Terms',
      value: 'Primary issuance and uniform terms not confirmed',
      provenance: missingProv,
    },
  ];

  return makeDisabledMyMoney(
    'EQUITY',
    venture,
    bounds,
    'Primary issuance and uniform terms not confirmed',
    { summaryLines }
  );
}

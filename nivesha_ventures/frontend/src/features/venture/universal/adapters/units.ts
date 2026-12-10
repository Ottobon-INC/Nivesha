import type { VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import { getProvenanceBadge } from '../../../../shared/ventureDisplayHelpers';
import type { MyMoneySimulationOutput } from '../universalTypes';
import {
  MY_MONEY_DISCLAIMER,
  extractInvestorBenefits,
  inspectNumericInput,
  isRedactedValue,
  makeDisabledMyMoney,
  resolveTicketBounds,
} from './sharedAdapterHelpers';

interface ResolvedUnitSetup {
  eligible: boolean;
  restricted: boolean;
  reason: string;
  unitPriceINR: number | null;
  totalUnits: number | null;
  availableUnits: number | null;
  minUnits: number | null;
  maxAffordableUnits: number | null;
  mismatchFlag: string | null;
}

function inspectSecuredCapitalForUnits(
  venture: VentureDetail
): { state: 'available'; amountINR: number } | { state: 'restricted' } | { state: 'absent' } {
  const capVal = (venture.arrangement_details?.capital_and_valuation || {}) as Record<string, any>;
  const mix = capVal.funding_mix;
  if (mix && typeof mix === 'object') {
    const cashRes = inspectNumericInput(mix.cash_received_inr, { allowZero: true });
    const signedRes = inspectNumericInput(mix.signed_commitments_inr, { allowZero: true });
    if (cashRes.state === 'restricted' || signedRes.state === 'restricted') {
      return { state: 'restricted' };
    }
    if (cashRes.state === 'available' && signedRes.state === 'available') {
      return { state: 'available', amountINR: cashRes.value + signedRes.value };
    }
    // Partial funding_mix (one component missing) cannot establish remaining available units.
    if (cashRes.state === 'available' || signedRes.state === 'available') {
      const secCheck = inspectNumericInput(capVal.capital_secured_inr, { allowZero: true });
      if (secCheck.state === 'restricted') {
        return { state: 'restricted' };
      }
      return { state: 'absent' };
    }
  }
  const secRes = inspectNumericInput(capVal.capital_secured_inr, { allowZero: true });
  if (secRes.state === 'restricted') {
    return { state: 'restricted' };
  }
  if (secRes.state === 'available') {
    return { state: 'available', amountINR: secRes.value };
  }
  return { state: 'absent' };
}

function resolveUnitSetup(venture: VentureDetail): ResolvedUnitSetup {
  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const bounds = resolveTicketBounds(venture);

  const unitPriceRes = inspectNumericInput(arr.unit_price, { allowZero: false });
  const totalUnitsRes = inspectNumericInput(arr.total_units, { allowZero: false, integerOnly: true });

  if (bounds.hasRestricted || unitPriceRes.state === 'restricted' || totalUnitsRes.state === 'restricted') {
    return {
      eligible: false,
      restricted: true,
      reason: 'Terms redacted pre-consent',
      unitPriceINR: unitPriceRes.state === 'available' ? unitPriceRes.value : null,
      totalUnits: totalUnitsRes.state === 'available' ? totalUnitsRes.value : null,
      availableUnits: null,
      minUnits: null,
      maxAffordableUnits: null,
      mismatchFlag: null,
    };
  }

  const unitPriceINR = unitPriceRes.state === 'available' ? unitPriceRes.value : null;
  const totalUnits = totalUnitsRes.state === 'available' ? totalUnitsRes.value : null;

  if (
    !bounds.valid ||
    bounds.minINR === null ||
    bounds.maxINR === null ||
    bounds.capitalTargetINR === null ||
    unitPriceINR === null ||
    totalUnits === null
  ) {
    return {
      eligible: false,
      restricted: false,
      reason: 'Terms pending founder disclosure',
      unitPriceINR,
      totalUnits,
      availableUnits: null,
      minUnits: null,
      maxAffordableUnits: null,
      mismatchFlag: null,
    };
  }

  const impliedRaiseTotal = unitPriceINR * totalUnits;
  if (Math.abs(impliedRaiseTotal - bounds.capitalTargetINR) > 1) {
    return {
      eligible: false,
      restricted: false,
      reason: 'Unit pricing does not reconcile with external capital target',
      unitPriceINR,
      totalUnits,
      availableUnits: null,
      minUnits: null,
      maxAffordableUnits: null,
      mismatchFlag: `Unit raise (${totalUnits} × ${formatINR(unitPriceINR)} = ${formatINR(impliedRaiseTotal)}) differs from capital target (${formatINR(bounds.capitalTargetINR)}).`,
    };
  }

  let availableUnits = totalUnits;
  if ('available_units' in arr) {
    if (isRedactedValue(arr.available_units)) {
      return {
        eligible: false,
        restricted: true,
        reason: 'Unit availability redacted pre-consent',
        unitPriceINR,
        totalUnits,
        availableUnits: null,
        minUnits: null,
        maxAffordableUnits: null,
        mismatchFlag: null,
      };
    }
    const availRes = inspectNumericInput(arr.available_units, { allowZero: true, integerOnly: true });
    if (availRes.state !== 'available' || availRes.value > totalUnits) {
      return {
        eligible: false,
        restricted: false,
        reason: 'Unit availability not confirmed',
        unitPriceINR,
        totalUnits,
        availableUnits: null,
        minUnits: null,
        maxAffordableUnits: null,
        mismatchFlag: null,
      };
    }
    if (availRes.value <= 0) {
      return {
        eligible: false,
        restricted: false,
        reason: 'All target capacity is already secured; unit availability requires confirmation',
        unitPriceINR,
        totalUnits,
        availableUnits: 0,
        minUnits: null,
        maxAffordableUnits: 0,
        mismatchFlag: null,
      };
    }
    availableUnits = availRes.value;
  } else {
    const securedInfo = inspectSecuredCapitalForUnits(venture);
    if (securedInfo.state === 'restricted') {
      return {
        eligible: false,
        restricted: true,
        reason: 'Unit availability redacted pre-consent',
        unitPriceINR,
        totalUnits,
        availableUnits: null,
        minUnits: null,
        maxAffordableUnits: null,
        mismatchFlag: null,
      };
    }

    if (securedInfo.state === 'absent') {
      return {
        eligible: false,
        restricted: false,
        reason: 'Unit availability not confirmed',
        unitPriceINR,
        totalUnits,
        availableUnits: null,
        minUnits: null,
        maxAffordableUnits: null,
        mismatchFlag: null,
      };
    }

    if (securedInfo.amountINR > 0) {
      const remainingCapital = bounds.capitalTargetINR - securedInfo.amountINR;
      if (remainingCapital <= 0) {
        return {
          eligible: false,
          restricted: false,
          reason: 'All target capacity is already secured; unit availability requires confirmation',
          unitPriceINR,
          totalUnits,
          availableUnits: 0,
          minUnits: null,
          maxAffordableUnits: 0,
          mismatchFlag: null,
        };
      }
      const rawRemainingUnits = remainingCapital / unitPriceINR;
      const roundedRemaining = Math.round(rawRemainingUnits);
      if (Math.abs(rawRemainingUnits - roundedRemaining) > 1e-4) {
        return {
          eligible: false,
          restricted: false,
          reason: 'Available unit count requires confirmation due to partial commitments',
          unitPriceINR,
          totalUnits,
          availableUnits: null,
          minUnits: null,
          maxAffordableUnits: null,
          mismatchFlag: null,
        };
      }
      availableUnits = Math.max(0, Math.min(totalUnits, roundedRemaining));
    }
  }

  const minUnits = Math.max(1, Math.ceil(bounds.minINR / unitPriceINR));
  const maxAffordableUnits = Math.min(availableUnits, Math.floor(bounds.maxINR / unitPriceINR));

  if (maxAffordableUnits < minUnits) {
    return {
      eligible: false,
      restricted: false,
      reason: 'Available units cannot satisfy investor ticket bounds',
      unitPriceINR,
      totalUnits,
      availableUnits,
      minUnits,
      maxAffordableUnits,
      mismatchFlag: 'No feasible integer unit count fits within ticket bounds and available units.',
    };
  }

  return {
    eligible: true,
    restricted: false,
    reason: '',
    unitPriceINR,
    totalUnits,
    availableUnits,
    minUnits,
    maxAffordableUnits,
    mismatchFlag: null,
  };
}

export function isUnitModeEligible(venture: VentureDetail): boolean {
  return resolveUnitSetup(venture).eligible;
}

export function evaluateUnitsParticipation(
  venture: VentureDetail,
  selectedUnitsInput?: number | null
): MyMoneySimulationOutput {
  const bounds = resolveTicketBounds(venture);
  const setup = resolveUnitSetup(venture);

  if (setup.restricted) {
    return makeDisabledMyMoney('UNITS', venture, bounds, setup.reason, {
      provenanceKind: 'RESTRICTED',
      unitPriceINR: setup.unitPriceINR,
      totalUnits: setup.totalUnits,
    });
  }

  if (
    !setup.eligible ||
    setup.unitPriceINR === null ||
    setup.totalUnits === null ||
    setup.availableUnits === null ||
    setup.minUnits === null ||
    setup.maxAffordableUnits === null
  ) {
    if (
      setup.unitPriceINR !== null &&
      setup.totalUnits !== null &&
      !setup.mismatchFlag &&
      setup.reason === 'Unit availability not confirmed'
    ) {
      const prov = getProvenanceBadge('FOUNDER_REPORTED');
      const missingProv = getProvenanceBadge('MISSING');
      return makeDisabledMyMoney('UNITS', venture, bounds, 'Unit availability not confirmed', {
        unitPriceINR: setup.unitPriceINR,
        totalUnits: setup.totalUnits,
        summaryLines: [
          { label: 'Total Issued Units', value: `${setup.totalUnits} units`, provenance: prov },
          { label: 'Unit Price', value: formatINR(setup.unitPriceINR), provenance: prov },
          {
            label: 'Unit Pool Availability',
            value: 'Unknown — unit availability not confirmed',
            provenance: missingProv,
          },
        ],
      });
    }
    return makeDisabledMyMoney('UNITS', venture, bounds, setup.reason || 'Terms pending founder disclosure', {
      unitPriceINR: setup.unitPriceINR,
      totalUnits: setup.totalUnits,
      mismatchFlag: setup.mismatchFlag,
    });
  }

  if (
    selectedUnitsInput !== undefined &&
    selectedUnitsInput !== null &&
    (typeof selectedUnitsInput !== 'number' ||
      !Number.isFinite(selectedUnitsInput) ||
      !Number.isInteger(selectedUnitsInput) ||
      selectedUnitsInput < 1)
  ) {
    return makeDisabledMyMoney('UNITS', venture, bounds, 'Invalid unit selection', {
      unitPriceINR: setup.unitPriceINR,
      totalUnits: setup.totalUnits,
    });
  }

  const units =
    selectedUnitsInput !== undefined && selectedUnitsInput !== null
      ? Math.min(Math.max(selectedUnitsInput, setup.minUnits), setup.maxAffordableUnits)
      : setup.minUnits;
  const selectedINR = units * setup.unitPriceINR;
  const shareOfRaisePct = Math.round((units / setup.totalUnits) * 1000) / 10;

  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const ipRedacted = isRedactedValue(arr.ip_ownership_retained_by_founder);
  const explicitIp =
    !ipRedacted &&
    typeof arr.ip_ownership_retained_by_founder === 'string' &&
    arr.ip_ownership_retained_by_founder.trim()
      ? arr.ip_ownership_retained_by_founder.trim()
      : null;

  const prov = getProvenanceBadge('FOUNDER_REPORTED');
  const calcProv = getProvenanceBadge('CALCULATED');
  const ipProv = ipRedacted
    ? getProvenanceBadge('RESTRICTED')
    : explicitIp
      ? prov
      : getProvenanceBadge('MISSING');

  const availabilityLabel =
    setup.availableUnits < setup.totalUnits
      ? `${setup.availableUnits} available of ${setup.totalUnits} total issued`
      : `${setup.availableUnits} total issued units`;

  return {
    arrangementKind: 'UNITS',
    mode: 'UNITS',
    calculationEnabled: true,
    disclaimer: MY_MONEY_DISCLAIMER,
    provenance: calcProv,
    bounds: {
      minINR: bounds.minINR,
      maxINR: bounds.maxINR,
      capitalTargetINR: bounds.capitalTargetINR,
      unitPriceINR: setup.unitPriceINR,
      totalUnits: setup.totalUnits,
      availableUnits: setup.availableUnits,
      selectedINR,
      selectedUnits: units,
    },
    summaryLines: [
      {
        label: 'Selected Units',
        value: `${units} units (${shareOfRaisePct}% of ${setup.totalUnits} issued units)`,
        provenance: calcProv,
      },
      { label: 'Unit Pool Capacity', value: availabilityLabel, provenance: prov },
      { label: 'Contribution Amount', value: formatINR(selectedINR), provenance: calcProv },
      { label: 'Unit Price', value: formatINR(setup.unitPriceINR), provenance: prov },
      {
        label: 'IP Ownership / Rights',
        value: ipRedacted
          ? 'Disclosed Post-Consent'
          : explicitIp || 'IP terms per definitive agreement',
        provenance: ipProv,
      },
    ],
    ipRightsText: ipRedacted ? 'Disclosed Post-Consent' : explicitIp,
    investorBenefits: extractInvestorBenefits(venture),
  };
}

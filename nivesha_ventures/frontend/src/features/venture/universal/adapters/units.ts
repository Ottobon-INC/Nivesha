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

export function isUnitModeEligible(venture: VentureDetail): boolean {
  const arr = venture.arrangement_details || {};
  const unitPrice = typeof arr.unit_price === 'number' ? arr.unit_price : null;
  const totalUnits = typeof arr.total_units === 'number' ? arr.total_units : null;
  if (!unitPrice || unitPrice <= 0 || !totalUnits || totalUnits < 1) {
    return false;
  }
  const bounds = resolveTicketBounds(venture, unitPrice);
  if (!bounds.valid || bounds.minINR === null || bounds.maxINR === null) {
    return false;
  }
  return unitPrice >= bounds.minINR && unitPrice <= bounds.maxINR;
}

export function evaluateUnitsParticipation(
  venture: VentureDetail,
  selectedUnitsInput?: number | null
): MyMoneySimulationOutput {
  const arr = venture.arrangement_details || {};
  const unitPrice = typeof arr.unit_price === 'number' && arr.unit_price > 0 ? arr.unit_price : null;
  const totalUnits =
    typeof arr.total_units === 'number' && arr.total_units >= 1 ? Math.floor(arr.total_units) : null;
  const bounds = resolveTicketBounds(venture, unitPrice);

  if (!unitPrice || !totalUnits || !bounds.valid || bounds.minINR === null || bounds.maxINR === null) {
    return makeDisabledMyMoney(
      'UNITS',
      venture,
      bounds,
      'Terms pending founder disclosure',
      { unitPriceINR: unitPrice, totalUnits }
    );
  }

  const maxAffordableUnits = Math.min(totalUnits, Math.floor(bounds.maxINR / unitPrice));
  const minUnits = Math.max(1, Math.ceil(bounds.minINR / unitPrice));
  if (maxAffordableUnits < minUnits) {
    return makeDisabledMyMoney(
      'UNITS',
      venture,
      bounds,
      'Terms pending founder disclosure',
      { unitPriceINR: unitPrice, totalUnits, mismatchFlag: 'Unit price conflicts with ticket bounds.' }
    );
  }

  const units = Math.min(Math.max(Math.floor(selectedUnitsInput || minUnits), minUnits), maxAffordableUnits);
  const selectedINR = units * unitPrice;
  const shareOfRaisePct = Math.round((units / totalUnits) * 1000) / 10;
  const ipRightsText = arr.ip_ownership_retained_by_founder
    ? String(arr.ip_ownership_retained_by_founder)
    : 'IP terms per definitive agreement';

  const prov = getProvenanceBadge('FOUNDER_REPORTED');
  return {
    arrangementKind: 'UNITS',
    mode: 'UNITS',
    calculationEnabled: true,
    disclaimer: MY_MONEY_DISCLAIMER,
    provenance: prov,
    bounds: {
      minINR: bounds.minINR,
      maxINR: bounds.maxINR,
      capitalTargetINR: bounds.capitalTargetINR,
      unitPriceINR: unitPrice,
      totalUnits,
      selectedINR,
      selectedUnits: units,
    },
    summaryLines: [
      { label: 'Selected Units', value: `${units} of ${totalUnits} units (${shareOfRaisePct}%)`, provenance: prov },
      { label: 'Contribution Amount', value: formatINR(selectedINR), provenance: prov },
      { label: 'Unit Price', value: formatINR(unitPrice), provenance: prov },
      { label: 'IP Ownership / Rights', value: ipRightsText, provenance: prov },
    ],
    ipRightsText,
    investorBenefits: extractInvestorBenefits(venture),
  };
}


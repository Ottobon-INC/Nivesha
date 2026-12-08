import type { VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import { getProvenanceBadge } from '../../../../shared/ventureDisplayHelpers';
import type { MyMoneyScheduleItem, MyMoneySimulationOutput } from '../universalTypes';
import {
  MY_MONEY_DISCLAIMER,
  extractInvestorBenefits,
  makeDisabledMyMoney,
  parseNumericRate,
  resolveTicketBounds,
} from './sharedAdapterHelpers';

const DETERMINISTIC_DEBT_STRUCTURES = new Set([
  'SIMPLE_MONTHLY_BULLET',
  'EMI_REDUCING_BALANCE',
  'INTEREST_ONLY_BALLOON',
  'BULLET_MATURITY',
]);

export function evaluateDebtParticipation(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const arr = venture.arrangement_details || {};
  const debt = arr.arrangement_specific?.debt || {};
  const bounds = resolveTicketBounds(venture, requestedAmountINR);

  const ratePct =
    parseNumericRate(debt.interest_rate_pct) ??
    parseNumericRate(debt.offered_interest_rate) ??
    parseNumericRate(arr.offered_interest_rate) ??
    parseNumericRate(arr.interest_rate);
  const tenureMonths =
    typeof debt.tenure_months === 'number' && debt.tenure_months > 0
      ? debt.tenure_months
      : typeof arr.tenure_months === 'number' && arr.tenure_months > 0
      ? arr.tenure_months
      : null;

  if (!bounds.valid || bounds.selectedINR === null || ratePct === null || tenureMonths === null) {
    return makeDisabledMyMoney('DEBT', venture, bounds, 'Terms pending founder disclosure');
  }

  const principal = bounds.selectedINR;
  const rawType = debt.repayment_structure_type ? String(debt.repayment_structure_type).toUpperCase().trim() : '';
  const hasKnownScheduleType = DETERMINISTIC_DEBT_STRUCTURES.has(rawType);
  const prov = getProvenanceBadge('FOUNDER_REPORTED');
  const calcProv = getProvenanceBadge('CALCULATED');

  const summaryLines: MyMoneySimulationOutput['summaryLines'] = [
    { label: 'Selected Principal', value: formatINR(principal), provenance: prov },
    { label: 'Stated Annual Rate', value: `${ratePct}% p.a.`, provenance: prov },
    { label: 'Tenure', value: `${tenureMonths} months`, provenance: prov },
    {
      label: 'Repayment Structure',
      value: rawType ? rawType.replace(/_/g, ' ') : 'Schedule structure not specified',
      provenance: prov,
    },
  ];

  let schedule: MyMoneyScheduleItem[] | undefined;
  if (hasKnownScheduleType) {
    const monthlyRate = ratePct / 100 / 12;
    if (rawType === 'EMI_REDUCING_BALANCE') {
      const factor = Math.pow(1 + monthlyRate, tenureMonths);
      const emi = Math.round((principal * monthlyRate * factor) / (factor - 1));
      const totalRepayable = emi * tenureMonths;
      summaryLines.push({ label: 'Estimated Monthly EMI', value: formatINR(emi), provenance: calcProv });
      summaryLines.push({ label: 'Estimated Total Payout (Pre-Tax)', value: formatINR(totalRepayable), provenance: calcProv });
      schedule = [
        { periodLabel: `Months 1–${tenureMonths} (EMI)`, totalINR: emi },
        { periodLabel: 'Total Scheduled Outflow', principalINR: principal, interestINR: Math.max(0, totalRepayable - principal), totalINR: totalRepayable },
      ];
    } else if (rawType === 'SIMPLE_MONTHLY_BULLET' || rawType === 'INTEREST_ONLY_BALLOON') {
      const monthlyInterest = Math.round(principal * monthlyRate);
      const totalInterest = Math.round(principal * (ratePct / 100) * (tenureMonths / 12));
      summaryLines.push({ label: 'Estimated Monthly Interest', value: formatINR(monthlyInterest), provenance: calcProv });
      summaryLines.push({ label: 'Maturity Principal Bullet', value: formatINR(principal), provenance: calcProv });
      schedule = [
        { periodLabel: `Months 1–${Math.max(1, tenureMonths - 1)} (Interest Only)`, interestINR: monthlyInterest, principalINR: 0, totalINR: monthlyInterest },
        { periodLabel: `Month ${tenureMonths} (Maturity Bullet)`, interestINR: monthlyInterest, principalINR: principal, totalINR: monthlyInterest + principal },
        { periodLabel: 'Total Scheduled Payout', interestINR: totalInterest, principalINR: principal, totalINR: principal + totalInterest },
      ];
    } else if (rawType === 'BULLET_MATURITY') {
      const totalInterest = Math.round(principal * (ratePct / 100) * (tenureMonths / 12));
      const maturityTotal = principal + totalInterest;
      summaryLines.push({ label: 'Estimated Maturity Payout', value: formatINR(maturityTotal), provenance: calcProv });
      schedule = [
        { periodLabel: `Month ${tenureMonths} (Single Bullet)`, interestINR: totalInterest, principalINR: principal, totalINR: maturityTotal },
      ];
    }
  } else {
    summaryLines.push({
      label: 'Schedule Note',
      value: 'Repayment schedule omitted because repayment structure is unspecified or custom.',
      provenance: prov,
    });
  }

  return {
    arrangementKind: 'DEBT',
    mode: 'INR_AMOUNT',
    calculationEnabled: true,
    disclaimer: MY_MONEY_DISCLAIMER,
    provenance: prov,
    bounds: {
      minINR: bounds.minINR,
      maxINR: bounds.maxINR,
      capitalTargetINR: bounds.capitalTargetINR,
      unitPriceINR: null,
      totalUnits: null,
      selectedINR: principal,
      selectedUnits: null,
    },
    summaryLines,
    schedule,
    investorBenefits: extractInvestorBenefits(venture),
  };
}


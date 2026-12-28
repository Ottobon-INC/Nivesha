import type { VentureDetail } from '../../../../shared/types';
import { formatINR } from '../../../../shared/formatters';
import { getProvenanceBadge, isCanonicalV2Venture } from '../../../../shared/ventureDisplayHelpers';
import type { MyMoneyScheduleItem, MyMoneySimulationOutput } from '../universalTypes';
import {
  MY_MONEY_DISCLAIMER,
  extractInvestorBenefits,
  inspectNumericInput,
  isRedactedValue,
  makeDisabledMyMoney,
  parseAnnualRateInput,
  resolveTicketBounds,
} from './sharedAdapterHelpers';

const DETERMINISTIC_DEBT_STRUCTURES = new Set([
  'SIMPLE_MONTHLY_BULLET',
  'EMI_REDUCING_BALANCE',
  'INTEREST_ONLY_BALLOON',
  'BULLET_MATURITY',
]);

function isFiniteNonNegative(val: number | undefined): boolean {
  return val === undefined || (typeof val === 'number' && Number.isFinite(val) && val >= 0);
}

function areScheduleRowsValid(rows: MyMoneyScheduleItem[] | undefined): boolean {
  if (!rows) return true;
  return rows.every(
    (row) =>
      typeof row.totalINR === 'number' &&
      Number.isFinite(row.totalINR) &&
      row.totalINR >= 0 &&
      isFiniteNonNegative(row.interestINR) &&
      isFiniteNonNegative(row.principalINR)
  );
}

function resolvePresentKey(candidates: Array<{ obj: Record<string, any>; key: string }>): unknown {
  for (const { obj, key } of candidates) {
    if (key in obj) {
      return obj[key];
    }
  }
  return undefined;
}

export function evaluateDebtParticipation(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const debt = (arr.arrangement_specific?.debt || {}) as Record<string, any>;
  const isV2 = isCanonicalV2Venture(venture);
  const bounds = resolveTicketBounds(venture, requestedAmountINR);

  if (bounds.hasRestricted || isRedactedValue(debt) || isRedactedValue(debt.repayment_structure_type)) {
    return makeDisabledMyMoney('DEBT', venture, bounds, 'Terms redacted pre-consent', {
      provenanceKind: 'RESTRICTED',
    });
  }

  const rateRaw = resolvePresentKey([
    { obj: debt, key: 'interest_rate_pct' },
    { obj: debt, key: 'offered_interest_rate' },
    { obj: arr, key: 'offered_interest_rate' },
    { obj: arr, key: 'offered_return_rate' },
    ...(!isV2 ? [{ obj: arr, key: 'interest_rate' }] : []),
  ]);
  const rateRes = parseAnnualRateInput(rateRaw);

  const tenureRaw = resolvePresentKey([
    { obj: debt, key: 'tenure_months' },
    ...(!isV2 ? [{ obj: arr, key: 'tenure_months' }] : []),
  ]);
  const tenureRes = inspectNumericInput(tenureRaw, { allowZero: false, integerOnly: true });

  if (rateRes.state === 'restricted' || tenureRes.state === 'restricted') {
    return makeDisabledMyMoney('DEBT', venture, bounds, 'Terms redacted pre-consent', {
      provenanceKind: 'RESTRICTED',
    });
  }

  if (
    !bounds.valid ||
    bounds.selectedINR === null ||
    rateRes.state !== 'available' ||
    tenureRes.state !== 'available'
  ) {
    return makeDisabledMyMoney('DEBT', venture, bounds, 'Terms pending founder disclosure');
  }

  const ratePct = rateRes.value;
  const tenureMonths = tenureRes.value;
  const principal = bounds.selectedINR;
  const rawType = debt.repayment_structure_type
    ? String(debt.repayment_structure_type).toUpperCase().trim()
    : '';
  const hasKnownScheduleType = DETERMINISTIC_DEBT_STRUCTURES.has(rawType);
  const prov = getProvenanceBadge('FOUNDER_REPORTED');
  const calcProv = getProvenanceBadge('CALCULATED');

  const summaryLines: MyMoneySimulationOutput['summaryLines'] = [
    { label: 'Selected Principal', value: formatINR(principal), provenance: prov },
    {
      label: 'Stated Annual Rate',
      value: ratePct === 0 ? '0% p.a. (Zero-interest)' : `${ratePct}% p.a.`,
      provenance: prov,
    },
    { label: 'Tenure', value: `${tenureMonths} months`, provenance: prov },
    {
      label: 'Repayment Structure',
      value: rawType ? rawType.replace(/_/g, ' ') : 'Schedule structure not specified',
      provenance: prov,
    },
  ];

  let schedule: MyMoneyScheduleItem[] | undefined;
  const computedLines: MyMoneySimulationOutput['summaryLines'] = [];
  const computedValuesToCheck: number[] = [principal];

  if (hasKnownScheduleType) {
    const monthlyRate = ratePct / 100 / 12;
    if (rawType === 'EMI_REDUCING_BALANCE') {
      const emi =
        monthlyRate === 0
          ? Math.round(principal / tenureMonths)
          : Math.round(
              (principal * monthlyRate * Math.pow(1 + monthlyRate, tenureMonths)) /
                Math.expm1(tenureMonths * Math.log1p(monthlyRate))
            );
      const totalRepayable = monthlyRate === 0 ? principal : emi * tenureMonths;
      const totalInterestOut = Math.max(0, totalRepayable - principal);
      computedValuesToCheck.push(emi, totalRepayable, totalInterestOut);
      computedLines.push(
        { label: 'Estimated Monthly EMI', value: formatINR(emi), provenance: calcProv },
        {
          label: 'Estimated Total Payout (Pre-Tax)',
          value: formatINR(totalRepayable),
          provenance: calcProv,
        }
      );
      schedule = [
        { periodLabel: `Months 1–${tenureMonths} (EMI)`, totalINR: emi },
        {
          periodLabel: 'Total Scheduled Outflow',
          principalINR: principal,
          interestINR: totalInterestOut,
          totalINR: totalRepayable,
        },
      ];
    } else if (rawType === 'SIMPLE_MONTHLY_BULLET' || rawType === 'INTEREST_ONLY_BALLOON') {
      const monthlyInterest = Math.round(principal * monthlyRate);
      const totalInterest = Math.round(principal * (ratePct / 100) * (tenureMonths / 12));
      const maturityBulletTotal = monthlyInterest + principal;
      const totalScheduledPayout = principal + totalInterest;
      computedValuesToCheck.push(
        monthlyInterest,
        totalInterest,
        maturityBulletTotal,
        totalScheduledPayout
      );
      computedLines.push(
        {
          label: 'Estimated Monthly Interest',
          value: formatINR(monthlyInterest),
          provenance: calcProv,
        },
        {
          label: 'Maturity Principal Bullet',
          value: formatINR(principal),
          provenance: calcProv,
        }
      );
      schedule = [];
      if (tenureMonths > 1) {
        schedule.push({
          periodLabel: `Months 1–${tenureMonths - 1} (Interest Only)`,
          interestINR: monthlyInterest,
          principalINR: 0,
          totalINR: monthlyInterest,
        });
      }
      schedule.push(
        {
          periodLabel: `Month ${tenureMonths} (Maturity Bullet)`,
          interestINR: monthlyInterest,
          principalINR: principal,
          totalINR: maturityBulletTotal,
        },
        {
          periodLabel: 'Total Scheduled Payout',
          interestINR: totalInterest,
          principalINR: principal,
          totalINR: totalScheduledPayout,
        }
      );
    } else if (rawType === 'BULLET_MATURITY') {
      const totalInterest = Math.round(principal * (ratePct / 100) * (tenureMonths / 12));
      const maturityTotal = principal + totalInterest;
      computedValuesToCheck.push(totalInterest, maturityTotal);
      computedLines.push({
        label: 'Estimated Maturity Payout',
        value: formatINR(maturityTotal),
        provenance: calcProv,
      });
      schedule = [
        {
          periodLabel: `Month ${tenureMonths} (Single Bullet)`,
          interestINR: totalInterest,
          principalINR: principal,
          totalINR: maturityTotal,
        },
      ];
    }

    const allFiniteNonNegative =
      computedValuesToCheck.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0) &&
      areScheduleRowsValid(schedule);
    if (!allFiniteNonNegative) {
      return makeDisabledMyMoney(
        'DEBT',
        venture,
        bounds,
        'Computed repayment figures exceed supported numeric bounds'
      );
    }
    summaryLines.push(...computedLines);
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

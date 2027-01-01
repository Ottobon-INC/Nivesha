import type { CalculatedMetricItem } from '../../../../shared/types';
import type { CapitalCompositionData } from '../universalTypes';

export const cleanEnumText = (text: string): string =>
  text
    .replace(/FRACTIONAL_EQUITY_UNITS/g, 'Fractional Equity Units')
    .replace(/SECURED_COLLATERAL_DEBT/g, 'Secured Collateral Debt')
    .replace(/GROWTH_EQUITY_WITH_REV_SHARE/g, 'Growth Equity with Rev-Share')
    .replace(/PROJECT_DEVELOPMENT_FINANCING/g, 'Project Development Financing')
    .replace(/EARLY_STAGE_EQUITY/g, 'Early Stage Equity')
    .replace(/PARTIAL_EQUITY_BUYOUT/g, 'Partial Equity Buyout')
    .replace(/ACTIVE_ADVISORY/g, 'Active Advisory')
    .replace(/MONTHLY_CHECK_IN/g, 'Monthly Check-In')
    .replace(/PERIODIC_CHECK_IN/g, 'Periodic Check-In')
    .replace(/1_TO_3_YEARS/g, '1–3 Years')
    .replace(/2_TO_3_YEARS/g, '2–3 Years')
    .replace(/3_TO_5_YEARS/g, '3–5 Years')
    .replace(/_/g, ' ');

/** The match reasons are written about "the investor"; on this page the investor is the reader. */
export const plainReason = (text: string): string =>
  cleanEnumText(text)
    .replace(/^Sector match:/i, 'Sector you chose:')
    .replace(/^Arrangement compatible:/i, 'Type of deal you accept:')
    .replace(/^Ticket overlap verified/i, 'The amount is within your range')
    .replace(/^Proposed arrangement/i, 'Type of deal')
    .replace(/^Venture sector/i, 'Sector')
    .replace(/investor['’]s accepted structures/gi, 'the deals you accept')
    .replace(/investor['’]s target industries/gi, 'the sectors you chose')
    .replace(/investor (?:mandate|expectations)/gi, 'your preferences')
    .replace(/investor['’]s/gi, 'your');

/** What investors read instead of the internal wording. */
export const SHARED_AFTER_APPROVAL = 'Shared after approval';
export const FOUNDER_TOLD_US = 'What the founder told us';

const PLAIN_LABELS: Record<string, string> = {
  'Structure Name': 'Type of deal',
  'Total Project Budget': 'Total budget',
  'External Capital Sought': 'Raising now',
  'Capital Requirement': 'Money needed',
  'Budget Contribution Share': 'Share of the total budget',
  'Equity / IP Scope Note': 'What you would and would not own',
  'Investment Proposal Summary': 'The offer in short',
  'Investor Participation & Rights': 'What you get as an investor',
  'Total Issued Units': 'Units in total',
  'Unit Price': 'Price of one unit',
  'Unit Pool Availability': 'Units still available',
  'Ticket Range': 'You can invest',
  'Declared Loan Amount': 'Loan amount',
  'Stated Interest Rate': 'Interest rate',
  'Interest Calculation Basis': 'How interest is worked out',
  'Declared Tenure': 'Length',
  'Declared Total Interest Payable': 'Total interest',
  'Selected Principal': 'Your amount',
  'Stated Annual Rate': 'Yearly interest',
  Tenure: 'Length',
  'Repayment Structure': 'Repayment plan',
  'Schedule Note': 'Payment dates',
  'Requested Capital': 'Raising now',
  'Requested Amount': 'Raising now',
  'Funding Sought': 'Raising now',
  'Proposed Return': 'Return offered',
  'Proposed Equity Offered': 'Share of the company offered',
  'Equity Offered': 'Share of the company offered',
  'Total Transaction Size': 'Total deal size',
  'Buyout Component': 'Part used to buy an existing share',
  'Primary Capex Component': 'Part used for equipment',
  'Operational Valuation Basis': 'How the value was worked out',
  'Collateral Valuation': 'Value of the security',
  'Collateral Offered': 'Security offered',
  'Collateral Coverage Ratio': 'Security compared with the loan',
  'Declared Repayment Source': 'Where repayment comes from',
  'Repayment Source': 'Where repayment comes from',
  'Equity Conversion Fallback': 'If it is not repaid on time',
  'Security Structure': 'Security offered',
  'Governance Rights': 'Your say in decisions',
  'Current Position': 'Where the business is today',
  'Risks & Dependencies': 'Risks the founder named',
  'Evidence & Next Steps': 'Papers and next steps',
  'Execution Capability': 'Experience',
};

export const plainLabel = (label: string): string => {
  const text = label.replace(/\s*\((?:legacy|disclosed post-consent)\)/gi, '');
  return PLAIN_LABELS[text] ?? text;
};

/** Scrolls to a part of the page, opening it first if it is folded away, and keeps clear of the top bar. */
export function scrollToSection(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  for (let d = el.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
  const bar = document.querySelector<HTMLElement>('.nv-pdp-top-bar');
  const barBottom = bar ? (parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight : 0;
  const top = el.getBoundingClientRect().top + window.scrollY - barBottom;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
}

export interface RestrictionLabel {
  pill: string;
  note: string;
}

export function getRestrictionLabel(level: unknown): RestrictionLabel {
  const normalized = typeof level === 'string' ? level.trim().toUpperCase() : '';
  if (normalized === 'RESTRICTED_REVIEWER') {
    return {
      pill: 'Restricted by Reviewer',
      note: 'Restricted to the platform reviewer. Not unlocked by consent.',
    };
  }
  return {
    pill: SHARED_AFTER_APPROVAL,
    note: 'Unlocks after connection approval.',
  };
}

/**
 * Parse a display currency string (e.g. "₹3.8 Cr", "₹40 L") solely for visual bar ratios
 * when structured numeric amountINR is null on legacy string-parsed items.
 */
export function parseDisplayAmountINR(raw: string): number {
  const n = parseFloat(raw.replace(/[^0-9.]/g, '')) || 0;
  if (/cr/i.test(raw)) return n * 10000000;
  if (/lakh|l\b/i.test(raw)) return n * 100000;
  return n;
}

/** True for a figure that has a value, or that exists but is not shown to this reader yet. */
export function isUsefulMetric(metric: CalculatedMetricItem | undefined): metric is CalculatedMetricItem {
  if (!metric) return false;
  if (metric.status === 'REDACTED_PRE_CONSENT') return true;
  if (metric.status === 'INSUFFICIENT_INPUTS' || metric.status === 'INVALID_INPUTS' || metric.status === 'NOT_APPLICABLE') return false;
  return metric.value !== null && metric.value !== undefined && metric.value !== '';
}

export const SPLIT_NOT_KNOWN =
  'The founder has not said how much of this has been received and how much is only promised.';

type RoundMoney = Pick<CapitalCompositionData, 'cashReceived' | 'signedCommitments'>;

export const isSplitKnown = ({ cashReceived, signedCommitments }: RoundMoney): boolean =>
  cashReceived.state === 'available' && signedCommitments.state === 'available';

/** Money in the bank and signed promises, always apart. Null when the founder has told us neither. */
export function receivedAndPromised({ cashReceived, signedCommitments }: RoundMoney): string | null {
  if (cashReceived.state !== 'available' && signedCommitments.state !== 'available') return null;
  const amount = (money: RoundMoney['cashReceived']) => (money.state === 'available' ? money.displayText : 'not stated yet');
  return `Received: ${amount(cashReceived)}. Signed promises, not received yet: ${amount(signedCommitments)}.`;
}

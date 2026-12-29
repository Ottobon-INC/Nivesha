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

/**
 * Parse a display currency string (e.g. "₹3.8 Cr", "₹40 L") solely for visual bar ratios
 * when structured numeric amountINR is null on legacy string-parsed items.
 */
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
    pill: 'Disclosed post-consent',
    note: 'Unlocks after connection approval.',
  };
}

export function parseDisplayAmountINR(raw: string): number {
  const n = parseFloat(raw.replace(/[^0-9.]/g, '')) || 0;
  if (/cr/i.test(raw)) return n * 10000000;
  if (/lakh|l\b/i.test(raw)) return n * 100000;
  return n;
}

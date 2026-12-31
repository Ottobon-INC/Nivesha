import type { CalculatedMetricItem, MoneyINRField, VerificationStatus } from '../types/nivesha';

export function formatINR(val?: number | null): string {
  if (val === undefined || val === null || Number.isNaN(val)) {
    return 'Not yet provided';
  }
  if (val === 0) return '₹0';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  const short = (n: number) => String(Number(n.toFixed(2)));
  // Rounded first: ₹99,99,999 is ₹1 Cr, not "₹100 Lakh"
  if (Number((abs / 100000).toFixed(2)) >= 100) return `${sign}₹${Number(short(abs / 10000000)).toLocaleString('en-IN')} Cr`;
  if (abs >= 100000) return `${sign}₹${short(abs / 100000)} Lakh`;
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function formatMoneyField(field?: MoneyINRField | null): string {
  if (!field || typeof field !== 'object') return 'Not yet provided';
  const st = String(field.status || '').toUpperCase();
  if (st === 'REDACTED_PRE_CONSENT') return 'Disclosed post-consent';
  if (st === 'NOT_APPLICABLE') return field.na_reason ? `Not applicable (${field.na_reason})` : 'Not applicable';
  if (st === 'PENDING_EVIDENCE') return 'Pending clarification';
  if (field.value === null || field.value === undefined || field.value === '') {
    return 'Not yet provided';
  }
  const parsed = Number(String(field.value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? formatINR(parsed) : String(field.value);
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return 'Not available';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export type BadgeTone = 'verified' | 'partial' | 'risk' | 'neutral' | 'projection' | 'locked';

export interface StatusBadge {
  label: string;
  tone: BadgeTone;
}

export function getPublicationBadge(status?: VerificationStatus | string | null): StatusBadge {
  const s = String(status || 'UNDER_REVIEW').toUpperCase();
  if (s === 'VERIFIED') return { label: 'Published · Checked', tone: 'verified' };
  if (s === 'PARTIALLY_VERIFIED') return { label: 'Published · Partly checked', tone: 'partial' };
  if (s === 'DRAFT') return { label: 'Draft · Not Published', tone: 'neutral' };
  return { label: 'Being checked by our team', tone: 'partial' };
}

const STATUS_WORDS: Record<string, string> = {
  CONFIRMED_SIMULATED: 'Confirmed',
  REVIEW_PENDING: 'Not checked yet',
  UNDER_REVIEW: 'Being checked',
  VERIFIED: 'Checked by our team',
  CHECKED_AGAINST_SOURCE: 'Checked by our team',
  SUPPORTED: 'Supported by documents',
  PARTLY_VERIFIED: 'Partly checked',
  PARTIALLY_VERIFIED: 'Partly checked',
  UNRESOLVED_CHECK: 'Open question',
  OPEN_QUESTION: 'Open question',
  DISCREPANCY_IDENTIFIED: 'Does not match yet',
  'INDEPENDENTLY VERIFIED': 'Checked by our team',
};

/** A stored status code in ordinary words. */
export function plainStatus(raw?: string | null): string {
  const text = String(raw ?? '').trim();
  const known = STATUS_WORDS[text.toUpperCase()];
  if (known) return known;
  const words = /^[A-Z0-9_]+$/.test(text) ? text.replace(/_/g, ' ').toLowerCase() : text;
  return words ? words[0].toUpperCase() + words.slice(1) : 'Not set';
}

export function getFindingBadge(rawStatus?: string | null): StatusBadge {
  const s = String(rawStatus || 'REVIEW_PENDING').toUpperCase();
  if (s === 'VERIFIED' || s === 'SUPPORTED' || s === 'CHECKED_AGAINST_SOURCE') {
    return { label: s === 'VERIFIED' ? 'Checked by our team' : 'Supported by documents', tone: 'verified' };
  }
  if (s === 'PARTLY_VERIFIED' || s === 'PARTIALLY_VERIFIED') {
    return { label: 'Partly checked', tone: 'partial' };
  }
  if (s === 'UNRESOLVED_CHECK' || s === 'OPEN_QUESTION' || s === 'DISCREPANCY_IDENTIFIED') {
    return { label: 'Open question', tone: 'risk' };
  }
  return { label: 'Under Review', tone: 'neutral' };
}

export const CALCULATED_METRIC_LABELS: Array<{ code: string; key: string; label: string }> = [
  { code: 'CALC-01', key: 'revenue_growth_pct', label: 'Revenue Growth' },
  { code: 'CALC-02', key: 'cagr_pct', label: 'Historical CAGR' },
  { code: 'CALC-03', key: 'growth_potential_pct', label: 'Projected Growth Potential' },
  { code: 'CALC-04', key: 'ebitda_margin_pct', label: 'EBITDA Margin' },
  { code: 'CALC-05', key: 'net_profit_margin_pct', label: 'Net Profit Margin' },
  { code: 'CALC-06', key: 'break_even_revenue_inr', label: 'Break-Even Revenue' },
  { code: 'CALC-07', key: 'debt_to_equity_ratio', label: 'Debt-to-Equity Ratio' },
  { code: 'CALC-08', key: 'current_ratio', label: 'Current Ratio' },
  { code: 'CALC-09', key: 'dscr', label: 'DSCR' },
  { code: 'CALC-10', key: 'roi_pct', label: 'Projected ROI' },
  { code: 'CALC-11', key: 'irr_xirr_pct', label: 'Projected Annualized XIRR' },
  { code: 'CALC-12', key: 'payback_period_years', label: 'Payback Period' },
  { code: 'CALC-13', key: 'npv_inr', label: 'Net Present Value (NPV)' },
  { code: 'CALC-14', key: 'remaining_capital_requirement_inr', label: 'Remaining Capital Needed' },
];

export function formatCalculatedMetric(metric?: CalculatedMetricItem): {
  valueText: string;
  tone: BadgeTone;
  statusLabel: string;
} {
  if (!metric) return { valueText: 'Not yet computed', tone: 'neutral', statusLabel: 'Not computed' };
  if (metric.status === 'REDACTED_PRE_CONSENT') {
    return { valueText: 'Disclosed post-consent', tone: 'locked', statusLabel: 'Post-consent gated' };
  }
  if (metric.status === 'INSUFFICIENT_INPUTS') {
    return { valueText: 'Pending financial inputs', tone: 'neutral', statusLabel: 'Insufficient inputs' };
  }
  if (metric.status === 'INVALID_INPUTS') {
    return { valueText: 'Invalid inputs', tone: 'risk', statusLabel: 'Invalid inputs' };
  }
  if (metric.status === 'NOT_APPLICABLE') {
    return { valueText: 'Not applicable', tone: 'neutral', statusLabel: 'Not applicable' };
  }
  if (metric.value === null || metric.value === undefined || metric.value === '') {
    return { valueText: 'Pending financial inputs', tone: 'neutral', statusLabel: 'Unavailable' };
  }
  const num = Number(metric.value);
  if (metric.unit === 'INR' && Number.isFinite(num)) {
    return { valueText: formatINR(num), tone: 'verified', statusLabel: 'Computed' };
  }
  if (metric.unit === 'PERCENT') {
    return { valueText: `${metric.value}%`, tone: 'verified', statusLabel: 'Computed' };
  }
  if (metric.unit === 'RATIO') {
    return { valueText: `${metric.value}x`, tone: 'verified', statusLabel: 'Computed' };
  }
  if (metric.unit === 'YEARS') {
    return { valueText: `${metric.value} yrs`, tone: 'verified', statusLabel: 'Computed' };
  }
  return { valueText: String(metric.value), tone: 'verified', statusLabel: 'Computed' };
}

export function humanizeArrangement(code?: string | null): string {
  if (!code) return 'Not yet specified';
  if (code === 'NEED_GUIDANCE') return 'Not decided yet';
  return code
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

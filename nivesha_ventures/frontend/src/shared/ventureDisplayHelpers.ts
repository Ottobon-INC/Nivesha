import { getRestrictionLabel } from '../features/venture/universal/components/universalDisplayUtils';
import { formatINR } from './formatters';
import type {
  CalculatedMetricItem,
  FounderEvidenceClaimItem,
  MoneyINRField,
  RedactableMoneyINRField,
  VentureCard,
  VentureDetail,
} from './types';

export interface CalculatedMetricDescriptor {
  code: string;
  key: string;
  label: string;
}

export const CALCULATED_METRIC_CATALOG: CalculatedMetricDescriptor[] = [
  { code: 'CALC-01', key: 'revenue_growth_pct', label: 'Revenue Growth' },
  { code: 'CALC-02', key: 'cagr_pct', label: 'Historical CAGR' },
  { code: 'CALC-03', key: 'growth_potential_pct', label: 'Projected Growth Potential' },
  { code: 'CALC-04', key: 'ebitda_margin_pct', label: 'EBITDA Margin' },
  { code: 'CALC-05', key: 'net_profit_margin_pct', label: 'Net Profit Margin' },
  { code: 'CALC-06', key: 'break_even_revenue_inr', label: 'Break-Even Revenue' },
  { code: 'CALC-07', key: 'debt_to_equity_ratio', label: 'Debt-to-Equity Ratio' },
  { code: 'CALC-08', key: 'current_ratio', label: 'Current Ratio' },
  { code: 'CALC-09', key: 'dscr', label: 'Debt Service Coverage (DSCR)' },
  { code: 'CALC-10', key: 'roi_pct', label: 'Projected ROI' },
  { code: 'CALC-11', key: 'irr_xirr_pct', label: 'Annualized XIRR' },
  { code: 'CALC-12', key: 'payback_period_years', label: 'Payback Period' },
  { code: 'CALC-13', key: 'npv_inr', label: 'Net Present Value (NPV)' },
  { code: 'CALC-14', key: 'remaining_capital_requirement_inr', label: 'Remaining Capital Needed' },
];

export type MetricDisplayTone = 'verified' | 'partial' | 'risk' | 'locked' | 'neutral';

export interface FormattedMetricDisplay {
  valueText: string;
  statusLabel: string;
  tone: MetricDisplayTone;
  note: string;
}

const PLAIN_NUMERIC_RE = /^[+-]?\d+(?:\.\d+)?$/;
const INTERNATIONAL_GROUPED_RE = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const INDIAN_GROUPED_RE = /^[+-]?\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?$/;

/**
 * Strictly parse finite numbers or properly grouped Indian/international numeric strings.
 * Rejects malformed strings (e.g. "1,2,,3", "12abc", ""), booleans, NaN, and Infinity.
 */
export function parseStrictFormattedMoneyNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (
    !PLAIN_NUMERIC_RE.test(trimmed) &&
    !INTERNATIONAL_GROUPED_RE.test(trimmed) &&
    !INDIAN_GROUPED_RE.test(trimmed)
  ) {
    return null;
  }
  const num = Number(trimmed.replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
}

export function formatCalculatedMetricDisplay(
  metric: CalculatedMetricItem | undefined
): FormattedMetricDisplay {
  if (!metric) {
    return {
      valueText: 'Not Available',
      statusLabel: 'Not worked out yet',
      tone: 'neutral',
      note: 'Not worked out yet.',
    };
  }

  const note = Array.isArray(metric.assumptions) ? metric.assumptions.join(' · ') : '';

  if (metric.status === 'REDACTED_PRE_CONSENT') {
    const restriction = getRestrictionLabel(metric.confidentiality);
    const isReviewerRestricted =
      String(metric.confidentiality || '').trim().toUpperCase() === 'RESTRICTED_REVIEWER';
    return {
      valueText: isReviewerRestricted ? restriction.pill : 'Shared after approval',
      statusLabel: isReviewerRestricted ? 'Reviewer Restricted' : 'Not shown yet',
      tone: 'locked',
      note: note || restriction.note,
    };
  }

  if (metric.status === 'INSUFFICIENT_INPUTS') {
    return {
      valueText: 'Not enough information yet',
      statusLabel: 'Not enough information yet',
      tone: 'partial',
      note: note || 'Required inputs have not been supplied.',
    };
  }

  if (metric.status === 'INVALID_INPUTS') {
    return {
      valueText: 'Cannot be worked out yet',
      statusLabel: 'Figures need correcting',
      tone: 'risk',
      note: note || 'Supplied inputs cannot produce a valid metric.',
    };
  }

  if (metric.status === 'NOT_APPLICABLE') {
    return {
      valueText: 'Not Applicable',
      statusLabel: 'Not Applicable',
      tone: 'neutral',
      note: note || 'Not applicable for this venture structure.',
    };
  }

  if (metric.value === null || metric.value === undefined || metric.value === '') {
    return {
      valueText: 'Not enough information yet',
      statusLabel: 'Not enough information yet',
      tone: 'partial',
      note: note || 'Metric value unavailable.',
    };
  }

  const num = parseStrictFormattedMoneyNumber(metric.value);
  let valueText = String(metric.value);
  if (metric.unit === 'INR') {
    if (num === null) {
      return {
        valueText: 'Cannot be worked out yet',
        statusLabel: 'Figures need correcting',
        tone: 'risk',
        note: note || 'Supplied metric value is malformed.',
      };
    }
    valueText = formatINR(num);
  } else if (metric.unit === 'PERCENT') {
    valueText = `${metric.value}%`;
  } else if (metric.unit === 'RATIO') {
    valueText = `${metric.value}x`;
  } else if (metric.unit === 'YEARS') {
    valueText = `${metric.value} yrs`;
  }

  return {
    valueText,
    statusLabel: 'Computed',
    tone: 'verified',
    note,
  };
}

export function formatMoneyINRDisplay(field: MoneyINRField | RedactableMoneyINRField | null | undefined): string {
  if (!field || typeof field !== 'object') return 'Not Available';
  const st = String(field.status || '').toUpperCase();
  if (st === 'REDACTED_PRE_CONSENT') return 'Shared after approval';
  if (st === 'NOT_APPLICABLE') return field.na_reason ? `N/A (${field.na_reason})` : 'Not Applicable';
  if (st === 'PENDING_EVIDENCE') return 'Pending Evidence';
  if (st !== 'PROVIDED') {
    return 'Not Available';
  }
  const num = parseStrictFormattedMoneyNumber(field.value);
  return num !== null ? formatINR(num) : 'Not Available';
}

export interface NormalizedFounderClaim {
  id: string;
  label: string;
  note: string;
  source: string;
  reportingPeriod: string;
  confidentialityLevel: string;
  submissionStatus: 'SUBMITTED' | 'PENDING_EVIDENCE' | 'REDACTED_PRE_CONSENT';
  redacted: boolean;
}

export function extractFounderSubmittedClaims(
  venture: Partial<VentureDetail> | Partial<VentureCard> | null | undefined
): NormalizedFounderClaim[] {
  const rawClaims = (venture as VentureDetail | undefined)?.custom_answers?.founder_evidence?.claims;
  if (!Array.isArray(rawClaims)) return [];
  return rawClaims.map((c: FounderEvidenceClaimItem, idx: number) => {
    const rawSub = String(c.submission_status || c.status || 'SUBMITTED').toUpperCase();
    const isRedacted = Boolean(c.redacted) || rawSub === 'REDACTED_PRE_CONSENT';
    const submissionStatus: NormalizedFounderClaim['submissionStatus'] = isRedacted
      ? 'REDACTED_PRE_CONSENT'
      : rawSub === 'PENDING_EVIDENCE' || rawSub === 'UNRESOLVED_CHECK' || rawSub === 'OPEN_QUESTION'
        ? 'PENDING_EVIDENCE'
        : 'SUBMITTED';

    return {
      id: String(c.claim_id || c.claim_key || `claim-${idx}`),
      label: String(c.label || c.claim_key || `Founder Claim ${idx + 1}`),
      note: String(c.note || ''),
      source: isRedacted ? '' : String(c.source || ''),
      reportingPeriod: String(c.reporting_period || ''),
      confidentialityLevel: String(c.confidentiality_level || 'AUTHORIZED_INVESTOR'),
      submissionStatus,
      redacted: isRedacted,
    };
  });
}

export type ReviewerFindingStatus =
  | 'VERIFIED'
  | 'PARTIALLY_VERIFIED'
  | 'OPEN_QUESTION'
  | 'REVIEW_PENDING';

export type TrustTone = 'verified' | 'partial' | 'risk' | 'neutral';

export interface TrustBadgeSpec {
  status: string;
  label: string;
  pillText: string;
  tone: TrustTone;
  bg: string;
  color: string;
  border: string;
}

const TRUST_TONE_STYLES: Record<TrustTone, { bg: string; color: string; border: string }> = {
  verified: { bg: '#ecfdf5', color: '#15803d', border: '#b8deb9' },
  partial: { bg: '#fffbeb', color: '#b45309', border: '#f3d99e' },
  risk: { bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' },
  neutral: { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
};

export function getVentureVerificationBadge(rawStatus?: string | null): TrustBadgeSpec {
  const s = String(rawStatus || 'UNDER_REVIEW').toUpperCase();
  if (s === 'VERIFIED') {
    return {
      status: 'VERIFIED',
      label: 'Checked by Nivesha',
      pillText: '✓ Checked by Nivesha',
      tone: 'verified',
      ...TRUST_TONE_STYLES.verified,
    };
  }
  if (s === 'PARTIALLY_VERIFIED' || s === 'PARTLY_VERIFIED') {
    return {
      status: 'PARTIALLY_VERIFIED',
      label: 'Partly checked by Nivesha',
      pillText: 'Partly checked by Nivesha',
      tone: 'partial',
      ...TRUST_TONE_STYLES.partial,
    };
  }
  if (s === 'DRAFT') {
    return {
      status: 'DRAFT',
      label: 'Draft',
      pillText: 'Draft',
      tone: 'neutral',
      ...TRUST_TONE_STYLES.neutral,
    };
  }
  return {
    status: 'UNDER_REVIEW',
    label: 'Under review',
    pillText: 'Under review',
    tone: 'neutral',
    ...TRUST_TONE_STYLES.neutral,
  };
}

export function normalizeReviewerFindingStatus(rawStatus?: string | null): {
  status: ReviewerFindingStatus;
  label: string;
  tone: TrustTone;
} {
  const s = String(rawStatus || 'REVIEW_PENDING').toUpperCase();
  if (s === 'VERIFIED' || s === 'SUPPORTED' || s === 'CHECKED_AGAINST_SOURCE') {
    return { status: 'VERIFIED', label: 'Checked by Nivesha', tone: 'verified' };
  }
  if (s === 'PARTIALLY_VERIFIED' || s === 'PARTLY_VERIFIED') {
    return { status: 'PARTIALLY_VERIFIED', label: 'Partly checked', tone: 'partial' };
  }
  if (s === 'OPEN_QUESTION' || s === 'DISCREPANCY_IDENTIFIED') {
    return { status: 'OPEN_QUESTION', label: 'Open question', tone: 'risk' };
  }
  return { status: 'REVIEW_PENDING', label: 'Not yet reviewed', tone: 'neutral' };
}

export function getReviewerFindingBadge(
  finding?: { status?: string | null; finding?: string | null; details?: string | null } | null
): TrustBadgeSpec & { text: string } {
  const norm = normalizeReviewerFindingStatus(finding?.status);
  const defaultText =
    norm.status === 'VERIFIED'
      ? 'Checked against supporting records.'
      : norm.status === 'PARTIALLY_VERIFIED'
        ? 'Partly checked; follow-up items remain.'
        : norm.status === 'OPEN_QUESTION'
          ? 'Open question flagged by platform reviewer.'
          : 'Not yet reviewed by Nivesha';

  return {
    status: norm.status,
    label: norm.label,
    pillText: norm.label,
    tone: norm.tone,
    ...TRUST_TONE_STYLES[norm.tone],
    text: String(finding?.finding || finding?.details || '').trim() || defaultText,
  };
}

export function getFounderClaimBadge(claim: {
  redacted?: boolean;
  submissionStatus?: string;
}): TrustBadgeSpec & { subLabel?: string } {
  if (claim.redacted || claim.submissionStatus === 'REDACTED_PRE_CONSENT') {
    return {
      status: 'REDACTED_PRE_CONSENT',
      label: 'After approval',
      pillText: 'After approval',
      tone: 'partial',
      ...TRUST_TONE_STYLES.partial,
    };
  }
  return {
    status: claim.submissionStatus || 'SUBMITTED',
    label: 'Founder-reported',
    pillText: 'Founder-reported',
    subLabel: claim.submissionStatus === 'PENDING_EVIDENCE' ? 'Pending evidence' : undefined,
    tone: 'neutral',
    ...TRUST_TONE_STYLES.neutral,
  };
}

export function resolveStorySectionText(
  story: Record<string, any>,
  key: string,
  fallback: string
): string {
  const direct = story?.[key];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const structured = story?.structured_summaries?.[key];
  const narrative = story?.founder_narratives?.[key];
  if (structured || narrative) {
    return [structured, narrative ? `Founder Note: ${narrative}` : ''].filter(Boolean).join('\n\n');
  }
  return fallback;
}

export type ProvenanceKind =
  | 'FOUNDER_REPORTED'
  | 'CHECKED'
  | 'PARTLY_CHECKED'
  | 'CALCULATED'
  | 'PROJECTION'
  | 'MISSING'
  | 'RESTRICTED';

export interface ProvenanceBadgeSpec {
  kind: ProvenanceKind;
  label: string;
  tone: TrustTone | 'locked';
  bg: string;
  color: string;
  border: string;
}

export function getProvenanceBadge(kind: ProvenanceKind): ProvenanceBadgeSpec {
  if (kind === 'CHECKED') {
    const v = getVentureVerificationBadge('VERIFIED');
    return { kind, label: v.label, tone: v.tone, bg: v.bg, color: v.color, border: v.border };
  }
  if (kind === 'PARTLY_CHECKED') {
    const p = normalizeReviewerFindingStatus('PARTIALLY_VERIFIED');
    return { kind, label: p.label, tone: p.tone, ...TRUST_TONE_STYLES.partial };
  }
  if (kind === 'CALCULATED') {
    return { kind, label: 'Calculated', tone: 'verified', ...TRUST_TONE_STYLES.verified };
  }
  if (kind === 'PROJECTION') {
    return { kind, label: 'Projection', tone: 'partial', ...TRUST_TONE_STYLES.partial };
  }
  if (kind === 'RESTRICTED') {
    return {
      kind,
      label: 'Shared after approval',
      tone: 'locked',
      bg: '#fff7ed',
      color: '#9a3412',
      border: '#fed7aa',
    };
  }
  if (kind === 'MISSING') {
    return { kind, label: 'Missing', tone: 'neutral', ...TRUST_TONE_STYLES.neutral };
  }
  return { kind: 'FOUNDER_REPORTED', label: 'Founder-reported', tone: 'neutral', ...TRUST_TONE_STYLES.neutral };
}

export type ResolvedFieldState = 'available' | 'missing' | 'not_applicable' | 'restricted';

export interface ResolvedMoneyDisplay {
  state: ResolvedFieldState;
  displayText: string;
  numericValue: number | null;
  provenance: ProvenanceBadgeSpec;
  naReason?: string | null;
}

/** Resolve a MoneyINRField cleanly without fabricating defaults for missing or restricted values. */
export function resolveMoneyFieldDisplay(
  field: MoneyINRField | RedactableMoneyINRField | null | undefined,
  options?: { isProjection?: boolean }
): ResolvedMoneyDisplay {
  if (!field || typeof field !== 'object') {
    return {
      state: 'missing',
      displayText: 'Not Available',
      numericValue: null,
      provenance: getProvenanceBadge('MISSING'),
    };
  }

  const st = String(field.status || '').toUpperCase();
  if (st === 'REDACTED_PRE_CONSENT') {
    return {
      state: 'restricted',
      displayText: 'Shared after approval',
      numericValue: null,
      provenance: getProvenanceBadge('RESTRICTED'),
    };
  }
  if (st === 'NOT_APPLICABLE') {
    return {
      state: 'not_applicable',
      displayText: field.na_reason ? `N/A (${field.na_reason})` : 'Not Applicable',
      numericValue: null,
      naReason: field.na_reason ?? null,
      provenance: getProvenanceBadge('FOUNDER_REPORTED'),
    };
  }
  if (st === 'PENDING_EVIDENCE' || st === 'NOT_AVAILABLE') {
    return {
      state: 'missing',
      displayText: st === 'PENDING_EVIDENCE' ? 'Pending Evidence' : 'Not Available',
      numericValue: null,
      provenance: getProvenanceBadge('MISSING'),
    };
  }

  if (st === 'PROVIDED') {
    const num = parseStrictFormattedMoneyNumber(field.value);
    if (num === null) {
      return {
        state: 'missing',
        displayText: 'Not Available',
        numericValue: null,
        provenance: getProvenanceBadge('MISSING'),
      };
    }
    return {
      state: 'available',
      displayText: formatINR(num),
      numericValue: num,
      provenance: getProvenanceBadge(options?.isProjection ? 'PROJECTION' : 'FOUNDER_REPORTED'),
    };
  }

  return {
    state: 'missing',
    displayText: 'Not Available',
    numericValue: null,
    provenance: getProvenanceBadge('MISSING'),
  };
}

/** Preserve real boolean false vs missing null/undefined. */
export function resolveBooleanStateDisplay(
  val: boolean | null | undefined,
  labels?: { trueLabel?: string; falseLabel?: string; nullLabel?: string }
): { state: 'available' | 'missing'; label: string } {
  if (val === true) {
    return { state: 'available', label: labels?.trueLabel ?? 'Yes' };
  }
  if (val === false) {
    return { state: 'available', label: labels?.falseLabel ?? 'No' };
  }
  return { state: 'missing', label: labels?.nullLabel ?? 'Not Disclosed' };
}

/** Format numeric INR amounts safely; returns explicit missing label when null/non-finite. */
export function formatOptionalINR(
  value: number | null | undefined,
  missingLabel: string = 'Not Available'
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return missingLabel;
  }
  return formatINR(value);
}

/**
 * Return true when a venture explicitly carries `schema_version: "2.0"` on one of its
 * founder data containers (`operating_track_record`, `growth_plan`, `continuity_plan`, or `custom_answers`).
 *
 * Note: `calculated_metrics.schema_version` is the backend metrics-envelope version and
 * must never be used to decide the founder data format.
 */
export function isCanonicalV2Venture(
  venture: Partial<VentureDetail> | Partial<VentureCard> | null | undefined
): boolean {
  if (!venture) return false;
  const vDetail = venture as Partial<VentureDetail>;
  return Boolean(
    venture.operating_track_record?.schema_version === '2.0' ||
    venture.growth_plan?.schema_version === '2.0' ||
    venture.continuity_plan?.schema_version === '2.0' ||
    vDetail.custom_answers?.schema_version === '2.0'
  );
}

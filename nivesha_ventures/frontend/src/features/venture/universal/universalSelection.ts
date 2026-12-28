import { formatINR } from '../../../shared/formatters';
import type { VentureDetail } from '../../../shared/types';
import type { MyMoneySimulationOutput, RevenueChannelStatus } from './universalTypes';

export interface SelectableParticipationOption {
  kind: 'UNIT' | 'AMOUNT';
  key: string;
  units: number | null;
  amountINR: number;
  label: string;
}

const FILM_SECTOR_REGEX = /film|cinema|motion picture|creative media|entertainment/i;

/**
 * Determine whether a venture routes to the film-sector universal PDP pilot in Track T Part 2A.
 * Part 2B switches remaining sectors to the universal PDP.
 */
export function isFilmSector(v: VentureDetail | null | undefined): boolean {
  return Boolean(
    v &&
      (FILM_SECTOR_REGEX.test(v.sector || '') ||
        (v as { custom_answers?: { business_type?: string } }).custom_answers?.business_type ===
          'FILM_ENTERTAINMENT')
  );
}

/**
 * Pure helper computing selectable participation presets strictly from validated model bounds
 * and confirmed unit availability (`never` falling back to `totalUnits` or invented midpoints).
 */
export function getSelectableParticipationOptions(
  bounds: MyMoneySimulationOutput['bounds'],
  calculationEnabled: boolean
): SelectableParticipationOption[] {
  if (!calculationEnabled) {
    return [];
  }

  const hasValidBounds =
    bounds.capitalTargetINR !== null &&
    Number.isFinite(bounds.capitalTargetINR) &&
    bounds.capitalTargetINR > 0 &&
    bounds.minINR !== null &&
    Number.isFinite(bounds.minINR) &&
    bounds.maxINR !== null &&
    Number.isFinite(bounds.maxINR) &&
    bounds.minINR > 0 &&
    bounds.minINR <= bounds.maxINR &&
    bounds.maxINR <= bounds.capitalTargetINR;

  if (
    bounds.unitPriceINR !== null &&
    Number.isFinite(bounds.unitPriceINR) &&
    bounds.unitPriceINR > 0
  ) {
    const unitPrice = bounds.unitPriceINR;
    const avail = bounds.availableUnits;
    if (
      typeof avail !== 'number' ||
      !Number.isFinite(avail) ||
      !Number.isInteger(avail) ||
      avail < 1
    ) {
      return [];
    }

    const isAllowedUnit = (u: number): boolean => {
      if (!Number.isInteger(u) || u < 1 || u > avail) return false;
      const amount = u * unitPrice;
      if (!Number.isFinite(amount) || amount <= 0) return false;
      if (hasValidBounds) {
        if (amount < bounds.minINR! || amount > bounds.maxINR!) return false;
      }
      return true;
    };

    const presetCounts = [1, 2, 4, 8].filter(isAllowedUnit);
    if (presetCounts.length === 0) {
      const scanLimit = Math.min(avail, 1000);
      for (let u = 1; u <= scanLimit; u++) {
        if (isAllowedUnit(u)) {
          presetCounts.push(u);
          break;
        }
      }
    }

    return presetCounts.map((u) => {
      const amt = u * unitPrice;
      return {
        kind: 'UNIT',
        key: `u-${u}`,
        units: u,
        amountINR: amt,
        label: formatINR(amt),
      };
    });
  }

  if (!hasValidBounds) {
    return [];
  }

  const minAmt = bounds.minINR!;
  const maxAmt = bounds.maxINR!;
  const candidates =
    maxAmt === minAmt
      ? [minAmt]
      : [minAmt, Math.round((minAmt + maxAmt) / 2), maxAmt];

  const seen = new Set<number>();
  const out: SelectableParticipationOption[] = [];
  for (const amt of candidates) {
    if (!Number.isFinite(amt) || amt < minAmt || amt > maxAmt || seen.has(amt)) continue;
    seen.add(amt);
    out.push({
      kind: 'AMOUNT',
      key: `amt-${amt}`,
      units: null,
      amountINR: amt,
      label: formatINR(amt),
    });
  }
  return out;
}

const CANONICAL_REVENUE_STATUSES = new Set<RevenueChannelStatus>([
  'VERIFIED',
  'SIGNED',
  'ACTIVE',
  'PLANNED',
  'IN_DISCUSSION',
  'UNVERIFIED',
  'UNSIGNED',
  'INACTIVE',
  'UNKNOWN',
]);

/**
 * Normalize a canonical revenue channel status or legacy label string, checking negatives
 * (`unverified`, `not verified`, `unsigned`, `non-binding`, `inactive`) strictly before positives.
 */
export function normalizeRevenueChannelStatus(rawStatus: unknown): RevenueChannelStatus {
  if (typeof rawStatus !== 'string' || !rawStatus.trim()) {
    return 'UNKNOWN';
  }
  const trimmed = rawStatus.trim();
  const enumCandidate = trimmed.toUpperCase().replace(/[\s-]+/g, '_') as RevenueChannelStatus;
  if (CANONICAL_REVENUE_STATUSES.has(enumCandidate)) {
    return enumCandidate;
  }

  const lower = trimmed.toLowerCase();
  // Negative / unconfirmed forms MUST be checked before positive words.
  if (/\bunverified\b/.test(lower) || /\bnot\s+verified\b/.test(lower)) {
    return 'UNVERIFIED';
  }
  if (/\bunsigned\b/.test(lower) || /\bnot\s+signed\b/.test(lower)) {
    return 'UNSIGNED';
  }
  if (/\binactive\b/.test(lower) || /\bnot\s+active\b/.test(lower)) {
    return 'INACTIVE';
  }
  if (/\bnon[-\s]?binding\b/.test(lower)) {
    return 'PLANNED';
  }
  if (/\bearly\s+talks\b/.test(lower) || /\bin\s+discussion\b/.test(lower) || /\bunconfirmed\b/.test(lower)) {
    return 'IN_DISCUSSION';
  }
  if (/\bplanned\b/.test(lower) || /\bprojected\b/.test(lower) || /\bloi\b/.test(lower)) {
    return 'PLANNED';
  }

  // Exact positive words only after negative checks pass.
  if (/\bverified\b/.test(lower)) {
    return 'VERIFIED';
  }
  if (/\bsigned\b/.test(lower)) {
    return 'SIGNED';
  }
  if (/\bactive\b/.test(lower)) {
    return 'ACTIVE';
  }

  return 'UNKNOWN';
}

/**
 * Shared guard for UI actions rendered inside Preview Mode.
 * Returns false (and never invokes the callback) when `isPreviewMode` is true.
 */
export function runPreviewSafeAction(isPreviewMode: boolean, action: () => void): boolean {
  if (isPreviewMode) {
    return false;
  }
  action();
  return true;
}

export function getShareButtonState(isPreviewMode: boolean, copiedShare: boolean): {
  disabled: boolean;
  label: string;
} {
  if (isPreviewMode) {
    return { disabled: true, label: 'Sharing disabled in preview' };
  }
  return { disabled: false, label: copiedShare ? 'Copied' : 'Share' };
}

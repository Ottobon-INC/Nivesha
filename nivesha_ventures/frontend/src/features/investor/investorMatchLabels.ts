import type { MatchOutcome } from '../../shared/types';

/** Maps a structured recommendation outcome to a qualitative investor-facing label. */
export function getRecommendationFitLabel(outcome: MatchOutcome | string | null | undefined): string {
  if (outcome === 'POTENTIALLY_SUITABLE') return 'Potential fit';
  if (outcome === 'NEEDS_MORE_INFORMATION') return 'More information needed';
  return 'Under review';
}

export function getRecommendationFitToneColor(outcome: MatchOutcome | string | null | undefined): string {
  if (outcome === 'POTENTIALLY_SUITABLE') return '#15803d';
  if (outcome === 'NEEDS_MORE_INFORMATION') return '#b45309';
  return '#475569';
}

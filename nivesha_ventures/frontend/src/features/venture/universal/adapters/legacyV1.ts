import type { VentureDetail } from '../../../../shared/types';
import { getProvenanceBadge, isCanonicalV2Venture } from '../../../../shared/ventureDisplayHelpers';
import {
  formatLegacyMappedValue,
  isLegacyEntryBlocked,
  isLegacySectionBlocked,
  LEGACY_FIELD_MAP,
  resolveFirstPresentEntrySource,
  type LegacySectionNumber,
} from '../legacyFieldMap';
import type {
  LegacyPerformanceSnapshot,
  LegacySnapshotBlock,
  MyMoneySimulationOutput,
  RevenueEcosystemData,
  UseOfFundsData,
} from '../universalTypes';
import { normalizeRevenueChannelStatus } from '../universalSelection';
import {
  extractInvestorBenefits,
  formatBoundsLabel,
  makeDisabledMyMoney,
  MY_MONEY_DISCLAIMER,
  resolveTicketBounds,
} from './sharedAdapterHelpers';

const S9_CANONICAL_BLOCKS = [
  'growth_plan.market_model.revenue_breakdown',
  'arrangement_details.planned_revenue_channels',
] as const;

const S6_CANONICAL_BLOCKS = [
  'arrangement_details.capital_and_valuation.capital_allocation_items',
] as const;

function collectMappedSnapshotItems(
  venture: VentureDetail,
  section: LegacySectionNumber,
  opts?: {
    dedupeValuesLower?: ReadonlySet<string>;
    dedupeLabelsLower?: ReadonlySet<string>;
  }
): LegacySnapshotBlock | null {
  if (isCanonicalV2Venture(venture)) return null;
  const items: Array<{ label: string; value: string }> = [];

  for (const entry of LEGACY_FIELD_MAP) {
    if (entry.section !== section) continue;
    if ((entry.renderMode ?? 'SNAPSHOT') !== 'SNAPSHOT') continue;
    if (isLegacyEntryBlocked(venture, entry)) continue;

    const resolved = resolveFirstPresentEntrySource(venture, entry);
    if (!resolved) continue;
    const { record, key: resolvedKey } = resolved;

    const formatted = formatLegacyMappedValue(entry.format, record[resolvedKey]);
    if (formatted === null) continue;

    let displayValue = formatted;
    if (entry.suffixKey && entry.suffixKey in record) {
      const suffix = formatLegacyMappedValue('TEXT', record[entry.suffixKey]);
      if (suffix) {
        displayValue = `${formatted} (${suffix})`;
      }
    }

    let displayLabel = entry.label;
    if (entry.labelKey && entry.labelKey in record) {
      const override = formatLegacyMappedValue('TEXT', record[entry.labelKey]);
      if (override) {
        displayLabel = override;
      }
    }

    if (
      opts?.dedupeValuesLower?.has(displayValue.toLowerCase()) ||
      ((resolvedKey === 'offered_interest_rate' || resolvedKey === 'interest_rate') &&
        opts?.dedupeLabelsLower?.has('stated annual rate')) ||
      (resolvedKey === 'tenure_months' && opts?.dedupeLabelsLower?.has('tenure')) ||
      (resolvedKey === 'total_units' && opts?.dedupeLabelsLower?.has('total issued units')) ||
      (resolvedKey === 'unit_price' && opts?.dedupeLabelsLower?.has('unit price'))
    ) {
      continue;
    }

    items.push({ label: displayLabel, value: displayValue });
  }

  if (items.length === 0) return null;
  return { label: 'Founder-reported legacy snapshot', items };
}

/**
 * Legacy v1.0 performance snapshot for Section 3 (allowlisted keys only, non-v2 only).
 */
export function extractLegacyPerformanceSnapshot(
  venture: VentureDetail
): LegacyPerformanceSnapshot | null {
  return collectMappedSnapshotItems(venture, 3);
}

/**
 * Legacy v1.0 market & growth snapshot for Section 4 (allowlisted keys only, non-v2 only).
 */
export function extractLegacyMarketSnapshot(
  venture: VentureDetail
): LegacySnapshotBlock | null {
  return collectMappedSnapshotItems(venture, 4);
}

/**
 * Legacy v1.0 revenue channels & snapshot for Section 9 (allowlisted keys only, non-v2 only).
 */
export function extractLegacyRevenueSnapshot(venture: VentureDetail): {
  channels: RevenueEcosystemData['plannedChannels'];
  snapshot: LegacySnapshotBlock | null;
} {
  if (isCanonicalV2Venture(venture)) return { channels: [], snapshot: null };
  if (isLegacySectionBlocked(venture, S9_CANONICAL_BLOCKS)) {
    return { channels: [], snapshot: null };
  }

  const gp = (venture.growth_plan || {}) as Record<string, unknown>;
  const otr = (venture.operating_track_record || {}) as Record<string, unknown>;
  const channels: RevenueEcosystemData['plannedChannels'] = [];
  const founderProv = getProvenanceBadge('FOUNDER_REPORTED');

  const theatricalText = formatLegacyMappedValue('TEXT', gp.theatrical_release_window);
  if (theatricalText) {
    const statusLabel = 'Planned Window';
    channels.push({
      id: 'theatrical',
      title: 'Theatrical Box Office',
      detail: `Planned window: ${theatricalText}`,
      statusLabel,
      status: normalizeRevenueChannelStatus(statusLabel),
      provenance: founderProv,
    });
  }
  const ottText = formatLegacyMappedValue('TEXT', gp.satellite_ott_strategy);
  if (ottText) {
    const statusLabel = 'Early Talks · Unconfirmed';
    channels.push({
      id: 'ott',
      title: 'OTT & Satellite Rights',
      detail: ottText,
      statusLabel,
      status: normalizeRevenueChannelStatus(statusLabel),
      provenance: founderProv,
    });
  }
  const musicText = formatLegacyMappedValue('TEXT', gp.music_rights_valuation);
  if (musicText) {
    const statusLabel = 'Projected Value';
    channels.push({
      id: 'music',
      title: 'Audio & Music Rights',
      detail: musicText,
      statusLabel,
      status: normalizeRevenueChannelStatus(statusLabel),
      provenance: founderProv,
    });
  }
  const loiText = formatLegacyMappedValue('TEXT', otr.distribution_loi);
  if (loiText) {
    const statusLabel = 'Non-Binding LOI';
    channels.push({
      id: 'distribution-loi',
      title: 'Regional Distribution LOI',
      detail: loiText,
      statusLabel,
      status: normalizeRevenueChannelStatus(statusLabel),
      provenance: founderProv,
    });
  }

  return {
    channels,
    snapshot: collectMappedSnapshotItems(venture, 9),
  };
}

/**
 * Legacy v1.0 capital requirement narrative snapshot for Section 5 (non-v2 only).
 */
export function extractLegacyCapitalSnapshot(venture: VentureDetail): LegacySnapshotBlock | null {
  return collectMappedSnapshotItems(venture, 5);
}

/**
 * Legacy v1.0 participation / arrangement terms snapshot for Section 7 (non-v2 only).
 * Avoids repeating fields already displayed in `existingSummaryLines`.
 */
export function extractLegacyArrangementSnapshot(
  venture: VentureDetail,
  existingSummaryLines: MyMoneySimulationOutput['summaryLines']
): LegacySnapshotBlock | null {
  const dedupeLabelsLower = new Set(existingSummaryLines.map((l) => l.label.toLowerCase()));
  const dedupeValuesLower = new Set(existingSummaryLines.map((l) => l.value.toLowerCase()));
  return collectMappedSnapshotItems(venture, 7, { dedupeValuesLower, dedupeLabelsLower });
}

/**
 * Legacy v1.0 execution & track-record snapshot for Section 11 (non-v2 only).
 */
export function extractLegacyTeamSnapshot(venture: VentureDetail): LegacySnapshotBlock | null {
  return collectMappedSnapshotItems(venture, 11);
}

/**
 * Legacy v1.0 readiness / operational asset snapshot for Section 12 (non-v2 only).
 */
export function extractLegacyReadinessSnapshot(venture: VentureDetail): LegacySnapshotBlock | null {
  return collectMappedSnapshotItems(venture, 12);
}

/**
 * Legacy v1.0 investor rights & security snapshot for Section 13 (non-v2 only).
 */
export function extractLegacyRightsSnapshot(venture: VentureDetail): LegacySnapshotBlock | null {
  return collectMappedSnapshotItems(venture, 13);
}

/**
 * Legacy v1.0 risks & evidence snapshot for Section 14 (non-v2 only).
 */
export function extractLegacyTrustSnapshot(venture: VentureDetail): LegacySnapshotBlock | null {
  return collectMappedSnapshotItems(venture, 14);
}

/**
 * Cleans legacy `use_of_capital` fragment labels without rewriting founder wording.
 */
export function cleanLegacyAllocationLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withoutConnector = trimmed
    .replace(/^(?:(?:as\s+well\s+as|and|plus)(?=\s|$)|&)\s*/i, '')
    .trim();
  const withoutTrailingPunct = withoutConnector.replace(/[,;.:]+\s*$/, '').trim();
  if (!withoutTrailingPunct) return '';
  return withoutTrailingPunct.charAt(0).toUpperCase() + withoutTrailingPunct.slice(1);
}

const RESIDUAL_STOPWORDS: ReadonlySet<string> = new Set([
  'the',
  'of',
  'for',
  'into',
  'to',
  'in',
  'on',
  'at',
  'by',
  'from',
  'a',
  'an',
  'all',
  'its',
  'our',
  'and',
  'plus',
  'with',
]);

/**
 * Evaluates a residual narrative fragment left after removing parsed `(₹X)` allocation items:
 * keeps it only when removing connectors, punctuation, currency amounts, and standalone
 * numbers/percentages still leaves at least one non-stopword word of 3+ letters, then cleans
 * it with `cleanLegacyAllocationLabel`.
 */
export function cleanLegacyUseResidualFragment(rawResidual: string): string | null {
  const withoutConnectorsPunctNumbers = rawResidual
    .replace(/₹\s*[\d,.]+(?:\s*(?:l|lakhs?|cr|crores?|k|m))?/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?%?/g, ' ')
    .replace(/\b(?:as\s+well\s+as|and|plus|with)\b/gi, ' ')
    .replace(/[,;.:&+()%]+/g, ' ');

  const words = withoutConnectorsPunctNumbers.match(/[A-Za-z]{3,}/g) || [];
  const hasMeaningfulWord = words.some((w) => !RESIDUAL_STOPWORDS.has(w.toLowerCase()));
  if (!hasMeaningfulWord) return null;

  let normalized = rawResidual.replace(/\s+/g, ' ').trim();
  let previous = '';
  while (normalized !== previous) {
    previous = normalized;
    normalized = normalized
      .replace(/^[,;.:&+]+\s*/, '')
      .replace(/^(?:as\s+well\s+as|and|plus|with)(?=\s|$)\s*/i, '')
      .replace(/\s*[,;.:&+]+$/, '')
      .trim();
  }

  const cleaned = cleanLegacyAllocationLabel(normalized);
  return cleaned || null;
}

function extractResidualUseOfCapitalNote(
  rawUse: string,
  matchedSpans: Array<{ start: number; end: number }>
): string | null {
  if (matchedSpans.length === 0) return null;
  let residual = '';
  let cursor = 0;
  for (const span of matchedSpans) {
    residual += rawUse.slice(cursor, span.start) + ' ';
    cursor = span.end;
  }
  residual += rawUse.slice(cursor);
  return cleanLegacyUseResidualFragment(residual);
}

/**
 * Parses legacy `use_of_capital` strings like `"Item (₹40L), Item 2 (₹20Cr)"` plus any
 * meaningful residual narrative (>= 3 words) left after removing parsed items.
 */
export function parseLegacyUseOfCapitalWithResidual(venture: VentureDetail): {
  items: UseOfFundsData['allocationItems'];
  residualNote: string | null;
} {
  if (isCanonicalV2Venture(venture)) return { items: [], residualNote: null };
  if (isLegacySectionBlocked(venture, S6_CANONICAL_BLOCKS)) {
    return { items: [], residualNote: null };
  }
  const capVal = venture.arrangement_details?.capital_and_valuation;
  if (capVal?.partial_funding_redacted || capVal?.deployment_milestones_redacted) {
    return { items: [], residualNote: null };
  }

  const arr = (venture.arrangement_details || {}) as Record<string, unknown>;
  const story = (venture.venture_story || {}) as Record<string, unknown>;
  const rawUse =
    formatLegacyMappedValue('TEXT', arr.use_of_capital) ??
    formatLegacyMappedValue('TEXT', capVal?.use_of_proceeds_summary) ??
    formatLegacyMappedValue('TEXT', story.use_of_capital) ??
    '';
  if (!rawUse) return { items: [], residualNote: null };

  const parsed: UseOfFundsData['allocationItems'] = [];
  const matchedSpans: Array<{ start: number; end: number }> = [];
  const parenRegex = /([^,;()]+?)\s*\((₹[^)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRegex.exec(rawUse)) !== null) {
    const label = cleanLegacyAllocationLabel(match[1]);
    const amountText = match[2].trim();
    if (label && amountText) {
      matchedSpans.push({ start: match.index, end: match.index + match[0].length });
      parsed.push({
        item: label,
        category: 'LEGACY_REPORTED',
        amountINR: null,
        amountDisplay: amountText,
      });
    }
  }

  return {
    items: parsed,
    residualNote: parsed.length > 0 ? extractResidualUseOfCapitalNote(rawUse, matchedSpans) : null,
  };
}

export function parseLegacyUseOfCapitalItems(
  venture: VentureDetail
): UseOfFundsData['allocationItems'] {
  return parseLegacyUseOfCapitalWithResidual(venture).items;
}

export function evaluateLegacyV1Arrangement(
  venture: VentureDetail,
  requestedAmountINR?: number | null
): MyMoneySimulationOutput {
  const bounds = resolveTicketBounds(venture, requestedAmountINR);
  const declaredProv = getProvenanceBadge('FOUNDER_REPORTED');
  const arr = (venture.arrangement_details || {}) as Record<string, unknown>;

  const summaryLines: MyMoneySimulationOutput['summaryLines'] = [
    { label: 'Ticket Range', value: formatBoundsLabel(bounds), provenance: declaredProv },
  ];

  const instrument = formatLegacyMappedValue('TEXT', arr.instrument);
  if (instrument) {
    summaryLines.push({ label: 'Reported Arrangement Type', value: instrument, provenance: declaredProv });
  }
  const returnProfile = formatLegacyMappedValue('TEXT', arr.expected_return_profile);
  if (returnProfile) {
    summaryLines.push({ label: 'Founder-reported legacy snapshot', value: returnProfile, provenance: declaredProv });
  }
  const tenure = formatLegacyMappedValue('TEXT', arr.tenure);
  if (tenure) {
    summaryLines.push({ label: 'Reported Tenure / Horizon', value: tenure, provenance: declaredProv });
  }
  const security = formatLegacyMappedValue('TEXT', arr.security_provided);
  if (security) {
    summaryLines.push({ label: 'Reported Security', value: security, provenance: declaredProv });
  }

  const out = makeDisabledMyMoney(
    'LEGACY_V1',
    venture,
    bounds,
    'Legacy narrative terms only — structured schedule pending founder disclosure',
    { summaryLines }
  );
  return {
    ...out,
    provenance: declaredProv,
    disclaimer: `${MY_MONEY_DISCLAIMER} Legacy text is displayed as-is and never converted into simulated cashflows.`,
    investorBenefits: extractInvestorBenefits(venture),
  };
}

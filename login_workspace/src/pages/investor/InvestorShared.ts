import type {
  Connection,
  MatchCase,
  RecommendedVentureMatch,
  VentureDetail,
} from '../../types/nivesha';

export type InvestorNavKey =
  | 'overview'
  | 'preferences'
  | 'explore'
  | 'interests'
  | 'conversations'
  | 'meetings';

export interface InvestorFocusTarget {
  tab: InvestorNavKey;
  ventureId?: string;
  connectionId?: string;
  meetingId?: string;
}

export function isAuthorizedInvestorConnection(conn: Connection): boolean {
  return (
    conn.status === 'CONNECTED' &&
    conn.investor_consent &&
    conn.founder_consent &&
    conn.reviewer_approved
  );
}

export function connectionStatusMeta(conn: Connection): {
  label: string;
  tone: 'verified' | 'partial' | 'risk';
} {
  if (isAuthorizedInvestorConnection(conn)) {
    return { label: 'Connected', tone: 'verified' };
  }
  if (conn.status === 'DECLINED') {
    return { label: 'Declined', tone: 'risk' };
  }
  if (!conn.founder_consent) {
    return { label: 'Pending Founder Consent', tone: 'partial' };
  }
  if (!conn.reviewer_approved) {
    return { label: 'Awaiting Nivesha Review', tone: 'partial' };
  }
  return { label: 'Pending Consent', tone: 'partial' };
}

function outcomePriority(outcome: MatchCase['outcome']): number {
  if (outcome === 'POTENTIALLY_SUITABLE') return 3;
  if (outcome === 'NEEDS_MORE_INFORMATION') return 2;
  return 1;
}

function stagePriority(stage: MatchCase['review_stage']): number {
  if (stage === 'APPROVED_FOR_FACILITATION') return 4;
  if (stage === 'APPOINTMENT_REQUESTED' || stage === 'APPOINTMENT_SCHEDULED') return 3;
  if (stage === 'AWAITING_REVIEW') return 2;
  return 1;
}

/**
 * Collapses duplicate MatchCase rows for the same venture into one authoritative entry.
 * Always prioritizes latest mandate_version and venture_version first so stale seeded duplicates
 * never override freshly recomputed preference matches.
 */
export function deduplicateMatchCasesByVenture(matches: MatchCase[]): {
  byVentureId: Map<string, MatchCase>;
  duplicateVentureIds: Set<string>;
} {
  const byVentureId = new Map<string, MatchCase>();
  const duplicateVentureIds = new Set<string>();

  for (const mc of matches) {
    const existing = byVentureId.get(mc.venture_id);
    if (!existing) {
      byVentureId.set(mc.venture_id, mc);
      continue;
    }
    duplicateVentureIds.add(mc.venture_id);

    const isNewerVersion =
      mc.mandate_version > existing.mandate_version ||
      (mc.mandate_version === existing.mandate_version &&
        mc.venture_version > existing.venture_version);
    const isSameVersion =
      mc.mandate_version === existing.mandate_version &&
      mc.venture_version === existing.venture_version;

    const mcScore = outcomePriority(mc.outcome) * 10 + stagePriority(mc.review_stage);
    const existingScore =
      outcomePriority(existing.outcome) * 10 + stagePriority(existing.review_stage);
    const mcTime = new Date(mc.updated_at || mc.created_at).getTime();
    const existingTime = new Date(existing.updated_at || existing.created_at).getTime();

    if (
      isNewerVersion ||
      (isSameVersion &&
        (mcScore > existingScore || (mcScore === existingScore && mcTime > existingTime)))
    ) {
      byVentureId.set(mc.venture_id, mc);
    }
  }

  return { byVentureId, duplicateVentureIds };
}

function hasRuleTradeOff(mc: MatchCase | undefined, ruleName: string): boolean {
  if (!mc) return false;
  if (Array.isArray(mc.rule_results)) {
    const rule = mc.rule_results.find((r) => r.rule === ruleName);
    if (rule) {
      return rule.result === 'TRADE_OFF' || rule.result === 'FAIL';
    }
  }
  if (ruleName === 'sector') {
    return (mc.trade_offs || []).some((t) => /outside standard target sectors/i.test(t));
  }
  return false;
}

export interface AuthoritativeRecommendation {
  venture: VentureDetail;
  outcome: 'POTENTIALLY_SUITABLE' | 'NEEDS_MORE_INFORMATION';
  matchScore: number | null;
  reviewStage: MatchCase['review_stage'] | null;
  hasSectorTradeOff: boolean;
  tradeOffs: string[];
  reasons: string[];
}

/**
 * Returns authoritative backend-recommended ventures, deduplicated per venture.
 * Never classifies UNSUITABLE ventures as recommended and excludes out-of-sector trade-offs
 * from aligned matches when backend rule_results flag a sector preference mismatch.
 */
export function selectAuthoritativeRecommendedVentures(
  ventures: VentureDetail[],
  recommendedMatches: RecommendedVentureMatch[],
  matches: MatchCase[],
): AuthoritativeRecommendation[] {
  const { byVentureId } = deduplicateMatchCasesByVenture(matches);
  const recByVenture = new Map<string, RecommendedVentureMatch>();

  for (const rec of recommendedMatches) {
    if (rec.outcome === 'UNSUITABLE') continue;
    if (!recByVenture.has(rec.venture_id)) {
      recByVenture.set(rec.venture_id, rec);
    }
  }

  const alignedResults: AuthoritativeRecommendation[] = [];
  const seen = new Set<string>();

  for (const venture of ventures) {
    if (seen.has(venture.id)) continue;
    const mc = byVentureId.get(venture.id);
    const rec = recByVenture.get(venture.id);

    if (mc && mc.outcome === 'UNSUITABLE') continue;

    const outcome = mc?.outcome ?? rec?.outcome;
    if (outcome !== 'POTENTIALLY_SUITABLE' && outcome !== 'NEEDS_MORE_INFORMATION') {
      continue;
    }

    const sectorTradeOff = hasRuleTradeOff(mc, 'sector');
    // Respect investor's selected target_sectors from Investment Preferences:
    // out-of-sector ventures remain browsable in Explore -> All Ventures, not Relevant/Recommended.
    if (sectorTradeOff) {
      continue;
    }

    seen.add(venture.id);
    alignedResults.push({
      venture,
      outcome,
      matchScore: rec ? Math.round(rec.match_score) : null,
      reviewStage: mc?.review_stage ?? null,
      hasSectorTradeOff: false,
      tradeOffs: mc?.trade_offs || [],
      reasons:
        (rec?.recommendation_reasons?.length ? rec.recommendation_reasons : mc?.compatibility_reasons) ||
        [],
    });
  }

  alignedResults.sort((a, b) => {
    const oA = a.outcome === 'POTENTIALLY_SUITABLE' ? 1 : 0;
    const oB = b.outcome === 'POTENTIALLY_SUITABLE' ? 1 : 0;
    if (oA !== oB) return oB - oA;
    return (b.matchScore ?? -1) - (a.matchScore ?? -1);
  });

  return alignedResults;
}

import type {
  CalculatedMetricItem,
  CapitalAndValuationData,
  VentureDetail,
} from '../../../shared/types';
import { formatINR } from '../../../shared/formatters';
import {
  extractFounderSubmittedClaims,
  formatCalculatedMetricDisplay,
  getFounderClaimBadge,
  getProvenanceBadge,
  getReviewerFindingBadge,
  getVentureVerificationBadge,
  isCanonicalV2Venture,
  parseStrictFormattedMoneyNumber,
  resolveBooleanStateDisplay,
  resolveMoneyFieldDisplay,
  resolveStorySectionText,
} from '../../../shared/ventureDisplayHelpers';
import { evaluateDebtParticipation } from './adapters/debt';
import { evaluateEquityParticipation } from './adapters/equity';
import { evaluateHybridParticipation } from './adapters/hybrid';
import {
  evaluateLegacyV1Arrangement,
  extractLegacyArrangementSnapshot,
  extractLegacyCapitalSnapshot,
  extractLegacyMarketSnapshot,
  extractLegacyPerformanceSnapshot,
  extractLegacyReadinessSnapshot,
  extractLegacyRevenueSnapshot,
  extractLegacyRightsSnapshot,
  extractLegacyTeamSnapshot,
  extractLegacyTrustSnapshot,
  parseLegacyUseOfCapitalWithResidual,
} from './adapters/legacyV1';
import {
  isLegacySectionBlocked,
  RESTRICTED_REVIEWER_SUBKEYS,
} from './legacyFieldMap';
import {
  evaluatePartialBuyoutParticipation,
} from './adapters/partialBuyout';
import { evaluateRevenueShareParticipation } from './adapters/revenueShare';
import { isRedactedValue, makeDisabledMyMoney, resolveTicketBounds } from './adapters/sharedAdapterHelpers';
import { evaluateUnitsParticipation, isUnitModeEligible } from './adapters/units';
import { getRestrictionLabel } from './components/universalDisplayUtils';
import { normalizeRevenueChannelStatus } from './universalSelection';
import type {
  BuildUniversalVentureOptions,
  BusinessPerformanceData,
  BusinessReadinessData,
  CapitalCompositionData,
  ConnectWithFounderData,
  FollowYourMoneyData,
  FounderAndTeamData,
  FounderEvidenceClaimView,
  GalleryMediaItem,
  EntityDetailsData,
  EntityIdentifierField,
  InvestorCompatibilityData,
  InvestorRightsAndExitData,
  MarketAndGrowthData,
  MyMoneySimulationOutput,
  ReturnsAndDownsideData,
  RevenueEcosystemData,
  SectionStatus,
  TrustEvidenceAndRisksData,
  UniversalChapterKey,
  UniversalSectionEnvelope,
  UniversalVentureViewModel,
  UseOfFundsData,
  VentureOverviewData,
} from './universalTypes';
import { getFounderDisplay, isFounderVisible } from '../../../shared/founderIdentity';

const MAX_GALLERY_IMAGES = 6;

function asRecord(val: unknown): Record<string, any> {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, any>)
    : {};
}

/**
 * Defense-in-depth mirror of backend `strip_restricted_reviewer_subfields`:
 * recursively strips internal reviewer keys at every depth before model extraction.
 */
function stripRestrictedReviewerSubfieldsDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripRestrictedReviewerSubfieldsDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (RESTRICTED_REVIEWER_SUBKEYS.has(k.trim().toLowerCase())) {
        continue;
      }
      out[k] = stripRestrictedReviewerSubfieldsDeep(v);
    }
    return out as T;
  }
  return value;
}

const OUTCOME_LABELS: Record<string, string> = {
  POTENTIALLY_SUITABLE: 'Potentially Suitable',
  UNSUITABLE: 'Unsuitable (Mandatory Mismatch)',
  NEEDS_MORE_INFORMATION: 'Needs More Information',
};

function normalizeArrangementTag(raw: string | undefined | null): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[\s-]+/g, '_')
    .trim();
}

function selectMyMoneySimulation(
  venture: VentureDetail,
  options?: BuildUniversalVentureOptions
): MyMoneySimulationOutput {
  const arr = (venture.arrangement_details || {}) as Record<string, any>;
  const tag = normalizeArrangementTag(venture.proposed_arrangement);
  const spec = arr.arrangement_specific;
  const hasComponents =
    Array.isArray(arr.funding_components) && arr.funding_components.length > 0;

  if (
    isUnitModeEligible(venture) ||
    tag.includes('UNIT') ||
    arr.unit_price !== undefined ||
    arr.total_units !== undefined
  ) {
    return evaluateUnitsParticipation(venture, options?.selectedUnits);
  }

  if (tag.includes('HYBRID') || (hasComponents && !tag)) {
    return evaluateHybridParticipation(venture, options?.selectedAmountINR);
  }
  if (tag.includes('BUYOUT') || spec?.partial_buyout) {
    return evaluatePartialBuyoutParticipation(venture, options?.selectedAmountINR);
  }
  if (tag.includes('REVENUE') || tag.includes('REV_SHARE') || spec?.revenue_share) {
    return evaluateRevenueShareParticipation(venture, options?.selectedAmountINR);
  }
  if (tag.includes('EQUITY') || tag.includes('SAFE') || spec?.equity) {
    return evaluateEquityParticipation(venture, options?.selectedAmountINR);
  }
  if (
    tag.includes('DEBT') ||
    tag.includes('LOAN') ||
    tag.includes('NOTE') ||
    spec?.debt
  ) {
    // If legacy venture only has narrative text and no structured debt terms, route to legacyV1 cleanly
    const debt = spec?.debt;
    const hasStructuredRate =
      debt?.interest_rate_pct != null ||
      debt?.offered_interest_rate != null ||
      arr.offered_interest_rate != null ||
      arr.offered_return_rate != null;
    if (!isCanonicalV2Venture(venture) && !hasStructuredRate) {
      return evaluateLegacyV1Arrangement(venture, options?.selectedAmountINR);
    }
    return evaluateDebtParticipation(venture, options?.selectedAmountINR);
  }

  if (!isCanonicalV2Venture(venture)) {
    return evaluateLegacyV1Arrangement(venture, options?.selectedAmountINR);
  }

  const bounds = resolveTicketBounds(venture, options?.selectedAmountINR);
  return makeDisabledMyMoney(
    'UNKNOWN',
    venture,
    bounds,
    bounds.hasRestricted ? 'Terms redacted pre-consent' : 'Terms pending founder disclosure',
    { provenanceKind: bounds.hasRestricted ? 'RESTRICTED' : 'MISSING' }
  );
}

function buildGallery(venture: VentureDetail): GalleryMediaItem[] {
  const urls = Array.isArray(venture.gallery_urls)
    ? venture.gallery_urls.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, MAX_GALLERY_IMAGES)
    : [];
  const captions = Array.isArray(venture.custom_answers?.gallery_captions)
    ? venture.custom_answers.gallery_captions
    : [];

  return urls.map((url, idx) => {
    const matched = captions.find((c) => c?.url === url) || captions[idx];
    return {
      url,
      caption: matched?.caption ?? null,
      imageryType: String(matched?.imagery_type || 'ACTUAL_SITE'),
    };
  });
}

function pickCalculatedMetrics(
  venture: VentureDetail,
  keys: string[]
): Record<string, CalculatedMetricItem> {
  const src = venture.calculated_metrics?.metrics || {};
  const out: Record<string, CalculatedMetricItem> = {};
  for (const k of keys) {
    if (src[k]) {
      out[k] = src[k];
    }
  }
  return out;
}

function resolveIndustryReadiness(venture: VentureDetail): BusinessReadinessData {
  const metricsMap = venture.custom_answers?.industry_metrics || {};
  const normalizedSector = String(venture.sector || '').trim().toLowerCase().replace(/[\s/]+/g, '_');

  let matchedKey = '';
  let items = metricsMap[venture.sector]?.readiness;
  if (Array.isArray(items) && items.length > 0) {
    matchedKey = venture.sector;
  } else {
    for (const [k, block] of Object.entries(metricsMap)) {
      if (k.toLowerCase().replace(/[\s/]+/g, '_') === normalizedSector && Array.isArray(block?.readiness)) {
        matchedKey = k;
        items = block.readiness;
        break;
      }
    }
    if ((!items || items.length === 0)) {
      for (const [k, block] of Object.entries(metricsMap)) {
        if (Array.isArray(block?.readiness) && block.readiness.length > 0) {
          matchedKey = k;
          items = block.readiness;
          break;
        }
      }
    }
  }

  const approvals = Array.isArray(venture.venture_story?.governance_risk_exit?.pending_regulatory_approvals)
    ? venture.venture_story!.governance_risk_exit!.pending_regulatory_approvals!
    : [];

  const readinessItems = Array.isArray(items) ? items : [];
  const legacyReadinessSnapshot =
    readinessItems.length === 0 && approvals.length === 0
      ? extractLegacyReadinessSnapshot(venture)
      : null;
  return {
    sectorKey: matchedKey || venture.sector || 'General',
    readinessItems,
    pendingRegulatoryApprovals: approvals,
    usesGeneralDiligenceFallback: readinessItems.length === 0,
    legacySnapshot: legacyReadinessSnapshot,
  };
}

export function buildUniversalVentureModel(
  venture: VentureDetail,
  options?: BuildUniversalVentureOptions
): UniversalVentureViewModel {
  const isV2 = isCanonicalV2Venture(venture);
  const founderProv = getProvenanceBadge('FOUNDER_REPORTED');
  const calcProv = getProvenanceBadge('CALCULATED');
  const projProv = getProvenanceBadge('PROJECTION');
  const missingProv = getProvenanceBadge('MISSING');
  const restrictedProv = getProvenanceBadge('RESTRICTED');

  // ── Section 1: Venture Overview ──
  const story = venture.venture_story || {};
  const rawWhy = Array.isArray(story.why_reasons)
    ? story.why_reasons.filter((r): r is string => typeof r === 'string' && r.trim().length > 0).slice(0, 4)
    : [];
  const overviewText = resolveStorySectionText(
    story,
    'venture_overview',
    venture.business_context || venture.tag_line || ''
  );
  const gallery = buildGallery(venture);
  const overviewData: VentureOverviewData = {
    companyName: venture.company_name,
    tagLine: venture.tag_line,
    businessContext: overviewText,
    sector: venture.sector,
    location: venture.location,
    stage: venture.stage,
    verificationBadge: getVentureVerificationBadge(venture.verification_status),
    whyReasons: rawWhy,
    gallery,
    isCanonicalV2: isV2,
  };
  const s1: UniversalSectionEnvelope<VentureOverviewData> = {
    id: 'venture_overview',
    number: 1,
    chapter: 'OVERVIEW',
    title: 'Venture Overview',
    status: overviewText || rawWhy.length > 0 ? 'available' : 'partial',
    provenance: founderProv,
    data: overviewData,
  };

  // ── Section 2: Investor Compatibility ──
  const mc = options?.matchCase || null;
  const compatData: InvestorCompatibilityData = mc
    ? {
        evaluated: true,
        outcome: mc.outcome,
        outcomeLabel: OUTCOME_LABELS[mc.outcome] || mc.outcome,
        reasons: mc.compatibility_reasons || [],
        mandatoryMismatches: mc.mandatory_mismatches || [],
        tradeOffs: mc.trade_offs || [],
        missingInformation: mc.missing_information || [],
        ruleResults: mc.rule_results || [],
      }
    : {
        evaluated: false,
        outcome: 'NEEDS_MORE_INFORMATION',
        outcomeLabel: 'Save your preferences to check fit',
        reasons: [],
        mandatoryMismatches: [],
        tradeOffs: [],
        missingInformation: ['Not compared with your preferences yet.'],
        ruleResults: [],
      };
  const s2: UniversalSectionEnvelope<InvestorCompatibilityData> = {
    id: 'investor_compatibility',
    number: 2,
    chapter: 'OVERVIEW',
    title: 'Investor Compatibility',
    status: mc
      ? mc.outcome === 'NEEDS_MORE_INFORMATION'
        ? 'partial'
        : 'available'
      : 'missing',
    provenance: mc ? calcProv : missingProv,
    data: compatData,
  };

  // ── Section 3: Business Performance & Financials ──
  const getRedactedFieldLevel = (raw: unknown): 'REVIEWER' | 'POST_CONSENT' | null => {
    if (!isRedactedValue(raw)) return null;
    const obj = asRecord(raw);
    const level = obj.confidentiality ?? obj.confidentiality_level;
    return String(level || '').trim().toUpperCase() === 'RESTRICTED_REVIEWER'
      ? 'REVIEWER'
      : 'POST_CONSENT';
  };

  const resolvePerfMoneyField = (raw: unknown, opts?: { isProjection?: boolean }) => {
    if (isRedactedValue(raw)) {
      const obj = asRecord(raw);
      const restriction = getRestrictionLabel(obj.confidentiality ?? obj.confidentiality_level);
      return {
        state: 'restricted' as const,
        displayText: restriction.pill,
        numericValue: null,
        provenance: restrictedProv,
      };
    }
    return resolveMoneyFieldDisplay(raw as any, opts);
  };

  const rawPeriods =
    venture.financial_records && 'periods' in venture.financial_records
      ? Array.isArray(venture.financial_records.periods)
        ? venture.financial_records.periods
        : []
      : Array.isArray(venture.operating_track_record?.annual_financials)
        ? venture.operating_track_record!.annual_financials!
        : [];
  const periods = rawPeriods.map((p: any) => {
    const isProj = p.data_classification === 'PROJECTION' || p.period_type === 'PROJECTION';
    return {
      period: String(p.period || ''),
      periodType: String(p.period_type || 'FULL_FY'),
      dataClassification: String(p.data_classification || 'HISTORICAL'),
      revenue: resolvePerfMoneyField(p.revenue_inr, { isProjection: isProj }),
      ebitda: resolvePerfMoneyField(p.ebitda_inr, { isProjection: isProj }),
      netProfit: resolvePerfMoneyField(p.net_profit_inr, { isProjection: isProj }),
      operatingCashFlow: resolvePerfMoneyField(p.operating_cash_flow_inr, { isProjection: isProj }),
    };
  });

  const cp = asRecord(venture.operating_track_record?.current_position);
  const debtSchedRedacted = Boolean(
    cp.scheduled_debt_repayments?.redacted ||
      String(cp.scheduled_debt_repayments?.status || '') === 'REDACTED_PRE_CONSENT'
  );
  const debtScheduleRestrictedLabel = debtSchedRedacted
    ? getRestrictionLabel(cp.scheduled_debt_repayments?.confidentiality).pill
    : null;
  const contingentObjRedacted = isRedactedValue(cp.contingent_liabilities);
  const contingentAmt = resolvePerfMoneyField(cp.contingent_liabilities?.amount_inr);
  const contingentRedacted = contingentObjRedacted || contingentAmt.state === 'restricted';
  const contingentLiabilitiesRestrictedLabel = contingentObjRedacted
    ? getRestrictionLabel(cp.contingent_liabilities?.confidentiality).pill
    : contingentAmt.state === 'restricted'
      ? contingentAmt.displayText
      : null;
  const contingentLiabilitiesNote = contingentObjRedacted
    ? null
    : cp.contingent_liabilities?.has_contingent_liabilities === false
      ? 'None reported (Founder-reported)'
      : cp.contingent_liabilities?.has_contingent_liabilities === true
        ? contingentAmt.state === 'restricted'
          ? cp.contingent_liabilities?.description
            ? `${contingentAmt.displayText} — ${cp.contingent_liabilities.description}`
            : null
          : `${contingentAmt.displayText}${cp.contingent_liabilities?.description ? ` — ${cp.contingent_liabilities.description}` : ''}`
        : null;
  const legacySnapshot = periods.length === 0 ? extractLegacyPerformanceSnapshot(venture) : null;

  const perfCalcMetrics = pickCalculatedMetrics(venture, [
    'revenue_growth_pct',
    'cagr_pct',
    'growth_potential_pct',
    'ebitda_margin_pct',
    'net_profit_margin_pct',
    'break_even_revenue_inr',
    'debt_to_equity_ratio',
    'current_ratio',
    'dscr',
    'CALC-01',
    'CALC-02',
    'CALC-03',
    'CALC-04',
    'CALC-05',
    'CALC-06',
    'CALC-07',
    'CALC-08',
    'CALC-09',
  ]);

  const cashAndEquivalents = resolvePerfMoneyField(cp.cash_and_equivalents_inr);
  const currentAssets = resolvePerfMoneyField(cp.current_assets_inr);
  const currentLiabilities = resolvePerfMoneyField(cp.current_liabilities_inr);
  const totalDebt = resolvePerfMoneyField(cp.total_debt_inr);
  const shareholdersEquity = resolvePerfMoneyField(cp.shareholders_equity_inr);
  const workingCapitalRequirement = resolvePerfMoneyField(cp.working_capital_requirement_inr);
  const posFields = [
    cashAndEquivalents,
    currentAssets,
    currentLiabilities,
    totalDebt,
    shareholdersEquity,
    workingCapitalRequirement,
  ];
  const rawPosItems: unknown[] = [
    cp.cash_and_equivalents_inr,
    cp.current_assets_inr,
    cp.current_liabilities_inr,
    cp.total_debt_inr,
    cp.shareholders_equity_inr,
    cp.working_capital_requirement_inr,
    debtSchedRedacted ? cp.scheduled_debt_repayments : null,
    contingentObjRedacted ? cp.contingent_liabilities : cp.contingent_liabilities?.amount_inr,
  ];

  const periodHasAvailable = periods.some(
    (p: BusinessPerformanceData['periods'][number]) =>
      p.revenue.state === 'available' ||
      p.ebitda.state === 'available' ||
      p.netProfit.state === 'available' ||
      p.operatingCashFlow.state === 'available'
  );
  const periodRedactedLevels = rawPeriods.flatMap((rawP: unknown) =>
    Object.values(asRecord(rawP))
      .map(getRedactedFieldLevel)
      .filter((lvl): lvl is 'REVIEWER' | 'POST_CONSENT' => lvl !== null)
  );
  const posRedactedLevels = rawPosItems
    .map(getRedactedFieldLevel)
    .filter((lvl): lvl is 'REVIEWER' | 'POST_CONSENT' => lvl !== null);
  const calcRedactedLevels = Object.values(perfCalcMetrics)
    .filter((m) => m.status === 'REDACTED_PRE_CONSENT')
    .map((m) =>
      String(m.confidentiality || '').trim().toUpperCase() === 'RESTRICTED_REVIEWER'
        ? ('REVIEWER' as const)
        : ('POST_CONSENT' as const)
    );
  const allRedactedLevels = [...periodRedactedLevels, ...posRedactedLevels, ...calcRedactedLevels];

  const posHasAvailable =
    posFields.some((f) => f.state === 'available') ||
    (!contingentRedacted &&
      (cp.contingent_liabilities?.has_contingent_liabilities === false ||
        (cp.contingent_liabilities?.has_contingent_liabilities === true &&
          contingentAmt.state === 'available')));

  const calcHasAvailable = Object.values(perfCalcMetrics).some((m) => m.status === 'COMPUTED');
  const legacyHasAvailable = Boolean(legacySnapshot && legacySnapshot.items.length > 0);

  const hasAnyAvailablePerf =
    periodHasAvailable || posHasAvailable || calcHasAvailable || legacyHasAvailable;
  const hasPostConsentDisclosures = allRedactedLevels.some((l) => l === 'POST_CONSENT');
  const hasReviewerRestrictedDisclosures = allRedactedLevels.some((l) => l === 'REVIEWER');
  const hasAnyRedactedPerf = hasPostConsentDisclosures || hasReviewerRestrictedDisclosures;

  const s3Status: SectionStatus = hasAnyRedactedPerf
    ? hasAnyAvailablePerf
      ? 'partial'
      : 'restricted'
    : periods.length > 0
      ? 'available'
      : legacySnapshot || posHasAvailable || calcHasAvailable
        ? 'partial'
        : 'missing';

  const perfData: BusinessPerformanceData = {
    periods,
    currentPosition: {
      asOfDate: cp.as_of_date ?? null,
      cashAndEquivalents,
      currentAssets,
      currentLiabilities,
      totalDebt,
      shareholdersEquity,
      workingCapitalRequirement,
      contingentLiabilitiesNote,
      contingentLiabilitiesRedacted: contingentRedacted,
      contingentLiabilitiesRestrictedLabel,
      debtScheduleRedacted: debtSchedRedacted,
      debtScheduleRestrictedLabel,
    },
    calculatedMetrics: perfCalcMetrics,
    hasRestrictedDisclosures: hasAnyRedactedPerf,
    hasPostConsentDisclosures,
    hasReviewerRestrictedDisclosures,
    legacySnapshot,
  };
  const s3: UniversalSectionEnvelope<BusinessPerformanceData> = {
    id: 'business_performance',
    number: 3,
    chapter: 'OVERVIEW',
    title: 'Business Performance & Financials',
    status: s3Status,
    provenance:
      hasAnyRedactedPerf && !hasAnyAvailablePerf
        ? restrictedProv
        : periods.length > 0 || legacySnapshot || hasAnyAvailablePerf
          ? founderProv
          : missingProv,
    data: perfData,
  };

  // ── Section 4: Market & Growth Outlook ──
  const gp = asRecord(venture.growth_plan);
  const rawMm = gp.market_model;
  const rawGd = gp.growth_drivers;
  const mm = asRecord(rawMm);
  const gd = asRecord(rawGd);
  const scenariosRedacted = Boolean(
    gd.scenarios?.redacted ||
      gp.scenarios_redacted ||
      isRedactedValue(rawMm) ||
      isRedactedValue(rawGd)
  );
  const rawComps = Array.isArray(mm.comparables) ? mm.comparables : [];
  const comparables = rawComps.map((c) => ({
    ...c,
    attributionLabel: `${c.source || 'Source unspecified'}${c.period ? ` · ${c.period}` : ''}`,
  }));

  const mapScenario = (sc: any) =>
    sc
      ? {
          projectedIncrementalRevenue:
            typeof sc.projected_incremental_revenue_inr === 'number' &&
            Number.isFinite(sc.projected_incremental_revenue_inr)
              ? {
                  state: 'available' as const,
                  displayText: formatINR(sc.projected_incremental_revenue_inr),
                  numericValue: sc.projected_incremental_revenue_inr,
                  provenance: projProv,
                }
              : resolveMoneyFieldDisplay(sc.projected_incremental_revenue_inr, { isProjection: true }),
          marginPct:
            typeof sc.projected_ebitda_margin_pct === 'number'
              ? sc.projected_ebitda_margin_pct
              : typeof sc.expected_ebitda_margin_pct === 'number'
                ? sc.expected_ebitda_margin_pct
                : null,
          assumptions: sc.assumptions ?? null,
        }
      : undefined;

  const marketData: MarketAndGrowthData = {
    marketDemand: {
      sam: resolveMoneyFieldDisplay(mm.estimated_market_demand?.sam_inr),
      catchment: mm.estimated_market_demand?.catchment ?? null,
      rationale: mm.estimated_market_demand?.rationale ?? null,
    },
    competitors: Array.isArray(mm.major_competitors) ? mm.major_competitors : [],
    competitiveAdvantages: Array.isArray(mm.competitive_advantages) ? mm.competitive_advantages : [],
    comparables,
    researchSources: mm.research_sources_and_date?.sources ?? null,
    researchDate: mm.research_sources_and_date?.assessment_date ?? null,
    scenariosRedacted,
    scenariosNote: gd.scenarios?.note ?? null,
    scenarios: scenariosRedacted
      ? {}
      : {
          base: mapScenario(gd.scenarios?.base),
          optimistic: mapScenario(gd.scenarios?.optimistic),
          downside: mapScenario(gd.scenarios?.downside),
        },
    growthDriversSummary: gd.key_growth_assumptions ?? null,
    legacySnapshot: scenariosRedacted ? null : extractLegacyMarketSnapshot(venture),
  };
  const hasMarketContent =
    marketData.marketDemand.sam.state === 'available' ||
    marketData.competitors.length > 0 ||
    marketData.comparables.length > 0 ||
    Boolean(marketData.growthDriversSummary) ||
    Boolean(marketData.scenarios.base);
  const hasLegacyMarket = !hasMarketContent && Boolean(marketData.legacySnapshot);
  const s4: UniversalSectionEnvelope<MarketAndGrowthData> = {
    id: 'market_and_growth',
    number: 4,
    chapter: 'OVERVIEW',
    title: 'Market & Growth Outlook',
    status: scenariosRedacted
      ? 'restricted'
      : hasMarketContent
        ? 'available'
        : hasLegacyMarket
          ? 'partial'
          : 'missing',
    provenance: scenariosRedacted
      ? restrictedProv
      : hasMarketContent
        ? projProv
        : hasLegacyMarket
          ? founderProv
          : missingProv,
    data: marketData,
  };

  // ── Section 5: Capital Composition (Verbal Commitments EXCLUDED from Secured) ──
  const rawCapVal = (venture.arrangement_details as any)?.capital_and_valuation;
  const capVal = asRecord(rawCapVal) as CapitalAndValuationData;
  const mix = asRecord(capVal.funding_mix);
  const cashRec = resolveMoneyFieldDisplay(mix.cash_received_inr);
  const signedComm = resolveMoneyFieldDisplay(mix.signed_commitments_inr);
  const verbalComm = resolveMoneyFieldDisplay(mix.verbal_commitments_inr);
  const promoterContrib = resolveMoneyFieldDisplay(
    venture.continuity_plan?.founder_governance?.personal_capital_invested_inr
  );
  const capSecured = resolveMoneyFieldDisplay(capVal.capital_secured_inr);

  // Sum ONLY complete cash_received + signed_commitments (or explicit capital_secured_inr).
  // Verbal commitments are NEVER added to secured capital or funding gap deductions.
  // Partial mix disclosure is distinguished explicitly from complete disclosure.
  let totalSecuredValue: number | null = null;
  let totalSecuredDisplay = 'Not Available';
  let totalSecuredProv = missingProv;
  let disclosureState: CapitalCompositionData['totalSecuredDeclared']['disclosureState'] = 'missing';
  let partialDisclosureNote: string | null = null;
  let mixMismatchNote: string | null = null;

  const mixRestricted = cashRec.state === 'restricted' || signedComm.state === 'restricted';
  const mixComplete =
    cashRec.state === 'available' &&
    cashRec.numericValue !== null &&
    signedComm.state === 'available' &&
    signedComm.numericValue !== null;
  const mixPartial =
    !mixRestricted &&
    !mixComplete &&
    (cashRec.state === 'available' || signedComm.state === 'available');

  if (mixRestricted || (cashRec.state !== 'available' && signedComm.state !== 'available' && capSecured.state === 'restricted')) {
    disclosureState = 'restricted';
    totalSecuredDisplay = 'Shared after approval';
    totalSecuredProv = restrictedProv;
  } else if (mixComplete && cashRec.numericValue !== null && signedComm.numericValue !== null) {
    disclosureState = 'complete';
    totalSecuredValue = cashRec.numericValue + signedComm.numericValue;
    totalSecuredDisplay = formatINR(totalSecuredValue);
    totalSecuredProv = calcProv;
    if (
      capSecured.state === 'available' &&
      capSecured.numericValue !== null &&
      Math.abs(totalSecuredValue - capSecured.numericValue) > 1
    ) {
      mixMismatchNote = `Declared capital_secured_inr (${capSecured.displayText}) differs from cash + signed commitments (${formatINR(totalSecuredValue)}). Verbal commitments are excluded.`;
    }
  } else if (mixPartial) {
    disclosureState = 'partial';
    const missingPart = cashRec.state !== 'available' ? 'cash received' : 'signed commitments';
    if (capSecured.state === 'available' && capSecured.numericValue !== null) {
      totalSecuredValue = capSecured.numericValue;
      totalSecuredDisplay = formatINR(capSecured.numericValue);
      totalSecuredProv = capSecured.provenance;
      partialDisclosureNote = `Declared secured total provided, but funding mix breakdown is partial (${missingPart} missing).`;
      const knownPart =
        cashRec.state === 'available' && cashRec.numericValue !== null
          ? cashRec.numericValue
          : signedComm.numericValue ?? 0;
      if (knownPart - capSecured.numericValue > 1) {
        mixMismatchNote = `Disclosed mix component (${formatINR(knownPart)}) exceeds declared capital_secured_inr (${capSecured.displayText}).`;
      }
    } else {
      totalSecuredValue = null;
      totalSecuredDisplay = 'Partial disclosure — incomplete secured mix';
      totalSecuredProv = missingProv;
      partialDisclosureNote = `Funding mix disclosure is partial (${missingPart} missing); total secured capital cannot be confirmed.`;
    }
  } else if (capSecured.state === 'available' && capSecured.numericValue !== null) {
    disclosureState = 'complete';
    totalSecuredValue = capSecured.numericValue;
    totalSecuredDisplay = formatINR(capSecured.numericValue);
    totalSecuredProv = capSecured.provenance;
  }

  const extTarget =
    typeof venture.capital_target === 'number' && Number.isFinite(venture.capital_target) && venture.capital_target > 0
      ? venture.capital_target
      : null;

  // Remaining funding gap MUST come strictly from backend CALC-14 (never frontend fallback).
  const remainingGapCalcMetrics = pickCalculatedMetrics(venture, [
    'remaining_capital_requirement_inr',
    'CALC-14',
  ]);
  const remainingGapMetric =
    remainingGapCalcMetrics.remaining_capital_requirement_inr || remainingGapCalcMetrics['CALC-14'];
  const formattedGap = formatCalculatedMetricDisplay(remainingGapMetric);
  const gapParsed =
    remainingGapMetric?.status === 'COMPUTED'
      ? parseStrictFormattedMoneyNumber(remainingGapMetric.value)
      : null;

  const remainingGapDisplay =
    !remainingGapMetric
      ? 'Not Available'
      : remainingGapMetric.status === 'COMPUTED'
        ? gapParsed !== null
          ? formatINR(gapParsed)
          : 'Cannot be worked out yet'
        : formattedGap.valueText;

  const remainingGapProv =
    remainingGapMetric?.status === 'REDACTED_PRE_CONSENT'
      ? restrictedProv
      : remainingGapMetric?.status === 'COMPUTED' && gapParsed !== null
        ? calcProv
        : missingProv;

  const capTableRedacted = Boolean(capVal.cap_table_redacted || isRedactedValue(rawCapVal));
  const s5Restricted =
    capTableRedacted ||
    disclosureState === 'restricted' ||
    remainingGapMetric?.status === 'REDACTED_PRE_CONSENT';
  const s5Status: SectionStatus = s5Restricted
    ? 'restricted'
    : extTarget === null
      ? 'missing'
      : disclosureState === 'partial' ||
          disclosureState === 'missing' ||
          !remainingGapMetric ||
          remainingGapMetric.status !== 'COMPUTED' ||
          gapParsed === null
        ? 'partial'
        : 'available';

  const capCompData: CapitalCompositionData = {
    externalCapitalTarget: {
      value: extTarget,
      display: extTarget !== null ? formatINR(extTarget) : 'Not Available',
      provenance: extTarget !== null ? founderProv : missingProv,
    },
    promoterContribution: promoterContrib,
    cashReceived: cashRec,
    signedCommitments: signedComm,
    verbalCommitments: {
      display: verbalComm,
      note: 'Non-binding verbal interest — excluded from secured capital and funding gap calculations.',
    },
    totalSecuredDeclared: {
      value: totalSecuredValue,
      display: totalSecuredDisplay,
      provenance: totalSecuredProv,
      disclosureState,
      partialDisclosureNote,
      mixMismatchNote,
    },
    remainingFundingGap: {
      display: remainingGapDisplay,
      metric: remainingGapMetric,
      provenance: remainingGapProv,
    },
    minimumViableFunding: resolveMoneyFieldDisplay(capVal.minimum_viable_funding_inr),
    capTable: {
      redacted: capTableRedacted,
      rows: capTableRedacted || !Array.isArray(capVal.cap_table) ? [] : capVal.cap_table,
    },
    legacySnapshot: s5Restricted ? null : extractLegacyCapitalSnapshot(venture),
  };
  const s5: UniversalSectionEnvelope<CapitalCompositionData> = {
    id: 'capital_composition',
    number: 5,
    chapter: 'MY_MONEY',
    title: 'Capital Composition & Round Status',
    status: s5Status,
    provenance: s5Restricted ? restrictedProv : extTarget !== null ? founderProv : missingProv,
    data: capCompData,
  };

  // ── Section 6: Use of Funds & Milestones ──
  const v2Allocation = Array.isArray(capVal.capital_allocation_items)
    ? capVal.capital_allocation_items.map((a) => ({
        item: a.item,
        category: a.category,
        amountINR: typeof a.amount_inr === 'number' && Number.isFinite(a.amount_inr) ? a.amount_inr : null,
        amountDisplay:
          typeof a.amount_inr === 'number' && Number.isFinite(a.amount_inr) ? formatINR(a.amount_inr) : 'Not Available',
        timingMonth: a.timing_month ?? null,
      }))
    : [];
  const legacyAllocationParsed =
    v2Allocation.length === 0
      ? parseLegacyUseOfCapitalWithResidual(venture)
      : { items: [], residualNote: null };
  const legacyAllocation = legacyAllocationParsed.items;
  const allocationItems = v2Allocation.length > 0 ? v2Allocation : legacyAllocation;
  const partialRedacted = Boolean(capVal.partial_funding_redacted);
  const milestonesRedacted = Boolean(capVal.deployment_milestones_redacted);
  const s6Restricted = partialRedacted || milestonesRedacted;
  const s6Blocked = isLegacySectionBlocked(venture, [
    'arrangement_details.capital_and_valuation.capital_allocation_items',
  ]);
  const rawLegacyUseProse =
    !s6Blocked && !s6Restricted
      ? [
          (venture.arrangement_details as any)?.use_of_capital,
          capVal.use_of_proceeds_summary,
          (venture.venture_story as any)?.use_of_capital,
        ]
          .find((v) => typeof v === 'string' && v.trim())
          ?.trim() ?? null
      : null;
  const useOfFundsData: UseOfFundsData = {
    allocationItems,
    estimatedFromLegacy:
      v2Allocation.length === 0 && (legacyAllocation.length > 0 || Boolean(rawLegacyUseProse)),
    legacyProseSummary: rawLegacyUseProse,
    legacyResidualNote: legacyAllocationParsed.residualNote,
    contingencyAllocation: resolveMoneyFieldDisplay(capVal.contingency_allocation_inr),
    partialFundingStrategy: {
      redacted: partialRedacted,
      text: partialRedacted ? null : (capVal.partial_funding_strategy ?? null),
    },
    deploymentMilestones: {
      redacted: milestonesRedacted,
      items:
        milestonesRedacted || !Array.isArray(capVal.deployment_milestones)
          ? []
          : capVal.deployment_milestones.map((m) => ({
              milestone: m.milestone,
              monthTarget: m.month_target,
              amountINR: typeof m.amount_inr === 'number' ? m.amount_inr : null,
              unlockCondition: m.unlock_condition,
            })),
    },
    deploymentTimelineMonths: capVal.deployment_timeline_months ?? null,
  };
  const s6HasContent =
    v2Allocation.length > 0 ||
    legacyAllocation.length > 0 ||
    Boolean(rawLegacyUseProse) ||
    useOfFundsData.contingencyAllocation.state !== 'missing' ||
    Boolean(useOfFundsData.partialFundingStrategy.text) ||
    useOfFundsData.deploymentMilestones.items.length > 0;
  const s6: UniversalSectionEnvelope<UseOfFundsData> = {
    id: 'use_of_funds',
    number: 6,
    chapter: 'MY_MONEY',
    title: 'Use of Funds & Deployment Milestones',
    status: s6Restricted
      ? 'restricted'
      : useOfFundsData.estimatedFromLegacy
        ? 'partial'
        : s6HasContent
          ? 'available'
          : 'missing',
    provenance: s6Restricted ? restrictedProv : s6HasContent ? founderProv : missingProv,
    data: useOfFundsData,
  };

  // ── Section 7: Interactive "My Money" Simulation ──
  const baseMyMoney = selectMyMoneySimulation(venture, options);
  const myMoneyLegacySnapshot =
    baseMyMoney.provenance.kind !== 'RESTRICTED'
      ? extractLegacyArrangementSnapshot(venture, baseMyMoney.summaryLines)
      : null;
  const myMoney: MyMoneySimulationOutput = {
    ...baseMyMoney,
    legacySnapshot: myMoneyLegacySnapshot,
  };
  const s7Status: SectionStatus =
    myMoney.provenance.kind === 'RESTRICTED'
      ? 'restricted'
      : myMoney.calculationEnabled
        ? 'available'
        : myMoney.summaryLines.length > 0 ||
            Boolean(myMoney.tranches?.length) ||
            Boolean(myMoney.mismatchFlag) ||
            Boolean(myMoneyLegacySnapshot)
          ? 'partial'
          : 'missing';
  const s7Provenance =
    myMoney.provenance.kind === 'MISSING' && myMoneyLegacySnapshot
      ? founderProv
      : myMoney.provenance;
  const s7: UniversalSectionEnvelope<MyMoneySimulationOutput> = {
    id: 'interactive_my_money',
    number: 7,
    chapter: 'MY_MONEY',
    title: 'Interactive Participation ("My Money")',
    status: s7Status,
    provenance: s7Provenance,
    statusReason: myMoney.disabledReason ?? myMoney.mismatchFlag ?? undefined,
    data: myMoney,
  };

  // ── Section 8: Follow Your Money (Payout Mechanics & Priority) ──
  const rawRets = (venture.arrangement_details as any)?.returns;
  const rets = asRecord(rawRets);
  const pDefs = asRecord(rets.payout_definitions);
  const pTime = asRecord(rets.payout_timeline);
  const addObl = asRecord(rets.additional_capital_obligations);
  const addOblRedacted = Boolean(
    isRedactedValue(rawRets) ||
      addObl.redacted ||
      String(addObl.amount_inr?.status || '') === 'REDACTED_PRE_CONSENT'
  );
  const arrRaw = asRecord(venture.arrangement_details);
  const s8ReturnsBlocked = isLegacySectionBlocked(venture, [
    'arrangement_details.returns.payout_definitions.priority_order',
    'arrangement_details.returns.waterfall_recovery_order',
  ]);
  const followData: FollowYourMoneyData = {
    payoutDefinitions: {
      eligiblePoolDefinition: pDefs.eligible_pool_definition ?? null,
      permittedDeductions: pDefs.permitted_deductions ?? null,
      priorityOrder: pDefs.priority_order ?? null,
    },
    payoutTimeline: {
      firstPayoutExpected: pTime.first_payout_expected ?? null,
      fullRecoveryExpected: pTime.full_recovery_expected ?? null,
      isExitDependent: typeof pTime.is_exit_dependent === 'boolean' ? pTime.is_exit_dependent : undefined,
    },
    waterfallRecoveryOrder:
      'priority_order' in pDefs
        ? (pDefs.priority_order ?? null)
        : 'waterfall_recovery_order' in rets
          ? (rets.waterfall_recovery_order ?? null)
          : !s8ReturnsBlocked && 'waterfall_recovery_order' in arrRaw
            ? (arrRaw.waterfall_recovery_order ?? null)
            : null,
    additionalCapitalObligations: {
      hasObligations: typeof addObl.has_obligations === 'boolean' ? addObl.has_obligations : null,
      redacted: addOblRedacted,
      amount: resolveMoneyFieldDisplay(addObl.amount_inr),
      obligationDate: addOblRedacted ? null : (addObl.obligation_date ?? null),
      note: addOblRedacted ? null : (addObl.note ?? null),
    },
    repaymentConflictNote:
      'repayment_conflict_note' in rets
        ? (rets.repayment_conflict_note ?? null)
        : !isLegacySectionBlocked(venture, ['arrangement_details.returns.repayment_conflict_note']) &&
            'repayment_conflict_note' in arrRaw
          ? (arrRaw.repayment_conflict_note ?? null)
          : null,
  };
  // Everything this part can show. The extra-money question has its own lock, so it never hides the rest.
  const hasFollowContent = Boolean(
    followData.payoutDefinitions.eligiblePoolDefinition ||
      followData.payoutDefinitions.permittedDeductions ||
      followData.payoutDefinitions.priorityOrder ||
      followData.waterfallRecoveryOrder ||
      followData.payoutTimeline.firstPayoutExpected ||
      followData.payoutTimeline.fullRecoveryExpected ||
      typeof followData.payoutTimeline.isExitDependent === 'boolean' ||
      followData.repaymentConflictNote ||
      (!addOblRedacted && typeof followData.additionalCapitalObligations.hasObligations === 'boolean')
  );
  const s8: UniversalSectionEnvelope<FollowYourMoneyData> = {
    id: 'follow_your_money',
    number: 8,
    chapter: 'MY_MONEY',
    title: 'Follow Your Money (Payout Rules & Priority)',
    status: hasFollowContent ? 'available' : addOblRedacted ? 'restricted' : 'missing',
    provenance: hasFollowContent ? founderProv : addOblRedacted ? restrictedProv : missingProv,
    data: followData,
  };

  // ── Section 9: Revenue Ecosystem ──
  const s9Blocked = isLegacySectionBlocked(venture, [
    'growth_plan.market_model.revenue_breakdown',
    'arrangement_details.planned_revenue_channels',
  ]);
  const revItems =
    'revenue_breakdown' in mm
      ? Array.isArray(mm.revenue_breakdown)
        ? mm.revenue_breakdown
        : []
      : !s9Blocked
        ? venture.operating_track_record?.product_lines || []
        : [];
  const revBreakdown = revItems.map((pl) => ({
    name: pl.name,
    annualRevenueINR: typeof pl.annual_revenue_inr === 'number' ? pl.annual_revenue_inr : null,
    sharePct: pl.derived_revenue_share_pct ?? null,
    note: pl.unit_economics_note,
  }));
  const rawPlanned = Array.isArray((venture.arrangement_details as any)?.planned_revenue_channels)
    ? ((venture.arrangement_details as any).planned_revenue_channels as Array<any>)
    : [];
  const legacyRev =
    rawPlanned.length === 0 ? extractLegacyRevenueSnapshot(venture) : { channels: [], snapshot: null };
  const plannedChannels: RevenueEcosystemData['plannedChannels'] =
    rawPlanned.length > 0
      ? rawPlanned.map((ch, idx) => {
          const statusLabel = String(ch?.statusLabel || ch?.status || 'Founder-reported');
          const status = normalizeRevenueChannelStatus(ch?.status ?? ch?.statusLabel);
          const reviewerVerified =
            status === 'VERIFIED' &&
            (ch?.verified_by_reviewer === true ||
              ch?.provenance === 'CHECKED' ||
              ch?.provenance === 'VERIFIED');
          return {
            id: String(ch?.id || `channel-${idx + 1}`),
            title: String(ch?.title || ch?.name || 'Revenue Channel'),
            detail: String(ch?.detail || ch?.description || ''),
            statusLabel,
            status,
            provenance: reviewerVerified ? getProvenanceBadge('CHECKED') : founderProv,
          };
        })
      : legacyRev.channels;
  const hasCanonicalRevEco = revBreakdown.length > 0 || rawPlanned.length > 0;
  const hasLegacyRevEco =
    !hasCanonicalRevEco && (legacyRev.channels.length > 0 || Boolean(legacyRev.snapshot));
  const revEcoData: RevenueEcosystemData = {
    revenueBreakdown: revBreakdown,
    customerConcentration:
      'customer_concentration' in mm
        ? mm.customer_concentration
        : !s9Blocked
          ? venture.operating_track_record?.top_customers_summary
          : undefined,
    plannedChannels,
    legacySnapshot: !hasCanonicalRevEco ? legacyRev.snapshot : null,
  };
  const s9: UniversalSectionEnvelope<RevenueEcosystemData> = {
    id: 'revenue_ecosystem',
    number: 9,
    chapter: 'RETURNS',
    title: 'Revenue Ecosystem & Customer Channels',
    status: hasCanonicalRevEco ? 'available' : hasLegacyRevEco ? 'partial' : 'missing',
    provenance: hasCanonicalRevEco || hasLegacyRevEco ? founderProv : missingProv,
    data: revEcoData,
  };

  // ── Section 10: Return Projections & Downside ──
  const returnCalc = pickCalculatedMetrics(venture, [
    'roi_pct',
    'irr_xirr_pct',
    'payback_period_years',
    'npv_inr',
    'CALC-10',
    'CALC-11',
    'CALC-12',
    'CALC-13',
  ]);
  const downsideRedacted = Boolean(rets.downside_redacted || isRedactedValue(rawRets));
  const returnsDownsideData: ReturnsAndDownsideData = {
    calculatedReturnMetrics: returnCalc,
    returnAssumptions: rets.return_assumptions ?? null,
    expectedPaymentSources: Array.isArray(rets.expected_payment_sources) ? rets.expected_payment_sources : [],
    payoutFrequency:
      'payout_frequency' in rets
        ? (rets.payout_frequency ?? null)
        : !isLegacySectionBlocked(venture, ['arrangement_details.returns.payout_frequency']) &&
            'payout_frequency' in arrRaw
          ? (arrRaw.payout_frequency ?? null)
          : null,
    downsideAssumptions: downsideRedacted
      ? null
      : gd.scenarios?.downside && typeof gd.scenarios.downside === 'object' && 'assumptions' in gd.scenarios.downside
        ? (gd.scenarios.downside.assumptions ?? null)
        : (rets.downside_assumptions ?? null),
    downsideRedacted,
  };
  const hasReturnsContent =
    Object.keys(returnCalc).length > 0 ||
    Boolean(returnsDownsideData.returnAssumptions) ||
    returnsDownsideData.expectedPaymentSources.length > 0;
  const s10: UniversalSectionEnvelope<ReturnsAndDownsideData> = {
    id: 'returns_and_downside',
    number: 10,
    chapter: 'RETURNS',
    title: 'Return Projections & Downside Sensitivity',
    status: downsideRedacted ? 'restricted' : hasReturnsContent ? 'available' : 'missing',
    provenance: downsideRedacted ? restrictedProv : hasReturnsContent ? projProv : missingProv,
    data: returnsDownsideData,
  };

  // ── Section 11: Founder, Team & Governance ──
  const fg = asRecord(venture.continuity_plan?.founder_governance);
  const execItems = Array.isArray(fg.execution_history?.items) ? fg.execution_history!.items! : [];
  const ownerRedacted = Boolean((fg as any).founder_ownership_redacted);
  const ownerVal =
    !ownerRedacted && typeof fg.founder_ownership_pct === 'number' && Number.isFinite(fg.founder_ownership_pct)
      ? fg.founder_ownership_pct
      : null;

  const teamData: FounderAndTeamData = {
    founderName: getFounderDisplay(venture).name,
    founderTitle: getFounderDisplay(venture).title,
    founderIdentityWithheld: !isFounderVisible(venture),
    industryExperienceYears:
      typeof fg.industry_experience_years === 'number' ? fg.industry_experience_years : null,
    executionHistory: execItems.map((it: any) => ({
      projectOrBusiness: it.project_or_business,
      role: it.role,
      period: it.year_or_period || it.period,
      outcomeSummary: it.outcome_summary,
      similarity: it.similarity_to_current_venture,
      outcomeBand: it.outcome_band ?? null,
      resultMetric: it.result_metric ?? null,
    })),
    noPriorHistoryReason: fg.execution_history?.no_prior_history_na_reason ?? null,
    founderOwnershipPct: {
      redacted: ownerRedacted,
      value: ownerVal,
      display: ownerRedacted
        ? 'Shared after approval'
        : ownerVal !== null
          ? `${ownerVal}%`
          : 'Not Available',
    },
    managementTeam: {
      isSoloOperator:
        typeof fg.management_team?.is_solo_operator === 'boolean'
          ? fg.management_team.is_solo_operator
          : null,
      members: Array.isArray(fg.management_team?.members)
        ? fg.management_team!.members!.map((m: any) => ({
            name: m.name,
            role: m.role,
            responsibilities: m.responsibilities,
            fullTime: Boolean(m.full_time),
          }))
        : [],
    },
    successionPlan: fg.succession_plan ?? null,
    legacySnapshot: execItems.length === 0 ? extractLegacyTeamSnapshot(venture) : null,
  };
  const s11: UniversalSectionEnvelope<FounderAndTeamData> = {
    id: 'founder_and_team',
    number: 11,
    chapter: 'TRUST',
    title: 'Founder, Execution History & Team',
    status: ownerRedacted
      ? 'restricted'
      : execItems.length > 0
        ? 'available'
        : teamData.legacySnapshot
          ? 'partial'
          : teamData.industryExperienceYears !== null
            ? 'available'
            : 'partial',
    provenance: ownerRedacted ? restrictedProv : founderProv,
    data: teamData,
  };

  // ── Section 12: Business Readiness & Compliance ──
  const readinessData = resolveIndustryReadiness(venture);
  const s12: UniversalSectionEnvelope<BusinessReadinessData> = {
    id: 'business_readiness',
    number: 12,
    chapter: 'TRUST',
    title: 'Business Readiness & Sector Approvals',
    status:
      readinessData.readinessItems.length > 0 || readinessData.pendingRegulatoryApprovals.length > 0
        ? 'available'
        : 'partial',
    provenance: founderProv,
    data: readinessData,
  };

  // ── Section 13: Investor Rights & Exit Path ──
  const rawGre = (story as any).governance_risk_exit;
  const gre = asRecord(rawGre);
  const exitCondRedacted = Boolean(
    isRedactedValue(rawGre) ||
      gre.exit_conditions_redacted ||
      gre.exit_conditions_and_dependencies === 'REDACTED_PRE_CONSENT'
  );
  const rightsData: InvestorRightsAndExitData = {
    reportingFrequency: gre.investor_reporting_frequency ?? null,
    updateCadence: (fg as any).update_cadence ?? null,
    investorInvolvementPref: (fg as any).investor_involvement_pref ?? null,
    infoAccessRights: gre.info_access_rights,
    disputeResolutionMechanism: gre.dispute_resolution_mechanism ?? null,
    proposedExitMechanism: gre.proposed_exit_mechanism ?? null,
    exitConditions: {
      redacted: exitCondRedacted,
      text: exitCondRedacted ? null : (gre.exit_conditions_and_dependencies ?? null),
    },
    legacySnapshot: exitCondRedacted ? null : extractLegacyRightsSnapshot(venture),
  };
  const hasRightsContent = Boolean(
    rightsData.reportingFrequency ||
      rightsData.disputeResolutionMechanism ||
      rightsData.proposedExitMechanism ||
      rightsData.exitConditions.text
  );
  const hasLegacyRights = !hasRightsContent && Boolean(rightsData.legacySnapshot);
  const s13: UniversalSectionEnvelope<InvestorRightsAndExitData> = {
    id: 'investor_rights_and_exit',
    number: 13,
    chapter: 'TRUST',
    title: 'Investor Rights, Governance & Exit Path',
    status: exitCondRedacted
      ? 'restricted'
      : hasRightsContent
        ? 'available'
        : hasLegacyRights
          ? 'partial'
          : 'missing',
    provenance: exitCondRedacted
      ? restrictedProv
      : hasRightsContent || hasLegacyRights
        ? founderProv
        : missingProv,
    data: rightsData,
  };

  // ── Section 14: Trust, Evidence & Material Risks (ALWAYS PRESENT) ──
  const ddf = stripRestrictedReviewerSubfieldsDeep(venture.due_diligence_findings || {}) as Record<string, any>;
  const brief = stripRestrictedReviewerSubfieldsDeep(venture.diligence_brief || {}) as Record<string, any>;
  const canonicalFindingLabels: Record<string, string> = {
    financials: 'Financial Records',
    legal_compliance: 'Legal & Compliance',
    founders_team: 'Founders & Team',
    market_customers: 'Market & Customers',
    business_model: 'Business Model',
    crew_credentials: 'Lead Crew Contracts',
    script_ip_copyright: 'Script IP & Copyright',
    budget_breakdown: 'Production Budget Schedule',
    comparable_multipliers: 'Peer Multipliers Check',
    talent_binding: 'Lead Cast Dates',
    operational_reality: 'Operations Check',
    track_record: 'Historical Track Record',
  };
  const ignoredFindingKeys = new Set([
    'contradictions',
    ...RESTRICTED_REVIEWER_SUBKEYS,
  ]);
  const canonicalKeySet = new Set([
    'financials',
    'legal_compliance',
    'founders_team',
    'market_customers',
    'business_model',
  ]);
  const extraFindingEntries = Object.entries(ddf).filter(
    ([k, v]) =>
      !ignoredFindingKeys.has(k) &&
      !canonicalKeySet.has(k) &&
      v &&
      typeof v === 'object'
  );
  const canonicalFindingKeys: Array<[string, string]> = [
    ['financials', 'Financial Records'],
    ['legal_compliance', 'Legal & Compliance'],
    ['founders_team', 'Founders & Team'],
    ['market_customers', 'Market & Customers'],
    ['business_model', 'Business Model'],
  ];
  const hasAnyPopulatedCanonical = canonicalFindingKeys.some(
    ([k]) => Boolean(ddf[k] || brief[k])
  );
  const selectedFindingsList: Array<[string, string]> = [
    ...(!hasAnyPopulatedCanonical && extraFindingEntries.length > 0 ? [] : canonicalFindingKeys),
    ...extraFindingEntries.map(([k]): [string, string] => [
      k,
      canonicalFindingLabels[k] ||
        k
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (ch) => ch.toUpperCase()),
    ]),
  ];
  const diligenceFindings = selectedFindingsList.map(([key, label]) => ({
    key,
    label,
    badge: getReviewerFindingBadge(ddf[key] || brief[key]),
  }));
  const rawStrippedClaims = Array.isArray(venture.custom_answers?.founder_evidence?.claims)
    ? stripRestrictedReviewerSubfieldsDeep(venture.custom_answers!.founder_evidence!.claims!).map((c) => {
        const rawStatusUpper = String(c.submission_status || c.status || '').toUpperCase();
        const isRedacted = Boolean(c.redacted) || rawStatusUpper === 'REDACTED_PRE_CONSENT';
        return isRedacted ? { ...c, source: null, evidence_ref: null } : c;
      })
    : [];
  const strippedVentureForClaims: VentureDetail =
    rawStrippedClaims.length > 0
      ? {
          ...venture,
          custom_answers: {
            ...(venture.custom_answers || {}),
            founder_evidence: {
              ...(venture.custom_answers?.founder_evidence || {}),
              claims: rawStrippedClaims,
            },
          },
        }
      : venture;
  const claims = extractFounderSubmittedClaims(strippedVentureForClaims).map((claim) => ({
    claim,
    badge: getFounderClaimBadge(claim),
  }));
  const founderEvidenceClaims: FounderEvidenceClaimView[] = rawStrippedClaims.map((c, idx) => {
    const rawSub = String(c.submission_status || '').trim();
    const rawStatusUpper = String(c.submission_status || c.status || '').toUpperCase();
    const isRedacted = Boolean(c.redacted) || rawStatusUpper === 'REDACTED_PRE_CONSENT';
    const submissionStatus = isRedacted
      ? 'REDACTED_PRE_CONSENT'
      : rawSub || (rawStatusUpper === 'PENDING_EVIDENCE' ? 'PENDING_EVIDENCE' : 'SUBMITTED');
    const claimKey = typeof c.claim_key === 'string' && c.claim_key.trim() ? c.claim_key.trim() : null;
    const label =
      (typeof c.label === 'string' && c.label.trim() ? c.label.trim() : null) ||
      claimKey ||
      (isRedacted ? 'Confidential evidence' : `Founder Claim ${idx + 1}`);
    return {
      id: String(c.claim_id || claimKey || `claim-${idx}`),
      claimKey,
      label,
      section: isRedacted ? null : typeof c.section === 'string' && c.section.trim() ? c.section.trim() : null,
      reportingPeriod:
        isRedacted
          ? null
          : typeof c.reporting_period === 'string' && c.reporting_period.trim()
            ? c.reporting_period.trim()
            : null,
      dataClassification:
        isRedacted
          ? null
          : typeof c.data_classification === 'string' && c.data_classification.trim()
            ? c.data_classification.trim()
            : null,
      submissionStatus,
      confidentialityLevel:
        typeof c.confidentiality_level === 'string' && c.confidentiality_level.trim()
          ? c.confidentiality_level.trim()
          : null,
      source: isRedacted ? null : typeof c.source === 'string' && c.source.trim() ? c.source.trim() : null,
      evidenceRef:
        isRedacted
          ? null
          : typeof c.evidence_ref === 'string' && c.evidence_ref.trim()
            ? c.evidence_ref.trim()
            : null,
      note: typeof c.note === 'string' && c.note.trim() ? c.note.trim() : null,
      redacted: isRedacted,
      badgeLabel: 'Founder-reported',
    };
  });

  const rawEntityMeta = stripRestrictedReviewerSubfieldsDeep(
    asRecord(venture.custom_answers?.entity_metadata)
  );
  const resolveEntityIdentifier = (
    rawVal: unknown,
    isRedacted: boolean
  ): EntityIdentifierField | null => {
    if (isRedacted) {
      return {
        state: 'restricted',
        value: null,
        displayText: 'Shared after approval',
      };
    }
    if (typeof rawVal === 'string' && rawVal.trim().length > 0) {
      const trimmed = rawVal.trim();
      return {
        state: 'available',
        value: trimmed,
        displayText: trimmed,
      };
    }
    return null;
  };
  const legalEntityType =
    typeof rawEntityMeta.legal_entity_type === 'string' && rawEntityMeta.legal_entity_type.trim()
      ? rawEntityMeta.legal_entity_type.trim()
      : null;
  const incorporationYear =
    typeof rawEntityMeta.incorporation_year === 'number' && Number.isFinite(rawEntityMeta.incorporation_year)
      ? String(rawEntityMeta.incorporation_year)
      : typeof rawEntityMeta.incorporation_year === 'string' && rawEntityMeta.incorporation_year.trim()
        ? rawEntityMeta.incorporation_year.trim()
        : null;
  const cinLlpin = resolveEntityIdentifier(
    rawEntityMeta.cin_llpin,
    rawEntityMeta.cin_llpin_redacted === true
  );
  const gstin = resolveEntityIdentifier(
    rawEntityMeta.gstin,
    rawEntityMeta.gstin_redacted === true
  );
  const entityDetails: EntityDetailsData | null =
    legalEntityType || incorporationYear || cinLlpin || gstin
      ? {
          legalEntityType,
          incorporationYear,
          cinLlpin,
          gstin,
        }
      : null;

  const riskRegister = Array.isArray(gre.risk_register) ? gre.risk_register : [];
  const litigationState = resolveBooleanStateDisplay(gre.legal_disputes?.pending_litigation, {
    trueLabel: 'Yes — litigation disclosed',
    falseLabel: 'No pending litigation disclosed',
    nullLabel: 'Litigation status not disclosed',
  });
  const legalDetailsRedacted = Boolean(gre.legal_disputes?.details_redacted);
  const hasRedactedClaimOrEntity =
    founderEvidenceClaims.some((c) => c.redacted) ||
    entityDetails?.cinLlpin?.state === 'restricted' ||
    entityDetails?.gstin?.state === 'restricted';
  const trustData: TrustEvidenceAndRisksData = {
    verificationBadge: getVentureVerificationBadge(venture.verification_status),
    diligenceFindings,
    founderClaims: claims,
    founderEvidenceClaims,
    entityDetails,
    riskRegister,
    legalDisputes: {
      pendingLitigationState: litigationState,
      detailsRedacted: legalDetailsRedacted,
      details: legalDetailsRedacted ? null : (gre.legal_disputes?.details ?? null),
    },
    missingInformation: Array.isArray(venture.missing_information) ? venture.missing_information : [],
    contradictions: Array.isArray((ddf as any).contradictions) ? (ddf as any).contradictions : [],
    legacySnapshot: legalDetailsRedacted || riskRegister.length > 0 ? null : extractLegacyTrustSnapshot(venture),
  };
  const s14: UniversalSectionEnvelope<TrustEvidenceAndRisksData> = {
    id: 'trust_evidence_and_risks',
    number: 14,
    chapter: 'TRUST',
    title: 'Trust, Evidence & Material Risks',
    status: legalDetailsRedacted
      ? 'restricted'
      : riskRegister.length > 0 && founderEvidenceClaims.length > 0 && !hasRedactedClaimOrEntity
        ? 'available'
        : 'partial',
    provenance: legalDetailsRedacted ? restrictedProv : founderProv,
    data: trustData,
  };

  // ── Section 15: Connect with Founder & Q&A ──
  const qaItems = Array.isArray(venture.custom_answers?.investor_qa)
    ? venture.custom_answers!.investor_qa!
    : [];
  const connStatus = venture.connection_status ?? null;
  const connectData: ConnectWithFounderData = {
    connectionId: venture.connection_id ?? null,
    connectionStatus: connStatus,
    canRequestConnection: !connStatus || connStatus === 'DECLINED',
    canMessageDirectly: connStatus === 'APPROVED' || connStatus === 'CONNECTED',
    canBookAppointment: connStatus === 'APPROVED' || connStatus === 'CONNECTED',
    clarificationItems: qaItems,
  };
  const s15: UniversalSectionEnvelope<ConnectWithFounderData> = {
    id: 'connect_with_founder',
    number: 15,
    chapter: 'CONNECT',
    title: 'Connect with Founder & Clarifications',
    status: 'available',
    provenance: founderProv,
    data: connectData,
  };

  const allSections: Array<UniversalSectionEnvelope<unknown>> = [
    s1,
    s2,
    s3,
    s4,
    s5,
    s6,
    s7,
    s8,
    s9,
    s10,
    s11,
    s12,
    s13,
    s14,
    s15,
  ];

  const chapters: Array<{ key: UniversalChapterKey; label: string; sectionNumbers: number[] }> = [
    { key: 'OVERVIEW', label: 'Chapter 1 · Opportunity & Fit', sectionNumbers: [1, 2, 3, 4] },
    { key: 'MY_MONEY', label: 'Chapter 2 · Capital & Participation', sectionNumbers: [5, 6, 7, 8] },
    { key: 'RETURNS', label: 'Chapter 3 · Revenue & Returns', sectionNumbers: [9, 10] },
    { key: 'TRUST', label: 'Chapter 4 · People, Governance & Risk', sectionNumbers: [11, 12, 13, 14] },
    { key: 'CONNECT', label: 'Chapter 5 · Engagement & Q&A', sectionNumbers: [15] },
  ];

  return {
    ventureId: venture.id,
    venture,
    chapters,
    sections: {
      ventureOverview: s1,
      investorCompatibility: s2,
      businessPerformance: s3,
      marketAndGrowth: s4,
      capitalComposition: s5,
      useOfFunds: s6,
      interactiveMyMoney: s7,
      followYourMoney: s8,
      revenueEcosystem: s9,
      returnsAndDownside: s10,
      founderAndTeam: s11,
      businessReadiness: s12,
      investorRightsAndExit: s13,
      trustEvidenceAndRisks: s14,
      connectWithFounder: s15,
    },
    allSections,
  };
}

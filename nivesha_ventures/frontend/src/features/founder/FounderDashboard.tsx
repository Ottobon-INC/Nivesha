import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { VentureDetail, User, Connection, FounderProfile } from '../../shared/types';
import { Api } from '../../shared/api';
import { formatINR } from '../../shared/formatters';
import { VentureDetailModal } from '../../components/VentureDetailModal';
import { FounderEmptyState } from './components/FounderEmptyState';
import { FounderMoneyInput } from './components/FounderMoneyInput';
import {
  AnnualFinancialRow,
  buildAuthoritativeDossierSections,
  buildFounderEvidencePayload,
  CalculatedMetricItem,
  CANONICAL_ARRANGEMENT_OPTIONS,
  CANONICAL_SECTOR_OPTIONS,
  CANONICAL_STAGE_OPTIONS,
  CanonicalArrangement,
  CanonicalSector,
  CanonicalStage,
  CapitalAllocationItem,
  computeAllMetricsClient,
  computeFiveReadinessIndicators,
  createEmptyAnnualFinancialRow,
  createEmptyMoneyField,
  deriveExperienceRangeBucket,
  deriveProductRevenueShares,
  deriveRemainingCapital,
  deriveStandingWorkingCapital,
  extractFounderEvidenceClaims,
  extractFounderNarrativePart,
  isHistoricalInterestNaAllowed,
  LegacyEvidenceItem,
  MoneyINRField,
  normalizeCanonicalArrangement,
  normalizeCanonicalSector,
  normalizeCanonicalStage,
  ProductLineItem,
  STANDARD_SECTION_KEYS,
  STANDARD_SECTION_META,
  validateAllocationNoDoubleCount,
  validateGrowthScenariosClient,
} from './founderIntelligence';
import {
  clearFounderSessionState,
  getFounderSessionState,
  isLikelyConnectionError,
  listVentureSessionDrafts,
  saveFounderProfileSessionDraft,
  saveVentureSessionDraft,
  syncFounderSessionAccount,
} from './founderSessionStore';

interface FounderDashboardProps {
  currentUser: User | null;
  initialTab?: 'SECTIONS' | 'PROFILE' | 'CONNECTIONS' | 'EVIDENCE' | 'DISCOVERY' | 'FOUNDER_PROFILE';
  onOpenBuilder: () => void;
  onOpenOnboarding?: () => void;
  onOpenChat: (connectionId: string) => void;
  onOpenLogin: () => void;
  onSelectVenture?: (ventureId: string) => void;
}

interface CustomSectionItem {
  id: string;
  num: string;
  title: string;
  content: string;
  source: string;
}

const numOrNull = (raw: string): number | null => {
  if (raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

const inputCls: React.CSSProperties = {
  width: '100%',
  padding: '9px 12px',
  border: '1px solid #cbd5e1',
  borderRadius: '6px',
  background: '#ffffff',
  fontSize: '13.5px',
  color: '#0f172a',
  boxSizing: 'border-box',
};

const lblCls: React.CSSProperties = {
  display: 'block',
  fontSize: '12px',
  fontWeight: 600,
  color: '#334155',
  marginBottom: '5px',
};

export const FounderDashboard: React.FC<FounderDashboardProps> = ({
  currentUser,
  initialTab,
  onOpenBuilder,
  onOpenOnboarding,
  onOpenChat,
  onOpenLogin,
}) => {
  const [ventures, setVentures] = useState<VentureDetail[]>([]);
  const [selectedVentureId, setSelectedVentureId] = useState<string | null>(null);
  const [founderProfile, setFounderProfile] = useState<FounderProfile | null>(null);
  const [sessionOnboarding, setSessionOnboarding] = useState<Record<string, any>>({});
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dbDisconnected, setDbDisconnected] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    'SECTIONS' | 'PROFILE' | 'CONNECTIONS' | 'EVIDENCE' | 'DISCOVERY' | 'FOUNDER_PROFILE'
  >(initialTab || 'SECTIONS');
  const [previewModalOpen, setPreviewModalOpen] = useState(false);

  // Founder Profile Edit State (zero hardcoded fake defaults)
  const [fpFullName, setFpFullName] = useState(currentUser?.full_name || '');
  const [fpTitle, setFpTitle] = useState(currentUser?.title || '');
  const [fpFirm, setFpFirm] = useState(currentUser?.firm_or_company || '');
  const [fpBio, setFpBio] = useState(currentUser?.bio || '');
  const [fpAvatarUrl, setFpAvatarUrl] = useState(currentUser?.avatar_url || '');
  const [fpRoleArchetype, setFpRoleArchetype] = useState('');
  const [fpExperienceYears, setFpExperienceYears] = useState('');
  const [fpCoreExpertise, setFpCoreExpertise] = useState('');
  const [fpContinuityPlan, setFpContinuityPlan] = useState('');
  const [fpThreeYearGoal, setFpThreeYearGoal] = useState('');
  const [fpBottleneck, setFpBottleneck] = useState('');
  const [fpInvestorStyle, setFpInvestorStyle] = useState('');
  const [fpUpdateCadence, setFpUpdateCadence] = useState('');
  const [fpAiSummary, setFpAiSummary] = useState('');

  // Canonical Venture Core & Structured Financial Editor State (single source matching selected venture)
  const [companyName, setCompanyName] = useState('');
  const [tagLine, setTagLine] = useState('');
  const [businessContext, setBusinessContext] = useState('');
  const [sector, setSector] = useState<CanonicalSector>('OTHER');
  const [customSector, setCustomSector] = useState('');
  const [stage, setStage] = useState<CanonicalStage>('OTHER');
  const [customStage, setCustomStage] = useState('');
  const [location, setLocation] = useState('');
  const [capitalTarget, setCapitalTarget] = useState<number | null>(null);
  const [ticketMin, setTicketMin] = useState<number | null>(null);
  const [ticketMax, setTicketMax] = useState<number | null>(null);
  const [proposedArrangement, setProposedArrangement] = useState<CanonicalArrangement>('NEED_GUIDANCE');
  const [payoutFrequency, setPayoutFrequency] = useState('');
  const [heroImageUrl, setHeroImageUrl] = useState('');
  const [pitchDeckUrl, setPitchDeckUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');

  // Structured Track Record, Growth, Capital & Returns inside Tab 2
  const [annualFinancials, setAnnualFinancials] = useState<AnnualFinancialRow[]>([]);
  const [totalAssets, setTotalAssets] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [totalLiabilities, setTotalLiabilities] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [shareholdersEquity, setShareholdersEquity] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [totalDebt, setTotalDebt] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [currentAssets, setCurrentAssets] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [currentLiabilities, setCurrentLiabilities] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));

  const [capitalSecured, setCapitalSecured] = useState<MoneyINRField>(() => createEmptyMoneyField('AUTHORIZED_INVESTOR'));
  const [contingencyAllocation, setContingencyAllocation] = useState<MoneyINRField>(() => createEmptyMoneyField('AUTHORIZED_INVESTOR'));
  const [allocationItems, setAllocationItems] = useState<CapitalAllocationItem[]>([]);
  const [baseIncRev, setBaseIncRev] = useState<number | null>(null);
  const [optIncRev, setOptIncRev] = useState<number | null>(null);
  const [downIncRev, setDownIncRev] = useState<number | null>(null);
  const [initialOutlayInr, setInitialOutlayInr] = useState<number | null>(null);
  const [valuationDate, setValuationDate] = useState('');
  const [discountRatePct, setDiscountRatePct] = useState<number | null>(null);

  // Additional Canonical Inline Editors & Progressive Drawers in Tab 2
  const [productLines, setProductLines] = useState<ProductLineItem[]>([]);
  const [isFragmentedB2C, setIsFragmentedB2C] = useState(false);
  const [top1CustomerPct, setTop1CustomerPct] = useState<number | null>(null);
  const [top5CustomerPct, setTop5CustomerPct] = useState<number | null>(null);
  const [personalCapitalInvested, setPersonalCapitalInvested] = useState<MoneyINRField>(() =>
    createEmptyMoneyField('AUTHORIZED_INVESTOR')
  );
  const [founderOwnershipPct, setFounderOwnershipPct] = useState<number | null>(null);
  const [expectedPaymentSources, setExpectedPaymentSources] = useState<string[]>([]);
  const [hasFollowOnObligations, setHasFollowOnObligations] = useState<boolean | null>(null);
  const [followOnAmount, setFollowOnAmount] = useState<MoneyINRField>(() =>
    createEmptyMoneyField('AUTHORIZED_INVESTOR')
  );
  const [followOnDate, setFollowOnDate] = useState('');
  const [accountsReceivable, setAccountsReceivable] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [accountsPayable, setAccountsPayable] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [standingWorkingCapital, setStandingWorkingCapital] = useState<MoneyINRField>(() =>
    createEmptyMoneyField('POST_CONSENT')
  );
  const [hasContingentLiabilities, setHasContingentLiabilities] = useState<boolean | null>(null);
  const [contingentLiabAmount, setContingentLiabAmount] = useState<MoneyINRField>(() =>
    createEmptyMoneyField('POST_CONSENT')
  );
  const [proposedExitMechanism, setProposedExitMechanism] = useState('');
  const [disputeResolutionMechanism, setDisputeResolutionMechanism] = useState('');
  const [expandedFinRows, setExpandedFinRows] = useState<Record<number, boolean>>({});
  const [showExtendedBalanceSheet, setShowExtendedBalanceSheet] = useState(false);
  const [founderNarratives, setFounderNarratives] = useState<Record<string, string>>({});

  // Custom Sections & Authoritative 10-Section Preserved Narratives
  const [customSections, setCustomSections] = useState<CustomSectionItem[]>([]);
  const [showAddSectionModal, setShowAddSectionModal] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newSectionContent, setNewSectionContent] = useState('');
  const [newSectionSource, setNewSectionSource] = useState('FOUNDER DECLARATION');

  // Evidence Checklist State (DEP-04 strictly founder_evidence.claims[])
  const [evidenceItems, setEvidenceItems] = useState<LegacyEvidenceItem[]>([]);
  const [showAddEvidence, setShowAddEvidence] = useState(false);
  const [newEvidenceLabel, setNewEvidenceLabel] = useState('');
  const [newEvidenceNote, setNewEvidenceNote] = useState('');
  const [newEvidencePeriod, setNewEvidencePeriod] = useState('');
  const [newEvidenceConf, setNewEvidenceConf] = useState<'PUBLIC_SUMMARY' | 'AUTHORIZED_INVESTOR' | 'POST_CONSENT' | 'RESTRICTED_REVIEWER'>('AUTHORIZED_INVESTOR');
  const [newEvidenceStatus, setNewEvidenceStatus] = useState<'SUPPORTED' | 'UNRESOLVED_CHECK'>('SUPPORTED');

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const hydrateSelectedVenture = useCallback((v: VentureDetail | null) => {
    if (!v) return;
    setCompanyName(v.company_name || '');
    setTagLine(v.tag_line || '');
    setBusinessContext(v.business_context || '');
    const normSector = normalizeCanonicalSector(v.sector);
    setSector(normSector);
    setCustomSector(normSector === 'OTHER' && v.sector !== 'OTHER' ? v.sector : '');
    const normStage = normalizeCanonicalStage(v.stage);
    setStage(normStage);
    setCustomStage(normStage === 'OTHER' && v.stage !== 'OTHER' ? v.stage : '');
    setLocation(v.location || '');
    setCapitalTarget(v.capital_target || null);
    setTicketMin(v.ticket_min ?? null);
    setTicketMax(v.ticket_max ?? null);
    setProposedArrangement(normalizeCanonicalArrangement(v.proposed_arrangement));
    setHeroImageUrl(v.hero_image_url || '');
    setPitchDeckUrl(v.pitch_deck_url || '');
    setVideoUrl(v.video_url || '');

    const track = (v.operating_track_record || {}) as Record<string, any>;
    setAnnualFinancials(Array.isArray(track.annual_financials) ? track.annual_financials : []);
    const pos = (track.current_position || {}) as Record<string, any>;
    setTotalAssets(pos.total_assets_inr || createEmptyMoneyField('POST_CONSENT'));
    setTotalLiabilities(pos.total_liabilities_inr || createEmptyMoneyField('POST_CONSENT'));
    setShareholdersEquity(pos.shareholders_equity_inr || createEmptyMoneyField('POST_CONSENT'));
    setTotalDebt(pos.total_debt_inr || createEmptyMoneyField('POST_CONSENT'));
    setCurrentAssets(pos.current_assets_inr || createEmptyMoneyField('POST_CONSENT'));
    setCurrentLiabilities(pos.current_liabilities_inr || createEmptyMoneyField('POST_CONSENT'));
    setAccountsReceivable(pos.accounts_receivable_inr || createEmptyMoneyField('POST_CONSENT'));
    setAccountsPayable(pos.accounts_payable_inr || createEmptyMoneyField('POST_CONSENT'));
    setStandingWorkingCapital(pos.working_capital_requirement_inr || createEmptyMoneyField('POST_CONSENT'));
    setHasContingentLiabilities(pos.contingent_liabilities?.has_contingent_liabilities ?? null);
    setContingentLiabAmount(pos.contingent_liabilities?.amount_inr || createEmptyMoneyField('POST_CONSENT'));

    const arr = (v.arrangement_details || {}) as Record<string, any>;
    const capVal = (arr.capital_and_valuation || {}) as Record<string, any>;
    const ret = (arr.returns || {}) as Record<string, any>;
    setCapitalSecured(capVal.capital_secured_inr || createEmptyMoneyField('AUTHORIZED_INVESTOR'));
    setContingencyAllocation(capVal.contingency_allocation_inr || createEmptyMoneyField('AUTHORIZED_INVESTOR'));
    setAllocationItems(Array.isArray(capVal.capital_allocation_items) ? capVal.capital_allocation_items : []);
    setPayoutFrequency(ret.payout_frequency || '');
    setExpectedPaymentSources(Array.isArray(ret.expected_payment_sources) ? ret.expected_payment_sources : []);
    setHasFollowOnObligations(ret.additional_capital_obligations?.has_obligations ?? null);
    setFollowOnAmount(ret.additional_capital_obligations?.amount_inr || createEmptyMoneyField('AUTHORIZED_INVESTOR'));
    setFollowOnDate(ret.additional_capital_obligations?.obligation_date || '');
    setInitialOutlayInr(ret.initial_investment_inr ?? null);
    setValuationDate(ret.valuation_date || '');
    setDiscountRatePct(ret.discount_rate_pct ?? null);

    const growth = (v.growth_plan || {}) as Record<string, any>;
    const mkt = (growth.market_model || {}) as Record<string, any>;
    setProductLines(
      Array.isArray(mkt.revenue_breakdown) && mkt.revenue_breakdown.length > 0
        ? mkt.revenue_breakdown
        : Array.isArray(track.product_lines)
          ? track.product_lines
          : []
    );
    const cust = (mkt.customer_concentration || track.top_customers_summary || {}) as Record<string, any>;
    setIsFragmentedB2C(Boolean(cust.is_fragmented_b2c));
    setTop1CustomerPct(cust.top_1_pct ?? null);
    setTop5CustomerPct(cust.top_5_pct ?? null);

    const fgov = ((v.continuity_plan as any)?.founder_governance || {}) as Record<string, any>;
    setPersonalCapitalInvested(fgov.personal_capital_invested_inr || createEmptyMoneyField('AUTHORIZED_INVESTOR'));
    setFounderOwnershipPct(fgov.founder_ownership_pct ?? null);

    const drv = (growth.growth_drivers || {}) as Record<string, any>;
    setBaseIncRev(drv.scenarios?.base?.projected_incremental_revenue_inr ?? null);
    setOptIncRev(drv.scenarios?.optimistic?.projected_incremental_revenue_inr ?? null);
    setDownIncRev(drv.scenarios?.downside?.projected_incremental_revenue_inr ?? null);

    const story = (v.venture_story || {}) as Record<string, any>;
    const gre = (story.governance_risk_exit || {}) as Record<string, any>;
    setProposedExitMechanism(gre.proposed_exit_mechanism || arr.arrangement_specific?.equity?.exit_route_preference || '');
    setDisputeResolutionMechanism(gre.dispute_resolution_mechanism || '');

    const baselineSync = buildAuthoritativeDossierSections({ venture: v });
    const nextNarratives: Record<string, string> = {};
    for (const key of STANDARD_SECTION_KEYS) {
      const explicit = story.founder_narratives?.[key];
      const extracted = extractFounderNarrativePart(story[key], explicit);
      if (extracted) {
        nextNarratives[key] = extracted;
      } else if (
        !story.founder_narratives &&
        typeof story[key] === 'string' &&
        story[key].trim() &&
        story[key].trim() !== baselineSync.structured_summaries[key].trim()
      ) {
        // Preserve independent legacy Founder prose without silently overwriting
        nextNarratives[key] = story[key].trim();
      } else {
        nextNarratives[key] = '';
      }
    }
    setFounderNarratives(nextNarratives);

    const loadedCustom =
      (story.custom_sections as CustomSectionItem[]) ||
      (arr.custom_sections as CustomSectionItem[]) ||
      [];
    setCustomSections(loadedCustom);
    setEvidenceItems(extractFounderEvidenceClaims(v));
  }, []);

  const loadData = useCallback(async () => {
    syncFounderSessionAccount(currentUser?.id);
    if (!currentUser || currentUser.role !== 'FOUNDER') {
      setLoading(false);
      return;
    }

    const sessionState = getFounderSessionState(currentUser.id);
    setSessionOnboarding(sessionState?.onboardingAnswers || {});
    let disconnected = Boolean(sessionState?.isDatabaseDisconnected);
    let remoteVentures: VentureDetail[] = [];
    let remoteProfile: Partial<FounderProfile> | null = sessionState?.founderProfile || null;
    let remoteConnections: Connection[] = [];

    if (Api.getToken()) {
      try {
        const [mineVenture, cList, fp] = await Promise.all([
          Api.getMyVenture().catch((e: unknown) => {
            if (isLikelyConnectionError(e)) disconnected = true;
            return null;
          }),
          Api.getConnections().catch((e: unknown) => {
            if (isLikelyConnectionError(e)) disconnected = true;
            return [] as Connection[];
          }),
          Api.getFounderProfile().catch((e: unknown) => {
            if (isLikelyConnectionError(e)) disconnected = true;
            return null;
          }),
        ]);
        if (mineVenture) remoteVentures = [mineVenture];
        remoteConnections = cList;
        if (fp) remoteProfile = fp;
      } catch (e) {
        if (isLikelyConnectionError(e)) disconnected = true;
      }
    } else {
      disconnected = true;
    }

    const sessionDrafts = listVentureSessionDrafts(currentUser.id);
    const mergedById = new Map<string, VentureDetail>();
    remoteVentures.forEach((v) => mergedById.set(v.id, v));
    sessionDrafts.forEach((d) => {
      if (!mergedById.has(d.id)) mergedById.set(d.id, d);
    });
    const combinedVentures = Array.from(mergedById.values());

    setDbDisconnected(disconnected);
    setVentures(combinedVentures);
    setConnections(remoteConnections);
    setFounderProfile(remoteProfile as FounderProfile | null);

    const onb = sessionState?.onboardingAnswers || remoteProfile?.raw_discovery_answers || {};
    setFpFullName(remoteProfile?.full_name || currentUser.full_name || '');
    setFpTitle(remoteProfile?.title || currentUser.title || '');
    setFpFirm(remoteProfile?.firm_or_company || currentUser.firm_or_company || '');
    setFpBio(remoteProfile?.bio || currentUser.bio || '');
    setFpAvatarUrl(remoteProfile?.avatar_url || currentUser.avatar_url || '');
    setFpRoleArchetype(remoteProfile?.role_archetype || onb.role_archetype || '');
    setFpExperienceYears(
      remoteProfile?.experience_years ||
        (onb.experience_years !== undefined ? String(onb.experience_years) : '')
    );
    setFpCoreExpertise(
      remoteProfile?.core_expertise?.join(', ') ||
        (Array.isArray(onb.core_expertise) ? onb.core_expertise.join(', ') : '')
    );
    setFpContinuityPlan(remoteProfile?.continuity_backup_plan || onb.continuity_backup_plan || '');
    setFpThreeYearGoal(remoteProfile?.three_year_goal || onb.three_year_goal || '');
    setFpBottleneck(remoteProfile?.biggest_bottleneck || onb.biggest_bottleneck || '');
    setFpInvestorStyle(remoteProfile?.investor_involvement_pref || onb.investor_involvement_pref || '');
    setFpUpdateCadence(remoteProfile?.update_cadence || onb.update_cadence || '');
    setFpAiSummary(remoteProfile?.ai_summary || sessionState?.onboardingAnalysis?.founder_summary || '');

    const nextActiveId =
      selectedVentureId && mergedById.has(selectedVentureId)
        ? selectedVentureId
        : combinedVentures[0]?.id || null;
    setSelectedVentureId(nextActiveId);
    hydrateSelectedVenture(nextActiveId ? mergedById.get(nextActiveId) || null : null);
    setLoading(false);
  }, [currentUser, hydrateSelectedVenture, selectedVentureId]);

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const venture = useMemo(
    () => ventures.find((item) => item.id === selectedVentureId) || ventures[0] || null,
    [ventures, selectedVentureId]
  );

  // Merge live edits into VentureDetail view cleanly for calculations, readiness & preview
  const liveVentureSnapshot = useMemo<VentureDetail | null>(() => {
    if (!venture) return null;
    const updatedTrack = {
      ...(venture.operating_track_record || {}),
      product_lines: deriveProductRevenueShares(productLines),
      top_customers_summary: {
        ...(venture.operating_track_record?.top_customers_summary || {}),
        is_fragmented_b2c: isFragmentedB2C,
        top_1_pct: top1CustomerPct,
        top_5_pct: top5CustomerPct,
      },
      annual_financials: annualFinancials,
      current_position: {
        ...(venture.operating_track_record?.current_position || {}),
        total_assets_inr: totalAssets,
        total_liabilities_inr: totalLiabilities,
        shareholders_equity_inr: shareholdersEquity,
        total_debt_inr: totalDebt,
        current_assets_inr: currentAssets,
        current_liabilities_inr: currentLiabilities,
        accounts_receivable_inr: accountsReceivable,
        accounts_payable_inr: accountsPayable,
        working_capital_requirement_inr: standingWorkingCapital,
        contingent_liabilities: {
          ...(venture.operating_track_record?.current_position?.contingent_liabilities || {}),
          has_contingent_liabilities: hasContingentLiabilities,
          amount_inr: contingentLiabAmount,
          confidentiality: 'POST_CONSENT',
        },
      },
    };
    const updatedGrowth = {
      ...(venture.growth_plan || {}),
      market_model: {
        ...(venture.growth_plan?.market_model || {}),
        revenue_breakdown: deriveProductRevenueShares(productLines),
        customer_concentration: {
          ...(venture.growth_plan?.market_model?.customer_concentration || {}),
          is_fragmented_b2c: isFragmentedB2C,
          top_1_pct: top1CustomerPct,
          top_5_pct: top5CustomerPct,
        },
      },
      growth_drivers: {
        ...(venture.growth_plan?.growth_drivers || {}),
        scenarios: {
          ...(venture.growth_plan?.growth_drivers?.scenarios || {}),
          base: {
            ...(venture.growth_plan?.growth_drivers?.scenarios?.base || {}),
            projected_incremental_revenue_inr: baseIncRev,
          },
          optimistic: {
            ...(venture.growth_plan?.growth_drivers?.scenarios?.optimistic || {}),
            projected_incremental_revenue_inr: optIncRev,
          },
          downside: {
            ...(venture.growth_plan?.growth_drivers?.scenarios?.downside || {}),
            projected_incremental_revenue_inr: downIncRev,
          },
        },
      },
    };
    const updatedArr = {
      ...(venture.arrangement_details || {}),
      custom_sections: customSections,
      capital_and_valuation: {
        ...(venture.arrangement_details?.capital_and_valuation || {}),
        capital_secured_inr: capitalSecured,
        contingency_allocation_inr: contingencyAllocation,
        capital_allocation_items: allocationItems,
      },
      returns: {
        ...(venture.arrangement_details?.returns || {}),
        payout_frequency: payoutFrequency || null,
        expected_payment_sources: expectedPaymentSources,
        additional_capital_obligations: {
          ...(venture.arrangement_details?.returns?.additional_capital_obligations || {}),
          has_obligations: hasFollowOnObligations,
          amount_inr: followOnAmount,
          obligation_date: followOnDate || null,
        },
        initial_investment_inr: initialOutlayInr,
        valuation_date: valuationDate || null,
        discount_rate_pct: discountRatePct,
      },
    };
    const updatedCont = {
      ...(venture.continuity_plan || {}),
      founder_governance: {
        ...((venture.continuity_plan as any)?.founder_governance || {}),
        personal_capital_invested_inr: personalCapitalInvested,
        founder_ownership_pct: founderOwnershipPct,
      },
    };
    const updatedGre = {
      ...((venture.venture_story as any)?.governance_risk_exit || {}),
      proposed_exit_mechanism: proposedExitMechanism || null,
      dispute_resolution_mechanism: disputeResolutionMechanism || null,
    };
    const evPayload = buildFounderEvidencePayload(venture.custom_answers, evidenceItems);
    const provisionalVenture = {
      ...venture,
      company_name: companyName || venture.company_name,
      tag_line: tagLine,
      business_context: businessContext,
      sector: sector === 'OTHER' ? customSector.trim() || 'OTHER' : sector,
      stage: stage === 'OTHER' ? customStage.trim() || 'OTHER' : stage,
      location,
      capital_target: capitalTarget ?? venture.capital_target,
      ticket_min: ticketMin ?? undefined,
      ticket_max: ticketMax ?? undefined,
      proposed_arrangement: proposedArrangement,
      hero_image_url: heroImageUrl || undefined,
      pitch_deck_url: pitchDeckUrl || undefined,
      video_url: videoUrl || undefined,
      operating_track_record: updatedTrack,
      growth_plan: updatedGrowth,
      arrangement_details: updatedArr,
      continuity_plan: updatedCont,
      custom_answers: evPayload.custom_answers,
      venture_story: {
        ...venture.venture_story,
        governance_risk_exit: updatedGre,
        founder_narratives: founderNarratives,
      },
    };
    const syncedDossier = buildAuthoritativeDossierSections({
      venture: provisionalVenture,
      founderProfile: {
        role_archetype: fpRoleArchetype || founderProfile?.role_archetype,
        experience_years: fpExperienceYears || founderProfile?.experience_years,
        continuity_backup_plan: fpContinuityPlan || founderProfile?.continuity_backup_plan,
        three_year_goal: fpThreeYearGoal || founderProfile?.three_year_goal,
        investor_involvement_pref: fpInvestorStyle || founderProfile?.investor_involvement_pref,
        update_cadence: fpUpdateCadence || founderProfile?.update_cadence,
      },
    });
    return {
      ...provisionalVenture,
      venture_story: {
        ...venture.venture_story,
        ...syncedDossier.composed_sections,
        governance_risk_exit: updatedGre,
        founder_narratives: syncedDossier.founder_narratives,
        custom_sections: customSections,
      },
    };
  }, [
    venture,
    annualFinancials,
    productLines,
    isFragmentedB2C,
    top1CustomerPct,
    top5CustomerPct,
    totalAssets,
    totalLiabilities,
    shareholdersEquity,
    totalDebt,
    currentAssets,
    currentLiabilities,
    accountsReceivable,
    accountsPayable,
    standingWorkingCapital,
    hasContingentLiabilities,
    contingentLiabAmount,
    baseIncRev,
    optIncRev,
    downIncRev,
    customSections,
    capitalSecured,
    contingencyAllocation,
    allocationItems,
    payoutFrequency,
    expectedPaymentSources,
    hasFollowOnObligations,
    followOnAmount,
    followOnDate,
    initialOutlayInr,
    valuationDate,
    discountRatePct,
    personalCapitalInvested,
    founderOwnershipPct,
    proposedExitMechanism,
    disputeResolutionMechanism,
    evidenceItems,
    founderNarratives,
    fpRoleArchetype,
    fpExperienceYears,
    fpContinuityPlan,
    fpThreeYearGoal,
    fpInvestorStyle,
    fpUpdateCadence,
    founderProfile,
    companyName,
    tagLine,
    businessContext,
    sector,
    customSector,
    stage,
    customStage,
    location,
    capitalTarget,
    ticketMin,
    ticketMax,
    proposedArrangement,
    heroImageUrl,
    pitchDeckUrl,
    videoUrl,
  ]);

  const liveDossierSync = useMemo(
    () =>
      buildAuthoritativeDossierSections({
        venture: liveVentureSnapshot,
        founderProfile: {
          role_archetype: fpRoleArchetype || founderProfile?.role_archetype,
          experience_years: fpExperienceYears || founderProfile?.experience_years,
          continuity_backup_plan: fpContinuityPlan || founderProfile?.continuity_backup_plan,
          three_year_goal: fpThreeYearGoal || founderProfile?.three_year_goal,
          investor_involvement_pref: fpInvestorStyle || founderProfile?.investor_involvement_pref,
          update_cadence: fpUpdateCadence || founderProfile?.update_cadence,
        },
      }),
    [
      liveVentureSnapshot,
      fpRoleArchetype,
      fpExperienceYears,
      fpContinuityPlan,
      fpThreeYearGoal,
      fpInvestorStyle,
      fpUpdateCadence,
      founderProfile,
    ]
  );

  const metricsDisplay = useMemo<Record<string, CalculatedMetricItem>>(() => {
    const serverMetrics = (venture as any)?.calculated_metrics?.metrics;
    const computed = computeAllMetricsClient({
      capital_target: liveVentureSnapshot?.capital_target,
      operating_track_record: liveVentureSnapshot?.operating_track_record,
      growth_plan: liveVentureSnapshot?.growth_plan,
      arrangement_details: liveVentureSnapshot?.arrangement_details,
    }).metrics;

    if (serverMetrics && typeof serverMetrics === 'object') {
      const merged: Record<string, CalculatedMetricItem> = { ...computed };
      for (const [k, val] of Object.entries(serverMetrics as Record<string, any>)) {
        merged[k] = {
          ...(val as CalculatedMetricItem),
          calculation_source: 'BACKEND_VERIFIED',
        };
      }
      return merged;
    }
    return computed;
  }, [venture, liveVentureSnapshot]);

  const readiness = useMemo(
    () =>
      computeFiveReadinessIndicators({
        venture: liveVentureSnapshot,
        founderProfile: {
          role_archetype: fpRoleArchetype || founderProfile?.role_archetype,
          experience_years: fpExperienceYears || founderProfile?.experience_years,
          continuity_backup_plan: fpContinuityPlan || founderProfile?.continuity_backup_plan,
        },
      }),
    [liveVentureSnapshot, fpRoleArchetype, fpExperienceYears, fpContinuityPlan, founderProfile]
  );

  const persistVentureChange = async (
    updatedLocal: VentureDetail,
    payload: Partial<VentureDetail>,
    successMsg: string
  ) => {
    if (!currentUser) return;
    if (!Api.getToken() || dbDisconnected || updatedLocal.id.startsWith('session-')) {
      saveVentureSessionDraft(currentUser.id, updatedLocal, true);
      setVentures((prev) => prev.map((v) => (v.id === updatedLocal.id ? updatedLocal : v)));
      setDbDisconnected(true);
      showToast(`${successMsg} (Saved to session draft — DB disconnected)`);
      return;
    }

    try {
      setSaving(true);
      const saved = await Api.updateMyVenture(updatedLocal.id, payload);
      saveVentureSessionDraft(currentUser.id, saved, false);
      setVentures((prev) => prev.map((v) => (v.id === saved.id ? saved : v)));
      showToast(successMsg);
    } catch (err: any) {
      if (isLikelyConnectionError(err)) {
        setDbDisconnected(true);
        saveVentureSessionDraft(currentUser.id, updatedLocal, true);
        setVentures((prev) => prev.map((v) => (v.id === updatedLocal.id ? updatedLocal : v)));
        showToast(`${successMsg} (Saved in session memory — DB unavailable)`);
      } else {
        alert(`Failed to save changes: ${err?.message || 'Unknown error'}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveVentureSnapshot) return;

    if (capitalTarget !== null && allocationItems.length > 0) {
      const check = validateAllocationNoDoubleCount(
        capitalTarget,
        allocationItems.map((i) => ({
          item: i.item,
          category: i.category,
          amount_inr: Number(i.amount_inr || 0),
        })),
        Number(contingencyAllocation.value || 0)
      );
      if (!check.valid) {
        alert(check.error);
        return;
      }
    }
    if (baseIncRev !== null || optIncRev !== null || downIncRev !== null) {
      const scCheck = validateGrowthScenariosClient({
        baseIncrementalRev: baseIncRev,
        optimisticIncrementalRev: optIncRev,
        downsideIncrementalRev: downIncRev,
      });
      if (!scCheck.valid) {
        alert(scCheck.error);
        return;
      }
    }

    const payload: Partial<VentureDetail> = {
      company_name: liveVentureSnapshot.company_name,
      tag_line: liveVentureSnapshot.tag_line,
      business_context: liveVentureSnapshot.business_context,
      sector: liveVentureSnapshot.sector,
      stage: liveVentureSnapshot.stage,
      location: liveVentureSnapshot.location,
      capital_target: liveVentureSnapshot.capital_target,
      ticket_min: liveVentureSnapshot.ticket_min,
      ticket_max: liveVentureSnapshot.ticket_max,
      proposed_arrangement: liveVentureSnapshot.proposed_arrangement,
      hero_image_url: liveVentureSnapshot.hero_image_url,
      pitch_deck_url: liveVentureSnapshot.pitch_deck_url,
      video_url: liveVentureSnapshot.video_url,
      capital_structures: [liveVentureSnapshot.proposed_arrangement || 'NEED_GUIDANCE'],
      operating_track_record: liveVentureSnapshot.operating_track_record,
      growth_plan: liveVentureSnapshot.growth_plan,
      arrangement_details: liveVentureSnapshot.arrangement_details,
      continuity_plan: liveVentureSnapshot.continuity_plan,
      venture_story: liveVentureSnapshot.venture_story,
    };
    await persistVentureChange(
      liveVentureSnapshot,
      payload,
      'Structured financials updated & synchronized cleanly across Dossier sections!'
    );
  };

  const handleSaveSections = async () => {
    if (!liveVentureSnapshot) return;
    await persistVentureChange(
      liveVentureSnapshot,
      {
        venture_story: liveVentureSnapshot.venture_story,
        arrangement_details: liveVentureSnapshot.arrangement_details,
      },
      'Presentation dossier sections saved!'
    );
  };

  const handleSaveEvidence = async () => {
    if (!liveVentureSnapshot) return;
    const evPayload = buildFounderEvidencePayload(liveVentureSnapshot.custom_answers, evidenceItems);
    const nextVenture: VentureDetail = {
      ...liveVentureSnapshot,
      custom_answers: evPayload.custom_answers,
      missing_information: evPayload.missing_information,
    };
    await persistVentureChange(
      nextVenture,
      {
        ...evPayload,
        venture_story: liveVentureSnapshot.venture_story,
      } as Partial<VentureDetail>,
      'Founder evidence claims updated cleanly for reviewer audit!'
    );
  };

  const handleAddCustomSection = () => {
    if (!newSectionTitle.trim()) {
      alert('Please enter a section title.');
      return;
    }
    const nextNum = String(11 + customSections.length).padStart(2, '0');
    setCustomSections((prev) => [
      ...prev,
      {
        id: `custom-sec-${Date.now()}`,
        num: nextNum,
        title: newSectionTitle.trim(),
        content: newSectionContent.trim() || 'Founder notes and documentation pending review.',
        source: newSectionSource.trim() || 'FOUNDER DECLARATION',
      },
    ]);
    setNewSectionTitle('');
    setNewSectionContent('');
    setShowAddSectionModal(false);
    showToast('Custom section added. Save Presentation Sections to store.');
  };

  const handleConsent = async (connectionId: string, consent: boolean) => {
    if (dbDisconnected) {
      showToast('Introduction consent requires an active database connection.');
      return;
    }
    try {
      await Api.submitConsent(connectionId, consent);
      showToast(consent ? 'Consent granted! Direct chat unlocked if reviewer & investor approved.' : 'Connection declined.');
      await loadData();
    } catch (err: any) {
      alert(`Consent error: ${err?.message || 'Failed'}`);
    }
  };

  if (!currentUser) {
    return (
      <div style={{ maxWidth: '800px', margin: '80px auto', textAlign: 'center', padding: '0 20px' }}>
        <h2 style={{ fontFamily: 'var(--font-sans)', fontSize: '30px', color: '#0f172a', marginBottom: '12px' }}>
          Founder Portal Access
        </h2>
        <p style={{ fontSize: '15px', color: '#4c5262', marginBottom: '26px' }}>
          Sign in with your Founder account to manage venture dossiers, readiness indicators, calculations, and investor requests.
        </p>
        <button
          onClick={onOpenLogin}
          style={{ padding: '12px 26px', backgroundColor: '#0f172a', color: '#f5f5f7', fontWeight: 600, fontSize: '14.5px', border: 'none', cursor: 'pointer' }}
        >
          Sign In as Founder
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '100px 20px', color: '#0066cc', fontSize: '15px' }}>
        Loading Founder Intelligence workspace...
      </div>
    );
  }

  const pendingRequests = connections.filter((c) => c.status === 'REQUESTED' && !c.founder_consent);
  const activeConnections = connections.filter((c) => c.status === 'CONNECTED');
  const remainingCap = deriveRemainingCapital(
    liveVentureSnapshot?.capital_target ?? null,
    capitalSecured.status === 'PROVIDED' && capitalSecured.value !== null ? Number(capitalSecured.value) : null
  );

  const rawAssetsNum = totalAssets.status === 'PROVIDED' && totalAssets.value !== null ? Number(totalAssets.value) : null;
  const rawLiabNum = totalLiabilities.status === 'PROVIDED' && totalLiabilities.value !== null ? Number(totalLiabilities.value) : null;
  const derivedEqNum = rawAssetsNum !== null && rawLiabNum !== null ? rawAssetsNum - rawLiabNum : null;

  const verificationStyle =
    venture?.verification_status === 'VERIFIED'
      ? { bg: '#e9f5ed', color: '#15803d', border: '#c2e5cb', label: 'VERIFIED BY REVIEWER' }
      : venture?.verification_status === 'PARTIALLY_VERIFIED'
        ? { bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe', label: 'PARTIALLY VERIFIED' }
        : venture?.verification_status === 'UNDER_REVIEW'
          ? { bg: '#fffbeb', color: '#92400e', border: '#fcd34d', label: 'UNDER REVIEW' }
          : { bg: '#f1f5f9', color: '#334155', border: '#cbd5e1', label: 'DRAFT' };

  const availableTabs: Array<{ id: typeof activeTab; label: string }> = [
    { id: 'SECTIONS', label: `Dossier Sections (${10 + customSections.length})` },
    { id: 'PROFILE', label: 'Edit Venture, Financials & Metrics' },
    { id: 'CONNECTIONS', label: `Investor Introductions (${pendingRequests.length})` },
    { id: 'EVIDENCE', label: `Evidence & Reviewer Brief (${evidenceItems.length})` },
    { id: 'DISCOVERY', label: 'Discovery Answers (12)' },
    { id: 'FOUNDER_PROFILE', label: 'Founder Profile' },
  ];

  return (
    <div style={{ maxWidth: '1240px', margin: '0 auto', padding: '28px 20px 80px', fontFamily: "-apple-system, BlinkMacSystemFont, 'Inter', sans-serif" }}>
      {toastMsg && (
        <div style={{ position: 'fixed', top: '20px', right: '20px', backgroundColor: '#0f172a', color: '#f5f5f7', padding: '12px 20px', borderRadius: '6px', boxShadow: '0 8px 24px rgba(0,0,0,0.25)', zIndex: 1500, fontSize: '13.5px', fontWeight: 500, borderLeft: '4px solid #15803d' }}>
          {toastMsg}
        </div>
      )}

      {dbDisconnected && (
        <div style={{ padding: '10px 14px', background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e', borderRadius: '8px', marginBottom: '16px', fontSize: '12.5px' }}>
          <strong>Database Disconnected Mode:</strong> Working against live in-memory session state. Changes update local readiness indicators and 14 calculations immediately without fake DB persistence.
        </div>
      )}

      {/* Top Header + Multi-Venture Switcher */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '22px', flexWrap: 'wrap', gap: '16px', backgroundColor: '#ffffff', border: '1px solid rgba(0, 0, 0, 0.1)', padding: '22px 26px' }}>
        <div>
          <div style={{ fontSize: '11px', color: '#0066cc', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            Founder Enterprise Workspace · {currentUser.full_name}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginTop: '4px' }}>
            <h1 style={{ fontFamily: 'var(--font-sans)', fontSize: '30px', color: '#0f172a', margin: 0, fontWeight: 400 }}>
              {venture ? venture.company_name : 'No Active Venture Dossier Yet'}
            </h1>
            {ventures.length > 1 && (
              <select
                aria-label="Select Active Venture"
                value={venture?.id || ''}
                onChange={(e) => {
                  const chosen = ventures.find((item) => item.id === e.target.value) || null;
                  setSelectedVentureId(e.target.value);
                  hydrateSelectedVenture(chosen);
                }}
                style={{ ...inputCls, width: 'auto', fontWeight: 600 }}
              >
                {ventures.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.company_name} ({v.verification_status})
                  </option>
                ))}
              </select>
            )}
          </div>

          {venture && (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', fontSize: '13px', color: '#4c5262', marginTop: '8px' }}>
              <span style={{ backgroundColor: verificationStyle.bg, color: verificationStyle.color, padding: '2px 8px', fontSize: '11px', fontWeight: 700, borderRadius: '4px', border: `1px solid ${verificationStyle.border}` }}>
                {verificationStyle.label}
              </span>
              {(venture.id.startsWith('session-') || dbDisconnected) && (
                <span style={{ backgroundColor: '#fffbeb', color: '#92400e', padding: '2px 8px', fontSize: '11px', fontWeight: 700, borderRadius: '4px', border: '1px solid #fcd34d' }}>
                  UNSAVED SESSION DRAFT · NOT PERSISTED IN DB
                </span>
              )}
              <span>•</span>
              <span style={{ fontWeight: 600, color: '#0f172a' }}>{venture.sector}</span>
              <span>•</span>
              <span>{venture.stage}</span>
              <span>•</span>
              <span>{venture.location}</span>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {(venture?.id.startsWith('session-') || dbDisconnected) && (
            <button
              type="button"
              onClick={() => {
                clearFounderSessionState(currentUser.id);
                setVentures([]);
                setSelectedVentureId(null);
                showToast('Unsaved session drafts cleared from memory.');
              }}
              style={{ padding: '9px 14px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
            >
              Discard Session Draft
            </button>
          )}
          {venture && (
            <button type="button" onClick={() => setPreviewModalOpen(true)} style={{ padding: '9px 15px', backgroundColor: '#f5f5f7', border: '1px solid #0066cc', color: '#0066cc', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
              Live Investor Preview
            </button>
          )}
          {onOpenOnboarding && (
            <button type="button" onClick={onOpenOnboarding} style={{ padding: '9px 15px', backgroundColor: '#7a5c2e', color: '#ffffff', border: 'none', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
              Discovery Onboarding (12)
            </button>
          )}
          <button type="button" onClick={onOpenBuilder} style={{ padding: '9px 16px', backgroundColor: '#0f172a', color: '#f5f5f7', border: 'none', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
            {venture ? 'Open 7-Step Builder' : 'Launch Story Builder'}
          </button>
        </div>
      </div>

      {/* Sprint D: Five Separate Readiness Indicators */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', padding: '14px 16px', borderRadius: '8px' }}>
          <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#0066cc', textTransform: 'uppercase' }}>1. Applicable Profile Completeness</div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
            {readiness.applicable_profile_completeness.completed_applicable} / {readiness.applicable_profile_completeness.total_applicable} blocks
          </div>
          <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '3px' }}>Status: {readiness.applicable_profile_completeness.status_label}</div>
        </div>

        <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', padding: '14px 16px', borderRadius: '8px' }}>
          <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#0066cc', textTransform: 'uppercase' }}>2. Financial Consistency</div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: readiness.financial_consistency.status === 'NEEDS_ATTENTION' ? '#b91c1c' : '#0f172a', marginTop: '4px' }}>
            {readiness.financial_consistency.status}
          </div>
          <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '3px' }}>
            {readiness.financial_consistency.checks_passed}/{readiness.financial_consistency.total_checks} active rules passing
          </div>
        </div>

        <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', padding: '14px 16px', borderRadius: '8px' }}>
          <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#0066cc', textTransform: 'uppercase' }}>3. Evidence Readiness (Founder)</div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
            {readiness.evidence_readiness.submitted_count} submitted · {readiness.evidence_readiness.pending_count} pending
          </div>
          <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '3px' }}>{readiness.evidence_readiness.status}</div>
        </div>

        <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', padding: '14px 16px', borderRadius: '8px' }}>
          <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#0066cc', textTransform: 'uppercase' }}>4. Reviewer Verification</div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
            {readiness.independent_reviewer_verification.status_label}
          </div>
          <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '3px' }}>
            {readiness.independent_reviewer_verification.diligence_brief_count} reviewer finding(s) recorded
          </div>
        </div>

        <div style={{ background: readiness.submission_readiness.ready_for_review ? '#ecfdf5' : '#fffbeb', border: `1px solid ${readiness.submission_readiness.ready_for_review ? '#86efac' : '#fcd34d'}`, padding: '14px 16px', borderRadius: '8px' }}>
          <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#0f172a', textTransform: 'uppercase' }}>5. Submission Readiness</div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
            {readiness.submission_readiness.ready_for_review ? 'READY' : 'ACTION NEEDED'}
          </div>
          <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '3px' }}>
            {readiness.submission_readiness.blockers[0] || 'Eligible for platform diligence review'}
          </div>
        </div>
      </div>

      {/* Recommended Next Actions Bar */}
      {readiness.submission_readiness.recommended_next_actions.length > 0 && (
        <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '14px 18px', marginBottom: '22px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: '#0f172a', textTransform: 'uppercase', marginBottom: '10px' }}>
            Recommended Next Actions
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {readiness.submission_readiness.recommended_next_actions.slice(0, 4).map((act, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  if (act.target === 'BUILDER') onOpenBuilder();
                  else if (act.target === 'DISCOVERY' && onOpenOnboarding) onOpenOnboarding();
                  else if (act.target === 'SECTIONS' || act.target === 'PROFILE' || act.target === 'EVIDENCE') {
                    setActiveTab(act.target);
                  }
                }}
                style={{
                  textAlign: 'left',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: `1px solid ${act.priority === 'HIGH' ? '#fca5a5' : '#cbd5e1'}`,
                  background: act.priority === 'HIGH' ? '#fef2f2' : '#f8fafc',
                  cursor: 'pointer',
                  fontSize: '12px',
                  color: '#0f172a',
                }}
              >
                <strong>{act.title}</strong> — <span style={{ color: '#475569' }}>{act.reason}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 6-Tab Navigation Switcher */}
      <div style={{ display: 'flex', gap: '6px', borderBottom: '1px solid rgba(0, 0, 0, 0.1)', marginBottom: '24px', flexWrap: 'wrap' }}>
        {availableTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            style={{
              padding: '11px 16px',
              border: 'none',
              background: 'none',
              fontSize: '13.5px',
              fontWeight: activeTab === t.id ? 700 : 500,
              color: activeTab === t.id ? '#0f172a' : '#4c5262',
              cursor: 'pointer',
              borderBottom: activeTab === t.id ? '3px solid #0066cc' : '3px solid transparent',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Empty state for venture-scoped tabs when zero ventures exist yet */}
      {!venture && (activeTab === 'SECTIONS' || activeTab === 'PROFILE' || activeTab === 'CONNECTIONS' || activeTab === 'EVIDENCE') && (
        <FounderEmptyState
          title="No Venture Dossier Created Yet"
          description="Your founder account is authenticated without synthetic placeholder data. Start with the 12-question discovery or build your structured 10-section dossier."
          actionLabel="Launch 7-Step Story Builder →"
          onAction={onOpenBuilder}
          secondaryActionLabel={onOpenOnboarding ? 'Run 12-Question Onboarding' : undefined}
          onSecondaryAction={onOpenOnboarding}
          isDatabaseDisconnected={dbDisconnected}
        />
      )}

      {/* TAB 1: 10 SECTIONS + CUSTOM SECTIONS */}
      {venture && activeTab === 'SECTIONS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#ffffff', border: '1px solid rgba(0,0,0,0.1)', padding: '16px 20px', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '17px', color: '#0f172a' }}>Manage 10 Standardized Dossier Sections</h3>
              <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: '#4c5262' }}>
                Updates here keep the exact same venture story seen across Story Builder Step 7 and Investor Dossier preview.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button type="button" onClick={() => setShowAddSectionModal(true)} style={{ padding: '8px 16px', backgroundColor: '#0066cc', color: '#fff', border: 'none', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                + Add Custom Section
              </button>
              <button type="button" onClick={handleSaveSections} disabled={saving} style={{ padding: '8px 20px', backgroundColor: '#0f172a', color: '#fff', border: 'none', fontSize: '13px', fontWeight: 600, cursor: saving ? 'wait' : 'pointer' }}>
                {saving ? 'Saving...' : 'Save All Sections'}
              </button>
            </div>
          </div>

          {showAddSectionModal && (
            <div style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '20px' }}>
              <h4 style={{ margin: '0 0 12px', fontSize: '15.5px', color: '#0f172a' }}>Add Custom Dossier Section</h4>
              <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '12px', marginBottom: '12px' }}>
                <input type="text" placeholder="Section Title" value={newSectionTitle} onChange={(e) => setNewSectionTitle(e.target.value)} style={inputCls} />
                <input type="text" placeholder="Source Tag" value={newSectionSource} onChange={(e) => setNewSectionSource(e.target.value)} style={inputCls} />
              </div>
              <textarea rows={3} placeholder="Narrative or supporting explanation..." value={newSectionContent} onChange={(e) => setNewSectionContent(e.target.value)} style={{ ...inputCls, marginBottom: '12px' }} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" onClick={() => setShowAddSectionModal(false)} style={{ padding: '7px 14px', background: '#fff', border: '1px solid #cbd5e1', cursor: 'pointer' }}>Cancel</button>
                <button type="button" onClick={handleAddCustomSection} style={{ padding: '7px 16px', background: '#15803d', color: '#fff', border: 'none', fontWeight: 600, cursor: 'pointer' }}>Add Section</button>
              </div>
            </div>
          )}

          <div style={{ padding: '12px 16px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '6px', fontSize: '12.5px', color: '#1e40af' }}>
            Structured fields stay synchronized automatically across all 10 sections. Sensitive <code>POST_CONSENT</code> / <code>RESTRICTED_REVIEWER</code> values are masked automatically in summaries while your Founder narratives below remain independently preserved.
          </div>

          {STANDARD_SECTION_META.map((sec) => {
            const maskedList = liveDossierSync.masked_fields_by_section[sec.key] || [];
            return (
              <div key={sec.key} style={{ background: '#ffffff', border: '1px solid rgba(0,0,0,0.1)', padding: '16px 20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                  <strong style={{ fontSize: '14.5px', color: '#0f172a' }}>{sec.num}. {sec.title}</strong>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    {maskedList.length > 0 && (
                      <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '4px', background: '#fef3c7', color: '#92400e' }}>
                        Confidential Masked
                      </span>
                    )}
                    <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#0066cc' }}>{sec.tag}</span>
                  </div>
                </div>
                <div style={{ padding: '10px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', fontSize: '13px', color: '#334155', lineHeight: 1.5, marginBottom: '10px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748b', marginBottom: '4px' }}>AUTO-SYNCED STRUCTURED SUMMARY</div>
                  {liveDossierSync.structured_summaries[sec.key]}
                </div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>
                  Independent Founder Additional Narrative (preserved separately from numeric fields)
                </label>
                <textarea
                  rows={2}
                  value={founderNarratives[sec.key] || ''}
                  placeholder="Optional founder context, qualitative story, or clarifications..."
                  onChange={(e) => setFounderNarratives((prev) => ({ ...prev, [sec.key]: e.target.value }))}
                  style={{ ...inputCls, background: '#faf8f4' }}
                />
              </div>
            );
          })}

          {customSections.map((cs, idx) => (
            <div key={cs.id} style={{ background: '#ffffff', border: '1px solid #cbd5e1', padding: '16px 20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <input
                  type="text"
                  value={cs.title}
                  onChange={(e) => {
                    const n = [...customSections];
                    n[idx] = { ...n[idx], title: e.target.value };
                    setCustomSections(n);
                  }}
                  style={{ ...inputCls, width: '60%', fontWeight: 600 }}
                />
                <button
                  type="button"
                  onClick={() => setCustomSections((p) => p.filter((x) => x.id !== cs.id))}
                  style={{ padding: '4px 10px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '12px', cursor: 'pointer' }}
                >
                  Delete
                </button>
              </div>
              <textarea
                rows={3}
                value={cs.content}
                onChange={(e) => {
                  const n = [...customSections];
                  n[idx] = { ...n[idx], content: e.target.value };
                  setCustomSections(n);
                }}
                style={inputCls}
              />
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: CANONICAL VENTURE, FINANCIALS & READ-ONLY 14 METRICS PANEL */}
      {venture && activeTab === 'PROFILE' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <form onSubmit={handleSaveProfile} style={{ background: '#ffffff', border: '1px solid rgba(0,0,0,0.1)', padding: '26px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '19px', color: '#0f172a' }}>Canonical Venture, Financials &amp; Deal Terms</h3>
                <div style={{ fontSize: '12.5px', color: '#4c5262' }}>
                  Single authoritative venture record — edits here flow directly to the 14 financial calculations and investor matching.
                </div>
              </div>
              <button type="submit" disabled={saving} style={{ padding: '10px 22px', background: '#0f172a', color: '#fff', border: 'none', fontSize: '13.5px', fontWeight: 600, cursor: saving ? 'wait' : 'pointer' }}>
                {saving ? 'Saving...' : 'Save Canonical Changes'}
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '16px' }}>
              <div>
                <label style={lblCls}>Company Name *</label>
                <input type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Location(s) *</label>
                <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Canonical Sector</label>
                <select value={sector} onChange={(e) => setSector(e.target.value as CanonicalSector)} style={inputCls}>
                  {CANONICAL_SECTOR_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
                {sector === 'OTHER' && (
                  <input type="text" value={customSector} placeholder="Specify custom sector..." onChange={(e) => setCustomSector(e.target.value)} style={{ ...inputCls, marginTop: '6px' }} />
                )}
              </div>
              <div>
                <label style={lblCls}>Canonical Stage</label>
                <select value={stage} onChange={(e) => setStage(e.target.value as CanonicalStage)} style={inputCls}>
                  {CANONICAL_STAGE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
                {stage === 'OTHER' && (
                  <input type="text" value={customStage} placeholder="Specify custom stage..." onChange={(e) => setCustomStage(e.target.value)} style={{ ...inputCls, marginTop: '6px' }} />
                )}
              </div>
              <div>
                <label style={lblCls}>Proposed Arrangement</label>
                <select value={proposedArrangement} onChange={(e) => setProposedArrangement(e.target.value as CanonicalArrangement)} style={inputCls}>
                  {CANONICAL_ARRANGEMENT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={lblCls}>Cash Payout Schedule (Distinct from MIS)</label>
                <select value={payoutFrequency} onChange={(e) => setPayoutFrequency(e.target.value)} style={inputCls}>
                  <option value="">Select schedule...</option>
                  <option value="Monthly">Monthly</option>
                  <option value="Quarterly">Quarterly</option>
                  <option value="Semi-Annual">Semi-Annual</option>
                  <option value="Annual">Annual</option>
                  <option value="Milestone / Exit-only">Milestone / Exit-only</option>
                </select>
              </div>
              <div>
                <label style={lblCls}>Total Capital Target (INR) *</label>
                <input type="number" value={capitalTarget ?? ''} onChange={(e) => setCapitalTarget(numOrNull(e.target.value))} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Min Ticket (INR)</label>
                <input type="number" value={ticketMin ?? ''} onChange={(e) => setTicketMin(numOrNull(e.target.value))} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Max Ticket (INR)</label>
                <input type="number" value={ticketMax ?? ''} onChange={(e) => setTicketMax(numOrNull(e.target.value))} style={inputCls} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '14px' }}>
              <div>
                <label style={lblCls}>Tagline</label>
                <input type="text" value={tagLine} onChange={(e) => setTagLine(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Pitch Deck / Video / Cover Image URLs</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                  <input type="url" placeholder="Cover Image URL" value={heroImageUrl} onChange={(e) => setHeroImageUrl(e.target.value)} style={inputCls} />
                  <input type="url" placeholder="Pitch Deck URL" value={pitchDeckUrl} onChange={(e) => setPitchDeckUrl(e.target.value)} style={inputCls} />
                  <input type="url" placeholder="Video URL" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} style={inputCls} />
                </div>
              </div>
            </div>

            <div style={{ marginBottom: '18px' }}>
              <label style={lblCls}>Executive Business Context (#1 / Dossier Overview)</label>
              <textarea rows={2} value={businessContext} onChange={(e) => setBusinessContext(e.target.value)} style={inputCls} />
            </div>

            {/* Structured Financial Periods Grid (#8-#16) */}
            <div style={{ padding: '16px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px', marginBottom: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <strong style={{ fontSize: '14px', color: '#0f172a' }}>Historical Financial Periods (#8–#16)</strong>
                <button
                  type="button"
                  onClick={() => setAnnualFinancials((p) => [...p, createEmptyAnnualFinancialRow(`FY${23 + p.length}-${24 + p.length}`)])}
                  style={{ padding: '5px 12px', background: '#0f172a', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}
                >
                  + Add FY Period
                </button>
              </div>
              {annualFinancials.map((row, idx) => (
                <div key={idx} style={{ padding: '12px', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', marginBottom: '10px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', marginBottom: '10px' }}>
                    <input type="text" placeholder="Period" value={row.period} onChange={(e) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], period: e.target.value }; setAnnualFinancials(n); }} style={inputCls} />
                    <input type="date" value={row.period_end} onChange={(e) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], period_end: e.target.value }; setAnnualFinancials(n); }} style={inputCls} />
                    <select value={row.period_type} onChange={(e) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], period_type: e.target.value as AnnualFinancialRow['period_type'] }; setAnnualFinancials(n); }} style={inputCls}>
                      <option value="FULL_FY">FULL_FY</option>
                      <option value="YTD">YTD</option>
                      <option value="PROJECTION">PROJECTION</option>
                    </select>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                    <FounderMoneyInput label="Revenue" value={row.revenue_inr.value} status={row.revenue_inr.status} onChangeValue={(v) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], revenue_inr: { ...n[idx].revenue_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } }; setAnnualFinancials(n); }} onChangeStatus={(s) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], revenue_inr: { ...n[idx].revenue_inr, status: s } }; setAnnualFinancials(n); }} />
                    <FounderMoneyInput label="Direct Costs / COGS (#11)" value={row.direct_costs_inr.value} status={row.direct_costs_inr.status} confidentiality="POST_CONSENT" onChangeValue={(v) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], direct_costs_inr: { ...n[idx].direct_costs_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } }; setAnnualFinancials(n); }} onChangeStatus={(s) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], direct_costs_inr: { ...n[idx].direct_costs_inr, status: s } }; setAnnualFinancials(n); }} />
                    <FounderMoneyInput label="Fixed OPEX (#12)" value={row.fixed_opex_inr.value} status={row.fixed_opex_inr.status} confidentiality="POST_CONSENT" onChangeValue={(v) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], fixed_opex_inr: { ...n[idx].fixed_opex_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } }; setAnnualFinancials(n); }} onChangeStatus={(s) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], fixed_opex_inr: { ...n[idx].fixed_opex_inr, status: s } }; setAnnualFinancials(n); }} />
                    <FounderMoneyInput label="Variable OPEX (#13)" value={row.variable_opex_inr.value} status={row.variable_opex_inr.status} confidentiality="POST_CONSENT" onChangeValue={(v) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], variable_opex_inr: { ...n[idx].variable_opex_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } }; setAnnualFinancials(n); }} onChangeStatus={(s) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], variable_opex_inr: { ...n[idx].variable_opex_inr, status: s } }; setAnnualFinancials(n); }} />
                    <FounderMoneyInput label="EBITDA" value={row.ebitda_inr.value} status={row.ebitda_inr.status} allowNegative onChangeValue={(v) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], ebitda_inr: { ...n[idx].ebitda_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } }; setAnnualFinancials(n); }} onChangeStatus={(s) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], ebitda_inr: { ...n[idx].ebitda_inr, status: s } }; setAnnualFinancials(n); }} />
                    <FounderMoneyInput label="Net Profit" value={row.net_profit_inr.value} status={row.net_profit_inr.status} allowNegative confidentiality="POST_CONSENT" onChangeValue={(v) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], net_profit_inr: { ...n[idx].net_profit_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } }; setAnnualFinancials(n); }} onChangeStatus={(s) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], net_profit_inr: { ...n[idx].net_profit_inr, status: s } }; setAnnualFinancials(n); }} />
                    <FounderMoneyInput label="Interest Expense (#15)" value={row.interest_expense_inr.value} status={row.interest_expense_inr.status} naReason={row.interest_expense_inr.na_reason || ''} allowNotApplicable={isHistoricalInterestNaAllowed(row.had_historical_borrowings === false)} confidentiality="POST_CONSENT" onChangeValue={(v) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], interest_expense_inr: { ...n[idx].interest_expense_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } }; setAnnualFinancials(n); }} onChangeStatus={(s) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], interest_expense_inr: { ...n[idx].interest_expense_inr, status: s } }; setAnnualFinancials(n); }} onChangeNaReason={(r) => { const n = [...annualFinancials]; n[idx] = { ...n[idx], interest_expense_inr: { ...n[idx].interest_expense_inr, na_reason: r } }; setAnnualFinancials(n); }} />
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#334155', marginTop: '8px' }}>
                    <input
                      type="checkbox"
                      checked={row.had_historical_borrowings === false}
                      onChange={(e) => {
                        const n = [...annualFinancials];
                        n[idx] = { ...n[idx], had_historical_borrowings: e.target.checked ? false : true };
                        setAnnualFinancials(n);
                      }}
                    />
                    Confirm ZERO historical interest-bearing borrowings during {row.period || 'this period'} (required for #15 N/A)
                  </label>
                  <div style={{ marginTop: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setExpandedFinRows((p) => ({ ...p, [idx]: !p[idx] }))}
                      style={{ padding: '4px 10px', fontSize: '11.5px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '4px', cursor: 'pointer' }}
                    >
                      {expandedFinRows[idx] ? '▾ Hide OCF / D&A / Tax / Capex (#14, #16–#18)' : '▸ Edit OCF, D&A, Tax & Capex (#14, #16–#18)'}
                    </button>
                    {expandedFinRows[idx] && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px', marginTop: '8px' }}>
                        <FounderMoneyInput label="Operating Cash Flow (#14)" value={row.operating_cash_flow_inr?.value ?? null} status={row.operating_cash_flow_inr?.status || 'NOT_AVAILABLE'} allowNegative confidentiality="POST_CONSENT" onChangeValue={(v) => { const n = [...annualFinancials]; const cur = n[idx].operating_cash_flow_inr || createEmptyMoneyField('POST_CONSENT'); n[idx] = { ...n[idx], operating_cash_flow_inr: { ...cur, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } }; setAnnualFinancials(n); }} onChangeStatus={(s) => { const n = [...annualFinancials]; const cur = n[idx].operating_cash_flow_inr || createEmptyMoneyField('POST_CONSENT'); n[idx] = { ...n[idx], operating_cash_flow_inr: { ...cur, status: s } }; setAnnualFinancials(n); }} />
                        <FounderMoneyInput label="D&A (#16)" value={row.depreciation_amortization_inr?.value ?? null} status={row.depreciation_amortization_inr?.status || 'NOT_AVAILABLE'} confidentiality="POST_CONSENT" onChangeValue={(v) => { const n = [...annualFinancials]; const cur = n[idx].depreciation_amortization_inr || createEmptyMoneyField('POST_CONSENT'); n[idx] = { ...n[idx], depreciation_amortization_inr: { ...cur, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } }; setAnnualFinancials(n); }} onChangeStatus={(s) => { const n = [...annualFinancials]; const cur = n[idx].depreciation_amortization_inr || createEmptyMoneyField('POST_CONSENT'); n[idx] = { ...n[idx], depreciation_amortization_inr: { ...cur, status: s } }; setAnnualFinancials(n); }} />
                        <FounderMoneyInput label="Tax Expense (#17)" value={row.tax_expense_inr?.value ?? null} status={row.tax_expense_inr?.status || 'NOT_AVAILABLE'} allowNegative confidentiality="POST_CONSENT" onChangeValue={(v) => { const n = [...annualFinancials]; const cur = n[idx].tax_expense_inr || createEmptyMoneyField('POST_CONSENT'); n[idx] = { ...n[idx], tax_expense_inr: { ...cur, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } }; setAnnualFinancials(n); }} onChangeStatus={(s) => { const n = [...annualFinancials]; const cur = n[idx].tax_expense_inr || createEmptyMoneyField('POST_CONSENT'); n[idx] = { ...n[idx], tax_expense_inr: { ...cur, status: s } }; setAnnualFinancials(n); }} />
                        <FounderMoneyInput label="Capex (#18)" value={row.capex_inr?.value ?? null} status={row.capex_inr?.status || 'NOT_AVAILABLE'} confidentiality="POST_CONSENT" onChangeValue={(v) => { const n = [...annualFinancials]; const cur = n[idx].capex_inr || createEmptyMoneyField('POST_CONSENT'); n[idx] = { ...n[idx], capex_inr: { ...cur, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } }; setAnnualFinancials(n); }} onChangeStatus={(s) => { const n = [...annualFinancials]; const cur = n[idx].capex_inr || createEmptyMoneyField('POST_CONSENT'); n[idx] = { ...n[idx], capex_inr: { ...cur, status: s } }; setAnnualFinancials(n); }} />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Balance Sheet, Secured Capital & Scenarios */}
            <div style={{ padding: '16px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px', marginBottom: '18px' }}>
              <strong style={{ display: 'block', fontSize: '14px', color: '#0f172a', marginBottom: '10px' }}>Current Position, Capital Progress &amp; Valuation Drivers</strong>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px', marginBottom: '12px' }}>
                <FounderMoneyInput label="Current Assets" value={currentAssets.value} status={currentAssets.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setCurrentAssets((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setCurrentAssets((p) => ({ ...p, status: s }))} />
                <FounderMoneyInput label="Current Liabilities" value={currentLiabilities.value} status={currentLiabilities.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setCurrentLiabilities((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setCurrentLiabilities((p) => ({ ...p, status: s }))} />
                <FounderMoneyInput label="Total Assets" value={totalAssets.value} status={totalAssets.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setTotalAssets((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setTotalAssets((p) => ({ ...p, status: s }))} />
                <FounderMoneyInput label="Total Liabilities" value={totalLiabilities.value} status={totalLiabilities.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setTotalLiabilities((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setTotalLiabilities((p) => ({ ...p, status: s }))} />
                <FounderMoneyInput label="Shareholders' Equity" value={shareholdersEquity.value} status={shareholdersEquity.status} allowNegative confidentiality="POST_CONSENT" onChangeValue={(v) => setShareholdersEquity((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setShareholdersEquity((p) => ({ ...p, status: s }))} />
                <FounderMoneyInput label="Total Debt" value={totalDebt.value} status={totalDebt.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setTotalDebt((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setTotalDebt((p) => ({ ...p, status: s }))} />
                <FounderMoneyInput label="Capital Already Secured (#51)" value={capitalSecured.value} status={capitalSecured.status} onChangeValue={(v) => setCapitalSecured((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setCapitalSecured((p) => ({ ...p, status: s }))} />
                <FounderMoneyInput label="Promoter Personal Capital (#3)" value={personalCapitalInvested.value} status={personalCapitalInvested.status} allowNotApplicable={false} onChangeValue={(v) => setPersonalCapitalInvested((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setPersonalCapitalInvested((p) => ({ ...p, status: s }))} />
                <FounderMoneyInput label="Contingency Allocation (#57)" value={contingencyAllocation.value} status={contingencyAllocation.status} onChangeValue={(v) => setContingencyAllocation((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setContingencyAllocation((p) => ({ ...p, status: s }))} />
              </div>

              <div style={{ marginBottom: '12px' }}>
                <button
                  type="button"
                  onClick={() => setShowExtendedBalanceSheet(!showExtendedBalanceSheet)}
                  style={{ padding: '5px 10px', fontSize: '12px', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', cursor: 'pointer' }}
                >
                  {showExtendedBalanceSheet ? '▾ Hide AR/AP, Working Capital, Contingencies & Mix (#26–#28, #30–#32, #60)' : '▸ Edit AR/AP, Working Capital, Contingencies, Product Mix & Exit (#26–#32, #60, #70–#71)'}
                </button>
                {showExtendedBalanceSheet && (
                  <div style={{ marginTop: '10px', padding: '12px', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                      <FounderMoneyInput label="Accounts Receivable (#26)" value={accountsReceivable.value} status={accountsReceivable.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setAccountsReceivable((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setAccountsReceivable((p) => ({ ...p, status: s }))} />
                      <FounderMoneyInput label="Accounts Payable (#27)" value={accountsPayable.value} status={accountsPayable.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setAccountsPayable((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setAccountsPayable((p) => ({ ...p, status: s }))} />
                      <div>
                        <FounderMoneyInput label="Standing Working Capital (#28)" value={standingWorkingCapital.value} status={standingWorkingCapital.status} allowNegative confidentiality="POST_CONSENT" onChangeValue={(v) => setStandingWorkingCapital((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setStandingWorkingCapital((p) => ({ ...p, status: s }))} />
                        {currentAssets.value !== null && currentLiabilities.value !== null && (
                          <button type="button" onClick={() => { const nwc = deriveStandingWorkingCapital({ currentAssetsInr: Number(currentAssets.value), currentLiabilitiesInr: Number(currentLiabilities.value) }); if (nwc !== null) setStandingWorkingCapital((p) => ({ ...p, value: nwc, status: 'PROVIDED' })); }} style={{ marginTop: '4px', padding: '3px 8px', fontSize: '11px', background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', borderRadius: '4px', cursor: 'pointer' }}>
                            Use CA - CL helper
                          </button>
                        )}
                      </div>
                      <FounderMoneyInput label="Contingent Liabilities (#30)" value={contingentLiabAmount.value} status={contingentLiabAmount.status} confidentiality="POST_CONSENT" onChangeValue={(v) => { setHasContingentLiabilities(v !== null && v > 0); setContingentLiabAmount((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' })); }} onChangeStatus={(s) => setContingentLiabAmount((p) => ({ ...p, status: s }))} />
                      <FounderMoneyInput label="Follow-On Obligation (#60)" value={followOnAmount.value} status={followOnAmount.status} onChangeValue={(v) => { setHasFollowOnObligations(v !== null && v > 0); setFollowOnAmount((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' })); }} onChangeStatus={(s) => setFollowOnAmount((p) => ({ ...p, status: s }))} />
                      <div>
                        <label style={lblCls}>Follow-On Date (#60)</label>
                        <input type="date" value={followOnDate} onChange={(e) => setFollowOnDate(e.target.value)} style={inputCls} />
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                      <div>
                        <label style={lblCls}>Founder Ownership % (#4)</label>
                        <input type="number" min={0} max={100} step="0.1" value={founderOwnershipPct ?? ''} onChange={(e) => setFounderOwnershipPct(numOrNull(e.target.value))} style={inputCls} />
                      </div>
                      <div>
                        <label style={lblCls}>Top-1 Customer % (#32)</label>
                        <input type="number" min={0} max={100} disabled={isFragmentedB2C} value={top1CustomerPct ?? ''} onChange={(e) => setTop1CustomerPct(numOrNull(e.target.value))} style={inputCls} />
                      </div>
                      <div>
                        <label style={lblCls}>Top-5 Customers % (#32)</label>
                        <input type="number" min={0} max={100} disabled={isFragmentedB2C} value={top5CustomerPct ?? ''} onChange={(e) => setTop5CustomerPct(numOrNull(e.target.value))} style={inputCls} />
                      </div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', alignSelf: 'end', paddingBottom: '8px' }}>
                        <input type="checkbox" checked={isFragmentedB2C} onChange={(e) => setIsFragmentedB2C(e.target.checked)} />
                        Fragmented B2C (#32)
                      </label>
                      <div>
                        <label style={lblCls}>Proposed Exit Mechanism (#71)</label>
                        <input type="text" value={proposedExitMechanism} onChange={(e) => setProposedExitMechanism(e.target.value)} style={inputCls} />
                      </div>
                      <div>
                        <label style={lblCls}>Dispute Resolution (#70)</label>
                        <input type="text" value={disputeResolutionMechanism} onChange={(e) => setDisputeResolutionMechanism(e.target.value)} style={inputCls} />
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <span style={{ fontSize: '12px', fontWeight: 600 }}>Product / Service Revenue Breakdown (#31)</span>
                        <button type="button" onClick={() => setProductLines((p) => [...p, { name: '', annual_revenue_inr: null }])} style={{ padding: '4px 8px', fontSize: '11.5px', background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', borderRadius: '4px', cursor: 'pointer' }}>+ Add Line</button>
                      </div>
                      {deriveProductRevenueShares(productLines).map((pl, idx) => (
                        <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr auto auto', gap: '8px', marginBottom: '6px', alignItems: 'center' }}>
                          <input type="text" placeholder="Product line" value={pl.name} onChange={(e) => { const n = [...productLines]; n[idx] = { ...n[idx], name: e.target.value }; setProductLines(n); }} style={inputCls} />
                          <input type="number" placeholder="Annual Revenue INR" value={pl.annual_revenue_inr ?? ''} onChange={(e) => { const n = [...productLines]; n[idx] = { ...n[idx], annual_revenue_inr: numOrNull(e.target.value) }; setProductLines(n); }} style={inputCls} />
                          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#0369a1' }}>{pl.derived_revenue_share_pct != null ? `${pl.derived_revenue_share_pct}%` : '—'}</span>
                          <button type="button" onClick={() => setProductLines((p) => p.filter((_, i) => i !== idx))} style={{ padding: '5px 8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '11px', borderRadius: '4px', cursor: 'pointer' }}>✕</button>
                        </div>
                      ))}
                    </div>

                    <div>
                      <span style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>Expected Payment Sources (#62)</span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {['Operating Cash Flows', 'Gross Receipts / POS Split', 'Project Milestone Receipts', 'Property Lease / Rent', 'Refinancing / Strategic Exit'].map((src) => {
                          const active = expectedPaymentSources.includes(src);
                          return (
                            <button
                              key={src}
                              type="button"
                              onClick={() => setExpectedPaymentSources((prev) => (active ? prev.filter((x) => x !== src) : [...prev, src]))}
                              style={{ padding: '4px 10px', fontSize: '11.5px', borderRadius: '12px', border: active ? '1.5px solid #0f172a' : '1px solid #cbd5e1', background: active ? '#0f172a' : '#f8fafc', color: active ? '#fff' : '#334155', cursor: 'pointer' }}
                            >
                              {active ? '✓ ' : '+ '}{src}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {derivedEqNum !== null && (
                <div style={{ fontSize: '12px', color: '#1e40af', marginBottom: '10px' }}>
                  Assets - Liabilities derived equity comparison: <strong>{formatINR(derivedEqNum)}</strong>
                  {remainingCap.status === 'COMPUTED' && remainingCap.value !== null ? ` · Remaining Capital Requirement: ${formatINR(remainingCap.value)}` : ''}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                <div>
                  <label style={lblCls}>Base Incremental Rev (INR)</label>
                  <input type="number" value={baseIncRev ?? ''} onChange={(e) => setBaseIncRev(numOrNull(e.target.value))} style={inputCls} />
                </div>
                <div>
                  <label style={lblCls}>Optimistic Incremental Rev</label>
                  <input type="number" value={optIncRev ?? ''} onChange={(e) => setOptIncRev(numOrNull(e.target.value))} style={inputCls} />
                </div>
                <div>
                  <label style={lblCls}>Downside Incremental Rev</label>
                  <input type="number" value={downIncRev ?? ''} onChange={(e) => setDownIncRev(numOrNull(e.target.value))} style={inputCls} />
                </div>
                <div>
                  <label style={lblCls}>Initial Outlay (SUPP-02)</label>
                  <input type="number" value={initialOutlayInr ?? ''} onChange={(e) => setInitialOutlayInr(numOrNull(e.target.value))} style={inputCls} />
                </div>
                <div>
                  <label style={lblCls}>Valuation Date (SUPP-03)</label>
                  <input type="date" value={valuationDate} onChange={(e) => setValuationDate(e.target.value)} style={inputCls} />
                </div>
                <div>
                  <label style={lblCls}>Hurdle Discount Rate % (SUPP-04)</label>
                  <input type="number" step="0.5" value={discountRatePct ?? ''} onChange={(e) => setDiscountRatePct(numOrNull(e.target.value))} style={inputCls} />
                </div>
              </div>
            </div>
          </form>

          {/* Sprint C: Read-Only 14 Deterministic Financial Calculations Panel */}
          <div style={{ background: '#ffffff', border: '1px solid rgba(0,0,0,0.1)', padding: '26px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', color: '#0f172a' }}>Read-Only 14 Deterministic Financial Calculations</h3>
                <div style={{ fontSize: '12.5px', color: '#4c5262' }}>
                  System-derived outputs with inherited confidentiality rules. Read-only for founders — missing inputs display <code>INSUFFICIENT_INPUTS</code> cleanly.
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(235px, 1fr))', gap: '12px' }}>
              {Object.entries(metricsDisplay).map(([key, item]) => (
                <div key={key} style={{ padding: '14px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#0f172a', textTransform: 'uppercase' }}>{key.replace(/_/g, ' ')}</span>
                    <span style={{ fontSize: '9.5px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px', background: item.calculation_source === 'BACKEND_VERIFIED' ? '#dcfce7' : '#e0f2fe', color: item.calculation_source === 'BACKEND_VERIFIED' ? '#166534' : '#0369a1' }}>
                      {item.calculation_source === 'BACKEND_VERIFIED' ? 'BACKEND' : 'CLIENT PREVIEW'}
                    </span>
                  </div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: item.status === 'COMPUTED' ? '#0f172a' : '#64748b', margin: '6px 0' }}>
                    {item.status === 'COMPUTED' && item.value !== null
                      ? item.unit === 'INR'
                        ? formatINR(Number(item.value))
                        : item.unit === 'PERCENT'
                          ? `${item.value}%`
                          : item.unit === 'YEARS'
                            ? `${item.value} yrs`
                            : `${item.value}x`
                      : item.status}
                  </div>
                  <div style={{ fontSize: '11px', color: '#475569' }}>
                    Confidentiality: <strong>{item.confidentiality}</strong>
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '2px' }}>
                    {item.assumptions?.[0] || item.measurement_period}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: INVESTOR INTRODUCTIONS & MUTUAL CONSENT */}
      {venture && activeTab === 'CONNECTIONS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ background: '#ffffff', border: '1px solid rgba(0,0,0,0.1)', padding: '24px' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: '18px', color: '#0f172a' }}>Pending Inbound Introductions ({pendingRequests.length})</h3>
            <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#4c5262' }}>
              Independent 3-party consent applies: Reviewer approval + Investor consent + Founder consent are all required before private messaging opens.
            </p>
            {pendingRequests.length === 0 ? (
              <div style={{ padding: '24px', textAlign: 'center', background: '#f8fafc', borderRadius: '8px', color: '#4c5262', fontSize: '13.5px' }}>
                {dbDisconnected
                  ? 'Connection workflow is paused while database connectivity is offline.'
                  : 'No pending introduction requests right now.'}
              </div>
            ) : (
              pendingRequests.map((conn) => (
                <div key={conn.id} style={{ padding: '16px', background: '#fbfbfd', border: '1px solid #cbd5e1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '12px' }}>
                  <div>
                    <strong style={{ fontSize: '14.5px', color: '#0f172a' }}>{conn.investor_name || 'Accredited Investor'}</strong>
                    <div style={{ fontSize: '12px', color: '#475569' }}>{conn.investor_firm || 'Private Mandate'}</div>
                    {conn.request_note && <div style={{ fontSize: '12.5px', color: '#334155', marginTop: '4px' }}>"{conn.request_note}"</div>}
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button type="button" onClick={() => handleConsent(conn.id, false)} style={{ padding: '7px 14px', background: '#fff', border: '1px solid #cbd5e1', cursor: 'pointer' }}>Decline</button>
                    <button type="button" onClick={() => handleConsent(conn.id, true)} style={{ padding: '7px 16px', background: '#15803d', color: '#fff', border: 'none', fontWeight: 600, cursor: 'pointer' }}>Approve &amp; Grant Consent</button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div style={{ background: '#ffffff', border: '1px solid rgba(0,0,0,0.1)', padding: '24px' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '18px', color: '#0f172a' }}>Active Connected Channels ({activeConnections.length})</h3>
            {activeConnections.length === 0 ? (
              <div style={{ padding: '20px', textAlign: 'center', background: '#f8fafc', borderRadius: '8px', color: '#4c5262', fontSize: '13.5px' }}>
                No active connected channels yet.
              </div>
            ) : (
              activeConnections.map((conn) => (
                <div key={conn.id} style={{ padding: '14px', background: '#f8fafc', border: '1px solid #cbd5e1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <div>
                    <strong style={{ color: '#0f172a' }}>{conn.investor_name}</strong>
                    <div style={{ fontSize: '12px', color: '#475569' }}>{conn.investor_firm || 'Connected'}</div>
                  </div>
                  <button type="button" onClick={() => onOpenChat(conn.id)} style={{ padding: '7px 14px', background: '#0f172a', color: '#fff', border: 'none', fontWeight: 600, cursor: 'pointer' }}>
                    Open Chat &rarr;
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: EVIDENCE CLAIMS + READ-ONLY REVIEWER DILIGENCE BRIEF (DEP-04) */}
      {venture && activeTab === 'EVIDENCE' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ background: '#ffffff', border: '1px solid rgba(0,0,0,0.1)', padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', color: '#0f172a' }}>Founder Documentary Claims (Pre-Verification)</h3>
                <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: '#4c5262' }}>
                  Stored cleanly under <code>custom_answers.founder_evidence.claims[]</code>. Only independent platform reviewers can mark verified status.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" onClick={() => setShowAddEvidence(!showAddEvidence)} style={{ padding: '8px 14px', background: '#0066cc', color: '#fff', border: 'none', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}>
                  + Add Evidence Claim
                </button>
                <button type="button" onClick={handleSaveEvidence} disabled={saving} style={{ padding: '8px 18px', background: '#0f172a', color: '#fff', border: 'none', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}>
                  {saving ? 'Saving...' : 'Save Evidence Claims'}
                </button>
              </div>
            </div>

            {showAddEvidence && (
              <div style={{ padding: '14px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px', marginBottom: '14px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 0.8fr 0.9fr 0.9fr', gap: '8px', marginBottom: '8px' }}>
                  <input type="text" placeholder="Claim Title" value={newEvidenceLabel} onChange={(e) => setNewEvidenceLabel(e.target.value)} style={inputCls} />
                  <input type="text" placeholder="Period" value={newEvidencePeriod} onChange={(e) => setNewEvidencePeriod(e.target.value)} style={inputCls} />
                  <select value={newEvidenceConf} onChange={(e) => setNewEvidenceConf(e.target.value as any)} style={inputCls}>
                    <option value="AUTHORIZED_INVESTOR">AUTHORIZED INVESTOR</option>
                    <option value="POST_CONSENT">POST CONSENT</option>
                    <option value="RESTRICTED_REVIEWER">RESTRICTED REVIEWER</option>
                    <option value="PUBLIC_SUMMARY">PUBLIC SUMMARY</option>
                  </select>
                  <select value={newEvidenceStatus} onChange={(e) => setNewEvidenceStatus(e.target.value as 'SUPPORTED' | 'UNRESOLVED_CHECK')} style={inputCls}>
                    <option value="SUPPORTED">SUBMITTED CLAIM</option>
                    <option value="UNRESOLVED_CHECK">PENDING EVIDENCE</option>
                  </select>
                </div>
                <input type="text" placeholder="Source reference or documentary note" value={newEvidenceNote} onChange={(e) => setNewEvidenceNote(e.target.value)} style={{ ...inputCls, marginBottom: '8px' }} />
                <button
                  type="button"
                  onClick={() => {
                    if (!newEvidenceLabel.trim()) return;
                    setEvidenceItems((prev) => [
                      ...prev,
                      {
                        label: newEvidenceLabel.trim(),
                        status: newEvidenceStatus,
                        note: newEvidenceNote.trim(),
                        source: newEvidenceNote.trim() || 'Founder disclosure',
                        reporting_period: newEvidencePeriod.trim(),
                        data_classification: 'HISTORICAL',
                        confidentiality_level: newEvidenceConf,
                      },
                    ]);
                    setNewEvidenceLabel('');
                    setNewEvidenceNote('');
                    setNewEvidencePeriod('');
                    setShowAddEvidence(false);
                  }}
                  style={{ padding: '7px 14px', background: '#15803d', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
                >
                  Add to Submission List
                </button>
              </div>
            )}

            {evidenceItems.length === 0 ? (
              <div style={{ padding: '20px', background: '#f8fafc', borderRadius: '8px', fontSize: '13px', color: '#475569' }}>
                No founder evidence claims attached yet.
              </div>
            ) : (
              evidenceItems.map((item, idx) => (
                <div key={idx} style={{ padding: '12px 16px', background: item.status === 'UNRESOLVED_CHECK' ? '#fffbeb' : '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '13.5px', color: '#0f172a' }}>{item.label}</div>
                    <div style={{ fontSize: '12px', color: '#475569' }}>
                      {item.note || 'No source note'} · {item.confidentiality_level || 'AUTHORIZED_INVESTOR'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button type="button" onClick={() => { const u = [...evidenceItems]; u[idx] = { ...u[idx], status: 'SUPPORTED' }; setEvidenceItems(u); }} style={{ padding: '4px 10px', fontSize: '11px', fontWeight: 600, background: item.status === 'SUPPORTED' ? '#0f172a' : '#fff', color: item.status === 'SUPPORTED' ? '#fff' : '#4c5262', border: '1px solid #cbd5e1', cursor: 'pointer' }}>
                      Submitted
                    </button>
                    <button type="button" onClick={() => { const u = [...evidenceItems]; u[idx] = { ...u[idx], status: 'UNRESOLVED_CHECK' }; setEvidenceItems(u); }} style={{ padding: '4px 10px', fontSize: '11px', fontWeight: 600, background: item.status === 'UNRESOLVED_CHECK' ? '#b45309' : '#fff', color: item.status === 'UNRESOLVED_CHECK' ? '#fff' : '#4c5262', border: '1px solid #cbd5e1', cursor: 'pointer' }}>
                      Pending
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Read-Only Independent Reviewer Diligence Findings */}
          <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', padding: '22px' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: '17px', color: '#0f172a' }}>Independent Reviewer Diligence Brief (Read-Only)</h3>
            <p style={{ margin: '0 0 12px', fontSize: '12.5px', color: '#4c5262' }}>
              Platform verification status: <strong>{venture.verification_status}</strong>. These findings originate exclusively from independent reviewers.
            </p>
            {readiness.independent_reviewer_verification.diligence_brief_count === 0 ? (
              <div style={{ padding: '16px', background: '#f8fafc', borderRadius: '6px', fontSize: '13px', color: '#475569' }}>
                No independent reviewer notes recorded yet. Submit your complete dossier &amp; evidence claims to enter review.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px' }}>
                {Object.entries(venture.diligence_brief || {}).map(([area, item]) => {
                  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
                  return (
                    <div key={area} style={{ padding: '12px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#0066cc', textTransform: 'uppercase' }}>{area.replace(/_/g, ' ')}</div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a', margin: '3px 0' }}>{(item as any).status}</div>
                      <div style={{ fontSize: '12px', color: '#475569' }}>{(item as any).description}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: FOUNDER DISCOVERY ANSWERS (NO FAKE DEFAULTS) */}
      {activeTab === 'DISCOVERY' && (() => {
        const rawAnswers = {
          ...(venture?.custom_answers || {}),
          ...(founderProfile?.raw_discovery_answers || {}),
          ...sessionOnboarding,
        };
        const expDisplay = rawAnswers.experience_years ?? founderProfile?.experience_years;
        const expBucket =
          expDisplay !== undefined && expDisplay !== null && Number.isFinite(Number(expDisplay))
            ? deriveExperienceRangeBucket(Number(expDisplay))
            : null;
        const capVal = rawAnswers.capital_target ?? venture?.capital_target;
        const q10Val =
          rawAnswers.collateral_type ||
          venture?.arrangement_details?.collateral_type ||
          rawAnswers.equity_dilution_willingness ||
          venture?.arrangement_details?.equity_dilution_willingness;
        const rateVal = rawAnswers.offered_return_rate ?? venture?.arrangement_details?.offered_return_rate;

        const discoveryRows = [
          { num: '01', category: 'Background', question: 'What best describes your current role?', value: rawAnswers.role_archetype || founderProfile?.role_archetype },
          { num: '02', category: 'Background', question: 'Exact years of hands-on experience?', value: expDisplay ? `${expDisplay} yrs${expBucket ? ` (${expBucket})` : ''}` : null },
          { num: '03', category: 'Experience', question: 'Strongest execution capability', value: Array.isArray(rawAnswers.core_expertise) ? rawAnswers.core_expertise.join(', ') : founderProfile?.core_expertise?.join(', ') },
          { num: '04', category: 'Continuity Risk', question: '3-6 month operational backup operator', value: rawAnswers.continuity_backup_plan || founderProfile?.continuity_backup_plan },
          { num: '05', category: 'Vision', question: 'Primary 3-year strategic goal', value: rawAnswers.three_year_goal || founderProfile?.three_year_goal },
          { num: '06', category: 'Vision', question: 'Biggest current growth bottleneck', value: rawAnswers.biggest_bottleneck || founderProfile?.biggest_bottleneck },
          { num: '07', category: 'Funding', question: 'Capital target sought (INR)', value: capVal ? formatINR(Number(capVal)) : null },
          { num: '08', category: 'Funding', question: 'Primary capital allocation categories', value: Array.isArray(rawAnswers.capital_use) ? rawAnswers.capital_use.join(', ') : rawAnswers.capital_use },
          { num: '09', category: 'Structure', question: 'Proposed funding arrangement', value: rawAnswers.proposed_arrangement || venture?.proposed_arrangement },
          { num: '10', category: 'Value Check', question: 'Security, dilution stance & target return', value: q10Val || rateVal ? `${q10Val || 'Terms pending'}${rateVal !== undefined && rateVal !== null ? ` · ${rateVal}% p.a.` : ''}` : null },
          { num: '11', category: 'Expectations', question: 'Preferred investor involvement style', value: rawAnswers.investor_involvement_pref || founderProfile?.investor_involvement_pref },
          { num: '12', category: 'MIS Reporting', question: 'Formal MIS reporting cadence (distinct from payouts)', value: rawAnswers.update_cadence || founderProfile?.update_cadence },
        ];

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#fffdf9', border: '1px solid #d6c9b2', padding: '16px 20px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', color: '#121a29' }}>Canonical 12-Question Discovery Answers</h3>
                <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: '#4c5262' }}>
                  Reflects strictly what you entered — never substitutes unstated collateral or yield percentages.
                </p>
              </div>
              {onOpenOnboarding && (
                <button type="button" onClick={onOpenOnboarding} style={{ padding: '8px 16px', background: '#7a5c2e', color: '#fff', border: 'none', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                  Edit 12-Step Onboarding &rarr;
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '12px' }}>
              {discoveryRows.map((row) => (
                <div key={row.num} style={{ background: '#fffdf9', border: '1px solid #d6c9b2', padding: '14px 16px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#7a5c2e', textTransform: 'uppercase' }}>{row.num} · {row.category}</div>
                  <div style={{ fontSize: '12.5px', color: '#4c5262', margin: '4px 0 6px' }}>{row.question}</div>
                  <div style={{ fontSize: '14.5px', fontWeight: 600, color: '#121a29' }}>
                    {row.value ? String(row.value) : <span style={{ color: '#9ca3af', fontWeight: 400 }}>Not answered yet</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* TAB 6: FOUNDER PROFILE EDITOR (DB-RESILIENT) */}
      {activeTab === 'FOUNDER_PROFILE' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const parsedExp = numOrNull(fpExperienceYears);
            const bucket = parsedExp !== null ? deriveExperienceRangeBucket(parsedExp) : null;
            const localProfile: FounderProfile = {
              id: founderProfile?.id || `session-fp-${currentUser.id}`,
              founder_id: currentUser.id,
              full_name: fpFullName,
              email: currentUser.email,
              title: fpTitle || null,
              firm_or_company: fpFirm || null,
              bio: fpBio || null,
              avatar_url: fpAvatarUrl || null,
              role_archetype: fpRoleArchetype || null,
              experience_years: fpExperienceYears || null,
              core_expertise: fpCoreExpertise.split(',').map((s) => s.trim()).filter(Boolean),
              continuity_backup_plan: fpContinuityPlan || null,
              past_resilience_verified: bucket === '3-5 yrs' || bucket === '6-10 yrs' || bucket === '10+ yrs',
              three_year_goal: fpThreeYearGoal || null,
              biggest_bottleneck: fpBottleneck || null,
              investor_involvement_pref: fpInvestorStyle || null,
              update_cadence: fpUpdateCadence || null,
              ai_summary: fpAiSummary || null,
              raw_discovery_answers: {
                ...(founderProfile?.raw_discovery_answers || {}),
                role_archetype: fpRoleArchetype,
                experience_years: parsedExp ?? fpExperienceYears,
                core_expertise: fpCoreExpertise.split(',').map((s) => s.trim()).filter(Boolean),
                continuity_backup_plan: fpContinuityPlan,
                three_year_goal: fpThreeYearGoal,
                biggest_bottleneck: fpBottleneck,
                investor_involvement_pref: fpInvestorStyle,
                update_cadence: fpUpdateCadence,
              },
            };

            if (!Api.getToken() || dbDisconnected) {
              saveFounderProfileSessionDraft(currentUser.id, localProfile, true);
              setFounderProfile(localProfile);
              showToast('Founder profile updated in session memory (DB disconnected).');
              return;
            }

            try {
              setSaving(true);
              const updated = await Api.updateFounderProfile({
                full_name: fpFullName,
                title: fpTitle,
                firm_or_company: fpFirm,
                bio: fpBio,
                avatar_url: fpAvatarUrl,
                role_archetype: fpRoleArchetype,
                experience_years: fpExperienceYears,
                core_expertise: localProfile.core_expertise,
                continuity_backup_plan: fpContinuityPlan,
                three_year_goal: fpThreeYearGoal,
                biggest_bottleneck: fpBottleneck,
                investor_involvement_pref: fpInvestorStyle,
                update_cadence: fpUpdateCadence,
                ai_summary: fpAiSummary,
              });
              setFounderProfile(updated);
              saveFounderProfileSessionDraft(currentUser.id, updated, false);
              showToast('Founder profile updated cleanly!');
            } catch (err: any) {
              if (isLikelyConnectionError(err)) {
                setDbDisconnected(true);
                saveFounderProfileSessionDraft(currentUser.id, localProfile, true);
                setFounderProfile(localProfile);
                showToast('Founder profile saved in session draft (DB unavailable).');
              } else {
                alert(`Failed to update founder profile: ${err?.message || 'Unknown error'}`);
              }
            } finally {
              setSaving(false);
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}
        >
          <div style={{ background: '#fffdf9', border: '1px solid #d6c9b2', padding: '24px' }}>
            <h3 style={{ margin: '0 0 14px', fontSize: '17px', color: '#121a29' }}>1. Account &amp; Executive Identity</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '14px' }}>
              <div>
                <label style={lblCls}>Full Name *</label>
                <input type="text" required value={fpFullName} onChange={(e) => setFpFullName(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Designation / Title</label>
                <input type="text" value={fpTitle} onChange={(e) => setFpTitle(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Company / Entity</label>
                <input type="text" value={fpFirm} onChange={(e) => setFpFirm(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Email (Read-Only)</label>
                <input type="text" value={currentUser.email} disabled style={{ ...inputCls, background: '#f1f5f9', color: '#64748b' }} />
              </div>
            </div>
            <label style={lblCls}>Founder Bio</label>
            <textarea rows={3} value={fpBio} onChange={(e) => setFpBio(e.target.value)} style={inputCls} />
          </div>

          <div style={{ background: '#fffdf9', border: '1px solid #d6c9b2', padding: '24px' }}>
            <h3 style={{ margin: '0 0 14px', fontSize: '17px', color: '#121a29' }}>2. Operating Background &amp; MIS Expectations</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '16px' }}>
              <div>
                <label style={lblCls}>Role Archetype</label>
                <input type="text" value={fpRoleArchetype} onChange={(e) => setFpRoleArchetype(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Exact Years Experience</label>
                <input type="text" value={fpExperienceYears} onChange={(e) => setFpExperienceYears(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Core Expertise</label>
                <input type="text" value={fpCoreExpertise} onChange={(e) => setFpCoreExpertise(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Continuity Backup Plan</label>
                <input type="text" value={fpContinuityPlan} onChange={(e) => setFpContinuityPlan(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>3-Year Primary Goal</label>
                <input type="text" value={fpThreeYearGoal} onChange={(e) => setFpThreeYearGoal(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Current Bottleneck</label>
                <input type="text" value={fpBottleneck} onChange={(e) => setFpBottleneck(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>Investor Involvement Preference</label>
                <input type="text" value={fpInvestorStyle} onChange={(e) => setFpInvestorStyle(e.target.value)} style={inputCls} />
              </div>
              <div>
                <label style={lblCls}>MIS Reporting Frequency (Not Payouts)</label>
                <input type="text" value={fpUpdateCadence} onChange={(e) => setFpUpdateCadence(e.target.value)} style={inputCls} />
              </div>
            </div>
            <button type="submit" disabled={saving} style={{ padding: '11px 24px', background: '#0c1826', color: '#f5efe5', border: 'none', fontSize: '14px', fontWeight: 600, cursor: saving ? 'not-allowed' : 'pointer' }}>
              {saving ? 'Saving...' : 'Save Founder Profile'}
            </button>
          </div>
        </form>
      )}

      {previewModalOpen && liveVentureSnapshot && (
        <VentureDetailModal
          venture={liveVentureSnapshot}
          isOpen={previewModalOpen}
          onClose={() => setPreviewModalOpen(false)}
          onRequestConnection={() => {
            alert('Preview Mode: Authenticated investors use this button to initiate an introduction request.');
          }}
        />
      )}
    </div>
  );
};

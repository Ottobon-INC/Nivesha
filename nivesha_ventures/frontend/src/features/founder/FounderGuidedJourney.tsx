import React, { useState, useEffect, useMemo } from 'react';
import {
  VentureDetail,
  User,
  TenSections,
  VentureCard as IVentureCard,
  OnboardingAnalysisResult,
} from '../../shared/types';
import { Api } from '../../shared/api';
import { formatINR } from '../../shared/formatters';
import { VentureDetailModal } from '../../components/VentureDetailModal';
import { VentureCard } from '../../components/VentureCard';
import { FounderMoneyInput } from './components/FounderMoneyInput';
import './founderDesignSystem.css';
import {
  FounderButton,
  FounderNoticeBanner,
  FounderStatusBadge,
} from './components/FounderUI';
import {
  AnnualFinancialRow,
  ArrangementComponentRow,
  ArrangementComponentType,
  ARRANGEMENT_COMPONENT_OPTIONS,
  buildAuthoritativeDossierSections,
  buildCashFlowRowsWithSeed,
  buildFounderEvidencePayload,
  CANONICAL_ARRANGEMENT_OPTIONS,
  CANONICAL_SECTOR_OPTIONS,
  CANONICAL_STAGE_OPTIONS,
  CanonicalArrangement,
  CanonicalSector,
  CanonicalStage,
  CapitalAllocationItem,
  CapTableEntry,
  CompetitorEntry,
  computeAllMetricsClient,
  computeFiveReadinessIndicators,
  createEmptyAnnualFinancialRow,
  createEmptyMoneyField,
  DeploymentMilestoneItem,
  deriveCapacityUtilizationPct,
  deriveOwnershipFromCapTable,
  deriveProductRevenueShares,
  deriveRemainingCapital,
  deriveStandingWorkingCapital,
  deriveUnitContributionMargin,
  evaluateContinuityGovernanceRisk,
  ExecutionHistoryItem,
  extractFounderEvidenceClaims,
  getVisibleArrangementBlocks,
  isDebtRepaymentNaAllowed,
  isHistoricalInterestNaAllowed,
  LegacyEvidenceItem,
  ManagementTeamMember,
  MoneyINRField,
  normalizeCanonicalArrangement,
  normalizeCanonicalSector,
  normalizeCanonicalStage,
  ProductLineItem,
  ProjectedCashFlowRow,
  RegulatoryApprovalRow,
  RiskItemRow,
  STANDARD_SECTION_META,
  validateAllocationNoDoubleCount,
  validateCustomerConcentrationProof,
  validateGrowthScenariosClient,
} from './founderIntelligence';
import {
  consumeFounderBuilderIntent,
  getFounderSessionState,
  isLikelyConnectionError,
  listVentureSessionDrafts,
  saveVentureSessionDraft,
  setActiveVentureSelection,
  syncFounderSessionAccount,
} from './founderSessionStore';

interface FounderGuidedJourneyProps {
  currentUser: User | null;
  initialDiscovery?: {
    answers: Record<string, any>;
    analysis: OnboardingAnalysisResult;
  } | null;
  onComplete: () => void;
  onCancel: () => void;
  onOpenLogin: () => void;
}

const numOrNull = (raw: string): number | null => {
  if (raw.trim() === '') return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
};

const cardBox: React.CSSProperties = {
  backgroundColor: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '10px',
  boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
  padding: '22px 24px',
};

const METRIC_FRIENDLY_NAMES: Record<string, string> = {
  revenue_growth_pct: 'Historical Revenue Growth',
  cagr_pct: 'Compound Annual Growth (CAGR)',
  growth_potential_pct: 'Projected Growth Potential',
  ebitda_margin_pct: 'EBITDA Margin',
  net_profit_margin_pct: 'Net Profit Margin',
  break_even_revenue_inr: 'Break-Even Revenue',
  debt_to_equity_ratio: 'Debt-to-Equity Ratio',
  current_ratio: 'Current Liquidity Ratio',
  dscr: 'Debt Service Coverage (DSCR)',
  roi_pct: 'Return on Investment (ROI)',
  irr_xirr_pct: 'Internal Rate of Return (XIRR)',
  payback_period_years: 'Payback Period',
  npv_inr: 'Net Present Value (NPV)',
  remaining_capital_requirement_inr: 'Remaining Capital Gap',
};

const CONFIDENTIALITY_FRIENDLY_LABELS: Record<string, string> = {
  PUBLIC_SUMMARY: 'Public Discovery',
  AUTHORIZED_INVESTOR: 'Visible to Investors',
  POST_CONSENT: 'Disclosed After Approval',
  RESTRICTED_REVIEWER: 'Reviewer Confidential',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '9px 11px',
  border: '1px solid #cbd5e1',
  borderRadius: '6px',
  background: '#ffffff',
  fontSize: '13.5px',
  color: '#0f172a',
  boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '12px',
  fontWeight: 600,
  color: '#334155',
  marginBottom: '5px',
};

export const FounderGuidedJourney: React.FC<FounderGuidedJourneyProps> = ({
  currentUser,
  initialDiscovery,
  onComplete,
  onCancel,
  onOpenLogin,
}) => {
  const [step, setStep] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [ventureId, setVentureId] = useState<string | null>(null);
  const [draftSessionId] = useState<string>(() => `session-venture-${Date.now()}`);
  const [availableVentures, setAvailableVentures] = useState<VentureDetail[]>([]);
  const [createdAtIso] = useState<string>(() => new Date().toISOString());
  const [verificationStatus, setVerificationStatus] = useState<VentureDetail['verification_status']>('DRAFT');
  const [dbDisconnected, setDbDisconnected] = useState<boolean>(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Onboarding-reused readonly/sync context (ask once, store once)
  const [reusedDiscovery, setReusedDiscovery] = useState<Record<string, any>>({});

  // Step 1: Entity & Classification
  const [sector, setSector] = useState<CanonicalSector>('MANUFACTURING');
  const [customSectorName, setCustomSectorName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [location, setLocation] = useState('');
  const [tagLine, setTagLine] = useState('');
  const [businessContext, setBusinessContext] = useState('');
  const [incorporationYear, setIncorporationYear] = useState<number | null>(null);
  const [entityType, setEntityType] = useState('');
  const [cinLlpin, setCinLlpin] = useState('');
  const [gstin, setGstin] = useState('');
  const [heroImageUrl, setHeroImageUrl] = useState('');

  // Step 2: Operating Stage, Market, Product Lines, Historical Financials & Current Position
  const [stage, setStage] = useState<CanonicalStage>('ESTABLISHED_OPERATING');
  const [customStageName, setCustomStageName] = useState('');
  const [operatingHistorySummary, setOperatingHistorySummary] = useState('');
  const [customerSegmentProfile, setCustomerSegmentProfile] = useState('');
  const [revenueModelSummary, setRevenueModelSummary] = useState('');
  const [productLines, setProductLines] = useState<ProductLineItem[]>([]);
  const [isFragmentedB2C, setIsFragmentedB2C] = useState(false);
  const [hasCustomerVolumeProof, setHasCustomerVolumeProof] = useState(false);
  const [volumeOrOrderProofNote, setVolumeOrOrderProofNote] = useState('');
  const [top1CustomerPct, setTop1CustomerPct] = useState<number | null>(null);
  const [top5CustomerPct, setTop5CustomerPct] = useState<number | null>(null);
  const [annualFinancials, setAnnualFinancials] = useState<AnnualFinancialRow[]>([]);

  const [asOfDate, setAsOfDate] = useState('');
  const [cashAndEquiv, setCashAndEquiv] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [currentAssets, setCurrentAssets] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [currentLiabilities, setCurrentLiabilities] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [totalAssets, setTotalAssets] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [totalLiabilities, setTotalLiabilities] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [shareholdersEquity, setShareholdersEquity] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [totalDebt, setTotalDebt] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [debtRepayStatus, setDebtRepayStatus] = useState<'PROVIDED' | 'NOT_APPLICABLE' | 'NOT_AVAILABLE'>('NOT_AVAILABLE');
  const [debtRepayNaReason, setDebtRepayNaReason] = useState('');
  const [debtPrincipalDue, setDebtPrincipalDue] = useState<number | null>(null);
  const [debtInterestDue, setDebtInterestDue] = useState<number | null>(null);
  const [debtCads, setDebtCads] = useState<number | null>(null);

  // Additional Canonical State (#2-#6, #26-#28, #30, #33-#36, #60-#64, #67, #69-#72)
  const [executionHistoryItems, setExecutionHistoryItems] = useState<ExecutionHistoryItem[]>([]);
  const [noPriorHistoryNaReason, setNoPriorHistoryNaReason] = useState('');
  const [isSoloOperator, setIsSoloOperator] = useState(false);
  const [managementMembers, setManagementMembers] = useState<ManagementTeamMember[]>([]);
  const [personalCapitalInvested, setPersonalCapitalInvested] = useState<MoneyINRField>(() =>
    createEmptyMoneyField('AUTHORIZED_INVESTOR')
  );
  const [directFounderOwnershipPct, setDirectFounderOwnershipPct] = useState<number | null>(null);
  const [interimOperator, setInterimOperator] = useState('');
  const [continuityProtocol, setContinuityProtocol] = useState('');
  const [transitionHorizonMonths, setTransitionHorizonMonths] = useState<number | null>(null);

  const [expandedFinRows, setExpandedFinRows] = useState<Record<number, boolean>>({});
  const [showExtendedBalanceSheet, setShowExtendedBalanceSheet] = useState(false);
  const [accountsReceivable, setAccountsReceivable] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [accountsPayable, setAccountsPayable] = useState<MoneyINRField>(() => createEmptyMoneyField('POST_CONSENT'));
  const [standingWorkingCapital, setStandingWorkingCapital] = useState<MoneyINRField>(() =>
    createEmptyMoneyField('POST_CONSENT')
  );
  const [hasContingentLiabilities, setHasContingentLiabilities] = useState<boolean | null>(null);
  const [contingentLiabAmount, setContingentLiabAmount] = useState<MoneyINRField>(() =>
    createEmptyMoneyField('POST_CONSENT')
  );
  const [contingentLiabDesc, setContingentLiabDesc] = useState('');

  const [samInr, setSamInr] = useState<MoneyINRField>(() => createEmptyMoneyField('AUTHORIZED_INVESTOR'));
  const [samCatchment, setSamCatchment] = useState('');
  const [samRationale, setSamRationale] = useState('');
  const [competitors, setCompetitors] = useState<CompetitorEntry[]>([]);
  const [competitiveAdvantages, setCompetitiveAdvantages] = useState<string[]>([]);
  const [customMoatInput, setCustomMoatInput] = useState('');
  const [marketResearchSources, setMarketResearchSources] = useState('');
  const [marketResearchDate, setMarketResearchDate] = useState('');

  const [expectedPaymentSources, setExpectedPaymentSources] = useState<string[]>([]);
  const [returnAssumptions, setReturnAssumptions] = useState('');
  const [hasFollowOnObligations, setHasFollowOnObligations] = useState<boolean | null>(null);
  const [followOnAmount, setFollowOnAmount] = useState<MoneyINRField>(() =>
    createEmptyMoneyField('AUTHORIZED_INVESTOR')
  );
  const [followOnDate, setFollowOnDate] = useState('');
  const [followOnNote, setFollowOnNote] = useState('');

  const [regulatoryApprovals, setRegulatoryApprovals] = useState<RegulatoryApprovalRow[]>([]);
  const [auditRightsDetail, setAuditRightsDetail] = useState('');
  const [disputeResolutionMechanism, setDisputeResolutionMechanism] = useState('');
  const [exitConditionsAndDeps, setExitConditionsAndDeps] = useState('');
  const [founderNarratives, setFounderNarratives] = useState<Record<string, string>>({});

  // Step 3: Proposed Arrangement & Conditional Term Blocks
  const [proposedArrangement, setProposedArrangement] = useState<CanonicalArrangement>('NEED_GUIDANCE');
  const [arrangementComponents, setArrangementComponents] = useState<ArrangementComponentRow[]>([]);
  const [payoutFrequency, setPayoutFrequency] = useState('');
  const [collateralType, setCollateralType] = useState('');
  const [offeredReturnRate, setOfferedReturnRate] = useState<number | null>(null);
  const [equityDilutionStance, setEquityDilutionStance] = useState('');

  // Conditional arrangement specifics
  const [debtTenureMonths, setDebtTenureMonths] = useState<number | null>(null);
  const [debtSecurityCoverRatio, setDebtSecurityCoverRatio] = useState<number | null>(null);
  const [debtSecurityDescription, setDebtSecurityDescription] = useState('');
  const [debtRepaymentSchedule, setDebtRepaymentSchedule] = useState('');
  const [debtCovenants, setDebtCovenants] = useState('');

  const [preMoneyValuation, setPreMoneyValuation] = useState<MoneyINRField>(() => createEmptyMoneyField('AUTHORIZED_INVESTOR'));
  const [equityShareClass, setEquityShareClass] = useState('');
  const [equityExitRoute, setEquityExitRoute] = useState('');
  const [capTable, setCapTable] = useState<CapTableEntry[]>([]);
  const [primaryDilutionPct, setPrimaryDilutionPct] = useState<number | null>(null);

  const [revSharePct, setRevSharePct] = useState<number | null>(null);
  const [revShareBasis, setRevShareBasis] = useState('');
  const [revShareCapMultiple, setRevShareCapMultiple] = useState<number | null>(null);
  const [revShareStepDown, setRevShareStepDown] = useState('');

  const [buyoutSellerRole, setBuyoutSellerRole] = useState('');
  const [buyoutStakePct, setBuyoutStakePct] = useState<number | null>(null);
  const [buyoutTransitionMonths, setBuyoutTransitionMonths] = useState<number | null>(null);
  const [buyoutExitReason, setBuyoutExitReason] = useState('');

  const [hybridWaterfallSummary, setHybridWaterfallSummary] = useState('');

  // Step 4: Growth Drivers & Industry Block (no fabricated defaults for horizon or returns allowance)
  const [forecastHorizonMonths, setForecastHorizonMonths] = useState<number | null>(null);
  const [baselineAnnualRev, setBaselineAnnualRev] = useState<number | null>(null);
  const [currentVolume, setCurrentVolume] = useState<number | null>(null);
  const [projectedVolume, setProjectedVolume] = useState<number | null>(null);
  const [volumeUnitLabel, setVolumeUnitLabel] = useState('units/yr');
  const [currentArpu, setCurrentArpu] = useState<number | null>(null);
  const [projectedArpu, setProjectedArpu] = useState<number | null>(null);
  const [returnsAllowancePct, setReturnsAllowancePct] = useState<number | null>(null);
  const [currentCapacity, setCurrentCapacity] = useState<number | null>(null);
  const [projectedCapacity, setProjectedCapacity] = useState<number | null>(null);
  const [variableCostPerUnit, setVariableCostPerUnit] = useState<number | null>(null);
  const [additionalFixedOpex, setAdditionalFixedOpex] = useState<number | null>(null);
  const [additionalWorkingCapital, setAdditionalWorkingCapital] = useState<number | null>(null);
  const [implementationMonths, setImplementationMonths] = useState<number | null>(null);
  const [rampUpMonths, setRampUpMonths] = useState<number | null>(null);
  const [growthAssumptions, setGrowthAssumptions] = useState('');

  const [baseIncRev, setBaseIncRev] = useState<number | null>(null);
  const [baseMarginPct, setBaseMarginPct] = useState<number | null>(null);
  const [optIncRev, setOptIncRev] = useState<number | null>(null);
  const [optMarginPct, setOptMarginPct] = useState<number | null>(null);
  const [downIncRev, setDownIncRev] = useState<number | null>(null);
  const [downMarginPct, setDownMarginPct] = useState<number | null>(null);

  const [initialInvestmentInr, setInitialInvestmentInr] = useState<number | null>(null);
  const [valuationDate, setValuationDate] = useState('');
  const [discountRatePct, setDiscountRatePct] = useState<number | null>(null);
  const [cashFlowInflows, setCashFlowInflows] = useState<ProjectedCashFlowRow[]>([]);

  // 6 + 1 Industry Block state
  const [industryFields, setIndustryFields] = useState<Record<string, any>>({});
  const [filmTotalBudget, setFilmTotalBudget] = useState<number | null>(null);
  const [filmUnitTicket, setFilmUnitTicket] = useState<number | null>(null);

  // Step 5: Capital Target, Secured Capital, Allocation, Milestones & Holding
  const [capitalTarget, setCapitalTarget] = useState<number | null>(null);
  const [ticketMin, setTicketMin] = useState<number | null>(null);
  const [ticketMax, setTicketMax] = useState<number | null>(null);
  const [capitalSecured, setCapitalSecured] = useState<MoneyINRField>(() => createEmptyMoneyField('AUTHORIZED_INVESTOR'));
  const [minViableFunding, setMinViableFunding] = useState<MoneyINRField>(() => createEmptyMoneyField('AUTHORIZED_INVESTOR'));
  const [partialFundingStrategy, setPartialFundingStrategy] = useState('');
  const [allocationItems, setAllocationItems] = useState<CapitalAllocationItem[]>([]);
  const [contingencyAllocation, setContingencyAllocation] = useState<MoneyINRField>(() => createEmptyMoneyField('AUTHORIZED_INVESTOR'));
  const [deploymentTimelineMonths, setDeploymentTimelineMonths] = useState<number | null>(null);
  const [deploymentMilestones, setDeploymentMilestones] = useState<DeploymentMilestoneItem[]>([]);
  const [holdingPeriodMonths, setHoldingPeriodMonths] = useState<number | null>(null);

  // Step 6: Continuity, Governance, Risk Register & Evidence Claims (DEP-04 separated)
  const [keyPersonDependency, setKeyPersonDependency] = useState('');
  const [financialControlsOwner, setFinancialControlsOwner] = useState('');
  const [auditStatus, setAuditStatus] = useState('');
  const [statutoryComplianceStatus, setStatutoryComplianceStatus] = useState('');
  const [pendingLitigationFlag, setPendingLitigationFlag] = useState<boolean | null>(null);
  const [pendingLitigationNote, setPendingLitigationNote] = useState('');
  const [decisionVetoBoundaries, setDecisionVetoBoundaries] = useState('');
  const [riskRows, setRiskRows] = useState<RiskItemRow[]>([]);

  const [evidenceItems, setEvidenceItems] = useState<LegacyEvidenceItem[]>([]);
  const [showAddEvidence, setShowAddEvidence] = useState(false);
  const [newEvidenceLabel, setNewEvidenceLabel] = useState('');
  const [newEvidenceNote, setNewEvidenceNote] = useState('');
  const [newEvidencePeriod, setNewEvidencePeriod] = useState('');
  const [newEvidenceClass, setNewEvidenceClass] = useState<'HISTORICAL' | 'ESTIMATE' | 'PROJECTION'>('HISTORICAL');
  const [newEvidenceConf, setNewEvidenceConf] = useState<'PUBLIC_SUMMARY' | 'AUTHORIZED_INVESTOR' | 'POST_CONSENT' | 'RESTRICTED_REVIEWER'>('AUTHORIZED_INVESTOR');
  const [newEvidenceStatus, setNewEvidenceStatus] = useState<'SUPPORTED' | 'UNRESOLVED_CHECK'>('SUPPORTED');
  const [existingCustomAnswers, setExistingCustomAnswers] = useState<Record<string, any>>({});

  // Step 7: Preview states
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [step7ActiveTab, setStep7ActiveTab] = useState<'SECTIONS' | 'METRICS' | 'LIVE_CARD'>('SECTIONS');

  useEffect(() => {
    const hydrateJourney = async () => {
      syncFounderSessionAccount(currentUser?.id);
      if (!currentUser) {
        setLoading(false);
        return;
      }
      setLoading(true);
      const sessionState = getFounderSessionState(currentUser.id);
      const intent = consumeFounderBuilderIntent(currentUser.id);
      if (intent?.initialStep) {
        setStep(Math.min(7, Math.max(1, intent.initialStep)));
      }

      let disconnected = Boolean(sessionState?.isDatabaseDisconnected);
      let remoteVentures: VentureDetail[] = [];
      let loadedVenture: VentureDetail | null = null;
      let discoveryAnswers: Record<string, any> = {
        ...(sessionState?.onboardingAnswers || {}),
        ...(initialDiscovery?.answers || {}),
      };

      if (Api.getToken()) {
        try {
          const [mineList, profile] = await Promise.all([
            Api.getMyVentures().catch((e: unknown) => {
              if (isLikelyConnectionError(e)) disconnected = true;
              return [] as VentureDetail[];
            }),
            Api.getFounderProfile().catch((e: unknown) => {
              if (isLikelyConnectionError(e)) disconnected = true;
              return null;
            }),
          ]);
          if (profile?.raw_discovery_answers) {
            discoveryAnswers = { ...profile.raw_discovery_answers, ...discoveryAnswers };
          }
          remoteVentures = mineList;
        } catch (e) {
          if (isLikelyConnectionError(e)) disconnected = true;
        }
      } else {
        disconnected = true;
      }

      const sessionDrafts = listVentureSessionDrafts(currentUser.id);
      const mergedMap = new Map<string, VentureDetail>();
      remoteVentures.forEach((v) => mergedMap.set(v.id, v));
      sessionDrafts.forEach((d) => {
        if (!mergedMap.has(d.id)) mergedMap.set(d.id, d);
      });
      const combinedVentures = Array.from(mergedMap.values());
      setAvailableVentures(combinedVentures);

      if (intent?.mode === 'NEW_VENTURE') {
        loadedVenture = null;
      } else if (intent?.mode === 'EDIT_VENTURE' && intent.ventureId) {
        loadedVenture = mergedMap.get(intent.ventureId) || null;
      } else if (sessionState?.activeVentureId && mergedMap.has(sessionState.activeVentureId)) {
        loadedVenture = mergedMap.get(sessionState.activeVentureId) || null;
      } else if (combinedVentures.length === 1 && !initialDiscovery?.answers) {
        loadedVenture = combinedVentures[0];
      } else {
        loadedVenture = null;
      }

      setReusedDiscovery(discoveryAnswers);
      setDbDisconnected(disconnected);
      if (disconnected) {
        setStatusBanner('Session Draft Mode (Database Disconnected): Story Builder changes save cleanly into session memory without DB writes.');
      }

      if (loadedVenture) {
        setVentureId(loadedVenture.id);
        setVerificationStatus(loadedVenture.verification_status || 'DRAFT');
        setCompanyName(loadedVenture.company_name || currentUser.firm_or_company || '');
        setLocation(loadedVenture.location || '');
        setTagLine(loadedVenture.tag_line || '');
        setBusinessContext(loadedVenture.business_context || '');
        setSector(normalizeCanonicalSector(loadedVenture.sector));
        if (loadedVenture.sector && normalizeCanonicalSector(loadedVenture.sector) === 'OTHER') {
          setCustomSectorName(loadedVenture.sector);
        }
        setStage(normalizeCanonicalStage(loadedVenture.stage));
        setCapitalTarget(loadedVenture.capital_target || null);
        setTicketMin(loadedVenture.ticket_min || null);
        setTicketMax(loadedVenture.ticket_max || null);
        setHeroImageUrl(loadedVenture.hero_image_url || '');
        setProposedArrangement(normalizeCanonicalArrangement(loadedVenture.proposed_arrangement));
        setExistingCustomAnswers(loadedVenture.custom_answers || {});
        setEvidenceItems(extractFounderEvidenceClaims(loadedVenture));

        const track = loadedVenture.operating_track_record || {};
        setIncorporationYear(track.incorporation_year ?? null);
        setEntityType(track.entity_type || '');
        setCinLlpin(track.cin_llpin || '');
        setGstin(track.gstin || '');
        setOperatingHistorySummary(track.operating_history_summary || '');
        setCustomerSegmentProfile(track.customer_segment_profile || '');
        setRevenueModelSummary(track.revenue_model_summary || '');
        if (Array.isArray(track.product_lines)) setProductLines(track.product_lines);
        if (track.top_customers_summary) {
          setIsFragmentedB2C(Boolean(track.top_customers_summary.is_fragmented_b2c));
          setHasCustomerVolumeProof(Boolean(track.top_customers_summary.has_customer_volume_proof));
          setVolumeOrOrderProofNote(track.top_customers_summary.volume_or_order_count_note || '');
          setTop1CustomerPct(track.top_customers_summary.top_1_pct ?? null);
          setTop5CustomerPct(track.top_customers_summary.top_5_pct ?? null);
        }
        if (Array.isArray(track.annual_financials)) setAnnualFinancials(track.annual_financials);
        const pos = track.current_position || {};
        setAsOfDate(pos.as_of_date || '');
        if (pos.cash_and_equivalents_inr) setCashAndEquiv(pos.cash_and_equivalents_inr);
        if (pos.current_assets_inr) setCurrentAssets(pos.current_assets_inr);
        if (pos.current_liabilities_inr) setCurrentLiabilities(pos.current_liabilities_inr);
        if (pos.total_assets_inr) setTotalAssets(pos.total_assets_inr);
        if (pos.total_liabilities_inr) setTotalLiabilities(pos.total_liabilities_inr);
        if (pos.shareholders_equity_inr) setShareholdersEquity(pos.shareholders_equity_inr);
        if (pos.total_debt_inr) setTotalDebt(pos.total_debt_inr);
        if (pos.accounts_receivable_inr) setAccountsReceivable(pos.accounts_receivable_inr);
        if (pos.accounts_payable_inr) setAccountsPayable(pos.accounts_payable_inr);
        if (pos.working_capital_requirement_inr) setStandingWorkingCapital(pos.working_capital_requirement_inr);
        if (pos.contingent_liabilities) {
          setHasContingentLiabilities(pos.contingent_liabilities.has_contingent_liabilities ?? null);
          if (pos.contingent_liabilities.amount_inr) setContingentLiabAmount(pos.contingent_liabilities.amount_inr);
          setContingentLiabDesc(pos.contingent_liabilities.description || '');
        }
        if (pos.scheduled_debt_repayments) {
          const s = pos.scheduled_debt_repayments;
          setDebtRepayStatus(s.status || 'NOT_AVAILABLE');
          setDebtRepayNaReason(s.na_reason || '');
          setDebtPrincipalDue(s.principal_due_inr ?? null);
          setDebtInterestDue(s.interest_due_inr ?? null);
          setDebtCads(s.cash_available_for_debt_service_inr ?? null);
        }
        if (track.industry_metrics) {
          setIndustryFields(track.industry_metrics);
          if (track.industry_metrics.certified_budget_inr) {
            setFilmTotalBudget(Number(track.industry_metrics.certified_budget_inr));
          }
          if (track.industry_metrics.unit_ticket_inr) {
            setFilmUnitTicket(Number(track.industry_metrics.unit_ticket_inr));
          }
        }

        const growth = loadedVenture.growth_plan || {};
        const market = growth.market_model || {};
        if (Array.isArray(market.revenue_breakdown) && (!track.product_lines || track.product_lines.length === 0)) {
          setProductLines(market.revenue_breakdown);
        }
        if (market.estimated_market_demand) {
          if (market.estimated_market_demand.sam_inr) setSamInr(market.estimated_market_demand.sam_inr);
          setSamCatchment(market.estimated_market_demand.catchment || '');
          setSamRationale(market.estimated_market_demand.rationale || '');
        }
        if (Array.isArray(market.major_competitors)) setCompetitors(market.major_competitors);
        if (Array.isArray(market.competitive_advantages)) setCompetitiveAdvantages(market.competitive_advantages);
        if (market.research_sources_and_date) {
          setMarketResearchSources(market.research_sources_and_date.sources || '');
          setMarketResearchDate(market.research_sources_and_date.assessment_date || '');
        }
        const drv = growth.growth_drivers || {};
        setForecastHorizonMonths(drv.forecast_period_months ?? null);
        setBaselineAnnualRev(drv.baseline_annual_revenue_inr ?? null);
        setCurrentVolume(drv.current_volume ?? null);
        setProjectedVolume(drv.projected_volume ?? null);
        if (drv.volume_unit_label) setVolumeUnitLabel(drv.volume_unit_label);
        setCurrentArpu(drv.current_arpu_inr ?? null);
        setProjectedArpu(drv.projected_arpu_inr ?? null);
        setReturnsAllowancePct(drv.returns_allowance_pct ?? null);
        setCurrentCapacity(drv.current_capacity ?? null);
        setProjectedCapacity(drv.projected_capacity ?? null);
        setVariableCostPerUnit(drv.variable_cost_per_unit_inr ?? null);
        setAdditionalFixedOpex(drv.additional_fixed_opex_inr ?? null);
        setAdditionalWorkingCapital(drv.additional_working_capital_inr ?? null);
        setImplementationMonths(drv.implementation_timeline_months ?? null);
        setRampUpMonths(drv.expected_ramp_up_months ?? null);
        setGrowthAssumptions(drv.key_growth_assumptions || '');
        if (drv.scenarios) {
          setBaseIncRev(drv.scenarios.base?.projected_incremental_revenue_inr ?? null);
          setBaseMarginPct(drv.scenarios.base?.expected_ebitda_margin_pct ?? null);
          setOptIncRev(drv.scenarios.optimistic?.projected_incremental_revenue_inr ?? null);
          setOptMarginPct(drv.scenarios.optimistic?.expected_ebitda_margin_pct ?? null);
          setDownIncRev(drv.scenarios.downside?.projected_incremental_revenue_inr ?? null);
          setDownMarginPct(drv.scenarios.downside?.expected_ebitda_margin_pct ?? null);
        }

        const arr = loadedVenture.arrangement_details || {};
        setCollateralType(arr.collateral_type || '');
        setOfferedReturnRate(arr.offered_return_rate ?? null);
        setEquityDilutionStance(arr.equity_dilution_willingness || '');
        if (Array.isArray(arr.components)) setArrangementComponents(arr.components);

        const capVal = arr.capital_and_valuation || {};
        if (capVal.capital_secured_inr) setCapitalSecured(capVal.capital_secured_inr);
        if (capVal.minimum_viable_funding_inr) setMinViableFunding(capVal.minimum_viable_funding_inr);
        setPartialFundingStrategy(capVal.partial_funding_strategy || '');
        if (Array.isArray(capVal.capital_allocation_items)) setAllocationItems(capVal.capital_allocation_items);
        if (capVal.contingency_allocation_inr) setContingencyAllocation(capVal.contingency_allocation_inr);
        setDeploymentTimelineMonths(capVal.deployment_timeline_months ?? null);
        if (Array.isArray(capVal.deployment_milestones)) setDeploymentMilestones(capVal.deployment_milestones);
        setHoldingPeriodMonths(capVal.expected_holding_period_months ?? null);
        if (Array.isArray(capVal.cap_table)) setCapTable(capVal.cap_table);
        setPrimaryDilutionPct(capVal.primary_dilution_pct ?? null);
        if (capVal.pre_money_valuation_inr) setPreMoneyValuation(capVal.pre_money_valuation_inr);

        const ret = arr.returns || {};
        setPayoutFrequency(ret.payout_frequency || '');
        if (Array.isArray(ret.expected_payment_sources)) setExpectedPaymentSources(ret.expected_payment_sources);
        setReturnAssumptions(ret.return_assumptions || '');
        if (ret.additional_capital_obligations) {
          setHasFollowOnObligations(ret.additional_capital_obligations.has_obligations ?? null);
          if (ret.additional_capital_obligations.amount_inr) setFollowOnAmount(ret.additional_capital_obligations.amount_inr);
          setFollowOnDate(ret.additional_capital_obligations.obligation_date || '');
          setFollowOnNote(ret.additional_capital_obligations.note || '');
        }
        setInitialInvestmentInr(ret.initial_investment_inr ?? null);
        setValuationDate(ret.valuation_date || '');
        setDiscountRatePct(ret.discount_rate_pct ?? null);
        if (Array.isArray(ret.projected_cash_flows)) {
          setCashFlowInflows(
            ret.projected_cash_flows.filter((r: any) => !r.derived && r.cash_flow_type !== 'OUTFLOW')
          );
        }

        const spec = arr.arrangement_specific || {};
        if (spec.debt) {
          setDebtTenureMonths(spec.debt.tenure_months ?? null);
          setDebtSecurityCoverRatio(spec.debt.security_cover_ratio ?? null);
          setDebtSecurityDescription(spec.debt.security_asset_description || '');
          setDebtRepaymentSchedule(spec.debt.repayment_schedule || '');
          setDebtCovenants(spec.debt.covenant_summary || '');
        }
        if (spec.equity) {
          setEquityShareClass(spec.equity.share_class || '');
          setEquityExitRoute(spec.equity.exit_route_preference || '');
        }
        if (spec.revenue_share) {
          setRevSharePct(spec.revenue_share.revenue_share_pct ?? null);
          setRevShareBasis(spec.revenue_share.gross_vs_net_basis || '');
          setRevShareCapMultiple(spec.revenue_share.payout_cap_multiple ?? null);
          setRevShareStepDown(spec.revenue_share.step_down_trigger || '');
        }
        if (spec.partial_buyout) {
          setBuyoutSellerRole(spec.partial_buyout.selling_shareholder_role || '');
          setBuyoutStakePct(spec.partial_buyout.buyout_stake_pct ?? null);
          setBuyoutTransitionMonths(spec.partial_buyout.seller_transition_months ?? null);
          setBuyoutExitReason(spec.partial_buyout.reason_for_exit || '');
        }
        if (spec.hybrid) {
          setHybridWaterfallSummary(spec.hybrid.tranche_interaction_summary || '');
        }

        const cont = loadedVenture.continuity_plan || {};
        const fgov = cont.founder_governance || {};
        if (Array.isArray(fgov.execution_history?.items)) setExecutionHistoryItems(fgov.execution_history.items);
        setNoPriorHistoryNaReason(fgov.execution_history?.no_prior_history_na_reason || '');
        if (fgov.personal_capital_invested_inr) setPersonalCapitalInvested(fgov.personal_capital_invested_inr);
        setDirectFounderOwnershipPct(fgov.founder_ownership_pct ?? null);
        if (fgov.management_team) {
          setIsSoloOperator(Boolean(fgov.management_team.is_solo_operator));
          if (Array.isArray(fgov.management_team.members)) setManagementMembers(fgov.management_team.members);
        }
        if (fgov.succession_plan) {
          setInterimOperator(fgov.succession_plan.interim_operator || '');
          setContinuityProtocol(fgov.succession_plan.continuity_protocol || '');
          setTransitionHorizonMonths(fgov.succession_plan.transition_horizon_months ?? null);
        }

        const gov = cont.governance || {};
        setKeyPersonDependency(gov.key_person_dependency_level || '');
        setFinancialControlsOwner(gov.financial_controls_owner || '');
        setAuditStatus(gov.audit_status || '');
        setStatutoryComplianceStatus(gov.statutory_compliance_status || '');
        setPendingLitigationNote(gov.pending_litigation_note || '');
        setDecisionVetoBoundaries(cont.exit_and_alignment?.decision_veto_boundaries || '');
        if (Array.isArray(cont.risks)) setRiskRows(cont.risks);

        const vs = (loadedVenture.venture_story || {}) as Record<string, any>;
        const gre = vs.governance_risk_exit || {};
        const rawLitFlag = gre.legal_disputes?.pending_litigation ?? gov.pending_litigation_flag;
        setPendingLitigationFlag(typeof rawLitFlag === 'boolean' ? rawLitFlag : null);
        if (!gov.pending_litigation_note && gre.legal_disputes?.details) {
          setPendingLitigationNote(gre.legal_disputes.details);
        }
        if (Array.isArray(gre.pending_regulatory_approvals)) setRegulatoryApprovals(gre.pending_regulatory_approvals);
        if (gre.info_access_rights?.audit_rights_detail) setAuditRightsDetail(gre.info_access_rights.audit_rights_detail);
        setDisputeResolutionMechanism(gre.dispute_resolution_mechanism || '');
        if (gre.proposed_exit_mechanism && !spec.equity?.exit_route_preference) {
          setEquityExitRoute(gre.proposed_exit_mechanism);
        }
        setExitConditionsAndDeps(gre.exit_conditions_and_dependencies || '');
        if (vs.founder_narratives && typeof vs.founder_narratives === 'object') {
          setFounderNarratives(vs.founder_narratives);
        }
      } else {
        // Fresh venture hydrated strictly from authentic registration + onboarding answers (NO synthetic companies!)
        setCompanyName(
          String(discoveryAnswers.company_name || currentUser.firm_or_company || '').trim()
        );
        if (discoveryAnswers.capital_target) {
          setCapitalTarget(Number(discoveryAnswers.capital_target));
        }
        if (discoveryAnswers.proposed_arrangement) {
          setProposedArrangement(normalizeCanonicalArrangement(String(discoveryAnswers.proposed_arrangement)));
        }
        if (discoveryAnswers.collateral_type) {
          setCollateralType(String(discoveryAnswers.collateral_type));
        }
        if (discoveryAnswers.offered_return_rate !== undefined && discoveryAnswers.offered_return_rate !== null) {
          setOfferedReturnRate(Number(discoveryAnswers.offered_return_rate));
        }
        if (discoveryAnswers.equity_dilution_willingness) {
          setEquityDilutionStance(String(discoveryAnswers.equity_dilution_willingness));
        }
        if (Array.isArray(discoveryAnswers.capital_use) && discoveryAnswers.capital_use.length > 0) {
          setAllocationItems(
            discoveryAnswers.capital_use.map((cat: string) => ({
              category: cat,
              item: `${cat} deployment`,
              amount_inr: null,
              timing_month: 'Month 1-3',
            }))
          );
        }
      }

      setLoading(false);
    };

    hydrateJourney();
  }, [currentUser, initialDiscovery]);

  const visibleArrangementBlocks = useMemo(
    () => getVisibleArrangementBlocks(proposedArrangement, arrangementComponents),
    [proposedArrangement, arrangementComponents]
  );

  const capTableSummary = useMemo(
    () => deriveOwnershipFromCapTable(capTable, primaryDilutionPct || 0),
    [capTable, primaryDilutionPct]
  );

  const contributionMargin = useMemo(() => {
    if (returnsAllowancePct === null) return null;
    return deriveUnitContributionMargin(currentArpu, variableCostPerUnit, returnsAllowancePct);
  }, [currentArpu, variableCostPerUnit, returnsAllowancePct]);

  const utilizationPct = useMemo(
    () => deriveCapacityUtilizationPct(currentVolume, currentCapacity),
    [currentVolume, currentCapacity]
  );

  const remainingCap = useMemo(
    () =>
      deriveRemainingCapital(
        capitalTarget,
        capitalSecured.status === 'PROVIDED' && capitalSecured.value !== null ? Number(capitalSecured.value) : null
      ),
    [capitalTarget, capitalSecured]
  );

  const allocationValidation = useMemo(() => {
    if (capitalTarget === null || allocationItems.length === 0) return null;
    const contingencyVal =
      contingencyAllocation.status === 'PROVIDED' && contingencyAllocation.value !== null
        ? Number(contingencyAllocation.value)
        : 0;
    return validateAllocationNoDoubleCount(
      capitalTarget,
      allocationItems.map((x) => ({
        item: x.item,
        category: x.category,
        amount_inr: Number(x.amount_inr || 0),
      })),
      contingencyVal
    );
  }, [capitalTarget, allocationItems, contingencyAllocation]);

  const scenariosValidation = useMemo(() => {
    if (baseIncRev === null && optIncRev === null && downIncRev === null) return null;
    return validateGrowthScenariosClient({
      baseIncrementalRev: baseIncRev,
      optimisticIncrementalRev: optIncRev,
      downsideIncrementalRev: downIncRev,
    });
  }, [baseIncRev, optIncRev, downIncRev]);

  const continuityRiskEval = useMemo(
    () =>
      evaluateContinuityGovernanceRisk(
        String(reusedDiscovery.continuity_backup_plan || '')
      ),
    [reusedDiscovery.continuity_backup_plan]
  );

  const canMarkDebtRepayNa = isDebtRepaymentNaAllowed(
    totalDebt.status === 'PROVIDED' && totalDebt.value !== null ? Number(totalDebt.value) : null,
    visibleArrangementBlocks.has('debt')
  );

  const structuredPayloads = useMemo(() => {
    const datedCashFlows = buildCashFlowRowsWithSeed(
      initialInvestmentInr,
      valuationDate || null,
      cashFlowInflows.map((r) => ({
        date: r.date,
        amount_inr: Number(r.amount_inr || 0),
        cash_flow_type: r.cash_flow_type || 'INFLOW',
      }))
    );

    const operating_track_record = {
      incorporation_year: incorporationYear,
      entity_type: entityType || null,
      cin_llpin: cinLlpin || null,
      gstin: gstin || null,
      operating_history_summary: operatingHistorySummary || null,
      customer_segment_profile: customerSegmentProfile || null,
      revenue_model_summary: revenueModelSummary || null,
      product_lines: productLines,
      top_customers_summary: {
        is_fragmented_b2c: isFragmentedB2C,
        has_customer_volume_proof: hasCustomerVolumeProof,
        volume_or_order_count_note: volumeOrOrderProofNote || null,
        top_1_pct: top1CustomerPct,
        top_5_pct: top5CustomerPct,
      },
      annual_financials: annualFinancials,
      current_position: {
        as_of_date: asOfDate || null,
        cash_and_equivalents_inr: cashAndEquiv,
        current_assets_inr: currentAssets,
        current_liabilities_inr: currentLiabilities,
        total_assets_inr: totalAssets,
        total_liabilities_inr: totalLiabilities,
        shareholders_equity_inr: shareholdersEquity,
        total_debt_inr: totalDebt,
        accounts_receivable_inr: accountsReceivable,
        accounts_payable_inr: accountsPayable,
        working_capital_requirement_inr: standingWorkingCapital,
        contingent_liabilities: {
          has_contingent_liabilities: hasContingentLiabilities,
          amount_inr: contingentLiabAmount,
          description: contingentLiabDesc || null,
          confidentiality: 'POST_CONSENT',
        },
        scheduled_debt_repayments: {
          status: debtRepayStatus,
          na_reason: debtRepayStatus === 'NOT_APPLICABLE' ? debtRepayNaReason : null,
          period: 'NEXT_12_MONTHS',
          principal_due_inr: debtPrincipalDue,
          interest_due_inr: debtInterestDue,
          cash_available_for_debt_service_inr: debtCads,
        },
      },
      industry_metrics: {
        ...industryFields,
        ...(sector === 'FILM_PRODUCTION'
          ? {
              certified_budget_inr: filmTotalBudget,
              unit_ticket_inr: filmUnitTicket,
            }
          : {}),
      },
    };

    const growth_plan = {
      three_year_goal: reusedDiscovery.three_year_goal || null,
      biggest_bottleneck: reusedDiscovery.biggest_bottleneck || null,
      use_of_funds: reusedDiscovery.capital_use || [],
      market_model: {
        revenue_breakdown: deriveProductRevenueShares(productLines),
        customer_concentration: {
          is_fragmented_b2c: isFragmentedB2C,
          has_customer_volume_proof: hasCustomerVolumeProof,
          volume_or_order_count_note: volumeOrOrderProofNote || null,
          top_1_pct: top1CustomerPct,
          top_5_pct: top5CustomerPct,
        },
        estimated_market_demand: {
          sam_inr: samInr,
          catchment: samCatchment || null,
          rationale: samRationale || null,
        },
        major_competitors: competitors,
        competitive_advantages: competitiveAdvantages,
        research_sources_and_date: {
          sources: marketResearchSources || null,
          assessment_date: marketResearchDate || null,
        },
      },
      growth_drivers: {
        forecast_period_months: forecastHorizonMonths,
        baseline_annual_revenue_inr: baselineAnnualRev,
        current_volume: currentVolume,
        projected_volume: projectedVolume,
        volume_unit_label: volumeUnitLabel,
        current_arpu_inr: currentArpu,
        projected_arpu_inr: projectedArpu,
        returns_allowance_pct: returnsAllowancePct,
        current_capacity: currentCapacity,
        projected_capacity: projectedCapacity,
        variable_cost_per_unit_inr: variableCostPerUnit,
        additional_fixed_opex_inr: additionalFixedOpex,
        additional_working_capital_inr: additionalWorkingCapital,
        implementation_timeline_months: implementationMonths,
        expected_ramp_up_months: rampUpMonths,
        key_growth_assumptions: growthAssumptions || null,
        scenarios: {
          base: { projected_incremental_revenue_inr: baseIncRev, expected_ebitda_margin_pct: baseMarginPct },
          optimistic: { projected_incremental_revenue_inr: optIncRev, expected_ebitda_margin_pct: optMarginPct },
          downside: { projected_incremental_revenue_inr: downIncRev, expected_ebitda_margin_pct: downMarginPct },
        },
      },
    };

    const arrangement_details = {
      collateral_type: collateralType || null,
      offered_return_rate: offeredReturnRate,
      equity_dilution_willingness: equityDilutionStance || null,
      reporting_cadence: reusedDiscovery.update_cadence || null,
      components: arrangementComponents,
      capital_and_valuation: {
        capital_secured_inr: capitalSecured,
        minimum_viable_funding_inr: minViableFunding,
        partial_funding_strategy: partialFundingStrategy || null,
        capital_allocation_items: allocationItems,
        deployment_timeline_months: deploymentTimelineMonths,
        deployment_milestones: deploymentMilestones,
        contingency_allocation_inr: contingencyAllocation,
        expected_holding_period_months: holdingPeriodMonths,
        cap_table: capTable,
        primary_dilution_pct: primaryDilutionPct,
        pre_money_valuation_inr: preMoneyValuation,
      },
      returns: {
        payout_frequency: payoutFrequency || null,
        expected_payment_sources: expectedPaymentSources,
        return_assumptions: returnAssumptions || null,
        additional_capital_obligations: {
          has_obligations: hasFollowOnObligations,
          amount_inr: followOnAmount,
          obligation_date: followOnDate || null,
          note: followOnNote || null,
        },
        initial_investment_inr: initialInvestmentInr,
        valuation_date: valuationDate || null,
        discount_rate_pct: discountRatePct,
        projected_cash_flows: datedCashFlows,
      },
      arrangement_specific: {
        debt: {
          tenure_months: debtTenureMonths,
          security_cover_ratio: debtSecurityCoverRatio,
          security_asset_description: debtSecurityDescription || collateralType || null,
          repayment_schedule: debtRepaymentSchedule || null,
          covenant_summary: debtCovenants || null,
        },
        equity: {
          share_class: equityShareClass || null,
          exit_route_preference: equityExitRoute || null,
        },
        revenue_share: {
          revenue_share_pct: revSharePct,
          gross_vs_net_basis: revShareBasis || null,
          payout_cap_multiple: revShareCapMultiple,
          step_down_trigger: revShareStepDown || null,
        },
        partial_buyout: {
          selling_shareholder_role: buyoutSellerRole || null,
          buyout_stake_pct: buyoutStakePct,
          seller_transition_months: buyoutTransitionMonths,
          reason_for_exit: buyoutExitReason || null,
        },
        hybrid: {
          tranche_interaction_summary: hybridWaterfallSummary || null,
        },
      },
    };

    const continuity_plan = {
      backup_operator: reusedDiscovery.continuity_backup_plan || null,
      founder_governance: {
        industry_experience_years:
          reusedDiscovery.experience_years !== undefined ? Number(reusedDiscovery.experience_years) : null,
        execution_history: {
          items: executionHistoryItems,
          no_prior_history_na_reason: noPriorHistoryNaReason || null,
        },
        personal_capital_invested_inr: personalCapitalInvested,
        founder_ownership_pct: capTableSummary.founderPrePct ?? directFounderOwnershipPct ?? null,
        management_team: {
          is_solo_operator: isSoloOperator,
          members: managementMembers,
        },
        succession_plan: {
          backup_archetype: reusedDiscovery.continuity_backup_plan || null,
          interim_operator: interimOperator || null,
          continuity_protocol: continuityProtocol || null,
          transition_horizon_months: transitionHorizonMonths,
        },
      },
      governance: {
        key_person_dependency_level: keyPersonDependency || null,
        financial_controls_owner: financialControlsOwner || null,
        audit_status: auditStatus || null,
        statutory_compliance_status: statutoryComplianceStatus || null,
        pending_litigation_flag: pendingLitigationFlag,
        pending_litigation_note: pendingLitigationNote || null,
      },
      risks: riskRows,
      exit_and_alignment: {
        investor_involvement_pref: reusedDiscovery.investor_involvement_pref || null,
        decision_veto_boundaries: decisionVetoBoundaries || null,
      },
    };

    const governance_risk_exit = {
      risk_register: riskRows,
      legal_disputes: {
        pending_litigation: pendingLitigationFlag,
        details: pendingLitigationNote || null,
        confidentiality: 'POST_CONSENT',
      },
      pending_regulatory_approvals: regulatoryApprovals,
      investor_reporting_frequency: reusedDiscovery.update_cadence || null,
      info_access_rights: {
        involvement_pref: reusedDiscovery.investor_involvement_pref || null,
        audit_status: auditStatus || null,
        financial_controls_owner: financialControlsOwner || null,
        decision_veto_boundaries: decisionVetoBoundaries || null,
        audit_rights_detail: auditRightsDetail || null,
      },
      dispute_resolution_mechanism: disputeResolutionMechanism || null,
      proposed_exit_mechanism: equityExitRoute || null,
      exit_conditions_and_dependencies: exitConditionsAndDeps || null,
    };

    return {
      operating_track_record,
      growth_plan,
      arrangement_details,
      continuity_plan,
      governance_risk_exit,
    };
  }, [
    additionalFixedOpex,
    additionalWorkingCapital,
    allocationItems,
    annualFinancials,
    arrangementComponents,
    asOfDate,
    auditStatus,
    baseIncRev,
    baseMarginPct,
    baselineAnnualRev,
    buyoutExitReason,
    buyoutSellerRole,
    buyoutStakePct,
    buyoutTransitionMonths,
    capTable,
    capitalSecured,
    cashAndEquiv,
    cashFlowInflows,
    cinLlpin,
    collateralType,
    contingencyAllocation,
    currentArpu,
    currentAssets,
    currentCapacity,
    currentLiabilities,
    currentVolume,
    customerSegmentProfile,
    debtCads,
    debtCovenants,
    debtInterestDue,
    debtPrincipalDue,
    debtRepayNaReason,
    debtRepayStatus,
    debtRepaymentSchedule,
    debtSecurityCoverRatio,
    debtSecurityDescription,
    debtTenureMonths,
    decisionVetoBoundaries,
    deploymentMilestones,
    deploymentTimelineMonths,
    discountRatePct,
    downIncRev,
    downMarginPct,
    entityType,
    equityDilutionStance,
    equityExitRoute,
    equityShareClass,
    filmTotalBudget,
    filmUnitTicket,
    financialControlsOwner,
    forecastHorizonMonths,
    growthAssumptions,
    gstin,
    hasCustomerVolumeProof,
    holdingPeriodMonths,
    hybridWaterfallSummary,
    implementationMonths,
    incorporationYear,
    industryFields,
    initialInvestmentInr,
    isFragmentedB2C,
    keyPersonDependency,
    minViableFunding,
    offeredReturnRate,
    operatingHistorySummary,
    optIncRev,
    optMarginPct,
    partialFundingStrategy,
    payoutFrequency,
    pendingLitigationFlag,
    pendingLitigationNote,
    preMoneyValuation,
    primaryDilutionPct,
    productLines,
    projectedArpu,
    projectedCapacity,
    projectedVolume,
    rampUpMonths,
    returnsAllowancePct,
    reusedDiscovery,
    revShareBasis,
    revShareCapMultiple,
    revSharePct,
    revShareStepDown,
    revenueModelSummary,
    riskRows,
    sector,
    shareholdersEquity,
    statutoryComplianceStatus,
    top1CustomerPct,
    top5CustomerPct,
    totalAssets,
    totalDebt,
    totalLiabilities,
    valuationDate,
    variableCostPerUnit,
    volumeOrOrderProofNote,
    volumeUnitLabel,
    executionHistoryItems,
    noPriorHistoryNaReason,
    personalCapitalInvested,
    directFounderOwnershipPct,
    capTableSummary.founderPrePct,
    isSoloOperator,
    managementMembers,
    interimOperator,
    continuityProtocol,
    transitionHorizonMonths,
    accountsReceivable,
    accountsPayable,
    standingWorkingCapital,
    hasContingentLiabilities,
    contingentLiabAmount,
    contingentLiabDesc,
    samInr,
    samCatchment,
    samRationale,
    competitors,
    competitiveAdvantages,
    marketResearchSources,
    marketResearchDate,
    expectedPaymentSources,
    returnAssumptions,
    hasFollowOnObligations,
    followOnAmount,
    followOnDate,
    followOnNote,
    regulatoryApprovals,
    auditRightsDetail,
    disputeResolutionMechanism,
    exitConditionsAndDeps,
  ]);

  const calculatedBundle = useMemo(
    () =>
      computeAllMetricsClient({
        capital_target: capitalTarget,
        operating_track_record: structuredPayloads.operating_track_record,
        growth_plan: structuredPayloads.growth_plan,
        arrangement_details: structuredPayloads.arrangement_details,
      }),
    [capitalTarget, structuredPayloads]
  );

  const evidencePayload = buildFounderEvidencePayload(
    {
      ...(existingCustomAnswers || {}),
      entity_metadata: {
        legal_entity_type: entityType || null,
        incorporation_year: incorporationYear,
        cin_llpin: cinLlpin || null,
        gstin: gstin || null,
        confidentiality: 'POST_CONSENT',
      },
    },
    evidenceItems
  );

  const dossierSync = useMemo(
    () =>
      buildAuthoritativeDossierSections({
        venture: {
          company_name: companyName || 'Untitled Venture Draft',
          business_context: businessContext.trim(),
          sector: sector === 'OTHER' ? customSectorName.trim() || 'OTHER' : sector,
          location: location || 'Not specified',
          stage: stage === 'OTHER' ? customStageName.trim() || 'OTHER' : stage,
          capital_target: capitalTarget,
          proposed_arrangement: proposedArrangement,
          operating_track_record: structuredPayloads.operating_track_record,
          growth_plan: structuredPayloads.growth_plan,
          arrangement_details: structuredPayloads.arrangement_details,
          continuity_plan: structuredPayloads.continuity_plan,
          custom_answers: evidencePayload.custom_answers,
          venture_story: {
            governance_risk_exit: structuredPayloads.governance_risk_exit,
            founder_narratives: founderNarratives,
          },
        },
        founderProfile: reusedDiscovery,
      }),
    [
      companyName,
      businessContext,
      sector,
      customSectorName,
      location,
      stage,
      customStageName,
      capitalTarget,
      proposedArrangement,
      structuredPayloads,
      evidencePayload.custom_answers,
      founderNarratives,
      reusedDiscovery,
    ]
  );

  const previewTenSections: TenSections = dossierSync.composed_sections;
  const persistedVentureStory = useMemo(
    () => ({
      ...dossierSync.composed_sections,
      governance_risk_exit: structuredPayloads.governance_risk_exit,
      founder_narratives: dossierSync.founder_narratives,
    }),
    [dossierSync, structuredPayloads.governance_risk_exit]
  );

  const previewVenture: VentureDetail = useMemo(
    () => ({
      id: ventureId || 'preview-draft',
      founder_id: currentUser?.id || 'draft-founder',
      founder_name: currentUser?.full_name || 'Founder',
      founder_identity_visible: true,
      company_name: companyName || 'Untitled Venture Draft',
      tag_line: tagLine || previewTenSections.venture_overview.slice(0, 120),
      business_context: previewTenSections.venture_overview,
      sector: sector === 'OTHER' ? customSectorName.trim() || 'OTHER' : sector,
      location: location || 'Not specified',
      stage: stage === 'OTHER' ? customStageName.trim() || 'OTHER' : stage,
      capital_target: capitalTarget || 0,
      ticket_min: ticketMin || undefined,
      ticket_max: ticketMax || undefined,
      currency: 'INR',
      hero_image_url: heroImageUrl || undefined,
      gallery_urls: heroImageUrl ? [heroImageUrl] : [],
      capital_structures: [proposedArrangement],
      proposed_arrangement: proposedArrangement,
      operating_track_record: structuredPayloads.operating_track_record,
      growth_plan: structuredPayloads.growth_plan,
      arrangement_details: structuredPayloads.arrangement_details,
      continuity_plan: structuredPayloads.continuity_plan,
      venture_story: persistedVentureStory,
      missing_information: evidencePayload.missing_information,
      due_diligence_findings: {},
      verification_status: verificationStatus,
      traction_metrics: [],
      diligence_brief: {},
      custom_answers: evidencePayload.custom_answers,
      version: 1,
      created_at: createdAtIso,
    }),
    [
      ventureId,
      currentUser?.id,
      currentUser?.full_name,
      companyName,
      tagLine,
      previewTenSections,
      persistedVentureStory,
      sector,
      customSectorName,
      location,
      stage,
      customStageName,
      capitalTarget,
      ticketMin,
      ticketMax,
      heroImageUrl,
      proposedArrangement,
      structuredPayloads,
      evidencePayload.missing_information,
      evidencePayload.custom_answers,
      verificationStatus,
      createdAtIso,
    ]
  );

  const readiness = useMemo(
    () =>
      computeFiveReadinessIndicators({
        venture: previewVenture,
        founderProfile: {
          role_archetype: reusedDiscovery.role_archetype,
          experience_years:
            reusedDiscovery.experience_years !== undefined && reusedDiscovery.experience_years !== null
              ? String(reusedDiscovery.experience_years)
              : null,
          continuity_backup_plan: reusedDiscovery.continuity_backup_plan,
        },
      }),
    [previewVenture, reusedDiscovery]
  );

  const previewCard: IVentureCard = {
    id: previewVenture.id,
    founder_id: previewVenture.founder_id,
    founder_name: previewVenture.founder_name,
    founder_identity_visible: previewVenture.founder_identity_visible,
    company_name: previewVenture.company_name,
    tag_line: previewVenture.tag_line,
    business_context: previewVenture.business_context,
    sector: previewVenture.sector,
    location: previewVenture.location,
    stage: previewVenture.stage,
    capital_target: previewVenture.capital_target,
    ticket_min: previewVenture.ticket_min,
    ticket_max: previewVenture.ticket_max,
    currency: previewVenture.currency,
    hero_image_url: previewVenture.hero_image_url,
    capital_structures: previewVenture.capital_structures,
    proposed_arrangement: previewVenture.proposed_arrangement,
    verification_status: verificationStatus,
    traction_metrics: [],
    created_at: previewVenture.created_at,
  };

  const handleSaveAndSubmit = async () => {
    if (!currentUser) {
      onOpenLogin();
      return;
    }
    setSaveError(null);
    if (!companyName.trim() || !location.trim() || !capitalTarget || capitalTarget <= 0) {
      setSaveError('Venture name, operating location, and an explicit capital target (> ₹0) are required before saving.');
      return;
    }
    if (allocationValidation && !allocationValidation.valid) {
      setSaveError(allocationValidation.error || 'Capital allocation validation failed.');
      return;
    }
    if (scenariosValidation && !scenariosValidation.valid) {
      setSaveError(scenariosValidation.error || 'Growth scenarios validation failed.');
      return;
    }

    const payload: Partial<VentureDetail> = {
      company_name: companyName.trim(),
      tag_line: tagLine.trim() || `${companyName.trim()} — ${previewTenSections.opportunity.slice(0, 90)}`,
      business_context: previewTenSections.venture_overview,
      sector: previewVenture.sector,
      location: location.trim(),
      stage: previewVenture.stage,
      capital_target: capitalTarget,
      ticket_min: ticketMin || undefined,
      ticket_max: ticketMax || undefined,
      currency: 'INR',
      hero_image_url: heroImageUrl.trim() || undefined,
      capital_structures: [proposedArrangement],
      proposed_arrangement: proposedArrangement,
      operating_track_record: structuredPayloads.operating_track_record,
      growth_plan: structuredPayloads.growth_plan,
      arrangement_details: structuredPayloads.arrangement_details,
      continuity_plan: structuredPayloads.continuity_plan,
      venture_story: persistedVentureStory,
      ...evidencePayload,
    };

    const localSavedVenture: VentureDetail = {
      ...previewVenture,
      id: ventureId || draftSessionId,
      verification_status: 'DRAFT',
    };
    saveVentureSessionDraft(currentUser.id, localSavedVenture, dbDisconnected);

    if (!Api.getToken()) {
      setDbDisconnected(true);
      saveVentureSessionDraft(currentUser.id, localSavedVenture, true);
      onComplete();
      return;
    }

    try {
      setSaving(true);
      const saved = ventureId
        ? await Api.updateMyVenture(ventureId, payload)
        : await Api.createVenture(payload);
      setVentureId(saved.id);
      setActiveVentureSelection(currentUser.id, saved.id);
      saveVentureSessionDraft(currentUser.id, saved, false);
      onComplete();
    } catch (err: any) {
      if (isLikelyConnectionError(err)) {
        setDbDisconnected(true);
        saveVentureSessionDraft(currentUser.id, localSavedVenture, true);
        setStatusBanner('Database is disconnected — your complete 77-field venture dossier was saved to session memory only.');
        onComplete();
      } else {
        setSaveError(err?.message || 'Failed to save venture dossier');
      }
    } finally {
      setSaving(false);
    }
  };

  if (!currentUser) {
    return (
      <div className="nv-fnd-workspace" style={{ maxWidth: '720px', paddingTop: '56px' }}>
        <div style={{ ...cardBox, textAlign: 'center' }}>
          <h2 style={{ fontSize: '24px', color: '#0f172a', margin: '0 0 8px' }}>
            Founder Venture Story Builder
          </h2>
          <p style={{ color: '#475569', fontSize: '14px', margin: '0 0 20px' }}>
            Sign in with your Founder account to prepare your 10-section venture dossier and financial profile.
          </p>
          <FounderButton variant="primary" onClick={onOpenLogin}>
            Sign In as Founder
          </FounderButton>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="nv-fnd-workspace" style={{ maxWidth: '720px', paddingTop: '56px' }}>
        <div style={{ ...cardBox, textAlign: 'center', color: '#475569', fontSize: '14px' }}>
          Loading Venture Story Builder...
        </div>
      </div>
    );
  }

  const custValidation = validateCustomerConcentrationProof(
    isFragmentedB2C,
    hasCustomerVolumeProof,
    top1CustomerPct,
    top5CustomerPct
  );

  const filmUnits =
    sector === 'FILM_PRODUCTION' && capitalTarget && filmUnitTicket && filmUnitTicket > 0
      ? Math.round(capitalTarget / filmUnitTicket)
      : null;

  return (
    <div className="nv-fnd-workspace" style={{ maxWidth: '1080px' }}>
      {/* Wizard Top Header */}
      <div style={{ ...cardBox, marginBottom: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
              <FounderStatusBadge tone="blue">Step {step} of 7</FounderStatusBadge>
              <FounderStatusBadge tone={ventureId ? 'neutral' : 'green'}>
                {ventureId ? `Editing ${companyName || 'Venture'}` : 'Creating New Venture'}
              </FounderStatusBadge>
              {dbDisconnected && <FounderStatusBadge tone="amber">Session Draft Mode (Offline)</FounderStatusBadge>}
            </div>
            <h2 style={{ margin: 0, fontSize: '22px', color: '#0f172a', fontWeight: 700 }}>
              {step === 1 && '1. About Your Business'}
              {step === 2 && '2. Business Performance'}
              {step === 3 && '3. Investment Terms'}
              {step === 4 && '4. Growth Plans'}
              {step === 5 && '5. Funding Requirement'}
              {step === 6 && '6. Risks & Supporting Documents'}
              {step === 7 && '7. Review Your Venture'}
            </h2>
          </div>

          <div className="nv-fnd-actions-row">
            <FounderButton variant="secondary" size="sm" type="button" onClick={onCancel}>
              Dashboard
            </FounderButton>
            <FounderButton variant="subtle" size="sm" type="button" onClick={() => setPreviewModalOpen(true)}>
              Preview Dossier
            </FounderButton>
            {step > 1 && (
              <FounderButton variant="secondary" size="sm" type="button" onClick={() => setStep(step - 1)}>
                &larr; Back
              </FounderButton>
            )}
            {step < 7 ? (
              <FounderButton variant="primary" size="sm" type="button" onClick={() => setStep(step + 1)}>
                Next Step &rarr;
              </FounderButton>
            ) : (
              <FounderButton
                variant="accent"
                size="sm"
                type="button"
                onClick={handleSaveAndSubmit}
                disabled={saving}
              >
                {saving ? 'Saving...' : dbDisconnected ? 'Save Session Draft' : 'Save Venture Dossier'}
              </FounderButton>
            )}
          </div>
        </div>

        {/* 7 Step Tabs */}
        <div className="nv-fnd-step-tabs" role="tablist" aria-label="Story Builder Steps">
          {[
            '1. About Business',
            '2. Performance',
            '3. Terms',
            '4. Growth',
            '5. Funding',
            '6. Risks & Docs',
            '7. Review',
          ].map((lbl, i) => {
            const sNum = i + 1;
            const active = sNum === step;
            return (
              <button
                key={lbl}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStep(sNum)}
                style={{
                  padding: '8px 6px',
                  fontSize: '11.5px',
                  fontWeight: active ? 700 : 500,
                  border: '1px solid',
                  borderColor: active ? '#1d4ed8' : '#e2e8f0',
                  borderTopWidth: '3px',
                  borderTopColor: sNum <= step ? '#1d4ed8' : '#cbd5e1',
                  borderRadius: '6px',
                  background: active ? '#eff6ff' : '#f8fafc',
                  color: active ? '#1e40af' : '#475569',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {lbl}
              </button>
            );
          })}
        </div>
      </div>

      {availableVentures.length > 0 && !ventureId && (
        <div style={{ marginBottom: '14px' }}>
          <FounderNoticeBanner tone="info" title="New Venture Mode">
            Saving creates a new independent venture and keeps your existing {availableVentures.length} venture(s) untouched.
          </FounderNoticeBanner>
        </div>
      )}

      {statusBanner && (
        <div style={{ marginBottom: '14px' }}>
          <FounderNoticeBanner tone="warning">{statusBanner}</FounderNoticeBanner>
        </div>
      )}

      {saveError && (
        <div style={{ marginBottom: '14px' }}>
          <FounderNoticeBanner tone="danger">{saveError}</FounderNoticeBanner>
        </div>
      )}

      {/* STEP 1: ABOUT YOUR BUSINESS */}
      {step === 1 && (
        <div style={cardBox}>
          <div style={{ padding: '10px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', marginBottom: '18px', fontSize: '12.5px', color: '#475569' }}>
            <strong style={{ color: '#0f172a' }}>Reused Founder Profile:</strong> {currentUser.full_name}
            {reusedDiscovery.role_archetype ? ` · ${reusedDiscovery.role_archetype}` : ''}
            {reusedDiscovery.experience_years !== undefined && reusedDiscovery.experience_years !== null
              ? ` · ${reusedDiscovery.experience_years} yrs self-reported domain tenure`
              : ''}
            {reusedDiscovery.continuity_backup_plan ? ` · Continuity: ${reusedDiscovery.continuity_backup_plan}` : ''}
          </div>

          <h3 style={{ margin: '0 0 6px', fontSize: '16.5px', color: '#0f172a' }}>Primary Industry Sector</h3>
          <p style={{ margin: '0 0 14px', fontSize: '13px', color: '#475569' }}>
            Select the sector that matches your operating business so Step 4 displays relevant industry metrics.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))', gap: '10px', marginBottom: '20px' }}>
            {CANONICAL_SECTOR_OPTIONS.map((item) => {
              const active = sector === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setSector(item.value)}
                  style={{
                    textAlign: 'left',
                    padding: '13px',
                    borderRadius: '8px',
                    border: active ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                    background: active ? '#eff6ff' : '#ffffff',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '13.5px', color: active ? '#1e3a8a' : '#0f172a', marginBottom: '3px' }}>{item.label}</div>
                  <div style={{ fontSize: '12px', color: '#475569' }}>{item.hint}</div>
                </button>
              );
            })}
          </div>

          {sector === 'OTHER' && (
            <div style={{ marginBottom: '16px' }}>
              <label style={labelStyle}>Specify Industry Domain *</label>
              <input
                type="text"
                value={customSectorName}
                onChange={(e) => setCustomSectorName(e.target.value)}
                placeholder="e.g. Precision Agritech, Clean Energy EPC, Specialty Chemicals"
                style={inputStyle}
              />
            </div>
          )}

          <div className="nv-fnd-two-col" style={{ marginBottom: '14px' }}>
            <div>
              <label style={labelStyle}>Venture / Brand Name *</label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Legal or trading name of your business"
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle}>Primary Operating City / Regions *</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Pune & Aurangabad, Maharashtra"
                style={inputStyle}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label style={labelStyle}>Legal Entity Type</label>
              <select value={entityType} onChange={(e) => setEntityType(e.target.value)} style={inputStyle}>
                <option value="">Select entity type...</option>
                <option value="Private Limited">Private Limited Company</option>
                <option value="LLP">Limited Liability Partnership (LLP)</option>
                <option value="Partnership">Registered Partnership</option>
                <option value="Proprietorship">Proprietorship / OPC</option>
                <option value="Public Limited">Unlisted Public Limited</option>
              </select>
            </div>
            <div>
              <label style={labelStyle}>Year of Incorporation</label>
              <input
                type="number"
                min={1950}
                max={2030}
                value={incorporationYear ?? ''}
                onChange={(e) => setIncorporationYear(numOrNull(e.target.value))}
                placeholder="e.g. 2019"
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle}>CIN / LLPIN (Hidden Until Approval)</label>
              <input
                type="text"
                value={cinLlpin}
                onChange={(e) => setCinLlpin(e.target.value)}
                placeholder="Optional during discovery"
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle}>GSTIN (Hidden Until Approval)</label>
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                placeholder="Optional during discovery"
                style={inputStyle}
              />
            </div>
          </div>

          <div style={{ marginBottom: '12px' }}>
            <label style={labelStyle}>Short Positioning Tagline</label>
            <input
              type="text"
              value={tagLine}
              onChange={(e) => setTagLine(e.target.value)}
              placeholder="Concise one-line summary of what your business delivers"
              style={inputStyle}
            />
          </div>

          <div>
            <label style={labelStyle}>Business Overview</label>
            <textarea
              rows={3}
              value={businessContext}
              onChange={(e) => setBusinessContext(e.target.value)}
              placeholder="Summarize core operations, products or services, customers, and how this raise drives growth."
              style={inputStyle}
            />
          </div>
        </div>
      )}

      {/* STEP 2: BUSINESS PERFORMANCE */}
      {step === 2 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={cardBox}>
            <h3 style={{ margin: '0 0 12px', fontSize: '16.5px', color: '#0f172a' }}>Current Operating Stage</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))', gap: '10px' }}>
              {CANONICAL_STAGE_OPTIONS.map((item) => {
                const active = stage === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setStage(item.value)}
                    style={{
                      textAlign: 'left',
                      padding: '13px',
                      borderRadius: '8px',
                      border: active ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                      background: active ? '#eff6ff' : '#ffffff',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: active ? '#1e3a8a' : '#0f172a', marginBottom: '3px' }}>{item.label}</div>
                    <div style={{ fontSize: '12px', color: '#475569' }}>{item.hint}</div>
                  </button>
                );
              })}
            </div>
            {stage === 'OTHER' && (
              <div style={{ marginTop: '14px' }}>
                <label style={labelStyle}>Describe Custom Stage</label>
                <input
                  type="text"
                  value={customStageName}
                  onChange={(e) => setCustomStageName(e.target.value)}
                  placeholder="Describe operational maturity phase"
                  style={inputStyle}
                />
              </div>
            )}
          </div>

          {/* Product Lines & Customer Concentration */}
          <div style={cardBox}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16.5px', color: '#0f172a' }}>Revenue Mix &amp; Market Position</h3>
                <div style={{ fontSize: '12.5px', color: '#475569' }}>Percentage shares are calculated automatically from annual product revenues.</div>
              </div>
              <FounderButton
                variant="subtle"
                size="sm"
                type="button"
                onClick={() =>
                  setProductLines((prev) => [...prev, { name: '', annual_revenue_inr: null, unit_economics_note: '' }])
                }
              >
                + Add Product / Service Line
              </FounderButton>
            </div>

            {productLines.length > 0 && (
              <div className="nv-fnd-table-scroll" style={{ marginBottom: '12px' }}>
                <table className="nv-fnd-table">
                  <thead>
                    <tr>
                      <th>Product / Service Line</th>
                      <th>Annual Revenue (INR)</th>
                      <th className="num">Share %</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deriveProductRevenueShares(productLines).map((line, idx) => (
                      <tr key={idx}>
                        <td>
                          <input
                            type="text"
                            value={line.name}
                            placeholder="Product or service line name"
                            onChange={(e) => {
                              const next = [...productLines];
                              next[idx] = { ...next[idx], name: e.target.value };
                              setProductLines(next);
                            }}
                            style={inputStyle}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            value={line.annual_revenue_inr ?? ''}
                            placeholder="Annual Revenue (INR)"
                            onChange={(e) => {
                              const next = [...productLines];
                              next[idx] = { ...next[idx], annual_revenue_inr: numOrNull(e.target.value) };
                              setProductLines(next);
                            }}
                            style={inputStyle}
                          />
                        </td>
                        <td className="num" style={{ fontWeight: 700, color: '#1d4ed8' }}>
                          {line.derived_revenue_share_pct !== undefined && line.derived_revenue_share_pct !== null
                            ? `${line.derived_revenue_share_pct}%`
                            : '—'}
                        </td>
                        <td>
                          <FounderButton
                            variant="danger"
                            size="sm"
                            type="button"
                            onClick={() => setProductLines((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            Remove
                          </FounderButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="nv-fnd-two-col" style={{ marginTop: '12px' }}>
              <div>
                <label style={labelStyle}>Top Customer Share (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={top1CustomerPct ?? ''}
                  disabled={isFragmentedB2C}
                  onChange={(e) => setTop1CustomerPct(numOrNull(e.target.value))}
                  placeholder={isFragmentedB2C ? 'Fragmented B2C' : 'e.g. 18'}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Top 5 Customers Share (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={top5CustomerPct ?? ''}
                  disabled={isFragmentedB2C}
                  onChange={(e) => setTop5CustomerPct(numOrNull(e.target.value))}
                  placeholder={isFragmentedB2C ? 'Fragmented B2C' : 'e.g. 46'}
                  style={inputStyle}
                />
              </div>
            </div>

            <div style={{ marginTop: '12px', padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600, color: '#0f172a', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={isFragmentedB2C}
                  onChange={(e) => setIsFragmentedB2C(e.target.checked)}
                />
                Fragmented B2C / Retail Customer Base (no concentrated institutional buyers)
              </label>
              {isFragmentedB2C && (
                <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: '#334155', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={hasCustomerVolumeProof}
                      onChange={(e) => setHasCustomerVolumeProof(e.target.checked)}
                    />
                    Confirm monthly active order count / volume records are available for review
                  </label>
                  <input
                    type="text"
                    value={volumeOrOrderProofNote}
                    onChange={(e) => setVolumeOrOrderProofNote(e.target.value)}
                    placeholder="e.g. 4,200 POS bills/month backed by GST summary"
                    style={inputStyle}
                  />
                </div>
              )}
              {!custValidation.valid && custValidation.error && (
                <div style={{ marginTop: '8px', color: '#991b1b', fontSize: '12.5px', fontWeight: 500 }}>
                  {custValidation.error}
                </div>
              )}
            </div>

            {/* Market Sizing, Competitors & Research Provenance */}
            <details open={Boolean(samInr.value || competitors.length > 0 || marketResearchSources)} style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid #e2e8f0' }}>
              <summary style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', cursor: 'pointer', marginBottom: '10px' }}>
                Serviceable Market Size, Competitors &amp; Research Sources
              </summary>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', marginBottom: '12px' }}>
                <FounderMoneyInput
                  label="Annual Serviceable Market Size (SAM)"
                  value={samInr.value}
                  status={samInr.status}
                  confidentiality="AUTHORIZED_INVESTOR"
                  onChangeValue={(v) => setSamInr((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))}
                  onChangeStatus={(s) => setSamInr((p) => ({ ...p, status: s }))}
                />
                <div>
                  <label style={labelStyle}>Target Catchment / Geography</label>
                  <input type="text" value={samCatchment} onChange={(e) => setSamCatchment(e.target.value)} placeholder="e.g. Pune & West Maharashtra B2B SMEs" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Demand Estimation Basis</label>
                  <input type="text" value={samRationale} onChange={(e) => setSamRationale(e.target.value)} placeholder="Bottom-up outlet / industrial plant count" style={inputStyle} />
                </div>
              </div>

              <div style={{ marginBottom: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#0f172a' }}>Direct Competitors &amp; Positioning</span>
                  <FounderButton variant="subtle" size="sm" type="button" onClick={() => setCompetitors((p) => [...p, { name: '', positioning: '' }])}>+ Add Competitor</FounderButton>
                </div>
                {competitors.map((comp, idx) => (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.6fr auto', gap: '8px', marginBottom: '6px' }}>
                    <input type="text" value={comp.name} placeholder="Competitor / Substitute" onChange={(e) => { const n = [...competitors]; n[idx] = { ...n[idx], name: e.target.value }; setCompetitors(n); }} style={inputStyle} />
                    <input type="text" value={comp.positioning} placeholder="Price tier, strength, or difference vs your offering" onChange={(e) => { const n = [...competitors]; n[idx] = { ...n[idx], positioning: e.target.value }; setCompetitors(n); }} style={inputStyle} />
                    <FounderButton variant="danger" size="sm" type="button" onClick={() => setCompetitors((p) => p.filter((_, i) => i !== idx))}>✕</FounderButton>
                  </div>
                ))}
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label style={labelStyle}>Key Competitive Advantages</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                  {['Cost / Supply Advantage', 'Proprietary Tech / IP', 'Exclusive Location / Lease', 'Long-Term Contracts', 'Regulatory License', 'Distribution Network'].map((moat) => {
                    const active = competitiveAdvantages.includes(moat);
                    return (
                      <button
                        key={moat}
                        type="button"
                        onClick={() =>
                          setCompetitiveAdvantages((prev) =>
                            active ? prev.filter((x) => x !== moat) : [...prev, moat]
                          )
                        }
                        style={{
                          padding: '5px 10px',
                          fontSize: '12px',
                          borderRadius: '999px',
                          border: active ? '1.5px solid #1d4ed8' : '1px solid #cbd5e1',
                          background: active ? '#0f172a' : '#f8fafc',
                          color: active ? '#ffffff' : '#334155',
                          cursor: 'pointer',
                        }}
                      >
                        {active ? '✓ ' : '+ '}
                        {moat}
                      </button>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input type="text" value={customMoatInput} onChange={(e) => setCustomMoatInput(e.target.value)} placeholder="Add custom competitive advantage..." style={inputStyle} />
                  <FounderButton
                    variant="secondary"
                    size="sm"
                    type="button"
                    onClick={() => {
                      if (!customMoatInput.trim()) return;
                      setCompetitiveAdvantages((p) => [...p, customMoatInput.trim()]);
                      setCustomMoatInput('');
                    }}
                  >
                    Add
                  </FounderButton>
                </div>
              </div>

              <div className="nv-fnd-two-col">
                <div>
                  <label style={labelStyle}>Primary Market Research Sources</label>
                  <input type="text" value={marketResearchSources} onChange={(e) => setMarketResearchSources(e.target.value)} placeholder="e.g. Industry association report, distributor survey, tender logs" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Assessment Date</label>
                  <input type="date" value={marketResearchDate} onChange={(e) => setMarketResearchDate(e.target.value)} style={inputStyle} />
                </div>
              </div>
            </details>
          </div>

          {/* Promoter Execution History & Core Management Team */}
          <div style={cardBox}>
            <h3 style={{ margin: '0 0 6px', fontSize: '16.5px', color: '#0f172a' }}>Leadership Track Record &amp; Team</h3>
            <p style={{ margin: '0 0 14px', fontSize: '12.5px', color: '#475569' }}>
              Onboarding role: <strong>{reusedDiscovery.role_archetype || 'Not specified'}</strong> · Self-reported experience:{' '}
              <strong>
                {reusedDiscovery.experience_years !== undefined && reusedDiscovery.experience_years !== null
                  ? `${reusedDiscovery.experience_years} yrs`
                  : 'Not set'}
              </strong>{' '}
              (reused automatically).
            </p>

            {/* Past Execution History */}
            <div style={{ marginBottom: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>Prior Venture or Operating Track Record</strong>
                <FounderButton
                  variant="subtle"
                  size="sm"
                  type="button"
                  onClick={() =>
                    setExecutionHistoryItems((p) => [
                      ...p,
                      { project_or_business: '', role: '', period: '', outcome_summary: '', similarity_to_current_venture: '' },
                    ])
                  }
                >
                  + Add Prior Venture / Project
                </FounderButton>
              </div>
              {executionHistoryItems.length === 0 ? (
                String(reusedDiscovery.role_archetype || '').toLowerCase().includes('first-time') ? (
                  <div>
                    <label style={labelStyle}>First-Time Founder Context (minimum 10 characters)</label>
                    <input
                      type="text"
                      value={noPriorHistoryNaReason}
                      onChange={(e) => setNoPriorHistoryNaReason(e.target.value)}
                      placeholder="First-time founder backed by domain employment experience and mentors..."
                      style={inputStyle}
                    />
                  </div>
                ) : (
                  <div style={{ fontSize: '12.5px', color: '#475569', padding: '10px', background: '#f8fafc', borderRadius: '6px' }}>
                    Add prior businesses or projects delivered so investors understand your operating background.
                  </div>
                )
              ) : (
                <div className="nv-fnd-table-scroll">
                  <table className="nv-fnd-table">
                    <thead>
                      <tr>
                        <th>Venture / Project</th>
                        <th>Role</th>
                        <th>Period</th>
                        <th>Outcome</th>
                        <th>Relevance</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {executionHistoryItems.map((ex, i) => (
                        <tr key={i}>
                          <td><input type="text" value={ex.project_or_business} placeholder="Venture / Project" onChange={(e) => { const n = [...executionHistoryItems]; n[i] = { ...n[i], project_or_business: e.target.value }; setExecutionHistoryItems(n); }} style={inputStyle} /></td>
                          <td><input type="text" value={ex.role} placeholder="Role" onChange={(e) => { const n = [...executionHistoryItems]; n[i] = { ...n[i], role: e.target.value }; setExecutionHistoryItems(n); }} style={inputStyle} /></td>
                          <td><input type="text" value={ex.period} placeholder="Years" onChange={(e) => { const n = [...executionHistoryItems]; n[i] = { ...n[i], period: e.target.value }; setExecutionHistoryItems(n); }} style={inputStyle} /></td>
                          <td><input type="text" value={ex.outcome_summary} placeholder="Scale / Outcome" onChange={(e) => { const n = [...executionHistoryItems]; n[i] = { ...n[i], outcome_summary: e.target.value }; setExecutionHistoryItems(n); }} style={inputStyle} /></td>
                          <td><input type="text" value={ex.similarity_to_current_venture} placeholder="Relevance" onChange={(e) => { const n = [...executionHistoryItems]; n[i] = { ...n[i], similarity_to_current_venture: e.target.value }; setExecutionHistoryItems(n); }} style={inputStyle} /></td>
                          <td><FounderButton variant="danger" size="sm" type="button" onClick={() => setExecutionHistoryItems((p) => p.filter((_, idx) => idx !== i))}>✕</FounderButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Core Management Team */}
            <div style={{ paddingTop: '14px', borderTop: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>Core Management Team</strong>
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: '#334155', cursor: 'pointer' }}>
                    <input type="checkbox" checked={isSoloOperator} onChange={(e) => setIsSoloOperator(e.target.checked)} />
                    Solo Operator (no delegated team yet)
                  </label>
                  {!isSoloOperator && (
                    <FounderButton
                      variant="subtle"
                      size="sm"
                      type="button"
                      onClick={() => setManagementMembers((p) => [...p, { name: '', role: '', responsibilities: '', full_time: true }])}
                    >
                      + Add Team Member
                    </FounderButton>
                  )}
                </div>
              </div>
              {!isSoloOperator && managementMembers.length > 0 && (
                <div className="nv-fnd-table-scroll">
                  <table className="nv-fnd-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Role / Title</th>
                        <th>Responsibilities</th>
                        <th>Commitment</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {managementMembers.map((mm, i) => (
                        <tr key={i}>
                          <td><input type="text" value={mm.name} placeholder="Name" onChange={(e) => { const n = [...managementMembers]; n[i] = { ...n[i], name: e.target.value }; setManagementMembers(n); }} style={inputStyle} /></td>
                          <td><input type="text" value={mm.role} placeholder="Function / Title" onChange={(e) => { const n = [...managementMembers]; n[i] = { ...n[i], role: e.target.value }; setManagementMembers(n); }} style={inputStyle} /></td>
                          <td><input type="text" value={mm.responsibilities} placeholder="Key accountability" onChange={(e) => { const n = [...managementMembers]; n[i] = { ...n[i], responsibilities: e.target.value }; setManagementMembers(n); }} style={inputStyle} /></td>
                          <td>
                            <select value={mm.full_time ? 'FT' : 'PT'} onChange={(e) => { const n = [...managementMembers]; n[i] = { ...n[i], full_time: e.target.value === 'FT' }; setManagementMembers(n); }} style={inputStyle}>
                              <option value="FT">Full-Time</option>
                              <option value="PT">Advisor / Part-Time</option>
                            </select>
                          </td>
                          <td><FounderButton variant="danger" size="sm" type="button" onClick={() => setManagementMembers((p) => p.filter((_, idx) => idx !== i))}>✕</FounderButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Historical FY Financial Grid */}
          <div style={cardBox}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16.5px', color: '#0f172a' }}>Historical Financial Performance</h3>
                <div style={{ fontSize: '12.5px', color: '#475569' }}>
                  {stage === 'PRE_REVENUE_PROJECT'
                    ? 'Pre-revenue or project-stage ventures can skip historical P&L and enter project projections in Step 4.'
                    : 'Enter 2+ full financial years where available so Revenue Growth, CAGR, Margins, and Break-even calculate accurately.'}
                </div>
              </div>
              <FounderButton
                variant="primary"
                size="sm"
                type="button"
                onClick={() => setAnnualFinancials((prev) => [...prev, createEmptyAnnualFinancialRow(`FY${23 + prev.length}-${24 + prev.length}`)])}
              >
                + Add Financial Period
              </FounderButton>
            </div>

            {annualFinancials.length === 0 ? (
              <div style={{ padding: '14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '13px', color: '#475569' }}>
                {stage === 'PRE_REVENUE_PROJECT'
                  ? 'Pre-revenue project stage selected: historical periods remain optional. Continue to Step 4 to enter project projections.'
                  : 'No financial periods added yet. Click "+ Add Financial Period" to record historical revenue and margins.'}
              </div>
            ) : (
              annualFinancials.map((row, idx) => (
                <div key={idx} style={{ padding: '16px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px', marginBottom: '14px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginBottom: '12px' }}>
                    <div>
                      <label style={labelStyle}>Period Label</label>
                      <input
                        type="text"
                        value={row.period}
                        onChange={(e) => {
                          const next = [...annualFinancials];
                          next[idx] = { ...next[idx], period: e.target.value };
                          setAnnualFinancials(next);
                        }}
                        placeholder="e.g. FY23-24"
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>Period Type</label>
                      <select
                        value={row.period_type}
                        onChange={(e) => {
                          const next = [...annualFinancials];
                          next[idx] = { ...next[idx], period_type: e.target.value as AnnualFinancialRow['period_type'] };
                          setAnnualFinancials(next);
                        }}
                        style={inputStyle}
                      >
                        <option value="FULL_FY">Full Financial Year</option>
                        <option value="YTD">Year-to-Date (Partial)</option>
                        <option value="PROJECTION">Projection</option>
                      </select>
                    </div>
                    <div>
                      <label style={labelStyle}>Period End Date</label>
                      <input
                        type="date"
                        value={row.period_end}
                        onChange={(e) => {
                          const next = [...annualFinancials];
                          next[idx] = { ...next[idx], period_end: e.target.value };
                          setAnnualFinancials(next);
                        }}
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>Classification</label>
                      <select
                        value={row.data_classification}
                        onChange={(e) => {
                          const next = [...annualFinancials];
                          next[idx] = { ...next[idx], data_classification: e.target.value as AnnualFinancialRow['data_classification'] };
                          setAnnualFinancials(next);
                        }}
                        style={inputStyle}
                      >
                        <option value="HISTORICAL">Historical / Actual</option>
                        <option value="ESTIMATE">Management Estimate</option>
                        <option value="PROJECTION">Projection</option>
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                    <FounderMoneyInput
                      label="Revenue"
                      value={row.revenue_inr.value}
                      status={row.revenue_inr.status}
                      confidentiality="AUTHORIZED_INVESTOR"
                      onChangeValue={(v) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], revenue_inr: { ...next[idx].revenue_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } };
                        setAnnualFinancials(next);
                      }}
                      onChangeStatus={(s) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], revenue_inr: { ...next[idx].revenue_inr, status: s } };
                        setAnnualFinancials(next);
                      }}
                    />
                    <FounderMoneyInput
                      label="Direct Costs / COGS (Post-Approval)"
                      value={row.direct_costs_inr.value}
                      status={row.direct_costs_inr.status}
                      confidentiality="POST_CONSENT"
                      onChangeValue={(v) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], direct_costs_inr: { ...next[idx].direct_costs_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } };
                        setAnnualFinancials(next);
                      }}
                      onChangeStatus={(s) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], direct_costs_inr: { ...next[idx].direct_costs_inr, status: s } };
                        setAnnualFinancials(next);
                      }}
                    />
                    <FounderMoneyInput
                      label="Fixed Operating Expenses (Post-Approval)"
                      value={row.fixed_opex_inr.value}
                      status={row.fixed_opex_inr.status}
                      confidentiality="POST_CONSENT"
                      onChangeValue={(v) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], fixed_opex_inr: { ...next[idx].fixed_opex_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } };
                        setAnnualFinancials(next);
                      }}
                      onChangeStatus={(s) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], fixed_opex_inr: { ...next[idx].fixed_opex_inr, status: s } };
                        setAnnualFinancials(next);
                      }}
                    />
                    <FounderMoneyInput
                      label="Variable Operating Expenses (Post-Approval)"
                      value={row.variable_opex_inr.value}
                      status={row.variable_opex_inr.status}
                      confidentiality="POST_CONSENT"
                      onChangeValue={(v) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], variable_opex_inr: { ...next[idx].variable_opex_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } };
                        setAnnualFinancials(next);
                      }}
                      onChangeStatus={(s) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], variable_opex_inr: { ...next[idx].variable_opex_inr, status: s } };
                        setAnnualFinancials(next);
                      }}
                    />
                    <FounderMoneyInput
                      label="EBITDA"
                      value={row.ebitda_inr.value}
                      status={row.ebitda_inr.status}
                      allowNegative
                      confidentiality="AUTHORIZED_INVESTOR"
                      onChangeValue={(v) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], ebitda_inr: { ...next[idx].ebitda_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } };
                        setAnnualFinancials(next);
                      }}
                      onChangeStatus={(s) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], ebitda_inr: { ...next[idx].ebitda_inr, status: s } };
                        setAnnualFinancials(next);
                      }}
                    />
                    <FounderMoneyInput
                      label="Net Profit / PAT (Post-Approval)"
                      value={row.net_profit_inr.value}
                      status={row.net_profit_inr.status}
                      allowNegative
                      confidentiality="POST_CONSENT"
                      onChangeValue={(v) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], net_profit_inr: { ...next[idx].net_profit_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } };
                        setAnnualFinancials(next);
                      }}
                      onChangeStatus={(s) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], net_profit_inr: { ...next[idx].net_profit_inr, status: s } };
                        setAnnualFinancials(next);
                      }}
                    />
                  </div>

                  {/* Historical Interest Expense N/A Guard */}
                  <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px dashed #cbd5e1' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: '#334155', marginBottom: '8px' }}>
                      <input
                        type="checkbox"
                        checked={row.had_historical_borrowings === false}
                        onChange={(e) => {
                          const next = [...annualFinancials];
                          next[idx] = {
                            ...next[idx],
                            had_historical_borrowings: e.target.checked ? false : true,
                          };
                          setAnnualFinancials(next);
                        }}
                      />
                      Confirm ZERO historical interest-bearing borrowings during {row.period || 'this period'} (required to mark interest expense N/A)
                    </label>
                    <FounderMoneyInput
                      label="Historical Interest Expense (Post-Approval)"
                      value={row.interest_expense_inr.value}
                      status={row.interest_expense_inr.status}
                      naReason={row.interest_expense_inr.na_reason || ''}
                      allowNotApplicable={isHistoricalInterestNaAllowed(row.had_historical_borrowings === false)}
                      confidentiality="POST_CONSENT"
                      onChangeValue={(v) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], interest_expense_inr: { ...next[idx].interest_expense_inr, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } };
                        setAnnualFinancials(next);
                      }}
                      onChangeStatus={(s) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], interest_expense_inr: { ...next[idx].interest_expense_inr, status: s } };
                        setAnnualFinancials(next);
                      }}
                      onChangeNaReason={(r) => {
                        const next = [...annualFinancials];
                        next[idx] = { ...next[idx], interest_expense_inr: { ...next[idx].interest_expense_inr, na_reason: r } };
                        setAnnualFinancials(next);
                      }}
                    />
                  </div>

                  {/* Progressive Drawer: Operating Cash Flow, D&A, Tax & Capex */}
                  <div style={{ marginTop: '12px' }}>
                    <FounderButton
                      variant="secondary"
                      size="sm"
                      type="button"
                      onClick={() => setExpandedFinRows((p) => ({ ...p, [idx]: !p[idx] }))}
                    >
                      {expandedFinRows[idx] ? '▾ Hide Advanced Period Details (Cash Flow, D&A, Tax, Capex)' : '▸ Add Advanced Period Details (Cash Flow, D&A, Tax, Capex)'}
                    </FounderButton>
                    {expandedFinRows[idx] && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginTop: '10px', padding: '12px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                        <FounderMoneyInput
                          label="Operating Cash Flow"
                          value={row.operating_cash_flow_inr?.value ?? null}
                          status={row.operating_cash_flow_inr?.status || 'NOT_AVAILABLE'}
                          allowNegative
                          confidentiality="POST_CONSENT"
                          onChangeValue={(v) => {
                            const next = [...annualFinancials];
                            const cur = next[idx].operating_cash_flow_inr || createEmptyMoneyField('POST_CONSENT');
                            next[idx] = { ...next[idx], operating_cash_flow_inr: { ...cur, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } };
                            setAnnualFinancials(next);
                          }}
                          onChangeStatus={(s) => {
                            const next = [...annualFinancials];
                            const cur = next[idx].operating_cash_flow_inr || createEmptyMoneyField('POST_CONSENT');
                            next[idx] = { ...next[idx], operating_cash_flow_inr: { ...cur, status: s } };
                            setAnnualFinancials(next);
                          }}
                        />
                        <FounderMoneyInput
                          label="Depreciation & Amortization"
                          value={row.depreciation_amortization_inr?.value ?? null}
                          status={row.depreciation_amortization_inr?.status || 'NOT_AVAILABLE'}
                          confidentiality="POST_CONSENT"
                          onChangeValue={(v) => {
                            const next = [...annualFinancials];
                            const cur = next[idx].depreciation_amortization_inr || createEmptyMoneyField('POST_CONSENT');
                            next[idx] = { ...next[idx], depreciation_amortization_inr: { ...cur, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } };
                            setAnnualFinancials(next);
                          }}
                          onChangeStatus={(s) => {
                            const next = [...annualFinancials];
                            const cur = next[idx].depreciation_amortization_inr || createEmptyMoneyField('POST_CONSENT');
                            next[idx] = { ...next[idx], depreciation_amortization_inr: { ...cur, status: s } };
                            setAnnualFinancials(next);
                          }}
                        />
                        <FounderMoneyInput
                          label="Tax Expense"
                          value={row.tax_expense_inr?.value ?? null}
                          status={row.tax_expense_inr?.status || 'NOT_AVAILABLE'}
                          allowNegative
                          confidentiality="POST_CONSENT"
                          onChangeValue={(v) => {
                            const next = [...annualFinancials];
                            const cur = next[idx].tax_expense_inr || createEmptyMoneyField('POST_CONSENT');
                            next[idx] = { ...next[idx], tax_expense_inr: { ...cur, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } };
                            setAnnualFinancials(next);
                          }}
                          onChangeStatus={(s) => {
                            const next = [...annualFinancials];
                            const cur = next[idx].tax_expense_inr || createEmptyMoneyField('POST_CONSENT');
                            next[idx] = { ...next[idx], tax_expense_inr: { ...cur, status: s } };
                            setAnnualFinancials(next);
                          }}
                        />
                        <FounderMoneyInput
                          label="Capital Expenditure"
                          value={row.capex_inr?.value ?? null}
                          status={row.capex_inr?.status || 'NOT_AVAILABLE'}
                          confidentiality="POST_CONSENT"
                          onChangeValue={(v) => {
                            const next = [...annualFinancials];
                            const cur = next[idx].capex_inr || createEmptyMoneyField('POST_CONSENT');
                            next[idx] = { ...next[idx], capex_inr: { ...cur, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' } };
                            setAnnualFinancials(next);
                          }}
                          onChangeStatus={(s) => {
                            const next = [...annualFinancials];
                            const cur = next[idx].capex_inr || createEmptyMoneyField('POST_CONSENT');
                            next[idx] = { ...next[idx], capex_inr: { ...cur, status: s } };
                            setAnnualFinancials(next);
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Current Financial Position & Debt Service */}
          <div style={cardBox}>
            <h3 style={{ margin: '0 0 12px', fontSize: '16.5px', color: '#0f172a' }}>Current Financial Position &amp; Debt Service</h3>
            <div style={{ maxWidth: '240px', marginBottom: '14px' }}>
              <label style={labelStyle}>Balance Sheet As-of Date</label>
              <input type="date" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} style={inputStyle} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
              <FounderMoneyInput label="Cash & Equivalents" value={cashAndEquiv.value} status={cashAndEquiv.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setCashAndEquiv((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setCashAndEquiv((p) => ({ ...p, status: s }))} />
              <FounderMoneyInput label="Current Assets" value={currentAssets.value} status={currentAssets.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setCurrentAssets((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setCurrentAssets((p) => ({ ...p, status: s }))} />
              <FounderMoneyInput label="Current Liabilities" value={currentLiabilities.value} status={currentLiabilities.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setCurrentLiabilities((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setCurrentLiabilities((p) => ({ ...p, status: s }))} />
              <FounderMoneyInput label="Total Assets" value={totalAssets.value} status={totalAssets.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setTotalAssets((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setTotalAssets((p) => ({ ...p, status: s }))} />
              <FounderMoneyInput label="Total Liabilities" value={totalLiabilities.value} status={totalLiabilities.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setTotalLiabilities((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setTotalLiabilities((p) => ({ ...p, status: s }))} />
              <FounderMoneyInput label="Shareholders' Equity" value={shareholdersEquity.value} status={shareholdersEquity.status} allowNegative confidentiality="POST_CONSENT" onChangeValue={(v) => setShareholdersEquity((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setShareholdersEquity((p) => ({ ...p, status: s }))} />
              <FounderMoneyInput label="Total Debt" value={totalDebt.value} status={totalDebt.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setTotalDebt((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setTotalDebt((p) => ({ ...p, status: s }))} />
            </div>

            {/* Progressive Working Capital & Off-Balance Details */}
            <div style={{ marginTop: '14px' }}>
              <FounderButton
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => setShowExtendedBalanceSheet(!showExtendedBalanceSheet)}
              >
                {showExtendedBalanceSheet ? '▾ Hide Working Capital & Off-Balance Details' : '▸ Add Receivables, Payables, Working Capital & Contingent Liabilities'}
              </FounderButton>
              {showExtendedBalanceSheet && (
                <div style={{ marginTop: '10px', padding: '14px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '12px' }}>
                    <FounderMoneyInput label="Accounts Receivable" value={accountsReceivable.value} status={accountsReceivable.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setAccountsReceivable((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setAccountsReceivable((p) => ({ ...p, status: s }))} />
                    <FounderMoneyInput label="Accounts Payable" value={accountsPayable.value} status={accountsPayable.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setAccountsPayable((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setAccountsPayable((p) => ({ ...p, status: s }))} />
                    <div>
                      <FounderMoneyInput label="Standing Working Capital Req." value={standingWorkingCapital.value} status={standingWorkingCapital.status} allowNegative confidentiality="POST_CONSENT" onChangeValue={(v) => setStandingWorkingCapital((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setStandingWorkingCapital((p) => ({ ...p, status: s }))} />
                      {currentAssets.value !== null && currentLiabilities.value !== null && (
                        <FounderButton
                          variant="subtle"
                          size="sm"
                          type="button"
                          onClick={() => {
                            const nwc = deriveStandingWorkingCapital({
                              currentAssetsInr: Number(currentAssets.value),
                              currentLiabilitiesInr: Number(currentLiabilities.value),
                            });
                            if (nwc !== null) setStandingWorkingCapital((p) => ({ ...p, value: nwc, status: 'PROVIDED' }));
                          }}
                          style={{ marginTop: '6px' }}
                        >
                          Use Current Assets minus Current Liabilities
                        </FounderButton>
                      )}
                    </div>
                  </div>
                  <div style={{ paddingTop: '10px', borderTop: '1px dashed #cbd5e1' }}>
                    <label style={labelStyle}>Off-Balance-Sheet Contingent Liabilities (Disclosed After Approval)</label>
                    <div style={{ display: 'flex', gap: '12px', marginBottom: '8px', flexWrap: 'wrap' }}>
                      <label style={{ fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input type="radio" name="contingentLiab" checked={hasContingentLiabilities === false} onChange={() => setHasContingentLiabilities(false)} />
                        Confirm No Off-Balance Contingent Liabilities
                      </label>
                      <label style={{ fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input type="radio" name="contingentLiab" checked={hasContingentLiabilities === true} onChange={() => setHasContingentLiabilities(true)} />
                        Disclose Contingent Liability / Guarantee
                      </label>
                    </div>
                    {hasContingentLiabilities === true && (
                      <div className="nv-fnd-two-col">
                        <FounderMoneyInput label="Contingent Exposure (INR)" value={contingentLiabAmount.value} status={contingentLiabAmount.status} confidentiality="POST_CONSENT" onChangeValue={(v) => setContingentLiabAmount((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setContingentLiabAmount((p) => ({ ...p, status: s }))} />
                        <div>
                          <label style={labelStyle}>Guarantee / Dispute Nature</label>
                          <input type="text" value={contingentLiabDesc} onChange={(e) => setContingentLiabDesc(e.target.value)} placeholder="e.g. Bank guarantee for supply tender" style={inputStyle} />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div style={{ marginTop: '14px', padding: '14px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>Scheduled Debt Repayments (Next 12 Months)</strong>
                <select
                  value={debtRepayStatus}
                  onChange={(e) => setDebtRepayStatus(e.target.value as 'PROVIDED' | 'NOT_APPLICABLE' | 'NOT_AVAILABLE')}
                  style={{ ...inputStyle, width: 'auto' }}
                >
                  <option value="PROVIDED">Has Scheduled Debt Repayments</option>
                  <option value="NOT_AVAILABLE">Not Available Yet</option>
                  {canMarkDebtRepayNa && <option value="NOT_APPLICABLE">N/A (Zero Debt &amp; Non-Debt Round)</option>}
                </select>
              </div>
              {debtRepayStatus === 'NOT_APPLICABLE' ? (
                <input
                  type="text"
                  value={debtRepayNaReason}
                  onChange={(e) => setDebtRepayNaReason(e.target.value)}
                  placeholder="Confirm zero existing borrowings and non-debt capital structure..."
                  style={inputStyle}
                />
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' }}>
                  <input type="number" value={debtPrincipalDue ?? ''} placeholder="Principal Due Next 12M (INR)" onChange={(e) => setDebtPrincipalDue(numOrNull(e.target.value))} style={inputStyle} />
                  <input type="number" value={debtInterestDue ?? ''} placeholder="Interest Due Next 12M (INR)" onChange={(e) => setDebtInterestDue(numOrNull(e.target.value))} style={inputStyle} />
                  <input type="number" value={debtCads ?? ''} placeholder="Cash Available for Debt Service" onChange={(e) => setDebtCads(numOrNull(e.target.value))} style={inputStyle} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: INVESTMENT TERMS */}
      {step === 3 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={cardBox}>
            <h3 style={{ margin: '0 0 6px', fontSize: '16.5px', color: '#0f172a' }}>Primary Investment Arrangement</h3>
            <p style={{ margin: '0 0 14px', fontSize: '13px', color: '#475569' }}>
              Selecting an arrangement shows only the relevant deal and return structure terms below.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(225px, 1fr))', gap: '10px', marginBottom: '18px' }}>
              {CANONICAL_ARRANGEMENT_OPTIONS.map((item) => {
                const active = proposedArrangement === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setProposedArrangement(item.value)}
                    style={{
                      textAlign: 'left',
                      padding: '13px',
                      borderRadius: '8px',
                      border: active ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                      background: active ? '#eff6ff' : '#ffffff',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: active ? '#1e3a8a' : '#0f172a', marginBottom: '3px' }}>{item.label}</div>
                    <div style={{ fontSize: '12px', color: '#475569' }}>{item.hint}</div>
                  </button>
                );
              })}
            </div>

            {/* Distinct Cash Payout vs MIS Frequency */}
            <div className="nv-fnd-two-col" style={{ padding: '14px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div>
                <label style={labelStyle}>Investor Payout / Distribution Schedule</label>
                <select value={payoutFrequency} onChange={(e) => setPayoutFrequency(e.target.value)} style={inputStyle}>
                  <option value="">Select payout schedule...</option>
                  <option value="Monthly">Monthly Cash Payouts</option>
                  <option value="Quarterly">Quarterly Cash Payouts</option>
                  <option value="Semi-Annual">Semi-Annual Distributions</option>
                  <option value="Annual">Annual Dividend / Coupon</option>
                  <option value="Milestone / Exit-only">Milestone or Exit Only</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>MIS Reporting Frequency (Reused from Onboarding)</label>
                <input
                  type="text"
                  readOnly
                  value={reusedDiscovery.update_cadence || 'Not set in Onboarding yet'}
                  style={{ ...inputStyle, background: '#f1f5f9', color: '#475569' }}
                />
              </div>
            </div>

            {/* Payment Sources, Direct Ownership, Return Assumptions & Exit Route */}
            <div style={{ marginTop: '14px', padding: '14px', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={labelStyle}>Expected Investor Payment Sources</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {['Operating Cash Flows', 'Gross Receipts / POS Split', 'Project Milestone Receipts', 'Property Lease / Rent', 'Refinancing / Strategic Exit'].map((src) => {
                    const active = expectedPaymentSources.includes(src);
                    return (
                      <button
                        key={src}
                        type="button"
                        onClick={() =>
                          setExpectedPaymentSources((prev) =>
                            active ? prev.filter((x) => x !== src) : [...prev, src]
                          )
                        }
                        style={{
                          padding: '5px 10px',
                          fontSize: '12px',
                          borderRadius: '999px',
                          border: active ? '1.5px solid #1d4ed8' : '1px solid #cbd5e1',
                          background: active ? '#0f172a' : '#f8fafc',
                          color: active ? '#ffffff' : '#334155',
                          cursor: 'pointer',
                        }}
                      >
                        {active ? '✓ ' : '+ '}
                        {src}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                {!visibleArrangementBlocks.has('equity') && (
                  <div>
                    <label style={labelStyle}>Current Founder Ownership % (Post-Approval)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      value={directFounderOwnershipPct ?? ''}
                      onChange={(e) => setDirectFounderOwnershipPct(numOrNull(e.target.value))}
                      placeholder="e.g. 100"
                      style={inputStyle}
                    />
                  </div>
                )}
                <div>
                  <label style={labelStyle}>Proposed Investor Exit / Settlement Route</label>
                  <input
                    type="text"
                    value={equityExitRoute}
                    onChange={(e) => setEquityExitRoute(e.target.value)}
                    placeholder="e.g. Scheduled amortization / Secondary buyout / Cap sunset"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Underlying Return Assumptions</label>
                  <input
                    type="text"
                    value={returnAssumptions}
                    onChange={(e) => setReturnAssumptions(e.target.value)}
                    placeholder="Collections seasonality, margin floor, or payout coverage ratio"
                    style={inputStyle}
                  />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Exit Conditions, Lock-Ins &amp; Dependencies (Post-Approval)</label>
                <input
                  type="text"
                  value={exitConditionsAndDeps}
                  onChange={(e) => setExitConditionsAndDeps(e.target.value)}
                  placeholder="e.g. 12-month lock-in; buyout option priced at verified FY28 EBITDA multiple"
                  style={inputStyle}
                />
              </div>
            </div>

            {/* Hybrid Multi-Tranche Composer */}
            <div style={{ marginTop: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>Optional Blended / Multi-Tranche Components</strong>
                <FounderButton
                  variant="subtle"
                  size="sm"
                  type="button"
                  onClick={() =>
                    setArrangementComponents((prev) => [
                      ...prev,
                      { id: `cmp-${prev.length + 1}`, type: 'SECURED_DEBT', amount_inr: null, rate_or_share_pct: null, tenure_months: null },
                    ])
                  }
                >
                  + Add Tranche
                </FounderButton>
              </div>
              {arrangementComponents.length > 0 && (
                <div className="nv-fnd-table-scroll">
                  <table className="nv-fnd-table">
                    <thead>
                      <tr>
                        <th>Component Type</th>
                        <th>Amount (INR)</th>
                        <th>Rate / Share %</th>
                        <th>Tenure (Months)</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {arrangementComponents.map((c, idx) => (
                        <tr key={c.id}>
                          <td>
                            <select
                              value={c.type}
                              onChange={(e) => {
                                const next = [...arrangementComponents];
                                next[idx] = { ...next[idx], type: e.target.value as ArrangementComponentType };
                                setArrangementComponents(next);
                              }}
                              style={inputStyle}
                            >
                              {ARRANGEMENT_COMPONENT_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>{o.label}</option>
                              ))}
                            </select>
                          </td>
                          <td><input type="number" placeholder="Amount INR" value={c.amount_inr ?? ''} onChange={(e) => { const n = [...arrangementComponents]; n[idx] = { ...n[idx], amount_inr: numOrNull(e.target.value) }; setArrangementComponents(n); }} style={inputStyle} /></td>
                          <td><input type="number" placeholder="Rate/Share %" value={c.rate_or_share_pct ?? ''} onChange={(e) => { const n = [...arrangementComponents]; n[idx] = { ...n[idx], rate_or_share_pct: numOrNull(e.target.value) }; setArrangementComponents(n); }} style={inputStyle} /></td>
                          <td><input type="number" placeholder="Months" value={c.tenure_months ?? ''} onChange={(e) => { const n = [...arrangementComponents]; n[idx] = { ...n[idx], tenure_months: numOrNull(e.target.value) }; setArrangementComponents(n); }} style={inputStyle} /></td>
                          <td><FounderButton variant="danger" size="sm" type="button" onClick={() => setArrangementComponents((p) => p.filter((_, i) => i !== idx))}>✕</FounderButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Conditional Debt Block */}
          {visibleArrangementBlocks.has('debt') && (
            <div style={cardBox}>
              <h4 style={{ margin: '0 0 12px', fontSize: '15.5px', color: '#0f172a' }}>Secured / Term Debt Terms</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '12px' }}>
                <div>
                  <label style={labelStyle}>Target Interest Rate (% p.a.)</label>
                  <input type="number" step="0.25" value={offeredReturnRate ?? ''} onChange={(e) => setOfferedReturnRate(numOrNull(e.target.value))} placeholder="e.g. 13.5" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Tenure (Months)</label>
                  <input type="number" value={debtTenureMonths ?? ''} onChange={(e) => setDebtTenureMonths(numOrNull(e.target.value))} placeholder="e.g. 36" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Collateral Cover Multiple (e.g. 1.5x)</label>
                  <input type="number" step="0.1" value={debtSecurityCoverRatio ?? ''} onChange={(e) => setDebtSecurityCoverRatio(numOrNull(e.target.value))} placeholder="e.g. 1.5" style={inputStyle} />
                </div>
              </div>
              <div className="nv-fnd-two-col">
                <div>
                  <label style={labelStyle}>Offered Security / Asset Description</label>
                  <textarea rows={2} value={debtSecurityDescription} onChange={(e) => setDebtSecurityDescription(e.target.value)} placeholder="Type of immovable/movable security and valuation basis" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Repayment Schedule &amp; Protective Covenants</label>
                  <textarea rows={2} value={debtRepaymentSchedule} onChange={(e) => setDebtRepaymentSchedule(e.target.value)} placeholder="Moratorium, principal amortization & covenants" style={inputStyle} />
                </div>
              </div>
            </div>
          )}

          {/* Conditional Equity Block */}
          {visibleArrangementBlocks.has('equity') && (
            <div style={cardBox}>
              <h4 style={{ margin: '0 0 12px', fontSize: '15.5px', color: '#0f172a' }}>Growth Equity &amp; Ownership Table</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', marginBottom: '14px' }}>
                <FounderMoneyInput label="Pre-Money Valuation" value={preMoneyValuation.value} status={preMoneyValuation.status} confidentiality="AUTHORIZED_INVESTOR" onChangeValue={(v) => setPreMoneyValuation((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setPreMoneyValuation((p) => ({ ...p, status: s }))} />
                <div>
                  <label style={labelStyle}>Primary Round Dilution (%)</label>
                  <input type="number" step="0.1" min={0} max={100} value={primaryDilutionPct ?? ''} onChange={(e) => setPrimaryDilutionPct(numOrNull(e.target.value))} placeholder="e.g. 15" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Instrument / Share Class</label>
                  <input type="text" value={equityShareClass} onChange={(e) => setEquityShareClass(e.target.value)} placeholder="e.g. CCPS / Equity Shares" style={inputStyle} />
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#0f172a' }}>Pre-Money Cap Table (Disclosed After Approval)</span>
                  <FounderButton variant="subtle" size="sm" type="button" onClick={() => setCapTable((p) => [...p, { holder_name: '', role: 'FOUNDER', pre_pct: 0 }])}>+ Add Shareholder</FounderButton>
                </div>
                {capTable.length > 0 && (
                  <div className="nv-fnd-table-scroll" style={{ marginBottom: '10px' }}>
                    <table className="nv-fnd-table">
                      <thead>
                        <tr>
                          <th>Shareholder</th>
                          <th>Role</th>
                          <th>Pre-Round %</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {capTable.map((sh, i) => (
                          <tr key={i}>
                            <td><input type="text" value={sh.holder_name} placeholder="Shareholder Name" onChange={(e) => { const n = [...capTable]; n[i] = { ...n[i], holder_name: e.target.value }; setCapTable(n); }} style={inputStyle} /></td>
                            <td>
                              <select value={sh.role} onChange={(e) => { const n = [...capTable]; n[i] = { ...n[i], role: e.target.value as 'FOUNDER' | 'OTHER' }; setCapTable(n); }} style={inputStyle}>
                                <option value="FOUNDER">Founder / Promoter</option>
                                <option value="OTHER">Other Shareholder</option>
                              </select>
                            </td>
                            <td><input type="number" step="0.1" value={sh.pre_pct} placeholder="Pre %" onChange={(e) => { const n = [...capTable]; n[i] = { ...n[i], pre_pct: Number(e.target.value || 0) }; setCapTable(n); }} style={inputStyle} /></td>
                            <td><FounderButton variant="danger" size="sm" type="button" onClick={() => setCapTable((p) => p.filter((_, idx) => idx !== i))}>✕</FounderButton></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {capTableSummary.founderPrePct !== null && (
                  <FounderNoticeBanner tone="info">
                    Calculated Founder Ownership: <strong>{capTableSummary.founderPrePct}% Pre</strong> &rarr; <strong>{capTableSummary.founderPostPct}% Post</strong> ({primaryDilutionPct || 0}% dilution)
                  </FounderNoticeBanner>
                )}
              </div>
            </div>
          )}

          {/* Conditional Revenue Share Block */}
          {visibleArrangementBlocks.has('revenue_share') && (
            <div style={cardBox}>
              <h4 style={{ margin: '0 0 12px', fontSize: '15.5px', color: '#0f172a' }}>Revenue Share Parameters</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                <div>
                  <label style={labelStyle}>Collection Royalty Share (%)</label>
                  <input type="number" step="0.25" value={revSharePct ?? ''} onChange={(e) => setRevSharePct(numOrNull(e.target.value))} placeholder="e.g. 5.5" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Payout Calculation Basis</label>
                  <select value={revShareBasis} onChange={(e) => setRevShareBasis(e.target.value)} style={inputStyle}>
                    <option value="">Select basis...</option>
                    <option value="Net Cash Receipts (excl. GST)">Net Cash Receipts (excl. GST)</option>
                    <option value="Gross Revenue">Gross Top-Line Revenue</option>
                    <option value="Unit Sold Royalty">Per-Unit Contribution Royalty</option>
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Total Return Cap Multiple (x)</label>
                  <input type="number" step="0.1" value={revShareCapMultiple ?? ''} onChange={(e) => setRevShareCapMultiple(numOrNull(e.target.value))} placeholder="e.g. 1.6" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Step-Down / Cap Rule</label>
                  <input type="text" value={revShareStepDown} onChange={(e) => setRevShareStepDown(e.target.value)} placeholder="e.g. Halves to 2.5% after 1.0x recoupment" style={inputStyle} />
                </div>
              </div>
            </div>
          )}

          {/* Conditional Partial Buyout Block */}
          {visibleArrangementBlocks.has('partial_buyout') && (
            <div style={cardBox}>
              <h4 style={{ margin: '0 0 12px', fontSize: '15.5px', color: '#0f172a' }}>Partial Equity Buyout Terms</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                <div>
                  <label style={labelStyle}>Exiting Shareholder Role</label>
                  <input type="text" value={buyoutSellerRole} onChange={(e) => setBuyoutSellerRole(e.target.value)} placeholder="e.g. Silent Co-Founder" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Secondary Stake Acquired (%)</label>
                  <input type="number" step="0.5" value={buyoutStakePct ?? ''} onChange={(e) => setBuyoutStakePct(numOrNull(e.target.value))} placeholder="e.g. 30" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Seller Handover Period (Months)</label>
                  <input type="number" value={buyoutTransitionMonths ?? ''} onChange={(e) => setBuyoutTransitionMonths(numOrNull(e.target.value))} placeholder="e.g. 6" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Reason for Secondary Exit</label>
                  <input type="text" value={buyoutExitReason} onChange={(e) => setBuyoutExitReason(e.target.value)} placeholder="Retirement / strategic partner transition" style={inputStyle} />
                </div>
              </div>
            </div>
          )}

          {visibleArrangementBlocks.has('hybrid') && (
            <div style={cardBox}>
              <h4 style={{ margin: '0 0 10px', fontSize: '15.5px', color: '#0f172a' }}>Blended Structure Repayment &amp; Conversion Summary</h4>
              <textarea
                rows={2}
                value={hybridWaterfallSummary}
                onChange={(e) => setHybridWaterfallSummary(e.target.value)}
                placeholder="Explain priority between debt interest, revenue share, and equity conversion milestones..."
                style={inputStyle}
              />
            </div>
          )}
        </div>
      )}

      {/* STEP 4: GROWTH PLANS & INDUSTRY METRICS */}
      {step === 4 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={cardBox}>
            <h3 style={{ margin: '0 0 6px', fontSize: '16.5px', color: '#0f172a' }}>Unit Economics &amp; Growth Projections</h3>
            <p style={{ margin: '0 0 14px', fontSize: '12.5px', color: '#475569' }}>
              Enter your volume, pricing, and capacity expectations. Leave unknown figures blank instead of estimating.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
              <div>
                <label style={labelStyle}>Forecast Horizon (Months)</label>
                <input type="number" value={forecastHorizonMonths ?? ''} onChange={(e) => setForecastHorizonMonths(numOrNull(e.target.value))} placeholder="Enter months (e.g. 24)" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Comparable Baseline Annual Revenue (INR)</label>
                <input type="number" value={baselineAnnualRev ?? ''} onChange={(e) => setBaselineAnnualRev(numOrNull(e.target.value))} placeholder="If latest period is partial/project" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Volume Unit Label</label>
                <input type="text" value={volumeUnitLabel} onChange={(e) => setVolumeUnitLabel(e.target.value)} placeholder="orders, tons, beds, shows" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Current Volume</label>
                <input type="number" value={currentVolume ?? ''} onChange={(e) => setCurrentVolume(numOrNull(e.target.value))} placeholder="Current volume" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Projected Volume</label>
                <input type="number" value={projectedVolume ?? ''} onChange={(e) => setProjectedVolume(numOrNull(e.target.value))} placeholder="Projected volume" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Current Avg Revenue per Unit (INR)</label>
                <input type="number" value={currentArpu ?? ''} onChange={(e) => setCurrentArpu(numOrNull(e.target.value))} placeholder="Current ARPU" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Projected Avg Revenue per Unit (INR)</label>
                <input type="number" value={projectedArpu ?? ''} onChange={(e) => setProjectedArpu(numOrNull(e.target.value))} placeholder="Projected ARPU" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Variable Cost per Unit (INR)</label>
                <input type="number" value={variableCostPerUnit ?? ''} onChange={(e) => setVariableCostPerUnit(numOrNull(e.target.value))} placeholder="Unit variable cost" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Returns / Allowance Buffer (%)</label>
                <input type="number" step="0.5" min={0} max={100} value={returnsAllowancePct ?? ''} onChange={(e) => setReturnsAllowancePct(numOrNull(e.target.value))} placeholder="Enter % (0 if none)" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Current Installed Capacity</label>
                <input type="number" value={currentCapacity ?? ''} onChange={(e) => setCurrentCapacity(numOrNull(e.target.value))} placeholder="Installed capacity" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Projected Expanded Capacity</label>
                <input type="number" value={projectedCapacity ?? ''} onChange={(e) => setProjectedCapacity(numOrNull(e.target.value))} placeholder="Expanded capacity" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Additional Fixed OPEX (INR)</label>
                <input type="number" value={additionalFixedOpex ?? ''} onChange={(e) => setAdditionalFixedOpex(numOrNull(e.target.value))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Additional Working Capital (INR)</label>
                <input type="number" value={additionalWorkingCapital ?? ''} onChange={(e) => setAdditionalWorkingCapital(numOrNull(e.target.value))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Implementation Timeline (Months)</label>
                <input type="number" value={implementationMonths ?? ''} onChange={(e) => setImplementationMonths(numOrNull(e.target.value))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Expected Ramp-up Period (Months)</label>
                <input type="number" value={rampUpMonths ?? ''} onChange={(e) => setRampUpMonths(numOrNull(e.target.value))} style={inputStyle} />
              </div>
            </div>

            {(contributionMargin !== null || utilizationPct !== null || (currentArpu !== null && variableCostPerUnit !== null && returnsAllowancePct === null)) && (
              <div style={{ marginTop: '14px' }}>
                <FounderNoticeBanner tone="info">
                  <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                    {contributionMargin !== null && (
                      <span>Net Unit Contribution Margin: <strong>{formatINR(contributionMargin)}</strong></span>
                    )}
                    {contributionMargin === null && currentArpu !== null && variableCostPerUnit !== null && returnsAllowancePct === null && (
                      <span>Enter Returns / Allowance Buffer (%) above (e.g. 0 if none) to compute Net Unit Contribution Margin.</span>
                    )}
                    {utilizationPct !== null && (
                      <span>Current Capacity Utilization: <strong>{utilizationPct}%</strong></span>
                    )}
                  </div>
                </FounderNoticeBanner>
              </div>
            )}

            <div style={{ marginTop: '14px' }}>
              <label style={labelStyle}>Key Growth Assumptions</label>
              <textarea rows={2} value={growthAssumptions} onChange={(e) => setGrowthAssumptions(e.target.value)} placeholder="Pricing power, customer acquisition funnel, signed LOIs, or capacity bottlenecks unlocked" style={inputStyle} />
            </div>

            {/* 3 Scenarios */}
            <h4 style={{ margin: '18px 0 10px', fontSize: '14.5px', color: '#0f172a' }}>Three Incremental Growth Scenarios</h4>
            <div className="nv-fnd-three-col">
              <div style={{ padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                <strong style={{ fontSize: '12.5px', color: '#0f172a' }}>Base Case (Drives Growth Potential %)</strong>
                <input type="number" placeholder="Incremental Rev INR" value={baseIncRev ?? ''} onChange={(e) => setBaseIncRev(numOrNull(e.target.value))} style={{ ...inputStyle, marginTop: '8px', marginBottom: '8px' }} />
                <input type="number" placeholder="Expected EBITDA Margin %" value={baseMarginPct ?? ''} onChange={(e) => setBaseMarginPct(numOrNull(e.target.value))} style={inputStyle} />
              </div>
              <div style={{ padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                <strong style={{ fontSize: '12.5px', color: '#0f172a' }}>Optimistic Case</strong>
                <input type="number" placeholder="Incremental Rev INR" value={optIncRev ?? ''} onChange={(e) => setOptIncRev(numOrNull(e.target.value))} style={{ ...inputStyle, marginTop: '8px', marginBottom: '8px' }} />
                <input type="number" placeholder="Expected EBITDA Margin %" value={optMarginPct ?? ''} onChange={(e) => setOptMarginPct(numOrNull(e.target.value))} style={inputStyle} />
              </div>
              <div style={{ padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                <strong style={{ fontSize: '12.5px', color: '#0f172a' }}>Downside Case (Negative permitted)</strong>
                <input type="number" placeholder="Incremental Rev INR" value={downIncRev ?? ''} onChange={(e) => setDownIncRev(numOrNull(e.target.value))} style={{ ...inputStyle, marginTop: '8px', marginBottom: '8px' }} />
                <input type="number" placeholder="Expected EBITDA Margin %" value={downMarginPct ?? ''} onChange={(e) => setDownMarginPct(numOrNull(e.target.value))} style={inputStyle} />
              </div>
            </div>
            {scenariosValidation && !scenariosValidation.valid && scenariosValidation.error && (
              <div style={{ marginTop: '10px' }}>
                <FounderNoticeBanner tone="danger">{scenariosValidation.error}</FounderNoticeBanner>
              </div>
            )}
          </div>

          {/* Investor Return & Dated Cash-Flow Model */}
          <div style={cardBox}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16.5px', color: '#0f172a' }}>Projected Cash Flows &amp; Return Modeling</h3>
                <div style={{ fontSize: '12.5px', color: '#475569' }}>Supports ROI, XIRR, Payback Period, and NPV (using your analytical discount rate, separate from offered deal rate).</div>
              </div>
              <FounderButton
                variant="primary"
                size="sm"
                type="button"
                onClick={() => setCashFlowInflows((p) => [...p, { label: `Year ${p.length + 1}`, date: '', amount_inr: 0, cash_flow_type: 'INFLOW' }])}
              >
                + Add Inflow Period
              </FounderButton>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', marginBottom: '14px' }}>
              <div>
                <label style={labelStyle}>Initial Capital Outlay (INR)</label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input type="number" value={initialInvestmentInr ?? ''} onChange={(e) => setInitialInvestmentInr(numOrNull(e.target.value))} placeholder="e.g. Capital target" style={inputStyle} />
                  {capitalTarget && (
                    <FounderButton variant="subtle" size="sm" type="button" onClick={() => setInitialInvestmentInr(capitalTarget)}>
                      Match Target
                    </FounderButton>
                  )}
                </div>
              </div>
              <div>
                <label style={labelStyle}>Outlay / Valuation Date</label>
                <input type="date" value={valuationDate} onChange={(e) => setValuationDate(e.target.value)} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Analytical Discount / Hurdle Rate (%)</label>
                <input type="number" step="0.5" value={discountRatePct ?? ''} onChange={(e) => setDiscountRatePct(numOrNull(e.target.value))} placeholder="e.g. 12" style={inputStyle} />
              </div>
            </div>

            {cashFlowInflows.length > 0 && (
              <div className="nv-fnd-table-scroll" style={{ marginBottom: '12px' }}>
                <table className="nv-fnd-table">
                  <thead>
                    <tr>
                      <th>Period / Milestone</th>
                      <th>Date</th>
                      <th>Cash Inflow (INR)</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cashFlowInflows.map((cf, i) => (
                      <tr key={i}>
                        <td><input type="text" value={cf.label || ''} placeholder="Milestone / Year" onChange={(e) => { const n = [...cashFlowInflows]; n[i] = { ...n[i], label: e.target.value }; setCashFlowInflows(n); }} style={inputStyle} /></td>
                        <td><input type="date" value={cf.date} onChange={(e) => { const n = [...cashFlowInflows]; n[i] = { ...n[i], date: e.target.value }; setCashFlowInflows(n); }} style={inputStyle} /></td>
                        <td><input type="number" value={cf.amount_inr || ''} placeholder="Positive Cash Inflow INR" onChange={(e) => { const n = [...cashFlowInflows]; n[i] = { ...n[i], amount_inr: Number(e.target.value || 0) }; setCashFlowInflows(n); }} style={inputStyle} /></td>
                        <td><FounderButton variant="danger" size="sm" type="button" onClick={() => setCashFlowInflows((p) => p.filter((_, idx) => idx !== i))}>✕</FounderButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Follow-On Capital Obligations (Tri-State) */}
            <div style={{ marginTop: '14px', padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <label style={labelStyle}>Future Follow-On Capital Required From Investors</label>
              <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', marginBottom: '8px' }}>
                <label style={{ fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                  <input type="radio" name="followOnObl" checked={hasFollowOnObligations === null} onChange={() => setHasFollowOnObligations(null)} />
                  Not specified yet
                </label>
                <label style={{ fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                  <input type="radio" name="followOnObl" checked={hasFollowOnObligations === false} onChange={() => setHasFollowOnObligations(false)} />
                  Confirmed: Single-round only (no follow-on obligation)
                </label>
                <label style={{ fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                  <input type="radio" name="followOnObl" checked={hasFollowOnObligations === true} onChange={() => setHasFollowOnObligations(true)} />
                  Yes — scheduled follow-on tranche expected
                </label>
              </div>
              {hasFollowOnObligations === true && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
                  <FounderMoneyInput
                    label="Follow-On Amount (INR)"
                    value={followOnAmount.value}
                    status={followOnAmount.status}
                    confidentiality="AUTHORIZED_INVESTOR"
                    onChangeValue={(v) => setFollowOnAmount((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))}
                    onChangeStatus={(s) => setFollowOnAmount((p) => ({ ...p, status: s }))}
                  />
                  <div>
                    <label style={labelStyle}>Scheduled Date</label>
                    <input type="date" value={followOnDate} onChange={(e) => setFollowOnDate(e.target.value)} style={inputStyle} />
                  </div>
                  <div>
                    <label style={labelStyle}>Trigger / Tranche Note</label>
                    <input type="text" value={followOnNote} onChange={(e) => setFollowOnNote(e.target.value)} placeholder="e.g. Phase 2 commissioning call" style={inputStyle} />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Sector-Specific Operational Metrics */}
          <div style={cardBox}>
            <h3 style={{ margin: '0 0 12px', fontSize: '16.5px', color: '#0f172a' }}>
              Industry Operating Metrics ({CANONICAL_SECTOR_OPTIONS.find((s) => s.value === sector)?.label || 'Sector'})
            </h3>
            {sector === 'FILM_PRODUCTION' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div className="nv-fnd-two-col">
                  <div>
                    <label style={labelStyle}>Certified Total Project Budget (INR)</label>
                    <input type="number" value={filmTotalBudget ?? ''} onChange={(e) => setFilmTotalBudget(numOrNull(e.target.value))} style={inputStyle} />
                  </div>
                  <div>
                    <label style={labelStyle}>Indicative Participation Unit Size (INR)</label>
                    <input type="number" value={filmUnitTicket ?? ''} onChange={(e) => setFilmUnitTicket(numOrNull(e.target.value))} style={inputStyle} />
                  </div>
                </div>
                {filmUnits !== null && filmUnitTicket && (
                  <FounderNoticeBanner tone="info">
                    {formatINR(capitalTarget || 0)} requested &divide; {formatINR(filmUnitTicket)}/unit = <strong>{filmUnits} Participation Units</strong> (indicative ratio only; legal rights governed by agreement).
                  </FounderNoticeBanner>
                )}
                <div className="nv-fnd-two-col">
                  <input type="text" placeholder="OTT / Theatrical pre-sales INR or status" value={industryFields.ott_theatrical_presales_inr || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, ott_theatrical_presales_inr: e.target.value }))} style={inputStyle} />
                  <input type="text" placeholder="Completion bond or escrow bank status" value={industryFields.completion_bond_or_escrow || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, completion_bond_or_escrow: e.target.value }))} style={inputStyle} />
                </div>
              </div>
            )}

            {sector === 'HEALTHCARE' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                <input type="number" placeholder="Operational Beds / Chairs" value={industryFields.beds_or_chairs_count ?? ''} onChange={(e) => setIndustryFields((p) => ({ ...p, beds_or_chairs_count: numOrNull(e.target.value) }))} style={inputStyle} />
                <input type="number" placeholder="Avg Bed / Slot Occupancy %" value={industryFields.avg_occupancy_pct ?? ''} onChange={(e) => setIndustryFields((p) => ({ ...p, avg_occupancy_pct: numOrNull(e.target.value) }))} style={inputStyle} />
                <input type="text" placeholder="NABH / Clinical Permit Status" value={industryFields.nabh_accreditation_status || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, nabh_accreditation_status: e.target.value }))} style={inputStyle} />
                <input type="text" placeholder="ARPOB (INR) & Cash vs Insurance Mix" value={industryFields.payor_mix_cash_insurance_pct || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, payor_mix_cash_insurance_pct: e.target.value }))} style={inputStyle} />
              </div>
            )}

            {sector === 'MANUFACTURING' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                <input type="text" placeholder="Confirmed Order Book (INR)" value={industryFields.order_book_inr || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, order_book_inr: e.target.value }))} style={inputStyle} />
                <input type="number" placeholder="Raw Material Lead Days" value={industryFields.raw_material_lead_days ?? ''} onChange={(e) => setIndustryFields((p) => ({ ...p, raw_material_lead_days: numOrNull(e.target.value) }))} style={inputStyle} />
                <input type="text" placeholder="ISO / AS9100 / OEM Certifications" value={industryFields.quality_certifications || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, quality_certifications: e.target.value }))} style={inputStyle} />
                <input type="text" placeholder="Plant Freehold vs Leased Status" value={industryFields.plant_ownership_status || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, plant_ownership_status: e.target.value }))} style={inputStyle} />
              </div>
            )}

            {sector === 'RESTAURANTS' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                <input type="number" placeholder="Active Outlets / Kitchens Count" value={industryFields.outlet_count ?? ''} onChange={(e) => setIndustryFields((p) => ({ ...p, outlet_count: numOrNull(e.target.value) }))} style={inputStyle} />
                <input type="number" placeholder="Avg Daily Covers Across Outlets" value={industryFields.avg_daily_covers ?? ''} onChange={(e) => setIndustryFields((p) => ({ ...p, avg_daily_covers: numOrNull(e.target.value) }))} style={inputStyle} />
                <input type="number" placeholder="Food & Beverage Cost %" value={industryFields.food_cost_pct ?? ''} onChange={(e) => setIndustryFields((p) => ({ ...p, food_cost_pct: numOrNull(e.target.value) }))} style={inputStyle} />
                <input type="number" placeholder="Remaining Lease Tenure (Yrs)" value={industryFields.lease_remaining_years ?? ''} onChange={(e) => setIndustryFields((p) => ({ ...p, lease_remaining_years: numOrNull(e.target.value) }))} style={inputStyle} />
              </div>
            )}

            {sector === 'LOGISTICS' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                <input type="text" placeholder="Fleet Vehicles & Hubs / Dark Stores" value={industryFields.fleet_size_or_warehouses || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, fleet_size_or_warehouses: e.target.value }))} style={inputStyle} />
                <input type="number" placeholder="Fleet / Warehouse Utilization %" value={industryFields.fleet_utilization_pct ?? ''} onChange={(e) => setIndustryFields((p) => ({ ...p, fleet_utilization_pct: numOrNull(e.target.value) }))} style={inputStyle} />
                <input type="number" placeholder="Avg Enterprise Contract Tenure (Mo)" value={industryFields.avg_contract_tenure_months ?? ''} onChange={(e) => setIndustryFields((p) => ({ ...p, avg_contract_tenure_months: numOrNull(e.target.value) }))} style={inputStyle} />
                <input type="text" placeholder="Fuel Pass-Through Clause (Yes/No)" value={industryFields.fuel_pass_through_clause || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, fuel_pass_through_clause: e.target.value }))} style={inputStyle} />
              </div>
            )}

            {sector === 'REAL_ESTATE' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                <input type="text" placeholder="RERA / DTCP Approval Number" value={industryFields.rera_registration_number || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, rera_registration_number: e.target.value }))} style={inputStyle} />
                <input type="number" placeholder="Total Saleable Area (sq.ft)" value={industryFields.saleable_area_sqft ?? ''} onChange={(e) => setIndustryFields((p) => ({ ...p, saleable_area_sqft: numOrNull(e.target.value) }))} style={inputStyle} />
                <input type="number" placeholder="Inventory Sold %" value={industryFields.area_sold_pct ?? ''} onChange={(e) => setIndustryFields((p) => ({ ...p, area_sold_pct: numOrNull(e.target.value) }))} style={inputStyle} />
                <input type="text" placeholder="Land Title & Escrow Cover Status" value={industryFields.land_title_status || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, land_title_status: e.target.value }))} style={inputStyle} />
              </div>
            )}

            {sector === 'OTHER' && (
              <div className="nv-fnd-two-col">
                <input type="text" placeholder="Primary Operating KPI Name & Value" value={industryFields.primary_unit_kpi_value || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, primary_unit_kpi_value: e.target.value }))} style={inputStyle} />
                <input type="text" placeholder="Key Regulatory / Competitive Moat" value={industryFields.key_operating_moat || ''} onChange={(e) => setIndustryFields((p) => ({ ...p, key_operating_moat: e.target.value }))} style={inputStyle} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 5: FUNDING REQUIREMENT */}
      {step === 5 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={cardBox}>
            <h3 style={{ margin: '0 0 12px', fontSize: '16.5px', color: '#0f172a' }}>Funding Goal, Ticket Range &amp; Committed Capital</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', marginBottom: '14px' }}>
              <div>
                <label style={labelStyle}>Total Capital Target (INR) *</label>
                <input type="number" value={capitalTarget ?? ''} onChange={(e) => setCapitalTarget(numOrNull(e.target.value))} placeholder="e.g. 5000000" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Minimum Investor Ticket (INR)</label>
                <input type="number" value={ticketMin ?? ''} onChange={(e) => setTicketMin(numOrNull(e.target.value))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Maximum Investor Ticket (INR)</label>
                <input type="number" value={ticketMax ?? ''} onChange={(e) => setTicketMax(numOrNull(e.target.value))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Expected Holding Period (Months)</label>
                <input type="number" value={holdingPeriodMonths ?? ''} onChange={(e) => setHoldingPeriodMonths(numOrNull(e.target.value))} placeholder="e.g. 36" style={inputStyle} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <FounderMoneyInput label="Capital Already Secured" value={capitalSecured.value} status={capitalSecured.status} confidentiality="AUTHORIZED_INVESTOR" onChangeValue={(v) => setCapitalSecured((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setCapitalSecured((p) => ({ ...p, status: s }))} />
              <FounderMoneyInput label="Founder Personal Capital Invested (₹0 allowed)" value={personalCapitalInvested.value} status={personalCapitalInvested.status} confidentiality="AUTHORIZED_INVESTOR" allowNotApplicable={false} onChangeValue={(v) => setPersonalCapitalInvested((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setPersonalCapitalInvested((p) => ({ ...p, status: s }))} />
              <FounderMoneyInput label="Minimum Viable Funding" value={minViableFunding.value} status={minViableFunding.status} confidentiality="AUTHORIZED_INVESTOR" onChangeValue={(v) => setMinViableFunding((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setMinViableFunding((p) => ({ ...p, status: s }))} />
              <FounderMoneyInput label="Dedicated Contingency Reserve" value={contingencyAllocation.value} status={contingencyAllocation.status} confidentiality="AUTHORIZED_INVESTOR" onChangeValue={(v) => setContingencyAllocation((p) => ({ ...p, value: v, status: v !== null ? 'PROVIDED' : 'NOT_AVAILABLE' }))} onChangeStatus={(s) => setContingencyAllocation((p) => ({ ...p, status: s }))} />
            </div>

            {remainingCap.status === 'COMPUTED' && remainingCap.value !== null && (
              <div style={{ marginBottom: '12px' }}>
                <FounderNoticeBanner tone="info">
                  Remaining Capital Needed: <strong>{formatINR(remainingCap.value)}</strong>
                </FounderNoticeBanner>
              </div>
            )}

            <div className="nv-fnd-two-col">
              <div>
                <label style={labelStyle}>Partial Funding Plan</label>
                <input type="text" value={partialFundingStrategy} onChange={(e) => setPartialFundingStrategy(e.target.value)} placeholder="What executes if only minimum viable funding closes?" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Capital Deployment Window (Months)</label>
                <input type="number" value={deploymentTimelineMonths ?? ''} onChange={(e) => setDeploymentTimelineMonths(numOrNull(e.target.value))} placeholder="e.g. 6" style={inputStyle} />
              </div>
            </div>
          </div>

          {/* Itemized Capital Allocation */}
          <div style={cardBox}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16.5px', color: '#0f172a' }}>Planned Use of Funds</h3>
                <div style={{ fontSize: '12.5px', color: '#475569' }}>Record your contingency buffer only in the Dedicated Contingency Reserve field above so amounts never double-count.</div>
              </div>
              <FounderButton
                variant="primary"
                size="sm"
                type="button"
                onClick={() => setAllocationItems((p) => [...p, { category: 'Equipment', item: '', amount_inr: null, timing_month: 'Month 1-3' }])}
              >
                + Add Line Item
              </FounderButton>
            </div>

            {allocationItems.length > 0 && (
              <div className="nv-fnd-table-scroll" style={{ marginBottom: '10px' }}>
                <table className="nv-fnd-table">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Item / Purpose</th>
                      <th>Amount (INR)</th>
                      <th>Timing</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allocationItems.map((row, idx) => (
                      <tr key={idx}>
                        <td><input type="text" placeholder="Category" value={row.category} onChange={(e) => { const n = [...allocationItems]; n[idx] = { ...n[idx], category: e.target.value }; setAllocationItems(n); }} style={inputStyle} /></td>
                        <td><input type="text" placeholder="Specific line item" value={row.item} onChange={(e) => { const n = [...allocationItems]; n[idx] = { ...n[idx], item: e.target.value }; setAllocationItems(n); }} style={inputStyle} /></td>
                        <td><input type="number" placeholder="Amount INR" value={row.amount_inr ?? ''} onChange={(e) => { const n = [...allocationItems]; n[idx] = { ...n[idx], amount_inr: numOrNull(e.target.value) }; setAllocationItems(n); }} style={inputStyle} /></td>
                        <td><input type="text" placeholder="Month" value={row.timing_month || ''} onChange={(e) => { const n = [...allocationItems]; n[idx] = { ...n[idx], timing_month: e.target.value }; setAllocationItems(n); }} style={inputStyle} /></td>
                        <td><FounderButton variant="danger" size="sm" type="button" onClick={() => setAllocationItems((p) => p.filter((_, i) => i !== idx))}>✕</FounderButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {allocationValidation && (
              <FounderNoticeBanner tone={allocationValidation.valid ? 'success' : 'danger'}>
                {allocationValidation.valid
                  ? 'Allocation items and contingency reserve reconcile cleanly with your total capital target.'
                  : allocationValidation.error}
              </FounderNoticeBanner>
            )}

            {/* Milestones & Visual Image URL */}
            <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>Capital Deployment Milestones</strong>
                <FounderButton
                  variant="subtle"
                  size="sm"
                  type="button"
                  onClick={() => setDeploymentMilestones((p) => [...p, { milestone: '', month_target: '', amount_inr: null, unlock_condition: '' }])}
                >
                  + Add Milestone
                </FounderButton>
              </div>
              {deploymentMilestones.length > 0 && (
                <div className="nv-fnd-table-scroll">
                  <table className="nv-fnd-table">
                    <thead>
                      <tr>
                        <th>Milestone</th>
                        <th>Target Month</th>
                        <th>Tranche (INR)</th>
                        <th>Verification Gate</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deploymentMilestones.map((m, idx) => (
                        <tr key={idx}>
                          <td><input type="text" placeholder="Milestone" value={m.milestone} onChange={(e) => { const n = [...deploymentMilestones]; n[idx] = { ...n[idx], milestone: e.target.value }; setDeploymentMilestones(n); }} style={inputStyle} /></td>
                          <td><input type="text" placeholder="Month" value={m.month_target} onChange={(e) => { const n = [...deploymentMilestones]; n[idx] = { ...n[idx], month_target: e.target.value }; setDeploymentMilestones(n); }} style={inputStyle} /></td>
                          <td><input type="number" placeholder="Tranche INR" value={m.amount_inr ?? ''} onChange={(e) => { const n = [...deploymentMilestones]; n[idx] = { ...n[idx], amount_inr: numOrNull(e.target.value) }; setDeploymentMilestones(n); }} style={inputStyle} /></td>
                          <td><input type="text" placeholder="Verification gate" value={m.unlock_condition} onChange={(e) => { const n = [...deploymentMilestones]; n[idx] = { ...n[idx], unlock_condition: e.target.value }; setDeploymentMilestones(n); }} style={inputStyle} /></td>
                          <td><FounderButton variant="danger" size="sm" type="button" onClick={() => setDeploymentMilestones((p) => p.filter((_, i) => i !== idx))}>✕</FounderButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div style={{ marginTop: '14px' }}>
              <label style={labelStyle}>Venture Cover Image URL (Optional)</label>
              <input type="url" value={heroImageUrl} onChange={(e) => setHeroImageUrl(e.target.value)} placeholder="https://..." style={inputStyle} />
            </div>
          </div>
        </div>
      )}

      {/* STEP 6: RISKS & SUPPORTING DOCUMENTS */}
      {step === 6 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={cardBox}>
            <h3 style={{ margin: '0 0 12px', fontSize: '16.5px', color: '#0f172a' }}>Governance, Controls &amp; Continuity Planning</h3>
            {continuityRiskEval.needsRiskRegisterEntry && (
              <div style={{ marginBottom: '14px' }}>
                <FounderNoticeBanner tone="warning" title="Continuity Risk Reminder">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <span>
                      You indicated &ldquo;No backup yet&rdquo; during onboarding. Add a mitigation entry in the Risk Register below.
                    </span>
                    <FounderButton
                      variant="secondary"
                      size="sm"
                      type="button"
                      onClick={() =>
                        setRiskRows((p) => [
                          ...p,
                          {
                            category: 'Key-Person Continuity',
                            description: 'Single-founder dependency over a 3-6 month absence window',
                            mitigation: '',
                            severity: 'HIGH',
                          },
                        ])
                      }
                    >
                      + Add Mitigation Row
                    </FounderButton>
                  </div>
                </FounderNoticeBanner>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={labelStyle}>Key-Person Dependency Level</label>
                <select value={keyPersonDependency} onChange={(e) => setKeyPersonDependency(e.target.value)} style={inputStyle}>
                  <option value="">Select level...</option>
                  <option value="LOW">Low (Delegated leadership team)</option>
                  <option value="MEDIUM">Medium (Shared department heads)</option>
                  <option value="HIGH">High (Founder-led execution)</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>Financial Controls / Signing Owner</label>
                <input type="text" value={financialControlsOwner} onChange={(e) => setFinancialControlsOwner(e.target.value)} placeholder="e.g. CA firm + Promoter joint approval" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Statutory Audit Status</label>
                <input type="text" value={auditStatus} onChange={(e) => setAuditStatus(e.target.value)} placeholder="e.g. Audited through FY24-25" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Statutory Compliance Summary (GST / PF / Licenses)</label>
                <input type="text" value={statutoryComplianceStatus} onChange={(e) => setStatutoryComplianceStatus(e.target.value)} placeholder="All active and current" style={inputStyle} />
              </div>
            </div>

            {/* Succession & Continuity Protocol */}
            <div style={{ padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '14px' }}>
              <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f172a', marginBottom: '8px' }}>
                Succession &amp; Continuity Protocol (Onboarding Backup: {reusedDiscovery.continuity_backup_plan || 'Pending'})
              </div>
              <div className="nv-fnd-three-col">
                <div>
                  <label style={labelStyle}>Named Interim Operator / Delegate</label>
                  <input type="text" value={interimOperator} onChange={(e) => setInterimOperator(e.target.value)} placeholder="e.g. COO / Co-Director / Plant Head" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Transition Horizon (Months)</label>
                  <input type="number" min={1} value={transitionHorizonMonths ?? ''} onChange={(e) => setTransitionHorizonMonths(numOrNull(e.target.value))} placeholder="e.g. 6" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Delegated Authority / Signing Protocol</label>
                  <input type="text" value={continuityProtocol} onChange={(e) => setContinuityProtocol(e.target.value)} placeholder="Dual-signatory bank mandate + SOP manual" style={inputStyle} />
                </div>
              </div>
            </div>

            {/* Structured Regulatory Approvals & Industry Permits */}
            <div style={{ marginBottom: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '13px', color: '#0f172a' }}>Regulatory Permits, Licenses &amp; Approvals</strong>
                <FounderButton
                  variant="subtle"
                  size="sm"
                  type="button"
                  onClick={() => setRegulatoryApprovals((p) => [...p, { permit_name: '', authority: '', status: 'PENDING', expected_date: '' }])}
                >
                  + Add Permit / Approval
                </FounderButton>
              </div>
              {regulatoryApprovals.length > 0 && (
                <div className="nv-fnd-table-scroll">
                  <table className="nv-fnd-table">
                    <thead>
                      <tr>
                        <th>Permit / License</th>
                        <th>Issuing Authority</th>
                        <th>Status</th>
                        <th>Expected Date</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {regulatoryApprovals.map((pm, idx) => (
                        <tr key={idx}>
                          <td><input type="text" value={pm.permit_name} placeholder="Permit (e.g. RERA / NABH / FSSAI)" onChange={(e) => { const n = [...regulatoryApprovals]; n[idx] = { ...n[idx], permit_name: e.target.value }; setRegulatoryApprovals(n); }} style={inputStyle} /></td>
                          <td><input type="text" value={pm.authority} placeholder="Issuing Authority" onChange={(e) => { const n = [...regulatoryApprovals]; n[idx] = { ...n[idx], authority: e.target.value }; setRegulatoryApprovals(n); }} style={inputStyle} /></td>
                          <td>
                            <select value={pm.status} onChange={(e) => { const n = [...regulatoryApprovals]; n[idx] = { ...n[idx], status: e.target.value as RegulatoryApprovalRow['status'] }; setRegulatoryApprovals(n); }} style={inputStyle}>
                              <option value="ACTIVE">Active</option>
                              <option value="APPLIED">Applied</option>
                              <option value="PENDING">Pending</option>
                              <option value="NOT_APPLICABLE">Not Applicable</option>
                            </select>
                          </td>
                          <td><input type="date" value={pm.expected_date || ''} onChange={(e) => { const n = [...regulatoryApprovals]; n[idx] = { ...n[idx], expected_date: e.target.value }; setRegulatoryApprovals(n); }} style={inputStyle} /></td>
                          <td><FounderButton variant="danger" size="sm" type="button" onClick={() => setRegulatoryApprovals((p) => p.filter((_, i) => i !== idx))}>✕</FounderButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Tri-State Legal Disputes Declaration (never defaults unanswered to false) */}
            <div style={{ marginBottom: '14px', padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
                  Pending Legal Disputes, Tax Notices, or Material Litigation
                </span>
                <FounderStatusBadge tone="amber">Details Hidden Until Approval</FounderStatusBadge>
              </div>
              <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', marginBottom: pendingLitigationFlag === true ? '10px' : 0 }}>
                <label style={{ fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', color: '#334155' }}>
                  <input type="radio" name="pendingLitigationChoice" checked={pendingLitigationFlag === null} onChange={() => setPendingLitigationFlag(null)} />
                  Not yet answered
                </label>
                <label style={{ fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', color: '#166534', fontWeight: 600 }}>
                  <input type="radio" name="pendingLitigationChoice" checked={pendingLitigationFlag === false} onChange={() => setPendingLitigationFlag(false)} />
                  Confirmed: No pending disputes or notices
                </label>
                <label style={{ fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', color: '#991b1b', fontWeight: 600 }}>
                  <input type="radio" name="pendingLitigationChoice" checked={pendingLitigationFlag === true} onChange={() => setPendingLitigationFlag(true)} />
                  Yes — disclose dispute or notice
                </label>
              </div>
              {pendingLitigationFlag === true && (
                <input
                  type="text"
                  value={pendingLitigationNote}
                  onChange={(e) => setPendingLitigationNote(e.target.value)}
                  placeholder="Provide case nature and estimated financial impact (shared only after mutual consent and approval)"
                  style={inputStyle}
                />
              )}
            </div>

            <div className="nv-fnd-three-col" style={{ marginBottom: '16px' }}>
              <div>
                <label style={labelStyle}>Investor Governance / Veto Rights</label>
                <input type="text" value={decisionVetoBoundaries} onChange={(e) => setDecisionVetoBoundaries(e.target.value)} placeholder="e.g. Quarterly MIS + capex > ₹10L requires partner consent" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Investor Information &amp; Audit Access</label>
                <input type="text" value={auditRightsDetail} onChange={(e) => setAuditRightsDetail(e.target.value)} placeholder="e.g. Quarterly bank reconciliation & annual statutory audit review" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Dispute Resolution &amp; Jurisdiction</label>
                <select value={disputeResolutionMechanism} onChange={(e) => setDisputeResolutionMechanism(e.target.value)} style={inputStyle}>
                  <option value="">Select dispute mechanism...</option>
                  <option value="Mediation followed by Sole Arbitrator (Arbitration Act)">Mediation followed by Arbitration</option>
                  <option value="Institutional Arbitration (MCIA / DIAC)">Institutional Arbitration (MCIA / DIAC)</option>
                  <option value="Commercial Courts — Registered Office Jurisdiction">Commercial Courts (Registered City Jurisdiction)</option>
                </select>
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>Risk Register, Estimated Impact &amp; Mitigations</strong>
                <FounderButton variant="subtle" size="sm" type="button" onClick={() => setRiskRows((p) => [...p, { category: 'Operational', description: '', mitigation: '', severity: 'MEDIUM', likelihood: 'MEDIUM', financial_impact_inr: null, assessment_basis: '' }])}>+ Add Risk Item</FounderButton>
              </div>
              {riskRows.map((rk, i) => (
                <div key={i} style={{ padding: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', marginBottom: '10px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', marginBottom: '8px' }}>
                    <input type="text" value={rk.category} placeholder="Category" onChange={(e) => { const n = [...riskRows]; n[i] = { ...n[i], category: e.target.value }; setRiskRows(n); }} style={inputStyle} />
                    <input type="text" value={rk.description} placeholder="Risk description" onChange={(e) => { const n = [...riskRows]; n[i] = { ...n[i], description: e.target.value }; setRiskRows(n); }} style={inputStyle} />
                    <input type="text" value={rk.mitigation} placeholder="Mitigation plan" onChange={(e) => { const n = [...riskRows]; n[i] = { ...n[i], mitigation: e.target.value }; setRiskRows(n); }} style={inputStyle} />
                    <select value={rk.severity} aria-label="Severity" onChange={(e) => { const n = [...riskRows]; n[i] = { ...n[i], severity: e.target.value as RiskItemRow['severity'] }; setRiskRows(n); }} style={inputStyle}>
                      <option value="LOW">Severity: Low</option>
                      <option value="MEDIUM">Severity: Medium</option>
                      <option value="HIGH">Severity: High</option>
                    </select>
                    <select value={rk.likelihood || 'MEDIUM'} aria-label="Likelihood" onChange={(e) => { const n = [...riskRows]; n[i] = { ...n[i], likelihood: e.target.value as RiskItemRow['likelihood'] }; setRiskRows(n); }} style={inputStyle}>
                      <option value="LOW">Likelihood: Low</option>
                      <option value="MEDIUM">Likelihood: Medium</option>
                      <option value="HIGH">Likelihood: High</option>
                    </select>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.6fr auto', gap: '8px', alignItems: 'center' }}>
                    <input type="number" value={rk.financial_impact_inr ?? ''} placeholder="Est. Financial Impact (INR)" onChange={(e) => { const n = [...riskRows]; n[i] = { ...n[i], financial_impact_inr: numOrNull(e.target.value) }; setRiskRows(n); }} style={inputStyle} />
                    <input type="text" value={rk.assessment_basis || ''} placeholder="Assessment basis / historical frequency" onChange={(e) => { const n = [...riskRows]; n[i] = { ...n[i], assessment_basis: e.target.value }; setRiskRows(n); }} style={inputStyle} />
                    <FounderButton variant="danger" size="sm" type="button" onClick={() => setRiskRows((p) => p.filter((_, idx) => idx !== i))}>Remove</FounderButton>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Evidence Claims */}
          <div style={cardBox}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16.5px', color: '#0f172a' }}>Supporting Documents &amp; Evidence Claims</h3>
                <div style={{ fontSize: '12.5px', color: '#475569' }}>
                  Claims are tagged as Submitted or Pending Proof. Independent platform verification occurs separately during Reviewer diligence.
                </div>
              </div>
              <FounderButton
                variant="primary"
                size="sm"
                type="button"
                onClick={() => setShowAddEvidence(!showAddEvidence)}
              >
                + Add Evidence Claim
              </FounderButton>
            </div>

            {showAddEvidence && (
              <div style={{ padding: '14px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px', marginBottom: '14px' }}>
                <div className="nv-fnd-three-col" style={{ marginBottom: '8px' }}>
                  <input type="text" placeholder="Evidence claim title (e.g. FY24 Audited P&L)" value={newEvidenceLabel} onChange={(e) => setNewEvidenceLabel(e.target.value)} style={inputStyle} />
                  <input type="text" placeholder="Reporting period (e.g. FY24-25)" value={newEvidencePeriod} onChange={(e) => setNewEvidencePeriod(e.target.value)} style={inputStyle} />
                  <select value={newEvidenceStatus} onChange={(e) => setNewEvidenceStatus(e.target.value as 'SUPPORTED' | 'UNRESOLVED_CHECK')} style={inputStyle}>
                    <option value="SUPPORTED">Submitted (Proof Ready)</option>
                    <option value="UNRESOLVED_CHECK">Pending Proof</option>
                  </select>
                </div>
                <div className="nv-fnd-three-col" style={{ marginBottom: '10px' }}>
                  <select value={newEvidenceClass} onChange={(e) => setNewEvidenceClass(e.target.value as 'HISTORICAL' | 'ESTIMATE' | 'PROJECTION')} style={inputStyle}>
                    <option value="HISTORICAL">Historical Record</option>
                    <option value="ESTIMATE">Management Estimate</option>
                    <option value="PROJECTION">Forward Projection</option>
                  </select>
                  <select value={newEvidenceConf} onChange={(e) => setNewEvidenceConf(e.target.value as any)} style={inputStyle}>
                    <option value="AUTHORIZED_INVESTOR">Visible to Matched Investors</option>
                    <option value="POST_CONSENT">Disclosed After Approval</option>
                    <option value="RESTRICTED_REVIEWER">Reviewer Confidential</option>
                    <option value="PUBLIC_SUMMARY">Public Discovery Summary</option>
                  </select>
                  <input type="text" placeholder="Source reference or documentary note" value={newEvidenceNote} onChange={(e) => setNewEvidenceNote(e.target.value)} style={inputStyle} />
                </div>
                <FounderButton
                  variant="accent"
                  size="sm"
                  type="button"
                  onClick={() => {
                    if (!newEvidenceLabel.trim()) return;
                    setEvidenceItems((p) => [
                      ...p,
                      {
                        label: newEvidenceLabel.trim(),
                        status: newEvidenceStatus,
                        note: newEvidenceNote.trim(),
                        source: newEvidenceNote.trim() || 'Founder disclosure',
                        reporting_period: newEvidencePeriod.trim(),
                        data_classification: newEvidenceClass,
                        confidentiality_level: newEvidenceConf,
                      },
                    ]);
                    setNewEvidenceLabel('');
                    setNewEvidenceNote('');
                    setNewEvidencePeriod('');
                    setShowAddEvidence(false);
                  }}
                >
                  Save Claim to Submission List
                </FounderButton>
              </div>
            )}

            {evidenceItems.length === 0 ? (
              <div style={{ padding: '14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '13px', color: '#475569' }}>
                No supporting documents or claims added yet. Add audited accounts, GST filings, or contracts ready for review.
              </div>
            ) : (
              evidenceItems.map((item, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', marginBottom: '8px', gap: '10px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '13.5px', color: '#0f172a' }}>{item.label}</div>
                    <div style={{ fontSize: '12px', color: '#475569' }}>
                      {item.note || 'No source note'} · {item.data_classification || 'HISTORICAL'} · {CONFIDENTIALITY_FRIENDLY_LABELS[item.confidentiality_level || 'AUTHORIZED_INVESTOR'] || 'Visible to Investors'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <FounderStatusBadge tone={item.status === 'UNRESOLVED_CHECK' ? 'amber' : 'blue'}>
                      {item.status === 'UNRESOLVED_CHECK' ? 'Pending Proof' : 'Submitted Claim'}
                    </FounderStatusBadge>
                    <FounderButton variant="danger" size="sm" type="button" onClick={() => setEvidenceItems((p) => p.filter((_, idx) => idx !== i))}>
                      Remove
                    </FounderButton>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* STEP 7: REVIEW YOUR VENTURE */}
      {step === 7 && (
        <div style={cardBox}>
          <div className="nv-fnd-readiness-grid" style={{ marginBottom: '18px' }}>
            <div style={{ padding: '11px 13px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>1. Profile Completeness</div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a', marginTop: '3px' }}>
                {readiness.applicable_profile_completeness.completed_applicable}/{readiness.applicable_profile_completeness.total_applicable} blocks
              </div>
              <div style={{ fontSize: '11.5px', color: '#475569' }}>{readiness.applicable_profile_completeness.status_label}</div>
            </div>
            <div style={{ padding: '11px 13px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>2. Financial Checks</div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a', marginTop: '3px' }}>{readiness.financial_consistency.status}</div>
              <div style={{ fontSize: '11.5px', color: '#475569' }}>{readiness.financial_consistency.checks_passed}/{readiness.financial_consistency.total_checks} checks passed</div>
            </div>
            <div style={{ padding: '11px 13px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>3. Supporting Docs</div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a', marginTop: '3px' }}>{readiness.evidence_readiness.submitted_count} submitted</div>
              <div style={{ fontSize: '11.5px', color: '#475569' }}>{readiness.evidence_readiness.pending_count} pending proof</div>
            </div>
            <div style={{ padding: '11px 13px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>4. Reviewer Status</div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a', marginTop: '3px' }}>{readiness.independent_reviewer_verification.status_label}</div>
              <div style={{ fontSize: '11.5px', color: '#475569' }}>Assigned by Nivesha</div>
            </div>
            <div style={{ padding: '11px 13px', background: readiness.submission_readiness.ready_for_review ? '#f0fdf4' : '#fffbeb', border: `1px solid ${readiness.submission_readiness.ready_for_review ? '#bbf7d0' : '#fde68a'}`, borderRadius: '8px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>5. Review Readiness</div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: readiness.submission_readiness.ready_for_review ? '#15803d' : '#b45309', marginTop: '3px' }}>
                {readiness.submission_readiness.ready_for_review ? 'Ready' : `${readiness.submission_readiness.blockers.length} item(s) to finish`}
              </div>
              <div style={{ fontSize: '11.5px', color: '#475569' }}>{readiness.submission_readiness.blockers[0] || 'Ready to save & submit'}</div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {(['SECTIONS', 'METRICS', 'LIVE_CARD'] as const).map((t) => (
                <FounderButton
                  key={t}
                  variant={step7ActiveTab === t ? 'primary' : 'secondary'}
                  size="sm"
                  type="button"
                  onClick={() => setStep7ActiveTab(t)}
                >
                  {t === 'SECTIONS' ? '10 Dossier Sections' : t === 'METRICS' ? '14 Financial Calculations' : 'Investor Card Preview'}
                </FounderButton>
              ))}
            </div>
            <FounderButton variant="subtle" size="sm" type="button" onClick={() => setPreviewModalOpen(true)}>
              Open Live Dossier Preview
            </FounderButton>
          </div>

          {step7ActiveTab === 'LIVE_CARD' && (
            <div style={{ maxWidth: '440px', margin: '0 auto' }}>
              <VentureCard venture={previewCard} onSelect={() => setPreviewModalOpen(true)} onRequestConnection={() => setPreviewModalOpen(true)} />
            </div>
          )}

          {step7ActiveTab === 'METRICS' && (
            <div>
              <div style={{ marginBottom: '12px' }}>
                <FounderNoticeBanner tone="info">
                  Preview calculated client-side using your current entries (authoritative numbers are computed by the backend when saved). Metrics without required data display as missing inputs rather than guessed values.
                </FounderNoticeBanner>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '10px' }}>
                {Object.entries(calculatedBundle.metrics).map(([key, item]) => (
                  <div key={key} style={{ padding: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                    <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#334155' }}>
                      {METRIC_FRIENDLY_NAMES[key] || key.replace(/_/g, ' ')}
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: item.status === 'COMPUTED' ? '#0f172a' : '#64748b', margin: '4px 0' }}>
                      {item.status === 'COMPUTED' && item.value !== null
                        ? item.unit === 'INR'
                          ? formatINR(Number(item.value))
                          : item.unit === 'PERCENT'
                            ? `${item.value}%`
                            : item.unit === 'YEARS'
                              ? `${item.value} yrs`
                              : `${item.value}x`
                        : item.status === 'INSUFFICIENT_INPUTS'
                          ? 'Needs inputs'
                          : item.status === 'NOT_APPLICABLE'
                            ? 'Not applicable'
                            : 'Check inputs'}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>
                      {CONFIDENTIALITY_FRIENDLY_LABELS[item.confidentiality] || item.confidentiality} · {item.measurement_period}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step7ActiveTab === 'SECTIONS' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <FounderNoticeBanner tone="info">
                All 10 dossier sections stay synchronized with your inputs above. Confidential fields remain automatically masked before investor approval while your optional Founder notes below stay preserved separately.
              </FounderNoticeBanner>
              {STANDARD_SECTION_META.map((sec) => {
                const maskedList = dossierSync.masked_fields_by_section[sec.key] || [];
                return (
                  <div key={sec.key} style={{ padding: '14px 16px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                        {sec.num}. {sec.title}
                      </div>
                      {maskedList.length > 0 && (
                        <FounderStatusBadge tone="amber">
                          Protected Before Approval ({maskedList.length})
                        </FounderStatusBadge>
                      )}
                    </div>
                    <div style={{ fontSize: '13px', color: '#334155', lineHeight: 1.55, marginBottom: '8px' }}>
                      {dossierSync.structured_summaries[sec.key]}
                    </div>
                    <input
                      type="text"
                      value={founderNarratives[sec.key] || ''}
                      placeholder="Optional Founder Additional Narrative (saved separately from numeric figures)..."
                      onChange={(e) => setFounderNarratives((p) => ({ ...p, [sec.key]: e.target.value }))}
                      style={{ ...inputStyle, fontSize: '12.5px', background: '#ffffff' }}
                    />
                  </div>
                );
              })}
            </div>
          )}

          <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <FounderButton variant="secondary" type="button" onClick={() => setPreviewModalOpen(true)}>
              Preview Investor Dossier
            </FounderButton>
            <FounderButton
              variant="primary"
              type="button"
              onClick={handleSaveAndSubmit}
              disabled={saving}
              style={{ minHeight: '40px', padding: '0 24px', fontSize: '14px' }}
            >
              {saving ? 'Saving...' : dbDisconnected ? 'Save Dossier to Session Draft' : 'Save & Open Venture Dashboard'}
            </FounderButton>
          </div>
        </div>
      )}

      {/* Full-Screen Preview Modal */}
      {previewModalOpen && (
        <div style={{ position: 'relative', zIndex: 1100 }}>
          <div
            style={{
              position: 'fixed',
              top: '12px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 1200,
              backgroundColor: '#0f172a',
              color: '#ffffff',
              padding: '8px 20px',
              borderRadius: '24px',
              boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
              fontSize: '13px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <span>Live Investor Preview Mode</span>
            <span style={{ color: '#64748b' }}>|</span>
            <span style={{ fontSize: '12px', color: '#cbd5e1' }}>
              Reflects your real inputs — status remains {verificationStatus}.
            </span>
            <button
              type="button"
              onClick={() => setPreviewModalOpen(false)}
              style={{ marginLeft: '8px', padding: '3px 10px', backgroundColor: '#2563eb', color: '#ffffff', border: 'none', borderRadius: '12px', fontSize: '11.5px', cursor: 'pointer' }}
            >
              Close Preview
            </button>
          </div>

          <VentureDetailModal
            venture={previewVenture}
            isOpen={previewModalOpen}
            onClose={() => setPreviewModalOpen(false)}
            onRequestConnection={() => {
              setPreviewModalOpen(false);
              setStatusBanner('Preview Mode: Authenticated investors use this button to request an introduction.');
            }}
          />
        </div>
      )}
    </div>
  );
};

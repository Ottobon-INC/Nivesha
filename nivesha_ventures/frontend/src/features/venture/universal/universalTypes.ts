import type {
  CalculatedMetricItem,
  ConnectionStatus,
  ContinuityPlan,
  InvestorBenefitItem,
  InvestorMandate,
  InvestorQAItem,
  MarketComparableItem,
  MatchCase,
  RegulatoryApprovalItem,
  RiskRegisterItem,
  SectorReadinessItem,
  VentureDetail,
} from '../../../shared/types';
import type {
  NormalizedFounderClaim,
  ProvenanceBadgeSpec,
  ResolvedMoneyDisplay,
  TrustBadgeSpec,
} from '../../../shared/ventureDisplayHelpers';

export type UniversalChapterKey = 'OVERVIEW' | 'MY_MONEY' | 'RETURNS' | 'TRUST' | 'CONNECT';

export type SectionStatus =
  | 'available'
  | 'partial'
  | 'missing'
  | 'restricted'
  | 'not_applicable';

export interface UniversalSectionEnvelope<T> {
  id: string;
  number: number;
  chapter: UniversalChapterKey;
  title: string;
  status: SectionStatus;
  provenance: ProvenanceBadgeSpec;
  statusReason?: string;
  data: T;
}

export type ArrangementKind =
  | 'DEBT'
  | 'EQUITY'
  | 'REVENUE_SHARE'
  | 'PARTIAL_BUYOUT'
  | 'HYBRID'
  | 'UNITS'
  | 'LEGACY_V1'
  | 'UNKNOWN';

export type MyMoneyMode = 'UNITS' | 'INR_AMOUNT' | 'DISABLED';

export interface MyMoneyScheduleItem {
  periodLabel: string;
  interestINR?: number;
  principalINR?: number;
  totalINR: number;
}

export interface HybridTrancheSummary {
  name: string;
  instrumentType: string;
  weightPct: number | null;
  allocatedINR: number | null;
  paymentPriority: number | null;
  summary: string;
}

export interface MyMoneySimulationOutput {
  arrangementKind: ArrangementKind;
  mode: MyMoneyMode;
  calculationEnabled: boolean;
  disabledReason?: string | null;
  disclaimer: string;
  provenance: ProvenanceBadgeSpec;
  bounds: {
    minINR: number | null;
    maxINR: number | null;
    capitalTargetINR: number | null;
    unitPriceINR: number | null;
    totalUnits: number | null;
    availableUnits?: number | null;
    selectedINR: number | null;
    selectedUnits: number | null;
  };
  summaryLines: Array<{
    label: string;
    value: string;
    provenance: ProvenanceBadgeSpec;
  }>;
  schedule?: MyMoneyScheduleItem[];
  tranches?: HybridTrancheSummary[];
  ipRightsText?: string | null;
  mismatchFlag?: string | null;
  investorBenefits: InvestorBenefitItem[];
  legacySnapshot?: LegacySnapshotBlock | null;
}

export interface GalleryMediaItem {
  url: string;
  caption?: string | null;
  imageryType: string;
}

export interface VentureOverviewData {
  companyName: string;
  tagLine: string;
  businessContext: string;
  sector: string;
  location: string;
  stage: string;
  verificationBadge: TrustBadgeSpec;
  whyReasons: string[];
  gallery: GalleryMediaItem[];
  isCanonicalV2: boolean;
}

export interface InvestorCompatibilityData {
  evaluated: boolean;
  outcome: string;
  outcomeLabel: string;
  reasons: string[];
  mandatoryMismatches: string[];
  tradeOffs: string[];
  missingInformation: string[];
  ruleResults: Array<{
    rule: string;
    dimension: string;
    result: string;
    reason: string;
    is_mandatory?: boolean;
  }>;
}

export interface FinancialPeriodSummary {
  period: string;
  periodType: string;
  dataClassification: string;
  revenue: ResolvedMoneyDisplay;
  ebitda: ResolvedMoneyDisplay;
  netProfit: ResolvedMoneyDisplay;
  operatingCashFlow: ResolvedMoneyDisplay;
}

export interface LegacyPerformanceSnapshot {
  label: string;
  items: Array<{ label: string; value: string }>;
}

export type LegacySnapshotBlock = LegacyPerformanceSnapshot;

export interface BusinessPerformanceData {
  periods: FinancialPeriodSummary[];
  currentPosition: {
    asOfDate?: string | null;
    cashAndEquivalents: ResolvedMoneyDisplay;
    currentAssets: ResolvedMoneyDisplay;
    currentLiabilities: ResolvedMoneyDisplay;
    totalDebt: ResolvedMoneyDisplay;
    shareholdersEquity: ResolvedMoneyDisplay;
    workingCapitalRequirement: ResolvedMoneyDisplay;
    contingentLiabilitiesNote?: string | null;
    contingentLiabilitiesRedacted: boolean;
    contingentLiabilitiesRestrictedLabel?: string | null;
    debtScheduleRedacted: boolean;
    debtScheduleRestrictedLabel?: string | null;
  };
  calculatedMetrics: Record<string, CalculatedMetricItem>;
  hasRestrictedDisclosures: boolean;
  hasPostConsentDisclosures: boolean;
  hasReviewerRestrictedDisclosures: boolean;
  legacySnapshot: LegacyPerformanceSnapshot | null;
}

export interface MarketAndGrowthData {
  marketDemand: {
    sam: ResolvedMoneyDisplay;
    catchment?: string | null;
    rationale?: string | null;
  };
  competitors: Array<{ name: string; positioning: string }>;
  competitiveAdvantages: string[];
  comparables: Array<MarketComparableItem & { attributionLabel: string }>;
  researchSources?: string | null;
  researchDate?: string | null;
  scenariosRedacted: boolean;
  scenariosNote?: string | null;
  scenarios: {
    base?: { projectedIncrementalRevenue: ResolvedMoneyDisplay; marginPct?: number | null; assumptions?: string | null };
    optimistic?: { projectedIncrementalRevenue: ResolvedMoneyDisplay; marginPct?: number | null; assumptions?: string | null };
    downside?: { projectedIncrementalRevenue: ResolvedMoneyDisplay; marginPct?: number | null; assumptions?: string | null };
  };
  growthDriversSummary?: string | null;
  legacySnapshot?: LegacySnapshotBlock | null;
}

export interface CapitalCompositionData {
  externalCapitalTarget: { value: number | null; display: string; provenance: ProvenanceBadgeSpec };
  promoterContribution: ResolvedMoneyDisplay;
  cashReceived: ResolvedMoneyDisplay;
  signedCommitments: ResolvedMoneyDisplay;
  verbalCommitments: {
    display: ResolvedMoneyDisplay;
    note: string;
  };
  totalSecuredDeclared: {
    value: number | null;
    display: string;
    provenance: ProvenanceBadgeSpec;
    disclosureState: 'complete' | 'partial' | 'missing' | 'restricted';
    partialDisclosureNote?: string | null;
    mixMismatchNote?: string | null;
  };
  remainingFundingGap: {
    display: string;
    metric?: CalculatedMetricItem;
    provenance: ProvenanceBadgeSpec;
  };
  minimumViableFunding: ResolvedMoneyDisplay;
  capTable: {
    redacted: boolean;
    rows: Array<Record<string, any>>;
  };
  legacySnapshot?: LegacySnapshotBlock | null;
}

export interface UseOfFundsData {
  allocationItems: Array<{
    item: string;
    category: string;
    amountINR: number | null;
    amountDisplay: string;
    timingMonth?: string | null;
  }>;
  estimatedFromLegacy: boolean;
  contingencyAllocation: ResolvedMoneyDisplay;
  partialFundingStrategy: {
    redacted: boolean;
    text?: string | null;
  };
  deploymentMilestones: {
    redacted: boolean;
    items: Array<{
      milestone: string;
      monthTarget: string;
      amountINR: number | null;
      unlockCondition: string;
    }>;
  };
  deploymentTimelineMonths?: number | null;
  legacyProseSummary?: string | null;
  legacyResidualNote?: string | null;
}

export interface FollowYourMoneyData {
  payoutDefinitions: {
    eligiblePoolDefinition?: string | null;
    permittedDeductions?: string | null;
    priorityOrder?: string | null;
  };
  payoutTimeline: {
    firstPayoutExpected?: string | null;
    fullRecoveryExpected?: string | null;
    isExitDependent?: boolean;
  };
  waterfallRecoveryOrder?: string | null;
  additionalCapitalObligations: {
    hasObligations?: boolean | null;
    redacted: boolean;
    amount: ResolvedMoneyDisplay;
    obligationDate?: string | null;
    note?: string | null;
  };
  repaymentConflictNote?: string | null;
}

export type RevenueChannelStatus =
  | 'VERIFIED'
  | 'SIGNED'
  | 'ACTIVE'
  | 'PLANNED'
  | 'IN_DISCUSSION'
  | 'UNVERIFIED'
  | 'UNSIGNED'
  | 'INACTIVE'
  | 'UNKNOWN';

export interface RevenueEcosystemData {
  revenueBreakdown: Array<{ name: string; annualRevenueINR: number | null; sharePct?: number | null; note?: string }>;
  customerConcentration?: Record<string, any>;
  plannedChannels: Array<{
    id: string;
    title: string;
    detail: string;
    statusLabel: string;
    status: RevenueChannelStatus;
    provenance: ProvenanceBadgeSpec;
  }>;
  legacySnapshot?: LegacySnapshotBlock | null;
}

export interface ReturnsAndDownsideData {
  calculatedReturnMetrics: Record<string, CalculatedMetricItem>;
  returnAssumptions?: string | null;
  expectedPaymentSources: string[];
  payoutFrequency?: string | null;
  downsideAssumptions?: string | null;
  downsideRedacted: boolean;
}

export interface FounderAndTeamData {
  founderName: string;
  founderTitle?: string | null;
  /** True while the founder's name is withheld (connection not approved yet). */
  founderIdentityWithheld?: boolean;
  industryExperienceYears?: number | null;
  executionHistory: Array<{
    projectOrBusiness: string;
    role: string;
    period: string;
    outcomeSummary: string;
    similarity: string;
    outcomeBand?: string | null;
    resultMetric?: string | null;
  }>;
  noPriorHistoryReason?: string | null;
  founderOwnershipPct: {
    redacted: boolean;
    value: number | null;
    display: string;
  };
  managementTeam: {
    isSoloOperator?: boolean | null;
    members: Array<{ name: string; role: string; responsibilities: string; fullTime: boolean }>;
  };
  successionPlan?: NonNullable<ContinuityPlan['founder_governance']>['succession_plan'] | null;
  legacySnapshot?: LegacySnapshotBlock | null;
}

export interface BusinessReadinessData {
  sectorKey: string;
  readinessItems: SectorReadinessItem[];
  pendingRegulatoryApprovals: RegulatoryApprovalItem[];
  usesGeneralDiligenceFallback: boolean;
  legacySnapshot?: LegacySnapshotBlock | null;
}

export interface InvestorRightsAndExitData {
  reportingFrequency?: string | null;
  updateCadence?: string | null;
  investorInvolvementPref?: string | null;
  infoAccessRights?: Record<string, any>;
  disputeResolutionMechanism?: string | null;
  proposedExitMechanism?: string | null;
  exitConditions: {
    redacted: boolean;
    text?: string | null;
  };
  legacySnapshot?: LegacySnapshotBlock | null;
}

export interface FounderEvidenceClaimView {
  id: string;
  claimKey: string | null;
  label: string;
  section: string | null;
  reportingPeriod: string | null;
  dataClassification: string | null;
  submissionStatus: string;
  confidentialityLevel: string | null;
  source: string | null;
  evidenceRef: string | null;
  note: string | null;
  redacted: boolean;
  badgeLabel: 'Founder-reported';
}

export interface EntityIdentifierField {
  state: 'available' | 'restricted';
  value: string | null;
  displayText: string;
}

export interface EntityDetailsData {
  legalEntityType: string | null;
  incorporationYear: string | null;
  cinLlpin: EntityIdentifierField | null;
  gstin: EntityIdentifierField | null;
}

export interface TrustEvidenceAndRisksData {
  verificationBadge: TrustBadgeSpec;
  diligenceFindings: Array<{
    key: string;
    label: string;
    badge: TrustBadgeSpec & { text: string };
  }>;
  founderClaims: Array<{
    claim: NormalizedFounderClaim;
    badge: TrustBadgeSpec & { subLabel?: string };
  }>;
  founderEvidenceClaims: FounderEvidenceClaimView[];
  entityDetails: EntityDetailsData | null;
  riskRegister: RiskRegisterItem[];
  legalDisputes: {
    pendingLitigationState: { state: 'available' | 'missing'; label: string };
    detailsRedacted: boolean;
    details?: string | null;
  };
  missingInformation: string[];
  contradictions: string[];
  legacySnapshot?: LegacySnapshotBlock | null;
}

export interface ConnectWithFounderData {
  connectionId?: string | null;
  connectionStatus?: ConnectionStatus | null;
  canRequestConnection: boolean;
  canMessageDirectly: boolean;
  canBookAppointment: boolean;
  clarificationItems: InvestorQAItem[];
}

export interface BuildUniversalVentureOptions {
  matchCase?: MatchCase | null;
  mandate?: InvestorMandate | null;
  selectedAmountINR?: number | null;
  selectedUnits?: number | null;
}

export interface UniversalVentureViewModel {
  ventureId: string;
  venture: VentureDetail;
  chapters: Array<{ key: UniversalChapterKey; label: string; sectionNumbers: number[] }>;
  sections: {
    ventureOverview: UniversalSectionEnvelope<VentureOverviewData>;
    investorCompatibility: UniversalSectionEnvelope<InvestorCompatibilityData>;
    businessPerformance: UniversalSectionEnvelope<BusinessPerformanceData>;
    marketAndGrowth: UniversalSectionEnvelope<MarketAndGrowthData>;
    capitalComposition: UniversalSectionEnvelope<CapitalCompositionData>;
    useOfFunds: UniversalSectionEnvelope<UseOfFundsData>;
    interactiveMyMoney: UniversalSectionEnvelope<MyMoneySimulationOutput>;
    followYourMoney: UniversalSectionEnvelope<FollowYourMoneyData>;
    revenueEcosystem: UniversalSectionEnvelope<RevenueEcosystemData>;
    returnsAndDownside: UniversalSectionEnvelope<ReturnsAndDownsideData>;
    founderAndTeam: UniversalSectionEnvelope<FounderAndTeamData>;
    businessReadiness: UniversalSectionEnvelope<BusinessReadinessData>;
    investorRightsAndExit: UniversalSectionEnvelope<InvestorRightsAndExitData>;
    trustEvidenceAndRisks: UniversalSectionEnvelope<TrustEvidenceAndRisksData>;
    connectWithFounder: UniversalSectionEnvelope<ConnectWithFounderData>;
  };
  allSections: Array<UniversalSectionEnvelope<unknown>>;
}

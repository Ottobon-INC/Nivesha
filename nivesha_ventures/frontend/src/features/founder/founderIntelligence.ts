/**
 * Standalone Founder Intelligence core: canonical taxonomies, visibility rules,
 * evidence separation helpers, pure structural derivations, and validation utilities.
 * Zero DB dependencies; mirrors backend financial_metrics_service.py contracts.
 */

export type ApplicabilityStatus =
  | 'PROVIDED'
  | 'NOT_APPLICABLE'
  | 'NOT_AVAILABLE'
  | 'PENDING_EVIDENCE';

export type ConfidentialityLevel =
  | 'PUBLIC_SUMMARY'
  | 'AUTHORIZED_INVESTOR'
  | 'POST_CONSENT'
  | 'RESTRICTED_REVIEWER';

export type DataClassification = 'HISTORICAL' | 'ESTIMATE' | 'PROJECTION';

export type CanonicalSector =
  | 'HEALTHCARE'
  | 'FILM_PRODUCTION'
  | 'MANUFACTURING'
  | 'RESTAURANTS'
  | 'LOGISTICS'
  | 'REAL_ESTATE'
  | 'OTHER';

export type CanonicalStage =
  | 'PRE_REVENUE_PROJECT'
  | 'EARLY_OPERATIONS'
  | 'ESTABLISHED_OPERATING'
  | 'EXPANSION_PHASE'
  | 'BUYOUT_ACQUISITION'
  | 'OTHER';

export type CanonicalArrangement =
  | 'DEBT'
  | 'EQUITY'
  | 'REVENUE_SHARE'
  | 'PARTIAL_BUYOUT'
  | 'HYBRID'
  | 'NEED_GUIDANCE';

export type ArrangementComponentType =
  | 'SECURED_DEBT'
  | 'UNSECURED_DEBT'
  | 'GROWTH_EQUITY'
  | 'SECONDARY_BUYOUT'
  | 'PRIMARY_CAPITAL'
  | 'REVENUE_SHARE'
  | 'PROJECT_FINANCE'
  | 'CONVERTIBLE_NOTE';

export interface MoneyINRField {
  status: ApplicabilityStatus;
  value: number | string | null;
  na_reason?: string | null;
  confidentiality?: ConfidentialityLevel;
}

export interface FounderEvidenceClaim {
  claim_id: string;
  claim_key: string;
  section: string;
  evidence_ref: string;
  source: string;
  reporting_period: string;
  data_classification: DataClassification;
  confidentiality_level: ConfidentialityLevel;
  submission_status: 'SUBMITTED' | 'PENDING_EVIDENCE';
  label: string;
  note: string;
  status: 'SUPPORTED' | 'UNRESOLVED_CHECK';
}

export interface LegacyEvidenceItem {
  label: string;
  status: string;
  note: string;
  section?: string;
  source?: string;
  reporting_period?: string;
  data_classification?: DataClassification;
  confidentiality_level?: ConfidentialityLevel;
}

export const CONFIDENTIALITY_ORDER: Record<ConfidentialityLevel, number> = {
  PUBLIC_SUMMARY: 0,
  AUTHORIZED_INVESTOR: 1,
  POST_CONSENT: 2,
  RESTRICTED_REVIEWER: 3,
};

export function inheritConfidentiality(
  levels: Array<ConfidentialityLevel | undefined>,
  minimum: ConfidentialityLevel = 'AUTHORIZED_INVESTOR'
): ConfidentialityLevel {
  let best: ConfidentialityLevel = minimum;
  let bestRank = CONFIDENTIALITY_ORDER[best];
  for (const level of levels) {
    if (level && CONFIDENTIALITY_ORDER[level] > bestRank) {
      best = level;
      bestRank = CONFIDENTIALITY_ORDER[level];
    }
  }
  return best;
}

/** DEP-04 shared reader: prefers custom_answers.founder_evidence.claims without self-VERIFIED badges. */
export function extractFounderEvidenceClaims(venture: {
  custom_answers?: Record<string, any> | null;
  due_diligence_findings?: Record<string, any> | null;
} | null): LegacyEvidenceItem[] {
  if (!venture) return [];
  const customClaims = venture.custom_answers?.founder_evidence?.claims;
  if (Array.isArray(customClaims)) {
    return customClaims.map((claim: any) => {
      const rawStatus = String(claim.submission_status || claim.status || '').toUpperCase();
      const unresolved = rawStatus === 'PENDING_EVIDENCE' || rawStatus === 'UNRESOLVED_CHECK';
      return {
        label: String(claim.label || claim.claim_key || 'Evidence Claim'),
        status: unresolved ? 'UNRESOLVED_CHECK' : 'SUPPORTED',
        note: String(claim.note || claim.source || ''),
        section: claim.section || 'evidence_and_next_steps',
        source: claim.source || claim.note || '',
        reporting_period: claim.reporting_period || '',
        data_classification: claim.data_classification || 'HISTORICAL',
        confidentiality_level: claim.confidentiality_level || 'AUTHORIZED_INVESTOR',
      };
    });
  }

  // Legacy migration fallback (read-only) before first DEP-04 save
  const legacyChecklist = venture.due_diligence_findings?.evidence_checklist;
  if (Array.isArray(legacyChecklist)) {
    return legacyChecklist.map((item: any) => ({
      label: String(item.label || 'Evidence Claim'),
      status: String(item.status || '').toUpperCase() === 'UNRESOLVED_CHECK' ? 'UNRESOLVED_CHECK' : 'SUPPORTED',
      note: String(item.note || ''),
      section: 'evidence_and_next_steps',
      source: String(item.note || 'Founder disclosure'),
      reporting_period: '',
      data_classification: 'HISTORICAL',
      confidentiality_level: 'AUTHORIZED_INVESTOR',
    }));
  }

  return [];
}

/** DEP-04 shared writer: builds sanitized custom_answers.founder_evidence.claims without touching DD findings. */
export function buildFounderEvidencePayload(
  existingCustomAnswers: Record<string, any> | null | undefined,
  items: LegacyEvidenceItem[]
): {
  custom_answers: Record<string, any>;
  missing_information: string[];
} {
  const sanitizedClaims: FounderEvidenceClaim[] = items.map((item, idx) => {
    const isUnresolved = String(item.status || '').toUpperCase() === 'UNRESOLVED_CHECK';
    const cleanLabel = String(item.label || '').trim();
    const cleanNote = String(item.note || '').trim();
    return {
      claim_id: `clm-${idx + 1}`,
      claim_key: cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `claim_${idx + 1}`,
      section: item.section || 'evidence_and_next_steps',
      evidence_ref: `FND-REF-${idx + 1}`,
      source: item.source || cleanNote || 'Founder documentary disclosure',
      reporting_period: item.reporting_period || '',
      data_classification: item.data_classification || 'HISTORICAL',
      confidentiality_level: item.confidentiality_level || 'AUTHORIZED_INVESTOR',
      submission_status: isUnresolved ? 'PENDING_EVIDENCE' : 'SUBMITTED',
      label: cleanLabel,
      note: cleanNote,
      status: isUnresolved ? 'UNRESOLVED_CHECK' : 'SUPPORTED',
    };
  });

  return {
    custom_answers: {
      ...(existingCustomAnswers || {}),
      founder_evidence: {
        claims: sanitizedClaims,
      },
    },
    missing_information: items
      .filter((e) => String(e.status || '').toUpperCase() === 'UNRESOLVED_CHECK')
      .map((e) => e.label),
  };
}

/** Conditional UI block visibility helpers. */
export function getVisibleArrangementBlocks(
  primaryArrangement: CanonicalArrangement,
  components: Array<{ type: ArrangementComponentType }> = []
): Set<'debt' | 'equity' | 'revenue_share' | 'partial_buyout' | 'hybrid'> {
  const blocks = new Set<'debt' | 'equity' | 'revenue_share' | 'partial_buyout' | 'hybrid'>();
  if (primaryArrangement === 'DEBT') blocks.add('debt');
  if (primaryArrangement === 'EQUITY') blocks.add('equity');
  if (primaryArrangement === 'REVENUE_SHARE') blocks.add('revenue_share');
  if (primaryArrangement === 'PARTIAL_BUYOUT') blocks.add('partial_buyout');
  if (primaryArrangement === 'HYBRID') blocks.add('hybrid');

  for (const comp of components) {
    if (comp.type === 'SECURED_DEBT' || comp.type === 'UNSECURED_DEBT' || comp.type === 'PROJECT_FINANCE') {
      blocks.add('debt');
    } else if (comp.type === 'GROWTH_EQUITY' || comp.type === 'PRIMARY_CAPITAL' || comp.type === 'CONVERTIBLE_NOTE') {
      blocks.add('equity');
    } else if (comp.type === 'SECONDARY_BUYOUT') {
      blocks.add('partial_buyout');
    } else if (comp.type === 'REVENUE_SHARE') {
      blocks.add('revenue_share');
    }
  }
  if (components.length > 1) {
    blocks.add('hybrid');
  }
  return blocks;
}

export function getActiveIndustryBlock(sector: CanonicalSector): CanonicalSector {
  return sector;
}

/** Rule 5: Never infer zero historical interest from current zero debt (#15 vs #24). */
export function isHistoricalInterestNaAllowed(confirmedNoHistoricalBorrowings: boolean): boolean {
  return confirmedNoHistoricalBorrowings === true;
}

export function isDebtRepaymentNaAllowed(
  currentTotalDebtInr: number | null,
  hasDebtComponent: boolean
): boolean {
  return currentTotalDebtInr === 0 && !hasDebtComponent;
}

/** Section 4 auto-derivations (never guessed from midpoints). */
export function deriveExperienceRangeBucket(exactYears: number | null | undefined): string | null {
  if (exactYears === null || exactYears === undefined || !Number.isFinite(exactYears) || exactYears < 0) {
    return null;
  }
  if (exactYears <= 2) return '0-2 yrs';
  if (exactYears <= 5) return '3-5 yrs';
  if (exactYears <= 10) return '6-10 yrs';
  return '10+ yrs';
}

export function deriveRemainingCapital(
  capitalTarget: number | null,
  capitalSecured: number | null
): { status: 'COMPUTED' | 'INSUFFICIENT_INPUTS' | 'INVALID_INPUTS'; value: number | null } {
  if (capitalTarget === null || capitalSecured === null) {
    return { status: 'INSUFFICIENT_INPUTS', value: null };
  }
  if (capitalTarget < 0 || capitalSecured < 0 || capitalSecured > capitalTarget) {
    return { status: 'INVALID_INPUTS', value: null };
  }
  return { status: 'COMPUTED', value: Number((capitalTarget - capitalSecured).toFixed(2)) };
}

export function deriveUnitContributionMargin(
  arpuInr: number | null,
  variableCostPerUnitInr: number | null,
  returnsAllowancePct = 0
): number | null {
  if (arpuInr === null || variableCostPerUnitInr === null) return null;
  const netRealization = arpuInr * (1 - returnsAllowancePct / 100);
  return Number((netRealization - variableCostPerUnitInr).toFixed(2));
}

export function deriveCapacityUtilizationPct(
  currentVolume: number | null,
  installedCapacity: number | null
): number | null {
  if (currentVolume === null || installedCapacity === null || installedCapacity <= 0 || currentVolume < 0) {
    return null;
  }
  return Number(((currentVolume / installedCapacity) * 100).toFixed(2));
}

export function deriveOwnershipFromCapTable(
  shareholders: Array<{ role: 'FOUNDER' | 'OTHER'; pre_pct: number }>,
  primaryDilutionPct = 0
): { founderPrePct: number | null; founderPostPct: number | null } {
  if (shareholders.length === 0) return { founderPrePct: null, founderPostPct: null };
  const founderPre = shareholders
    .filter((s) => s.role === 'FOUNDER')
    .reduce((acc, row) => acc + Number(row.pre_pct || 0), 0);
  const clampedPre = Number(founderPre.toFixed(2));
  const post = Number((clampedPre * (1 - primaryDilutionPct / 100)).toFixed(2));
  return { founderPrePct: clampedPre, founderPostPct: post };
}

export function validateAllocationNoDoubleCount(
  capitalTarget: number,
  lineItems: Array<{ item: string; category?: string; amount_inr: number }>,
  contingencyInr: number
): { valid: boolean; error?: string; unallocatedDelta: number } {
  const hasContingencyItem = lineItems.some((row) =>
    `${row.item} ${row.category || ''}`.toLowerCase().includes('contingency')
  );
  if (hasContingencyItem) {
    return {
      valid: false,
      error: 'Contingency must only be entered in the dedicated Contingency Allocation (#57) input to avoid double-counting.',
      unallocatedDelta: capitalTarget,
    };
  }
  const lineSum = lineItems.reduce((acc, row) => acc + Number(row.amount_inr || 0), 0);
  const delta = Number((capitalTarget - (lineSum + contingencyInr)).toFixed(2));
  return {
    valid: Math.abs(delta) <= 1,
    error: Math.abs(delta) > 1 ? `Budget mismatch: delta is ₹${delta.toLocaleString('en-IN')}` : undefined,
    unallocatedDelta: delta,
  };
}

export function validateGrowthScenariosClient(scenarios: {
  baseIncrementalRev: number | null;
  optimisticIncrementalRev: number | null;
  downsideIncrementalRev: number | null;
}): { valid: boolean; error?: string } {
  const { baseIncrementalRev, optimisticIncrementalRev, downsideIncrementalRev } = scenarios;
  if (baseIncrementalRev === null || optimisticIncrementalRev === null || downsideIncrementalRev === null) {
    return { valid: false, error: 'All three growth scenarios require incremental revenue values.' };
  }
  if (optimisticIncrementalRev < baseIncrementalRev) {
    return { valid: false, error: 'Optimistic revenue cannot be lower than Base case.' };
  }
  if (downsideIncrementalRev > baseIncrementalRev) {
    return { valid: false, error: 'Downside revenue cannot exceed Base case.' };
  }
  // Negative downside (< 0) and scenario margin trade-offs are explicitly valid.
  return { valid: true };
}

export function validateCustomerConcentrationProof(
  isFragmentedB2C: boolean,
  hasCustomerVolumeProof: boolean,
  topOnePct: number | null,
  topFivePct: number | null
): { valid: boolean; error?: string } {
  if (isFragmentedB2C && !hasCustomerVolumeProof) {
    return {
      valid: false,
      error: 'Fragmented B2C selection requires supporting operating volume or order-count data.',
    };
  }
  if (topOnePct !== null && topFivePct !== null && (topOnePct < 0 || topFivePct > 100 || topOnePct > topFivePct)) {
    return {
      valid: false,
      error: 'Top-1 customer % must be between 0% and Top-5 customer % (<= 100%).',
    };
  }
  return { valid: true };
}

export function evaluateContinuityGovernanceRisk(continuityChoice: string | null): {
  needsRiskRegisterEntry: boolean;
  isMissingEvidence: boolean;
} {
  const normalized = (continuityChoice || '').trim().toLowerCase();
  if (normalized.includes('no backup')) {
    // Absence of a continuity plan is an operational Key-Person risk, NOT missing evidence.
    return { needsRiskRegisterEntry: true, isMissingEvidence: false };
  }
  return { needsRiskRegisterEntry: false, isMissingEvidence: false };
}

export function buildCashFlowRowsWithSeed(
  initialInvestmentInr: number | null,
  valuationDate: string | null,
  inflowRows: Array<{ date: string; amount_inr: number; cash_flow_type: string }>
): Array<{ date: string; amount_inr: number; cash_flow_type: string; derived?: boolean }> {
  const rows: Array<{ date: string; amount_inr: number; cash_flow_type: string; derived?: boolean }> = [];
  if (initialInvestmentInr !== null && initialInvestmentInr > 0 && valuationDate) {
    rows.push({
      date: valuationDate,
      amount_inr: -Math.abs(initialInvestmentInr),
      cash_flow_type: 'OUTFLOW',
      derived: true,
    });
  }
  return [...rows, ...inflowRows];
}

// ---------------------------------------------------------------------------
// Canonical Taxonomies & Normalization Mappings
// ---------------------------------------------------------------------------

export interface CanonicalOptionItem<T extends string = string> {
  value: T;
  label: string;
  hint: string;
}

export const CANONICAL_SECTOR_OPTIONS: CanonicalOptionItem<CanonicalSector>[] = [
  { value: 'HEALTHCARE', label: 'Healthcare & Clinics', hint: 'Hospitals, diagnostics, specialty clinics, medical devices' },
  { value: 'FILM_PRODUCTION', label: 'Film & Entertainment Production', hint: 'Feature films, episodic IP, regional studios, media slates' },
  { value: 'MANUFACTURING', label: 'Manufacturing & Industrial', hint: 'Factories, precision engineering, food processing, packaging' },
  { value: 'RESTAURANTS', label: 'Restaurants & Hospitality', hint: 'QSR chains, fine dining, central kitchens, boutique stays' },
  { value: 'LOGISTICS', label: 'Logistics & Supply Chain', hint: 'Fleet operators, cold chain, 3PL warehousing, fulfillment' },
  { value: 'REAL_ESTATE', label: 'Real Estate & Development', hint: 'Residential, commercial, industrial parks, RERA projects' },
  { value: 'OTHER', label: 'Other Real-Economy Sector', hint: 'Retail, agribusiness, education, specialized services' },
];

export const CANONICAL_STAGE_OPTIONS: CanonicalOptionItem<CanonicalStage>[] = [
  { value: 'PRE_REVENUE_PROJECT', label: 'Pre-Revenue Project / IP', hint: 'Project-backed launch (e.g. film slate, greenfield plant, RERA site)' },
  { value: 'EARLY_OPERATIONS', label: 'Early Operations (< 2 yrs)', hint: 'Initial commercial revenue proving unit economics' },
  { value: 'ESTABLISHED_OPERATING', label: 'Established Operating Business', hint: '2+ years of steady revenue and operating cash flows' },
  { value: 'EXPANSION_PHASE', label: 'Expansion / Multi-Unit Scale', hint: 'Adding lines, outlets, cities, or capacity on proven core' },
  { value: 'BUYOUT_ACQUISITION', label: 'Partial Buyout / Transition', hint: 'Succession, partner exit, or strategic ownership acquisition' },
  { value: 'OTHER', label: 'Other Operating Stage', hint: 'Custom capital transition stage described in Venture Story' },
];

export const CANONICAL_ARRANGEMENT_OPTIONS: CanonicalOptionItem<CanonicalArrangement>[] = [
  { value: 'DEBT', label: 'Secured Debt / Term Loan', hint: 'Fixed return backed by tangible collateral or operational cash flows' },
  { value: 'EQUITY', label: 'Growth Equity', hint: 'Ownership dilution with zero fixed debt repayment pressure' },
  { value: 'REVENUE_SHARE', label: 'Revenue Share / Royalty', hint: 'Payouts scaled directly with collections until cap or horizon' },
  { value: 'PARTIAL_BUYOUT', label: 'Partial Equity Buyout', hint: 'Secondary partner transition paired with expansion capital' },
  { value: 'HYBRID', label: 'Hybrid / Blended Structure', hint: 'Combination of debt, equity, or revenue-share tranches' },
  { value: 'NEED_GUIDANCE', label: 'Need Structuring Guidance', hint: 'Select after reviewing unit economics and cash-flow capacity' },
];

export const ARRANGEMENT_COMPONENT_OPTIONS: CanonicalOptionItem<ArrangementComponentType>[] = [
  { value: 'SECURED_DEBT', label: 'Secured Term Debt', hint: 'Collateral-backed principal + coupon' },
  { value: 'UNSECURED_DEBT', label: 'Unsecured Working Debt', hint: 'Cash-flow & guarantee backed debt' },
  { value: 'GROWTH_EQUITY', label: 'Growth Equity', hint: 'Primary minority or growth equity' },
  { value: 'SECONDARY_BUYOUT', label: 'Secondary Buyout Tranche', hint: 'Purchase of existing shareholder stake' },
  { value: 'PRIMARY_CAPITAL', label: 'Primary Growth Capital', hint: 'Fresh balance-sheet expansion equity' },
  { value: 'REVENUE_SHARE', label: 'Revenue Share / Royalty', hint: 'Collection-linked waterfall payout' },
  { value: 'PROJECT_FINANCE', label: 'Project Finance', hint: 'Ring-fenced project cash-flow structure' },
  { value: 'CONVERTIBLE_NOTE', label: 'Convertible Note', hint: 'Debt converting at qualified round' },
];

const SECTOR_ALIAS_MAP: Record<string, CanonicalSector> = {
  HEALTHCARE: 'HEALTHCARE',
  MEDICAL: 'HEALTHCARE',
  CLINIC: 'HEALTHCARE',
  FILM_PRODUCTION: 'FILM_PRODUCTION',
  FILM_ENTERTAINMENT: 'FILM_PRODUCTION',
  FILM: 'FILM_PRODUCTION',
  MANUFACTURING: 'MANUFACTURING',
  INDUSTRIAL: 'MANUFACTURING',
  RESTAURANTS: 'RESTAURANTS',
  FOOD_BEVERAGE: 'RESTAURANTS',
  HOSPITALITY: 'RESTAURANTS',
  LOGISTICS: 'LOGISTICS',
  SUPPLY_CHAIN: 'LOGISTICS',
  REAL_ESTATE: 'REAL_ESTATE',
  OTHER: 'OTHER',
};

const STAGE_ALIAS_MAP: Record<string, CanonicalStage> = {
  PRE_REVENUE_PROJECT: 'PRE_REVENUE_PROJECT',
  EARLY_OPERATIONS: 'EARLY_OPERATIONS',
  EARLY: 'EARLY_OPERATIONS',
  ESTABLISHED_OPERATING: 'ESTABLISHED_OPERATING',
  PROFITABLE: 'ESTABLISHED_OPERATING',
  OPERATING: 'ESTABLISHED_OPERATING',
  EXPANSION_PHASE: 'EXPANSION_PHASE',
  SCALING: 'EXPANSION_PHASE',
  BUYOUT_ACQUISITION: 'BUYOUT_ACQUISITION',
  OTHER: 'OTHER',
};

const ARRANGEMENT_ALIAS_MAP: Record<string, CanonicalArrangement> = {
  DEBT: 'DEBT',
  LOAN: 'DEBT',
  SECURED_LOAN: 'DEBT',
  SECURED_COLLATERAL_DEBT: 'DEBT',
  EQUITY: 'EQUITY',
  PURE_EQUITY: 'EQUITY',
  GROWTH_EQUITY_WITH_REV_SHARE: 'HYBRID',
  REVENUE_SHARE: 'REVENUE_SHARE',
  PARTIAL_BUYOUT: 'PARTIAL_BUYOUT',
  BUYOUT: 'PARTIAL_BUYOUT',
  HYBRID: 'HYBRID',
  NEED_GUIDANCE: 'NEED_GUIDANCE',
};

/** Normalize freeform/legacy sector keys to CanonicalSector without losing display domain nuance. */
export function normalizeCanonicalSector(raw?: string | null): CanonicalSector {
  const key = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_');
  if (SECTOR_ALIAS_MAP[key]) return SECTOR_ALIAS_MAP[key];
  if (key.includes('FILM') || key.includes('MEDIA')) return 'FILM_PRODUCTION';
  if (key.includes('HEALTH') || key.includes('MED') || key.includes('PHARMA')) return 'HEALTHCARE';
  if (key.includes('MANUF') || key.includes('FACTORY')) return 'MANUFACTURING';
  if (key.includes('RESTAUR') || key.includes('FOOD') || key.includes('HOSPIT')) return 'RESTAURANTS';
  if (key.includes('LOGIST') || key.includes('FLEET') || key.includes('FREIGHT')) return 'LOGISTICS';
  if (key.includes('REAL') || key.includes('ESTATE') || key.includes('RERA')) return 'REAL_ESTATE';
  return 'OTHER';
}

/** Normalize freeform/legacy stage keys to CanonicalStage. */
export function normalizeCanonicalStage(raw?: string | null): CanonicalStage {
  const key = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_');
  if (STAGE_ALIAS_MAP[key]) return STAGE_ALIAS_MAP[key];
  if (key.includes('PRE')) return 'PRE_REVENUE_PROJECT';
  if (key.includes('EARLY')) return 'EARLY_OPERATIONS';
  if (key.includes('ESTABL') || key.includes('PROFIT') || key.includes('MATURE')) return 'ESTABLISHED_OPERATING';
  if (key.includes('EXPAN') || key.includes('SCALE')) return 'EXPANSION_PHASE';
  if (key.includes('BUYOUT') || key.includes('ACQUIS')) return 'BUYOUT_ACQUISITION';
  return 'OTHER';
}

/** Normalize freeform/legacy arrangement labels to CanonicalArrangement. */
export function normalizeCanonicalArrangement(raw?: string | null): CanonicalArrangement {
  const key = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_');
  if (ARRANGEMENT_ALIAS_MAP[key]) return ARRANGEMENT_ALIAS_MAP[key];
  if (key.includes('GUIDANCE')) return 'NEED_GUIDANCE';
  if (key.includes('HYBRID') || key.includes('BLENDED') || key.includes('FALLBACK')) return 'HYBRID';
  if (key.includes('BUYOUT') || key.includes('SECONDARY')) return 'PARTIAL_BUYOUT';
  if (key.includes('REVENUE') || key.includes('ROYALTY')) return 'REVENUE_SHARE';
  if (key.includes('EQUITY') || key.includes('DIVIDEND')) return 'EQUITY';
  if (key.includes('DEBT') || key.includes('LOAN')) return 'DEBT';
  return 'NEED_GUIDANCE';
}

// ---------------------------------------------------------------------------
// Canonical 12-Question Founder Onboarding Catalogue & Client Analyzer
// ---------------------------------------------------------------------------

export interface CanonicalOnboardingQuestionShape {
  id: string;
  section: string;
  stage: string;
  category: string;
  ui_control_type: string;
  is_v1_essential: boolean;
  question_key: string;
  label: string;
  description?: string | null;
  question_type: string;
  options?: Array<{ value: string; label: string; hint?: string }> | null;
  placeholder?: string | null;
  is_mandatory: boolean;
  order: number;
}

/** Canonical 12-question discovery structure matching backend onboarding.py fallback exactly. */
export const CANONICAL_ONBOARDING_QUESTIONS: CanonicalOnboardingQuestionShape[] = [
  {
    id: 'q-v1-01-role',
    section: 'BACKGROUND',
    stage: 'founder_discovery',
    category: 'background',
    ui_control_type: 'tap_cards',
    is_v1_essential: true,
    question_key: 'role_archetype',
    label: 'What best describes your current role?',
    description: 'Helps investors understand your operational context from day one.',
    question_type: 'SELECT',
    options: [
      { value: 'First-time founder', label: 'First-time founder', hint: 'Building my first independent venture' },
      { value: 'Business owner', label: 'Business owner', hint: 'Operating an established local or family business' },
      { value: 'Serial entrepreneur', label: 'Serial entrepreneur', hint: 'Founded or scaled ventures previously' },
      { value: 'Co-founder', label: 'Co-founder', hint: 'Leading alongside one or more partners' },
    ],
    placeholder: null,
    is_mandatory: true,
    order: 1,
  },
  {
    id: 'q-v1-02-experience',
    section: 'BACKGROUND',
    stage: 'founder_discovery',
    category: 'background',
    ui_control_type: 'numeric_presets',
    is_v1_essential: true,
    question_key: 'experience_years',
    label: 'Exact years of hands-on experience in this domain?',
    description: 'Enter exact years rather than an estimate range; range buckets are derived automatically.',
    question_type: 'NUMBER',
    options: [
      { value: '1', label: '1 yr' },
      { value: '4', label: '4 yrs' },
      { value: '8', label: '8 yrs' },
      { value: '12', label: '12+ yrs' },
    ],
    placeholder: 'e.g. 6',
    is_mandatory: true,
    order: 2,
  },
  {
    id: 'q-v1-03-expertise',
    section: 'EXPERIENCE',
    stage: 'founder_discovery',
    category: 'experience',
    ui_control_type: 'multi_tap_cards',
    is_v1_essential: true,
    question_key: 'core_expertise',
    label: 'What is your strongest execution capability?',
    description: 'Select one or more areas where you personally drive results.',
    question_type: 'MULTISELECT',
    options: [
      { value: 'Operations', label: 'Operations' },
      { value: 'Sales/Distribution', label: 'Sales / Distribution' },
      { value: 'Tech/Product', label: 'Tech / Product' },
      { value: 'Manufacturing', label: 'Manufacturing' },
      { value: 'Finance', label: 'Finance' },
    ],
    placeholder: null,
    is_mandatory: true,
    order: 3,
  },
  {
    id: 'q-v1-04-continuity',
    section: 'EXPERIENCE',
    stage: 'founder_discovery',
    category: 'experience',
    ui_control_type: 'tap_cards',
    is_v1_essential: true,
    question_key: 'continuity_backup_plan',
    label: 'Who takes over operations if you are unavailable for 3-6 months?',
    description: 'Key-Person Risk Check: Investors look for operational continuity beyond a single person.',
    question_type: 'SELECT',
    options: [
      { value: 'Co-founder/Partner', label: 'Co-founder / Partner', hint: 'Shared signatory and operational authority' },
      { value: 'Spouse/Family', label: 'Spouse / Family', hint: 'Family member briefed on core operations' },
      { value: 'Trained Manager', label: 'Trained Manager', hint: 'Key department head can run daily ops' },
      { value: 'No backup yet', label: 'No backup yet', hint: 'Flagged as an operational continuity risk to address' },
    ],
    placeholder: null,
    is_mandatory: true,
    order: 4,
  },
  {
    id: 'q-v1-05-goal',
    section: 'VISION',
    stage: 'founder_discovery',
    category: 'vision',
    ui_control_type: 'tap_cards',
    is_v1_essential: true,
    question_key: 'three_year_goal',
    label: 'Primary goal for the next 3 years?',
    description: 'Defines the growth trajectory your capital plan must support.',
    question_type: 'SELECT',
    options: [
      { value: 'Scale capacity', label: 'Scale capacity', hint: 'Upgrade plant, equipment, or unit output' },
      { value: 'Expand to new cities', label: 'Expand to new cities', hint: 'Open new locations or regional hubs' },
      { value: 'Launch new product', label: 'Launch new product', hint: 'Introduce a new line or service vertical' },
      { value: 'Achieve profitability', label: 'Achieve profitability', hint: 'Reach sustainable positive unit economics' },
    ],
    placeholder: null,
    is_mandatory: true,
    order: 5,
  },
  {
    id: 'q-v1-06-bottleneck',
    section: 'VISION',
    stage: 'founder_discovery',
    category: 'vision',
    ui_control_type: 'tap_cards',
    is_v1_essential: true,
    question_key: 'biggest_bottleneck',
    label: 'What is your biggest current bottleneck?',
    description: 'Pinpoints what external capital and partnerships need to unlock.',
    question_type: 'SELECT',
    options: [
      { value: 'Insufficient capital', label: 'Insufficient capital', hint: 'Working capital or capex constraint' },
      { value: 'Location/Setup', label: 'Location / Setup', hint: 'Securing or fitting out commercial space' },
      { value: 'Team/Hiring', label: 'Team / Hiring', hint: 'Adding skilled operators or leadership' },
      { value: 'Market access', label: 'Market access', hint: 'Distribution channels or enterprise buyers' },
    ],
    placeholder: null,
    is_mandatory: true,
    order: 6,
  },
  {
    id: 'q-v1-07-capital',
    section: 'FUNDING',
    stage: 'founder_discovery',
    category: 'funding_intent',
    ui_control_type: 'numeric_presets',
    is_v1_essential: true,
    question_key: 'capital_target',
    label: 'How much total capital are you seeking (INR)?',
    description: 'Platform opportunities start at Rs 10 Lakhs. Enter your exact requirement.',
    question_type: 'CURRENCY',
    options: [
      { value: '1000000', label: 'Rs 10L' },
      { value: '2500000', label: 'Rs 25L' },
      { value: '5000000', label: 'Rs 50L' },
      { value: '10000000', label: 'Rs 1Cr+' },
    ],
    placeholder: 'Enter exact INR amount',
    is_mandatory: true,
    order: 7,
  },
  {
    id: 'q-v1-08-use-of-funds',
    section: 'FUNDING',
    stage: 'founder_discovery',
    category: 'funding_intent',
    ui_control_type: 'multi_tap_cards',
    is_v1_essential: true,
    question_key: 'capital_use',
    label: 'Primary uses of this capital?',
    description: 'Select categories that will pre-seed your capital budget table.',
    question_type: 'MULTISELECT',
    options: [
      { value: 'Machinery/Equipment', label: 'Machinery / Equipment' },
      { value: 'New Location Setup', label: 'New Location Setup' },
      { value: 'Inventory', label: 'Inventory' },
      { value: 'Working Capital', label: 'Working Capital' },
    ],
    placeholder: null,
    is_mandatory: true,
    order: 8,
  },
  {
    id: 'q-v1-09-arrangement',
    section: 'DEAL_STRUCTURE',
    stage: 'founder_discovery',
    category: 'funding_intent',
    ui_control_type: 'tap_cards',
    is_v1_essential: true,
    question_key: 'proposed_arrangement',
    label: 'Which funding arrangement fits your business best?',
    description: 'Shapes which structured terms appear in Step 3 without locking legal format yet.',
    question_type: 'SELECT',
    options: [
      { value: 'DEBT', label: 'Secured Debt / Term Loan', hint: 'Fixed return backed by tangible collateral or operational cash flows' },
      { value: 'EQUITY', label: 'Growth Equity', hint: 'Ownership dilution with zero fixed debt repayment pressure' },
      { value: 'REVENUE_SHARE', label: 'Revenue Share', hint: 'Royalty/revenue-linked payouts scaled directly with collections' },
      { value: 'PARTIAL_BUYOUT', label: 'Partial Equity Buyout', hint: 'Secondary partner stake transition paired with expansion capital' },
      { value: 'HYBRID', label: 'Hybrid / Blended Structure', hint: 'Combination of debt, equity, or revenue-share tranches' },
      { value: 'NEED_GUIDANCE', label: 'Need Structuring Guidance', hint: 'Recommend an arrangement after reviewing my financials' },
    ],
    placeholder: null,
    is_mandatory: true,
    order: 9,
  },
  {
    id: 'q-v1-10-value-check',
    section: 'VALUE_CHECK',
    stage: 'founder_discovery',
    category: 'funding_intent',
    ui_control_type: 'conditional_collateral_slider',
    is_v1_essential: true,
    question_key: 'collateral_and_return',
    label: 'What security, dilution stance, or target return do you anticipate?',
    description: 'Adapted automatically to your chosen arrangement without pre-selected defaults.',
    question_type: 'SLIDER',
    options: [
      { value: 'Clean-Title Land', label: 'Clean-Title Land', hint: 'Freehold plot or residential/commercial deed' },
      { value: 'Factory/Assets', label: 'Factory / Assets', hint: 'Machinery, equipment, or receivables' },
      { value: 'Unsecured', label: 'Unsecured', hint: 'Backed by cash flows & personal guarantee' },
    ],
    placeholder: null,
    is_mandatory: true,
    order: 10,
  },
  {
    id: 'q-v1-11-investor-style',
    section: 'EXPECTATIONS',
    stage: 'founder_discovery',
    category: 'expectations',
    ui_control_type: 'ab_binary',
    is_v1_essential: true,
    question_key: 'investor_involvement_pref',
    label: 'What investor involvement style fits you best?',
    description: 'Aligns day-to-day governance expectations before introductions are made.',
    question_type: 'SELECT',
    options: [
      { value: 'Silent Financial Partner', label: 'Silent Financial Partner', hint: 'Capital + periodic reporting; full operational autonomy' },
      { value: 'Active Mentor with Industry Connections', label: 'Active Mentor with Industry Connections', hint: 'Hands-on strategic guidance, intros, and governance' },
    ],
    placeholder: null,
    is_mandatory: true,
    order: 11,
  },
  {
    id: 'q-v1-12-cadence',
    section: 'EXPECTATIONS',
    stage: 'founder_discovery',
    category: 'expectations',
    ui_control_type: 'tap_cards',
    is_v1_essential: true,
    question_key: 'update_cadence',
    label: 'How often will you share formal MIS & performance updates?',
    description: 'Covers MIS reporting frequency only. Cash payout frequency is set separately in Step 3.',
    question_type: 'SELECT',
    options: [
      { value: 'Monthly', label: 'Monthly', hint: 'Monthly financial & operating performance update' },
      { value: 'Quarterly', label: 'Quarterly', hint: 'Quarterly structured MIS review' },
      { value: 'Milestone / Exit-only', label: 'Milestone-based', hint: 'Updates tied to project milestones or closing gates' },
    ],
    placeholder: null,
    is_mandatory: true,
    order: 12,
  },
];

export interface ClientOnboardingAnalysis {
  founder_summary: string;
  ticket_guardrail: {
    triggered: boolean;
    min_amount: number;
    entered_amount: number;
    title: string;
    message: string;
  } | null;
  value_discovery_tips: string[];
  reality_check_chips: string[];
  detected_conflicts: string[];
  prefilled_story_blocks: {
    capital_target?: number;
    proposed_arrangement?: CanonicalArrangement;
    use_of_funds_summary?: string;
    founder_bio_summary?: string;
    continuity_note?: string;
    collateral_type?: string;
    offered_return_rate?: number;
    equity_dilution_willingness?: string;
    investor_involvement?: string;
    update_cadence?: string;
    three_year_goal?: string;
    experience_bucket?: string;
  };
}

/** Deterministic DB-free onboarding analyzer (zero fake rate/collateral defaults). */
export function analyzeOnboardingClient(answers: Record<string, any>): ClientOnboardingAnalysis {
  const roleArchetype = String(answers.role_archetype || '').trim();
  const rawExp = answers.experience_years;
  const parsedExp =
    rawExp !== undefined && rawExp !== null && String(rawExp).trim() !== '' && Number.isFinite(Number(rawExp))
      ? Number(rawExp)
      : null;
  const expBucket = parsedExp !== null ? deriveExperienceRangeBucket(parsedExp) : null;
  const expDisplay = parsedExp !== null ? `${parsedExp} yrs${expBucket ? ` (${expBucket})` : ''}` : 'Experience not specified';

  const coreExpertise = Array.isArray(answers.core_expertise)
    ? answers.core_expertise
    : answers.core_expertise
      ? [String(answers.core_expertise)]
      : [];
  const continuityBackup = String(answers.continuity_backup_plan || '').trim();
  const threeYearGoal = String(answers.three_year_goal || '').trim();
  const bottleneck = String(answers.biggest_bottleneck || '').trim();
  const capitalRaw = answers.capital_target;
  const capitalTarget =
    capitalRaw !== undefined && capitalRaw !== null && String(capitalRaw).trim() !== '' && Number.isFinite(Number(capitalRaw))
      ? Number(capitalRaw)
      : undefined;
  const capitalUse = Array.isArray(answers.capital_use)
    ? answers.capital_use
    : answers.capital_use
      ? [String(answers.capital_use)]
      : [];

  const arrangement = answers.proposed_arrangement
    ? normalizeCanonicalArrangement(String(answers.proposed_arrangement))
    : undefined;
  const collateralType = answers.collateral_type ? String(answers.collateral_type).trim() : undefined;
  const rawReturnRate = answers.offered_return_rate;
  const offeredReturnRate =
    rawReturnRate !== undefined && rawReturnRate !== null && String(rawReturnRate).trim() !== '' && Number.isFinite(Number(rawReturnRate))
      ? Number(rawReturnRate)
      : undefined;
  const equityDilution = answers.equity_dilution_willingness ? String(answers.equity_dilution_willingness).trim() : undefined;
  const investorStyle = String(answers.investor_involvement_pref || '').trim();
  const updateCadence = String(answers.update_cadence || '').trim();

  const ticket_guardrail =
    capitalTarget !== undefined && capitalTarget > 0 && capitalTarget < 1000000
      ? {
          triggered: true,
          min_amount: 1000000,
          entered_amount: capitalTarget,
          title: '₹10 Lakh Baseline Notice',
          message: `You entered ₹${capitalTarget.toLocaleString('en-IN')}. Nivesha Ventures focuses on private opportunities starting at ₹10 Lakhs (₹10,00,000). Adjust your expansion scope or add context in the Story Builder.`,
        }
      : null;

  const value_discovery_tips: string[] = [];
  const detected_conflicts: string[] = [];
  const isSecured = collateralType === 'Clean-Title Land' || collateralType === 'Factory/Assets';
  const isExperienced = parsedExp !== null && parsedExp >= 6;

  if (
    (arrangement === 'DEBT' || arrangement === 'HYBRID') &&
    isSecured &&
    offeredReturnRate !== undefined &&
    offeredReturnRate > 16
  ) {
    const expNote = isExperienced ? ` and ${parsedExp} yrs domain tenure` : '';
    value_discovery_tips.push(
      `With ${collateralType} security${expNote}, offering ${offeredReturnRate}% p.a. may be higher than comparable secured facilities (typically 12-14%). Consider modelling cash-flow coverage in Step 3.`
    );
  }

  if (arrangement === 'EQUITY' && equityDilution === 'Zero Dilution') {
    detected_conflicts.push(
      'Alignment check: Growth Equity requires measurable ownership dilution. Consider Revenue Share or Debt if you require zero dilution.'
    );
  }

  if (arrangement === 'EQUITY' && isSecured) {
    value_discovery_tips.push(
      `You indicated ${collateralType} security alongside Growth Equity. Pure equity structures typically avoid pledging hard collateral unless a hybrid downside buffer is intended.`
    );
  }

  if (arrangement === 'NEED_GUIDANCE') {
    value_discovery_tips.push(
      'Structuring guidance selected: Complete historical financials and unit economics in the Story Builder so debt vs. equity vs. revenue-share trade-offs can be evaluated cleanly.'
    );
  }

  if (continuityBackup === 'No backup yet') {
    detected_conflicts.push(
      'Operational continuity risk flagged: Investors require a 3-6 month delegated backup plan. This will be surfaced in your Story Builder Risk Register.'
    );
  }

  const reality_check_chips: string[] = [];
  if (capitalUse.includes('New Location Setup') || threeYearGoal === 'Scale capacity' || threeYearGoal === 'Expand to new cities') {
    reality_check_chips.push(
      'Include commercial lease security deposits (6-10 months) in working capital',
      'Account for statutory approvals, fire/safety licensing, and utility setup',
      'Retain a 10-15% ramp-up working capital buffer in Contingency (#57)'
    );
  } else if (capitalUse.includes('Machinery/Equipment')) {
    reality_check_chips.push(
      'Include freight, installation, commissioning, and non-creditable taxes in capex lines',
      'Align initial raw-material working capital (#44) with supplier lead times'
    );
  }

  const capitalDisplay =
    capitalTarget !== undefined
      ? capitalTarget >= 10000000
        ? `₹${(capitalTarget / 10000000).toFixed(2)} Cr`
        : `₹${(capitalTarget / 100000).toFixed(1)} L`
      : 'Capital amount pending';

  const termParts: string[] = [];
  if (collateralType) termParts.push(collateralType);
  if (offeredReturnRate !== undefined) termParts.push(`${offeredReturnRate}% target`);
  if (equityDilution) termParts.push(equityDilution);
  const termsSummary = termParts.length > 0 ? ` (${termParts.join(', ')})` : '';

  const founder_summary = [
    `${roleArchetype || 'Founder'} · ${expDisplay}${coreExpertise.length ? ` · Strengths: ${coreExpertise.join(', ')}` : ''}.`,
    `Seeking ${capitalDisplay}${arrangement ? ` via ${arrangement}` : ''}${termsSummary}${capitalUse.length ? ` for ${capitalUse.join(', ')}` : ''}.`,
    threeYearGoal ? `3-year objective: ${threeYearGoal}.` : '',
    continuityBackup ? `Continuity: ${continuityBackup}.` : '',
    investorStyle || updateCadence
      ? `Governance: ${investorStyle || 'Involvement TBD'}${updateCadence ? ` · ${updateCadence} MIS updates` : ''}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    founder_summary,
    ticket_guardrail,
    value_discovery_tips,
    reality_check_chips,
    detected_conflicts,
    prefilled_story_blocks: {
      capital_target: capitalTarget,
      proposed_arrangement: arrangement,
      use_of_funds_summary:
        capitalUse.length || threeYearGoal
          ? `Deployment across ${capitalUse.join(', ') || 'planned expansion'} to resolve ${bottleneck ? bottleneck.toLowerCase() : 'growth constraints'} and execute ${threeYearGoal ? threeYearGoal.toLowerCase() : 'strategic objectives'}.`
          : undefined,
      founder_bio_summary: `${roleArchetype || 'Founder'} with ${expDisplay}${coreExpertise.length ? `, focusing on ${coreExpertise.join(', ')}` : ''}.`,
      continuity_note: continuityBackup ? `3-6 month continuity coverage: ${continuityBackup}.` : undefined,
      collateral_type: collateralType,
      offered_return_rate: offeredReturnRate,
      equity_dilution_willingness: equityDilution,
      investor_involvement: investorStyle || undefined,
      update_cadence: updateCadence || undefined,
      three_year_goal: threeYearGoal || undefined,
      experience_bucket: expBucket || undefined,
    },
  };
}

// ---------------------------------------------------------------------------
// Canonical Structured Envelope Helpers & Factory Functions
// ---------------------------------------------------------------------------

export interface AnnualFinancialRow {
  period: string;
  period_type: 'FULL_FY' | 'YTD' | 'PROJECTION';
  period_end: string;
  data_classification: DataClassification;
  revenue_inr: MoneyINRField;
  direct_costs_inr: MoneyINRField;
  fixed_opex_inr: MoneyINRField;
  variable_opex_inr: MoneyINRField;
  ebitda_inr: MoneyINRField;
  interest_expense_inr: MoneyINRField;
  had_historical_borrowings?: boolean | null;
  net_profit_inr: MoneyINRField;
  operating_cash_flow_inr?: MoneyINRField;
  depreciation_amortization_inr?: MoneyINRField;
  tax_expense_inr?: MoneyINRField;
  capex_inr?: MoneyINRField;
}

export interface ExecutionHistoryItem {
  project_or_business: string;
  role: string;
  period: string;
  outcome_summary: string;
  similarity_to_current_venture: string;
}

export interface ManagementTeamMember {
  name: string;
  role: string;
  responsibilities: string;
  full_time: boolean;
}

export interface SuccessionPlanDetails {
  interim_operator: string;
  continuity_protocol: string;
  transition_horizon_months: number | null;
}

export interface CompetitorEntry {
  name: string;
  positioning: string;
}

export interface RegulatoryApprovalRow {
  permit_name: string;
  authority: string;
  status: 'ACTIVE' | 'APPLIED' | 'PENDING' | 'NOT_APPLICABLE';
  expected_date?: string;
}

export interface FollowOnObligationDetails {
  has_obligations: boolean | null;
  amount_inr: MoneyINRField;
  obligation_date?: string;
  note?: string;
}

export interface RiskItemRow {
  category: string;
  description: string;
  mitigation: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  likelihood?: 'LOW' | 'MEDIUM' | 'HIGH';
  financial_impact_inr?: number | null;
  assessment_basis?: string;
}

export interface ProductLineItem {
  name: string;
  annual_revenue_inr: number | null;
  derived_revenue_share_pct?: number | null;
  unit_economics_note?: string;
}

export interface CapitalAllocationItem {
  item: string;
  category: string;
  amount_inr: number | null;
  timing_month?: string;
}

export interface DeploymentMilestoneItem {
  milestone: string;
  month_target: string;
  amount_inr: number | null;
  unlock_condition: string;
}

export interface CapTableEntry {
  holder_name: string;
  role: 'FOUNDER' | 'OTHER';
  pre_pct: number;
}

export interface ProjectedCashFlowRow {
  label?: string;
  date: string;
  amount_inr: number;
  cash_flow_type: 'INFLOW' | 'OUTFLOW';
}

export interface ArrangementComponentRow {
  id: string;
  type: ArrangementComponentType;
  amount_inr: number | null;
  rate_or_share_pct?: number | null;
  tenure_months?: number | null;
  notes?: string;
}

export function createEmptyMoneyField(
  confidentiality: ConfidentialityLevel = 'AUTHORIZED_INVESTOR',
  status: ApplicabilityStatus = 'NOT_AVAILABLE'
): MoneyINRField {
  return {
    status,
    value: null,
    na_reason: '',
    confidentiality,
  };
}

export function createEmptyAnnualFinancialRow(period = ''): AnnualFinancialRow {
  return {
    period,
    period_type: 'FULL_FY',
    period_end: '',
    data_classification: 'HISTORICAL',
    revenue_inr: createEmptyMoneyField('AUTHORIZED_INVESTOR'),
    direct_costs_inr: createEmptyMoneyField('POST_CONSENT'),
    fixed_opex_inr: createEmptyMoneyField('POST_CONSENT'),
    variable_opex_inr: createEmptyMoneyField('POST_CONSENT'),
    ebitda_inr: createEmptyMoneyField('AUTHORIZED_INVESTOR'),
    interest_expense_inr: createEmptyMoneyField('POST_CONSENT'),
    had_historical_borrowings: null,
    net_profit_inr: createEmptyMoneyField('POST_CONSENT'),
    operating_cash_flow_inr: createEmptyMoneyField('POST_CONSENT'),
    depreciation_amortization_inr: createEmptyMoneyField('POST_CONSENT'),
    tax_expense_inr: createEmptyMoneyField('POST_CONSENT'),
    capex_inr: createEmptyMoneyField('POST_CONSENT'),
  };
}

/** Merge raw JSON structures safely while preserving canonical sub-objects. */
export function deepMergeRecord(
  base: Record<string, any> | null | undefined,
  patch: Record<string, any> | null | undefined
): Record<string, any> {
  const out: Record<string, any> = { ...(base || {}) };
  for (const [key, val] of Object.entries(patch || {})) {
    if (
      val !== null &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      typeof out[key] === 'object' &&
      out[key] !== null &&
      !Array.isArray(out[key])
    ) {
      out[key] = deepMergeRecord(out[key], val);
    } else if (val !== undefined) {
      out[key] = val;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Client Mirror of All 14 Deterministic Financial Metrics (Decimal-safe logic)
// ---------------------------------------------------------------------------

export type MetricStatus =
  | 'COMPUTED'
  | 'INSUFFICIENT_INPUTS'
  | 'INVALID_INPUTS'
  | 'NOT_APPLICABLE';

export interface CalculatedMetricItem {
  status: MetricStatus;
  value: string | null;
  unit: 'PERCENT' | 'INR' | 'RATIO' | 'YEARS';
  formula_version: string;
  measurement_period: string;
  assumptions: string[];
  source_inputs: string[];
  confidentiality: ConfidentialityLevel;
  calculation_source: 'CLIENT_MIRROR_PENDING_BACKEND' | 'BACKEND_VERIFIED';
}

export interface CalculatedMetricsBundle {
  schema_version: string;
  metrics: Record<string, CalculatedMetricItem>;
}

function parseNumeric(value: any): number | null {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  const cleaned = String(value).trim().replace(/,/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractMoneyValue(
  fieldObj: any,
  defaultConf: ConfidentialityLevel = 'AUTHORIZED_INVESTOR'
): { status: ApplicabilityStatus; value: number | null; confidentiality: ConfidentialityLevel } {
  if (fieldObj && typeof fieldObj === 'object' && !Array.isArray(fieldObj)) {
    const rawVal = parseNumeric(fieldObj.value);
    const status: ApplicabilityStatus =
      (fieldObj.status as ApplicabilityStatus) || (rawVal !== null ? 'PROVIDED' : 'NOT_AVAILABLE');
    const confidentiality: ConfidentialityLevel =
      (fieldObj.confidentiality as ConfidentialityLevel) || defaultConf;
    return {
      status,
      value: status === 'PROVIDED' ? rawVal : null,
      confidentiality,
    };
  }
  const num = parseNumeric(fieldObj);
  return {
    status: num !== null ? 'PROVIDED' : 'NOT_AVAILABLE',
    value: num,
    confidentiality: defaultConf,
  };
}

function roundStr(val: number): string {
  const sign = val < 0 ? -1 : 1;
  const rounded = Math.round(Math.abs(val) * 100 + 1e-11) / 100;
  const signed = rounded === 0 ? 0 : sign * rounded;
  return signed.toFixed(2);
}

/** Auto-compute percentage shares across product lines whenever annual revenues exist. */
export function deriveProductRevenueShares(lines: ProductLineItem[]): ProductLineItem[] {
  if (!lines.length || lines.some((l) => l.annual_revenue_inr === null || l.annual_revenue_inr === undefined)) {
    return lines;
  }
  const total = lines.reduce((acc, l) => acc + Number(l.annual_revenue_inr || 0), 0);
  if (total <= 0) return lines;
  return lines.map((l) => ({
    ...l,
    derived_revenue_share_pct: Number((((Number(l.annual_revenue_inr) / total) * 100)).toFixed(2)),
  }));
}

function parseIsoDateMs(raw: any): number | null {
  if (!raw) return null;
  const str = String(raw).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const ms = Date.parse(`${str}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

function computeXirrClient(datedFlows: Array<{ ms: number; amount: number }>): number | null {
  if (datedFlows.length < 2) return null;
  const ordered = [...datedFlows].sort((a, b) => a.ms - b.ms);
  const hasPos = ordered.some((r) => r.amount > 0);
  const hasNeg = ordered.some((r) => r.amount < 0);
  if (!hasPos || !hasNeg) return null;

  const t0 = ordered[0].ms;
  const DAY_MS = 86400000;
  const points = ordered.map((r) => ({ years: (r.ms - t0) / (365 * DAY_MS), cf: r.amount }));

  const xnpv = (rate: number): number => {
    if (rate <= -0.999999) return Infinity;
    let total = 0;
    for (const p of points) {
      const term = p.cf / Math.pow(1 + rate, p.years);
      if (!Number.isFinite(term)) return p.cf >= 0 ? Infinity : -Infinity;
      total += term;
    }
    return total;
  };
  const xnpvDeriv = (rate: number): number => {
    if (rate <= -0.999999) return 0;
    let total = 0;
    for (const p of points) {
      if (p.years === 0) continue;
      const term = -(p.years * p.cf) / Math.pow(1 + rate, p.years + 1);
      if (!Number.isFinite(term)) return 0;
      total += term;
    }
    return total;
  };

  let guess = 0.15;
  for (let i = 0; i < 100; i++) {
    const val = xnpv(guess);
    if (!Number.isFinite(val)) break;
    if (Math.abs(val) < 1e-6) return guess * 100;
    const deriv = xnpvDeriv(guess);
    if (!Number.isFinite(deriv) || Math.abs(deriv) < 1e-12) break;
    const next = guess - val / deriv;
    if (!Number.isFinite(next) || next <= -0.99 || next > 100) break;
    if (Math.abs(next - guess) < 1e-8) return next * 100;
    guess = next;
  }

  let lo = -0.95;
  let hi = 20.0;
  let fLo = xnpv(lo);
  let fHi = xnpv(hi);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) return null;
  for (let i = 0; i < 120; i++) {
    const mid = (lo + hi) / 2;
    const fMid = xnpv(mid);
    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) < 1e-6 || hi - lo < 1e-8) return mid * 100;
    if (fLo * fMid <= 0) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return null;
}

export function countCashFlowSignChanges(datedFlows: Array<{ amount: number }>): number {
  const signs = datedFlows.filter((r) => r.amount !== 0).map((r) => (r.amount > 0 ? 1 : -1));
  let count = 0;
  for (let i = 1; i < signs.length; i++) {
    if (signs[i] !== signs[i - 1]) count++;
  }
  return count;
}

/**
 * Compute all 14 deterministic metrics client-side cleanly matching backend
 * financial_metrics_service.py without inventing defaults or mutating confidential visibility.
 */
export function computeAllMetricsClient(params: {
  capital_target: number | string | null | undefined;
  operating_track_record?: Record<string, any> | null;
  growth_plan?: Record<string, any> | null;
  arrangement_details?: Record<string, any> | null;
}): CalculatedMetricsBundle {
  const track = params.operating_track_record || {};
  const growth = params.growth_plan || {};
  const arr = params.arrangement_details || {};
  const capVal = arr.capital_and_valuation || {};
  const returns = arr.returns || {};
  const pos = track.current_position || {};
  const drivers = growth.growth_drivers || {};

  const rawPeriods = [...(Array.isArray(track.annual_financials) ? track.annual_financials : [])]
    .filter((p) => p && typeof p === 'object')
    .sort((a, b) => {
      const ka = `${String(a.period_end || '')}|${String(a.period || '')}`;
      const kb = `${String(b.period_end || '')}|${String(b.period || '')}`;
      return ka.localeCompare(kb);
    });

  const latest = rawPeriods[rawPeriods.length - 1] || {};
  const prior = rawPeriods.length >= 2 ? rawPeriods[rawPeriods.length - 2] : {};
  const latestPeriod = String(latest.period || 'LATEST_PERIOD');
  const asOfDate = String(pos.as_of_date || 'CURRENT_DATE');
  const metrics: Record<string, CalculatedMetricItem> = {};

  const mkMetric = (
    status: MetricStatus,
    value: string | null,
    unit: 'PERCENT' | 'INR' | 'RATIO' | 'YEARS',
    measurement_period: string,
    assumptions: string[],
    source_inputs: string[],
    confidentiality: ConfidentialityLevel
  ): CalculatedMetricItem => ({
    status,
    value,
    unit,
    formula_version: 'v1.0',
    measurement_period,
    assumptions,
    source_inputs,
    confidentiality,
    calculation_source: 'CLIENT_MIRROR_PENDING_BACKEND',
  });

  // 1. revenue_growth_pct
  if (rawPeriods.length < 2) {
    metrics.revenue_growth_pct = mkMetric(
      'INSUFFICIENT_INPUTS',
      null,
      'PERCENT',
      'PRIOR -> LATEST',
      ['Requires at least 2 chronological periods of revenue.'],
      ['annual_financials[].revenue_inr'],
      'AUTHORIZED_INVESTOR'
    );
  } else {
    const prev = extractMoneyValue(prior.revenue_inr, 'AUTHORIZED_INVESTOR');
    const curr = extractMoneyValue(latest.revenue_inr, 'AUTHORIZED_INVESTOR');
    const conf = inheritConfidentiality([prev.confidentiality, curr.confidentiality]);
    let st: MetricStatus = 'INSUFFICIENT_INPUTS';
    let val: string | null = null;
    if (prev.value !== null && curr.value !== null) {
      if (prev.value <= 0) st = 'INVALID_INPUTS';
      else {
        st = 'COMPUTED';
        val = roundStr(((curr.value - prev.value) / prev.value) * 100);
      }
    }
    const rgAssumptions = ['(Latest Revenue - Prior Revenue) / Prior Revenue * 100'];
    const pType = String(prior.period_type || 'FULL_FY');
    const lType = String(latest.period_type || 'FULL_FY');
    if (pType !== lType || prior.data_classification === 'PROJECTION' || latest.data_classification === 'PROJECTION') {
      rgAssumptions.push('Note: inconsistent reporting period types or projection mix across compared periods.');
    }
    metrics.revenue_growth_pct = mkMetric(
      st,
      val,
      'PERCENT',
      `${prior.period || 'PRIOR'} -> ${latestPeriod}`,
      rgAssumptions,
      ['annual_financials[prior].revenue_inr', 'annual_financials[latest].revenue_inr'],
      conf
    );
  }

  // 2. cagr_pct
  const fullFys = rawPeriods.filter(
    (p) => (!p.period_type || p.period_type === 'FULL_FY') && p.data_classification !== 'PROJECTION'
  );
  if (fullFys.length < 2) {
    metrics.cagr_pct = mkMetric(
      'INSUFFICIENT_INPUTS',
      null,
      'PERCENT',
      'MULTI_FY',
      ['Requires at least 2 FULL_FY historical periods.'],
      ['annual_financials[].revenue_inr'],
      'AUTHORIZED_INVESTOR'
    );
  } else {
    const fStart = fullFys[0];
    const fEnd = fullFys[fullFys.length - 1];
    const s = extractMoneyValue(fStart.revenue_inr, 'AUTHORIZED_INVESTOR');
    const e = extractMoneyValue(fEnd.revenue_inr, 'AUTHORIZED_INVESTOR');
    const d1 = parseIsoDateMs(fStart.period_end);
    const d2 = parseIsoDateMs(fEnd.period_end);
    const nYears = d1 && d2 && d2 > d1 ? (d2 - d1) / (365 * 86400000) : fullFys.length - 1;
    const conf = inheritConfidentiality([s.confidentiality, e.confidentiality]);
    let st: MetricStatus = 'INSUFFICIENT_INPUTS';
    let val: string | null = null;
    if (s.value !== null && e.value !== null) {
      if (s.value <= 0 || e.value < 0 || nYears <= 0) st = 'INVALID_INPUTS';
      else {
        st = 'COMPUTED';
        val = roundStr((Math.pow(e.value / s.value, 1 / nYears) - 1) * 100);
      }
    }
    metrics.cagr_pct = mkMetric(
      st,
      val,
      'PERCENT',
      `${fStart.period || 'START'} -> ${fEnd.period || 'END'}`,
      ['(End Revenue / Start Revenue)^(1/n_years) - 1'],
      ['annual_financials[first].revenue_inr', 'annual_financials[latest].revenue_inr'],
      conf
    );
  }

  // 3. growth_potential_pct
  const baseScenario = (drivers.scenarios || {}).base || {};
  const incRev = parseNumeric(baseScenario.projected_incremental_revenue_inr);
  const latestRev = extractMoneyValue(latest.revenue_inr, 'AUTHORIZED_INVESTOR');
  const baselineRev =
    (!latest.period_type || latest.period_type === 'FULL_FY') && latestRev.value !== null
      ? latestRev.value
      : parseNumeric(drivers.baseline_annual_revenue_inr);
  let gpSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let gpVal: string | null = null;
  if (incRev !== null && baselineRev !== null) {
    if (baselineRev <= 0) gpSt = 'INVALID_INPUTS';
    else {
      gpSt = 'COMPUTED';
      gpVal = roundStr((incRev / baselineRev) * 100);
    }
  }
  metrics.growth_potential_pct = mkMetric(
    gpSt,
    gpVal,
    'PERCENT',
    `FORECAST_${drivers.forecast_period_months || 12}M`,
    ['Base Case Incremental Revenue / Comparable Baseline Revenue * 100'],
    ['growth_drivers.scenarios.base.projected_incremental_revenue_inr', 'annual_financials[latest_fy].revenue_inr'],
    inheritConfidentiality([latestRev.confidentiality])
  );

  // 4. ebitda_margin_pct & 5. net_profit_margin_pct
  const ebitda = extractMoneyValue(latest.ebitda_inr, 'AUTHORIZED_INVESTOR');
  const pat = extractMoneyValue(latest.net_profit_inr, 'POST_CONSENT');
  let ebSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let ebVal: string | null = null;
  if (latestRev.value !== null && ebitda.value !== null) {
    if (latestRev.value <= 0) ebSt = 'INVALID_INPUTS';
    else {
      ebSt = 'COMPUTED';
      ebVal = roundStr((ebitda.value / latestRev.value) * 100);
    }
  }
  metrics.ebitda_margin_pct = mkMetric(
    ebSt,
    ebVal,
    'PERCENT',
    latestPeriod,
    ['EBITDA / Revenue * 100'],
    ['annual_financials[latest].ebitda_inr', 'annual_financials[latest].revenue_inr'],
    inheritConfidentiality([latestRev.confidentiality, ebitda.confidentiality])
  );

  let patSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let patVal: string | null = null;
  if (latestRev.value !== null && pat.value !== null) {
    if (latestRev.value <= 0) patSt = 'INVALID_INPUTS';
    else {
      patSt = 'COMPUTED';
      patVal = roundStr((pat.value / latestRev.value) * 100);
    }
  }
  metrics.net_profit_margin_pct = mkMetric(
    patSt,
    patVal,
    'PERCENT',
    latestPeriod,
    ['Net Profit / Revenue * 100'],
    ['annual_financials[latest].net_profit_inr', 'annual_financials[latest].revenue_inr'],
    inheritConfidentiality([latestRev.confidentiality, pat.confidentiality], 'POST_CONSENT')
  );

  // 6. break_even_revenue_inr
  const cogs = extractMoneyValue(latest.direct_costs_inr, 'POST_CONSENT');
  const fopex = extractMoneyValue(latest.fixed_opex_inr, 'POST_CONSENT');
  const vopex = extractMoneyValue(latest.variable_opex_inr, 'POST_CONSENT');
  let beSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let beVal: string | null = null;
  if (latestRev.value !== null && cogs.value !== null && fopex.value !== null && vopex.value !== null) {
    if (latestRev.value <= 0 || fopex.value < 0) beSt = 'INVALID_INPUTS';
    else {
      const contribRatio = 1 - (cogs.value + vopex.value) / latestRev.value;
      if (contribRatio <= 0) beSt = 'INVALID_INPUTS';
      else {
        beSt = 'COMPUTED';
        beVal = roundStr(fopex.value / contribRatio);
      }
    }
  }
  metrics.break_even_revenue_inr = mkMetric(
    beSt,
    beVal,
    'INR',
    latestPeriod,
    ['Fixed OPEX / (1 - (Direct Costs + Variable OPEX) / Revenue)'],
    [
      'annual_financials[latest].fixed_opex_inr',
      'annual_financials[latest].direct_costs_inr',
      'annual_financials[latest].variable_opex_inr',
      'annual_financials[latest].revenue_inr',
    ],
    inheritConfidentiality(
      [latestRev.confidentiality, cogs.confidentiality, fopex.confidentiality, vopex.confidentiality],
      'POST_CONSENT'
    )
  );

  // 7. debt_to_equity_ratio
  const debt = extractMoneyValue(pos.total_debt_inr, 'POST_CONSENT');
  const eq = extractMoneyValue(pos.shareholders_equity_inr, 'POST_CONSENT');
  let deSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let deVal: string | null = null;
  if (debt.value !== null && eq.value !== null) {
    if (eq.value <= 0) deSt = 'INVALID_INPUTS';
    else {
      deSt = 'COMPUTED';
      deVal = roundStr(debt.value / eq.value);
    }
  }
  metrics.debt_to_equity_ratio = mkMetric(
    deSt,
    deVal,
    'RATIO',
    asOfDate,
    ["Total Debt / Shareholders' Equity (zero/negative equity returns INVALID_INPUTS)"],
    ['current_position.total_debt_inr', 'current_position.shareholders_equity_inr'],
    inheritConfidentiality([debt.confidentiality, eq.confidentiality], 'POST_CONSENT')
  );

  // 8. current_ratio
  const ca = extractMoneyValue(pos.current_assets_inr, 'POST_CONSENT');
  const cl = extractMoneyValue(pos.current_liabilities_inr, 'POST_CONSENT');
  let crSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let crVal: string | null = null;
  if (ca.value !== null && cl.value !== null) {
    if (cl.value <= 0) crSt = 'INVALID_INPUTS';
    else {
      crSt = 'COMPUTED';
      crVal = roundStr(ca.value / cl.value);
    }
  }
  metrics.current_ratio = mkMetric(
    crSt,
    crVal,
    'RATIO',
    asOfDate,
    ['Current Assets / Current Liabilities'],
    ['current_position.current_assets_inr', 'current_position.current_liabilities_inr'],
    inheritConfidentiality([ca.confidentiality, cl.confidentiality], 'POST_CONSENT')
  );

  // 9. dscr
  const sched = pos.scheduled_debt_repayments || {};
  const schedStatus = String(sched.status || (Object.keys(sched).length > 0 ? 'PROVIDED' : 'NOT_AVAILABLE'));
  let dscrSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let dscrVal: string | null = null;
  if (schedStatus === 'NOT_APPLICABLE') {
    dscrSt = 'NOT_APPLICABLE';
  } else {
    const prin = parseNumeric(sched.principal_due_inr);
    const intr = parseNumeric(sched.interest_due_inr);
    const cads = parseNumeric(sched.cash_available_for_debt_service_inr);
    if (prin !== null && intr !== null && cads !== null) {
      if (prin + intr <= 0) dscrSt = 'INVALID_INPUTS';
      else {
        dscrSt = 'COMPUTED';
        dscrVal = roundStr(cads / (prin + intr));
      }
    }
  }
  metrics.dscr = mkMetric(
    dscrSt,
    dscrVal,
    'RATIO',
    String(sched.period || 'NEXT_12_MONTHS'),
    ['Cash Available for Debt Service / (Principal Due + Interest Due)'],
    [
      'scheduled_debt_repayments.cash_available_for_debt_service_inr',
      'scheduled_debt_repayments.principal_due_inr',
      'scheduled_debt_repayments.interest_due_inr',
    ],
    'POST_CONSENT'
  );

  // 10-13. ROI, XIRR, Payback Period, NPV
  const flowsRaw: any[] = Array.isArray(returns.projected_cash_flows) ? returns.projected_cash_flows : [];
  let datedFlows: Array<{ ms: number; amount: number; rawDate: string }> = [];
  for (const row of flowsRaw) {
    if (!row || typeof row !== 'object') continue;
    const ms = parseIsoDateMs(row.date);
    const amount = parseNumeric(row.amount_inr);
    if (ms !== null && amount !== null) {
      datedFlows.push({ ms, amount, rawDate: String(row.date).trim().slice(0, 10) });
    }
  }
  const initOutlay = parseNumeric(returns.initial_investment_inr);
  const valDateMs = parseIsoDateMs(returns.valuation_date);
  const valDateStr = returns.valuation_date ? String(returns.valuation_date).trim().slice(0, 10) : '';
  if (initOutlay !== null && initOutlay > 0 && valDateMs !== null && !datedFlows.some((r) => r.amount < 0)) {
    datedFlows = [{ ms: valDateMs, amount: -initOutlay, rawDate: valDateStr }, ...datedFlows];
  }

  const followOnRaw = returns.additional_capital_obligations || {};
  const followOnActive = Boolean(followOnRaw && typeof followOnRaw === 'object' && followOnRaw.has_obligations);
  const followOnAmtField = extractMoneyValue(
    followOnRaw && typeof followOnRaw === 'object' ? followOnRaw.amount_inr : null,
    'AUTHORIZED_INVESTOR'
  );
  const followOnDateMs = parseIsoDateMs(followOnRaw?.obligation_date);
  const followOnDateStr = followOnRaw?.obligation_date ? String(followOnRaw.obligation_date).trim().slice(0, 10) : '';
  const hasValidFollowOn = followOnActive && followOnAmtField.value !== null && followOnAmtField.value > 0;
  if (hasValidFollowOn && followOnDateMs !== null && followOnAmtField.value !== null) {
    datedFlows.push({ ms: followOnDateMs, amount: -followOnAmtField.value, rawDate: followOnDateStr });
  }

  datedFlows.sort((a, b) => a.ms - b.ms);
  const outflows = datedFlows.filter((r) => r.amount < 0).reduce((acc, r) => acc - r.amount, 0);
  const inflows = datedFlows.filter((r) => r.amount > 0).reduce((acc, r) => acc + r.amount, 0);
  const roiOutflows =
    outflows + (hasValidFollowOn && followOnDateMs === null && followOnAmtField.value !== null ? followOnAmtField.value : 0);
  const returnsConf = inheritConfidentiality(
    hasValidFollowOn ? ['AUTHORIZED_INVESTOR', followOnAmtField.confidentiality] : ['AUTHORIZED_INVESTOR']
  );
  const signChanges = countCashFlowSignChanges(datedFlows);

  // 10. roi_pct
  let roiSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let roiVal: string | null = null;
  if (datedFlows.length > 0) {
    if (roiOutflows <= 0) roiSt = 'INVALID_INPUTS';
    else {
      roiSt = 'COMPUTED';
      roiVal = roundStr(((inflows - roiOutflows) / roiOutflows) * 100);
    }
  }
  const roiAssumptions = ['(Total Cash Inflows - Total Outflows) / Total Outflows * 100'];
  if (hasValidFollowOn) roiAssumptions.push('Includes follow-on capital obligation (#60) in total outflows.');
  metrics.roi_pct = mkMetric(
    roiSt,
    roiVal,
    'PERCENT',
    'PROJECTION_HORIZON',
    roiAssumptions,
    ['returns.initial_investment_inr', 'returns.projected_cash_flows[]'],
    returnsConf
  );

  // 11. irr_xirr_pct
  const xirrVal = datedFlows.length >= 2 ? computeXirrClient(datedFlows) : null;
  const irrAssumptions = ['Exact dated XIRR solving sum(CF_i / (1 + r)^((d_i - d_0)/365)) = 0'];
  if (signChanges >= 2) {
    irrAssumptions.push(`Multiple cash-flow sign changes (${signChanges}) detected: multiple XIRR roots may exist.`);
  }
  if (hasValidFollowOn) {
    irrAssumptions.push(
      followOnDateMs !== null
        ? 'Includes dated follow-on capital obligation (#60).'
        : 'Follow-on capital obligation (#60) is undated and excluded from XIRR timing.'
    );
  }
  let irrSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let irrStr: string | null = null;
  if (datedFlows.length >= 2) {
    if (xirrVal === null) {
      irrSt = 'INVALID_INPUTS';
      irrAssumptions.push('Non-convergent XIRR across cash-flow schedule.');
    } else {
      irrSt = 'COMPUTED';
      irrStr = roundStr(xirrVal);
    }
  }
  metrics.irr_xirr_pct = mkMetric(
    irrSt,
    irrStr,
    'PERCENT',
    'DATED_CASH_FLOWS',
    irrAssumptions,
    ['returns.initial_investment_inr', 'returns.valuation_date', 'returns.projected_cash_flows[]'],
    returnsConf
  );

  // 12. payback_period_years
  let pbSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let pbVal: string | null = null;
  if (datedFlows.length >= 2) {
    if (outflows <= 0) {
      pbSt = 'INVALID_INPUTS';
    } else {
      let cumulative = 0;
      let prevCum = 0;
      let prevMs = datedFlows[0].ms;
      const t0 = datedFlows[0].ms;
      let paybackYrs: number | null = null;
      const YEAR_MS = 365 * 86400000;
      for (const row of datedFlows) {
        prevCum = cumulative;
        cumulative += row.amount;
        if (prevCum < 0 && cumulative >= 0 && row.amount > 0) {
          const fraction = -prevCum / row.amount;
          const segYears = (row.ms - prevMs) / YEAR_MS;
          const baseYears = (prevMs - t0) / YEAR_MS;
          paybackYrs = baseYears + fraction * segYears;
          break;
        }
        prevMs = row.ms;
      }
      if (paybackYrs === null) pbSt = 'INVALID_INPUTS';
      else {
        pbSt = 'COMPUTED';
        pbVal = roundStr(paybackYrs);
      }
    }
  }
  const pbAssumptions = ['Linear time-interpolated cumulative break-even across dated cash flows'];
  if (hasValidFollowOn && followOnDateMs !== null) {
    pbAssumptions.push('Includes dated follow-on capital obligation (#60).');
  }
  metrics.payback_period_years = mkMetric(
    pbSt,
    pbVal,
    'YEARS',
    'PROJECTION_HORIZON',
    pbAssumptions,
    ['returns.initial_investment_inr', 'returns.projected_cash_flows[]'],
    returnsConf
  );

  // 13. npv_inr
  const discPct = parseNumeric(returns.discount_rate_pct);
  const anchorMs = valDateMs || (datedFlows[0] ? datedFlows[0].ms : null);
  const anchorDateStr = (valDateMs ? valDateStr : datedFlows[0]?.rawDate) || 'VALUATION_DATE';
  let npvSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let npvVal: string | null = null;
  if (discPct !== null && datedFlows.length > 0 && anchorMs !== null) {
    if (discPct <= -100) {
      npvSt = 'INVALID_INPUTS';
    } else {
      const r = discPct / 100;
      const YEAR_MS = 365 * 86400000;
      const npvNum = datedFlows.reduce(
        (sum, row) => sum + row.amount / Math.pow(1 + r, (row.ms - anchorMs) / YEAR_MS),
        0
      );
      npvSt = 'COMPUTED';
      npvVal = roundStr(npvNum);
    }
  }
  const npvAssumptions = ['Discounted sum of dated cash flows using analytical hurdle discount_rate_pct'];
  if (hasValidFollowOn && followOnDateMs !== null) {
    npvAssumptions.push('Includes dated follow-on capital obligation (#60).');
  }
  metrics.npv_inr = mkMetric(
    npvSt,
    npvVal,
    'INR',
    anchorDateStr,
    npvAssumptions,
    ['returns.discount_rate_pct', 'returns.projected_cash_flows[]'],
    returnsConf
  );

  // 14. remaining_capital_requirement_inr
  const capTarget = parseNumeric(params.capital_target);
  const capSecured = extractMoneyValue(capVal.capital_secured_inr, 'AUTHORIZED_INVESTOR');
  let remSt: MetricStatus = 'INSUFFICIENT_INPUTS';
  let remVal: string | null = null;
  if (capTarget !== null && capSecured.value !== null) {
    if (capTarget < 0 || capSecured.value < 0 || capSecured.value > capTarget) {
      remSt = 'INVALID_INPUTS';
    } else {
      remSt = 'COMPUTED';
      remVal = roundStr(capTarget - capSecured.value);
    }
  }
  metrics.remaining_capital_requirement_inr = mkMetric(
    remSt,
    remVal,
    'INR',
    'CURRENT_ROUND',
    ['Total Capital Target minus Capital Already Secured (#51)'],
    ['venture.capital_target', 'capital_and_valuation.capital_secured_inr'],
    inheritConfidentiality([capSecured.confidentiality], 'PUBLIC_SUMMARY')
  );

  return { schema_version: '2.0', metrics };
}

// ---------------------------------------------------------------------------
// Sprint D: Five Separate Readiness Indicators (Zero Composite Fake Score)
// ---------------------------------------------------------------------------

export interface NextActionRecommendation {
  title: string;
  target: string;
  reason: string;
  priority: 'HIGH' | 'MEDIUM' | 'INFO';
}

export interface FiveReadinessIndicators {
  applicable_profile_completeness: {
    completed_applicable: number;
    total_applicable: number;
    status_label: 'EMPTY' | 'IN_PROGRESS' | 'SUBSTANTIALLY_COMPLETE';
    missing_applicable_labels: string[];
  };
  financial_consistency: {
    checks_passed: number;
    total_checks: number;
    status: 'CONSISTENT' | 'NEEDS_ATTENTION' | 'INCOMPLETE';
    issues: string[];
  };
  evidence_readiness: {
    submitted_count: number;
    pending_count: number;
    continuity_risk_count: number;
    status: 'CLAIMS_SUBMITTED' | 'PARTIAL_PENDING' | 'NOT_STARTED';
    note: string;
  };
  independent_reviewer_verification: {
    verification_status: string;
    is_verified: boolean;
    diligence_brief_count: number;
    status_label: string;
    note: string;
  };
  submission_readiness: {
    ready_for_review: boolean;
    blockers: string[];
    recommended_next_actions: NextActionRecommendation[];
  };
}

/**
 * Compute all 5 separate readiness indicators across onboarding, venture record,
 * canonical structured tracks, evidence claims, and reviewer verification status.
 */
export function computeFiveReadinessIndicators(params: {
  venture?: {
    company_name?: string | null;
    sector?: string | null;
    stage?: string | null;
    location?: string | null;
    tag_line?: string | null;
    business_context?: string | null;
    capital_target?: number | null;
    proposed_arrangement?: string | null;
    verification_status?: string | null;
    venture_story?: Record<string, any> | null;
    operating_track_record?: Record<string, any> | null;
    growth_plan?: Record<string, any> | null;
    arrangement_details?: Record<string, any> | null;
    continuity_plan?: Record<string, any> | null;
    custom_answers?: Record<string, any> | null;
    due_diligence_findings?: Record<string, any> | null;
    diligence_brief?: Record<string, any> | null;
  } | null;
  founderProfile?: {
    role_archetype?: string | null;
    experience_years?: string | null;
    continuity_backup_plan?: string | null;
  } | null;
}): FiveReadinessIndicators {
  const v = params.venture;
  const fp = params.founderProfile;
  const track = v?.operating_track_record || {};
  const growth = v?.growth_plan || {};
  const drivers = growth.growth_drivers || {};
  const arr = v?.arrangement_details || {};
  const capVal = arr.capital_and_valuation || {};
  const returns = arr.returns || {};
  const pos = track.current_position || {};
  const periods: any[] = Array.isArray(track.annual_financials) ? track.annual_financials : [];
  const latest = periods[periods.length - 1] || {};
  const story = v?.venture_story || {};

  const applicableChecks: Array<{ label: string; done: boolean; target: string }> = [
    { label: 'Company Name, Sector, Stage & City', done: Boolean(v?.company_name && v?.sector && v?.stage && v?.location), target: 'PROFILE' },
    { label: 'Founder Role & Exact Years Experience', done: Boolean(fp?.role_archetype && fp?.experience_years), target: 'DISCOVERY' },
    { label: 'Executive Summary & 10-Section Narrative', done: Boolean(v?.business_context && story?.venture_overview), target: 'SECTIONS' },
    { label: 'Revenue & EBITDA Financial History (or Project Scope)', done: Boolean(v?.stage === 'PRE_REVENUE_PROJECT' ? story?.current_position : periods.length >= 1 && latest?.revenue_inr?.status === 'PROVIDED'), target: 'PROFILE' },
    { label: 'Current Balance Sheet Position (Assets, Liabilities, Debt)', done: Boolean(pos?.total_assets_inr?.status === 'PROVIDED' && pos?.total_liabilities_inr?.status === 'PROVIDED'), target: 'PROFILE' },
    { label: 'Growth Drivers, 3 Scenarios & Assumptions', done: Boolean(drivers?.scenarios?.base?.projected_incremental_revenue_inr !== undefined && drivers?.scenarios?.base?.projected_incremental_revenue_inr !== null), target: 'PROFILE' },
    { label: 'Capital Target, Secured Capital & Allocation Items', done: Boolean(Number(v?.capital_target || 0) >= 1000000 && Array.isArray(capVal?.capital_allocation_items) && capVal.capital_allocation_items.length > 0), target: 'PROFILE' },
    { label: 'Proposed Arrangement & Structured Term Block', done: Boolean(v?.proposed_arrangement), target: 'PROFILE' },
    { label: 'Return Model Inputs (Initial Outlay, Valuation Date, Hurdle Rate)', done: Boolean(returns?.initial_investment_inr && returns?.valuation_date && returns?.discount_rate_pct !== undefined && returns?.discount_rate_pct !== null), target: 'PROFILE' },
    { label: 'Continuity Plan, Governance & Key Risks', done: Boolean(fp?.continuity_backup_plan || v?.continuity_plan?.backup_operator), target: 'PROFILE' },
  ];

  const completedApplicable = applicableChecks.filter((c) => c.done).length;
  const missingApplicable = applicableChecks.filter((c) => !c.done);
  const compLabel =
    completedApplicable === 0
      ? 'EMPTY'
      : completedApplicable >= 8
        ? 'SUBSTANTIALLY_COMPLETE'
        : 'IN_PROGRESS';

  // 2. Financial consistency
  const consistencyIssues: string[] = [];
  let totalChecks = 0;
  let checksPassed = 0;

  if (Number(v?.capital_target || 0) > 0 && Array.isArray(capVal.capital_allocation_items) && capVal.capital_allocation_items.length > 0) {
    totalChecks++;
    const contig = Number(capVal.contingency_allocation_inr?.value || 0);
    const allocCheck = validateAllocationNoDoubleCount(
      Number(v?.capital_target || 0),
      capVal.capital_allocation_items.map((x: any) => ({
        item: String(x.item || ''),
        category: String(x.category || ''),
        amount_inr: Number(x.amount_inr || 0),
      })),
      contig
    );
    if (allocCheck.valid) checksPassed++;
    else if (allocCheck.error) consistencyIssues.push(allocCheck.error);
  }

  if (drivers.scenarios?.base || drivers.scenarios?.optimistic || drivers.scenarios?.downside) {
    totalChecks++;
    const sc = validateGrowthScenariosClient({
      baseIncrementalRev: parseNumeric(drivers.scenarios?.base?.projected_incremental_revenue_inr),
      optimisticIncrementalRev: parseNumeric(drivers.scenarios?.optimistic?.projected_incremental_revenue_inr),
      downsideIncrementalRev: parseNumeric(drivers.scenarios?.downside?.projected_incremental_revenue_inr),
    });
    if (sc.valid) checksPassed++;
    else if (sc.error) consistencyIssues.push(sc.error);
  }

  const assetsVal = parseNumeric(pos.total_assets_inr?.value);
  const liabsVal = parseNumeric(pos.total_liabilities_inr?.value);
  const reportedEq = parseNumeric(pos.shareholders_equity_inr?.value);
  if (assetsVal !== null && liabsVal !== null && reportedEq !== null) {
    totalChecks++;
    const derivedEq = assetsVal - liabsVal;
    if (Math.abs(reportedEq - derivedEq) <= 1) checksPassed++;
    else {
      consistencyIssues.push(
        `Balance sheet equation mismatch: Assets - Liabilities is ₹${derivedEq.toLocaleString('en-IN')} vs reported Equity ₹${reportedEq.toLocaleString('en-IN')}.`
      );
    }
  }

  if (periods.length > 0 && latest?.interest_expense_inr?.status === 'NOT_APPLICABLE') {
    totalChecks++;
    if (latest.had_historical_borrowings === false && String(latest.interest_expense_inr?.na_reason || '').trim().length >= 10) {
      checksPassed++;
    } else {
      consistencyIssues.push(
        'Historical interest expense (#15) marked N/A requires confirming zero historical borrowings and entering an explanation (>= 10 chars).'
      );
    }
  }

  const topCust = track.top_customers_summary || {};
  if (topCust.is_fragmented_b2c !== undefined || topCust.top_1_pct !== undefined) {
    totalChecks++;
    const custCheck = validateCustomerConcentrationProof(
      Boolean(topCust.is_fragmented_b2c),
      Boolean(topCust.has_customer_volume_proof),
      parseNumeric(topCust.top_1_pct),
      parseNumeric(topCust.top_5_pct)
    );
    if (custCheck.valid) checksPassed++;
    else if (custCheck.error) consistencyIssues.push(custCheck.error);
  }

  const finStatus =
    totalChecks === 0 ? 'INCOMPLETE' : consistencyIssues.length === 0 ? 'CONSISTENT' : 'NEEDS_ATTENTION';

  // 3. Evidence readiness (never self-claims reviewer VERIFIED)
  const claims = extractFounderEvidenceClaims(v || null);
  const submittedCount = claims.filter((c) => c.status !== 'UNRESOLVED_CHECK').length;
  const pendingCount = claims.filter((c) => c.status === 'UNRESOLVED_CHECK').length;
  const continuityRiskCount = evaluateContinuityGovernanceRisk(
    fp?.continuity_backup_plan || v?.continuity_plan?.backup_operator || null
  ).needsRiskRegisterEntry
    ? 1
    : 0;
  const evStatus =
    claims.length === 0
      ? 'NOT_STARTED'
      : pendingCount === 0
        ? 'CLAIMS_SUBMITTED'
        : 'PARTIAL_PENDING';
  const evNote =
    claims.length === 0
      ? 'No founder documentary claims added yet. Claims remain founder-submitted until platform reviewers audit source proofs.'
      : `${submittedCount} claim(s) prepared for review${pendingCount > 0 ? `, ${pendingCount} pending documentary proof` : ''}.`;

  // 4. Independent Reviewer Verification (platform-controlled)
  const rawVerStatus = String(v?.verification_status || 'DRAFT');
  const briefCount = v?.diligence_brief
    ? Object.values(v.diligence_brief).filter((x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x)).length
    : 0;
  const reviewerNote =
    rawVerStatus === 'VERIFIED'
      ? 'Platform reviewer verification completed. Substantive venture edits will revert status to UNDER_REVIEW until re-checked.'
      : rawVerStatus === 'PARTIALLY_VERIFIED'
        ? 'Platform reviewer has partially checked dossier sections; remaining items await independent diligence.'
        : rawVerStatus === 'UNDER_REVIEW'
          ? 'Submitted for platform reviewer diligence. Reviewer findings remain read-only for founders.'
          : 'Draft venture record — awaiting submission for independent platform verification.';

  // 5. Submission readiness & prioritized actions
  const blockers: string[] = [];
  if (!v) blockers.push('No active venture profile created yet.');
  if (v && (!v.company_name || !v.sector || !v.location || !v.capital_target || Number(v.capital_target) <= 0)) {
    blockers.push('Core venture identity and valid capital target (> ₹0) are required.');
  }
  consistencyIssues.forEach((issue) => blockers.push(issue));
  if (claims.length === 0 && v) {
    blockers.push('Add at least one documentary evidence claim before requesting formal diligence review.');
  }

  const nextActions: NextActionRecommendation[] = [];
  if (!v) {
    nextActions.push({
      title: 'Complete Onboarding or Launch Story Builder',
      target: 'BUILDER',
      reason: 'Create your canonical venture record without placeholder data.',
      priority: 'HIGH',
    });
  } else {
    for (const issue of consistencyIssues) {
      nextActions.push({
        title: 'Resolve Financial Validation Issue',
        target: 'PROFILE',
        reason: issue,
        priority: 'HIGH',
      });
    }
    if (claims.length === 0) {
      nextActions.push({
        title: 'Attach Founder Evidence Claims',
        target: 'EVIDENCE',
        reason: 'Document primary financial and customer proofs for reviewer diligence.',
        priority: 'HIGH',
      });
    }
    if (continuityRiskCount > 0) {
      nextActions.push({
        title: 'Document Key-Person Mitigation in Risk Register',
        target: 'PROFILE',
        reason: 'Continuity is currently marked as no backup; outline operational mitigation steps.',
        priority: 'MEDIUM',
      });
    }
    for (const item of missingApplicable.slice(0, 3)) {
      nextActions.push({
        title: `Complete ${item.label}`,
        target: item.target,
        reason: 'Required for complete investor dossier coverage.',
        priority: 'MEDIUM',
      });
    }
  }

  return {
    applicable_profile_completeness: {
      completed_applicable: completedApplicable,
      total_applicable: applicableChecks.length,
      status_label: compLabel,
      missing_applicable_labels: missingApplicable.map((m) => m.label),
    },
    financial_consistency: {
      checks_passed: checksPassed,
      total_checks: totalChecks,
      status: finStatus,
      issues: consistencyIssues,
    },
    evidence_readiness: {
      submitted_count: submittedCount,
      pending_count: pendingCount,
      continuity_risk_count: continuityRiskCount,
      status: evStatus,
      note: evNote,
    },
    independent_reviewer_verification: {
      verification_status: rawVerStatus,
      is_verified: rawVerStatus === 'VERIFIED',
      diligence_brief_count: briefCount,
      status_label: rawVerStatus,
      note: reviewerNote,
    },
    submission_readiness: {
      ready_for_review: Boolean(v) && blockers.length === 0,
      blockers,
      recommended_next_actions: nextActions,
    },
  };
}

// ---------------------------------------------------------------------------
// Standing Working Capital Helper (#28) & Authoritative 10-Section Sync
// ---------------------------------------------------------------------------

export function deriveStandingWorkingCapital(params: {
  currentAssetsInr: number | null;
  currentLiabilitiesInr: number | null;
}): number | null {
  const { currentAssetsInr, currentLiabilitiesInr } = params;
  if (currentAssetsInr === null || currentLiabilitiesInr === null) return null;
  return Number((currentAssetsInr - currentLiabilitiesInr).toFixed(2));
}

export const STANDARD_SECTION_KEYS = [
  'venture_overview',
  'current_position',
  'opportunity',
  'capital_requirement',
  'use_of_capital',
  'investment_proposal',
  'execution_capability',
  'risks_and_dependencies',
  'investor_participation',
  'evidence_and_next_steps',
] as const;

export type StandardSectionKey = (typeof STANDARD_SECTION_KEYS)[number];

export const STANDARD_SECTION_META: Array<{
  key: StandardSectionKey;
  num: string;
  title: string;
  tag: string;
}> = [
  { key: 'venture_overview', num: '01', title: 'Venture Overview', tag: 'Business Context & Entity' },
  { key: 'current_position', num: '02', title: 'Current Position', tag: 'Historical Financials & Position' },
  { key: 'opportunity', num: '03', title: 'Opportunity', tag: 'Market Demand & Growth Scenarios' },
  { key: 'capital_requirement', num: '04', title: 'Capital Requirement', tag: 'Target, Ownership & Capital Mix' },
  { key: 'use_of_capital', num: '05', title: 'Use of Capital', tag: 'Allocation, Contingency & Milestones' },
  { key: 'investment_proposal', num: '06', title: 'Investment Proposal', tag: 'Arrangement, Payouts & Exit' },
  { key: 'execution_capability', num: '07', title: 'Execution Capability', tag: 'Promoters, Team & Continuity' },
  { key: 'risks_and_dependencies', num: '08', title: 'Risks & Dependencies', tag: 'Risk Register, Legal & Approvals' },
  { key: 'investor_participation', num: '09', title: 'Investor Participation', tag: 'MIS Cadence, Audit & Governance' },
  { key: 'evidence_and_next_steps', num: '10', title: 'Evidence & Next Steps', tag: 'Submitted Proof Claims' },
];

const NARRATIVE_MARKER = '\n\nFounder Additional Narrative:\n';

function formatSafeINR(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)} Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)} L`;
  return `${sign}₹${abs.toLocaleString('en-IN')}`;
}

function isSummaryVisibleConfidentiality(conf: unknown): boolean {
  const c = String(conf || 'AUTHORIZED_INVESTOR').toUpperCase();
  return c === 'PUBLIC_SUMMARY' || c === 'AUTHORIZED_INVESTOR';
}

function formatConfidentialMoneySummary(fieldObj: any, label: string): { text: string | null; masked: boolean } {
  if (!fieldObj || typeof fieldObj !== 'object') return { text: null, masked: false };
  if (fieldObj.status === 'NOT_APPLICABLE') {
    return { text: `${label}: Not applicable${fieldObj.na_reason ? ` (${fieldObj.na_reason})` : ''}`, masked: false };
  }
  if (fieldObj.status !== 'PROVIDED' || fieldObj.value === null || fieldObj.value === undefined) {
    return { text: null, masked: false };
  }
  if (!isSummaryVisibleConfidentiality(fieldObj.confidentiality)) {
    return { text: `${label}: Disclosed Post-Consent`, masked: true };
  }
  const num = parseNumeric(fieldObj.value);
  if (num === null) return { text: null, masked: false };
  return { text: `${label}: ${formatSafeINR(num)}`, masked: false };
}

export function extractFounderNarrativePart(rawSectionValue: string | undefined, explicitNote?: string): string {
  if (typeof explicitNote === 'string' && explicitNote.trim()) {
    return explicitNote.trim();
  }
  const raw = String(rawSectionValue || '').trim();
  if (!raw) return '';
  const idx = raw.indexOf(NARRATIVE_MARKER);
  if (idx >= 0) {
    return raw.slice(idx + NARRATIVE_MARKER.length).trim();
  }
  return '';
}

export function composePersistedSectionText(structuredSummary: string, founderNarrative: string): string {
  const cleanSummary = String(structuredSummary || '').trim();
  const cleanNarrative = String(founderNarrative || '').trim();
  if (!cleanNarrative) return cleanSummary;
  if (!cleanSummary) return `${NARRATIVE_MARKER.trimStart()}${cleanNarrative}`;
  return `${cleanSummary}${NARRATIVE_MARKER}${cleanNarrative}`;
}

export interface AuthoritativeDossierSyncResult {
  structured_summaries: Record<StandardSectionKey, string>;
  founder_narratives: Record<StandardSectionKey, string>;
  composed_sections: Record<StandardSectionKey, string>;
  masked_fields_by_section: Record<StandardSectionKey, string[]>;
}

/**
 * Deterministically synchronize all 10 standardized dossier sections from
 * authoritative structured Venture/Founder state without silently overwriting
 * independent Founder narratives or leaking POST_CONSENT/RESTRICTED values.
 */
export function buildAuthoritativeDossierSections(params: {
  venture: Record<string, any> | null | undefined;
  founderProfile?: Record<string, any> | null | undefined;
}): AuthoritativeDossierSyncResult {
  const v = params.venture || {};
  const fp = params.founderProfile || {};
  const track = v.operating_track_record || {};
  const periods: any[] = Array.isArray(track.annual_financials) ? track.annual_financials : [];
  const latestFin = periods[periods.length - 1] || {};
  const pos = track.current_position || {};
  const growth = v.growth_plan || {};
  const market = growth.market_model || {};
  const drivers = growth.growth_drivers || {};
  const scenarios = drivers.scenarios || {};
  const arr = v.arrangement_details || {};
  const capVal = arr.capital_and_valuation || {};
  const returns = arr.returns || {};
  const cont = v.continuity_plan || {};
  const gov = cont.founder_governance || {};
  const story = v.venture_story || {};
  const gre = story.governance_risk_exit || {};
  const savedNarratives: Record<string, string> = story.founder_narratives || {};
  const claims = extractFounderEvidenceClaims({
    custom_answers: v.custom_answers || {},
    due_diligence_findings: v.due_diligence_findings || {},
  });

  const masked: Record<StandardSectionKey, string[]> = {
    venture_overview: [],
    current_position: [],
    opportunity: [],
    capital_requirement: [],
    use_of_capital: [],
    investment_proposal: [],
    execution_capability: [],
    risks_and_dependencies: [],
    investor_participation: [],
    evidence_and_next_steps: [],
  };

  // 01. Venture Overview (never emits POST_CONSENT CIN/LLPIN/GSTIN)
  const entityMeta = v.custom_answers?.entity_metadata || {};
  if (entityMeta.cin_llpin || entityMeta.gstin) {
    masked.venture_overview.push('CIN/LLPIN & GSTIN kept Post-Consent');
  }
  const overviewParts = [
    v.company_name
      ? `${v.company_name} operates in ${v.sector || 'specified sector'} at ${v.location || 'location pending'} (${v.stage || 'stage pending'}).`
      : 'Venture name and operating classification pending.',
    entityMeta.legal_entity_type || entityMeta.incorporation_year
      ? `Entity: ${entityMeta.legal_entity_type || 'Unspecified'}${entityMeta.incorporation_year ? ` (Est. ${entityMeta.incorporation_year})` : ''}.`
      : '',
    v.business_context ? String(v.business_context).trim() : '',
  ].filter(Boolean);

  // 02. Current Position (privacy-aware: masks POST_CONSENT / RESTRICTED figures)
  const posParts: string[] = [];
  if (track.operating_history_summary) posParts.push(String(track.operating_history_summary).trim());
  const revSum = formatConfidentialMoneySummary(latestFin.revenue_inr, `Latest ${latestFin.period || 'Period'} Revenue`);
  if (revSum.text) posParts.push(revSum.text);
  if (revSum.masked) masked.current_position.push('annual_financials.revenue_inr');
  const ebitdaSum = formatConfidentialMoneySummary(latestFin.ebitda_inr, 'EBITDA');
  if (ebitdaSum.text) posParts.push(ebitdaSum.text);
  if (ebitdaSum.masked) masked.current_position.push('annual_financials.ebitda_inr');

  const sensitivePosKeys = [
    ['net_profit_inr', latestFin.net_profit_inr],
    ['total_debt_inr', pos.total_debt_inr],
    ['shareholders_equity_inr', pos.shareholders_equity_inr],
    ['cash_and_equivalents_inr', pos.cash_and_equivalents_inr],
    ['working_capital_requirement_inr', pos.working_capital_requirement_inr],
  ] as const;
  const anyMaskedPos = sensitivePosKeys.some(([, obj]) => obj && obj.status === 'PROVIDED' && !isSummaryVisibleConfidentiality(obj.confidentiality));
  if (anyMaskedPos) {
    masked.current_position.push('Balance sheet / Net Profit / Debt / Working Capital');
    posParts.push('Detailed balance sheet, debt, net profit, and working capital figures: Disclosed post-consent.');
  }
  const prodLines: any[] = Array.isArray(market.revenue_breakdown) ? market.revenue_breakdown : [];
  if (prodLines.length > 0) {
    posParts.push(`Revenue streams: ${prodLines.map((p) => p.name).filter(Boolean).join(', ')}`);
  }
  const cust = market.customer_concentration || track.top_customers_summary || {};
  if (cust.is_fragmented_b2c) {
    posParts.push('Customer base: Fragmented B2C retail');
  } else if (cust.top_1_pct !== undefined && cust.top_1_pct !== null) {
    posParts.push('Customer concentration metrics recorded (detailed split Post-Consent)');
  }
  const contingent = pos.contingent_liabilities || {};
  if (contingent.has_contingent_liabilities === true) {
    masked.current_position.push('contingent_liabilities');
    posParts.push('Contingent liabilities disclosed (Post-Consent).');
  } else if (contingent.has_contingent_liabilities === false) {
    posParts.push('Off-balance-sheet contingent liabilities: Confirmed none.');
  }

  // 03. Opportunity
  const utilPct = deriveCapacityUtilizationPct(
    parseNumeric(drivers.current_volume?.value ?? drivers.current_volume),
    parseNumeric(drivers.current_capacity?.value ?? drivers.current_capacity)
  );
  const samObj = market.estimated_market_demand || {};
  const samSum = formatConfidentialMoneySummary(samObj.sam_inr, 'Serviceable Market (SAM)');
  const compList: any[] = Array.isArray(market.major_competitors) ? market.major_competitors : [];
  const moatsList: string[] = Array.isArray(market.competitive_advantages) ? market.competitive_advantages : [];
  const oppParts: string[] = [];
  if (fp.three_year_goal) oppParts.push(`3-year objective: ${fp.three_year_goal}.`);
  if (scenarios.base?.projected_incremental_revenue_inr !== undefined && scenarios.base?.projected_incremental_revenue_inr !== null) {
    oppParts.push(
      `Scenarios (${drivers.forecast_period_months || 12}m): Downside ${
        scenarios.downside?.projected_incremental_revenue_inr !== undefined && scenarios.downside?.projected_incremental_revenue_inr !== null
          ? formatSafeINR(Number(scenarios.downside.projected_incremental_revenue_inr))
          : 'TBD'
      } / Base ${formatSafeINR(Number(scenarios.base.projected_incremental_revenue_inr))} / Optimistic ${
        scenarios.optimistic?.projected_incremental_revenue_inr !== undefined && scenarios.optimistic?.projected_incremental_revenue_inr !== null
          ? formatSafeINR(Number(scenarios.optimistic.projected_incremental_revenue_inr))
          : 'TBD'
      }.`
    );
  }
  if (utilPct !== null) oppParts.push(`Current capacity utilization: ${utilPct}%.`);
  if (samSum.text) oppParts.push(samSum.text);
  if (compList.length > 0) oppParts.push(`Competitors benchmarked: ${compList.map((c) => c.name).filter(Boolean).join(', ')}.`);
  if (moatsList.length > 0) oppParts.push(`Moats: ${moatsList.join(', ')}.`);
  if (Array.isArray(drivers.assumptions) && drivers.assumptions.length > 0) {
    oppParts.push(`Assumptions: ${drivers.assumptions.join('; ')}`);
  }

  // 04. Capital Requirement
  const capTargetNum = parseNumeric(v.capital_target);
  const capSecuredField = formatConfidentialMoneySummary(capVal.capital_secured_inr, 'Capital secured');
  const mvfField = formatConfidentialMoneySummary(capVal.minimum_viable_funding_inr, 'Minimum viable funding');
  const persCapField = formatConfidentialMoneySummary(gov.personal_capital_invested_inr, 'Promoter skin-in-game');
  const followOn = returns.additional_capital_obligations || {};
  const capReqParts: string[] = [];
  if (capTargetNum !== null && capTargetNum > 0) {
    capReqParts.push(`Total target raise: ${formatSafeINR(capTargetNum)}.`);
  }
  if (capSecuredField.text) capReqParts.push(`${capSecuredField.text}.`);
  if (capSecuredField.masked) masked.capital_requirement.push('capital_secured_inr');
  if (mvfField.text) capReqParts.push(`${mvfField.text}.`);
  if (persCapField.text) capReqParts.push(`${persCapField.text}.`);
  if (persCapField.masked) masked.capital_requirement.push('personal_capital_invested_inr');
  if (gov.founder_ownership_pct !== undefined && gov.founder_ownership_pct !== null) {
    capReqParts.push(`Founder pre-round ownership: ${gov.founder_ownership_pct}%.`);
  }
  if (followOn.has_obligations === true) {
    capReqParts.push('Additional follow-on capital obligations disclosed.');
  } else if (followOn.has_obligations === false) {
    capReqParts.push('Zero mandatory follow-on capital obligations.');
  }

  // 05. Use of Capital
  const allocItems: any[] = Array.isArray(capVal.capital_allocation_items) ? capVal.capital_allocation_items : [];
  const contingencyField = formatConfidentialMoneySummary(capVal.contingency_allocation_inr, 'Dedicated Contingency (#57)');
  const milestones: any[] = Array.isArray(capVal.deployment_milestones) ? capVal.deployment_milestones : [];
  const useParts: string[] = [];
  if (allocItems.length > 0) {
    useParts.push(
      allocItems
        .map((a) => `${a.item || a.category}: ${a.amount_inr !== null && a.amount_inr !== undefined ? formatSafeINR(Number(a.amount_inr)) : 'TBD'}`)
        .join('; ')
    );
  }
  if (contingencyField.text) useParts.push(contingencyField.text);
  if (capVal.deployment_timeline_months) useParts.push(`Deployment window: ${capVal.deployment_timeline_months} months.`);
  if (capVal.partial_funding_strategy) useParts.push(`MVF partial close plan: ${capVal.partial_funding_strategy}`);
  if (milestones.length > 0) useParts.push(`${milestones.length} capital release milestone(s) configured.`);

  // 06. Investment Proposal
  const sources: string[] = Array.isArray(returns.expected_payment_sources) ? returns.expected_payment_sources : [];
  const propParts: string[] = [
    `Arrangement: ${String(v.proposed_arrangement || 'PENDING').replace(/_/g, ' ')}.`,
    arr.payout_frequency ? `Cash payout cadence: ${arr.payout_frequency}.` : '',
    sources.length ? `Payment sources: ${sources.join(', ')}.` : '',
    arr.holding_period_months ? `Holding period: ${arr.holding_period_months} months.` : '',
    returns.return_assumptions ? `Return basis: ${returns.return_assumptions}` : '',
    gre.proposed_exit_mechanism ? `Exit route: ${gre.proposed_exit_mechanism}.` : '',
    gre.exit_conditions_and_dependencies ? `Exit conditions: ${gre.exit_conditions_and_dependencies}` : '',
  ].filter(Boolean);

  // 07. Execution Capability
  const execItems: any[] = Array.isArray(gov.execution_history?.items) ? gov.execution_history.items : [];
  const mgmt = gov.management_team || {};
  const mgmtMembers: any[] = Array.isArray(mgmt.members) ? mgmt.members : [];
  const succ = gov.succession_plan || {};
  const execParts: string[] = [
    `${fp.role_archetype || 'Promoter'}${fp.experience_years ? ` (${fp.experience_years} yrs domain experience)` : ''}.`,
    execItems.length > 0
      ? `Prior ventures/projects (${execItems.length}): ${execItems.map((x) => `${x.project_or_business} (${x.role})`).join('; ')}.`
      : gov.execution_history?.no_prior_history_na_reason
        ? `Prior execution N/A: ${gov.execution_history.no_prior_history_na_reason}.`
        : '',
    mgmt.is_solo_operator
      ? 'Management structure: Solo promoter operator.'
      : mgmtMembers.length > 0
        ? `Core management (${mgmtMembers.length}): ${mgmtMembers.map((m) => `${m.name || 'Role TBD'} - ${m.role}`).join(', ')}.`
        : '',
    succ.interim_operator
      ? `Continuity protocol: Interim lead ${succ.interim_operator}${succ.transition_horizon_months ? ` (${succ.transition_horizon_months}m)` : ''}.`
      : fp.continuity_backup_plan
        ? `Continuity: ${fp.continuity_backup_plan}.`
        : '',
  ].filter(Boolean);

  // 08. Risks & Dependencies (never leaks POST_CONSENT litigation particulars)
  const risks: any[] = Array.isArray(gre.risk_register) ? gre.risk_register : [];
  const permits: any[] = Array.isArray(gre.pending_regulatory_approvals) ? gre.pending_regulatory_approvals : [];
  const legal = gre.legal_disputes || {};
  const riskParts: string[] = [];
  if (risks.length > 0) {
    riskParts.push(
      risks
        .map((r) => `${r.category} [${r.severity || 'MEDIUM'}/${r.likelihood || 'MEDIUM'}]: ${r.description} (Mitigation: ${r.mitigation || 'Pending'})`)
        .join(' | ')
    );
  }
  if (permits.length > 0) {
    riskParts.push(`Permits/Licenses: ${permits.map((p) => `${p.permit_name} [${p.status}]`).join(', ')}.`);
  }
  if (legal.pending_litigation === true) {
    masked.risks_and_dependencies.push('legal_disputes.details (POST_CONSENT)');
    riskParts.push('Pending/threatened litigation disclosed (particulars restricted Post-Consent).');
  } else if (legal.pending_litigation === false) {
    riskParts.push('Legal disputes: Confirmed none pending.');
  }

  // 09. Investor Participation
  const rights = gre.info_access_rights || {};
  const partParts: string[] = [
    `Involvement preference: ${fp.investor_involvement_pref || 'TBD'}.`,
    `MIS update cadence: ${fp.update_cadence || gre.investor_reporting_frequency || 'TBD'}.`,
    rights.audit_status ? `Audit status: ${rights.audit_status}.` : '',
    rights.decision_veto_boundaries ? `Governance boundaries: ${rights.decision_veto_boundaries}.` : '',
    gre.dispute_resolution_mechanism ? `Dispute resolution: ${gre.dispute_resolution_mechanism}.` : '',
  ].filter(Boolean);

  // 10. Evidence & Next Steps (strictly redacts POST_CONSENT / RESTRICTED_REVIEWER claims in public summary)
  const visibleClaims = claims.filter((c) => isSummaryVisibleConfidentiality(c.confidentiality_level));
  const restrictedClaimsCount = claims.length - visibleClaims.length;
  if (restrictedClaimsCount > 0) {
    masked.evidence_and_next_steps.push(`${restrictedClaimsCount} Post-Consent/Restricted evidence claim(s)`);
  }
  const evParts: string[] = [];
  if (visibleClaims.length > 0) {
    evParts.push(
      visibleClaims
        .map((c) => `${c.label} [${c.status === 'UNRESOLVED_CHECK' ? 'Pending Proof' : 'Founder-Submitted'}]`)
        .join('; ')
    );
  }
  if (restrictedClaimsCount > 0) {
    evParts.push(`${restrictedClaimsCount} additional confidential evidence claim(s) gated Post-Consent / Reviewer.`);
  }

  const structured_summaries: Record<StandardSectionKey, string> = {
    venture_overview: overviewParts.join(' ') || 'Pending core classification & overview in Step 1.',
    current_position: posParts.join(' · ') || 'Pending historical financial & balance sheet inputs in Step 2.',
    opportunity: oppParts.join(' ') || 'Pending market sizing & growth drivers in Step 4.',
    capital_requirement: capReqParts.join(' ') || 'Pending capital structure & ownership details in Step 3 / Step 5.',
    use_of_capital: useParts.join(' ') || 'Pending allocation & deployment plan in Step 5.',
    investment_proposal: propParts.join(' ') || 'Pending arrangement terms & exit structure in Step 3.',
    execution_capability: execParts.join(' ') || 'Pending execution history, management & continuity plan in Step 2 / Step 6.',
    risks_and_dependencies: riskParts.join(' ') || 'Pending risk register, permits & legal disclosures in Step 6.',
    investor_participation: partParts.join(' ') || 'Pending MIS cadence & governance boundaries in Onboarding / Step 6.',
    evidence_and_next_steps: evParts.join(' ') || 'No founder documentary claims submitted yet (verification remains platform-controlled).',
  };

  const founder_narratives = {} as Record<StandardSectionKey, string>;
  const composed_sections = {} as Record<StandardSectionKey, string>;
  for (const key of STANDARD_SECTION_KEYS) {
    const preserved = extractFounderNarrativePart(story[key], savedNarratives[key]);
    founder_narratives[key] = preserved;
    composed_sections[key] = composePersistedSectionText(structured_summaries[key], preserved);
  }

  return {
    structured_summaries,
    founder_narratives,
    composed_sections,
    masked_fields_by_section: masked,
  };
}



import { ALL_SEED_VENTURES } from '../../features/venture/universal/__fixtures__/seedVentures';
import type { MatchCase, RecommendedVentureMatch, VentureDetail } from '../types/nivesha';
import { filterDistinctMatchUpdates } from '../pages/dashboard/UpdatesSection';
import {
  deduplicateMatchCasesByVenture,
  selectAuthoritativeRecommendedVentures,
} from '../pages/investor/InvestorShared';
import {
  DEFAULT_MEETING_TEMPLATES,
  FILM_V2_9Q_TEMPLATE,
  GENERAL_ENTERPRISE_V2_TEMPLATE,
  REAL_ESTATE_V2_9Q_TEMPLATE,
  selectV2TemplateForVenture,
} from '../data/meetingTemplates';
import {
  detectTranscriptVentureMismatch,
  extractStructuredDraftFromSource,
  parseIndianCurrencyAmount,
} from './adminCopilotEngine';
import {
  getFieldVisibilityPolicy,
  sanitizeVentureForInvestorView,
} from './fieldVisibilityPolicy';
import {
  buildCanonicalV2QuestionAnswers,
  buildVenturePatchFromQuestionEdit,
  editableField,
} from './v2TemplateQa';
import { formatINR } from './formatters';
import {
  detectVentureCategory,
  extractArrangementTermsRows,
  extractCanonicalPendingClarifications,
  extractCapitalAlreadyInvested,
  extractGrowthProjectionRows,
  extractHistoricalPerformanceRows,
  extractIndustrySpecificRows,
  extractSupportingDocuments,
  extractTargetCustomers,
  formatFounderExperience,
} from './ventureMapping';

function expect(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Mapping assertion failed: ${message}`);
  }
}

function baseVenture(overrides: Partial<VentureDetail>): VentureDetail {
  return {
    id: 'ven-test',
    founder_id: 'f-1',
    founder_name: 'Test Founder',
    founder_identity_visible: true,
    company_name: 'Test Co',
    tag_line: 'Summary',
    business_context: 'Context',
    sector: 'OTHER',
    location: 'Bengaluru',
    stage: 'Operating',
    capital_target: 2000000,
    currency: 'INR',
    capital_structures: [],
    verification_status: 'UNDER_REVIEW',
    traction_metrics: [],
    created_at: '2026-12-01T00:00:00Z',
    proposed_arrangement: 'LOAN',
    arrangement_details: {},
    operating_track_record: {},
    growth_plan: {},
    continuity_plan: {},
    due_diligence_findings: {},
    missing_information: [],
    venture_story: {},
    diligence_brief: {},
    custom_answers: {},
    version: 1,
    ...overrides,
  };
}

// 1. Film Production (Garuda)
const filmVenture = baseVenture({
  sector: 'Film / Entertainment',
  capital_target: 60000000,
  arrangement_details: {
    structure_name: 'Fractional Equity Participation with Screen Credits',
    total_budget: 120000000,
    unit_price: 2500000,
    total_units: 24,
    calculated_budget_contribution: '50.0% of ₹12 Cr total production budget',
    calculation_note: '50% funding contribution does NOT equate to 50% film IP ownership.',
    credit_tiers: [
      { tier: 'Associate Producer', min_investment: '₹25 Lakhs (1 Unit)' },
      { tier: 'Producer', min_investment: '₹2 Crores (8 Units)' },
    ],
    waterfall_recovery_order: '1. P&A costs -> 2. Investor Principal Recoupment (First Out)',
  },
  operating_track_record: {
    past_projects: '2 Feature Films delivered',
    declared_box_office_multipliers: '5x to 7x for comparable category films (Hanu-Man, Karthikeya 2)',
    declared_box_office_label: 'Historical Industry Benchmark (Not a Guaranteed Return)',
    distribution_loi: '2 LOIs',
  },
  growth_plan: { theatrical_release_window: 'Q4 2027', satellite_ott_strategy: 'Zee5 & Prime' },
  due_diligence_findings: {
    crew_credentials: { status: 'VERIFIED', finding: 'Contracts signed' },
  },
  custom_answers: { business_type: 'FILM_ENTERTAINMENT' },
});
expect(detectVentureCategory(filmVenture) === 'Film Production', 'film category');
expect(extractCapitalAlreadyInvested(filmVenture).startsWith('₹6 Cr'), 'film promoter capital');
const filmInd = extractIndustrySpecificRows(filmVenture);
expect(filmInd.some((r) => r.value.includes('24 fractional units')), 'film participation structure');
expect(
  filmInd.some((r) => r.label === 'Peer Box Office Benchmark' && r.value.includes('Historical Industry Benchmark')),
  'film peer multiplier benchmark warning preserved',
);
const filmTerms = extractArrangementTermsRows(filmVenture);
expect(filmTerms.some((t) => t.label === 'Recovery Waterfall'), 'film waterfall extracted');
expect(filmTerms.some((t) => t.label === 'Producer Credit Tiers' && t.value.includes('Associate Producer')), 'film credit tiers extracted');
expect(filmTerms.some((t) => t.label === 'Participation & IP Note'), 'film IP note extracted');
const filmGrowth = extractGrowthProjectionRows(filmVenture);
expect(filmGrowth.length === 2 && filmGrowth.some((g) => g.label.includes('OTT')), 'film projections & OTT acronym');
expect(extractSupportingDocuments(filmVenture).length === 1, 'film supporting diligence records');

// 2. Manufacturing Debt (Apex)
const debtVenture = baseVenture({
  sector: 'Manufacturing / Industrial',
  capital_target: 2500000,
  arrangement_details: {
    structure_name: 'Secured Short-Term Debt with Immovable Collateral',
    interest_rate: '18.0% per annum',
    calculation_basis: 'Annual simple interest calculated monthly on principal (₹37,500 monthly interest payout).',
    tenure_months: 18,
    total_interest_payable: 675000,
    collateral_offered: '3 BHK flat',
    collateral_valuation: 11500000,
    collateral_coverage_ratio: '4.6x',
    equity_conversion_fallback: '10% conversion',
  },
  operating_track_record: {
    annual_turnover: '₹3.85 Crores',
    existing_bank_debt: '₹45 Lakhs OD',
    primary_clients: 'HAL, BEML',
  },
  growth_plan: {
    confirmed_purchase_orders: '₹68 Lakhs in active purchase orders from defense public sector undertakings',
    repayment_source: 'Designated escrow account mapped to HAL invoice discounting and direct collections',
  },
});
expect(detectVentureCategory(debtVenture) === 'Manufacturing', 'manufacturing category');
expect(extractTargetCustomers(debtVenture) === 'HAL, BEML', 'debt primary clients');
const debtHist = extractHistoricalPerformanceRows(debtVenture);
expect(
  debtHist.length === 3 && debtHist.some((r) => r.label === 'Confirmed Purchase Orders' && r.value.includes('₹68 Lakhs')),
  'debt confirmed POs mapped as evidence-supported performance instead of projection',
);
const debtTerms = extractArrangementTermsRows(debtVenture);
expect(debtTerms.some((t) => t.value === '18.0% per annum'), 'debt interest rate');
expect(debtTerms.some((t) => t.value === '18 months'), 'debt tenure');
expect(debtTerms.some((t) => t.label === 'Total Interest Payable' && t.value === '₹6.75 Lakh'), 'debt total interest formatted');
expect(debtTerms.some((t) => t.label === 'Collateral Valuation' && t.value === '₹1.15 Cr'), 'debt collateral valuation formatted');
expect(debtTerms.some((t) => t.label === 'Repayment Mechanism' && t.value.includes('HAL invoice discounting')), 'debt repayment mechanism extracted');
expect(extractGrowthProjectionRows(debtVenture).length === 0, 'debt POs and repayment source NOT mislabeled as projections');

// 3. Logistics / Tech Startup (GramaBlink)
const techVenture = baseVenture({
  sector: 'Logistics / Rural Delivery',
  arrangement_details: {
    equity_offered: '15.0% post-money',
    unit_economics: 'AOV ₹340',
    hub_model: '300 sq.ft leased micro-dark stores',
    shg_engagement: 'DWACRA women earn ₹28 per drop',
  },
  operating_track_record: {
    active_orders: '620 daily orders',
    repeat_order_rate: '54%',
    monthly_gmv: '₹63.20 Lakhs',
    active_merchant_tieups: '84 local kiranas',
  },
  growth_plan: {
    geographic_expansion: 'Opening 6 new micro-hubs',
    projected_daily_orders: '3,000 daily orders within 9 months',
  },
});
expect(detectVentureCategory(techVenture) === 'Technology Startups', 'tech category');
expect(extractTargetCustomers(techVenture) === '84 local kiranas', 'tech merchant tieups');
expect(
  extractIndustrySpecificRows(techVenture).some((r) => r.value === '620 daily orders'),
  'tech active orders',
);
const techTerms = extractArrangementTermsRows(techVenture);
expect(techTerms.some((t) => t.value === '15.0% post-money'), 'tech equity offered');
expect(techTerms.some((t) => t.label === 'Micro-Hub Model'), 'tech hub model extracted');
expect(techTerms.some((t) => t.label === 'Last-Mile SHG Model'), 'tech SHG engagement extracted');
expect(
  extractGrowthProjectionRows(techVenture).some((g) => g.label === 'Projected Daily Orders'),
  'tech projected daily orders label without redundant (Projection)',
);

// 4. Real Estate & Hospitality numeric formatting + label exclusion
const realEstateVenture = baseVenture({
  sector: 'Real Estate / Land Development',
  arrangement_details: { proposed_return: '22.0% IRR', total_plots: '142 plots', security_structure: '38 plots' },
  operating_track_record: {
    phase_1_sales: '54 plots sold generating ₹14.8 Crores',
    past_developments: '3 successfully completed residential layouts delivered over past 8 years in Telangana',
    land_ownership: '100% clear freehold title',
  },
});
expect(detectVentureCategory(realEstateVenture) === 'Real Estate', 'real estate category');
expect(
  extractIndustrySpecificRows(realEstateVenture).some((r) => r.label === 'Prior Developments' && r.value.includes('3 successfully completed')),
  'real estate past_developments extracted',
);
expect(
  extractArrangementTermsRows(realEstateVenture).some((t) => t.value === '22.0% IRR'),
  'real estate proposed return',
);

const restaurantVenture = baseVenture({
  sector: 'Food & Beverage / Hospitality',
  arrangement_details: {
    offered_interest_rate: '16.5% per annum',
    repayment_source: 'Operating cash flow from Indiranagar parent outlet and dedicated POS collection sweep.',
  },
  operating_track_record: {
    declared_monthly_revenue: 320000,
    declared_monthly_revenue_label: 'Founder-Declared',
  },
  growth_plan: {
    projected_monthly_revenue: 850000,
    projections_label: 'Founder Projection',
    expansion_target: 'Koramangala 70-seat outlet',
  },
});
expect(
  extractHistoricalPerformanceRows(restaurantVenture).some((r) => r.value === '₹3.2 Lakh'),
  'restaurant numeric declared revenue formatted cleanly',
);
expect(
  extractArrangementTermsRows(restaurantVenture).some((r) => r.label === 'Repayment Mechanism' && r.value.includes('POS collection sweep')),
  'restaurant repayment mechanism extracted',
);
const restGrowth = extractGrowthProjectionRows(restaurantVenture);
expect(
  restGrowth.some((r) => r.label === 'Projected Monthly Revenue' && r.value === '₹8.5 Lakh'),
  'restaurant numeric projected revenue formatted cleanly without redundant (Projection)',
);
expect(
  !restGrowth.some((r) => r.label.toLowerCase().includes('projections label')),
  'metadata _label keys skipped',
);

// 5. Remaining seeded categories: Consumer Footwear Manufacturing & Healthcare Buyout
const shoeVenture = baseVenture({
  sector: 'Manufacturing / Consumer Brand',
  arrangement_details: {
    proposed_equity_offered: '12.5% to 15.0%',
    celebrity_partnership_model: 'Zero upfront endorsement fee; 7.0% royalty on net sales',
    calculated_margin_impact: '58.5% post-royalty',
    returns_buffer: '12% return and refund allowance factored into operational cash flow model.',
  },
  operating_track_record: {
    factory_capacity: '35,000 pairs/month',
    current_utilization: '62%',
    historical_monthly_revenue: '₹78.50 Lakhs average monthly revenue across FY24',
    ebitda_margin: '14.2%',
  },
  growth_plan: { d2c_expansion_target: '50,000 pairs/year', projected_revenue_fy26: '₹18.50 Crores' },
});
expect(detectVentureCategory(shoeVenture) === 'Manufacturing', 'shoe manufacturing category');
expect(extractHistoricalPerformanceRows(shoeVenture).length === 2, 'shoe historical revenue & margin');
expect(extractIndustrySpecificRows(shoeVenture).some((r) => r.value === '35,000 pairs/month'), 'shoe capacity');
const shoeTerms = extractArrangementTermsRows(shoeVenture);
expect(shoeTerms.some((t) => t.value === '12.5% to 15.0%'), 'shoe equity terms');
expect(shoeTerms.some((t) => t.label === 'Celebrity Partnership Model'), 'shoe celebrity model extracted');
expect(shoeTerms.some((t) => t.label === 'Returns Allowance / Buffer'), 'shoe returns buffer extracted');
const shoeGrowth = extractGrowthProjectionRows(shoeVenture);
expect(shoeGrowth.some((g) => g.label.includes('D2C') && g.label.includes('Expansion Target')), 'shoe D2C acronym clean');
expect(shoeGrowth.some((g) => g.label === 'Projected Revenue FY26'), 'shoe FY26 clean');

const healthVenture = baseVenture({
  sector: 'Healthcare / Hospital',
  arrangement_details: {
    buyout_component: '₹3.50 Crores buyout',
    primary_capex_component: '₹1.50 Crores Cath Lab',
    operational_valuation_basis: '1.4x FY24 audited revenue of ₹14.2 Crores (hospital pre-money valuation of ₹10.0 Crores).',
    governance_rights: '50% voting rights',
  },
  operating_track_record: {
    operational_beds: '120 beds',
    average_occupancy: '72%',
    annual_revenue_fy24: '₹14.20 Crores',
    empanelment: 'CGHS, ECHS, Star Health',
  },
});
expect(detectVentureCategory(healthVenture) === 'General Enterprise', 'healthcare category');
expect(extractTargetCustomers(healthVenture) === 'CGHS, ECHS, Star Health', 'healthcare empanelment');
expect(extractHistoricalPerformanceRows(healthVenture).some((r) => r.value === '₹14.20 Crores'), 'healthcare annual revenue');
const healthTerms = extractArrangementTermsRows(healthVenture);
expect(healthTerms.some((r) => r.value === '₹3.50 Crores buyout'), 'healthcare buyout');
expect(healthTerms.some((r) => r.label === 'Valuation Basis'), 'healthcare valuation basis extracted');
expect(formatFounderExperience('0', null) === '0 years', 'zero experience preserved cleanly');
expect(formatFounderExperience('10+ yrs', null) === '10+ yrs', 'legacy range preserved cleanly');

// 6. Pending question deduplication & answered suppression
const dupVenture = baseVenture({
  diligence_brief: {
    questions_for_founder: [
      'What happens if VFX delays release?',
      '  what happens if vfx delays release ',
      'What is the escrow timeline?',
      '   ',
    ],
  },
  missing_information: [
    'What happens if VFX delays release.',
    'Final RERA certificate copy.',
    'Final RERA certificate copy',
  ],
  custom_answers: {
    clarification_responses: {
      'What is the escrow timeline?': 'Escrow opens next week.',
    },
  },
});
const pending = extractCanonicalPendingClarifications(dupVenture);
expect(pending.length === 2, 'deduplicated pending length');
expect(
  pending[0].text === 'What happens if VFX delays release?' &&
    pending[1].text === 'Final RERA certificate copy.',
  'exact deduplicated order & answered suppression',
);

// 7. Distinct investor match updates preserved while exact duplicates collapsed
const baseMatch: MatchCase = {
  id: 'mc-1',
  venture_id: 'ven-malabar-01',
  mandate_id: 'man-1',
  venture_name: 'The Malabar Coast Kitchen',
  investor_name: 'Rohan Varma',
  venture_version: 1,
  mandate_version: 1,
  outcome: 'POTENTIALLY_SUITABLE',
  compatibility_reasons: [],
  mandatory_mismatches: [],
  trade_offs: [],
  missing_information: [],
  rule_results: [],
  review_stage: 'APPROVED_FOR_FACILITATION',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
};
const filteredMatches = filterDistinctMatchUpdates([
  baseMatch,
  { ...baseMatch, id: 'mc-1-dup' }, // same venture + same mandate + same stage -> collapse
  { ...baseMatch, id: 'mc-2-distinct-investor', mandate_id: 'man-2', investor_name: 'Meera Nair' }, // distinct investor -> KEEP
]);
expect(filteredMatches.length === 2, 'preserves distinct investor match activity');
expect(
  filteredMatches[0].investor_name === 'Rohan Varma' &&
    filteredMatches[1].investor_name === 'Meera Nair',
  'both distinct investors kept',
);
expect(formatINR(null) === 'Not yet provided', 'null formatINR');

// 8. Investor matching deduplication, mandate_version priority, & sector/UNSUITABLE filtering
const dedupResult = deduplicateMatchCasesByVenture([
  baseMatch,
  {
    ...baseMatch,
    id: 'mc-dup-lower',
    review_stage: 'DRAFT',
    outcome: 'NEEDS_MORE_INFORMATION',
  },
]);
expect(dedupResult.byVentureId.size === 1, 'duplicate venture match collapsed to single canonical entry');
expect(dedupResult.duplicateVentureIds.has('ven-malabar-01'), 'duplicate venture id tracked');
expect(
  dedupResult.byVentureId.get('ven-malabar-01')?.id === 'mc-1',
  'prefers approved suitable match over draft at same version',
);

// Stale mandate_version=1 approved match MUST NOT beat newer mandate_version=2 recomputed match
const versionDedup = deduplicateMatchCasesByVenture([
  { ...baseMatch, id: 'mc-stale-v1', mandate_version: 1, review_stage: 'APPROVED_FOR_FACILITATION' },
  {
    ...baseMatch,
    id: 'mc-recomputed-v2',
    mandate_version: 2,
    review_stage: 'DRAFT',
    trade_offs: ["Venture sector 'Food & Beverage / Hospitality' is outside standard target sectors (Film / Entertainment)."],
    rule_results: [{ rule: 'sector', dimension: 'Industry Sector', result: 'TRADE_OFF', reason: 'Outside target sector', is_mandatory: false }],
  },
]);
expect(
  versionDedup.byVentureId.get('ven-malabar-01')?.id === 'mc-recomputed-v2',
  'newer mandate_version beats stale seeded duplicate even if approved',
);

const unsuitableFallbackRecs: RecommendedVentureMatch[] = [
  {
    venture_id: 'ven-shoe-02',
    company_name: 'StrideCraft',
    sector: 'Manufacturing / Consumer Brand',
    location: 'Noida',
    capital_target: 30000000,
    proposed_arrangement: 'GROWTH_EQUITY_WITH_REV_SHARE',
    match_score: 35,
    outcome: 'UNSUITABLE',
    recommendation_reasons: [],
  },
];
const sectorTradeOffMatch: MatchCase = {
  ...baseMatch,
  id: 'mc-debt-tradeoff',
  venture_id: 'ven-debt-03',
  mandate_version: 2,
  trade_offs: ["Venture sector 'Manufacturing / Industrial' is outside standard target sectors (Film / Entertainment)."],
  rule_results: [{ rule: 'sector', dimension: 'Industry Sector', result: 'TRADE_OFF', reason: 'Outside target sector', is_mandatory: false }],
};
const authRecs = selectAuthoritativeRecommendedVentures(
  [
    baseVenture({ id: 'ven-shoe-02', sector: 'Manufacturing / Consumer Brand' }),
    baseVenture({ id: 'ven-debt-03', sector: 'Manufacturing / Industrial' }),
    baseVenture({ id: 'ven-malabar-01', sector: 'Food & Beverage / Hospitality' }),
  ],
  unsuitableFallbackRecs,
  [baseMatch, sectorTradeOffMatch],
);
expect(
  authRecs.length === 1 && authRecs[0].venture.id === 'ven-malabar-01',
  'excludes both UNSUITABLE and out-of-target-sector TRADE_OFF ventures from aligned relevant list',
);
expect(authRecs[0].matchScore === null, 'no fabricated score when rec entry absent');

// ─── V2 Template-to-Copilot-to-Dashboard & Confidentiality Tests ─────────────
expect(
  DEFAULT_MEETING_TEMPLATES.length === 4 &&
    !DEFAULT_MEETING_TEMPLATES.some((t) => t.id === 'TPL-V2-RE' || t.id === 'TPL-V2-GEN'),
  'Directory contains exactly 4 templates without Real Estate or General Enterprise',
);
const v2NineQuestionTemplates = DEFAULT_MEETING_TEMPLATES.filter(
  (t) => t.id !== 'TPL-V2-CONST' && t.id !== 'TPL-V2-FILM-40',
);
expect(v2NineQuestionTemplates.length === 2, 'exact 2 remaining 9-question industry templates in directory');
for (const tpl of [
  ...v2NineQuestionTemplates,
  FILM_V2_9Q_TEMPLATE,
  REAL_ESTATE_V2_9Q_TEMPLATE,
  GENERAL_ENTERPRISE_V2_TEMPLATE,
]) {
  expect(tpl.version === 2, `${tpl.id} is version 2`);
  expect(tpl.questions.length === 9, `${tpl.id} has exact 9 primary questions`);
  const commonQ = tpl.questions.filter((q) => q.questionScope === 'COMMON');
  const indQ = tpl.questions.filter((q) => q.questionScope === 'INDUSTRY_SPECIFIC');
  expect(commonQ.length === 5 && indQ.length === 4, `${tpl.id} splits 5 common + 4 industry`);
}

const filmPdfTpl = DEFAULT_MEETING_TEMPLATES.find((t) => t.id === 'TPL-V2-FILM-40');
expect(
  Boolean(filmPdfTpl && filmPdfTpl.questions.length === 40 && filmPdfTpl.supportingDocuments.length === 6),
  'Film Production & Entertainment template contains all 40 PDF questions and 6 supporting document categories',
);
if (filmPdfTpl) {
  const uniqueFilmSections = new Set(filmPdfTpl.questions.map((q) => q.sectionLabel).filter(Boolean));
  expect(uniqueFilmSections.size === 9, 'Film Production PDF template covers all 9 sections');
}

const constructionTpl = DEFAULT_MEETING_TEMPLATES.find((t) => t.id === 'TPL-V2-CONST');
expect(
  Boolean(constructionTpl && constructionTpl.questions.length === 40 && constructionTpl.supportingDocuments.length === 5),
  'Construction & Building Development template contains all 40 PDF questions and 5 supporting document categories',
);
if (constructionTpl) {
  const uniqueSections = new Set(constructionTpl.questions.map((q) => q.sectionLabel).filter(Boolean));
  expect(uniqueSections.size === 8, 'Construction PDF template covers all 8 sections');
}

// General Enterprise compatibility (Hospital + Hospitality never get Film/RE jargon)
const hospVenture = baseVenture({ id: 'ven-hosp', sector: 'Healthcare / Hospital' });
const hospTpl = selectV2TemplateForVenture(hospVenture);
expect(hospTpl.id === 'TPL-V2-GEN', 'Hospital resolves to General Enterprise V2 template');
const hospQa = buildCanonicalV2QuestionAnswers(hospVenture);
expect(hospQa.length === 9, 'Hospital builds 9 canonical V2 Q&As');
expect(
  !hospQa.some((q) => /CBFC|RERA|box[-\s]?office/i.test(q.questionText)),
  'Hospital Q&As exclude unrelated film/real-estate jargon',
);

// Out-of-order transcript extraction + Numerical accuracy + Safe re-extraction + Mismatch check
const croreTest = parseIndianCurrencyAmount('6 Cr');
const lakhTest = parseIndianCurrencyAmount('6 Lakh');
expect(croreTest.amountInr === 60000000 && croreTest.unitLabel === 'Cr', '₹6 Cr parses to 60,000,000');
expect(lakhTest.amountInr === 600000 && lakhTest.unitLabel === 'Lakh', '₹6 Lakh parses to 600,000');
expect(parseIndianCurrencyAmount('0').isNegativeOrZero, 'Zero capital flagged non-positive');
expect(parseIndianCurrencyAmount('-5 Lakh').isNegativeOrZero, 'Negative capital flagged non-positive');

const outOfOrderTranscript = [
  '[00:14:20] Risks: VFX delays past Diwali window; Hindi dubbing LFA pending.',
  '[00:08:10] Total production budget: ₹12 Cr and Capital requirement: ₹6 Cr via Fractional Equity Units.',
  '[00:03:05] Current monthly revenue: ₹4.5 Lakh and projected milestones: Q4 2027 pan-India theatrical release.',
  '[00:01:10] Founder brings 18 years of industry experience and 65% founder ownership.',
  'OTT rights: Zee5 & Prime LOIs for post-theatrical release.',
].join('\n');

const filmV2Drafts = extractStructuredDraftFromSource(
  {
    id: 'src-oo-1',
    ventureId: filmVenture.id,
    fileName: 'Garuda_Meeting.txt',
    fileType: 'TRANSCRIPT',
    uploadDate: '2026-12-18T00:00:00Z',
    uploadedBy: 'Admin',
    processingStatus: 'Extracted',
    confidentialityLevel: 'INTERNAL_ADMIN',
    version: 1,
    rawText: outOfOrderTranscript,
  },
  filmVenture,
  FILM_V2_9Q_TEMPLATE,
  [],
  [filmVenture, hospVenture],
);
expect(
  filmV2Drafts.some((d) => d.questionId === 'Q1-COMMON' && d.extractedValue === '18 years'),
  'Out-of-order Q1 experience extracted cleanly',
);
expect(
  filmV2Drafts.some((d) => d.questionId === 'Q3-COMMON' && d.financialPeriod === 'Monthly (Historical)'),
  'Out-of-order Q3 monthly revenue preserves period label',
);
expect(
  filmV2Drafts.some((d) => d.questionId === 'Q4-COMMON' && d.historicalOrProjected === 'Projected'),
  'Out-of-order Q4 growth forecast strictly marked Projected',
);
expect(
  filmV2Drafts.some((d) => d.questionId === 'Q8-FILM'),
  'Out-of-order Q8 film OTT rights extracted',
);

// Safe re-extraction MUST preserve prior Admin-approved values
const approvedPrior = filmV2Drafts.map((d) =>
  d.fieldKey === 'capital_target' ? { ...d, reviewStatus: 'Approved' as const } : d,
);
const reExtracted = extractStructuredDraftFromSource(
  {
    id: 'src-oo-2',
    ventureId: filmVenture.id,
    fileName: 'Garuda_Revised.txt',
    fileType: 'TRANSCRIPT',
    uploadDate: '2026-12-18T01:00:00Z',
    uploadedBy: 'Admin',
    processingStatus: 'Extracted',
    confidentialityLevel: 'INTERNAL_ADMIN',
    version: 2,
    rawText: 'Capital requirement: ₹7.5 Cr for expanded VFX.',
  },
  filmVenture,
  FILM_V2_9Q_TEMPLATE,
  approvedPrior,
  [filmVenture, hospVenture],
);
const capRe = reExtracted.find((d) => d.fieldKey === 'capital_target');
expect(
  Boolean(capRe?.conflictDetected && capRe.previousApprovedValue === '₹6 Cr'),
  'Safe re-extraction preserves previously approved capital value on conflict',
);

// Cross-venture mismatch detection
const mfgVenture = baseVenture({
  id: 'ven-mfg',
  company_name: 'Apex Precision Engineering',
  sector: 'Manufacturing / Industrial',
});
const mismatch = detectTranscriptVentureMismatch(
  'Shoot_progress is 75% and CBFC theatrical release is Diwali for Garuda.',
  mfgVenture,
  [filmVenture, mfgVenture],
);
expect(mismatch.mismatch, 'Cross-venture / industry mismatch flagged for non-matching transcript');

// Reconciled Q4 Admin edit -> canonical PATCH without questionnaire leak
const q4Patch = buildVenturePatchFromQuestionEdit({
  venture: filmVenture,
  questionNumber: 4,
  editedAnswer: 'Seeking ₹6.5 Cr for pan-India theatrical finish & P&A.',
  structuredPatch: { capitalTarget: 65000000 },
});
expect(q4Patch.capital_target === 65000000, 'Reconciled Q4 edit updates canonical capital_target');
expect(!('custom_answers' in q4Patch), 'Q4 canonical edit does not inject questionnaire keys into custom_answers');

// Confidentiality & Default-Deny Field Policy
expect(
  getFieldVisibilityPolicy('template_answers_v2') === 'FOUNDER_AND_ADMIN',
  '9-question Q&A classified as FOUNDER_AND_ADMIN (never Investor)',
);
expect(
  getFieldVisibilityPolicy('unlisted_private_field') === 'ADMIN_INTERNAL_ONLY',
  'Unlisted keys default-deny to ADMIN_INTERNAL_ONLY',
);
const sanitizedForPreConsent = sanitizeVentureForInvestorView(
  {
    ...filmVenture,
    custom_answers: { raw_transcripts: 'SECRET', v2_template_qa: ['Q1'], entity_metadata: {} },
    due_diligence_findings: { internal_notes: 'PRIVATE ADMIN NOTE' },
  },
  false,
);
expect(
  sanitizedForPreConsent.founder_name === 'Verified Founder (Post-Consent)' &&
    !('raw_transcripts' in sanitizedForPreConsent.custom_answers) &&
    !('v2_template_qa' in sanitizedForPreConsent.custom_answers) &&
    !('internal_notes' in sanitizedForPreConsent.due_diligence_findings),
  'Investor view sanitizer strips pre-consent founder identity, raw transcripts, 9-Q blobs & internal notes',
);

// "Edit answer" starts from the one field it saves, so saving without a change changes nothing
for (const seed of ALL_SEED_VENTURES as unknown as VentureDetail[]) {
  for (const qa of buildCanonicalV2QuestionAnswers(seed)) {
    const n = qa.questionNumber;
    const { path, text } = editableField(seed, n);
    const save = (editedAnswer: string) =>
      ({ ...seed, ...buildVenturePatchFromQuestionEdit({ venture: seed, questionNumber: n, editedAnswer }) }) as VentureDetail;
    expect(path !== '' && editableField(save(text), n).text === text.trim(), `Q${n} ${seed.id}: unchanged text stays the same`);
    const edited = save(`${text} Edited.`);
    expect(
      buildCanonicalV2QuestionAnswers(edited).find((r) => r.questionNumber === n)!.approvedAnswer.includes('Edited.'),
      `Q${n} ${seed.id}: the admin sees the saved text`,
    );
  }
}

console.log('ALL_FOUNDER_DASHBOARD_MAPPING_CHECKS_PASSED');

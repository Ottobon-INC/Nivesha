import type { CalculatedMetricItem, MoneyINRField, VentureDetail } from '../../../shared/types';
import { formatINR } from '../../../shared/formatters';
import { ALL_SEED_VENTURES } from './__fixtures__/seedVentures';
import {
  formatCalculatedMetricDisplay,
  formatMoneyINRDisplay,
  formatOptionalINR,
  isCanonicalV2Venture,
  parseStrictFormattedMoneyNumber,
  resolveBooleanStateDisplay,
  resolveMoneyFieldDisplay,
} from '../../../shared/ventureDisplayHelpers';
import { getRestrictionLabel } from './components/universalDisplayUtils';
import { extractInvestorBenefits, parseAnnualRateInput } from './adapters/sharedAdapterHelpers';
import {
  cleanLegacyAllocationLabel,
  cleanLegacyUseResidualFragment,
  extractLegacyMarketSnapshot,
  extractLegacyPerformanceSnapshot,
  extractLegacyRevenueSnapshot,
  extractLegacyRightsSnapshot,
  extractLegacyTeamSnapshot,
  extractLegacyTrustSnapshot,
  parseLegacyUseOfCapitalItems,
  parseLegacyUseOfCapitalWithResidual,
} from './adapters/legacyV1';
import {
  formatLegacyMappedValue,
  LEGACY_FIELD_MAP,
} from './legacyFieldMap';
import { isUnitModeEligible } from './adapters/units';
import {
  getSelectableParticipationOptions,
  isFilmSector,
  normalizeRevenueChannelStatus,
} from './universalSelection';
import { buildUniversalVentureModel } from './universalVentureModel';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(
      `Assertion failed (${message}): expected ${String(expected)}, got ${String(actual)}`
    );
  }
}

function makeCalc14(
  status: CalculatedMetricItem['status'],
  value: string | null,
  confidentiality: string = 'PUBLIC_SUMMARY'
): CalculatedMetricItem {
  return {
    status,
    value,
    unit: 'INR',
    formula_version: '2.0',
    measurement_period: 'CURRENT_ROUND',
    assumptions: ['Total Capital Target minus Capital Already Secured'],
    source_inputs: ['venture.capital_target', 'capital_and_valuation.capital_secured_inr'],
    confidentiality,
  };
}

function baseVenture(overrides: Partial<VentureDetail>): VentureDetail {
  return {
    id: 'ven-test-01',
    founder_id: 'usr-founder-01',
    founder_name: 'Asha Menon',
    founder_identity_visible: true,
    founder_title: 'Managing Director',
    company_name: 'Test Venture Pvt Ltd',
    tag_line: 'Real cashflow enterprise in regional India',
    business_context: 'Operating industrial supplier expanding capacity.',
    sector: 'Manufacturing',
    location: 'Kochi, Kerala',
    stage: 'Operating',
    capital_target: 10000000,
    ticket_min: 500000,
    ticket_max: 2500000,
    currency: 'INR',
    capital_structures: ['DEBT'],
    verification_status: 'PARTIALLY_VERIFIED',
    traction_metrics: [],
    created_at: '2026-01-10T00:00:00Z',
    proposed_arrangement: 'Structured Debt',
    diligence_brief: {},
    custom_answers: { schema_version: '2.0' },
    operating_track_record: { schema_version: '2.0' },
    growth_plan: { schema_version: '2.0' },
    continuity_plan: { schema_version: '2.0' },
    version: 1,
    ...overrides,
  };
}

// 1. Film demo & Unit-based participation (R-01, R-02, R-08, T-F06, M-01..M-08)
{
  const film = baseVenture({
    id: 'ven-film-test',
    sector: 'Media & Film',
    proposed_arrangement: 'FRACTIONAL_EQUITY_UNITS',
    capital_target: 12000000,
    ticket_min: 300000,
    ticket_max: 3000000,
    gallery_urls: ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7'],
    custom_answers: {
      schema_version: '2.0',
      gallery_captions: [
        { url: 'u1', caption: 'Soundstage', imagery_type: 'ACTUAL_SITE' },
        { url: 'u2', caption: 'Mood board', imagery_type: 'ILLUSTRATIVE_MOOD' },
      ],
      industry_metrics: {
        film: {
          readiness: [
            { key: 'script', label: 'Locked shooting script', status: 'done', target_date: '2026-02-01' },
          ],
        },
      },
      investor_qa: [
        {
          id: 'qa-1',
          question: 'OTT rights held separately?',
          status: 'ANSWERED',
          founder_response: 'Yes, non-exclusive theatrical split.',
        },
      ],
    },
    arrangement_details: {
      unit_price: 300000,
      total_units: 40,
      ip_ownership_retained_by_founder: '80% producer / 20% syndicate streaming pool per term sheet',
      investor_benefits: [
        {
          tier_name: 'Associate Co-Producer',
          min_investment_inr: 600000,
          benefit_summary: 'Credit slate + premiere screening',
        },
      ],
      capital_and_valuation: {
        funding_mix: {
          cash_received_inr: { status: 'PROVIDED', value: 1500000 },
          signed_commitments_inr: { status: 'PROVIDED', value: 1500000 },
          verbal_commitments_inr: { status: 'PROVIDED', value: 5000000 },
        },
      },
    },
    calculated_metrics: {
      schema_version: '2.0',
      metrics: {
        remaining_capital_requirement_inr: makeCalc14('COMPUTED', '9000000.00'),
      },
    },
    venture_story: {
      why_reasons: ['Completed principal cast commitment', 'Regional theatrical pre-sale LOI'],
      governance_risk_exit: {
        risk_register: [
          {
            category: 'Distribution',
            description: 'Release window shift',
            mitigation: 'Two distributor backs',
            severity: 'MEDIUM',
          },
        ],
      },
    },
  });

  const model = buildUniversalVentureModel(film, { selectedUnits: 2 });
  assertEqual(model.allSections.length, 15, 'Must produce all 15 sections');
  assertEqual(model.sections.ventureOverview.data.gallery.length, 6, 'Gallery must cap at 6 images');
  assertEqual(model.sections.ventureOverview.data.whyReasons.length, 2, 'M-01 whyReasons count');
  assertEqual(model.sections.interactiveMyMoney.data.arrangementKind, 'UNITS', 'Film adapter kind');
  assertEqual(model.sections.interactiveMyMoney.data.mode, 'UNITS', 'Film adapter mode');
  assertEqual(model.sections.interactiveMyMoney.data.bounds.selectedINR, 600000, '2 units * 3L');
  assertEqual(
    model.sections.interactiveMyMoney.data.ipRightsText,
    '80% producer / 20% syndicate streaming pool per term sheet',
    'R-08: Film IP text must reflect explicit disclosure'
  );
  assertEqual(model.sections.interactiveMyMoney.data.investorBenefits.length, 1, 'R-08: M-08 benefits');
  assertEqual(model.sections.businessReadiness.data.readinessItems.length, 1, 'R-08: M-05 readiness');
  assertEqual(model.sections.connectWithFounder.data.clarificationItems.length, 1, 'R-08: investor_qa');
  assertEqual(
    model.sections.connectWithFounder.data.clarificationItems[0].question,
    'OTT rights held separately?',
    'R-08: investor_qa question preserved'
  );
  assert(
    model.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label === 'Unit Pool Capacity' && l.value.includes('30 available of 40 total issued')
    ),
    'T-F06: must distinguish available units (30) from total issued (40)'
  );
  assertEqual(
    model.sections.capitalComposition.data.totalSecuredDeclared.value,
    3000000,
    'Verbal 50L excluded from secured (15L + 15L = 30L)'
  );
  assertEqual(
    model.sections.capitalComposition.data.totalSecuredDeclared.disclosureState,
    'complete',
    'R-05: complete secured disclosure state'
  );
  assertEqual(
    model.sections.capitalComposition.data.remainingFundingGap.display,
    '₹90 Lakh',
    'R-05: uses backend CALC-14 value'
  );
  assertEqual(
    model.sections.capitalComposition.data.remainingFundingGap.provenance.kind,
    'CALCULATED',
    'R-05: CALC-14 provenance'
  );

  // R-01: M-01 why_reasons max 4 (4 shown when 4 supplied; first 4 shown when 5 supplied)
  const fourReasonsModel = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-m01-4',
      venture_story: { why_reasons: ['Reason 1', 'Reason 2', 'Reason 3', 'Reason 4'] },
    })
  );
  assertEqual(fourReasonsModel.sections.ventureOverview.data.whyReasons.length, 4, 'R-01: 4 reasons -> all 4 shown');
  assertEqual(fourReasonsModel.sections.ventureOverview.data.whyReasons[3], 'Reason 4', 'R-01: 4th reason preserved');

  const fiveReasonsModel = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-m01-5',
      venture_story: { why_reasons: ['R1', 'R2', 'R3', 'R4', 'R5'] },
    })
  );
  assertEqual(fiveReasonsModel.sections.ventureOverview.data.whyReasons.length, 4, 'R-01: 5 reasons -> max 4 shown');
  assertEqual(fiveReasonsModel.sections.ventureOverview.data.whyReasons.join(','), 'R1,R2,R3,R4', 'R-01: first 4 reasons kept');

  // R-02: 40 total units, no commitment info -> availability unknown, calculation disabled, total units & price shown
  const unknownAvailUnits = baseVenture({
    id: 'ven-unit-no-commitments',
    proposed_arrangement: 'FRACTIONAL_EQUITY_UNITS',
    capital_target: 12000000,
    ticket_min: 300000,
    ticket_max: 3000000,
    arrangement_details: {
      unit_price: 300000,
      total_units: 40,
    },
  });
  assertEqual(isUnitModeEligible(unknownAvailUnits), false, 'R-02: unknown availability is not calculation-eligible');
  const unknownAvailModel = buildUniversalVentureModel(unknownAvailUnits, { selectedUnits: 2 });
  assertEqual(unknownAvailModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'R-02: calculation disabled');
  assertEqual(
    unknownAvailModel.sections.interactiveMyMoney.data.disabledReason,
    'Unit availability not confirmed',
    'R-02: explicit disabled reason'
  );
  assertEqual(unknownAvailModel.sections.interactiveMyMoney.data.bounds.totalUnits, 40, 'R-02: totalUnits preserved');
  assertEqual(unknownAvailModel.sections.interactiveMyMoney.data.bounds.unitPriceINR, 300000, 'R-02: unitPriceINR preserved');
  assertEqual(unknownAvailModel.sections.interactiveMyMoney.data.bounds.selectedUnits, null, 'R-02: selectedUnits null');
  assert(
    unknownAvailModel.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label === 'Total Issued Units' && l.value.includes('40')
    ),
    'R-02: shows total units in summaryLines'
  );
  assert(
    unknownAvailModel.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label === 'Unit Price' && l.value.includes('3')
    ),
    'R-02: shows unit price in summaryLines'
  );

  // T-F06 + R-08: multi-unit eligibility with confirmed 0 commitments & missing IP -> "IP terms per definitive agreement" / MISSING
  const smallUnit = baseVenture({
    id: 'ven-unit-small',
    proposed_arrangement: 'FRACTIONAL_EQUITY_UNITS',
    capital_target: 5000000,
    ticket_min: 500000,
    ticket_max: 2500000,
    arrangement_details: {
      unit_price: 100000,
      total_units: 50,
      capital_and_valuation: {
        capital_secured_inr: { status: 'PROVIDED', value: 0 },
      },
    },
  });
  assertEqual(isUnitModeEligible(smallUnit), true, 'T-F06: unitPrice < ticket_min still eligible via multi-unit qty');
  const smallUnitModel = buildUniversalVentureModel(smallUnit);
  assertEqual(smallUnitModel.sections.interactiveMyMoney.data.bounds.selectedUnits, 5, 'Defaults to min 5 units');
  assertEqual(smallUnitModel.sections.interactiveMyMoney.data.ipRightsText, null, 'T-F06: never invent missing IP terms');
  const missingIpLine = smallUnitModel.sections.interactiveMyMoney.data.summaryLines.find(
    (l) => l.label === 'IP Ownership / Rights'
  );
  assertEqual(
    missingIpLine?.value,
    'IP terms per definitive agreement',
    'R-08: missing film IP defaults to IP terms per definitive agreement'
  );
  assertEqual(missingIpLine?.provenance.kind, 'MISSING', 'R-08: missing film IP carries MISSING provenance');
  assert(!String(missingIpLine?.value || '').includes('0%'), 'R-08: never hardcodes 0% IP');

  // T-F06: reject non-finite or non-integer selection & unit mismatch with capital target
  const badSelModel = buildUniversalVentureModel(smallUnit, { selectedUnits: Number.POSITIVE_INFINITY });
  assertEqual(badSelModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'T-F06: reject Infinity unit selection');

  const unitMismatch = baseVenture({
    ...smallUnit,
    id: 'ven-unit-mismatch',
    capital_target: 9900000, // 50 * 1L != 99L
  });
  const mismatchUnitModel = buildUniversalVentureModel(unitMismatch);
  assertEqual(mismatchUnitModel.sections.interactiveMyMoney.data.arrangementKind, 'UNITS', 'T-F06: stays UNITS, does not leak to EQUITY');
  assertEqual(mismatchUnitModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'T-F06: mismatched unit total disables calc');

  // R-07 + T-F08: v2 never falls back to credit_tiers; non-v2 falls back only when investor_benefits absent; cleared [] never resurrects
  const v2AbsentBenefits = baseVenture({
    ...smallUnit,
    id: 'ven-v2-absent-benefits',
    arrangement_details: {
      unit_price: 100000,
      total_units: 50,
      credit_tiers: [{ tier: 'Legacy Tier', perks: 'Must stay hidden on v2' }],
    },
  });
  assertEqual(
    extractInvestorBenefits(v2AbsentBenefits).length,
    0,
    'R-07: canonical v2 venture never falls back to legacy credit_tiers[]'
  );

  const v1FallbackBenefits = baseVenture({
    id: 'ven-v1-fallback-benefits',
    custom_answers: {},
    operating_track_record: {},
    growth_plan: {},
    continuity_plan: {},
    arrangement_details: {
      credit_tiers: [{ tier: 'Patron', min_investment: '₹5L', perks: 'Premiere pass' }],
    },
  });
  assertEqual(
    extractInvestorBenefits(v1FallbackBenefits).length,
    1,
    'R-07: non-v2 venture reads legacy credit_tiers[] when investor_benefits is absent'
  );

  const clearedBenefits = baseVenture({
    id: 'ven-cleared-benefits',
    custom_answers: {},
    operating_track_record: {},
    growth_plan: {},
    continuity_plan: {},
    arrangement_details: {
      investor_benefits: [],
      credit_tiers: [{ tier: 'Legacy Tier', perks: 'Should stay hidden' }],
    },
  });
  assertEqual(
    extractInvestorBenefits(clearedBenefits).length,
    0,
    'R-07/T-F08: cleared investor_benefits [] must not resurrect legacy credit_tiers on non-v2'
  );
}

// 2. Debt Rate Parsing (T-F01), Debt Boundary Checks (R-10), & Malabar Legacy v1.0 (R-07, R-08)
{
  // T-F01 rate parser tests
  assertEqual(parseAnnualRateInput(-5).state, 'missing', 'T-F01: reject negative number');
  assertEqual(parseAnnualRateInput('-5%').state, 'missing', 'T-F01: reject negative string');
  assertEqual(parseAnnualRateInput('10-14% p.a.').state, 'missing', 'T-F01: reject ambiguous range');
  assertEqual(parseAnnualRateInput('1.5% per month').state, 'missing', 'T-F01: reject monthly rate');
  assertEqual(parseAnnualRateInput('1.5%/mo').state, 'missing', 'T-F01: reject /mo rate');
  assertEqual(parseAnnualRateInput('12% + 2%').state, 'missing', 'T-F01: reject composite string');
  assertEqual(parseAnnualRateInput(Number.NaN).state, 'missing', 'T-F01: reject NaN');
  assertEqual(parseAnnualRateInput('14% p.a.').state, 'available', 'T-F01: accept explicit p.a.');
  assertEqual(parseAnnualRateInput(0).state, 'available', 'T-F01: accept explicit 0% interest');

  // R-10: 0% EMI boundary
  const zeroInterestEmi = baseVenture({
    id: 'ven-debt-zero',
    proposed_arrangement: 'DEBT',
    arrangement_details: {
      arrangement_specific: {
        debt: { interest_rate_pct: 0, tenure_months: 10, repayment_structure_type: 'EMI_REDUCING_BALANCE' },
      },
    },
  });
  const zeroModel = buildUniversalVentureModel(zeroInterestEmi, { selectedAmountINR: 500000 });
  assertEqual(zeroModel.sections.interactiveMyMoney.data.calculationEnabled, true, 'R-10: 0% EMI supported');
  assertEqual(zeroModel.sections.interactiveMyMoney.data.schedule?.[0].totalINR, 50000, 'R-10: 0% EMI = 5L/10 = 50k');

  // R-10: 1-month tenure boundary (EMI + SIMPLE_MONTHLY_BULLET)
  const oneMonthEmi = baseVenture({
    id: 'ven-debt-1mo-emi',
    proposed_arrangement: 'DEBT',
    arrangement_details: {
      arrangement_specific: {
        debt: { interest_rate_pct: 12, tenure_months: 1, repayment_structure_type: 'EMI_REDUCING_BALANCE' },
      },
    },
  });
  const oneMoEmiModel = buildUniversalVentureModel(oneMonthEmi, { selectedAmountINR: 1000000 });
  assertEqual(oneMoEmiModel.sections.interactiveMyMoney.data.calculationEnabled, true, 'R-10: 1-month EMI enabled');
  assert(
    (oneMoEmiModel.sections.interactiveMyMoney.data.schedule || []).every(
      (r) => Number.isFinite(r.totalINR) && r.totalINR >= 0
    ),
    'R-10: 1-month EMI schedule rows finite & non-negative'
  );

  const oneMonthBullet = baseVenture({
    id: 'ven-debt-1mo',
    proposed_arrangement: 'DEBT',
    arrangement_details: {
      arrangement_specific: {
        debt: { interest_rate_pct: 12, tenure_months: 1, repayment_structure_type: 'SIMPLE_MONTHLY_BULLET' },
      },
    },
  });
  const oneMoModel = buildUniversalVentureModel(oneMonthBullet, { selectedAmountINR: 1000000 });
  assertEqual(oneMoModel.sections.interactiveMyMoney.data.schedule?.length, 2, 'R-10: 1-month bullet emits 2 rows only');

  // R-10: tiny rate boundary (0.0001% and 1e-18% must produce finite non-negative EMI, never NaN/Infinity)
  for (const tinyRate of [0.0001, 1e-18]) {
    const tinyRateDebt = baseVenture({
      id: `ven-debt-tiny-${String(tinyRate)}`,
      proposed_arrangement: 'DEBT',
      arrangement_details: {
        arrangement_specific: {
          debt: { interest_rate_pct: tinyRate, tenure_months: 12, repayment_structure_type: 'EMI_REDUCING_BALANCE' },
        },
      },
    });
    const tinyModel = buildUniversalVentureModel(tinyRateDebt, { selectedAmountINR: 1200000 });
    assertEqual(tinyModel.sections.interactiveMyMoney.data.calculationEnabled, true, `R-10: tiny rate ${tinyRate} finite`);
    assert(
      (tinyModel.sections.interactiveMyMoney.data.schedule || []).every(
        (r) =>
          Number.isFinite(r.totalINR) &&
          r.totalINR >= 0 &&
          (r.interestINR === undefined || (Number.isFinite(r.interestINR) && r.interestINR >= 0)) &&
          (r.principalINR === undefined || (Number.isFinite(r.principalINR) && r.principalINR >= 0))
      ),
      `R-10: tiny rate ${tinyRate} produces finite non-negative schedule rows`
    );
  }

  // R-10: very large principal boundary (finite realistic large principal passes; overflowing 1e308 disables cleanly)
  const largeFiniteDebt = baseVenture({
    id: 'ven-debt-large-finite',
    proposed_arrangement: 'DEBT',
    capital_target: 1000000000,
    ticket_min: 100000000,
    ticket_max: 500000000,
    arrangement_details: {
      arrangement_specific: {
        debt: { interest_rate_pct: 12, tenure_months: 36, repayment_structure_type: 'EMI_REDUCING_BALANCE' },
      },
    },
  });
  const largeFiniteModel = buildUniversalVentureModel(largeFiniteDebt, { selectedAmountINR: 100000000 });
  assertEqual(largeFiniteModel.sections.interactiveMyMoney.data.calculationEnabled, true, 'R-10: ₹10Cr debt enabled');

  const overflowDebt = baseVenture({
    id: 'ven-debt-overflow',
    proposed_arrangement: 'DEBT',
    capital_target: 1e308,
    ticket_min: 1e308,
    ticket_max: 1e308,
    arrangement_details: {
      arrangement_specific: {
        debt: { interest_rate_pct: 100, tenure_months: 24, repayment_structure_type: 'BULLET_MATURITY' },
      },
    },
  });
  const overflowModel = buildUniversalVentureModel(overflowDebt, { selectedAmountINR: 1e308 });
  assertEqual(overflowModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'R-10: overflowing principal disables calc');
  assertEqual(overflowModel.sections.interactiveMyMoney.data.schedule, undefined, 'R-10: overflowing debt omits schedule');

  // T-F01: Custom / non-integer tenure checks
  const customDebt = baseVenture({
    id: 'ven-debt-custom',
    proposed_arrangement: 'DEBT',
    arrangement_details: {
      arrangement_specific: {
        debt: { interest_rate_pct: 14, tenure_months: 12, repayment_structure_type: 'CUSTOM' },
      },
    },
  });
  assertEqual(
    buildUniversalVentureModel(customDebt).sections.interactiveMyMoney.data.schedule,
    undefined,
    'T-F01: CUSTOM repayment structure must not generate schedule'
  );

  // R-07 + R-08 + T-F08: Malabar legacy v1.0
  const legacyDebt = baseVenture({
    id: 'ven-malabar-sim',
    proposed_arrangement: 'Structured Working Capital Debt',
    custom_answers: { declared_monthly_revenue: 1850000 },
    operating_track_record: {
      annual_turnover: 22000000,
      profitability_status: 'Operating profitable 4 years',
      total_debt: 3500000,
    },
    growth_plan: {},
    continuity_plan: {},
    financial_records: undefined,
    arrangement_details: {
      instrument: 'Working Capital Note',
      expected_return_profile: '14% illustrative coupon discussed during diligence',
      tenure: '36 months',
      use_of_capital: 'Cold chain upgrades (₹60,00,000), Working capital stock (₹40,00,000)',
    },
  });

  assertEqual(isCanonicalV2Venture(legacyDebt), false, 'Malabar v1.0 check');
  const legacyModel = buildUniversalVentureModel(legacyDebt);
  assertEqual(legacyModel.sections.interactiveMyMoney.data.arrangementKind, 'LEGACY_V1', 'Legacy adapter');
  assertEqual(legacyModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'Legacy calc off');
  assertEqual(legacyModel.sections.interactiveMyMoney.data.schedule, undefined, 'Legacy no fake schedule');
  assertEqual(
    legacyModel.sections.businessPerformance.data.legacySnapshot?.label,
    'Founder-reported legacy snapshot',
    'R-08: Legacy snapshot label'
  );
  assertEqual(legacyModel.sections.useOfFunds.data.estimatedFromLegacy, true, 'Estimated legacy alloc flag');
  assertEqual(legacyModel.sections.useOfFunds.data.allocationItems.length, 2, 'R-08: Parsed legacy alloc count');

  // Legacy film-style fixture (venture_story.use_of_capital, waterfall_recovery_order, domain DD keys, plannedChannels)
  const legacyFilm = baseVenture({
    id: 'ven-film-legacy-check',
    sector: 'Film / Entertainment',
    proposed_arrangement: 'FRACTIONAL_EQUITY_UNITS',
    capital_target: 60000000,
    ticket_min: 2500000,
    ticket_max: 20000000,
    custom_answers: { business_type: 'FILM_ENTERTAINMENT' },
    operating_track_record: {
      past_projects: '2 Feature Films delivered',
      distribution_loi: 'Non-binding LOI received',
    },
    growth_plan: {
      theatrical_release_window: 'Q4 2027',
      satellite_ott_strategy: 'Early talks with OTT platforms',
      music_rights_valuation: 'Projected ₹2.5 Cr music rights',
    },
    continuity_plan: {},
    arrangement_details: {
      unit_price: 2500000,
      total_units: 24,
      waterfall_recovery_order: '1. P&A costs -> 2. Investor Principal Recoupment -> 3. Equity Profit Split',
      credit_tiers: [{ tier: 'Associate Producer', min_investment: '₹25 Lakhs (1 Unit)', perks: 'Title credit' }],
    },
    due_diligence_findings: {
      crew_credentials: { status: 'VERIFIED', finding: 'Crew contracted.' },
      comparable_multipliers: { status: 'UNRESOLVED_CHECK', finding: 'Peer comparison only.' },
    },
    venture_story: {
      venture_overview: 'Mythological action film.',
      use_of_capital: 'Production shooting schedule (₹3.8 Cr), VFX & CGI pipeline (₹1.8 Cr), Sound design & post-production (₹40 L).',
    },
  });
  const legacyFilmModel = buildUniversalVentureModel(legacyFilm);
  assertEqual(legacyFilmModel.sections.useOfFunds.data.allocationItems.length, 3, 'Legacy venture_story.use_of_capital parsed');
  assertEqual(legacyFilmModel.sections.useOfFunds.data.estimatedFromLegacy, true, 'Legacy film useOfFunds marked estimated');
  assert(
    Boolean(legacyFilmModel.sections.followYourMoney.data.waterfallRecoveryOrder?.includes('P&A')),
    'Legacy arrangement_details.waterfall_recovery_order mapped'
  );
  assertEqual(legacyFilmModel.sections.revenueEcosystem.data.plannedChannels.length, 4, 'Legacy film plannedChannels mapped');
  assertEqual(legacyFilmModel.sections.trustEvidenceAndRisks.data.diligenceFindings.length, 2, 'Domain DD findings preserved');
  assertEqual(legacyFilmModel.sections.trustEvidenceAndRisks.data.diligenceFindings[0].badge.status, 'VERIFIED', 'Verified crew finding preserved');
  assertEqual(legacyFilmModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'Legacy Garuda disables units when availability unconfirmed');
  assertEqual(legacyFilmModel.sections.interactiveMyMoney.data.disabledReason, 'Unit availability not confirmed', 'Legacy Garuda explicit unit reason');
  assertEqual(legacyFilmModel.sections.interactiveMyMoney.data.investorBenefits.length, 1, 'Legacy Garuda credit_tiers preserved');

  // R-07: Canonical v2 venture with no periods must NEVER fall back to legacy financial snapshot
  const v2NoPeriods = baseVenture({
    id: 'ven-v2-no-legacy-snap',
    custom_answers: { schema_version: '2.0', declared_monthly_revenue: 999999 },
    operating_track_record: { schema_version: '2.0', annual_turnover: 55000000 },
  });
  assertEqual(
    buildUniversalVentureModel(v2NoPeriods).sections.businessPerformance.data.legacySnapshot,
    null,
    'R-07: canonical v2 never falls back to legacy performance snapshot'
  );
}

// 3. Equity Contract Gating (R-04) & Partial Buyout Contract Gating (R-03)
{
  // R-04: No explicit primary-issuance + uniform-pricing field exists -> keep disabled, show valuation/dilution
  const eqValid = baseVenture({
    id: 'ven-eq-valid',
    proposed_arrangement: 'Private Equity Direct Issue',
    capital_target: 10000000,
    ticket_min: 1000000,
    ticket_max: 5000000,
    arrangement_details: {
      arrangement_specific: {
        equity: { pre_money_valuation_inr: 40000000, primary_dilution_pct: 20 },
      },
    },
  });
  const validModel = buildUniversalVentureModel(eqValid, { selectedAmountINR: 2500000 });
  assertEqual(validModel.sections.interactiveMyMoney.data.arrangementKind, 'EQUITY', 'Equity kind');
  assertEqual(
    validModel.sections.interactiveMyMoney.data.calculationEnabled,
    false,
    'R-04: disabled until primary issuance & uniform terms field exists in contract'
  );
  assertEqual(
    validModel.sections.interactiveMyMoney.data.disabledReason,
    'Primary issuance and uniform terms not confirmed',
    'R-04: explicit disabled reason'
  );
  assertEqual(validModel.sections.interactiveMyMoney.data.mismatchFlag ?? null, null, 'R-08: No mismatch on consistent terms');
  assert(
    validModel.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label === 'Founder Pre-Money Valuation' && l.provenance.kind === 'FOUNDER_REPORTED'
    ),
    'R-04: still displays founder-reported valuation'
  );
  assert(
    validModel.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label === 'Founder Stated Primary Dilution' && l.value === '20%'
    ),
    'R-04: still displays founder-reported dilution'
  );
  assert(
    !validModel.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label === 'Implied Investor Equity Stake'
    ),
    'R-04: must not compute implied investor equity %'
  );

  // R-08: Equity valuation-vs-dilution mismatch check restored
  const eqMismatch = baseVenture({
    ...eqValid,
    id: 'ven-eq-mismatch',
    arrangement_details: {
      arrangement_specific: {
        equity: { pre_money_valuation_inr: 40000000, primary_dilution_pct: 35 },
      },
    },
  });
  const mismatchModel = buildUniversalVentureModel(eqMismatch, { selectedAmountINR: 2500000 });
  assertEqual(mismatchModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'R-08: Mismatch disables calc');
  assert(
    Boolean(mismatchModel.sections.interactiveMyMoney.data.mismatchFlag?.includes('mismatch')),
    'R-08: Mismatch message reported'
  );

  // T-F02: reject convertible / SAFE / secondary under primary issuance formula
  const safeEq = baseVenture({
    ...eqValid,
    id: 'ven-eq-safe',
    arrangement_details: {
      arrangement_specific: {
        equity: { instrument: 'SAFE Note', pre_money_valuation_inr: 40000000 },
      },
    },
  });
  assertEqual(
    buildUniversalVentureModel(safeEq).sections.interactiveMyMoney.data.calculationEnabled,
    false,
    'T-F02: SAFE/Convertible must disable primary equity formula'
  );

  // R-03: Partial Buyout keeps totals reconciliation + displays split & stake, disables individual allocation
  const pbExactWithZeroPrimary = baseVenture({
    id: 'ven-pb-valid',
    proposed_arrangement: 'Partial Buyout + Expansion',
    capital_target: 10000000,
    ticket_min: 1000000,
    ticket_max: 5000000,
    arrangement_details: {
      arrangement_specific: {
        partial_buyout: { primary_capex_inr: 0, secondary_buyout_inr: 10000000, buyout_stake_pct: 20 },
      },
    },
  });
  const pbModel = buildUniversalVentureModel(pbExactWithZeroPrimary, { selectedAmountINR: 2000000 });
  assertEqual(pbModel.sections.interactiveMyMoney.data.arrangementKind, 'PARTIAL_BUYOUT', 'Partial buyout kind');
  assertEqual(
    pbModel.sections.interactiveMyMoney.data.calculationEnabled,
    false,
    'R-03: individual allocation disabled pending uniform-allocation contract field'
  );
  assertEqual(
    pbModel.sections.interactiveMyMoney.data.disabledReason,
    'Individual allocation basis not confirmed',
    'R-03: explicit disabled reason'
  );
  assertEqual(pbModel.sections.interactiveMyMoney.data.mismatchFlag ?? null, null, 'R-03: reconciled totals have no mismatch');
  assert(
    pbModel.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label === 'Total Buyout Stake Offered' && l.value === '20.00%'
    ),
    'R-03: displays declared buyout stake'
  );
  assert(
    pbModel.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label === 'Company Primary Capex Pool' && l.value.includes('0.0%')
    ),
    'R-03: displays declared primary split'
  );
  assert(
    pbModel.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label === 'Founder/Seller Secondary Pool' && l.value.includes('100.0%')
    ),
    'R-03: displays declared secondary split'
  );
  assert(
    !pbModel.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label.includes('Your Capital to') || l.label.includes('Indicative Pro-Rata')
    ),
    'R-03: must not compute individual proportional split'
  );

  const pbMismatch = baseVenture({
    ...pbExactWithZeroPrimary,
    id: 'ven-pb-mismatch',
    arrangement_details: {
      arrangement_specific: {
        partial_buyout: { primary_capex_inr: 4000000, secondary_buyout_inr: 4000000, buyout_stake_pct: 20 },
      },
    },
  });
  const pbMismatchModel = buildUniversalVentureModel(pbMismatch, { selectedAmountINR: 2000000 });
  assertEqual(
    pbMismatchModel.sections.interactiveMyMoney.data.calculationEnabled,
    false,
    'T-F03: inconsistent primary+secondary sum MUST disable simulation'
  );
  assertEqual(
    pbMismatchModel.sections.interactiveMyMoney.data.disabledReason,
    'Allocation terms inconsistent with capital target',
    'R-03: totals reconciliation mismatch preserved'
  );
}

// 4. Revenue-share venture (R-10 gross/net gating + PRO_RATA_BY_COMMITMENT vs FIXED_POOL)
{
  const rsMissingBasis = baseVenture({
    id: 'ven-rs-no-basis',
    proposed_arrangement: 'Revenue Share Note',
    capital_target: 10000000,
    ticket_min: 500000,
    ticket_max: 2500000,
    arrangement_details: {
      arrangement_specific: {
        revenue_share: {
          revenue_share_pct: 8,
          pool_allocation_basis: 'PRO_RATA_BY_COMMITMENT',
          payout_cap_multiple: 1.5,
        },
      },
    },
  });
  const missingBasisModel = buildUniversalVentureModel(rsMissingBasis, { selectedAmountINR: 2000000 });
  assertEqual(missingBasisModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'R-10: missing gross/net disables RS');
  assertEqual(
    missingBasisModel.sections.interactiveMyMoney.data.disabledReason,
    'Revenue basis (gross/net) not confirmed',
    'R-10: explicit missing basis reason'
  );

  const rsProRata = baseVenture({
    ...rsMissingBasis,
    id: 'ven-rs-prorata',
    arrangement_details: {
      arrangement_specific: {
        revenue_share: {
          revenue_share_pct: 8,
          pool_allocation_basis: 'PRO_RATA_BY_COMMITMENT',
          gross_vs_net_basis: 'GROSS',
          payout_cap_multiple: 1.5,
        },
      },
    },
  });
  const proModel = buildUniversalVentureModel(rsProRata, { selectedAmountINR: 2000000 });
  assertEqual(proModel.sections.interactiveMyMoney.data.calculationEnabled, true, 'Pro-rata RS calc on');
  assert(
    proModel.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label.includes('Investor Revenue Share') && l.value.includes('1.6000%')
    ),
    'R-08: Pro-rata investor RS share computed accurately'
  );

  const rsFixed = baseVenture({
    ...rsProRata,
    id: 'ven-rs-fixed',
    arrangement_details: {
      arrangement_specific: {
        revenue_share: {
          revenue_share_pct: 8,
          pool_allocation_basis: 'FIXED_POOL',
          gross_vs_net_basis: 'NET',
          payout_cap_multiple: 1.5,
        },
      },
    },
  });
  const nonProModel = buildUniversalVentureModel(rsFixed, { selectedAmountINR: 2000000 });
  assertEqual(nonProModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'Fixed RS pool calc off');
  assertEqual(
    nonProModel.sections.interactiveMyMoney.data.disabledReason,
    'Terms require confirmation for individual share',
    'R-08: Non pro-rata explicit message'
  );
}

// 5. Hybrid venture (T-F04/T-F05: strict validation, reconcile total, unblended tranches, disable unapproved pro-rata)
{
  const hybrid = baseVenture({
    id: 'ven-hybrid',
    proposed_arrangement: 'Hybrid Debt + Revenue Share',
    capital_target: 10000000,
    ticket_min: 1000000,
    ticket_max: 5000000,
    arrangement_details: {
      funding_components: [
        {
          component_name: 'Senior Debt Tranche',
          instrument_type: 'DEBT',
          amount_inr: 6000000,
          rate_pct: 12,
          tenure_months: 24,
          payment_priority: 1,
        },
        {
          component_name: 'Revenue Kicker Tranche',
          instrument_type: 'REVENUE_SHARE',
          amount_inr: 4000000,
          revenue_share_pct: 3,
          payment_priority: 2,
        },
      ],
    },
  });
  const hybridModel = buildUniversalVentureModel(hybrid, { selectedAmountINR: 2000000 });
  assertEqual(hybridModel.sections.interactiveMyMoney.data.tranches?.length, 2, 'Two tranches displayed');
  assertEqual(
    hybridModel.sections.interactiveMyMoney.data.tranches?.[0].allocatedINR,
    null,
    'T-F04/T-F05: do not distribute investor amount pro-rata without canonical allocation rule'
  );
  assertEqual(hybridModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'T-F04/T-F05: disabled pending rule');

  // R-08: empty funding_components[] disabled with explicit reason
  const hybridMissing = baseVenture({
    ...hybrid,
    id: 'ven-hybrid-empty',
    arrangement_details: { funding_components: [] },
  });
  const hybridDisabled = buildUniversalVentureModel(hybridMissing);
  assertEqual(hybridDisabled.sections.interactiveMyMoney.data.calculationEnabled, false, 'R-08: Empty hybrid disabled');
  assertEqual(
    hybridDisabled.sections.interactiveMyMoney.data.disabledReason,
    'Terms pending founder disclosure',
    'R-08: Empty hybrid reason'
  );

  // T-F04/T-F05: invalid tranche must NEVER be silently dropped
  const hybridBadTranche = baseVenture({
    ...hybrid,
    id: 'ven-hybrid-bad-tranche',
    arrangement_details: {
      funding_components: [
        { component_name: 'Tranche A', instrument_type: 'DEBT', amount_inr: 6000000 },
        { component_name: 'Tranche B', instrument_type: 'EQUITY', amount_inr: null },
      ],
    },
  });
  const badTrancheModel = buildUniversalVentureModel(hybridBadTranche);
  assertEqual(badTrancheModel.sections.interactiveMyMoney.data.tranches, undefined, 'T-F04: invalid tranche fails whole hybrid');
  assert(
    Boolean(badTrancheModel.sections.interactiveMyMoney.data.disabledReason?.includes('invalid or incomplete tranche')),
    'T-F04: explicit invalid tranche error'
  );

  // T-F04/T-F05: sum != capital_target disables cleanly with mismatchFlag
  const hybridSumMismatch = baseVenture({
    ...hybrid,
    id: 'ven-hybrid-mismatch',
    capital_target: 15000000,
  });
  const sumMismatchModel = buildUniversalVentureModel(hybridSumMismatch);
  assertEqual(sumMismatchModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'T-F04: mismatch disables');
  assert(
    Boolean(sumMismatchModel.sections.interactiveMyMoney.data.mismatchFlag?.includes('differs from external capital target')),
    'T-F04: explicit mismatchFlag'
  );
}

// 6. Pre-revenue venture, money helper validation (R-06), Capital Composition CALC-14 (R-05), & cleared canonical fields (R-07/T-F08)
{
  const preRev = baseVenture({
    id: 'ven-prerev',
    proposed_arrangement: 'Early Seed Equity',
    financial_records: {
      periods: [
        {
          period: 'FY 2025-26',
          period_type: 'FULL_FY',
          period_end: '2026-03-31',
          data_classification: 'HISTORICAL',
          revenue_inr: { status: 'NOT_APPLICABLE', value: null, na_reason: 'Pre-revenue R&D phase' },
          direct_costs_inr: { status: 'PROVIDED', value: 0 },
          fixed_opex_inr: { status: 'PROVIDED', value: 0 },
          variable_opex_inr: { status: 'PROVIDED', value: 0 },
          ebitda_inr: { status: 'PROVIDED', value: 0 },
          interest_expense_inr: { status: 'PROVIDED', value: 0 },
          net_profit_inr: { status: 'PROVIDED', value: 0 },
          operating_cash_flow_inr: { status: 'PROVIDED', value: 0 },
        },
      ],
    },
    arrangement_details: {
      arrangement_specific: {
        equity: { pre_money_valuation_inr: 30000000, primary_dilution_pct: 25 },
      },
      returns: {
        payout_timeline: { is_exit_dependent: false },
        additional_capital_obligations: { has_obligations: false },
      },
    },
    venture_story: {
      governance_risk_exit: {
        legal_disputes: { pending_litigation: false },
        risk_register: [],
      },
    },
  });

  const model = buildUniversalVentureModel(preRev);
  const fy = model.sections.businessPerformance.data.periods[0];
  assertEqual(fy.revenue.state, 'not_applicable', 'N/A state preserved');
  assertEqual(fy.revenue.naReason, 'Pre-revenue R&D phase', 'N/A reason preserved');
  assertEqual(fy.ebitda.numericValue, 0, 'Real zero EBITDA preserved');
  assertEqual(
    model.sections.trustEvidenceAndRisks.data.legalDisputes.pendingLitigationState.label,
    'No pending litigation disclosed',
    'R-08: Real false pending_litigation preserved'
  );
  assertEqual(model.sections.followYourMoney.data.additionalCapitalObligations.hasObligations, false, 'Real false obligations');
  assertEqual(model.sections.followYourMoney.data.payoutTimeline.isExitDependent, false, 'R-08: Real false exit dep');
  assertEqual(formatOptionalINR(0), '₹0', 'formatOptionalINR(0)');
  assertEqual(resolveBooleanStateDisplay(false).state, 'available', 'boolean false state');
  assertEqual(resolveMoneyFieldDisplay({ status: 'PROVIDED', value: 0 }).numericValue, 0, 'money field 0');

  // R-06: strict money display helpers (valid Indian/international vs malformed strings & non-finite numbers)
  assertEqual(parseStrictFormattedMoneyNumber('10,00,000'), 1000000, 'R-06: Indian comma grouping accepted');
  assertEqual(parseStrictFormattedMoneyNumber('1,234,567.50'), 1234567.5, 'R-06: International comma grouping accepted');
  assertEqual(resolveMoneyFieldDisplay({ status: 'PROVIDED', value: '25,00,000' }).state, 'available', 'R-06: valid Indian string available');
  for (const badMoney of ['1,2,,3', '12abc', '', '   ', '1,23,4', 'NaN', Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const res = resolveMoneyFieldDisplay({ status: 'PROVIDED', value: badMoney as unknown as string });
    assertEqual(res.state, 'missing', `R-06: malformed "${String(badMoney)}" must be missing, never available`);
    assertEqual(res.numericValue, null, `R-06: malformed "${String(badMoney)}" numericValue is null`);
    assertEqual(formatMoneyINRDisplay({ status: 'PROVIDED', value: badMoney as unknown as string }), 'Not Available', `R-06: formatMoneyINRDisplay rejects "${String(badMoney)}"`);
  }

  // R-05: Capital composition CALC-14 & partial disclosure tests
  // 1) Missing backend metric (must NOT compute frontend fallback extTarget - totalSecured)
  const capMissingMetric = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-cap-missing-metric',
      capital_target: 10000000,
      arrangement_details: {
        capital_and_valuation: {
          funding_mix: {
            cash_received_inr: { status: 'PROVIDED', value: 2000000 },
            signed_commitments_inr: { status: 'PROVIDED', value: 1000000 },
          },
        },
      },
    })
  );
  assertEqual(capMissingMetric.sections.capitalComposition.data.remainingFundingGap.display, 'Not Available', 'R-05: missing CALC-14 never falls back');
  assertEqual(capMissingMetric.sections.capitalComposition.data.remainingFundingGap.provenance.kind, 'MISSING', 'R-05: missing CALC-14 provenance');

  // 2) Insufficient inputs / invalid inputs backend metric -> never replaced with frontend fallback
  const capInsuffMetric = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-cap-insuff-metric',
      capital_target: 10000000,
      arrangement_details: {
        capital_and_valuation: {
          capital_secured_inr: { status: 'PROVIDED', value: 4000000 },
        },
      },
      calculated_metrics: {
        schema_version: '2.0',
        metrics: {
          remaining_capital_requirement_inr: makeCalc14('INSUFFICIENT_INPUTS', null),
        },
      },
    })
  );
  assertEqual(capInsuffMetric.sections.capitalComposition.data.remainingFundingGap.display, 'Insufficient Inputs', 'R-05: INSUFFICIENT_INPUTS preserved');
  assertEqual(capInsuffMetric.sections.capitalComposition.data.remainingFundingGap.provenance.kind, 'MISSING', 'R-05: INSUFFICIENT_INPUTS provenance');

  // 3) Restricted backend metric -> restricted state, no fallback
  const capRestrictedMetric = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-cap-restricted-metric',
      capital_target: 10000000,
      arrangement_details: {
        capital_and_valuation: {
          capital_secured_inr: { status: 'PROVIDED', value: 4000000 },
        },
      },
      calculated_metrics: {
        schema_version: '2.0',
        metrics: {
          remaining_capital_requirement_inr: makeCalc14('REDACTED_PRE_CONSENT', null, 'POST_CONSENT'),
        },
      },
    })
  );
  assertEqual(capRestrictedMetric.sections.capitalComposition.status, 'restricted', 'R-05: restricted CALC-14 restricts S5');
  assertEqual(capRestrictedMetric.sections.capitalComposition.data.remainingFundingGap.display, 'Disclosed Post-Consent', 'R-05: restricted CALC-14 text');
  assertEqual(capRestrictedMetric.sections.capitalComposition.data.remainingFundingGap.provenance.kind, 'RESTRICTED', 'R-05: restricted CALC-14 provenance');

  // 4) Partial secured-capital disclosure (cash_received provided, signed_commitments missing)
  const capPartialDisclosure = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-cap-partial',
      capital_target: 10000000,
      arrangement_details: {
        capital_and_valuation: {
          funding_mix: {
            cash_received_inr: { status: 'PROVIDED', value: 1500000 },
            signed_commitments_inr: { status: 'NOT_AVAILABLE', value: null },
          },
        },
      },
      calculated_metrics: {
        schema_version: '2.0',
        metrics: {
          remaining_capital_requirement_inr: makeCalc14('INSUFFICIENT_INPUTS', null),
        },
      },
    })
  );
  assertEqual(capPartialDisclosure.sections.capitalComposition.status, 'partial', 'R-05: partial disclosure sets S5 partial');
  assertEqual(capPartialDisclosure.sections.capitalComposition.data.totalSecuredDeclared.disclosureState, 'partial', 'R-05: partial disclosure state');
  assertEqual(capPartialDisclosure.sections.capitalComposition.data.totalSecuredDeclared.value, null, 'R-05: partial mix does not fabricate total');
  assert(
    Boolean(capPartialDisclosure.sections.capitalComposition.data.totalSecuredDeclared.partialDisclosureNote),
    'R-05: partial disclosure note provided'
  );

  // T-F08: intentionally cleared canonical arrays on non-v2 deal must not resurrect v1 fields
  const clearedNonV2 = baseVenture({
    id: 'ven-cleared-v2-arrays',
    operating_track_record: { annual_financials: [], product_lines: [{ name: 'Old Line', annual_revenue_inr: 500000 }] },
    growth_plan: { market_model: { revenue_breakdown: [] } },
    continuity_plan: {},
    custom_answers: {},
    financial_records: { annual_turnover: 9999999 },
    arrangement_details: {
      use_of_capital: 'Old Capex (₹50,00,000)',
      capital_and_valuation: { capital_allocation_items: [] },
    },
  });
  const clearedModel = buildUniversalVentureModel(clearedNonV2);
  assertEqual(clearedModel.sections.businessPerformance.data.legacySnapshot, null, 'T-F08: cleared annual_financials [] blocks legacy snapshot');
  assertEqual(clearedModel.sections.useOfFunds.data.allocationItems.length, 0, 'T-F08: cleared capital_allocation_items [] blocks legacy use_of_capital');
  assertEqual(clearedModel.sections.revenueEcosystem.data.revenueBreakdown.length, 0, 'T-F08: cleared revenue_breakdown [] blocks product_lines');
}

// 7. Missing tickets venture
{
  const noTickets = baseVenture({
    id: 'ven-no-tickets',
    ticket_min: null,
    ticket_max: null,
    proposed_arrangement: 'Structured Debt',
    arrangement_details: {
      arrangement_specific: {
        debt: { interest_rate_pct: 14, tenure_months: 24, repayment_structure_type: 'EMI_REDUCING_BALANCE' },
      },
    },
  });
  const model = buildUniversalVentureModel(noTickets);
  assertEqual(model.sections.interactiveMyMoney.data.calculationEnabled, false, 'Missing tickets disables My Money');
  assertEqual(model.sections.interactiveMyMoney.data.mode, 'DISABLED', 'R-08: Mode disabled');
  assertEqual(model.sections.interactiveMyMoney.data.disabledReason, 'Terms pending founder disclosure', 'R-08: Explicit reason');
  assertEqual(model.sections.interactiveMyMoney.data.provenance.kind, 'MISSING', 'T-F07: Missing provenance distinct from Restricted');
}

// 8. Confidentiality isolation & restricted vs missing provenance (T-F07 & R-08)
{
  const redactedMoneyField = { status: 'REDACTED_PRE_CONSENT', value: null } as unknown as MoneyINRField;
  const unrelatedRedactedDebt = baseVenture({
    id: 'ven-redacted-unrelated',
    proposed_arrangement: 'Structured Debt',
    operating_track_record: {
      schema_version: '2.0',
      current_position: {
        scheduled_debt_repayments: { status: 'NOT_AVAILABLE', redacted: true },
      },
    },
    growth_plan: {
      schema_version: '2.0',
      growth_drivers: {
        scenarios: { redacted: true, note: 'Disclosed post-consent' },
      },
    },
    continuity_plan: {
      schema_version: '2.0',
      founder_governance: {
        founder_ownership_redacted: true,
        founder_ownership_pct: null,
      },
    },
    arrangement_details: {
      arrangement_specific: {
        debt: { interest_rate_pct: 14, tenure_months: 24, repayment_structure_type: 'EMI_REDUCING_BALANCE' },
      },
      capital_and_valuation: {
        cap_table_redacted: true,
        partial_funding_redacted: true,
        deployment_milestones_redacted: true,
        funding_mix: {
          cash_received_inr: redactedMoneyField,
        },
      },
      returns: {
        downside_redacted: true,
        additional_capital_obligations: {
          redacted: true,
          amount_inr: redactedMoneyField,
        },
      },
    },
    venture_story: {
      governance_risk_exit: {
        exit_conditions_redacted: true,
        legal_disputes: { pending_litigation: true, details_redacted: true },
      },
    },
  });

  const modelUnrelated = buildUniversalVentureModel(unrelatedRedactedDebt);
  assertEqual(modelUnrelated.sections.businessPerformance.status, 'restricted', 'R-08: S3 restricted');
  assertEqual(modelUnrelated.sections.marketAndGrowth.status, 'restricted', 'R-08: S4 restricted');
  assertEqual(modelUnrelated.sections.capitalComposition.status, 'restricted', 'R-08: S5 restricted');
  assertEqual(modelUnrelated.sections.useOfFunds.status, 'restricted', 'R-08: S6 restricted');
  assertEqual(modelUnrelated.sections.followYourMoney.status, 'restricted', 'R-08: S8 restricted');
  assertEqual(modelUnrelated.sections.returnsAndDownside.status, 'restricted', 'R-08: S10 restricted');
  assertEqual(modelUnrelated.sections.founderAndTeam.status, 'restricted', 'R-08: S11 restricted');
  assertEqual(modelUnrelated.sections.investorRightsAndExit.status, 'restricted', 'R-08: S13 restricted');
  assertEqual(modelUnrelated.sections.trustEvidenceAndRisks.status, 'restricted', 'R-08: S14 restricted');
  assertEqual(modelUnrelated.sections.trustEvidenceAndRisks.data.legalDisputes.detailsRedacted, true, 'R-08: S14 detailsRedacted');
  assertEqual(
    modelUnrelated.sections.interactiveMyMoney.data.calculationEnabled,
    true,
    'T-F07: unrelated cap_table/obligations redaction MUST NOT disable Structured Debt calculation'
  );

  // Now redact a contributing calculation input -> My Money must disable with RESTRICTED provenance
  const inputRedacted = baseVenture({
    id: 'ven-redacted-input',
    proposed_arrangement: 'Structured Debt',
    arrangement_details: {
      arrangement_specific: {
        debt: {
          interest_rate_pct: redactedMoneyField as unknown as number,
          tenure_months: 24,
          repayment_structure_type: 'EMI_REDUCING_BALANCE',
        },
      },
    },
  });
  const modelInputRedacted = buildUniversalVentureModel(inputRedacted);
  assertEqual(modelInputRedacted.sections.interactiveMyMoney.status, 'restricted', 'R-08: S7 restricted when rate redacted');
  assertEqual(modelInputRedacted.sections.interactiveMyMoney.data.calculationEnabled, false, 'R-08: S7 disabled when input redacted');
  assertEqual(modelInputRedacted.sections.interactiveMyMoney.data.provenance.kind, 'RESTRICTED', 'T-F07: distinct RESTRICTED provenance');
}

// 9. F-1: Legacy v1.0 ven-film-01 fixture exposes partial legacy snapshots without enabling calculations, and never falls back in v2/cleared containers
{
  const filmV1Fixture = baseVenture({
    id: 'ven-film-01',
    proposed_arrangement: 'Fractional Equity Participation with Screen Credits',
    capital_target: 60000000,
    ticket_min: 2500000,
    ticket_max: 20000000,
    custom_answers: {
      business_type: 'FILM_ENTERTAINMENT',
      proposed_arrangement: 'FRACTIONAL_EQUITY_UNITS',
    },
    continuity_plan: undefined,
    calculated_metrics: { schema_version: '2.0', metrics: {} },
    arrangement_details: {
      total_budget: 120000000,
      capital_sought: 60000000,
      unit_price: 2500000,
      total_units: 24,
      waterfall_recovery_order:
        '1. P&A costs -> 2. Investor Principal Recoupment (First Out) -> 3. Talent Backend Pool -> 4. Equity Profit Split',
      credit_tiers: [
        { tier: 'Associate Producer', min_investment: '₹25 Lakhs (1 Unit)', perks: 'Title credit' },
        { tier: 'Co-Producer', min_investment: '₹50 Lakhs (2 Units)', perks: 'Separate title card' },
      ],
    },
    operating_track_record: {
      past_projects: '2 Feature Films delivered (2021 & 2023), cumulative theatrical gross ₹42 Cr',
      declared_box_office_multipliers: '5x to 7x for comparable category films (Hanu-Man, Karthikeya 2)',
      declared_box_office_label: 'Historical Industry Benchmark (Not a Guaranteed Return)',
      distribution_loi: 'Non-binding Letter of Intent received from 2 regional distributors for Nizam & Ceeded territories',
    },
    growth_plan: {
      theatrical_release_window: 'Q4 2027 (Diwali Festival Window)',
      satellite_ott_strategy: 'Direct-to-digital pre-sale talks initiated with Zee5 & Prime Video post-first look teaser',
      music_rights_valuation: 'Projected ₹2.5 Cr audio/music rights recovery backed by Sam CS composition deal',
    },
    venture_story: {
      venture_overview: "Mythological action thriller 'Garuda' produced by Vayuputra Productions.",
      current_position: 'Script locked, primary cast signed, visual effects pre-visualization completed for 18 core action sequences.',
      opportunity: 'Pan-Indian demand for visual folklore spectacles.',
      use_of_capital: 'Production shooting schedule (₹3.8 Cr), VFX & CGI pipeline (₹1.8 Cr), Sound design & post-production (₹40 L).',
      execution_capability: 'Production house with 2 profitable regional releases, veteran VFX supervisors.',
      risks_and_dependencies: 'Release window competition, VFX schedule overruns, and censor certification clearance.',
      investor_participation: 'Tiered screen credits (Associate to Main Producer), quarterly audited line-item expense ledger.',
      evidence_and_next_steps: 'Script copyright and crew contracts verified.',
    },
    missing_information: [
      'Final binding Long-Form Agreement for Hindi dubbing satellite rights.',
      'Independent completion bond insurance quotation.',
    ],
  });

  const filmModel = buildUniversalVentureModel(filmV1Fixture);

  assertEqual(filmModel.sections.businessPerformance.status, 'partial', 'F-1 S3: partial on legacy v1 fixture');
  assert(
    Boolean(filmModel.sections.businessPerformance.data.legacySnapshot?.items.some((i) => i.label === 'Current Position (Legacy)')),
    'F-1 S3: current_position present in legacy snapshot'
  );

  assertEqual(filmModel.sections.marketAndGrowth.status, 'partial', 'F-1 S4: partial on legacy v1 fixture');
  assert(
    Boolean(filmModel.sections.marketAndGrowth.data.legacySnapshot?.items.some((i) => i.value.includes('5x to 7x'))),
    'F-1 S4: box office multipliers present in legacy snapshot'
  );
  assert(
    Boolean(filmModel.sections.marketAndGrowth.data.legacySnapshot?.items.some((i) => i.label === 'Target Release Window (Legacy)')),
    'F-1 S4: theatrical release window present in legacy snapshot'
  );

  assertEqual(filmModel.sections.useOfFunds.status, 'partial', 'F-1 S6: partial on legacy v1 use_of_capital');
  assertEqual(filmModel.sections.useOfFunds.data.estimatedFromLegacy, true, 'F-1 S6: marked estimatedFromLegacy');
  assertEqual(filmModel.sections.useOfFunds.data.allocationItems.length, 3, 'F-1 S6: parsed 3 allocation items');
  assert(
    Boolean(filmModel.sections.useOfFunds.data.legacyProseSummary?.includes('Production shooting schedule')),
    'F-1 S6: preserves raw legacy prose summary'
  );

  assertEqual(filmModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'F-1 S7: My Money calculation stays disabled');
  assertEqual(
    filmModel.sections.interactiveMyMoney.data.disabledReason,
    'Unit availability not confirmed',
    'F-1 S7: preserves R-02 disabled reason'
  );
  assertEqual(filmModel.sections.interactiveMyMoney.data.investorBenefits.length, 2, 'F-1 S7: credit tiers preserved on v1');

  assertEqual(filmModel.sections.revenueEcosystem.status, 'partial', 'F-1 S9: partial on legacy revenue channels');
  assertEqual(filmModel.sections.revenueEcosystem.data.plannedChannels.length, 4, 'F-1 S9: 4 legacy revenue channels restored');
  assertEqual(
    filmModel.sections.revenueEcosystem.data.legacySnapshot ?? null,
    null,
    'G-3 S9: omits duplicate legacySnapshot items already rendered as plannedChannels'
  );

  assertEqual(filmModel.sections.founderAndTeam.status, 'partial', 'F-1 S11: partial with legacy execution snapshot');
  assert(
    Boolean(filmModel.sections.founderAndTeam.data.legacySnapshot?.items.some((i) => i.label === 'Past Projects (Legacy)')),
    'F-1 S11: past_projects restored in legacy snapshot'
  );

  assertEqual(filmModel.sections.investorRightsAndExit.status, 'partial', 'F-1 S13: partial with legacy investor_participation');
  assert(
    Boolean(filmModel.sections.investorRightsAndExit.data.legacySnapshot?.items.some((i) => i.label === 'Investor Participation & Rights (Legacy)')),
    'F-1 S13: investor_participation restored in legacy snapshot'
  );

  assertEqual(filmModel.sections.trustEvidenceAndRisks.status, 'partial', 'F-1 S14: partial with legacy risks & evidence');
  assert(
    Boolean(filmModel.sections.trustEvidenceAndRisks.data.legacySnapshot?.items.some((i) => i.label === 'Risks & Dependencies (Legacy)')),
    'F-1 S14: risks_and_dependencies restored in legacy snapshot'
  );

  // Canonical v2 venture with same legacy prose MUST NOT resurrect legacy snapshots
  const canonicalV2SameProse = baseVenture({
    ...filmV1Fixture,
    id: 'ven-v2-no-legacy-resurrection',
    custom_answers: { ...filmV1Fixture.custom_answers, schema_version: '2.0' },
    continuity_plan: { schema_version: '2.0' },
    operating_track_record: { ...filmV1Fixture.operating_track_record, schema_version: '2.0' },
    growth_plan: { ...filmV1Fixture.growth_plan, schema_version: '2.0' },
  });
  const v2NoResModel = buildUniversalVentureModel(canonicalV2SameProse);
  assertEqual(v2NoResModel.sections.marketAndGrowth.status, 'missing', 'F-1 v2: S4 never falls back to legacy prose');
  assertEqual(v2NoResModel.sections.marketAndGrowth.data.legacySnapshot ?? null, null, 'F-1 v2: S4 legacySnapshot null');
  assertEqual(v2NoResModel.sections.useOfFunds.status, 'missing', 'F-1 v2: S6 never falls back to legacy use_of_capital');
  assertEqual(v2NoResModel.sections.revenueEcosystem.status, 'missing', 'F-1 v2: S9 never falls back to legacy channels');
  assertEqual(v2NoResModel.sections.investorRightsAndExit.status, 'missing', 'F-1 v2: S13 never falls back');
  assertEqual(v2NoResModel.sections.trustEvidenceAndRisks.data.legacySnapshot ?? null, null, 'F-1 v2: S14 legacySnapshot null');

  // Non-v2 venture with explicitly cleared canonical containers MUST NOT fall back
  const nonV2Cleared = baseVenture({
    ...filmV1Fixture,
    id: 'ven-v1-cleared-no-resurrection',
    growth_plan: {
      ...filmV1Fixture.growth_plan,
      market_model: { comparables: [], revenue_breakdown: [] },
    },
    arrangement_details: {
      ...filmV1Fixture.arrangement_details,
      planned_revenue_channels: [],
      capital_and_valuation: { capital_allocation_items: [] },
    },
    venture_story: {
      ...filmV1Fixture.venture_story,
      governance_risk_exit: { risk_register: [] },
    },
  });
  const clearedModel = buildUniversalVentureModel(nonV2Cleared);
  assertEqual(clearedModel.sections.marketAndGrowth.status, 'missing', 'F-1 cleared: S4 market_model prevents legacy fallback');
  assertEqual(clearedModel.sections.useOfFunds.status, 'missing', 'F-1 cleared: S6 cleared array prevents legacy fallback');
  assertEqual(clearedModel.sections.revenueEcosystem.status, 'missing', 'F-1 cleared: S9 cleared array prevents legacy fallback');
  assertEqual(clearedModel.sections.investorRightsAndExit.status, 'missing', 'F-1 cleared: S13 defined governance prevents legacy fallback');
  assertEqual(clearedModel.sections.trustEvidenceAndRisks.data.legacySnapshot ?? null, null, 'F-1 cleared: S14 risk_register prevents legacy fallback');
}

// 10. G-2: Canonical v2 detection from founder containers only (never calculated_metrics.schema_version)
{
  const legacyWithBackendMetricsV2 = baseVenture({
    id: 'ven-g2-metrics-v2-only',
    custom_answers: { business_type: 'FILM_ENTERTAINMENT' },
    operating_track_record: { past_projects: 'Prior release' },
    growth_plan: { theatrical_release_window: 'Q4 2027' },
    continuity_plan: {},
    calculated_metrics: { schema_version: '2.0', metrics: {} },
  });
  assertEqual(
    isCanonicalV2Venture(legacyWithBackendMetricsV2),
    false,
    'G-2: calculated_metrics.schema_version === "2.0" alone must NOT mark venture as canonical v2'
  );

  // Separately verify each founder container alone marks canonical v2
  assertEqual(
    isCanonicalV2Venture({ ...legacyWithBackendMetricsV2, operating_track_record: { schema_version: '2.0' } }),
    true,
    'G-2: operating_track_record.schema_version === "2.0" marks v2'
  );
  assertEqual(
    isCanonicalV2Venture({ ...legacyWithBackendMetricsV2, growth_plan: { schema_version: '2.0' } }),
    true,
    'G-2: growth_plan.schema_version === "2.0" marks v2'
  );
  assertEqual(
    isCanonicalV2Venture({ ...legacyWithBackendMetricsV2, continuity_plan: { schema_version: '2.0' } }),
    true,
    'G-2: continuity_plan.schema_version === "2.0" marks v2'
  );
  assertEqual(
    isCanonicalV2Venture({ ...legacyWithBackendMetricsV2, custom_answers: { schema_version: '2.0' } }),
    true,
    'G-2: custom_answers.schema_version === "2.0" marks v2'
  );

  // Canonical v2 venture carrying legacy strings returns null from every legacy extractor & no section shows legacy snapshots
  const v2WithLegacyStrings = baseVenture({
    id: 'ven-g2-canonical-with-legacy-strings',
    custom_answers: { schema_version: '2.0' },
    operating_track_record: {
      schema_version: '2.0',
      past_projects: '2 historical films',
      declared_box_office_multipliers: '5x–7x benchmark',
      distribution_loi: 'Regional LOI',
    },
    growth_plan: {
      schema_version: '2.0',
      theatrical_release_window: 'Diwali 2027',
      satellite_ott_strategy: 'OTT talks',
      music_rights_valuation: '₹2.5 Cr',
    },
    continuity_plan: { schema_version: '2.0' },
    venture_story: {
      opportunity: 'Legacy market opportunity prose',
      current_position: 'Legacy current position prose',
      execution_capability: 'Legacy execution prose',
      investor_participation: 'Legacy investor participation prose',
      risks_and_dependencies: 'Legacy risk prose',
      use_of_capital: 'Shooting (₹3.8 Cr)',
      evidence_and_next_steps: 'Legacy evidence prose',
    },
    calculated_metrics: { schema_version: '2.0', metrics: {} },
  });

  assertEqual(extractLegacyPerformanceSnapshot(v2WithLegacyStrings), null, 'G-2: S3 legacy extractor returns null for v2');
  assertEqual(extractLegacyMarketSnapshot(v2WithLegacyStrings), null, 'G-2: S4 legacy extractor returns null for v2');
  const v2RevLegacy = extractLegacyRevenueSnapshot(v2WithLegacyStrings);
  assertEqual(v2RevLegacy.channels.length, 0, 'G-2: S9 legacy channels empty for v2');
  assertEqual(v2RevLegacy.snapshot, null, 'G-2: S9 legacy snapshot null for v2');
  assertEqual(extractLegacyTeamSnapshot(v2WithLegacyStrings), null, 'G-2: S11 legacy extractor returns null for v2');
  assertEqual(extractLegacyRightsSnapshot(v2WithLegacyStrings), null, 'G-2: S13 legacy extractor returns null for v2');
  assertEqual(extractLegacyTrustSnapshot(v2WithLegacyStrings), null, 'G-2: S14 legacy extractor returns null for v2');
  assertEqual(parseLegacyUseOfCapitalItems(v2WithLegacyStrings).length, 0, 'G-2: S6 legacy parser empty for v2');

  const v2CleanModel = buildUniversalVentureModel(v2WithLegacyStrings);
  assertEqual(v2CleanModel.sections.businessPerformance.data.legacySnapshot ?? null, null, 'G-2 model: no S3 legacySnapshot');
  assertEqual(v2CleanModel.sections.marketAndGrowth.data.legacySnapshot ?? null, null, 'G-2 model: no S4 legacySnapshot');
  assertEqual(v2CleanModel.sections.useOfFunds.data.estimatedFromLegacy, false, 'G-2 model: S6 not estimatedFromLegacy');
  assertEqual(v2CleanModel.sections.useOfFunds.data.legacyProseSummary ?? null, null, 'G-2 model: no S6 legacyProseSummary');
  assertEqual(v2CleanModel.sections.revenueEcosystem.data.legacySnapshot ?? null, null, 'G-2 model: no S9 legacySnapshot');
  assertEqual(v2CleanModel.sections.founderAndTeam.data.legacySnapshot ?? null, null, 'G-2 model: no S11 legacySnapshot');
  assertEqual(v2CleanModel.sections.investorRightsAndExit.data.legacySnapshot ?? null, null, 'G-2 model: no S13 legacySnapshot');
  assertEqual(v2CleanModel.sections.trustEvidenceAndRisks.data.legacySnapshot ?? null, null, 'G-2 model: no S14 legacySnapshot');
}

// 11. T2A-02: getSelectableParticipationOptions pure rules (disabled, unit availability, ticket bounds)
{
  // Disabled calculation -> always []
  assertEqual(
    getSelectableParticipationOptions(
      {
        minINR: 2500000,
        maxINR: 5000000,
        capitalTargetINR: 60000000,
        unitPriceINR: 2500000,
        totalUnits: 24,
        availableUnits: 10,
        selectedINR: null,
        selectedUnits: null,
      },
      false
    ).length,
    0,
    'T2A-02: disabled calculation returns empty selectable options'
  );

  // Unit mode: never fall back to totalUnits when availableUnits missing
  assertEqual(
    getSelectableParticipationOptions(
      {
        minINR: 2500000,
        maxINR: 20000000,
        capitalTargetINR: 60000000,
        unitPriceINR: 2500000,
        totalUnits: 24,
        availableUnits: null,
        selectedINR: 2500000,
        selectedUnits: 1,
      },
      true
    ).length,
    0,
    'T2A-02: missing availableUnits returns [] even when totalUnits=24'
  );

  // H-1: arrangement_details.available_units alone (no funding_mix commitments) must NOT enable unit calc
  const declaredAvailWithoutCommitments = baseVenture({
    id: 'ven-h1-unread-available-units',
    proposed_arrangement: 'FRACTIONAL_EQUITY_UNITS',
    capital_target: 60000000,
    ticket_min: 2500000,
    ticket_max: 20000000,
    arrangement_details: {
      unit_price: 2500000,
      total_units: 24,
      available_units: 10,
    } as any,
  });
  const h1Model = buildUniversalVentureModel(declaredAvailWithoutCommitments);
  assertEqual(
    h1Model.sections.interactiveMyMoney.data.calculationEnabled,
    false,
    'H-1: available_units without funding_mix commitments keeps calc disabled'
  );
  assertEqual(
    h1Model.sections.interactiveMyMoney.data.disabledReason,
    'Unit availability not confirmed',
    'H-1: explicit disabled reason when commitments absent'
  );
  assertEqual(
    h1Model.sections.interactiveMyMoney.data.bounds.availableUnits ?? null,
    null,
    'H-1: bounds.availableUnits stays null when disabled'
  );
  assertEqual(
    getSelectableParticipationOptions(
      h1Model.sections.interactiveMyMoney.data.bounds,
      h1Model.sections.interactiveMyMoney.data.calculationEnabled
    ).length,
    0,
    'H-1: zero amount/unit options emitted when disabled'
  );

  // Unit mode: availableUnits=3, ticket_max=50L -> only 1 & 2 units
  const limitedOpts = getSelectableParticipationOptions(
    {
      minINR: 2500000,
      maxINR: 5000000,
      capitalTargetINR: 60000000,
      unitPriceINR: 2500000,
      totalUnits: 24,
      availableUnits: 3,
      selectedINR: 2500000,
      selectedUnits: 1,
    },
    true
  );
  assertEqual(limitedOpts.map((o) => o.units).join(','), '1,2', 'T2A-02: unit options respect ticket_max=50L and avail=3');

  // Unit mode with invalid ticket bounds (max > capital_target) -> bounds ignored as limits, availability still enforced
  const invalidBoundsUnitOpts = getSelectableParticipationOptions(
    {
      minINR: 10000000,
      maxINR: 90000000,
      capitalTargetINR: 60000000,
      unitPriceINR: 2500000,
      totalUnits: 24,
      availableUnits: 2,
      selectedINR: null,
      selectedUnits: null,
    },
    true
  );
  assertEqual(
    invalidBoundsUnitOpts.map((o) => o.units).join(','),
    '1,2',
    'T2A-02: invalid bounds do not cap units, but availableUnits=2 still gates options'
  );

  // Amount mode: valid bounds vs invalid bounds
  const amtOpts = getSelectableParticipationOptions(
    {
      minINR: 500000,
      maxINR: 2500000,
      capitalTargetINR: 10000000,
      unitPriceINR: null,
      totalUnits: null,
      availableUnits: null,
      selectedINR: 500000,
      selectedUnits: null,
    },
    true
  );
  assertEqual(
    amtOpts.map((o) => o.amountINR).join(','),
    '500000,1500000,2500000',
    'T2A-02: valid amount bounds produce min/mid/max'
  );

  assertEqual(
    getSelectableParticipationOptions(
      {
        minINR: null,
        maxINR: 2500000,
        capitalTargetINR: 10000000,
        unitPriceINR: null,
        totalUnits: null,
        availableUnits: null,
        selectedINR: null,
        selectedUnits: null,
      },
      true
    ).length,
    0,
    'T2A-02: invalid amount bounds return [] without invented midpoints'
  );
}

// 12. T2A-03: Canonical explicit null/cleared values stop legacy fallbacks; non-v2 absent keys fall back
{
  const explicitNullV2 = baseVenture({
    id: 'ven-t2a-03-v2-nulls',
    proposed_arrangement: 'DEBT',
    custom_answers: { schema_version: '2.0' },
    operating_track_record: {
      schema_version: '2.0',
      annual_financials: [
        { period: 'FY24', period_type: 'FULL_FY', revenue_inr: { status: 'PROVIDED', value: 5000000 } } as any,
      ],
      top_customers_summary: { summary: 'Legacy top customer summary must stay ignored' },
    },
    financial_records: { periods: [] },
    growth_plan: {
      schema_version: '2.0',
      market_model: { customer_concentration: null as any, revenue_breakdown: null as any },
    },
    continuity_plan: { schema_version: '2.0' },
    arrangement_details: {
      waterfall_recovery_order: 'Legacy waterfall order',
      repayment_conflict_note: 'Legacy conflict note',
      payout_frequency: 'Quarterly Legacy',
      interest_rate: 15,
      tenure_months: 24,
      credit_tiers: [{ tier: 'Old Tier', perks: 'Should stay ignored' }],
      investor_benefits: [],
      arrangement_specific: {
        debt: {
          interest_rate_pct: null as unknown as number,
          tenure_months: null as unknown as number,
          repayment_structure_type: 'EMI_REDUCING_BALANCE',
        },
      },
      returns: {
        payout_definitions: { priority_order: null as unknown as string },
        repayment_conflict_note: null as unknown as string,
        payout_frequency: null as unknown as string,
      },
    },
  });

  const explicitNullModel = buildUniversalVentureModel(explicitNullV2);
  assertEqual(
    explicitNullModel.sections.followYourMoney.data.waterfallRecoveryOrder,
    null,
    'T2A-03: explicit priority_order: null stops fallback to legacy arrangement_details.waterfall_recovery_order'
  );
  assertEqual(
    explicitNullModel.sections.followYourMoney.data.repaymentConflictNote,
    null,
    'T2A-03: explicit repayment_conflict_note: null stops fallback'
  );
  assertEqual(
    explicitNullModel.sections.revenueEcosystem.data.customerConcentration,
    null,
    'T2A-03: explicit customer_concentration: null stops fallback to top_customers_summary'
  );
  assertEqual(
    explicitNullModel.sections.returnsAndDownside.data.payoutFrequency,
    null,
    'T2A-03: explicit payout_frequency: null stops fallback'
  );
  assertEqual(
    explicitNullModel.sections.businessPerformance.data.periods.length,
    0,
    'T2A-03: explicit financial_records.periods [] stops fallback to annual_financials'
  );
  assertEqual(
    explicitNullModel.sections.interactiveMyMoney.data.calculationEnabled,
    false,
    'T2A-03: explicit debt null rate/tenure disables calculation instead of falling back to arrangement_details legacy keys'
  );

  // Non-v2 with canonical key absent -> falls back to legacy
  const nonV2AbsentKeys = baseVenture({
    id: 'ven-t2a-03-nonv2-absent',
    custom_answers: {},
    operating_track_record: {},
    growth_plan: {},
    continuity_plan: {},
    arrangement_details: {
      waterfall_recovery_order: '1. Senior Ops -> 2. Investor First Out',
      repayment_conflict_note: 'Priority clarification pending',
      payout_frequency: 'Quarterly Legacy',
    },
  });
  const nonV2FallbackModel = buildUniversalVentureModel(nonV2AbsentKeys);
  assertEqual(
    nonV2FallbackModel.sections.followYourMoney.data.waterfallRecoveryOrder,
    '1. Senior Ops -> 2. Investor First Out',
    'T2A-03: non-v2 with absent priority_order falls back to legacy waterfall_recovery_order'
  );
  assertEqual(
    nonV2FallbackModel.sections.followYourMoney.data.repaymentConflictNote,
    'Priority clarification pending',
    'T2A-03: non-v2 with absent conflict note falls back'
  );
}

// 13. T2A-04 & T2A-06: Revenue channel status enum normalization & isFilmSector routing coverage
{
  assertEqual(normalizeRevenueChannelStatus('Unverified / Unsigned LOI'), 'UNVERIFIED', 'T2A-04: negative unverified wins');
  assertEqual(normalizeRevenueChannelStatus('Not Verified'), 'UNVERIFIED', 'T2A-04: Not Verified -> UNVERIFIED');
  assertEqual(normalizeRevenueChannelStatus('Unsigned Contract'), 'UNSIGNED', 'T2A-04: Unsigned -> UNSIGNED');
  assertEqual(normalizeRevenueChannelStatus('Inactive'), 'INACTIVE', 'T2A-04: Inactive -> INACTIVE');
  assertEqual(normalizeRevenueChannelStatus('Non-Binding LOI'), 'PLANNED', 'T2A-04: Non-Binding LOI -> PLANNED');
  assertEqual(normalizeRevenueChannelStatus('Signed Agreement'), 'SIGNED', 'T2A-04: Signed -> SIGNED');
  assertEqual(normalizeRevenueChannelStatus('Active'), 'ACTIVE', 'T2A-04: Active -> ACTIVE');
  assertEqual(normalizeRevenueChannelStatus('Verified'), 'VERIFIED', 'T2A-04: Verified -> VERIFIED');
  assertEqual(normalizeRevenueChannelStatus('Something custom'), 'UNKNOWN', 'T2A-04: Unknown text -> UNKNOWN');

  const revStatusModel = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-t2a-04-rev',
      arrangement_details: {
        planned_revenue_channels: [
          { title: 'Signed Offtake', detail: 'Contracted', status: 'SIGNED' },
          { title: 'Unverified LOI', detail: 'Draft', statusLabel: 'Unverified / Unsigned LOI' },
          { title: 'Reviewer Checked Line', detail: 'Audited', status: 'VERIFIED', verified_by_reviewer: true },
        ],
      },
    })
  );
  const channels = revStatusModel.sections.revenueEcosystem.data.plannedChannels;
  assertEqual(channels[0].status, 'SIGNED', 'T2A-04 model: SIGNED preserved');
  assertEqual(channels[0].provenance.kind, 'FOUNDER_REPORTED', 'T2A-04 model: founder SIGNED gets FOUNDER_REPORTED');
  assertEqual(channels[1].status, 'UNVERIFIED', 'T2A-04 model: Unverified LOI normalized to UNVERIFIED');
  assertEqual(channels[2].provenance.kind, 'CHECKED', 'T2A-04 model: reviewer-verified gets CHECKED provenance');

  // T2A-06: isFilmSector positive & negative assertions
  assertEqual(isFilmSector(baseVenture({ sector: 'Film / Entertainment', custom_answers: {} })), true, 'T2A-06: Film / Entertainment true');
  assertEqual(isFilmSector(baseVenture({ sector: 'Cinema', custom_answers: {} })), true, 'T2A-06: Cinema true');
  assertEqual(isFilmSector(baseVenture({ sector: 'Creative Media', custom_answers: {} })), true, 'T2A-06: Creative Media true');
  assertEqual(
    isFilmSector(baseVenture({ sector: 'Consumer Goods', custom_answers: { business_type: 'FILM_ENTERTAINMENT' } })),
    true,
    'T2A-06: business_type FILM_ENTERTAINMENT true'
  );
  assertEqual(isFilmSector(baseVenture({ sector: 'Manufacturing / Industrial', custom_answers: {} })), false, 'T2A-06: Manufacturing false');
  assertEqual(isFilmSector(baseVenture({ sector: 'Healthcare', custom_answers: {} })), false, 'T2A-06: Healthcare false');
  assertEqual(isFilmSector(baseVenture({ sector: 'Real Estate', custom_answers: {} })), false, 'T2A-06: Real Estate false');
  assertEqual(isFilmSector(baseVenture({ sector: 'Logistics', custom_answers: {} })), false, 'T2A-06: Logistics false');
  assertEqual(isFilmSector(baseVenture({ sector: 'Retail / Footwear', custom_answers: {} })), false, 'T2A-06: Retail / Footwear false');
  assertEqual(isFilmSector(null), false, 'T2A-06: null venture false');

  // Second non-seed film fixture (Cinema, non-v2, no units, only ticket bounds)
  const secondFilm = baseVenture({
    id: 'ven-cinema-second',
    sector: 'Cinema',
    proposed_arrangement: 'Participation Units',
    capital_target: 20000000,
    ticket_min: 1000000,
    ticket_max: 5000000,
    custom_answers: {},
    operating_track_record: { past_projects: '1 regional feature' },
    growth_plan: {},
    continuity_plan: {},
  });
  const secondFilmModel = buildUniversalVentureModel(secondFilm);
  assertEqual(secondFilmModel.allSections.length, 15, 'T2A-06: second film fixture builds all 15 sections');
  assertEqual(secondFilmModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'T2A-06: missing units keeps calculation disabled');
  assertEqual(secondFilmModel.sections.founderAndTeam.status, 'partial', 'T2A-06: non-v2 cinema legacy snapshot preserved');
}

// 14. T2A-07: Section 14 recursively strips restricted reviewer subkeys at top-level and nested depths
{
  const leakedFindingsVenture = baseVenture({
    id: 'ven-t2a-07-leaked-ddf',
    due_diligence_findings: {
      internal_notes: 'TOP_LEVEL_SECRET_01',
      private_notes: ['TOP_LEVEL_SECRET_02'],
      financials: {
        status: 'VERIFIED',
        finding: 'Verified revenue ledger.',
        reviewer_notes: 'NESTED_SECRET_03',
        working_papers: { file: 'WP-1', memo: 'NESTED_SECRET_04' },
        attachments: [{ restricted_evidence: 'ARRAY_SECRET_05', internal_assessment: 'ARRAY_SECRET_06' }],
      } as any,
    },
    diligence_brief: {
      internal_assessment: 'BRIEF_SECRET_07',
      financials: {
        status: 'VERIFIED',
        finding: 'Safe summary',
        reviewer_notes: 'BRIEF_NESTED_SECRET_08',
      },
    } as any,
  });

  const s14Model = buildUniversalVentureModel(leakedFindingsVenture);
  const serializedS14 = JSON.stringify(s14Model.sections.trustEvidenceAndRisks.data);
  for (const marker of [
    'TOP_LEVEL_SECRET_01',
    'TOP_LEVEL_SECRET_02',
    'NESTED_SECRET_03',
    'NESTED_SECRET_04',
    'ARRAY_SECRET_05',
    'ARRAY_SECRET_06',
    'BRIEF_SECRET_07',
    'BRIEF_NESTED_SECRET_08',
  ]) {
    assert(!serializedS14.includes(marker), `T2A-07: S14 output leaked marker ${marker}`);
  }
  assertEqual(s14Model.sections.trustEvidenceAndRisks.data.diligenceFindings[0].badge.status, 'VERIFIED', 'T2A-07: non-restricted finding still preserved');
}

// 15. B-6: All 7 seed ventures build cleanly, preserve exact main calculation baselines, have no lost content, and emit zero NaN/Infinity/undefined/[object Object]
{
  const BASELINE_EXPECTATIONS: Record<
    string,
    { arrangementKind: string; mode: string; calculationEnabled: boolean; disabledReason: string | null | undefined }
  > = {
    'ven-film-01': {
      arrangementKind: 'UNITS',
      mode: 'DISABLED',
      calculationEnabled: false,
      disabledReason: 'Unit availability not confirmed',
    },
    'ven-debt-03': {
      arrangementKind: 'LEGACY_V1',
      mode: 'DISABLED',
      calculationEnabled: false,
      disabledReason: 'Legacy narrative terms only — structured schedule pending founder disclosure',
    },
    'ven-malabar-01': {
      arrangementKind: 'DEBT',
      mode: 'INR_AMOUNT',
      calculationEnabled: true,
      disabledReason: undefined,
    },
    'ven-health-05': {
      arrangementKind: 'PARTIAL_BUYOUT',
      mode: 'DISABLED',
      calculationEnabled: false,
      disabledReason: 'Terms pending founder disclosure',
    },
    'ven-logistics-04': {
      arrangementKind: 'EQUITY',
      mode: 'DISABLED',
      calculationEnabled: false,
      disabledReason: 'Terms pending founder disclosure',
    },
    'ven-shoe-02': {
      arrangementKind: 'REVENUE_SHARE',
      mode: 'DISABLED',
      calculationEnabled: false,
      disabledReason: 'Terms pending founder disclosure',
    },
    'ven-re-06': {
      arrangementKind: 'LEGACY_V1',
      mode: 'DISABLED',
      calculationEnabled: false,
      disabledReason: 'Legacy narrative terms only — structured schedule pending founder disclosure',
    },
  };

  // Explicit keys intentionally not echoed verbatim in section data (e.g. standalone label metadata merged or purely internal markers)
  const EXEMPT_LEAF_KEYS = new Set<string>([]);

  const collectLeaves = (
    node: unknown,
    prefix: string,
    out: Array<{ path: string; value: string | number }>
  ): void => {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      if (node.trim().length > 0) out.push({ path: prefix, value: node });
      return;
    }
    if (typeof node === 'number') {
      if (Number.isFinite(node)) out.push({ path: prefix, value: node });
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, idx) => collectLeaves(item, `${prefix}[${idx}]`, out));
      return;
    }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (EXEMPT_LEAF_KEYS.has(k)) continue;
        collectLeaves(v, `${prefix}.${k}`, out);
      }
    }
  };

  const assertAllFiniteNumbers = (node: unknown, path: string): void => {
    if (node === null || node === undefined) return;
    if (typeof node === 'number') {
      assert(Number.isFinite(node), `T2B-07: non-finite number at ${path}: ${String(node)}`);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, idx) => assertAllFiniteNumbers(item, `${path}[${idx}]`));
      return;
    }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        assertAllFiniteNumbers(v, `${path}.${k}`);
      }
    }
  };

  // T2B-05: allowlist entries themselves map each (container, key) uniquely
  const mapPairKeys = new Set(LEGACY_FIELD_MAP.map((e) => `${e.container}.${e.key}`));
  assertEqual(
    mapPairKeys.size,
    LEGACY_FIELD_MAP.length,
    'T2B-05: LEGACY_FIELD_MAP must contain unique (container, key) pairs'
  );

  const allMissing: string[] = [];
  for (const seed of ALL_SEED_VENTURES) {
    const model = buildUniversalVentureModel(seed);
    assertEqual(model.allSections.length, 15, `B-6 (${seed.id}): must return all 15 sections`);

    // T2B-07 #5: walk model recursively before serializing to catch NaN/Infinity numbers
    assertAllFiniteNumbers(model.sections, `sections(${seed.id})`);

    const baseline = BASELINE_EXPECTATIONS[seed.id];
    assert(Boolean(baseline), `B-6: baseline expectation defined for ${seed.id}`);
    const myMoney = model.sections.interactiveMyMoney.data;
    assertEqual(myMoney.arrangementKind, baseline.arrangementKind, `B-6 (${seed.id}): arrangementKind matches main`);
    assertEqual(myMoney.mode, baseline.mode, `B-6 (${seed.id}): MyMoney mode matches main`);
    assertEqual(myMoney.calculationEnabled, baseline.calculationEnabled, `B-6 (${seed.id}): calculationEnabled matches main`);
    assertEqual(myMoney.disabledReason, baseline.disabledReason, `B-6 (${seed.id}): disabledReason matches main`);

    const modelSerialized = JSON.stringify(model.sections);
    for (const sec of model.allSections) {
      const secSerialized = JSON.stringify(sec);
      assert(!/\bNaN\b/.test(secSerialized), `B-6 (${seed.id} ${sec.id}): must not contain NaN`);
      assert(!/\bInfinity\b/.test(secSerialized), `B-6 (${seed.id} ${sec.id}): must not contain Infinity`);
      assert(!/"undefined"/.test(secSerialized), `B-6 (${seed.id} ${sec.id}): must not contain "undefined"`);
      assert(!secSerialized.includes('[object Object]'), `B-6 (${seed.id} ${sec.id}): must not contain [object Object]`);
    }

    // T2B-05 & T2B-07 #1: Every populated allowlisted field appears in its mapped section and its legacySnapshot is in no other section
    const sectionSnapshotStrings = new Map<number, string>();
    const sectionDataStrings = new Map<number, string>();
    for (const sec of model.allSections) {
      sectionDataStrings.set(sec.number, JSON.stringify(sec.data));
      const snap = (sec.data as Record<string, unknown>)?.legacySnapshot;
      sectionSnapshotStrings.set(sec.number, snap ? JSON.stringify(snap) : '');
    }

    for (const entry of LEGACY_FIELD_MAP) {
      if (entry.renderMode === 'LABEL_SUFFIX') continue;
      const containerObj = (seed as unknown as Record<string, unknown>)[entry.container] as
        | Record<string, unknown>
        | undefined;
      if (!containerObj || !(entry.key in containerObj)) continue;
      const rawVal = containerObj[entry.key];

      if (entry.key === 'credit_tiers') {
        assert(
          sectionDataStrings.get(7)?.includes('Associate Producer') ?? false,
          `T2B-07 (${seed.id}): credit_tiers missing from S7`
        );
        continue;
      }

      const formatted = formatLegacyMappedValue(entry.format, rawVal);
      if (formatted === null) continue;

      const targetDataStr = sectionDataStrings.get(entry.section) || '';
      const matchedInTarget =
        targetDataStr.includes(formatted) ||
        (seed.id === 'ven-malabar-01' &&
          entry.key === 'offered_interest_rate' &&
          targetDataStr.includes('16.5% p.a.')) ||
        (seed.id === 'ven-film-01' &&
          entry.key === 'unit_price' &&
          targetDataStr.includes('₹25 Lakh')) ||
        (seed.id === 'ven-film-01' &&
          entry.key === 'total_units' &&
          targetDataStr.includes('24 units'));
      assert(
        matchedInTarget,
        `T2B-07 (${seed.id}): ${entry.container}.${entry.key} ("${formatted}") missing from mapped S${entry.section}`
      );

      // Single-section legacySnapshot check (excluding CHANNEL_CARD / HERO_OVERVIEW / USE_OF_CAPITAL / WATERFALL modes)
      if ((entry.renderMode ?? 'SNAPSHOT') === 'SNAPSHOT') {
        for (const [secNum, snapStr] of sectionSnapshotStrings.entries()) {
          if (secNum === entry.section || !snapStr) continue;
          const exactLabelMatch = snapStr.includes(`"${entry.label}"`);
          assert(
            !exactLabelMatch,
            `T2B-05 (${seed.id}): ${entry.container}.${entry.key} leaked into S${secNum} legacySnapshot`
          );
        }
      }
    }

    const leaves: Array<{ path: string; value: string | number }> = [];
    for (const containerKey of [
      'arrangement_details',
      'operating_track_record',
      'growth_plan',
      'continuity_plan',
      'venture_story',
    ] as const) {
      collectLeaves((seed as unknown as Record<string, unknown>)[containerKey], containerKey, leaves);
    }

    for (const leaf of leaves) {
      if (typeof leaf.value === 'number') {
        const rawMatch = modelSerialized.includes(String(leaf.value));
        const inrMatch = modelSerialized.includes(formatINR(leaf.value));
        if (!rawMatch && !inrMatch) {
          allMissing.push(`${seed.id}:${leaf.path}=${leaf.value} (${formatINR(leaf.value)})`);
        }
      } else if (!modelSerialized.includes(leaf.value)) {
        // debt.ts normalizes e.g. "16.5% per annum" -> "16.5% p.a." in summaryLines, so verify the normalized form
        const parsedRate = leaf.path.endsWith('interest_rate') ? parseAnnualRateInput(leaf.value) : null;
        const normalizedRate =
          parsedRate && parsedRate.state === 'available' ? `${parsedRate.value}% p.a.` : null;
        if (!normalizedRate || !modelSerialized.includes(normalizedRate)) {
          allMissing.push(`${seed.id}:${leaf.path}="${leaf.value}"`);
        }
      }
    }

    // K-1: Legacy Use of Funds labels on all 7 seed fixtures must be cleaned cleanly
    for (const alloc of model.sections.useOfFunds.data.allocationItems) {
      assert(
        !/^(?:and\s|&\s)/i.test(alloc.item) && !/^[a-z]/.test(alloc.item),
        `K-1 (${seed.id}): allocation label "${alloc.item}" must not start with "and ", "& ", or lowercase`
      );
      assert(
        !/[,;.:]$/.test(alloc.item),
        `K-1 (${seed.id}): allocation label "${alloc.item}" must not end with punctuation`
      );
    }
  }
  assert(
    allMissing.length === 0,
    `B-6 lost leaves across seed ventures -> ${allMissing.join(' || ')}`
  );

  // K-1: Unit checks for cleanLegacyAllocationLabel helper
  assertEqual(
    cleanLegacyAllocationLabel('and precision cutting inserts'),
    'Precision cutting inserts',
    'K-1: strip leading "and" and capitalize'
  );
  assertEqual(
    cleanLegacyAllocationLabel(' & racking.'),
    'Racking',
    'K-1: strip leading "&" and trailing "."'
  );
  assertEqual(
    cleanLegacyAllocationLabel('plus VFX pipeline;'),
    'VFX pipeline',
    'K-1: strip leading "plus" and trailing ";", keep VFX'
  );
  assertEqual(
    cleanLegacyAllocationLabel('as well as STP'),
    'STP',
    'K-1: strip leading "as well as", keep STP'
  );
  assertEqual(
    cleanLegacyAllocationLabel('Sound design & post-production'),
    'Sound design & post-production',
    'K-1: preserve internal "&" and valid casing'
  );
}

// 16. T2B-02..07: Allowlist confidentiality, explicit canonical null blocking, semantic formatting & residual Use of Funds
{
  const confidentialFixture = baseVenture({
    id: 'ven-t2b-confidentiality',
    custom_answers: {},
    proposed_arrangement: 'SECURED_COLLATERAL_DEBT',
    operating_track_record: {
      primary_clients: 'SAFE_ALLOWED_CLIENT',
      annual_turnover: { redacted: true, value: 'LEAK_REDACT_TURNOVER' } as any,
      founder_private_note: 'SECRET_UNKNOWN_OTR_KEY',
    } as any,
    growth_plan: {
      expansion_target: { status: 'REDACTED_PRE_CONSENT', value: 'LEAK_REDACT_EXPANSION' } as any,
      internal_strategy: 'SECRET_UNKNOWN_GP_KEY',
    } as any,
    continuity_plan: {
      personal_guarantee_details: 'SECRET_CP_PLAIN_STRING',
    } as any,
    arrangement_details: {
      secret_side_letter: 'SECRET_UNKNOWN_ARR_KEY',
    } as any,
    venture_story: {
      secret_memo: 'SECRET_UNKNOWN_STORY_KEY',
    } as any,
    due_diligence_findings: {
      financials: {
        status: 'VERIFIED',
        finding: 'Audited turnover checked.',
        reviewer_notes: 'SECRET_NESTED_REVIEWER_KEY',
      },
    } as any,
    diligence_brief: {
      working_papers: { doc: 'SECRET_WORKING_PAPERS_KEY' },
    } as any,
  });
  assertEqual(isCanonicalV2Venture(confidentialFixture), false, 'T2B-07: confidential fixture must be non-v2');
  const confModel = buildUniversalVentureModel(confidentialFixture);
  const confSerialized = JSON.stringify(confModel.sections);
  assert(confSerialized.includes('SAFE_ALLOWED_CLIENT'), 'T2B-07: allowlisted legacy field still renders');
  assertEqual(confModel.sections.marketAndGrowth.data.legacySnapshot, null, 'T2B-07: redacted gp field has no fallback');
  for (const secret of [
    'LEAK_REDACT_TURNOVER',
    'SECRET_UNKNOWN_OTR_KEY',
    'LEAK_REDACT_EXPANSION',
    'SECRET_UNKNOWN_GP_KEY',
    'SECRET_CP_PLAIN_STRING',
    'SECRET_UNKNOWN_ARR_KEY',
    'SECRET_UNKNOWN_STORY_KEY',
    'SECRET_NESTED_REVIEWER_KEY',
    'SECRET_WORKING_PAPERS_KEY',
  ]) {
    assert(!confSerialized.includes(secret), `T2B-07: confidentiality leak detected for ${secret}`);
  }

  // Explicit canonical null blocks each legacy section on non-v2 ventures
  const canonicalNullBlocked = baseVenture({
    id: 'ven-t2b-canonical-null-block',
    custom_answers: {},
    financial_records: { periods: null } as any,
    operating_track_record: {
      annual_turnover: '₹5 Cr',
      past_projects: '3 Prior Releases',
    },
    growth_plan: {
      market_model: null as any,
      expansion_target: '5 New Cities',
    },
    arrangement_details: {
      structure_name: 'Unblocked Legacy Arrangement',
    },
    continuity_plan: {
      founder_governance: { execution_history: null },
    } as any,
    venture_story: {
      governance_risk_exit: null as any,
      investor_participation: 'Quarterly board seat',
    },
  });
  assertEqual(isCanonicalV2Venture(canonicalNullBlocked), false, 'T2B-03: canonical null fixture is non-v2');
  const blockedModel = buildUniversalVentureModel(canonicalNullBlocked);
  assertEqual(blockedModel.sections.businessPerformance.data.legacySnapshot, null, 'T2B-03: financial_records.periods=null blocks S3 legacy');
  assertEqual(blockedModel.sections.marketAndGrowth.data.legacySnapshot, null, 'T2B-03: growth_plan.market_model=null blocks S4 legacy');
  assertEqual(blockedModel.sections.founderAndTeam.data.legacySnapshot, null, 'T2B-03: execution_history=null blocks S11 legacy');
  assertEqual(blockedModel.sections.investorRightsAndExit.data.legacySnapshot, null, 'T2B-03: governance_risk_exit=null blocks S13 legacy');
  assert(
    JSON.stringify(blockedModel.sections.interactiveMyMoney.data.legacySnapshot).includes('Unblocked Legacy Arrangement'),
    'T2B-03: unblocked S7 legacy field still renders alongside blocked sections'
  );

  // T2B-04 formatting checks across seed models
  const apexSeed = ALL_SEED_VENTURES.find((v) => v.id === 'ven-debt-03')!;
  const apexModel = buildUniversalVentureModel(apexSeed);
  const apexS7Str = JSON.stringify(apexModel.sections.interactiveMyMoney.data);
  const apexS13Str = JSON.stringify(apexModel.sections.investorRightsAndExit.data);
  assert(apexS13Str.includes('4.6x Principal Loan Amount (460% collateral cover)'), 'T2B-04: coverage ratio formatted as text');
  assert(!apexS13Str.includes('₹4.6'), 'T2B-04: coverage ratio never INR-formatted');
  assert(apexS7Str.includes('18 months'), 'T2B-04: tenure_months formatted as "18 months"');
  assert(apexS7Str.includes(formatINR(2500000)), 'T2B-04: loan_amount 2500000 INR-formatted');

  const shoeSeed = ALL_SEED_VENTURES.find((v) => v.id === 'ven-shoe-02')!;
  const shoeModel = buildUniversalVentureModel(shoeSeed);
  const shoeS3Str = JSON.stringify(shoeModel.sections.businessPerformance.data);
  assert(shoeS3Str.includes('14.2% on B2B contract manufacturing'), 'T2B-04: ebitda_margin formatted as text');
  assert(!shoeS3Str.includes('₹14.2'), 'T2B-04: ebitda_margin never INR-formatted');

  const filmSeed = ALL_SEED_VENTURES.find((v) => v.id === 'ven-film-01')!;
  const filmModel = buildUniversalVentureModel(filmSeed);
  assert(JSON.stringify(filmModel.sections.interactiveMyMoney.data).includes('24'), 'T2B-04: total_units preserved as integer count');
  assert(!JSON.stringify(filmModel.sections.interactiveMyMoney.data).includes('₹24'), 'T2B-04: total_units never INR-formatted');

  // T2B-06 residual narrative checks
  const debtAlloc = parseLegacyUseOfCapitalWithResidual(apexSeed);
  assertEqual(debtAlloc.items.length, 2, 'T2B-06: parses 2 billet/insert items on Apex');
  assertEqual(debtAlloc.residualNote, null, 'T2B-06: Apex leaves no meaningful residual');

  const withResidual = baseVenture({
    id: 'ven-t2b-residual',
    custom_answers: {},
    operating_track_record: {},
    growth_plan: {},
    continuity_plan: {},
    venture_story: {
      use_of_capital: 'Production shoot (₹3.8 Cr), VFX pipeline (₹1.8 Cr), plus contingency reserve held in escrow.',
    },
  });
  const residualRes = buildUniversalVentureModel(withResidual).sections.useOfFunds.data;
  assertEqual(residualRes.allocationItems.length, 2, 'T2B-06: parses 2 allocation items');
  assertEqual(residualRes.legacyResidualNote, 'Contingency reserve held in escrow', 'T2B-06: preserves residual note cleaned via label helper');

  const shortResidual = parseLegacyUseOfCapitalWithResidual(
    baseVenture({
      custom_answers: {},
      operating_track_record: {},
      growth_plan: {},
      continuity_plan: {},
      venture_story: { use_of_capital: 'Audio mixing (₹10 L) and 100% into' },
    })
  );
  assertEqual(shortResidual.residualNote, null, 'R2-3: ignores stopword/number-only residual');
}

// 17. R2-1..R2-4: financial_records/custom_answers precedence, empty/unavailable canonical parent blocking, short residual notes & INR_OR_TEXT formatting
{
  // R2-1: financial_records + custom_answers Section 3 fields
  const r21Fixture = baseVenture({
    id: 'ven-r2-1-fr-ca',
    custom_answers: {
      declared_monthly_revenue: 320000,
      private_thing: 'SECRET_CA_UNKNOWN',
    } as any,
    operating_track_record: {},
    growth_plan: {},
    continuity_plan: {},
    financial_records: {
      annual_turnover: 38500000,
      historical_annual_revenue: 42000000,
      profitability_status: 'Profitable',
      current_assets: 9000000,
      current_liabilities: 4000000,
      total_debt: 4500000,
      existing_loans: true,
      internal_note: 'SECRET_FR_UNKNOWN',
    } as any,
  });
  assertEqual(isCanonicalV2Venture(r21Fixture), false, 'R2-1: fixture must be non-v2');
  const r21Model = buildUniversalVentureModel(r21Fixture);
  const r21Items = r21Model.sections.businessPerformance.data.legacySnapshot?.items || [];
  const expectedR21Pairs: Array<[string, string]> = [
    ['Annual Turnover (Legacy)', formatINR(38500000)],
    ['Historical Annual Revenue (Legacy)', formatINR(42000000)],
    ['Declared Monthly Revenue (Legacy)', formatINR(320000)],
    ['Profitability Status', 'Profitable'],
    ['Current Assets (Legacy)', formatINR(9000000)],
    ['Current Liabilities (Legacy)', formatINR(4000000)],
    ['Total Debt / Existing Loans (Legacy)', formatINR(4500000)],
    ['Existing Loans Reported', 'Yes'],
  ];
  for (const [expLabel, expVal] of expectedR21Pairs) {
    assert(
      r21Items.some((it) => it.label === expLabel && it.value === expVal),
      `R2-1: missing or misformatted "${expLabel}: ${expVal}" in Section 3`
    );
  }
  const r21Serialized = JSON.stringify(r21Model.sections);
  const r21S3Serialized = JSON.stringify(r21Model.sections.businessPerformance.data);
  for (const val of [38500000, 42000000, 320000, 9000000, 4000000, 4500000]) {
    assert(r21S3Serialized.includes(formatINR(val)), `R2-1 no-lost-content: ${formatINR(val)} present in Section 3`);
  }
  assert(r21S3Serialized.includes('Profitable') && r21S3Serialized.includes('Yes'), 'R2-1 no-lost-content: status & Yes present in Section 3');
  assert(!r21Serialized.includes('SECRET_FR_UNKNOWN'), 'R2-1: unknown financial_records key ignored');
  assert(!r21Serialized.includes('SECRET_CA_UNKNOWN'), 'R2-1: unknown custom_answers key ignored');

  // R2-1 Precedence: present financial_records.annual_turnover = null blocks operating_track_record fallback
  const r21NullWins = baseVenture({
    id: 'ven-r2-1-null-precedence',
    custom_answers: {},
    growth_plan: {},
    continuity_plan: {},
    financial_records: { annual_turnover: null, existing_loans_amount: 1200000 } as any,
    operating_track_record: { annual_turnover: 'X', total_debt: 9900000 } as any,
  });
  const nullWinsItems =
    buildUniversalVentureModel(r21NullWins).sections.businessPerformance.data.legacySnapshot?.items || [];
  assert(
    !nullWinsItems.some((it) => it.label === 'Annual Turnover (Legacy)'),
    'R2-1: present fr.annual_turnover=null stops fallback to otr.annual_turnover'
  );
  assert(
    nullWinsItems.some(
      (it) => it.label === 'Total Debt / Existing Loans (Legacy)' && it.value === formatINR(1200000)
    ),
    'R2-1: fr.existing_loans_amount wins over otr.total_debt'
  );

  // R2-2: {}, "UNAVAILABLE", null, and redacted parent objects block legacy snapshots & fallbacks
  for (const parentVal of [{}, 'UNAVAILABLE', null, { redacted: true }] as const) {
    const label = parentVal === null ? 'null' : typeof parentVal === 'string' ? parentVal : JSON.stringify(parentVal);
    const parentBlocked = baseVenture({
      id: `ven-r2-2-${label}`,
      custom_answers: {},
      operating_track_record: {},
      growth_plan: {
        market_model: parentVal as any,
        expansion_target: 'SHOULD_BE_BLOCKED_S4',
      },
      continuity_plan: {},
      arrangement_details: {
        capital_and_valuation: parentVal as any,
        returns: parentVal as any,
        waterfall_recovery_order: 'SHOULD_BE_BLOCKED_S8',
      },
      venture_story: {
        capital_requirement: 'SHOULD_BE_BLOCKED_S5',
        use_of_capital: 'Lab setup (₹50 L), Working capital (₹25 L)',
      },
    });
    const m = buildUniversalVentureModel(parentBlocked);
    assertEqual(m.sections.marketAndGrowth.data.legacySnapshot, null, `R2-2 (${label}): blocks S4 legacy`);
    assertEqual(m.sections.capitalComposition.data.legacySnapshot, null, `R2-2 (${label}): blocks S5 legacy`);
    assertEqual(m.sections.useOfFunds.data.allocationItems.length, 0, `R2-2 (${label}): blocks S6 legacy parse`);
    assertEqual(m.sections.useOfFunds.data.legacyProseSummary ?? null, null, `R2-2 (${label}): blocks S6 legacy prose`);
    assertEqual(m.sections.followYourMoney.data.waterfallRecoveryOrder, null, `R2-2 (${label}): blocks S8 waterfall fallback`);
  }

  // Empty top-level growth_plan: {} must NOT block Section 4 if other legacy keys exist
  const emptyTopLevelGp = baseVenture({
    id: 'ven-r2-2-empty-top-gp',
    custom_answers: {},
    growth_plan: {},
    continuity_plan: {},
    operating_track_record: { declared_box_office_multipliers: '4x historical' },
    venture_story: { opportunity: 'Underserved regional market' },
  });
  const emptyGpModel = buildUniversalVentureModel(emptyTopLevelGp);
  assert(
    Boolean(emptyGpModel.sections.marketAndGrowth.data.legacySnapshot?.items.some((i) => i.value === '4x historical')),
    'R2-2: empty top-level growth_plan: {} does not block S4 legacy'
  );

  // R2-3: short meaningful residual unit checks + end-to-end check
  assertEqual(cleanLegacyUseResidualFragment('contingency reserve'), 'Contingency reserve', 'R2-3: contingency reserve kept');
  assertEqual(cleanLegacyUseResidualFragment('escrow buffer'), 'Escrow buffer', 'R2-3: escrow buffer kept');
  assertEqual(cleanLegacyUseResidualFragment('Balance retained.'), 'Balance retained', 'R2-3: Balance retained. kept');
  assertEqual(cleanLegacyUseResidualFragment(' and , .'), null, 'R2-3: connectors/punct only dropped');
  assertEqual(cleanLegacyUseResidualFragment('100% into'), null, 'R2-3: number + stopword dropped');
  assertEqual(cleanLegacyUseResidualFragment('the'), null, 'R2-3: stopword "the" dropped');

  const shortBufferEndToEnd = parseLegacyUseOfCapitalWithResidual(
    baseVenture({
      custom_answers: {},
      operating_track_record: {},
      growth_plan: {},
      continuity_plan: {},
      venture_story: { use_of_capital: 'Plant setup (₹40 L), escrow buffer.' },
    })
  );
  assertEqual(shortBufferEndToEnd.residualNote, 'Escrow buffer', 'R2-3: short meaningful residual kept end-to-end');

  // R2-4: INR_OR_TEXT numeric vs string formatting
  const numericTurnover = buildUniversalVentureModel(
    baseVenture({
      custom_answers: {},
      growth_plan: {},
      continuity_plan: {},
      operating_track_record: { annual_turnover: 38500000 } as any,
    })
  ).sections.businessPerformance.data.legacySnapshot?.items.find((i) => i.label === 'Annual Turnover (Legacy)')?.value;
  assertEqual(numericTurnover, formatINR(38500000), 'R2-4: numeric annual_turnover INR-formatted');

  const apexTurnover = buildUniversalVentureModel(
    ALL_SEED_VENTURES.find((v) => v.id === 'ven-debt-03')!
  ).sections.businessPerformance.data.legacySnapshot?.items.find((i) => i.label === 'Annual Turnover (Legacy)')?.value;
  assertEqual(apexTurnover, '₹3.85 Crores (FY24 GST verified)', 'R2-4: string annual_turnover kept verbatim');
}

// 18. R3-1..R3-3: Partial S3 redaction visibility, S14 founder_evidence.claims & entity_metadata
{
  const redactedField = { status: 'REDACTED_PRE_CONSENT', value: null } as unknown as MoneyINRField;
  const r3BaseTrack = {
    schema_version: '2.0',
    annual_financials: [
      {
        period: 'FY24',
        period_type: 'FULL_FY' as const,
        period_end: '2024-03-31',
        data_classification: 'HISTORICAL' as const,
        revenue_inr: { status: 'PROVIDED' as const, value: 9000000 },
        direct_costs_inr: { status: 'PROVIDED' as const, value: 4500000 },
        fixed_opex_inr: { status: 'PROVIDED' as const, value: 1800000 },
        variable_opex_inr: { status: 'PROVIDED' as const, value: 900000 },
        ebitda_inr: { status: 'PROVIDED' as const, value: 1800000 },
        interest_expense_inr: { status: 'PROVIDED' as const, value: 200000 },
        net_profit_inr: redactedField,
        operating_cash_flow_inr: redactedField,
        cogs_inr: redactedField,
      },
    ],
    current_position: {
      as_of_date: '2024-03-31',
      cash_and_equivalents_inr: { status: 'PROVIDED' as const, value: 1200000 },
      total_debt_inr: redactedField,
      scheduled_debt_repayments: { status: 'NOT_AVAILABLE' as const, redacted: true },
    },
  };

  const r3PartialVenture = baseVenture({
    id: 'ven-r3-1-partial',
    operating_track_record: r3BaseTrack,
    calculated_metrics: {
      schema_version: '2.0',
      metrics: {
        revenue_growth_pct: {
          status: 'COMPUTED',
          value: '24.5',
          unit: 'PERCENT',
          formula_version: '2.0',
          measurement_period: 'FY24',
          assumptions: [],
          source_inputs: ['revenue_inr'],
          confidentiality: 'AUTHORIZED_INVESTOR',
        },
        net_profit_margin_pct: {
          status: 'REDACTED_PRE_CONSENT',
          value: null,
          unit: 'PERCENT',
          formula_version: '2.0',
          measurement_period: 'FY24',
          assumptions: [],
          source_inputs: ['net_profit_inr'],
          confidentiality: 'POST_CONSENT',
        },
      },
    },
  });

  const r3PartialModel = buildUniversalVentureModel(r3PartialVenture);
  assertEqual(r3PartialModel.sections.businessPerformance.status, 'partial', 'R3-1: partial redaction sets S3 status to partial');
  assertEqual(r3PartialModel.sections.businessPerformance.data.hasRestrictedDisclosures, true, 'R3-1: flags restricted disclosures');
  assertEqual(r3PartialModel.sections.businessPerformance.data.periods[0].revenue.displayText, '₹90 Lakh', 'R3-1: authorized revenue preserved');
  assertEqual(r3PartialModel.sections.businessPerformance.data.periods[0].netProfit.state, 'restricted', 'R3-1: net profit stays restricted');
  assertEqual(r3PartialModel.sections.businessPerformance.data.currentPosition.cashAndEquivalents.displayText, '₹12 Lakh', 'R3-1: available cash preserved');
  assertEqual(r3PartialModel.sections.businessPerformance.data.currentPosition.totalDebt.state, 'restricted', 'R3-1: redacted total debt stays restricted');
  assertEqual(r3PartialModel.sections.businessPerformance.data.calculatedMetrics.revenue_growth_pct.status, 'COMPUTED', 'R3-1: computed metric preserved');
  assertEqual(r3PartialModel.sections.businessPerformance.data.calculatedMetrics.net_profit_margin_pct.status, 'REDACTED_PRE_CONSENT', 'R3-1: dependent metric stays redacted');

  const r3AllProvidedModel = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-r3-1-available',
      operating_track_record: {
        schema_version: '2.0',
        annual_financials: [
          {
            ...r3BaseTrack.annual_financials[0],
            net_profit_inr: { status: 'PROVIDED', value: 1100000 },
            operating_cash_flow_inr: { status: 'PROVIDED', value: 1400000 },
            cogs_inr: { status: 'PROVIDED', value: 4500000 },
          },
        ],
        current_position: {
          as_of_date: '2024-03-31',
          cash_and_equivalents_inr: { status: 'PROVIDED', value: 1200000 },
          total_debt_inr: { status: 'PROVIDED', value: 2000000 },
        },
      },
    })
  );
  assertEqual(r3AllProvidedModel.sections.businessPerformance.status, 'available', 'R3-1: all PROVIDED sets S3 status to available');
  assertEqual(r3AllProvidedModel.sections.businessPerformance.data.hasRestrictedDisclosures, false, 'R3-1: no restricted disclosures');

  const r3AllRedactedModel = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-r3-1-restricted',
      operating_track_record: {
        schema_version: '2.0',
        annual_financials: [
          {
            ...r3BaseTrack.annual_financials[0],
            revenue_inr: redactedField,
            ebitda_inr: redactedField,
            net_profit_inr: redactedField,
            operating_cash_flow_inr: redactedField,
            cogs_inr: redactedField,
          },
        ],
        current_position: {
          as_of_date: '2024-03-31',
          cash_and_equivalents_inr: redactedField,
          total_debt_inr: redactedField,
          scheduled_debt_repayments: { status: 'NOT_AVAILABLE', redacted: true },
        },
      },
    })
  );
  assertEqual(r3AllRedactedModel.sections.businessPerformance.status, 'restricted', 'R3-1: all redacted sets S3 status to restricted');
  assert(!JSON.stringify(r3AllRedactedModel.sections.businessPerformance.data).includes('₹'), 'R3-1: no ₹ values in S3 data when all redacted');

  // R3-2 & R3-3: founder_evidence.claims[] and entity_metadata in Section 14
  const r3TrustModel = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-r3-2-3-trust',
      custom_answers: {
        schema_version: '2.0',
        founder_evidence: {
          claims: [
            {
              claim_id: 'clm-1',
              claim_key: 'fy24_gst_turnover',
              label: 'FY24 GST Turnover',
              section: 'Business Performance',
              reporting_period: 'FY24',
              data_classification: 'HISTORICAL',
              confidentiality_level: 'AUTHORIZED_INVESTOR',
              submission_status: 'SUBMITTED',
              source: 'GSTR-3B Annual Summary',
              evidence_ref: 'DOC-GST-2024',
              reviewer_notes: 'SECRET_CLAIM_REVIEWER_NOTE_01',
              nested: { reviewer_notes: 'SECRET_CLAIM_NESTED_02' },
            },
            {
              claim_id: 'clm-2',
              label: 'Confidential Evidence Claim (Disclosed Post-Consent)',
              confidentiality_level: 'POST_CONSENT',
              submission_status: 'REDACTED_PRE_CONSENT',
              redacted: true,
              source: 'SHOULD_NOT_APPEAR_SOURCE',
              evidence_ref: 'SHOULD_NOT_APPEAR_REF',
              note: 'Unlocks after mutual consent approval.',
            },
            {
              claim_id: 'clm-3',
              claim_key: 'self_claimed_verified',
              label: 'Founder Self-Verified Metric',
              status: 'VERIFIED',
              source: 'Internal Ledger',
            },
          ],
        },
        entity_metadata: {
          legal_entity_type: 'Private Limited',
          incorporation_year: 2020,
          cin_llpin: 'U12345KA2020PTC000000',
          gstin: '29ABCDE1234F1Z5',
        },
      },
    })
  );

  const s14 = r3TrustModel.sections.trustEvidenceAndRisks.data;
  assertEqual(s14.founderEvidenceClaims.length, 3, 'R3-2: extracts all 3 founder_evidence claims');
  assertEqual(s14.founderEvidenceClaims[0].source, 'GSTR-3B Annual Summary', 'R3-2: preserves authorized claim source');
  assertEqual(s14.founderEvidenceClaims[0].evidenceRef, 'DOC-GST-2024', 'R3-2: preserves authorized claim evidence_ref');
  assertEqual(s14.founderEvidenceClaims[1].redacted, true, 'R3-2: preserves redacted flag');
  assertEqual(s14.founderEvidenceClaims[1].source, null, 'R3-2: suppresses source on redacted stub');
  assertEqual(s14.founderEvidenceClaims[1].evidenceRef, null, 'R3-2: suppresses evidence_ref on redacted stub');
  assertEqual(s14.founderEvidenceClaims[2].badgeLabel, 'Founder-reported', 'R3-2: status=VERIFIED still tagged Founder-reported');
  assertEqual(s14.founderEvidenceClaims[2].submissionStatus, 'SUBMITTED', 'R3-2: status=VERIFIED does not leak into submissionStatus');

  const s14Json = JSON.stringify(s14);
  assert(!s14Json.includes('SECRET_CLAIM_REVIEWER_NOTE_01'), 'R3-2: strips top-level reviewer_notes from claims');
  assert(!s14Json.includes('SECRET_CLAIM_NESTED_02'), 'R3-2: strips nested reviewer_notes from claims');
  assert(!s14Json.includes('SHOULD_NOT_APPEAR_SOURCE'), 'R3-2: strips source from redacted claim');
  assert(!s14Json.includes('SHOULD_NOT_APPEAR_REF'), 'R3-2: strips ref from redacted claim');

  assertEqual(s14.entityDetails?.legalEntityType, 'Private Limited', 'R3-3: legal_entity_type extracted');
  assertEqual(s14.entityDetails?.incorporationYear, '2020', 'R3-3: incorporation_year extracted');
  assertEqual(s14.entityDetails?.cinLlpin?.displayText, 'U12345KA2020PTC000000', 'R3-3: cin_llpin extracted');
  assertEqual(s14.entityDetails?.gstin?.displayText, '29ABCDE1234F1Z5', 'R3-3: gstin extracted');
  assert(
    !JSON.stringify(r3TrustModel.sections.ventureOverview.data).includes('U12345KA2020PTC000000') &&
      !JSON.stringify(r3TrustModel.sections.ventureOverview.data).includes('29ABCDE1234F1Z5'),
    'R3-3: CIN/GSTIN never placed in Section 1'
  );

  const r3RedactedEntityModel = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-r3-3-redacted',
      custom_answers: {
        schema_version: '2.0',
        entity_metadata: {
          legal_entity_type: 'Private Limited',
          incorporation_year: 2020,
          cin_llpin: null,
          gstin: null,
          cin_llpin_redacted: true,
          gstin_redacted: true,
        },
      },
    })
  );
  const redactedS14 = r3RedactedEntityModel.sections.trustEvidenceAndRisks.data;
  assertEqual(redactedS14.founderEvidenceClaims.length, 0, 'R3-2: empty claims -> 0 claims');
  assertEqual(redactedS14.entityDetails?.cinLlpin?.state, 'restricted', 'R3-3: cin_llpin_redacted -> restricted');
  assertEqual(redactedS14.entityDetails?.cinLlpin?.displayText, 'Disclosed post-consent', 'R3-3: cin_llpin_redacted label');
  assertEqual(redactedS14.entityDetails?.gstin?.state, 'restricted', 'R3-3: gstin_redacted -> restricted');
}

// 19. R4-1: getRestrictionLabel + RESTRICTED_REVIEWER vs POST_CONSENT labels in S3 & S14
{
  // Unit test getRestrictionLabel
  const revLabel = getRestrictionLabel('RESTRICTED_REVIEWER');
  assertEqual(revLabel.pill, 'Restricted by Reviewer', 'R4-1: RESTRICTED_REVIEWER pill');
  assertEqual(
    revLabel.note,
    'Restricted to the platform reviewer. Not unlocked by consent.',
    'R4-1: RESTRICTED_REVIEWER note'
  );
  for (const lvl of ['POST_CONSENT', undefined, 'garbage'] as const) {
    const res = getRestrictionLabel(lvl);
    assertEqual(res.pill, 'Disclosed post-consent', `R4-1: ${String(lvl)} pill`);
    assertEqual(res.note, 'Unlocks after connection approval.', `R4-1: ${String(lvl)} note`);
  }

  // Metric REDACTED_PRE_CONSENT with RESTRICTED_REVIEWER vs POST_CONSENT
  const revMetricDisp = formatCalculatedMetricDisplay({
    status: 'REDACTED_PRE_CONSENT',
    value: null,
    unit: 'PERCENT',
    formula_version: '2.0',
    measurement_period: 'FY24',
    assumptions: [],
    source_inputs: ['net_profit_inr'],
    confidentiality: 'RESTRICTED_REVIEWER',
  });
  assertEqual(revMetricDisp.valueText, 'Restricted by Reviewer', 'R4-1: reviewer metric valueText');
  assertEqual(revMetricDisp.statusLabel, 'Reviewer Restricted', 'R4-1: reviewer metric statusLabel');

  const postMetricDisp = formatCalculatedMetricDisplay({
    status: 'REDACTED_PRE_CONSENT',
    value: null,
    unit: 'PERCENT',
    formula_version: '2.0',
    measurement_period: 'FY24',
    assumptions: [],
    source_inputs: ['ebitda_inr'],
    confidentiality: 'POST_CONSENT',
  });
  assertEqual(postMetricDisp.valueText, 'Disclosed Post-Consent', 'R4-1: post-consent metric valueText');
  assertEqual(postMetricDisp.statusLabel, 'Post-Consent Gated', 'R4-1: post-consent metric statusLabel');

  // Model: period net_profit_inr redacted at RESTRICTED_REVIEWER (all locked items reviewer-restricted)
  const reviewerOnlyModel = buildUniversalVentureModel(
    baseVenture({
      id: 'ven-r4-1-reviewer-only',
      operating_track_record: {
        schema_version: '2.0',
        annual_financials: [
          {
            period: 'FY24',
            period_type: 'FULL_FY',
            period_end: '2024-03-31',
            data_classification: 'HISTORICAL',
            revenue_inr: { status: 'PROVIDED', value: 9000000 },
            direct_costs_inr: { status: 'PROVIDED', value: 4500000 },
            fixed_opex_inr: { status: 'PROVIDED', value: 1800000 },
            variable_opex_inr: { status: 'PROVIDED', value: 900000 },
            ebitda_inr: { status: 'PROVIDED', value: 1800000 },
            interest_expense_inr: { status: 'PROVIDED', value: 200000 },
            net_profit_inr: {
              status: 'REDACTED_PRE_CONSENT',
              value: null,
              confidentiality: 'RESTRICTED_REVIEWER',
            } as unknown as MoneyINRField,
            operating_cash_flow_inr: { status: 'PROVIDED', value: 1400000 },
          },
        ],
      },
      calculated_metrics: {
        schema_version: '2.0',
        metrics: {
          net_profit_margin_pct: {
            status: 'REDACTED_PRE_CONSENT',
            value: null,
            unit: 'PERCENT',
            formula_version: '2.0',
            measurement_period: 'FY24',
            assumptions: [],
            source_inputs: ['net_profit_inr'],
            confidentiality: 'RESTRICTED_REVIEWER',
          },
        },
      },
      custom_answers: {
        schema_version: '2.0',
        founder_evidence: {
          claims: [
            {
              claim_id: 'rev-stub',
              label: 'Restricted Reviewer Evidence Claim',
              confidentiality_level: 'RESTRICTED_REVIEWER',
              submission_status: 'REDACTED_PRE_CONSENT',
              redacted: true,
              source: null,
              evidence_ref: null,
            },
            {
              claim_id: 'post-stub',
              label: 'Confidential Evidence Claim (Disclosed Post-Consent)',
              confidentiality_level: 'POST_CONSENT',
              submission_status: 'REDACTED_PRE_CONSENT',
              redacted: true,
              source: null,
              evidence_ref: null,
            },
          ],
        },
      },
    })
  );

  const s3Rev = reviewerOnlyModel.sections.businessPerformance;
  assertEqual(s3Rev.status, 'partial', 'R4-1: S3 partial when revenue provided & net profit reviewer-restricted');
  assertEqual(s3Rev.data.periods[0].netProfit.displayText, 'Restricted by Reviewer', 'R4-1: S3 netProfit displayText');
  assertEqual(s3Rev.data.hasReviewerRestrictedDisclosures, true, 'R4-1: flags reviewer restricted');
  assertEqual(s3Rev.data.hasPostConsentDisclosures, false, 'R4-1: no post-consent disclosures');
  assertEqual(
    reviewerOnlyModel.sections.trustEvidenceAndRisks.data.founderEvidenceClaims[0].confidentialityLevel,
    'RESTRICTED_REVIEWER',
    'R4-1: claim confidentialityLevel preserved'
  );
  assertEqual(
    reviewerOnlyModel.sections.trustEvidenceAndRisks.data.founderEvidenceClaims[1].confidentialityLevel,
    'POST_CONSENT',
    'R4-1: POST_CONSENT claim confidentialityLevel preserved'
  );
}

console.log('verifyUniversalModel: ALL 19 SCENARIOS PASSED');

import type { MoneyINRField, VentureDetail } from '../../../shared/types';
import {
  formatOptionalINR,
  isCanonicalV2Venture,
  resolveBooleanStateDisplay,
  resolveMoneyFieldDisplay,
} from '../../../shared/ventureDisplayHelpers';
import { parseAnnualRateInput } from './adapters/sharedAdapterHelpers';
import { isUnitModeEligible } from './adapters/units';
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

function baseVenture(overrides: Partial<VentureDetail>): VentureDetail {
  return {
    id: 'ven-test-01',
    founder_id: 'usr-founder-01',
    founder_name: 'Asha Menon',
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

// 1. Film demo & Unit-based participation (T-F06, M-01..M-08)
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
  assertEqual(model.sections.interactiveMyMoney.data.arrangementKind, 'UNITS', 'Film adapter kind');
  assertEqual(model.sections.interactiveMyMoney.data.bounds.selectedINR, 600000, '2 units * 3L');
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

  // T-F06: multi-unit eligibility when unitPrice < ticket_min (1L unit vs 5L min -> 5 units valid!)
  const smallUnit = baseVenture({
    id: 'ven-unit-small',
    proposed_arrangement: 'FRACTIONAL_EQUITY_UNITS',
    capital_target: 5000000,
    ticket_min: 500000,
    ticket_max: 2500000,
    arrangement_details: {
      unit_price: 100000,
      total_units: 50,
    },
  });
  assertEqual(isUnitModeEligible(smallUnit), true, 'T-F06: unitPrice < ticket_min still eligible via multi-unit qty');
  const smallUnitModel = buildUniversalVentureModel(smallUnit);
  assertEqual(smallUnitModel.sections.interactiveMyMoney.data.bounds.selectedUnits, 5, 'Defaults to min 5 units');
  assertEqual(smallUnitModel.sections.interactiveMyMoney.data.ipRightsText, null, 'T-F06: never invent missing IP terms');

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

  // T-F08: intentionally cleared investor_benefits: [] must NOT resurrect legacy credit_tiers[]
  const clearedBenefits = baseVenture({
    ...smallUnit,
    id: 'ven-cleared-benefits',
    arrangement_details: {
      unit_price: 100000,
      total_units: 50,
      investor_benefits: [],
      credit_tiers: [{ tier: 'Legacy Tier', perks: 'Should stay hidden' }],
    },
  });
  assertEqual(
    buildUniversalVentureModel(clearedBenefits).sections.interactiveMyMoney.data.investorBenefits.length,
    0,
    'T-F08: cleared investor_benefits [] must not resurrect legacy credit_tiers'
  );
}

// 2. Debt Rate Parsing (T-F01) & Malabar Legacy v1.0 (T-F08)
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

  // T-F01: Zero-interest EMI (no 0/0 NaN!)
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
  assertEqual(zeroModel.sections.interactiveMyMoney.data.calculationEnabled, true, 'T-F01: 0% EMI supported');
  assertEqual(zeroModel.sections.interactiveMyMoney.data.schedule?.[0].totalINR, 50000, 'T-F01: 0% EMI = 5L/10 = 50k');

  // T-F01: 1-month bullet must have no bogus "Months 1-0" / duplicate interest-only row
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
  assertEqual(oneMoModel.sections.interactiveMyMoney.data.schedule?.length, 2, 'T-F01: 1-month bullet emits 2 rows only');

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

  // T-F08: Malabar legacy v1.0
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
  assertEqual(legacyModel.sections.useOfFunds.data.estimatedFromLegacy, true, 'Estimated legacy alloc flag');
}

// 3. Equity Accuracy (T-F02) & Partial Buyout (T-F03)
{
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
  assertEqual(validModel.sections.interactiveMyMoney.data.calculationEnabled, true, 'Equity calc on');
  const postMoneyLine = validModel.sections.interactiveMyMoney.data.summaryLines.find(
    (l) => l.label === 'Calculated Post-Money Valuation'
  );
  assertEqual(postMoneyLine?.provenance.kind, 'CALCULATED', 'T-F02: post-money must carry CALCULATED provenance');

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

  // T-F03: Partial Buyout exact reconciliation + preserve 0% primary + disable on mismatch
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
  assertEqual(pbModel.sections.interactiveMyMoney.data.calculationEnabled, true, 'T-F03: valid 0+1Cr buyout passes');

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
    'T-F03: inconsistent primary+secondary sum MUST disable simulation (not warn only)'
  );
}

// 4. Revenue-share venture
{
  const rsProRata = baseVenture({
    id: 'ven-rs-prorata',
    proposed_arrangement: 'Revenue Share Note',
    capital_target: 10000000,
    ticket_min: 500000,
    ticket_max: 2500000,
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
  const nonProModel = buildUniversalVentureModel(rsFixed);
  assertEqual(nonProModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'Fixed RS pool calc off');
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

// 6. Pre-revenue venture & intentionally cleared canonical fields (T-F08)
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
  assertEqual(model.sections.followYourMoney.data.additionalCapitalObligations.hasObligations, false, 'Real false obligations');
  assertEqual(formatOptionalINR(0), '₹0', 'formatOptionalINR(0)');
  assertEqual(resolveBooleanStateDisplay(false).state, 'available', 'boolean false state');
  assertEqual(resolveMoneyFieldDisplay({ status: 'PROVIDED', value: 0 }).numericValue, 0, 'money field 0');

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
  assertEqual(model.sections.interactiveMyMoney.data.provenance.kind, 'MISSING', 'T-F07: Missing provenance distinct from Restricted');
}

// 8. Confidentiality isolation & restricted vs missing provenance (T-F07)
{
  const redactedMoneyField = { status: 'REDACTED_PRE_CONSENT', value: null } as unknown as MoneyINRField;
  const unrelatedRedacted = baseVenture({
    id: 'ven-redacted-unrelated',
    proposed_arrangement: 'Partial Buyout + Expansion',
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
        partial_buyout: { primary_capex_inr: 6000000, secondary_buyout_inr: 4000000, buyout_stake_pct: 15 },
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

  const modelUnrelated = buildUniversalVentureModel(unrelatedRedacted);
  assertEqual(modelUnrelated.sections.businessPerformance.status, 'restricted', 'S3 restricted');
  assertEqual(modelUnrelated.sections.capitalComposition.status, 'restricted', 'S5 restricted');
  assertEqual(
    modelUnrelated.sections.interactiveMyMoney.data.calculationEnabled,
    true,
    'T-F07: unrelated cap_table/obligations redaction MUST NOT disable Partial Buyout calculation'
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
  assertEqual(modelInputRedacted.sections.interactiveMyMoney.status, 'restricted', 'S7 restricted when rate redacted');
  assertEqual(modelInputRedacted.sections.interactiveMyMoney.data.calculationEnabled, false, 'S7 disabled when input redacted');
  assertEqual(modelInputRedacted.sections.interactiveMyMoney.data.provenance.kind, 'RESTRICTED', 'T-F07: distinct RESTRICTED provenance');
}

console.log('verifyUniversalModel: ALL 8 SCENARIOS PASSED');

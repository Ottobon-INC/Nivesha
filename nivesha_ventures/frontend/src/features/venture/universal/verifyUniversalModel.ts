import type { MoneyINRField, VentureDetail } from '../../../shared/types';
import {
  formatOptionalINR,
  isCanonicalV2Venture,
  resolveBooleanStateDisplay,
  resolveMoneyFieldDisplay,
} from '../../../shared/ventureDisplayHelpers';
import { buildUniversalVentureModel } from './universalVentureModel';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`Assertion failed (${message}): expected ${String(expected)}, got ${String(actual)}`);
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

// 1. Film demo venture (UNITS mode, non-hardcoded IP rights, max 6 gallery cap, M-08 benefits)
{
  const film = baseVenture({
    id: 'ven-film-test',
    sector: 'Media & Film',
    proposed_arrangement: 'Project Co-Production Units',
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
          signed_commitments_inr: { status: 'PROVIDED', value: 1000000 },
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
  assertEqual(model.sections.ventureOverview.data.whyReasons.length, 2, 'Why reasons count');
  assertEqual(model.sections.interactiveMyMoney.data.arrangementKind, 'UNITS', 'Film adapter kind');
  assertEqual(model.sections.interactiveMyMoney.data.mode, 'UNITS', 'Film adapter mode');
  assertEqual(model.sections.interactiveMyMoney.data.bounds.selectedINR, 600000, '2 units * 3L');
  assertEqual(
    model.sections.interactiveMyMoney.data.ipRightsText,
    '80% producer / 20% syndicate streaming pool per term sheet',
    'Film IP text must never be hardcoded'
  );
  assertEqual(model.sections.interactiveMyMoney.data.investorBenefits.length, 1, 'M-08 benefits');
  assertEqual(
    model.sections.capitalComposition.data.totalSecuredDeclared.value,
    2500000,
    'Verbal 50L must NEVER enter totalSecuredDeclared (15L + 10L = 25L)'
  );
  assertEqual(model.sections.businessReadiness.data.readinessItems.length, 1, 'M-05 readiness');
  assertEqual(model.sections.connectWithFounder.data.clarificationItems.length, 1, 'investor_qa');
}

// 2. Malabar-style legacy v1.0 debt venture (legacy snapshot + estimated use of funds, no fake schedule)
{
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
  const model = buildUniversalVentureModel(legacyDebt);
  assertEqual(model.sections.interactiveMyMoney.data.arrangementKind, 'LEGACY_V1', 'Legacy adapter');
  assertEqual(model.sections.interactiveMyMoney.data.calculationEnabled, false, 'Legacy calc off');
  assertEqual(
    model.sections.interactiveMyMoney.data.schedule,
    undefined,
    'Legacy narrative must not synthesize fake debt schedule'
  );
  assertEqual(
    model.sections.businessPerformance.data.legacySnapshot?.label,
    'Founder-reported legacy snapshot',
    'Legacy snapshot label'
  );
  assertEqual(model.sections.useOfFunds.data.estimatedFromLegacy, true, 'Estimated legacy alloc flag');
  assertEqual(model.sections.useOfFunds.data.allocationItems.length, 2, 'Parsed legacy alloc count');
}

// 3. Equity venture (valid calc + valuation-vs-dilution mismatch detection + Partial Buyout check)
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
  assertEqual(validModel.sections.interactiveMyMoney.data.mismatchFlag ?? null, null, 'No mismatch');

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
  assertEqual(mismatchModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'Mismatch disables calc');
  assert(
    Boolean(mismatchModel.sections.interactiveMyMoney.data.mismatchFlag?.includes('mismatch')),
    'Mismatch message reported'
  );

  // Positive Partial Buyout adapter check (strict primary vs secondary split)
  const pbValid = baseVenture({
    id: 'ven-pb-valid',
    proposed_arrangement: 'Partial Buyout + Expansion',
    capital_target: 10000000,
    ticket_min: 1000000,
    ticket_max: 5000000,
    arrangement_details: {
      arrangement_specific: {
        partial_buyout: { primary_capex_inr: 6000000, secondary_buyout_inr: 4000000, buyout_stake_pct: 20 },
      },
    },
  });
  const pbModel = buildUniversalVentureModel(pbValid, { selectedAmountINR: 2000000 });
  assertEqual(pbModel.sections.interactiveMyMoney.data.arrangementKind, 'PARTIAL_BUYOUT', 'Partial buyout kind');
  assertEqual(pbModel.sections.interactiveMyMoney.data.calculationEnabled, true, 'Partial buyout calc on');
}

// 4. Revenue-share venture (PRO_RATA_BY_COMMITMENT vs FIXED_POOL refusal to fabricate individual %)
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
  assert(
    proModel.sections.interactiveMyMoney.data.summaryLines.some(
      (l) => l.label.includes('Investor Revenue Share') && l.value.includes('1.6000%')
    ),
    'Pro-rata investor RS share computed accurately'
  );

  const rsUnknownBasis = baseVenture({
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
  const nonProModel = buildUniversalVentureModel(rsUnknownBasis, { selectedAmountINR: 2000000 });
  assertEqual(nonProModel.sections.interactiveMyMoney.data.calculationEnabled, false, 'Fixed RS pool calc off');
  assertEqual(
    nonProModel.sections.interactiveMyMoney.data.disabledReason,
    'Terms require confirmation for individual share',
    'Non pro-rata explicit message'
  );
}

// 5. Hybrid venture (explicit tranche breakdown, no blended yield, missing components disabled)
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
  assertEqual(hybridModel.sections.interactiveMyMoney.data.calculationEnabled, true, 'Hybrid calc on');
  assertEqual(hybridModel.sections.interactiveMyMoney.data.tranches?.length, 2, 'Two tranches');
  assertEqual(hybridModel.sections.interactiveMyMoney.data.tranches?.[0].allocatedINR, 1200000, 'Tranche 1 split');
  assertEqual(hybridModel.sections.interactiveMyMoney.data.tranches?.[1].allocatedINR, 800000, 'Tranche 2 split');

  const hybridMissing = baseVenture({
    ...hybrid,
    id: 'ven-hybrid-empty',
    arrangement_details: { funding_components: [] },
  });
  const hybridDisabled = buildUniversalVentureModel(hybridMissing);
  assertEqual(hybridDisabled.sections.interactiveMyMoney.data.calculationEnabled, false, 'Empty hybrid disabled');
  assertEqual(
    hybridDisabled.sections.interactiveMyMoney.data.disabledReason,
    'Terms pending founder disclosure',
    'Empty hybrid reason'
  );
}

// 6. Pre-revenue venture (NOT_APPLICABLE + na_reason + real 0 + real false preserved)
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
  assertEqual(fy.ebitda.numericValue, 0, 'Real zero EBITDA must never turn null');
  assertEqual(
    model.sections.trustEvidenceAndRisks.data.legalDisputes.pendingLitigationState.label,
    'No pending litigation disclosed',
    'Real false pending_litigation must be preserved'
  );
  assertEqual(model.sections.followYourMoney.data.additionalCapitalObligations.hasObligations, false, 'Real false obligations');
  assertEqual(model.sections.followYourMoney.data.payoutTimeline.isExitDependent, false, 'Real false exit dep');
  assertEqual(formatOptionalINR(0), '₹0', 'formatOptionalINR(0)');
  assertEqual(resolveBooleanStateDisplay(false).state, 'available', 'boolean false state');
  assertEqual(resolveMoneyFieldDisplay({ status: 'PROVIDED', value: 0 }).numericValue, 0, 'money field 0');
}

// 7. Missing tickets venture (must disable My Money calculation cleanly)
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
  assertEqual(model.sections.interactiveMyMoney.data.mode, 'DISABLED', 'Mode disabled');
  assertEqual(model.sections.interactiveMyMoney.data.disabledReason, 'Terms pending founder disclosure', 'Explicit reason');
}

// 8. Redacted post-consent fields -> section status === 'restricted'
{
  const redactedMoneyField = { status: 'REDACTED_PRE_CONSENT', value: null } as unknown as MoneyINRField;
  const redacted = baseVenture({
    id: 'ven-redacted',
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

  const model = buildUniversalVentureModel(redacted);
  assertEqual(model.sections.businessPerformance.status, 'restricted', 'S3 restricted');
  assertEqual(model.sections.marketAndGrowth.status, 'restricted', 'S4 restricted');
  assertEqual(model.sections.capitalComposition.status, 'restricted', 'S5 restricted');
  assertEqual(model.sections.useOfFunds.status, 'restricted', 'S6 restricted');
  assertEqual(model.sections.interactiveMyMoney.status, 'restricted', 'S7 restricted');
  assertEqual(model.sections.interactiveMyMoney.data.calculationEnabled, false, 'S7 disabled when redacted');
  assertEqual(model.sections.followYourMoney.status, 'restricted', 'S8 restricted');
  assertEqual(model.sections.returnsAndDownside.status, 'restricted', 'S10 restricted');
  assertEqual(model.sections.founderAndTeam.status, 'restricted', 'S11 restricted');
  assertEqual(model.sections.investorRightsAndExit.status, 'restricted', 'S13 restricted');
  assertEqual(model.sections.trustEvidenceAndRisks.status, 'restricted', 'S14 restricted');
  assertEqual(model.sections.trustEvidenceAndRisks.data.legalDisputes.detailsRedacted, true, 'S14 detailsRedacted');
}

console.log('verifyUniversalModel: ALL 8 SCENARIOS PASSED');

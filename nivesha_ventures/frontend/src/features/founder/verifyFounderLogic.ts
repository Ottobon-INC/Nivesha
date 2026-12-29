/**
 * Standalone TypeScript pure-logic verification script runnable directly with Node 24:
 * `node frontend/src/features/founder/verifyFounderLogic.ts`
 * Pure ES/TypeScript with zero Node built-ins so `tsconfig.app.json` compiles cleanly too.
 */
import {
  analyzeOnboardingClient,
  buildAuthoritativeDossierSections,
  buildCashFlowRowsWithSeed,
  buildFounderEvidencePayload,
  CANONICAL_ONBOARDING_QUESTIONS,
  computeAllMetricsClient,
  computeFiveReadinessIndicators,
  countCashFlowSignChanges,
  deriveCapacityUtilizationPct,
  deriveExperienceRangeBucket,
  deriveOwnershipFromCapTable,
  deriveProductRevenueShares,
  deriveRemainingCapital,
  deriveStandingWorkingCapital,
  deriveUnitContributionMargin,
  evaluateContinuityGovernanceRisk,
  extractFounderEvidenceClaims,
  getVisibleArrangementBlocks,
  inheritConfidentiality,
  isDebtRepaymentNaAllowed,
  isHistoricalInterestNaAllowed,
  normalizeCanonicalArrangement,
  normalizeCanonicalSector,
  normalizeCanonicalStage,
  validateAllocationNoDoubleCount,
  validateCustomerConcentrationProof,
  validateGrowthScenariosClient,
} from './founderIntelligence.ts';
import {
  clearFounderSessionState,
  consumeFounderBuilderIntent,
  getFounderSessionState,
  listVentureSessionDrafts,
  peekFounderBuilderIntent,
  saveOnboardingSessionDraft,
  saveVentureSessionDraft,
  setFounderBuilderIntent,
  syncFounderSessionAccount,
} from './founderSessionStore.ts';
import { buildOfflinePreviewProjection } from './founderPreviewVisibility.ts';

function assertEqual<T>(actual: T, expected: T, label: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label} failed: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertTrue(cond: boolean, label: string): void {
  if (!cond) {
    throw new Error(`${label} failed: expected true`);
  }
}

export function runFounderPureLogicChecks(): void {
  // 1. Experience bucket derived from exact years (never range -> midpoint)
  assertEqual(deriveExperienceRangeBucket(0), '0-2 yrs', 'exp 0');
  assertEqual(deriveExperienceRangeBucket(4), '3-5 yrs', 'exp 4');
  assertEqual(deriveExperienceRangeBucket(8), '6-10 yrs', 'exp 8');
  assertEqual(deriveExperienceRangeBucket(12), '10+ yrs', 'exp 12');
  assertEqual(deriveExperienceRangeBucket(null), null, 'exp null');

  // 2. Remaining capital, contribution margin, utilization, cap table ownership
  assertEqual(deriveRemainingCapital(5000000, 1500000), { status: 'COMPUTED', value: 3500000 }, 'remaining capital');
  assertEqual(deriveRemainingCapital(1000000, 1200000).status, 'INVALID_INPUTS', 'over-secured invalid');
  assertEqual(deriveUnitContributionMargin(1000, 600, 10), 300, 'unit margin');
  assertEqual(deriveCapacityUtilizationPct(620, 1000), 62, 'capacity util');
  assertEqual(
    deriveOwnershipFromCapTable(
      [
        { role: 'FOUNDER', pre_pct: 70 },
        { role: 'OTHER', pre_pct: 30 },
      ],
      20
    ),
    { founderPrePct: 70, founderPostPct: 56 },
    'cap table ownership'
  );

  // 3. Double-count contingency guard
  assertEqual(
    validateAllocationNoDoubleCount(1000000, [{ item: 'Contingency Reserve', amount_inr: 100000 }], 100000).valid,
    false,
    'block contingency double count'
  );
  assertEqual(
    validateAllocationNoDoubleCount(1000000, [{ item: 'CNC Machine', amount_inr: 900000 }], 100000).valid,
    true,
    'valid allocation budget'
  );

  // 4. Negative downside scenarios & B2C concentration proof guard
  assertEqual(
    validateGrowthScenariosClient({
      baseIncrementalRev: 1000000,
      optimisticIncrementalRev: 1500000,
      downsideIncrementalRev: -300000,
    }).valid,
    true,
    'negative downside scenario'
  );
  assertEqual(validateCustomerConcentrationProof(true, false, null, null).valid, false, 'b2c missing proof');
  assertEqual(validateCustomerConcentrationProof(true, true, 2, 8).valid, true, 'b2c with proof');

  // 5. Historical interest N/A rule & continuity risk
  assertEqual(isHistoricalInterestNaAllowed(false), false, 'interest N/A disallowed without confirmation');
  assertEqual(isHistoricalInterestNaAllowed(true), true, 'interest N/A allowed');
  assertEqual(isDebtRepaymentNaAllowed(0, false), true, 'debt repayment N/A');
  assertEqual(
    evaluateContinuityGovernanceRisk('No backup yet'),
    { needsRiskRegisterEntry: true, isMissingEvidence: false },
    'continuity risk classification'
  );

  // 6. Confidentiality max inheritance & Cash Flow Row 0 seed
  assertEqual(inheritConfidentiality(['PUBLIC_SUMMARY', 'POST_CONSENT']), 'POST_CONSENT', 'confidentiality inheritance');
  const cf = buildCashFlowRowsWithSeed(5000000, '2026-01-01', [
    { date: '2027-01-01', amount_inr: 1200000, cash_flow_type: 'DIVIDEND' },
  ]);
  assertEqual(cf.length, 2, 'cash flow count');
  assertEqual(cf[0].amount_inr, -5000000, 'cash flow row 0 outflow');

  // 7. Conditional block visibility & DEP-04 evidence separation
  const vis = getVisibleArrangementBlocks('HYBRID', [{ type: 'SECURED_DEBT' }, { type: 'GROWTH_EQUITY' }]);
  assertTrue(vis.has('debt') && vis.has('equity') && vis.has('hybrid'), 'hybrid visibility');

  const payload = buildFounderEvidencePayload(
    { existing_key: 'kept' },
    [{ label: 'CA Audit FY24', status: 'VERIFIED', note: 'Signed report' }]
  );
  assertEqual(payload.custom_answers.existing_key, 'kept', 'preserve existing custom_answers');
  assertEqual(payload.custom_answers.founder_evidence.claims[0].submission_status, 'SUBMITTED', 'strip self VERIFIED');
  const readBack = extractFounderEvidenceClaims({ custom_answers: payload.custom_answers });
  assertEqual(readBack[0].status, 'SUPPORTED', 'read back claim status');

  // 8. Canonical 12-question discovery & zero-default analyzer
  assertEqual(CANONICAL_ONBOARDING_QUESTIONS.length, 12, '12 canonical onboarding questions');
  const q2 = CANONICAL_ONBOARDING_QUESTIONS.find((q) => q.question_key === 'experience_years');
  assertEqual(q2?.ui_control_type, 'numeric_presets', 'Q2 exact experience numeric preset');
  const emptyAnalysis = analyzeOnboardingClient({});
  assertEqual(emptyAnalysis.prefilled_story_blocks.offered_return_rate, undefined, 'no fake 14% offered rate');
  assertEqual(emptyAnalysis.prefilled_story_blocks.collateral_type, undefined, 'no fake collateral default');
  assertEqual(emptyAnalysis.ticket_guardrail, null, 'no guardrail when capital unset');

  const smallCapAnalysis = analyzeOnboardingClient({
    role_archetype: 'Business owner',
    experience_years: 7,
    capital_target: 600000,
    proposed_arrangement: 'EQUITY',
    equity_dilution_willingness: 'Zero Dilution',
    continuity_backup_plan: 'No backup yet',
  });
  assertEqual(smallCapAnalysis.ticket_guardrail?.triggered, true, 'under 10L triggers guardrail');
  assertTrue(smallCapAnalysis.detected_conflicts.length === 2, 'detects dilution + continuity conflict');
  assertEqual(smallCapAnalysis.prefilled_story_blocks.experience_bucket, '6-10 yrs', 'derives experience bucket');

  // 9. Client mirror of all 14 deterministic metrics
  const bundle = computeAllMetricsClient({
    capital_target: 5000000,
    operating_track_record: {
      annual_financials: [
        {
          period: 'FY23-24',
          period_type: 'FULL_FY',
          period_end: '2024-03-31',
          revenue_inr: { status: 'PROVIDED', value: 10000000, confidentiality: 'AUTHORIZED_INVESTOR' },
        },
        {
          period: 'FY24-25',
          period_type: 'FULL_FY',
          period_end: '2025-03-31',
          revenue_inr: { status: 'PROVIDED', value: 12000000, confidentiality: 'AUTHORIZED_INVESTOR' },
          direct_costs_inr: { status: 'PROVIDED', value: 6000000, confidentiality: 'POST_CONSENT' },
          fixed_opex_inr: { status: 'PROVIDED', value: 2400000, confidentiality: 'POST_CONSENT' },
          variable_opex_inr: { status: 'PROVIDED', value: 1200000, confidentiality: 'POST_CONSENT' },
          ebitda_inr: { status: 'PROVIDED', value: 2400000, confidentiality: 'AUTHORIZED_INVESTOR' },
          net_profit_inr: { status: 'PROVIDED', value: 1500000, confidentiality: 'RESTRICTED_REVIEWER' },
        },
      ],
      current_position: {
        as_of_date: '2025-03-31',
        current_assets_inr: { status: 'PROVIDED', value: 4000000 },
        current_liabilities_inr: { status: 'PROVIDED', value: 2000000 },
        total_debt_inr: { status: 'PROVIDED', value: 3000000 },
        shareholders_equity_inr: { status: 'PROVIDED', value: 6000000 },
        scheduled_debt_repayments: {
          status: 'PROVIDED',
          principal_due_inr: 600000,
          interest_due_inr: 400000,
          cash_available_for_debt_service_inr: 2000000,
        },
      },
    },
    growth_plan: {
      growth_drivers: {
        forecast_period_months: 12,
        scenarios: { base: { projected_incremental_revenue_inr: 3000000 } },
      },
    },
    arrangement_details: {
      capital_and_valuation: {
        capital_secured_inr: { status: 'PROVIDED', value: 1000000, confidentiality: 'PUBLIC_SUMMARY' },
      },
      returns: {
        initial_investment_inr: 5000000,
        valuation_date: '2026-01-01',
        discount_rate_pct: 12,
        projected_cash_flows: [
          { date: '2027-01-01', amount_inr: 2500000, cash_flow_type: 'INFLOW' },
          { date: '2028-01-01', amount_inr: 5000000, cash_flow_type: 'INFLOW' },
        ],
      },
    },
  });

  assertEqual(Object.keys(bundle.metrics).length, 14, '14 metrics keys');
  assertEqual(bundle.metrics.revenue_growth_pct.value, '20.00', 'revenue growth 20%');
  assertEqual(bundle.metrics.cagr_pct.value, '20.00', 'cagr 20%');
  assertEqual(bundle.metrics.growth_potential_pct.value, '25.00', 'growth potential 25%');
  assertEqual(bundle.metrics.ebitda_margin_pct.value, '20.00', 'ebitda margin 20%');
  assertEqual(bundle.metrics.net_profit_margin_pct.value, '12.50', 'net margin 12.50%');
  assertEqual(bundle.metrics.net_profit_margin_pct.confidentiality, 'RESTRICTED_REVIEWER', 'inherits max confidentiality');
  assertEqual(bundle.metrics.break_even_revenue_inr.value, '6000000.00', 'break even 60L');
  assertEqual(bundle.metrics.debt_to_equity_ratio.value, '0.50', 'd/e ratio 0.50');
  assertEqual(bundle.metrics.current_ratio.value, '2.00', 'current ratio 2.00');
  assertEqual(bundle.metrics.dscr.value, '2.00', 'dscr 2.00');
  assertEqual(bundle.metrics.roi_pct.value, '50.00', 'roi 50%');
  assertTrue(Number(bundle.metrics.irr_xirr_pct.value) > 25, 'xirr > 25%');
  assertTrue(Number(bundle.metrics.payback_period_years.value) > 1.4 && Number(bundle.metrics.payback_period_years.value) < 1.6, 'payback ~1.5y');
  assertTrue(Number(bundle.metrics.npv_inr.value) > 1000000, 'positive npv');
  assertEqual(bundle.metrics.remaining_capital_requirement_inr.value, '4000000.00', 'remaining cap 40L');

  // Missing inputs never crash or zero-fill
  const emptyMetrics = computeAllMetricsClient({ capital_target: null });
  assertEqual(emptyMetrics.metrics.revenue_growth_pct.status, 'INSUFFICIENT_INPUTS', 'empty metrics status');

  // 10. Five separate readiness indicators
  const emptyReadiness = computeFiveReadinessIndicators({ venture: null, founderProfile: null });
  assertEqual(emptyReadiness.applicable_profile_completeness.status_label, 'EMPTY', 'empty completeness');
  assertEqual(emptyReadiness.independent_reviewer_verification.is_verified, false, 'never self verified');
  assertEqual(emptyReadiness.submission_readiness.ready_for_review, false, 'empty not ready');

  // 11. Seven representative journeys & DB-free session isolation
  const journeys = [
    { sector: 'FILM_ENTERTAINMENT', stage: 'PRE_REVENUE_PROJECT', arrangement: 'FRACTIONAL_EQUITY_UNITS' },
    { sector: 'HEALTHCARE_HOSPITAL', stage: 'BUYOUT_ACQUISITION', arrangement: 'PARTIAL_EQUITY_BUYOUT' },
    { sector: 'MANUFACTURING_DEBT', stage: 'ESTABLISHED_OPERATING', arrangement: 'SECURED_COLLATERAL_DEBT' },
    { sector: 'FOOD_HOSPITALITY', stage: 'EXPANSION_PHASE', arrangement: 'REVENUE_SHARE' },
    { sector: 'LOGISTICS_RURAL', stage: 'EARLY_OPERATIONS', arrangement: 'HYBRID' },
    { sector: 'REAL_ESTATE_LAND', stage: 'PRE_REVENUE_PROJECT', arrangement: 'NEED_GUIDANCE' },
    { sector: 'Custom Agritech', stage: 'EXPANSION_PHASE', arrangement: 'EQUITY' },
  ];
  journeys.forEach((j, idx) => {
    const ns = normalizeCanonicalSector(j.sector);
    const nst = normalizeCanonicalStage(j.stage);
    const na = normalizeCanonicalArrangement(j.arrangement);
    assertTrue(Boolean(ns && nst && na), `journey ${idx + 1} normalized cleanly`);
  });

  clearFounderSessionState();
  saveOnboardingSessionDraft('fnd-1', { role_archetype: 'Business owner', experience_years: 9 }, null, true);
  saveVentureSessionDraft(
    'fnd-1',
    {
      id: 'session-v1',
      founder_id: 'fnd-1',
      founder_name: 'Tester',
      founder_identity_visible: true,
      company_name: 'Unit One',
      tag_line: '',
      business_context: '',
      sector: 'MANUFACTURING',
      location: 'Pune',
      stage: 'ESTABLISHED_OPERATING',
      capital_target: 2500000,
      currency: 'INR',
      capital_structures: ['DEBT'],
      verification_status: 'DRAFT',
      traction_metrics: [],
      diligence_brief: {},
      custom_answers: {},
      version: 1,
      created_at: '2026-01-01T00:00:00.000Z',
    },
    true
  );
  assertEqual(getFounderSessionState('fnd-2')?.onboardingAnswers ?? null, null, 'multi-founder session isolation');
  assertEqual(listVentureSessionDrafts('fnd-1').length, 1, 'session venture draft stored');

  // Account switch and logout clear in-memory drafts cleanly
  syncFounderSessionAccount('fnd-1');
  syncFounderSessionAccount('fnd-2');
  assertEqual(listVentureSessionDrafts('fnd-1').length, 0, 'account switch clears prior user venture drafts');
  saveOnboardingSessionDraft('fnd-2', { experience_years: 6 }, null, true);
  syncFounderSessionAccount(null);
  assertEqual(getFounderSessionState('fnd-2')?.onboardingAnswers ?? null, null, 'logout wipes session drafts');

  // Product revenue shares auto-derivation
  const derivedShares = deriveProductRevenueShares([
    { name: 'Product A', annual_revenue_inr: 600000, derived_revenue_share_pct: null },
    { name: 'Product B', annual_revenue_inr: 400000, derived_revenue_share_pct: null },
  ]);
  assertEqual(derivedShares[0].derived_revenue_share_pct, 60, 'derived share A = 60%');
  assertEqual(derivedShares[1].derived_revenue_share_pct, 40, 'derived share B = 40%');

  // Negative symmetric half-up rounding & NPV anchor date fallback to first dated flow
  const negBundle = computeAllMetricsClient({
    capital_target: 2500000,
    operating_track_record: {
      annual_financials: [
        {
          period: 'FY2025-26',
          period_type: 'FULL_FY',
          period_end: '2026-03-31',
          data_classification: 'AUDITED',
          revenue_inr: { status: 'PROVIDED', value: 1000000, confidentiality: 'AUTHORIZED_INVESTOR' },
          ebitda_inr: { status: 'PROVIDED', value: -12350, confidentiality: 'AUTHORIZED_INVESTOR' },
        },
      ],
    },
    arrangement_details: {
      returns: {
        discount_rate_pct: 12,
        projected_cash_flows: [
          { date: '2026-04-01', amount_inr: 1000000, cash_flow_type: 'OUTFLOW' },
          { date: '2027-04-01', amount_inr: 1500000, cash_flow_type: 'INFLOW' },
        ],
      },
    },
  });
  assertEqual(negBundle.metrics.ebitda_margin_pct.value, '-1.24', 'negative tie rounds half away from zero');
  assertEqual(negBundle.metrics.npv_inr.measurement_period, '2026-04-01', 'npv falls back to first cash flow date');

  // Standing working capital helper & cash-flow sign change count
  assertEqual(deriveStandingWorkingCapital({ currentAssetsInr: 4000000, currentLiabilitiesInr: 1500000 }), 2500000, 'standing working capital helper');
  assertEqual(countCashFlowSignChanges([{ amount: -100 }, { amount: 200 }, { amount: -150 }, { amount: 80 }]), 3, 'multiple sign changes counted');

  // Authoritative dossier sync masks POST_CONSENT / RESTRICTED values & preserves Founder narratives
  const dossier = buildAuthoritativeDossierSections({
    venture: {
      company_name: 'Kaveri Precision',
      sector: 'MANUFACTURING',
      location: 'Pune',
      stage: 'ESTABLISHED_OPERATING',
      capital_target: 5000000,
      proposed_arrangement: 'DEBT',
      operating_track_record: {
        annual_financials: [
          {
            period: 'FY24-25',
            revenue_inr: { status: 'PROVIDED', value: 12000000, confidentiality: 'AUTHORIZED_INVESTOR' },
            net_profit_inr: { status: 'PROVIDED', value: 1500000, confidentiality: 'POST_CONSENT' },
          },
        ],
        current_position: {
          total_debt_inr: { status: 'PROVIDED', value: 9999999, confidentiality: 'POST_CONSENT' },
          contingent_liabilities: { has_contingent_liabilities: true },
        },
      },
      custom_answers: {
        entity_metadata: { cin_llpin: 'SECRET-CIN-1234', gstin: '27SECRET1234Z1' },
        founder_evidence: {
          claims: [
            { label: 'Public Brochures', confidentiality_level: 'PUBLIC_SUMMARY', submission_status: 'SUBMITTED' },
            { label: 'Confidential Tax Audit 3CD', confidentiality_level: 'POST_CONSENT', submission_status: 'SUBMITTED' },
          ],
        },
      },
      venture_story: {
        governance_risk_exit: {
          legal_disputes: { pending_litigation: true, details: 'CONFIDENTIAL SUIT #8812' },
        },
        founder_narratives: {
          venture_overview: 'Founder bespoke factory lineage paragraph preserved verbatim.',
        },
      },
    },
    founderProfile: { role_archetype: 'Promoter', experience_years: '9' },
  });
  assertTrue(!dossier.structured_summaries.current_position.includes('99,99,999'), 'POST_CONSENT total_debt masked from summary');
  assertTrue(!dossier.structured_summaries.venture_overview.includes('SECRET-CIN-1234'), 'CIN masked from overview');
  assertTrue(!dossier.structured_summaries.risks_and_dependencies.includes('CONFIDENTIAL SUIT #8812'), 'litigation details masked');
  assertTrue(!dossier.structured_summaries.evidence_and_next_steps.includes('Confidential Tax Audit 3CD'), 'POST_CONSENT evidence title masked');
  assertTrue(dossier.composed_sections.venture_overview.includes('Founder bespoke factory lineage paragraph preserved verbatim.'), 'Founder narrative preserved');

  // Builder intent & multi-venture session isolation
  syncFounderSessionAccount('fnd-multi');
  setFounderBuilderIntent('fnd-multi', { mode: 'NEW_VENTURE', ventureId: null, initialStep: 1 });
  assertEqual(peekFounderBuilderIntent('fnd-multi')?.mode, 'NEW_VENTURE', 'builder intent targets NEW_VENTURE');
  const consumed = consumeFounderBuilderIntent('fnd-multi');
  assertEqual(consumed?.ventureId, null, 'NEW_VENTURE never selects existing venture');
  assertEqual(peekFounderBuilderIntent('fnd-multi'), null, 'intent cleared after consumption');
  saveVentureSessionDraft('fnd-multi', { id: 'v-a' } as any, true);
  saveVentureSessionDraft('fnd-multi', { id: 'v-b' } as any, true);
  const stateMulti = getFounderSessionState('fnd-multi');
  assertEqual(Object.keys(stateMulti?.venturesById || {}).length, 2, 'multiple drafts stay isolated in session');

  // Offline preview projection enforces Level A/B/C visibility faithfully
  const samplePreviewSource: any = {
    id: 'v-prev-1',
    company_name: 'Kaveri Foundry',
    verification_status: 'DRAFT',
    operating_track_record: {
      annual_financials: [
        {
          period: 'FY25',
          revenue_inr: { status: 'PROVIDED', value: 10000000, confidentiality: 'AUTHORIZED_INVESTOR' },
          net_profit_inr: { status: 'PROVIDED', value: 1200000, confidentiality: 'POST_CONSENT' },
        },
      ],
    },
    growth_plan: { growth_drivers: { scenarios: { base: { projected_incremental_revenue_inr: 3000000 } } } },
    arrangement_details: { capital_and_valuation: { cap_table: [{ holder: 'Founder', pct: 80 }] } },
    continuity_plan: { founder_governance: { founder_ownership_pct: 80 } },
    due_diligence_findings: { operational_reality: { status: 'VERIFIED', internal_notes: 'SECRET NOTE' } },
    custom_answers: {
      entity_metadata: { cin_llpin: 'U12345PN2020', gstin: '27AAAAA1234A1Z5' },
      founder_evidence: {
        claims: [
          { claim_id: 'c1', label: 'Public Deck', confidentiality_level: 'AUTHORIZED_INVESTOR', submission_status: 'SUBMITTED' },
          { claim_id: 'c2', label: 'Bank Log', confidentiality_level: 'POST_CONSENT', submission_status: 'SUBMITTED' },
          { claim_id: 'c3', label: 'Reviewer Working Memo', confidentiality_level: 'RESTRICTED_REVIEWER', submission_status: 'SUBMITTED' },
        ],
      },
    },
  };
  const preSim = buildOfflinePreviewProjection(samplePreviewSource, 'INVESTOR_PRE_CONSENT');
  assertEqual(preSim.operating_track_record?.annual_financials?.[0]?.net_profit_inr?.value, null, 'pre-consent redacts net_profit');
  assertEqual((preSim.growth_plan?.growth_drivers?.scenarios as any)?.redacted, true, 'pre-consent redacts growth scenarios');
  assertEqual((preSim.arrangement_details?.capital_and_valuation?.cap_table || []).length, 0, 'pre-consent redacts cap table');
  assertEqual(preSim.continuity_plan?.founder_governance?.founder_ownership_pct, null, 'pre-consent redacts founder_ownership_pct');
  assertEqual((preSim.due_diligence_findings as any)?.operational_reality?.internal_notes, undefined, 'Level C internal_notes stripped');

  const postSim = buildOfflinePreviewProjection(samplePreviewSource, 'INVESTOR_POST_CONSENT');
  assertEqual(postSim.operating_track_record?.annual_financials?.[0]?.net_profit_inr?.value, 1200000, 'post-consent unlocks net_profit');
  assertEqual(postSim.custom_answers?.founder_evidence?.claims?.[2]?.submission_status, 'REDACTED_PRE_CONSENT', 'post-consent keeps RESTRICTED_REVIEWER redacted');

  const fullSim = buildOfflinePreviewProjection(samplePreviewSource, 'FOUNDER_FULL');
  assertEqual(fullSim.continuity_plan?.founder_governance?.founder_ownership_pct, 80, 'founder full view preserves ownership');
  assertEqual((fullSim.due_diligence_findings as any)?.operational_reality?.internal_notes, undefined, 'founder full view strips private reviewer notes');

  clearFounderSessionState();
}

runFounderPureLogicChecks();
console.log('ALL_FOUNDER_PURE_LOGIC_ASSERTIONS_PASSED');

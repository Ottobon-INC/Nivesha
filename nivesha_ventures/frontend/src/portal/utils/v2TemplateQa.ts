import { selectV2TemplateForVenture } from '../data/meetingTemplates';
import { fieldLabel } from './fieldVisibilityPolicy';
import type {
  CorrectionRequestDecisionAction,
  CorrectionRequestRecord,
  ExtractionSessionRecord,
  TemplateQuestionAnswerRecord,
} from '../types/admin';
import type { FounderProfile, User, VentureDetail } from '../types/nivesha';
import type { MeetingTemplate } from '../types/templates';
import {
  formatINR,
  humanizeArrangement,
  plainStatus,
} from './formatters';
import {
  detectVentureCategory,
  extractArrangementTermsRows,
  extractCapitalAlreadyInvested,
  extractFounderExpertise,
  extractGrowthProjectionRows,
  extractHistoricalPerformanceRows,
  extractIndustrySpecificRows,
  extractSupportingDocuments,
  extractTargetCustomers,
  formatFounderExperience,
  resolveStoryText,
} from './ventureMapping';

function nonEmpty(values: Array<string | null | undefined>, fallback = 'Not yet provided in canonical record.'): string {
  const clean = values.map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean);
  return clean.length > 0 ? clean.join('\n') : fallback;
}

export function buildCanonicalV2QuestionAnswers(
  venture: VentureDetail,
  founderProfile?: FounderProfile | null,
  currentUser?: User | null,
): TemplateQuestionAnswerRecord[] {
  const template: MeetingTemplate = selectV2TemplateForVenture(venture);
  const category = detectVentureCategory(venture);
  const ops = venture.operating_track_record || {};
  const arr = venture.arrangement_details || {};
  const gp = venture.growth_plan || {};
  const marketModel = gp.market_model || {};
  const gov = venture.continuity_plan?.founder_governance || {};
  const expertise = extractFounderExpertise(founderProfile || null, currentUser || null);
  const histRows = extractHistoricalPerformanceRows(venture);
  const indRows = extractIndustrySpecificRows(venture);
  const arrRows = extractArrangementTermsRows(venture);
  const growthRows = extractGrowthProjectionRows(venture);
  const docs = extractSupportingDocuments(venture);

  const capitalInvested = extractCapitalAlreadyInvested(venture);
  const teamMembers = Array.isArray(gov.management_team?.members)
    ? gov.management_team.members.map((m: { name?: string; role?: string }) => `${m.name || 'Member'} (${m.role || 'Role'})`).join(', ')
    : '';
  const expText = formatFounderExperience(founderProfile?.experience_years, gov.industry_experience_years);
  const ownershipPct = gov.founder_ownership_pct != null ? `${gov.founder_ownership_pct}%` : null;

  const qMap = new Map(template.questions.map((q) => [q.questionNumber || 0, q]));

  const buildRow = (
    num: number,
    answerText: string,
    structuredFields: TemplateQuestionAnswerRecord['structuredFields'],
    verificationStatus: TemplateQuestionAnswerRecord['verificationStatus'],
    confidentialityLevel: TemplateQuestionAnswerRecord['confidentialityLevel'],
  ): TemplateQuestionAnswerRecord => {
    const q = qMap.get(num) || template.questions[num - 1];
    const hasMissing = answerText === 'Not yet provided in canonical record.' || !answerText.trim();
    return {
      questionId: q.questionId,
      questionNumber: num,
      questionScope: q.questionScope || (num <= 5 ? 'COMMON' : 'INDUSTRY_SPECIFIC'),
      questionTitle: q.questionTitle || `Question ${num}`,
      questionText: q.questionText,
      templateId: template.id,
      templateVersion: template.version,
      approvedAnswer: answerText,
      canonicalFieldPaths: q.canonicalFieldPaths,
      structuredFields,
      verificationStatus: hasMissing ? 'Pending Verification' : verificationStatus,
      confidentialityLevel,
      sourceCitations: [],
      coverageStatus: hasMissing ? 'Missing' : 'Answered',
      lastUpdatedAt: venture.created_at,
    };
  };

  // Q1: Founder Background, Experience & Governance
  const q1Answer = nonEmpty([
    `• Founder: ${venture.founder_name || 'Not provided'}${venture.founder_title ? ` — ${venture.founder_title}` : ''}`,
    expText !== 'Not yet provided' ? `• Experience: ${expText}` : null,
    expertise.length > 0 ? `• Expertise: ${expertise.join(', ')}` : null,
    ownershipPct ? `• Ownership: ${ownershipPct}` : null,
    teamMembers ? `• Key Team: ${teamMembers}` : null,
  ]);
  const q1Fields: TemplateQuestionAnswerRecord['structuredFields'] = [
    { path: 'founder_name', label: 'Founder', value: venture.founder_name || 'Pending', historicalOrProjected: 'Not Applicable' },
    { path: 'continuity_plan.founder_governance.industry_experience_years', label: 'Experience', value: expText, historicalOrProjected: 'Historical' },
    ...(ownershipPct ? [{ path: 'continuity_plan.founder_governance.founder_ownership_pct', label: 'Founder Ownership', value: ownershipPct, historicalOrProjected: 'Historical' as const }] : []),
  ];

  // Q2: Venture Overview, Opportunity & Differentiation
  const advantages: string[] = Array.isArray(marketModel.competitive_advantages) ? marketModel.competitive_advantages : [];
  const overviewText = resolveStoryText(venture, 'venture_overview') || venture.tag_line || venture.business_context;
  const oppText = resolveStoryText(venture, 'opportunity');
  const execText = resolveStoryText(venture, 'execution_capability');
  const targetCustomers = extractTargetCustomers(venture);
  const q2Answer = nonEmpty([
    overviewText ? `• Summary: ${overviewText}` : null,
    oppText ? `• Opportunity: ${oppText}` : null,
    targetCustomers !== 'Pending clarification' ? `• Customers: ${targetCustomers}` : null,
    advantages.length > 0 ? `• Advantage: ${advantages[0]}` : execText ? `• Advantage: ${execText}` : null,
  ]);
  const q2Fields: TemplateQuestionAnswerRecord['structuredFields'] = [
    { path: 'sector', label: 'Sector / Category', value: `${category} (${venture.sector})`, historicalOrProjected: 'Not Applicable' },
    { path: 'location', label: 'Location', value: venture.location || 'Pending', historicalOrProjected: 'Not Applicable' },
    { path: 'stage', label: 'Current Stage', value: venture.stage || 'Pending', historicalOrProjected: 'Historical' },
  ];

  // Q3: Current Position & Historical Track Record
  const curPos = resolveStoryText(venture, 'current_position');
  const q3Answer = nonEmpty([
    curPos ? `• Stage Progress: ${curPos}` : null,
    capitalInvested !== 'Not yet provided' ? `• Capital Invested: ${capitalInvested}` : null,
    ...histRows.slice(0, 3).map((r) => `• ${r.label}: ${r.value}`),
  ]);
  const q3Fields: TemplateQuestionAnswerRecord['structuredFields'] = [
    { path: 'continuity_plan.founder_governance.personal_capital_invested_inr', label: 'Capital Already Invested', value: capitalInvested, historicalOrProjected: 'Historical' },
    ...histRows.map((r) => ({
      path: 'operating_track_record',
      label: r.label,
      value: r.value,
      financialPeriod: /monthly/i.test(r.label) ? 'Monthly (Historical)' : 'Annual / Historical',
      historicalOrProjected: 'Historical' as const,
    })),
  ];

  // Q4: Funding Requirement, Arrangement & Growth Plan
  const useFunds = resolveStoryText(venture, 'use_of_capital');
  const invProp = resolveStoryText(venture, 'investment_proposal');
  const ticketBounds =
    venture.ticket_min != null || venture.ticket_max != null
      ? `${venture.ticket_min != null ? formatINR(venture.ticket_min) : 'Flexible'} – ${venture.ticket_max != null ? formatINR(venture.ticket_max) : formatINR(venture.capital_target)}`
      : 'Not configured';
  const q4Answer = nonEmpty([
    `• Capital Required: ${formatINR(venture.capital_target)} (${humanizeArrangement(venture.proposed_arrangement)})`,
    `• Ticket Range: ${ticketBounds}`,
    useFunds ? `• Use of Capital: ${useFunds}` : null,
    invProp ? `• Terms: ${invProp}` : null,
    growthRows[0] ? `• Projected Target: ${growthRows[0].label} — ${growthRows[0].value}` : null,
  ]);
  const q4Fields: TemplateQuestionAnswerRecord['structuredFields'] = [
    { path: 'capital_target', label: 'Capital Target', value: formatINR(venture.capital_target), historicalOrProjected: 'Proposed Terms' },
    { path: 'proposed_arrangement', label: 'Arrangement', value: humanizeArrangement(venture.proposed_arrangement), historicalOrProjected: 'Proposed Terms' },
    ...arrRows.slice(0, 3).map((r) => ({
      path: 'arrangement_details',
      label: r.label,
      value: r.value,
      historicalOrProjected: 'Proposed Terms' as const,
    })),
    ...growthRows.slice(0, 2).map((r) => ({
      path: 'growth_plan',
      label: r.label,
      value: r.value,
      historicalOrProjected: 'Projected' as const,
    })),
  ];

  // Q5: Key Risks, Missing Information & Supporting Evidence
  const riskText = resolveStoryText(venture, 'risks_and_dependencies');
  const missing = venture.missing_information || [];
  const q5Answer = nonEmpty([
    riskText ? `Key Risks & Dependencies: ${riskText}` : null,
    missing.length > 0 ? `Pending / Missing Information (${missing.length}): ${missing.join('; ')}` : 'No pending missing information flagged.',
    docs.length > 0 ? `Papers and checks: ${docs.map((d) => `${d.name} (${plainStatus(d.status)})`).join('; ')}` : null,
  ]);
  const q5Fields: TemplateQuestionAnswerRecord['structuredFields'] = [
    { path: 'missing_information', label: 'Missing Info Count', value: `${missing.length} open item(s)`, historicalOrProjected: 'Not Applicable' },
    { path: 'custom_answers.founder_evidence.claims', label: 'Evidence Claims', value: `${docs.length} documented item(s)`, historicalOrProjected: 'Not Applicable' },
  ];

  // Q6–Q9 Industry Specific Mapping (accurate across all 4 core industries + General Enterprise)
  const buildIndustryQuestions = (): TemplateQuestionAnswerRecord[] => {
    if (category === 'Film Production') {
      const filmBrief = venture.diligence_brief?.film_production_details;
      const customCast = venture.custom_answers?.director_cast_status || filmBrief?.creative_leadership;
      const q6 = nonEmpty([
        customCast ? `Creative & Cast Status: ${String(customCast)}` : `Director & Lead Scale: ${indRows.find((r) => /prior/i.test(r.label))?.value || venture.stage}`,
        filmBrief?.chain_of_title ? `Chain of Title: ${String(filmBrief.chain_of_title)}` : null,
      ]);
      const shootPct = ops.shoot_progress_pct != null ? `${ops.shoot_progress_pct}% Shoot Complete` : null;
      const q7 = nonEmpty([
        arr.total_budget ? `Total Production Budget: ${formatINR(Number(arr.total_budget))}` : `Budget Allocation Target: ${formatINR(venture.capital_target)}`,
        shootPct,
        arr.unit_price && arr.total_units ? `Fractional Units: ${arr.total_units} units @ ${formatINR(Number(arr.unit_price))}/unit` : null,
      ]);
      const q8 = nonEmpty([
        ops.distribution_loi ? `Rights / Distribution Status: ${String(ops.distribution_loi)}` : null,
        arr.waterfall_recovery_order ? `Recoupment Waterfall: ${String(arr.waterfall_recovery_order)}` : null,
        arr.repayment_source ? `Recovery Mechanism: ${String(arr.repayment_source)}` : null,
      ]);
      const q9 = nonEmpty([
        ops.past_projects ? `Past Releases: ${String(ops.past_projects)}` : null,
        arr.security_structure || arr.collateral_offered ? `Escrow / Safeguards: ${String(arr.security_structure || arr.collateral_offered)}` : null,
        ops.declared_box_office_multipliers ? `Historical Peer Benchmark (Not Guaranteed): ${String(ops.declared_box_office_multipliers)}` : null,
      ]);
      return [
        buildRow(6, q6, [{ path: 'custom_answers.director_cast_status', label: 'Creative / Title Status', value: q6.split('\n')[0] }], 'Founder Declared', 'INVESTOR_PRE_CONSENT'),
        buildRow(7, q7, indRows.slice(0, 2).map((r) => ({ path: 'arrangement_details.total_budget', label: r.label, value: r.value, historicalOrProjected: 'Proposed Terms' as const })), 'Evidence Supported', 'INVESTOR_PRE_CONSENT'),
        buildRow(8, q8, [{ path: 'arrangement_details.waterfall_recovery_order', label: 'Rights & Waterfall', value: arr.waterfall_recovery_order ? String(arr.waterfall_recovery_order) : 'Pending LOI/Long-form check', historicalOrProjected: 'Proposed Terms' }], 'Founder Declared', 'INVESTOR_PRE_CONSENT'),
        buildRow(9, q9, [{ path: 'operating_track_record.past_projects', label: 'Track Record & Escrow', value: ops.past_projects ? String(ops.past_projects) : 'Review pending' }], 'Evidence Supported', 'INVESTOR_POST_CONSENT'),
      ];
    }

    if (category === 'Manufacturing') {
      const q6 = nonEmpty([
        ops.factory_capacity ? `Installed Capacity: ${String(ops.factory_capacity)}` : null,
        ops.current_utilization ? `Current Utilization: ${String(ops.current_utilization)}` : null,
        ops.machine_assets || ops.manufacturing_assets ? `Machinery & Plant Assets: ${String(ops.machine_assets || ops.manufacturing_assets)}` : null,
        arr.collateral_offered ? `Collateral Security: ${String(arr.collateral_offered)}${arr.collateral_valuation ? ` (${formatINR(Number(arr.collateral_valuation))})` : ''}` : null,
      ]);
      const q7 = nonEmpty([
        ops.confirmed_purchase_orders ? `Confirmed Purchase Orders: ${String(ops.confirmed_purchase_orders)}` : null,
        extractTargetCustomers(venture) !== 'Pending clarification' ? `Customer / Distributor Base: ${extractTargetCustomers(venture)}` : null,
      ]);
      const q8 = nonEmpty([
        ops.ebitda_margin ? `Operating / EBITDA Margin: ${String(ops.ebitda_margin)}` : null,
        ops.working_capital_cycle_days ? `Working Capital Cycle: ${String(ops.working_capital_cycle_days)} days` : null,
        arr.calculated_margin_impact ? `Margin & Unit Economics Note: ${String(arr.calculated_margin_impact)}` : null,
      ]);
      const q9 = nonEmpty([
        arr.celebrity_partnership_model ? `Commercial Agreement: ${String(arr.celebrity_partnership_model)}` : null,
        missing.length > 0 ? `Open Agreements / Clearances: ${missing.join('; ')}` : 'Statutory plant & GST records in diligence.',
      ]);
      return [
        buildRow(6, q6, indRows.map((r) => ({ path: 'operating_track_record.factory_capacity', label: r.label, value: r.value, historicalOrProjected: 'Historical' as const })), 'Evidence Supported', 'INVESTOR_PRE_CONSENT'),
        buildRow(7, q7, [{ path: 'operating_track_record.confirmed_purchase_orders', label: 'Orders & Distribution', value: String(ops.confirmed_purchase_orders || extractTargetCustomers(venture)), historicalOrProjected: 'Historical' }], 'Evidence Supported', 'INVESTOR_PRE_CONSENT'),
        buildRow(8, q8, [{ path: 'operating_track_record.ebitda_margin', label: 'EBITDA Margin', value: String(ops.ebitda_margin || 'Per annual financials'), historicalOrProjected: 'Historical' }], 'Evidence Supported', 'INVESTOR_POST_CONSENT'),
        buildRow(9, q9, [{ path: 'missing_information', label: 'Contracts & Clearances', value: `${missing.length} pending item(s)` }], 'Founder Declared', 'INVESTOR_POST_CONSENT'),
      ];
    }

    if (category === 'Real Estate') {
      const q6 = nonEmpty([
        `Project Site: ${venture.location}`,
        ops.land_ownership ? `Title & Land Ownership: ${String(ops.land_ownership)}` : null,
        arr.total_plots ? `Developable Inventory: ${String(arr.total_plots)}` : null,
      ]);
      const q7 = nonEmpty([
        ops.rera_status ? `RERA Status: ${String(ops.rera_status)}` : null,
        ops.dtcp_status ? `DTCP / Layout Sanction: ${String(ops.dtcp_status)}` : null,
        `Stage Summary: ${venture.stage}`,
      ]);
      const q8 = nonEmpty([
        ops.phase_1_sales ? `Phase-1 / Sales Realization: ${String(ops.phase_1_sales)}` : null,
        arr.repayment_source ? `Escrow & Distribution Flow: ${String(arr.repayment_source)}` : null,
        ops.past_developments ? `Developer Track Record: ${String(ops.past_developments)}` : null,
      ]);
      const q9 = nonEmpty([
        ...growthRows.map((r) => `${r.label}: ${r.value}`),
        arr.development_timeline ? `Project Horizon: ${String(arr.development_timeline)}` : arr.tenure_months ? `Tenure: ${arr.tenure_months} months` : null,
      ]);
      return [
        buildRow(6, q6, [{ path: 'operating_track_record.land_ownership', label: 'Land & Title', value: String(ops.land_ownership || venture.location), historicalOrProjected: 'Historical' }], 'Independently Verified', 'INVESTOR_PRE_CONSENT'),
        buildRow(7, q7, [{ path: 'stage', label: 'Approvals Stage', value: venture.stage, historicalOrProjected: 'Historical' }], 'Evidence Supported', 'INVESTOR_PRE_CONSENT'),
        buildRow(8, q8, [{ path: 'operating_track_record.phase_1_sales', label: 'Sales Velocity & Escrow', value: String(ops.phase_1_sales || arr.repayment_source || 'Per RERA schedule'), historicalOrProjected: 'Historical' }], 'Founder Declared', 'INVESTOR_POST_CONSENT'),
        buildRow(9, q9, growthRows.slice(0, 2).map((r) => ({ path: 'growth_plan', label: r.label, value: r.value, historicalOrProjected: 'Projected' as const })), 'Founder Declared', 'INVESTOR_PRE_CONSENT'),
      ];
    }

    if (category === 'Technology Startups') {
      const q6 = nonEmpty([
        `Product Stage: ${venture.stage}`,
        resolveStoryText(venture, 'execution_capability'),
        gp.product_roadmap ? `Roadmap: ${String(gp.product_roadmap)}` : null,
      ]);
      const q7 = nonEmpty([
        ...indRows.map((r) => `${r.label}: ${r.value}`),
        ops.monthly_gmv ? `Monthly GMV: ${String(ops.monthly_gmv)} (Historical)` : null,
        arr.unit_economics ? `Unit Economics: ${String(arr.unit_economics)}` : null,
      ]);
      const q8 = nonEmpty([
        ops.monthly_burn_inr ? `Monthly Burn: ${formatINR(Number(ops.monthly_burn_inr))}` : null,
        ops.runway_months ? `Cash Runway: ${String(ops.runway_months)} months` : null,
        ...growthRows.slice(0, 2).map((r) => `${r.label}: ${r.value}`),
      ]);
      const q9 = nonEmpty([
        riskText ? `Compliance & GTM Risks: ${riskText}` : null,
        missing.length > 0 ? `Pending Verifications: ${missing.join('; ')}` : null,
      ]);
      return [
        buildRow(6, q6, [{ path: 'stage', label: 'Product Readiness', value: venture.stage, historicalOrProjected: 'Historical' }], 'Founder Declared', 'INVESTOR_PRE_CONSENT'),
        buildRow(7, q7, indRows.map((r) => ({ path: 'operating_track_record', label: r.label, value: r.value, historicalOrProjected: 'Historical' as const })), 'Founder Declared', 'INVESTOR_PRE_CONSENT'),
        buildRow(8, q8, growthRows.slice(0, 2).map((r) => ({ path: 'growth_plan', label: r.label, value: r.value, historicalOrProjected: 'Projected' as const })), 'Founder Declared', 'INVESTOR_POST_CONSENT'),
        buildRow(9, q9, [{ path: 'missing_information', label: 'Compliance & GTM Risks', value: `${missing.length} pending item(s)` }], 'Founder Declared', 'INVESTOR_POST_CONSENT'),
      ];
    }

    // General Enterprise (Hospital / Hospitality / Services compatibility)
    const q6 = nonEmpty([
      ...indRows.map((r) => `${r.label}: ${r.value}`),
      arr.collateral_offered ? `Asset Security: ${String(arr.collateral_offered)}` : null,
      arr.operational_valuation_basis ? `Valuation Basis: ${String(arr.operational_valuation_basis)}` : null,
    ]);
    const q7 = nonEmpty([
      ...histRows.map((r) => `${r.label}: ${r.value}`),
      arr.unit_economics ? `Unit Economics: ${String(arr.unit_economics)}` : null,
    ]);
    const q8 = nonEmpty([
      useFunds ? `Expansion Deployment: ${useFunds}` : null,
      ...growthRows.slice(0, 3).map((r) => `${r.label}: ${r.value}`),
    ]);
    const q9 = nonEmpty([
      riskText ? `Sector Compliance & Risks: ${riskText}` : null,
      missing.length > 0 ? `Pending Accreditations / Items: ${missing.join('; ')}` : null,
    ]);
    return [
      buildRow(6, q6, indRows.map((r) => ({ path: 'operating_track_record', label: r.label, value: r.value, historicalOrProjected: 'Historical' as const })), 'Evidence Supported', 'INVESTOR_PRE_CONSENT'),
      buildRow(7, q7, histRows.map((r) => ({ path: 'operating_track_record', label: r.label, value: r.value, historicalOrProjected: 'Historical' as const })), 'Evidence Supported', 'INVESTOR_PRE_CONSENT'),
      buildRow(8, q8, growthRows.slice(0, 2).map((r) => ({ path: 'growth_plan', label: r.label, value: r.value, historicalOrProjected: 'Projected' as const })), 'Founder Declared', 'INVESTOR_PRE_CONSENT'),
      buildRow(9, q9, [{ path: 'missing_information', label: 'Licenses & Safeguards', value: `${missing.length} pending item(s)` }], 'Founder Declared', 'INVESTOR_POST_CONSENT'),
    ];
  };

  const rows = [
    buildRow(1, q1Answer, q1Fields, 'Evidence Supported', 'INVESTOR_POST_CONSENT'),
    buildRow(2, q2Answer, q2Fields, 'Founder Declared', 'INVESTOR_PRE_CONSENT'),
    buildRow(3, q3Answer, q3Fields, 'Evidence Supported', 'INVESTOR_PRE_CONSENT'),
    buildRow(4, q4Answer, q4Fields, 'Founder Declared', 'INVESTOR_PRE_CONSENT'),
    buildRow(5, q5Answer, q5Fields, 'Founder Declared', 'INVESTOR_PRE_CONSENT'),
    ...buildIndustryQuestions(),
  ];
  // The one field that "Edit answer" changes must always be readable here, also when no line above uses it
  return rows.map((row) => {
    const { path, text } = editableField(venture, row.questionNumber);
    if (!path || !text || row.approvedAnswer.includes(text)) return row;
    return { ...row, approvedAnswer: nonEmpty([row.approvedAnswer, `• ${fieldLabel(path)}: ${text}`]) };
  });
}

/**
 * Reconciles an Admin's edited answer text + structured overrides for any V2 Question (1..9)
 * directly into a canonical backend `PATCH /api/ventures/{id}` payload.
 * Intentionally avoids dumping a raw 9-question questionnaire blob into investor-visible custom_answers.
 */
export function buildVenturePatchFromQuestionEdit(params: {
  venture: VentureDetail;
  questionNumber: number;
  editedAnswer: string;
  structuredPatch?: {
    capitalTarget?: number;
    proposedArrangement?: string;
    stage?: string;
    location?: string;
    tagLine?: string;
    ebitdaMargin?: string;
    existingDebt?: string;
    experienceYears?: number;
    missingInfoLine?: string;
  };
}): Record<string, unknown> {
  const { venture, questionNumber, editedAnswer, structuredPatch } = params;
  const cleanText = editedAnswer.trim();
  const story = { ...venture.venture_story };
  const ops = { ...venture.operating_track_record };
  const gov = { ...venture.continuity_plan?.founder_governance };
  const arr = { ...venture.arrangement_details };
  const payload: Record<string, unknown> = {};

  if (questionNumber === 1) {
    story.founder_background = cleanText;
    payload.venture_story = story;
    if (structuredPatch?.experienceYears != null && Number.isFinite(structuredPatch.experienceYears)) {
      gov.industry_experience_years = structuredPatch.experienceYears;
      payload.continuity_plan = { ...venture.continuity_plan, founder_governance: gov };
    }
  } else if (questionNumber === 2) {
    story.venture_overview = cleanText;
    payload.venture_story = story;
    if (structuredPatch?.tagLine) payload.tag_line = structuredPatch.tagLine;
    if (structuredPatch?.location) payload.location = structuredPatch.location;
    if (structuredPatch?.stage) payload.stage = structuredPatch.stage;
  } else if (questionNumber === 3) {
    story.current_position = cleanText;
    payload.venture_story = story;
    if (structuredPatch?.ebitdaMargin) ops.ebitda_margin = structuredPatch.ebitdaMargin;
    if (structuredPatch?.existingDebt) ops.existing_bank_debt = structuredPatch.existingDebt;
    if (structuredPatch?.ebitdaMargin || structuredPatch?.existingDebt) {
      payload.operating_track_record = ops;
    }
  } else if (questionNumber === 4) {
    story.investment_proposal = cleanText;
    payload.venture_story = story;
    if (structuredPatch?.capitalTarget != null && Number.isFinite(structuredPatch.capitalTarget) && structuredPatch.capitalTarget > 0) {
      payload.capital_target = structuredPatch.capitalTarget;
    }
    if (structuredPatch?.proposedArrangement) {
      payload.proposed_arrangement = structuredPatch.proposedArrangement;
    }
  } else if (questionNumber === 5) {
    story.risks_and_dependencies = cleanText;
    payload.venture_story = story;
    if (structuredPatch?.missingInfoLine) {
      const items = structuredPatch.missingInfoLine
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      payload.missing_information = items;
    }
  } else if (questionNumber === 6 || questionNumber === 7 || questionNumber === 8 || questionNumber === 9) {
    const cat = detectVentureCategory(venture);
    if (cat === 'Film Production') {
      if (questionNumber === 6) {
        payload.custom_answers = { ...venture.custom_answers, director_cast_status: cleanText };
      } else if (questionNumber === 7) {
        arr.calculation_note = cleanText;
        payload.arrangement_details = arr;
      } else if (questionNumber === 8) {
        ops.distribution_loi = cleanText;
        payload.operating_track_record = ops;
      } else {
        ops.past_projects = cleanText;
        payload.operating_track_record = ops;
      }
    } else if (cat === 'Manufacturing') {
      if (questionNumber === 6) ops.factory_capacity = cleanText;
      else if (questionNumber === 7) ops.confirmed_purchase_orders = cleanText;
      else if (questionNumber === 8) ops.ebitda_margin = cleanText;
      else arr.celebrity_partnership_model = cleanText;
      if (questionNumber === 9) payload.arrangement_details = arr;
      else payload.operating_track_record = ops;
    } else if (cat === 'Real Estate') {
      if (questionNumber === 6) ops.land_ownership = cleanText;
      else if (questionNumber === 7) payload.stage = cleanText.slice(0, 140);
      else if (questionNumber === 8) ops.phase_1_sales = cleanText;
      else payload.growth_plan = { ...venture.growth_plan, three_year_vision: cleanText };
      if (questionNumber === 6 || questionNumber === 8) payload.operating_track_record = ops;
    } else {
      if (questionNumber === 6) {
        story.execution_capability = cleanText;
        payload.venture_story = story;
      } else if (questionNumber === 7) {
        arr.unit_economics = cleanText;
        payload.arrangement_details = arr;
      } else if (questionNumber === 8) {
        payload.growth_plan = { ...venture.growth_plan, three_year_vision: cleanText };
      } else {
        story.risks_and_dependencies = cleanText;
        payload.venture_story = story;
      }
    }
  }

  return payload;
}

const MARK = '\u0000edited\u0000';

function pathOfMark(value: unknown, path = ''): string | null {
  if (value === MARK) return path;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  for (const [key, child] of Object.entries(value)) {
    const hit = pathOfMark(child, path ? `${path}.${key}` : key);
    if (hit) return hit;
  }
  return null;
}

/**
 * The single field that "Edit answer" writes for a question, and its text now. An answer shows several fields together,
 * so the edit box must start from this text: saving the whole answer would copy all the other fields into this one.
 */
export function editableField(venture: VentureDetail, questionNumber: number): { path: string; text: string } {
  const path = pathOfMark(buildVenturePatchFromQuestionEdit({ venture, questionNumber, editedAnswer: MARK })) ?? '';
  const [first, ...rest] = path.split('.');
  if (first === 'venture_story' && rest.length === 1) return { path, text: resolveStoryText(venture, rest[0]) };
  const value = rest.reduce<unknown>(
    (at, key) => (at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined),
    (venture as unknown as Record<string, unknown>)[first],
  );
  return { path, text: value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value) };
}

export function extractV2CorrectionTargetValue(
  venture: VentureDetail,
  questionId: string,
): string {
  const records = buildCanonicalV2QuestionAnswers(venture);
  const hit = records.find((r) => r.questionId === questionId);
  return hit ? hit.approvedAnswer : '';
}

export type { CorrectionRequestDecisionAction, CorrectionRequestRecord, ExtractionSessionRecord };

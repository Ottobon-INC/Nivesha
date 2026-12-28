import type { MeetingTemplate, TemplateQuestion, TemplateVisibility } from '../types/templates';

interface ConstructionPdfQuestionSpec {
  num: number;
  sectionLabel: string;
  questionTitle: string;
  questionText: string;
  expectedDataPoints: string[];
  canonicalFieldPaths: string[];
  suggestedEvidence: string[];
  defaultVisibility: TemplateVisibility;
}

const CONSTRUCTION_SPECS: ConstructionPdfQuestionSpec[] = [
  // SECTION 01 – FOUNDER & BUSINESS BACKGROUND
  {
    num: 1,
    sectionLabel: 'SECTION 01 – FOUNDER & BUSINESS BACKGROUND',
    questionTitle: 'Founder Introduction & Construction Industry Experience',
    questionText:
      'Could you briefly introduce yourself and share your experience in the building construction industry?',
    expectedDataPoints: ['Founder name & role', 'Years & background in building construction'],
    canonicalFieldPaths: ['founder_name', 'founder_title', 'continuity_plan.founder_governance.industry_experience_years'],
    suggestedEvidence: ['Founder profile and professional background'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 2,
    sectionLabel: 'SECTION 01 – FOUNDER & BUSINESS BACKGROUND',
    questionTitle: 'Company Incorporation & Primary Activities',
    questionText:
      'Could you tell us about your construction company, how it was established and its primary activities?',
    expectedDataPoints: ['Company establishment & history', 'Primary construction activities'],
    canonicalFieldPaths: ['company_name', 'venture_story.venture_overview', 'business_context'],
    suggestedEvidence: ['Company registration details'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 3,
    sectionLabel: 'SECTION 01 – FOUNDER & BUSINESS BACKGROUND',
    questionTitle: 'Building Specialization Types',
    questionText:
      'What types of buildings does your company specialize in, such as residential buildings, commercial buildings, apartments or villas?',
    expectedDataPoints: ['Building categories (residential, commercial, apartments, villas)'],
    canonicalFieldPaths: ['sector', 'custom_answers.building_specializations', 'tag_line'],
    suggestedEvidence: ['Company profile / completed project portfolio'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 4,
    sectionLabel: 'SECTION 01 – FOUNDER & BUSINESS BACKGROUND',
    questionTitle: 'Competitive Differentiation',
    questionText:
      'What makes your construction business different from other companies in the industry?',
    expectedDataPoints: ['Unique execution / cost / quality differentiators'],
    canonicalFieldPaths: ['venture_story.execution_capability', 'growth_plan.market_model.competitive_advantages'],
    suggestedEvidence: ['Client testimonials / delivery benchmarks'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },

  // SECTION 02 – BUSINESS & PROJECT OVERVIEW
  {
    num: 5,
    sectionLabel: 'SECTION 02 – BUSINESS & PROJECT OVERVIEW',
    questionTitle: 'Completed Major Building Construction Projects',
    questionText:
      'Could you share details of the major building construction projects your company has completed so far?',
    expectedDataPoints: ['Completed project names, scope & built-up scale'],
    canonicalFieldPaths: ['operating_track_record.past_developments', 'venture_story.current_position'],
    suggestedEvidence: ['Project reports & completion certificates'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 6,
    sectionLabel: 'SECTION 02 – BUSINESS & PROJECT OVERVIEW',
    questionTitle: 'Ongoing & Future Planned Construction Projects',
    questionText:
      'What construction projects are currently ongoing or planned for the future?',
    expectedDataPoints: ['Active ongoing sites', 'Upcoming pipeline projects'],
    canonicalFieldPaths: ['stage', 'operating_track_record.ongoing_projects', 'growth_plan.pipeline_projects'],
    suggestedEvidence: ['Ongoing work schedules / project pipeline list'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 7,
    sectionLabel: 'SECTION 02 – BUSINESS & PROJECT OVERVIEW',
    questionTitle: 'Locations, Types, Budgets & Completion Status',
    questionText:
      'Could you share the locations, building types, estimated budgets and current completion status of your major projects?',
    expectedDataPoints: ['Project locations', 'Building types', 'Estimated budgets', 'Completion %'],
    canonicalFieldPaths: ['location', 'operating_track_record.construction_progress', 'arrangement_details.total_budget'],
    suggestedEvidence: ['Progress reports, photographs & videos'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 8,
    sectionLabel: 'SECTION 02 – BUSINESS & PROJECT OVERVIEW',
    questionTitle: 'Primary Customers & Project Acquisition',
    questionText:
      'Who are your primary customers, and how does your company acquire new construction projects?',
    expectedDataPoints: ['Customer segments', 'Business development / tender / sales channels'],
    canonicalFieldPaths: ['growth_plan.market_model.target_customer_profile', 'operating_track_record.primary_clients'],
    suggestedEvidence: ['Customer agreements / tender award history'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 9,
    sectionLabel: 'SECTION 02 – BUSINESS & PROJECT OVERVIEW',
    questionTitle: 'Project Pipeline Categorisation & Approximate Values',
    questionText:
      'Could you categorise your projects into completed projects, ongoing projects with signed agreements, projects awarded but awaiting formal agreements, projects under negotiation and future planned projects, along with their approximate values?',
    expectedDataPoints: [
      'Completed project value',
      'Ongoing signed agreements value',
      'Awarded awaiting agreement value',
      'Under negotiation & future planned value',
    ],
    canonicalFieldPaths: ['operating_track_record.project_pipeline_breakdown', 'operating_track_record.confirmed_purchase_orders'],
    suggestedEvidence: ['Signed work orders & LOIs'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 10,
    sectionLabel: 'SECTION 02 – BUSINESS & PROJECT OVERVIEW',
    questionTitle: '2–3 Year Business & Expansion Goals',
    questionText:
      'What are your major business and expansion goals for the next 2–3 years?',
    expectedDataPoints: ['2–3 year scale, geography & project expansion targets'],
    canonicalFieldPaths: ['growth_plan.three_year_vision', 'growth_plan.expansion_strategy'],
    suggestedEvidence: ['Business expansion plan'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },

  // SECTION 03 – FINANCIAL OVERVIEW & PROJECT PERFORMANCE
  {
    num: 11,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PROJECT PERFORMANCE',
    questionTitle: 'Annual Revenue & Profitability (Last 2–3 Years)',
    questionText:
      "Could you share an approximate overview of your company's annual revenue and profitability over the last 2–3 years?",
    expectedDataPoints: ['2–3 year annual historical revenue', 'Historical net profit / EBITDA'],
    canonicalFieldPaths: ['operating_track_record.annual_financials', 'operating_track_record.annual_turnover'],
    suggestedEvidence: ['Audited financial statements & P&L statements'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 12,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PROJECT PERFORMANCE',
    questionTitle: 'Estimated Total Value of Ongoing Projects',
    questionText:
      'What is the estimated total value of your ongoing construction projects?',
    expectedDataPoints: ['Aggregate contract/GDV value of active construction projects'],
    canonicalFieldPaths: ['operating_track_record.ongoing_projects_total_value_inr'],
    suggestedEvidence: ['Active project contract summary'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 13,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PROJECT PERFORMANCE',
    questionTitle: 'Expense, Working Capital & Cash Flow Management',
    questionText:
      'How do you manage project expenses, working capital and cash flow?',
    expectedDataPoints: ['Working capital controls', 'Site cost & cash-flow cadence'],
    canonicalFieldPaths: ['operating_track_record.working_capital_management'],
    suggestedEvidence: ['Cash flow statements & bank records'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 14,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PROJECT PERFORMANCE',
    questionTitle: 'Major Loans, Commitments & Outstanding Liabilities',
    questionText:
      'Does your company currently have any major loans, financial commitments or outstanding liabilities?',
    expectedDataPoints: ['Existing bank debt / term loans', 'Financial commitments & liabilities'],
    canonicalFieldPaths: ['operating_track_record.existing_bank_debt', 'operating_track_record.current_position.total_liabilities_inr'],
    suggestedEvidence: ['Relevant bank or loan records & balance sheets'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 15,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PROJECT PERFORMANCE',
    questionTitle: 'Actual Construction Cost vs. Original Estimate',
    questionText:
      'For your completed projects, how did the actual construction costs compare with the original estimated budgets?',
    expectedDataPoints: ['Budget variance % / cost overrun control on completed sites'],
    canonicalFieldPaths: ['operating_track_record.cost_variance_summary'],
    suggestedEvidence: ['Completed project BOQ vs actual cost sheet'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 16,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PROJECT PERFORMANCE',
    questionTitle: 'Historical Project Profit Margin',
    questionText:
      'What was the approximate profit margin achieved in your previous construction projects?',
    expectedDataPoints: ['Project-level gross / net profit margin %'],
    canonicalFieldPaths: ['operating_track_record.ebitda_margin'],
    suggestedEvidence: ['Project P&L / cost completion summaries'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 17,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PROJECT PERFORMANCE',
    questionTitle: 'Customer Receipts & Pending Receivables / Payables',
    questionText:
      'For your ongoing projects, how much payment have you received from customers, and are there any significant pending customer or supplier payments?',
    expectedDataPoints: ['Customer collections to date', 'Pending receivables & supplier dues'],
    canonicalFieldPaths: ['operating_track_record.customer_payments_received_inr', 'operating_track_record.pending_receivables_payables'],
    suggestedEvidence: ['Collection & ageing ledger'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 18,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PROJECT PERFORMANCE',
    questionTitle: 'Capital Invested to Date & Cost to Complete',
    questionText:
      'How much has already been invested in each ongoing project, and what is the estimated additional amount required to complete it?',
    expectedDataPoints: ['Capital invested per ongoing project', 'Remaining cost-to-complete'],
    canonicalFieldPaths: ['continuity_plan.founder_governance.personal_capital_invested_inr', 'operating_track_record.cost_to_complete_inr'],
    suggestedEvidence: ['Cost estimates & BOQ'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 19,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PROJECT PERFORMANCE',
    questionTitle: 'Overdue Payments & Loss-Making Projects Check',
    questionText:
      'Apart from existing loans, does your company have any overdue payments to suppliers, contractors, employees or financial institutions? Are any of your current projects operating at a financial loss?',
    expectedDataPoints: ['Overdue vendor/contractor/payroll obligations', 'Any loss-making project flags'],
    canonicalFieldPaths: ['operating_track_record.overdue_obligations_flag', 'operating_track_record.loss_making_projects_flag'],
    suggestedEvidence: ['Payables ageing & compliance confirmation'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 20,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PROJECT PERFORMANCE',
    questionTitle: 'Project-Wise Financial Breakdown Matrix',
    questionText:
      'Could you provide a project-wise financial breakdown covering the total project value, original estimated cost, actual expenditure to date, remaining estimated cost, payments received, outstanding receivables and expected final profit or loss?',
    expectedDataPoints: [
      'Total value & original estimated cost',
      'Actual spend to date & remaining cost',
      'Payments received, receivables & expected profit/loss',
    ],
    canonicalFieldPaths: ['operating_track_record.project_wise_financial_breakdown'],
    suggestedEvidence: ['Project-wise Excel / BOQ / MIS financial sheet'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },

  // SECTION 04 – INVESTMENT REQUIREMENTS
  {
    num: 21,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS',
    questionTitle: 'Total Capital Investment Sought',
    questionText: 'What is the approximate investment amount you are currently looking to raise?',
    expectedDataPoints: ['Total capital requirement (INR)'],
    canonicalFieldPaths: ['capital_target'],
    suggestedEvidence: ['Funding proposal'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 22,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS',
    questionTitle: 'Company-Level vs. Project-Specific Funding Scope',
    questionText:
      'Is the investment intended for expanding your overall construction business or executing specific construction projects?',
    expectedDataPoints: ['Entity-level growth vs project-specific ring-fenced deployment'],
    canonicalFieldPaths: ['arrangement_details.funding_scope', 'venture_story.use_of_capital'],
    suggestedEvidence: ['Project/company deployment memo'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 23,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS',
    questionTitle: 'Planned Utilization of Investor Funds',
    questionText: 'How do you plan to utilize the funds received from investors?',
    expectedDataPoints: ['Line-item allocation (materials, labor, land, machinery, working capital)'],
    canonicalFieldPaths: ['arrangement_details.capital_and_valuation.capital_allocation_items', 'venture_story.use_of_capital'],
    suggestedEvidence: ['Proposed fund utilization schedule'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 24,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS',
    questionTitle: 'Preferred Investment Arrangement',
    questionText:
      'What investment arrangement would you prefer – equity investment, debt funding or project-based investment?',
    expectedDataPoints: ['Equity, debt, or project-based / JV participation preference'],
    canonicalFieldPaths: ['proposed_arrangement', 'capital_structures'],
    suggestedEvidence: ['Proposed investment term sheet'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 25,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS',
    questionTitle: 'Investor Returns & Investment Duration',
    questionText: 'What are your expectations regarding investor returns and investment duration?',
    expectedDataPoints: ['Target return / interest / ROI expectation', 'Tenure / duration (months)'],
    canonicalFieldPaths: ['arrangement_details.target_return_range', 'arrangement_details.tenure_months'],
    suggestedEvidence: ['Return & repayment schedule'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 26,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS',
    questionTitle: 'Prior External Funding History',
    questionText:
      'Have you previously raised funds from investors, financial institutions or business partners?',
    expectedDataPoints: ['Prior institutional, partner, or private capital raised'],
    canonicalFieldPaths: ['arrangement_details.prior_fundraise_history'],
    suggestedEvidence: ['Existing investment arrangements'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 27,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS',
    questionTitle: 'Minimum Investment for Next Milestone',
    questionText:
      'What is the minimum investment required to achieve your next major business milestone?',
    expectedDataPoints: ['Minimum milestone ticket / tranche threshold'],
    canonicalFieldPaths: ['ticket_min', 'arrangement_details.capital_and_valuation.partial_funding_strategy'],
    suggestedEvidence: ['Tranche milestone breakdown'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 28,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS',
    questionTitle: 'Proposed Terms, Valuation, Collateral & Downside Protections',
    questionText:
      'Could you share your proposed investment terms, including the expected company or project valuation, equity percentage offered (if applicable), repayment or return structure, proposed security or collateral (if applicable), and the arrangements you would consider if the project is delayed or does not achieve its expected returns?',
    expectedDataPoints: [
      'Valuation & equity %',
      'Repayment / return structure',
      'Collateral / security',
      'Delay & downside contingency protections',
    ],
    canonicalFieldPaths: [
      'venture_story.investment_proposal',
      'arrangement_details.proposed_equity_offered',
      'arrangement_details.collateral_and_security',
      'arrangement_details.downside_contingency_terms',
    ],
    suggestedEvidence: ['Proposed investment terms & collateral valuation'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },

  // SECTION 05 – COMPANY VALUATION & OWNERSHIP
  {
    num: 29,
    sectionLabel: 'SECTION 05 – COMPANY VALUATION & OWNERSHIP',
    questionTitle: 'Valuation Methodology',
    questionText:
      'How do you currently assess the value of your construction company or the specific project for which you are seeking investment?',
    expectedDataPoints: ['Company or project valuation basis (asset, DCF, GDV, earnings multiple)'],
    canonicalFieldPaths: ['arrangement_details.capital_and_valuation.valuation_inr', 'arrangement_details.operational_valuation_basis'],
    suggestedEvidence: ['Valuation details / independent valuer note'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 30,
    sectionLabel: 'SECTION 05 – COMPANY VALUATION & OWNERSHIP',
    questionTitle: 'Ownership Structure & Existing Shareholders / Partners',
    questionText:
      "Could you share your company's ownership structure and details of any existing investors, shareholders or business partners?",
    expectedDataPoints: ['Promoter & partner shareholding %', 'Existing cap table / JV partners'],
    canonicalFieldPaths: ['continuity_plan.founder_governance.founder_ownership_pct', 'arrangement_details.capital_and_valuation.cap_table'],
    suggestedEvidence: ['Ownership and director information / Shareholding pattern'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },

  // SECTION 06 – LEGAL & DUE DILIGENCE
  {
    num: 31,
    sectionLabel: 'SECTION 06 – LEGAL & DUE DILIGENCE',
    questionTitle: 'Land Title, Building Permissions & Construction Approvals',
    questionText:
      'Are the necessary land ownership documents, building permissions, construction approvals and other applicable regulatory clearances available for your projects?',
    expectedDataPoints: ['Land title deeds', 'Building plan permits', 'RERA / municipal clearances'],
    canonicalFieldPaths: ['operating_track_record.rera_status', 'venture_story.governance_risk_exit.pending_regulatory_approvals'],
    suggestedEvidence: ['Land ownership, title documents & building permissions'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 32,
    sectionLabel: 'SECTION 06 – LEGAL & DUE DILIGENCE',
    questionTitle: 'Ongoing Legal Matters, Property or Contractual Disputes',
    questionText:
      'Are there any ongoing legal matters, property disputes, contractual issues or regulatory concerns that could affect your company or construction projects?',
    expectedDataPoints: ['Litigation, title disputes, contractual claims, or regulatory notices'],
    canonicalFieldPaths: ['venture_story.governance_risk_exit.legal_disputes'],
    suggestedEvidence: ['Legal clearance declaration / litigation register'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 33,
    sectionLabel: 'SECTION 06 – LEGAL & DUE DILIGENCE',
    questionTitle: 'Material Cost, Timeline & Revenue Risks & Mitigation',
    questionText:
      'What are the major risks that could affect your project costs, completion timelines or expected revenue, and how do you plan to manage them?',
    expectedDataPoints: ['Input cost escalation, labor/approval delays, sales risk & mitigations'],
    canonicalFieldPaths: ['venture_story.risks_and_dependencies', 'venture_story.governance_risk_exit.risk_register'],
    suggestedEvidence: ['Risk mitigation register'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 34,
    sectionLabel: 'SECTION 06 – LEGAL & DUE DILIGENCE',
    questionTitle: 'Land Ownership Mode, Mortgages & Encumbrances',
    questionText:
      'For each major ongoing project, could you clarify whether the land is company-owned, leased, jointly developed or owned by a third party? Also, are there any mortgages, encumbrances, ownership disputes or pending project approvals?',
    expectedDataPoints: ['Company-owned / leased / JDA / 3rd-party land status', 'Mortgages, EC & pending approvals'],
    canonicalFieldPaths: ['operating_track_record.land_ownership', 'arrangement_details.existing_encumbrances'],
    suggestedEvidence: ['Encumbrance certificate, JDA / property agreements'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },

  // SECTION 07 – DOCUMENTATION & VERIFICATION
  {
    num: 35,
    sectionLabel: 'SECTION 07 – DOCUMENTATION & VERIFICATION',
    questionTitle: 'Cooperation with Independent Verification',
    questionText:
      'Would you be comfortable sharing relevant business, financial and project documents and cooperating with independent financial, legal and technical experts as part of our verification process?',
    expectedDataPoints: ['Founder consent for independent financial, legal & technical due diligence'],
    canonicalFieldPaths: ['custom_answers.founder_evidence.verification_cooperation', 'custom_answers.founder_evidence.claims'],
    suggestedEvidence: ['Signed diligence & confidentiality acknowledgement'],
    defaultVisibility: 'FOUNDER_PRIVATE',
  },

  // SECTION 08 – ADDITIONAL INVESTMENT & PROJECT INFORMATION
  {
    num: 36,
    sectionLabel: 'SECTION 08 – ADDITIONAL INVESTMENT & PROJECT INFORMATION',
    questionTitle: 'Construction Revenue Model',
    questionText:
      'How does your company generate revenue from its construction projects, for example through construction contracts, fixed-price agreements, project-based payments or property sales?',
    expectedDataPoints: ['Contracting, fixed-price, EPC/cost-plus, or outright property sales model'],
    canonicalFieldPaths: ['diligence_brief.business_model.description', 'growth_plan.market_model.revenue_breakdown'],
    suggestedEvidence: ['Sample construction contract / sales agreement'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 37,
    sectionLabel: 'SECTION 08 – ADDITIONAL INVESTMENT & PROJECT INFORMATION',
    questionTitle: 'Signed Construction Agreements & Confirmed Commitments',
    questionText:
      'Do you currently have signed construction agreements, work orders or confirmed project commitments? If so, could you share their approximate total value?',
    expectedDataPoints: ['Confirmed order book value from signed contracts & work orders'],
    canonicalFieldPaths: ['operating_track_record.confirmed_purchase_orders'],
    suggestedEvidence: ['Signed customer or contractor agreements'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 38,
    sectionLabel: 'SECTION 08 – ADDITIONAL INVESTMENT & PROJECT INFORMATION',
    questionTitle: 'Customer Payment Milestone Mechanics',
    questionText:
      'How are payments generally received from your customers – through advance payments, construction milestones, monthly billing or project completion?',
    expectedDataPoints: ['Advance %, stage-linked billing milestones, retention money terms'],
    canonicalFieldPaths: ['operating_track_record.customer_billing_terms'],
    suggestedEvidence: ['Payment schedule / RA bill samples'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 39,
    sectionLabel: 'SECTION 08 – ADDITIONAL INVESTMENT & PROJECT INFORMATION',
    questionTitle: 'Completed vs. Active Project Count',
    questionText:
      'Approximately how many building construction projects has your company successfully completed, and how many are currently active?',
    expectedDataPoints: ['Total completed project count', 'Total active project count'],
    canonicalFieldPaths: ['operating_track_record.completed_project_count', 'operating_track_record.active_project_count'],
    suggestedEvidence: ['Project completion log'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 40,
    sectionLabel: 'SECTION 08 – ADDITIONAL INVESTMENT & PROJECT INFORMATION',
    questionTitle: 'Deployment Timeframe & Revenue Commencement',
    questionText:
      'Within what timeframe do you expect to utilize the proposed investment, and when do you expect the funded project or business expansion to start generating revenue?',
    expectedDataPoints: ['Capital utilization timeline', 'Expected revenue commencement timeline'],
    canonicalFieldPaths: ['arrangement_details.development_timeline', 'growth_plan.milestones'],
    suggestedEvidence: ['Project execution & cash-flow timeline'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
];

const CONSTRUCTION_QUESTIONS: TemplateQuestion[] = CONSTRUCTION_SPECS.map((spec) => ({
  templateId: 'TPL-V2-CONST',
  templateVersion: 2,
  questionId: `Q${String(spec.num).padStart(2, '0')}-CONST`,
  questionNumber: spec.num,
  questionScope: 'INDUSTRY_SPECIFIC',
  sectionLabel: spec.sectionLabel,
  questionTitle: spec.questionTitle,
  questionText: spec.questionText,
  expectedDataPoints: spec.expectedDataPoints,
  canonicalFieldPaths: spec.canonicalFieldPaths,
  applicableIndustry: 'Construction & Building Development',
  applicableArrangement: 'ALL',
  suggestedEvidence: spec.suggestedEvidence,
  defaultVisibility: spec.defaultVisibility,
  enabled: true,
}));

export function buildConstructionTemplate(
  conditionalQuestions: TemplateQuestion[],
): MeetingTemplate {
  return {
    id: 'TPL-V2-CONST',
    version: 2,
    name: 'Construction & Building Development — Founder Questionnaire',
    applicableIndustry: 'Construction & Building Development',
    meetingStage: 'Full 40-Question Assessment',
    suggestedDuration: '60 mins',
    description:
      'Complete 40-question Ottobon Ventures questionnaire for the Construction & Building Development sector covering Founder & Business Background, Project Overview, Financial Performance, Investment Requirements, Valuation & Ownership, Legal & Due Diligence, Documentation & Verification, and Additional Project Information.',
    guardrails: [
      'Accept audio recordings, voice notes, PPT, PDF, Word, Excel, written responses, meeting transcripts, or project reports.',
      'Mark unavailable items explicitly as unavailable or not applicable; never fabricate missing financial figures.',
      'Verify land ownership, building permissions, encumbrances, and pending receivables/payables independently before investor release.',
      'Keep original legal deeds and internal diligence reviews strictly restricted unless authorized post-consent.',
    ],
    researchReferences: [
      {
        title: 'Construction & Building Development Sector — Digital Founder Information Questionnaire (Pages 1–5)',
        organization: 'Ottobon Ventures',
        url: 'https://www.indiacode.nic.in/bitstream/123456789/19164/1/real_estate_act_2016.pdf',
        applicabilityNote:
          'Authoritative 8-section, 40-question construction diligence & investment evaluation guide supplied by Ottobon Ventures.',
      },
    ],
    supportingDocuments: [
      'Company & founder: Company registration details, ownership and director information, founder profile and professional background',
      'Financial: Audited financial statements, profit and loss statements, balance sheets, cash flow statements and relevant bank or loan records',
      'Projects: Project reports, cost estimates, BOQ, progress reports, photographs, videos and relevant customer or contractor agreements',
      'Legal & regulatory: Land ownership and title documents, property agreements, building permissions and applicable regulatory approvals',
      'Investment: Funding proposal, proposed fund utilization, valuation details, existing investment arrangements and proposed investment terms',
    ],
    questions: CONSTRUCTION_QUESTIONS,
    conditionalQuestions,
  };
}

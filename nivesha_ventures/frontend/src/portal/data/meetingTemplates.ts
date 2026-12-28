import type {
  ConditionalArrangementGroup,
  MeetingTemplate,
  QuestionCoverageStatus,
  TemplateQuestion,
} from '../types/templates';
import type { ExtractedFieldDraft } from '../types/admin';
import type { VentureDetail } from '../types/nivesha';
import { detectVentureCategory } from '../utils/ventureMapping';
import { buildConstructionTemplate } from './constructionTemplate';
import { buildFilmProductionPdfTemplate } from './filmProductionTemplate';

const COMMON_REFS = [
  {
    title: 'What Do Investors Look For?',
    organization: 'Startup India (DPIIT)',
    url: 'https://www.startupindia.gov.in/content/sih/en/what-do-investors-look-for-.html',
    applicabilityNote: 'Core investor evaluation across founder background, market opportunity, traction, and unit economics.',
  },
  {
    title: 'Financial Due Diligence (FDD) Checklist',
    organization: 'Startup India / LetsVenture',
    url: 'https://www.startupindia.gov.in/content/dam/invest-india/Templates/public/Tools_templates/internal_templates/Lets_Venture/FDD_Checklist.pdf',
    applicabilityNote: 'Canonical entity, historical financial, debt/liability, and supporting evidence checks.',
  },
];

export const CONDITIONAL_ARRANGEMENT_QUESTIONS: TemplateQuestion[] = [
  // IF EQUITY
  {
    templateId: 'CONDITIONAL',
    templateVersion: 2,
    questionId: 'COND-EQ-01',
    questionTitle: 'Equity Stake & Valuation Basis',
    questionText: 'What is the proposed equity percentage, pre-money valuation basis, and shareholder governance scope?',
    expectedDataPoints: ['Proposed equity %', 'Valuation INR & basis', 'Governance / information rights'],
    canonicalFieldPaths: [
      'arrangement_details.proposed_equity_offered',
      'arrangement_details.capital_and_valuation.valuation_inr',
      'continuity_plan.ownership_governance',
    ],
    applicableIndustry: 'All',
    applicableArrangement: 'EQUITY',
    suggestedEvidence: ['Cap table', 'Valuation working note', 'Shareholders agreement / AoA'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
    isConditional: true,
    enabled: true,
  },
  // IF DEBT / SECURED DEBT
  {
    templateId: 'CONDITIONAL',
    templateVersion: 2,
    questionId: 'COND-DEBT-01',
    questionTitle: 'Debt Service, Principal & Collateral Security',
    questionText: 'What principal, interest rate, tenure, repayment cash-flow source, and collateral coverage back the facility?',
    expectedDataPoints: ['Principal INR', 'Interest rate %', 'Tenure months', 'Collateral & prior encumbrances'],
    canonicalFieldPaths: [
      'capital_target',
      'arrangement_details.tenure_months',
      'arrangement_details.target_return_range',
      'arrangement_details.repayment_source',
      'arrangement_details.collateral_coverage_ratio',
      'arrangement_details.collateral_valuation_inr',
    ],
    applicableIndustry: 'All',
    applicableArrangement: 'SECURED_DEBT',
    suggestedEvidence: ['Repayment schedule', '12-month bank statement', 'Independent valuer report', 'Lender NOC'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
    isConditional: true,
    enabled: true,
  },
  {
    templateId: 'CONDITIONAL',
    templateVersion: 2,
    questionId: 'COND-DEBT-02',
    questionTitle: 'Debt Obligations & Repayment Capacity',
    questionText: 'What existing debt obligations exist and what recurring cash flow supports timely debt servicing?',
    expectedDataPoints: ['Existing debt INR', 'DSCR / monthly surplus', 'Order book / receivable coverage'],
    canonicalFieldPaths: [
      'operating_track_record.existing_debt_inr',
      'operating_track_record.annual_financials',
    ],
    applicableIndustry: 'All',
    applicableArrangement: 'DEBT',
    suggestedEvidence: ['Sanction letters', 'GST GSTR-3B returns'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
    isConditional: true,
    enabled: true,
  },
  // IF PROFIT OR REVENUE SHARING
  {
    templateId: 'CONDITIONAL',
    templateVersion: 2,
    questionId: 'COND-REV-01',
    questionTitle: 'Revenue / Profit Sharing Waterfall & Reporting',
    questionText: 'How is distributable profit/revenue calculated, which deductions apply, and how are payouts reported & audited?',
    expectedDataPoints: ['Share percentage', 'Allowable deductions', 'Recovery waterfall & cadence'],
    canonicalFieldPaths: [
      'arrangement_details.revenue_share_terms',
      'arrangement_details.recovery_waterfall',
      'arrangement_details.distribution_cadence',
    ],
    applicableIndustry: 'All',
    applicableArrangement: 'PROFIT_REV_SHARE',
    suggestedEvidence: ['Waterfall term schedule', 'POS / escrow reporting commitment'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
    isConditional: true,
    enabled: true,
  },
  // IF BUYOUT OR PROJECT FINANCING
  {
    templateId: 'CONDITIONAL',
    templateVersion: 2,
    questionId: 'COND-BUY-01',
    questionTitle: 'Project Financing Tranches & Exit Milestones',
    questionText: 'What project assets/stake are covered, how is valuation established, and what tranche release milestones apply?',
    expectedDataPoints: ['Asset/stake scope', 'Independent cost/valuation basis', 'Tranche release milestones'],
    canonicalFieldPaths: [
      'arrangement_details.buyout_scope',
      'arrangement_details.capital_and_valuation.valuation_inr',
      'growth_plan.milestones',
    ],
    applicableIndustry: 'All',
    applicableArrangement: 'BUYOUT_PROJECT',
    suggestedEvidence: ['Cost audit / independent valuation', 'Milestone release schedule'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
    isConditional: true,
    enabled: true,
  },
];

function buildCommonFiveQuestions(templateId: string, applicableIndustry: string): TemplateQuestion[] {
  return [
    {
      templateId,
      templateVersion: 2,
      questionId: 'Q1-COMMON',
      questionNumber: 1,
      questionScope: 'COMMON',
      questionTitle: 'Founder Background, Experience & Governance',
      questionText: 'Can you introduce yourself, your relevant industry experience, key management team, and governance commitment?',
      expectedDataPoints: [
        'Founder name & role',
        'Years of relevant industry experience',
        'Ownership stake %',
        'Key management team members',
      ],
      canonicalFieldPaths: [
        'founder_name',
        'founder_title',
        'continuity_plan.founder_governance.industry_experience_years',
        'continuity_plan.founder_governance.founder_ownership_pct',
        'continuity_plan.founder_governance.management_team.members',
      ],
      applicableIndustry,
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Founder KYC / DIN / LinkedIn profile', 'Board or management bio sheet'],
      defaultVisibility: 'INVESTOR_POST_CONSENT',
      enabled: true,
    },
    {
      templateId,
      templateVersion: 2,
      questionId: 'Q2-COMMON',
      questionNumber: 2,
      questionScope: 'COMMON',
      questionTitle: 'Venture Overview, Opportunity & Differentiation',
      questionText: 'What does the venture do, what market problem are you solving, who are your target customers, and what sets you apart?',
      expectedDataPoints: [
        'Business description & core offering',
        'Location & stage',
        'Market problem / opportunity',
        'Target customers & competitive advantage',
      ],
      canonicalFieldPaths: [
        'tag_line',
        'business_context',
        'location',
        'stage',
        'venture_story.venture_overview',
        'venture_story.opportunity',
        'venture_story.execution_capability',
        'growth_plan.market_model.target_customer_profile',
        'growth_plan.market_model.competitive_advantages',
      ],
      applicableIndustry,
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Pitch presentation', 'Product / customer overview note'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
    {
      templateId,
      templateVersion: 2,
      questionId: 'Q3-COMMON',
      questionNumber: 3,
      questionScope: 'COMMON',
      questionTitle: 'Current Position & Financial Track Record',
      questionText: 'What have you achieved so far — including historical revenue, EBITDA/margins, existing debt, and personal capital invested?',
      expectedDataPoints: [
        'Personal capital already invested (INR)',
        'Historical revenue & EBITDA margins (period & unit specified)',
        'Existing debt / liabilities',
        'Current milestones & customer traction',
      ],
      canonicalFieldPaths: [
        'venture_story.current_position',
        'venture_story.capital_invested_to_date',
        'continuity_plan.founder_governance.personal_capital_invested_inr',
        'operating_track_record.annual_financials',
        'operating_track_record.historical_annual_revenue',
        'operating_track_record.ebitda_margin',
        'operating_track_record.existing_bank_debt',
      ],
      applicableIndustry,
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Audited P&L / CA certificate', '12-month bank statement', 'GST returns'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
    {
      templateId,
      templateVersion: 2,
      questionId: 'Q4-COMMON',
      questionNumber: 4,
      questionScope: 'COMMON',
      questionTitle: 'Funding Requirement, Arrangement & Growth Plan',
      questionText: 'How much total capital are you raising, how will it be deployed, what investor arrangement is proposed, and what 1–3 year growth milestones are targeted?',
      expectedDataPoints: [
        'Total capital requirement (INR)',
        'Investor ticket min/max bounds',
        'Capital allocation / use of funds',
        'Proposed arrangement, return/equity/tenure terms & projections',
      ],
      canonicalFieldPaths: [
        'capital_target',
        'ticket_min',
        'ticket_max',
        'proposed_arrangement',
        'arrangement_details.capital_and_valuation.capital_allocation_items',
        'arrangement_details.target_return_range',
        'arrangement_details.tenure_months',
        'arrangement_details.proposed_equity_offered',
        'venture_story.use_of_capital',
        'venture_story.investment_proposal',
        'growth_plan.three_year_vision',
      ],
      applicableIndustry,
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Fund utilization schedule', 'Financial projection workbook (labelled PROJECTION)', 'Draft term note'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
    {
      templateId,
      templateVersion: 2,
      questionId: 'Q5-COMMON',
      questionNumber: 5,
      questionScope: 'COMMON',
      questionTitle: 'Key Risks, Missing Information & Disclosure Consent',
      questionText: 'What are the major execution, market, or legal risks, what items are still pending, and what supporting documents can be shared before vs after investor consent?',
      expectedDataPoints: [
        'Operational / market / regulatory risks & mitigations',
        'Pending regulatory approvals / legal disputes',
        'Missing information checklist',
        'Pre-consent vs post-consent document disclosure boundaries',
      ],
      canonicalFieldPaths: [
        'venture_story.risks_and_dependencies',
        'venture_story.governance_risk_exit.risk_register',
        'venture_story.governance_risk_exit.legal_disputes',
        'missing_information',
        'custom_answers.founder_evidence.claims',
      ],
      applicableIndustry,
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Risk & compliance register', 'Entity incorporation & tax filings'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
  ];
}

export const FILM_V2_9Q_TEMPLATE: MeetingTemplate = {
  id: 'TPL-V2-FILM',
  version: 2,
  name: 'Film Production — Version 2 Comprehensive Discovery',
  applicableIndustry: 'Film Production',
  meetingStage: 'Comprehensive Meeting (V2)',
  suggestedDuration: '40–50 mins',
  description:
    'Single comprehensive V2 mentor interview template for film production ventures (5 common core questions + 4 film-specific commercial, budget, rights, and escrow questions).',
  guardrails: [
    'Separate confirmed/pre-sold minimum guarantees from projected theatrical box-office estimates.',
    'Capture chain-of-title, Censor/CBFC status, and OTT/satellite rights status cleanly.',
    'Keep raw scripts, personal talent contracts, and escrow bank coordinates internal until post-consent.',
  ],
  researchReferences: [
    ...COMMON_REFS,
    {
      title: 'Rights Clearance Guide for Independent Filmmakers',
      organization: 'WIPO',
      url: 'https://www.wipo.int/web-publications/rights-clearance-a-guide-for-independent-filmmakers/en/2-rights-clearance-from-idea-to-distribution.html',
      applicabilityNote: 'Chain-of-title, talent lock-in, non-theatrical rights segmentation, and recoupment structure.',
    },
  ],
  supportingDocuments: [
    'Line-item production budget & shoot completion report',
    'Lead cast & director commitment agreements',
    'OTT / Satellite / Music rights term sheets or MGs',
    'Project-specific SPV escrow mandate & completion schedule',
  ],
  questions: [
    ...buildCommonFiveQuestions('TPL-V2-FILM', 'Film Production'),
    {
      templateId: 'TPL-V2-FILM',
      templateVersion: 2,
      questionId: 'Q6-FILM',
      questionNumber: 6,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'Project Slate, Talent Lock-In & Chain of Title',
      questionText: 'What is the creative slate status, director and lead cast lock-in, and underlying script / IP chain-of-title ownership?',
      expectedDataPoints: ['Director & lead cast lock-in', 'Language & theatrical scale', 'IP / chain-of-title status'],
      canonicalFieldPaths: [
        'custom_answers.director_cast_status',
        'diligence_brief.film_production_details.creative_leadership',
        'diligence_brief.film_production_details.chain_of_title',
      ],
      applicableIndustry: 'Film Production',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Writer / IP assignment deed', 'Principal cast/director agreements'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
    {
      templateId: 'TPL-V2-FILM',
      templateVersion: 2,
      questionId: 'Q7-FILM',
      questionNumber: 7,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'Production Budget Breakdown & Shoot Progress',
      questionText: 'What is the total production budget breakdown, shoot % completed to date, and post-production / P&A contingency buffer?',
      expectedDataPoints: ['Total budget INR', 'Shoot completion %', 'Line-item allocation & contingency'],
      canonicalFieldPaths: [
        'operating_track_record.shoot_progress_pct',
        'diligence_brief.film_production_details.budget_summary',
        'arrangement_details.capital_and_valuation.capital_allocation_items',
      ],
      applicableIndustry: 'Film Production',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['CA-certified spend-to-date sheet', 'Line producer budget schedule'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
    {
      templateId: 'TPL-V2-FILM',
      templateVersion: 2,
      questionId: 'Q8-FILM',
      questionNumber: 8,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'Rights Monetization, Pre-Sales & Recoupment Waterfall',
      questionText: 'Which OTT, satellite, music, and theatrical rights are pre-sold vs unsold, what is contracted recovery value, and in what order do investors recoup?',
      expectedDataPoints: ['Pre-sold rights INR', 'Unsold inventory (Hindi/OTT/Theatrical)', 'First-charge recoupment waterfall'],
      canonicalFieldPaths: [
        'operating_track_record.rights_pre_sold',
        'operating_track_record.contracted_recovery_inr',
        'diligence_brief.film_production_details.rights_monetization',
        'arrangement_details.returns.repayment_waterfall',
      ],
      applicableIndustry: 'Film Production',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Signed music/satellite/OTT letters of intent', 'Recoupment priority schedule'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
    {
      templateId: 'TPL-V2-FILM',
      templateVersion: 2,
      questionId: 'Q9-FILM',
      questionNumber: 9,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'Producer Track Record, Escrow & Release Safeguards',
      questionText: 'What is the banner/producer track record on past releases, escrow control for tranches, and target distribution release window?',
      expectedDataPoints: ['Past release commercial outcomes', 'Escrow / milestone drawdown controls', 'Target release window & completion bond status'],
      canonicalFieldPaths: [
        'operating_track_record.previous_releases',
        'venture_story.governance_risk_exit.escrow_and_safeguards',
        'growth_plan.milestones',
      ],
      applicableIndustry: 'Film Production',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Past release box-office / settlement ledger', 'Escrow draft / completion bond quote'],
      defaultVisibility: 'INVESTOR_POST_CONSENT',
      enabled: true,
    },
  ],
  conditionalQuestions: CONDITIONAL_ARRANGEMENT_QUESTIONS,
};

export const REAL_ESTATE_V2_9Q_TEMPLATE: MeetingTemplate = {
  id: 'TPL-V2-RE',
  version: 2,
  name: 'Real Estate — Version 2 Comprehensive Discovery',
  applicableIndustry: 'Real Estate',
  meetingStage: 'Comprehensive Meeting (V2)',
  suggestedDuration: '40–50 mins',
  description:
    'Single comprehensive V2 mentor interview template for real estate & plotted development ventures (5 common questions + 4 land title, statutory approvals, sales escrow, and GDV economics questions).',
  guardrails: [
    'Never display unverified clear-title claims without 30-year EC & legal opinion check.',
    'Separate sanctioned RERA/DTCP approvals from pending applications clearly.',
  ],
  researchReferences: [
    ...COMMON_REFS,
    {
      title: 'Real Estate (Regulation and Development) Act, 2016 (RERA)',
      organization: 'India Code / MoHUA',
      url: 'https://www.indiacode.nic.in/bitstream/123456789/19164/1/real_estate_act_2016.pdf',
      applicabilityNote: 'RERA registration, clear marketable title, sanctioned layout/plan status, and 70% escrow compliance.',
    },
  ],
  supportingDocuments: [
    '30-year Encumbrance Certificate & Registered Sale Deed',
    'RERA registration certificate & DTCP/HMDA layout sanction',
    'Independent legal title search report & surveyor valuation',
    'Cost-to-complete schedule & booking / escrow cash-flow ledger',
  ],
  questions: [
    ...buildCommonFiveQuestions('TPL-V2-RE', 'Real Estate'),
    {
      templateId: 'TPL-V2-RE',
      templateVersion: 2,
      questionId: 'Q6-RE',
      questionNumber: 6,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'Land Location, Developable Area & Title Clarity',
      questionText: 'Where is the land parcel located, what is the total developable/saleable area, and is land title 100% clear and free from encumbrances?',
      expectedDataPoints: ['Site location & acreage/sq.ft', 'Title / EC status', 'Prior mortgages or Joint Development terms'],
      canonicalFieldPaths: [
        'location',
        'operating_track_record.land_area',
        'operating_track_record.title_status',
        'arrangement_details.collateral_and_security',
      ],
      applicableIndustry: 'Real Estate',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Registered sale deed / JDA', 'Non-encumbrance certificate (30 yrs)'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
    {
      templateId: 'TPL-V2-RE',
      templateVersion: 2,
      questionId: 'Q7-RE',
      questionNumber: 7,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'RERA, DTCP & Statutory Approvals Status',
      questionText: 'Which statutory sanctions (RERA ID, DTCP/HMDA layout plan, NALA/conversion, environmental clearances) are already approved vs under process?',
      expectedDataPoints: ['RERA registration ID & validity', 'DTCP / municipal layout sanction', 'Pending statutory clearances'],
      canonicalFieldPaths: [
        'operating_track_record.rera_status',
        'operating_track_record.dtcp_status',
        'venture_story.governance_risk_exit.pending_regulatory_approvals',
      ],
      applicableIndustry: 'Real Estate',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['RERA certificate', 'DTCP/HMDA approved layout proceeding'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
    {
      templateId: 'TPL-V2-RE',
      templateVersion: 2,
      questionId: 'Q8-RE',
      questionNumber: 8,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'Development Milestones, Sales Velocity & Escrow Flow',
      questionText: 'What infrastructure/construction stage is complete, how many plots/units are booked at what realization, and how are escrow collections distributed?',
      expectedDataPoints: ['Site work completion %', 'Plots/units sold vs unsold', 'RERA escrow collection & payout waterfall'],
      canonicalFieldPaths: [
        'operating_track_record.construction_progress',
        'operating_track_record.sales_velocity',
        'arrangement_details.returns.repayment_waterfall',
      ],
      applicableIndustry: 'Real Estate',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Engineer site progress report', 'Sales booking & escrow statement'],
      defaultVisibility: 'INVESTOR_POST_CONSENT',
      enabled: true,
    },
    {
      templateId: 'TPL-V2-RE',
      templateVersion: 2,
      questionId: 'Q9-RE',
      questionNumber: 9,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'Projected GDV, Cost-to-Complete & Exit Horizon',
      questionText: 'What is the total Gross Development Value (GDV), remaining infrastructure cost-to-complete, and investor principal/return exit timeline?',
      expectedDataPoints: ['Projected GDV (INR)', 'Remaining cost-to-complete (INR)', 'Expected project tenure & exit schedule'],
      canonicalFieldPaths: [
        'growth_plan.projected_gdv_inr',
        'operating_track_record.cost_to_complete_inr',
        'arrangement_details.tenure_months',
      ],
      applicableIndustry: 'Real Estate',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['CA project feasibility & GDV sheet', 'Contractor cost estimate'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
  ],
  conditionalQuestions: CONDITIONAL_ARRANGEMENT_QUESTIONS,
};

export const DEFAULT_MEETING_TEMPLATES: MeetingTemplate[] = [
  // 1. FILM PRODUCTION & ENTERTAINMENT — 40-Question Sector Questionnaire (PDF)
  buildFilmProductionPdfTemplate(CONDITIONAL_ARRANGEMENT_QUESTIONS),

  // 2. MANUFACTURING — V2 (5 Common + 4 Manufacturing-Specific = 9 Primary Questions)
  {
    id: 'TPL-V2-MFG',
    version: 2,
    name: 'Manufacturing — Version 2 Comprehensive Discovery',
    applicableIndustry: 'Manufacturing',
    meetingStage: 'Comprehensive Meeting (V2)',
    suggestedDuration: '40–50 mins',
    description:
      'Single comprehensive V2 mentor interview template for industrial & consumer manufacturing ventures (5 common questions + 4 plant capacity, order book, unit economics, and compliance questions).',
    guardrails: [
      'Separate active confirmed purchase orders/distributor contracts from pipeline inquiries.',
      'Verify machinery ownership vs hypothecation before presenting debt collateral.',
    ],
    researchReferences: [
      ...COMMON_REFS,
      {
        title: 'Manufacturing Project Profile Framework',
        organization: 'Ministry of MSME (Government of India)',
        url: 'https://my.msme.gov.in/MyMsmeMob/MsmeProjectProfile/Notebook.htm',
        applicabilityNote: 'Installed capacity, utilization %, fixed/working capital split, and statutory plant clearances.',
      },
    ],
    supportingDocuments: [
      'Machinery asset register & valuation report / invoices',
      'Confirmed purchase orders & top-customer ledger',
      '12-month GST GSTR-3B & bank statements',
      'Factory license / Pollution Control Board NOC / ISO certificates',
    ],
    questions: [
      ...buildCommonFiveQuestions('TPL-V2-MFG', 'Manufacturing'),
      {
        templateId: 'TPL-V2-MFG',
        templateVersion: 2,
        questionId: 'Q6-MFG',
        questionNumber: 6,
        questionScope: 'INDUSTRY_SPECIFIC',
        questionTitle: 'Plant Capacity, Utilization & Asset Ownership',
        questionText: 'What is your installed production capacity, current utilization %, machinery/plant ownership vs encumbrances, and quality certifications?',
        expectedDataPoints: ['Installed vs utilized capacity %', 'Plant & machinery collateral value', 'ISO / quality certifications'],
        canonicalFieldPaths: [
          'operating_track_record.plant_utilization',
          'operating_track_record.installed_capacity',
          'arrangement_details.collateral_and_security',
          'custom_answers.certifications',
        ],
        applicableIndustry: 'Manufacturing',
        applicableArrangement: 'ALL',
        suggestedEvidence: ['Factory capacity sheet', 'Asset invoices / independent machinery valuation'],
        defaultVisibility: 'INVESTOR_PRE_CONSENT',
        enabled: true,
      },
      {
        templateId: 'TPL-V2-MFG',
        templateVersion: 2,
        questionId: 'Q7-MFG',
        questionNumber: 7,
        questionScope: 'INDUSTRY_SPECIFIC',
        questionTitle: 'Order Book, Distribution Reach & Supply Chain',
        questionText: 'What is your confirmed order book or retail/distributor footprint, top-customer concentration, and raw-material procurement dependency?',
        expectedDataPoints: ['Confirmed order book / distributor count', 'Top customer concentration %', 'Raw material sourcing resilience'],
        canonicalFieldPaths: [
          'operating_track_record.order_book',
          'operating_track_record.distributor_count',
          'growth_plan.market_model.key_accounts',
        ],
        applicableIndustry: 'Manufacturing',
        applicableArrangement: 'ALL',
        suggestedEvidence: ['Active PO schedule / OEM supply contracts', 'Distributor & retailer roster'],
        defaultVisibility: 'INVESTOR_PRE_CONSENT',
        enabled: true,
      },
      {
        templateId: 'TPL-V2-MFG',
        templateVersion: 2,
        questionId: 'Q8-MFG',
        questionNumber: 8,
        questionScope: 'INDUSTRY_SPECIFIC',
        questionTitle: 'Unit Economics, Margins & Working Capital Cycle',
        questionText: 'What are per-unit production costs, gross & EBITDA margins, inventory turnover, and customer receivable days?',
        expectedDataPoints: ['Gross / EBITDA margin %', 'Working capital cycle days', 'Capex vs working capital deployment split'],
        canonicalFieldPaths: [
          'operating_track_record.ebitda_margin',
          'operating_track_record.working_capital_cycle_days',
          'operating_track_record.annual_financials',
        ],
        applicableIndustry: 'Manufacturing',
        applicableArrangement: 'ALL',
        suggestedEvidence: ['BOM / unit costing sheet', 'Debtors & inventory ageing summary'],
        defaultVisibility: 'INVESTOR_POST_CONSENT',
        enabled: true,
      },
      {
        templateId: 'TPL-V2-MFG',
        templateVersion: 2,
        questionId: 'Q9-MFG',
        questionNumber: 9,
        questionScope: 'INDUSTRY_SPECIFIC',
        questionTitle: 'Regulatory Clearances & Commercial Contracts',
        questionText: 'What factory, environmental, safety, or key commercial agreements (such as talent endorsement or OEM SLAs) remain pending or govern scale-up?',
        expectedDataPoints: ['Factory/PCB clearances', 'Key commercial / endorsement contracts', 'Open compliance dependencies'],
        canonicalFieldPaths: [
          'venture_story.governance_risk_exit.pending_regulatory_approvals',
          'custom_answers.endorsement_or_supply_contracts',
          'missing_information',
        ],
        applicableIndustry: 'Manufacturing',
        applicableArrangement: 'ALL',
        suggestedEvidence: ['Countersigned SLA / endorsement MoU', 'Factory / PCB compliance certificates'],
        defaultVisibility: 'INVESTOR_POST_CONSENT',
        enabled: true,
      },
    ],
    conditionalQuestions: CONDITIONAL_ARRANGEMENT_QUESTIONS,
  },

  // 3. TECHNOLOGY STARTUPS — V2 (5 Common + 4 Tech-Specific = 9 Primary Questions)
  {
    id: 'TPL-V2-TECH',
    version: 2,
    name: 'Technology Startups — Version 2 Comprehensive Discovery',
    applicableIndustry: 'Technology Startups',
    meetingStage: 'Comprehensive Meeting (V2)',
    suggestedDuration: '35–45 mins',
    description:
      'Single comprehensive V2 mentor interview template for software, SaaS, AI, FinTech, and tech-enabled logistics startups (5 common questions + 4 product/IP, recurring metrics, burn/runway, and compliance questions).',
    guardrails: [
      'Separate live paying/transacting customers from waitlist/pilot LOIs.',
      'Ensure MRR, GMV, and burn figures state exact period (monthly vs annualized) and currency.',
    ],
    researchReferences: [
      ...COMMON_REFS,
      {
        title: 'Key Startup Metrics & Unit Economics',
        organization: 'Y Combinator',
        url: 'https://www.ycombinator.com/library/KR-key-startup-metrics',
        applicabilityNote: 'Verified recurring revenue/GMV, net retention, burn rate, cash runway, and CAC/LTV unit economics.',
      },
    ],
    supportingDocuments: [
      'MIS / dashboard export (MRR/ARR/GMV, cohorts, retention)',
      'Cloud architecture & IP / trademark / DPDP compliance note',
      '12-month bank statement & burn-rate projection workbook',
      'Enterprise customer contracts or pilot LOIs',
    ],
    questions: [
      ...buildCommonFiveQuestions('TPL-V2-TECH', 'Technology Startups'),
      {
        templateId: 'TPL-V2-TECH',
        templateVersion: 2,
        questionId: 'Q6-TECH',
        questionNumber: 6,
        questionScope: 'INDUSTRY_SPECIFIC',
        questionTitle: 'Product Readiness, Tech Architecture & IP Moat',
        questionText: 'What product is live in production today, what proprietary technology or IP moat exists, and how scalable is your technical stack?',
        expectedDataPoints: ['Live production status', 'Proprietary IP / patents / data moat', 'Upcoming product roadmap'],
        canonicalFieldPaths: [
          'stage',
          'venture_story.execution_capability',
          'growth_plan.product_roadmap',
          'custom_answers.ip_status',
        ],
        applicableIndustry: 'Technology Startups',
        applicableArrangement: 'ALL',
        suggestedEvidence: ['Live product architecture deck', 'Trademark / IP assignment filings'],
        defaultVisibility: 'INVESTOR_PRE_CONSENT',
        enabled: true,
      },
      {
        templateId: 'TPL-V2-TECH',
        templateVersion: 2,
        questionId: 'Q7-TECH',
        questionNumber: 7,
        questionScope: 'INDUSTRY_SPECIFIC',
        questionTitle: 'Verified Customer Traction, GMV/ARR & Unit Economics',
        questionText: 'What are your verified active customers/towns, monthly GMV or MRR/ARR, retention/churn rate, and unit economics (CAC, LTV, take-rate)?',
        expectedDataPoints: ['Verified MRR/ARR or monthly GMV', 'Active paying customers / nodes', 'Retention, CAC & LTV / take-rate'],
        canonicalFieldPaths: [
          'operating_track_record.monthly_gmv',
          'operating_track_record.active_customers',
          'operating_track_record.unit_economics',
          'growth_plan.market_model.target_customer_profile',
        ],
        applicableIndustry: 'Technology Startups',
        applicableArrangement: 'ALL',
        suggestedEvidence: ['Stripe/Razorpay/GST MIS reconciliation', 'Cohort retention report'],
        defaultVisibility: 'INVESTOR_PRE_CONSENT',
        enabled: true,
      },
      {
        templateId: 'TPL-V2-TECH',
        templateVersion: 2,
        questionId: 'Q8-TECH',
        questionNumber: 8,
        questionScope: 'INDUSTRY_SPECIFIC',
        questionTitle: 'Monthly Burn Rate, Cash Runway & Break-Even Horizon',
        questionText: 'What is your current monthly net burn rate, existing cash runway in months, and break-even timeline following this fundraise?',
        expectedDataPoints: ['Monthly burn rate (INR)', 'Runway (months)', 'Break-even milestone timeline'],
        canonicalFieldPaths: [
          'operating_track_record.monthly_burn_inr',
          'operating_track_record.runway_months',
          'growth_plan.breakeven_timeline',
        ],
        applicableIndustry: 'Technology Startups',
        applicableArrangement: 'ALL',
        suggestedEvidence: ['Monthly cash-flow & runway model', 'Bank balance verification'],
        defaultVisibility: 'INVESTOR_POST_CONSENT',
        enabled: true,
      },
      {
        templateId: 'TPL-V2-TECH',
        templateVersion: 2,
        questionId: 'Q9-TECH',
        questionNumber: 9,
        questionScope: 'INDUSTRY_SPECIFIC',
        questionTitle: 'Regulatory Compliance, Data Security & GTM Risks',
        questionText: 'What sector licenses, data privacy (DPDP Act / security) obligations, or enterprise/geographic expansion risks apply?',
        expectedDataPoints: ['Sector & DPDP compliance status', 'GTM / network scaling bottlenecks', 'Security & data-privacy controls'],
        canonicalFieldPaths: [
          'venture_story.governance_risk_exit.pending_regulatory_approvals',
          'venture_story.governance_risk_exit.risk_register',
          'growth_plan.expansion_strategy',
        ],
        applicableIndustry: 'Technology Startups',
        applicableArrangement: 'ALL',
        suggestedEvidence: ['Privacy / security compliance note', 'Key GTM partnership / merchant agreements'],
        defaultVisibility: 'INVESTOR_POST_CONSENT',
        enabled: true,
      },
    ],
    conditionalQuestions: CONDITIONAL_ARRANGEMENT_QUESTIONS,
  },

  // 5. CONSTRUCTION & BUILDING DEVELOPMENT — 40-Question PDF Assessment
  buildConstructionTemplate(CONDITIONAL_ARRANGEMENT_QUESTIONS),
];

// General Enterprise V2 compatibility template (used seamlessly for Healthcare, Hospitality, and non-4-industry ventures)
export const GENERAL_ENTERPRISE_V2_TEMPLATE: MeetingTemplate = {
  id: 'TPL-V2-GEN',
  version: 2,
  name: 'General Enterprise — Version 2 Compatible Discovery',
  applicableIndustry: 'General Enterprise',
  meetingStage: 'Comprehensive Meeting (V2)',
  suggestedDuration: '40 mins',
  description:
    'Version 2 compatible 9-question template (5 common core questions + 4 operational capacity, unit economics, expansion, and statutory license questions) for Healthcare, Hospitality, and General Enterprise ventures.',
  guardrails: [
    'Do not force Film, Manufacturing, Real Estate, or SaaS jargon onto service, hospital, or F&B enterprises.',
    'Verify sector licenses (NABH/clinical for healthcare, FSSAI/liquor/fire for hospitality) independently.',
  ],
  researchReferences: COMMON_REFS,
  supportingDocuments: [
    '12-month audited financials / GST returns / POS MIS',
    'Sector operating licenses & statutory renewals',
    'Premises lease deeds & equipment asset schedule',
  ],
  questions: [
    ...buildCommonFiveQuestions('TPL-V2-GEN', 'General Enterprise'),
    {
      templateId: 'TPL-V2-GEN',
      templateVersion: 2,
      questionId: 'Q6-GEN',
      questionNumber: 6,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'Operating Capacity, Infrastructure & Asset Footprint',
      questionText: 'What physical facilities, service capacity/utilization, and clinical/hospitality/enterprise equipment back your current operations?',
      expectedDataPoints: ['Facility / unit count & utilization %', 'Specialized equipment & asset backing', 'Premises lease tenure'],
      canonicalFieldPaths: [
        'operating_track_record.capacity_or_footprint',
        'arrangement_details.collateral_and_security',
        'custom_answers.facility_details',
      ],
      applicableIndustry: 'General Enterprise',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Facility lease deeds', 'Equipment / infrastructure schedule'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
    {
      templateId: 'TPL-V2-GEN',
      templateVersion: 2,
      questionId: 'Q7-GEN',
      questionNumber: 7,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'Customer Throughput, Revenue Mix & Unit Economics',
      questionText: 'What are your verified customer volumes, average ticket/billing, recurring vs new revenue mix, and unit profitability?',
      expectedDataPoints: ['Revenue breakdown by service/outlet', 'Operating margin %', 'Customer throughput & repeat rate'],
      canonicalFieldPaths: [
        'operating_track_record.annual_financials',
        'growth_plan.market_model.revenue_breakdown',
        'operating_track_record.ebitda_margin',
      ],
      applicableIndustry: 'General Enterprise',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Outlet/department P&L', 'POS / billing MIS summary'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
    {
      templateId: 'TPL-V2-GEN',
      templateVersion: 2,
      questionId: 'Q8-GEN',
      questionNumber: 8,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'Expansion Deployment, Milestones & Payback Period',
      questionText: 'How will new capital expand service lines, equipment, or outlets, and what payback period & operational milestones do you project?',
      expectedDataPoints: ['Expansion scope (new wing/outlet/line)', 'Projected revenue/payback timeline', 'Execution milestones'],
      canonicalFieldPaths: [
        'venture_story.use_of_capital',
        'growth_plan.three_year_vision',
        'arrangement_details.tenure_months',
      ],
      applicableIndustry: 'General Enterprise',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Expansion capex quote', 'Unit rollout financial projection'],
      defaultVisibility: 'INVESTOR_PRE_CONSENT',
      enabled: true,
    },
    {
      templateId: 'TPL-V2-GEN',
      templateVersion: 2,
      questionId: 'Q9-GEN',
      questionNumber: 9,
      questionScope: 'INDUSTRY_SPECIFIC',
      questionTitle: 'Sector Licensing, Accreditation & Operational Safeguards',
      questionText: 'What mandatory sector accreditations, quality/safety licenses, or key-person continuity safeguards govern this enterprise?',
      expectedDataPoints: ['NABH / FSSAI / municipal license status', 'Pending regulatory approvals', 'Key-person / quality SOPs'],
      canonicalFieldPaths: [
        'venture_story.governance_risk_exit.pending_regulatory_approvals',
        'venture_story.governance_risk_exit.risk_register',
        'missing_information',
      ],
      applicableIndustry: 'General Enterprise',
      applicableArrangement: 'ALL',
      suggestedEvidence: ['Valid accreditation / statutory license copies', 'Insurance & key-person continuity note'],
      defaultVisibility: 'INVESTOR_POST_CONSENT',
      enabled: true,
    },
  ],
  conditionalQuestions: CONDITIONAL_ARRANGEMENT_QUESTIONS,
};

export function selectV2TemplateForVenture(venture: VentureDetail | null | undefined): MeetingTemplate {
  if (!venture) return FILM_V2_9Q_TEMPLATE;
  const cat = detectVentureCategory(venture);
  if (cat === 'Film Production') return FILM_V2_9Q_TEMPLATE;
  if (cat === 'Manufacturing') {
    return DEFAULT_MEETING_TEMPLATES.find((t) => t.id === 'TPL-V2-MFG') || DEFAULT_MEETING_TEMPLATES[1];
  }
  if (cat === 'Real Estate') return REAL_ESTATE_V2_9Q_TEMPLATE;
  if (cat === 'Technology Startups') {
    return DEFAULT_MEETING_TEMPLATES.find((t) => t.id === 'TPL-V2-TECH') || DEFAULT_MEETING_TEMPLATES[2];
  }
  return GENERAL_ENTERPRISE_V2_TEMPLATE;
}

export function selectRecommendedSecondMeetingTemplateId(venture: VentureDetail): string {
  return selectV2TemplateForVenture(venture).id;
}

export function getApplicableArrangementGroup(venture: VentureDetail): ConditionalArrangementGroup[] {
  const code = (venture.proposed_arrangement || '').toUpperCase();
  if (code === 'SECURED_COLLATERAL_DEBT') return ['DEBT', 'SECURED_DEBT'];
  if (code === 'LOAN' || code === 'DEBT') return ['DEBT'];
  if (code === 'EARLY_STAGE_EQUITY' || code === 'EQUITY') return ['EQUITY'];
  if (
    code === 'GROWTH_EQUITY_WITH_REV_SHARE' ||
    code === 'REVENUE_SHARE' ||
    code === 'FRACTIONAL_EQUITY_UNITS'
  ) {
    return ['PROFIT_REV_SHARE'];
  }
  if (
    code === 'PARTIAL_EQUITY_BUYOUT' ||
    code === 'PARTIAL_BUYOUT' ||
    code === 'PROJECT_DEVELOPMENT_FINANCING'
  ) {
    return ['BUYOUT_PROJECT'];
  }
  return [];
}

function resolveDotPath(obj: unknown, dotPath: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  return dotPath.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object' && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
}

export function assessTemplateQuestionCoverage(
  question: TemplateQuestion,
  venture: VentureDetail | null,
  drafts: ExtractedFieldDraft[] = [],
): QuestionCoverageStatus {
  if (!venture) return 'Not Answered';

  const matchingDraft = drafts.find(
    (d) =>
      d.questionId === question.questionId ||
      question.canonicalFieldPaths.some(
        (p) => d.canonicalPath === p || d.canonicalPath.startsWith(`${p}.`) || p.startsWith(`${d.canonicalPath}.`),
      ),
  );
  if (matchingDraft?.conflictDetected) return 'Needs Clarification';

  let populatedCount = 0;
  for (const path of question.canonicalFieldPaths) {
    const val = resolveDotPath(venture, path);
    if (val !== undefined && val !== null && val !== '' && !(Array.isArray(val) && val.length === 0)) {
      populatedCount += 1;
    }
  }

  const missingList = (venture.missing_information || []).join(' ').toLowerCase();
  const hasMissingFlag = question.expectedDataPoints.some((dp) =>
    dp
      .toLowerCase()
      .split(/\s+/)
      .some((w) => w.length > 4 && missingList.includes(w)),
  );

  if (hasMissingFlag && populatedCount > 0) return 'Needs Clarification';
  if (populatedCount >= Math.max(1, Math.floor(question.canonicalFieldPaths.length / 2)) && !hasMissingFlag) {
    return 'Answered';
  }
  if (populatedCount > 0 || matchingDraft) return 'Partially Answered';
  return 'Not Answered';
}

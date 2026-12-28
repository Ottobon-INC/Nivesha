import type { MeetingTemplate, TemplateQuestion, TemplateVisibility } from '../types/templates';
import { getFieldVisibilityPolicy } from '../utils/fieldVisibilityPolicy';
import type { FieldVisibilityLevel } from '../utils/fieldVisibilityPolicy';

/**
 * Ottobon Ventures — Manufacturing & Industrial Sector, Digital Founder Information Questionnaire.
 * Source: "Manufacturing%20Template%20OttobonVentures.pdf" (project root, pages 2–4).
 *
 * `questionText` and `sectionLabel` are VERBATIM from the source (numbering 01–40, original order).
 * Do not edit wording. `expectedDataPoints`, `canonicalFieldPaths` and `suggestedEvidence` are Ottobon mapping
 * metadata (not questionnaire text). `defaultVisibility` is derived from FIELD_VISIBILITY_POLICY (default-deny).
 * Not registered in DEFAULT_MEETING_TEMPLATES: staged only, not active.
 */

export const MANUFACTURING_40Q_TEMPLATE_ID = 'TPL-V2-MFG-40';
export const MANUFACTURING_40Q_TEMPLATE_VERSION = 1;

const S1 = 'SECTION 01 – FOUNDER & COMPANY BACKGROUND';
const S2 = 'SECTION 02 – PRODUCTS, CUSTOMERS & MARKET POSITION';
const S3 = 'SECTION 03 – MANUFACTURING OPERATIONS & CAPACITY';
const S4 = 'SECTION 04 – FINANCIAL OVERVIEW & BUSINESS PERFORMANCE';
const S5 = 'SECTION 05 – INVESTMENT REQUIREMENTS & TERMS';
const S6 = 'SECTION 06 – OWNERSHIP, ASSETS & LEGAL COMPLIANCE';
const S7 = 'SECTION 07 – SUPPLY CHAIN, PEOPLE & BUSINESS CONTINUITY';
const S8 = 'SECTION 08 – GROWTH PLAN, SALES PIPELINE & COMMERCIAL OUTLOOK';
const S9 = 'SECTION 09 – DOCUMENTATION & VERIFICATION';

// Supporting-document categories, verbatim from the source's "Supporting Documents & Information" table.
const EV_COMPANY = 'Company & founder: Company registration, ownership and director details, founder profile and manufacturing track record.';
const EV_FINANCIAL = 'Financial: Financial statements, management accounts, product-wise revenue and margin reports, cash-flow forecasts, loan details, receivables/payables and inventory schedules.';
const EV_ASSETS = 'Manufacturing & assets: Factory details, machinery and equipment list, installed capacity, production reports, maintenance records, asset ownership or lease documents and facility photographs.';
const EV_QUALITY = 'Products & quality: Product catalogue, specifications, test reports, quality certifications, licences, customer approvals and product compliance records.';
const EV_SUPPLY = 'Customers & supply chain: Major customer contracts, purchase orders, sales pipeline, distributor agreements, supplier contracts and critical raw-material sourcing information.';
const EV_LEGAL = 'Legal & investment: Factory and environmental approvals, safety records, insurance summaries, litigation disclosures, funding proposal, valuation support and proposed investment terms.';

type Spec = [num: number, section: string, text: string, dataPoints: string[], paths: string[], evidence: string[]];

// canonicalFieldPaths only reference fields registered in server/contracts/fieldSchema.ts. Where no schema field
// exists yet the list is empty: answers are retained as unmapped facts for Admin review, never forced into a field.
const SPECS: Spec[] = [
  [1, S1, 'Could you briefly introduce yourself and describe your experience in the manufacturing industry, including the businesses or manufacturing operations you have previously managed?',
    ['Founder name and current role', 'Years of manufacturing industry experience (number)', 'Businesses or manufacturing operations previously managed (name, role, period, outcome)'],
    ['founder_name', 'founder_title', 'continuity_plan.founder_governance.industry_experience_years', 'continuity_plan.founder_governance.execution_history'], [EV_COMPANY]],
  [2, S1, 'Could you tell us about your company, when and why it was established, its legal structure and its primary manufacturing activities?',
    ['Company overview', 'Year of establishment', 'Reason for establishment', 'Legal entity type (e.g. Pvt Ltd, LLP, partnership, proprietorship)', 'Primary manufacturing activities'],
    ['venture_story.venture_overview', 'business_context', 'custom_answers.entity_metadata'], [EV_COMPANY]],
  [3, S1, 'What products does your company manufacture, and which product categories or industries do you primarily serve?',
    ['Products manufactured', 'Product categories', 'Industries served'],
    ['sector', 'tag_line'], [EV_QUALITY]],
  [4, S2, 'Could you share details of your main products, their applications, key specifications and the stages of production involved?',
    ['Main products', 'Applications per product', 'Key specifications per product', 'Stages of production'],
    [], [EV_QUALITY]],
  [5, S2, 'Who are your primary customers and target markets, and what are your main sales channels (such as direct sales, distributors, dealers, OEM supply or exports)?',
    ['Primary customers', 'Target markets', 'Sales channels and channel mix (direct, distributors, dealers, OEM, exports)', 'Customer concentration (% revenue from top customers)'],
    ['growth_plan.market_model.customer_concentration', 'custom_answers.industry_metrics.manufacturing.oem_vs_d2c_mix'], [EV_SUPPLY]],
  [6, S2, 'What is the current demand for your products, who are your main competitors and what evidence supports your expected market growth?',
    ['Current demand (stated, with basis)', 'Main competitors', 'Evidence for expected market growth (source and date)'],
    ['growth_plan.market_model.estimated_market_demand', 'growth_plan.market_model.major_competitors', 'growth_plan.market_model.research_sources_and_date', 'venture_story.opportunity'], [EV_SUPPLY]],
  [7, S2, 'Could you distinguish between confirmed customer orders or contracts, repeat orders, purchase commitments, enquiries and sales opportunities, including their approximate values?',
    ['Confirmed orders / contracts (₹ value)', 'Repeat orders (₹ value)', 'Purchase commitments (₹ value)', 'Enquiries (₹ value, unconfirmed)', 'Sales opportunities (₹ value, unconfirmed)'],
    ['operating_track_record.confirmed_purchase_orders', 'custom_answers.industry_metrics.manufacturing.order_book_value_inr'], [EV_SUPPLY]],
  [8, S3, 'Could you describe your manufacturing facilities, locations, installed production capacity and current capacity utilisation by major product line?',
    ['Facilities and locations', 'Installed capacity per product line (units per period)', 'Current utilisation % per product line'],
    ['location', 'operating_track_record.factory_capacity'], [EV_ASSETS]],
  [9, S3, 'What are your actual monthly or annual production volumes, and how do they compare with your installed capacity and sales volumes?',
    ['Actual production volume (units, stating monthly or annual period)', 'Installed capacity for the same period', 'Sales volume for the same period'],
    ['traction_metrics'], [EV_ASSETS]],
  [10, S3, 'How do you manage raw-material procurement, inventory levels, production planning, quality control, maintenance and delivery schedules?',
    ['Raw-material procurement process', 'Inventory management', 'Production planning', 'Quality control process', 'Maintenance practice', 'Delivery scheduling'],
    ['venture_story.execution_capability'], [EV_ASSETS, EV_SUPPLY]],
  [11, S3, 'Are there any major production bottlenecks, machinery constraints, supply-chain dependencies or operational issues that could limit growth?',
    ['Production bottlenecks', 'Machinery constraints', 'Supply-chain dependencies', 'Other operational issues'],
    ['venture_story.risks_and_dependencies', 'venture_story.governance_risk_exit.risk_register'], [EV_ASSETS]],
  [12, S3, 'Do you maintain documented quality standards, product testing procedures, certifications or industry-specific approvals? Please identify their status and scope.',
    ['Documented quality standards', 'Product testing procedures', 'Certifications held (name, issuer, status, scope)', 'Industry-specific approvals (status, scope)'],
    [], [EV_QUALITY]],
  [13, S3, 'What are your typical production yield, rejection, rework and material-wastage rates, and how do you monitor and reduce them?',
    ['Production yield %', 'Rejection rate %', 'Rework rate %', 'Material-wastage rate %', 'Monitoring and reduction methods'],
    [], [EV_ASSETS, EV_QUALITY]],
  [14, S4, "Could you share your company's annual revenue and profitability for the last 2–3 financial years, where available, and identify the main sources of revenue?",
    ['Annual revenue per financial year (₹, historical)', 'Net profit per financial year (₹, historical)', 'EBITDA per financial year (₹, historical)', 'Main revenue sources'],
    ['operating_track_record.annual_financials.revenue_inr', 'operating_track_record.annual_financials.net_profit_inr', 'operating_track_record.annual_financials.ebitda_inr', 'growth_plan.market_model.revenue_breakdown'], [EV_FINANCIAL]],
  [15, S4, 'What are the approximate gross margins and operating profit margins for your major product categories?',
    ['Gross margin % per major product category (stated period)', 'Operating profit margin % per major product category (stated period)'],
    ['growth_plan.market_model.revenue_breakdown'], [EV_FINANCIAL]],
  [16, S4, 'How do you manage working capital, including raw-material inventory, work in progress, finished goods, customer credit and supplier payment terms? Could you provide the current inventory, receivables, payables and cash or working-capital position, and identify any obsolete or slow-moving stock?',
    ['Working-capital management approach', 'Customer credit terms (days)', 'Supplier payment terms (days)', 'Current inventory (₹, as-of date)', 'Receivables (₹, as-of date)', 'Payables (₹, as-of date)', 'Cash / working-capital position (₹, as-of date)', 'Obsolete or slow-moving stock'],
    ['operating_track_record.current_position.as_of_date', 'operating_track_record.current_position.accounts_receivable_inr', 'operating_track_record.current_position.accounts_payable_inr', 'operating_track_record.current_position.cash_and_equivalents_inr', 'operating_track_record.current_position.working_capital_requirement_inr'], [EV_FINANCIAL]],
  [17, S4, 'Does your company have any loans, equipment finance, guarantees, unpaid statutory dues or other outstanding liabilities? Please indicate outstanding amounts and repayment status, including any overdue payments to customers, suppliers, employees or lenders, and identify any loss-making product lines or customer contracts.',
    ['Loans and equipment finance outstanding (₹)', 'Guarantees given', 'Unpaid statutory dues (₹)', 'Repayment status', 'Overdue payments (to customers, suppliers, employees, lenders)', 'Loss-making product lines or contracts'],
    ['operating_track_record.current_position.total_debt_inr', 'operating_track_record.current_position.total_liabilities_inr', 'operating_track_record.current_position.contingent_liabilities', 'operating_track_record.current_position.scheduled_debt_repayments', 'operating_track_record.existing_debt_inr'], [EV_FINANCIAL]],
  [18, S5, 'What total investment are you seeking, and what is the minimum amount required to achieve the next major business milestone?',
    ['Total investment sought (₹)', 'Minimum amount required for next milestone (₹)', 'Next major business milestone'],
    ['capital_target', 'arrangement_details.capital_and_valuation.min_viable_funding_inr'], [EV_LEGAL]],
  [19, S5, 'Is the investment intended for business expansion, new machinery, facility development, working capital, technology upgrades, product development or a specific manufacturing project?',
    ['Investment purpose(s)'],
    ['venture_story.use_of_capital'], [EV_LEGAL]],
  [20, S5, 'How will the proposed funds be allocated? Please provide an estimated amount or percentage for each major use of funds.',
    ['Use-of-funds items with ₹ amount or % each (proposed)'],
    ['arrangement_details.capital_and_valuation.capital_allocation_items'], [EV_LEGAL]],
  [21, S5, 'What investment arrangement would you consider – company equity, debt funding, equipment financing, working-capital funding or project-based investment?',
    ['Preferred investment arrangement(s)'],
    ['proposed_arrangement', 'capital_structures'], [EV_LEGAL]],
  [22, S5, 'What return, investment period and repayment or investor participation structure are you proposing? Please explain the assumptions behind your expectations.',
    ['Proposed return (%, proposed terms)', 'Investment period (months)', 'Repayment or participation structure', 'Assumptions behind expectations'],
    ['venture_story.investment_proposal', 'arrangement_details.tenure_months', 'growth_plan.repayment_source'], [EV_LEGAL]],
  [23, S5, 'Have you previously raised funds from investors, banks, financial institutions or strategic partners? If so, what were the amounts, structures and repayment or investment outcomes?',
    ['Prior funding sources', 'Amounts raised (₹, historical)', 'Structures', 'Repayment or investment outcomes'],
    [], [EV_FINANCIAL]],
  [24, S5, 'What valuation are you proposing for the company, how was it determined, and what equity or other participation would be offered, if applicable?',
    ['Proposed valuation (₹, proposed terms)', 'Valuation method / basis', 'Equity % or other participation offered'],
    [], [EV_LEGAL]],
  [25, S5, 'What is the expected impact if sales are lower than forecast, input costs increase, machinery installation is delayed or production capacity is not achieved? How would the company manage these scenarios?',
    ['Impact of lower sales (projection)', 'Impact of input-cost increase (projection)', 'Impact of machinery installation delay', 'Impact of capacity shortfall', 'Mitigation for each scenario'],
    ['growth_plan.growth_drivers.scenarios', 'venture_story.governance_risk_exit.risk_register'], [EV_FINANCIAL]],
  [26, S5, 'What specific measurable improvements in output, unit cost, quality or revenue do you expect from the investment, and how will progress against those targets be tracked?',
    ['Target improvements in output, unit cost, quality or revenue (projection)', 'Tracking method and reporting cadence'],
    ['arrangement_details.capital_and_valuation.deployment_milestones', 'venture_story.governance_risk_exit.investor_reporting_frequency'], [EV_FINANCIAL]],
  [27, S6, "Could you share the company's ownership structure and identify existing shareholders, investors, directors and any parties holding financial or approval rights?",
    ['Shareholders and % holdings', 'Founder ownership %', 'Existing investors', 'Directors', 'Parties holding financial or approval rights'],
    ['continuity_plan.founder_governance.founder_ownership_pct', 'arrangement_details.capital_and_valuation.cap_table'], [EV_COMPANY]],
  [28, S6, 'Does the company own, lease or otherwise occupy its factory premises? Are the land, buildings and major equipment subject to mortgages, liens, leases or other claims?',
    ['Premises tenure (owned, leased, other)', 'Mortgages, liens, leases or claims on land and buildings', 'Mortgages, liens, leases or claims on major equipment'],
    ['operating_track_record.land_ownership'], [EV_ASSETS, EV_LEGAL]],
  [29, S6, 'Are the necessary business registrations, factory licences, environmental permissions, fire and safety approvals, product certifications and other applicable regulatory clearances in place?',
    ['Each registration / licence / approval with authority and status (in place, pending, not applicable)'],
    ['venture_story.governance_risk_exit.pending_regulatory_approvals'], [EV_LEGAL]],
  [30, S6, 'Are there any ongoing legal disputes, labour matters, tax issues, regulatory notices, product liability claims or contractual disputes that could affect the company?',
    ['Legal disputes', 'Labour matters', 'Tax issues', 'Regulatory notices', 'Product liability claims', 'Contractual disputes', 'Amounts involved (₹)'],
    ['venture_story.governance_risk_exit.legal_disputes', 'operating_track_record.current_position.contingent_liabilities'], [EV_LEGAL]],
  [31, S7, 'What are your key raw materials and critical components, who are your major suppliers, and do you depend heavily on any single supplier or source?',
    ['Key raw materials and critical components', 'Major suppliers', 'Single-supplier dependency (share %)'],
    [], [EV_SUPPLY]],
  [32, S7, 'Are there long-term supply agreements or alternative suppliers for critical materials? How do you manage price volatility, shortages and import or logistics disruptions?',
    ['Long-term supply agreements', 'Alternative suppliers', 'Price-volatility management', 'Shortage and import / logistics disruption management'],
    [], [EV_SUPPLY]],
  [33, S7, 'Could you describe the key management and technical personnel responsible for production, quality, procurement, sales and finance? Are any critical roles dependent on one individual?',
    ['Key personnel by function (production, quality, procurement, sales, finance)', 'Critical roles dependent on one individual', 'Succession / backup arrangements'],
    ['continuity_plan.founder_governance.management_team', 'continuity_plan.founder_governance.succession_plan'], [EV_COMPANY]],
  [34, S7, 'What measures do you have in place for workplace safety, equipment maintenance, business continuity, product recalls and insurance coverage?',
    ['Workplace safety measures', 'Equipment maintenance', 'Business continuity measures', 'Product recall procedure', 'Insurance coverage (type, sum insured)'],
    [], [EV_LEGAL]],
  [35, S8, 'What are your major business goals and planned expansion initiatives over the next 2–3 years, including expected capacity, products, facilities or market expansion?',
    ['Business goals (2–3 years, projection)', 'Expected capacity', 'New products', 'New facilities', 'Market expansion'],
    ['growth_plan.three_year_vision'], [EV_FINANCIAL]],
  [36, S8, 'What evidence supports your sales and growth projections, such as customer contracts, purchase orders, repeat demand, distributor commitments or market research?',
    ['Evidence items supporting projections (type, counterparty, value, date)'],
    ['custom_answers.founder_evidence.claims'], [EV_SUPPLY]],
  [37, S8, 'What are your expected sales volumes, pricing, revenue and profitability under conservative, base and optimistic scenarios, and what assumptions support these estimates?',
    ['Sales volume per scenario (conservative, base, optimistic; projection)', 'Pricing per scenario', 'Revenue per scenario (₹)', 'Profitability per scenario', 'Assumptions'],
    ['growth_plan.growth_drivers.scenarios'], [EV_FINANCIAL]],
  [38, S8, 'How will the proposed investment improve production capacity, cost efficiency, product quality, sales or profitability, and when do you expect the benefits to begin?',
    ['Expected improvement by area (projection)', 'Expected start date of benefits'],
    ['arrangement_details.capital_and_valuation.deployment_milestones'], [EV_FINANCIAL]],
  [39, S8, 'What is your current confirmed order book and expected order pipeline for the next 12 months, and how much of the forecast is supported by purchase orders or contracts?',
    ['Confirmed order book (₹, current)', 'Expected 12-month pipeline (₹, projection)', 'Share of forecast backed by purchase orders or contracts (%)'],
    ['operating_track_record.confirmed_purchase_orders', 'custom_answers.industry_metrics.manufacturing.order_book_value_inr'], [EV_SUPPLY]],
  [40, S9, 'Would you be comfortable sharing relevant company, financial, manufacturing, asset, customer, supplier and regulatory documents, and cooperating with independent financial, legal and technical experts as part of our verification process?',
    ['Willingness to share documents (yes / no / conditional)', 'Willingness to cooperate with independent experts'],
    [], [EV_COMPANY, EV_LEGAL]],
];

const POLICY_TO_TEMPLATE: Record<FieldVisibilityLevel, TemplateVisibility> = {
  PRE_CONSENT_INVESTOR: 'INVESTOR_PRE_CONSENT',
  POST_CONSENT_INVESTOR: 'INVESTOR_POST_CONSENT',
  FOUNDER_AND_ADMIN: 'FOUNDER_PRIVATE',
  ADMIN_INTERNAL_ONLY: 'INTERNAL_ADMIN',
};
const RANK: Record<TemplateVisibility, number> = {
  INVESTOR_PRE_CONSENT: 0,
  INVESTOR_POST_CONSENT: 1,
  FOUNDER_PRIVATE: 2,
  INTERNAL_ADMIN: 3,
};

/** Strictest visibility across the mapped fields (default-deny policy); unmapped questions stay INTERNAL_ADMIN. */
function deriveVisibility(paths: string[]): TemplateVisibility {
  if (paths.length === 0) return 'INTERNAL_ADMIN';
  return paths
    .map((p) => POLICY_TO_TEMPLATE[getFieldVisibilityPolicy(p)])
    .reduce((a, b) => (RANK[b] > RANK[a] ? b : a));
}

export const MANUFACTURING_40Q_QUESTIONS: TemplateQuestion[] = SPECS.map(([num, section, text, dataPoints, paths, evidence]) => ({
  templateId: MANUFACTURING_40Q_TEMPLATE_ID,
  templateVersion: MANUFACTURING_40Q_TEMPLATE_VERSION,
  questionId: `Q${String(num).padStart(2, '0')}-MFG40`,
  questionNumber: num,
  questionScope: 'INDUSTRY_SPECIFIC',
  sectionLabel: section,
  questionText: text,
  expectedDataPoints: dataPoints,
  canonicalFieldPaths: paths,
  applicableIndustry: 'Manufacturing',
  applicableArrangement: 'ALL',
  suggestedEvidence: evidence,
  defaultVisibility: deriveVisibility(paths),
  enabled: true,
}));

export const MANUFACTURING_40Q_TEMPLATE: MeetingTemplate = {
  id: MANUFACTURING_40Q_TEMPLATE_ID,
  version: MANUFACTURING_40Q_TEMPLATE_VERSION,
  name: 'Manufacturing & Industrial Sector — Founder Information Questionnaire',
  applicableIndustry: 'Manufacturing',
  meetingStage: 'Full 40-Question Assessment',
  suggestedDuration: '60 mins',
  description:
    'Original Ottobon Ventures 40-question Manufacturing & Industrial questionnaire (9 sections). Wording and order preserved from the source document.',
  guardrails: [
    'Please identify information that is unavailable or not applicable.',
    'Label estimates clearly and provide the basis or assumptions where possible.',
    'Initial responses may be estimates; material figures, assets and commitments may be subject to independent verification.',
  ],
  researchReferences: [
    {
      title: 'Founder Information & Investment Assessment — Manufacturing & Industrial Sector',
      organization: 'Ottobon Ventures',
      url: '',
      applicabilityNote: 'Internal source questionnaire (confidential, not committed to Git).',
    },
  ],
  supportingDocuments: [EV_COMPANY, EV_FINANCIAL, EV_ASSETS, EV_QUALITY, EV_SUPPLY, EV_LEGAL],
  questions: MANUFACTURING_40Q_QUESTIONS,
};

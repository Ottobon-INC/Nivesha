// Industry-specific structured business profiles (field definitions). Used by the Admin Venture workspace to
// present each venture's stored information as Label: Value fields (see ventureProfiles.ts). The founder
// conversation guides shown in the Templates tab live in conversationGuides.ts.
// The underlying questionnaires (question IDs, wording, expected data points, conditional questions, mappings,
// versions) are NOT changed. Every visible field lists the original question data points it is drawn from
// (`questionId:pointIndex`), so each data point remains traceable and future structured extraction can fill
// individual fields after Admin review. One data point may feed several fields (e.g. "Founder name & role"
// -> Founder Name + Designation); one field may draw on several questions (de-duplicated concepts).
import type { MeetingTemplate, TemplateQuestion } from '../types/templates';

export interface ProfileField {
  key: string;
  label: string;
  /** Original sources as `questionId:pointIndex` (index into expectedDataPoints). */
  sources: string[];
}
export interface ProfileSection {
  number: number;
  title: string;
  fields: ProfileField[];
}
export interface ConditionalGroup {
  arrangement: string;
  title: string;
  fields: ProfileField[];
}
export interface InterviewerPrompt {
  title: string;
  prompt: string;
  captureTopics: string;
}
export interface InterviewerGuide {
  title: string;
  introduction: string;
  prompts: InterviewerPrompt[];
  closing: string;
  afterMeeting: string;
}
export interface TemplateProfile {
  templateId: string;
  sections: ProfileSection[];
  conditional: ConditionalGroup[];
  guide?: InterviewerGuide;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
type FieldSpec = [label: string, ...sources: string[]];
const section = (number: number, title: string, specs: FieldSpec[]): ProfileSection => ({
  number,
  title,
  fields: specs.map(([label, ...sources]) => ({ key: `s${number}_${slug(label)}`, label, sources })),
});
const group = (arrangement: string, title: string, specs: FieldSpec[]): ConditionalGroup => ({
  arrangement,
  title,
  fields: specs.map(([label, ...sources]) => ({ key: `c_${slug(arrangement)}_${slug(label)}`, label, sources })),
});

/** Shared conditional arrangement questions (identical across templates). */
const CONDITIONAL: ConditionalGroup[] = [
  group('EQUITY', 'Equity Participation', [
    ['Equity Offered (%)', 'COND-EQ-01:0'],
    ['Valuation (INR)', 'COND-EQ-01:1'],
    ['Valuation Basis', 'COND-EQ-01:1'],
    ['Governance & Information Rights', 'COND-EQ-01:2'],
  ]),
  group('SECURED_DEBT', 'Secured Debt', [
    ['Principal Amount (INR)', 'COND-DEBT-01:0'],
    ['Interest Rate (%)', 'COND-DEBT-01:1'],
    ['Tenure (Months)', 'COND-DEBT-01:2'],
    ['Collateral Offered', 'COND-DEBT-01:3'],
    ['Prior Encumbrances', 'COND-DEBT-01:3'],
  ]),
  group('DEBT', 'Debt Servicing', [
    ['Existing Debt (INR)', 'COND-DEBT-02:0'],
    ['DSCR / Monthly Surplus', 'COND-DEBT-02:1'],
    ['Order Book / Receivable Coverage', 'COND-DEBT-02:2'],
  ]),
  group('PROFIT_REV_SHARE', 'Profit or Revenue Share', [
    ['Share Percentage', 'COND-REV-01:0'],
    ['Allowable Deductions', 'COND-REV-01:1'],
    ['Recovery Waterfall', 'COND-REV-01:2'],
    ['Distribution Cadence', 'COND-REV-01:2'],
  ]),
  group('BUYOUT_PROJECT', 'Buyout or Project Participation', [
    ['Asset / Stake Scope', 'COND-BUY-01:0'],
    ['Independent Cost / Valuation Basis', 'COND-BUY-01:1'],
    ['Tranche Release Milestones', 'COND-BUY-01:2'],
  ]),
];

// ----- Film Production (TPL-V2-FILM-40) -----
const FILM: TemplateProfile = {
  templateId: 'TPL-V2-FILM-40',
  conditional: CONDITIONAL,
  sections: [
    section(1, 'Founder & Production Company', [
      ['Founder Name', 'Q01:0'],
      ['Designation', 'Q01:0'],
      ['Industry Experience', 'Q01:1'],
      ['Previous Productions / Businesses', 'Q01:2'],
      ['Established Year', 'Q02:0'],
      ['Company Purpose', 'Q02:0'],
      ['Legal Structure', 'Q02:1'],
      ['Primary Production Activities', 'Q02:2'],
      ['Content Formats', 'Q03:0'],
      ['Creative Focus', 'Q03:1'],
      ['Shareholders & Co-producers', 'Q24:0'],
      ['Profit Participants', 'Q24:0'],
      ['Preferential Rights & Pledges', 'Q24:1'],
      ['Exit Restrictions', 'Q24:1'],
    ]),
    section(2, 'Film & Production Overview', [
      ['Completed Titles & Formats', 'Q04:0'],
      ['Release Language & Status', 'Q04:1'],
      ['Release Year', 'Q04:1'],
      ['Distribution Platforms Used', 'Q04:2'],
      ['Working Title', 'Q05:0'],
      ['Format', 'Q05:0'],
      ['Language', 'Q05:0'],
      ['Genre', 'Q05:0'],
      ['Target Audience', 'Q05:1', 'Q06:0'],
      ['Domestic Territories', 'Q06:1'],
      ['International Territories', 'Q06:1'],
      ['Estimated Project Budget', 'Q05:1', 'Q07:1'],
      ['Current Production Stage', 'Q05:2'],
      ['Project Classification', 'Q07:0'],
      ['Confirmed Commitments', 'Q07:2'],
      ['Future Plans', 'Q07:2'],
    ]),
    section(3, 'Cast & Technical Team', [
      ['Director', 'Q30:0'],
      ['Lead Cast', 'Q30:0'],
      ['Producers', 'Q30:0'],
      ['Open Creative & Crew Roles', 'Q30:1'],
      ['Signed Talent Agreements', 'Q31:0', 'Q26:0'],
      ['Date Locks & Scheduling Dependencies', 'Q31:1'],
    ]),
    section(4, 'Production Planning & Execution', [
      ['Production Start Date', 'Q32:0'],
      ['Shoot Wrap Date', 'Q32:0'],
      ['Post-production Wrap Date', 'Q32:0'],
      ['Planned Release Date', 'Q32:0'],
      ['Past Delays & Overruns', 'Q32:1'],
      ['Root Causes', 'Q32:1'],
      ['Budget Tracking & Cost Reporting', 'Q10:0'],
      ['Cash Flow & Variance Approval', 'Q10:1'],
      ['Insurance Coverage (Production / E&O)', 'Q34:0'],
      ['Insurance Periods', 'Q34:0'],
      ['Insurance Exclusions or Gaps', 'Q34:1'],
    ]),
    section(5, 'Budget & Financial Structure', [
      ['Actual Annual Revenue (2–3 Years)', 'Q08:0'],
      ['Profitability (2–3 Years)', 'Q08:0'],
      ['Revenue Streams', 'Q08:1'],
      ['Approved All-in Budget', 'Q09:0', 'Q15:0'],
      ['Contingency', 'Q09:0'],
      ['Spent to Date', 'Q09:1', 'Q15:0'],
      ['Committed Unpaid Costs', 'Q09:1', 'Q15:1'],
      ['Remaining Cost', 'Q15:1'],
      ['Funding Received', 'Q09:2', 'Q15:2'],
      ['Funding Still Required', 'Q09:2'],
      ['Budget Estimate Basis', 'Q09:2'],
      ['Current Receivables', 'Q15:2'],
      ['Estimated Final Cost', 'Q15:2'],
      ['Completed Project Revenue Received', 'Q13:0'],
      ['Completed Project Receivables', 'Q13:0'],
      ['Completed Project Total Cost', 'Q13:1'],
      ['Financier Recovery', 'Q13:1'],
      ['Completed Project Net Profit / Loss', 'Q13:1'],
      ['Final Cost vs Approved Budget', 'Q12:0'],
      ['Overrun / Underspend Reasons', 'Q12:1'],
      ['Loans & Guarantees', 'Q11:0'],
      ['Unpaid Obligations', 'Q11:0'],
      ['Repayment / Settlement Status', 'Q11:1'],
      ['Overdue Dues (Cast, Crew, Vendors, Financiers)', 'Q11:2'],
      ['Expected Overrun or Delay Alerts', 'Q14:0'],
      ['Estimated Financial Impact', 'Q14:1'],
      ['Shortfall Plan', 'Q14:1'],
    ]),
    section(6, 'Distribution, Revenue & Funding', [
      ['Distribution Revenue Channels', 'Q35:0'],
      ['Sponsorships & Ancillary Licensing', 'Q35:1'],
      ['Signed Distribution Contracts', 'Q36:0'],
      ['Letters of Intent', 'Q36:0'],
      ['Informal Discussions', 'Q36:0'],
      ['Expected Deal Value', 'Q36:1'],
      ['Deal Rights, Territory & Term', 'Q36:1'],
      ['Conditions Precedent', 'Q36:1'],
      ['Comparable Titles', 'Q33:0'],
      ['Pre-sales & Platform Feedback', 'Q33:0'],
      ['Documented Demand Evidence', 'Q33:1'],
      ['Internal Demand Estimates', 'Q33:1'],
      ['Projected Revenue — Conservative', 'Q37:0'],
      ['Projected Revenue — Base', 'Q37:0'],
      ['Projected Revenue — Optimistic', 'Q37:0'],
      ['Revenue Deductions (Exhibitor, Fees, Taxes, P&A)', 'Q37:1'],
      ['Collection Account & Audit', 'Q38:0'],
      ['Payment Waterfall', 'Q38:1'],
      ['Total Capital Required (INR)', 'Q16:0'],
      ['Minimum Tranche', 'Q16:1'],
      ['Investment Ring-fencing', 'Q17:0'],
      ['Use of Funds by Stage', 'Q18:0'],
      ['Allocation Amount / Share', 'Q18:1'],
      ['Proposed Arrangement', 'Q19:0'],
      ['Target Return / Recoupment', 'Q20:0'],
      ['Investment Period', 'Q20:1'],
      ['Return Assumptions', 'Q20:1'],
      ['Prior Funding Sources', 'Q21:0'],
      ['Prior Funding Amounts', 'Q21:0'],
      ['Prior Deal Outcomes', 'Q21:1'],
      ['Proposed Valuation', 'Q22:0'],
      ['Valuation Method', 'Q22:0'],
      ['Participation Offered (%)', 'Q22:1'],
      ['Downside Recovery Mechanisms', 'Q23:0'],
      ['Guaranteed Floors / Collateral', 'Q23:1'],
      ['Deployment & Milestone Timeline', 'Q39:0'],
      ['First Revenue Window', 'Q39:1'],
      ['Key Dependencies', 'Q39:1'],
    ]),
    section(7, 'Rights, Risks & Supporting Documents', [
      ['Chain of Title (Story, Script, Music)', 'Q25:0'],
      ['Licensed IP Terms', 'Q25:1'],
      ['Third-party NOCs', 'Q26:1'],
      ['Active Legal Disputes', 'Q27:0'],
      ['Contract or Regulatory Proceedings', 'Q27:1'],
      ['Committed Rights', 'Q28:0'],
      ['Rights Territory, Term & Exclusivity', 'Q28:1'],
      ['CBFC Certification', 'Q29:0'],
      ['Shoot Permits', 'Q29:0'],
      ['Outstanding Clearances', 'Q29:1'],
      ['Clearance Timeline', 'Q29:1'],
      ['Document Readiness', 'Q40:0'],
      ['Verification Consent', 'Q40:1'],
    ]),
  ],
};

// ----- Shared common-question fields (Q1–Q5) for the 9-question templates -----
const commonFounder: FieldSpec[] = [
  ['Founder Name', 'Q1-COMMON:0'],
  ['Designation', 'Q1-COMMON:0'],
  ['Industry Experience', 'Q1-COMMON:1'],
  ['Ownership Percentage', 'Q1-COMMON:2'],
];
const commonFinance: FieldSpec[] = [
  ['Promoter Capital Invested (INR)', 'Q3-COMMON:0'],
  ['Actual Historical Revenue', 'Q3-COMMON:1'],
  ['Reporting Period & Unit', 'Q3-COMMON:1'],
  ['Existing Debt & Liabilities', 'Q3-COMMON:2'],
];
const commonFunding: FieldSpec[] = [
  ['Total Capital Requirement (INR)', 'Q4-COMMON:0'],
  ['Minimum Ticket Size', 'Q4-COMMON:1'],
  ['Maximum Ticket Size', 'Q4-COMMON:1'],
  ['Use of Funds', 'Q4-COMMON:2'],
  ['Proposed Arrangement', 'Q4-COMMON:3'],
  ['Proposed Terms (Return / Equity / Tenure)', 'Q4-COMMON:3'],
  ['Financial Projections', 'Q4-COMMON:3'],
];
const commonRisk: FieldSpec[] = [
  ['Key Risks', 'Q5-COMMON:0'],
  ['Risk Mitigations', 'Q5-COMMON:0'],
  ['Pending Approvals', 'Q5-COMMON:1'],
  ['Legal Disputes', 'Q5-COMMON:1'],
  ['Missing Information', 'Q5-COMMON:2'],
  ['Disclosure Boundaries (Pre / Post Consent)', 'Q5-COMMON:3'],
];

// ----- Manufacturing (TPL-V2-MFG, the active 9-question template; Manufacturing-40 stays staged) -----
const MFG: TemplateProfile = {
  templateId: 'TPL-V2-MFG',
  conditional: CONDITIONAL,
  sections: [
    section(1, 'Founder & Company Background', [
      ...commonFounder,
      ['Management Team', 'Q1-COMMON:3'],
      ['Business Description', 'Q2-COMMON:0'],
      ['Business Location', 'Q2-COMMON:1'],
      ['Business Stage', 'Q2-COMMON:1'],
    ]),
    section(2, 'Products & Market', [
      ['Core Products / Offering', 'Q2-COMMON:0'],
      ['Market Opportunity', 'Q2-COMMON:2'],
      ['Target Customers', 'Q2-COMMON:3'],
      ['Competitive Advantage', 'Q2-COMMON:3'],
      ['Confirmed Order Book', 'Q7-MFG:0'],
      ['Distributor Count', 'Q7-MFG:0'],
      ['Top Customer Concentration (%)', 'Q7-MFG:1'],
      ['Milestones & Customer Traction', 'Q3-COMMON:3'],
    ]),
    section(3, 'Manufacturing Facilities & Quality', [
      ['Plant & Machinery Value', 'Q6-MFG:1'],
      ['Quality Certifications (ISO)', 'Q6-MFG:2'],
    ]),
    section(4, 'Production Capacity & Operations', [
      ['Installed Capacity', 'Q6-MFG:0'],
      ['Capacity Utilisation (%)', 'Q6-MFG:0'],
      ['Raw Material Sourcing', 'Q7-MFG:2'],
      ['Working Capital Cycle (Days)', 'Q8-MFG:1'],
    ]),
    section(5, 'Financial Performance', [
      ...commonFinance,
      ['Gross Margin (%)', 'Q8-MFG:0'],
      ['EBITDA Margin (%)', 'Q3-COMMON:1', 'Q8-MFG:0'],
    ]),
    section(6, 'Funding Requirements & Expansion', [...commonFunding, ['Capex vs Working Capital Split', 'Q8-MFG:2']]),
    section(7, 'Risks, Compliance & Supporting Documents', [
      ...commonRisk,
      ['Factory & Pollution Control Clearances', 'Q9-MFG:0'],
      ['Key Commercial Contracts', 'Q9-MFG:1'],
      ['Open Compliance Dependencies', 'Q9-MFG:2'],
    ]),
  ],
};

// ----- Technology Startups (TPL-V2-TECH) -----
const TECH: TemplateProfile = {
  templateId: 'TPL-V2-TECH',
  conditional: CONDITIONAL,
  sections: [
    section(1, 'Founder & Core Team', [...commonFounder, ['Core Team', 'Q1-COMMON:3']]),
    section(2, 'Problem & Proposed Solution', [
      ['Business Description', 'Q2-COMMON:0'],
      ['Core Offering', 'Q2-COMMON:0'],
      ['Market Problem / Opportunity', 'Q2-COMMON:2'],
      ['Business Location', 'Q2-COMMON:1'],
      ['Business Stage', 'Q2-COMMON:1'],
    ]),
    section(3, 'Product & Technology', [
      ['Live Product Status', 'Q6-TECH:0'],
      ['Proprietary IP & Patents', 'Q6-TECH:1'],
      ['Data Advantage', 'Q6-TECH:1'],
      ['Product Roadmap', 'Q6-TECH:2'],
      ['Security & Data-privacy Controls', 'Q9-TECH:2'],
    ]),
    section(4, 'Market, Customers & Traction', [
      ['Target Customers', 'Q2-COMMON:3'],
      ['Competitive Advantage', 'Q2-COMMON:3'],
      ['Active Paying Customers / Nodes', 'Q7-TECH:1'],
      ['Retention', 'Q7-TECH:2'],
      ['Customer Acquisition Cost (CAC)', 'Q7-TECH:2'],
      ['LTV / Take Rate', 'Q7-TECH:2'],
      ['Milestones & Customer Traction', 'Q3-COMMON:3'],
    ]),
    section(5, 'Business Model & Financial Performance', [
      ...commonFinance,
      ['EBITDA Margin (%)', 'Q3-COMMON:1'],
      ['Verified MRR / ARR or Monthly GMV', 'Q7-TECH:0'],
      ['Monthly Burn (INR)', 'Q8-TECH:0'],
      ['Runway (Months)', 'Q8-TECH:1'],
      ['Break-even Timeline', 'Q8-TECH:2'],
    ]),
    section(6, 'Funding Requirements & Growth Plans', [...commonFunding, ['Scaling Bottlenecks (GTM / Network)', 'Q9-TECH:1']]),
    section(7, 'Compliance, Risks & Documents', [...commonRisk, ['Sector & DPDP Compliance', 'Q9-TECH:0']]),
  ],
};

// ----- Construction & Building Development (TPL-V2-CONST), ordered after the mentor conversation guide -----
const CONST: TemplateProfile = {
  templateId: 'TPL-V2-CONST',
  conditional: CONDITIONAL,
  sections: [
    section(1, 'Founder & Company Background', [
      ['Founder Name', 'Q01-CONST:0'],
      ['Designation', 'Q01-CONST:0'],
      ['Construction Experience', 'Q01-CONST:1'],
      ['Established Year', 'Q02-CONST:0'],
      ['Company History', 'Q02-CONST:0'],
      ['Primary Construction Activities', 'Q02-CONST:1'],
      ['Building Categories', 'Q03-CONST:0'],
      ['Key Differentiators', 'Q04-CONST:0'],
      ['Business Model', 'Q36-CONST:0'],
      ['Completed Projects', 'Q05-CONST:0'],
      ['Completed Built-up Area', 'Q05-CONST:0'],
      ['Completed Project Count', 'Q39-CONST:0'],
      ['Promoter & Partner Shareholding (%)', 'Q30-CONST:0'],
      ['Cap Table & JV Partners', 'Q30-CONST:1'],
    ]),
    section(2, 'Project Overview', [
      ['Ongoing Projects', 'Q06-CONST:0'],
      ['Pipeline Projects', 'Q06-CONST:1'],
      ['Active Project Count', 'Q39-CONST:1'],
      ['Project Locations', 'Q07-CONST:0'],
      ['Building Types', 'Q07-CONST:1'],
      ['Estimated Project Budgets', 'Q07-CONST:2'],
      ['Customer Segments', 'Q08-CONST:0'],
      ['Sales & Tender Channels', 'Q08-CONST:1'],
      ['Completed Project Value', 'Q09-CONST:0'],
      ['Signed Contract Value (Order Book)', 'Q09-CONST:1', 'Q37-CONST:0'],
      ['Awarded, Awaiting Agreement', 'Q09-CONST:2'],
      ['Under Negotiation', 'Q09-CONST:3'],
      ['Future Planned Projects Value', 'Q09-CONST:3'],
      ['Aggregate Value of Active Projects', 'Q12-CONST:0'],
      ['Expansion Targets (2–3 Years)', 'Q10-CONST:0'],
    ]),
    section(3, 'Land, Ownership & Approvals', [
      ['Land Status (Owned / Leased / JDA / Third-party)', 'Q34-CONST:0'],
      ['Land Title Deeds', 'Q31-CONST:0'],
      ['Mortgages & Encumbrance Certificate', 'Q34-CONST:1'],
      ['Building Plan Permits', 'Q31-CONST:1'],
      ['RERA / Municipal Clearances', 'Q31-CONST:2'],
      ['Pending Approvals', 'Q34-CONST:1'],
      ['Litigation & Title Disputes', 'Q32-CONST:0'],
      ['Contractual Claims', 'Q32-CONST:0'],
      ['Regulatory Notices', 'Q32-CONST:0'],
    ]),
    section(4, 'Construction Progress & Execution', [
      ['Completion Status (%)', 'Q07-CONST:3'],
      ['Total Project Value', 'Q20-CONST:0'],
      ['Original Estimated Cost', 'Q20-CONST:0'],
      ['Actual Spend to Date', 'Q20-CONST:1'],
      ['Remaining Cost to Complete', 'Q20-CONST:1', 'Q18-CONST:1'],
      ['Capital Invested per Ongoing Project', 'Q18-CONST:0'],
      ['Budget Variance on Completed Sites', 'Q15-CONST:0'],
      ['Working Capital Controls', 'Q13-CONST:0'],
      ['Site Cost & Cash-flow Cadence', 'Q13-CONST:1'],
    ]),
    section(5, 'Financial Performance', [
      ['Actual Annual Revenue (2–3 Years)', 'Q11-CONST:0'],
      ['Net Profit / EBITDA (2–3 Years)', 'Q11-CONST:1'],
      ['Project Profit Margin (%)', 'Q16-CONST:0'],
      ['Customer Collections Received', 'Q17-CONST:0', 'Q20-CONST:2'],
      ['Pending Receivables', 'Q17-CONST:1', 'Q20-CONST:2'],
      ['Supplier Dues', 'Q17-CONST:1'],
      ['Expected Project Profit / Loss', 'Q20-CONST:2'],
      ['Bank Debt & Term Loans', 'Q14-CONST:0'],
      ['Other Financial Commitments', 'Q14-CONST:1'],
      ['Overdue Obligations', 'Q19-CONST:0'],
      ['Loss-making Projects', 'Q19-CONST:1'],
      ['Advance Terms (%)', 'Q38-CONST:0'],
      ['Stage-linked Billing Milestones', 'Q38-CONST:0'],
      ['Retention Money Terms', 'Q38-CONST:0'],
    ]),
    section(6, 'Funding Requirements & Development Plans', [
      ['Total Capital Requirement (INR)', 'Q21-CONST:0'],
      ['Deployment Scope (Company / Project)', 'Q22-CONST:0'],
      ['Use of Funds Allocation', 'Q23-CONST:0'],
      ['Preferred Participation (Equity / Debt / JV)', 'Q24-CONST:0'],
      ['Target Return', 'Q25-CONST:0'],
      ['Tenure (Months)', 'Q25-CONST:1'],
      ['Prior Capital Raised', 'Q26-CONST:0'],
      ['Minimum Tranche', 'Q27-CONST:0'],
      ['Proposed Valuation', 'Q28-CONST:0'],
      ['Equity Offered (%)', 'Q28-CONST:0'],
      ['Valuation Basis', 'Q29-CONST:0'],
      ['Repayment / Return Structure', 'Q28-CONST:1'],
      ['Collateral & Security', 'Q28-CONST:2'],
      ['Downside Protections', 'Q28-CONST:3'],
      ['Capital Utilisation Timeline', 'Q40-CONST:0'],
      ['Revenue Commencement Timeline', 'Q40-CONST:1'],
    ]),
    section(7, 'Risks, Compliance & Supporting Documents', [
      ['Key Project Risks', 'Q33-CONST:0'],
      ['Risk Mitigations', 'Q33-CONST:0'],
      ['Due Diligence Consent', 'Q35-CONST:0'],
    ]),
  ],
  // Mentor-provided Construction Founder Conversation Guide: optional storytelling prompts, never mandatory questions.
  guide: {
    title: 'Construction Founder Conversation Guide',
    introduction:
      'Let the founder tell the story in their own order. These are optional transitions, not mandatory questions. Listen first, follow up only on gaps, and record with permission.',
    prompts: [
      {
        title: 'The journey',
        prompt: 'Take me back to how your construction business started and what you have built so far.',
        captureTopics: 'Founder experience, entity, ownership, team, delivery record, completed projects, references and business model.',
      },
      {
        title: 'The opportunity',
        prompt: 'Tell me about the project you are excited to build next.',
        captureTopics: 'Location, project type, scope, land/buildable area, units, customers, demand, stage, signed/awarded/planned work and timeline.',
      },
      {
        title: 'The groundwork',
        prompt: 'How did this project come together, from securing the site to getting ready to build?',
        captureTopics: 'Title/control, land history, possession, boundaries, access, co-owner/heir claims, liens, disputes, approvals and applicable RERA status.',
      },
      {
        title: 'The work so far',
        prompt: 'Walk me through what has happened on the site and what remains.',
        captureTopics: 'Progress, contractors, resources, utility/site readiness, original vs actual cost, unpaid commitments, remaining cost, contingency, completion dates.',
      },
      {
        title: 'The business reality',
        prompt: 'As work progresses, how does money flow through the business?',
        captureTopics: 'Last 2–3 years’ revenue/profit; actual receipts, costs, bookings/contracts, collections, receivables, debt and other obligations; discrepancies.',
      },
      {
        title: 'The next chapter',
        prompt: 'Imagine the funding is available. What would you do next, and how would an investor participate?',
        captureTopics: 'Promoter capital, funding gap, allocation, milestones, projected sales/profit and assumptions, valuation, terms, security, priority, repayment/exit.',
      },
      {
        title: 'The challenges',
        prompt: 'Looking back at similar projects, what surprises have you learned to prepare for?',
        captureTopics: 'Competing claims, delayed approvals, execution/safety, overruns, weak collections, insurance, recovery alternatives and independent local sources.',
      },
    ],
    closing:
      'Request available materials: company and ownership records; land/title or project agreements; approvals; BOQ and schedule; progress evidence; financial/bank/GST/loan records as applicable; bookings, orders and funding proposal. Seek consent for independent checks and founder approval of the Stage 1 summary before disclosure.',
    afterMeeting:
      'Copilot maps source-linked fields, separates actuals from projections and flags gaps. Admin edits, verifies and approves; founders request corrections. Share only authorized investor-relevant information.',
  },
};

export const TEMPLATE_PROFILES: Record<string, TemplateProfile> = {
  [FILM.templateId]: FILM,
  [MFG.templateId]: MFG,
  [TECH.templateId]: TECH,
  [CONST.templateId]: CONST,
};

/** Profile for ventures outside the four supported industries: the common 9-question data points only. */
export const GENERAL_VENTURE_PROFILE: TemplateProfile = {
  templateId: 'GENERAL',
  conditional: CONDITIONAL,
  sections: [
    section(1, 'Founder & Company Background', [
      ...commonFounder,
      ['Management Team', 'Q1-COMMON:3'],
      ['Business Description', 'Q2-COMMON:0'],
      ['Business Location', 'Q2-COMMON:1'],
      ['Business Stage', 'Q2-COMMON:1'],
      ['Market Opportunity', 'Q2-COMMON:2'],
      ['Competitive Advantage', 'Q2-COMMON:3'],
    ]),
    section(2, 'Financial Performance', commonFinance),
    section(3, 'Funding Requirements', commonFunding),
    section(4, 'Risks, Compliance & Supporting Documents', commonRisk),
  ],
};

export const ARRANGEMENT_TITLES: Record<string, string> = Object.fromEntries(CONDITIONAL.map((g) => [g.arrangement, g.title]));

const parseRef = (ref: string) => {
  const i = ref.lastIndexOf(':');
  return { questionId: ref.slice(0, i), point: Number(ref.slice(i + 1)) };
};

export interface ProfileCoverage {
  totalPoints: number;
  mappedPoints: number;
  /** Original data points with no visible field (shown in a fallback section, never hidden). */
  unmapped: Array<{ questionId: string; point: number; text: string; conditional: boolean }>;
  /** Field sources that do not resolve to an existing question data point. */
  invalidSources: string[];
}

/** Checks that every original data point (core and conditional) is represented by at least one field. */
export function profileCoverage(template: MeetingTemplate, profile: TemplateProfile): ProfileCoverage {
  const all = [...template.questions.map((q) => ({ q, conditional: false })), ...(template.conditionalQuestions ?? []).map((q) => ({ q, conditional: true }))];
  const byId = new Map<string, TemplateQuestion>(all.map(({ q }) => [q.questionId, q]));
  const used = new Set<string>();
  const invalidSources: string[] = [];
  const fields = [...profile.sections.flatMap((s) => s.fields), ...profile.conditional.flatMap((g) => g.fields)];
  for (const f of fields) {
    for (const ref of f.sources) {
      const { questionId, point } = parseRef(ref);
      const q = byId.get(questionId);
      if (!q || !Number.isInteger(point) || point < 0 || point >= q.expectedDataPoints.length) invalidSources.push(`${f.key} -> ${ref}`);
      else used.add(`${questionId}:${point}`);
    }
  }
  const unmapped: ProfileCoverage['unmapped'] = [];
  let total = 0;
  for (const { q, conditional } of all) {
    q.expectedDataPoints.forEach((text, point) => {
      total += 1;
      if (!used.has(`${q.questionId}:${point}`)) unmapped.push({ questionId: q.questionId, point, text, conditional });
    });
  }
  return { totalPoints: total, mappedPoints: total - unmapped.length, unmapped, invalidSources };
}

/** Original questions a section draws on, in template order (used by the section-level revision workflow). */
export function sectionSourceQuestions(template: MeetingTemplate, sec: ProfileSection): TemplateQuestion[] {
  const ids = new Set(sec.fields.flatMap((f) => f.sources.map((r) => parseRef(r).questionId)));
  return template.questions.filter((q) => ids.has(q.questionId));
}

/**
 * Profile for a template. Templates without a curated profile get a faithful fallback: one field per original data
 * point, grouped by the template's own sections. No industry profile is invented.
 */
export function profileForTemplate(template: MeetingTemplate): { profile: TemplateProfile; curated: boolean } {
  const curated = TEMPLATE_PROFILES[template.id];
  if (curated) return { profile: curated, curated: true };
  const titles: string[] = [];
  for (const q of template.questions) {
    const t = q.sectionLabel?.replace(/^SECTION\s+\d+\s*[–-]\s*/i, '') || 'Template Information';
    if (!titles.includes(t)) titles.push(t);
  }
  return {
    curated: false,
    profile: {
      templateId: template.id,
      conditional: CONDITIONAL.filter((g) => (template.conditionalQuestions ?? []).some((q) => q.applicableArrangement === g.arrangement)),
      sections: titles.map((title, i) =>
        section(
          i + 1,
          title,
          template.questions
            .filter((q) => (q.sectionLabel?.replace(/^SECTION\s+\d+\s*[–-]\s*/i, '') || 'Template Information') === title)
            .flatMap((q) => q.expectedDataPoints.map((p, k): FieldSpec => [p, `${q.questionId}:${k}`])),
        ),
      ),
    },
  };
}

/** Clean seven-section, field-based export (labels with blank values). The original guide export is unchanged. */
export function exportProfileMarkdown(template: MeetingTemplate, profile: TemplateProfile): string {
  const lines: string[] = [`# ${template.applicableIndustry} — Business Information Profile`, '', `Template ${template.id} v${template.version} · ${template.suggestedDuration}`, ''];
  for (const s of profile.sections) {
    lines.push(`## ${String(s.number).padStart(2, '0')}. ${s.title}`, '');
    for (const f of s.fields) lines.push(`- **${f.label}:** ______________________`);
    lines.push('');
  }
  if (profile.conditional.length) {
    lines.push('## Arrangement-specific details (complete only where applicable)', '');
    for (const g of profile.conditional) {
      lines.push(`### ${g.title}`, '');
      for (const f of g.fields) lines.push(`- **${f.label}:** ______________________`);
      lines.push('');
    }
  }
  if (template.supportingDocuments.length) {
    lines.push('## Supporting documents', '', ...template.supportingDocuments.map((d) => `- [ ] ${d}`), '');
  }
  if (profile.guide) {
    lines.push(`## Optional interviewer guide — ${profile.guide.title}`, '', `_${profile.guide.introduction}_`, '');
    profile.guide.prompts.forEach((p, i) => lines.push(`${i + 1}. **${p.title}** — “${p.prompt}”`, `   Capture: ${p.captureTopics}`));
    lines.push('', `**Closing:** ${profile.guide.closing}`, '');
  }
  return lines.join('\n');
}

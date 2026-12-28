// Industry founder conversation guides (Admin Templates tab). Eight optional, story-led prompts per industry,
// modelled on the mentor's Construction Founder Conversation Guide (its seven prompts are kept verbatim).
//
// Layers (kept separate):
//   prompt            – spoken transition, optional, follows the founder's own order
//   capture/checklist – internal only, never read aloud
//   followUps         – optional interviewer aids, used only when the founder's account leaves a gap
//   authorizations    – explicit founder permissions, recorded separately from the storytelling
//   laterVerification – sensitive or specialist checks deferred to Admin-approved due diligence
//
// Traceability: prompt -> assessment question -> data point. References use `questionId:pointIndex` into the
// displayed questionnaire (unchanged). Topics without an existing data point are flagged `unmapped`. For
// Manufacturing, `stagedRefs` point to the staged Manufacturing-40 questionnaire for comparison only (not active).

export type FollowUpTrigger =
  | 'missing'
  | 'incomplete'
  | 'contradiction'
  | 'period_or_currency'
  | 'ownership_unclear'
  | 'commitment_unestablished'
  | 'actual_vs_plan_mixed'
  | 'documents_unavailable'
  | 'claim_needs_clarification';

export const TRIGGER_LABELS: Record<FollowUpTrigger, string> = {
  missing: 'the information has not come up',
  incomplete: 'the answer is incomplete',
  contradiction: 'statements contradict each other',
  period_or_currency: 'a figure lacks its period, currency or unit',
  ownership_unclear: 'ownership or control is unclear',
  commitment_unestablished: 'a commitment is mentioned but not established',
  actual_vs_plan_mixed: 'actual results and future plans are mixed together',
  documents_unavailable: 'supporting documents are not available',
  claim_needs_clarification: 'a business claim needs clarification',
};

export interface FollowUp {
  question: string;
  clarifies: string;
  priority: 'essential' | 'supplementary';
  /** Ask only when one of these applies, and never when the founder has already answered adequately. */
  when: FollowUpTrigger[];
  /** Assessment question IDs (derived from dataPoints). */
  questionIds: string[];
  /** Existing data points as `questionId:pointIndex` in the industry's displayed questionnaire. */
  dataPoints: string[];
  /** Manufacturing only: comparison references into the staged Manufacturing-40 questionnaire. */
  stagedRefs?: string[];
  /** Set when no existing data point in the displayed questionnaire covers this topic. */
  unmapped?: string;
}

export interface ConversationPrompt {
  topic: string;
  prompt: string;
  /** Concise internal capture line shown by default. */
  capture: string;
  /** Detailed internal capture checklist (collapsible). */
  checklist: string[];
  /** Supporting evidence to request (collapsible). */
  evidence: string[];
  sourceQuestionIds: string[];
  followUps: FollowUp[];
}

export interface Authorization {
  key: 'recording' | 'documents' | 'verification' | 'research' | 'disclosure' | 'summary';
  label: string;
  timing: string;
}

export interface LaterVerification {
  item: string;
  specialist: string;
}

export interface ConversationGuide {
  templateId: string;
  title: string;
  introduction: string;
  principles: string[];
  prompts: ConversationPrompt[];
  closing: string;
  afterMeeting: string;
  laterVerification: LaterVerification[];
}

const PRINCIPLES = [
  'Listen to the founder first and let them tell the story in their own order.',
  'Follow up only on information that is still missing.',
  'Record the conversation only with the founder’s permission.',
  'Obtain explicit consent before any independent checks.',
  'Obtain founder approval before any authorized disclosure.',
];
const INTRO =
  'Let the founder tell the story in their own order. These are optional transitions, not mandatory questions. Listen first, follow up only on gaps, and record with permission.';
const AFTER =
  'Copilot maps source-linked fields, separates actuals from projections and flags gaps. Admin edits, verifies and approves; founders request corrections. Share only authorized investor-relevant information.';

/** Explicit, separate founder permissions. None is inferred from an upload, the conversation or willingness to share. */
export const AUTHORIZATIONS: Authorization[] = [
  { key: 'recording', label: 'Meeting recording', timing: 'Ask before any recording starts. Do not record without it.' },
  { key: 'documents', label: 'Document collection and processing', timing: 'Ask before collecting or processing documents.' },
  { key: 'verification', label: 'Independent verification', timing: 'Ask before any independent financial, legal or technical check.' },
  { key: 'research', label: 'External research (where required)', timing: 'Ask before any external research; it starts only through Admin-approved due diligence.' },
  { key: 'disclosure', label: 'Investor information disclosure', timing: 'Ask before any information is shared with investors.' },
  { key: 'summary', label: 'Approval of the anonymous business summary', timing: 'The founder approves the summary before it is used.' },
];
export const AUTHORIZATION_RULE =
  'Record each permission separately and explicitly. Do not infer permission from a document upload, the general conversation or a willingness to provide records.';

/** Information to capture for every industry, wherever it comes up naturally. */
export const COMMON_CAPTURE = [
  'Founder identity and professional background',
  'Education and relevant qualifications',
  'Ownership and beneficial ownership',
  'Previous business experience, including setbacks',
  'Management responsibilities',
  'Related-party relationships, where relevant',
  'Existing liabilities and commitments',
  'Historical performance kept separate from future projections',
  'Funding requirement and planned utilization',
  'Investor participation and proposed terms',
  'Measurable business milestones',
  'Supporting evidence and document availability',
];

// ---- compact builders ----
const TRIG: Record<string, FollowUpTrigger> = {
  M: 'missing', I: 'incomplete', C: 'contradiction', P: 'period_or_currency', O: 'ownership_unclear',
  K: 'commitment_unestablished', A: 'actual_vs_plan_mixed', D: 'documents_unavailable', L: 'claim_needs_clarification',
};
interface Extra { staged?: string[]; unmapped?: string }
const fu = (p: 'E' | 'S', question: string, clarifies: string, refs: string[], when: string, extra: Extra = {}): FollowUp => ({
  question,
  clarifies,
  priority: p === 'E' ? 'essential' : 'supplementary',
  when: [...when].map((c) => TRIG[c]),
  questionIds: [...new Set(refs.map((r) => r.slice(0, r.lastIndexOf(':'))))],
  dataPoints: refs,
  ...(extra.staged ? { stagedRefs: extra.staged } : {}),
  ...(extra.unmapped ? { unmapped: extra.unmapped } : {}),
});
const ids = (prefix: string, nums: number[], suffix = '') => nums.map((n) => `${prefix}${String(n).padStart(2, '0')}${suffix}`);
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** Shared closing follow-ups (prompt 8). */
const closingFollowUps = (docRefs: string[], confRefs: string[]): FollowUp[] => [
  fu('E', 'Which of these records exist today, and which would need to be prepared?', 'Document availability and preparation needs', docRefs, 'DI', docRefs.length ? {} : { unmapped: 'Document availability by area' }),
  fu('E', 'Is there anything you would like us to treat as confidential for now?', 'Confidentiality preferences', confRefs, 'M', confRefs.length ? {} : { unmapped: 'Founder confidentiality preferences' }),
  fu('S', 'Which parts of today’s conversation would you like to clarify or add to later?', 'Information needing clarification', [], 'IC', { unmapped: 'Founder-identified clarifications' }),
  fu('S', 'What help would be most useful from us as you prepare?', 'Assistance requested from Ottobon Ventures', [], 'M', { unmapped: 'Assistance requested from Ottobon Ventures' }),
];
const journeyCommonFollowUps = (): FollowUp[] => [
  fu('S', 'What education or training has shaped the way you work?', 'Education and qualifications', [], 'M', { unmapped: 'Founder education and qualifications' }),
  fu('S', 'Are any suppliers, customers, lenders or partners connected to you or your family?', 'Related-party relationships', [], 'ML', { unmapped: 'Related-party relationships' }),
];
const CLOSING_CAPTURE =
  'Documents available now, records needing preparation, points needing clarification, confidentiality preferences and help requested. Permissions are recorded separately.';
const CLOSING_CHECKLIST = [
  'Documents available now, by area',
  'Records that need preparation, and expected timing',
  'Information the founder wants to clarify or correct',
  'Information the founder considers confidential',
  'Assistance requested from Ottobon Ventures',
  'Agreed next steps',
  'Permissions (recording, documents, verification, research, disclosure, summary approval) recorded separately, never inferred',
];
const CLOSING_EVIDENCE = ['The founder’s list of available and pending documents', 'Separately recorded permissions, each with its date'];

// ================= FILM PRODUCTION (TPL-V2-FILM-40) =================
const FILM: ConversationGuide = {
  templateId: 'TPL-V2-FILM-40',
  title: 'Film Production Founder Conversation Guide',
  introduction: INTRO,
  principles: PRINCIPLES,
  prompts: [
    {
      topic: 'The journey',
      prompt: 'Take me back to how you started making films. What have you produced so far, and what did those projects teach you?',
      capture: 'Founder role and background, production company, previous films and how they performed, lessons and setbacks.',
      checklist: [
        'Founder identity, role and years in film, media or entertainment',
        'Education and relevant training',
        'Production company: year, purpose, legal structure and ownership',
        'Previous films: title, format, language, release year and platforms',
        'Commercial performance of previous films: cost, revenue and recovery',
        'Existing and proposed productions',
        'Projects that stalled, were shelved or overran',
        'Related-party relationships, where relevant',
      ],
      evidence: ['Company incorporation and shareholding records', 'Filmography with release details', 'Statements of revenue or recovery for previous films'],
      sourceQuestionIds: ids('Q', [1, 2, 3, 4, 12, 13]),
      followUps: [
        fu('E', 'Which productions did you lead yourself, and what was your role on each?', 'Founder role versus company credits', ['Q01:0', 'Q01:2', 'Q04:0'], 'IL'),
        fu('E', 'Once those films were released, how did what came back compare with what they cost?', 'Commercial performance of previous films', ['Q12:0', 'Q13:0', 'Q13:1'], 'MAP'),
        fu('E', 'Who owns the production company today, and how is it set up?', 'Ownership and legal structure', ['Q02:1', 'Q24:0'], 'MO'),
        fu('S', 'Tell me about a project that did not go ahead or ran into trouble. What happened next?', 'Setbacks and lessons', ['Q32:1'], 'M'),
        ...journeyCommonFollowUps(),
      ],
    },
    {
      topic: 'The story',
      prompt: 'Tell me about the film you are working on now: the story, the audience you have in mind, and how the idea came together.',
      capture: 'Title, format, language, genre, audience and territories, where the story comes from, and what is confirmed versus planned.',
      checklist: [
        'Working title, format, language and genre',
        'Target audience and domestic and international territories',
        'Origin of the story: original, adaptation or true events',
        'Script, story and adaptation rights and who holds them',
        'Project classification and estimated budget',
        'Confirmed commitments versus future plans',
        'Comparable films and evidence of demand, kept separate from internal estimates',
      ],
      evidence: ['Synopsis, script or pitch deck', 'Rights or option agreements for adapted material', 'Platform, distributor or audience feedback in writing'],
      sourceQuestionIds: ids('Q', [5, 6, 7, 25, 33]),
      followUps: [
        fu('E', 'Is the story original, or based on a book, film or true events? How did the rights come to you?', 'Story and adaptation rights', ['Q25:0', 'Q25:1'], 'MO'),
        fu('E', 'Which audiences and regions are you making it for first?', 'Audience and territories', ['Q06:0', 'Q06:1'], 'I'),
        fu('E', 'What has a platform, distributor or audience actually said about it so far?', 'Documented demand versus estimates', ['Q33:0', 'Q33:1'], 'LA'),
        fu('S', 'Which recent films would you compare it with, and how did they do?', 'Comparable titles', ['Q33:0'], 'L'),
        fu('S', 'Besides this film, what other projects are in development?', 'Existing and proposed productions', ['Q07:0', 'Q07:2'], 'M'),
      ],
    },
    {
      topic: 'The people',
      prompt: 'Who has joined you on this film so far, and how did those relationships come about?',
      capture: 'Director, cast, producers and key crew; signed agreements versus conversations; open roles and scheduling dependencies.',
      checklist: [
        'Director, lead cast, producers and key crew',
        'Signed agreements versus verbal discussions',
        'Key creative and crew roles still open',
        'Payment structures: fees, deferrals or revenue shares',
        'Date locks and scheduling dependencies',
      ],
      evidence: ['Signed talent and crew agreements', 'Letters of intent or deal memos'],
      sourceQuestionIds: ids('Q', [24, 26, 30, 31]),
      followUps: [
        fu('E', 'Which of these people have signed agreements, and which are still conversations?', 'Signed versus verbal commitments', ['Q31:0', 'Q26:0'], 'K'),
        fu('E', 'Which key roles are still open, and what would happen if a lead became unavailable?', 'Open roles and talent dependency', ['Q30:1', 'Q31:1'], 'IM'),
        fu('S', 'How are the main cast and crew being paid: fixed fees, deferred payments or a share of revenue?', 'Profit participants', ['Q24:0'], 'M'),
        fu('S', 'Are any shooting dates tied to someone else’s schedule?', 'Scheduling dependencies', ['Q31:1'], 'I'),
      ],
    },
    {
      topic: 'Making it',
      prompt: 'Walk me through the production journey so far: what has already happened, and what still lies ahead before release?',
      capture: 'Current stage, completed versus planned work, schedule and milestones, past delays and overruns, insurance and contingencies.',
      checklist: [
        'Current stage and work already completed',
        'Start, shoot-wrap, post-wrap and release dates; locked versus estimated',
        'Budget tracking, cost reporting and variance approvals',
        'Previous delays or overruns and their causes',
        'Production and E&O insurance, periods and exclusions',
        'Permits and censor certification status',
        'Contingency plans for delays',
      ],
      evidence: ['Production schedule', 'Cost reports', 'Insurance policies', 'Permit and certification records'],
      sourceQuestionIds: ids('Q', [5, 10, 14, 29, 32, 34]),
      followUps: [
        fu('E', 'What is already finished, and what is still to be done?', 'Completed versus planned production', ['Q05:2', 'Q32:0'], 'A'),
        fu('E', 'Which dates are locked, and which are still estimates?', 'Schedule certainty', ['Q32:0'], 'AK'),
        fu('E', 'Tell me about a production that ran late or over budget. What caused it?', 'Delays and overruns', ['Q32:1', 'Q12:1'], 'M'),
        fu('S', 'What insurance is in place, and what does it leave out?', 'Insurance and exclusions', ['Q34:0', 'Q34:1'], 'MD'),
        fu('S', 'Which permits or certifications are still pending?', 'Outstanding clearances', ['Q29:0', 'Q29:1'], 'M'),
      ],
    },
    {
      topic: 'The budget',
      prompt: 'How did the budget come together, and what has happened with the money so far?',
      capture: 'Original and revised budget, spent and committed amounts, funding in place versus still needed, and existing obligations.',
      checklist: [
        'Original and revised all-in budget, including P&A and contingency',
        'Actual expenditure and committed but unpaid amounts',
        'Remaining cost and estimated final cost',
        'Funding received versus still required, with the estimate basis',
        'Company revenue and profitability for the last 2–3 years, with periods',
        'Loans, guarantees and overdue dues to cast, crew, vendors or financiers',
        'Budget versus actual on previous films',
      ],
      evidence: ['Budget top sheet, original and revised', 'Cost reports', 'Financial statements', 'Loan and guarantee documents'],
      sourceQuestionIds: ids('Q', [8, 9, 10, 11, 12, 13, 14, 15]),
      followUps: [
        fu('E', 'How has the budget changed since it was first drawn up?', 'Original versus revised budget', ['Q09:0', 'Q12:0', 'Q15:0'], 'IC'),
        fu('E', 'How much has actually been spent, and how much is committed but not yet paid?', 'Actual and committed expenditure', ['Q09:1', 'Q15:1'], 'AP'),
        fu('E', 'Which period do these figures cover, and in which currency?', 'Period and currency of figures', ['Q08:0', 'Q09:0'], 'P'),
        fu('E', 'Are there loans, guarantees or unpaid dues connected to this film or earlier ones?', 'Existing financial obligations', ['Q11:0', 'Q11:1', 'Q11:2'], 'M'),
        fu('E', 'How much funding is already in place, and how much is still needed?', 'Remaining funding requirement', ['Q09:2', 'Q15:2'], 'IC'),
        fu('S', 'Who signs off when costs go over budget?', 'Variance approval', ['Q10:1'], 'M'),
      ],
    },
    {
      topic: 'Reaching audiences',
      prompt: 'Imagine the film is complete. Walk me through how it would reach audiences, and how money would flow back to everyone involved, including an investor.',
      capture: 'Rights and channels, signed versus discussed deals, revenue sharing, repayment priority, investor terms and the basis for projections.',
      checklist: [
        'Theatrical, OTT, satellite, music and international rights: sold, discussed or available',
        'Signed contracts versus LOIs versus informal talks, with value, territory and term',
        'Revenue-sharing arrangements and deductions',
        'Collection account and investor repayment priority (waterfall)',
        'Capital target, minimum tranche, ring-fencing and allocation',
        'Proposed arrangement, return, period and assumptions',
        'Valuation or participation offered, and how it was set',
        'Previous fundraising and outcomes',
        'Evidence behind projections; conservative, base and optimistic cases',
        'Downside protections, floors or collateral',
      ],
      evidence: ['Distribution, sales and licensing agreements or LOIs', 'Recoupment and waterfall schedule', 'Projections with assumptions', 'Proposed investment terms'],
      sourceQuestionIds: ids('Q', [...range(16, 23), 28, ...range(35, 39)]),
      followUps: [
        fu('E', 'Which rights have actually been signed, and which are still being discussed?', 'Signed versus discussed rights', ['Q36:0', 'Q28:0'], 'K'),
        fu('E', 'For each deal, which territories, platforms and period does it cover?', 'Territory and term of rights', ['Q28:1', 'Q36:1'], 'I'),
        fu('E', 'Once revenue comes in, in what order is it paid out, and where would an investor sit?', 'Repayment priority', ['Q38:1', 'Q20:0'], 'M'),
        fu('E', 'What are your projections based on: signed deals, comparable films or your own estimates?', 'Evidence for projections', ['Q37:0', 'Q33:1'], 'AL'),
        fu('S', 'Have you raised money for earlier films? How did those investors fare?', 'Previous fundraising outcomes', ['Q21:0', 'Q21:1'], 'M'),
        fu('S', 'How would revenue be collected and checked?', 'Collection and audit', ['Q38:0'], 'M'),
        fu('S', 'What would an investor’s position be if the film earned less than expected?', 'Downside protection', ['Q23:0', 'Q23:1'], 'M'),
        fu('S', 'How did you arrive at the share or valuation you are offering?', 'Valuation basis', ['Q22:0', 'Q22:1'], 'ML'),
      ],
    },
    {
      topic: 'Rights and setbacks',
      prompt: 'Looking back at your productions, tell me about a time something did not go to plan, whether with rights, people, schedules or money. What happened next, and how does that shape this film?',
      capture: 'Chain of title, third-party permissions, disputes, promised rights or shares, and how risks and contingencies are handled.',
      checklist: [
        'Ownership of intellectual property: story, script and music',
        'Licensed IP terms, territories and duration',
        'Music, location and archival permissions',
        'Disputes, claims or proceedings, past or present',
        'Shareholders, co-producers, profit participants, pledges or restrictions',
        'Production risks and contingency plans',
      ],
      evidence: ['Chain-of-title documents', 'Third-party permissions', 'Rights agreements', 'Any dispute correspondence'],
      sourceQuestionIds: ids('Q', [14, 24, 25, 26, 27]),
      followUps: [
        fu('E', 'Who owns the script, story and music today, and is that written down?', 'Intellectual property ownership', ['Q25:0'], 'OD'),
        fu('E', 'Have there been any disputes or claims involving this film or the company?', 'Disputes and claims', ['Q27:0', 'Q27:1'], 'M'),
        fu('E', 'Has anyone been promised a share of rights or revenue that we should know about?', 'Promised rights or shares', ['Q24:1', 'Q28:1'], 'O'),
        fu('S', 'If the shoot ran several weeks over, how would that be managed?', 'Contingency plans', ['Q14:0', 'Q14:1'], 'M'),
        fu('S', 'Which permissions for music, locations or archive footage are still outstanding?', 'Third-party permissions', ['Q26:1'], 'MD'),
      ],
    },
    {
      topic: 'Next steps',
      prompt: 'As we come to a close, tell me which records you already have for the company and the film, what might take more time to prepare, and anything you would like us to treat as confidential. How could we help you get ready?',
      capture: CLOSING_CAPTURE,
      checklist: CLOSING_CHECKLIST,
      evidence: CLOSING_EVIDENCE,
      sourceQuestionIds: ids('Q', [40]),
      followUps: closingFollowUps(['Q40:0'], []),
    },
  ],
  closing:
    'Request available materials: company records; chain-of-title and rights documents; talent agreements; budget and schedule; cost reports; financial, bank and loan records; distribution agreements or LOIs; funding proposal. Record each permission separately and seek founder approval of the Stage 1 summary before disclosure.',
  afterMeeting: AFTER,
  laterVerification: [
    { item: 'Chain of title and copyright registrations', specialist: 'Entertainment lawyer' },
    { item: 'Talent and distribution agreements', specialist: 'Entertainment lawyer' },
    { item: 'Budget, cost reports and recoveries', specialist: 'Production accountant' },
    { item: 'Bank, loan and tax records', specialist: 'Chartered accountant' },
    { item: 'Insurance coverage and exclusions', specialist: 'Insurance adviser' },
  ],
};

// ================= MANUFACTURING (TPL-V2-MFG; Manufacturing-40 staged, comparison only) =================
const MANUFACTURING: ConversationGuide = {
  templateId: 'TPL-V2-MFG',
  title: 'Manufacturing Founder Conversation Guide',
  introduction: INTRO,
  principles: PRINCIPLES,
  prompts: [
    {
      topic: 'The journey',
      prompt: 'Take me back to how you came into manufacturing. How did the business begin, and how has it changed along the way?',
      capture: 'Founder background and previous businesses, how the company started, ownership and structure, key people and setbacks.',
      checklist: [
        'Founder identity, role and years in manufacturing',
        'Education and relevant qualifications',
        'Previous businesses and manufacturing operations, including setbacks',
        'Company: year, reason for starting, legal structure',
        'Ownership and beneficial ownership; shareholders and directors',
        'Key people for production, quality, sales and finance',
        'Related-party relationships, where relevant',
      ],
      evidence: ['Incorporation and shareholding records', 'Founder and management profiles'],
      sourceQuestionIds: ['Q1-COMMON', 'Q2-COMMON'],
      followUps: [
        fu('E', 'What did you do before this business, and which other businesses have you run?', 'Founder background and previous businesses', ['Q1-COMMON:1'], 'I', { staged: ['Q01-MFG40:2'] }),
        fu('E', 'Who owns the company today, and how is it registered?', 'Ownership and legal structure', ['Q1-COMMON:2'], 'O', { staged: ['Q27-MFG40:0', 'Q02-MFG40:3'] }),
        fu('E', 'Who looks after production, quality, sales and finance day to day?', 'Management responsibilities', ['Q1-COMMON:3'], 'I', { staged: ['Q33-MFG40:0'] }),
        fu('S', 'Tell me about a time a product line or an earlier venture did not work out. What happened next?', 'Previous setbacks', [], 'M', { unmapped: 'Previous business setbacks' }),
        ...journeyCommonFollowUps(),
      ],
    },
    {
      topic: 'Products and customers',
      prompt: 'Tell me about the products you make, or plan to make, and who you make them for. How did your first customers come to you, or how do you plan to reach them?',
      capture: 'Products and applications, customers and channels, confirmed orders versus enquiries, concentration, competitors and demand evidence.',
      checklist: [
        'Products, applications and production stages',
        'Customers, markets and sales channels (direct, dealers, OEM, export)',
        'Confirmed orders versus repeat orders, enquiries and opportunities, with values',
        'Customer concentration',
        'Production costs and selling prices',
        'Competitors and differentiation',
        'Evidence of demand, kept separate from estimates',
      ],
      evidence: ['Product catalogue', 'Customer list and recent purchase orders', 'Order book'],
      sourceQuestionIds: ['Q2-COMMON', 'Q3-COMMON', 'Q7-MFG'],
      followUps: [
        fu('E', 'Which customers have placed firm orders, and which are still enquiries?', 'Confirmed orders versus enquiries', ['Q7-MFG:0'], 'K', { staged: ['Q07-MFG40:0', 'Q07-MFG40:3'] }),
        fu('E', 'How much of your sales comes from your largest few customers?', 'Customer concentration', ['Q7-MFG:1'], 'M', { staged: ['Q05-MFG40:3'] }),
        fu('E', 'How do you sell: directly, through dealers, to other manufacturers or overseas?', 'Sales channels', ['Q2-COMMON:3'], 'I', { staged: ['Q05-MFG40:2'] }),
        fu('S', 'Who else makes similar products, and why might a buyer choose them?', 'Competition and differentiation', ['Q2-COMMON:3'], 'L', { staged: ['Q06-MFG40:1'] }),
        fu('S', 'What tells you that demand for these products exists or is growing?', 'Evidence of demand', ['Q2-COMMON:2'], 'L', { staged: ['Q06-MFG40:2'] }),
      ],
    },
    {
      topic: 'The factory',
      prompt: 'Walk me through your manufacturing setup as if we were standing there. How did the site and the machines come together?',
      capture: 'Locations, how premises and machines were acquired, ownership, outstanding payments, mortgages, machinery and certifications.',
      checklist: [
        'Manufacturing locations and which are operational',
        'Premises: owned, leased or shared; acquisition history',
        'Machinery and equipment: age, ownership and value',
        'Outstanding payments on land, buildings or machinery',
        'Mortgages, liens or claims on premises and equipment',
        'Quality certifications and their validity',
      ],
      evidence: ['Title or lease documents', 'Fixed-asset register', 'Machinery invoices, finance agreements or valuation', 'Quality certificates'],
      sourceQuestionIds: ['Q2-COMMON', 'Q3-COMMON', 'Q6-MFG'],
      followUps: [
        fu('E', 'How did you acquire these facilities and machines: bought, leased or shared?', 'Asset ownership and acquisition history', ['Q6-MFG:1'], 'O', { staged: ['Q28-MFG40:0'] }),
        fu('E', 'Which facilities are operational today?', 'Operational versus planned facilities', ['Q2-COMMON:1'], 'AL', { staged: ['Q08-MFG40:0'] }),
        fu('E', 'Are there outstanding payments on the land, buildings or machinery?', 'Outstanding asset payments', ['Q3-COMMON:2'], 'M', { staged: ['Q17-MFG40:0'] }),
        fu('E', 'Is any of the property or equipment pledged to a lender?', 'Mortgages and liens', ['Q6-MFG:1'], 'OM', { staged: ['Q28-MFG40:1', 'Q28-MFG40:2'] }),
        fu('S', 'Which quality certifications do you hold, and when do they expire?', 'Certifications and validity', ['Q6-MFG:2'], 'D', { staged: ['Q12-MFG40:2'] }),
      ],
    },
    {
      topic: 'Production and supply',
      prompt: 'Take me through a recent month on the shop floor, from sourcing materials to sending goods out. Where do things tend to get held up?',
      capture: 'Installed capacity versus actual production, yield and rejection, raw materials and supplier dependency, unit costs and bottlenecks.',
      checklist: [
        'Installed capacity versus actual production and sales, for a stated period',
        'Production yield, rejection, wastage and rework',
        'Raw materials and critical components; key suppliers',
        'Single-supplier dependency and alternatives',
        'Price volatility, shortages and logistics disruption',
        'Unit production cost versus selling price',
        'Bottlenecks and machinery constraints',
      ],
      evidence: ['Production and MIS reports', 'Utilisation records', 'Key supplier agreements'],
      sourceQuestionIds: ['Q6-MFG', 'Q7-MFG'],
      followUps: [
        fu('E', 'What did you actually produce over the last three months, compared with what the machines can make?', 'Actual production versus capacity', ['Q6-MFG:0'], 'AP', { staged: ['Q09-MFG40:0', 'Q09-MFG40:1'] }),
        fu('E', 'How much is rejected, reworked or wasted?', 'Yield, rejection, rework and wastage', [], 'M', { unmapped: 'Production yield, rejection, rework and wastage', staged: ['Q13-MFG40:0', 'Q13-MFG40:1', 'Q13-MFG40:2', 'Q13-MFG40:3'] }),
        fu('E', 'Which raw materials depend on a single supplier?', 'Supplier dependency', ['Q7-MFG:2'], 'M', { staged: ['Q31-MFG40:2'] }),
        fu('S', 'What does one unit cost to make, and what does it sell for?', 'Production cost and selling price', [], 'M', { unmapped: 'Unit production cost and selling price', staged: ['Q15-MFG40:0'] }),
        fu('S', 'How do you handle sudden price rises or shortages of materials?', 'Price volatility and shortages', ['Q7-MFG:2'], 'I', { staged: ['Q32-MFG40:2', 'Q32-MFG40:3'] }),
      ],
    },
    {
      topic: 'Money in the business',
      prompt: 'How has money moved through the business so far: what has come in, what has gone out, and what has been hardest to manage?',
      capture: 'Historical revenue and profit with periods, margins, inventory and working capital, receivables, payables, loans and promoter capital.',
      checklist: [
        'Historical revenue, profit and EBITDA for the last 2–3 years, with periods and units',
        'Gross and operating margins',
        'Inventory, receivables, payables and working-capital position, with dates',
        'Slow-moving or obsolete stock',
        'Loans, equipment finance, guarantees and statutory dues; repayment status',
        'Loss-making products or contracts',
        'Promoter capital invested',
        'Actual results kept separate from projections',
      ],
      evidence: ['Audited financial statements', 'GST returns and bank statements', 'Loan sanction letters', 'Debtor and creditor ageing'],
      sourceQuestionIds: ['Q3-COMMON', 'Q8-MFG'],
      followUps: [
        fu('E', 'Which years or months do these figures cover, and are they audited?', 'Period and basis of figures', ['Q3-COMMON:1'], 'P', { staged: ['Q14-MFG40:0'] }),
        fu('E', 'How much money is tied up in stock, and how long do customers take to pay?', 'Inventory and working capital', ['Q8-MFG:1'], 'I', { staged: ['Q16-MFG40:3', 'Q16-MFG40:4'] }),
        fu('E', 'What loans, equipment finance or unpaid dues does the company have, and are any overdue?', 'Liabilities and repayment status', ['Q3-COMMON:2'], 'M', { staged: ['Q17-MFG40:0', 'Q17-MFG40:2', 'Q17-MFG40:4'] }),
        fu('E', 'Which of these numbers are actual results, and which are targets?', 'Actual versus projected', ['Q3-COMMON:1'], 'A'),
        fu('S', 'Are any products or customer contracts losing money?', 'Loss-making lines', [], 'M', { unmapped: 'Loss-making product lines or contracts', staged: ['Q17-MFG40:5'] }),
        fu('S', 'How much of your own money has gone into the business?', 'Promoter capital', ['Q3-COMMON:0'], 'M'),
        fu('S', 'Is any stock slow-moving or no longer saleable?', 'Obsolete stock', [], 'M', { unmapped: 'Slow-moving or obsolete stock', staged: ['Q16-MFG40:7'] }),
      ],
    },
    {
      topic: 'The next chapter',
      prompt: 'Imagine the required resources become available. What would you build or change first, and how would an investor take part?',
      capture: 'Funding requirement and utilization, milestones, previous fundraising, proposed terms and valuation assumptions, downside scenarios.',
      checklist: [
        'Total requirement, minimum amount for the next milestone, ticket range',
        'Use of funds: capex versus working capital, with amounts',
        'Expansion milestones and timeline; measurable targets',
        'Previous fundraising: sources, structures and outcomes',
        'Proposed arrangement, return, tenure, security and exit',
        'Valuation and the assumptions behind it',
        'Downside scenarios: slower sales, cost increases, installation delays',
      ],
      evidence: ['Project report and machinery quotations', 'Projections with assumptions', 'Proposed terms'],
      sourceQuestionIds: ['Q4-COMMON', 'Q8-MFG'],
      followUps: [
        fu('E', 'What is the smallest amount that would get you to the next milestone?', 'Minimum funding', ['Q4-COMMON:1'], 'M', { staged: ['Q18-MFG40:1'] }),
        fu('E', 'How would the money be split between machinery, buildings and working capital?', 'Funding utilization', ['Q4-COMMON:2', 'Q8-MFG:2'], 'I', { staged: ['Q20-MFG40:0'] }),
        fu('E', 'Have you raised money before? What were the terms, and how did it turn out?', 'Previous fundraising outcomes', [], 'M', { unmapped: 'Previous fundraising outcomes', staged: ['Q23-MFG40:0', 'Q23-MFG40:1', 'Q23-MFG40:2', 'Q23-MFG40:3'] }),
        fu('E', 'How did you arrive at the valuation or return you are proposing?', 'Valuation assumptions', ['Q4-COMMON:3'], 'L', { staged: ['Q24-MFG40:1', 'Q22-MFG40:3'] }),
        fu('S', 'What would happen if sales were slower or the machines arrived late?', 'Downside scenarios', [], 'M', { unmapped: 'Downside scenarios', staged: ['Q25-MFG40:0', 'Q25-MFG40:2', 'Q25-MFG40:4'] }),
        fu('S', 'How would we both know the investment is working? What would you measure?', 'Measurable milestones', [], 'M', { unmapped: 'Measurable investment milestones', staged: ['Q26-MFG40:0'] }),
      ],
    },
    {
      topic: 'Lessons and risks',
      prompt: 'Looking back, tell me about a time production or a customer relationship did not go as planned. What happened next, and what have you changed since?',
      capture: 'Operational and market risks, licences and compliance, disputes, key-person dependency, quality incidents, safety, insurance and continuity.',
      checklist: [
        'Operational, supply, customer and regulatory risks with mitigations',
        'Factory licence, pollution, fire and safety approvals; pending items',
        'Legal, labour, tax, regulatory or product-liability matters',
        'Key-person dependency and backup arrangements',
        'Quality complaints and recalls',
        'Workplace safety and business continuity',
        'Insurance coverage',
      ],
      evidence: ['Licences and consents', 'Compliance certificates', 'Insurance policies', 'Key commercial contracts'],
      sourceQuestionIds: ['Q5-COMMON', 'Q9-MFG'],
      followUps: [
        fu('E', 'Which licences and pollution or fire approvals are in place, and which are pending?', 'Compliance status', ['Q9-MFG:0', 'Q5-COMMON:1'], 'MD', { staged: ['Q29-MFG40:0'] }),
        fu('E', 'Have there been any disputes, whether legal, labour, tax or with customers?', 'Disputes and claims', ['Q5-COMMON:1'], 'M', { staged: ['Q30-MFG40:0', 'Q30-MFG40:1', 'Q30-MFG40:2', 'Q30-MFG40:4'] }),
        fu('E', 'If a key person left tomorrow, which part of the business would struggle most?', 'Key-person dependency', [], 'M', { unmapped: 'Key-person dependency', staged: ['Q33-MFG40:1'] }),
        fu('S', 'Tell me about a quality complaint or recall. How was it handled?', 'Quality incidents', [], 'M', { unmapped: 'Quality complaints and recalls', staged: ['Q34-MFG40:3'] }),
        fu('S', 'What insurance covers the factory, stock and people?', 'Insurance', [], 'MD', { unmapped: 'Insurance coverage', staged: ['Q34-MFG40:4'] }),
        fu('S', 'How would you keep running after a fire, flood or major breakdown?', 'Business continuity', [], 'M', { unmapped: 'Business continuity', staged: ['Q34-MFG40:2'] }),
      ],
    },
    {
      topic: 'Next steps',
      prompt: 'As we come to a close, tell me which company, factory and financial records you already have, what might take more time to prepare, and anything you would like us to treat as confidential. How could we help you get ready?',
      capture: CLOSING_CAPTURE,
      checklist: CLOSING_CHECKLIST,
      evidence: CLOSING_EVIDENCE,
      sourceQuestionIds: ['Q5-COMMON'],
      followUps: closingFollowUps(['Q5-COMMON:2'], ['Q5-COMMON:3']),
    },
  ],
  closing:
    'Request available materials: company and shareholding records; factory title or lease; asset register and machinery valuation; licences, consents and certifications; production reports; audited financials, bank, GST and loan records; key customer and supplier contracts; funding proposal. Record each permission separately and seek founder approval of the Stage 1 summary before disclosure.',
  afterMeeting: AFTER,
  laterVerification: [
    { item: 'Title, lease, mortgages and liens on premises and equipment', specialist: 'Legal counsel' },
    { item: 'Financial statements, GST and bank reconciliation, statutory dues', specialist: 'Chartered accountant' },
    { item: 'Capacity, machinery condition and production records (site visit)', specialist: 'Technical expert' },
    { item: 'Licences, pollution-control and fire approvals', specialist: 'Compliance specialist' },
    { item: 'Customer and supplier confirmations', specialist: 'Commercial reviewer' },
  ],
};

// ================= CONSTRUCTION (TPL-V2-CONST) — prompts 1–7 verbatim from the mentor's guide =================
const CONSTRUCTION: ConversationGuide = {
  templateId: 'TPL-V2-CONST',
  title: 'Construction Founder Conversation Guide',
  introduction: INTRO,
  principles: PRINCIPLES,
  prompts: [
    {
      topic: 'The journey',
      prompt: 'Take me back to how your construction business started and what you have built so far.',
      capture: 'Founder experience, entity, ownership, team, delivery record, completed projects, references and business model.',
      checklist: [
        'Founder identity, role, experience and delivery history',
        'Education and relevant qualifications',
        'Company history, entity and primary activities',
        'Ownership, partners and joint ventures',
        'Completed projects: count, scope and built-up area; ongoing count',
        'Building categories and differentiation',
        'Business model: contracts, fixed price, EPC or own development',
        'Setbacks and lessons; related-party relationships',
      ],
      evidence: ['Company and ownership records', 'List of completed projects with client references'],
      sourceQuestionIds: ids('Q', [1, 2, 3, 4, 5, 30, 36, 39], '-CONST'),
      followUps: [
        fu('E', 'Which projects did you deliver yourself, and what was your role on each?', 'Founder delivery history', ['Q01-CONST:0', 'Q05-CONST:0'], 'IL'),
        fu('E', 'How many projects have you completed, and how many are running now?', 'Previous and ongoing projects', ['Q39-CONST:0', 'Q39-CONST:1'], 'M'),
        fu('E', 'Who owns the company, and are there partners or joint ventures?', 'Ownership and partners', ['Q30-CONST:0', 'Q30-CONST:1'], 'O'),
        fu('S', 'What kinds of buildings do you usually take on, and what sets your work apart?', 'Building categories and differentiation', ['Q03-CONST:0', 'Q04-CONST:0'], 'M'),
        fu('S', 'Tell me about a project that was badly delayed or lost money. What happened next?', 'Setbacks', ['Q19-CONST:1'], 'M'),
        ...journeyCommonFollowUps(),
      ],
    },
    {
      topic: 'The opportunity',
      prompt: 'Tell me about the project you are excited to build next.',
      capture: 'Location, project type, scope, land/buildable area, units, customers, demand, stage, signed/awarded/planned work and timeline.',
      checklist: [
        'Location and project classification',
        'Land area versus proposed built-up area; units',
        'Customers and how work is won',
        'Signed, awarded, under negotiation or planned, with values',
        'Stage and timeline',
        'Other active projects and expansion goals',
      ],
      evidence: ['Project brief or layout', 'Signed, awarded or proposed agreements and work orders'],
      sourceQuestionIds: ids('Q', [6, 7, 8, 9, 10, 12, 37], '-CONST'),
      followUps: [
        fu('E', 'Is this project signed, awarded, under discussion or still an idea?', 'Commitment status', ['Q09-CONST:1', 'Q09-CONST:2', 'Q09-CONST:3'], 'KA'),
        fu('E', 'What is the land area, and how much is proposed to be built on it?', 'Land area versus built-up area', [], 'M', { unmapped: 'Land area versus proposed built-up area' }),
        fu('E', 'Who is the customer, and how did the work come to you?', 'Customers and acquisition', ['Q08-CONST:0', 'Q08-CONST:1'], 'I'),
        fu('S', 'What other projects are you running at the same time?', 'Concurrent projects', ['Q06-CONST:0', 'Q06-CONST:1'], 'M'),
        fu('S', 'Where do you see the business in two or three years?', 'Expansion goals', ['Q10-CONST:0'], 'A'),
      ],
    },
    {
      topic: 'The groundwork',
      prompt: 'How did this project come together, from securing the site to getting ready to build?',
      capture: 'Title/control, land history, possession, boundaries, access, co-owner/heir claims, liens, disputes, approvals and applicable RERA status.',
      checklist: [
        'Legal owner of the land and authorized seller or developer',
        'Land acquisition and ownership history',
        'Possession and development rights (owned, leased, JDA, third party)',
        'Land title and encumbrances',
        'Liens, disputes and third-party, co-owner or heir claims',
        'Project-specific approvals and their validity',
        'Applicable RERA information',
      ],
      evidence: ['Title deeds or development agreements', 'Encumbrance certificate', 'Approvals with validity dates', 'RERA registration where applicable'],
      sourceQuestionIds: ids('Q', [31, 32, 34], '-CONST'),
      followUps: [
        fu('E', 'Who is the legal owner of the land, and who has the right to sell or develop it?', 'Legal owner and authorized seller', ['Q34-CONST:0'], 'O'),
        fu('E', 'How did the land come to you, and who owned it before?', 'Acquisition and ownership history', ['Q31-CONST:0'], 'OI'),
        fu('E', 'Is the land mortgaged, or does anyone else have a claim to it?', 'Encumbrances and third-party claims', ['Q34-CONST:1', 'Q32-CONST:0'], 'O'),
        fu('E', 'Which approvals are in hand, and how long are they valid?', 'Approvals and validity', ['Q31-CONST:1', 'Q31-CONST:2'], 'ID'),
        fu('S', 'Where RERA applies, what is the registration status?', 'RERA information', ['Q31-CONST:2'], 'M'),
        fu('S', 'Do you have physical possession of the site today?', 'Possession', ['Q34-CONST:0'], 'O'),
      ],
    },
    {
      topic: 'The work so far',
      prompt: 'Walk me through what has happened on the site and what remains.',
      capture: 'Progress, contractors, resources, utility/site readiness, original vs actual cost, unpaid commitments, remaining cost, contingency, completion dates.',
      checklist: [
        'Physical construction completed versus proposed development',
        'Original budget versus actual expenditure',
        'Contractor obligations and unpaid commitments',
        'Remaining cost to completion and its basis',
        'Timeline, milestones and revised completion dates',
        'Contingency',
      ],
      evidence: ['BOQ and schedule', 'Site progress photos or certificates', 'Contractor agreements', 'Cost-to-complete estimate'],
      sourceQuestionIds: ids('Q', [7, 13, 15, 18, 20], '-CONST'),
      followUps: [
        fu('E', 'What has physically been built so far, and what is still only planned?', 'Built versus proposed', ['Q07-CONST:3'], 'A'),
        fu('E', 'How does what has been spent compare with the original budget?', 'Original budget versus actual', ['Q20-CONST:0', 'Q20-CONST:1', 'Q15-CONST:0'], 'IP'),
        fu('E', 'How much more is needed to finish, and how was that worked out?', 'Remaining cost to completion', ['Q18-CONST:1'], 'L'),
        fu('E', 'What is still owed to contractors and suppliers?', 'Contractor obligations', ['Q17-CONST:1', 'Q19-CONST:0'], 'M'),
        fu('S', 'Which completion dates have moved, and why?', 'Delays', ['Q33-CONST:0'], 'C'),
      ],
    },
    {
      topic: 'The business reality',
      prompt: 'As work progresses, how does money flow through the business?',
      capture: 'Last 2–3 years’ revenue/profit; actual receipts, costs, bookings/contracts, collections, receivables, debt and other obligations; discrepancies.',
      checklist: [
        'Revenue and profit for the last 2–3 years, with periods',
        'Project-wise financial performance',
        'Customer bookings versus actual collections',
        'Billing terms: advances, stage payments, retention',
        'Receivables, supplier dues and outstanding liabilities',
        'Loans, overdue obligations and loss-making projects',
        'Discrepancies between sources',
      ],
      evidence: ['Financial statements', 'Bank and GST records', 'Loan statements', 'Collections and receivables ledger'],
      sourceQuestionIds: ids('Q', [11, 14, 16, 17, 19, 20, 38], '-CONST'),
      followUps: [
        fu('E', 'Which years do these revenue and profit figures cover, and are they audited?', 'Period of figures', ['Q11-CONST:0', 'Q11-CONST:1'], 'P'),
        fu('E', 'How much have buyers or clients actually paid, compared with what has been booked?', 'Bookings versus collections', ['Q17-CONST:0', 'Q20-CONST:2'], 'A'),
        fu('E', 'How are you paid: advances, stage payments or on completion? Is any money held back?', 'Billing terms', ['Q38-CONST:0'], 'M'),
        fu('E', 'What loans or other liabilities does the company have, and are any overdue?', 'Outstanding liabilities', ['Q14-CONST:0', 'Q14-CONST:1', 'Q19-CONST:0'], 'M'),
        fu('S', 'Could you take one project and walk me through its numbers from the start until now?', 'Project-wise financials', ['Q20-CONST:0', 'Q20-CONST:1', 'Q20-CONST:2'], 'I'),
        fu('S', 'What margin did recent completed projects earn?', 'Past project margins', ['Q16-CONST:0'], 'M'),
      ],
    },
    {
      topic: 'The next chapter',
      prompt: 'Imagine the funding is available. What would you do next, and how would an investor participate?',
      capture: 'Promoter capital, funding gap, allocation, milestones, projected sales/profit and assumptions, valuation, terms, security, priority, repayment/exit.',
      checklist: [
        'Funding requirement, minimum tranche and company versus project use',
        'Funding utilization by line item',
        'Timeline, milestones and revenue commencement',
        'Previous capital raised',
        'Proposed terms, valuation and its basis',
        'Security, priority, repayment and exit',
      ],
      evidence: ['Funding proposal', 'Use-of-funds plan', 'Projections with assumptions', 'Proposed terms'],
      sourceQuestionIds: ids('Q', [...range(21, 29), 40], '-CONST'),
      followUps: [
        fu('E', 'What is the smallest amount that would move the project to its next milestone?', 'Minimum tranche', ['Q27-CONST:0'], 'M'),
        fu('E', 'Is the money for this project only, or for the company as a whole?', 'Project versus company use', ['Q22-CONST:0'], 'I'),
        fu('E', 'Have you raised money from investors or lenders before? How did that go?', 'Previous capital raised', ['Q26-CONST:0'], 'M'),
        fu('E', 'How did you arrive at the valuation or return you are proposing?', 'Valuation basis', ['Q29-CONST:0', 'Q25-CONST:0'], 'L'),
        fu('S', 'When would the funds be used, and when would money start coming back?', 'Utilization and revenue timeline', ['Q40-CONST:0', 'Q40-CONST:1'], 'M'),
        fu('S', 'What protection would an investor have if things were delayed?', 'Security and downside protection', ['Q28-CONST:2', 'Q28-CONST:3'], 'M'),
      ],
    },
    {
      topic: 'The challenges',
      prompt: 'Looking back at similar projects, what surprises have you learned to prepare for?',
      capture: 'Competing claims, delayed approvals, execution/safety, overruns, weak collections, insurance, recovery alternatives and independent local sources.',
      checklist: [
        'Delays, disputes and contingency plans',
        'Cost escalation and approval delays',
        'Site safety and insurance',
        'Weak collections and recovery alternatives',
      ],
      evidence: ['Insurance policies', 'Records of past delays, claims or overruns'],
      sourceQuestionIds: ids('Q', [32, 33], '-CONST'),
      followUps: [
        fu('E', 'Have there been any disputes or claims about land, contracts or with authorities?', 'Disputes and claims', ['Q32-CONST:0'], 'M'),
        fu('E', 'If costs rose or approvals slipped by six months, what would you do?', 'Contingency plans', ['Q33-CONST:0'], 'M'),
        fu('S', 'What insurance covers the site and the workers?', 'Insurance', [], 'MD', { unmapped: 'Site and worker insurance' }),
        fu('S', 'How do you manage safety on site? Tell me about any incident.', 'Site safety record', [], 'M', { unmapped: 'Site safety record' }),
      ],
    },
    {
      topic: 'Next steps',
      prompt: 'Before we wrap up, tell me which project and company records you already have, what might take more time to put together, and anything you would prefer we treat as confidential. Where could we help?',
      capture: CLOSING_CAPTURE,
      checklist: CLOSING_CHECKLIST,
      evidence: CLOSING_EVIDENCE,
      sourceQuestionIds: ids('Q', [35], '-CONST'),
      followUps: closingFollowUps([], []),
    },
  ],
  closing:
    'Request available materials: Company and ownership records; land/title or project agreements; approvals; BOQ and schedule; progress evidence; financial/bank/GST/loan records as applicable; bookings, orders and funding proposal. Seek consent for independent checks and founder approval of the Stage 1 summary before disclosure.',
  afterMeeting: AFTER,
  laterVerification: [
    { item: 'Title, ownership history, encumbrances and claims', specialist: 'Property lawyer' },
    { item: 'Approvals, validity and RERA status', specialist: 'Regulatory specialist' },
    { item: 'Physical progress versus BOQ and cost to complete', specialist: 'Quantity surveyor or engineer (site visit)' },
    { item: 'Project-wise financials, collections and liabilities', specialist: 'Chartered accountant' },
  ],
};

// ================= TECHNOLOGY STARTUPS (TPL-V2-TECH) =================
const TECHNOLOGY: ConversationGuide = {
  templateId: 'TPL-V2-TECH',
  title: 'Technology Startup Founder Conversation Guide',
  introduction: INTRO,
  principles: PRINCIPLES,
  prompts: [
    {
      topic: 'The journey and the team',
      prompt: 'Take me back to how you and your team came together. What led each of you to this problem?',
      capture: 'Founder backgrounds and qualifications, team roles, ownership, previous ventures and setbacks.',
      checklist: [
        'Founder identity, qualifications and previous experience',
        'Previous ventures, including setbacks',
        'Team responsibilities',
        'Ownership among founders, investors and any employee pool',
        'Entity, location and stage',
        'Related-party relationships, where relevant',
      ],
      evidence: ['Cap table', 'Team profiles'],
      sourceQuestionIds: ['Q1-COMMON', 'Q2-COMMON'],
      followUps: [
        fu('E', 'What did each of you do before, and who is responsible for what now?', 'Experience and responsibilities', ['Q1-COMMON:1', 'Q1-COMMON:3'], 'I'),
        fu('E', 'How is ownership split among the founders, investors and any employee pool?', 'Ownership', ['Q1-COMMON:2'], 'O'),
        fu('S', 'Tell me about an earlier venture or product that did not work out. What happened next?', 'Previous setbacks', [], 'M', { unmapped: 'Previous business setbacks' }),
        ...journeyCommonFollowUps(),
      ],
    },
    {
      topic: 'The problem',
      prompt: 'Tell me about the people who have this problem. How did you first come across it, and how do they manage today?',
      capture: 'Who has the problem, how it was validated, current alternatives, who pays and why now.',
      checklist: [
        'Customer problem and who experiences it',
        'Problem validation: conversations, pilots or data',
        'Current alternatives and their cost',
        'Who pays versus who uses',
        'Market opportunity',
      ],
      evidence: ['Customer interviews or survey results', 'Pilot feedback or case studies'],
      sourceQuestionIds: ['Q2-COMMON'],
      followUps: [
        fu('E', 'How many potential customers have you spoken with, and what did they tell you?', 'Problem validation', ['Q2-COMMON:2'], 'L'),
        fu('E', 'Who actually pays: the user or someone else?', 'Buyer versus user', ['Q2-COMMON:3'], 'I'),
        fu('S', 'What do people use today instead, and what does it cost them?', 'Current alternatives', ['Q2-COMMON:3'], 'M'),
      ],
    },
    {
      topic: 'The product',
      prompt: 'Walk me through the product as it works today, and what you are still building.',
      capture: 'Live versus planned features, demonstration, architecture, IP ownership, technology dependencies and data security.',
      checklist: [
        'Actual product versus proposed features',
        'Product demonstration',
        'Technology architecture',
        'Intellectual property ownership (code, patents, data)',
        'Technology dependencies and third-party platforms',
        'Security and data-privacy controls',
        'Roadmap',
      ],
      evidence: ['Product demo', 'Technical documentation', 'IP assignment agreements and patent filings', 'Security policies'],
      sourceQuestionIds: ['Q6-TECH', 'Q9-TECH'],
      followUps: [
        fu('E', 'Which features are live and in use today, and which are still planned?', 'Actual versus proposed features', ['Q6-TECH:0', 'Q6-TECH:2'], 'A'),
        fu('E', 'Who owns the code and any patents: the company, the founders or contractors?', 'IP ownership', ['Q6-TECH:1'], 'O'),
        fu('E', 'Which outside services or platforms does the product rely on?', 'Technology dependencies', [], 'M', { unmapped: 'Technology dependencies' }),
        fu('S', 'Could you show me the product working?', 'Product demonstration', ['Q6-TECH:0'], 'D'),
        fu('S', 'How do you protect customer data?', 'Security controls', ['Q9-TECH:2'], 'M'),
      ],
    },
    {
      topic: 'Users and traction',
      prompt: 'Tell me about the people who have used or tested the product so far. How did they find you, and what have you learned from them?',
      capture: 'Paying versus free users, active versus registered users, acquisition, retention and churn, customer value.',
      checklist: [
        'Paying versus non-paying customers',
        'Active versus registered users, for a stated period',
        'Customer acquisition channels and cost',
        'Customer lifetime value',
        'Retention and churn, with reasons',
        'Milestones achieved',
      ],
      evidence: ['Dashboard or MIS exports', 'Cohort and retention data', 'Customer contracts'],
      sourceQuestionIds: ['Q2-COMMON', 'Q3-COMMON', 'Q7-TECH'],
      followUps: [
        fu('E', 'How many users pay, and how many use it for free?', 'Paying versus non-paying', ['Q7-TECH:1'], 'I'),
        fu('E', 'How many people are active in a typical month, compared with everyone who has signed up?', 'Active versus registered users', [], 'L', { unmapped: 'Active versus registered users' }),
        fu('E', 'How many customers have stopped using it, and why?', 'Retention and churn', ['Q7-TECH:2'], 'M'),
        fu('S', 'What does it cost to win a customer, and how much do they spend with you over time?', 'CAC and lifetime value', ['Q7-TECH:2'], 'M'),
      ],
    },
    {
      topic: 'The business model',
      prompt: 'How does the business make money today, or how do you plan to? Tell me what the numbers have actually looked like so far.',
      capture: 'Revenue model, recurring versus one-time revenue with periods, operating expenses, burn, promoter capital and debt.',
      checklist: [
        'Revenue model and pricing',
        'Recurring versus one-time revenue, with periods',
        'Historical revenue and margins kept separate from projections',
        'Operating expenses and monthly burn',
        'Promoter capital and existing debt',
      ],
      evidence: ['Financial statements', 'Bank statements', 'MIS or billing reports'],
      sourceQuestionIds: ['Q3-COMMON', 'Q7-TECH', 'Q8-TECH'],
      followUps: [
        fu('E', 'Which revenue repeats every month, and which is one-time?', 'Recurring versus one-time revenue', ['Q7-TECH:0'], 'I'),
        fu('E', 'Which months do these figures cover, and do they come from bank records or a dashboard?', 'Period and basis of figures', ['Q3-COMMON:1', 'Q7-TECH:0'], 'P'),
        fu('E', 'What do you spend in a typical month, and on what?', 'Operating expenses and burn', ['Q8-TECH:0'], 'I'),
        fu('S', 'How much of your own money, and any loans, has gone into the business?', 'Promoter capital and debt', ['Q3-COMMON:0', 'Q3-COMMON:2'], 'M'),
      ],
    },
    {
      topic: 'The next chapter',
      prompt: 'Imagine the required resources become available. What would you do with them over the next year or two, and how long would they last?',
      capture: 'Existing investors and cap table, funding requirement and utilization, runway, milestones, proposed terms and valuation.',
      checklist: [
        'Existing investors and cap table',
        'Total requirement, ticket range and use of funds',
        'Burn rate and runway',
        'Measurable milestones and break-even timeline',
        'Proposed instrument, valuation and terms',
      ],
      evidence: ['Cap table and previous investment agreements', 'Financial model and use-of-funds plan'],
      sourceQuestionIds: ['Q1-COMMON', 'Q4-COMMON', 'Q8-TECH'],
      followUps: [
        fu('E', 'Who has invested so far, and on what terms?', 'Existing investors', ['Q1-COMMON:2'], 'MO'),
        fu('E', 'How many months could you keep going today without new money?', 'Runway', ['Q8-TECH:1'], 'M'),
        fu('E', 'What milestones would this money get you to, and how would we measure them?', 'Funding utilization and milestones', ['Q4-COMMON:2', 'Q8-TECH:2'], 'A'),
        fu('S', 'How did you arrive at the valuation you are proposing?', 'Valuation basis', ['Q4-COMMON:3'], 'L'),
      ],
    },
    {
      topic: 'Growing pains',
      prompt: 'Looking back, tell me about a time growth turned out harder than you expected. What happened next, and what else were customers considering at the time?',
      capture: 'Competition and differentiation, scaling limits, compliance, key-person and continuity risks, disputes.',
      checklist: [
        'Competition and differentiation',
        'Scalability limits and go-to-market bottlenecks',
        'Relevant compliance requirements (data protection and sector rules)',
        'Key-person dependency and business continuity',
        'Disputes or legal claims',
      ],
      evidence: ['Compliance documentation', 'Risk register, if any'],
      sourceQuestionIds: ['Q2-COMMON', 'Q5-COMMON', 'Q9-TECH'],
      followUps: [
        fu('E', 'What would break first if usage grew ten times?', 'Scalability', ['Q9-TECH:1'], 'M'),
        fu('E', 'Which rules apply to your customers’ data or to your sector?', 'Compliance requirements', ['Q9-TECH:0'], 'M'),
        fu('S', 'If a key team member left, what would happen?', 'Key-person dependency', [], 'M', { unmapped: 'Key-person dependency and continuity' }),
        fu('S', 'Have there been any disputes or legal claims?', 'Disputes', ['Q5-COMMON:1'], 'M'),
      ],
    },
    {
      topic: 'Next steps',
      prompt: 'As we come to a close, tell me which company, product and financial records you already have, what might take more time to prepare, and anything you would like us to treat as confidential. How could we help you get ready?',
      capture: CLOSING_CAPTURE,
      checklist: CLOSING_CHECKLIST,
      evidence: CLOSING_EVIDENCE,
      sourceQuestionIds: ['Q5-COMMON'],
      followUps: closingFollowUps(['Q5-COMMON:2'], ['Q5-COMMON:3']),
    },
  ],
  closing:
    'Request available materials: company and cap-table records; product and IP documentation; MIS and cohort exports; financial and bank records; key customer contracts; compliance documentation; financial model and funding proposal. Record each permission separately and seek founder approval of the Stage 1 summary before disclosure.',
  afterMeeting: AFTER,
  laterVerification: [
    { item: 'IP assignment, open-source use and data ownership', specialist: 'Technology lawyer' },
    { item: 'Revenue reconciliation against bank and GST records', specialist: 'Chartered accountant' },
    { item: 'Architecture, security and scalability review', specialist: 'Technical reviewer' },
    { item: 'Data-protection and sector compliance', specialist: 'Compliance specialist' },
  ],
};

export const CONVERSATION_GUIDES: Record<string, ConversationGuide> = {
  [FILM.templateId]: FILM,
  [MANUFACTURING.templateId]: MANUFACTURING,
  [CONSTRUCTION.templateId]: CONSTRUCTION,
  [TECHNOLOGY.templateId]: TECHNOLOGY,
};

export const followUpCondition = (f: FollowUp) =>
  `Ask only if ${f.when.map((w) => TRIGGER_LABELS[w]).join(', or ')}; skip if already answered.`;

const header = (industry: string, guide: ConversationGuide, duration: string, label: string) => [
  `# ${guide.title}${label}`,
  '',
  `Industry: ${industry} · Suggested duration: ${duration}`,
  '',
  'Founder / venture: ______________________________________',
  'Date / location: _________________________________________',
  '',
  `_${guide.introduction}_`,
  '',
  '## Principles',
  '',
  ...guide.principles.map((p) => `- ${p}`),
  '',
  '## Before the conversation',
  '',
  `- ${AUTHORIZATIONS[0].label}: ${AUTHORIZATIONS[0].timing}`,
  '',
  '## Story-led conversation (optional prompts)',
  '',
];
const footer = (guide: ConversationGuide) => [
  '## Closing the conversation',
  '',
  guide.closing,
  '',
  '## Founder permissions (recorded separately)',
  '',
  ...AUTHORIZATIONS.map((a) => `- ${a.label}: ${a.timing}`),
  '',
  `_${AUTHORIZATION_RULE}_`,
  '',
  '## After the meeting',
  '',
  guide.afterMeeting,
  '',
];

/** Concise eight-question guide export. */
export function exportConversationGuideMarkdown(industry: string, guide: ConversationGuide, duration: string): string {
  const lines = header(industry, guide, duration, '');
  guide.prompts.forEach((p, i) => {
    lines.push(`### ${i + 1}. ${p.topic}`, '', `“${p.prompt}”`, '', `**Internal capture checklist (not read aloud):** ${p.capture}`, '');
  });
  return [...lines, ...footer(guide)].join('\n');
}

/** Detailed interviewer export: adds detailed checklists, evidence, optional follow-ups and later verification. */
export function exportInterviewerGuideMarkdown(industry: string, guide: ConversationGuide, duration: string): string {
  const lines = header(industry, guide, duration, ' — Interviewer Edition (internal)');
  guide.prompts.forEach((p, i) => {
    lines.push(`### ${i + 1}. ${p.topic}`, '', `“${p.prompt}”`, '', `**Internal capture checklist (not read aloud):** ${p.capture}`, '', '**Detailed capture checklist**', '');
    lines.push(...p.checklist.map((c) => `- ${c}`), '', '**Supporting evidence**', '', ...p.evidence.map((e) => `- ${e}`), '');
    lines.push('**Optional follow-ups (only if the founder’s account leaves a gap)**', '');
    p.followUps.forEach((f) => {
      lines.push(`- [${f.priority}] “${f.question}” — clarifies: ${f.clarifies}. ${followUpCondition(f)}${f.unmapped ? ' (Unmapped topic: no existing data point.)' : ''}`);
    });
    lines.push('');
  });
  lines.push('## Information to capture in every industry', '', ...COMMON_CAPTURE.map((c) => `- ${c}`), '');
  lines.push('## For later due diligence (not part of this conversation)', '', ...guide.laterVerification.map((v) => `- ${v.item} — ${v.specialist}`), '');
  lines.push('_Due diligence starts only after Admin approval and an explicit “Do Due Diligence” action._', '');
  return [...lines, ...footer(guide)].join('\n');
}

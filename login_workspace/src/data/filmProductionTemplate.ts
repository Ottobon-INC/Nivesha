import type { MeetingTemplate, TemplateQuestion, TemplateVisibility } from '../types/templates';

interface FilmQuestionSpec {
  num: number;
  sectionLabel: string;
  title: string;
  questionText: string;
  expectedDataPoints: string[];
  canonicalFieldPaths: string[];
  suggestedEvidence: string[];
  defaultVisibility: TemplateVisibility;
}

const FILM_PDF_SPECS: FilmQuestionSpec[] = [
  // SECTION 01 – FOUNDER & COMPANY BACKGROUND
  {
    num: 1,
    sectionLabel: 'SECTION 01 – FOUNDER & COMPANY BACKGROUND',
    title: 'Founder Introduction & Industry Experience',
    questionText:
      'Could you briefly introduce yourself and describe your experience in the film, media or entertainment industry, including productions or businesses you have previously led?',
    expectedDataPoints: [
      'Founder name & role',
      'Years & background in film, media or entertainment',
      'Previous productions or businesses led',
    ],
    canonicalFieldPaths: [
      'founder_name',
      'founder_title',
      'continuity_plan.founder_governance.industry_experience_years',
    ],
    suggestedEvidence: ['Founder profile / filmography', 'Previous production credits'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 2,
    sectionLabel: 'SECTION 01 – FOUNDER & COMPANY BACKGROUND',
    title: 'Production Company Background & Legal Structure',
    questionText:
      'Could you tell us about your production company, when and why it was established, its legal structure and its primary activities?',
    expectedDataPoints: [
      'Establishment year & purpose',
      'Legal structure / entity type',
      'Primary production activities',
    ],
    canonicalFieldPaths: [
      'company_name',
      'venture_story.venture_overview',
      'business_context',
    ],
    suggestedEvidence: ['Certificate of incorporation / banner registration', 'Company profile'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 3,
    sectionLabel: 'SECTION 01 – FOUNDER & COMPANY BACKGROUND',
    title: 'Content Formats & Production Focus',
    questionText:
      'What types of content does your company produce or plan to produce, such as feature films, short films, documentaries, web series, animation or other formats?',
    expectedDataPoints: [
      'Content formats (feature films, series, docs, animation)',
      'Core creative focus',
    ],
    canonicalFieldPaths: [
      'custom_answers.content_formats',
      'diligence_brief.film_production_details.creative_leadership',
    ],
    suggestedEvidence: ['Banner slate / showreel', 'Content catalogue summary'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },

  // SECTION 02 – PRODUCTION PORTFOLIO & BUSINESS OVERVIEW
  {
    num: 4,
    sectionLabel: 'SECTION 02 – PRODUCTION PORTFOLIO & BUSINESS OVERVIEW',
    title: 'Completed Productions & Distribution History',
    questionText:
      "Could you share a list of the major productions your company has completed, including each production's format, language, release status, release year and platforms or channels where it was distributed?",
    expectedDataPoints: [
      'Completed production titles & formats',
      'Language, release status & year',
      'Distribution platforms or channels',
    ],
    canonicalFieldPaths: [
      'operating_track_record.previous_releases',
      'venture_story.founder_story.prior_experience_track_record',
    ],
    suggestedEvidence: ['Completed-work release credits', 'Platform distribution links / certificates'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 5,
    sectionLabel: 'SECTION 02 – PRODUCTION PORTFOLIO & BUSINESS OVERVIEW',
    title: 'Current Pipeline & Active Production Stage',
    questionText:
      'What productions are currently in development, pre-production, production or post-production? For each, please share the working title, format, language, genre, intended audience, estimated budget and current stage.',
    expectedDataPoints: [
      'Working title, format, language & genre',
      'Intended audience & estimated budget',
      'Current stage (development / pre-prod / shoot / post)',
    ],
    canonicalFieldPaths: [
      'business_stage',
      'venture_story.current_traction_and_metrics',
      'diligence_brief.film_production_details.budget_summary',
    ],
    suggestedEvidence: ['Pitch deck & synopsis', 'Shoot completion / production status report'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 6,
    sectionLabel: 'SECTION 02 – PRODUCTION PORTFOLIO & BUSINESS OVERVIEW',
    title: 'Target Audience & Market Territories',
    questionText:
      'Who are the intended audiences for your current or upcoming productions, and which markets or territories are you targeting?',
    expectedDataPoints: [
      'Target audience demographics',
      'Target domestic & international territories',
    ],
    canonicalFieldPaths: [
      'target_market',
      'venture_story.target_customer_profile',
      'venture_story.market_and_demand_analysis',
    ],
    suggestedEvidence: ['Audience positioning note', 'Territory market release plan'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 7,
    sectionLabel: 'SECTION 02 – PRODUCTION PORTFOLIO & BUSINESS OVERVIEW',
    title: 'Project Pipeline Categorisation & Commitments',
    questionText:
      'Could you categorise your projects as (a) released, (b) in production or development with confirmed financing, (c) supported by signed distribution arrangements, (d) under active discussion, or (e) future concepts? Please provide approximate budgets and clearly distinguish confirmed commitments from plans.',
    expectedDataPoints: [
      'Project classification (a–e)',
      'Approximate project budgets',
      'Confirmed commitments vs future plans',
    ],
    canonicalFieldPaths: [
      'operating_track_record.pipeline_summary',
      'diligence_brief.film_production_details.rights_monetization',
    ],
    suggestedEvidence: ['Production slate tracker', 'Signed distribution / financing letters'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },

  // SECTION 03 – FINANCIAL OVERVIEW & PRODUCTION PERFORMANCE
  {
    num: 8,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PRODUCTION PERFORMANCE',
    title: 'Historical Company Revenue & Profitability',
    questionText:
      "Could you share your company's annual revenue and profitability for the last 2–3 financial years, where available, and identify the main sources of revenue?",
    expectedDataPoints: [
      '2–3 year annual revenue & profitability',
      'Main company revenue streams',
    ],
    canonicalFieldPaths: [
      'financials.historical.annual_revenue_inr',
      'financials.historical.annual_profit_inr',
      'venture_story.revenue_model',
    ],
    suggestedEvidence: ['Financial statements / management accounts', 'CA-certified revenue summary'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 9,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PRODUCTION PERFORMANCE',
    title: 'All-In Production Budget & Funding Gap',
    questionText:
      'For each current or proposed production, could you provide an all-in budget covering development, pre-production, production, post-production, marketing, publicity, distribution, release costs and contingency? Please show amounts already spent, amounts committed but unpaid, funding received, funding still required and the basis for the estimates.',
    expectedDataPoints: [
      'All-in budget (dev to P&A + contingency)',
      'Spent to date & committed unpaid amounts',
      'Funding received vs still required & estimate basis',
    ],
    canonicalFieldPaths: [
      'operating_track_record.total_budget_inr',
      'operating_track_record.capital_invested_inr',
      'diligence_brief.film_production_details.budget_summary',
    ],
    suggestedEvidence: ['Production-wise all-in budget sheet', 'Vendor / line producer estimates'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 10,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PRODUCTION PERFORMANCE',
    title: 'Budget Monitoring & Cost Controls',
    questionText:
      'How does your company monitor production budgets, cash flow, cost reporting and changes against the approved budget?',
    expectedDataPoints: [
      'Budget tracking & cost reporting cadence',
      'Cash flow & budget variance approval process',
    ],
    canonicalFieldPaths: [
      'financial_operations.budget_control_process',
      'venture_story.governance_risk_exit.escrow_and_safeguards',
    ],
    suggestedEvidence: ['Sample weekly cost report', 'Budget sign-off workflow'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 11,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PRODUCTION PERFORMANCE',
    title: 'Company Loans, Liabilities & Overdue Payables',
    questionText:
      'Does your company have any loans, guarantees, unpaid obligations or other outstanding liabilities? Please indicate the outstanding amount, repayment or settlement status and any overdue payments to cast, crew, vendors, studios, financiers or other production partners.',
    expectedDataPoints: [
      'Loans, guarantees & unpaid obligations',
      'Repayment / settlement status',
      'Overdue dues to cast, crew, vendors or financiers',
    ],
    canonicalFieldPaths: [
      'financials.liabilities_and_debt',
      'financials.overdue_payables_status',
      'venture_story.governance_risk_exit.legal_disputes',
    ],
    suggestedEvidence: ['Loan & guarantee schedule', 'Payables ageing / vendor clearance statement'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 12,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PRODUCTION PERFORMANCE',
    title: 'Completed Production Cost Variance',
    questionText:
      'For completed productions, how did the final cost compare with the original approved budget, and what were the main reasons for any material overrun or underspend?',
    expectedDataPoints: [
      'Final actual cost vs approved budget',
      'Key reasons for overruns or underspends',
    ],
    canonicalFieldPaths: [
      'operating_track_record.completed_cost_variance',
      'venture_story.risks_and_dependencies',
    ],
    suggestedEvidence: ['Completed production final cost statement', 'Budget variance reconciliation'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 13,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PRODUCTION PERFORMANCE',
    title: 'Completed Production Revenue & Financier Recovery',
    questionText:
      'For each completed production, could you share actual revenue received, revenue still receivable, total costs, amount recovered by financiers and the resulting profit or loss, where available?',
    expectedDataPoints: [
      'Actual revenue received & receivables',
      'Total cost, financier recovery & net P&L',
    ],
    canonicalFieldPaths: [
      'operating_track_record.previous_release_financials',
      'operating_track_record.contracted_recovery_inr',
    ],
    suggestedEvidence: ['Financier settlement statements', 'Receivables schedule'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 14,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PRODUCTION PERFORMANCE',
    title: 'Active Production Overruns, Delays & Shortfalls',
    questionText:
      'Are any current productions expected to exceed budget, be delayed or make a loss? If so, what is the estimated financial impact and how will the shortfall be addressed?',
    expectedDataPoints: [
      'Expected budget overrun / delay / loss alerts',
      'Estimated financial impact & shortfall plan',
    ],
    canonicalFieldPaths: [
      'venture_story.risks_and_dependencies',
      'venture_story.governance_risk_exit.risk_register',
    ],
    suggestedEvidence: ['Updated cost-to-complete report', 'Shortfall funding plan'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 15,
    sectionLabel: 'SECTION 03 – FINANCIAL OVERVIEW & PRODUCTION PERFORMANCE',
    title: 'Project-Wise Financial Summary Matrix',
    questionText:
      'Could you provide a project-wise financial summary showing approved all-in budget, actual expenditure to date, remaining estimated cost, committed but unpaid costs, funding received, outstanding receivables and estimated final cost?',
    expectedDataPoints: [
      'Approved all-in budget & spend to date',
      'Remaining cost & committed unpaid costs',
      'Funding received, receivables & est. final cost',
    ],
    canonicalFieldPaths: [
      'operating_track_record.shoot_progress_pct',
      'financials.historical.annual_revenue_inr',
      'financials.project_cost_summary',
    ],
    suggestedEvidence: ['Project-wise cost & cash-flow ledger', 'Receivables/payables schedules'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },

  // SECTION 04 – INVESTMENT REQUIREMENTS & TERMS
  {
    num: 16,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS & TERMS',
    title: 'Total Capital Sought & Milestone Minimum',
    questionText:
      'What total investment are you seeking, and what is the minimum amount required to reach the next defined milestone?',
    expectedDataPoints: [
      'Total external capital target (INR)',
      'Minimum tranche for next milestone',
    ],
    canonicalFieldPaths: [
      'capital_target',
      'arrangement_details.capital_and_valuation.minimum_milestone_capital',
      'ticket_min',
      'ticket_max',
    ],
    suggestedEvidence: ['Funding proposal', 'Milestone tranche breakdown'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 17,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS & TERMS',
    title: 'Investment Scope: Company, Slate or Single Project',
    questionText:
      'Is the investment intended for the company as a whole, a slate of productions or one specific film or project?',
    expectedDataPoints: [
      'Investment ring-fencing (company / slate / SPV project)',
    ],
    canonicalFieldPaths: [
      'arrangement_details.investment_scope',
      'venture_story.use_of_funds',
    ],
    suggestedEvidence: ['SPV / corporate investment structure note'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 18,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS & TERMS',
    title: 'Fund Allocation Across Production Phases',
    questionText:
      'How will the funds be allocated across development, production, post-production, marketing, publicity, distribution and release? Please provide an amount or percentage for each major category.',
    expectedDataPoints: [
      'Allocation across dev, prod, post, marketing & release',
      'Amount or % per category',
    ],
    canonicalFieldPaths: [
      'venture_story.use_of_funds',
      'arrangement_details.capital_and_valuation.capital_allocation_items',
    ],
    suggestedEvidence: ['Use-of-funds schedule'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 19,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS & TERMS',
    title: 'Proposed Investment Arrangement',
    questionText:
      'What investment arrangement would you consider – company equity, project-level investment, debt funding, revenue sharing or another structure?',
    expectedDataPoints: [
      'Arrangement structure (equity / project / debt / rev-share)',
    ],
    canonicalFieldPaths: [
      'proposed_arrangement',
      'arrangement_details.structure_code',
    ],
    suggestedEvidence: ['Proposed term sheet / structure summary'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 20,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS & TERMS',
    title: 'Target Return, Tenure & Recoupment Terms',
    questionText:
      'What return, investment period and recoupment structure are you proposing? Please explain the assumptions behind any target return or revenue projection.',
    expectedDataPoints: [
      'Target return / recoupment structure',
      'Investment period & key return assumptions',
    ],
    canonicalFieldPaths: [
      'arrangement_details.returns.proposed_return_pct',
      'arrangement_details.returns.tenure_months',
      'arrangement_details.returns.repayment_waterfall',
    ],
    suggestedEvidence: ['Proposed recoupment & return model', 'Projection assumptions sheet'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 21,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS & TERMS',
    title: 'Prior Fundraising & Repayment Track Record',
    questionText:
      'Have you previously raised funds from investors, studios, distributors, broadcasters, streaming platforms or financial institutions? If so, what were the amounts, structures and repayment or recoupment outcomes?',
    expectedDataPoints: [
      'Prior funding sources & amounts',
      'Prior deal structures & repayment/recoupment outcomes',
    ],
    canonicalFieldPaths: [
      'operating_track_record.prior_fundraising_history',
      'financials.historical.existing_capital_invested_inr',
    ],
    suggestedEvidence: ['Historical funding & recoupment records', 'Studio / distributor payment confirmations'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 22,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS & TERMS',
    title: 'Company/Project Valuation & Ownership Offer',
    questionText:
      'What valuation are you proposing for the company or project, how was it determined, and what equity or revenue participation would be offered, if applicable?',
    expectedDataPoints: [
      'Proposed valuation & methodology',
      'Equity or revenue participation % offered',
    ],
    canonicalFieldPaths: [
      'arrangement_details.capital_and_valuation.valuation_inr',
      'arrangement_details.capital_and_valuation.equity_offered_pct',
    ],
    suggestedEvidence: ['Valuation support note', 'Shareholding / revenue participation table'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 23,
    sectionLabel: 'SECTION 04 – INVESTMENT REQUIREMENTS & TERMS',
    title: 'Downside Protection, Security & Recovery Sources',
    questionText:
      'What contractual arrangements or revenue sources would support investor recovery if the production is delayed, underperforms or earns less than its projected revenue? Please describe the proposed downside scenario and any security or collateral, if applicable.',
    expectedDataPoints: [
      'Downside contractual recovery mechanisms',
      'Guaranteed non-theatrical floors or collateral security',
    ],
    canonicalFieldPaths: [
      'arrangement_details.security_and_collateral',
      'venture_story.governance_risk_exit.escrow_and_safeguards',
    ],
    suggestedEvidence: ['Downside stress scenario', 'Escrow / guarantee / collateral documentation'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },

  // SECTION 05 – COMPANY OWNERSHIP & EXISTING RIGHTS
  {
    num: 24,
    sectionLabel: 'SECTION 05 – COMPANY OWNERSHIP & EXISTING RIGHTS',
    title: 'Cap Table, Co-Producers & Prior Participation Rights',
    questionText:
      "Could you share the company's ownership structure and identify existing shareholders, investors, co-producers and any parties holding financial participation, profit-sharing or approval rights? Please also identify any restrictions, preferential rights, existing pledges or prior commitments that could affect a new investor's ownership, economic participation or exit.",
    expectedDataPoints: [
      'Shareholders, co-producers & profit participants',
      'Preferential rights, pledges or exit restrictions',
    ],
    canonicalFieldPaths: [
      'continuity_plan.founder_governance.founder_ownership_pct',
      'venture_story.governance_risk_exit.shareholder_rights_and_pledges',
    ],
    suggestedEvidence: ['Shareholding pattern / cap table', 'Co-production & investor agreements'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },

  // SECTION 06 – INTELLECTUAL PROPERTY, RIGHTS & LEGAL DUE DILIGENCE
  {
    num: 25,
    sectionLabel: 'SECTION 06 – INTELLECTUAL PROPERTY, RIGHTS & LEGAL DUE DILIGENCE',
    title: 'Underlying Story, Script & IP Ownership',
    questionText:
      'Does your company own or control the underlying story, screenplay, format, music, footage and other intellectual property required for each production? If rights are licensed or acquired, what are the key terms, territories and duration?',
    expectedDataPoints: [
      'Chain-of-title ownership (story, script, music)',
      'Licensed IP terms, territories & duration',
    ],
    canonicalFieldPaths: [
      'diligence_brief.film_production_details.chain_of_title',
      'venture_story.governance_risk_exit.ip_and_title_clearance',
    ],
    suggestedEvidence: ['Copyright & chain-of-title records', 'Option / assignment agreements'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 26,
    sectionLabel: 'SECTION 06 – INTELLECTUAL PROPERTY, RIGHTS & LEGAL DUE DILIGENCE',
    title: 'Talent, Music & Third-Party Rights Agreements',
    questionText:
      'Are signed agreements and permissions in place for scripts, underlying literary works, writers, directors, performers, music, locations, archival material, artwork and other third-party content?',
    expectedDataPoints: [
      'Signed writer, director & performer contracts',
      'Music, location, archival & third-party NOCs',
    ],
    canonicalFieldPaths: [
      'custom_answers.talent_rights_clearances',
      'venture_story.governance_risk_exit.legal_agreements_status',
    ],
    suggestedEvidence: ['Writer & talent agreements', 'Music & footage licences'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 27,
    sectionLabel: 'SECTION 06 – INTELLECTUAL PROPERTY, RIGHTS & LEGAL DUE DILIGENCE',
    title: 'Ongoing Legal Disputes & Regulatory Issues',
    questionText:
      'Are there any ongoing legal disputes, rights claims, contract disagreements, regulatory issues or other matters that could affect the company or any production?',
    expectedDataPoints: [
      'Active legal disputes or rights claims',
      'Contract or regulatory proceedings',
    ],
    canonicalFieldPaths: [
      'venture_story.governance_risk_exit.legal_disputes',
      'venture_story.risks_and_dependencies',
    ],
    suggestedEvidence: ['Litigation / dispute declaration', 'Legal counsel status letter'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 28,
    sectionLabel: 'SECTION 06 – INTELLECTUAL PROPERTY, RIGHTS & LEGAL DUE DILIGENCE',
    title: 'Pre-Sold, Licensed & Pledged Territory Rights',
    questionText:
      'Have any theatrical, streaming, broadcast, sales-agent or territory rights already been licensed, sold, pledged or committed? Please identify the rights, territories, platforms, term, exclusivity and any restrictions.',
    expectedDataPoints: [
      'Committed rights (theatrical / OTT / TV / sales)',
      'Territories, platforms, term, exclusivity & restrictions',
    ],
    canonicalFieldPaths: [
      'operating_track_record.rights_pre_sold',
      'diligence_brief.film_production_details.rights_monetization',
    ],
    suggestedEvidence: ['Territory & rights encumbrance schedule', 'Existing distribution / pledge contracts'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 29,
    sectionLabel: 'SECTION 06 – INTELLECTUAL PROPERTY, RIGHTS & LEGAL DUE DILIGENCE',
    title: 'Clearances, Certification & Release Permits',
    questionText:
      'Are there any outstanding clearances, certification requirements, permits, insurance requirements or other regulatory matters that could delay completion or release? Please identify the current status and expected resolution.',
    expectedDataPoints: [
      'CBFC / censor certification & shoot permits',
      'Outstanding clearances & resolution timeline',
    ],
    canonicalFieldPaths: [
      'venture_story.governance_risk_exit.statutory_permits',
      'venture_story.risks_and_dependencies',
    ],
    suggestedEvidence: ['Clearances & shoot permit copies', 'Censor / regulatory checklist'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },

  // SECTION 07 – TALENT, PRODUCTION PLAN & COMMERCIAL READINESS
  {
    num: 30,
    sectionLabel: 'SECTION 07 – TALENT, PRODUCTION PLAN & COMMERCIAL READINESS',
    title: 'Confirmed Creative Leadership & Key Cast',
    questionText:
      'Who are the confirmed director, lead cast, producers and other key creative or production personnel for each project, and which roles are still being finalised?',
    expectedDataPoints: [
      'Confirmed director, lead cast & producers',
      'Key creative/crew roles still open',
    ],
    canonicalFieldPaths: [
      'custom_answers.director_cast_status',
      'diligence_brief.film_production_details.creative_leadership',
    ],
    suggestedEvidence: ['Confirmed cast & crew roster', 'Key crew engagement letters'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 31,
    sectionLabel: 'SECTION 07 – TALENT, PRODUCTION PLAN & COMMERCIAL READINESS',
    title: 'Talent Agreements & Scheduling Dependencies',
    questionText:
      'Have agreements been signed with key cast, crew and production partners? Are there any availability, scheduling or contractual dependencies that could affect the production timeline?',
    expectedDataPoints: [
      'Signed cast/crew agreement status',
      'Date lock / scheduling dependencies',
    ],
    canonicalFieldPaths: [
      'custom_answers.cast_crew_contracts_status',
      'venture_story.risks_and_dependencies',
    ],
    suggestedEvidence: ['Cast & crew date-lock schedule', 'Production partner agreements'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 32,
    sectionLabel: 'SECTION 07 – TALENT, PRODUCTION PLAN & COMMERCIAL READINESS',
    title: 'Production Schedule & Historical Delay Causes',
    questionText:
      'What are the planned production start, principal photography completion, post-production completion and intended release dates? Have any previous productions experienced significant delays or cost overruns, and what were the causes?',
    expectedDataPoints: [
      'Start, shoot wrap, post wrap & release dates',
      'Past production delays/overruns & root causes',
    ],
    canonicalFieldPaths: [
      'growth_plan.milestones',
      'operating_track_record.schedule_track_record',
    ],
    suggestedEvidence: ['Master production schedule', 'Past shoot variance summary'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 33,
    sectionLabel: 'SECTION 07 – TALENT, PRODUCTION PLAN & COMMERCIAL READINESS',
    title: 'Commercial Demand Evidence vs Internal Estimates',
    questionText:
      "What evidence supports the project's expected audience demand and commercial potential, such as comparable released productions, audience research, pre-sales, distributor feedback or platform interest? Please distinguish documented evidence from internal estimates.",
    expectedDataPoints: [
      'Comparable comps, pre-sales & platform feedback',
      'Documented demand evidence vs internal estimates',
    ],
    canonicalFieldPaths: [
      'venture_story.market_and_demand_analysis',
      'custom_answers.founder_evidence.claims',
    ],
    suggestedEvidence: ['Platform interest emails / LOIs', 'Comparable box-office benchmarks'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 34,
    sectionLabel: 'SECTION 07 – TALENT, PRODUCTION PLAN & COMMERCIAL READINESS',
    title: 'Production Insurance & Coverage Gaps',
    questionText:
      'Have you obtained production insurance and other relevant coverage? If so, what key risks and periods are covered, and are there any material exclusions or coverage gaps?',
    expectedDataPoints: [
      'Production / E&O insurance coverage & periods',
      'Material exclusions or gaps',
    ],
    canonicalFieldPaths: [
      'venture_story.governance_risk_exit.insurance_coverage',
    ],
    suggestedEvidence: ['Insurance certificates & policy summaries'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },

  // SECTION 08 – DISTRIBUTION, REVENUE & PROJECT ECONOMICS
  {
    num: 35,
    sectionLabel: 'SECTION 08 – DISTRIBUTION, REVENUE & PROJECT ECONOMICS',
    title: 'Revenue Channels Across Release Windows',
    questionText:
      'How does your company expect to generate revenue from each production, for example through theatrical release, streaming or OTT licensing, television broadcast, international sales, music or other licensing, sponsorships or ancillary rights?',
    expectedDataPoints: [
      'Theatrical, OTT, satellite TV, music & intl sales',
      'Brand sponsorships & ancillary licensing',
    ],
    canonicalFieldPaths: [
      'venture_story.revenue_model',
      'diligence_brief.film_production_details.rights_monetization',
    ],
    suggestedEvidence: ['Window-wise revenue plan'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
  {
    num: 36,
    sectionLabel: 'SECTION 08 – DISTRIBUTION, REVENUE & PROJECT ECONOMICS',
    title: 'Signed Distribution Deals vs Offers & LOIs',
    questionText:
      'Please distinguish signed distribution or licensing agreements from formal offers, letters of intent and informal discussions with distributors, streaming platforms, broadcasters, sales agents, exhibitors or sponsors. For each, indicate the status, expected value, territory, rights, term and any conditions still outstanding.',
    expectedDataPoints: [
      'Signed contracts vs LOIs vs informal talks',
      'Expected value, territory, rights, term & CPs',
    ],
    canonicalFieldPaths: [
      'operating_track_record.contracted_recovery_inr',
      'operating_track_record.rights_pre_sold',
    ],
    suggestedEvidence: ['Signed distribution / licensing agreements', 'Formal offers & LOIs'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 37,
    sectionLabel: 'SECTION 08 – DISTRIBUTION, REVENUE & PROJECT ECONOMICS',
    title: 'Revenue Scenarios & Distribution Deductions',
    questionText:
      'What are the estimated revenue scenarios for each project (for example, conservative, base and optimistic), and what assumptions support them? Please identify expected deductions such as distributor fees, exhibitor shares, taxes, marketing recoupment and other costs before amounts reach the producer or investors.',
    expectedDataPoints: [
      'Conservative / base / optimistic revenue scenarios',
      'Exhibitor share, distributor fees, taxes & P&A recoupment',
    ],
    canonicalFieldPaths: [
      'financials.projections',
      'growth_plan.revenue_scenarios',
    ],
    suggestedEvidence: ['Scenario financial model with net-to-producer waterfall'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 38,
    sectionLabel: 'SECTION 08 – DISTRIBUTION, REVENUE & PROJECT ECONOMICS',
    title: 'Collection, Audit & Recoupment Priority Waterfall',
    questionText:
      'How will revenue be collected, reported and audited, and what is the proposed order of payment among distribution expenses, financiers, investors, producers and other profit participants?',
    expectedDataPoints: [
      'Collection account / audit mechanism',
      'Payment priority waterfall across participants',
    ],
    canonicalFieldPaths: [
      'arrangement_details.returns.repayment_waterfall',
      'venture_story.governance_risk_exit.escrow_and_safeguards',
    ],
    suggestedEvidence: ['Collection & recoupment waterfall schedule', 'Escrow / audit clause draft'],
    defaultVisibility: 'INVESTOR_POST_CONSENT',
  },
  {
    num: 39,
    sectionLabel: 'SECTION 08 – DISTRIBUTION, REVENUE & PROJECT ECONOMICS',
    title: 'Capital Deployment Timeline & Revenue Commencement',
    questionText:
      'Within what timeframe do you expect to deploy the proposed investment, complete key production and release milestones, and begin receiving revenue? What are the key dependencies that could change this timeline?',
    expectedDataPoints: [
      'Investment deployment & milestone timeline',
      'First revenue receipt window & key dependencies',
    ],
    canonicalFieldPaths: [
      'growth_plan.milestones',
      'arrangement_details.returns.tenure_months',
    ],
    suggestedEvidence: ['Deployment & release cash-flow calendar'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },

  // SECTION 09 – DOCUMENTATION & VERIFICATION
  {
    num: 40,
    sectionLabel: 'SECTION 09 – DOCUMENTATION & VERIFICATION',
    title: 'Due Diligence Cooperation & Document Readiness',
    questionText:
      'Would you be comfortable sharing relevant company, financial, production, intellectual property, talent and distribution documents, and cooperating with independent financial, legal and film-industry professionals as part of our verification process?',
    expectedDataPoints: [
      'Document sharing readiness (company, IP, financial, talent)',
      'Consent for independent financial, legal & industry verification',
    ],
    canonicalFieldPaths: [
      'missing_information',
      'custom_answers.founder_evidence.claims',
      'diligence_brief.verification_consent',
    ],
    suggestedEvidence: ['Signed diligence cooperation consent', 'Initial dataroom index'],
    defaultVisibility: 'INVESTOR_PRE_CONSENT',
  },
];

export const FILM_PRODUCTION_SUPPORTING_DOCUMENTS: string[] = [
  'Company & founder: Company registration and ownership details, director information, founder profile and relevant production track record.',
  'Financial: Financial statements, management accounts, production-wise all-in budgets, cost reports, cash-flow forecasts, funding records, loan details and receivables/payables schedules.',
  'Production & projects: Pitch deck, synopsis or script where appropriate, production schedule, budget breakdown, status reports, completed-work samples or links, and key cast/crew details.',
  'Rights & legal: Copyright and chain-of-title records, option or assignment agreements, writer and talent agreements, music and footage licences, co-production agreements, clearances and relevant permits.',
  'Distribution & commercial: Signed distribution or licensing agreements, formal offers, letters of intent, sales-agent or platform correspondence, territory and rights schedules, and revenue statements.',
  'Insurance & investment: Relevant insurance certificates and policy summaries, funding proposal, use-of-funds schedule, valuation support, existing investment arrangements and proposed investment/recoupment terms.',
];

export function buildFilmProductionPdfTemplate(
  conditionalQuestions: TemplateQuestion[],
): MeetingTemplate {
  return {
    id: 'TPL-V2-FILM-40',
    version: 2,
    name: 'Film Production & Entertainment — Founder Questionnaire',
    applicableIndustry: 'Film Production',
    meetingStage: 'Full 40-Question Assessment',
    suggestedDuration: '60 mins',
    description:
      'Complete 40-question Ottobon Ventures questionnaire for the Film Production & Entertainment sector covering Founder & Company Background, Production Portfolio, Financial Performance, Investment Terms, Company Ownership, IP & Legal Due Diligence, Talent & Commercial Readiness, Distribution & Project Economics, and Verification.',
    guardrails: [
      'Accept audio recordings, voice notes, pitch decks, budgets, scripts, rights records, or transcripts.',
      'Separate confirmed pre-sales, signed distribution agreements, and LOIs from internal projections.',
      'Mark unavailable items explicitly as unavailable or not applicable; never fabricate financial or rights data.',
      'Keep raw scripts, personal talent contracts, and legal disputes restricted until authorized post-consent.',
    ],
    researchReferences: [
      {
        title: 'Ottobon Ventures — Film Production & Entertainment Sector — Digital Founder Information Questionnaire (Pages 1–5)',
        organization: 'Ottobon Ventures',
        url: 'https://www.wipo.int/web-publications/rights-clearance-a-guide-for-independent-filmmakers/en/2-rights-clearance-from-idea-to-distribution.html',
        applicabilityNote: 'Authoritative 9-section, 40-question film production diligence & investment evaluation guide supplied by Ottobon Ventures.',
      },
    ],
    supportingDocuments: FILM_PRODUCTION_SUPPORTING_DOCUMENTS,
    questions: FILM_PDF_SPECS.map((spec) => ({
      templateId: 'TPL-V2-FILM-40',
      templateVersion: 2,
      questionId: `Q${String(spec.num).padStart(2, '0')}`,
      questionNumber: spec.num,
      questionScope: 'INDUSTRY_SPECIFIC',
      sectionLabel: spec.sectionLabel,
      questionTitle: spec.title,
      questionText: spec.questionText,
      expectedDataPoints: spec.expectedDataPoints,
      canonicalFieldPaths: spec.canonicalFieldPaths,
      applicableIndustry: 'Film Production',
      applicableArrangement: 'ALL',
      suggestedEvidence: spec.suggestedEvidence,
      defaultVisibility: spec.defaultVisibility,
      enabled: true,
    })),
    conditionalQuestions,
  };
}

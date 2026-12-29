import type { VentureDetail } from '../../../../shared/types';

const BASE_ENVELOPE = {
  currency: 'INR',
  created_at: '2026-01-10T00:00:00Z',
  version: 1,
  calculated_metrics: {
    schema_version: '2.0',
    metrics: {},
  },
};

export const SEED_VENTURE_FILM: VentureDetail = {
  ...BASE_ENVELOPE,
  id: 'ven-film-01',
  founder_id: 'usr-founder-film',
  founder_name: 'Raghavendra Rao',
  founder_identity_visible: true,
  founder_title: 'Managing Producer & Director',
  company_name: "Vayuputra Productions - 'Garuda'",
  tag_line: 'Pan-Indian mythological action feature film seeking fractional equity co-producers.',
  business_context:
    'A high-concept mythological fantasy action film budgeted at ₹12 Cr. Seeking ₹6 Cr through 24 fractional equity units (₹25 Lakhs per unit) with tiered producer screen credits, top-tier technical crew (Hanu-Man DOP, Sam CS), and structured OTT recovery.',
  sector: 'Film / Entertainment',
  location: 'Hyderabad & Bengaluru',
  stage: 'Pre-Production / Casting Locked',
  capital_target: 60000000,
  ticket_min: 2500000,
  ticket_max: 20000000,
  capital_structures: ['Fractional Equity Units', 'Profit Participation', 'Tiered Producer Credits'],
  hero_image_url:
    'https://images.unsplash.com/photo-1485846234645-a62644f84728?auto=format&fit=crop&w=1200&q=80',
  gallery_urls: [
    'https://images.unsplash.com/photo-1485846234645-a62644f84728?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1536440136628-849c177e76a1?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1518173946687-a4c8892bbd9f?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1478760329108-5c3ed9d495a0?auto=format&fit=crop&w=1200&q=80',
  ],
  verification_status: 'PARTIALLY_VERIFIED',
  proposed_arrangement: 'FRACTIONAL_EQUITY_UNITS',
  arrangement_details: {
    structure_name: 'Fractional Equity Participation with Screen Credits',
    total_budget: 120000000,
    capital_sought: 60000000,
    unit_price: 2500000,
    total_units: 24,
    calculated_budget_contribution: '50.0% of ₹12 Cr total production budget',
    calculation_note:
      '50% funding contribution does NOT equate to 50% film IP ownership. Net theatrical & OTT profit split is 60% to investor pool until 100% capital recoupment, then 40% parity.',
    credit_tiers: [
      {
        tier: 'Associate Producer',
        min_investment: '₹25 Lakhs (1 Unit)',
        perks: 'Title credit, premiere passes, audio launch invite',
      },
      {
        tier: 'Co-Producer',
        min_investment: '₹50 Lakhs (2 Units)',
        perks: 'Separate title card, trailer launch on-stage, promotional attribution',
      },
      {
        tier: 'Presents / Special Partner',
        min_investment: '₹1 Crore (4 Units)',
        perks: 'Top-billed presentation credit on posters & digital assets',
      },
      {
        tier: 'Producer',
        min_investment: '₹2 Crores (8 Units)',
        perks: 'Main title producer billing alongside lead studio',
      },
    ],
    waterfall_recovery_order:
      '1. P&A costs -> 2. Investor Principal Recoupment (First Out) -> 3. Talent Backend Pool -> 4. Equity Profit Split',
  },
  operating_track_record: {
    past_projects: '2 Feature Films delivered (2021 & 2023), cumulative theatrical gross ₹42 Cr',
    declared_box_office_multipliers: '5x to 7x for comparable category films (Hanu-Man, Karthikeya 2)',
    declared_box_office_label: 'Historical Industry Benchmark (Not a Guaranteed Return)',
    distribution_loi:
      'Non-binding Letter of Intent received from 2 regional distributors for Nizam & Ceeded territories',
  },
  growth_plan: {
    theatrical_release_window: 'Q4 2027 (Diwali Festival Window)',
    satellite_ott_strategy:
      'Direct-to-digital pre-sale talks initiated with Zee5 & Prime Video post-first look teaser',
    music_rights_valuation:
      'Projected ₹2.5 Cr audio/music rights recovery backed by Sam CS composition deal',
  },
  due_diligence_findings: {
    crew_credentials: {
      status: 'VERIFIED',
      finding: 'Cinematographer Shivendra (Hanu-Man) and Composer Sam CS formally contracted under signed agreements.',
    },
    script_ip_copyright: {
      status: 'VERIFIED',
      finding: 'Script registered with Screenwriters Association (SWA); no prior encumbrances or title claims.',
    },
    budget_breakdown: {
      status: 'SUPPORTED',
      finding: 'Itemized ₹12 Cr production budget validated against standard industry line-item rates.',
    },
    comparable_multipliers: {
      status: 'UNRESOLVED_CHECK',
      finding:
        '5x–7x multipliers are historical peer comparisons. Exact recovery depends entirely on theatrical footfalls and OTT contract pricing.',
    },
    talent_binding: {
      status: 'PARTLY_VERIFIED',
      finding: 'Lead protagonist MOU signed with scheduling dates locked for July-October production schedule.',
    },
  },
  missing_information: [
    'Final binding Long-Form Agreement for Hindi dubbing satellite rights.',
    'Independent completion bond insurance quotation.',
  ],
  venture_story: {
    venture_overview:
      "Mythological action thriller 'Garuda' produced by Vayuputra Productions, Hyderabad. Pre-production locked with Hanu-Man DOP and Sam CS as music director.",
    current_position:
      'Script locked, primary cast signed, visual effects pre-visualization completed for 18 core action sequences.',
    opportunity:
      'Pan-Indian demand for visual folklore spectacles following the ₹300 Cr+ box office benchmarks of Hanu-Man and Kantara.',
    capital_requirement:
      '₹6.00 Crores external financing against ₹12.00 Crores total budget (₹6.00 Cr promoter commitment and vendor deferrals in place).',
    use_of_capital:
      'Production shooting schedule (₹3.8 Cr), VFX & CGI pipeline (₹1.8 Cr), Sound design & post-production (₹40 L).',
    investment_proposal:
      '24 fractional equity units at ₹25 Lakhs/unit. 100% first-dollar principal recoupment priority from OTT and satellite pre-sales, followed by 40% net theatrical profit share.',
    execution_capability:
      'Production house with 2 profitable regional releases, veteran VFX supervisors from Baahubali and Hanu-Man.',
    risks_and_dependencies:
      'Release window competition, VFX schedule overruns, and censor certification clearance.',
    investor_participation:
      'Tiered screen credits (Associate to Main Producer), quarterly audited line-item expense ledger, private screening access.',
    evidence_and_next_steps:
      'Script copyright and crew contracts verified. Platform review desk ready to facilitate intro upon proof of funds.',
  },
  traction_metrics: [
    { label: 'Total Budget', value: '₹12.00 Cr', period: 'Production', status: 'BUDGET_LOCKED' },
    { label: 'Capital Sought', value: '₹6.00 Cr', period: '24 Units', status: 'FRACTIONAL_EQUITY' },
    { label: 'Unit Size', value: '₹25.00 Lakhs', period: 'Per Unit', status: 'VERIFIED' },
    { label: 'Peer Multiplier', value: '5x – 7x', period: 'Historical Comparison', status: 'BENCHMARK_ONLY' },
  ],
  diligence_brief: {
    business_model: {
      title: 'Theatrical & Digital Waterfall',
      status: 'SUPPORTED',
      description:
        'Multi-stream revenue from Digital OTT, Theatrical Box Office, Satellite broadcast, Music streaming, and Hindi dubbing rights.',
    },
    questions_for_founder: [
      'What happens if VFX post-production delays the release past the Diwali window?',
      'Is there an escrow account for investor funds released against milestone shoot schedules?',
    ],
  },
  custom_answers: { business_type: 'FILM_ENTERTAINMENT', proposed_arrangement: 'FRACTIONAL_EQUITY_UNITS' },
};

export const SEED_VENTURE_SHOE: VentureDetail = {
  ...BASE_ENVELOPE,
  id: 'ven-shoe-02',
  founder_id: 'usr-founder-shoe',
  founder_name: 'Vikramaditya Sahni',
  founder_identity_visible: true,
  founder_title: 'Chief Executive & Founder',
  company_name: 'StrideCraft Footwear (Aethel Brand)',
  tag_line:
    'Established footwear manufacturer scaling D2C athletic line via zero-upfront-fee celebrity revenue-share.',
  business_context:
    'An active shoe manufacturer with a 35,000 pairs/month automated plant in Agra/Noida. Seeking ₹3 Cr growth capital to scale a high-margin athletic line co-branded with a top Indian celebrity on a zero-upfront-fee, 7% revenue-share model.',
  sector: 'Manufacturing / Consumer Brand',
  location: 'Noida & Gurugram',
  stage: 'Operating & Scaling (Plant Active)',
  capital_target: 30000000,
  ticket_min: 5000000,
  ticket_max: 30000000,
  capital_structures: ['Growth Equity', 'Mezzanine Debt', 'Revenue Share Hybrid'],
  hero_image_url:
    'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=1200&q=80',
  gallery_urls: [
    'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1556906781-9a412961c28c?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1460353581641-37baddab0fa2?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1595950653106-6c9ebd614d3a?auto=format&fit=crop&w=1200&q=80',
  ],
  verification_status: 'PARTIALLY_VERIFIED',
  proposed_arrangement: 'GROWTH_EQUITY_WITH_REV_SHARE',
  arrangement_details: {
    structure_name: 'Growth Capital for Celebrity D2C Scaling',
    requested_amount: 30000000,
    proposed_equity_offered: '12.5% to 15.0%',
    celebrity_partnership_model:
      'Zero upfront endorsement fee; celebrity receives 7.0% royalty on net sales plus 3.0% phantom equity.',
    calculated_margin_impact:
      'At ₹2,400 retail price (cost of goods ₹780), 7% celebrity share equals ₹168/pair. Gross margin remains healthy at 58.5% post-royalty.',
    returns_buffer: '12% return and refund allowance factored into operational cash flow model.',
  },
  operating_track_record: {
    factory_capacity: '35,000 pairs/month automated injection moulding plant',
    current_utilization: '62% (21,700 pairs/month OEM production for Bata & Metro)',
    historical_monthly_revenue: '₹78.50 Lakhs average monthly revenue across FY24',
    ebitda_margin: '14.2% on B2B contract manufacturing',
  },
  growth_plan: {
    d2c_expansion_target: '50,000 pairs/year of Aethel branded sneakers sold at ₹2,499 average selling price',
    projected_revenue_fy26: '₹18.50 Crores with D2C contributing 65% of gross profit',
  },
  due_diligence_findings: {
    manufacturing_assets: {
      status: 'VERIFIED',
      finding: 'Factory premises and machinery inspected. Unencumbered plant equipment valued at ₹4.2 Cr.',
    },
    financial_statements: {
      status: 'VERIFIED',
      finding: 'FY23 and FY24 audited balance sheets and GST filings match declared revenue records.',
    },
    celebrity_talent_binding: {
      status: 'UNRESOLVED_CHECK',
      finding:
        'Celebrity agency term sheet agreed in principle, but formal binding contract has NOT yet been executed. Investor must clarify talent campaign obligations.',
    },
    returns_and_logistics_impact: {
      status: 'SUPPORTED',
      finding:
        'Reverse logistics contract terms with Delhivery and BlueDart provide clear unit economics on D2C returns.',
    },
  },
  missing_information: [
    'Countersigned formal agreement with celebrity management agency.',
    'Detailed SKU-level packaging and mould tooling quotes for Aethel runner line.',
  ],
  venture_story: {
    venture_overview:
      'StrideCraft Footwear is an established ISO-certified shoe manufacturing plant in Noida expanding from OEM contract production into high-margin branded D2C.',
    current_position:
      'Operating profitably with ₹9.4 Cr annual OEM turnover, 35,000 pairs/month capacity, and 45 corporate retail accounts.',
    opportunity:
      'Rapidly expanding Indian premium athleisure sneaker market, targeting the ₹2,000–₹3,500 sweet spot dominated by overpriced imports.',
    capital_requirement:
      '₹3.00 Crores growth capital (₹1.2 Cr raw material inventory, ₹1.0 Cr launch marketing, ₹80 L tooling and working capital).',
    use_of_capital:
      'Raw materials bulk sourcing for 60,000 pairs, digital launch campaign, and D2C fulfillment warehousing.',
    investment_proposal: '14% equity in StrideCraft Brand subsidiary or 18% coupon mezzanine debt with 3% revenue kicker.',
    execution_capability:
      '25 years of leather and polymer manufacturing experience with supply contracts for major national brands.',
    risks_and_dependencies:
      'Celebrity availability for quarterly photo shoots, customer return rate volatility, and online customer acquisition costs (CAC).',
    investor_participation:
      'Board observer seat, quarterly audited inventory reconciliations, veto rights on further equity dilution.',
    evidence_and_next_steps:
      'Factory deed and audited GST returns verified. Reviewer awaiting signed talent agreement to approve investor introductions.',
  },
  traction_metrics: [
    { label: 'Annual Revenue', value: '₹9.40 Cr', period: 'FY24 Audited', status: 'VERIFIED' },
    { label: 'Plant Capacity', value: '35,000 Pairs/mo', period: 'Rated Capacity', status: 'VERIFIED' },
    { label: 'Gross Margin', value: '58.5%', period: 'D2C Post-Royalty', status: 'CALCULATED' },
    { label: 'Talent Contract', value: 'Term Sheet Stage', period: 'Agency Review', status: 'PENDING_VERIFICATION' },
  ],
  diligence_brief: {
    business_model: {
      title: 'Direct-to-Consumer + Retail Wholesale',
      status: 'SUPPORTED',
      description: 'Blended model leveraging in-house manufacturing cost advantage to sell online at 55%+ gross margins.',
    },
    questions_for_founder: [
      'What are the minimum sales guarantees demanded by the celebrity agency?',
      'What is the clawback mechanism if the talent faces public reputational risks?',
    ],
  },
  custom_answers: { business_type: 'MANUFACTURING_CONSUMER', proposed_arrangement: 'EQUITY_REVENUE_SHARE' },
};

export const SEED_VENTURE_DEBT: VentureDetail = {
  ...BASE_ENVELOPE,
  id: 'ven-debt-03',
  founder_id: 'usr-founder-debt',
  founder_name: 'Suresh Chandra Patra',
  founder_identity_visible: true,
  founder_title: 'Managing Director',
  company_name: 'Apex Precision Engineering',
  tag_line:
    'High-precision CNC component supplier seeking ₹25 Lakhs secured debt at 18% return backed by 3 BHK flat.',
  business_context:
    'An aerospace and defense tooling supplier in Peenya Industrial Area, Bengaluru. Seeking a ₹25 Lakh working capital loan for 18 months at 18% annual return to execute a confirmed HAL defense supply contract, secured by first charge against a 3 BHK flat (Valuation ₹1.15 Cr).',
  sector: 'Manufacturing / Industrial',
  location: 'Peenya, Bengaluru',
  stage: 'Operating Business (12 Years Track Record)',
  capital_target: 2500000,
  ticket_min: 1000000,
  ticket_max: 2500000,
  capital_structures: ['Secured Debt / Loan', 'Mortgage-Backed Loan', 'Convertible Debt Option'],
  hero_image_url:
    'https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=1200&q=80',
  gallery_urls: [
    'https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1581092335397-9583fe92d232?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1565043589221-1a6fd9ae45c7?auto=format&fit=crop&w=1200&q=80',
  ],
  verification_status: 'VERIFIED',
  proposed_arrangement: 'SECURED_COLLATERAL_DEBT',
  arrangement_details: {
    structure_name: 'Secured Short-Term Debt with Immovable Collateral',
    loan_amount: 2500000,
    interest_rate: '18.0% per annum',
    calculation_basis: 'Annual simple interest calculated monthly on principal (₹37,500 monthly interest payout).',
    tenure_months: 18,
    total_interest_payable: 675000,
    collateral_offered:
      'First registered mortgage charge on 1,850 sq.ft 3 BHK residential apartment in Indiranagar, Bengaluru.',
    collateral_valuation: 11500000,
    collateral_coverage_ratio: '4.6x Principal Loan Amount (460% collateral cover)',
    equity_conversion_fallback:
      'If principal is not repaid within 18 months, lender holds option to convert debt into 10% equity stake in Apex Precision Engineering.',
  },
  operating_track_record: {
    annual_turnover: '₹3.85 Crores (FY24 GST verified)',
    existing_bank_debt: '₹45 Lakhs working capital overdraft with Canara Bank (Standard asset, zero NPAs)',
    primary_clients: 'Hindustan Aeronautics Limited (HAL), BEML, Dynamatic Technologies',
  },
  growth_plan: {
    confirmed_purchase_orders: '₹68 Lakhs in active purchase orders from defense public sector undertakings',
    repayment_source: 'Designated escrow account mapped to HAL invoice discounting and direct collections',
  },
  due_diligence_findings: {
    collateral_title_deed: {
      status: 'VERIFIED',
      finding:
        'Original title deeds of Indiranagar 3 BHK flat inspected by legal counsel; nil encumbrance certificate (EC) verified for 30 years.',
    },
    property_valuation: {
      status: 'VERIFIED',
      finding: 'Government-approved valuer report confirms distress market value of ₹1.15 Crores (4.6x loan coverage).',
    },
    purchase_orders: {
      status: 'VERIFIED',
      finding: 'Purchase orders PO-HAL-2026-992 and PO-BEML-441 authenticated with defense procurement portal.',
    },
    conversion_mechanics: {
      status: 'SUPPORTED',
      finding: 'Founder board resolution pre-approving mortgage execution and conditional equity conversion in draft agreement.',
    },
  },
  missing_information: [
    "Formal NOC from the apartment owners' residential welfare association for mortgage registration.",
  ],
  venture_story: {
    venture_overview:
      'Apex Precision Engineering has manufactured precision CNC machine components in Peenya, Bengaluru since 2012, supplying aerospace and defense contractors.',
    current_position:
      'Running 6 computerized CNC lathe centers at 85% capacity with unblemished 12-year debt servicing record.',
    opportunity:
      'Execution of a specialized titanium component order for HAL requiring ₹25 Lakhs upfront alloy billets and heat-treatment tooling.',
    capital_requirement: '₹25.00 Lakhs short-term secured debt for raw material procurement.',
    use_of_capital:
      '100% fund deployment into certified titanium alloy billets (₹18 L) and precision cutting inserts (₹7 L).',
    investment_proposal:
      '18% p.a. simple interest paid monthly (₹37,500/month), principal bullet repayment at 18 months, backed by first legal mortgage on ₹1.15 Cr flat.',
    execution_capability: 'ISO 9001:2015 and AS9100D aerospace certified facility with seasoned machinists.',
    risks_and_dependencies:
      'Payment cycle delay from defense PSU (mitigated by 4.6x property collateral cushion).',
    investor_participation:
      'Monthly bank-certified interest remittance, registered mortgage deed, and personal guarantee from founder.',
    evidence_and_next_steps:
      'All property documents, bank statements, and purchase orders verified. Ready for immediate investor introduction and legal escrow.',
  },
  traction_metrics: [
    { label: 'Loan Target', value: '₹25.00 Lakhs', period: '18 Months', status: 'VERIFIED' },
    { label: 'Interest Return', value: '18.0% p.a.', period: 'Monthly Payout', status: 'COMMITTED' },
    { label: 'Collateral Value', value: '₹1.15 Cr', period: '3 BHK Flat', status: '4.6x_COVERAGE' },
    { label: 'Confirmed POs', value: '₹68.00 Lakhs', period: 'HAL & BEML', status: 'VERIFIED' },
  ],
  diligence_brief: {
    business_model: {
      title: 'Direct B2B Defense Supply',
      status: 'VERIFIED',
      description: 'High barrier-to-entry precision engineering with established defense vendor codes.',
    },
    questions_for_founder: [
      'Will the mortgage be registered as an equitable mortgage or registered mortgage with Sub-Registrar?',
    ],
  },
  custom_answers: { business_type: 'MANUFACTURING_DEBT', proposed_arrangement: 'SECURED_DEBT' },
};

export const SEED_VENTURE_LOGISTICS: VentureDetail = {
  ...BASE_ENVELOPE,
  id: 'ven-logistics-04',
  founder_id: 'usr-founder-logistics',
  founder_name: 'Sravani Reddy',
  founder_identity_visible: true,
  founder_title: 'Founder & CEO',
  company_name: 'GramaBlink Hyperlocal Logistics',
  tag_line:
    "Hyperlocal 45-minute delivery network for Tier-3 towns powered by local hubs and DWACRA women's SHGs.",
  business_context:
    "Hyperlocal supply chain and quick delivery network modeled on Blinkit, purpose-built for non-metro Andhra Pradesh & Odisha towns (Vizianagaram, Gajapathinagaram, Bobbili). Utilizing micro-warehouses and DWACRA women's self-help groups for last-mile delivery.",
  sector: 'Logistics / Rural Delivery',
  location: 'Vizianagaram & Bobbili, AP',
  stage: 'Operating Pilot (Expanding to 5 Towns)',
  capital_target: 7500000,
  ticket_min: 1500000,
  ticket_max: 7500000,
  capital_structures: ['Early-Stage Equity', 'Revenue Share', 'Convertible Note'],
  hero_image_url:
    'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=1200&q=80',
  gallery_urls: [
    'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1616401784845-180882ba9ba8?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1578575437130-527eed3abbec?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1580674684081-7617fbf3d745?auto=format&fit=crop&w=1200&q=80',
  ],
  verification_status: 'PARTIALLY_VERIFIED',
  proposed_arrangement: 'EARLY_STAGE_EQUITY',
  arrangement_details: {
    structure_name: 'Pre-Series A Equity for Tier-3 Micro-Hub Network',
    funding_sought: 7500000,
    equity_offered: '15.0% post-money valuation at ₹5.0 Cr cap',
    unit_economics:
      'Average Order Value (AOV) ₹340; Net contribution margin ₹48/order after delivery payout to DWACRA women.',
    hub_model:
      '300 sq.ft leased micro-dark stores near town bus stations stocking 1,200 fast-moving daily essential SKUs.',
    shg_engagement:
      'DWACRA women earn ₹28 per drop within 3 km radius, operating on 2-wheelers or electric cycles.',
  },
  operating_track_record: {
    active_orders: '620 daily orders across Vizianagaram pilot cluster',
    repeat_order_rate: '54% 30-day cohort retention',
    monthly_gmv: '₹63.20 Lakhs gross merchandise value in April 2026',
    active_merchant_tieups: '84 local kiranas and wholesale FMCG stockists integrated',
  },
  growth_plan: {
    geographic_expansion:
      'Opening 6 new micro-hubs across Bobbili, Gajapathinagaram, Salur, Parvathipuram, and Srikakulam',
    projected_daily_orders: '3,000 daily orders within 9 months of hub rollout',
  },
  due_diligence_findings: {
    pilot_traction: {
      status: 'VERIFIED',
      finding: 'Payment gateway and UPI transaction logs confirm 18,000+ completed orders in past 30 days.',
    },
    delivery_economics: {
      status: 'SUPPORTED',
      finding:
        'Calculated delivery cost of ₹28 per drop is sustainable due to compact 3 km cluster density in small towns.',
    },
    dwacra_partnership: {
      status: 'UNRESOLVED_CHECK',
      finding:
        'MOU signed with district federation; however, official bank link verification for direct subsidy transfers is pending approval.',
    },
    tech_stack: {
      status: 'VERIFIED',
      finding:
        'Proprietary Android merchant app and vernacular customer order interface functioning smoothly with offline SMS fallback.',
    },
  },
  missing_information: [
    'Official sanction letter from District Rural Development Agency (DRDA) for state-wide DWACRA federation endorsement.',
  ],
  venture_story: {
    venture_overview:
      'GramaBlink delivers groceries, medicines, and farm inputs within 45 minutes across Tier-3 towns where mainstream quick-commerce does not operate.',
    current_position:
      'Live in Vizianagaram with 620 daily orders, 3 dark stores, 84 partner suppliers, and positive unit economics.',
    opportunity:
      'Over 450 unserved Tier-3 and Tier-4 towns in South India with high smartphone penetration but zero instant delivery access.',
    capital_requirement:
      '₹75.00 Lakhs expansion capital for hub fit-outs, inventory credit lines, and local merchant onboarding.',
    use_of_capital:
      'Dark store inventory float (₹35 L), cold storage freezers & racking (₹20 L), vernacular marketing (₹10 L), working capital (₹10 L).',
    investment_proposal: '15% equity at ₹5 Cr valuation cap with right of first refusal in subsequent Series A round.',
    execution_capability:
      'Founder ex-Delhivery operations manager with deep grassroots relationships with Andhra Pradesh merchant associations.',
    risks_and_dependencies:
      'Monsoon transport delays, inventory shrinkage in perishable fresh items, and fuel price changes.',
    investor_participation:
      'Monthly MIS dashboard, dark store inventory audits, quarterly financial advisory meetings.',
    evidence_and_next_steps:
      'Live order backend verified. Review desk awaiting final DRDA paperwork before clearing investor meetings.',
  },
  traction_metrics: [
    { label: 'Daily Orders', value: '620 Orders/day', period: 'Vizianagaram Hub', status: 'VERIFIED' },
    { label: 'Monthly GMV', value: '₹63.20 Lakhs', period: 'Pilot Run', status: 'VERIFIED' },
    { label: 'Order Margin', value: '₹48.00 / drop', period: 'Unit Contribution', status: 'CALCULATED' },
    { label: 'DWACRA Partners', value: '45 Delivery Agents', period: 'Active Network', status: 'SUPPORTED' },
  ],
  diligence_brief: {
    business_model: {
      title: 'Town Micro-Fulfillment',
      status: 'SUPPORTED',
      description:
        'High-margin hyper-dense town delivery tapping existing retail wholesale margins without burning delivery subsidies.',
    },
    questions_for_founder: ['How do you ensure inventory freshness for fresh vegetables in small town hubs?'],
  },
  custom_answers: { business_type: 'LOGISTICS_RURAL', proposed_arrangement: 'EQUITY_EXPANSION' },
};

export const SEED_VENTURE_HEALTH: VentureDetail = {
  ...BASE_ENVELOPE,
  id: 'ven-health-05',
  founder_id: 'usr-founder-healthcare',
  founder_name: 'Dr. Hariprasad Varma',
  founder_identity_visible: true,
  founder_title: 'Medical Director & Senior Surgeon',
  company_name: 'Varma Multispeciality Care',
  tag_line:
    '120-bed NABH-accredited tertiary surgical hospital seeking ₹5 Cr for 50% equity buyout & Cath Lab expansion.',
  business_context:
    'An operational 120-bed multi-speciality hospital in Bengaluru & Mysuru. Seeking ₹5.0 Cr for a 50% partial equity buyout of a retiring founding partner (₹3.5 Cr) and installation of an advanced digital Cath Lab for cardiac interventions (₹1.5 Cr).',
  sector: 'Healthcare / Hospital',
  location: 'Bengaluru & Mysuru',
  stage: 'Established Hospital (8 Years Operation)',
  capital_target: 50000000,
  ticket_min: 10000000,
  ticket_max: 50000000,
  capital_structures: ['Partial Buyout / Secondary', 'Growth Equity', 'Asset Acquisition'],
  hero_image_url:
    'https://images.unsplash.com/photo-1519494026892-80bbd2d6fd0d?auto=format&fit=crop&w=1200&q=80',
  gallery_urls: [
    'https://images.unsplash.com/photo-1519494026892-80bbd2d6fd0d?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1516549655169-df83a0774514?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1584515979956-d9f6e5d09982?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1538108149393-fbbd81895907?auto=format&fit=crop&w=1200&q=80',
  ],
  verification_status: 'VERIFIED',
  proposed_arrangement: 'PARTIAL_EQUITY_BUYOUT',
  arrangement_details: {
    structure_name: '50% Ownership Acquisition / Secondary Buyout & Expansion',
    total_transaction_size: 50000000,
    buyout_component: '₹3.50 Crores dedicated to purchasing 50% equity stake from retiring co-founder Dr. K.S. Rao.',
    primary_capex_component:
      '₹1.50 Crores injected directly into hospital treasury for GE Innova Digital Cath Lab acquisition.',
    operational_valuation_basis: '1.4x FY24 audited revenue of ₹14.2 Crores (hospital pre-money valuation of ₹10.0 Crores).',
    governance_rights:
      '50% voting rights, joint signatory on capital expenditures above ₹10 Lakhs, 2 out of 4 board seats.',
  },
  operating_track_record: {
    operational_beds: '120 beds across 2 hospital campuses (80 in Bengaluru, 40 in Mysuru)',
    average_occupancy: '72% average annual bed occupancy rate',
    annual_revenue_fy24: '₹14.20 Crores with ₹2.40 Crores EBITDA (16.9% operating margin)',
    empanelment: 'Empanelled with CGHS, ECHS, Star Health, and 18 leading TPA health insurance networks',
  },
  growth_plan: {
    cath_lab_addition:
      'Addition of full-time interventional cardiology unit projected to add ₹4.8 Cr high-margin revenue annually',
    target_occupancy: 'Projected 82% bed occupancy following cardiac emergency triage deployment',
  },
  due_diligence_findings: {
    nabh_accreditation: {
      status: 'VERIFIED',
      finding: 'NABH certification and Clinical Establishment permits active and valid through November 2027.',
    },
    financial_audit: {
      status: 'VERIFIED',
      finding: 'P&L, balance sheets, and tax clearances for FY22, FY23, and FY24 verified by independent chartered accountants.',
    },
    shareholder_buyout_agreement: {
      status: 'SUPPORTED',
      finding: 'Draft Share Purchase Agreement (SPA) executed between continuing founder and exiting partner Dr. Rao.',
    },
    liabilities_check: {
      status: 'SUPPORTED',
      finding: 'Medical equipment lease liabilities of ₹85 Lakhs with Siemens Healthcare are current and fully disclosed.',
    },
  },
  missing_information: [
    'Final clearance certificate from biomedical waste pollution control board for Mysuru expansion wing.',
  ],
  venture_story: {
    venture_overview:
      'Varma Multispeciality Care operates two state-of-the-art hospitals with 120 operational beds, 4 laminar airflow modular operating theatres, and 24x7 trauma care.',
    current_position:
      'Consistently profitable for 6 consecutive years, treating over 45,000 outpatients and 5,800 inpatient surgical admissions in FY24.',
    opportunity:
      'Surging demand for non-metro cardiac care where patients currently travel 140 km to Bengaluru for angioplasties.',
    capital_requirement:
      '₹5.00 Crores (₹3.5 Cr secondary partner buyout + ₹1.5 Cr primary Cath Lab equipment lease down payment).',
    use_of_capital: 'Secondary equity purchase from retiring director (₹3.5 Cr) and Cath Lab equipment acquisition (₹1.5 Cr).',
    investment_proposal:
      '50% equity stake, 2 board seats, 50% share of annual distributable cash dividends (historical ₹1.2 Cr dividend pool).',
    execution_capability:
      'Led by Dr. Hariprasad Varma (MS, MCh), supported by 18 full-time specialist consultants and 85 nursing staff.',
    risks_and_dependencies:
      'Key doctor retention, medical negligence litigation risks (insured under ₹10 Cr indemnity policy), and insurance reimbursement cycles.',
    investor_participation:
      '50% board representation, audit committee leadership, quarterly dividend distribution, and statutory co-signing authority.',
    evidence_and_next_steps:
      'Complete financial and clinical records audited. Ready for legal review and platform introduction.',
  },
  traction_metrics: [
    { label: 'Annual Revenue', value: '₹14.20 Cr', period: 'FY24 Audited', status: 'VERIFIED' },
    { label: 'EBITDA Profit', value: '₹2.40 Cr', period: '16.9% Margin', status: 'VERIFIED' },
    { label: 'Bed Count', value: '120 Beds', period: '72% Occupancy', status: 'VERIFIED' },
    { label: 'NABH License', value: 'Valid to 2027', period: 'Clinical Audit', status: 'VERIFIED' },
  ],
  diligence_brief: {
    business_model: {
      title: 'Tertiary Clinical & Surgical Care',
      status: 'VERIFIED',
      description:
        'High-margin surgical and in-patient care with steady cash flow from commercial and government health insurance panels.',
    },
    questions_for_founder: [
      'What are the non-compete clauses for the exiting co-founder Dr. K.S. Rao in the Mysuru territory?',
    ],
  },
  custom_answers: { business_type: 'HEALTHCARE_HOSPITAL', proposed_arrangement: 'PARTIAL_BUYOUT' },
};

export const SEED_VENTURE_REALESTATE: VentureDetail = {
  ...BASE_ENVELOPE,
  id: 'ven-re-06',
  founder_id: 'usr-founder-realestate',
  founder_name: 'Karthik Narayana',
  founder_identity_visible: true,
  founder_title: 'Managing Partner',
  company_name: 'Suryam Meadows Plotted Layout (Phase 2)',
  tag_line:
    '18-acre RERA-registered master-planned gated villa layout seeking ₹4 Cr development project financing.',
  business_context:
    'An 18-acre premium plotted township on the Hyderabad–Warangal growth corridor (Near Ghatkesar / Yadagirigutta). Seeking ₹4.0 Cr project equity / mezzanine financing to complete phase-2 blacktop roads, underground cabling, and clubhouse amenities.',
  sector: 'Real Estate / Land Development',
  location: 'Ghatkesar, Hyderabad',
  stage: 'Development Phase (DTCP Layout Approved)',
  capital_target: 40000000,
  ticket_min: 10000000,
  ticket_max: 40000000,
  capital_structures: ['Project Financing', 'Joint Development Equity', 'Mezzanine Debt with Plot Security'],
  hero_image_url:
    'https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=1200&q=80',
  gallery_urls: [
    'https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1628744448840-55bdb2497bd4?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=1200&q=80',
  ],
  verification_status: 'PARTIALLY_VERIFIED',
  proposed_arrangement: 'PROJECT_DEVELOPMENT_FINANCING',
  arrangement_details: {
    structure_name: 'Project Finance with Assigned Plot Security Escrow',
    requested_capital: 40000000,
    proposed_return: '22.0% projected IRR or 30% project profit share',
    security_structure: 'Registered mortgage charge on 38 unencumbered villa plots (market value ₹9.2 Crores).',
    total_plots: '142 plotted units across 18 acres, 54 plots sold in Phase 1.',
    development_timeline:
      '14-month completion cycle for underground utilities, clubhouse, and landscaped parks.',
  },
  operating_track_record: {
    phase_1_sales: '54 plots sold generating ₹14.8 Crores in collections with all customer registrations completed',
    past_developments: '3 successfully completed residential layouts delivered over past 8 years in Telangana',
    land_ownership: '100% clear freehold title with absolute ownership registered under Greenfield Land Developers LLP',
  },
  growth_plan: {
    phase_2_sales_potential:
      '88 remaining plots at average ticket size of ₹28 Lakhs (₹24.6 Cr gross realization potential)',
    projected_net_margin: '₹8.4 Crores net project surplus post-infrastructure completion',
  },
  due_diligence_findings: {
    title_deed_verification: {
      status: 'VERIFIED',
      finding: '30-year search report confirms clean agricultural to non-agricultural (NA) conversion with zero litigation.',
    },
    dtcp_layout_approval: {
      status: 'VERIFIED',
      finding: 'Directorate of Town & Country Planning (DTCP) final layout sanction LP No. 44/2024 received.',
    },
    rera_status: {
      status: 'PARTLY_VERIFIED',
      finding: 'RERA Phase-2 registration application submitted; formal registration certificate pending final issuance.',
    },
    escrow_mechanism: {
      status: 'SUPPORTED',
      finding: 'Axis Bank RERA-compliant separate project collection account operational.',
    },
  },
  missing_information: [
    'Final physical RERA certificate copy (acknowledgment receipt verified).',
    'Final environmental clearance NOC for rain-water harvesting percolation ponds.',
  ],
  venture_story: {
    venture_overview:
      'Suryam Meadows is an 18-acre luxury plotted community featuring 142 villa plots with 40-foot BT roads, underground power cabling, 24x7 security, and clubhouse.',
    current_position:
      'Phase 1 fully developed and sold out (54 plots). Phase 2 civil groundwork, boundary walling, and transformer installation 60% complete.',
    opportunity:
      'Proximity to Hyderabad Regional Ring Road (RRR) and IT corridor expansion driving 25% annual land value appreciation.',
    capital_requirement: '₹4.00 Crores project completion capital.',
    use_of_capital:
      'Road asphalting (₹1.4 Cr), underground drainage & STP (₹1.2 Cr), clubhouse construction (₹90 L), electric cabling (₹50 L).',
    investment_proposal:
      '22% targeted project IRR backed by registered allocation of 38 unsold plots in escrow, or 30% net project profit share.',
    execution_capability:
      'Civil engineering leadership team with 20+ years infrastructure construction pedigree in Telangana.',
    risks_and_dependencies:
      'Real estate market absorption velocity, cement/steel material cost escalation, and monsoon delays.',
    investor_participation:
      'Joint escrow account signing for plot registration sales proceeds, monthly aerial drone project milestone reports.',
    evidence_and_next_steps:
      'Land title deeds and DTCP sanctions confirmed. Introduction ready for real estate debt/equity investors.',
  },
  traction_metrics: [
    { label: 'Project Size', value: '18 Acres', period: '142 Plots', status: 'VERIFIED' },
    { label: 'Phase 1 Sales', value: '₹14.80 Cr', period: '54 Plots Sold', status: 'VERIFIED' },
    { label: 'Plot Security', value: '₹9.20 Cr', period: '38 Escrow Plots', status: '2.3x_COVERAGE' },
    { label: 'DTCP Approval', value: 'Approved', period: 'LP No. 44/2024', status: 'VERIFIED' },
  ],
  diligence_brief: {
    business_model: {
      title: 'Plotted Real Estate Township',
      status: 'VERIFIED',
      description: 'Low-capex high-velocity plotted land development avoiding heavy vertical construction risks.',
    },
    questions_for_founder: [
      'What is the timeline for releasing the mortgaged plots as Phase 2 sales progress?',
    ],
  },
  custom_answers: { business_type: 'REAL_ESTATE_LAND', proposed_arrangement: 'PROJECT_FINANCING' },
};

export const SEED_VENTURE_MALABAR: VentureDetail = {
  ...BASE_ENVELOPE,
  id: 'ven-malabar-01',
  founder_id: 'usr-founder-restaurant',
  founder_name: 'Arvind Nair',
  founder_identity_visible: true,
  founder_title: 'Founder & Managing Operator',
  company_name: 'The Malabar Coast Kitchen',
  tag_line: 'High-repeat coastal Indian casual dining expanding from Indiranagar to Koramangala.',
  business_context:
    'An authentic coastal seafood and Malabar regional dining concept operating successfully in Indiranagar, Bengaluru. Seeking ₹20 Lakhs working expansion capital through a structured 24-month revenue-linked loan to fit out a 70-seat second location in Koramangala.',
  sector: 'Food & Beverage / Hospitality',
  location: 'Indiranagar, Bengaluru',
  stage: 'Operating & Cash-Flow Positive (4 Years)',
  capital_target: 2000000,
  ticket_min: 500000,
  ticket_max: 2000000,
  capital_structures: ['Revenue-Share Loan', 'Term Debt', 'Mezzanine Debt'],
  hero_image_url:
    'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1200&q=80',
  gallery_urls: [
    'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=1200&q=80',
  ],
  verification_status: 'PARTIALLY_VERIFIED',
  proposed_arrangement: 'LOAN',
  arrangement_details: {
    structure_name: 'Revenue-Linked Expansion Loan',
    offered_interest_rate: '16.5% per annum',
    tenure_months: 24,
    collateral_offered:
      'Pledge of commercial kitchen equipment (refrigeration, rational combi ovens) valued at ₹14 Lakhs.',
    repayment_source: 'Operating cash flow from Indiranagar parent outlet and dedicated POS collection sweep.',
    equity_fallback: 'Option to convert remaining principal into 4% equity stake if delayed past 24 months.',
  },
  operating_track_record: {
    declared_monthly_revenue: 320000,
    declared_monthly_revenue_label: 'Founder-Declared',
    historical_annual_revenue: '₹38.5 Lakhs in FY24 (verified via GST returns)',
    average_monthly_footfall: '3,400 covers / month with 4.4 rating on Zomato/Google',
  },
  growth_plan: {
    projected_monthly_revenue: 850000,
    projections_label: 'Founder Projection',
    expansion_target: '70-seat Koramangala 5th Block outlet operational within 90 days',
  },
  due_diligence_findings: {
    operational_reality: {
      status: 'VERIFIED',
      finding: 'Indiranagar restaurant visited by platform reviewer. 48 covers active, kitchen operating cleanly with FSSAI license active.',
    },
    track_record: {
      status: 'PARTLY_VERIFIED',
      finding: 'GST filings confirm ₹3.2L average monthly turnover over trailing 12 months; internal POS logs match bank deposits.',
    },
    business_continuity: {
      status: 'SUPPORTED',
      finding: 'Long-term 5-year lease signed for Koramangala with fixed lock-in. Head chef holds 5% phantom equity.',
    },
    investor_compatibility: {
      status: 'SUPPORTED',
      finding: 'Founder prefers debt/revenue-share to avoid dilution. Willing to provide weekly digital sales audit exports.',
    },
  },
  missing_information: [
    'Final contractor quotation for Koramangala acoustic and exhaust fit-out.',
    'Signed commercial lease agreement copy for second location.',
  ],
  venture_story: {
    venture_overview:
      'The Malabar Coast Kitchen is an established high-repeat casual dining brand in Indiranagar, Bengaluru, serving authentic coastal delicacies from Mangalore, Kerala, and Goa.',
    current_position:
      'Operating with ₹3.2 Lakhs monthly turnover at 22% net operating margin with strong brand equity and 4.4/5 rating across 1,800+ reviews.',
    opportunity:
      'Huge unmet demand in Koramangala for authentic non-vegetarian coastal dining without fine-dining markup.',
    capital_requirement:
      '₹20.00 Lakhs expansion capital to fund outlet fit-out, commercial kitchen setup, and working capital buffer.',
    use_of_capital:
      'Kitchen equipment and exhaust system (₹9 L), dining interior fit-out (₹6 L), initial lease deposit and permits (₹5 L).',
    investment_proposal:
      '16.5% p.a. revenue-linked loan over 24 months with equipment mortgage charge and personal guarantee.',
    execution_capability:
      'Promoter with 10 years hospitality management background supported by seasoned culinary team.',
    risks_and_dependencies: 'Staff attrition, food inflation, and local municipal health licensing renewals.',
    investor_participation:
      'Monthly digital sales audit reports, priority reservations, and quarterly advisory meetings.',
    evidence_and_next_steps:
      'FSSAI license and GST records checked. Introduction recommended for consumer and debt investors.',
  },
  traction_metrics: [
    { label: 'Monthly Sales', value: '₹3.20 Lakhs', period: 'Trailing 12mo', status: 'VERIFIED' },
    { label: 'Projected Sales', value: '₹8.50 Lakhs', period: '2 Outlets', status: 'PROJECTION' },
    { label: 'Loan Target', value: '₹20.00 Lakhs', period: '24 Months', status: 'LOAN_PROPOSAL' },
    { label: 'Net Margin', value: '22.0%', period: 'Indiranagar Unit', status: 'CHECKED_AGAINST_SOURCE' },
  ],
  diligence_brief: {
    business_model: {
      title: 'Casual Dining & Takeaway',
      status: 'VERIFIED',
      description: 'High table-turnover restaurant model with 35% delivery contribution through Swiggy/Zomato.',
    },
    questions_for_founder: [
      'What are the lease deposit refund terms if the Koramangala outlet faces zoning restrictions?',
    ],
  },
  custom_answers: { business_type: 'FOOD_HOSPITALITY', proposed_arrangement: 'LOAN' },
};

export const ALL_SEED_VENTURES: VentureDetail[] = [
  SEED_VENTURE_FILM,
  SEED_VENTURE_DEBT,
  SEED_VENTURE_MALABAR,
  SEED_VENTURE_HEALTH,
  SEED_VENTURE_LOGISTICS,
  SEED_VENTURE_SHOE,
  SEED_VENTURE_REALESTATE,
];

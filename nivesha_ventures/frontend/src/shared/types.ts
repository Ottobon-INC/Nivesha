export type UserRole = 'INVESTOR' | 'FOUNDER' | 'REVIEWER';

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  firm_or_company?: string | null;
  title?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  created_at: string;
}

export type VerificationStatus =
  | 'VERIFIED'
  | 'PARTIALLY_VERIFIED'
  | 'UNDER_REVIEW'
  | 'DRAFT';

export type ConnectionStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'CONNECTED'
  | 'DECLINED';

export type MatchOutcome =
  | 'POTENTIALLY_SUITABLE'
  | 'UNSUITABLE'
  | 'NEEDS_MORE_INFORMATION';

export type ReviewStage =
  | 'DRAFT'
  | 'AWAITING_REVIEW'
  | 'APPROVED_FOR_FACILITATION'
  | 'APPOINTMENT_REQUESTED'
  | 'APPOINTMENT_SCHEDULED'
  | 'CLOSED';

export type AppointmentStatus =
  | 'REQUESTED'
  | 'CONFIRMED_SIMULATED'
  | 'DECLINED';

export interface TractionMetric {
  label: string;
  value: string;
  period?: string | null;
  status: 'VERIFIED' | 'PARTLY_VERIFIED' | 'OPEN_QUESTION' | 'CHECKED_AGAINST_SOURCE' | 'WORKING_ASSUMPTION' | string;
}

export interface DiligenceFinding {
  title: string;
  description: string;
  status:
    | 'VERIFIED'
    | 'PARTIALLY_VERIFIED'
    | 'PARTLY_VERIFIED'
    | 'OPEN_QUESTION'
    | 'CHECKED_AGAINST_SOURCE'
    | 'REVIEW_PENDING'
    | 'EVIDENCE_SUPPLIED'
    | 'DISCREPANCY_IDENTIFIED'
    | 'SUPPORTED'
    | string;
  source?: string;
}

export interface DiligenceBrief {
  financials?: DiligenceFinding;
  legal_compliance?: DiligenceFinding;
  founders_team?: DiligenceFinding;
  market_customers?: DiligenceFinding;
  business_model?: DiligenceFinding;
  questions_for_founder?: string[];
}

export interface TenSections {
  venture_overview: string;
  current_position: string;
  opportunity: string;
  capital_requirement: string;
  use_of_capital: string;
  investment_proposal: string;
  execution_capability: string;
  risks_and_dependencies: string;
  investor_participation: string;
  evidence_and_next_steps: string;
}

export type ConfidentialityLevel =
  | 'PUBLIC_SUMMARY'
  | 'AUTHORIZED_INVESTOR'
  | 'POST_CONSENT'
  | 'RESTRICTED_REVIEWER';

export type ApplicabilityStatus =
  | 'PROVIDED'
  | 'NOT_APPLICABLE'
  | 'NOT_AVAILABLE'
  | 'PENDING_EVIDENCE';

export type RedactableApplicabilityStatus = ApplicabilityStatus | 'REDACTED_PRE_CONSENT';

export interface MoneyINRField {
  status: ApplicabilityStatus;
  value: number | string | null;
  na_reason?: string | null;
  confidentiality?: ConfidentialityLevel;
}

export interface RedactableMoneyINRField {
  status: RedactableApplicabilityStatus;
  value: number | string | null;
  na_reason?: string | null;
  confidentiality?: ConfidentialityLevel;
}

export interface AnnualFinancialPeriod {
  period: string;
  period_type: 'FULL_FY' | 'YTD' | 'PROJECTION';
  period_end: string;
  data_classification: 'HISTORICAL' | 'ESTIMATE' | 'PROJECTION';
  revenue_inr: MoneyINRField;
  direct_costs_inr: MoneyINRField;
  fixed_opex_inr: MoneyINRField;
  variable_opex_inr: MoneyINRField;
  ebitda_inr: MoneyINRField;
  interest_expense_inr: MoneyINRField;
  had_historical_borrowings?: boolean | null;
  net_profit_inr: MoneyINRField;
  operating_cash_flow_inr?: MoneyINRField;
  depreciation_amortization_inr?: MoneyINRField;
  tax_expense_inr?: MoneyINRField;
  capex_inr?: MoneyINRField;
  [key: string]: any;
}

export interface CurrentPositionData {
  as_of_date?: string | null;
  cash_and_equivalents_inr?: MoneyINRField;
  current_assets_inr?: MoneyINRField;
  current_liabilities_inr?: MoneyINRField;
  total_assets_inr?: MoneyINRField;
  total_liabilities_inr?: MoneyINRField;
  shareholders_equity_inr?: MoneyINRField;
  total_debt_inr?: MoneyINRField;
  accounts_receivable_inr?: MoneyINRField;
  accounts_payable_inr?: MoneyINRField;
  working_capital_requirement_inr?: MoneyINRField;
  contingent_liabilities?: {
    has_contingent_liabilities?: boolean | null;
    amount_inr?: MoneyINRField;
    description?: string | null;
    [key: string]: any;
  };
  scheduled_debt_repayments?: {
    status?: 'PROVIDED' | 'NOT_APPLICABLE' | 'NOT_AVAILABLE';
    na_reason?: string | null;
    period?: string;
    principal_due_inr?: number | null;
    interest_due_inr?: number | null;
    cash_available_for_debt_service_inr?: number | null;
    redacted?: boolean;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface ProductLineItem {
  name: string;
  annual_revenue_inr: number | null;
  derived_revenue_share_pct?: number | null;
  unit_economics_note?: string;
}

export interface OperatingTrackRecord {
  schema_version?: string;
  operating_history_summary?: string | null;
  annual_financials?: AnnualFinancialPeriod[];
  current_position?: CurrentPositionData;
  product_lines?: ProductLineItem[];
  top_customers_summary?: Record<string, any>;
  [key: string]: any;
}

export interface CompetitorEntry {
  name: string;
  positioning: string;
}

export interface MarketComparableItem {
  name: string;
  metric_label: string;
  metric_value: string;
  source: string;
  period: string;
}

export interface MarketModelData {
  revenue_breakdown?: ProductLineItem[];
  customer_concentration?: Record<string, any>;
  estimated_market_demand?: {
    sam_inr?: MoneyINRField;
    catchment?: string | null;
    rationale?: string | null;
    [key: string]: any;
  };
  major_competitors?: CompetitorEntry[];
  competitive_advantages?: string[];
  comparables?: MarketComparableItem[];
  research_sources_and_date?: {
    sources?: string | null;
    assessment_date?: string | null;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface GrowthScenario {
  projected_incremental_revenue_inr?: number | null;
  expected_ebitda_margin_pct?: number | null;
  projected_ebitda_margin_pct?: number | null;
  assumptions?: string | null;
  [key: string]: any;
}

export interface GrowthDriversData {
  forecast_period_months?: number | null;
  baseline_annual_revenue_inr?: number | null;
  current_volume?: number | null;
  projected_volume?: number | null;
  current_capacity?: number | null;
  projected_capacity?: number | null;
  current_arpu_inr?: number | null;
  projected_arpu_inr?: number | null;
  returns_allowance_pct?: number | null;
  variable_cost_per_unit_inr?: number | null;
  additional_fixed_opex_inr?: number | null;
  additional_working_capital_inr?: number | null;
  implementation_timeline_months?: number | null;
  expected_ramp_up_months?: number | null;
  key_growth_assumptions?: string | null;
  assumptions?: string[];
  scenarios?: {
    base?: GrowthScenario;
    optimistic?: GrowthScenario;
    downside?: GrowthScenario;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface GrowthPlan {
  schema_version?: string;
  market_model?: MarketModelData;
  growth_drivers?: GrowthDriversData;
  [key: string]: any;
}

export interface CapitalAllocationItem {
  item: string;
  category: string;
  amount_inr: number | null;
  timing_month?: string;
}

export interface DeploymentMilestoneItem {
  milestone: string;
  month_target: string;
  amount_inr: number | null;
  unlock_condition: string;
}

export interface ProjectedCashFlowRow {
  label?: string;
  date: string;
  amount_inr: number;
  cash_flow_type: 'INFLOW' | 'OUTFLOW';
}

export interface PayoutDefinitionsData {
  eligible_pool_definition?: string | null;
  permitted_deductions?: string | null;
  priority_order?: string | null;
  [key: string]: any;
}

export interface PayoutTimelineData {
  first_payout_expected?: string | null;
  full_recovery_expected?: string | null;
  is_exit_dependent?: boolean;
  [key: string]: any;
}

export interface ArrangementReturnsData {
  payout_frequency?: string | null;
  expected_payment_sources?: string[];
  return_assumptions?: string | null;
  payout_definitions?: PayoutDefinitionsData;
  payout_timeline?: PayoutTimelineData;
  additional_capital_obligations?: {
    has_obligations?: boolean | null;
    amount_inr?: MoneyINRField;
    obligation_date?: string | null;
    note?: string | null;
    [key: string]: any;
  };
  initial_investment_inr?: number | null;
  valuation_date?: string | null;
  discount_rate_pct?: number | null;
  projected_cash_flows?: ProjectedCashFlowRow[] | any[];
  [key: string]: any;
}

export interface FundingMixData {
  cash_received_inr?: MoneyINRField;
  signed_commitments_inr?: MoneyINRField;
  verbal_commitments_inr?: MoneyINRField;
  [key: string]: any;
}

export interface CapitalAndValuationData {
  capital_secured_inr?: MoneyINRField;
  minimum_viable_funding_inr?: MoneyINRField;
  funding_mix?: FundingMixData;
  capital_allocation_items?: CapitalAllocationItem[];
  contingency_allocation_inr?: MoneyINRField;
  deployment_milestones?: DeploymentMilestoneItem[];
  deployment_timeline_months?: number | null;
  partial_funding_strategy?: string | null;
  cap_table?: any[];
  cap_table_redacted?: boolean;
  partial_funding_redacted?: boolean;
  deployment_milestones_redacted?: boolean;
  [key: string]: any;
}

export interface FundingComponentItem {
  component_name?: string;
  instrument_type?: string;
  amount_inr?: number | null;
  weight_pct?: number | null;
  rate_pct?: number | null;
  tenure_months?: number | null;
  payment_priority?: number | null;
  summary?: string | null;
  [key: string]: any;
}

export interface DebtArrangementTerms {
  repayment_structure_type?:
    | 'SIMPLE_MONTHLY_BULLET'
    | 'EMI_REDUCING_BALANCE'
    | 'INTEREST_ONLY_BALLOON'
    | 'BULLET_MATURITY'
    | 'CUSTOM'
    | string
    | null;
  offered_interest_rate?: number | string | null;
  interest_rate_pct?: number | null;
  tenure_months?: number | null;
  collateral_description?: string | null;
  collateral_coverage_ratio?: number | string | null;
  [key: string]: any;
}

export interface EquityArrangementTerms {
  pre_money_valuation_inr?: number | null;
  primary_dilution_pct?: number | null;
  instrument?: string | null;
  dividend_policy?: string | null;
  [key: string]: any;
}

export interface RevenueShareArrangementTerms {
  revenue_share_pct?: number | null;
  pool_allocation_basis?: 'PRO_RATA_BY_COMMITMENT' | 'FIXED_POOL' | string | null;
  gross_vs_net_basis?: 'GROSS' | 'NET' | string | null;
  payout_cap_multiple?: number | null;
  tenure_months?: number | null;
  [key: string]: any;
}

export interface PartialBuyoutArrangementTerms {
  primary_capex_inr?: number | null;
  secondary_buyout_inr?: number | null;
  buyout_stake_pct?: number | null;
  seller_role_post_exit?: string | null;
  [key: string]: any;
}

export interface ArrangementSpecificData {
  debt?: DebtArrangementTerms;
  equity?: EquityArrangementTerms;
  revenue_share?: RevenueShareArrangementTerms;
  partial_buyout?: PartialBuyoutArrangementTerms;
  hybrid?: Record<string, any>;
  [key: string]: any;
}

export interface InvestorBenefitItem {
  tier_name: string;
  min_investment_inr?: number | null;
  benefit_summary: string;
}

export interface ArrangementDetails {
  returns?: ArrangementReturnsData;
  capital_and_valuation?: CapitalAndValuationData;
  funding_components?: FundingComponentItem[];
  arrangement_specific?: ArrangementSpecificData;
  investor_benefits?: InvestorBenefitItem[];
  payout_frequency?: string | null;
  holding_period_months?: number | null;
  tenure_months?: number | null;
  unit_price?: number | null;
  total_units?: number | null;
  ip_ownership_retained_by_founder?: string | null;
  [key: string]: any;
}

export type ExecutionOutcomeBand =
  | 'PROFITABLE'
  | 'BREAK_EVEN'
  | 'UNDERPERFORMED'
  | 'ONGOING';

export interface ExecutionHistoryItem {
  project_or_business: string;
  role: string;
  period: string;
  outcome_summary: string;
  similarity_to_current_venture: string;
  outcome_band?: ExecutionOutcomeBand | string | null;
  year_or_period?: string | null;
  result_metric?: string | null;
}

export interface ManagementTeamMember {
  name: string;
  role: string;
  responsibilities: string;
  full_time: boolean;
}

export interface ContinuityPlan {
  schema_version?: string;
  founder_governance?: {
    industry_experience_years?: number | null;
    execution_history?: {
      items?: ExecutionHistoryItem[];
      no_prior_history_na_reason?: string | null;
      [key: string]: any;
    };
    personal_capital_invested_inr?: MoneyINRField;
    founder_ownership_pct?: number | null;
    management_team?: {
      is_solo_operator?: boolean;
      members?: ManagementTeamMember[];
      [key: string]: any;
    };
    succession_plan?: {
      backup_archetype?: string | null;
      interim_operator?: string | null;
      continuity_protocol?: string | null;
      transition_horizon_months?: number | null;
      [key: string]: any;
    };
    [key: string]: any;
  };
  [key: string]: any;
}

export interface RiskRegisterItem {
  category: string;
  description: string;
  mitigation: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | string;
  likelihood?: 'LOW' | 'MEDIUM' | 'HIGH' | string;
  financial_impact_inr?: number | null;
  assessment_basis?: string | null;
  [key: string]: any;
}

export interface RegulatoryApprovalItem {
  permit_name: string;
  authority: string;
  status: 'ACTIVE' | 'APPLIED' | 'PENDING' | 'NOT_APPLICABLE' | string;
  expected_date?: string | null;
  [key: string]: any;
}

export interface GovernanceRiskExitData {
  risk_register?: RiskRegisterItem[];
  legal_disputes?: {
    pending_litigation?: boolean | null;
    details?: string | null;
    details_redacted?: boolean;
    [key: string]: any;
  };
  pending_regulatory_approvals?: RegulatoryApprovalItem[];
  investor_reporting_frequency?: string | null;
  info_access_rights?: Record<string, any>;
  dispute_resolution_mechanism?: string | null;
  proposed_exit_mechanism?: string | null;
  exit_conditions_and_dependencies?: string | null;
  [key: string]: any;
}

export interface VentureStoryEnvelope extends Partial<TenSections> {
  why_reasons?: string[];
  structured_summaries?: Partial<TenSections> | Record<string, string>;
  founder_narratives?: Partial<TenSections> | Record<string, string>;
  governance_risk_exit?: GovernanceRiskExitData;
  custom_sections?: Array<{ num?: string; title: string; content: string; source?: string }>;
  [key: string]: any;
}

export type GalleryImageryType =
  | 'ACTUAL_SITE'
  | 'PRODUCT'
  | 'EQUIPMENT'
  | 'ILLUSTRATIVE_MOOD';

export interface GalleryCaptionItem {
  url: string;
  caption?: string | null;
  imagery_type?: GalleryImageryType | string;
}

export type ReadinessMilestoneStatus = 'done' | 'in_progress' | 'planned';

export interface SectorReadinessItem {
  key: string;
  label: string;
  status: ReadinessMilestoneStatus | string;
  target_date?: string | null;
  evidence_note?: string | null;
}

export interface SectorIndustryMetricsBlock {
  readiness?: SectorReadinessItem[];
  [key: string]: any;
}

export interface InvestorQAItem {
  id: string;
  question: string;
  category?: string;
  answer_source?: 'EXISTING_FIELD' | 'FOUNDER_RESPONSE' | 'MISSING' | string;
  data_ref?: string | null;
  founder_response?: string | null;
  evidence_claim_ids?: string[];
  risk?: string | null;
  mitigation?: string | null;
  confidentiality?: ConfidentialityLevel | string;
  status?: 'ANSWERED' | 'PENDING_FOUNDER' | 'UNRESOLVED' | string;
  [key: string]: any;
}

export interface FounderEvidenceClaimItem {
  claim_id?: string;
  claim_key?: string;
  section?: string;
  evidence_ref?: string | null;
  source?: string | null;
  reporting_period?: string;
  data_classification?: 'HISTORICAL' | 'ESTIMATE' | 'PROJECTION' | string;
  confidentiality_level?: ConfidentialityLevel | string;
  submission_status?: 'SUBMITTED' | 'PENDING_EVIDENCE' | 'REDACTED_PRE_CONSENT' | string;
  label?: string;
  note?: string | null;
  status?: string;
  redacted?: boolean;
  [key: string]: any;
}

export interface VentureCustomAnswers {
  schema_version?: string;
  gallery_captions?: GalleryCaptionItem[];
  industry_metrics?: Record<string, SectorIndustryMetricsBlock>;
  investor_qa?: InvestorQAItem[];
  founder_evidence?: {
    claims?: FounderEvidenceClaimItem[];
    [key: string]: any;
  };
  entity_metadata?: {
    legal_entity_type?: string;
    incorporation_year?: number | string | null;
    cin_llpin?: string | null;
    gstin?: string | null;
    cin_llpin_redacted?: boolean;
    gstin_redacted?: boolean;
    [key: string]: any;
  };
  [key: string]: any;
}

export type CalculatedMetricStatus =
  | 'COMPUTED'
  | 'INSUFFICIENT_INPUTS'
  | 'INVALID_INPUTS'
  | 'NOT_APPLICABLE'
  | 'REDACTED_PRE_CONSENT';

export interface CalculatedMetricItem {
  status: CalculatedMetricStatus;
  value: string | null;
  unit: 'PERCENT' | 'INR' | 'RATIO' | 'YEARS' | string;
  formula_version: string;
  measurement_period: string;
  assumptions: string[];
  source_inputs: string[];
  confidentiality: ConfidentialityLevel | string;
}

export interface CalculatedMetricsEnvelope {
  schema_version: string;
  generated_at?: string;
  metrics: Record<string, CalculatedMetricItem>;
}

export interface VentureCard {
  id: string;
  /** Null until the viewer may know who the founder is. */
  founder_id: string | null;
  founder_name: string;
  founder_title?: string | null;
  /** False when the backend withheld the founder's name (connection not approved yet). */
  founder_identity_visible?: boolean;
  company_name: string;
  tag_line: string;
  business_context: string;
  sector: string;
  location: string;
  stage: string;
  capital_target: number;
  ticket_min?: number | null;
  ticket_max?: number | null;
  currency: string;
  capital_structures: string[];
  verification_status: VerificationStatus;
  traction_metrics: TractionMetric[];
  created_at: string;
  connection_status?: ConnectionStatus | null;
  connection_id?: string | null;
  hero_image_url?: string | null;
  gallery_urls?: string[];

  // Extended capital facilitation fields
  proposed_arrangement?: string;
  arrangement_details?: ArrangementDetails;
  operating_track_record?: OperatingTrackRecord;
  growth_plan?: GrowthPlan;
  continuity_plan?: ContinuityPlan;
  due_diligence_findings?: Record<string, any>;
  missing_information?: string[];
  venture_story?: VentureStoryEnvelope;
}

export interface VentureDetail extends VentureCard {
  pitch_deck_url?: string | null;
  video_url?: string | null;
  diligence_brief: DiligenceBrief;
  custom_answers: VentureCustomAnswers;
  financial_records?: { periods?: AnnualFinancialPeriod[]; [key: string]: any } | null;
  calculated_metrics?: CalculatedMetricsEnvelope;
  version: number;
}

export interface InvestorMandate {
  id: string;
  investor_id: string;
  firm_name: string;
  target_sectors: string[];
  target_stages: string[];
  locations: string[];
  ticket_min?: number | null;
  ticket_max?: number | null;
  currency: string;
  acceptable_structures: string[];
  thesis_summary?: string | null;
  preferences: Record<string, any>;

  // Extended fields
  accepted_arrangements?: string[];
  time_horizon?: string;
  desired_involvement?: string;
  willing_to_follow_up?: string;
  mandatory_sectors?: string[];
  mandatory_arrangements?: string[];
  flexible_preferences?: Record<string, any>;
  version?: number;
}

export interface MatchRuleResult {
  rule: string;
  dimension: string;
  result: 'PASS' | 'FAIL' | 'UNKNOWN' | 'TRADE_OFF';
  reason: string;
  is_mandatory?: boolean;
}

export interface MatchCase {
  id: string;
  venture_id: string;
  mandate_id: string;
  venture_name?: string | null;
  investor_name?: string | null;
  venture_version: number;
  mandate_version: number;
  outcome: MatchOutcome;
  compatibility_reasons: string[];
  mandatory_mismatches: string[];
  trade_offs: string[];
  missing_information: string[];
  rule_results: MatchRuleResult[];
  review_stage: ReviewStage;
  created_at: string;
  updated_at: string;
}

export interface AppointmentRequest {
  id: string;
  match_case_id?: string | null;
  venture_id: string;
  venture_name?: string | null;
  investor_id: string;
  investor_name?: string | null;
  investor_firm?: string | null;
  founder_id: string | null;
  founder_name?: string | null;
  requested_by: UserRole;
  meeting_purpose: string;
  sharing_scope: string;
  preferred_times: string[];
  status: AppointmentStatus;
  notes?: string | null;
  created_at: string;
}

export interface Connection {
  id: string;
  venture_id: string;
  company_name: string;
  investor_id: string;
  investor_name: string;
  investor_firm?: string | null;
  status: ConnectionStatus;
  requested_by: UserRole;
  investor_consent: boolean;
  founder_consent: boolean;
  reviewer_approved: boolean;
  request_note?: string | null;
  created_at: string;
  connected_at?: string | null;
}

export interface ConnectionReviewPayload {
  approved: boolean;
}

export interface Message {
  id: string;
  connection_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: UserRole;
  recipient_id: string;
  content: string;
  is_read: boolean;
  timestamp: string;
}

export interface OnboardingOption {
  value: string;
  label: string;
  hint?: string;
}

export interface OnboardingQuestion {
  id: string;
  section: string;
  stage: 'founder_discovery' | 'venture_story' | string;
  category: 'background' | 'experience' | 'vision' | 'funding_intent' | 'expectations' | string;
  ui_control_type:
    | 'tap_cards'
    | 'multi_tap_cards'
    | 'ab_binary'
    | 'numeric_presets'
    | 'conditional_collateral_slider'
    | string;
  is_v1_essential: boolean;
  question_key: string;
  label: string;
  description?: string | null;
  question_type: string;
  options?: Array<OnboardingOption | string> | null;
  placeholder?: string | null;
  is_mandatory: boolean;
  order: number;
}

export interface FounderProfile {
  id: string;
  founder_id: string;
  full_name?: string | null;
  email?: string | null;
  title?: string | null;
  firm_or_company?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  role_archetype?: string | null;
  experience_years?: string | null;
  core_expertise: string[];
  continuity_backup_plan?: string | null;
  past_resilience_verified: boolean;
  three_year_goal?: string | null;
  biggest_bottleneck?: string | null;
  investor_involvement_pref?: string | null;
  update_cadence?: string | null;
  ai_summary?: string | null;
  raw_discovery_answers: Record<string, any>;
}

export interface OnboardingAnalysisResult {
  founder_summary: string;
  ticket_guardrail?: {
    triggered: boolean;
    min_amount: number;
    entered_amount: number;
    title: string;
    message: string;
  } | null;
  value_discovery_tips: string[];
  reality_check_chips: string[];
  detected_conflicts: string[];
  prefilled_story_blocks: {
    capital_target?: number;
    proposed_arrangement?: string;
    use_of_funds_summary?: string;
    founder_bio_summary?: string;
    continuity_note?: string;
    collateral_type?: string;
    offered_return_rate?: number;
    investor_involvement?: string;
    update_cadence?: string;
    three_year_goal?: string;
  };
}

export interface InvestorProfile {
  id: string;
  investor_id: string;
  full_name?: string | null;
  email?: string | null;
  title?: string | null;
  firm_or_company?: string | null;
  bio?: string | null;
  investor_type?: string | null;
  investing_capacity_type?: string | null;
  professional_background: string[];
  past_private_investments?: boolean | null;
  experience_level?: string | null;
  prior_structures_used: string[];
  evaluation_priorities: string[];
  primary_objective?: string | null;
  risk_tolerance_level?: string | null;
  risk_clarifications: Record<string, any>;
  expected_evidence: string[];
  onboarding_completed: boolean;
  ai_summary?: string | null;
  raw_discovery_answers: Record<string, any>;
}

export interface RecommendedVentureMatch {
  venture_id: string;
  company_name: string;
  sector: string;
  location: string;
  capital_target: number;
  proposed_arrangement: string;
  hero_image_url?: string | null;
  match_score: number;
  outcome: MatchOutcome;
  recommendation_reasons: string[];
}

export interface InvestorAnalysisResult {
  investor_summary: string;
  extracted_preferences: Record<string, any>;
  detected_conflicts: string[];
  follow_up_questions: string[];
  terminology_notes: string[];
  proposed_mandate: {
    target_sectors?: string[];
    mandatory_sectors?: string[];
    target_stages?: string[];
    locations?: string[];
    ticket_min?: number;
    ticket_max?: number;
    accepted_arrangements?: string[];
    mandatory_arrangements?: string[];
    time_horizon?: string;
    desired_involvement?: string;
    willing_to_follow_up?: string;
    thesis_summary?: string;
  };
  suitability_disclaimer: string;
}

export interface AIChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface AIChatResponse {
  reply: string;
  perspective_used?: string;
  grounding_labels?: string[];
  uncertainty_notes?: string[];
  recommended_venture_ids: string[];
  suggested_actions: string[];
}

export interface PlatformConfig {
  platform_name: string;
  tagline: string;
  min_opportunity_amount: number;
  min_opportunity_display: string;
  commercial_fee_status: string;
  commercial_fee_note: string;
  legal_status_note: string;
  disclaimer: string;
}

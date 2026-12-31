from pydantic import AfterValidator, BaseModel, Field, ConfigDict, ValidationInfo, field_validator
from typing import Annotated, List, Dict, Any, Optional, Union
from datetime import datetime, timezone
import json
from app.models.models import (
    UserRole,
    ConnectionStatus,
    VerificationStatus,
    MatchOutcome,
    ReviewStage,
    AppointmentStatus,
)
from app.services.financial_metrics_service import (
    parse_experience_years_input,
    parse_positive_finite_inr,
)


def _validate_onboarding_answers_payload(answers: Dict[str, Any]) -> Dict[str, Any]:
    """Bound onboarding analysis/submission keys and serialized payload size cleanly."""
    if len(answers) > 60:
        raise ValueError("Onboarding answers payload exceeds maximum permitted field count (60).")
    try:
        encoded = json.dumps(answers, allow_nan=False).encode("utf-8")
    except (TypeError, ValueError) as exc:
        raise ValueError("Onboarding answers must contain valid finite JSON values.") from exc
    if len(encoded) > 32768:
        raise ValueError("Onboarding answers payload exceeds maximum size (32 KB).")
    return answers


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    full_name: str
    role: UserRole
    firm_or_company: Optional[str] = None
    title: Optional[str] = None
    bio: Optional[str] = None
    avatar_url: Optional[str] = None
    created_at: datetime


def _mark_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


# The database stores UTC without saying so. Without the mark, a browser in India shows times 5½ hours early.
UtcDateTime = Annotated[datetime, AfterValidator(_mark_utc)]


class AccountVentureSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    company_name: str
    verification_status: VerificationStatus


class AccountSummaryResponse(BaseModel):
    """One founder or investor account, as the review team sees it."""

    id: str
    full_name: str
    email: str
    role: UserRole
    firm_or_company: Optional[str] = None
    created_at: datetime
    ventures: List[AccountVentureSummary] = Field(default_factory=list)
    preferences_saved: bool = False


class UserRegisterRequest(BaseModel):
    email: str
    password: str
    full_name: str
    role: UserRole
    firm_or_company: Optional[str] = None
    title: Optional[str] = None
    remember: bool = False


class UserLoginRequest(BaseModel):
    email: str
    password: str
    remember: bool = False  # "Keep me signed in on this device"


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: int  # Unix seconds when access_token stops working
    user: UserResponse


class SwitchUserRequest(BaseModel):
    role: UserRole
    user_id: Optional[str] = None


# --- Venture Schemas (Canonical Track 2 Structured Contracts) ---

class MoneyINRSchema(BaseModel):
    status: str = "NOT_AVAILABLE"  # PROVIDED | NOT_APPLICABLE | NOT_AVAILABLE | PENDING_EVIDENCE
    value: Optional[float] = None
    na_reason: Optional[str] = None
    confidentiality: str = "AUTHORIZED_INVESTOR"


class ExecutionHistoryItemSchema(BaseModel):
    project_or_business: str = ""
    role: str = ""
    period: str = ""
    outcome_summary: str = ""
    similarity_to_current_venture: str = ""


class ManagementTeamMemberSchema(BaseModel):
    name: str = ""
    role: str = ""
    responsibilities: str = ""
    full_time: bool = True


class SuccessionPlanSchema(BaseModel):
    backup_archetype: Optional[str] = None
    interim_operator: Optional[str] = None
    continuity_protocol: Optional[str] = None
    transition_horizon_months: Optional[int] = None


class FounderGovernanceSchema(BaseModel):
    industry_experience_years: Optional[int] = None
    execution_history: Dict[str, Any] = Field(default_factory=dict)  # items[] + no_prior_history_na_reason
    personal_capital_invested_inr: Optional[MoneyINRSchema] = None
    founder_ownership_pct: Optional[float] = Field(default=None, ge=0, le=100)
    management_team: Dict[str, Any] = Field(default_factory=dict)  # is_solo_operator + members[]
    succession_plan: Optional[SuccessionPlanSchema] = None


class AnnualFinancialPeriodSchema(BaseModel):
    period: str = ""
    period_type: str = "FULL_FY"
    period_end: str = ""
    data_classification: str = "HISTORICAL"
    revenue_inr: Optional[MoneyINRSchema] = None
    direct_costs_inr: Optional[MoneyINRSchema] = None
    fixed_opex_inr: Optional[MoneyINRSchema] = None
    variable_opex_inr: Optional[MoneyINRSchema] = None
    ebitda_inr: Optional[MoneyINRSchema] = None
    interest_expense_inr: Optional[MoneyINRSchema] = None
    had_historical_borrowings: Optional[bool] = None
    net_profit_inr: Optional[MoneyINRSchema] = None
    operating_cash_flow_inr: Optional[MoneyINRSchema] = None
    depreciation_amortization_inr: Optional[MoneyINRSchema] = None
    tax_expense_inr: Optional[MoneyINRSchema] = None
    capex_inr: Optional[MoneyINRSchema] = None


class CurrentPositionSchema(BaseModel):
    as_of_date: Optional[str] = None
    cash_and_equivalents_inr: Optional[MoneyINRSchema] = None
    current_assets_inr: Optional[MoneyINRSchema] = None
    current_liabilities_inr: Optional[MoneyINRSchema] = None
    total_assets_inr: Optional[MoneyINRSchema] = None
    total_liabilities_inr: Optional[MoneyINRSchema] = None
    shareholders_equity_inr: Optional[MoneyINRSchema] = None
    total_debt_inr: Optional[MoneyINRSchema] = None
    accounts_receivable_inr: Optional[MoneyINRSchema] = None
    accounts_payable_inr: Optional[MoneyINRSchema] = None
    working_capital_requirement_inr: Optional[MoneyINRSchema] = None
    contingent_liabilities: Dict[str, Any] = Field(default_factory=dict)
    scheduled_debt_repayments: Dict[str, Any] = Field(default_factory=dict)


class MarketModelSchema(BaseModel):
    revenue_breakdown: List[Dict[str, Any]] = Field(default_factory=list)
    customer_concentration: Dict[str, Any] = Field(default_factory=dict)
    estimated_market_demand: Dict[str, Any] = Field(default_factory=dict)
    major_competitors: List[Dict[str, Any]] = Field(default_factory=list)
    competitive_advantages: List[str] = Field(default_factory=list)
    research_sources_and_date: Dict[str, Any] = Field(default_factory=dict)


class FollowOnObligationSchema(BaseModel):
    has_obligations: Optional[bool] = None
    amount_inr: Optional[MoneyINRSchema] = None
    obligation_date: Optional[str] = None
    note: Optional[str] = None


class RegulatoryApprovalSchema(BaseModel):
    permit_name: str = ""
    authority: str = ""
    status: str = "PENDING"
    expected_date: Optional[str] = None


class RiskRegisterItemSchema(BaseModel):
    category: str = ""
    description: str = ""
    mitigation: str = ""
    severity: str = "MEDIUM"
    likelihood: str = "MEDIUM"
    financial_impact_inr: Optional[float] = None
    assessment_basis: Optional[str] = None


class GovernanceRiskExitSchema(BaseModel):
    risk_register: List[RiskRegisterItemSchema] = Field(default_factory=list)
    legal_disputes: Dict[str, Any] = Field(default_factory=dict)
    pending_regulatory_approvals: List[RegulatoryApprovalSchema] = Field(default_factory=list)
    investor_reporting_frequency: Optional[str] = None
    info_access_rights: Dict[str, Any] = Field(default_factory=dict)
    dispute_resolution_mechanism: Optional[str] = None
    proposed_exit_mechanism: Optional[str] = None
    exit_conditions_and_dependencies: Optional[str] = None

class TractionMetric(BaseModel):
    label: str
    value: str
    period: Optional[str] = None
    status: str = "VERIFIED"  # VERIFIED, PARTLY_VERIFIED, OPEN_QUESTION


class DiligenceFinding(BaseModel):
    title: str
    description: str
    status: str = "VERIFIED"  # VERIFIED, PARTLY_VERIFIED, OPEN_QUESTION


class DiligenceBrief(BaseModel):
    financials: Optional[DiligenceFinding] = None
    legal_compliance: Optional[DiligenceFinding] = None
    founders_team: Optional[DiligenceFinding] = None
    market_customers: Optional[DiligenceFinding] = None
    business_model: Optional[DiligenceFinding] = None
    questions_for_founder: List[str] = Field(default_factory=list)


class VentureCardResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    founder_id: Optional[str] = None  # None until the caller may see who the founder is
    founder_name: str
    founder_title: Optional[str] = None
    founder_identity_visible: bool  # required on purpose: every caller must decide it explicitly
    company_name: str
    tag_line: str
    business_context: str
    sector: str
    location: str
    stage: str
    capital_target: float
    ticket_min: Optional[float] = None
    ticket_max: Optional[float] = None
    currency: str = "INR"
    capital_structures: List[str] = Field(default_factory=list)
    verification_status: VerificationStatus
    traction_metrics: List[Dict[str, Any]] = Field(default_factory=list)
    created_at: datetime
    connection_status: Optional[ConnectionStatus] = None
    connection_id: Optional[str] = None
    hero_image_url: Optional[str] = None
    gallery_urls: List[str] = Field(default_factory=list)

    # Extended capital facilitation fields
    proposed_arrangement: str = "LOAN"
    arrangement_details: Dict[str, Any] = Field(default_factory=dict)
    operating_track_record: Dict[str, Any] = Field(default_factory=dict)
    growth_plan: Dict[str, Any] = Field(default_factory=dict)
    continuity_plan: Dict[str, Any] = Field(default_factory=dict)
    due_diligence_findings: Dict[str, Any] = Field(default_factory=dict)
    missing_information: List[str] = Field(default_factory=list)
    venture_story: Dict[str, Any] = Field(default_factory=dict)
    version: int = 1


class VentureDetailResponse(VentureCardResponse):
    pitch_deck_url: Optional[str] = None
    video_url: Optional[str] = None
    diligence_brief: Dict[str, Any] = Field(default_factory=dict)
    custom_answers: Dict[str, Any] = Field(default_factory=dict)
    calculated_metrics: Dict[str, Any] = Field(default_factory=dict)


class VentureCreateRequest(BaseModel):
    company_name: str
    tag_line: str
    business_context: str
    sector: str
    location: str
    stage: str
    capital_target: float
    ticket_min: Optional[float] = None
    ticket_max: Optional[float] = None
    currency: str = "INR"
    capital_structures: List[str] = Field(default_factory=list)
    pitch_deck_url: Optional[str] = None
    video_url: Optional[str] = None
    hero_image_url: Optional[str] = None
    gallery_urls: Optional[List[str]] = None
    custom_answers: Dict[str, Any] = Field(default_factory=dict)
    proposed_arrangement: Optional[str] = "LOAN"
    arrangement_details: Optional[Dict[str, Any]] = None
    operating_track_record: Optional[Dict[str, Any]] = None
    growth_plan: Optional[Dict[str, Any]] = None
    continuity_plan: Optional[Dict[str, Any]] = None
    due_diligence_findings: Optional[Dict[str, Any]] = None
    missing_information: Optional[List[str]] = None
    venture_story: Optional[Dict[str, Any]] = None
    verification_status: Optional[VerificationStatus] = None

    @field_validator("capital_target", "ticket_min", "ticket_max", mode="before")
    @classmethod
    def validate_monetary_fields(cls, value: Any, info: ValidationInfo) -> Optional[float]:
        field_name = info.field_name or "capital_target"
        if value is None:
            if field_name == "capital_target":
                raise ValueError("Explicit capital_target (> 0) is required.")
            return None
        return parse_positive_finite_inr(value, field_name=field_name, allow_none=False)


class VentureUpdateRequest(BaseModel):
    company_name: Optional[str] = None
    tag_line: Optional[str] = None
    business_context: Optional[str] = None
    sector: Optional[str] = None
    location: Optional[str] = None
    stage: Optional[str] = None
    capital_target: Optional[float] = None
    ticket_min: Optional[float] = None
    ticket_max: Optional[float] = None
    capital_structures: Optional[List[str]] = None
    pitch_deck_url: Optional[str] = None
    video_url: Optional[str] = None
    hero_image_url: Optional[str] = None
    gallery_urls: Optional[List[str]] = None
    traction_metrics: Optional[List[Dict[str, Any]]] = None
    custom_answers: Optional[Dict[str, Any]] = None
    proposed_arrangement: Optional[str] = None
    arrangement_details: Optional[Dict[str, Any]] = None
    operating_track_record: Optional[Dict[str, Any]] = None
    growth_plan: Optional[Dict[str, Any]] = None
    continuity_plan: Optional[Dict[str, Any]] = None
    due_diligence_findings: Optional[Dict[str, Any]] = None
    missing_information: Optional[List[str]] = None
    venture_story: Optional[Dict[str, Any]] = None
    verification_status: Optional[VerificationStatus] = None
    # What the sender saw before editing, for the fields they changed. If one of them has changed since,
    # nothing is saved, so two people cannot overwrite each other without noticing.
    based_on: Optional[Dict[str, Any]] = None

    @field_validator("capital_target", "ticket_min", "ticket_max", mode="before")
    @classmethod
    def validate_monetary_fields(cls, value: Any, info: ValidationInfo) -> Optional[float]:
        field_name = info.field_name or "capital_target"
        if value is None:
            if field_name == "capital_target":
                raise ValueError("Explicit capital_target (> 0) is required.")
            return None
        return parse_positive_finite_inr(value, field_name=field_name, allow_none=False)


class AddImageRequest(BaseModel):
    image_url: str
    caption: Optional[str] = None
    set_as_hero: bool = False


# --- Investor Mandate Schemas ---

class InvestorMandateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    investor_id: str
    firm_name: str
    target_sectors: List[str]
    target_stages: List[str]
    locations: List[str]
    ticket_min: Optional[float] = None
    ticket_max: Optional[float] = None
    currency: str = "INR"
    acceptable_structures: List[str] = Field(default_factory=list)
    thesis_summary: Optional[str] = None
    preferences: Dict[str, Any] = Field(default_factory=dict)

    # Extended fields
    accepted_arrangements: List[str] = Field(default_factory=list)
    time_horizon: str = "3_TO_5_YEARS"
    desired_involvement: str = "PASSIVE"
    willing_to_follow_up: str = "PERIODIC_CHECK_IN"
    mandatory_sectors: List[str] = Field(default_factory=list)
    mandatory_arrangements: List[str] = Field(default_factory=list)
    flexible_preferences: Dict[str, Any] = Field(default_factory=dict)
    version: int = 1


class InvestorMandateRequest(BaseModel):
    firm_name: str
    target_sectors: List[str] = Field(default_factory=list)
    target_stages: List[str] = Field(default_factory=list)
    locations: List[str] = Field(default_factory=list)
    ticket_min: Optional[float] = None
    ticket_max: Optional[float] = None
    currency: str = "INR"
    acceptable_structures: List[str] = Field(default_factory=list)
    thesis_summary: Optional[str] = None
    preferences: Dict[str, Any] = Field(default_factory=dict)
    accepted_arrangements: Optional[List[str]] = None
    time_horizon: Optional[str] = None
    desired_involvement: Optional[str] = None
    willing_to_follow_up: Optional[str] = None
    mandatory_sectors: Optional[List[str]] = None
    mandatory_arrangements: Optional[List[str]] = None
    flexible_preferences: Optional[Dict[str, Any]] = None


# --- Match Case Schemas ---

class RuleEvaluationResult(BaseModel):
    rule: str
    dimension: str
    result: str  # PASS, FAIL, UNKNOWN, TRADE_OFF
    reason: str
    is_mandatory: bool = False


class MatchCaseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    venture_id: str
    mandate_id: str
    venture_name: Optional[str] = None
    investor_name: Optional[str] = None
    venture_version: int
    mandate_version: int
    outcome: MatchOutcome
    compatibility_reasons: List[str] = Field(default_factory=list)
    mandatory_mismatches: List[str] = Field(default_factory=list)
    trade_offs: List[str] = Field(default_factory=list)
    missing_information: List[str] = Field(default_factory=list)
    rule_results: List[Dict[str, Any]] = Field(default_factory=list)
    review_stage: ReviewStage = ReviewStage.DRAFT
    created_at: datetime
    updated_at: datetime


class MatchRunRequest(BaseModel):
    venture_id: str
    mandate_id: Optional[str] = None  # If omitted, uses current user's mandate


class RecommendedVentureMatchResponse(BaseModel):
    venture_id: str
    company_name: str
    sector: str
    location: str
    capital_target: float
    proposed_arrangement: str
    hero_image_url: Optional[str] = None
    match_score: int
    outcome: MatchOutcome
    recommendation_reasons: List[str] = Field(default_factory=list)


# --- Appointment Request Schemas ---

class AppointmentRequestCreate(BaseModel):
    venture_id: str
    match_case_id: Optional[str] = None
    meeting_purpose: str
    sharing_scope: Optional[str] = "Declared revenue breakdown, unit economics, and expansion lease terms"
    preferred_times: List[str] = Field(default_factory=list)
    notes: Optional[str] = None


class AppointmentRequestResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    match_case_id: Optional[str] = None
    venture_id: str
    venture_name: Optional[str] = None
    investor_id: str
    investor_name: Optional[str] = None
    investor_firm: Optional[str] = None
    founder_id: Optional[str] = None
    founder_name: Optional[str] = None
    requested_by: UserRole
    meeting_purpose: str
    sharing_scope: str
    preferred_times: List[str] = Field(default_factory=list)
    status: AppointmentStatus
    notes: Optional[str] = None
    created_at: datetime


# --- Connection & Message Schemas ---

class ConnectionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    venture_id: str
    company_name: str
    investor_id: str
    investor_name: str
    investor_firm: Optional[str] = None
    status: ConnectionStatus
    requested_by: UserRole
    investor_consent: bool
    founder_consent: bool
    reviewer_approved: bool = False
    request_note: Optional[str] = None
    created_at: datetime
    connected_at: Optional[datetime] = None


class ConnectionRequestPayload(BaseModel):
    venture_id: str
    note: Optional[str] = None


class ConnectionConsentPayload(BaseModel):
    consent: bool


class ConnectionReviewPayload(BaseModel):
    approved: bool


class MessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    connection_id: str
    sender_id: str
    sender_name: str
    sender_role: UserRole
    recipient_id: str
    content: str
    is_read: bool
    timestamp: datetime


class MessageSendPayload(BaseModel):
    content: str


# --- Onboarding Question & Founder Profile Schemas ---

class OnboardingQuestionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    section: str
    stage: str = "founder_discovery"
    category: str = "background"
    ui_control_type: str = "tap_cards"
    is_v1_essential: bool = True
    question_key: str
    label: str
    description: Optional[str] = None
    question_type: str
    options: Optional[List[Any]] = None
    placeholder: Optional[str] = None
    is_mandatory: bool
    order: int


class OnboardingAnswerSubmission(BaseModel):
    answers: Dict[str, Any]
    ai_summary: Optional[str] = None
    venture_id: Optional[str] = None

    @field_validator("answers")
    @classmethod
    def validate_answers_size(cls, value: Dict[str, Any]) -> Dict[str, Any]:
        return _validate_onboarding_answers_payload(value)


class FounderProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    founder_id: str
    full_name: Optional[str] = None
    email: Optional[str] = None
    title: Optional[str] = None
    firm_or_company: Optional[str] = None
    bio: Optional[str] = None
    avatar_url: Optional[str] = None
    role_archetype: Optional[str] = None
    experience_years: Optional[str] = None
    core_expertise: List[str] = Field(default_factory=list)
    continuity_backup_plan: Optional[str] = None
    past_resilience_verified: bool = False
    three_year_goal: Optional[str] = None
    biggest_bottleneck: Optional[str] = None
    investor_involvement_pref: Optional[str] = None
    update_cadence: Optional[str] = None
    ai_summary: Optional[str] = None
    raw_discovery_answers: Dict[str, Any] = Field(default_factory=dict)


class FounderProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    title: Optional[str] = None
    firm_or_company: Optional[str] = None
    bio: Optional[str] = None
    avatar_url: Optional[str] = None
    role_archetype: Optional[str] = None
    experience_years: Optional[Union[str, int, float]] = None
    core_expertise: Optional[List[str]] = None
    continuity_backup_plan: Optional[str] = None
    three_year_goal: Optional[str] = None
    biggest_bottleneck: Optional[str] = None
    investor_involvement_pref: Optional[str] = None
    update_cadence: Optional[str] = None
    ai_summary: Optional[str] = None

    @field_validator("experience_years", mode="before")
    @classmethod
    def validate_experience_years(cls, value: Any) -> Optional[str]:
        parsed_str, _ = parse_experience_years_input(value)
        return parsed_str


class OnboardingAnalyzeRequest(BaseModel):
    answers: Dict[str, Any]

    @field_validator("answers")
    @classmethod
    def validate_answers_size(cls, value: Dict[str, Any]) -> Dict[str, Any]:
        return _validate_onboarding_answers_payload(value)


class OnboardingAnalyzeResponse(BaseModel):
    founder_summary: str
    ticket_guardrail: Optional[Dict[str, Any]] = None
    value_discovery_tips: List[str] = Field(default_factory=list)
    reality_check_chips: List[str] = Field(default_factory=list)
    detected_conflicts: List[str] = Field(default_factory=list)
    prefilled_story_blocks: Dict[str, Any] = Field(default_factory=dict)


# --- Investor Onboarding & Profile Schemas ---

class InvestorProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    investor_id: str
    full_name: Optional[str] = None
    email: Optional[str] = None
    title: Optional[str] = None
    firm_or_company: Optional[str] = None
    bio: Optional[str] = None
    investor_type: Optional[str] = None
    investing_capacity_type: Optional[str] = None
    professional_background: List[str] = Field(default_factory=list)
    past_private_investments: Optional[bool] = None
    experience_level: Optional[str] = None
    prior_structures_used: List[str] = Field(default_factory=list)
    evaluation_priorities: List[str] = Field(default_factory=list)
    primary_objective: Optional[str] = None
    risk_tolerance_level: Optional[str] = None
    risk_clarifications: Dict[str, Any] = Field(default_factory=dict)
    expected_evidence: List[str] = Field(default_factory=list)
    onboarding_completed: bool = False
    ai_summary: Optional[str] = None
    raw_discovery_answers: Dict[str, Any] = Field(default_factory=dict)


class InvestorProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    title: Optional[str] = None
    firm_or_company: Optional[str] = None
    bio: Optional[str] = None
    investor_type: Optional[str] = None
    investing_capacity_type: Optional[str] = None
    professional_background: Optional[List[str]] = None
    past_private_investments: Optional[bool] = None
    experience_level: Optional[str] = None
    prior_structures_used: Optional[List[str]] = None
    evaluation_priorities: Optional[List[str]] = None
    primary_objective: Optional[str] = None
    risk_tolerance_level: Optional[str] = None
    expected_evidence: Optional[List[str]] = None
    ai_summary: Optional[str] = None


class InvestorAnalyzeRequest(BaseModel):
    answers: Dict[str, Any] = Field(default_factory=dict)
    natural_language_note: Optional[str] = None


class InvestorAnalyzeResponse(BaseModel):
    investor_summary: str
    extracted_preferences: Dict[str, Any] = Field(default_factory=dict)
    detected_conflicts: List[str] = Field(default_factory=list)
    follow_up_questions: List[str] = Field(default_factory=list)
    terminology_notes: List[str] = Field(default_factory=list)
    proposed_mandate: Dict[str, Any] = Field(default_factory=dict)
    suitability_disclaimer: str


class InvestorOnboardingSubmitRequest(BaseModel):
    answers: Dict[str, Any]
    confirmed_mandate: Dict[str, Any] = Field(default_factory=dict)
    ai_summary: Optional[str] = None


# --- AI Chat Assistant Schemas ---

class AIChatMessage(BaseModel):
    role: str  # "user" | "assistant" | "system"
    content: str


class AIChatRequest(BaseModel):
    message: str
    context: Optional[str] = "INVESTOR"  # "INVESTOR" or "FOUNDER"
    perspective: Optional[str] = "AUTO"  # "AUTO" | "FOUNDER" | "INVESTOR" | "BOTH"
    venture_id: Optional[str] = None
    history: List[AIChatMessage] = Field(default_factory=list)


class AIChatResponse(BaseModel):
    reply: str
    perspective_used: str = "AUTO"
    grounding_labels: List[str] = Field(default_factory=list)
    uncertainty_notes: List[str] = Field(default_factory=list)
    recommended_venture_ids: List[str] = Field(default_factory=list)
    suggested_actions: List[str] = Field(default_factory=list)


# --- Platform Config Schema ---

class PlatformConfigResponse(BaseModel):
    platform_name: str
    tagline: str
    min_opportunity_amount: float
    min_opportunity_display: str
    commercial_fee_status: str
    commercial_fee_note: str
    legal_status_note: str
    disclaimer: str

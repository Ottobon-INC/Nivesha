from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from typing import List, Optional

from app.models.database import get_db
from app.models.models import OnboardingQuestion, FounderProfile, Venture, User, UserRole
from app.schemas.schemas import (
    OnboardingQuestionResponse,
    OnboardingAnswerSubmission,
    OnboardingAnalyzeRequest,
    OnboardingAnalyzeResponse,
    FounderProfileResponse,
    FounderProfileUpdateRequest,
)
from app.services.ai_service import AIAssistantService
from app.api.auth import get_current_user
from app.api.ventures import (
    _validate_and_sanitize_founder_payload,
    invalidate_stale_venture_approvals,
)
from app.services.financial_metrics_service import derive_experience_range, to_decimal

router = APIRouter(prefix="/onboarding", tags=["onboarding"])


def _canonical_founder_discovery_fallback() -> List[OnboardingQuestionResponse]:
    """Serve canonical 12-question discovery structure when onboarding_questions table is unseeded."""
    items = [
        ("q-v1-01-role", "BACKGROUND", "background", "tap_cards", "role_archetype", "What best describes your current role?", "Helps investors understand your operational context from day one.", "SELECT", [
            {"value": "First-time founder", "label": "First-time founder", "hint": "Building my first independent venture"},
            {"value": "Business owner", "label": "Business owner", "hint": "Operating an established local or family business"},
            {"value": "Serial entrepreneur", "label": "Serial entrepreneur", "hint": "Founded or scaled ventures previously"},
            {"value": "Co-founder", "label": "Co-founder", "hint": "Leading alongside one or more partners"},
        ], None, 1),
        ("q-v1-02-experience", "BACKGROUND", "background", "numeric_presets", "experience_years", "Exact years of hands-on experience in this domain?", "Enter exact years rather than an estimate range; range buckets are derived automatically.", "NUMBER", [
            {"value": "1", "label": "1 yr"},
            {"value": "4", "label": "4 yrs"},
            {"value": "8", "label": "8 yrs"},
            {"value": "12", "label": "12+ yrs"},
        ], "e.g. 6", 2),
        ("q-v1-03-expertise", "EXPERIENCE", "experience", "multi_tap_cards", "core_expertise", "What is your strongest execution capability?", "Select one or more areas where you personally drive results.", "MULTISELECT", [
            {"value": "Operations", "label": "Operations"},
            {"value": "Sales/Distribution", "label": "Sales / Distribution"},
            {"value": "Tech/Product", "label": "Tech / Product"},
            {"value": "Manufacturing", "label": "Manufacturing"},
            {"value": "Finance", "label": "Finance"},
        ], None, 3),
        ("q-v1-04-continuity", "EXPERIENCE", "experience", "tap_cards", "continuity_backup_plan", "Who takes over operations if you are unavailable for 3-6 months?", "Key-Person Risk Check: Investors look for operational continuity beyond a single person.", "SELECT", [
            {"value": "Co-founder/Partner", "label": "Co-founder / Partner", "hint": "Shared signatory and operational authority"},
            {"value": "Spouse/Family", "label": "Spouse / Family", "hint": "Family member briefed on core operations"},
            {"value": "Trained Manager", "label": "Trained Manager", "hint": "Key department head can run daily ops"},
            {"value": "No backup yet", "label": "No backup yet", "hint": "Flagged as an operational continuity risk to address"},
        ], None, 4),
        ("q-v1-05-goal", "VISION", "vision", "tap_cards", "three_year_goal", "Primary goal for the next 3 years?", "Defines the growth trajectory your capital plan must support.", "SELECT", [
            {"value": "Scale capacity", "label": "Scale capacity", "hint": "Upgrade plant, equipment, or unit output"},
            {"value": "Expand to new cities", "label": "Expand to new cities", "hint": "Open new locations or regional hubs"},
            {"value": "Launch new product", "label": "Launch new product", "hint": "Introduce a new line or service vertical"},
            {"value": "Achieve profitability", "label": "Achieve profitability", "hint": "Reach sustainable positive unit economics"},
        ], None, 5),
        ("q-v1-06-bottleneck", "VISION", "vision", "tap_cards", "biggest_bottleneck", "What is your biggest current bottleneck?", "Pinpoints what external capital and partnerships need to unlock.", "SELECT", [
            {"value": "Insufficient capital", "label": "Insufficient capital", "hint": "Working capital or capex constraint"},
            {"value": "Location/Setup", "label": "Location / Setup", "hint": "Securing or fitting out commercial space"},
            {"value": "Team/Hiring", "label": "Team / Hiring", "hint": "Adding skilled operators or leadership"},
            {"value": "Market access", "label": "Market access", "hint": "Distribution channels or enterprise buyers"},
        ], None, 6),
        ("q-v1-07-capital", "FUNDING", "funding_intent", "numeric_presets", "capital_target", "How much total capital are you seeking (INR)?", "Platform opportunities start at Rs 10 Lakhs. Enter your exact requirement.", "CURRENCY", [
            {"value": "1000000", "label": "Rs 10L"},
            {"value": "2500000", "label": "Rs 25L"},
            {"value": "5000000", "label": "Rs 50L"},
            {"value": "10000000", "label": "Rs 1Cr+"},
        ], "Enter exact INR amount", 7),
        ("q-v1-08-use-of-funds", "FUNDING", "funding_intent", "multi_tap_cards", "capital_use", "Primary uses of this capital?", "Select categories that will pre-seed your capital budget table.", "MULTISELECT", [
            {"value": "Machinery/Equipment", "label": "Machinery / Equipment"},
            {"value": "New Location Setup", "label": "New Location Setup"},
            {"value": "Inventory", "label": "Inventory"},
            {"value": "Working Capital", "label": "Working Capital"},
        ], None, 8),
        ("q-v1-09-arrangement", "DEAL_STRUCTURE", "funding_intent", "tap_cards", "proposed_arrangement", "Which funding arrangement fits your business best?", "Shapes which structured terms appear in Step 3 without locking legal format yet.", "SELECT", [
            {"value": "DEBT", "label": "Secured Debt / Term Loan", "hint": "Fixed return backed by tangible collateral or operational cash flows"},
            {"value": "EQUITY", "label": "Growth Equity", "hint": "Ownership dilution with zero fixed debt repayment pressure"},
            {"value": "REVENUE_SHARE", "label": "Revenue Share", "hint": "Royalty/revenue-linked payouts scaled directly with collections"},
            {"value": "PARTIAL_BUYOUT", "label": "Partial Equity Buyout", "hint": "Secondary partner stake transition paired with expansion capital"},
            {"value": "HYBRID", "label": "Hybrid / Blended Structure", "hint": "Combination of debt, equity, or revenue-share tranches"},
            {"value": "NEED_GUIDANCE", "label": "Need Structuring Guidance", "hint": "Recommend an arrangement after reviewing my financials"},
        ], None, 9),
        ("q-v1-10-value-check", "VALUE_CHECK", "funding_intent", "conditional_collateral_slider", "collateral_and_return", "What security, dilution stance, or target return do you anticipate?", "Adapted automatically to your chosen arrangement without pre-selected defaults.", "SLIDER", [
            {"value": "Clean-Title Land", "label": "Clean-Title Land", "hint": "Freehold plot or residential/commercial deed"},
            {"value": "Factory/Assets", "label": "Factory / Assets", "hint": "Machinery, equipment, or receivables"},
            {"value": "Unsecured", "label": "Unsecured", "hint": "Backed by cash flows & personal guarantee"},
        ], None, 10),
        ("q-v1-11-investor-style", "EXPECTATIONS", "expectations", "ab_binary", "investor_involvement_pref", "What investor involvement style fits you best?", "Aligns day-to-day governance expectations before introductions are made.", "SELECT", [
            {"value": "Silent Financial Partner", "label": "Silent Financial Partner", "hint": "Capital + periodic reporting; full operational autonomy"},
            {"value": "Active Mentor with Industry Connections", "label": "Active Mentor with Industry Connections", "hint": "Hands-on strategic guidance, intros, and governance"},
        ], None, 11),
        ("q-v1-12-cadence", "EXPECTATIONS", "expectations", "tap_cards", "update_cadence", "How often will you share formal MIS & performance updates?", "Covers MIS reporting frequency only. Cash payout frequency is set separately in Step 3.", "SELECT", [
            {"value": "Monthly", "label": "Monthly", "hint": "Monthly financial & operating performance update"},
            {"value": "Quarterly", "label": "Quarterly", "hint": "Quarterly structured MIS review"},
            {"value": "Milestone / Exit-only", "label": "Milestone-based", "hint": "Updates tied to project milestones or closing gates"},
        ], None, 12),
    ]
    return [
        OnboardingQuestionResponse(
            id=row[0],
            section=row[1],
            stage="founder_discovery",
            category=row[2],
            ui_control_type=row[3],
            is_v1_essential=True,
            question_key=row[4],
            label=row[5],
            description=row[6],
            question_type=row[7],
            options=row[8],
            placeholder=row[9],
            is_mandatory=True,
            order=row[10],
        )
        for row in items
    ]


@router.get("/questions", response_model=List[OnboardingQuestionResponse])
def get_onboarding_questions(
    v1_only: bool = Query(default=False),
    stage: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(OnboardingQuestion)
    if v1_only:
        query = query.filter(OnboardingQuestion.is_v1_essential == True)
    if stage:
        query = query.filter(OnboardingQuestion.stage == stage)
    questions = query.order_by(OnboardingQuestion.order.asc()).all()
    if not questions and (stage is None or stage == "founder_discovery"):
        return _canonical_founder_discovery_fallback()
    return [OnboardingQuestionResponse.model_validate(q) for q in questions]


def _serialize_founder_profile(user: User, profile: FounderProfile) -> FounderProfileResponse:
    return FounderProfileResponse(
        id=profile.id,
        founder_id=profile.founder_id,
        full_name=user.full_name,
        email=user.email,
        title=user.title,
        firm_or_company=user.firm_or_company,
        bio=user.bio,
        avatar_url=user.avatar_url,
        role_archetype=profile.role_archetype,
        experience_years=profile.experience_years,
        core_expertise=profile.core_expertise or [],
        continuity_backup_plan=profile.continuity_backup_plan,
        past_resilience_verified=profile.past_resilience_verified,
        three_year_goal=profile.three_year_goal,
        biggest_bottleneck=profile.biggest_bottleneck,
        investor_involvement_pref=profile.investor_involvement_pref,
        update_cadence=profile.update_cadence,
        ai_summary=profile.ai_summary,
        raw_discovery_answers=profile.raw_discovery_answers or {},
    )


@router.get("/founder-profile", response_model=FounderProfileResponse)
def get_my_founder_profile(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.FOUNDER:
        raise HTTPException(status_code=403, detail="Only founders have a founder profile.")
    profile = db.query(FounderProfile).filter(FounderProfile.founder_id == current_user.id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Founder profile not completed yet.")
    return _serialize_founder_profile(current_user, profile)


@router.patch("/founder-profile", response_model=FounderProfileResponse)
def update_my_founder_profile(
    payload: FounderProfileUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.FOUNDER:
        raise HTTPException(status_code=403, detail="Only founders can update a founder profile.")

    # 1. Update editable User identity fields (email, role remain immutable)
    if payload.full_name is not None and payload.full_name.strip():
        current_user.full_name = payload.full_name.strip()
    if payload.title is not None:
        current_user.title = payload.title.strip() or None
    if payload.firm_or_company is not None:
        current_user.firm_or_company = payload.firm_or_company.strip() or None
    if payload.bio is not None:
        current_user.bio = payload.bio.strip() or None
    if payload.avatar_url is not None:
        current_user.avatar_url = payload.avatar_url.strip() or None

    # 2. Upsert FounderProfile fields (past_resilience_verified remains platform-controlled)
    profile = db.query(FounderProfile).filter(FounderProfile.founder_id == current_user.id).first()
    if not profile:
        profile = FounderProfile(founder_id=current_user.id)
        db.add(profile)

    raw = dict(profile.raw_discovery_answers or {})
    discovery_fields = [
        "role_archetype",
        "experience_years",
        "core_expertise",
        "continuity_backup_plan",
        "three_year_goal",
        "biggest_bottleneck",
        "investor_involvement_pref",
        "update_cadence",
    ]
    for field in discovery_fields:
        val = getattr(payload, field)
        if val is not None:
            setattr(profile, field, val)
            raw[field] = val

    if payload.ai_summary is not None:
        profile.ai_summary = payload.ai_summary.strip() or None

    profile.raw_discovery_answers = raw
    db.commit()
    db.refresh(current_user)
    db.refresh(profile)
    return _serialize_founder_profile(current_user, profile)


@router.post("/analyze", response_model=OnboardingAnalyzeResponse)
def analyze_onboarding_answers(
    payload: OnboardingAnalyzeRequest,
):
    result = AIAssistantService.analyze_founder_onboarding(payload.answers)
    return OnboardingAnalyzeResponse(**result)


@router.post("/submit")
def submit_onboarding_answers(
    payload: OnboardingAnswerSubmission,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.FOUNDER:
        raise HTTPException(status_code=403, detail="Only founders can submit onboarding responses.")

    answers = payload.answers
    _validate_and_sanitize_founder_payload({"answers": answers}, None)
    analysis = AIAssistantService.analyze_founder_onboarding(answers)
    prefilled = analysis["prefilled_story_blocks"]

    # 1. Upsert Founder-level profile (reused across ventures)
    profile = db.query(FounderProfile).filter(FounderProfile.founder_id == current_user.id).first()
    expertise = answers.get("core_expertise") or []
    if isinstance(expertise, str):
        expertise = [expertise]

    if not profile:
        profile = FounderProfile(
            founder_id=current_user.id,
            role_archetype=answers.get("role_archetype"),
            experience_years=answers.get("experience_years"),
            core_expertise=expertise,
            continuity_backup_plan=answers.get("continuity_backup_plan"),
            past_resilience_verified=answers.get("experience_years") in ("3-5 yrs", "6-10 yrs", "10+ yrs"),
            three_year_goal=answers.get("three_year_goal"),
            biggest_bottleneck=answers.get("biggest_bottleneck"),
            investor_involvement_pref=answers.get("investor_involvement_pref"),
            update_cadence=answers.get("update_cadence"),
            ai_summary=payload.ai_summary or analysis["founder_summary"],
            raw_discovery_answers=answers,
        )
        db.add(profile)
    else:
        raw_exp = answers.get("experience_years")
        parsed_exp = to_decimal(raw_exp)
        derived_bucket = derive_experience_range(int(parsed_exp)) if parsed_exp is not None else raw_exp
        profile.role_archetype = answers.get("role_archetype", profile.role_archetype)
        profile.experience_years = str(raw_exp) if raw_exp is not None else profile.experience_years
        profile.core_expertise = expertise or profile.core_expertise
        profile.continuity_backup_plan = answers.get("continuity_backup_plan", profile.continuity_backup_plan)
        profile.past_resilience_verified = derived_bucket in ("3-5 yrs", "6-10 yrs", "10+ yrs")
        profile.three_year_goal = answers.get("three_year_goal", profile.three_year_goal)
        profile.biggest_bottleneck = answers.get("biggest_bottleneck", profile.biggest_bottleneck)
        profile.investor_involvement_pref = answers.get("investor_involvement_pref", profile.investor_involvement_pref)
        profile.update_cadence = answers.get("update_cadence", profile.update_cadence)
        profile.ai_summary = payload.ai_summary or analysis["founder_summary"]
        profile.raw_discovery_answers = {**(profile.raw_discovery_answers or {}), **answers}

    # 2. Upsert Venture-level deal attributes only from authentic founder answers (no fake 14% / 10L / Quarterly defaults)
    venture = db.query(Venture).filter(Venture.founder_id == current_user.id).first()
    raw_capital = answers.get("capital_target") or prefilled.get("capital_target")
    if raw_capital is None or float(raw_capital) <= 0:
        raise HTTPException(status_code=422, detail="Explicit capital_target (> 0) is required when submitting onboarding.")
    capital_target = float(raw_capital)
    proposed_arrangement = answers.get("proposed_arrangement") or prefilled.get("proposed_arrangement")
    if not proposed_arrangement:
        raise HTTPException(status_code=422, detail="Explicit proposed_arrangement is required when submitting onboarding.")
    arrangement_details = {
        "collateral_type": answers.get("collateral_type"),
        "offered_return_rate": answers.get("offered_return_rate"),
        "equity_dilution_willingness": answers.get("equity_dilution_willingness"),
        "preferred_label": answers.get("proposed_arrangement"),
        "reporting_cadence": answers.get("update_cadence"),
    }
    continuity_plan = {
        "backup_operator": answers.get("continuity_backup_plan"),
        "note": prefilled.get("continuity_note", ""),
    }
    growth_plan = {
        "three_year_goal": answers.get("three_year_goal", ""),
        "biggest_bottleneck": answers.get("biggest_bottleneck", ""),
        "use_of_funds": answers.get("capital_use", []),
    }

    if not venture:
        venture = Venture(
            founder_id=current_user.id,
            company_name=answers.get("company_name") or current_user.firm_or_company or f"{current_user.full_name}'s Venture",
            tag_line=answers.get("tag_line") or prefilled.get("use_of_funds_summary") or "",
            business_context=answers.get("business_context") or analysis["founder_summary"],
            sector=answers.get("sector") or "OTHER",
            location=answers.get("location") or "",
            stage=answers.get("stage") or "OTHER",
            capital_target=capital_target,
            ticket_min=max(1000000.0, capital_target * 0.25),
            ticket_max=capital_target,
            currency="INR",
            capital_structures=[proposed_arrangement],
            proposed_arrangement=proposed_arrangement,
            arrangement_details=arrangement_details,
            continuity_plan=continuity_plan,
            growth_plan=growth_plan,
            custom_answers=answers,
        )
        db.add(venture)
    else:
        venture.custom_answers = {**(venture.custom_answers or {}), **answers}
        venture.capital_target = capital_target
        venture.proposed_arrangement = proposed_arrangement
        venture.arrangement_details = {**(venture.arrangement_details or {}), **arrangement_details}
        venture.continuity_plan = {**(venture.continuity_plan or {}), **continuity_plan}
        venture.growth_plan = {**(venture.growth_plan or {}), **growth_plan}
        invalidate_stale_venture_approvals(venture, db)
        venture.version += 1

    db.commit()
    db.refresh(profile)
    db.refresh(venture)

    return {
        "status": "SUCCESS",
        "message": "Founder profile and venture discovery saved.",
        "founder_profile_id": profile.id,
        "venture_id": venture.id,
        "analysis": analysis,
    }

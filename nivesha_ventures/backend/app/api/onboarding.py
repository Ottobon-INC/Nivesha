from collections import deque
import json
import math
import threading
import time
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import ValidationError
from sqlalchemy.orm import Session
from typing import Any, Deque, Dict, List, Optional, Tuple

from app.models.database import get_db
from app.models.models import (
    OnboardingQuestion,
    FounderProfile,
    Venture,
    VerificationStatus,
    User,
    UserRole,
)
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
    _SafeValidationRoute,
    _normalize_sector,
    _sanitize_validation_errors,
    _validate_and_sanitize_founder_payload,
    _validate_venture_capital_and_tickets,
    invalidate_stale_venture_approvals,
    sync_ticket_missing_information,
)
from app.services.financial_metrics_service import (
    parse_experience_years_input,
    parse_positive_finite_inr,
)
from app.services.matching_service import recompute_matches_for_venture

router = APIRouter(prefix="/onboarding", tags=["onboarding"], route_class=_SafeValidationRoute)

# In-memory single-process sliding-window rate limiter for POST /api/onboarding/analyze.
# Limitation: bounded at _ANALYZE_MAX_TRACKED_KEYS (4,096) in-memory keys; protects single-worker
# instances only. Multi-worker / production deployments still require shared distributed
# rate-limiting infrastructure (e.g. Redis / API gateway) via joint Teja approval.
ANALYZE_RATE_LIMIT_MAX_REQUESTS = 10
ANALYZE_RATE_LIMIT_WINDOW_SECONDS = 60.0
_ANALYZE_MAX_CONTENT_LENGTH_BYTES = 65536
_ANALYZE_MAX_TRACKED_KEYS = 4096
_analyze_rate_buckets: Dict[str, Deque[float]] = {}
_analyze_rate_lock = threading.Lock()


def reset_analyze_rate_limits() -> None:
    """Reset in-memory onboarding analyze rate-limit buckets (used by isolated tests)."""
    with _analyze_rate_lock:
        _analyze_rate_buckets.clear()


def _enforce_analyze_rate_limit(rate_key: str) -> None:
    with _analyze_rate_lock:
        now = time.monotonic()
        cutoff = now - ANALYZE_RATE_LIMIT_WINDOW_SECONDS
        stale_keys = [
            key
            for key, entries in _analyze_rate_buckets.items()
            if not entries or entries[-1] <= cutoff
        ]
        for stale_key in stale_keys:
            _analyze_rate_buckets.pop(stale_key, None)

        bucket = _analyze_rate_buckets.pop(rate_key, None)
        if bucket is None:
            while len(_analyze_rate_buckets) >= _ANALYZE_MAX_TRACKED_KEYS:
                # Never silently reset actively throttled buckets while unthrottled buckets can be evicted;
                # if all tracked buckets are actively throttled, fail closed with 429.
                evict_key = next(
                    (
                        key
                        for key, entries in _analyze_rate_buckets.items()
                        if sum(1 for ts in entries if ts > cutoff) < ANALYZE_RATE_LIMIT_MAX_REQUESTS
                    ),
                    None,
                )
                if evict_key is None:
                    earliest_unlock = min(
                        (entries[0] for entries in _analyze_rate_buckets.values() if entries),
                        default=now,
                    )
                    retry_after = max(
                        1,
                        int(math.ceil(ANALYZE_RATE_LIMIT_WINDOW_SECONDS - (now - earliest_unlock))),
                    )
                    raise HTTPException(
                        status_code=429,
                        detail="Too many onboarding analysis requests. Please wait before retrying.",
                        headers={"Retry-After": str(retry_after)},
                    )
                _analyze_rate_buckets.pop(evict_key, None)
            bucket = deque()

        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= ANALYZE_RATE_LIMIT_MAX_REQUESTS:
            _analyze_rate_buckets[rate_key] = bucket
            retry_after = max(1, int(math.ceil(ANALYZE_RATE_LIMIT_WINDOW_SECONDS - (now - bucket[0]))))
            raise HTTPException(
                status_code=429,
                detail="Too many onboarding analysis requests. Please wait before retrying.",
                headers={"Retry-After": str(retry_after)},
            )
        bucket.append(now)
        _analyze_rate_buckets[rate_key] = bucket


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


def _parse_experience_years_input(raw_exp: Any) -> Tuple[Optional[str], Optional[str]]:
    """Validate exact non-negative integer years (0..75) or legacy range strings without fabricating years."""
    try:
        return parse_experience_years_input(raw_exp)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _reconcile_onboarding_questions(
    db_questions: List[OnboardingQuestion],
    *,
    v1_only: bool,
    stage: Optional[str],
) -> List[OnboardingQuestionResponse]:
    """Ensure outdated seeded Founder rows never override canonical Founder question definitions."""
    canonical_list = _canonical_founder_discovery_fallback()
    canonical_by_key = {q.question_key: q for q in canonical_list}
    reconciled: List[OnboardingQuestionResponse] = []
    seen_founder_keys = set()

    for q in db_questions:
        serialized = OnboardingQuestionResponse.model_validate(q)
        if serialized.stage == "founder_discovery" and serialized.question_key in canonical_by_key:
            canon = canonical_by_key[serialized.question_key]
            seen_founder_keys.add(serialized.question_key)
            reconciled.append(
                OnboardingQuestionResponse(
                    id=serialized.id,
                    section=canon.section,
                    stage=canon.stage,
                    category=canon.category,
                    ui_control_type=canon.ui_control_type,
                    is_v1_essential=canon.is_v1_essential,
                    question_key=canon.question_key,
                    label=canon.label,
                    description=canon.description,
                    question_type=canon.question_type,
                    options=canon.options,
                    placeholder=canon.placeholder,
                    is_mandatory=canon.is_mandatory,
                    order=canon.order,
                )
            )
        else:
            if serialized.stage == "founder_discovery":
                seen_founder_keys.add(serialized.question_key)
            reconciled.append(serialized)

    if stage is None or stage == "founder_discovery":
        for canon in canonical_list:
            if canon.question_key not in seen_founder_keys and (not v1_only or canon.is_v1_essential):
                reconciled.append(canon)

    reconciled.sort(key=lambda item: item.order)
    return reconciled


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
    if stage == "investor_discovery":
        return [OnboardingQuestionResponse.model_validate(q) for q in questions]
    return _reconcile_onboarding_questions(questions, v1_only=v1_only, stage=stage)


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

    if "experience_years" in payload.model_fields_set:
        parsed_exp_str, derived_bucket = _parse_experience_years_input(payload.experience_years)
        if parsed_exp_str is not None:
            profile.experience_years = parsed_exp_str
            raw["experience_years"] = parsed_exp_str
            if derived_bucket is not None:
                raw["experience_bucket"] = derived_bucket
        else:
            profile.experience_years = None
            raw.pop("experience_years", None)
            raw.pop("experience_bucket", None)

    if payload.ai_summary is not None:
        profile.ai_summary = payload.ai_summary.strip() or None

    profile.raw_discovery_answers = raw
    db.commit()
    db.refresh(current_user)
    db.refresh(profile)
    return _serialize_founder_profile(current_user, profile)


def _reject_non_finite_json_constant(constant: str) -> Any:
    raise ValueError(f"Non-finite JSON constant '{constant}' is not allowed.")


@router.post("/analyze", response_model=OnboardingAnalyzeResponse)
async def analyze_onboarding_answers(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.FOUNDER:
        raise HTTPException(status_code=403, detail="Only founders can analyze founder onboarding responses.")

    # Enforce per-user rate limit BEFORE streaming/parsing/validating so malformed requests cannot bypass limits
    _enforce_analyze_rate_limit(f"user:{current_user.id}")

    raw_len = request.headers.get("content-length")
    if raw_len is not None:
        try:
            parsed_len = int(raw_len)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid Content-Length header.") from exc
        if parsed_len < 0:
            raise HTTPException(status_code=400, detail="Invalid Content-Length header.")
        if parsed_len > _ANALYZE_MAX_CONTENT_LENGTH_BYTES:
            raise HTTPException(status_code=413, detail="Onboarding analysis payload exceeds maximum request size.")

    # Stream-check actual body bytes so omitting or falsifying Content-Length cannot bypass size caps
    chunks: List[bytes] = []
    total_bytes = 0
    async for chunk in request.stream():
        total_bytes += len(chunk)
        if total_bytes > _ANALYZE_MAX_CONTENT_LENGTH_BYTES:
            raise HTTPException(status_code=413, detail="Onboarding analysis payload exceeds maximum request size.")
        chunks.append(chunk)
    raw_body = b"".join(chunks)

    try:
        parsed_body = json.loads(
            raw_body.decode("utf-8"),
            parse_constant=_reject_non_finite_json_constant,
        )
    except (UnicodeDecodeError, json.JSONDecodeError, ValueError) as exc:
        raise HTTPException(
            status_code=422,
            detail="Onboarding analysis request must be valid finite JSON.",
        ) from exc

    try:
        payload = OnboardingAnalyzeRequest.model_validate(parsed_body)
    except ValidationError as exc:
        raise HTTPException(
            status_code=422,
            detail=_sanitize_validation_errors(exc.errors(include_input=False)),
        ) from exc

    try:
        result = AIAssistantService.analyze_founder_onboarding(payload.answers)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return OnboardingAnalyzeResponse(**result)


def _resolve_submission_ticket_bounds(
    answers: Dict[str, Any],
    venture: Optional[Venture],
) -> Tuple[Optional[float], Optional[float]]:
    """Parse explicit Founder ticket bounds: omitted fields preserve existing venture terms; explicit null/blank clears them."""
    resolved: Dict[str, Optional[float]] = {}
    for field_name in ("ticket_min", "ticket_max"):
        if field_name in answers:
            try:
                resolved[field_name] = parse_positive_finite_inr(
                    answers.get(field_name),
                    field_name=field_name,
                    allow_none=True,
                )
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc
        else:
            resolved[field_name] = getattr(venture, field_name) if venture is not None else None
    return resolved["ticket_min"], resolved["ticket_max"]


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
    parsed_exp_str, derived_exp_bucket = _parse_experience_years_input(answers.get("experience_years"))

    # F-02: Validate authentic Founder-provided capital_target and arrangement BEFORE any DB mutations
    try:
        capital_target = parse_positive_finite_inr(
            answers.get("capital_target"),
            field_name="capital_target",
            allow_none=False,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    raw_arrangement = answers.get("proposed_arrangement")
    proposed_arrangement = str(raw_arrangement).strip() if raw_arrangement is not None else ""
    if not proposed_arrangement:
        raise HTTPException(status_code=422, detail="Explicit proposed_arrangement is required when submitting onboarding.")

    # Resolve target Venture read-only before mutating FounderProfile or Venture
    target_venture_id = payload.venture_id or answers.get("venture_id")
    if target_venture_id:
        venture = db.query(Venture).filter(Venture.id == str(target_venture_id)).first()
        if not venture:
            raise HTTPException(status_code=404, detail="Target venture not found.")
        if venture.founder_id != current_user.id:
            raise HTTPException(status_code=403, detail="You can only submit discovery for your own venture.")
    elif answers.get("create_new_venture") is True:
        venture = None
    else:
        venture = (
            db.query(Venture)
            .filter(Venture.founder_id == current_user.id)
            .order_by(Venture.created_at.desc())
            .first()
        )

    requested_status = (
        VerificationStatus.DRAFT
        if str(answers.get("verification_status") or "").upper() == "DRAFT"
        else None
    )
    effective_status = requested_status or (venture.verification_status if venture else VerificationStatus.UNDER_REVIEW)
    resolved_ticket_min, resolved_ticket_max = _resolve_submission_ticket_bounds(answers, venture)
    capital_target, resolved_ticket_min, resolved_ticket_max = _validate_venture_capital_and_tickets(
        capital_target=capital_target,
        ticket_min=resolved_ticket_min,
        ticket_max=resolved_ticket_max,
        verification_status=effective_status,
    )

    try:
        analysis = AIAssistantService.analyze_founder_onboarding(answers)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    prefilled = analysis["prefilled_story_blocks"]

    # 1. Upsert Founder-level profile (reused across ventures; experience never auto-verifies resilience)
    profile = db.query(FounderProfile).filter(FounderProfile.founder_id == current_user.id).first()
    raw_expertise = answers.get("core_expertise")
    if isinstance(raw_expertise, str):
        expertise = [raw_expertise.strip()] if raw_expertise.strip() else []
    elif isinstance(raw_expertise, list):
        expertise = [str(item).strip() for item in raw_expertise if str(item).strip()]
    else:
        expertise = []

    sanitized_answers: Dict[str, Any] = {k: v for k, v in answers.items() if v is not None}
    if parsed_exp_str is not None and derived_exp_bucket is not None:
        sanitized_answers["experience_years"] = parsed_exp_str
        sanitized_answers["experience_bucket"] = derived_exp_bucket
    else:
        sanitized_answers.pop("experience_bucket", None)

    def _pick_str(key: str, existing: Optional[str] = None) -> Optional[str]:
        val = answers.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
        return existing

    if not profile:
        profile = FounderProfile(
            founder_id=current_user.id,
            role_archetype=_pick_str("role_archetype"),
            experience_years=parsed_exp_str,
            core_expertise=expertise,
            continuity_backup_plan=_pick_str("continuity_backup_plan"),
            past_resilience_verified=False,
            three_year_goal=_pick_str("three_year_goal"),
            biggest_bottleneck=_pick_str("biggest_bottleneck"),
            investor_involvement_pref=_pick_str("investor_involvement_pref"),
            update_cadence=_pick_str("update_cadence"),
            ai_summary=(payload.ai_summary.strip() if payload.ai_summary and payload.ai_summary.strip() else analysis["founder_summary"]),
            raw_discovery_answers=sanitized_answers,
        )
        db.add(profile)
    else:
        profile.role_archetype = _pick_str("role_archetype", profile.role_archetype)
        if parsed_exp_str is not None:
            profile.experience_years = parsed_exp_str
        if expertise:
            profile.core_expertise = expertise
        profile.continuity_backup_plan = _pick_str("continuity_backup_plan", profile.continuity_backup_plan)
        profile.three_year_goal = _pick_str("three_year_goal", profile.three_year_goal)
        profile.biggest_bottleneck = _pick_str("biggest_bottleneck", profile.biggest_bottleneck)
        profile.investor_involvement_pref = _pick_str("investor_involvement_pref", profile.investor_involvement_pref)
        profile.update_cadence = _pick_str("update_cadence", profile.update_cadence)
        if payload.ai_summary and payload.ai_summary.strip():
            profile.ai_summary = payload.ai_summary.strip()
        elif not profile.ai_summary:
            profile.ai_summary = analysis["founder_summary"]
        merged_raw = dict(profile.raw_discovery_answers or {})
        merged_raw.update(sanitized_answers)
        for ticket_key, ticket_val in (("ticket_min", resolved_ticket_min), ("ticket_max", resolved_ticket_max)):
            if ticket_key in answers and ticket_val is None:
                merged_raw.pop(ticket_key, None)
        profile.raw_discovery_answers = merged_raw

    # 2. Target Venture persistence (validated above before DB writes)
    arrangement_details = {
        "collateral_type": answers.get("collateral_type"),
        "offered_return_rate": prefilled.get("offered_return_rate"),
        "equity_dilution_willingness": answers.get("equity_dilution_willingness"),
        "preferred_label": answers.get("proposed_arrangement"),
        "reporting_cadence": answers.get("update_cadence"),
    }
    continuity_plan = {
        "backup_operator": answers.get("continuity_backup_plan"),
        "note": prefilled.get("continuity_note") or "",
    }
    growth_plan = {
        "three_year_goal": answers.get("three_year_goal", ""),
        "biggest_bottleneck": answers.get("biggest_bottleneck", ""),
        "use_of_funds": answers.get("capital_use", []),
    }

    requested_sector = _normalize_sector(answers.get("sector")) if answers.get("sector") else "OTHER"

    if not venture:
        venture = Venture(
            founder_id=current_user.id,
            company_name=answers.get("company_name") or current_user.firm_or_company or f"{current_user.full_name}'s Venture",
            tag_line=answers.get("tag_line") or prefilled.get("use_of_funds_summary") or "",
            business_context=answers.get("business_context") or analysis["founder_summary"],
            sector=requested_sector or "OTHER",
            location=answers.get("location") or "",
            stage=answers.get("stage") or "OTHER",
            capital_target=capital_target,
            ticket_min=resolved_ticket_min,
            ticket_max=resolved_ticket_max,
            currency="INR",
            capital_structures=[proposed_arrangement],
            proposed_arrangement=proposed_arrangement,
            arrangement_details=arrangement_details,
            continuity_plan=continuity_plan,
            growth_plan=growth_plan,
            missing_information=sync_ticket_missing_information(
                None,
                resolved_ticket_min,
                resolved_ticket_max,
            ),
            custom_answers=sanitized_answers,
            verification_status=requested_status or VerificationStatus.UNDER_REVIEW,
        )
        db.add(venture)
    else:
        updated_custom = {**(venture.custom_answers or {}), **sanitized_answers}
        for ticket_key, ticket_val in (("ticket_min", resolved_ticket_min), ("ticket_max", resolved_ticket_max)):
            if ticket_key in answers and ticket_val is None:
                updated_custom.pop(ticket_key, None)
        venture.custom_answers = updated_custom
        if answers.get("sector"):
            venture.sector = requested_sector or venture.sector
        if answers.get("stage"):
            venture.stage = answers.get("stage")
        if answers.get("location"):
            venture.location = answers.get("location")
        venture.capital_target = capital_target
        venture.ticket_min = resolved_ticket_min
        venture.ticket_max = resolved_ticket_max
        venture.missing_information = sync_ticket_missing_information(
            venture.missing_information,
            resolved_ticket_min,
            resolved_ticket_max,
        )
        venture.proposed_arrangement = proposed_arrangement
        venture.capital_structures = [proposed_arrangement]
        venture.arrangement_details = {**(venture.arrangement_details or {}), **arrangement_details}
        venture.continuity_plan = {**(venture.continuity_plan or {}), **continuity_plan}
        venture.growth_plan = {**(venture.growth_plan or {}), **growth_plan}
        if requested_status is not None:
            venture.verification_status = requested_status
        invalidate_stale_venture_approvals(venture, db, reconcile_match_cases=True)
        venture.version += 1

    try:
        db.flush()
        recompute_matches_for_venture(db, venture)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(profile)
    db.refresh(venture)

    return {
        "status": "SUCCESS",
        "message": "Founder profile and venture discovery saved.",
        "founder_profile_id": profile.id,
        "venture_id": venture.id,
        "analysis": analysis,
    }

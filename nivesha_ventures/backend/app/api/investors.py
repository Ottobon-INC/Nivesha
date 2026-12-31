import json
import math
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import ValidationError
from sqlalchemy.orm import Session
from typing import List
from datetime import datetime, timezone

from app.models.database import get_db
from app.models.models import InvestorMandate, InvestorProfile, User, UserRole
from app.schemas.schemas import (
    InvestorMandateResponse,
    InvestorMandateRequest,
    InvestorProfileResponse,
    InvestorProfileUpdateRequest,
    InvestorAnalyzeRequest,
    InvestorAnalyzeResponse,
    InvestorOnboardingSubmitRequest,
)
from app.services.ai_service import AIAssistantService
from app.services.matching_service import NOT_SPECIFIED, recompute_matches_for_mandate
from app.api.auth import get_current_user
from app.api.onboarding import (
    _ANALYZE_MAX_CONTENT_LENGTH_BYTES,
    _enforce_analyze_rate_limit,
    _reject_non_finite_json_constant,
)
from app.api.ventures import _sanitize_validation_errors

router = APIRouter(prefix="/mandates", tags=["mandates"])


@router.get("", response_model=List[InvestorMandateResponse])
def list_all_mandates(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Allows reviewers to list all mandates and investors to inspect only their own mandate."""
    if current_user.role == UserRole.REVIEWER:
        mandates = db.query(InvestorMandate).order_by(InvestorMandate.created_at.desc()).all()
    elif current_user.role == UserRole.INVESTOR:
        mandates = (
            db.query(InvestorMandate)
            .filter(InvestorMandate.investor_id == current_user.id)
            .order_by(InvestorMandate.created_at.desc())
            .all()
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Founders are not authorized to access investor mandates.",
        )
    return [InvestorMandateResponse.model_validate(m) for m in mandates]


@router.get("/me", response_model=InvestorMandateResponse)
def get_my_mandate(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.INVESTOR:
        raise HTTPException(status_code=403, detail="Only investors have an investment mandate.")

    mandate = db.query(InvestorMandate).filter(InvestorMandate.investor_id == current_user.id).first()
    if not mandate:
        # Never invent preferences: nothing is stored or matched until the investor saves their own
        raise HTTPException(status_code=404, detail="Investment preferences not set yet.")

    return InvestorMandateResponse.model_validate(mandate)


def _check_investment_amounts(smallest, largest) -> None:
    if any(amount is not None and (not math.isfinite(amount) or amount <= 0) for amount in (smallest, largest)):
        raise HTTPException(status_code=422, detail="The investment amount must be more than zero.")
    if smallest is not None and largest is not None and smallest > largest:
        raise HTTPException(status_code=422, detail="The smallest amount cannot be more than the largest amount.")


@router.patch("/me", response_model=InvestorMandateResponse)
def update_my_mandate(
    payload: InvestorMandateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.INVESTOR:
        raise HTTPException(status_code=403, detail="Only investors can modify mandate parameters.")

    mandate = db.query(InvestorMandate).filter(InvestorMandate.investor_id == current_user.id).first()
    update_data = payload.model_dump(exclude_unset=True)
    update_data.pop("investor_id", None)  # Owner always comes from authenticated token
    amounts = {key: update_data.get(key, getattr(mandate, key, None)) for key in ("ticket_min", "ticket_max")}
    if any(key in update_data for key in amounts):
        _check_investment_amounts(amounts["ticket_min"], amounts["ticket_max"])

    if not mandate:
        # These columns are required; record "not stated" instead of an assumed answer
        for field in ("time_horizon", "desired_involvement", "willing_to_follow_up"):
            update_data[field] = update_data.get(field) or NOT_SPECIFIED
        mandate = InvestorMandate(investor_id=current_user.id, **update_data)
        db.add(mandate)
    else:
        for field, value in update_data.items():
            setattr(mandate, field, value)
        mandate.version += 1
        mandate.updated_at = datetime.now(timezone.utc)

    db.flush()
    profile = db.query(InvestorProfile).filter(InvestorProfile.investor_id == current_user.id).first()
    recompute_matches_for_mandate(db, mandate, profile)
    db.commit()
    db.refresh(mandate)
    return InvestorMandateResponse.model_validate(mandate)


def _serialize_investor_profile(user: User, profile: InvestorProfile) -> InvestorProfileResponse:
    return InvestorProfileResponse(
        id=profile.id,
        investor_id=profile.investor_id,
        full_name=user.full_name,
        email=user.email,
        title=user.title,
        firm_or_company=user.firm_or_company,
        bio=user.bio,
        investor_type=profile.investor_type,
        investing_capacity_type=profile.investing_capacity_type,
        professional_background=profile.professional_background or [],
        past_private_investments=profile.past_private_investments,
        experience_level=profile.experience_level,
        prior_structures_used=profile.prior_structures_used or [],
        evaluation_priorities=profile.evaluation_priorities or [],
        primary_objective=profile.primary_objective,
        risk_tolerance_level=profile.risk_tolerance_level,
        risk_clarifications=profile.risk_clarifications or {},
        expected_evidence=profile.expected_evidence or [],
        onboarding_completed=profile.onboarding_completed,
        ai_summary=profile.ai_summary,
        raw_discovery_answers=profile.raw_discovery_answers or {},
    )


@router.post("/onboarding/analyze", response_model=InvestorAnalyzeResponse)
async def analyze_investor_onboarding(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.INVESTOR:
        raise HTTPException(
            status_code=403,
            detail="Only investors can analyze investor onboarding responses.",
        )

    # Reuse the shared per-user sliding-window limiter before reading/parsing request bytes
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
            raise HTTPException(
                status_code=413,
                detail="Onboarding analysis payload exceeds maximum request size.",
            )

    # Stream-check actual body bytes so missing/spoofed Content-Length cannot bypass the 64KB cap
    chunks: List[bytes] = []
    total_bytes = 0
    async for chunk in request.stream():
        total_bytes += len(chunk)
        if total_bytes > _ANALYZE_MAX_CONTENT_LENGTH_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Onboarding analysis payload exceeds maximum request size.",
            )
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
        payload = InvestorAnalyzeRequest.model_validate(parsed_body)
    except ValidationError as exc:
        raise HTTPException(
            status_code=422,
            detail=_sanitize_validation_errors(exc.errors(include_input=False)),
        ) from exc

    result = AIAssistantService.analyze_investor_onboarding(
        payload.answers,
        payload.natural_language_note,
    )
    return InvestorAnalyzeResponse(**result)


@router.get("/investor-profile", response_model=InvestorProfileResponse)
def get_my_investor_profile(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.INVESTOR:
        raise HTTPException(status_code=403, detail="Only investors have an investor profile.")
    profile = db.query(InvestorProfile).filter(InvestorProfile.investor_id == current_user.id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Investor profile not completed yet.")
    return _serialize_investor_profile(current_user, profile)


@router.patch("/investor-profile", response_model=InvestorProfileResponse)
def update_my_investor_profile(
    payload: InvestorProfileUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.INVESTOR:
        raise HTTPException(status_code=403, detail="Only investors can update an investor profile.")

    if payload.full_name is not None and payload.full_name.strip():
        current_user.full_name = payload.full_name.strip()
    if payload.title is not None:
        current_user.title = payload.title.strip() or None
    if payload.firm_or_company is not None:
        current_user.firm_or_company = payload.firm_or_company.strip() or None
    if payload.bio is not None:
        current_user.bio = payload.bio.strip() or None

    profile = db.query(InvestorProfile).filter(InvestorProfile.investor_id == current_user.id).first()
    if not profile:
        profile = InvestorProfile(investor_id=current_user.id)
        db.add(profile)

    raw = dict(profile.raw_discovery_answers or {})
    for field in [
        "investor_type",
        "investing_capacity_type",
        "professional_background",
        "past_private_investments",
        "experience_level",
        "prior_structures_used",
        "evaluation_priorities",
        "primary_objective",
        "risk_tolerance_level",
        "expected_evidence",
    ]:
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
    return _serialize_investor_profile(current_user, profile)


@router.post("/onboarding/submit")
def submit_investor_onboarding(
    payload: InvestorOnboardingSubmitRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.INVESTOR:
        raise HTTPException(status_code=403, detail="Only investors can submit investor onboarding.")

    answers = payload.answers
    analysis = AIAssistantService.analyze_investor_onboarding(answers)
    proposed = analysis["proposed_mandate"]
    confirmed = {**proposed, **(payload.confirmed_mandate or {})}

    def _amount(key):
        value = confirmed.get(key)
        if value in (None, ""):
            return None
        try:
            return float(value)
        except (TypeError, ValueError):
            return 0.0

    ticket_min, ticket_max = _amount("ticket_min"), _amount("ticket_max")
    _check_investment_amounts(ticket_min, ticket_max)

    # 1. Upsert InvestorProfile (background & risk separate from matching mandate)
    profile = db.query(InvestorProfile).filter(InvestorProfile.investor_id == current_user.id).first()
    if not profile:
        profile = InvestorProfile(investor_id=current_user.id)
        db.add(profile)

    def _as_list(val):
        if isinstance(val, list):
            return val
        if isinstance(val, str) and val.strip():
            return [val.strip()]
        return []

    profile.investor_type = answers.get("investor_type")
    profile.investing_capacity_type = answers.get("investing_capacity_type")
    profile.professional_background = _as_list(answers.get("professional_background"))
    past_val = answers.get("past_private_investments")
    if isinstance(past_val, bool):
        profile.past_private_investments = past_val
    elif isinstance(past_val, str):
        profile.past_private_investments = past_val.lower() == "yes"
    profile.experience_level = answers.get("experience_level")
    profile.prior_structures_used = _as_list(answers.get("prior_structures_used"))
    profile.evaluation_priorities = _as_list(answers.get("evaluation_priorities"))
    profile.primary_objective = answers.get("primary_objective")
    profile.risk_tolerance_level = answers.get("risk_tolerance_level")
    profile.risk_clarifications = answers.get("risk_clarifications") or {}
    profile.expected_evidence = _as_list(answers.get("expected_evidence"))
    profile.onboarding_completed = True
    profile.ai_summary = payload.ai_summary or analysis["investor_summary"]
    profile.raw_discovery_answers = answers

    # 2. Upsert confirmed InvestorMandate (authoritative for 7-point Matching Engine)
    mandate = db.query(InvestorMandate).filter(InvestorMandate.investor_id == current_user.id).first()
    if not mandate:
        mandate = InvestorMandate(
            investor_id=current_user.id,
            firm_name=current_user.firm_or_company or current_user.full_name,
            # Required columns: record "not stated" instead of an assumed answer
            time_horizon=NOT_SPECIFIED,
            desired_involvement=NOT_SPECIFIED,
            willing_to_follow_up=NOT_SPECIFIED,
        )
        db.add(mandate)
    else:
        mandate.version += 1

    # Only what the investor stated is written. A skipped question keeps what they saved before, if anything.
    for field in ("target_sectors", "mandatory_sectors", "target_stages", "locations", "mandatory_arrangements"):
        if field in confirmed:
            setattr(mandate, field, _as_list(confirmed[field]))
    if "accepted_arrangements" in confirmed:
        mandate.accepted_arrangements = mandate.acceptable_structures = _as_list(confirmed["accepted_arrangements"])
    if "ticket_min" in confirmed or "ticket_max" in confirmed:
        mandate.ticket_min, mandate.ticket_max = ticket_min, ticket_max
    # Follow-up is worked out from involvement, so an unchanged involvement keeps the follow-up chosen elsewhere
    if confirmed.get("desired_involvement") == mandate.desired_involvement and mandate.willing_to_follow_up != NOT_SPECIFIED:
        confirmed.pop("willing_to_follow_up", None)
    for field in ("time_horizon", "desired_involvement", "willing_to_follow_up", "thesis_summary"):
        if confirmed.get(field):
            setattr(mandate, field, str(confirmed[field]))
    mandate.flexible_preferences = {
        **(mandate.flexible_preferences or {}),
        "expected_evidence": profile.expected_evidence,
        "evaluation_priorities": profile.evaluation_priorities,
    }

    db.flush()
    recompute_matches_for_mandate(db, mandate, profile)
    db.commit()
    db.refresh(profile)
    db.refresh(mandate)

    return {
        "status": "SUCCESS",
        "investor_profile": _serialize_investor_profile(current_user, profile),
        "mandate": InvestorMandateResponse.model_validate(mandate),
    }

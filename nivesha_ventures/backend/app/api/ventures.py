from copy import deepcopy
from datetime import datetime, timezone
import json
import math
from fastapi import APIRouter, Depends, HTTPException, Request, status, Query
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from sqlalchemy import text
from sqlalchemy.orm import Session
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from app.core.config import MIN_OPPORTUNITY_AMOUNT

from app.models.database import get_db
from app.models.models import (
    Connection,
    ConnectionStatus,
    CorrectionRequest,
    MatchCase,
    OPEN_REQUEST,
    ReviewStage,
    User,
    UserRole,
    Venture,
    VerificationStatus,
)
from app.schemas.schemas import (
    VentureCardResponse,
    VentureDetailResponse,
    VentureCreateRequest,
    VentureUpdateRequest,
    AddImageRequest,
)
from app.api.auth import get_current_user
from app.services.confidentiality_service import (
    PUBLISHED_STATUSES,
    WITHHELD_FOUNDER_NAME,
    apply_level_visibility_envelopes,
    can_see_founder_identity,
    get_max_confidentiality_rank,
    has_valid_post_consent_access,
    is_venture_visible_to,
    redact_calculated_metrics,
    scrub_founder_identity,
    visible_ventures_filter,
    strip_restricted_reviewer_subfields,
)
from app.services.financial_metrics_service import (
    CONFIDENTIALITY_RANK,
    compute_all_financial_metrics,
    parse_positive_finite_inr,
)
from app.services.matching_service import (
    FACILITATION_STAGES,
    reconcile_appointments_on_stage_change,
    recompute_matches_for_venture,
)

def _sanitize_validation_errors(errors: Sequence[Any]) -> List[Dict[str, Any]]:
    """Serialize validation errors safely without echoing submitted input or crashing on non-finite floats."""
    sanitized: List[Dict[str, Any]] = []
    for err in errors:
        if not isinstance(err, dict):
            sanitized.append({"msg": str(err)})
            continue
        item: Dict[str, Any] = {}
        for k, v in err.items():
            if k == "input":
                continue
            if k == "ctx" and isinstance(v, dict):
                clean_ctx: Dict[str, Any] = {}
                for ck, cv in v.items():
                    if isinstance(cv, float) and not math.isfinite(cv):
                        clean_ctx[ck] = str(cv)
                    elif isinstance(cv, Exception):
                        clean_ctx[ck] = str(cv)
                    else:
                        clean_ctx[ck] = cv
                item[k] = clean_ctx
            elif isinstance(v, float) and not math.isfinite(v):
                item[k] = str(v)
            else:
                item[k] = v
        sanitized.append(item)
    return sanitized


class _SafeValidationRoute(APIRoute):
    """Ensure Pydantic/FastAPI validation failures never leak input or crash on raw NaN/Infinity."""

    def get_route_handler(self) -> Callable[..., Any]:
        original_route_handler = super().get_route_handler()

        async def custom_route_handler(request: Request) -> Any:
            try:
                return await original_route_handler(request)
            except RequestValidationError as exc:
                return JSONResponse(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    content={"detail": _sanitize_validation_errors(exc.errors())},
                )

        return custom_route_handler


router = APIRouter(prefix="/ventures", tags=["ventures"], route_class=_SafeValidationRoute)

_CANONICAL_SECTOR_ALIASES = {
    "FOOD HOSPITALITY": "Food & Beverage / Hospitality",
    "FOOD_HOSPITALITY": "Food & Beverage / Hospitality",
    "RESTAURANTS": "Food & Beverage / Hospitality",
    "FILM ENTERTAINMENT": "Film / Entertainment",
    "FILM_ENTERTAINMENT": "Film / Entertainment",
    "FILM_PRODUCTION": "Film / Entertainment",
    "MANUFACTURING CONSUMER": "Manufacturing / Consumer Brand",
    "MANUFACTURING_CONSUMER": "Manufacturing / Consumer Brand",
    "MANUFACTURING DEBT": "Manufacturing / Industrial",
    "MANUFACTURING_DEBT": "Manufacturing / Industrial",
    "LOGISTICS RURAL": "Logistics / Rural Delivery",
    "LOGISTICS_RURAL": "Logistics / Rural Delivery",
    "HEALTHCARE HOSPITAL": "Healthcare / Hospital",
    "HEALTHCARE_HOSPITAL": "Healthcare / Hospital",
    "REAL ESTATE LAND": "Real Estate / Land Development",
    "REAL_ESTATE_LAND": "Real Estate / Land Development",
}

_MATERIAL_VENTURE_FIELDS = {
    "sector",
    "stage",
    "location",
    "capital_target",
    "ticket_min",
    "ticket_max",
    "capital_structures",
    "proposed_arrangement",
    "arrangement_details",
    "operating_track_record",
    "growth_plan",
    "continuity_plan",
    "custom_answers",
    "missing_information",
    "verification_status",
}

_MATERIAL_STORY_STRUCTURED_KEYS = (
    "governance_risk_exit",
    "risk_register",
    "legal_disputes",
    "pending_regulatory_approvals",
    "info_access_rights",
    "dispute_resolution_mechanism",
    "proposed_exit_mechanism",
    "exit_conditions_and_dependencies",
)


def _has_material_venture_story_change(
    old_story: Optional[Dict[str, Any]],
    new_story: Optional[Dict[str, Any]],
) -> bool:
    """Treat structured risk, legal, governance, and exit changes inside venture_story as material."""
    old_dict = old_story if isinstance(old_story, dict) else {}
    new_dict = new_story if isinstance(new_story, dict) else {}
    for key in _MATERIAL_STORY_STRUCTURED_KEYS:
        if key in new_dict and old_dict.get(key) != new_dict.get(key):
            return True
    return False


def _normalize_sector(sector: Optional[str]) -> Optional[str]:
    if not sector:
        return sector
    key = sector.strip().upper().replace("-", "_")
    return _CANONICAL_SECTOR_ALIASES.get(key, sector.strip())


_RESERVED_REVIEWER_JSON_KEYS = {
    "due_diligence_findings",
    "diligence_brief",
    "verified_by_reviewer_id",
    "verified_at",
    "reviewer_approved",
    "reviewer_notes",
    "reviewer_status",
    "verification_status",
}

_DISALLOWED_FOUNDER_CLAIM_STATUSES = {
    "VERIFIED",
    "PARTLY_VERIFIED",
    "PARTIALLY_VERIFIED",
    "CHECKED_AGAINST_SOURCE",
}


def _assert_no_reviewer_fields_in_nested_json(value: Any, path: str = "payload") -> None:
    """Reject nested payloads attempting to inject reviewer-controlled keys."""
    if isinstance(value, dict):
        for k, v in value.items():
            if str(k).strip().lower() in _RESERVED_REVIEWER_JSON_KEYS:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Founders cannot modify reviewer-controlled field '{k}' ({path}).",
                )
            _assert_no_reviewer_fields_in_nested_json(v, f"{path}.{k}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_no_reviewer_fields_in_nested_json(item, f"{path}[{idx}]")


def _validate_and_sanitize_founder_payload(
    payload_dicts: Dict[str, Any],
    explicit_due_diligence: Optional[Dict[str, Any]],
) -> None:
    """Enforce reviewer separation & structural integrity without blocking valid drafts."""
    if explicit_due_diligence:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Founders cannot modify reviewer due_diligence_findings directly; submit evidence under custom_answers.founder_evidence.claims.",
        )
    for field_name, value in payload_dicts.items():
        if value is not None:
            try:
                json.dumps(value, allow_nan=False)
            except (TypeError, ValueError) as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"{field_name} must contain valid finite JSON values.",
                ) from exc
            _assert_no_reviewer_fields_in_nested_json(value, field_name)

    cont = payload_dicts.get("continuity_plan") or {}
    gov = (cont.get("founder_governance") or {}) if isinstance(cont, dict) else {}
    if isinstance(gov, dict):
        own = gov.get("founder_ownership_pct")
        if own is not None and (float(own) < 0 or float(own) > 100):
            raise HTTPException(status_code=422, detail="founder_ownership_pct (#4) must be between 0 and 100.")
        pers_cap = gov.get("personal_capital_invested_inr")
        if isinstance(pers_cap, dict):
            if pers_cap.get("status") == "NOT_APPLICABLE":
                raise HTTPException(status_code=422, detail="Personal capital invested (#3) cannot be marked NOT_APPLICABLE; enter INR >= 0.")
            if pers_cap.get("status") == "PROVIDED" and pers_cap.get("value") is not None and float(pers_cap["value"]) < 0:
                raise HTTPException(status_code=422, detail="Personal capital invested (#3) cannot be negative.")

    arr = payload_dicts.get("arrangement_details") or {}
    if isinstance(arr, dict):
        cap_val = arr.get("capital_and_valuation") or {}
        if isinstance(cap_val, dict):
            alloc_items = cap_val.get("capital_allocation_items") or []
            if isinstance(alloc_items, list):
                for item in alloc_items:
                    if isinstance(item, dict) and "contingency" in f"{item.get('category', '')} {item.get('item', '')}".lower():
                        raise HTTPException(
                            status_code=422,
                            detail="Record contingency only in dedicated Requirement #57, not inside #54 capital_allocation_items.",
                        )
        rets = arr.get("returns") or {}
        if isinstance(rets, dict):
            follow_on = rets.get("additional_capital_obligations") or {}
            if isinstance(follow_on, dict) and isinstance(follow_on.get("amount_inr"), dict):
                amt = follow_on["amount_inr"].get("value")
                if amt is not None and float(amt) < 0:
                    raise HTTPException(status_code=422, detail="Follow-on capital obligation (#60) amount cannot be negative.")

    track = payload_dicts.get("operating_track_record") or {}
    if isinstance(track, dict):
        pos = track.get("current_position") or {}
        if isinstance(pos, dict):
            cl = pos.get("contingent_liabilities") or {}
            if isinstance(cl, dict) and isinstance(cl.get("amount_inr"), dict):
                amt = cl["amount_inr"].get("value")
                if amt is not None and float(amt) < 0:
                    raise HTTPException(status_code=422, detail="Contingent liabilities (#30) amount cannot be negative.")

    story = payload_dicts.get("venture_story") or {}
    if isinstance(story, dict):
        gre = story.get("governance_risk_exit") or {}
        if isinstance(gre, dict):
            for rk in gre.get("risk_register") or []:
                if isinstance(rk, dict) and rk.get("likelihood") is not None:
                    lk = str(rk["likelihood"]).upper()
                    if lk not in {"LOW", "MEDIUM", "HIGH"}:
                        raise HTTPException(status_code=422, detail="Risk likelihood (#64) must be LOW, MEDIUM, or HIGH.")


def _sanitize_founder_custom_answers(raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Validate and normalize founder evidence claims without dropping user metadata."""
    cleaned = dict(raw or {})
    evidence = cleaned.get("founder_evidence")
    if isinstance(evidence, dict) and isinstance(evidence.get("claims"), list):
        sanitized_claims = []
        for item in evidence["claims"]:
            if not isinstance(item, dict):
                continue
            claim = dict(item)
            raw_status = str(claim.get("submission_status") or claim.get("status") or "").strip().upper()
            if raw_status in _DISALLOWED_FOUNDER_CLAIM_STATUSES:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Founders cannot self-assign VERIFIED or reviewer verification statuses to evidence claims.",
                )
            if raw_status in {"PENDING_EVIDENCE", "UNRESOLVED_CHECK", "OPEN_QUESTION"}:
                normalized_status = "PENDING_EVIDENCE"
            else:
                normalized_status = "SUBMITTED"
            claim["submission_status"] = normalized_status
            if "status" in claim:
                claim["status"] = normalized_status
            sanitized_claims.append(claim)
        cleaned["founder_evidence"] = {**evidence, "claims": sanitized_claims}
    return cleaned


def invalidate_stale_venture_approvals(
    v: Venture,
    db: Session,
    *,
    reconcile_match_cases: bool = True,
) -> None:
    """Invalidate stale verification, match facilitation approvals, and facilitated connections after material edits."""
    now = datetime.now(timezone.utc)
    if v.verification_status in {VerificationStatus.VERIFIED, VerificationStatus.PARTIALLY_VERIFIED}:
        v.verification_status = VerificationStatus.UNDER_REVIEW

    if reconcile_match_cases:
        active_cases = (
            db.query(MatchCase)
            .filter(
                MatchCase.venture_id == v.id,
                MatchCase.review_stage.in_(FACILITATION_STAGES),
            )
            .all()
        )
        for mc in active_cases:
            prev_stage = mc.review_stage
            reconcile_appointments_on_stage_change(
                db,
                mc,
                prev_stage,
                ReviewStage.AWAITING_REVIEW,
                decline_note="Invalidated: match data changed",
                scheduled_note="Match data changed after confirmation; re-review required",
                now=now,
            )
            mc.review_stage = ReviewStage.AWAITING_REVIEW
            mc.updated_at = now

    # Both pending and previously facilitated connections require renewed reviewer confirmation after material edits
    db.query(Connection).filter(
        Connection.venture_id == v.id,
        Connection.status.in_([ConnectionStatus.REQUESTED, ConnectionStatus.CONNECTED]),
        Connection.reviewer_approved == True,
    ).update({
        "reviewer_approved": False,
        "status": ConnectionStatus.REQUESTED,
        "connected_at": None,
    }, synchronize_session=False)


def _caller_has_post_consent_access(v: Venture, current_user: User, db: Session) -> bool:
    return has_valid_post_consent_access(v, current_user, db)


def _filter_calculated_metrics_by_confidentiality(
    raw_metrics_envelope: Dict[str, Any],
    v: Venture,
    current_user: User,
    db: Session,
) -> Dict[str, Any]:
    """Redact POST_CONSENT / RESTRICTED_REVIEWER computed metrics unless authorized."""
    max_allowed_rank = get_max_confidentiality_rank(v, current_user, db)
    return redact_calculated_metrics(raw_metrics_envelope, max_allowed_rank)


_MISSING_TICKET_RANGE_NOTE = "Missing investment ticket range (ticket_min and ticket_max pending Story Builder input)"
_MISSING_TICKET_MIN_NOTE = "Missing minimum investment ticket (ticket_min pending Story Builder input)"
_MISSING_TICKET_MAX_NOTE = "Missing maximum investment ticket (ticket_max pending Story Builder input)"
_TICKET_MISSING_NOTES = {
    _MISSING_TICKET_RANGE_NOTE,
    _MISSING_TICKET_MIN_NOTE,
    _MISSING_TICKET_MAX_NOTE,
}


def sync_ticket_missing_information(
    existing: Optional[List[str]],
    ticket_min: Optional[float],
    ticket_max: Optional[float],
) -> List[str]:
    """Keep missing_information aligned with null/incomplete ticket bounds without touching domain notes."""
    items: List[str] = []
    for item in (existing or []):
        text = str(item).strip()
        if text and text not in _TICKET_MISSING_NOTES:
            items.append(text)
    if ticket_min is None and ticket_max is None:
        items.append(_MISSING_TICKET_RANGE_NOTE)
    elif ticket_min is None:
        items.append(_MISSING_TICKET_MIN_NOTE)
    elif ticket_max is None:
        items.append(_MISSING_TICKET_MAX_NOTE)
    return items


def _validate_venture_capital_and_tickets(
    *,
    capital_target: Any,
    ticket_min: Any,
    ticket_max: Any,
    verification_status: VerificationStatus,
) -> Tuple[float, Optional[float], Optional[float]]:
    """Enforce positive finite capital_target, ₹10L floor for non-DRAFT ventures, and 0 < ticket_min <= ticket_max <= capital_target."""
    try:
        cap_val = parse_positive_finite_inr(capital_target, field_name="capital_target", allow_none=False)
        t_min = parse_positive_finite_inr(ticket_min, field_name="ticket_min", allow_none=True)
        t_max = parse_positive_finite_inr(ticket_max, field_name="ticket_max", allow_none=True)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if verification_status != VerificationStatus.DRAFT and cap_val < MIN_OPPORTUNITY_AMOUNT:
        raise HTTPException(
            status_code=422,
            detail=f"capital_target must be at least ₹{int(MIN_OPPORTUNITY_AMOUNT):,} (₹10 Lakhs) for non-draft ventures.",
        )
    if t_min is not None and t_min > cap_val:
        raise HTTPException(status_code=422, detail="ticket_min cannot exceed capital_target.")
    if t_max is not None and t_max > cap_val:
        raise HTTPException(status_code=422, detail="ticket_max cannot exceed capital_target.")
    if t_min is not None and t_max is not None and t_min > t_max:
        raise HTTPException(status_code=422, detail="ticket_min cannot exceed ticket_max.")
    return float(cap_val), t_min, t_max


def _build_card_for_rank(
    v: Venture,
    *,
    max_allowed_rank: int,
    caller_role: Optional[UserRole],
    conn_status: Optional[ConnectionStatus] = None,
    conn_id: Optional[str] = None,
) -> VentureCardResponse:
    envelopes = apply_level_visibility_envelopes(
        arrangement=v.arrangement_details or {},
        operating=v.operating_track_record or {},
        growth=v.growth_plan or {},
        continuity=v.continuity_plan or {},
        story=v.venture_story or {},
        custom=v.custom_answers or {},
        max_allowed_rank=max_allowed_rank,
    )
    identity_visible = can_see_founder_identity(max_allowed_rank)
    founder_name = v.founder.full_name if v.founder and identity_visible else WITHHELD_FOUNDER_NAME
    founder_title = v.founder.title if v.founder and identity_visible else None
    safe_findings = strip_restricted_reviewer_subfields(v.due_diligence_findings or {}, caller_role)

    def safe(value: Any) -> Any:
        return scrub_founder_identity(value, v, max_allowed_rank)

    return VentureCardResponse(
        id=v.id,
        founder_id=v.founder_id if identity_visible else None,
        founder_name=founder_name,
        founder_title=founder_title,
        founder_identity_visible=identity_visible,
        company_name=v.company_name,
        tag_line=safe(v.tag_line),
        business_context=safe(v.business_context),
        sector=v.sector,
        location=v.location,
        stage=v.stage,
        capital_target=v.capital_target,
        ticket_min=v.ticket_min,
        ticket_max=v.ticket_max,
        currency=v.currency,
        capital_structures=v.capital_structures or [],
        verification_status=v.verification_status,
        traction_metrics=safe(v.traction_metrics or []),
        created_at=v.created_at,
        connection_status=conn_status,
        connection_id=conn_id,
        hero_image_url=v.hero_image_url,
        gallery_urls=v.gallery_urls or [],
        proposed_arrangement=v.proposed_arrangement or "LOAN",
        arrangement_details=safe(envelopes["arrangement_details"]),
        operating_track_record=safe(envelopes["operating_track_record"]),
        growth_plan=safe(envelopes["growth_plan"]),
        continuity_plan=safe(envelopes["continuity_plan"]),
        due_diligence_findings=safe(safe_findings),
        missing_information=safe(v.missing_information or []),
        venture_story=safe(envelopes["venture_story"]),
        version=v.version,
    )


def _build_detail_for_rank(
    v: Venture,
    *,
    max_allowed_rank: int,
    caller_role: Optional[UserRole],
    conn_status: Optional[ConnectionStatus] = None,
    conn_id: Optional[str] = None,
) -> VentureDetailResponse:
    envelopes = apply_level_visibility_envelopes(
        arrangement=v.arrangement_details or {},
        operating=v.operating_track_record or {},
        growth=v.growth_plan or {},
        continuity=v.continuity_plan or {},
        story=v.venture_story or {},
        custom=v.custom_answers or {},
        max_allowed_rank=max_allowed_rank,
    )
    card = _build_card_for_rank(
        v,
        max_allowed_rank=max_allowed_rank,
        caller_role=caller_role,
        conn_status=conn_status,
        conn_id=conn_id,
    )
    raw_calcs = compute_all_financial_metrics(
        capital_target=v.capital_target,
        operating_track_record=v.operating_track_record or {},
        growth_plan=v.growth_plan or {},
        arrangement_details=v.arrangement_details or {},
    )
    safe_calcs = redact_calculated_metrics(raw_calcs, max_allowed_rank)
    safe_brief = strip_restricted_reviewer_subfields(v.diligence_brief or {}, caller_role)
    return VentureDetailResponse(
        **card.model_dump(),
        # The full pitch deck and founder video name the founder, so they follow the same approval rule
        pitch_deck_url=v.pitch_deck_url if card.founder_identity_visible else None,
        video_url=v.video_url if card.founder_identity_visible else None,
        diligence_brief=scrub_founder_identity(safe_brief, v, max_allowed_rank),
        custom_answers=scrub_founder_identity(envelopes["custom_answers"], v, max_allowed_rank),
        calculated_metrics=safe_calcs,
    )


def _build_detail_response(v: Venture, current_user: User, db: Session) -> VentureDetailResponse:
    conn_status = None
    conn_id = None
    if current_user.role == UserRole.INVESTOR:
        conn = (
            db.query(Connection)
            .filter(Connection.venture_id == v.id, Connection.investor_id == current_user.id)
            .first()
        )
        if conn:
            conn_status = conn.status
            conn_id = conn.id
    max_allowed_rank = get_max_confidentiality_rank(v, current_user, db)
    return _build_detail_for_rank(
        v,
        max_allowed_rank=max_allowed_rank,
        caller_role=current_user.role,
        conn_status=conn_status,
        conn_id=conn_id,
    )


def build_card_response(v: Venture, current_user: Optional[User], db: Session) -> VentureCardResponse:
    conn_status = None
    conn_id = None

    if current_user and current_user.role == UserRole.INVESTOR:
        conn = (
            db.query(Connection)
            .filter(Connection.venture_id == v.id, Connection.investor_id == current_user.id)
            .first()
        )
        if conn:
            conn_status = conn.status
            conn_id = conn.id

    max_allowed_rank = get_max_confidentiality_rank(v, current_user, db)
    return _build_card_for_rank(
        v,
        max_allowed_rank=max_allowed_rank,
        caller_role=current_user.role if current_user else None,
        conn_status=conn_status,
        conn_id=conn_id,
    )


@router.get("", response_model=List[VentureCardResponse])
def list_ventures(
    sector: Optional[str] = Query(None),
    stage: Optional[str] = Query(None),
    min_ticket: Optional[float] = Query(None),
    max_ticket: Optional[float] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(Venture)

    # Investors and other founders only see ventures a reviewer has finished checking
    visibility = visible_ventures_filter(current_user, db)
    if visibility is not None:
        query = query.filter(visibility)

    if sector and sector.lower() != "all":
        query = query.filter(Venture.sector.ilike(f"%{sector}%"))
    if stage and stage.lower() != "all":
        query = query.filter(Venture.stage == stage)
    if min_ticket is not None:
        query = query.filter(Venture.ticket_min >= min_ticket)
    if max_ticket is not None:
        query = query.filter(Venture.ticket_max <= max_ticket)
    if search:
        search_filter = f"%{search}%"
        query = query.filter(
            (Venture.company_name.ilike(search_filter))
            | (Venture.tag_line.ilike(search_filter))
            | (Venture.business_context.ilike(search_filter))
            | (Venture.sector.ilike(search_filter))
            | (Venture.location.ilike(search_filter))
        )

    ventures = query.order_by(Venture.created_at.desc()).all()
    cards = [build_card_response(v, current_user, db) for v in ventures]
    if search:
        # Match only on text the caller can see, so searching a founder's name does not reveal their venture
        term = search.lower()
        cards = [
            c for c in cards
            if c.founder_identity_visible
            or any(term in (text or "").lower() for text in (c.company_name, c.tag_line, c.business_context, c.sector, c.location))
        ]
    return cards


@router.get("/me", response_model=List[VentureDetailResponse])
def list_my_ventures(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return all ventures owned by the authenticated founder for multi-venture management."""
    if current_user.role != UserRole.FOUNDER:
        raise HTTPException(status_code=403, detail="Only founders have active venture showcases.")

    ventures = (
        db.query(Venture)
        .filter(Venture.founder_id == current_user.id)
        .order_by(Venture.created_at.desc())
        .all()
    )
    return [_build_detail_response(v, current_user, db) for v in ventures]


@router.get("/me/current", response_model=VentureDetailResponse)
def get_my_venture(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.FOUNDER:
        raise HTTPException(status_code=403, detail="Only founders have an active venture showcase.")

    v = db.query(Venture).filter(Venture.founder_id == current_user.id).first()
    if not v:
        raise HTTPException(status_code=404, detail="No venture profile created yet.")

    return _build_detail_response(v, current_user, db)


@router.get("/{id}/preview", response_model=VentureDetailResponse)
def preview_venture_for_founder(
    id: str,
    mode: str = Query("INVESTOR_PRE_CONSENT"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Read-only PDP preview projection for owning Founder (no DB writes, no consent mutation)."""
    v = db.query(Venture).filter(Venture.id == id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Venture not found.")

    if current_user.role != UserRole.REVIEWER and (
        current_user.role != UserRole.FOUNDER or v.founder_id != current_user.id
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the owning founder or an authorized reviewer can open a venture PDP preview.",
        )

    normalized_mode = mode.strip().upper()
    if normalized_mode == "INVESTOR_PRE_CONSENT":
        return _build_detail_for_rank(
            v,
            max_allowed_rank=CONFIDENTIALITY_RANK["AUTHORIZED_INVESTOR"],
            caller_role=UserRole.INVESTOR,
            conn_status=None,
            conn_id=None,
        )
    if normalized_mode == "INVESTOR_POST_CONSENT":
        return _build_detail_for_rank(
            v,
            max_allowed_rank=CONFIDENTIALITY_RANK["POST_CONSENT"],
            caller_role=UserRole.INVESTOR,
            conn_status=ConnectionStatus.CONNECTED,
            conn_id="preview-simulation",
        )
    if normalized_mode == "FOUNDER_FULL":
        return _build_detail_for_rank(
            v,
            max_allowed_rank=CONFIDENTIALITY_RANK["RESTRICTED_REVIEWER"],
            caller_role=UserRole.FOUNDER,
            conn_status=None,
            conn_id=None,
        )

    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail="Invalid preview mode. Use INVESTOR_PRE_CONSENT, INVESTOR_POST_CONSENT, or FOUNDER_FULL.",
    )


@router.get("/{id}", response_model=VentureDetailResponse)
def get_venture_detail(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    v = db.query(Venture).filter(Venture.id == id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Venture not found.")

    if not is_venture_visible_to(v, current_user, db):
        raise HTTPException(
            status_code=403,
            detail=(
                "Our team is checking this venture again. You can read it here as soon as it is published. "
                "Your connection with the founder stays."
                if _caller_has_post_consent_access(v, current_user, db)
                else "This venture is not published."
            ),
        )

    return _build_detail_response(v, current_user, db)


@router.post("", response_model=VentureDetailResponse, status_code=status.HTTP_201_CREATED)
def create_venture(
    payload: VentureCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.FOUNDER:
        raise HTTPException(status_code=403, detail="Only founders can create a venture showcase.")

    if payload.verification_status in {VerificationStatus.VERIFIED, VerificationStatus.PARTIALLY_VERIFIED}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only authorized reviewers can assign VERIFIED or PARTIALLY_VERIFIED status.",
        )

    provided_data = payload.model_dump(exclude_unset=True)
    if "due_diligence_findings" in provided_data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Founders cannot modify reviewer due_diligence_findings directly; submit evidence under custom_answers.founder_evidence.claims.",
        )

    _validate_and_sanitize_founder_payload(
        {
            "custom_answers": payload.custom_answers,
            "arrangement_details": payload.arrangement_details,
            "operating_track_record": payload.operating_track_record,
            "growth_plan": payload.growth_plan,
            "continuity_plan": payload.continuity_plan,
            "venture_story": payload.venture_story,
        },
        payload.due_diligence_findings,
    )

    initial_status = (
        VerificationStatus.DRAFT
        if payload.verification_status == VerificationStatus.DRAFT
        else VerificationStatus.UNDER_REVIEW
    )
    cap_val, t_min_val, t_max_val = _validate_venture_capital_and_tickets(
        capital_target=payload.capital_target,
        ticket_min=payload.ticket_min,
        ticket_max=payload.ticket_max,
        verification_status=initial_status,
    )

    v = Venture(
        founder_id=current_user.id,
        company_name=payload.company_name,
        tag_line=payload.tag_line,
        business_context=payload.business_context,
        sector=_normalize_sector(payload.sector) or payload.sector,
        location=payload.location,
        stage=payload.stage,
        capital_target=cap_val,
        ticket_min=t_min_val,
        ticket_max=t_max_val,
        currency=payload.currency,
        capital_structures=payload.capital_structures,
        pitch_deck_url=payload.pitch_deck_url,
        video_url=payload.video_url,
        hero_image_url=payload.hero_image_url,
        gallery_urls=payload.gallery_urls or [],
        custom_answers=_sanitize_founder_custom_answers(payload.custom_answers),
        proposed_arrangement=payload.proposed_arrangement or "LOAN",
        arrangement_details=payload.arrangement_details or {},
        operating_track_record=payload.operating_track_record or {},
        growth_plan=payload.growth_plan or {},
        continuity_plan=payload.continuity_plan or {},
        due_diligence_findings={},  # Strictly reviewer-controlled (DEP-04)
        missing_information=sync_ticket_missing_information(payload.missing_information, t_min_val, t_max_val),
        venture_story=payload.venture_story or {},
        verification_status=initial_status,
    )
    db.add(v)
    try:
        db.flush()
        if v.verification_status != VerificationStatus.DRAFT:
            recompute_matches_for_venture(db, v)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(v)

    return _build_detail_response(v, current_user, db)


def _has_open_correction_request(db: Session, venture_id: str) -> bool:
    return (
        db.query(CorrectionRequest.id)
        .filter(CorrectionRequest.venture_id == venture_id, text(OPEN_REQUEST))
        .first()
        is not None
    )


# Read by an admin before publishing. Everything else that investors read raises the version when it changes.
_READ_BEFORE_PUBLISHING = {
    "version",
    "company_name",
    "tag_line",
    "business_context",
    "venture_story",
    "due_diligence_findings",
}


def _refuse_blind_admin_save(update_data: Dict[str, Any], based_on: Dict[str, Any]) -> None:
    """428 if an admin's save does not say what they were looking at. Without it an old screen could overwrite newer work."""
    needed = set(update_data)
    if "verification_status" in update_data:
        needed |= _READ_BEFORE_PUBLISHING
    if needed - set(based_on):
        raise HTTPException(
            status_code=status.HTTP_428_PRECONDITION_REQUIRED,
            detail="We could not tell which version you were looking at, so nothing was saved. "
            "Refresh the page and make your change again.",
        )


def _leaves(value: Any, path: str) -> Dict[str, Any]:
    if isinstance(value, dict) and value:
        return {k: v for key, child in value.items() for k, v in _leaves(child, f"{path}.{key}").items()}
    return {path: value}


def _note_admin_edit(db: Session, v: Venture, old_values: Dict[str, Any], user: User) -> None:
    """Write down on every open change request which fields this save really changed, from what to what."""
    changes = []
    for field, old in old_values.items():
        if field in ("verification_status", "due_diligence_findings"):  # our own work, never a founder's correction
            continue
        before, after = _leaves(old, field), _leaves(getattr(v, field), field)
        for path in {**before, **after}:
            if (before.get(path) or None) != (after.get(path) or None):
                changes.append({"field": path, "from": before.get(path), "to": after.get(path)})
    if not changes:
        return
    step = {
        "at": datetime.now(timezone.utc).isoformat(),
        "by": user.id,
        "by_role": user.role.value,
        "action": "EDITED",
        "changes": jsonable_encoder(changes),
    }
    open_requests = db.query(CorrectionRequest).filter(CorrectionRequest.venture_id == v.id, text(OPEN_REQUEST))
    for request in open_requests.with_for_update():
        request.history = [*(request.history or []), step]


def _refuse_if_changed_since(v: Venture, based_on: Dict[str, Any], by_admin: bool) -> None:
    """409 if a field the sender is changing no longer holds the value they were looking at."""
    for field, seen in based_on.items():
        if field == "venture_story" and not by_admin:
            story = v.venture_story or {}
            changed = isinstance(seen, dict) and any(story.get(key) != value for key, value in seen.items())
        else:
            # An empty field is stored as nothing but shown as an empty list or text
            known = field == "version" or field in VentureUpdateRequest.model_fields
            changed = known and (getattr(v, field, seen) or None) != (seen or None)
        if changed:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=("Someone else" if by_admin else "Our team")
                + " changed these details while you were editing, so nothing was saved. "
                "Copy your text, refresh the page and make your change again.",
            )


@router.patch("/{id}", response_model=VentureDetailResponse)
def update_venture(
    id: str,
    payload: VentureUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    v = db.query(Venture).filter(Venture.id == id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Venture not found.")

    if current_user.role != UserRole.REVIEWER and v.founder_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only modify your own venture showcase.")

    update_data = payload.model_dump(exclude_unset=True)
    based_on = update_data.pop("based_on", None) or {}
    if current_user.role == UserRole.REVIEWER:
        _refuse_blind_admin_save(update_data, based_on)
    if based_on:
        db.refresh(v, with_for_update=True)  # nobody else can save between this check and our own save
        _refuse_if_changed_since(v, based_on, current_user.role == UserRole.REVIEWER)

    # Founders cannot mutate reviewer-only diligence findings or assign VERIFIED status (DEP-04)
    if current_user.role != UserRole.REVIEWER:
        explicit_dd = update_data.get("due_diligence_findings")
        if "due_diligence_findings" in update_data:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Founders cannot modify reviewer due_diligence_findings directly; submit evidence under custom_answers.founder_evidence.claims.",
            )
        if update_data.get("verification_status") in {
            VerificationStatus.VERIFIED,
            VerificationStatus.PARTIALLY_VERIFIED,
        }:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only authorized reviewers can assign VERIFIED or PARTIALLY_VERIFIED status.",
            )
        _validate_and_sanitize_founder_payload(
            {
                k: update_data.get(k)
                for k in (
                    "custom_answers",
                    "arrangement_details",
                    "operating_track_record",
                    "growth_plan",
                    "continuity_plan",
                    "venture_story",
                )
                if k in update_data
            },
            explicit_dd,
        )
        if "custom_answers" in update_data:
            update_data["custom_answers"] = _sanitize_founder_custom_answers(update_data["custom_answers"])
        # A founder saves only the parts of the story they send. The rest may be our team's work.
        if isinstance(update_data.get("venture_story"), dict):
            update_data["venture_story"] = {**(v.venture_story or {}), **update_data["venture_story"]}

    if "sector" in update_data and update_data["sector"]:
        update_data["sector"] = _normalize_sector(update_data["sector"])

    t_min_val = v.ticket_min
    t_max_val = v.ticket_max
    if any(k in update_data for k in ("capital_target", "ticket_min", "ticket_max", "verification_status")):
        target_status = update_data.get("verification_status") or v.verification_status
        cap_val, t_min_val, t_max_val = _validate_venture_capital_and_tickets(
            capital_target=update_data["capital_target"] if "capital_target" in update_data else v.capital_target,
            ticket_min=update_data["ticket_min"] if "ticket_min" in update_data else v.ticket_min,
            ticket_max=update_data["ticket_max"] if "ticket_max" in update_data else v.ticket_max,
            verification_status=target_status,
        )
        if "capital_target" in update_data:
            update_data["capital_target"] = cap_val
        if "ticket_min" in update_data:
            update_data["ticket_min"] = t_min_val
        if "ticket_max" in update_data:
            update_data["ticket_max"] = t_max_val

    if any(k in update_data for k in ("missing_information", "ticket_min", "ticket_max")):
        base_missing = (
            update_data["missing_information"]
            if "missing_information" in update_data
            else v.missing_information
        )
        update_data["missing_information"] = sync_ticket_missing_information(
            base_missing,
            t_min_val,
            t_max_val,
        )

    previous_status = v.verification_status
    old_values = {field: deepcopy(getattr(v, field)) for field in update_data.keys()}
    for field, value in update_data.items():
        setattr(v, field, value)

    status_changed = (
        "verification_status" in update_data
        and update_data["verification_status"] is not None
        and v.verification_status != previous_status
    )
    material_field_changed = any(
        field in update_data
        and field != "verification_status"
        and old_values.get(field) != getattr(v, field)
        for field in _MATERIAL_VENTURE_FIELDS
    )
    material_story_changed = (
        "venture_story" in update_data
        and _has_material_venture_story_change(
            old_values.get("venture_story"),
            update_data.get("venture_story"),
        )
    )
    # An admin who works on a founder's change request takes the venture back for checking with the first edit,
    # so a half-made correction is never shown to investors. Publishing is always a separate decision.
    if (
        current_user.role == UserRole.REVIEWER
        and v.verification_status == previous_status
        and v.verification_status in PUBLISHED_STATUSES
        and any(old_values[field] != getattr(v, field) for field in update_data)
        and _has_open_correction_request(db, v.id)
    ):
        v.verification_status = VerificationStatus.UNDER_REVIEW
        status_changed = True
    material_edit = material_field_changed or material_story_changed or status_changed

    try:
        if material_edit and current_user.role == UserRole.FOUNDER:
            invalidate_stale_venture_approvals(v, db, reconcile_match_cases=True)
        if current_user.role == UserRole.REVIEWER:
            _note_admin_edit(db, v, old_values, current_user)
        if material_edit:
            v.version += 1
            db.flush()
            recompute_matches_for_venture(db, v)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(v)

    return _build_detail_response(v, current_user, db)


@router.post("/{id}/images", response_model=VentureDetailResponse)
def add_venture_image(
    id: str,
    payload: AddImageRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    v = db.query(Venture).filter(Venture.id == id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Venture not found.")

    if current_user.role != UserRole.REVIEWER and v.founder_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only manage showcase media for your own venture.",
        )

    urls = list(v.gallery_urls or [])
    if payload.image_url not in urls:
        urls.append(payload.image_url)
    v.gallery_urls = urls

    if payload.set_as_hero or not v.hero_image_url:
        v.hero_image_url = payload.image_url

    db.commit()
    db.refresh(v)

    return _build_detail_response(v, current_user, db)

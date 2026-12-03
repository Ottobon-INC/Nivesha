from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy import or_
from sqlalchemy.orm import Session
from typing import Any, Dict, List, Optional

from app.models.database import get_db
from app.models.models import (
    Connection,
    ConnectionStatus,
    MatchCase,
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
from app.services.financial_metrics_service import CONFIDENTIALITY_RANK, compute_all_financial_metrics

router = APIRouter(prefix="/ventures", tags=["ventures"])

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
    "capital_target",
    "ticket_min",
    "ticket_max",
    "proposed_arrangement",
    "arrangement_details",
    "operating_track_record",
    "growth_plan",
    "continuity_plan",
    "custom_answers",
}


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


def invalidate_stale_venture_approvals(v: Venture, db: Session) -> None:
    """Invalidate stale verification, match facilitation approvals, and facilitated connections after material edits."""
    now = datetime.now(timezone.utc)
    if v.verification_status in {VerificationStatus.VERIFIED, VerificationStatus.PARTIALLY_VERIFIED}:
        v.verification_status = VerificationStatus.UNDER_REVIEW

    db.query(MatchCase).filter(
        MatchCase.venture_id == v.id,
        MatchCase.review_stage == ReviewStage.APPROVED_FOR_FACILITATION,
    ).update({"review_stage": ReviewStage.AWAITING_REVIEW, "updated_at": now})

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
    if current_user.role == UserRole.REVIEWER or v.founder_id == current_user.id:
        return True
    if current_user.role == UserRole.INVESTOR:
        conn = (
            db.query(Connection)
            .filter(
                Connection.venture_id == v.id,
                Connection.investor_id == current_user.id,
                Connection.status == ConnectionStatus.CONNECTED,
                Connection.investor_consent == True,
                Connection.founder_consent == True,
                Connection.reviewer_approved == True,
            )
            .first()
        )
        return conn is not None
    return False


def _filter_calculated_metrics_by_confidentiality(
    raw_metrics_envelope: Dict[str, Any],
    v: Venture,
    current_user: User,
    db: Session,
) -> Dict[str, Any]:
    """Redact POST_CONSENT / RESTRICTED_REVIEWER computed metrics unless authorized."""
    if current_user.role == UserRole.REVIEWER or v.founder_id == current_user.id:
        return raw_metrics_envelope
    allow_post_consent = _caller_has_post_consent_access(v, current_user, db)
    max_allowed_rank = CONFIDENTIALITY_RANK["POST_CONSENT"] if allow_post_consent else CONFIDENTIALITY_RANK["AUTHORIZED_INVESTOR"]
    filtered = {}
    for key, metric in (raw_metrics_envelope.get("metrics") or {}).items():
        conf = str(metric.get("confidentiality") or "AUTHORIZED_INVESTOR")
        if CONFIDENTIALITY_RANK.get(conf, 1) > max_allowed_rank:
            filtered[key] = {
                **metric,
                "status": "REDACTED_PRE_CONSENT",
                "value": None,
                "assumptions": ["Detailed balance-sheet or profitability metric restricted until mutual consent."],
            }
        else:
            filtered[key] = metric
    return {**raw_metrics_envelope, "metrics": filtered}


def _build_detail_response(v: Venture, current_user: User, db: Session) -> VentureDetailResponse:
    card = build_card_response(v, current_user, db)
    raw_calcs = compute_all_financial_metrics(
        capital_target=v.capital_target,
        operating_track_record=v.operating_track_record or {},
        growth_plan=v.growth_plan or {},
        arrangement_details=v.arrangement_details or {},
    )
    safe_calcs = _filter_calculated_metrics_by_confidentiality(raw_calcs, v, current_user, db)
    return VentureDetailResponse(
        **card.model_dump(),
        pitch_deck_url=v.pitch_deck_url,
        video_url=v.video_url,
        diligence_brief=v.diligence_brief or {},
        custom_answers=v.custom_answers or {},
        calculated_metrics=safe_calcs,
        version=v.version,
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

    founder_name = v.founder.full_name if v.founder else "Founder"
    founder_title = v.founder.title if v.founder else "Co-founder & CEO"

    return VentureCardResponse(
        id=v.id,
        founder_id=v.founder_id,
        founder_name=founder_name,
        founder_title=founder_title,
        company_name=v.company_name,
        tag_line=v.tag_line,
        business_context=v.business_context,
        sector=v.sector,
        location=v.location,
        stage=v.stage,
        capital_target=v.capital_target,
        ticket_min=v.ticket_min,
        ticket_max=v.ticket_max,
        currency=v.currency,
        capital_structures=v.capital_structures or [],
        verification_status=v.verification_status,
        traction_metrics=v.traction_metrics or [],
        created_at=v.created_at,
        connection_status=conn_status,
        connection_id=conn_id,
        hero_image_url=v.hero_image_url,
        gallery_urls=v.gallery_urls or [],
        proposed_arrangement=v.proposed_arrangement or "LOAN",
        arrangement_details=v.arrangement_details or {},
        operating_track_record=v.operating_track_record or {},
        growth_plan=v.growth_plan or {},
        continuity_plan=v.continuity_plan or {},
        due_diligence_findings=v.due_diligence_findings or {},
        missing_information=v.missing_information or [],
        venture_story=v.venture_story or {},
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

    # Exclude private DRAFT ventures from investors and non-owning founders
    if current_user.role == UserRole.INVESTOR:
        query = query.filter(Venture.verification_status != VerificationStatus.DRAFT)
    elif current_user.role == UserRole.FOUNDER:
        query = query.filter(
            or_(
                Venture.verification_status != VerificationStatus.DRAFT,
                Venture.founder_id == current_user.id,
            )
        )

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
    return [build_card_response(v, current_user, db) for v in ventures]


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


@router.get("/{id}", response_model=VentureDetailResponse)
def get_venture_detail(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    v = db.query(Venture).filter(Venture.id == id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Venture not found.")

    if (
        v.verification_status == VerificationStatus.DRAFT
        and current_user.role != UserRole.REVIEWER
        and v.founder_id != current_user.id
    ):
        raise HTTPException(
            status_code=403,
            detail="Draft ventures are only visible to the owning founder and authorized reviewers.",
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

    v = Venture(
        founder_id=current_user.id,
        company_name=payload.company_name,
        tag_line=payload.tag_line,
        business_context=payload.business_context,
        sector=_normalize_sector(payload.sector) or payload.sector,
        location=payload.location,
        stage=payload.stage,
        capital_target=payload.capital_target,
        ticket_min=payload.ticket_min,
        ticket_max=payload.ticket_max,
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
        missing_information=payload.missing_information or [],
        venture_story=payload.venture_story or {},
        verification_status=initial_status,
    )
    db.add(v)
    db.commit()
    db.refresh(v)

    return _build_detail_response(v, current_user, db)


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

    # Founders cannot mutate reviewer-only diligence findings or inject nested reviewer keys (DEP-04)
    if current_user.role != UserRole.REVIEWER:
        explicit_dd = update_data.get("due_diligence_findings")
        if "due_diligence_findings" in update_data:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Founders cannot modify reviewer due_diligence_findings directly; submit evidence under custom_answers.founder_evidence.claims.",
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

    if "sector" in update_data and update_data["sector"]:
        update_data["sector"] = _normalize_sector(update_data["sector"])

    material_edit = any(field in update_data for field in _MATERIAL_VENTURE_FIELDS)
    for field, value in update_data.items():
        setattr(v, field, value)

    if material_edit and current_user.role == UserRole.FOUNDER:
        invalidate_stale_venture_approvals(v, db)

    v.version += 1
    db.commit()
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

    v.version += 1
    db.commit()
    db.refresh(v)

    return _build_detail_response(v, current_user, db)

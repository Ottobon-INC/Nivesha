"""Founders ask for a change to a published venture; a person in the review team decides.

Nothing here writes the founder's text into the venture. The admin edits the venture, then closes the request.
Investors and AI agents have no access.
"""
import json
from datetime import datetime, timezone
from typing import Any, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.api.auth import get_current_user
from app.models.database import get_db
from app.models.models import CorrectionRequest, User, UserRole, Venture, VerificationStatus
from app.schemas.schemas import UtcDateTime
from app.services.matching_service import recompute_matches_for_venture

router = APIRouter(tags=["correction requests"])

PUBLISHED = (VerificationStatus.PARTIALLY_VERIFIED, VerificationStatus.VERIFIED)
CLOSED = ("APPROVED_AND_APPLIED", "REJECTED")


class _Text(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class NewCorrectionRequest(_Text):
    # The current value in the request body is ignored: the server copies it from the venture itself
    question_id: str = Field(min_length=1, max_length=128)
    question_title: str = Field(min_length=1, max_length=256)
    field_path: str = Field(min_length=1, max_length=256)
    proposed_value: str = Field(min_length=1, max_length=5000)
    reason: str = Field(min_length=1, max_length=2000)
    supporting_reference: Optional[str] = Field(None, max_length=512)
    expected_venture_version: int


class Resubmission(_Text):
    proposed_value: str = Field(min_length=1, max_length=5000)
    reason: str = Field(min_length=1, max_length=2000)
    founder_reply: str = Field(min_length=1, max_length=2000)


class Decision(_Text):
    action: Literal["APPROVE_AND_APPLY", "REQUEST_CLARIFICATION", "REJECT"]
    # The fields the admin confirms as the correction. The server checks each one and reads the saved text itself.
    corrected_fields: List[str] = Field(default_factory=list, max_length=100)
    admin_note: str = Field("", max_length=2000)
    expected_venture_version: int

    @field_validator("admin_note", mode="before")
    @classmethod
    def _no_note(cls, value: Any) -> Any:
        return value or ""


class CorrectionRequestResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    id: str
    venture_id: str
    venture_name: str
    industry: str
    venture_version_at_submit: int
    founder_id: str
    founder_name: str
    question_id: str
    question_title: str
    field_path: str
    current_approved_value: str
    proposed_value: str
    reason: str
    founder_reply: Optional[str]
    supporting_reference: Optional[str]
    status: str
    admin_note: Optional[str]
    applied_final_value: Optional[str]
    applied_in_version: Optional[int]
    history: List[dict]
    changed_fields: List[dict]  # what our team changed since the founder asked; empty for the founder
    created_at: UtcDateTime
    updated_at: UtcDateTime


def _present(row: CorrectionRequest, viewer: User) -> CorrectionRequestResponse:
    history = row.history or []
    if viewer.role != UserRole.REVIEWER:  # the founder sees what was decided, not which team member did it
        history = [{k: v for k, v in step.items() if k != "by"} for step in history if step["action"] != "EDITED"]
    return CorrectionRequestResponse(
        id=row.id,
        venture_id=row.venture_id,
        venture_name=row.venture.company_name,
        industry=row.venture.sector,
        venture_version_at_submit=row.venture_version_at_submit,
        founder_id=row.founder_id,
        founder_name=row.founder.full_name,
        question_id=row.question_id,
        question_title=row.question_title,
        field_path=row.field_path,
        current_approved_value=row.current_value or "",
        proposed_value=row.proposed_value,
        reason=row.reason,
        founder_reply=row.founder_reply,
        supporting_reference=row.supporting_reference,
        status=row.status,
        admin_note=row.admin_note,
        applied_final_value=row.applied_value,
        applied_in_version=row.applied_in_version,
        history=history,
        changed_fields=_changed_fields(row) if viewer.role == UserRole.REVIEWER else [],
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _value_at(venture: Venture, path: str) -> Optional[str]:
    """What the venture says now at e.g. "venture_story.current_position". None if there is no such field."""
    first, *rest = path.split(".")
    if first not in Venture.__table__.columns:
        return None
    value = getattr(venture, first)
    for key in rest:
        value = value.get(key) if isinstance(value, dict) else None
    return _as_text(value)


def _as_text(value: Any) -> Optional[str]:
    if value is None or isinstance(value, str):
        return value
    return json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)


def _changed_fields(row: CorrectionRequest) -> List[dict]:
    """Fields our team changed since the founder asked and that still say something new."""
    first: dict = {}
    for step in row.history or []:
        for change in step.get("changes", []):
            if "from" in change:
                first.setdefault(change["field"], _as_text(change["from"]))
    now = {field: _value_at(row.venture, field) for field in first}
    return [
        {"field": field, "before": before or "", "now": now[field] or "", "asked": _covers(row.field_path, field)}
        for field, before in first.items()
        if (before or "") != (now[field] or "")
    ]


def _keep_only_needed_text(row: CorrectionRequest) -> None:
    """Once closed, the record keeps who changed which field and when. Old and new text stays only for the fields
    confirmed as the correction, so private details from other edits are not stored here for ever."""
    confirmed = {change["field"] for step in row.history for change in step.get("corrected", [])}
    row.history = [
        {**step, "changes": [c if c["field"] in confirmed else {"field": c["field"]} for c in step["changes"]]}
        if "changes" in step
        else step
        for step in row.history
    ]


def _covers(asked: str, field: str) -> bool:
    return field == asked or field.startswith(f"{asked}.")


def _record(row: CorrectionRequest, by: User, action: str, **details: Any) -> None:
    step = {"at": datetime.now(timezone.utc).isoformat(), "by": by.id, "by_role": by.role.value, "action": action}
    row.history = [*(row.history or []), {**step, **{k: v for k, v in details.items() if v}}]


def _own_venture(db: Session, venture_id: str, user: User) -> Venture:
    venture = db.query(Venture).filter(Venture.id == venture_id).first()
    # Same answer for "does not exist" and "not yours", so ids cannot be tested
    if not venture or (user.role != UserRole.REVIEWER and venture.founder_id != user.id):
        raise HTTPException(status_code=403, detail="You can only see change requests for your own venture.")
    return venture


def _review_team(user: User) -> None:
    if user.role != UserRole.REVIEWER:
        raise HTTPException(status_code=403, detail="Only the review team can do this.")


def _requests(db: Session):
    return db.query(CorrectionRequest).options(joinedload(CorrectionRequest.venture), joinedload(CorrectionRequest.founder))


@router.get("/ventures/{venture_id}/correction-requests", response_model=List[CorrectionRequestResponse])
def list_for_venture(venture_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    venture = _own_venture(db, venture_id, user)
    rows = _requests(db).filter(CorrectionRequest.venture_id == venture.id).order_by(CorrectionRequest.created_at.desc())
    return [_present(row, user) for row in rows]


@router.post("/ventures/{venture_id}/correction-requests", response_model=CorrectionRequestResponse, status_code=201)
def send_request(
    venture_id: str,
    payload: NewCorrectionRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if user.role != UserRole.FOUNDER:
        raise HTTPException(status_code=403, detail="Only the founder of a venture can ask for a change.")
    venture = _own_venture(db, venture_id, user)
    if venture.verification_status not in PUBLISHED:
        raise HTTPException(status_code=409, detail="Your venture is not published yet, so you can still edit it yourself.")
    if payload.expected_venture_version != venture.version:
        raise HTTPException(status_code=409, detail="Your venture has changed. Refresh the page and look at it again before you ask.")

    row = CorrectionRequest(
        venture_id=venture.id,
        founder_id=user.id,
        current_value=_value_at(venture, payload.field_path),
        venture_version_at_submit=venture.version,
        **payload.model_dump(exclude={"expected_venture_version"}),
    )
    _record(row, user, "SENT", proposed_value=payload.proposed_value, note=payload.reason)
    db.add(row)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="You already asked for a change here. Wait for our answer first.") from exc
    return _present(row, user)


@router.post("/correction-requests/{request_id}/resubmit", response_model=CorrectionRequestResponse)
def answer_question(
    request_id: str,
    payload: Resubmission,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    row = db.query(CorrectionRequest).filter(CorrectionRequest.id == request_id).with_for_update().first()
    if not row or user.role != UserRole.FOUNDER or row.founder_id != user.id:
        raise HTTPException(status_code=403, detail="You can only answer questions about your own requests.")
    if row.status != "CLARIFICATION_REQUIRED":
        raise HTTPException(status_code=409, detail="Our team has not asked a question about this request.")
    row.proposed_value, row.reason, row.founder_reply = payload.proposed_value, payload.reason, payload.founder_reply
    row.status = "PENDING"
    _record(row, user, "ANSWERED", proposed_value=payload.proposed_value, note=payload.founder_reply)
    db.commit()
    return _present(row, user)


@router.get("/admin/correction-requests", response_model=List[CorrectionRequestResponse])
def list_all(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _review_team(user)
    return [_present(row, user) for row in _requests(db).order_by(CorrectionRequest.created_at.desc())]


@router.post("/admin/correction-requests/{request_id}/decision", response_model=CorrectionRequestResponse)
def decide(
    request_id: str,
    payload: Decision,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _review_team(user)
    row = db.query(CorrectionRequest).filter(CorrectionRequest.id == request_id).with_for_update().first()
    if not row:
        raise HTTPException(status_code=404, detail="This request does not exist.")
    if row.status in CLOSED:
        raise HTTPException(status_code=409, detail="This request is already closed.")

    if payload.action in ("REJECT", "REQUEST_CLARIFICATION"):
        if not payload.admin_note:
            raise HTTPException(status_code=422, detail="Write a note, so the founder knows why.")
        row.status = "REJECTED" if payload.action == "REJECT" else "CLARIFICATION_REQUIRED"
        _record(row, user, payload.action, note=payload.admin_note)
    else:
        venture = db.query(Venture).filter(Venture.id == row.venture_id).with_for_update().one()
        if payload.expected_venture_version != venture.version:
            raise HTTPException(status_code=409, detail="The venture has changed since you opened it. Refresh and look at it again.")
        changed = {change["field"]: change for change in _changed_fields(row)}
        if not changed:
            raise HTTPException(status_code=409, detail="The venture still says the same. Edit the venture first, then close this request.")
        if not payload.corrected_fields:
            raise HTTPException(status_code=422, detail="Tick the change that answers this request.")
        if set(payload.corrected_fields) - set(changed):
            raise HTTPException(status_code=409, detail="One of the ticked fields was not changed since the founder asked. Refresh and look again.")
        corrected = [changed[field] for field in dict.fromkeys(payload.corrected_fields)]
        if not payload.admin_note and not any(change["asked"] for change in corrected):
            raise HTTPException(
                status_code=422,
                detail="The founder asked about a different field. Write a note that explains why this change answers the request.",
            )
        # The story, its AI drafts and the pictures may still say the old thing: a person reads it all again
        # and publishes it again. Until then investors do not see it.
        if venture.verification_status in PUBLISHED:
            venture.verification_status = VerificationStatus.UNDER_REVIEW
            venture.version += 1
            db.flush()
            recompute_matches_for_venture(db, venture)
        row.status = "APPROVED_AND_APPLIED"
        row.applied_value = corrected[0]["now"] if len(corrected) == 1 else "\n".join(f"{c['field']}: {c['now']}" for c in corrected)
        row.applied_in_version = venture.version
        _record(row, user, payload.action, corrected=corrected, note=payload.admin_note, venture_version=venture.version)

    if row.status in CLOSED:
        _keep_only_needed_text(row)
    row.admin_note = payload.admin_note or None
    row.decided_by, row.decided_at = user.id, datetime.now(timezone.utc)
    db.commit()
    return _present(row, user)

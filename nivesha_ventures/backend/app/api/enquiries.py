"""People who contact us. Anyone can send one; only the review team can read them.

The public form stays closed until ENQUIRIES_OPEN=true, because it collects contact details and needs the
privacy policy first.
"""
import os
import re
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Any, Deque, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel
from sqlalchemy.orm import Session

from app.api.auth import get_current_user
from app.models.database import get_db
from app.models.models import Enquiry, User, UserRole, Venture
from app.schemas.schemas import UtcDateTime

router = APIRouter(tags=["enquiries"])

Role = Literal["FOUNDER", "INVESTOR"]
Status = Literal["NEW", "CONTACTED", "MEETING_PLANNED", "CONVERTED", "CLOSED"]
EMAIL = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]{2,}")

MAX_PER_VISITOR = 5  # an hour, counted in memory by this server process
MAX_PER_DAY = 300  # from everybody together
_recent: Dict[str, Deque[float]] = defaultdict(deque)


class _Input(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, alias_generator=to_camel, populate_by_name=True, extra="forbid")


class FounderDetails(_Input):
    description: str = Field(min_length=10, max_length=500)
    capital_range: str = Field(min_length=1, max_length=64)
    timeline: str = Field(min_length=1, max_length=64)


class InvestorDetails(_Input):
    industries: List[str] = Field(min_length=1, max_length=8)
    preferences: Optional[str] = Field(None, max_length=500)

    @model_validator(mode="after")
    def _short_names(self):
        if any(not 0 < len(name) <= 64 for name in self.industries):
            raise ValueError("An industry name is too long.")
        return self


class PublicEnquiry(_Input):
    role: Role
    name: str = Field(min_length=1, max_length=128)
    contact: str = Field(min_length=5, max_length=256)
    contact_type: Literal["email", "phone"]
    founder: Optional[FounderDetails] = None
    investor: Optional[InvestorDetails] = None
    source: Literal["landing"]
    client_submitted_at: Optional[str] = Field(None, max_length=64)
    # The exact words the person agreed to
    consent_text: str = Field(min_length=10, max_length=1000)
    # Hidden from people; only programs fill it in
    website: str = Field("", max_length=256)

    @model_validator(mode="after")
    def _answers_for_the_role(self):
        if (self.role == "FOUNDER") != (self.founder is not None) or (self.role == "INVESTOR") != (self.investor is not None):
            raise ValueError("The answers do not match the role.")
        return self


class AdminEnquiry(_Input):
    role: Role
    name: str = Field(min_length=1, max_length=128)
    email: Optional[str] = Field(None, max_length=256)
    phone: Optional[str] = Field(None, max_length=32)
    details: Dict[str, Any] = Field(default_factory=dict)
    # Left empty if the person has not agreed yet
    consent_text: Optional[str] = Field(None, max_length=1000)
    internal_notes: Optional[str] = Field(None, max_length=5000)


class EnquiryUpdate(_Input):
    status: Optional[Status] = None
    internal_notes: Optional[str] = Field(None, max_length=5000)
    venture_id: Optional[str] = Field(None, max_length=36)
    investor_id: Optional[str] = Field(None, max_length=36)


class EnquiryResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)

    id: str
    role: str
    source: str
    name: str
    email: Optional[str]
    phone: Optional[str]
    details: Dict[str, Any]
    consent_at: Optional[UtcDateTime]
    consent_text: Optional[str]
    status: str
    internal_notes: Optional[str]
    handled_by: Optional[str]
    venture_id: Optional[str]
    investor_id: Optional[str]
    history: List[dict]
    created_at: UtcDateTime
    updated_at: UtcDateTime


def _review_team(user: User = Depends(get_current_user)) -> User:
    if user.role != UserRole.REVIEWER:
        raise HTTPException(status_code=403, detail="Only the review team can see enquiries.")
    return user


def _clean_email(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    if not EMAIL.fullmatch(value):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    return value.lower()


def _clean_phone(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    digits = re.sub(r"\D", "", value)
    if not re.fullmatch(r"[+\d()\s-]+", value) or not 7 <= len(digits) <= 15:
        raise HTTPException(status_code=422, detail="Enter a valid phone number.")
    return ("+" if value.startswith("+") else "") + digits


def _step(action: str, by: Optional[User] = None, **details: Any) -> dict:
    return {"at": datetime.now(timezone.utc).isoformat(), "by": by.id if by else None, "action": action, **details}


def _check_limits(request: Request, db: Session) -> None:
    # Behind a proxy, start uvicorn with --proxy-headers so this is the visitor and not the proxy
    visitor = request.client.host if request.client else "unknown"
    now = time.monotonic()
    for key in [k for k, sent in _recent.items() if not sent or now - sent[-1] > 3600]:
        del _recent[key]
    sent = _recent[visitor]
    while sent and now - sent[0] > 3600:
        sent.popleft()
    since = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=1)
    today = db.query(Enquiry).filter(Enquiry.source == "LANDING", Enquiry.created_at >= since).count()
    if len(sent) >= MAX_PER_VISITOR or today >= MAX_PER_DAY:
        raise HTTPException(status_code=429, detail="Too many requests. Please try again later.")
    sent.append(now)


@router.post("/enquiries", status_code=201)
def send_enquiry(payload: PublicEnquiry, request: Request, db: Session = Depends(get_db)) -> Dict[str, str]:
    if os.environ.get("ENQUIRIES_OPEN", "false").strip().lower() != "true":
        raise HTTPException(status_code=503, detail="Requests cannot be sent yet.")
    if payload.website:
        raise HTTPException(status_code=422, detail="Your request was not sent. Leave the website field empty.")
    _check_limits(request, db)

    email = _clean_email(payload.contact) if payload.contact_type == "email" else None
    phone = _clean_phone(payload.contact) if payload.contact_type == "phone" else None
    details = (payload.founder or payload.investor).model_dump(by_alias=True, exclude_none=True)
    now = datetime.now(timezone.utc)

    # The same person again within a day: one row for the team, and nothing they wrote is lost
    again = (
        db.query(Enquiry)
        .filter(
            Enquiry.role == payload.role,
            Enquiry.source == "LANDING",
            Enquiry.created_at >= now.replace(tzinfo=None) - timedelta(days=1),
            Enquiry.email == email if email else Enquiry.phone == phone,
        )
        .order_by(Enquiry.created_at.desc())
        .first()
    )
    if again:
        if again.details != details or again.name != payload.name:
            again.history = [*again.history, _step("SENT_AGAIN", name=payload.name, details=details)]
            db.commit()
        return {"id": again.id}

    row = Enquiry(
        role=payload.role,
        source="LANDING",
        name=payload.name,
        email=email,
        phone=phone,
        details=details,
        consent_at=now,
        consent_text=payload.consent_text,
        history=[_step("SENT")],
    )
    db.add(row)
    db.commit()
    return {"id": row.id}


@router.get("/admin/enquiries", response_model=List[EnquiryResponse])
def list_enquiries(
    role: Optional[Role] = Query(None),
    db: Session = Depends(get_db),
    user: User = Depends(_review_team),
):
    rows = db.query(Enquiry)
    if role:
        rows = rows.filter(Enquiry.role == role)
    return rows.order_by(Enquiry.created_at.desc()).all()


@router.post("/admin/enquiries", response_model=EnquiryResponse, status_code=201)
def add_enquiry(payload: AdminEnquiry, db: Session = Depends(get_db), user: User = Depends(_review_team)):
    email, phone = _clean_email(payload.email), _clean_phone(payload.phone)
    if not email and not phone:
        raise HTTPException(status_code=422, detail="Enter an email address or a phone number.")
    if len(str(payload.details)) > 5000:
        raise HTTPException(status_code=422, detail="The details are too long.")
    row = Enquiry(
        role=payload.role,
        source="ADMIN",
        name=payload.name,
        email=email,
        phone=phone,
        details=payload.details,
        consent_at=datetime.now(timezone.utc) if payload.consent_text else None,
        consent_text=payload.consent_text or None,
        internal_notes=payload.internal_notes or None,
        handled_by=user.id,
        history=[_step("ADDED", user)],
    )
    db.add(row)
    db.commit()
    return row


@router.patch("/admin/enquiries/{enquiry_id}", response_model=EnquiryResponse)
def update_enquiry(
    enquiry_id: str,
    payload: EnquiryUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(_review_team),
):
    row = db.query(Enquiry).filter(Enquiry.id == enquiry_id).with_for_update().first()
    if not row:
        raise HTTPException(status_code=404, detail="This enquiry does not exist.")
    changes = payload.model_dump(exclude_unset=True)
    if changes.get("status", "x") is None:
        raise HTTPException(status_code=422, detail="Choose a status.")
    if changes.get("venture_id") and not db.get(Venture, changes["venture_id"]):
        raise HTTPException(status_code=422, detail="This venture does not exist.")
    if changes.get("investor_id"):
        investor = db.get(User, changes["investor_id"])
        if not investor or investor.role != UserRole.INVESTOR:
            raise HTTPException(status_code=422, detail="This investor account does not exist.")
    changed = {key: value for key, value in changes.items() if getattr(row, key) != value}
    if changed:
        before = {key: getattr(row, key) for key in changed}
        for key, value in changed.items():
            setattr(row, key, value)
        row.handled_by = user.id
        row.history = [*row.history, _step("CHANGED", user, before=before, after=changed)]
        db.commit()
    return row

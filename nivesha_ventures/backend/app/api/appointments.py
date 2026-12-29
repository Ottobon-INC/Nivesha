from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List, Optional
from datetime import datetime, timezone

from app.models.database import get_db
from app.models.models import (
    AppointmentRequest,
    AppointmentStatus,
    MatchCase,
    MatchOutcome,
    ReviewStage,
    User,
    UserRole,
    Venture,
    VerificationStatus,
)
from app.schemas.schemas import AppointmentRequestCreate, AppointmentRequestResponse
from app.services.matching_service import is_match_case_stale
from app.services.confidentiality_service import (
    WITHHELD_FOUNDER_NAME,
    can_see_founder_identity,
    get_max_confidentiality_rank,
    is_venture_visible_to,
    scrub_founder_identity,
)
from app.api.auth import get_current_user

router = APIRouter(prefix="/appointments", tags=["appointments"])

ALLOWED_APPOINTMENT_STATUS_TRANSITIONS = {
    AppointmentStatus.REQUESTED: {
        AppointmentStatus.CONFIRMED_SIMULATED,
        AppointmentStatus.DECLINED,
    },
    AppointmentStatus.CONFIRMED_SIMULATED: set(),
    AppointmentStatus.DECLINED: set(),
}


def _is_match_case_eligible_for_appointment(mc: Optional[MatchCase]) -> bool:
    if mc is None or not mc.venture or not mc.mandate:
        return False
    if mc.venture.verification_status == VerificationStatus.DRAFT:
        return False
    if mc.outcome != MatchOutcome.POTENTIALLY_SUITABLE:
        return False
    if is_match_case_stale(mc):
        return False
    return True


def format_appointment(appt: AppointmentRequest, viewer: User, db: Session) -> AppointmentRequestResponse:
    v_name = appt.venture.company_name if appt.venture else "Venture"
    inv_name = appt.investor.full_name if appt.investor else "Investor"
    inv_firm = appt.investor.firm_or_company if appt.investor else None
    # A meeting can be requested before all three approvals, so the founder's identity follows the venture rule
    rank = get_max_confidentiality_rank(appt.venture, viewer, db) if appt.venture else 0
    identity_visible = can_see_founder_identity(rank)
    fnd_name = appt.founder.full_name if appt.founder and identity_visible else WITHHELD_FOUNDER_NAME

    return AppointmentRequestResponse(
        id=appt.id,
        match_case_id=appt.match_case_id,
        venture_id=appt.venture_id,
        venture_name=v_name,
        investor_id=appt.investor_id,
        investor_name=inv_name,
        investor_firm=inv_firm,
        founder_id=appt.founder_id if identity_visible else None,
        founder_name=fnd_name,
        requested_by=appt.requested_by,
        meeting_purpose=scrub_founder_identity(appt.meeting_purpose, appt.founder, rank),
        sharing_scope=appt.sharing_scope,
        preferred_times=appt.preferred_times or [],
        status=appt.status,
        notes=scrub_founder_identity(appt.notes, appt.founder, rank),
        created_at=appt.created_at,
    )


@router.post("", response_model=AppointmentRequestResponse)
def create_appointment(
    payload: AppointmentRequestCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not payload.match_case_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A linked match_case_id is required to request an appointment.",
        )

    venture = db.query(Venture).filter(Venture.id == payload.venture_id).first()
    if not venture:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Venture not found.")

    mc = db.query(MatchCase).filter(MatchCase.id == payload.match_case_id).first()
    if not mc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match case not found.")

    if mc.venture_id != venture.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Match case does not belong to the specified venture.",
        )

    if not mc.venture or not mc.mandate:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Match case is missing linked venture or mandate records.",
        )

    derived_founder_id = mc.venture.founder_id
    derived_investor_id = mc.mandate.investor_id

    if current_user.id not in (derived_founder_id, derived_investor_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only matched founder or investor participants may request an appointment.",
        )

    if current_user.id == derived_investor_id and current_user.role != UserRole.INVESTOR:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Authenticated role does not match the linked investor participant.",
        )
    if current_user.id == derived_founder_id and current_user.role != UserRole.FOUNDER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Authenticated role does not match the linked founder participant.",
        )

    if venture.verification_status == VerificationStatus.DRAFT:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Venture must leave DRAFT status before scheduling appointments.",
        )

    if mc.outcome != MatchOutcome.POTENTIALLY_SUITABLE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Match case outcome is not eligible for appointment scheduling.",
        )

    if mc.review_stage != ReviewStage.APPROVED_FOR_FACILITATION:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Match case must be approved for facilitation before requesting an appointment.",
        )

    if not is_venture_visible_to(venture, current_user, db):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Venture must finish review before scheduling appointments.",
        )

    if is_match_case_stale(mc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Match case is stale relative to current venture or mandate version.",
        )

    founder_user = (
        db.query(User)
        .filter(User.id == derived_founder_id, User.role == UserRole.FOUNDER)
        .first()
    )
    investor_user = (
        db.query(User)
        .filter(User.id == derived_investor_id, User.role == UserRole.INVESTOR)
        .first()
    )
    if not founder_user or not investor_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Linked founder or investor participant account is invalid.",
        )

    duplicate_open = (
        db.query(AppointmentRequest)
        .filter(
            AppointmentRequest.venture_id == venture.id,
            AppointmentRequest.investor_id == derived_investor_id,
            AppointmentRequest.status == AppointmentStatus.REQUESTED,
        )
        .first()
    )
    if duplicate_open:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An open appointment request already exists for this venture and investor.",
        )

    appt = AppointmentRequest(
        match_case_id=mc.id,
        venture_id=venture.id,
        investor_id=derived_investor_id,
        founder_id=derived_founder_id,
        requested_by=current_user.role,
        meeting_purpose=payload.meeting_purpose,
        sharing_scope=payload.sharing_scope or "Declared sales breakdown and expansion assumptions",
        preferred_times=payload.preferred_times or ["Thursday 3:00 PM IST", "Friday 11:00 AM IST"],
        status=AppointmentStatus.REQUESTED,
        notes=payload.notes,
    )
    db.add(appt)

    mc.review_stage = ReviewStage.APPOINTMENT_REQUESTED
    mc.updated_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(appt)
    return format_appointment(appt, current_user, db)


@router.get("", response_model=List[AppointmentRequestResponse])
def list_appointments(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == UserRole.INVESTOR:
        appts = db.query(AppointmentRequest).filter(AppointmentRequest.investor_id == current_user.id).order_by(AppointmentRequest.created_at.desc()).all()
    elif current_user.role == UserRole.FOUNDER:
        appts = db.query(AppointmentRequest).filter(AppointmentRequest.founder_id == current_user.id).order_by(AppointmentRequest.created_at.desc()).all()
    elif current_user.role == UserRole.REVIEWER:
        appts = db.query(AppointmentRequest).order_by(AppointmentRequest.created_at.desc()).all()
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized role.")

    return [format_appointment(a, current_user, db) for a in appts]


@router.patch("/{id}/status", response_model=AppointmentRequestResponse)
def update_appointment_status(
    id: str,
    status: AppointmentStatus,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    appt = db.query(AppointmentRequest).filter(AppointmentRequest.id == id).first()
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment request not found.")

    if current_user.role != UserRole.REVIEWER:
        if current_user.id in (appt.investor_id, appt.founder_id):
            raise HTTPException(
                status_code=403,
                detail="Only platform reviewers can confirm or decline appointment requests.",
            )
        raise HTTPException(status_code=404, detail="Appointment request not found.")

    if status != appt.status:
        allowed_targets = ALLOWED_APPOINTMENT_STATUS_TRANSITIONS.get(appt.status, set())
        if status not in allowed_targets:
            raise HTTPException(
                status_code=409,
                detail=f"Cannot transition appointment from {appt.status.value} to {status.value}.",
            )

    mc: Optional[MatchCase] = None
    if appt.match_case_id:
        mc = db.query(MatchCase).filter(MatchCase.id == appt.match_case_id).first()

    if status == AppointmentStatus.CONFIRMED_SIMULATED:
        if mc is None or mc.review_stage != ReviewStage.APPOINTMENT_REQUESTED:
            raise HTTPException(
                status_code=409,
                detail="Match case must be in APPOINTMENT_REQUESTED stage before confirming an appointment.",
            )
        if mc.outcome != MatchOutcome.POTENTIALLY_SUITABLE:
            raise HTTPException(
                status_code=400,
                detail="Cannot confirm appointment for an ineligible match case.",
            )
        if is_match_case_stale(mc):
            raise HTTPException(
                status_code=400,
                detail="Cannot confirm appointment for a stale match case.",
            )

    appt.status = status
    appt.updated_at = datetime.now(timezone.utc)

    if mc is not None:
        if status == AppointmentStatus.CONFIRMED_SIMULATED:
            mc.review_stage = ReviewStage.APPOINTMENT_SCHEDULED
            mc.updated_at = datetime.now(timezone.utc)
        elif status == AppointmentStatus.DECLINED and mc.review_stage == ReviewStage.APPOINTMENT_REQUESTED:
            if _is_match_case_eligible_for_appointment(mc):
                mc.review_stage = ReviewStage.APPROVED_FOR_FACILITATION
            else:
                mc.review_stage = ReviewStage.AWAITING_REVIEW
            mc.updated_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(appt)
    return format_appointment(appt, current_user, db)

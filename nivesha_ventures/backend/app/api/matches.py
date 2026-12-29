from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List, Optional
from datetime import datetime, timezone

from app.models.database import get_db
from app.models.models import (
    MatchCase,
    Venture,
    InvestorMandate,
    InvestorProfile,
    User,
    UserRole,
    ReviewStage,
    MatchOutcome,
)
from app.schemas.schemas import MatchCaseResponse, MatchRunRequest, RecommendedVentureMatchResponse
from app.services.matching_service import (
    FACILITATION_STAGES,
    is_match_case_stale,
    rank_ventures_for_investor,
    reconcile_appointments_on_stage_change,
    upsert_match_case,
)
from app.services.confidentiality_service import is_venture_visible_to, visible_ventures_filter
from app.api.auth import get_current_user

router = APIRouter(prefix="/matches", tags=["matches"])

ALLOWED_REVIEW_STAGE_TRANSITIONS = {
    ReviewStage.DRAFT: {
        ReviewStage.AWAITING_REVIEW,
        ReviewStage.CLOSED,
    },
    ReviewStage.AWAITING_REVIEW: {
        ReviewStage.APPROVED_FOR_FACILITATION,
        ReviewStage.CLOSED,
    },
    ReviewStage.APPROVED_FOR_FACILITATION: {
        ReviewStage.AWAITING_REVIEW,
        ReviewStage.CLOSED,
    },
    ReviewStage.APPOINTMENT_REQUESTED: {
        ReviewStage.APPROVED_FOR_FACILITATION,
        ReviewStage.AWAITING_REVIEW,
        ReviewStage.CLOSED,
    },
    ReviewStage.APPOINTMENT_SCHEDULED: {
        ReviewStage.AWAITING_REVIEW,
        ReviewStage.CLOSED,
    },
    ReviewStage.CLOSED: set(),
}


def _assert_match_case_access(mc: MatchCase, current_user: User, db: Session) -> None:
    if current_user.role == UserRole.REVIEWER:
        return
    if (
        current_user.role == UserRole.INVESTOR
        and mc.mandate
        and mc.mandate.investor_id == current_user.id
        and mc.venture
        and is_venture_visible_to(mc.venture, current_user, db)
    ):
        return
    if current_user.role == UserRole.FOUNDER and mc.venture and mc.venture.founder_id == current_user.id:
        return
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Match case not found.",
    )


def format_match_case(mc: MatchCase) -> MatchCaseResponse:
    v_name = mc.venture.company_name if mc.venture else "Venture"
    inv_name = mc.mandate.investor.full_name if mc.mandate and mc.mandate.investor else "Investor"

    return MatchCaseResponse(
        id=mc.id,
        venture_id=mc.venture_id,
        mandate_id=mc.mandate_id,
        venture_name=v_name,
        investor_name=inv_name,
        venture_version=mc.venture_version,
        mandate_version=mc.mandate_version,
        outcome=mc.outcome,
        compatibility_reasons=mc.compatibility_reasons or [],
        mandatory_mismatches=mc.mandatory_mismatches or [],
        trade_offs=mc.trade_offs or [],
        missing_information=mc.missing_information or [],
        rule_results=mc.rule_results or [],
        review_stage=mc.review_stage,
        created_at=mc.created_at,
        updated_at=mc.updated_at,
    )


@router.post("/run", response_model=MatchCaseResponse)
def run_match_assessment(
    payload: MatchRunRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role not in (UserRole.INVESTOR, UserRole.REVIEWER):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only investors and platform reviewers can run match assessments.",
        )

    venture = db.query(Venture).filter(Venture.id == payload.venture_id).first()
    if not venture:
        raise HTTPException(status_code=404, detail="Venture not found.")

    if current_user.role == UserRole.INVESTOR and not is_venture_visible_to(venture, current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot run match assessment on a venture that is not published yet.",
        )

    if current_user.role == UserRole.INVESTOR:
        if payload.mandate_id:
            mandate = db.query(InvestorMandate).filter(InvestorMandate.id == payload.mandate_id).first()
            if not mandate:
                raise HTTPException(status_code=404, detail="Investor mandate not found.")
            if mandate.investor_id != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Investors can only run match assessments using their own mandate.",
                )
        else:
            mandate = db.query(InvestorMandate).filter(InvestorMandate.investor_id == current_user.id).first()
    else:
        if not payload.mandate_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Explicit mandate_id is required when a reviewer runs matching.",
            )
        mandate = db.query(InvestorMandate).filter(InvestorMandate.id == payload.mandate_id).first()

    if not mandate:
        raise HTTPException(status_code=404, detail="Investor mandate not found.")

    # Evaluate and upsert via shared matching_service helper (single stale/reset definition)
    profile = db.query(InvestorProfile).filter(InvestorProfile.investor_id == mandate.investor_id).first()
    mc = upsert_match_case(db, venture, mandate, profile)

    db.commit()
    db.refresh(mc)
    return format_match_case(mc)


@router.get("", response_model=List[MatchCaseResponse])
def list_match_cases(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == UserRole.INVESTOR:
        cases = (
            db.query(MatchCase)
            .join(InvestorMandate, MatchCase.mandate_id == InvestorMandate.id)
            .join(Venture, MatchCase.venture_id == Venture.id)
            .filter(
                InvestorMandate.investor_id == current_user.id,
                visible_ventures_filter(current_user, db),
            )
            .order_by(MatchCase.created_at.desc())
            .all()
        )
    elif current_user.role == UserRole.FOUNDER:
        cases = (
            db.query(MatchCase)
            .join(Venture, MatchCase.venture_id == Venture.id)
            .filter(Venture.founder_id == current_user.id)
            .order_by(MatchCase.created_at.desc())
            .all()
        )
    elif current_user.role == UserRole.REVIEWER:
        cases = db.query(MatchCase).order_by(MatchCase.created_at.desc()).all()
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Unauthorized role.",
        )

    return [format_match_case(c) for c in cases]


@router.get("/recommended", response_model=List[RecommendedVentureMatchResponse])
def get_recommended_matches(
    limit: int = 3,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.INVESTOR:
        raise HTTPException(status_code=403, detail="Only investors can fetch personalized venture recommendations.")

    mandate = db.query(InvestorMandate).filter(InvestorMandate.investor_id == current_user.id).first()
    if not mandate:
        return []

    profile = db.query(InvestorProfile).filter(InvestorProfile.investor_id == current_user.id).first()
    ventures = (
        db.query(Venture)
        .filter(visible_ventures_filter(current_user, db))
        .all()
    )
    ranked = rank_ventures_for_investor(ventures, mandate, profile, limit=limit)

    return [
        RecommendedVentureMatchResponse(
            venture_id=item["venture"].id,
            company_name=item["venture"].company_name,
            sector=item["venture"].sector,
            location=item["venture"].location,
            capital_target=item["venture"].capital_target,
            proposed_arrangement=item["venture"].proposed_arrangement,
            hero_image_url=item["venture"].hero_image_url,
            match_score=item["match_score"],
            outcome=item["outcome"],
            recommendation_reasons=item["recommendation_reasons"],
        )
        for item in ranked
    ]


@router.get("/{id}", response_model=MatchCaseResponse)
def get_match_case(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    mc = db.query(MatchCase).filter(MatchCase.id == id).first()
    if not mc:
        raise HTTPException(status_code=404, detail="Match case not found.")
    _assert_match_case_access(mc, current_user, db)
    return format_match_case(mc)


@router.patch("/{id}/review", response_model=MatchCaseResponse)
def update_review_stage(
    id: str,
    stage: ReviewStage,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.REVIEWER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only platform reviewers can update match case review stages.",
        )

    mc = db.query(MatchCase).filter(MatchCase.id == id).first()
    if not mc:
        raise HTTPException(status_code=404, detail="Match case not found.")

    if stage in (ReviewStage.APPOINTMENT_REQUESTED, ReviewStage.APPOINTMENT_SCHEDULED):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Appointment stages can only be set by appointment endpoints.",
        )

    if stage != mc.review_stage:
        allowed_targets = ALLOWED_REVIEW_STAGE_TRANSITIONS.get(mc.review_stage, set())
        if stage not in allowed_targets:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Invalid review stage transition from {mc.review_stage.value} to {stage.value}.",
            )

    if stage in FACILITATION_STAGES:
        if mc.outcome != MatchOutcome.POTENTIALLY_SUITABLE:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Match case outcome must be POTENTIALLY_SUITABLE before facilitation approval.",
            )
        if is_match_case_stale(mc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Match case is stale relative to current venture or mandate version. Re-run match assessment before approving.",
            )

    if stage == mc.review_stage:
        return format_match_case(mc)

    previous_stage = mc.review_stage
    now = datetime.now(timezone.utc)
    mc.review_stage = stage
    mc.updated_at = now
    reconcile_appointments_on_stage_change(
        db,
        mc,
        previous_stage,
        stage,
        decline_note="Invalidated: review stage changed",
        scheduled_note="Match data changed after confirmation; re-review required",
        now=now,
    )
    db.commit()
    db.refresh(mc)
    return format_match_case(mc)

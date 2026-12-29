"""Accounts of founders and investors, for the review team only."""
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, selectinload

from app.api.auth import get_current_user
from app.models.database import get_db
from app.models.models import User, UserRole
from app.schemas.schemas import AccountSummaryResponse, AccountVentureSummary

router = APIRouter(prefix="/accounts", tags=["accounts"])


@router.get("", response_model=List[AccountSummaryResponse])
def list_accounts(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Newest first. Holds contact details, so founders and investors are refused."""
    if current_user.role != UserRole.REVIEWER:
        raise HTTPException(status_code=403, detail="Only the review team can see accounts.")

    users = (
        db.query(User)
        .options(selectinload(User.ventures), selectinload(User.mandate))
        .filter(User.role.in_([UserRole.FOUNDER, UserRole.INVESTOR]))
        .order_by(User.created_at.desc())
        .all()
    )
    return [
        AccountSummaryResponse(
            id=u.id,
            full_name=u.full_name,
            email=u.email,
            role=u.role,
            firm_or_company=u.firm_or_company,
            created_at=u.created_at,
            ventures=[AccountVentureSummary.model_validate(v) for v in u.ventures],
            preferences_saved=u.mandate is not None,
        )
        for u in users
    ]

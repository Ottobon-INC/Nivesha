from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from datetime import datetime, timezone
from typing import List

from app.models.database import get_db
from app.models.models import Connection, ConnectionStatus, VerificationStatus, Venture, User, UserRole, Message
from app.schemas.schemas import (
    ConnectionResponse,
    ConnectionRequestPayload,
    ConnectionConsentPayload,
    ConnectionReviewPayload,
    MessageResponse,
)
from app.services.confidentiality_service import PUBLISHED_STATUSES, is_venture_visible_to
from app.api.auth import get_current_user

router = APIRouter(prefix="/connections", tags=["connections"])


def _is_published(conn: Connection) -> bool:
    return bool(conn.venture) and conn.venture.verification_status in PUBLISHED_STATUSES


def _finalize_connection_if_ready(conn: Connection, db: Session) -> None:
    """Activate CONNECTED state and welcome message once all three approvals hold."""
    if (
        conn.status != ConnectionStatus.DECLINED
        and conn.investor_consent
        and conn.founder_consent
        and conn.reviewer_approved
        and conn.status != ConnectionStatus.CONNECTED
        and _is_published(conn)
    ):
        conn.status = ConnectionStatus.CONNECTED
        conn.connected_at = datetime.now(timezone.utc)
        existing_msg = db.query(Message).filter(Message.connection_id == conn.id).first()
        if not existing_msg and conn.venture:
            welcome_msg = Message(
                connection_id=conn.id,
                sender_id=conn.venture.founder_id,
                recipient_id=conn.investor_id,
                content=(
                    f"Hello! Thank you for connecting with {conn.venture.company_name}. "
                    "We look forward to discussing our round and sharing any additional diligence materials you may need."
                ),
            )
            db.add(welcome_msg)


def format_connection(conn: Connection) -> ConnectionResponse:
    venture_name = conn.venture.company_name if conn.venture else "Venture"
    investor_name = conn.investor.full_name if conn.investor else "Investor"
    investor_firm = conn.investor.firm_or_company if conn.investor else None

    return ConnectionResponse(
        id=conn.id,
        venture_id=conn.venture_id,
        company_name=venture_name,
        investor_id=conn.investor_id,
        investor_name=investor_name,
        investor_firm=investor_firm,
        status=conn.status,
        requested_by=conn.requested_by,
        investor_consent=conn.investor_consent,
        founder_consent=conn.founder_consent,
        reviewer_approved=bool(conn.reviewer_approved),
        request_note=conn.request_note,
        created_at=conn.created_at,
        connected_at=conn.connected_at,
    )


@router.get("", response_model=List[ConnectionResponse])
def list_connections(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == UserRole.INVESTOR:
        connections = db.query(Connection).filter(Connection.investor_id == current_user.id).order_by(Connection.created_at.desc()).all()
    elif current_user.role == UserRole.FOUNDER:
        connections = (
            db.query(Connection)
            .join(Venture, Connection.venture_id == Venture.id)
            .filter(Venture.founder_id == current_user.id)
            .order_by(Connection.created_at.desc())
            .all()
        )
    else:
        connections = db.query(Connection).order_by(Connection.created_at.desc()).all()

    return [format_connection(c) for c in connections]


def format_message(m: Message) -> MessageResponse:
    sender_name = m.sender.full_name if m.sender else "User"
    sender_role = m.sender.role if m.sender else UserRole.FOUNDER

    return MessageResponse(
        id=m.id,
        connection_id=m.connection_id,
        sender_id=m.sender_id,
        sender_name=sender_name,
        sender_role=sender_role,
        recipient_id=m.recipient_id,
        content=m.content,
        is_read=m.is_read,
        timestamp=m.timestamp,
    )


@router.get("/messages/unread", response_model=List[MessageResponse])
def get_unread_messages(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    unread = (
        db.query(Message)
        .join(Connection, Message.connection_id == Connection.id)
        .filter(
            Message.recipient_id == current_user.id,
            Message.is_read == False,
            Connection.status == ConnectionStatus.CONNECTED,
            Connection.investor_consent == True,
            Connection.founder_consent == True,
            Connection.reviewer_approved == True,
        )
        .order_by(Message.timestamp.desc())
        .all()
    )
    return [format_message(m) for m in unread]


@router.post("/request", response_model=ConnectionResponse)
def request_connection(
    payload: ConnectionRequestPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != UserRole.INVESTOR:
        raise HTTPException(status_code=403, detail="Only investors can initiate connection requests with ventures.")

    venture = db.query(Venture).filter(Venture.id == payload.venture_id).first()
    if not venture:
        raise HTTPException(status_code=404, detail="Venture not found.")

    # Check if connection already exists without mutating revoked/declined or pending states
    existing = (
        db.query(Connection)
        .filter(Connection.venture_id == venture.id, Connection.investor_id == current_user.id)
        .first()
    )
    if existing:
        if existing.status == ConnectionStatus.DECLINED:
            raise HTTPException(
                status_code=409,
                detail="This connection was previously declined or withdrawn and cannot be reopened.",
            )
        return format_connection(existing)

    if not is_venture_visible_to(venture, current_user, db):
        raise HTTPException(
            status_code=400,
            detail="This venture is not published yet and cannot receive connection requests.",
        )

    # Create pending connection requiring founder consent and reviewer approval before chat unlocks
    conn = Connection(
        venture_id=venture.id,
        investor_id=current_user.id,
        status=ConnectionStatus.REQUESTED,
        requested_by=UserRole.INVESTOR,
        investor_consent=True,
        founder_consent=False,
        reviewer_approved=False,
        request_note=payload.note.strip() if payload.note else None,
        connected_at=None,
    )
    db.add(conn)
    db.commit()
    db.refresh(conn)

    return format_connection(conn)


@router.post("/{id}/consent", response_model=ConnectionResponse)
def submit_consent(
    id: str,
    payload: ConnectionConsentPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Record or withdraw participating founder/investor consent independently of reviewer review."""
    conn = db.query(Connection).filter(Connection.id == id).first()
    if not conn:
        raise HTTPException(status_code=404, detail="Connection record not found.")

    is_founder = bool(conn.venture and conn.venture.founder_id == current_user.id)
    is_investor = conn.investor_id == current_user.id

    if not (is_founder or is_investor):
        raise HTTPException(
            status_code=403,
            detail="Only participating founders or investors can update participant consent.",
        )

    if conn.status == ConnectionStatus.DECLINED and payload.consent:
        raise HTTPException(
            status_code=409,
            detail="Declined or withdrawn connections cannot be re-activated.",
        )

    if is_founder:
        conn.founder_consent = payload.consent
    if is_investor:
        conn.investor_consent = payload.consent

    if not payload.consent:
        conn.status = ConnectionStatus.DECLINED
        conn.connected_at = None
    elif conn.status != ConnectionStatus.CONNECTED and not _is_published(conn):
        # Consent is recorded, but nobody connects during a review: the reviewer approves again after publishing
        conn.reviewer_approved = False
    else:
        _finalize_connection_if_ready(conn, db)

    db.commit()
    db.refresh(conn)

    return format_connection(conn)


@router.post("/{id}/review", response_model=ConnectionResponse)
def review_connection(
    id: str,
    payload: ConnectionReviewPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Dedicated reviewer approval/rejection gate kept independent of participant consent."""
    if current_user.role != UserRole.REVIEWER:
        raise HTTPException(
            status_code=403,
            detail="Only authorized platform reviewers can review connection requests.",
        )

    conn = db.query(Connection).filter(Connection.id == id).first()
    if not conn:
        raise HTTPException(status_code=404, detail="Connection record not found.")

    if not payload.approved:
        conn.reviewer_approved = False
        conn.status = ConnectionStatus.DECLINED
        conn.connected_at = None
    else:
        if conn.status == ConnectionStatus.DECLINED:
            raise HTTPException(
                status_code=409,
                detail="Declined or withdrawn connections cannot be approved.",
            )
        if conn.venture and conn.venture.verification_status == VerificationStatus.DRAFT:
            raise HTTPException(status_code=400, detail="Cannot approve a connection for a draft venture.")
        if conn.status != ConnectionStatus.CONNECTED and not _is_published(conn):
            raise HTTPException(
                status_code=400,
                detail="This venture is under review. Publish it first, then approve the connection.",
            )
        conn.reviewer_approved = True
        _finalize_connection_if_ready(conn, db)

    db.commit()
    db.refresh(conn)

    return format_connection(conn)

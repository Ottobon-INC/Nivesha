"""Privacy rules: founder identity, ventures under review, unset preferences, AI key and founder chat."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.auth import create_local_token, hash_password
from app.main import app
from app.models.database import Base, get_db
from app.models.models import (
    AppointmentRequest,
    AppointmentStatus,
    Connection,
    ConnectionStatus,
    InvestorMandate,
    MatchCase,
    MatchOutcome,
    ReviewStage,
    User,
    UserRole,
    Venture,
    VerificationStatus,
)
from app.schemas.schemas import VentureCardResponse, VentureDetailResponse
from app.services.ai_service import AIAssistantService
from app.services.confidentiality_service import scrub_founder_identity
from tests.admin_save import save_as_admin

NAME = "Dr. Hariprasad Varma"
EMAIL = "hariprasad@example.in"
TITLE = "Chief Surgeon & Promoter"
TEAM_MEMBER = "Lakshmi Varma"
SECRETS = ("hariprasad", "dr. varma", "dr varma", EMAIL, TITLE.lower(), TEAM_MEMBER.lower(), "usr-hariprasad", "98480 11111")


def _hdr(uid, role):
    return {"Authorization": f"Bearer {create_local_token(uid, role)}"}


INV = _hdr("inv-1", "INVESTOR")
INV_NEW = _hdr("inv-new", "INVESTOR")
OWNER = _hdr("usr-hariprasad", "FOUNDER")
OTHER_FOUNDER = _hdr("fnd-2", "FOUNDER")
REVIEWER = _hdr("rev-1", "REVIEWER")


def _venture(vid, name, status):
    return Venture(
        id=vid,
        founder_id="usr-hariprasad",
        company_name=name,
        tag_line=f"A hospital run by {NAME}",
        business_context=f"Contact Hariprasad  Varma or {EMAIL}.",
        sector="Healthcare",
        location="Vijayawada",
        stage="Established",
        capital_target=5000000.0,
        ticket_min=500000.0,
        ticket_max=2000000.0,
        capital_structures=["LOAN"],
        proposed_arrangement="LOAN",
        verification_status=status,
        pitch_deck_url="https://example.in/hariprasad-varma-deck.pdf",
        video_url="https://example.in/hariprasad-varma.mp4",
        traction_metrics=[{"label": "Lead", "value": NAME}],
        continuity_plan={
            "note": "Dr Varma has a backup surgeon.",
            "founder_governance": {
                "management_team": {"members": [{"name": TEAM_MEMBER, "role": "Co-founder"}]}
            },
        },
        venture_story={"venture_overview": f"Led by {NAME} (MS, MCh).", "opportunity": "Varma Nagar has no ICU."},
        due_diligence_findings={"founders_team": {"summary": f"{NAME} interviewed."}},
        diligence_brief={"founders": {"description": f"Met Dr. Varma. {EMAIL}"}},
        custom_answers={
            "business_type": "HEALTHCARE_HOSPITAL",
            "founder_phone": "98480 11111",
            "raw_transcripts": "PRIVATE_TRANSCRIPT",
            "v2_template_qa": ["PRIVATE_QA"],
        },
        version=1,
    )


@pytest.fixture()
def env():
    engine = create_engine(
        "sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(bind=engine)

    def override():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    previous = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = override
    pw = hash_password("password123")
    db = Session()
    db.add_all([
        User(id="usr-hariprasad", email=EMAIL, password_hash=pw, full_name=NAME, title=TITLE, role=UserRole.FOUNDER),
        User(id="fnd-2", email="other@example.in", password_hash=pw, full_name="Other Founder", role=UserRole.FOUNDER),
        User(id="inv-1", email="inv@example.in", password_hash=pw, full_name="Investor One", role=UserRole.INVESTOR),
        User(id="inv-new", email="new@example.in", password_hash=pw, full_name="New Investor", role=UserRole.INVESTOR),
        User(id="rev-1", email="rev@example.in", password_hash=pw, full_name="Reviewer", role=UserRole.REVIEWER),
        _venture("ven-live", "Asha Hospital", VerificationStatus.PARTIALLY_VERIFIED),
        _venture("ven-review", "Reviewpending Clinics", VerificationStatus.UNDER_REVIEW),
        _venture("ven-draft", "Draftonly Labs", VerificationStatus.DRAFT),
        InvestorMandate(
            id="man-1", investor_id="inv-1", firm_name="One Capital", target_sectors=["Healthcare"],
            target_stages=["Established"], locations=["India"], ticket_min=500000, ticket_max=2000000,
            accepted_arrangements=["LOAN"],
        ),
    ])
    for vid in ("ven-live", "ven-review", "ven-draft"):
        db.add(MatchCase(
            id=f"mc-{vid}", venture_id=vid, mandate_id="man-1", venture_version=1, mandate_version=1,
            outcome=MatchOutcome.POTENTIALLY_SUITABLE, compatibility_reasons=["MATCH_REASON_SECRET"],
            review_stage=ReviewStage.APPROVED_FOR_FACILITATION,
        ))
    db.commit()
    db.close()
    try:
        yield TestClient(app), Session
    finally:
        Base.metadata.drop_all(bind=engine)
        if previous is not None:
            app.dependency_overrides[get_db] = previous
        else:
            app.dependency_overrides.pop(get_db, None)


def _connect(Session, vid="ven-live", **overrides):
    values = dict(
        id=f"conn-{vid}", venture_id=vid, investor_id="inv-1", status=ConnectionStatus.CONNECTED,
        requested_by=UserRole.INVESTOR, investor_consent=True, founder_consent=True, reviewer_approved=True,
    )
    values.update(overrides)
    db = Session()
    db.add(Connection(**values))
    db.commit()
    db.close()


def _assert_no_identity(data):
    text = json.dumps(data, ensure_ascii=False, default=str).lower()
    for secret in SECRETS:
        assert secret not in text, f"founder identity leaked: {secret}"


# ── 1. Founder identity ─────────────────────────────────────────────────────────

def test_unconnected_investor_never_receives_founder_identity(env):
    client, _ = env
    detail = client.get("/api/ventures/ven-live", headers=INV).json()
    listed = client.get("/api/ventures", headers=INV).json()
    for data in (detail, listed[0]):
        _assert_no_identity(data)
        assert data["founder_id"] is None
        assert data["founder_name"] == "Founder"
        assert data["founder_title"] is None
        assert data["founder_identity_visible"] is False
    assert detail["pitch_deck_url"] is None and detail["video_url"] is None
    # The rest of the story still reads properly, and place names are left alone
    assert detail["venture_story"]["venture_overview"] == "Led by the founder (MS, MCh)."
    assert detail["venture_story"]["opportunity"] == "Varma Nagar has no ICU."
    assert detail["continuity_plan"]["founder_governance"]["management_team"]["members"][0]["role"] == "Co-founder"
    _assert_no_identity(client.get("/api/ventures/ven-live", headers=OTHER_FOUNDER).json())


def test_searching_a_founder_name_does_not_reveal_the_venture(env):
    client, _ = env
    assert client.get("/api/ventures?search=Hariprasad", headers=INV).json() == []
    assert [v["id"] for v in client.get("/api/ventures?search=asha", headers=INV).json()] == ["ven-live"]
    assert len(client.get("/api/ventures?search=Hariprasad", headers=REVIEWER).json()) == 3


@pytest.mark.parametrize("missing", ["investor_consent", "founder_consent", "reviewer_approved"])
def test_identity_stays_hidden_until_all_three_approve(env, missing):
    client, Session = env
    _connect(Session, **{missing: False})
    _assert_no_identity(client.get("/api/ventures/ven-live", headers=INV).json())


def test_identity_is_shared_after_approval_and_with_owner_and_reviewer(env):
    client, Session = env
    _connect(Session)
    for headers in (INV, OWNER, REVIEWER):
        data = client.get("/api/ventures/ven-live", headers=headers).json()
        assert data["founder_name"] == NAME
        assert data["founder_title"] == TITLE
        assert data["founder_identity_visible"] is True
        assert data["pitch_deck_url"]
        assert NAME in data["venture_story"]["venture_overview"]


def test_founder_preview_shows_what_investors_really_see(env):
    client, _ = env
    before = client.get("/api/ventures/ven-live/preview?mode=INVESTOR_PRE_CONSENT", headers=OWNER).json()
    after = client.get("/api/ventures/ven-live/preview?mode=INVESTOR_POST_CONSENT", headers=OWNER).json()
    _assert_no_identity(before)
    assert after["founder_name"] == NAME


def test_meeting_request_does_not_reveal_the_founder(env):
    client, Session = env
    booked = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-live", "match_case_id": "mc-ven-live",
            "meeting_purpose": "First call", "preferred_times": ["Mon 10:00 IST"],
        },
        headers=INV,
    )
    assert booked.status_code == 200
    db = Session()
    db.query(AppointmentRequest).update({"notes": f"{NAME} is free on Monday"})
    db.commit()
    db.close()
    _assert_no_identity(booked.json())
    mine = client.get("/api/appointments", headers=INV).json()[0]
    _assert_no_identity(mine)
    assert mine["founder_name"] == "Founder"
    assert client.get("/api/appointments", headers=REVIEWER).json()[0]["founder_name"] == NAME
    _connect(Session)
    assert client.get("/api/appointments", headers=INV).json()[0]["founder_name"] == NAME


def test_investor_chat_context_has_no_founder_identity_until_connected(env):
    _, Session = env
    db = Session()
    try:
        investor = db.get(User, "inv-1")
        _assert_no_identity(AIAssistantService._retrieve_authorized_context(db, investor, "Who runs Asha Hospital?", "ven-live"))
    finally:
        db.close()
    _connect(Session)
    db = Session()
    try:
        ctx = AIAssistantService._retrieve_authorized_context(db, db.get(User, "inv-1"), "Asha", "ven-live")
        assert "Hariprasad" in json.dumps(ctx, default=str)
    finally:
        db.close()


def test_private_working_material_never_reaches_investors(env):
    client, Session = env
    _connect(Session)
    text = client.get("/api/ventures/ven-live", headers=INV).text
    assert "PRIVATE_TRANSCRIPT" not in text and "PRIVATE_QA" not in text
    assert "PRIVATE_TRANSCRIPT" in client.get("/api/ventures/ven-live", headers=OWNER).text


# ── 2. Ventures under review ────────────────────────────────────────────────────

@pytest.mark.parametrize("vid", ["ven-review", "ven-draft"])
def test_unpublished_ventures_are_hidden_everywhere(env, vid):
    client, Session = env
    for headers in (INV, OTHER_FOUNDER):
        assert vid not in [v["id"] for v in client.get("/api/ventures", headers=headers).json()]
        assert client.get(f"/api/ventures/{vid}", headers=headers).status_code == 403
    assert vid not in [m["venture_id"] for m in client.get("/api/matches", headers=INV).json()]
    assert vid not in [m["venture_id"] for m in client.get("/api/matches/recommended?limit=10", headers=INV).json()]
    assert client.get(f"/api/matches/mc-{vid}", headers=INV).status_code == 404
    assert client.post("/api/matches/run", json={"venture_id": vid}, headers=INV).status_code == 403
    assert client.post("/api/connections/request", json={"venture_id": vid}, headers=INV).status_code == 400
    assert client.post(
        "/api/appointments",
        json={"venture_id": vid, "match_case_id": f"mc-{vid}", "meeting_purpose": "Call", "preferred_times": ["Mon"]},
        headers=INV,
    ).status_code == 400
    db = Session()
    try:
        ctx = AIAssistantService._retrieve_authorized_context(db, db.get(User, "inv-1"), "show all ventures", vid)
        assert ctx["authorized_venture_ids"] == ["ven-live"]
        assert [m["venture_id"] for m in ctx["match_cases"]] == ["ven-live"]
    finally:
        db.close()
    # The owner and the reviewer keep access
    for headers in (OWNER, REVIEWER):
        assert client.get(f"/api/ventures/{vid}", headers=headers).status_code == 200
        assert vid in [v["id"] for v in client.get("/api/ventures", headers=headers).json()]


def test_connected_investor_waits_until_a_venture_is_published_again(env):
    client, Session = env
    _connect(Session, "ven-review")
    refused = client.get("/api/ventures/ven-review", headers=INV)
    assert refused.status_code == 403 and "Your connection with the founder stays" in refused.json()["detail"]
    assert "ven-review" not in [v["id"] for v in client.get("/api/ventures", headers=INV).json()]
    published = save_as_admin(client, "/api/ventures/ven-review", json={"verification_status": "VERIFIED"}, headers=REVIEWER)
    assert published.status_code == 200
    assert client.get("/api/ventures/ven-review", headers=INV).json()["founder_name"] == NAME  # still connected


# ── 3. Preferences are never invented ───────────────────────────────────────────

def test_new_investor_has_no_preferences_until_they_save_some(env):
    client, Session = env
    response = client.get("/api/mandates/me", headers=INV_NEW)
    assert response.status_code == 404
    assert response.json()["detail"] == "Investment preferences not set yet."
    assert client.get("/api/matches/recommended", headers=INV_NEW).json() == []
    db = Session()
    assert db.query(InvestorMandate).filter_by(investor_id="inv-new").count() == 0
    db.close()

    saved = client.patch(
        "/api/mandates/me",
        json={"firm_name": "New Investor", "target_sectors": ["Healthcare"], "ticket_min": 500000, "ticket_max": 1000000},
        headers=INV_NEW,
    )
    assert saved.status_code == 200
    assert saved.json()["target_sectors"] == ["Healthcare"]
    for field in ("time_horizon", "desired_involvement", "willing_to_follow_up"):
        assert saved.json()[field] == "NOT_SPECIFIED"
    assert client.get("/api/mandates/me", headers=INV_NEW).status_code == 200
    match = next(m for m in client.get("/api/matches", headers=INV_NEW).json() if m["venture_id"] == "ven-live")
    results = {r["rule"]: r["result"] for r in match["rule_results"]}
    assert results["time_horizon"] == "TRADE_OFF" and results["involvement_and_followup"] == "TRADE_OFF"
    assert "NOT_SPECIFIED" not in json.dumps(match)
    # Questions left blank are never described as a fit
    reasons = " ".join(match["compatibility_reasons"])
    assert "target industries" in reasons
    for claim in ("accepted structures", "covered by investor mandate", "aligns with investor expectations"):
        assert claim not in reasons


# ── 4. AI key and founder chat ──────────────────────────────────────────────────

def test_gemini_key_is_sent_in_a_header_not_in_the_address(monkeypatch):
    seen = {}

    def fake_post(self, url, **kwargs):
        seen.update(url=str(url), headers=kwargs.get("headers") or {})
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": '{"reply": "ok"}'}]}}]})

    monkeypatch.setattr(httpx.Client, "post", fake_post)
    AIAssistantService._call_gemini(
        api_key="AIza-test-key", api_url="https://example.test/v1beta", model="gemini-test",
        system_prompt="s", message="m", history=[],
    )
    assert "AIza-test-key" not in seen["url"] and "key=" not in seen["url"]
    assert seen["headers"]["x-goog-api-key"] == "AIza-test-key"


def test_founder_chat_never_contains_match_results(env, monkeypatch):
    client, Session = env
    monkeypatch.delenv("NIVESHA_DILIGENCE_ASSISTANT_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    db = Session()
    try:
        ctx = AIAssistantService._retrieve_authorized_context(db, db.get(User, "usr-hariprasad"), "Which investors match?", None)
        assert ctx["match_cases"] == []
        assert "MATCH_REASON_SECRET" not in json.dumps(ctx, default=str)
    finally:
        db.close()
    reply = client.post(
        "/api/ai/chat", json={"message": "Am I a suitable match for any investor?", "context": "FOUNDER"}, headers=OWNER
    )
    assert reply.status_code == 200
    assert "POTENTIALLY_SUITABLE" not in reply.text and "MATCH_REASON_SECRET" not in reply.text


# ── 5. Names and contact details inside other fields (PR review) ────────────────

EXTRA_SECRETS = (
    "lakshmi", "ravi teja", "meena", "99887 76655", "9988776655", "alt.varma", "private@mail.example",
    "linkedin.com/in", "suresh kumar", "backup person",
)


def _add_extra_details(Session):
    db = Session()
    v = db.get(Venture, "ven-live")
    v.continuity_plan = {
        "founder_governance": {
            "management_team": {
                "members": [
                    {
                        "name": TEAM_MEMBER,
                        "role": "Co-founder",
                        "responsibilities": "Lakshmi runs billing with Mr. Teja. Mail private@mail.example",
                        "contact": {"phone": "99887 76655"},
                    },
                    {"name": "Ravi Teja", "role": "Operations", "responsibilities": "Hariprasad and Ravi run theatre."},
                    "Meena Iyer",
                ]
            },
            "succession_plan": {"interim_operator": "Backup Person", "transition_horizon_months": 6},
        }
    }
    v.venture_story = {
        "venture_overview": "Lakshmi Varma and Ravi Teja joined H. Varma in 2016. Revenue was 9500000000 rupees.",
        "governance_risk_exit": {"note": "Write to alt.varma+work@gmail.com, call +91 99887-76655 or 09988776655."},
    }
    v.growth_plan = {"references": [{"name": "Suresh Kumar", "alternateEmail": "x@y.in"}], "mobile_app_users": 1200}
    v.diligence_brief = {"team": {"summary": "Suresh Kumar confirmed. https://www.linkedin.com/in/someone"}}
    v.custom_answers = {"profile": {"promoter_name": "Lakshmi Varma", "nested": [{"personal_phone_2": "9988776655"}]}}
    db.commit()
    db.close()


def test_names_and_contacts_are_removed_at_every_depth(env):
    client, Session = env
    _add_extra_details(Session)
    preview = client.get("/api/ventures/ven-live/preview?mode=INVESTOR_PRE_CONSENT", headers=OWNER).json()
    listed = client.get("/api/ventures", headers=INV).json()
    detail = client.get("/api/ventures/ven-live", headers=INV).json()
    db = Session()
    try:
        chat = AIAssistantService._retrieve_authorized_context(db, db.get(User, "inv-1"), "Asha Hospital", "ven-live")
    finally:
        db.close()
    for data in (preview, listed, detail, chat):
        _assert_no_identity(data)
        text = json.dumps(data, ensure_ascii=False, default=str).lower()
        for secret in EXTRA_SECRETS:
            assert secret not in text, f"leaked: {secret}"

    # Useful information stays: roles, amounts, dates and ordinary figures
    team = detail["continuity_plan"]["founder_governance"]["management_team"]["members"]
    assert [m["role"] for m in team[:2]] == ["Co-founder", "Operations"]
    assert "runs billing" in team[0]["responsibilities"]
    assert "in 2016. Revenue was" in detail["venture_story"]["venture_overview"]
    assert detail["growth_plan"]["mobile_app_users"] == 1200

    _connect(Session)
    after = client.get("/api/ventures/ven-live", headers=INV).json()
    member = after["continuity_plan"]["founder_governance"]["management_team"]["members"][0]
    assert member["name"] == TEAM_MEMBER and "Lakshmi runs billing" in member["responsibilities"]


def test_ordinary_text_and_amounts_are_not_changed():
    v = _venture("ven-x", "X", VerificationStatus.VERIFIED)
    text = {
        "a": "Raising ₹5,00,00,000 at 18% for 24 months; EBITDA ₹9876543210; FY 2024-25; 98.5% occupancy.",
        "b": "https://images.example.com/photo-9876543210123?w=1600",
        "c": "Site in Dr. B.R. Ambedkar Konaseema district; supplies Dr. Reddy's Laboratories; MS, MCh surgeons.",
        "contract_value_inr": 9876543210,
        "contact_centre_seats": 40,
    }
    assert scrub_founder_identity(text, v, 1) == text
    unlisted = scrub_founder_identity("Buyout of retiring co-founder Dr. K.S. Rao.", v, 1)
    assert unlisted == "Buyout of retiring co-founder (name withheld)."


# ── 6. Connections while a venture is under review (PR review) ──────────────────

def test_connection_cannot_be_approved_during_review(env):
    client, Session = env
    _connect(Session, "ven-review", status=ConnectionStatus.REQUESTED, founder_consent=False, reviewer_approved=True)
    url = "/api/connections/conn-ven-review"

    # Even with an older reviewer approval, the founder's consent does not connect them during the review
    consent = client.post(f"{url}/consent", json={"consent": True}, headers=OWNER).json()
    assert consent["status"] == "REQUESTED" and consent["founder_consent"] and not consent["reviewer_approved"]
    assert client.post(f"{url}/review", json={"approved": True}, headers=REVIEWER).status_code == 400
    assert client.get("/api/ventures/ven-review", headers=INV).status_code == 403

    save_as_admin(client, "/api/ventures/ven-review", json={"verification_status": "PARTIALLY_VERIFIED"}, headers=REVIEWER)
    approved = client.post(f"{url}/review", json={"approved": True}, headers=REVIEWER)
    assert approved.status_code == 200 and approved.json()["status"] == "CONNECTED"


def test_connection_invalidated_by_an_edit_cannot_be_approved_until_published(env):
    client, Session = env
    _connect(Session)
    client.patch("/api/ventures/ven-live", json={"capital_target": 6000000}, headers=OWNER)
    review = "/api/connections/conn-ven-live/review"
    assert client.post(review, json={"approved": True}, headers=REVIEWER).status_code == 400
    assert client.get("/api/connections", headers=INV).json()[0]["status"] == "REQUESTED"
    assert client.get("/api/ventures/ven-live", headers=INV).status_code == 403


def test_connection_stays_when_a_review_starts(env):
    client, Session = env
    _connect(Session, "ven-review")
    url = "/api/connections/conn-ven-review"
    assert client.post(f"{url}/review", json={"approved": True}, headers=REVIEWER).json()["status"] == "CONNECTED"
    assert client.post(f"{url}/consent", json={"consent": True}, headers=INV).json()["status"] == "CONNECTED"
    assert client.get("/api/ventures/ven-review", headers=INV).status_code == 403


# ── 7. Withdrawing consent and the visibility flag (PR review) ──────────────────

@pytest.mark.parametrize("who", ["investor", "founder", "reviewer"])
def test_withdrawing_consent_hides_the_founder_immediately(env, who):
    client, Session = env
    _connect(Session)
    assert client.get("/api/ventures/ven-live", headers=INV).json()["founder_name"] == NAME
    url = "/api/connections/conn-ven-live"
    if who == "reviewer":
        response = client.post(f"{url}/review", json={"approved": False}, headers=REVIEWER)
    else:
        response = client.post(f"{url}/consent", json={"consent": False}, headers=INV if who == "investor" else OWNER)
    assert response.json()["status"] == "DECLINED"
    detail = client.get("/api/ventures/ven-live", headers=INV).json()
    _assert_no_identity(detail)
    assert detail["founder_identity_visible"] is False and detail["pitch_deck_url"] is None
    _assert_no_identity(client.get("/api/ventures", headers=INV).json())
    db = Session()
    try:
        _assert_no_identity(
            AIAssistantService._retrieve_authorized_context(db, db.get(User, "inv-1"), "Asha Hospital", "ven-live")
        )
    finally:
        db.close()


def test_identity_flag_must_always_be_stated():
    assert VentureCardResponse.model_fields["founder_identity_visible"].is_required()
    assert VentureDetailResponse.model_fields["founder_identity_visible"].is_required()

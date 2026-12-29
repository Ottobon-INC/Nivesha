"""The review team can see who signed up, and a new founder can send a venture that stays hidden until it is checked."""
import pytest

from tests.test_investor_remediation import _headers, isolated_env  # noqa: F401
from app.models.models import UserRole

VENTURE = {
    "company_name": "Kaveri Looms",
    "tag_line": "Handloom unit adding ten looms",
    "business_context": "We weave cotton sarees and sell to shops in three districts.",
    "sector": "Manufacturing / Industrial",
    "location": "Salem",
    "stage": "Established",
    "capital_target": 2500000,
    "proposed_arrangement": "NEED_GUIDANCE",
    "venture_story": {"use_of_capital": "Ten looms and yarn stock"},
}


def _join(client, email, role):
    res = client.post(
        "/api/auth/register",
        json={"email": email, "password": "demo-test-123", "full_name": "Meena Joseph", "role": role},
    )
    assert res.status_code in (200, 201), res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_only_the_review_team_can_list_accounts(isolated_env):  # noqa: F811
    client, _ = isolated_env
    assert client.get("/api/accounts").status_code == 401
    assert client.get("/api/accounts", headers=_headers("usr-inv-a", UserRole.INVESTOR)).status_code == 403
    assert client.get("/api/accounts", headers=_headers("usr-fnd-1", UserRole.FOUNDER)).status_code == 403


def test_new_accounts_appear_with_what_they_have_done(isolated_env):  # noqa: F811
    client, _ = isolated_env
    reviewer = _headers("usr-rev-1", UserRole.REVIEWER)
    founder = _join(client, "meena.f@example.com", "FOUNDER")
    _join(client, "meena.i@example.com", "INVESTOR")

    res = client.get("/api/accounts", headers=reviewer)
    assert res.status_code == 200
    assert "password" not in res.text
    rows = {a["email"]: a for a in res.json()}
    assert rows["meena.f@example.com"]["ventures"] == []
    assert rows["meena.i@example.com"]["preferences_saved"] is False
    assert all(a["role"] in ("FOUNDER", "INVESTOR") for a in res.json())

    created = client.post("/api/ventures", json=VENTURE, headers=founder)
    assert created.status_code == 201, created.text
    rows = {a["email"]: a for a in client.get("/api/accounts", headers=reviewer).json()}
    assert rows["meena.f@example.com"]["ventures"] == [
        {"id": created.json()["id"], "company_name": "Kaveri Looms", "verification_status": "UNDER_REVIEW"}
    ]


def test_a_new_venture_is_hidden_from_investors_until_it_is_checked(isolated_env):  # noqa: F811
    client, _ = isolated_env
    reviewer = _headers("usr-rev-1", UserRole.REVIEWER)
    investor = _headers("usr-inv-a", UserRole.INVESTOR)
    founder = _join(client, "meena.h@example.com", "FOUNDER")
    vid = client.post("/api/ventures", json=VENTURE, headers=founder).json()["id"]

    def listed(headers):
        return vid in {v["id"] for v in client.get("/api/ventures", headers=headers).json()}

    assert listed(reviewer) and not listed(investor)
    assert client.get(f"/api/ventures/{vid}", headers=investor).status_code == 403
    assert client.patch(f"/api/ventures/{vid}", json={"location": "Erode"}, headers=founder).json()["location"] == "Erode"
    assert not listed(investor)
    done = client.patch(f"/api/ventures/{vid}", json={"verification_status": "PARTIALLY_VERIFIED"}, headers=reviewer)
    assert done.status_code == 200, done.text
    assert listed(investor)


@pytest.mark.parametrize("change", [{"capital_target": 500000}, {"ticket_min": 900000, "ticket_max": 100000}])
def test_impossible_amounts_are_refused(isolated_env, change):  # noqa: F811
    client, _ = isolated_env
    founder = _join(client, "meena.a@example.com", "FOUNDER")
    assert client.post("/api/ventures", json={**VENTURE, **change}, headers=founder).status_code == 422

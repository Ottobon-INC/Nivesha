"""The review team can see who signed up, and a new founder can send a venture that stays hidden until it is checked."""
import pytest

from tests.admin_save import save_as_admin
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
    done = save_as_admin(client, f"/api/ventures/{vid}", json={"verification_status": "PARTIALLY_VERIFIED"}, headers=reviewer)
    assert done.status_code == 200, done.text
    assert listed(investor)


@pytest.mark.parametrize("change", [{"capital_target": 500000}, {"ticket_min": 900000, "ticket_max": 100000}])
def test_impossible_amounts_are_refused(isolated_env, change):  # noqa: F811
    client, _ = isolated_env
    founder = _join(client, "meena.a@example.com", "FOUNDER")
    assert client.post("/api/ventures", json={**VENTURE, **change}, headers=founder).status_code == 422


# ─── Founder and admin editing the same venture ──────────────────────────────


def _under_review(client, email):
    founder = _join(client, email, "FOUNDER")
    return founder, _headers("usr-rev-1", UserRole.REVIEWER), client.post("/api/ventures", json=VENTURE, headers=founder).json()["id"]


def test_a_founder_save_keeps_the_story_our_team_wrote(isolated_env):  # noqa: F811
    client, _ = isolated_env
    founder, reviewer, vid = _under_review(client, "meena.s@example.com")
    # The founder has the form open; meanwhile the admin writes the story
    story = {**VENTURE["venture_story"], "current_position": "Twenty looms running.", "opportunity": "Two new districts."}
    assert save_as_admin(client, f"/api/ventures/{vid}", json={"venture_story": story}, headers=reviewer).status_code == 200
    saved = client.patch(
        f"/api/ventures/{vid}",
        json={"venture_story": {"use_of_capital": "Twelve looms"}, "based_on": {"venture_story": {"use_of_capital": "Ten looms and yarn stock"}}},
        headers=founder,
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["venture_story"] == {**story, "use_of_capital": "Twelve looms"}


@pytest.mark.parametrize(
    "admin, founder_change, seen",
    [
        ({"venture_story": {"use_of_capital": "Ten looms, checked"}}, {"venture_story": {"use_of_capital": "Mine"}}, {"venture_story": {"use_of_capital": "Ten looms and yarn stock"}}),
        ({"tag_line": "Handloom unit in Salem"}, {"tag_line": "Mine"}, {"tag_line": VENTURE["tag_line"]}),
    ],
)
def test_a_founder_cannot_overwrite_what_our_team_just_changed(isolated_env, admin, founder_change, seen):  # noqa: F811
    client, _ = isolated_env
    founder, reviewer, vid = _under_review(client, "meena.o@example.com")
    save_as_admin(client, f"/api/ventures/{vid}", json=admin, headers=reviewer)
    def saved():
        body = client.get(f"/api/ventures/{vid}", headers=reviewer).json()
        return {key: body[key] for key in ("venture_story", "tag_line", "location")}

    before = saved()
    refused = client.patch(f"/api/ventures/{vid}", json={**founder_change, "location": "Erode", "based_on": seen}, headers=founder)
    assert refused.status_code == 409 and "nothing was saved" in refused.json()["detail"]
    assert saved() == before


def test_a_normal_founder_edit_still_saves(isolated_env):  # noqa: F811
    client, _ = isolated_env
    founder, reviewer, vid = _under_review(client, "meena.n@example.com")
    save_as_admin(client, f"/api/ventures/{vid}", json={"tag_line": "Handloom unit in Salem"}, headers=reviewer)
    res = client.patch(f"/api/ventures/{vid}", json={"capital_target": 3000000, "ticket_min": 300000, "based_on": {"capital_target": 2500000, "ticket_min": None}}, headers=founder)
    assert res.status_code == 200, res.text
    assert (res.json()["capital_target"], res.json()["tag_line"]) == (3000000, "Handloom unit in Salem")
    assert "based_on" not in res.json()

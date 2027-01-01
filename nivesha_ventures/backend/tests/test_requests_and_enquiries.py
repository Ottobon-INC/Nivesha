"""Change requests and enquiries: who may do what, no duplicates, full history, and nothing published by itself."""
import pytest

from app.api import enquiries as enquiries_api
from app.models.models import UserRole
from tests.admin_save import save_as_admin
from tests.test_accounts import VENTURE, _join
from tests.test_investor_remediation import _headers, isolated_env  # noqa: F401

REVIEWER = _headers("usr-rev-1", UserRole.REVIEWER)
INVESTOR = _headers("usr-inv-a", UserRole.INVESTOR)
ASK = {
    "question_id": "q2-current-position",
    "question_title": "Where does the business stand today?",
    "field_path": "venture_story.current_position",
    "current_approved_value": "something the browser made up",
    "proposed_value": "Thirty looms running.",
    "reason": "Ten new looms arrived.",
}


@pytest.fixture()
def published(isolated_env):  # noqa: F811
    """A published venture of a new founder."""
    client, _ = isolated_env
    founder = _join(client, "meena.r@example.com", "FOUNDER")
    vid = client.post("/api/ventures", json=VENTURE, headers=founder).json()["id"]
    story = {**VENTURE["venture_story"], "current_position": "Twenty looms running."}
    done = save_as_admin(client, f"/api/ventures/{vid}", json={"venture_story": story, "verification_status": "VERIFIED"}, headers=REVIEWER)
    assert done.status_code == 200, done.text
    return client, founder, vid


def _venture(client, vid):
    return client.get(f"/api/ventures/{vid}", headers=REVIEWER).json()


def _version(client, vid):
    return _venture(client, vid)["version"]


def _ask(client, founder, vid, **change):
    body = {**ASK, "expected_venture_version": _version(client, vid), **change}
    return client.post(f"/api/ventures/{vid}/correction-requests", json=body, headers=founder)


def _decide(client, request_id, action, version, headers=REVIEWER, **more):
    body = {"action": action, "expected_venture_version": version, "admin_note": "", **more}
    return client.post(f"/api/admin/correction-requests/{request_id}/decision", json=body, headers=headers)


def test_a_request_keeps_what_the_venture_really_said(published):
    client, founder, vid = published
    res = _ask(client, founder, vid)
    assert res.status_code == 201, res.text
    assert res.json()["currentApprovedValue"] == "Twenty looms running."
    assert res.json()["status"] == "PENDING"
    assert res.json()["createdAt"].endswith(("Z", "+00:00"))
    assert _venture(client, vid)["venture_story"]["current_position"] == "Twenty looms running."


def test_only_the_founder_and_the_review_team_can_see_it(published):
    client, founder, vid = published
    rid = _ask(client, founder, vid).json()["id"]
    other = _join(client, "other.f@example.com", "FOUNDER")
    path = f"/api/ventures/{vid}/correction-requests"
    assert client.get(path).status_code == 401
    for headers in (INVESTOR, other):
        assert client.get(path, headers=headers).status_code == 403
        assert client.post(path, json={**ASK, "expected_venture_version": 1}, headers=headers).status_code == 403
        assert client.get("/api/admin/correction-requests", headers=headers).status_code == 403
        assert _decide(client, rid, "REJECT", 1, headers=headers, admin_note="no").status_code == 403
        assert client.post(f"/api/correction-requests/{rid}/resubmit", json={"proposed_value": "x", "reason": "x", "founder_reply": "x"}, headers=headers).status_code == 403
    # The founder reads their own, but cannot decide
    assert [r["id"] for r in client.get(path, headers=founder).json()] == [rid]
    assert _decide(client, rid, "APPROVE_AND_APPLY", 1, headers=founder).status_code == 403


def test_no_second_request_while_one_is_open(published):
    client, founder, vid = published
    first = _ask(client, founder, vid).json()["id"]
    assert _ask(client, founder, vid).status_code == 409
    assert _ask(client, founder, vid, question_id="q3-opportunity").status_code == 201
    assert _decide(client, first, "REJECT", _version(client, vid), admin_note="Please send a photo first.").status_code == 200
    assert _ask(client, founder, vid).status_code == 201


def test_question_answer_and_decision_are_all_kept(published):
    client, founder, vid = published
    rid = _ask(client, founder, vid).json()["id"]
    version = _version(client, vid)
    assert _decide(client, rid, "REQUEST_CLARIFICATION", version).status_code == 422  # a note is needed
    assert _decide(client, rid, "REQUEST_CLARIFICATION", version, admin_note="Since when?").json()["status"] == "CLARIFICATION_REQUIRED"
    answer = {"proposed_value": "Thirty looms since May.", "reason": "New looms", "founder_reply": "Since May."}
    assert client.post(f"/api/correction-requests/{rid}/resubmit", json=answer, headers=founder).json()["status"] == "PENDING"
    assert client.post(f"/api/correction-requests/{rid}/resubmit", json=answer, headers=founder).status_code == 409
    assert _decide(client, rid, "REJECT", version, admin_note="We could not confirm it.").json()["status"] == "REJECTED"
    assert _decide(client, rid, "REJECT", version, admin_note="Again").status_code == 409

    row = client.get("/api/admin/correction-requests", headers=REVIEWER).json()[0]
    assert [h["action"] for h in row["history"]] == ["SENT", "REQUEST_CLARIFICATION", "ANSWERED", "REJECT"]
    assert [h["note"] for h in row["history"]] == ["Ten new looms arrived.", "Since when?", "Since May.", "We could not confirm it."]
    assert row["history"][-1]["by"] == "usr-rev-1"
    seen = client.get(f"/api/ventures/{vid}/correction-requests", headers=founder).json()[0]["history"]
    assert len(seen) == 4 and all("by" not in h for h in seen)


def test_the_admin_edits_first_and_the_venture_is_reviewed_again(published):
    client, founder, vid = published
    rid = _ask(client, founder, vid).json()["id"]

    def listed():
        return vid in {v["id"] for v in client.get("/api/ventures", headers=INVESTOR).json()}

    assert listed()
    # Accepting does not write the founder's words into the venture
    refused = _decide(client, rid, "APPROVE_AND_APPLY", _version(client, vid))
    assert refused.status_code == 409 and "Edit the venture first" in refused.json()["detail"]
    assert _venture(client, vid)["venture_story"]["current_position"] == "Twenty looms running."

    old_version = _version(client, vid)
    story = {**_venture(client, vid)["venture_story"], "current_position": "Thirty looms running."}
    assert save_as_admin(client, f"/api/ventures/{vid}", json={"venture_story": story}, headers=REVIEWER).status_code == 200
    assert _decide(client, rid, "APPROVE_AND_APPLY", old_version - 1).status_code == 409  # an old screen
    done = _decide(client, rid, "APPROVE_AND_APPLY", _version(client, vid), corrected_fields=["venture_story.current_position"])
    assert done.status_code == 200, done.text
    assert done.json()["appliedFinalValue"] == "Thirty looms running."
    assert done.json()["appliedInVersion"] == _version(client, vid)
    # Back to review: hidden from investors until a person publishes it again
    assert _venture(client, vid)["verification_status"] == "UNDER_REVIEW" and not listed()


def test_an_unrelated_edit_cannot_close_a_request(published):
    client, founder, vid = published
    rid = _ask(client, founder, vid).json()["id"]
    save_as_admin(client, f"/api/ventures/{vid}", json={"tag_line": "Thirty looms in Salem"}, headers=REVIEWER)

    def close(*fields, **more):
        return _decide(client, rid, "APPROVE_AND_APPLY", _version(client, vid), corrected_fields=list(fields), **more)

    def admin_row():
        return next(r for r in client.get("/api/admin/correction-requests", headers=REVIEWER).json() if r["id"] == rid)

    assert close().status_code == 422  # nothing confirmed
    assert close("venture_story.current_position").status_code == 409  # never changed
    assert close("tag_line").status_code == 422  # another field needs an explanation
    assert admin_row()["status"] == "PENDING" and [c["asked"] for c in admin_row()["changedFields"]] == [False]

    # A change that was undone again does not count either
    old = _venture(client, vid)["venture_story"]
    for text_now in ("Thirty looms running.", old["current_position"]):
        story = {**old, "current_position": text_now}
        assert save_as_admin(client, f"/api/ventures/{vid}", json={"venture_story": story}, headers=REVIEWER).status_code == 200
    assert close("venture_story.current_position").status_code == 409

    story = {**old, "current_position": "Thirty looms, two of them on trial."}
    save_as_admin(client, f"/api/ventures/{vid}", json={"venture_story": story}, headers=REVIEWER)
    done = close("venture_story.current_position")
    assert done.status_code == 200, done.text
    assert done.json()["appliedFinalValue"] == "Thirty looms, two of them on trial."  # read by the server, not typed

    # The record says who changed what, from what to what, and what was confirmed
    steps = admin_row()["history"]
    assert [h["action"] for h in steps] == ["SENT", "EDITED", "EDITED", "EDITED", "EDITED", "APPROVE_AND_APPLY"]
    assert steps[1]["by"] == "usr-rev-1"
    assert steps[1]["changes"] == [{"field": "tag_line"}]  # another field: no text is kept once the request is closed
    assert steps[-2]["changes"][0]["to"] == "Thirty looms, two of them on trial."
    assert steps[-1]["corrected"] == [
        {
            "field": "venture_story.current_position",
            "before": "Twenty looms running.",
            "now": "Thirty looms, two of them on trial.",
            "asked": True,
        }
    ]
    mine = client.get(f"/api/ventures/{vid}/correction-requests", headers=founder).json()[0]
    assert "EDITED" not in [h["action"] for h in mine["history"]] and mine["changedFields"] == []


def test_a_correction_in_another_field_needs_a_note(published):
    client, founder, vid = published
    rid = _ask(client, founder, vid, field_path="operating_track_record.active_customers").json()["id"]
    save_as_admin(client, f"/api/ventures/{vid}", json={"tag_line": "Thirty looms in Salem"}, headers=REVIEWER)
    done = _decide(
        client, rid, "APPROVE_AND_APPLY", _version(client, vid), corrected_fields=["tag_line"], admin_note="The number stands in the summary."
    )
    assert done.status_code == 200 and done.json()["history"][-1]["note"] == "The number stands in the summary."


def test_a_venture_that_is_not_published_needs_no_request(isolated_env):  # noqa: F811
    client, _ = isolated_env
    founder = _join(client, "meena.d@example.com", "FOUNDER")
    vid = client.post("/api/ventures", json=VENTURE, headers=founder).json()["id"]
    assert _ask(client, founder, vid).status_code == 409


# ─── Enquiries ───────────────────────────────────────────────────────────────

FOUNDER_FORM = {
    "role": "FOUNDER",
    "name": "Meena Joseph",
    "contact": "Meena@Example.com",
    "contactType": "email",
    "founder": {"description": "We weave cotton sarees in Salem.", "capitalRange": "₹10–50 lakh", "timeline": "3 months"},
    "source": "landing",
    "clientSubmittedAt": "2026-12-30T10:00:00Z",
    "consentText": "I agree that the team may contact me about this request.",
}
INVESTOR_FORM = {
    **{k: v for k, v in FOUNDER_FORM.items() if k != "founder"},
    "role": "INVESTOR",
    "contact": "+91 98765 43210",
    "contactType": "phone",
    "investor": {"industries": ["Film production"]},
}


@pytest.fixture()
def open_form(isolated_env, monkeypatch):  # noqa: F811
    monkeypatch.setenv("ENQUIRIES_OPEN", "true")
    enquiries_api._recent.clear()
    return isolated_env[0]


def _all(client):
    return client.get("/api/admin/enquiries", headers=REVIEWER).json()


def test_the_public_form_is_closed_until_it_is_switched_on(isolated_env, monkeypatch):  # noqa: F811
    client, _ = isolated_env
    monkeypatch.delenv("ENQUIRIES_OPEN", raising=False)
    assert client.post("/api/enquiries", json=FOUNDER_FORM).status_code == 503
    assert _all(client) == []


def test_a_visitor_can_send_but_not_read(open_form):
    client = open_form
    res = client.post("/api/enquiries", json=FOUNDER_FORM)
    assert res.status_code == 201 and set(res.json()) == {"id"}
    assert client.post("/api/enquiries", json=INVESTOR_FORM).status_code == 201
    assert client.get("/api/admin/enquiries").status_code == 401
    for headers in (INVESTOR, _headers("usr-fnd-1", UserRole.FOUNDER)):
        assert client.get("/api/admin/enquiries", headers=headers).status_code == 403
        assert client.post("/api/admin/enquiries", json={"role": "FOUNDER", "name": "x", "email": "x@example.com"}, headers=headers).status_code == 403
        assert client.patch(f"/api/admin/enquiries/{res.json()['id']}", json={"status": "CLOSED"}, headers=headers).status_code == 403
    rows = {r["role"]: r for r in _all(client)}
    assert rows["FOUNDER"]["email"] == "meena@example.com" and rows["FOUNDER"]["details"]["timeline"] == "3 months"
    assert rows["FOUNDER"]["consentText"] == FOUNDER_FORM["consentText"] and rows["FOUNDER"]["consentAt"]
    assert rows["INVESTOR"]["phone"] == "+919876543210"


@pytest.mark.parametrize(
    "change",
    [
        {"consentText": ""},
        {"contact": "not an address"},
        {"contactType": "phone"},
        {"name": "  "},
        {"founder": None},
        {"investor": {"industries": ["Film production"]}},
        {"website": "http://spam.example"},
        {"founder": {**FOUNDER_FORM["founder"], "description": "x" * 501}},
        {"status": "CONVERTED"},
        {"source": "ADMIN"},
    ],
)
def test_wrong_or_unwanted_answers_are_refused(open_form, change):
    body = {**FOUNDER_FORM, **change}
    assert open_form.post("/api/enquiries", json=body).status_code == 422
    assert _all(open_form) == []


def test_the_same_person_twice_is_one_row_with_both_answers(open_form):
    client = open_form
    first = client.post("/api/enquiries", json=FOUNDER_FORM).json()["id"]
    assert client.post("/api/enquiries", json=FOUNDER_FORM).json()["id"] == first
    more = {**FOUNDER_FORM, "founder": {**FOUNDER_FORM["founder"], "timeline": "6 months"}}
    assert client.post("/api/enquiries", json=more).json()["id"] == first
    (row,) = _all(client)
    assert [h["action"] for h in row["history"]] == ["SENT", "SENT_AGAIN"]
    assert row["history"][1]["details"]["timeline"] == "6 months"


def test_one_visitor_cannot_flood_the_list(open_form):
    codes = [open_form.post("/api/enquiries", json={**FOUNDER_FORM, "contact": f"m{i}@example.com"}).status_code for i in range(7)]
    assert codes == [201] * 5 + [429] * 2


def test_the_team_shares_one_list_and_every_change_is_kept(isolated_env):  # noqa: F811
    client, _ = isolated_env
    added = client.post("/api/admin/enquiries", json={"role": "INVESTOR", "name": "Arun", "phone": "98765 43210", "details": {"background": "Retired banker"}}, headers=REVIEWER)
    assert added.status_code == 201, added.text
    assert added.json()["source"] == "ADMIN" and added.json()["consentAt"] is None
    assert client.post("/api/admin/enquiries", json={"role": "INVESTOR", "name": "Arun"}, headers=REVIEWER).status_code == 422
    path = f"/api/admin/enquiries/{added.json()['id']}"
    assert client.patch(path, json={"status": "WON"}, headers=REVIEWER).status_code == 422
    assert client.patch(path, json={"investorId": "usr-fnd-1"}, headers=REVIEWER).status_code == 422
    res = client.patch(path, json={"status": "CONTACTED", "internalNotes": "Call again on Monday", "investorId": "usr-inv-a"}, headers=REVIEWER)
    assert res.status_code == 200, res.text
    assert res.json()["handledBy"] == "usr-rev-1"
    last = res.json()["history"][-1]
    assert last["before"]["status"] == "NEW" and last["after"]["status"] == "CONTACTED"


def test_no_investor_sees_a_half_made_correction(published):
    client, founder, vid = published
    story = {**_venture(client, vid)["venture_story"], "current_position": "Thirty looms running."}
    seen = lambda: client.get(f"/api/ventures/{vid}", headers=INVESTOR).status_code == 200  # noqa: E731

    # Without a request an admin may fix a typing mistake and the venture stays published
    assert save_as_admin(client, f"/api/ventures/{vid}", json={"tag_line": "Handloom sarees"}, headers=REVIEWER).json()["verification_status"] == "VERIFIED"
    assert _ask(client, founder, vid).status_code == 201
    assert seen()  # asking changes nothing by itself
    edited = save_as_admin(client, f"/api/ventures/{vid}", json={"venture_story": story}, headers=REVIEWER).json()
    assert edited["verification_status"] == "UNDER_REVIEW" and not seen()
    published_again = save_as_admin(client, f"/api/ventures/{vid}", json={"verification_status": "VERIFIED"}, headers=REVIEWER)
    assert published_again.json()["verification_status"] == "VERIFIED" and seen()


def test_two_admins_do_not_overwrite_each_other(published):
    client, _, vid = published
    first = second = _venture(client, vid)

    def save(seen, **change):
        body = {**change, "based_on": {key: seen[key] for key in change}}
        return client.patch(f"/api/ventures/{vid}", json=body, headers=REVIEWER)

    assert save(first, venture_story={**first["venture_story"], "roadmap": "A second shed."}).status_code == 200
    refused = save(second, venture_story={**second["venture_story"], "current_position": "Old screen."})
    assert refused.status_code == 409 and "Someone else changed" in refused.json()["detail"]
    assert save(second, tag_line="Handloom sarees").status_code == 200  # a different field is no conflict

    # A save that does not say what the admin was looking at is refused, however little is missing
    url, before = f"/api/ventures/{vid}", _venture(client, vid)
    blind = [
        {"tag_line": "Blind"},
        {"tag_line": "Blind", "based_on": {}},
        {"tag_line": "Blind", "based_on": {"version": before["version"]}},
        {"verification_status": "PARTIALLY_VERIFIED", "based_on": {k: v for k, v in before.items() if k != "version"}},
        {"verification_status": "PARTIALLY_VERIFIED", "based_on": {k: v for k, v in before.items() if k != "venture_story"}},
    ]
    assert [client.patch(url, json=body, headers=REVIEWER).status_code for body in blind] == [428] * 5
    assert client.patch(url, json={"tag_line": "x", "based_on": {"tag_line": None}}, headers=REVIEWER).status_code == 409
    after = _venture(client, vid)
    assert all(after[key] == before[key] for key in ("version", "tag_line", "venture_story", "verification_status"))

    # Publishing checks everything the admin read, not only the status
    body = {"verification_status": "PARTIALLY_VERIFIED", "based_on": {**second}}
    assert client.patch(f"/api/ventures/{vid}", json=body, headers=REVIEWER).status_code == 409
    body["based_on"] = {**before, "version": before["version"] - 1}
    assert client.patch(f"/api/ventures/{vid}", json=body, headers=REVIEWER).status_code == 409
    assert _venture(client, vid)["verification_status"] == "VERIFIED"
    listed = next(v for v in client.get("/api/ventures", headers=REVIEWER).json() if v["id"] == vid)
    assert listed["version"] == _version(client, vid)  # the admin list starts from this number


def test_an_investor_cannot_save_impossible_amounts(isolated_env):  # noqa: F811
    client, _ = isolated_env
    save = lambda **change: client.patch("/api/mandates/me", json={"firm_name": "Anand Family Office", **change}, headers=INVESTOR)  # noqa: E731
    assert save(ticket_min=5_000_000, ticket_max=1_000_000).status_code == 422
    assert save(ticket_min=-5).status_code == 422
    assert save(ticket_min=1_000_000, ticket_max=5_000_000).status_code == 200
    assert save(ticket_max=500_000).status_code == 422  # smaller than the smallest amount saved before
    assert save(ticket_min=None, ticket_max=500_000).status_code == 200

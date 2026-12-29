"""Centralized confidentiality enforcement & redaction helpers (DEP-07 / Track 2).

Ensures PII and POST_CONSENT / RESTRICTED_REVIEWER disclosures remain strictly gated
until valid mutual consent + reviewer_approved == True (or owning founder / reviewer).
"""

from __future__ import annotations

import re
from copy import deepcopy
from typing import Any, Dict, List, Optional

from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from app.models.models import Connection, ConnectionStatus, User, UserRole, Venture, VerificationStatus
from app.services.financial_metrics_service import CONFIDENTIALITY_RANK

_POST_CONSENT_PNL_KEYS = {
    "direct_costs_inr",
    "fixed_opex_inr",
    "variable_opex_inr",
    "interest_expense_inr",
    "net_profit_inr",
    "operating_cash_flow_inr",
    "depreciation_amortization_inr",
    "tax_expense_inr",
    "capex_inr",
}

_POST_CONSENT_POSITION_KEYS = {
    "cash_and_equivalents_inr",
    "current_assets_inr",
    "current_liabilities_inr",
    "total_assets_inr",
    "total_liabilities_inr",
    "shareholders_equity_inr",
    "total_debt_inr",
    "accounts_receivable_inr",
    "accounts_payable_inr",
    "working_capital_requirement_inr",
}


def has_valid_post_consent_access(v: Venture, current_user: Optional[User], db: Session) -> bool:
    """Return True if caller is Reviewer, owning Founder, or Investor with 3-party approved connection."""
    if not current_user:
        return False
    if current_user.role == UserRole.REVIEWER or v.founder_id == current_user.id:
        return True
    if current_user.role == UserRole.INVESTOR:
        conn = (
            db.query(Connection)
            .filter(
                Connection.venture_id == v.id,
                Connection.investor_id == current_user.id,
                Connection.status == ConnectionStatus.CONNECTED,
                Connection.investor_consent == True,
                Connection.founder_consent == True,
                Connection.reviewer_approved == True,
            )
            .first()
        )
        return conn is not None
    return False


# Only ventures a reviewer has finished checking are published to investors and to other founders.
PUBLISHED_STATUSES = (VerificationStatus.VERIFIED, VerificationStatus.PARTIALLY_VERIFIED)


def is_venture_visible_to(v: Venture, current_user: Optional[User], db: Session) -> bool:
    """Published ventures are visible to signed-in users; DRAFT and UNDER_REVIEW only to owner/reviewer.

    An investor who already holds a fully approved connection keeps access while a venture is UNDER_REVIEW.
    """
    if not current_user:
        return False
    if current_user.role == UserRole.REVIEWER or v.founder_id == current_user.id:
        return True
    if v.verification_status in PUBLISHED_STATUSES:
        return True
    if v.verification_status == VerificationStatus.UNDER_REVIEW:
        return has_valid_post_consent_access(v, current_user, db)
    return False


def visible_ventures_filter(current_user: User, db: Session):
    """SQL condition with the same rule as is_venture_visible_to, for list queries (None = no restriction)."""
    if current_user.role == UserRole.REVIEWER:
        return None
    published = Venture.verification_status.in_(PUBLISHED_STATUSES)
    if current_user.role == UserRole.INVESTOR:
        connected_ids = db.query(Connection.venture_id).filter(
            Connection.investor_id == current_user.id,
            Connection.status == ConnectionStatus.CONNECTED,
            Connection.investor_consent == True,
            Connection.founder_consent == True,
            Connection.reviewer_approved == True,
        )
        return or_(
            published,
            and_(
                Venture.verification_status == VerificationStatus.UNDER_REVIEW,
                Venture.id.in_(connected_ids),
            ),
        )
    return or_(published, Venture.founder_id == current_user.id)


# ── Founder identity ────────────────────────────────────────────────────────────

WITHHELD_FOUNDER_NAME = "Founder"
_FOUNDER_IN_TEXT = "the founder"
_TEAM_MEMBER_IN_TEXT = "a team member"
_CONTACT_IN_TEXT = "[contact details withheld]"
_SHARED_LATER = "Shared once your connection is approved."
_HONORIFICS = r"(?:dr|mr|mrs|ms|smt|sri|shri|prof|chef|er|adv|ca)\.?"

_EMAIL_RE = re.compile(r"[\w.+%'-]+@[\w-]+(?:\.[\w-]+)+")
_PROFILE_LINK_RE = re.compile(
    r"(?:https?://)?(?:[\w-]+\.)*(?:linkedin\.com|instagram\.com|facebook\.com|twitter\.com|x\.com|wa\.me|t\.me)/[^\s,;)\"']+",
    re.IGNORECASE,
)
# Indian mobiles (98480 11111, 09848011111, +91-98480-11111) and any number written with a country code
_PHONE_RE = re.compile(
    r"(?<![\w.,/₹+-])(?:\+\d{1,3}[\s-]?(?:\(?\d{2,5}\)?[\s-]?){2,4}\d{2,5}|(?:91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5})(?![\w/]|[.,]\d)"
)

# Anyone written with a title ("Dr. K.S. Rao") even if not listed as a team member; place and company names stay
_TITLED_PERSON_RE = re.compile(
    r"(?<!\w)(?:Dr|Mr|Mrs|Ms|Smt|Prof)\.?\s+(?!(?:B\.?\s*R\.?\s*)?Ambedkar|Reddy['’]s)"
    r"(?:[A-Z]\.\s*){0,3}[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?(?!\w)"
)

# "email", "alternate_email", "contactDetails", "personal_phone_2", "linkedin_url" ... but not "mobile_app_users"
_CONTACT_WORDS = {
    "email", "emails", "phone", "phones", "telephone", "mobile", "mobiles", "whatsapp", "linkedin", "contact", "contacts",
}
_CONTACT_KEY_ENDINGS = {
    "number", "numbers", "no", "id", "address", "url", "link", "profile", "handle",
    "details", "detail", "info", "information", "person", "name", "pii", "primary", "secondary",
}
_PERSON_KEY_WORDS = {"founder", "cofounder", "founders", "promoter", "director", "owner", "partner", "spouse", "person"}
_PRIVATE_ADDRESS_KEYS = {"home_address", "residential_address", "personal_address"}
_BACKUP_PERSON_KEYS = {"interim_operator", "backup_operator"}
_NOT_A_NAME = {"tbd", "tba", "none", "nil", "pending", "team", "staff", "self", "founder", "not provided", "to be hired"}


def can_see_founder_identity(max_allowed_rank: int) -> bool:
    return max_allowed_rank >= CONFIDENTIALITY_RANK["POST_CONSENT"]


def _key_words(key: Any) -> List[str]:
    spaced = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", str(key))
    return [w for w in re.split(r"[^a-z0-9]+", spaced.lower()) if w]


def _is_contact_key(key: Any) -> bool:
    words = _key_words(key)
    if "_".join(words) in _PRIVATE_ADDRESS_KEYS:
        return True
    while words and (words[-1] in _CONTACT_KEY_ENDINGS or words[-1].isdigit()):
        words.pop()
    return bool(words) and words[-1] in _CONTACT_WORDS


def _is_person_name_key(key: Any) -> bool:
    words = _key_words(key)
    if words == ["full", "name"] or words == ["founder", "title"]:
        return True
    return len(words) > 1 and words[-1] == "name" and bool(_PERSON_KEY_WORDS & set(words[:-1]))


def _bare_name(name: Any) -> str:
    return re.sub(rf"^\s*{_HONORIFICS}\s+", "", str(name or "").strip(), flags=re.IGNORECASE)


def _name_patterns(name: Any) -> List["re.Pattern[str]"]:
    words = _bare_name(name).split()
    if not words or " ".join(words).lower() in _NOT_A_NAME:
        return []
    if len(words) == 1:
        if len(words[0]) < 3:
            return []
        return [re.compile(rf"(?<!\w)(?:(?i:{_HONORIFICS})\s+)?{re.escape(words[0])}(?!\w)")]
    # Full name, also when written with an extra middle initial
    full = r"\s+(?:\w\.?\s+)?".join(re.escape(w) for w in words)
    patterns = [re.compile(rf"(?<!\w)(?:{_HONORIFICS}\s+)?{full}(?!\w)", re.IGNORECASE)]
    # "H. Varma"
    if len(words[-1]) > 2:
        patterns.append(
            re.compile(rf"(?<!\w)(?:(?i:{_HONORIFICS})\s+)?{re.escape(words[0][0])}\.?\s*{re.escape(words[-1])}(?!\w)")
        )
    # "Dr. Varma" / "Mr Rao": a title followed by one part of the name
    parts = "|".join(re.escape(w) for w in words if len(w) > 2)
    if parts:
        patterns.append(re.compile(rf"(?<!\w){_HONORIFICS}\s+(?:{parts})(?!\w)", re.IGNORECASE))
    return patterns


def _single_name_pattern(names: List[Any]) -> Optional["re.Pattern[str]"]:
    """Any one part of the given names; used only where text is about the team ("Lakshmi runs billing")."""
    parts = {w for n in names if _bare_name(n).lower() not in _NOT_A_NAME for w in _bare_name(n).split() if len(w) > 2}
    if not parts:
        return None
    options = "|".join(re.escape(w) for w in sorted(parts, key=len, reverse=True))
    return re.compile(rf"(?<!\w)(?:(?i:{_HONORIFICS})\s+)?(?:{options})(?!\w)")


def _team_members(continuity: Any) -> List[Any]:
    fg = continuity.get("founder_governance") if isinstance(continuity, dict) else None
    team = fg.get("management_team") if isinstance(fg, dict) else None
    members = team.get("members") if isinstance(team, dict) else None
    return members if isinstance(members, list) else []


def _other_people(v: Venture) -> List[str]:
    """Names of team members and other people recorded in the venture, longest first."""
    names = [m.get("name") if isinstance(m, dict) else m for m in _team_members(v.continuity_plan)]

    def walk(node: Any) -> None:
        if isinstance(node, list):
            for item in node:
                walk(item)
        elif isinstance(node, dict):
            has_contact = any(_is_contact_key(k) for k in node)
            for key, value in node.items():
                words = _key_words(key)
                if isinstance(value, str) and words and words[-1] == "name" and (has_contact or _is_person_name_key(key)):
                    names.append(value)
                walk(value)

    for blob in (
        v.continuity_plan, v.custom_answers, v.venture_story, v.arrangement_details,
        v.operating_track_record, v.growth_plan, v.due_diligence_findings, v.diligence_brief,
    ):
        walk(blob)
    founder = _bare_name(v.founder.full_name).lower() if v.founder else ""
    unique = {n.strip() for n in names if isinstance(n, str) and n.strip() and _bare_name(n).lower() != founder}
    return sorted(unique, key=len, reverse=True)


def scrub_founder_identity(obj: Any, v: Optional[Venture], max_allowed_rank: int) -> Any:
    """Remove people's names and contact details for callers without an approved connection.

    Works at every depth: drops contact fields, and cleans names, any email address, phone number and
    personal profile link out of free text.
    """
    if can_see_founder_identity(max_allowed_rank):
        return obj
    founder = v.founder if v else None
    founder_patterns = _name_patterns(founder.full_name) if founder else []
    people = _other_people(v) if v else []
    team_patterns = [p for name in people for p in _name_patterns(name)]
    team_part = _single_name_pattern(people)
    founder_part = _single_name_pattern([founder.full_name]) if founder else None

    def clean_text(value: str, about_team: bool) -> str:
        value = _EMAIL_RE.sub(_CONTACT_IN_TEXT, value)
        value = _PROFILE_LINK_RE.sub(_CONTACT_IN_TEXT, value)
        value = _PHONE_RE.sub(_CONTACT_IN_TEXT, value)
        for pattern in founder_patterns:
            value = pattern.sub(_FOUNDER_IN_TEXT, value)
        for pattern in team_patterns:
            value = pattern.sub(_TEAM_MEMBER_IN_TEXT, value)
        value = _TITLED_PERSON_RE.sub("(name withheld)", value)
        if about_team:
            if team_part:
                value = team_part.sub(_TEAM_MEMBER_IN_TEXT, value)
            if founder_part:
                value = founder_part.sub(_FOUNDER_IN_TEXT, value)
        return value

    def clean(value: Any, about_team: bool = False) -> Any:
        if isinstance(value, str):
            return clean_text(value, about_team)
        if isinstance(value, list):
            return [clean(item, about_team) for item in value]
        if isinstance(value, dict):
            is_person = any(_is_contact_key(k) for k in value)
            result = {}
            for key, item in value.items():
                if _is_contact_key(key) or _is_person_name_key(key) or (is_person and _key_words(key) == ["name"]):
                    continue
                if key in _BACKUP_PERSON_KEYS and isinstance(item, str) and item.strip():
                    result[key] = _SHARED_LATER
                    continue
                result[key] = clean(item, about_team or key == "management_team")
            return result
        return value

    return clean(obj)


def _withhold_team_names(continuity: Dict[str, Any]) -> Dict[str, Any]:
    """Keep roles and responsibilities, but not people's names, before the connection is approved."""
    if not _team_members(continuity):
        return continuity
    fg = continuity["founder_governance"]
    members = []
    for m in _team_members(continuity):
        if isinstance(m, dict) and m.get("name"):
            members.append({**m, "name": "Team member", "name_redacted": True})
        elif isinstance(m, str):
            members.append("Team member")
        else:
            members.append(m)
    return {**continuity, "founder_governance": {**fg, "management_team": {**fg["management_team"], "members": members}}}


def get_max_confidentiality_rank(v: Venture, current_user: Optional[User], db: Session) -> int:
    """Return the maximum CONFIDENTIALITY_RANK the caller is allowed to inspect."""
    if current_user and (current_user.role == UserRole.REVIEWER or v.founder_id == current_user.id):
        return CONFIDENTIALITY_RANK["RESTRICTED_REVIEWER"]
    if has_valid_post_consent_access(v, current_user, db):
        return CONFIDENTIALITY_RANK["POST_CONSENT"]
    return CONFIDENTIALITY_RANK["AUTHORIZED_INVESTOR"]


def redact_money_field(
    field_obj: Any,
    max_allowed_rank: int,
    default_conf: str = "AUTHORIZED_INVESTOR",
) -> Any:
    """Redact a MoneyINRField envelope (or scalar in a restricted slot) when above caller's rank."""
    if isinstance(field_obj, dict) and any(
        k in field_obj for k in ("status", "value", "confidentiality", "na_reason")
    ):
        conf = str(field_obj.get("confidentiality") or default_conf)
        if CONFIDENTIALITY_RANK.get(conf, 1) > max_allowed_rank:
            return {
                **field_obj,
                "status": "REDACTED_PRE_CONSENT",
                "value": None,
                "na_reason": None,
                "confidentiality": conf,
            }
        return dict(field_obj)

    if field_obj is not None and not isinstance(field_obj, (dict, list)):
        if CONFIDENTIALITY_RANK.get(default_conf, 1) > max_allowed_rank:
            return {
                "status": "REDACTED_PRE_CONSENT",
                "value": None,
                "confidentiality": default_conf,
            }
    return field_obj


def _redact_nested_money_fields(obj: Any, max_allowed_rank: int) -> Any:
    """Recursively redact any MoneyINRField envelopes carrying explicit confidentiality tags."""
    if isinstance(obj, list):
        return [_redact_nested_money_fields(item, max_allowed_rank) for item in obj]
    if isinstance(obj, dict):
        if "confidentiality" in obj and ("status" in obj or "value" in obj):
            return redact_money_field(obj, max_allowed_rank, "AUTHORIZED_INVESTOR")
        return {k: _redact_nested_money_fields(v, max_allowed_rank) for k, v in obj.items()}
    return obj


def redact_calculated_metrics(
    raw_metrics_envelope: Dict[str, Any],
    max_allowed_rank: int,
) -> Dict[str, Any]:
    """Redact POST_CONSENT / RESTRICTED_REVIEWER computed metrics unless caller rank allows them."""
    if max_allowed_rank >= CONFIDENTIALITY_RANK["RESTRICTED_REVIEWER"]:
        return raw_metrics_envelope
    filtered: Dict[str, Any] = {}
    for key, metric in (raw_metrics_envelope.get("metrics") or {}).items():
        conf = str(metric.get("confidentiality") or "AUTHORIZED_INVESTOR")
        if CONFIDENTIALITY_RANK.get(conf, 1) > max_allowed_rank:
            filtered[key] = {
                **metric,
                "status": "REDACTED_PRE_CONSENT",
                "value": None,
                "assumptions": [
                    "Detailed balance-sheet or profitability metric restricted until mutual consent and reviewer approval."
                    if conf == "POST_CONSENT"
                    else "Restricted to platform reviewer."
                ],
            }
        else:
            filtered[key] = metric
    return {**raw_metrics_envelope, "metrics": filtered}


def redact_operating_track_record(
    raw: Optional[Dict[str, Any]],
    max_allowed_rank: int,
) -> Dict[str, Any]:
    """Redact POST_CONSENT / RESTRICTED_REVIEWER P&L and balance-sheet disclosures."""
    data = deepcopy(raw or {})
    if max_allowed_rank >= CONFIDENTIALITY_RANK["RESTRICTED_REVIEWER"]:
        return data

    if isinstance(data.get("annual_financials"), list):
        safe_periods = []
        for period in data["annual_financials"]:
            if not isinstance(period, dict):
                safe_periods.append(period)
                continue
            p_copy = dict(period)
            for k in ("revenue_inr", "ebitda_inr"):
                if k in p_copy:
                    p_copy[k] = redact_money_field(p_copy[k], max_allowed_rank, "AUTHORIZED_INVESTOR")
            for k in _POST_CONSENT_PNL_KEYS:
                if k in p_copy:
                    p_copy[k] = redact_money_field(p_copy[k], max_allowed_rank, "POST_CONSENT")
            safe_periods.append(_redact_nested_money_fields(p_copy, max_allowed_rank))
        data["annual_financials"] = safe_periods

    if isinstance(data.get("current_position"), dict):
        pos = dict(data["current_position"])
        for k in _POST_CONSENT_POSITION_KEYS:
            if k in pos:
                pos[k] = redact_money_field(pos[k], max_allowed_rank, "POST_CONSENT")

        if isinstance(pos.get("contingent_liabilities"), dict) and max_allowed_rank < CONFIDENTIALITY_RANK["POST_CONSENT"]:
            cl = dict(pos["contingent_liabilities"])
            if "amount_inr" in cl:
                cl["amount_inr"] = redact_money_field(cl["amount_inr"], max_allowed_rank, "POST_CONSENT")
            if cl.get("description"):
                cl["description"] = "Disclosed post-consent."
                cl["redacted"] = True
            pos["contingent_liabilities"] = cl

        if isinstance(pos.get("scheduled_debt_repayments"), dict) and max_allowed_rank < CONFIDENTIALITY_RANK["POST_CONSENT"]:
            sched = dict(pos["scheduled_debt_repayments"])
            if str(sched.get("status") or "").upper() != "NOT_APPLICABLE":
                for num_key in ("principal_due_inr", "interest_due_inr", "cash_available_for_debt_service_inr"):
                    if num_key in sched:
                        sched[num_key] = None
                sched["redacted"] = True
            pos["scheduled_debt_repayments"] = sched

        data["current_position"] = _redact_nested_money_fields(pos, max_allowed_rank)

    return _redact_nested_money_fields(data, max_allowed_rank)


def redact_arrangement_details(
    raw: Optional[Dict[str, Any]],
    max_allowed_rank: int,
) -> Dict[str, Any]:
    data = deepcopy(raw or {})
    if max_allowed_rank >= CONFIDENTIALITY_RANK["RESTRICTED_REVIEWER"]:
        return data
    data = _redact_nested_money_fields(data, max_allowed_rank)
    rets = data.get("returns")
    if isinstance(rets, dict) and isinstance(rets.get("additional_capital_obligations"), dict):
        aco = rets["additional_capital_obligations"]
        amt = aco.get("amount_inr")
        if isinstance(amt, dict) and amt.get("status") == "REDACTED_PRE_CONSENT" and aco.get("note"):
            aco["note"] = "Disclosed post-consent."
    return data


def redact_growth_plan(
    raw: Optional[Dict[str, Any]],
    max_allowed_rank: int,
) -> Dict[str, Any]:
    data = deepcopy(raw or {})
    if max_allowed_rank >= CONFIDENTIALITY_RANK["RESTRICTED_REVIEWER"]:
        return data
    return _redact_nested_money_fields(data, max_allowed_rank)


def redact_continuity_plan(
    raw: Optional[Dict[str, Any]],
    max_allowed_rank: int,
) -> Dict[str, Any]:
    data = deepcopy(raw or {})
    if max_allowed_rank >= CONFIDENTIALITY_RANK["RESTRICTED_REVIEWER"]:
        return data
    return _redact_nested_money_fields(data, max_allowed_rank)


def redact_venture_story(
    raw: Optional[Dict[str, Any]],
    max_allowed_rank: int,
) -> Dict[str, Any]:
    """Redact POST_CONSENT legal_disputes.details and confidential nested fields."""
    data = deepcopy(raw or {})
    if max_allowed_rank >= CONFIDENTIALITY_RANK["RESTRICTED_REVIEWER"]:
        return data

    gre = data.get("governance_risk_exit")
    if isinstance(gre, dict) and isinstance(gre.get("legal_disputes"), dict):
        if max_allowed_rank < CONFIDENTIALITY_RANK["POST_CONSENT"]:
            legal = dict(gre["legal_disputes"])
            had_details = any(bool(legal.get(k)) for k in ("details", "particulars", "case_summary"))
            if had_details:
                for k in ("details", "particulars", "case_summary"):
                    if k in legal:
                        legal[k] = None
                legal["details_redacted"] = True
            gre["legal_disputes"] = legal

    return _redact_nested_money_fields(data, max_allowed_rank)


def redact_custom_answers(
    raw: Optional[Dict[str, Any]],
    max_allowed_rank: int,
) -> Dict[str, Any]:
    """Redact PII (CIN/LLPIN, GSTIN) and POST_CONSENT / RESTRICTED_REVIEWER evidence claims."""
    data = deepcopy(raw or {})
    if max_allowed_rank >= CONFIDENTIALITY_RANK["RESTRICTED_REVIEWER"]:
        return data

    # Founder/admin working material never goes to investors (contact details: see scrub_founder_identity)
    data = {k: val for k, val in data.items() if str(k).strip().lower() not in FOUNDER_ADMIN_ONLY_KEYS}

    if isinstance(data.get("entity_metadata"), dict) and max_allowed_rank < CONFIDENTIALITY_RANK["POST_CONSENT"]:
        meta = dict(data["entity_metadata"])
        if meta.get("cin_llpin"):
            meta["cin_llpin"] = None
            meta["cin_llpin_redacted"] = True
        if meta.get("gstin"):
            meta["gstin"] = None
            meta["gstin_redacted"] = True
        data["entity_metadata"] = meta

    ev = data.get("founder_evidence")
    if isinstance(ev, dict) and isinstance(ev.get("claims"), list):
        safe_claims = []
        for claim in ev["claims"]:
            if not isinstance(claim, dict):
                continue
            level = str(claim.get("confidentiality_level") or "AUTHORIZED_INVESTOR").upper()
            if CONFIDENTIALITY_RANK.get(level, 1) > max_allowed_rank:
                safe_claims.append({
                    "claim_id": claim.get("claim_id"),
                    "section": claim.get("section"),
                    "confidentiality_level": level,
                    "submission_status": "REDACTED_PRE_CONSENT",
                    "status": "REDACTED_PRE_CONSENT",
                    "label": (
                        "Confidential Evidence Claim (Disclosed Post-Consent)"
                        if level == "POST_CONSENT"
                        else "Restricted Reviewer Evidence Claim"
                    ),
                    "note": (
                        "Disclosed only after mutual consent and reviewer approval."
                        if level == "POST_CONSENT"
                        else "Restricted to platform reviewer."
                    ),
                    "source": None,
                    "evidence_ref": None,
                    "redacted": True,
                })
            else:
                safe_claims.append(claim)
        data["founder_evidence"] = {**ev, "claims": safe_claims}

    return data


FOUNDER_ADMIN_ONLY_KEYS = {
    "raw_transcripts",
    "template_answers",
    "template_answers_v2",
    "v2_template_qa",
    "correction_requests",
    "private_source_documents",
    "copilot_extraction_drafts",
}

RESTRICTED_REVIEWER_SUBKEYS = {
    "internal_notes",
    "reviewer_notes",
    "working_papers",
    "restricted_evidence",
    "private_notes",
    "internal_assessment",
}


def strip_restricted_reviewer_subfields(obj: Any, caller_role: Optional[UserRole]) -> Any:
    """Strip internal reviewer working notes/papers unless caller is a platform REVIEWER."""
    if caller_role == UserRole.REVIEWER:
        return deepcopy(obj or {})
    if isinstance(obj, list):
        return [strip_restricted_reviewer_subfields(item, caller_role) for item in obj]
    if isinstance(obj, dict):
        return {
            k: strip_restricted_reviewer_subfields(v, caller_role)
            for k, v in obj.items()
            if str(k).strip().lower() not in RESTRICTED_REVIEWER_SUBKEYS
        }
    return obj


def apply_level_visibility_envelopes(
    *,
    arrangement: Dict[str, Any],
    operating: Dict[str, Any],
    growth: Dict[str, Any],
    continuity: Dict[str, Any],
    story: Dict[str, Any],
    custom: Dict[str, Any],
    max_allowed_rank: int,
) -> Dict[str, Dict[str, Any]]:
    """Enforce Level A (pre-consent) vs Level B (post-consent) vs Level C boundaries cleanly."""
    safe_arr = redact_arrangement_details(arrangement, max_allowed_rank)
    safe_op = redact_operating_track_record(operating, max_allowed_rank)
    safe_growth = redact_growth_plan(growth, max_allowed_rank)
    safe_cont = redact_continuity_plan(continuity, max_allowed_rank)
    safe_story = redact_venture_story(story, max_allowed_rank)
    safe_custom = redact_custom_answers(custom, max_allowed_rank)

    if max_allowed_rank < CONFIDENTIALITY_RANK["POST_CONSENT"]:
        cap_val = safe_arr.get("capital_and_valuation")
        if isinstance(cap_val, dict):
            cap_copy = dict(cap_val)
            if cap_copy.get("cap_table"):
                cap_copy["cap_table"] = []
                cap_copy["cap_table_redacted"] = True
            if cap_copy.get("partial_funding_strategy"):
                cap_copy["partial_funding_strategy"] = "Disclosed post-consent."
                cap_copy["partial_funding_redacted"] = True
            if cap_copy.get("deployment_milestones"):
                cap_copy["deployment_milestones"] = []
                cap_copy["deployment_milestones_redacted"] = True
            safe_arr["capital_and_valuation"] = cap_copy

        rets = safe_arr.get("returns")
        if isinstance(rets, dict) and isinstance(rets.get("additional_capital_obligations"), dict):
            aco = dict(rets["additional_capital_obligations"])
            if aco.get("has_obligations"):
                if isinstance(aco.get("amount_inr"), dict):
                    aco["amount_inr"] = {
                        **aco["amount_inr"],
                        "status": "REDACTED_PRE_CONSENT",
                        "value": None,
                    }
                if aco.get("note"):
                    aco["note"] = "Disclosed post-consent."
                aco["redacted"] = True
            rets["additional_capital_obligations"] = aco
            safe_arr["returns"] = rets

        gd = safe_growth.get("growth_drivers")
        if isinstance(gd, dict) and gd.get("scenarios"):
            safe_growth["growth_drivers"] = {
                **gd,
                "scenarios": {
                    "redacted": True,
                    "note": "Base, optimistic, and downside scenarios are disclosed post-consent.",
                },
            }

        fg = safe_cont.get("founder_governance")
        if isinstance(fg, dict) and fg.get("founder_ownership_pct") is not None:
            safe_cont["founder_governance"] = {
                **fg,
                "founder_ownership_pct": None,
                "founder_ownership_redacted": True,
            }

        safe_cont = _withhold_team_names(safe_cont)

        gre = safe_story.get("governance_risk_exit")
        if isinstance(gre, dict) and gre.get("exit_conditions_and_dependencies"):
            safe_story["governance_risk_exit"] = {
                **gre,
                "exit_conditions_and_dependencies": "Disclosed post-consent.",
                "exit_conditions_redacted": True,
            }

    return {
        "arrangement_details": safe_arr,
        "operating_track_record": safe_op,
        "growth_plan": safe_growth,
        "continuity_plan": safe_cont,
        "venture_story": safe_story,
        "custom_answers": safe_custom,
    }

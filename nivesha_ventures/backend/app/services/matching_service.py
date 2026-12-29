"""Shared Deterministic Matching Engine for Nivesha Ventures.

Compares Venture records against Investor Mandates across 7 dimensions:
1. Funding Arrangement
2. Sector
3. Geography
4. Business Stage
5. Individual Contribution Ticket Range
6. Time Horizon
7. Involvement & Follow-up Expectations

Decision Order:
1. Known mandatory failure -> UNSUITABLE
2. No mandatory failure, but required information unresolved -> NEEDS_MORE_INFORMATION
3. Mandatory checks pass -> POTENTIALLY_SUITABLE
4. Preference variances & monitoring burdens surfaced as explicit TRADE_OFFS.
"""

import math
from typing import Dict, Any, List, Optional
from datetime import datetime, timezone
from app.models.models import (
    Venture,
    InvestorMandate,
    InvestorProfile,
    MatchCase,
    MatchOutcome,
    VerificationStatus,
    ReviewStage,
    AppointmentRequest,
    AppointmentStatus,
)

# Stored when an investor has saved preferences without answering an optional question.
NOT_SPECIFIED = "NOT_SPECIFIED"

FACILITATION_STAGES = {
    ReviewStage.APPROVED_FOR_FACILITATION,
    ReviewStage.APPOINTMENT_REQUESTED,
    ReviewStage.APPOINTMENT_SCHEDULED,
}


def _parse_finite_positive_number(value: Any) -> Optional[float]:
    """Convert numeric input to a finite float > 0; reject None, bool, NaN, inf, and <= 0."""
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    if not math.isfinite(num) or num <= 0:
        return None
    return num


def has_valid_venture_tickets(venture: Optional[Venture]) -> bool:
    """Return True iff venture defines finite positive bounded tickets within capital_target."""
    if venture is None:
        return False
    v_min = _parse_finite_positive_number(venture.ticket_min)
    v_max = _parse_finite_positive_number(venture.ticket_max)
    cap = _parse_finite_positive_number(venture.capital_target)
    if v_min is None or v_max is None or cap is None:
        return False
    return v_min <= v_max <= cap


def has_valid_mandate_tickets(mandate: Optional[InvestorMandate]) -> bool:
    """Return True iff investor mandate defines finite positive bounded ticket limits."""
    if mandate is None:
        return False
    m_min = _parse_finite_positive_number(mandate.ticket_min)
    m_max = _parse_finite_positive_number(mandate.ticket_max)
    if m_min is None or m_max is None:
        return False
    return m_min <= m_max


def is_match_case_stale(mc: Optional[MatchCase]) -> bool:
    """Return True if a MatchCase snapshot diverges from current Venture or Mandate versions."""
    if mc is None or not mc.venture or not mc.mandate:
        return True
    return mc.venture_version != mc.venture.version or mc.mandate_version != mc.mandate.version


def evaluate_match(
    venture: Venture,
    mandate: InvestorMandate,
    profile: Optional[InvestorProfile] = None,
) -> Dict[str, Any]:
    rule_results: List[Dict[str, Any]] = []
    compatibility_reasons: List[str] = []
    mandatory_mismatches: List[str] = []
    trade_offs: List[str] = []
    missing_info: List[str] = list(venture.missing_information or [])

    # 1. Funding Arrangement Rule
    v_arr = (venture.proposed_arrangement or "LOAN").upper()
    v_structures = [s.upper() for s in (venture.capital_structures or [])]
    if v_arr not in v_structures:
        v_structures.append(v_arr)

    m_accepted_arr = [a.upper() for a in (mandate.accepted_arrangements or mandate.acceptable_structures or [])]
    m_mandatory_arr = [a.upper() for a in (mandate.mandatory_arrangements or [])]

    arrangement_overlap = any(s in m_accepted_arr for s in v_structures) or not m_accepted_arr
    if m_mandatory_arr and not any(s in m_mandatory_arr for s in v_structures):
        mandatory_mismatches.append(
            f"Funding arrangement mismatch: Investor mandates {', '.join(m_mandatory_arr)}, but venture proposes {v_arr}."
        )
        rule_results.append({
            "rule": "funding_arrangement",
            "dimension": "Arrangement & Structure",
            "result": "FAIL",
            "reason": f"Investor strictly requires {', '.join(m_mandatory_arr)}. Venture offers {v_arr}.",
            "is_mandatory": True,
        })
    elif arrangement_overlap:
        if m_accepted_arr or m_mandatory_arr:
            compatibility_reasons.append(f"Proposed arrangement '{v_arr}' aligns with investor's accepted structures.")
        rule_results.append({
            "rule": "funding_arrangement",
            "dimension": "Arrangement & Structure",
            "result": "PASS",
            "reason": f"Mutually acceptable arrangement identified ({v_arr})."
            if m_accepted_arr or m_mandatory_arr
            else "Investor has not set a preference for arrangement.",
            "is_mandatory": bool(m_mandatory_arr),
        })
    else:
        mandatory_mismatches.append(f"Venture offers {v_arr}, which is not in investor's accepted arrangements.")
        rule_results.append({
            "rule": "funding_arrangement",
            "dimension": "Arrangement & Structure",
            "result": "FAIL",
            "reason": f"No overlap between venture structures ({v_structures}) and investor mandate ({m_accepted_arr}).",
            "is_mandatory": True,
        })

    # 2. Sector Compatibility
    v_sector = (venture.sector or "").strip().lower()
    m_sectors = [s.strip().lower() for s in (mandate.target_sectors or [])]
    m_mand_sectors = [s.strip().lower() for s in (mandate.mandatory_sectors or [])]

    sector_match = any(v_sector in s or s in v_sector for s in m_sectors) or not m_sectors
    if m_mand_sectors and not any(v_sector in s or s in v_sector for s in m_mand_sectors):
        mandatory_mismatches.append(
            f"Sector mismatch: Investor mandates focus in {', '.join(mandate.mandatory_sectors)}, excluding '{venture.sector}'."
        )
        rule_results.append({
            "rule": "sector",
            "dimension": "Industry Sector",
            "result": "FAIL",
            "reason": f"Venture sector '{venture.sector}' is outside mandatory focus sectors.",
            "is_mandatory": True,
        })
    elif sector_match:
        if m_sectors or m_mand_sectors:
            compatibility_reasons.append(f"Venture sector '{venture.sector}' matches investor's target industries.")
        rule_results.append({
            "rule": "sector",
            "dimension": "Industry Sector",
            "result": "PASS",
            "reason": f"Sector '{venture.sector}' fits within investor target sectors."
            if m_sectors or m_mand_sectors
            else "Investor has not set a preference for industry.",
            "is_mandatory": bool(m_mand_sectors),
        })
    else:
        trade_offs.append(f"Venture sector '{venture.sector}' is outside standard target sectors ({', '.join(mandate.target_sectors)}).")
        rule_results.append({
            "rule": "sector",
            "dimension": "Industry Sector",
            "result": "TRADE_OFF",
            "reason": f"Sector preference difference (non-mandatory).",
            "is_mandatory": False,
        })

    # 3. Geography
    v_loc = (venture.location or "").strip().lower()
    m_locs = [l.strip().lower() for l in (mandate.locations or [])]
    geo_match = any(v_loc in l or l in v_loc or "india" in l for l in m_locs) or not m_locs
    if geo_match:
        if m_locs:
            compatibility_reasons.append(f"Location in '{venture.location}' is covered by investor mandate.")
        rule_results.append({
            "rule": "geography",
            "dimension": "Geography",
            "result": "PASS",
            "reason": f"Venture operates in permitted geography ({venture.location})."
            if m_locs
            else "Investor has not set a preference for location.",
            "is_mandatory": False,
        })
    else:
        trade_offs.append(f"Location preference trade-off: Venture is in {venture.location}, investor focuses on {', '.join(mandate.locations)}.")
        rule_results.append({
            "rule": "geography",
            "dimension": "Geography",
            "result": "TRADE_OFF",
            "reason": f"Geographic preference difference.",
            "is_mandatory": False,
        })

    # 4. Business Stage
    v_stage = (venture.stage or "").strip().lower()
    m_stages = [st.strip().lower() for st in (mandate.target_stages or [])]
    stage_match = any(v_stage in s or s in v_stage for s in m_stages) or not m_stages
    if stage_match:
        if m_stages:
            compatibility_reasons.append(f"Business stage '{venture.stage}' aligns with investor expectations.")
        rule_results.append({
            "rule": "stage",
            "dimension": "Business Stage",
            "result": "PASS",
            "reason": f"Stage aligns with mandate preferences."
            if m_stages
            else "Investor has not set a preference for stage.",
            "is_mandatory": False,
        })
    else:
        trade_offs.append(f"Stage difference: Venture is at '{venture.stage}', whereas investor prefers {', '.join(mandate.target_stages)}.")
        rule_results.append({
            "rule": "stage",
            "dimension": "Business Stage",
            "result": "TRADE_OFF",
            "reason": f"Stage preference variance.",
            "is_mandatory": False,
        })

    # 5. Ticket Range Overlap (no invented defaults)
    if not has_valid_venture_tickets(venture):
        missing_msg = "Missing venture ticket bounds: valid 0 < ticket_min <= ticket_max <= capital_target is required."
        missing_info.append(missing_msg)
        rule_results.append({
            "rule": "ticket_range",
            "dimension": "Contribution & Ticket Size",
            "result": "UNKNOWN",
            "reason": "Needs more information: venture contribution bounds (ticket_min / ticket_max) are missing or invalid.",
            "is_mandatory": True,
        })
    elif not has_valid_mandate_tickets(mandate):
        missing_msg = "Missing investor mandate ticket bounds: valid 0 < ticket_min <= ticket_max is required."
        missing_info.append(missing_msg)
        rule_results.append({
            "rule": "ticket_range",
            "dimension": "Contribution & Ticket Size",
            "result": "UNKNOWN",
            "reason": "Needs more information: investor mandate ticket bounds (ticket_min / ticket_max) are missing or invalid.",
            "is_mandatory": True,
        })
    else:
        v_min = float(venture.ticket_min)
        v_max = float(venture.ticket_max)
        m_min = float(mandate.ticket_min)
        m_max = float(mandate.ticket_max)

        overlap_start = max(v_min, m_min)
        overlap_end = min(v_max, m_max)

        if overlap_start <= overlap_end:
            overlap_range_str = f"₹{overlap_start/100000:.1f}L – ₹{overlap_end/100000:.1f}L"
            compatibility_reasons.append(
                f"Acceptable individual ticket ranges overlap ({overlap_range_str}). Venture total target: ₹{venture.capital_target/100000:.1f}L."
            )
            rule_results.append({
                "rule": "ticket_range",
                "dimension": "Contribution & Ticket Size",
                "result": "PASS",
                "reason": f"Contribution ranges overlap successfully between {overlap_range_str}.",
                "is_mandatory": True,
            })
        else:
            mandatory_mismatches.append(
                f"Contribution mismatch: Investor contribution range (₹{m_min/100000:.1f}L – ₹{m_max/100000:.1f}L) does not overlap with venture ticket size (₹{v_min/100000:.1f}L – ₹{v_max/100000:.1f}L)."
            )
            rule_results.append({
                "rule": "ticket_range",
                "dimension": "Contribution & Ticket Size",
                "result": "FAIL",
                "reason": f"No overlap between investor ticket (₹{m_min/100000:.1f}L – ₹{m_max/100000:.1f}L) and venture requirement.",
                "is_mandatory": True,
            })

    # 6. Time Horizon
    m_horizon = getattr(mandate, "time_horizon", "3_TO_5_YEARS") or "3_TO_5_YEARS"
    arr_details = venture.arrangement_details or {}
    v_horizon = str(arr_details.get("repayment_schedule", "2_TO_3_YEARS"))
    if m_horizon == NOT_SPECIFIED:
        trade_offs.append("Time horizon not compared: the investor has not stated one yet.")
        rule_results.append({
            "rule": "time_horizon",
            "dimension": "Time Horizon",
            "result": "TRADE_OFF",
            "reason": "Investor has not stated a time horizon yet.",
            "is_mandatory": False,
        })
    elif m_horizon == "UNDER_1_YEAR" and any(k in v_horizon for k in ("2_TO_3", "3_TO_5", "5_YEAR")):
        trade_offs.append(f"Time horizon trade-off: Investor prefers under 1 year, while venture plans on {v_horizon}.")
        rule_results.append({
            "rule": "time_horizon",
            "dimension": "Time Horizon",
            "result": "TRADE_OFF",
            "reason": f"Investor short horizon ({m_horizon}) vs. venture schedule ({v_horizon}).",
            "is_mandatory": False,
        })
    else:
        compatibility_reasons.append(f"Time horizon compatible: Venture planning on {v_horizon}; investor mandate accepts {m_horizon}.")
        rule_results.append({
            "rule": "time_horizon",
            "dimension": "Time Horizon",
            "result": "PASS",
            "reason": f"Expected tenure compatible ({v_horizon} vs. {m_horizon}).",
            "is_mandatory": False,
        })

    # 7. Involvement and Follow-Up Expectations (Key Requirement!)
    m_involvement = getattr(mandate, "desired_involvement", "PASSIVE")
    m_followup = getattr(mandate, "willing_to_follow_up", "PERIODIC_CHECK_IN")

    # If venture is F&B / retail expansion, it requires active operational follow-up
    requires_regular_followup = v_arr == "LOAN" or "food" in v_sector or "restaurant" in v_sector

    if NOT_SPECIFIED in (m_involvement, m_followup):
        trade_offs.append("Involvement not compared: the investor has not stated their preference yet.")
        rule_results.append({
            "rule": "involvement_and_followup",
            "dimension": "Involvement & Follow-up",
            "result": "TRADE_OFF",
            "reason": "Investor has not stated involvement and follow-up preferences yet.",
            "is_mandatory": False,
        })
    elif requires_regular_followup and m_followup in ["NO_FOLLOW_UP", "PASSIVE"]:
        trade_offs.append(
            "Involvement friction: Investor prefers passive engagement with no routine follow-up, but this operational expansion requires monthly unit reviews."
        )
        rule_results.append({
            "rule": "involvement_and_followup",
            "dimension": "Involvement & Follow-up",
            "result": "TRADE_OFF",
            "reason": "Venture requires ongoing monthly monitoring which conflicts with investor's passive preference.",
            "is_mandatory": False,
        })
    else:
        compatibility_reasons.append(f"Involvement expectations aligned ({m_involvement}, follow-up: {m_followup}).")
        rule_results.append({
            "rule": "involvement_and_followup",
            "dimension": "Involvement & Follow-up",
            "result": "PASS",
            "reason": "Involvement and follow-up expectations compatible.",
            "is_mandatory": False,
        })

    # Final Outcome Assessment Order:
    # 1. Any known mandatory failure -> UNSUITABLE
    # 2. No mandatory failure, but unresolved missing information -> NEEDS_MORE_INFORMATION
    # 3. Mandatory checks pass and required info present -> POTENTIALLY_SUITABLE
    if len(mandatory_mismatches) > 0:
        outcome = MatchOutcome.UNSUITABLE
    elif any(rr.get("result") == "UNKNOWN" for rr in rule_results) or (
        len(missing_info) > 0 and any("unsupported" in m.lower() or "missing" in m.lower() or "pending" in m.lower() for m in missing_info)
    ):
        outcome = MatchOutcome.NEEDS_MORE_INFORMATION
    else:
        outcome = MatchOutcome.POTENTIALLY_SUITABLE

    # Compute 0–100 Match Score (70 pts Mandate Rules + 30 pts InvestorProfile Signals)
    rule_weights = {
        "funding_arrangement": (15, 8),
        "sector": (15, 6),
        "ticket_range": (15, 0),
        "stage": (10, 5),
        "geography": (5, 2),
        "time_horizon": (5, 2),
        "involvement_and_followup": (5, 2),
    }
    mandate_score = 0
    for rr in rule_results:
        pass_pts, tradeoff_pts = rule_weights.get(rr["rule"], (0, 0))
        if rr["result"] == "PASS":
            mandate_score += pass_pts
        elif rr["result"] == "TRADE_OFF":
            mandate_score += tradeoff_pts

    profile_score = 0
    recommendation_reasons: List[str] = []

    if profile is None:
        profile_score = 15  # Neutral baseline when no onboarding profile exists yet
    else:
        # 1. Risk tolerance alignment (10 pts)
        risk = (profile.risk_tolerance_level or "").strip()
        is_debt_like = v_arr in ("LOAN", "SECURED_COLLATERAL_DEBT", "PROJECT_DEVELOPMENT_FINANCING")
        is_equity_like = v_arr in ("EQUITY", "FRACTIONAL_EQUITY_UNITS", "GROWTH_EQUITY_WITH_REV_SHARE", "PARTIAL_EQUITY_BUYOUT")
        if risk == "Prefer capital preservation":
            if is_debt_like or venture.verification_status == VerificationStatus.VERIFIED:
                profile_score += 10
                recommendation_reasons.append("Aligns with your capital-preservation & asset-backed preference")
            else:
                profile_score += 3
        elif risk in ("Can tolerate substantial loss", "Can tolerate total loss of a single investment"):
            if is_equity_like:
                profile_score += 10
                recommendation_reasons.append("Matches your higher-upside equity risk appetite")
            else:
                profile_score += 6
        elif risk == "Can tolerate some loss":
            profile_score += 8 if (is_debt_like or "REV_SHARE" in v_arr) else 6
        else:
            profile_score += 5

        # 2. Primary objective alignment (10 pts)
        objective = (profile.primary_objective or "").strip()
        if objective == "Regular income":
            if is_debt_like or "REV_SHARE" in v_arr:
                profile_score += 10
                recommendation_reasons.append("Structured for regular yield/payouts matching your income goal")
            else:
                profile_score += 4
        elif objective in ("Long-term capital growth", "Strategic partnership"):
            if is_equity_like:
                profile_score += 10
                recommendation_reasons.append(f"Fits your {objective.lower()} objective")
            else:
                profile_score += 5
        else:
            profile_score += 7

        # 3. Evidence & verification readiness (10 pts)
        ev_score = 4 if venture.verification_status == VerificationStatus.VERIFIED else (2 if venture.verification_status == VerificationStatus.PARTIALLY_VERIFIED else 1)
        findings_text = str(venture.due_diligence_findings or {}).lower()
        track_text = str(venture.operating_track_record or {}).lower()
        combined_text = f"{findings_text} {track_text}"
        for ev in (profile.expected_evidence or []):
            ev_low = str(ev).lower()
            if ("financial" in ev_low and ("gst" in combined_text or "revenue" in combined_text or "audited" in combined_text)) or \
               ("asset" in ev_low and ("collateral" in combined_text or "deed" in combined_text or "property" in combined_text)) or \
               ("traction" in ev_low and ("order" in combined_text or "sales" in combined_text or "beds" in combined_text)) or \
               ("legal" in ev_low and ("verified" in combined_text or "rera" in combined_text or "nabh" in combined_text)):
                ev_score += 2
        profile_score += min(10, ev_score)

    match_score = min(100, mandate_score + profile_score)
    if outcome == MatchOutcome.UNSUITABLE:
        match_score = min(match_score, 35)

    # Ensure at least 2 plain-English recommendation reasons
    for reason in compatibility_reasons:
        if len(recommendation_reasons) >= 3:
            break
        if reason not in recommendation_reasons:
            recommendation_reasons.append(reason)

    return {
        "outcome": outcome,
        "match_score": match_score,
        "recommendation_reasons": recommendation_reasons[:3],
        "compatibility_reasons": compatibility_reasons,
        "mandatory_mismatches": mandatory_mismatches,
        "trade_offs": trade_offs,
        "missing_information": missing_info,
        "rule_results": rule_results,
    }


def rank_ventures_for_investor(
    ventures: List[Venture],
    mandate: InvestorMandate,
    profile: Optional[InvestorProfile] = None,
    limit: int = 3,
) -> List[Dict[str, Any]]:
    """Evaluates and ranks eligible ventures (with valid ticket bounds) for 'Recommended For You'."""
    if not has_valid_mandate_tickets(mandate):
        return []

    evaluated = []
    for v in ventures:
        if not has_valid_venture_tickets(v):
            continue
        res = evaluate_match(v, mandate, profile)
        evaluated.append({"venture": v, **res})

    suitable = [e for e in evaluated if e["outcome"] != MatchOutcome.UNSUITABLE]
    pool = suitable if suitable else evaluated
    pool.sort(
        key=lambda x: (1 if x["outcome"] == MatchOutcome.POTENTIALLY_SUITABLE else 0, x["match_score"]),
        reverse=True,
    )
    return pool[:limit]


def reconcile_appointments_on_stage_change(
    db,
    mc: MatchCase,
    previous_stage: ReviewStage,
    new_stage: ReviewStage,
    *,
    decline_note: str,
    scheduled_note: Optional[str] = None,
    now: Optional[datetime] = None,
) -> None:
    """Keep linked AppointmentRequests consistent when a MatchCase leaves facilitation stages."""
    if previous_stage == new_stage:
        return
    ts = now or datetime.now(timezone.utc)
    if previous_stage in FACILITATION_STAGES:
        open_appts = (
            db.query(AppointmentRequest)
            .filter(
                AppointmentRequest.match_case_id == mc.id,
                AppointmentRequest.status == AppointmentStatus.REQUESTED,
            )
            .all()
        )
        for appt in open_appts:
            appt.status = AppointmentStatus.DECLINED
            appt.updated_at = ts
            appt.notes = f"{appt.notes} | {decline_note}" if appt.notes else decline_note

    if (
        previous_stage == ReviewStage.APPOINTMENT_SCHEDULED
        and scheduled_note
        and new_stage == ReviewStage.AWAITING_REVIEW
    ):
        confirmed_appts = (
            db.query(AppointmentRequest)
            .filter(
                AppointmentRequest.match_case_id == mc.id,
                AppointmentRequest.status == AppointmentStatus.CONFIRMED_SIMULATED,
            )
            .all()
        )
        for appt in confirmed_appts:
            appt.updated_at = ts
            appt.notes = f"{appt.notes} | {scheduled_note}" if appt.notes else scheduled_note


def upsert_match_case(
    db,
    venture: Venture,
    mandate: InvestorMandate,
    profile: Optional[InvestorProfile] = None,
) -> MatchCase:
    """Evaluate and upsert a MatchCase within the caller's active transaction (no internal commit)."""
    eval_result = evaluate_match(venture, mandate, profile)
    mc = (
        db.query(MatchCase)
        .filter(MatchCase.venture_id == venture.id, MatchCase.mandate_id == mandate.id)
        .first()
    )
    now = datetime.now(timezone.utc)
    if not mc:
        mc = MatchCase(
            venture_id=venture.id,
            mandate_id=mandate.id,
            venture_version=venture.version,
            mandate_version=mandate.version,
            outcome=eval_result["outcome"],
            compatibility_reasons=eval_result["compatibility_reasons"],
            mandatory_mismatches=eval_result["mandatory_mismatches"],
            trade_offs=eval_result["trade_offs"],
            missing_information=eval_result["missing_information"],
            rule_results=eval_result["rule_results"],
            review_stage=ReviewStage.DRAFT,
        )
        db.add(mc)
        db.flush()
        return mc

    previous_stage = mc.review_stage
    previous_outcome = mc.outcome
    version_changed = (
        mc.venture_version != venture.version or mc.mandate_version != mandate.version
    )
    new_outcome = eval_result["outcome"]
    outcome_changed = previous_outcome != new_outcome
    not_suitable = new_outcome != MatchOutcome.POTENTIALLY_SUITABLE

    mc.venture_version = venture.version
    mc.mandate_version = mandate.version
    mc.outcome = new_outcome
    mc.compatibility_reasons = eval_result["compatibility_reasons"]
    mc.mandatory_mismatches = eval_result["mandatory_mismatches"]
    mc.trade_offs = eval_result["trade_offs"]
    mc.missing_information = eval_result["missing_information"]
    mc.rule_results = eval_result["rule_results"]
    mc.updated_at = now

    if previous_stage in FACILITATION_STAGES and (
        version_changed or outcome_changed or not_suitable
    ):
        mc.review_stage = ReviewStage.AWAITING_REVIEW
        reconcile_appointments_on_stage_change(
            db,
            mc,
            previous_stage,
            ReviewStage.AWAITING_REVIEW,
            decline_note="Invalidated: match data changed",
            scheduled_note="Match data changed after confirmation; re-review required",
            now=now,
        )

    db.flush()
    return mc


def _reset_draft_cases_facilitation(db, draft_cases: List[MatchCase]) -> None:
    """Leave existing DRAFT-venture MatchCase snapshots untouched, except resetting facilitation stages."""
    now = datetime.now(timezone.utc)
    for mc in draft_cases:
        previous_stage = mc.review_stage
        if previous_stage not in FACILITATION_STAGES:
            continue
        mc.review_stage = ReviewStage.AWAITING_REVIEW
        mc.updated_at = now
        reconcile_appointments_on_stage_change(
            db,
            mc,
            previous_stage,
            ReviewStage.AWAITING_REVIEW,
            decline_note="Invalidated: match data changed",
            scheduled_note="Match data changed after confirmation; re-review required",
            now=now,
        )
    if draft_cases:
        db.flush()


def recompute_matches_for_mandate(
    db,
    mandate: InvestorMandate,
    profile: Optional[InvestorProfile] = None,
) -> None:
    """Re-evaluate non-DRAFT ventures against an updated mandate in the caller's transaction."""
    ventures = (
        db.query(Venture)
        .filter(Venture.verification_status != VerificationStatus.DRAFT)
        .all()
    )
    for venture in ventures:
        upsert_match_case(db, venture, mandate, profile)

    draft_cases = (
        db.query(MatchCase)
        .join(Venture, MatchCase.venture_id == Venture.id)
        .filter(
            MatchCase.mandate_id == mandate.id,
            Venture.verification_status == VerificationStatus.DRAFT,
            MatchCase.review_stage.in_(FACILITATION_STAGES),
        )
        .all()
    )
    _reset_draft_cases_facilitation(db, draft_cases)


def recompute_matches_for_venture(
    db,
    venture: Venture,
) -> None:
    """Re-evaluate all investor mandates against a non-DRAFT venture in the caller's transaction."""
    if venture.verification_status == VerificationStatus.DRAFT:
        draft_cases = (
            db.query(MatchCase)
            .filter(
                MatchCase.venture_id == venture.id,
                MatchCase.review_stage.in_(FACILITATION_STAGES),
            )
            .all()
        )
        _reset_draft_cases_facilitation(db, draft_cases)
        return

    mandates = db.query(InvestorMandate).all()
    if not mandates:
        return
    profiles_by_investor = {
        p.investor_id: p
        for p in db.query(InvestorProfile)
        .filter(InvestorProfile.investor_id.in_([m.investor_id for m in mandates]))
        .all()
    }
    for mandate in mandates:
        upsert_match_case(
            db,
            venture,
            mandate,
            profiles_by_investor.get(mandate.investor_id),
        )

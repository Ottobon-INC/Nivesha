"""Standalone Decimal-safe financial calculation, derivation, and validation service.

This module has zero database dependencies and implements all 14 deterministic
financial metrics, structural derivations, applicability checks, and strictest
confidentiality inheritance rules for Nivesha Ventures Track 2.
"""

from __future__ import annotations

import math
import re
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Sequence, Tuple

CONFIDENTIALITY_RANK: Dict[str, int] = {
    "PUBLIC_SUMMARY": 0,
    "AUTHORIZED_INVESTOR": 1,
    "POST_CONSENT": 2,
    "RESTRICTED_REVIEWER": 3,
}

FORMULA_VERSION = "v1.0"
_HUNDRED = Decimal("100")
_ZERO = Decimal("0")


def to_decimal(value: Any) -> Optional[Decimal]:
    """Safely parse numeric input to Decimal without coercing None/missing to zero."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        return value
    text = str(value).strip().replace(",", "")
    if not text:
        return None
    try:
        return Decimal(text)
    except (InvalidOperation, ValueError):
        return None


def _round_str(value: Decimal, places: str = "0.01") -> str:
    quant = Decimal(places)
    q = value.quantize(quant, rounding=ROUND_HALF_UP)
    if q == 0:
        return str(Decimal("0").quantize(quant))
    return str(q)


def inherit_confidentiality(levels: Sequence[Optional[str]], minimum: str = "AUTHORIZED_INVESTOR") -> str:
    """Return the strictest ConfidentialityLevel across all source inputs."""
    best = minimum if minimum in CONFIDENTIALITY_RANK else "AUTHORIZED_INVESTOR"
    best_rank = CONFIDENTIALITY_RANK[best]
    for lvl in levels:
        if lvl and lvl in CONFIDENTIALITY_RANK and CONFIDENTIALITY_RANK[lvl] > best_rank:
            best = lvl
            best_rank = CONFIDENTIALITY_RANK[lvl]
    return best


def _extract_money_field(field_obj: Any, default_conf: str = "AUTHORIZED_INVESTOR") -> Tuple[str, Optional[Decimal], str]:
    """Return (status, Decimal|None, confidentiality) from a MoneyINRField envelope or raw scalar."""
    if isinstance(field_obj, dict):
        status = str(field_obj.get("status") or ("PROVIDED" if field_obj.get("value") is not None else "NOT_AVAILABLE"))
        conf = str(field_obj.get("confidentiality") or default_conf)
        val = to_decimal(field_obj.get("value")) if status == "PROVIDED" else None
        if status == "PROVIDED" and val is None:
            return "INSUFFICIENT_INPUTS", None, conf
        return status, val, conf
    val = to_decimal(field_obj)
    if val is None:
        return "NOT_AVAILABLE", None, default_conf
    return "PROVIDED", val, default_conf


def _metric_result(
    *,
    status: str,
    value: Optional[str],
    unit: str,
    measurement_period: str,
    assumptions: List[str],
    source_inputs: List[str],
    confidentiality: str,
) -> Dict[str, Any]:
    return {
        "status": status,
        "value": value,
        "unit": unit,
        "formula_version": FORMULA_VERSION,
        "measurement_period": measurement_period,
        "assumptions": assumptions,
        "source_inputs": source_inputs,
        "confidentiality": confidentiality,
    }


def _parse_iso_date(raw: Any) -> Optional[date]:
    if isinstance(raw, date) and not isinstance(raw, datetime):
        return raw
    if isinstance(raw, datetime):
        return raw.date()
    if not raw:
        return None
    try:
        return date.fromisoformat(str(raw).strip()[:10])
    except ValueError:
        return None


def compute_xirr(dated_flows: List[Tuple[date, Decimal]]) -> Optional[Decimal]:
    """Compute annualized XIRR using Newton-Raphson with bounded bisection fallback."""
    if len(dated_flows) < 2:
        return None
    ordered = sorted(dated_flows, key=lambda pair: pair[0])
    has_pos = any(amt > 0 for _, amt in ordered)
    has_neg = any(amt < 0 for _, amt in ordered)
    if not (has_pos and has_neg):
        return None

    t0 = ordered[0][0]
    points = [((d - t0).days / 365.0, float(amt)) for d, amt in ordered]

    def xnpv(rate: float) -> float:
        if rate <= -0.999999:
            return float("inf")
        total = 0.0
        for years, cf in points:
            try:
                term = cf / ((1.0 + rate) ** years)
            except (OverflowError, ZeroDivisionError):
                return float("inf") if cf >= 0 else float("-inf")
            if not math.isfinite(term):
                return float("inf") if cf >= 0 else float("-inf")
            total += term
        return total

    def xnpv_deriv(rate: float) -> float:
        if rate <= -0.999999:
            return 0.0
        total = 0.0
        for years, cf in points:
            if years == 0.0:
                continue
            try:
                term = -years * cf / ((1.0 + rate) ** (years + 1.0))
            except (OverflowError, ZeroDivisionError):
                return 0.0
            if not math.isfinite(term):
                return 0.0
            total += term
        return total

    # Newton-Raphson attempt
    guess = 0.15
    for _ in range(100):
        val = xnpv(guess)
        if not math.isfinite(val):
            break
        if abs(val) < 1e-6:
            return Decimal(str(guess * 100.0))
        deriv = xnpv_deriv(guess)
        if not math.isfinite(deriv) or abs(deriv) < 1e-12:
            break
        nxt = guess - val / deriv
        if not math.isfinite(nxt) or nxt <= -0.99 or nxt > 100.0:
            break
        if abs(nxt - guess) < 1e-8:
            return Decimal(str(nxt * 100.0))
        guess = nxt

    # Bisection fallback over [-0.95, 20.0]
    lo, hi = -0.95, 20.0
    f_lo, f_hi = xnpv(lo), xnpv(hi)
    if not (math.isfinite(f_lo) and math.isfinite(f_hi)) or f_lo * f_hi > 0:
        return None
    for _ in range(120):
        mid = (lo + hi) / 2.0
        f_mid = xnpv(mid)
        if not math.isfinite(f_mid):
            return None
        if abs(f_mid) < 1e-6 or (hi - lo) < 1e-8:
            return Decimal(str(mid * 100.0))
        if f_lo * f_mid <= 0:
            hi, f_hi = mid, f_mid
        else:
            lo, f_lo = mid, f_mid
    return None


def _count_sign_changes(dated_flows: List[Tuple[date, Decimal]]) -> int:
    """Count transitions between negative and positive cash flows across chronological order."""
    signs = [1 if amt > 0 else -1 for _, amt in dated_flows if amt != 0]
    if len(signs) < 2:
        return 0
    return sum(1 for a, b in zip(signs, signs[1:]) if a != b)


LEGACY_EXPERIENCE_BUCKETS: Dict[str, str] = {
    "0-2 yrs": "0-2 yrs",
    "0–2 yrs": "0-2 yrs",
    "3-5 yrs": "3-5 yrs",
    "3–5 yrs": "3-5 yrs",
    "6-10 yrs": "6-10 yrs",
    "6–10 yrs": "6-10 yrs",
    "10+ yrs": "10+ yrs",
    "12+ yrs": "10+ yrs",
}


def derive_experience_range(exact_years: Optional[int]) -> Optional[str]:
    """Derive experience bucket from exact integer years (never infer years from bucket)."""
    if exact_years is None or exact_years < 0:
        return None
    if exact_years <= 2:
        return "0-2 yrs"
    if exact_years <= 5:
        return "3-5 yrs"
    if exact_years <= 10:
        return "6-10 yrs"
    return "10+ yrs"


def parse_experience_years_input(raw_exp: Any) -> Tuple[Optional[str], Optional[str]]:
    """Validate exact whole integer years (0..75) or supported legacy ranges without fabricating years."""
    if raw_exp is None:
        return None, None
    if isinstance(raw_exp, bool):
        raise ValueError("experience_years must be an integer between 0 and 75 or a valid legacy range.")
    if isinstance(raw_exp, str):
        stripped = raw_exp.strip()
        if not stripped:
            return None, None
        legacy_key = stripped.lower()
        for legacy_label, canonical_bucket in LEGACY_EXPERIENCE_BUCKETS.items():
            if legacy_key == legacy_label.lower():
                return stripped, canonical_bucket
        if "_" in stripped:
            raise ValueError(
                "experience_years must be an integer between 0 and 75 or a valid legacy range."
            )
        try:
            numeric_val = float(stripped)
        except (ValueError, OverflowError) as exc:
            raise ValueError(
                "experience_years must be an integer between 0 and 75 or a valid legacy range."
            ) from exc
    elif isinstance(raw_exp, (int, float)):
        try:
            numeric_val = float(raw_exp)
        except (ValueError, OverflowError) as exc:
            raise ValueError(
                "experience_years must be an integer between 0 and 75 or a valid legacy range."
            ) from exc
    else:
        raise ValueError("experience_years must be an integer between 0 and 75 or a valid legacy range.")

    if not math.isfinite(numeric_val) or numeric_val < 0 or numeric_val > 75 or not numeric_val.is_integer():
        raise ValueError("experience_years must be a whole non-negative integer between 0 and 75.")
    exact_int = int(numeric_val)
    return str(exact_int), derive_experience_range(exact_int)


_PLAIN_DECIMAL_RE = re.compile(r"^\d+(?:\.\d+)?$")
_INTL_GROUPED_RE = re.compile(r"^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$")
_INDIAN_GROUPED_RE = re.compile(r"^[1-9]\d?(?:,\d{2})+,\d{3}(?:\.\d+)?$")


def parse_positive_finite_inr(
    raw_value: Any,
    *,
    field_name: str = "capital_target",
    allow_none: bool = False,
) -> Optional[float]:
    """Parse a positive finite INR numeric amount, rejecting booleans, malformed commas, NaN, infinity, zero, and negatives."""
    if raw_value is None or (isinstance(raw_value, str) and not raw_value.strip()):
        if allow_none:
            return None
        raise ValueError(f"Explicit {field_name} (> 0) is required.")
    if isinstance(raw_value, bool):
        raise ValueError(f"{field_name} must be a positive finite number (booleans are not allowed).")
    if isinstance(raw_value, str):
        stripped = raw_value.strip()
        if not (
            _PLAIN_DECIMAL_RE.match(stripped)
            or _INTL_GROUPED_RE.match(stripped)
            or _INDIAN_GROUPED_RE.match(stripped)
        ):
            raise ValueError(f"{field_name} must be a valid finite positive INR number.")
        cleaned = stripped.replace(",", "")
        try:
            numeric_val = float(cleaned)
        except (ValueError, OverflowError) as exc:
            raise ValueError(f"{field_name} must be a valid finite positive INR number.") from exc
    elif isinstance(raw_value, (int, float, Decimal)):
        try:
            numeric_val = float(raw_value)
        except (ValueError, OverflowError, InvalidOperation, TypeError) as exc:
            raise ValueError(f"{field_name} must be a valid finite positive INR number.") from exc
    else:
        raise ValueError(f"{field_name} must be a valid finite positive INR number.")

    if not math.isfinite(numeric_val) or numeric_val <= 0:
        raise ValueError(f"{field_name} must be a finite amount greater than 0.")
    return float(numeric_val)


_MONTHLY_RATE_RE = re.compile(
    r"\b(?:per\s+month|monthly|p\.?m\.?)\b|/\s*mo(?:nth)?\b",
    re.IGNORECASE,
)
_ANNUAL_PERCENT_RE = re.compile(
    r"^\s*(\d+(?:\.\d+)?)\s*(?:%\s*(?:p\.?a\.?|per\s+annum|annual(?:ly|ized)?)?|p\.?a\.?|per\s+annum)?\s*$",
    re.IGNORECASE,
)


def parse_non_negative_percentage(
    raw_value: Any,
    *,
    field_name: str = "offered_return_rate",
    max_pct: float = 1000.0,
) -> Optional[float]:
    """Parse an optional finite non-negative annual percentage rate (0..1000%), aligned with Track T debt adapter."""
    if raw_value is None:
        return None
    if isinstance(raw_value, bool):
        raise ValueError(f"{field_name} must be a non-negative finite percentage (booleans are not allowed).")
    if isinstance(raw_value, str):
        stripped = raw_value.strip()
        if not stripped or stripped.upper() == "UNDECIDED":
            return None
        if _MONTHLY_RATE_RE.search(stripped):
            raise ValueError(f"{field_name} must be an annual percentage rate, not a monthly rate.")
        match = _ANNUAL_PERCENT_RE.match(stripped)
        if not match:
            raise ValueError(f"{field_name} must be a valid finite non-negative percentage (e.g. 12 or 12%).")
        try:
            numeric_val = float(match.group(1))
        except (ValueError, OverflowError) as exc:
            raise ValueError(f"{field_name} must be a valid finite non-negative percentage.") from exc
    elif isinstance(raw_value, (int, float, Decimal)):
        try:
            numeric_val = float(raw_value)
        except (ValueError, OverflowError, InvalidOperation, TypeError) as exc:
            raise ValueError(f"{field_name} must be a valid finite non-negative percentage.") from exc
    else:
        raise ValueError(f"{field_name} must be a valid finite non-negative percentage.")

    if not math.isfinite(numeric_val) or numeric_val < 0 or numeric_val > max_pct:
        raise ValueError(f"{field_name} must be a finite percentage between 0 and {max_pct:g}.")
    return float(numeric_val)


def derive_unit_contribution_margin(
    arpu_inr: Any,
    variable_cost_per_unit_inr: Any,
    allowance_pct: Any = None,
) -> Dict[str, Any]:
    """Derive net contribution margin per unit cleanly from unit price, variable cost, and returns buffer."""
    arpu = to_decimal(arpu_inr)
    var_cost = to_decimal(variable_cost_per_unit_inr)
    allowance = to_decimal(allowance_pct) or _ZERO
    if arpu is None or var_cost is None:
        return {"status": "INSUFFICIENT_INPUTS", "value": None}
    if allowance < 0 or allowance > 100:
        return {"status": "INVALID_INPUTS", "value": None}
    effective_rev = arpu * (Decimal("1") - (allowance / _HUNDRED))
    return {"status": "COMPUTED", "value": _round_str(effective_rev - var_cost)}


def derive_capacity_utilization_pct(current_output: Any, installed_capacity: Any) -> Dict[str, Any]:
    out_val = to_decimal(current_output)
    cap_val = to_decimal(installed_capacity)
    if out_val is None or cap_val is None:
        return {"status": "INSUFFICIENT_INPUTS", "value": None}
    if cap_val <= 0 or out_val < 0:
        return {"status": "INVALID_INPUTS", "value": None}
    return {"status": "COMPUTED", "value": _round_str((out_val / cap_val) * _HUNDRED)}


def derive_product_revenue_shares(lines: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Derive percentage shares whenever line annual_revenue_inr values exist."""
    amounts = [to_decimal(line.get("annual_revenue_inr")) for line in lines]
    if not lines or any(a is None for a in amounts):
        return lines
    total = sum(a for a in amounts if a is not None)
    if total <= 0:
        return lines
    enriched = []
    for line, amt in zip(lines, amounts):
        assert amt is not None
        item = dict(line)
        item["derived_revenue_share_pct"] = _round_str((amt / total) * _HUNDRED)
        enriched.append(item)
    return enriched


def reconcile_capital_allocation(
    capital_target_inr: Any,
    allocation_items: List[Dict[str, Any]],
    contingency_inr: Any,
) -> Dict[str, Any]:
    """Sum capital allocation + contingency and block double-counting 'Contingency' inside items."""
    target = to_decimal(capital_target_inr)
    contingency = to_decimal(contingency_inr) or _ZERO
    duplicate_contingency = any(
        "contingency" in str(item.get("category") or item.get("item") or "").strip().lower()
        for item in allocation_items
    )
    if duplicate_contingency:
        return {
            "valid": False,
            "error": "Contingency must be recorded once in Requirement #57, not inside #54 line items.",
        }
    line_sum = sum((to_decimal(item.get("amount_inr")) or _ZERO) for item in allocation_items)
    total = line_sum + contingency
    delta = (target - total) if target is not None else None
    return {
        "valid": delta is None or abs(delta) <= Decimal("1.00"),
        "line_items_total_inr": _round_str(line_sum),
        "contingency_inr": _round_str(contingency),
        "allocated_total_inr": _round_str(total),
        "unallocated_delta_inr": _round_str(delta) if delta is not None else None,
    }


def reconcile_shareholders_equity(
    total_assets_inr: Any,
    total_liabilities_inr: Any,
    reported_equity_inr: Any = None,
) -> Dict[str, Any]:
    """Compare Assets - Liabilities against founder-reported Shareholders' Equity without overwriting."""
    assets = to_decimal(total_assets_inr)
    liabs = to_decimal(total_liabilities_inr)
    reported = to_decimal(reported_equity_inr)
    derived = (assets - liabs) if (assets is not None and liabs is not None) else None
    delta = (reported - derived) if (reported is not None and derived is not None) else None
    return {
        "derived_equity_inr": _round_str(derived) if derived is not None else None,
        "reported_equity_inr": _round_str(reported) if reported is not None else None,
        "delta_inr": _round_str(delta) if delta is not None else None,
        "reconciles": delta is None or abs(delta) <= Decimal("1.00"),
    }


def validate_growth_scenarios(
    base: Dict[str, Any],
    optimistic: Dict[str, Any],
    downside: Dict[str, Any],
) -> Tuple[bool, Optional[str]]:
    """Allow negative downside revenue contraction and realistic margin vs revenue trade-offs."""
    base_rev = to_decimal(base.get("projected_incremental_revenue_inr"))
    opt_rev = to_decimal(optimistic.get("projected_incremental_revenue_inr"))
    down_rev = to_decimal(downside.get("projected_incremental_revenue_inr"))
    if base_rev is None or opt_rev is None or down_rev is None:
        return False, "Base, optimistic, and downside incremental revenue scenarios are required."
    if opt_rev < base_rev:
        return False, "Optimistic incremental revenue cannot be lower than Base scenario."
    if down_rev > base_rev:
        return False, "Downside incremental revenue cannot exceed Base scenario."
    # Negative down_rev (< 0) and EBITDA margin trade-offs (opt_margin < base_margin) are valid.
    return True, None


def validate_historical_interest_applicability(
    status_value: str,
    na_reason: Optional[str],
    had_historical_borrowings: Optional[bool],
) -> Tuple[bool, Optional[str]]:
    """Current zero debt never auto-justifies N/A on historical interest expense (#15)."""
    if status_value != "NOT_APPLICABLE":
        return True, None
    if had_historical_borrowings is not False:
        return False, "Historical interest expense can only be N/A when zero historical borrowings during reported periods is explicitly confirmed."
    if not na_reason or len(na_reason.strip()) < 10:
        return False, "Explicit reason (>= 10 chars) is required for N/A historical interest expense."
    return True, None


def compute_all_financial_metrics(
    *,
    capital_target: Any,
    operating_track_record: Optional[Dict[str, Any]] = None,
    growth_plan: Optional[Dict[str, Any]] = None,
    arrangement_details: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Compute all 14 deterministic metrics with explicit status & inherited confidentiality."""
    track = operating_track_record or {}
    growth = growth_plan or {}
    arr = arrangement_details or {}
    cap_val = arr.get("capital_and_valuation") or {}
    returns = arr.get("returns") or {}
    pos = track.get("current_position") or {}
    drivers = growth.get("growth_drivers") or {}

    raw_periods = sorted(
        [p for p in (track.get("annual_financials") or []) if isinstance(p, dict)],
        key=lambda p: (str(p.get("period_end") or ""), str(p.get("period") or "")),
    )
    latest = raw_periods[-1] if raw_periods else {}
    prior = raw_periods[-2] if len(raw_periods) >= 2 else {}
    first = raw_periods[0] if raw_periods else {}

    latest_period = str(latest.get("period") or "LATEST_PERIOD")
    as_of_date = str(pos.get("as_of_date") or "CURRENT_DATE")
    metrics: Dict[str, Any] = {}

    # 1. revenue_growth_pct
    if len(raw_periods) < 2:
        metrics["revenue_growth_pct"] = _metric_result(
            status="INSUFFICIENT_INPUTS",
            value=None,
            unit="PERCENT",
            measurement_period="PRIOR -> LATEST",
            assumptions=["Requires at least 2 chronological periods of revenue."],
            source_inputs=["annual_financials[].revenue_inr"],
            confidentiality="AUTHORIZED_INVESTOR",
        )
    else:
        _, r_prev, c_prev = _extract_money_field(prior.get("revenue_inr"), "AUTHORIZED_INVESTOR")
        _, r_curr, c_curr = _extract_money_field(latest.get("revenue_inr"), "AUTHORIZED_INVESTOR")
        conf = inherit_confidentiality([c_prev, c_curr])
        if r_prev is None or r_curr is None:
            st, val = "INSUFFICIENT_INPUTS", None
        elif r_prev <= 0:
            st, val = "INVALID_INPUTS", None
        else:
            st, val = "COMPUTED", _round_str(((r_curr - r_prev) / r_prev) * _HUNDRED)
        rg_assumptions = ["(Latest Revenue - Prior Revenue) / Prior Revenue * 100"]
        p_type = str(prior.get("period_type") or "FULL_FY")
        l_type = str(latest.get("period_type") or "FULL_FY")
        if p_type != l_type or prior.get("data_classification") == "PROJECTION" or latest.get("data_classification") == "PROJECTION":
            rg_assumptions.append("Note: inconsistent reporting period types or projection mix across compared periods.")
        metrics["revenue_growth_pct"] = _metric_result(
            status=st,
            value=val,
            unit="PERCENT",
            measurement_period=f"{prior.get('period', 'PRIOR')} -> {latest_period}",
            assumptions=rg_assumptions,
            source_inputs=["annual_financials[prior].revenue_inr", "annual_financials[latest].revenue_inr"],
            confidentiality=conf,
        )

    # 2. cagr_pct
    full_fys = [
        p for p in raw_periods
        if p.get("period_type") in (None, "FULL_FY") and p.get("data_classification") != "PROJECTION"
    ]
    if len(full_fys) < 2:
        metrics["cagr_pct"] = _metric_result(
            status="INSUFFICIENT_INPUTS",
            value=None,
            unit="PERCENT",
            measurement_period="MULTI_FY",
            assumptions=["Requires at least 2 FULL_FY historical periods."],
            source_inputs=["annual_financials[].revenue_inr"],
            confidentiality="AUTHORIZED_INVESTOR",
        )
    else:
        f_start, f_end = full_fys[0], full_fys[-1]
        _, s_rev, s_conf = _extract_money_field(f_start.get("revenue_inr"), "AUTHORIZED_INVESTOR")
        _, e_rev, e_conf = _extract_money_field(f_end.get("revenue_inr"), "AUTHORIZED_INVESTOR")
        d1, d2 = _parse_iso_date(f_start.get("period_end")), _parse_iso_date(f_end.get("period_end"))
        n_years = Decimal(str((d2 - d1).days / 365.0)) if (d1 and d2 and d2 > d1) else Decimal(str(len(full_fys) - 1))
        conf = inherit_confidentiality([s_conf, e_conf])
        if s_rev is None or e_rev is None:
            st, val = "INSUFFICIENT_INPUTS", None
        elif s_rev <= 0 or e_rev < 0 or n_years <= 0:
            st, val = "INVALID_INPUTS", None
        else:
            cagr = ((float(e_rev) / float(s_rev)) ** (1.0 / float(n_years)) - 1.0) * 100.0
            st, val = "COMPUTED", _round_str(Decimal(str(cagr)))
        metrics["cagr_pct"] = _metric_result(
            status=st,
            value=val,
            unit="PERCENT",
            measurement_period=f"{f_start.get('period', 'START')} -> {f_end.get('period', 'END')}",
            assumptions=["(End Revenue / Start Revenue)^(1/n_years) - 1"],
            source_inputs=["annual_financials[first].revenue_inr", "annual_financials[latest].revenue_inr"],
            confidentiality=conf,
        )

    # 3. growth_potential_pct (uses comparable historical revenue baseline from #8 if present)
    base_scenario = (drivers.get("scenarios") or {}).get("base") or {}
    inc_rev = to_decimal(base_scenario.get("projected_incremental_revenue_inr"))
    _, latest_fy_rev, latest_rev_conf = _extract_money_field(latest.get("revenue_inr"), "AUTHORIZED_INVESTOR")
    baseline_rev = latest_fy_rev if (latest.get("period_type") in (None, "FULL_FY") and latest_fy_rev is not None) else to_decimal(drivers.get("baseline_annual_revenue_inr"))
    conf = inherit_confidentiality([latest_rev_conf])
    if inc_rev is None or baseline_rev is None:
        st, val = "INSUFFICIENT_INPUTS", None
    elif baseline_rev <= 0:
        st, val = "INVALID_INPUTS", None
    else:
        st, val = "COMPUTED", _round_str((inc_rev / baseline_rev) * _HUNDRED)
    metrics["growth_potential_pct"] = _metric_result(
        status=st,
        value=val,
        unit="PERCENT",
        measurement_period=f"FORECAST_{drivers.get('forecast_period_months', 12)}M",
        assumptions=["Base Case Incremental Revenue / Comparable Baseline Revenue * 100"],
        source_inputs=["growth_drivers.scenarios.base.projected_incremental_revenue_inr", "annual_financials[latest_fy].revenue_inr"],
        confidentiality=conf,
    )

    # 4. ebitda_margin_pct & 5. net_profit_margin_pct
    _, rev_val, rev_conf = _extract_money_field(latest.get("revenue_inr"), "AUTHORIZED_INVESTOR")
    _, ebitda_val, ebitda_conf = _extract_money_field(latest.get("ebitda_inr"), "AUTHORIZED_INVESTOR")
    _, pat_val, pat_conf = _extract_money_field(latest.get("net_profit_inr"), "POST_CONSENT")

    if rev_val is None or ebitda_val is None:
        st_eb, val_eb = "INSUFFICIENT_INPUTS", None
    elif rev_val <= 0:
        st_eb, val_eb = "INVALID_INPUTS", None
    else:
        st_eb, val_eb = "COMPUTED", _round_str((ebitda_val / rev_val) * _HUNDRED)
    metrics["ebitda_margin_pct"] = _metric_result(
        status=st_eb,
        value=val_eb,
        unit="PERCENT",
        measurement_period=latest_period,
        assumptions=["EBITDA / Revenue * 100"],
        source_inputs=["annual_financials[latest].ebitda_inr", "annual_financials[latest].revenue_inr"],
        confidentiality=inherit_confidentiality([rev_conf, ebitda_conf]),
    )

    if rev_val is None or pat_val is None:
        st_pat, val_pat = "INSUFFICIENT_INPUTS", None
    elif rev_val <= 0:
        st_pat, val_pat = "INVALID_INPUTS", None
    else:
        st_pat, val_pat = "COMPUTED", _round_str((pat_val / rev_val) * _HUNDRED)
    metrics["net_profit_margin_pct"] = _metric_result(
        status=st_pat,
        value=val_pat,
        unit="PERCENT",
        measurement_period=latest_period,
        assumptions=["Net Profit / Revenue * 100"],
        source_inputs=["annual_financials[latest].net_profit_inr", "annual_financials[latest].revenue_inr"],
        confidentiality=inherit_confidentiality([rev_conf, pat_conf], minimum="POST_CONSENT"),
    )

    # 6. break_even_revenue_inr
    _, cogs_val, cogs_conf = _extract_money_field(latest.get("direct_costs_inr"), "POST_CONSENT")
    _, fopex_val, fopex_conf = _extract_money_field(latest.get("fixed_opex_inr"), "POST_CONSENT")
    _, vopex_val, vopex_conf = _extract_money_field(latest.get("variable_opex_inr"), "POST_CONSENT")
    if rev_val is None or cogs_val is None or fopex_val is None or vopex_val is None:
        st_be, val_be = "INSUFFICIENT_INPUTS", None
    elif rev_val <= 0 or fopex_val < 0:
        st_be, val_be = "INVALID_INPUTS", None
    else:
        contrib_ratio = Decimal("1") - ((cogs_val + vopex_val) / rev_val)
        if contrib_ratio <= 0:
            st_be, val_be = "INVALID_INPUTS", None
        else:
            st_be, val_be = "COMPUTED", _round_str(fopex_val / contrib_ratio)
    metrics["break_even_revenue_inr"] = _metric_result(
        status=st_be,
        value=val_be,
        unit="INR",
        measurement_period=latest_period,
        assumptions=["Fixed OPEX / (1 - (Direct Costs + Variable OPEX) / Revenue)"],
        source_inputs=[
            "annual_financials[latest].fixed_opex_inr",
            "annual_financials[latest].direct_costs_inr",
            "annual_financials[latest].variable_opex_inr",
            "annual_financials[latest].revenue_inr",
        ],
        confidentiality=inherit_confidentiality([rev_conf, cogs_conf, fopex_conf, vopex_conf], minimum="POST_CONSENT"),
    )

    # 7. debt_to_equity_ratio
    _, debt_val, debt_conf = _extract_money_field(pos.get("total_debt_inr"), "POST_CONSENT")
    _, eq_val, eq_conf = _extract_money_field(pos.get("shareholders_equity_inr"), "POST_CONSENT")
    if debt_val is None or eq_val is None:
        st_de, val_de = "INSUFFICIENT_INPUTS", None
    elif eq_val <= 0:
        st_de, val_de = "INVALID_INPUTS", None
    else:
        st_de, val_de = "COMPUTED", _round_str(debt_val / eq_val)
    metrics["debt_to_equity_ratio"] = _metric_result(
        status=st_de,
        value=val_de,
        unit="RATIO",
        measurement_period=as_of_date,
        assumptions=["Total Debt / Shareholders' Equity (zero/negative equity returns INVALID_INPUTS)"],
        source_inputs=["current_position.total_debt_inr", "current_position.shareholders_equity_inr"],
        confidentiality=inherit_confidentiality([debt_conf, eq_conf], minimum="POST_CONSENT"),
    )

    # 8. current_ratio
    _, ca_val, ca_conf = _extract_money_field(pos.get("current_assets_inr"), "POST_CONSENT")
    _, cl_val, cl_conf = _extract_money_field(pos.get("current_liabilities_inr"), "POST_CONSENT")
    if ca_val is None or cl_val is None:
        st_cr, val_cr = "INSUFFICIENT_INPUTS", None
    elif cl_val <= 0:
        st_cr, val_cr = "INVALID_INPUTS", None
    else:
        st_cr, val_cr = "COMPUTED", _round_str(ca_val / cl_val)
    metrics["current_ratio"] = _metric_result(
        status=st_cr,
        value=val_cr,
        unit="RATIO",
        measurement_period=as_of_date,
        assumptions=["Current Assets / Current Liabilities"],
        source_inputs=["current_position.current_assets_inr", "current_position.current_liabilities_inr"],
        confidentiality=inherit_confidentiality([ca_conf, cl_conf], minimum="POST_CONSENT"),
    )

    # 9. dscr
    sched = pos.get("scheduled_debt_repayments") or {}
    sched_status = str(sched.get("status") or ("PROVIDED" if sched else "NOT_AVAILABLE"))
    if sched_status == "NOT_APPLICABLE":
        st_dscr, val_dscr = "NOT_APPLICABLE", None
    else:
        prin = to_decimal(sched.get("principal_due_inr"))
        intr = to_decimal(sched.get("interest_due_inr"))
        cads = to_decimal(sched.get("cash_available_for_debt_service_inr"))
        if prin is None or intr is None or cads is None:
            st_dscr, val_dscr = "INSUFFICIENT_INPUTS", None
        elif (prin + intr) <= 0:
            st_dscr, val_dscr = "INVALID_INPUTS", None
        else:
            st_dscr, val_dscr = "COMPUTED", _round_str(cads / (prin + intr))
    metrics["dscr"] = _metric_result(
        status=st_dscr,
        value=val_dscr,
        unit="RATIO",
        measurement_period=str(sched.get("period") or "NEXT_12_MONTHS"),
        assumptions=["Cash Available for Debt Service / (Principal Due + Interest Due)"],
        source_inputs=[
            "scheduled_debt_repayments.cash_available_for_debt_service_inr",
            "scheduled_debt_repayments.principal_due_inr",
            "scheduled_debt_repayments.interest_due_inr",
        ],
        confidentiality="POST_CONSENT",
    )

    # 10-13. ROI, XIRR, Payback Period, NPV
    flows_raw = returns.get("projected_cash_flows") or []
    dated_flows: List[Tuple[date, Decimal]] = []
    for row in flows_raw:
        if not isinstance(row, dict):
            continue
        d = _parse_iso_date(row.get("date"))
        amt = to_decimal(row.get("amount_inr"))
        if d is not None and amt is not None:
            dated_flows.append((d, amt))

    init_outlay = to_decimal(returns.get("initial_investment_inr"))
    val_date = _parse_iso_date(returns.get("valuation_date"))
    if init_outlay is not None and init_outlay > 0 and val_date is not None:
        if not any(amt < 0 for _, amt in dated_flows):
            dated_flows = [(val_date, -init_outlay), *dated_flows]

    follow_on_raw = returns.get("additional_capital_obligations") or {}
    follow_on_active = bool(isinstance(follow_on_raw, dict) and follow_on_raw.get("has_obligations"))
    _, follow_on_amt, follow_on_conf = _extract_money_field(
        follow_on_raw.get("amount_inr") if isinstance(follow_on_raw, dict) else None,
        "AUTHORIZED_INVESTOR",
    )
    follow_on_date = _parse_iso_date(follow_on_raw.get("obligation_date")) if isinstance(follow_on_raw, dict) else None
    has_valid_follow_on = follow_on_active and follow_on_amt is not None and follow_on_amt > 0
    if has_valid_follow_on and follow_on_date is not None:
        assert follow_on_amt is not None
        dated_flows.append((follow_on_date, -follow_on_amt))

    dated_flows.sort(key=lambda pair: pair[0])
    outflows = sum((-amt for _, amt in dated_flows if amt < 0), _ZERO)
    inflows = sum((amt for _, amt in dated_flows if amt > 0), _ZERO)
    roi_outflows = outflows + (follow_on_amt if (has_valid_follow_on and follow_on_date is None and follow_on_amt is not None) else _ZERO)
    returns_conf = inherit_confidentiality(
        ["AUTHORIZED_INVESTOR", follow_on_conf] if has_valid_follow_on else ["AUTHORIZED_INVESTOR"]
    )
    sign_changes = _count_sign_changes(dated_flows)

    # 10. roi_pct
    if not dated_flows:
        st_roi, val_roi = "INSUFFICIENT_INPUTS", None
    elif roi_outflows <= 0:
        st_roi, val_roi = "INVALID_INPUTS", None
    else:
        st_roi, val_roi = "COMPUTED", _round_str(((inflows - roi_outflows) / roi_outflows) * _HUNDRED)
    roi_assumptions = ["(Total Cash Inflows - Total Outflows) / Total Outflows * 100"]
    if has_valid_follow_on:
        roi_assumptions.append("Includes follow-on capital obligation (#60) in total outflows.")
    metrics["roi_pct"] = _metric_result(
        status=st_roi,
        value=val_roi,
        unit="PERCENT",
        measurement_period="PROJECTION_HORIZON",
        assumptions=roi_assumptions,
        source_inputs=["returns.initial_investment_inr", "returns.projected_cash_flows[]"],
        confidentiality=returns_conf,
    )

    # 11. irr_xirr_pct
    xirr_val = compute_xirr(dated_flows) if len(dated_flows) >= 2 else None
    irr_assumptions = ["Exact dated XIRR solving sum(CF_i / (1 + r)^((d_i - d_0)/365)) = 0"]
    if sign_changes >= 2:
        irr_assumptions.append(f"Multiple cash-flow sign changes ({sign_changes}) detected: multiple XIRR roots may exist.")
    if has_valid_follow_on:
        irr_assumptions.append(
            "Includes dated follow-on capital obligation (#60)."
            if follow_on_date is not None
            else "Follow-on capital obligation (#60) is undated and excluded from XIRR timing."
        )
    if len(dated_flows) < 2:
        st_irr, val_irr = "INSUFFICIENT_INPUTS", None
    elif xirr_val is None:
        st_irr, val_irr = "INVALID_INPUTS", None
        irr_assumptions.append("Non-convergent XIRR across cash-flow schedule.")
    else:
        st_irr, val_irr = "COMPUTED", _round_str(xirr_val)
    metrics["irr_xirr_pct"] = _metric_result(
        status=st_irr,
        value=val_irr,
        unit="PERCENT",
        measurement_period="DATED_CASH_FLOWS",
        assumptions=irr_assumptions,
        source_inputs=["returns.initial_investment_inr", "returns.valuation_date", "returns.projected_cash_flows[]"],
        confidentiality=returns_conf,
    )

    # 12. payback_period_years
    if len(dated_flows) < 2:
        st_pb, val_pb = "INSUFFICIENT_INPUTS", None
    elif outflows <= 0:
        st_pb, val_pb = "INVALID_INPUTS", None
    else:
        cumulative = _ZERO
        prev_cum = _ZERO
        prev_date = dated_flows[0][0]
        t0 = dated_flows[0][0]
        payback_yrs: Optional[Decimal] = None
        for d, amt in dated_flows:
            prev_cum = cumulative
            cumulative += amt
            if prev_cum < 0 <= cumulative and amt > 0:
                fraction = (-prev_cum) / amt
                seg_years = Decimal(str((d - prev_date).days / 365.0))
                base_years = Decimal(str((prev_date - t0).days / 365.0))
                payback_yrs = base_years + fraction * seg_years
                break
            prev_date = d
        if payback_yrs is None:
            st_pb, val_pb = "INVALID_INPUTS", None
        else:
            st_pb, val_pb = "COMPUTED", _round_str(payback_yrs)
    pb_assumptions = ["Linear time-interpolated cumulative break-even across dated cash flows"]
    if has_valid_follow_on and follow_on_date is not None:
        pb_assumptions.append("Includes dated follow-on capital obligation (#60).")
    metrics["payback_period_years"] = _metric_result(
        status=st_pb,
        value=val_pb,
        unit="YEARS",
        measurement_period="PROJECTION_HORIZON",
        assumptions=pb_assumptions,
        source_inputs=["returns.initial_investment_inr", "returns.projected_cash_flows[]"],
        confidentiality=returns_conf,
    )

    # 13. npv_inr (strictly uses SUPP-04 discount_rate_pct, never offered yield!)
    disc_pct = to_decimal(returns.get("discount_rate_pct"))
    anchor = val_date or (dated_flows[0][0] if dated_flows else None)
    if disc_pct is None or not dated_flows or anchor is None:
        st_npv, val_npv = "INSUFFICIENT_INPUTS", None
    elif disc_pct <= Decimal("-100"):
        st_npv, val_npv = "INVALID_INPUTS", None
    else:
        r = float(disc_pct / _HUNDRED)
        npv_float = sum(float(amt) / ((1.0 + r) ** ((d - anchor).days / 365.0)) for d, amt in dated_flows)
        st_npv, val_npv = "COMPUTED", _round_str(Decimal(str(npv_float)))
    npv_assumptions = ["Discounted sum of dated cash flows using analytical hurdle discount_rate_pct"]
    if has_valid_follow_on and follow_on_date is not None:
        npv_assumptions.append("Includes dated follow-on capital obligation (#60).")
    metrics["npv_inr"] = _metric_result(
        status=st_npv,
        value=val_npv,
        unit="INR",
        measurement_period=str(anchor or "VALUATION_DATE"),
        assumptions=npv_assumptions,
        source_inputs=["returns.discount_rate_pct", "returns.projected_cash_flows[]"],
        confidentiality=returns_conf,
    )

    # 14. remaining_capital_requirement_inr
    cap_tgt = to_decimal(capital_target)
    _, sec_val, sec_conf = _extract_money_field(cap_val.get("capital_secured_inr"), "AUTHORIZED_INVESTOR")
    if cap_tgt is None or sec_val is None:
        st_rem, val_rem = "INSUFFICIENT_INPUTS", None
    elif cap_tgt < 0 or sec_val < 0 or sec_val > cap_tgt:
        st_rem, val_rem = "INVALID_INPUTS", None
    else:
        st_rem, val_rem = "COMPUTED", _round_str(cap_tgt - sec_val)
    metrics["remaining_capital_requirement_inr"] = _metric_result(
        status=st_rem,
        value=val_rem,
        unit="INR",
        measurement_period="CURRENT_ROUND",
        assumptions=["Total Capital Target (#51 round) minus Capital Already Secured (#51)"],
        source_inputs=["venture.capital_target", "capital_and_valuation.capital_secured_inr"],
        confidentiality=inherit_confidentiality([sec_conf], minimum="PUBLIC_SUMMARY"),
    )

    return {
        "schema_version": "2.0",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "metrics": metrics,
    }

from app.services.financial_metrics_service import (
    compute_all_financial_metrics,
    derive_capacity_utilization_pct,
    derive_experience_range,
    derive_product_revenue_shares,
    derive_unit_contribution_margin,
    inherit_confidentiality,
    reconcile_capital_allocation,
    reconcile_shareholders_equity,
    validate_growth_scenarios,
    validate_historical_interest_applicability,
)


def test_all_14_metrics_and_confidentiality_inheritance():
    result = compute_all_financial_metrics(
        capital_target="50000000",
        operating_track_record={
            "annual_financials": [
                {
                    "period": "FY23",
                    "period_type": "FULL_FY",
                    "period_end": "2023-03-31",
                    "revenue_inr": {"status": "PROVIDED", "value": "124000000.00"},
                },
                {
                    "period": "FY24",
                    "period_type": "FULL_FY",
                    "period_end": "2024-03-31",
                    "revenue_inr": {"status": "PROVIDED", "value": "142000000.00"},
                    "ebitda_inr": {"status": "PROVIDED", "value": "24000000.00"},
                    "net_profit_inr": {"status": "PROVIDED", "value": "14800000.00", "confidentiality": "POST_CONSENT"},
                    "direct_costs_inr": {"status": "PROVIDED", "value": "78000000.00", "confidentiality": "POST_CONSENT"},
                    "fixed_opex_inr": {"status": "PROVIDED", "value": "26000000.00", "confidentiality": "POST_CONSENT"},
                    "variable_opex_inr": {"status": "PROVIDED", "value": "14000000.00", "confidentiality": "POST_CONSENT"},
                },
            ],
            "current_position": {
                "as_of_date": "2024-09-30",
                "current_assets_inr": {"status": "PROVIDED", "value": "34000000.00", "confidentiality": "POST_CONSENT"},
                "current_liabilities_inr": {"status": "PROVIDED", "value": "19500000.00", "confidentiality": "POST_CONSENT"},
                "total_debt_inr": {"status": "PROVIDED", "value": "8500000.00", "confidentiality": "POST_CONSENT"},
                "shareholders_equity_inr": {"status": "PROVIDED", "value": "77000000.00", "confidentiality": "POST_CONSENT"},
                "scheduled_debt_repayments": {
                    "status": "PROVIDED",
                    "period": "NEXT_12_MONTHS",
                    "principal_due_inr": "2800000.00",
                    "interest_due_inr": "950000.00",
                    "cash_available_for_debt_service_inr": "19500000.00",
                },
            },
        },
        growth_plan={
            "growth_drivers": {
                "forecast_period_months": 24,
                "scenarios": {"base": {"projected_incremental_revenue_inr": "48000000.00"}},
            }
        },
        arrangement_details={
            "capital_and_valuation": {"capital_secured_inr": {"status": "PROVIDED", "value": "10000000.00"}},
            "returns": {
                "initial_investment_inr": "50000000.00",
                "valuation_date": "2026-01-01",
                "discount_rate_pct": "14.0",
                "projected_cash_flows": [
                    {"date": "2026-01-01", "amount_inr": "-50000000.00"},
                    {"date": "2027-01-01", "amount_inr": "12000000.00"},
                    {"date": "2028-01-01", "amount_inr": "16500000.00"},
                    {"date": "2030-01-01", "amount_inr": "65000000.00"},
                ],
            },
        },
    )["metrics"]

    assert result["revenue_growth_pct"]["status"] == "COMPUTED"
    assert result["revenue_growth_pct"]["value"] == "14.52"
    assert result["cagr_pct"]["status"] == "COMPUTED"
    assert result["growth_potential_pct"]["status"] == "COMPUTED"
    assert result["ebitda_margin_pct"]["status"] == "COMPUTED"
    assert result["net_profit_margin_pct"]["status"] == "COMPUTED"
    assert result["net_profit_margin_pct"]["confidentiality"] == "POST_CONSENT"
    assert result["break_even_revenue_inr"]["status"] == "COMPUTED"
    assert result["debt_to_equity_ratio"]["status"] == "COMPUTED"
    assert result["current_ratio"]["status"] == "COMPUTED"
    assert result["dscr"]["status"] == "COMPUTED"
    assert result["dscr"]["value"] == "5.20"
    assert result["roi_pct"]["status"] == "COMPUTED"
    assert result["irr_xirr_pct"]["status"] == "COMPUTED"
    assert result["payback_period_years"]["status"] == "COMPUTED"
    assert result["npv_inr"]["status"] == "COMPUTED"
    assert result["remaining_capital_requirement_inr"]["value"] == "40000000.00"


def test_invalid_and_insufficient_guards_and_validation_fixes():
    edge = compute_all_financial_metrics(
        capital_target="1000000",
        operating_track_record={
            "current_position": {
                "total_debt_inr": {"status": "PROVIDED", "value": "500000"},
                "shareholders_equity_inr": {"status": "PROVIDED", "value": "0"},
                "current_assets_inr": {"status": "PROVIDED", "value": "100000"},
                "current_liabilities_inr": {"status": "PROVIDED", "value": "0"},
                "scheduled_debt_repayments": {"status": "NOT_APPLICABLE"},
            }
        },
    )["metrics"]

    assert edge["debt_to_equity_ratio"]["status"] == "INVALID_INPUTS"
    assert edge["current_ratio"]["status"] == "INVALID_INPUTS"
    assert edge["dscr"]["status"] == "NOT_APPLICABLE"
    assert edge["irr_xirr_pct"]["status"] == "INSUFFICIENT_INPUTS"

    # Negative downside and scenario margin trade-offs allowed
    ok, err = validate_growth_scenarios(
        base={"projected_incremental_revenue_inr": "1000000", "projected_ebitda_margin_pct": "18"},
        optimistic={"projected_incremental_revenue_inr": "1800000", "projected_ebitda_margin_pct": "16"},
        downside={"projected_incremental_revenue_inr": "-250000", "projected_ebitda_margin_pct": "11"},
    )
    assert ok is True and err is None


def test_shared_golden_vectors_parity():
    """Verify backend Decimal calculations match the shared golden vectors file identically."""
    import json
    from pathlib import Path

    fixture_path = Path(__file__).parent / "fixtures" / "golden_financial_vectors.json"
    vectors = json.loads(fixture_path.read_text(encoding="utf-8"))
    assert len(vectors) >= 3

    for vec in vectors:
        inp = vec["inputs"]
        result = compute_all_financial_metrics(
            capital_target=inp.get("capital_target"),
            operating_track_record=inp.get("operating_track_record"),
            growth_plan=inp.get("growth_plan"),
            arrangement_details=inp.get("arrangement_details"),
        )["metrics"]

        for metric_key, expected_fields in vec["expected"].items():
            actual = result[metric_key]
            for field_name, expected_val in expected_fields.items():
                assert actual[field_name] == expected_val, (
                    f"{vec['name']}.{metric_key}.{field_name}: expected {expected_val!r}, got {actual[field_name]!r}"
                )


    # Current zero debt never auto-allows historical interest N/A
    ok_int, _ = validate_historical_interest_applicability("NOT_APPLICABLE", "Paid off prior debt", True)
    assert ok_int is False

    # Contingency cannot be double-counted
    alloc = reconcile_capital_allocation(1000000, [{"item": "Contingency Buffer", "amount_inr": 100000}], 100000)
    assert alloc["valid"] is False

    # Structural derivations
    assert derive_experience_range(8) == "6-10 yrs"
    assert derive_unit_contribution_margin(500, 300, 10)["value"] == "150.00"
    assert derive_capacity_utilization_pct(62, 100)["value"] == "62.00"
    assert len(derive_product_revenue_shares([{"annual_revenue_inr": "60"}, {"annual_revenue_inr": "40"}])) == 2


def test_expanded_edge_cases_xirr_period_mix_and_follow_on():
    """Verify period mismatch warnings, multiple cash-flow sign changes, non-convergent XIRR, and #60 obligations."""
    res_mix = compute_all_financial_metrics(
        capital_target="2000000",
        operating_track_record={
            "annual_financials": [
                {
                    "period": "FY24",
                    "period_type": "FULL_FY",
                    "period_end": "2024-03-31",
                    "revenue_inr": {"status": "PROVIDED", "value": "1000000"},
                },
                {
                    "period": "FY25",
                    "period_type": "FULL_FY",
                    "period_end": "2025-03-31",
                    "data_classification": "PROJECTION",
                    "revenue_inr": {"status": "PROVIDED", "value": "1500000"},
                },
            ]
        },
        arrangement_details={
            "returns": {
                "projected_cash_flows": [
                    {"date": "2026-01-01", "amount_inr": -1000000},
                    {"date": "2027-01-01", "amount_inr": 3000000},
                    {"date": "2028-01-01", "amount_inr": -2500000},
                    {"date": "2029-01-01", "amount_inr": 1000000},
                ]
            }
        },
    )["metrics"]
    assert "inconsistent reporting period" in " ".join(res_mix["revenue_growth_pct"]["assumptions"]).lower()
    assert res_mix["cagr_pct"]["status"] == "INSUFFICIENT_INPUTS"
    assert "multiple cash-flow sign changes" in " ".join(res_mix["irr_xirr_pct"]["assumptions"]).lower()

    # Genuinely non-convergent mixed-sign series (1000 - 1900x + 1000x^2 > 0 for all x) must return INVALID_INPUTS safely
    divergent = compute_all_financial_metrics(
        capital_target="1000000",
        arrangement_details={
            "returns": {
                "projected_cash_flows": [
                    {"date": "2026-01-01", "amount_inr": 1000},
                    {"date": "2027-01-01", "amount_inr": -1900},
                    {"date": "2028-01-01", "amount_inr": 1000},
                ]
            }
        },
    )["metrics"]
    assert divergent["irr_xirr_pct"]["status"] == "INVALID_INPUTS"
    assert any("non-convergent" in a.lower() for a in divergent["irr_xirr_pct"]["assumptions"])
    assert reconcile_shareholders_equity(1000, 400, 550)["reconciles"] is False
    assert inherit_confidentiality(["PUBLIC_SUMMARY", "RESTRICTED_REVIEWER"]) == "RESTRICTED_REVIEWER"

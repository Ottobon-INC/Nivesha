# Nivesha Ventures — Shared Integration Contracts, JSON Schemas & Dependency Register

**Version:** `1.0.0-draft` (For Poorvisha ↔ Teja Mutual Sign-Off Prior to Phase 1)  
**Date:** `2026-12-02`  
**Owner Split Confirmed:**
- **Poorvisha (Founder Side):** Authentication, Founder workflows, Venture management (`ventures.py`, `onboarding.py`), Database models/migrations (`models.py`, `supabase_schema.sql`), Consent (`connections.py`), and Messaging (`messages.py`).
- **Teja (Investor Side):** Investor workflows (`investors.py`), Matching (`matching_service.py`, `matches.py`), Appointments (`appointments.py`), Reviewer MatchCase operations, Shared AI (`ai_service.py`, `ChatbotWidget.tsx`), Shared API client (`api.ts`), `App.tsx`, and Shared Frontend Types (`types.ts`).

**Code Baseline Constraint:** Preserve working functionality, correct unsafe legacy behavior rather than keeping insecure fallbacks, and apply zero PDP or DB schema changes without separate explicit approval.

---

## 1. Consolidated Common Dependency Register (`DEP-01`..`DEP-14`)

*(Consolidated directly from Poorvisha's Handoff Report and Teja's Daily Handoff)*

| ID | Owner (Provider) | Consumer | Scope / Files | Contract Decision Required | Target Gate |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DEP-01** | Poorvisha | Teja | `POST /api/ventures` (`ventures.py`, `schemas.py`) | Persist all founder-controlled JSON fields (`proposed_arrangement`, `arrangement_details`, `operating_track_record`, `growth_plan`, `continuity_plan`, `missing_information`, `venture_story`, `custom_answers`); never accept founder `due_diligence_findings` or `VERIFIED`. | Week 1 |
| **DEP-02** | Poorvisha | Teja | Canonical Taxonomy (`schemas.py`, `FounderGuidedJourney.tsx`, `FounderDashboard.tsx`, `matching_service.py`) | Standardize `6` industry keys, `5` arrangement keys, `tenure_months`, stage labels, `investor_involvement_pref`, `update_cadence`, and explicit open status on missing DD categories; exclude `VerificationStatus.DRAFT` ventures from Investor discovery. | Week 1 |
| **DEP-03** | Poorvisha | Teja | 77-Field Structured Venture JSON + 14 Calculated Metrics (`schemas.py`, `financial_metrics_service.py`) | Versioned JSON envelopes (`schema_version: "2.0"`) inside existing `Venture` columns + read-only `calculated_metrics` (`Decimal`-safe) in `VentureDetailResponse`. | Week 2 |
| **DEP-04** | Poorvisha | Teja | Evidence Separation (`custom_answers.founder_evidence` vs. `due_diligence_findings`) | Founders write ONLY to `custom_answers.founder_evidence.claims[]` with `confidentiality_level`; `due_diligence_findings` is strictly `REVIEWER`-only (`FOUNDER` writes rejected/stripped). | Week 1 |
| **DEP-05** | Poorvisha → Teja hook | Teja | Version Bump & Match Recomputation (`ventures.py`, `onboarding.py`, `matching_service.py`) | Poorvisha increments `venture.version`, invalidates stale verification, and calls Teja's `recompute_matches_for_venture(db, v)` on Venture create/update and onboarding submit. | Week 1–2 |
| **DEP-06** | Poorvisha | Teja | Authentication & Security (`auth.py`, `schemas.py`, `main.py`) | HMAC-SHA256 verification on local Bearer tokens (`JWT_SECRET` required), remove `password123`/`Password123!` swap, block `REVIEWER` signup (`403`), restrict CORS, gate `/api/dev/reset` & demo seeding to `development`. | Week 1 |
| **DEP-07** | Poorvisha | Teja | Mutual Consent & Messaging (`connections.py`, `messages.py`) | Restore `REQUESTED -> CONNECTED` requiring `investor_consent && founder_consent && reviewer_approved` (`reviewer_approved DEFAULT FALSE`); `POST /messages` returns `403` for `REQUESTED`/`DECLINED`. | Week 1 |
| **DEP-08** | Poorvisha (+ Teja `requirements.txt`) | Both | DB Readiness (`models.py`, `supabase_schema.sql`, `main.py`) | Pull Teja's `backend/requirements.txt` (`psycopg[binary]`), prepare migration proposal (`reviewer_approved DEFAULT FALSE`, `UniqueConstraint(venture_id, mandate_id)` after `seed_data.py` dedup, RLS on all 10 tables). Zero schema changes executed without approval. | Week 1 |
| **DEP-09** | Teja | Poorvisha | `frontend/src/shared/api.ts` | Stop catching HTTP `4xx`/`5xx` into offline mock fallbacks (`SEED_VENTURES`, fake tokens, invalid `'PENDING_FOUNDER_REVIEW'`); configure `VITE_API_BASE_URL`. | Week 1 |
| **DEP-10** | Teja | Poorvisha | `frontend/src/App.tsx`, `api.ts` | Clear user-scoped React state/refs and `localStorage` (`nv_token`, `nv_user`, `nv_mandate`) on logout/account switch + optional URL routing (`?venture=<id>`). | Week 1–2 |
| **DEP-11** | Teja | Poorvisha | `matching_service.py`, `matches.py`, `investors.py`, `schemas.py` | Fix `PATCH /api/mandates/me` 422 (`firm_name` optional), provide `recompute_matches_for_venture`, reset `APPROVED_FOR_FACILITATION` on `venture.version` drift, fix Dimension 6 (`tenure_months`) & `missing_information` trigger. | Week 1–2 |
| **DEP-12** | Teja | Poorvisha | `ai_service.py`, `ChatbotWidget.tsx`, `App.tsx` | Merge/reconcile `Poori`'s `5` uncommitted Copilot diffs; read `custom_answers.founder_evidence`, structured 77 fields & `calculated_metrics`; enforce `confidentiality_level` & pre-consent redaction (preventing indirect metric leakage). | Week 2 |
| **DEP-13** | Teja | Poorvisha | RBAC on Investor/Match/Appointment Endpoints (`investors.py`, `matches.py`, `appointments.py`) | Enforce `403` guards on `GET /mandates`, `GET /matches/{id}`, `PATCH /matches/{id}/review` (`REVIEWER` only), `PATCH /appointments/{id}/status` (`REVIEWER` only), and validate `match_case_id` + `investor_id`. | Week 1 |
| **DEP-14** | Teja + Poorvisha | Both | `frontend/src/shared/types.ts`, `backend/tests/test_api.py` | Sync TS types with `schemas.py` contracts (`Section 2`) and run combined `pytest` + `oxlint` + `tsc --noEmit` + `vite build` CI checks. | Week 2 |

---

## 2. Exact JSON Schemas (All 77 Venture Fields, Evidence, Components, Calculations, Applicability & Confidentiality)

### 2.1 Shared Wrapper Primitives (Applicability & Confidentiality)

Every governed structured field uses a typed field envelope (`FieldEntry`) so **missing values are never coerced to `0`** and **`NOT_APPLICABLE` cannot bypass mandatory requirements**:

```json
{
  "$defs": {
    "ApplicabilityStatus": {
      "type": "string",
      "enum": ["PROVIDED", "NOT_APPLICABLE", "NOT_AVAILABLE", "PENDING_EVIDENCE"]
    },
    "ConfidentialityLevel": {
      "type": "string",
      "enum": ["PUBLIC_SUMMARY", "AUTHORIZED_INVESTOR", "POST_CONSENT", "RESTRICTED_REVIEWER"]
    },
    "DataClassification": {
      "type": "string",
      "enum": ["HISTORICAL", "ESTIMATE", "PROJECTION"]
    },
    "MoneyINRField": {
      "type": "object",
      "required": ["status"],
      "properties": {
        "status": { "$ref": "#/$defs/ApplicabilityStatus" },
        "value": { "type": ["number", "string", "null"], "description": "Decimal-validated INR amount when status == PROVIDED; MUST be null otherwise" },
        "na_reason": { "type": ["string", "null"], "description": "Required (>=10 chars) when status == NOT_APPLICABLE on an N/A-eligible field" },
        "confidentiality": { "$ref": "#/$defs/ConfidentialityLevel", "default": "AUTHORIZED_INVESTOR" }
      }
    }
  }
}
```

#### Field-Level `NOT_APPLICABLE` Policy Matrix
- **Allowed `NOT_APPLICABLE` (requires explicit `na_reason`):** Historical revenue/EBITDA/OPEX (`#7–#18`) *only when `stage == PRE_REVENUE_PROJECT`*; existing debt/interest/scheduled debt repayments (`#15, #24, #29`) *only when zero borrowings confirmed*; dividend policy *for debt/revenue-share only*; collateral details *only when `arrangement` explicitly declares `UNSECURED`*; contingent liabilities/legal disputes *only when explicit "None" confirmed*; additional capital obligations (`#60`).
- **Forbidden `NOT_APPLICABLE` (`422` if submitted for `UNDER_REVIEW`):** Capital allocation (`#54`), active investment arrangement terms & `funding_components[]`, growth assumptions supporting any stated projection (`#47`), mandatory buyout/equity valuation when Equity/Buyout is active, personal capital invested (`#3`), current ownership % (`#4`), risk mitigation (`#65`), supporting evidence classification (`#76`) and confidentiality (`#77`).

---

### 2.2 Venture JSON Columns Mapping (77 Core Fields + 5 Arrangements + 6 Industries)

#### A. `Venture.continuity_plan` — Group A: Founder & Management (`#1–#6`)
```json
{
  "schema_version": "2.0",
  "founder_governance": {
    "industry_experience_years": { "status": "PROVIDED", "value": 12 },
    "execution_history": {
      "status": "PROVIDED",
      "items": [
        {
          "project_or_business": "Apex CNC Unit 1",
          "role": "Managing Partner",
          "period": "2018-2024",
          "outcome_summary": "Scaled to ₹4.2 Cr annual revenue",
          "similarity_to_current_venture": "Same aerospace machining customer base"
        }
      ]
    },
    "personal_capital_invested_inr": { "status": "PROVIDED", "value": "8500000.00", "confidentiality": "AUTHORIZED_INVESTOR" },
    "founder_ownership_pct": { "status": "PROVIDED", "value": "76.50" },
    "management_team": {
      "status": "PROVIDED",
      "members": [
        { "name": "Dr. Hariprasad Varma", "role": "Medical Director", "responsibilities": "Clinical oversight & surgical dept lead", "full_time": true }
      ]
    },
    "succession_plan": {
      "status": "PROVIDED",
      "interim_operator": "Chief Operating Surgeon (8 yrs tenure)",
      "continuity_protocol": "Board-approved signatory succession & key-man cover",
      "transition_horizon_months": 6
    }
  }
}
```

#### B & C. `Venture.operating_track_record` — Historical Financials (`#7–#18`) & Current Position (`#19–#30`)
*(Retains existing flat legacy keys at root if present during transition; structured data lives under `annual_financials` & `current_position`.)*
```json
{
  "schema_version": "2.0",
  "confidentiality": "AUTHORIZED_INVESTOR",
  "annual_financials": [
    {
      "period": "FY24",
      "period_type": "FULL_FY",
      "period_start": "2023-04-01",
      "period_end": "2024-03-31",
      "is_latest_period": false,
      "data_classification": "HISTORICAL",
      "revenue_inr": { "status": "PROVIDED", "value": "142000000.00" },
      "ebitda_inr": { "status": "PROVIDED", "value": "24000000.00" },
      "net_profit_inr": { "status": "PROVIDED", "value": "14800000.00" },
      "direct_costs_inr": { "status": "PROVIDED", "value": "78000000.00" },
      "fixed_opex_inr": { "status": "PROVIDED", "value": "26000000.00" },
      "variable_opex_inr": { "status": "PROVIDED", "value": "14000000.00" },
      "operating_cash_flow_inr": { "status": "PROVIDED", "value": "21500000.00" },
      "interest_expense_inr": { "status": "PROVIDED", "value": "1100000.00" },
      "depreciation_amortization_inr": { "status": "PROVIDED", "value": "4200000.00" },
      "tax_expense_inr": { "status": "PROVIDED", "value": "3900000.00" },
      "capex_inr": { "status": "PROVIDED", "value": "6500000.00" }
    }
  ],
  "current_position": {
    "as_of_date": "2024-09-30",
    "confidentiality": "POST_CONSENT",
    "cash_balance_inr": { "status": "PROVIDED", "value": "9200000.00" },
    "total_assets_inr": { "status": "PROVIDED", "value": "115000000.00" },
    "total_liabilities_inr": { "status": "PROVIDED", "value": "38000000.00" },
    "current_assets_inr": { "status": "PROVIDED", "value": "34000000.00" },
    "current_liabilities_inr": { "status": "PROVIDED", "value": "19500000.00" },
    "total_debt_inr": { "status": "PROVIDED", "value": "8500000.00" },
    "shareholders_equity_inr": { "status": "PROVIDED", "value": "77000000.00" },
    "accounts_receivable_inr": { "status": "PROVIDED", "value": "12800000.00" },
    "accounts_payable_inr": { "status": "PROVIDED", "value": "7400000.00" },
    "working_capital_requirement_inr": { "status": "PROVIDED", "value": "11000000.00" },
    "scheduled_debt_repayments": {
      "status": "PROVIDED",
      "period": "NEXT_12_MONTHS",
      "principal_due_inr": "2800000.00",
      "interest_due_inr": "950000.00",
      "cash_available_for_debt_service_inr": "19500000.00"
    },
    "contingent_liabilities": {
      "status": "PROVIDED",
      "total_amount_inr": "0.00",
      "items": []
    }
  }
}
```

#### D & E. `Venture.growth_plan` — Market & Business Model (`#31–#36`) & Growth Potential (`#37–#50`)
```json
{
  "schema_version": "2.0",
  "market_model": {
    "revenue_breakdown": [
      { "product_or_service": "Surgical In-Patient Care", "revenue_share_pct": "62.0", "annual_revenue_inr": "88040000.00" }
    ],
    "customer_concentration": {
      "top_customer_pct": "14.5",
      "top_five_customers_pct": "42.0",
      "concentration_note": "Spread across CGHS, Star Health & 18 TPAs"
    },
    "estimated_market_demand": {
      "serviceable_demand_inr": "450000000.00",
      "target_catchment": "Mysuru & Mandya cardiac referral corridor",
      "demand_rationale": "Patients currently travel 140 km for cath-lab interventions"
    },
    "major_competitors": [
      { "name": "Apollo BGS Mysuru", "differentiator": "Lower wait time and regional CGHS empanelment" }
    ],
    "competitive_advantages": ["NABH valid to Nov 2027", "8-year surgical track record", "18 TPA panels"],
    "research_sources_and_date": {
      "sources": ["Internal OPD Referral Log FY24", "District Health Capacity Assessment"],
      "assessment_date": "2024-08-15"
    }
  },
  "growth_drivers": {
    "forecast_period_months": 24,
    "baseline_annual_revenue_inr": "142000000.00",
    "current_volume": { "metric_label": "Annual inpatient surgical admissions", "value": "5800", "unit": "admissions/yr" },
    "projected_volume": { "value": "7450", "unit": "admissions/yr" },
    "current_arpu_inr": { "status": "PROVIDED", "value": "24482.76" },
    "projected_arpu_inr": { "status": "PROVIDED", "value": "25500.00" },
    "current_capacity": "120 operational beds (72% occupancy)",
    "projected_capacity": "120 beds + Digital Cath Lab (82% target occupancy)",
    "variable_cost_per_unit_inr": { "status": "PROVIDED", "value": "12100.00" },
    "additional_fixed_opex_inr": { "status": "PROVIDED", "value": "9600000.00" },
    "additional_working_capital_inr": { "status": "PROVIDED", "value": "4500000.00" },
    "implementation_timeline": "Q1–Q2 installation & AERB commissioning",
    "ramp_up_period_months": 6,
    "assumptions": [
      "Assumes 180 cath-lab procedures/month by Month 9 post-commissioning",
      "Contribution margin derived from historical surgical consumable ratios"
    ],
    "scenarios": {
      "base": { "projected_incremental_revenue_inr": "48000000.00", "projected_ebitda_margin_pct": "19.5", "key_assumption": "82% bed occupancy by Month 12" },
      "optimistic": { "projected_incremental_revenue_inr": "64000000.00", "projected_ebitda_margin_pct": "22.0", "key_assumption": "Emergency cardiac TPA volume +25%" },
      "downside": { "projected_incremental_revenue_inr": "24000000.00", "projected_ebitda_margin_pct": "14.0", "key_assumption": "4-month Mysuru pollution clearance delay" }
    }
  }
}
```

#### F & G + 5 Arrangement Blocks (`Venture.arrangement_details`) — Capital/Valuation (`#51–#57`), Returns (`#58–#62`) & `funding_components[]`
```json
{
  "schema_version": "2.0",
  "primary_arrangement": "PARTIAL_EQUITY_BUYOUT",
  "tenure_months": 48,
  "expected_holding_period_months": 48,
  "funding_components": [
    {
      "component_id": "comp-1",
      "type": "SECONDARY_BUYOUT",
      "amount_inr": "35000000.00",
      "return_or_terms_summary": "Acquires 50% stake from retiring co-founder Dr. K.S. Rao",
      "payment_priority": 1,
      "conversion_conditions": null
    },
    {
      "component_id": "comp-2",
      "type": "PRIMARY_CAPITAL",
      "amount_inr": "15000000.00",
      "return_or_terms_summary": "Injected into hospital treasury for GE Innova Digital Cath Lab",
      "payment_priority": 1,
      "conversion_conditions": null
    }
  ],
  "capital_and_valuation": {
    "capital_secured_inr": { "status": "PROVIDED", "value": "0.00" },
    "min_viable_funding_inr": { "status": "PROVIDED", "value": "42000000.00" },
    "partial_funding_strategy": "Secondary buyout completes at ₹3.5 Cr; Cath Lab financed via Siemens deferred equipment lease",
    "capital_allocation": [
      { "item": "Retiring Partner Equity Purchase (50%)", "amount_inr": "35000000.00", "category": "BUYOUT" },
      { "item": "Digital Cath Lab Capex", "amount_inr": "13500000.00", "category": "CAPEX" }
    ],
    "contingency_allocation_inr": { "status": "PROVIDED", "value": "1500000.00" },
    "deployment_timeline": "35 days post-closing SPA execution; 90 days Cath Lab installation",
    "deployment_milestones": [
      { "milestone": "SPA Closing & Share Transfer", "target_date": "2026-02-01", "amount_inr": "35000000.00" },
      { "milestone": "Cath Lab Delivery & Commissioning", "target_date": "2026-04-15", "amount_inr": "15000000.00" }
    ]
  },
  "returns": {
    "initial_investment_inr": "50000000.00",
    "valuation_date": "2026-01-01",
    "discount_rate_pct": "14.0",
    "projected_cash_flows": [
      { "date": "2026-01-01", "amount_inr": "-50000000.00", "cash_flow_type": "OUTFLOW" },
      { "date": "2027-01-01", "amount_inr": "12000000.00", "cash_flow_type": "DIVIDEND" },
      { "date": "2028-01-01", "amount_inr": "16500000.00", "cash_flow_type": "DIVIDEND" },
      { "date": "2030-01-01", "amount_inr": "65000000.00", "cash_flow_type": "EXIT_PROCEEDS" }
    ],
    "additional_capital_obligations": { "status": "NOT_APPLICABLE", "na_reason": "No mandatory follow-on capital calls beyond initial ₹5 Cr" },
    "return_assumptions": "Based on 50% share of audited distributable profits + Year 4 buyout/recapitalization",
    "expected_payment_sources": ["Operating cash flow dividends", "Secondary equity recapitalization"]
  },
  "arrangement_specific": {
    "debt": null,
    "equity": null,
    "revenue_share": null,
    "partial_buyout": {
      "existing_shareholder_ownership": "Dr. H. Varma 50%, Dr. K.S. Rao 50%",
      "reason_for_exit": "Partner retirement",
      "transaction_valuation_inr": "100000000.00",
      "valuation_methodology": "1.4x FY24 audited revenue (₹14.2 Cr)",
      "post_buyout_ownership": "Incoming Investor 50%, Dr. H. Varma 50%",
      "liabilities_assumed": "₹85 Lakhs Siemens medical equipment lease",
      "management_transition": "Dr. Varma continues as Medical Director under 5-year lock-in"
    },
    "hybrid": null
  }
}
```
*(Allowed `funding_components[].type` enum: `SECURED_DEBT`, `UNSECURED_DEBT`, `GROWTH_EQUITY`, `SECONDARY_BUYOUT`, `PRIMARY_CAPITAL`, `REVENUE_SHARE`, `PROJECT_FINANCE`, `CONVERTIBLE_NOTE`.)*  
*(Each of the 5 `arrangement_specific` sub-objects matches the exact required fields from the framework: Debt = repayment schedule, repayment source, collateral ownership & valuation, default conditions, priority; Equity = valuation methodology, calculation inputs, pre/post shareholding, dividend policy, dilution conditions, exit terms; Revenue Share = eligible revenue definition, formula, distribution schedule, termination conditions; Partial Buyout = above; Hybrid = component terms, payment priority & conversion conditions.)*

#### H. `Venture.venture_story` — Existing 10 Sections + Risk, Governance & Exit (`#63–#72`)
```json
{
  "schema_version": "2.0",
  "venture_overview": "...",
  "current_position": "...",
  "opportunity": "...",
  "capital_requirement": "...",
  "use_of_capital": "...",
  "investment_proposal": "...",
  "execution_capability": "...",
  "risks_and_dependencies": "...",
  "investor_participation": "...",
  "evidence_and_next_steps": "...",
  "custom_sections": [],
  "governance_risk_exit": {
    "risk_register": [
      {
        "risk_title": "Specialty Doctor Attrition",
        "financial_impact_inr": { "status": "PROVIDED", "value": "8000000.00" },
        "likelihood": "MEDIUM",
        "assessment_basis": "Historical consultant turnover over 3 years",
        "mitigation_plan": "3-year retention incentives and 2 full-time cardiology backups"
      }
    ],
    "legal_disputes": { "status": "PROVIDED", "has_active_disputes": false, "summary": "No pending litigation; ₹10 Cr medical indemnity active" },
    "pending_regulatory_approvals": [
      { "authority": "Karnataka State Pollution Control Board", "approval_name": "Biomedical waste clearance for Mysuru wing", "status": "PENDING_RENEWAL", "expected_date": "2026-03-01" }
    ],
    "investor_reporting_frequency": "MONTHLY_MIS_QUARTERLY_AUDIT",
    "info_access_rights": "Quarterly financial statements, bank reconciliations, and co-signing >₹10L capex",
    "dispute_resolution_mechanism": "Arbitration in Bengaluru under Arbitration & Conciliation Act, 1996",
    "proposed_exit_mechanism": "Promoter buyback option or strategic hospital chain acquisition at Year 4",
    "exit_conditions_and_dependencies": "Subject to audited EBITDA multiple >= 6x or promoter liquidity event"
  }
}
```

#### I + 6 Industry Blocks (`Venture.custom_answers`) — Evidence Separation (`#73–#77`)
**CRITICAL SECURITY RULE:** Founders may ONLY submit evidence to `custom_answers.founder_evidence.claims[]`. `Venture.due_diligence_findings` is **100% Reviewer-only** (`POST` / `PATCH` by `FOUNDER` rejects/ignores `due_diligence_findings`).

```json
{
  "schema_version": "2.0",
  "founder_evidence": {
    "claims": [
      {
        "claim_id": "clm-01",
        "claim_key": "fy24_audited_revenue",
        "section": "current_position",
        "evidence_ref": "AUD-FY24-CA-SIGNED",
        "source": "Independent CA Audited Financial Statements FY24",
        "reporting_period": "FY2023-24",
        "data_classification": "HISTORICAL",
        "confidentiality_level": "AUTHORIZED_INVESTOR",
        "submission_status": "SUBMITTED"
      }
    ]
  },
  "industry_metrics": {
    "sector_key": "HEALTHCARE",
    "healthcare": {
      "procedure_volumes": "5,800 surgeries/yr",
      "revenue_per_procedure_inr": "24482.76",
      "department_wise_performance": "Orthopaedics 38%, General Surgery 34%, Cardiac/ICU 28%",
      "insurance_receivables_inr": "12800000.00",
      "expansion_operating_costs_inr": "9600000.00"
    },
    "film_production": null,
    "manufacturing": null,
    "restaurants": null,
    "logistics": null,
    "real_estate": null
  }
}
```
*(System-controlled verification inside Reviewer-only `due_diligence_findings` stores `{ status, finding, verified_by_reviewer_id, verified_at, linked_claim_ids[] }`; material Founder edits mark affected `due_diligence_findings` stale requiring re-verification.)*

---

### 2.3 Output Contract for the 14 Derived Calculations (`VentureDetailResponse.calculated_metrics`)

All 14 metrics are computed server-side using `Decimal` arithmetic (never entered by founders) and returned read-only:

```json
{
  "schema_version": "2.0",
  "generated_at": "2026-12-02T15:15:00Z",
  "metrics": {
    "revenue_growth_pct": {
      "status": "COMPUTED",
      "value": "14.52",
      "unit": "PERCENT",
      "formula_version": "v1.0",
      "measurement_period": "FY23 -> FY24",
      "assumptions": ["(Latest FY revenue - Prior FY revenue) / Prior FY revenue * 100"],
      "source_inputs": ["annual_financials[FY23].revenue_inr", "annual_financials[FY24].revenue_inr"],
      "confidentiality": "AUTHORIZED_INVESTOR"
    },
    "dscr": {
      "status": "COMPUTED",
      "value": "5.20",
      "unit": "RATIO",
      "formula_version": "v1.0",
      "measurement_period": "NEXT_12_MONTHS",
      "assumptions": ["cash_available_for_debt_service / (principal_due + interest_due)"],
      "source_inputs": ["scheduled_debt_repayments.cash_available_for_debt_service_inr", "principal_due_inr", "interest_due_inr"],
      "confidentiality": "POST_CONSENT"
    },
    "debt_to_equity_ratio": {
      "status": "INVALID_INPUTS",
      "value": null,
      "unit": "RATIO",
      "formula_version": "v1.0",
      "measurement_period": "2024-09-30",
      "assumptions": ["Zero or negative shareholders_equity cannot produce positive leverage ratio"],
      "source_inputs": ["current_position.total_debt_inr", "current_position.shareholders_equity_inr"],
      "confidentiality": "POST_CONSENT"
    }
  }
}
```
- **Allowed `status` values:** `COMPUTED`, `INSUFFICIENT_INPUTS`, `INVALID_INPUTS` *(e.g. zero/negative equity or non-convergent XIRR)*, `NOT_APPLICABLE`.
- **Canonical 14 metric keys:** `revenue_growth_pct`, `cagr_pct`, `growth_potential_pct`, `ebitda_margin_pct`, `net_profit_margin_pct`, `break_even_revenue_inr`, `debt_to_equity_ratio`, `current_ratio`, `dscr`, `roi_pct`, `irr_xirr_pct`, `payback_period_years`, `npv_inr`, `remaining_capital_requirement_inr`.
- **AI Privacy Rule for Teja (`ai_service.py`):** If any `source_inputs` come from `POST_CONSENT` / `RESTRICTED_REVIEWER` records (e.g., balance sheet / net profit) and the caller is an unconnected Investor, redact both raw values and derived ratios (`net_profit_margin_pct`, `dscr`, `debt_to_equity_ratio`, `current_ratio`)!

---

## 3. Proposed Authentication, Consent, Connection & Messaging API Contracts

### 3.1 Authentication & Environment Protection (`auth.py`, `main.py`)
- **`POST /api/auth/register`:**
  - `role` restricted strictly to `INVESTOR` or `FOUNDER`. Submitting `REVIEWER` returns **`403 Forbidden`**.
  - Response `201/200`: `{ "access_token": "<hmac_or_supabase_jwt>", "token_type": "bearer", "user": UserResponse }`.
- **`POST /api/auth/login`:**
  - Validates against Supabase Auth or exact bcrypt hash (`password123` / `Password123!` interchangeability removed). Invalid password always returns **`401 Unauthorized`**.
- **Bearer Token Verification (`get_current_user`):**
  - Verifies HMAC-SHA256 signature on local tokens using mandatory `JWT_SECRET` (no hardcoded literal secret in production) and checks `exp`. Forged, tampered, or expired tokens return **`401 Unauthorized`**.
- **`POST /api/dev/reset` & Startup Seeding (`main.py`):**
  - When `ENVIRONMENT != "development"`, `POST /api/dev/reset` returns **`403 Forbidden`** (and requires `REVIEWER` auth even in dev), and startup `seed_database()` does not execute automatically in production.

### 3.2 Consent & Connection API Contract (`connections.py`)
- **`POST /api/connections/request`** (`ConnectionRequestPayload: { venture_id, request_note? }`):
  - **Preconditions:** Caller is authenticated `INVESTOR` (or `FOUNDER`/`REVIEWER` with valid target). Rejects `DRAFT` ventures (`404`/`400`) and duplicate active (`REQUESTED` / `CONNECTED`) pairs (`409` or returns existing `REQUESTED` safely without overwriting).
  - **Initial State Created:** `status = "REQUESTED"`, `investor_consent = True`, `founder_consent = False`, `reviewer_approved = False` (no longer auto-connected!).
  - **Response:** `ConnectionResponse` (explicitly includes `reviewer_approved: bool`).
- **`POST /api/connections/{id}/consent`** (`ConsentPayload: { consent: bool }`):
  - **Permissions:** Only participating `FOUNDER` (sets `founder_consent`), participating `INVESTOR` (sets `investor_consent`), or `REVIEWER` (sets `reviewer_approved`, **requires mutual agreement on whether Reviewer uses this endpoint or a dedicated `/connections/{id}/review` endpoint**). Unauthorized caller returns **`403 Forbidden`**.
  - **Transitions:**
    - If `consent == False`: `status = "DECLINED"` (terminal for direct chat unless a fresh request is permitted by policy).
    - If `consent == True`: transitions to `status = "CONNECTED"` (setting `connected_at`) **ONLY IF** `investor_consent && founder_consent && reviewer_approved`. Otherwise status remains `REQUESTED`.
- **Optional Future Revocation / Audit Proposal (Separate DB Approval Required):** Revoking an active `CONNECTED` channel currently cannot set a distinct `REVOKED` status without either setting `DECLINED` or adding `REVOKED` to PostgreSQL `connectionstatus` enum (`requires migration approval`).

### 3.3 Direct Messaging API Contract (`messages.py`)
- **`GET /api/connections/{id}/messages`:**
  - Allowed only for participating `FOUNDER`, participating `INVESTOR`, or `REVIEWER` (`403` for all others; marks opposite participant's unread messages `is_read = True`).
- **`POST /api/connections/{id}/messages`** (`MessageSendPayload: { content: str }` with `min_length=1` after `.strip()`):
  - **Permissions:** Only participating `FOUNDER` or `INVESTOR` (`REVIEWER` cannot post DMs → `403`).
  - **Hard State Gate:** `if conn.status != ConnectionStatus.CONNECTED` (or `not (conn.investor_consent and conn.founder_consent and conn.reviewer_approved)`): returns **`403 Forbidden`** (`"Direct messaging unlocks only after mutual consent and reviewer approval."`). Never mutates `REQUESTED` or `DECLINED` into `CONNECTED`.

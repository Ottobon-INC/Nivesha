# Nivesha Ventures — Universal PDP Final Contract Proposal

> **Scope:** Authoritative data contract reconciliation covering conflicting JSON paths, Funding & *My Money* accuracy rules, 3-stage Honesty & Submission gates, and v1.0-to-v2.0 legacy presentation rules.  
> **Status:** Read-Only Contract Proposal — Pending joint sign-off between **Poorvisha** and **Teja** prior to Phase B/C implementation.

---

## 1. Resolution of Conflicting Schema Paths (Single Authoritative Source)

Inspecting `backend/app/api/ventures.py`, `backend/app/schemas/schemas.py`, `frontend/src/shared/types.ts`, `frontend/src/features/venture/VenturePDPView.tsx`, and `backend/app/seed/seed_data.py` confirms the following four authoritative path resolutions. **No duplicate paths or silent renames are permitted.**

| Conflict Pair | Codebase Observation | Authoritative Path Selected | Compatibility / Adapter Rule |
| :--- | :--- | :--- | :--- |
| **`venture_story.comparables[]` vs `growth_plan.market_model.comparables[]`** | Market demand, competitors, competitive advantages, and research sources already live under `growth_plan.market_model` (`FounderGuidedJourney.tsx:835–855`, `Shared_Integration_Contracts_And_Schemas.md:171–197`). | **`growth_plan.market_model.comparables[]`** | Keeps all market sizing, peers, and comparable sources under `growth_plan.market_model`. Read-only v1.0 adapter falls back to `operating_track_record.declared_box_office_multipliers` (if present in legacy seeds) strictly as *Declared Historical Comparison*. Do not create `venture_story.comparables[]`. |
| **`growth_plan.funding_mix` vs `arrangement_details.capital_and_valuation.funding_mix`** | `capital_secured_inr`, `minimum_viable_funding_inr`, and `CALC-14` (`remaining_capital_requirement_inr`) already live under `arrangement_details.capital_and_valuation` (`FounderGuidedJourney.tsx:887–899`). | **`arrangement_details.capital_and_valuation.funding_mix`** | Keeps total raise composition, `capital_secured_inr`, and funding classification together in one authoritative block. Do not create `growth_plan.funding_mix`. |
| **`structured_risks[]` vs `risk_register[]`** | `ventures.py:95,220`, `schemas.py:162`, `types.ts:354`, and `VenturePDPView.tsx:859` all implement **`risk_register`**. `structured_risks` does not exist in code. | **`venture_story.governance_risk_exit.risk_register[]`** | Preserve exact existing field name across backend validation, material-edit detection, and PDP rendering. Never add `structured_risks[]` or `continuity_plan.risks[]`. |
| **Film `credit_tiers[]` / `investor_participation` vs new benefit field** | Film seed (`seed_data.py:267`) uses `arrangement_details.credit_tiers[]`; governance & reporting cadence live in `venture_story.investor_participation`, `governance_risk_exit.info_access_rights`, and `FounderProfile.update_cadence`. | **`arrangement_details.investor_benefits[]`** *(for optional non-financial perks across any venture)* | Keep existing `credit_tiers[]` readable via the Film presentation adapter (`filmVentureModel.ts:227`) and keep MIS reporting/governance strictly in existing governance fields. Do not migrate or mutate existing `ven-film-01` records; new/updated ventures store optional perks in `arrangement_details.investor_benefits[]`. |

---

## 2. Financial & Funding Accuracy Contract

### 2.1 Strict Capital Composition & Anti-Double-Counting (`Section 05`)
Every raise separates six distinct buckets stored cleanly across existing columns + `arrangement_details.capital_and_valuation.funding_mix`:

| Bucket | Canonical Source | Financial Treatment Rule |
| :--- | :--- | :--- |
| **1. External Capital Target** | `venture.capital_target` | External amount open to investors on Nivesha (`>= 0`). |
| **2. Founder / Promoter Contribution** | `continuity_plan.founder_governance.personal_capital_invested_inr` (`#3`) | Separate promoter skin-in-the-game (`POST_CONSENT` unless configured otherwise). **Never subtracted from or added twice into `capital_secured_inr`.** |
| **3. Actual Cash Received** | `funding_mix.cash_received_inr` | Bank-deposited / deployed cash already secured toward the raise target (`<= capital_secured_inr`). Marked *Founder-Declared* until verified by Reviewer. |
| **4. Outstanding Signed Commitments** | `funding_mix.signed_commitments_inr` | Executed binding term sheets/agreements committed toward `capital_target` where cash has not yet settled (`cash_received + signed_commitments == capital_secured_inr`). |
| **5. Verbal Commitments** | `funding_mix.verbal_commitments_inr` | Non-binding soft interest only. **MUST NEVER be included in `capital_secured_inr`, `CALC-14`, or displayed as secured/available cash.** Shown only in an amber informational note (`Uncommitted verbal interest — not counted as secured`). |
| **6. Confirmed Funding Gap (`CALC-14`)** | `remaining_capital_requirement_inr` (`financial_metrics_service.py`) | Computed strictly as `capital_target - capital_secured_inr` (where `capital_secured_inr = cash_received + signed_commitments`, excluding verbal promises & promoter historical stake unless explicitly part of the current round target). |

> **Existing Calculation Integrity:** All 14 formulas (`CALC-01` through `CALC-14`) and golden parity vectors (`verifyFinancialParity.mjs`, `financial_metrics_service.py`) remain **unchanged** until separate explicit sign-off.

### 2.2 *My Money* Participation Adapter Rules (`Section 07`)
*My Money* displays an explicit inline disclaimer: *"Illustrative simulation from Founder-declared terms — not an offer, financial commitment, or guaranteed return."* Calculations are **disabled cleanly (`Terms pending founder disclosure`)** whenever contractual inputs are `null`, `NOT_AVAILABLE`, or `REDACTED_PRE_CONSENT`.

1. **Selection Mode Rule (Never Inferred From Sector Alone):**
   - **Unit Mode:** Active ONLY when contractual `arrangement_details.unit_price > 0` and `arrangement_details.total_units >= 1` are provided within `[ticket_min, min(ticket_max, capital_target)]`.
   - **Amount (INR) Mode:** Default continuous slider + preset chips bounded by `[ticket_min, min(ticket_max, capital_target)]` for Debt, Equity, Revenue Share, Partial Buyout, Hybrid, and Need Guidance.
2. **Arrangement-Specific Calculation Guardrails (for selected amount `A`):**
   - **Debt (`DEBT`, `LOAN`, `SECURED_COLLATERAL_DEBT`, `PROJECT_DEVELOPMENT_FINANCING`):**
     - Requires explicit `repayment_structure_type` (`SIMPLE_MONTHLY_BULLET` | `EMI_REDUCING_BALANCE` | `INTEREST_ONLY_BALLOON` | `BULLET_MATURITY` | `CUSTOM`).
     - Apply simple-interest total (`A * (rate/100) * (tenure_months/12)`) **ONLY** when `repayment_structure_type` specifies flat/simple interest (`SIMPLE_MONTHLY_BULLET` or `INTEREST_ONLY_BALLOON`); apply reducing-balance amortization for `EMI_REDUCING_BALANCE`; show rate + tenure *without* fabricating a monthly schedule if `repayment_structure_type` is unspecified/custom.
   - **Equity (`EQUITY`, `EARLY_STAGE_EQUITY`):**
     - Requires consistent `pre_money_valuation_inr > 0` and/or `primary_dilution_pct` (`0 < pct <= 100`).
     - Validate consistency: if both `pre_money_valuation_inr` and `primary_dilution_pct` exist, verify `capital_target / (pre_money_valuation_inr + capital_target)` aligns within rounding tolerance (`<= 0.5%`), flagging discrepancy if inconsistent instead of fabricating equity %. Implied Investor Equity `% = (A / (pre_money + capital_target)) * 100`. Exit timing & return explicitly labeled *Uncertain / Exit-Dependent*.
   - **Revenue Share (`REVENUE_SHARE`):**
     - Do **NOT** assume `A / capital_target` scales the total `revenue_share_pct` pool unless `arrangement_details.arrangement_specific.revenue_share.pool_allocation_basis == "PRO_RATA_BY_COMMITMENT"` is explicitly defined in contract terms. Otherwise display full round pool `%`, `gross_vs_net_basis`, `payout_cap_multiple`, and `Terms require confirmation for individual share`.
   - **Partial Buyout (`PARTIAL_BUYOUT`):**
     - Split primary expansion vs secondary seller buyout strictly using `arrangement_specific.partial_buyout` ratios (`primary_capex_inr` vs `secondary_buyout_inr`) when specified; require defined `buyout_stake_pct` before deriving investor stake.
   - **Hybrid (`HYBRID`, `GROWTH_EQUITY_WITH_REV_SHARE`):**
     - Must read explicit `arrangement_details.funding_components[]` weights (`component.amount_inr / sum(components)`) and compute each tranche's contractual mechanics separately (`Payment Priority #1, #2...`). Do **NOT** guess split ratios or collapse distinct debt/equity tranches into one fake yield if tranche weights are missing.
   - **Film / Unit Participation (`FRACTIONAL_EQUITY_UNITS`):**
     - Require valid `unit_price > 0`, `total_units >= 1`, and ticket bounds `[ticket_min, ticket_max]`.
     - **Do NOT hardcode `"0% Film Copyright (IP)"`** globally; read explicit `arrangement_details.ip_ownership_retained_by_founder` / contractual IP rights (defaulting to `"IP terms per definitive agreement"` when unspecified).

---

## 3. Three-Stage Honesty & Submission Contract

| Requirement / Check | Stage 1: Save Draft (`DRAFT`) | Stage 2: Submit for Review (`UNDER_REVIEW`) | Stage 3: Independent Verification (`VERIFIED` / `PARTIALLY_VERIFIED`) |
| :--- | :--- | :--- | :--- |
| **Core Identity (`company_name`, `sector`, `stage`, `location`, `capital_target`)** | Optional / partial allowed (basic name + user ownership) | **Required** (`capital_target > 0`; `ticket_min <= ticket_max`) | Confirmed by Reviewer against corporate/entity records |
| **Funding Mix Classification (`M-03`)** | Optional | Required **only if `capital_secured_inr > 0`** (`cash + signed <= secured`) | Reviewer checks bank proof / signed agreements before `VERIFIED` |
| **Reasons Why Venture (`M-01`) & Market Comparables (`M-02`)** | Optional | `M-01`: min `1` concise reason; `M-02`: optional, **never forced** if unavailable, but any supplied comparable requires a `source` | Reviewer spot-checks sources; comparables stay labeled *Historical Peer Reference* |
| **Historical Financials (`#8–#30`)** | Partial/blank allowed | Required for operating/expansion/buyout unless explicit `NOT_AVAILABLE` / `PENDING_EVIDENCE`; **Pre-Revenue allowed `NOT_APPLICABLE` with `na_reason`** | Reviewer checks GST / bank / audited P&L before marking `track_record: VERIFIED` |
| **Growth Scenarios (`#49–#50`)** | Partial/blank allowed | All 3 (`base`, `optimistic`, `downside`) OR explicit *Projections Unavailable*; when supplied, `downside <= base <= optimistic` | **Remains `PROJECTION`** even on `VERIFIED` ventures; never labeled verified return |
| **Past Projects (`#2`, `M-06`) & Risk Register (`#63–#65`)** | Partial/blank allowed | **Never force fake prior projects** for first-time founders (`no_prior_history_na_reason` allowed) and **never force an arbitrary number of risks** (at least 1 material risk + mitigation recommended; legal dispute tri-state `true`/`false` required, never `null` on submit) | Reviewer audits completeness & flags missing checks in `due_diligence_findings` |
| **Payout Definitions & Timeline (`M-07`)** | Optional | Required for `DEBT`, `REVENUE_SHARE`, `PARTIAL_BUYOUT`, `HYBRID`, Film (`EQUITY` allows `Exit-dependent / Uncertain`; **never forces guaranteed timeline**) | Reviewer confirms contract wording alignment |
| **Evidence Claims (`#73–#77`)** | Optional | Minimum `1` `SUBMITTED` or explicitly flagged `PENDING_EVIDENCE` claim supporting core venture statements | Evidence upload sets `SUBMITTED` only — **Reviewer solely assigns `VERIFIED` / `PARTIALLY_VERIFIED`** |

---

## 4. Legacy v1.0-to-v2.0 Presentation Adapter Rules

1. **Strict Canonical v2.0 Precedence (Zero Resurrection of Cleared Values):**
   - If a field exists in canonical v2.0 format — including **`0`**, **`false`**, explicit **`NOT_AVAILABLE`**, **`NOT_APPLICABLE`**, or **`REDACTED_PRE_CONSENT`** — the presentation adapter **MUST honor it** and **MUST NOT fall back** to legacy v1.0 root strings (`operating_track_record.annual_turnover`, `venture_story.use_of_capital` regex, etc.).
   - Legacy fallback activates **only** when the venture lacks `schema_version: "2.0"` AND the target canonical v2.0 container is completely absent/empty.
2. **Legacy Field Mappings (Read-Only Presentation Only):**
   - **Performance (Sec 03):** Legacy scalars (`annual_turnover`, `historical_annual_revenue`, `annual_revenue_fy24`, `declared_monthly_revenue`, `monthly_gmv`) render inside a clearly badged **"Founder-Reported Legacy Snapshot"** card. **NEVER parse prose/strings into `annual_financials[]` or feed them into `CALC-01..14`.**
   - **Allocation (Sec 06):** Parse `venture_story.use_of_capital` (`Label (₹X)`) **only** when `capital_allocation_items[]` is empty, labeled *Estimated from Legacy Summary*.
   - **Arrangement (Sec 07):** Map legacy `interest_rate`/`offered_interest_rate`, `tenure_months`, `proposed_equity_offered`/`equity_offered`, `buyout_component`+`primary_capex_component` as **unstructured summary lines** inside *My Money*; only activate live interactive numeric calculation when parsed decimal inputs + repayment/valuation contracts are explicitly unambiguous (never guess EMI vs simple interest from prose).
   - **Readiness (Sec 12):** Never infer sector operational readiness solely from `venture.verification_status`! Render `industry_metrics.<sector>.readiness[]` when present; otherwise show `due_diligence_findings` + `missing_information[]` explicitly labeled *General Diligence Checks (Detailed Sector Checklist Pending)*.
3. **Contradiction Preservation:** If legacy narrative claims (e.g., `venture_story.investment_proposal`) conflict with numeric `arrangement_details` or `due_diligence_findings`, surface the conflict prominently in Section 14 (*Material Risks & Contradictions*) without silently editing database records.

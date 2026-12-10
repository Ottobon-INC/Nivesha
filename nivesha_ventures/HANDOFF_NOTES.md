# Phase 1 Handoff Notes

## 1. Founder-Side Boundaries (Left Untouched)
- `frontend/src/features/founder/**`, founder paths in `backend/app/api/ventures.py`, and `backend/app/api/onboarding.py` were not modified.
- Note that `Api.logout()`, `Api.login()` (on account switch), `Api.register()` (on account switch), and `App.tsx`'s `resetSession()` all call `clearFounderSessionState()` from `frontend/src/features/founder/founderSessionStore.ts` so switching from an investor session to a founder session (or vice versa) clears cached founder onboarding state cleanly.

## 2. Schema & Defensive Reading Notes (`schema_version: "2.0"`)
- **Due-diligence findings (`due_diligence_findings`)**:
  - `getReviewerFindingBadge()` in `frontend/src/shared/ventureDisplayHelpers.ts` reads both `finding` and `details` defensively, and maps `VERIFIED`, `SUPPORTED`, and `CHECKED_AGAINST_SOURCE` -> `VERIFIED` ("Checked by Nivesha"); `PARTIALLY_VERIFIED` / `PARTLY_VERIFIED` -> `PARTIALLY_VERIFIED` ("Partly checked"); `OPEN_QUESTION` / `DISCREPANCY_IDENTIFIED` -> `OPEN_QUESTION` ("Open question"); and anything missing or `REVIEW_PENDING` -> `REVIEW_PENDING` ("Not yet reviewed" / "Not yet reviewed by Nivesha").
- **Removed appointment fallback**:
  - The hardcoded `apt-simulated-01` / `PENDING_FOUNDER_REVIEW` fallback in `api.ts` was removed completely rather than returning a non-standard client status. Backend `/api/appointments` remains authoritative.
- **Film budget promoter share sublabel**:
  - `InvestorGuidedDiscovery.tsx` previously rendered a hardcoded `"Producer states 50% covered"` string under `Total Film Cost`. It now reads `venture.arrangement_details?.promoter_contribution` defensively and otherwise shows `"Founder-reported budget"`. Poorvisha's founder onboarding/submission flow should confirm whether `promoter_contribution` is emitted as formatted currency/percentage text or numeric INR.

## 3. Product Decisions Needed
- **`frontend/src/shared/fallbackData.ts` seeded offline fixtures**:
  - Because `VITE_ENABLE_OFFLINE_DEMO` now defaults to `false` (documented in `frontend/.env.example`), live/default sessions never fall back to `SEED_VENTURES`. However, `fallbackData.ts` itself still contains sample `VERIFIED` / `PARTIALLY_VERIFIED` fixtures for explicit offline demo mode (`VITE_ENABLE_OFFLINE_DEMO=true`). Decide whether offline-demo fixtures should keep representative verified deals or all start as `UNDER_REVIEW`.
- **Non-badge marketing copy**:
  - Auth and chat chrome (`LoginModal.tsx` lines 184–185 `"verified profile"` / `"verified matches"` and `DirectChatView.tsx` line 192 `"verified founders"`) were left as general copy since they are not venture verification badges. Confirm with product/legal whether those sentences should be reworded before launch.

## 4. Local Environment Note
- `nivesha_ventures/backend/app/models/database.py` carries an earlier local adjustment (`prepare_threshold=None` in Postgres `connect_args`) for Supabase PgBouncer transaction pooler compatibility; untouched in Phase 1.

---

# Phase 4 Handoff Notes (DEP-14 / DEP-08)

## 1. Alembic Rollout on Shared Supabase Database (Coordination with Poorvisha)
- Do **not** run `0001_baseline` against the live shared Supabase Postgres database (all 10 tables and RLS already exist there).
- When both sides are ready to adopt Alembic on Supabase:
  1. Stamp the existing live DB at the baseline revision: `alembic stamp 0001_baseline`
  2. Verify no duplicate `(venture_id, investor_id)` rows exist in `public.connections`.
  3. Apply `0002_dep08_unique` (`alembic upgrade head`) once `backend/app/models/models.py` and `backend/app/api/connections.py` agree on enforcing the uniqueness constraint (`uq_connections_venture_investor`) on live Postgres.
- **SQLite-only `create_all()`**: `backend/app/main.py` now runs `Base.metadata.create_all(bind=engine)` only when `engine.dialect.name == "sqlite"`. Any blank PostgreSQL database should run `backend/nivesha_create_tables.sql` (then `alembic stamp 0001_baseline`) or `alembic upgrade head`.

## 2. Shared Type Contract Alignment (`DEP-14`)
- `Connection` in `frontend/src/shared/types.ts` now requires `reviewer_approved: boolean` (matching `ConnectionResponse` in `backend/app/schemas/schemas.py`).
- `DiligenceFinding.status` accepts both `PARTIALLY_VERIFIED` and `PARTLY_VERIFIED` defensively alongside `REVIEW_PENDING`, `SUPPORTED`, `CHECKED_AGAINST_SOURCE`, `OPEN_QUESTION`, `EVIDENCE_SUPPLIED`, and `DISCREPANCY_IDENTIFIED`.
- `nivesha_ventures/backend/app/models/models.py` was left unmodified (matching `0001_baseline` and live Supabase); adding `UniqueConstraint("venture_id", "investor_id", name="uq_connections_venture_investor")` to `Connection.__table_args__` should be paired with applying `0002_dep08_unique`.

---

# Track J Handoff Notes (Joint Contract & Security Gate)

## For Poorvisha
1. **Agreed 6-Image Gallery Limit (`M-04`, replaces `<= 8` in Matrix):**
   - Update `Founder_M01_M08_Implementation_Matrix.md:14` column 6 from `<= 8` to `<= 6`.
   - Enforce `max 6` on `VentureCreateRequest.gallery_urls` / `VentureUpdateRequest.gallery_urls` (`backend/app/schemas/schemas.py:254, 281`) and `create_venture` / `update_venture` / `POST /api/ventures/{id}/images` (`backend/app/api/ventures.py:762, 843-845, 899-902`).
   - Enforce the 6-image upload cap in `frontend/src/features/founder/FounderGuidedJourney.tsx` (Step 1, around `L1235`) and `frontend/src/features/founder/FounderDashboard.tsx` (Tab 2 media section) during Track P (`P-02` / `P-03`).
   - *(Note for Track T / Teja: update `frontend/src/features/venture/film/ProductionReadiness.tsx:48` from `.slice(0, 4)` to `.slice(0, 6)` when unifying Universal PDP gallery.)*
2. **Founder `POST /api/ventures` `due_diligence_findings={}` Parity (`DEP-04`):**
   - `PATCH /api/ventures/{id}` (`ventures.py:807`) raises `403` whenever `"due_diligence_findings"` is present in the founder payload (even `{}`), while `POST /api/ventures` (`ventures.py:164, 737, 769`) only rejects non-empty truthy values. Consider checking `"due_diligence_findings" in payload.model_fields_set` (when `!= None`) on `POST` as well during `P-04`.
3. **Shared Confidentiality Service Refactor (`J-2`):**
   - `RESTRICTED_REVIEWER_SUBKEYS`, `strip_restricted_reviewer_subfields()`, and `apply_level_visibility_envelopes()` now live in `backend/app/services/confidentiality_service.py` and are shared identically between `backend/app/api/ventures.py` and `backend/app/services/ai_service.py` (`_serialize_venture_for_ai`). Notice `_serialize_venture_for_ai` intentionally keeps `business_context` and `continuity_plan` gated behind `include_private` until `test_investor_pdp_integration.py` / Track `T-05` aligns Level A AI summary behavior.

---

# Track T, Part 1 Handoff Notes (`T-01`, `T-02`, Matching Ticket Fix)

## For Poorvisha (Track P Alignment)
1. **Strict Ticket Range Requirement (`matching_service.py`):**
   - `matching_service.py` no longer invents default `ticket_min` (`500000`) or `ticket_max` (`venture.capital_target`). Both `0 < ticket_min <= ticket_max <= capital_target` on ventures and `0 < ticket_min <= ticket_max` on mandates are now required.
   - Any venture missing valid ticket bounds evaluates to `MatchOutcome.NEEDS_MORE_INFORMATION` (`rule_results` `"UNKNOWN"`) and is excluded from `GET /api/matches/recommended`. Please ensure Founder onboarding / publishing validates and persists valid `ticket_min` and `ticket_max` (seeded demo ventures in `seed_data.py` already satisfy this).
2. **Arrangement & M-01..M-08 Canonical Contract Expectations (`T-02` Adapters):**
   - **Debt (`debt.ts`)**: Deterministic schedules render only for `SIMPLE_MONTHLY_BULLET`, `EMI_REDUCING_BALANCE`, `INTEREST_ONLY_BALLOON`, and `BULLET_MATURITY` with explicit numeric rate and tenure; missing/custom types disable schedule synthesis honestly.
   - **Revenue Share (`revenueShare.ts`)**: Individual investor share scaling (`(A / capital_target) * revenue_share_pct`) activates only when `pool_allocation_basis === "PRO_RATA_BY_COMMITMENT"`. Otherwise investors see the pool total and `"Terms require confirmation for individual share"`.
   - **Partial Buyout (`partialBuyout.ts`)**: Requires explicit `primary_capex_inr`, `secondary_buyout_inr`, and `buyout_stake_pct` (`0 < pct <= 100`).
   - **Hybrid (`hybrid.ts`)**: Requires non-empty `arrangement_details.funding_components[]` with positive `amount_inr` per tranche (never blends tranches into one yield).
3. **`ApplicabilityStatus` Type Alignment (`shared/types.ts` vs `founderIntelligence.ts`):**
   - `frontend/src/features/founder/founderIntelligence.ts` defines a standalone `ApplicabilityStatus` without `'REDACTED_PRE_CONSENT'`. `shared/types.ts` keeps `ApplicabilityStatus` compatible so `FounderGuidedJourney.tsx` typechecks untouched, and exposes `RedactableApplicabilityStatus` / `RedactableMoneyINRField` for investor redaction handling.
4. **Founder Collection Contract Gaps Found During Review Closure (`FounderGuidedJourney.tsx`):**
   - **Debt (`L883, L920`)**: Emits `arrangement_details.offered_return_rate` and free-text `arrangement_specific.debt.repayment_schedule` rather than canonical `arrangement_specific.debt.repayment_structure_type`. `debt.ts` reads `offered_return_rate` safely and omits schedules until `repayment_structure_type` is populated.
   - **Equity (`L897-898`)**: Emits `capital_and_valuation.pre_money_valuation_inr` (`MoneyINRField`) and `capital_and_valuation.primary_dilution_pct` rather than nesting inside `arrangement_specific.equity`. `equity.ts` supports both canonical locations safely.
   - **Partial Buyout (`L933-938`)**: Emits `buyout_stake_pct`, `selling_shareholder_role`, `seller_transition_months`, `reason_for_exit`, but does not yet collect `primary_capex_inr` / `secondary_buyout_inr`. `partialBuyout.ts` disables calculation cleanly unless both are provided and reconcile (`±₹1`) to `capital_target`.
   - **Hybrid (`L886`)**: Emits `arrangement_details.components[]` (`rate_or_share_pct`) instead of agreed canonical `arrangement_details.funding_components[]`.
   - **Matching `F-03` Coordination**: Valid sub-₹10 lakh individual tickets remain supported (`0 < ticket_min <= ticket_max <= capital_target`); `None`, `bool`, `NaN`, `Infinity`, and `-Infinity` are rejected cleanly.

## Joint decision needed
1. **Hybrid Investor Tranche Allocation Rule (`T-F04/T-F05`)**: Agreed canonical `arrangement_details.funding_components[]` specifies round-level component amounts without specifying whether each investor invests proportionally across all tranches or buys into a single priority tranche. Propose adding an explicit field (e.g., `arrangement_specific.hybrid.tranche_allocation_rule: "PRO_RATA_ALL_TRANCHES" | "CUSTOM"`). Until jointly approved, `hybrid.ts` validates and renders unblended round tranches while disabling per-investor tranche allocation (`"Terms require confirmation of investor tranche allocation rule"`).
2. **Explicit Unit Availability Tracking (`T-F06 / R-02`)**: Contract currently specifies `arrangement_details.total_units` only. Proposed explicit field (e.g., `arrangement_details.available_units`). `units.ts` never assumes all units are available when commitments are absent: when neither explicit availability nor confirmed secured commitments (`funding_mix.cash_received_inr` + `funding_mix.signed_commitments_inr` or `capital_secured_inr`) exist, `units.ts` displays `total_units` and `unit_price` while disabling the buy-N-units calculation (`"Unit availability not confirmed"`).
   - `available_units`: not read by the investor page until the joint contract PR is merged; units availability is currently derived only from cash received + signed commitments.
3. **Partial Buyout Investor Allocation Basis (`T-F03 / R-03`)**: Contract defines `primary_capex_inr`, `secondary_buyout_inr`, and `buyout_stake_pct`, but has no explicit field confirming whether every investor enters in the same primary/secondary ratio. Propose adding an explicit field (e.g., `arrangement_specific.partial_buyout.investor_allocation_basis: "PRO_RATA_POOL_RATIO" | "CUSTOM"`). Until jointly approved, `partialBuyout.ts` validates totals reconciliation and renders the declared primary/secondary split and stake while disabling individual proportional allocation (`"Individual allocation basis not confirmed"`).
4. **Equity Primary Issuance & Uniform Terms Confirmation (`R-04`)**: Contract currently captures `pre_money_valuation_inr`, `primary_dilution_pct`, and free-text `share_class` without an explicit field confirming direct primary issuance and uniform pricing per investor. Propose adding explicit contract fields (e.g., `arrangement_specific.equity.issuance_type: "PRIMARY_DIRECT" | "SECONDARY" | "CONVERTIBLE"` and `arrangement_specific.equity.uniform_investor_pricing: boolean`). Until jointly approved, `equity.ts` displays founder-reported valuation/dilution and checks valuation-vs-dilution consistency while keeping implied investor equity calculation disabled (`"Primary issuance and uniform terms not confirmed"`).
5. **Revenue Share Basis Enum Alignment (`R-10`)**: `revenueShare.ts` now requires an explicit gross-vs-net revenue basis (`gross_vs_net_basis`) before enabling calculations (`"Revenue basis (gross/net) not confirmed"`). Confirm canonical enum alignment between `types.ts` (`"GROSS" | "NET"`) and `FounderGuidedJourney.tsx` (`"Gross Revenue"`, `"Net Cash Receipts (excl. GST)"`, `"Unit Sold Royalty"`).

---

# Track T, Part 2A Handoff Notes (Universal PDP Components, Film First)

## For Poorvisha (Preview Props Contract)
`UniversalVenturePDP` (`frontend/src/features/venture/universal/components/UniversalVenturePDP.tsx`) exposes the preview contract directly:
- `isPreviewMode?: boolean` (default `false`): renders a top preview status banner and visibly disables all mutation/engagement actions in `ConnectWithFounderSection` (`Send Clarification Question`, `Open Direct Chat`, `Book 15-Min Call`), ensuring zero API calls or login prompts fire in preview mode.
- `isPreviewSimulation?: boolean` (default `false`): marks the banner as `Simulated Preview` when simulating investor consent levels on the founder side.
- `previewAudience?: 'INVESTOR_PRE_CONSENT' | 'INVESTOR_POST_CONSENT' | 'FOUNDER_FULL'` (default `'INVESTOR_PRE_CONSENT'`): controls the banner audience label; server-side redaction/preview endpoints remain responsible for supplying the corresponding `VentureDetail` payload.

## Universal Model Bug Fixes & Garuda (`ven-film-01`) Gaps Observed
1. **Genuine Model Fixes Made in 2A**:
   - `legacyV1.ts` (`parseLegacyUseOfCapitalItems`): now also parses `venture_story.use_of_capital` (only for non-v2 ventures where `capital_allocation_items` is absent), fixing missing allocation bars on Garuda (`ven-film-01`).
   - `universalVentureModel.ts` (Section 8 `followYourMoney`): now also reads `arrangement_details.waterfall_recovery_order` when `payout_definitions.priority_order` / `returns.waterfall_recovery_order` are absent.
   - `universalVentureModel.ts` (Section 9 `revenueEcosystem`): for non-v2 ventures where `planned_revenue_channels` is absent, maps legacy `growth_plan` (`theatrical_release_window`, `satellite_ott_strategy`, `music_rights_valuation`) and `operating_track_record.distribution_loi` into `plannedChannels`.
   - `universalVentureModel.ts` (Section 14 `trustEvidenceAndRisks`): includes domain reviewer finding keys present in `due_diligence_findings` (e.g., `crew_credentials`, `script_ip_copyright`, `budget_breakdown`, `comparable_multipliers`, `talent_binding`) instead of dropping non-canonical keys.
2. **Garuda (`ven-film-01`) Seed Gaps Surfaced Honestly**:
   - **Unit Participation (`Section 7`)**: Garuda defines `unit_price: 2500000` and `total_units: 24`, with no `capital_secured_inr`, `funding_mix`, or explicit `available_units`, so `MyMoneySection` renders `disabledReason: "Unit availability not confirmed"` alongside `Total Issued Units: 24 units`, `Unit Price: ₹25 Lakh`, and the 4 founder-reported `credit_tiers`.
   - **Unpopulated v2 Sections (`Sections 3, 4, 10, 13`)**: Because `ven-film-01` is a legacy v1.0 seed without `financial_records.periods`, `market_model`, `calculated_metrics` (`CALC-01..14`), or `governance_risk_exit`, `BusinessPerformanceSection`, `MarketAndGrowthSection`, `ReturnsAndDownsideSection` (plus historical peer benchmark note), and `InvestorRightsAndExitSection` render `"Not yet provided by the founder"`, and `BusinessReadinessSection` renders `"General Diligence Checks (Detailed Sector Checklist Pending)"`.

## Founder-side dependencies
- **schema_version stamping (needed by the investor page):** The investor page decides whether a venture uses the v2 data contract by looking for `schema_version: "2.0"` on `operating_track_record`, `growth_plan`, `continuity_plan` or `custom_answers`. The founder save path currently stamps `"2.0"` only on the calculated metrics, which no longer counts. When the Story Builder saves v2 content, it must write `schema_version: "2.0"` into each of those containers it writes. Without this, a new v2 venture is treated as legacy: canonical sections still render, but legacy fallbacks may also run.
- **Preview flags (Part 2B):** `FounderVenturePreview` should pass `isPreviewMode`, `isPreviewSimulation` and `previewAudience` to `VenturePDPView`. They are optional props, forwarded to `UniversalVenturePDP`. Until then the page renders in normal mode inside the preview, with the existing preview notices handled by the callbacks.

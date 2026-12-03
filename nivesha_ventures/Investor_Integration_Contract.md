# Nivesha Ventures — Investor Integration Contract (`Investor_Integration_Contract.md`)

**Author:** Teja (Investor Side Lead)  
**Counterpart:** Poorvisha (Founder Side Lead)  
**Baseline Commit:** `main` @ `c202aae`  
**Status:** **PROPOSED DRAFT — Awaiting Joint Sign-Off Before Phase 1 Coding**  
**Mode:** Read-only code/DB audit baseline (no application source or database modified)

> [!IMPORTANT]
> **Baseline Governance Note:** Proposed contracts in this document are **not** yet approved or implemented. Per shared engineering rules, any modifications to database schemas (`models.py`, `supabase_schema.sql`) or Venture PDP components (`VenturePDPView.tsx`, `features/venture/film/*`) require explicit joint/stakeholder sign-off prior to execution.

---

## 1. Scope & Ownership Split

- **Teja (Investor Side Lead):**
  - Investor workflows & UI: `InvestorOnboarding.tsx`, `InvestorGuidedDiscovery.tsx`, `InvestorProfileView.tsx`, `InvestorDashboard.tsx` (consolidation/retirement).
  - Investor/Match/Appointment APIs & Engine: `backend/app/api/investors.py`, `backend/app/api/matches.py`, `backend/app/api/appointments.py`, `backend/app/services/matching_service.py`.
  - Reviewer MatchCase & Appointment controls: `PlatformReviewView.tsx` (MatchCase/Appointment/Mandate tabs).
  - Shared AI & Client Infrastructure: `backend/app/services/ai_service.py`, `backend/app/api/ai_chat.py`, `frontend/src/components/ChatbotWidget.tsx`, `frontend/src/shared/api.ts`, `frontend/src/App.tsx`, `frontend/src/shared/types.ts`, `frontend/src/components/DirectChatView.tsx` (notification/UX sync).
- **Poorvisha (Founder Side Lead):**
  - Authentication & Environment Guards: `backend/app/api/auth.py`, `backend/app/main.py` (`/api/dev/reset`, startup seeding, CORS).
  - Founder Workflows & Venture Persistence: `backend/app/api/ventures.py`, `backend/app/api/onboarding.py`, `FounderOnboarding.tsx`, `FounderGuidedJourney.tsx`, `FounderDashboard.tsx`, `financial_metrics_service.py` (new).
  - Consent & Messaging Enforcement: `backend/app/api/connections.py`, `backend/app/api/messages.py`.
  - Database Schema & Migrations: `backend/app/models/models.py`, `supabase_schema.sql`, `alembic/` (new).

---

## 2. Founder-Side Contracts Required by Investor Side (`DEP-01`..`DEP-08`)

### 2.1 Venture Creation & Dossier Persistence (`DEP-01`)
- **Provider:** Poorvisha (`backend/app/api/ventures.py`, `schemas.py`)
- **Consumer:** Teja (Investor Discovery, Venture PDP, Matching Engine, AI Assistant)
- **Required Contract:**
  - `POST /api/ventures` (`VentureCreateRequest`) MUST persist all founder-controlled fields currently dropped at `ventures.py:161-180`: `proposed_arrangement`, `arrangement_details`, `operating_track_record`, `growth_plan`, `continuity_plan`, `missing_information`, `venture_story`, and `custom_answers`.
  - `POST /api/ventures` MUST initialize `verification_status` to `VerificationStatus.DRAFT` or `VerificationStatus.UNDER_REVIEW` (never `VERIFIED`), and MUST reject or strip `due_diligence_findings` from `FOUNDER` payloads (`DEP-04`).
  - `POST /api/ventures/{id}/images` (`ventures.py:229-260`) MUST enforce `v.founder_id == current_user.id or current_user.role == UserRole.REVIEWER` (`403 Forbidden` otherwise).

### 2.2 Canonical Taxonomy & Draft Visibility (`DEP-02`)
- **Provider:** Poorvisha (`FounderGuidedJourney.tsx`, `FounderDashboard.tsx`, `onboarding.py`, `schemas.py`)
- **Consumer:** Teja (`matching_service.py`, `InvestorGuidedDiscovery.tsx`, `VenturePDPView.tsx`)
- **Required Contract:**
  - **Sectors (6 Canonical Industry Keys + Legacy Aliases):**
    - Canonical keys from `Shared_Integration_Contracts_And_Schemas.md`: `HEALTHCARE`, `FILM_ENTERTAINMENT`, `MANUFACTURING`, `RESTAURANTS` / `FOOD_BEVERAGE`, `LOGISTICS`, `REAL_ESTATE` (replacing raw Story Builder strings like `'FOOD HOSPITALITY'` or `'MANUFACTURING CONSUMER'`).
  - **Arrangements (5 Canonical Types):**
    - `SECURED_DEBT` / `UNSECURED_DEBT` / `LOAN` / `SECURED_COLLATERAL_DEBT`, `EQUITY` / `FRACTIONAL_EQUITY_UNITS` / `GROWTH_EQUITY`, `REVENUE_SHARE` / `GROWTH_EQUITY_WITH_REV_SHARE`, `PARTIAL_EQUITY_BUYOUT` / `SECONDARY_BUYOUT`, `HYBRID` / `PROJECT_DEVELOPMENT_FINANCING`.
  - **Time Horizon & Involvement Inputs:**
    - Persist numeric `arrangement_details.tenure_months` (and/or `expected_holding_period_months`) on every venture so Matching Dimension 6 (`REQ-MATCH-06`) never falls back to a phantom `repayment_schedule` default.
    - Persist `investor_involvement_pref` and `update_cadence` on `FounderProfile` / `Venture.arrangement_details` for Matching Dimension 7 (`REQ-MATCH-07`).
  - **Draft Exclusion (`GET /api/ventures` & `GET /api/ventures/{id}`):**
    - `VerificationStatus.DRAFT` ventures MUST be excluded from `GET /api/ventures` for `INVESTOR` callers and return `403`/`404` on `GET /api/ventures/{id}` unless the caller is the owning `FOUNDER` or `REVIEWER`.

### 2.3 Structured 77-Field Venture JSON + 14 Calculated Metrics (`DEP-03`)
- **Provider:** Poorvisha (`schemas.py`, `financial_metrics_service.py`, `ventures.py`)
- **Consumer:** Teja (`ai_service.py`, `InvestorGuidedDiscovery.tsx`, `VenturePDPView.tsx`, `types.ts`)
- **Required Contract:**
  - Structured payloads live inside existing `Venture` JSON columns under `schema_version: "2.0"` (zero new DB tables/columns required):
    - `Venture.continuity_plan.founder_governance` (Group A `#1–#6`)
    - `Venture.operating_track_record.annual_financials[]` (Group B `#7–#18`) & `.current_position` (Group C `#19–#30`)
    - `Venture.growth_plan.market_model` (Group D `#31–#36`) & `.growth_drivers` (Group E `#37–#50`)
    - `Venture.arrangement_details.capital_and_valuation` (`#51–#57`), `.returns` (`#58–#62`), `.funding_components[]`, `.arrangement_specific` (`debt`, `equity`, `revenue_share`, `partial_buyout`, `hybrid`)
    - `Venture.venture_story.governance_risk_exit` (`#63–#72`)
    - `Venture.custom_answers.founder_evidence.claims[]` (`#73–#77`) & `custom_answers.industry_metrics` (`6` industry blocks)
  - Field-level applicability wrapper: `status` ∈ `PROVIDED | NOT_APPLICABLE | NOT_AVAILABLE | PENDING_EVIDENCE` (missing values MUST stay `null`, never coerced to `0`).
  - Confidentiality tag on sections/claims: `confidentiality` / `confidentiality_level` ∈ `PUBLIC_SUMMARY | AUTHORIZED_INVESTOR | POST_CONSENT | RESTRICTED_REVIEWER`.
  - Read-only `VentureDetailResponse.calculated_metrics` (`Decimal`-computed, `14` canonical keys: `revenue_growth_pct`, `cagr_pct`, `growth_potential_pct`, `ebitda_margin_pct`, `net_profit_margin_pct`, `break_even_revenue_inr`, `debt_to_equity_ratio`, `current_ratio`, `dscr`, `roi_pct`, `irr_xirr_pct`, `payback_period_years`, `npv_inr`, `remaining_capital_requirement_inr`) with `status` ∈ `COMPUTED | INSUFFICIENT_INPUTS | INVALID_INPUTS | NOT_APPLICABLE`, `value`, `unit`, `formula_version`, `measurement_period`, `assumptions`, `source_inputs`, and `confidentiality`.

### 2.4 Evidence Separation & Reviewer Verification Authority (`DEP-04`)
- **Provider:** Poorvisha (`ventures.py`, `schemas.py`, `FounderDashboard.tsx`, `FounderGuidedJourney.tsx`)
- **Consumer:** Teja (`ai_service.py`, `InvestorGuidedDiscovery.tsx`, `VenturePDPView.tsx`, `PlatformReviewView.tsx`)
- **Required Contract:**
  - Founder evidence claims are written exclusively to `custom_answers.founder_evidence.claims[]` (`claim_id`, `claim_key`, `section`, `evidence_ref`, `source`, `reporting_period`, `data_classification`, `confidentiality_level`, `submission_status`).
  - `Venture.due_diligence_findings` (standardized to the 6 categories: `operational_reality`, `track_record`, `market_viability`, `offered_security`, `business_continuity`, `investor_compatibility`) is **strictly `REVIEWER`-owned**. `POST` / `PATCH /api/ventures/{id}` by a `FOUNDER` MUST reject or strip writes to `due_diligence_findings` and `verification_status`.
  - On material Founder edits, `due_diligence_findings` / `verification_status` must be flagged stale for Reviewer re-audit (`REQ-DD-05`).

### 2.5 Version Drift & Match Recomputation Hook (`DEP-05`)
- **Provider:** Poorvisha (`ventures.py`, `onboarding.py`) calling Teja's `matching_service.recompute_matches_for_venture`
- **Consumer:** Teja (`matching_service.py`, `matches.py`, `InvestorGuidedDiscovery.tsx`)
- **Required Contract:**
  - Every `POST /api/ventures`, `PATCH /api/ventures/{id}`, or `POST /api/onboarding/submit` that creates or updates a non-`DRAFT` `Venture` increments `venture.version` and invokes `recompute_matches_for_venture(db, venture)` so `MatchCase` records stay synchronized without manual investor edits.

### 2.6 Authentication, Registration & Environment Hygiene (`DEP-06`)
- **Provider:** Poorvisha (`auth.py`, `schemas.py`, `main.py`)
- **Consumer:** Teja (all Investor, Match, Appointment, and AI routes)
- **Required Contract:**
  - `get_current_user` MUST cryptographically verify HMAC-SHA256 signatures on local Bearer tokens using `hmac.compare_digest` and `JWT_SECRET` (failing closed if `JWT_SECRET` is unset in production), rejecting forged/unsigned/expired tokens with `401 Unauthorized`.
  - `verify_password` MUST remove the `password123` / `Password123!` interchangeability fallback (`auth.py:39-45`).
  - `POST /api/auth/register` MUST reject `role == REVIEWER` with `403 Forbidden`.
  - `POST /api/dev/reset` and automatic `seed_database(db)` on startup MUST be disabled in `ENVIRONMENT != "development"` (and `/api/dev/reset` gated to `REVIEWER` even in development).
  - CORS `allow_origins` MUST be configurable via env var instead of wildcard `["*"]` with `allow_credentials=True`.

### 2.7 Mutual Consent & Messaging Gate (`DEP-07`)
- **Provider:** Poorvisha (`connections.py`, `messages.py`, `models.py`, `supabase_schema.sql`)
- **Consumer:** Teja (`InvestorGuidedDiscovery.tsx`, `VenturePDPView.tsx`, `DirectChatView.tsx`, `ai_service.py`)
- **Required Contract:**
  - `POST /api/connections/request` creates `status="REQUESTED"`, `investor_consent=True`, `founder_consent=False`, `reviewer_approved=False` (or preserves an existing `REQUESTED` connection without auto-upgrading). Must reject `DRAFT` ventures (`400`/`404`) and refuse silently reviving `DECLINED` channels.
  - `ConnectionResponse` MUST include `reviewer_approved: bool`.
  - `POST /api/connections/{id}/consent` transitions to `CONNECTED` **only** when `investor_consent && founder_consent && reviewer_approved` are all `True`; `consent=False` sets `DECLINED`.
  - `POST /api/connections/{id}/messages` MUST return **`403 Forbidden`** whenever `conn.status != ConnectionStatus.CONNECTED` (or any consent/approval flag is `False`) and reject whitespace-only `content`.
  - **Open Decision Required:** Confirm whether Reviewer sets `reviewer_approved` via `POST /api/connections/{id}/consent` or a dedicated `PATCH /api/connections/{id}/review` endpoint (needed for `PlatformReviewView` Introductions tab `REQ-REV-04`).

---

## 3. Investor-Side Outputs Required by Poorvisha (`DEP-09`..`DEP-14` + `DEP-08` Artifact)

| Output / Contract | Provider | Consumer | Exact Deliverable & Acceptance Bar |
| :--- | :--- | :--- | :--- |
| **`backend/requirements.txt` (`DEP-08` artifact)** | Teja | Poorvisha & CI | Already generated (`48` pinned deps including `bcrypt==5.1.0`, `psycopg==3.3.9`, `psycopg-binary==3.3.9`, `pytest==9.2.0`). Ready to commit after joint review. |
| **HTTP Error Propagation & Env Base URL (`DEP-09`)** | Teja (`api.ts`) | Poorvisha (Founder Login, Profile, Story Builder, Dashboard) | Move `!res.ok` error throwing outside the offline-fallback `catch` block so HTTP `401`/`403`/`422`/`500` always reject with server `detail` (never returning `SEED_VENTURES`, fake login tokens, or invalid `'PENDING_FOUNDER_REVIEW'`). Read `import.meta.env.VITE_API_BASE_URL \|\| 'http://localhost:8000/api'`. |
| **Session & Account-Switch State Reset (`DEP-10`)** | Teja (`App.tsx`, `api.ts`) | Poorvisha (Multi-Founder testing & Dashboard isolation) | `Api.logout()` clears `nv_token`, `nv_user`, `nv_mandate`. `App.tsx` resets `selectedVentureDetail`, `selectedVentureId`, `activeChatConnectionId`, `onboardingPayload`, `unreadCount`, and `seenMsgIdsRef` on logout or user switch. Sync URL query/hash (`?venture=<id>`) for deep-linking (`REQ-UX-01`). |
| **Matching Lifecycle, Version Drift & Mandate 422 Fix (`DEP-11`)** | Teja (`matching_service.py`, `matches.py`, `investors.py`, `schemas.py`) | Poorvisha (`ventures.py`, `onboarding.py`, Founder Match visibility) | (1) Make `firm_name` optional in `InvestorMandateRequest` + validate `ticket_min <= ticket_max >= 0`; (2) expose `recompute_matches_for_venture(db, venture)`; (3) reset `APPROVED_FOR_FACILITATION` to `AWAITING_REVIEW` when `venture.version` or `mandate.version` drifts or outcome worsens; (4) parse `tenure_months` in Dimension 6; (5) trigger `NEEDS_MORE_INFORMATION` on any non-empty `missing_information`; (6) normalize canonical & legacy arrangement/sector/stage vocabularies; (7) deduplicate Malabar `MatchCase` in `seed_data.py`. |
| **AI Copilot 77-Field Grounding & Confidentiality Redaction (`DEP-12`)** | Teja (`ai_service.py`, `ChatbotWidget.tsx`, `App.tsx`) | Poorvisha (Founder Co-pilot & Investor Q&A on Founder data) | Reconcile `Poori`'s `5` uncommitted diffs; serialize `custom_answers.founder_evidence.claims[]`, structured 77-field v2.0 blocks, and `calculated_metrics`; redact `POST_CONSENT` / `RESTRICTED_REVIEWER` inputs AND any derived `calculated_metrics` sourced from redacted inputs when the caller is an unconnected Investor (`ai_service.py`); fix `REVIEWER` context & pass `selectedVentureId`. |
| **Investor, Match & Appointment RBAC Guards (`DEP-13`)** | Teja (`investors.py`, `matches.py`, `appointments.py`) | Poorvisha (Protecting Founder ventures from unauthorized approvals) | (1) `GET /api/mandates`: `REVIEWER` sees all, `INVESTOR` sees own only, `FOUNDER` gets `403`; (2) `GET /api/matches/{id}`: owning Investor, owning Founder, or `REVIEWER` only (`403` otherwise); (3) `POST /api/matches/run`: `INVESTOR` can only run against own `mandate_id` (`403` otherwise); (4) `PATCH /api/matches/{id}/review`: `REVIEWER` only + valid transition check + block approving `UNSUITABLE`/stale cases; (5) `PATCH /api/appointments/{id}/status`: `REVIEWER` only (`403` otherwise); (6) `POST /api/appointments`: validate `match_case_id` belongs to `(venture_id, investor_id)` & is not `UNSUITABLE`, require explicit `investor_id` when called by Founder/Reviewer. |
| **Shared TS Types & Combined Regression Tests (`DEP-14`)** | Teja + Poorvisha (`types.ts`, `test_api.py`) | Both | Keep `frontend/src/shared/types.ts` aligned with `schemas.py` (`reviewer_approved`, optional v2.0 fields, `calculated_metrics`, `applicability`) and merge joint `pytest` + frontend `oxlint` / `tsc` / `vite build` verification. |

---

## 4. Investor-Side Independent Bug Fixes (Beyond `DEP-01`..`DEP-14`)

1. **Remove Fabricated Diligence Badges (`REQ-DD-01`, `EXT-02` — P0):**
   - Stop returning `{ status: 'CHECKED_AGAINST_SOURCE', details: 'Standard verification criteria satisfied.' }` in `InvestorGuidedDiscovery.tsx:861-864` and `{ status: 'VERIFIED', finding: 'Operational records checked...' }` in `VenturePDPView.tsx:548-551` when categories are missing.
   - Replace hardcoded `"✓ Checked by Nivesha"` in `VenturePDPView.tsx:432` with the actual `venture.verification_status` badge (`Verified`, `Partially Verified`, `Under Review`, `Draft`). *(Requires PDP-change approval.)*
2. **Enable Match Suitability on Non-Film PDPs (`VenturePDPView.tsx:98`):**
   - Remove the `isFilmSector(venture)` restriction so signed-in Investors load `MatchCase` and `InvestorMandate` on all Venture PDPs. *(Requires PDP-change approval.)*
3. **Fix Discovery Sorting, Filtering & Multi-Arrangement Preservation (`REQ-INV-05`, `REQ-MATCH-09`, `EXT-04`):**
   - In `InvestorGuidedDiscovery.tsx`, sort `otherVentures` by match outcome (`POTENTIALLY_SUITABLE` → `NEEDS_MORE_INFORMATION` → `UNSUITABLE`) and `match_score`, default missing `MatchCase` to `"Pending Assessment"` instead of `"Good Fit"`, preserve multi-select `accepted_arrangements` + sectors/stages/horizon/mandatory rules in the editor, and port search/sector/stage filters from orphaned `InvestorDashboard.tsx` (retiring `InvestorDashboard.tsx`).
4. **Recommendation Filtering (`REQ-INV-06`):**
   - Exclude `UNSUITABLE` ventures from `GET /api/matches/recommended` (instead of falling back to `pool = evaluated` at `matching_service.py:364`).
5. **Appointment UX & Visibility (`REQ-APT-02`, `REQ-APT-04`):**
   - Fix premature `"Call Request Confirmed!"` copy (`VenturePDPView.tsx:365,802`) to `"Call Request Submitted (Pending Review)"`, add time-slot + timezone inputs, reject past dates/duplicates, and add an Investor Appointments list in `InvestorGuidedDiscovery.tsx` / `InvestorProfileView.tsx`.
6. **Direct Chat & Notification Sync (`REQ-MSG-03`):**
   - Separate pending-connection badge from unread-message count (`App.tsx:71-81` vs `103`), sync `activeConnectionId` in `DirectChatView.tsx` on `initialConnectionId` prop change, remove false `"Encrypted Channel"` badge (`DirectChatView.tsx:437`), replace external GitHub icon in `notifications.ts:90` with local `/favicon.svg`, and replace `alert()` popups with inline error banners.

---

## 5. Backward Compatibility Matrix

### 5.1 Safe Backward-Compatible Additions (Keep Legacy & Seed Flows Green)
1. **Dual-Format Venture JSON Reader:** `matching_service.py`, `ai_service.py`, `InvestorGuidedDiscovery.tsx`, and `filmVentureModel.ts` read v2.0 nested keys (`annual_financials`, `funding_components[]`, `calculated_metrics`, `custom_answers.founder_evidence.claims[]`) **and** fall back cleanly to legacy flat keys (`declared_monthly_revenue`, `annual_turnover`, `offered_interest_rate`, `tenure_months`) used by the `7` seeded ventures so existing Malabar/Film/Debt tests stay passing.
2. **Optional `calculated_metrics` & `reviewer_approved`:** `VentureDetailResponse.calculated_metrics` defaults to `null`/`{}` when absent; `ConnectionResponse.reviewer_approved` defaults cleanly in `types.ts` (`boolean`).
3. **Partial `PATCH /api/mandates/me`:** Making `firm_name: Optional[str] = None` in `InvestorMandateRequest` preserves full-object callers while unblocking partial updates from `InvestorGuidedDiscovery.tsx`.
4. **Seeded Connected Channel:** `seed_data.py` keeps `conn-rohan-malabar-01`, `conn-rohan-film`, and `conn-rohan-debt` seeded as `CONNECTED` with `investor_consent=True, founder_consent=True, reviewer_approved=True` so `test_direct_messaging_unlocked_when_connected` continues passing under strict consent rules.

### 5.2 Intentional Breaking Security & Policy Fixes (Do NOT Keep Legacy Behavior)
1. Rejecting unsigned/forged Bearer tokens (`401`) and removing `password123` / `Password123!` interchangeability.
2. Stopping `api.ts` from masking HTTP `401`/`403`/`422`/`500` errors with demo login/seed fallbacks.
3. Enforcing `403` on unauthorized `/mandates`, `/matches`, `/appointments`, `/ventures/{id}/images`, and `/api/dev/reset` in production.
4. Enforcing `REQUESTED -> CONNECTED` mutual consent and `403` on premature/declined `POST /messages`.
5. Removing fabricated `"VERIFIED"` / `"✓ Checked by Nivesha"` defaults when categories are missing.

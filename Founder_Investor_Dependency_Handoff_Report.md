# Nivesha Ventures — Founder–Investor Technical Dependency & Handoff Report

**Author:** Poorvisha (Founder Side Owner)  
**Recipient:** Teja (Investor Side Owner)  
**Date:** 2026-12-02  
**Mode:** Strictly Read-Only Baseline Assessment (No code, schema, `.env`, seed data, or live DB modified)  
**Repository:** `c:\Users\poorv\OneDrive\Desktop\OTTOBON\Nivesha Ventures\nivesha_ventures`

---

## Unavailable Source Documents Notice
The following documents referenced in the request are **not present in this repository checkout** and therefore could not be inspected:
- The **six external project documents** (beyond `README.md`, `supabase_schema.sql`, `backend/.env.example`, `docs/design-reference.html`, `NIVesha_Current_State_And_Pending_Work.md`, and `NIVesha_Requirements_Traceability.csv`).
- The **Universal Application Architecture & AI-Assisted Build Playbook**.
- The **Two-Person Collaborative Engineering Directive** and **Two-Person Execution Plan**.

All technical facts below are verified strictly from static inspection of the current codebase (`c202aae`), existing audit reports in the workspace root, and local Git output. Runtime `pytest` execution is blocked in this sandbox (`Access is denied` on Python), and live PostgreSQL connectivity was not executed.

---

## 1. Current Git Branch, Commit & Uncommitted Changes

| Git Dimension | Verified State |
| :--- | :--- |
| **Active Branch** | `Poori` at `c202aae` (`add AI chat service, backend schemas, frontend chat widget, and related tests`) |
| **Remote `origin/main` Divergence** | `0` ahead / `0` behind (`HEAD == c202aae09b23c43a2a455aa21bd839088a6dda14`) |
| **Local `main` Branch** | `27c389d` (`[origin/main: behind 1] Merge remote-tracking branch 'origin/sampath'`) |
| **Staged Changes** | `0` files |
| **Unstaged Local Modifications** | `5` files (`+377 / -58` lines):<br>• `backend/app/services/ai_service.py`<br>• `backend/tests/test_api.py`<br>• `frontend/src/App.tsx`<br>• `frontend/src/components/ChatbotWidget.tsx`<br>• `frontend/src/shared/api.ts` |
| **Database Config State** | `backend/.env` has `DATABASE_URL` set (`SET_ACTIVE`); `backend/nivesha.db` remains on disk. Live Postgres connection is unverified in sandbox. |

> **Handoff Note on Uncommitted Changes:** All `5` unstaged modifications are Copilot response/context fixes that touch **Teja-owned / shared files** (`ai_service.py`, `ChatbotWidget.tsx`, `api.ts`, `App.tsx`, `test_api.py`). Zero uncommitted Founder-side fixes exist in the working tree. We must decide whether to hand off/merge these 5 diffs before starting Phase 1.

---

## 2. Current Founder-Side Implementation Status & Preserved Functionality

### 2.1 Verified Existing Behavior (Must Be Preserved)
1. **12-Step Click-First Founder Discovery:** `FounderOnboarding.tsx` + `GET /api/onboarding/questions?v1_only=true&stage=founder_discovery` + `POST /api/onboarding/analyze` + `POST /api/onboarding/submit` (`onboarding.py:21-33,127-243`) persist `FounderProfile` and upsert basic `Venture` deal terms.
2. **Founder Profile Editor:** `GET/PATCH /api/onboarding/founder-profile` (`onboarding.py:60-124`) + `FounderDashboard.tsx:1664-1790` keep email, role, and `past_resilience_verified` immutable.
3. **10-Section Founder Dashboard & Custom Sections:** `FounderDashboard.tsx` edits deal terms, 10 narrative sections (`venture_overview`..`evidence_and_next_steps`), and unlimited `custom_sections` via `PATCH /api/ventures/{id}`.
4. **Existing Seeded Ventures & Film Workflows:** All `7` seeded ventures (`Malabar Coast Kitchen`, `Garuda Film`, `StrideCraft Footwear`, `Apex Precision Engineering`, `GramaBlink`, `Varma Multispeciality Care`, `Suryam Meadows`) and `VenturePDPView.tsx` / `features/venture/film/*` must remain intact (no PDP modifications in this scope).

### 2.2 Pending Tasks Within Poorvisha's Responsibility
1. **Authentication & Session Hardening (`P0`):**
   - Implement cryptographic signature verification on local Bearer tokens (`auth.py:90-98`), mandate non-default `JWT_SECRET` (`auth.py:24`), remove `password123` / `Password123!` interchangeability (`auth.py:39-45`), block `role=REVIEWER` on `POST /api/auth/register` (`schemas.py:32`), and gate `POST /api/dev/reset` (`main.py:63-70`) + demo seeding (`main.py:27-29`) behind development-only + `REVIEWER` checks.
2. **First-Time Venture Creation & Media Ownership (`P0`):**
   - Fix `POST /api/ventures` (`ventures.py:161-180`) dropping `proposed_arrangement`, `arrangement_details`, `operating_track_record`, `growth_plan`, `continuity_plan`, `due_diligence_findings`, `missing_information`, and `venture_story`.
   - Add founder-ownership check on `POST /api/ventures/{id}/images` (`ventures.py:229-260`).
3. **Evidence Separation & Reviewer Control (`P0`):**
   - Move founder evidence submissions into `custom_answers.founder_evidence.claims[]` (`#73–#77`).
   - Block `FOUNDER` writes to `due_diligence_findings` on both `POST` and `PATCH` (strictly `REVIEWER`-controlled), and fix `FounderDashboard.tsx` / `FounderGuidedJourney.tsx` self-`VERIFIED` bug.
4. **Founder Page 77-Field Upgrade + 14 Financial Calculations (`P0`/`P1`):**
   - Implement Pydantic contracts & field-level applicability (`PROVIDED | NOT_APPLICABLE | NOT_AVAILABLE | PENDING_EVIDENCE`) across existing JSONB columns (`51` missing + `26` partial = `77` core requirements).
   - Support multi-component `funding_components[]` inside `arrangement_details` (`5` arrangement types) + `6` industry panels (`custom_answers.industry_metrics`) without losing Story Builder inputs (`FounderGuidedJourney.tsx:93-126`).
   - Implement `Decimal`-safe `financial_metrics_service.py` for all `14` derived metrics with explicit input contracts, formula versions, and `INSUFFICIENT_INPUTS` / `INVALID_INPUTS` states.
   - Fix `FounderGuidedJourney.tsx` bugs (`$\div$` at `L889`, dark preview contrast at `L1640`, reopen hydration, and `FOOD HOSPITALITY` casing mismatch with `FounderDashboard.tsx`).
5. **Consent & Messaging Enforcement (`P0`):**
   - Restore `REQUESTED` initial status in `POST /api/connections/request` (`connections.py:131-159`), change `reviewer_approved` default from `TRUE` to `FALSE` (`models.py:236`, `supabase_schema.sql:175`), and enforce `403` in `POST /api/connections/{id}/messages` (`messages.py:74-79`) for `REQUESTED`/`DECLINED` channels + `min_length=1` on `MessageSendPayload.content`.
6. **Database Migrations & Packaging (`P1`):**
   - Add `backend/requirements.txt`, Alembic migration baseline, `UniqueConstraint(venture_id, mandate_id)` on `match_cases`, and complete RLS policies across all `10` tables in `supabase_schema.sql`.

---

## 3. Existing API Endpoints, Schemas, DB Fields, IDs & Business Statuses in Shared Dependencies

| Layer | Exact Identifiers Involved in Cross-Team Dependencies |
| :--- | :--- |
| **Auth Endpoints & Schemas** | `POST /api/auth/register` (`UserRegisterRequest`), `POST /api/auth/login` (`UserLoginRequest`, `TokenResponse`), `GET /api/auth/me` (`UserResponse`), `POST /api/dev/reset` |
| **Venture Endpoints & Schemas** | `GET /api/ventures` (`VentureCardResponse`), `GET /api/ventures/{id}` (`VentureDetailResponse`), `POST /api/ventures` (`VentureCreateRequest`), `PATCH /api/ventures/{id}` (`VentureUpdateRequest`), `POST /api/ventures/{id}/images` (`AddImageRequest`), `POST /api/onboarding/submit` |
| **Investor / Match / Appt Endpoints** | `GET /api/mandates`, `GET/PATCH /api/mandates/me` (`InvestorMandateRequest`/`Response`), `POST /api/matches/run`, `GET /api/matches`, `GET /api/matches/recommended`, `GET /api/matches/{id}`, `PATCH /api/matches/{id}/review`, `GET/POST /api/appointments`, `PATCH /api/appointments/{id}/status` |
| **Consent / Messaging / AI Endpoints** | `GET /api/connections`, `POST /api/connections/request` (`ConnectionRequestPayload`), `POST /api/connections/{id}/consent` (`ConsentPayload`), `GET/POST /api/connections/{id}/messages` (`MessageSendPayload`), `GET /api/connections/messages/unread`, `POST /api/ai/chat` (`AIChatRequest`/`Response`) |
| **Key Database Columns (`models.py`)** | `users.{id, role}`, `ventures.{id, founder_id, sector, stage, proposed_arrangement, capital_target, ticket_min, ticket_max, verification_status, version, arrangement_details, operating_track_record, growth_plan, continuity_plan, due_diligence_findings, missing_information, venture_story, custom_answers}`, `match_cases.{id, venture_id, mandate_id, venture_version, mandate_version, outcome, review_stage}`, `connections.{id, venture_id, investor_id, status, investor_consent, founder_consent, reviewer_approved}`, `appointment_requests.{id, match_case_id, venture_id, investor_id, founder_id, status}` |
| **Business Status Enums** | • `UserRole`: `INVESTOR`, `FOUNDER`, `REVIEWER`<br>• `VerificationStatus`: `VERIFIED`, `PARTIALLY_VERIFIED`, `UNDER_REVIEW`, `DRAFT`<br>• `MatchOutcome`: `POTENTIALLY_SUITABLE`, `UNSUITABLE`, `NEEDS_MORE_INFORMATION`<br>• `ReviewStage`: `DRAFT`, `AWAITING_REVIEW`, `APPROVED_FOR_FACILITATION`, `APPOINTMENT_REQUESTED`, `APPOINTMENT_SCHEDULED`, `CLOSED`<br>• `ConnectionStatus`: `REQUESTED`, `APPROVED`, `CONNECTED`, `DECLINED`<br>• `AppointmentStatus`: `REQUESTED`, `CONFIRMED_SIMULATED`, `DECLINED` *(note: `api.ts:151` returns invalid `'PENDING_FOUNDER_REVIEW'`)* |

---

## 4. Technical Dependency Matrix (Bi-Directional: Poorvisha ↔ Teja)

### 4A. What Teja's Investor Side Depends On From Poorvisha (`DEP-01`..`DEP-08`)

| Dependency ID | Description | Provider | Consumer | Related Files | Current Implementation | Required Change | Expected Input & Output | Required-by Milestone | Status | Acceptance Criteria |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **DEP-01** | Persist full venture dossier & arrangement on first-time `POST /api/ventures` | Poorvisha | Teja (PDP, Discovery, Matching, AI) | `backend/app/api/ventures.py`, `schemas.py`, `FounderGuidedJourney.tsx` | **Verified:** `ventures.py:161-180` ignores `proposed_arrangement`, `arrangement_details`, `operating_track_record`, `growth_plan`, `continuity_plan`, `due_diligence_findings`, `missing_information`, `venture_story`. | **Proposed:** Persist all authorized founder-controlled fields from `VentureCreateRequest` into `Venture(...)` (excluding `due_diligence_findings`). | **In:** `VentureCreateRequest` JSON.<br>**Out:** `VentureDetailResponse` with all populated fields & `verification_status=UNDER_REVIEW`. | Milestone 1 (Backend Foundation) | **BROKEN** | Creating a venture via `POST /api/ventures` returns non-empty `venture_story`, `arrangement_details`, and `proposed_arrangement` on subsequent `GET /api/ventures/{id}`. |
| **DEP-02** | Canonical Sector, Stage & Arrangement taxonomy | Poorvisha | Teja (`matching_service.py`, Investor filters) | `FounderGuidedJourney.tsx`, `FounderDashboard.tsx`, `onboarding.py`, `schemas.py` | **Verified:** Story Builder saves `'FOOD HOSPITALITY'` (`L415`), Dashboard uses `'Food & Hospitality'`, `matching_service.py` checks exact `.upper()` / substring. | **Proposed:** Standardize canonical enum/keys for the `6` industries, `5` arrangements, and stages across Founder UI & `schemas.py`. | **In:** Canonical sector/stage/arrangement keys.<br>**Out:** Consistent DB strings matching Teja's normalizer. | Milestone 1 (Backend Foundation) | **BROKEN** | Venture saved from either Story Builder or Dashboard evaluates identically in 7-point matching without false mismatches. |
| **DEP-03** | Structured 77-field Founder Intelligence + 14 calculated metrics | Poorvisha | Teja (AI Copilot, Investor Discovery) | `schemas.py`, `ventures.py`, `financial_metrics_service.py` (new), `FounderDashboard.tsx` | **Verified:** `51` missing & `26` partial fields; `0/14` backend metrics implemented; `funding_components[]` absent. | **Proposed:** Add versioned JSON contracts in existing `Venture` columns + `Decimal`-safe 14-metric calculator + applicability states (`PROVIDED \| NOT_APPLICABLE \| NOT_AVAILABLE \| PENDING_EVIDENCE`). | **In:** Structured financial/growth/arrangement JSON.<br>**Out:** `VentureDetailResponse` with `calculated_metrics` (`value`, `status`, `formula_version`, `period`, `assumptions`, `source_inputs`). | Milestone 2 (Financial Intelligence) | **MISSING** | API returns deterministic `calculated_metrics` for valid inputs and explicit `INSUFFICIENT_INPUTS` for missing/N/A data (never `0`). |
| **DEP-04** | Separate Founder Evidence (`custom_answers`) from Reviewer Findings (`due_diligence_findings`) + confidentiality tags | Poorvisha | Teja (`ai_service.py`, Investor PDP/Discovery) | `ventures.py`, `schemas.py`, `FounderDashboard.tsx`, `FounderGuidedJourney.tsx` | **Verified:** Founders write `evidence_checklist` into `due_diligence_findings` (`FounderDashboard.tsx:311-315`) and can self-mark `VERIFIED`. | **Proposed:** Store founder claims in `custom_answers.founder_evidence.claims[]` with `confidentiality_level`; reject/ignore founder writes to `due_diligence_findings`. | **In:** Founder `claims[]` payload.<br>**Out:** `custom_answers.founder_evidence` persisted; `due_diligence_findings` unchanged unless `REVIEWER`. | Milestone 1 (Backend Foundation) | **BROKEN** | `PATCH /ventures/{id}` by `FOUNDER` cannot alter `due_diligence_findings`; claims carry `data_classification` & `confidentiality_level`. |
| **DEP-05** | `venture.version` increment & material-edit invalidation signal | Poorvisha | Teja (`matching_service.py`, `matches.py`) | `ventures.py`, `onboarding.py`, `models.py` | **Verified:** `ventures.py:214` & `onboarding.py:231` increment `venture.version` without flagging or invalidating `MatchCase` rows. | **Proposed:** On material `Venture` updates, increment `version`, reset prior `VERIFIED` status if required, and emit/call Teja's stale-match invalidation hook. | **In:** `PATCH /ventures/{id}` or `POST /onboarding/submit`.<br>**Out:** Updated `venture.version` + stale `MatchCase` approvals reset to `AWAITING_REVIEW`. | Milestone 2 (Integrity & Lifecycle) | **MISSING** | Editing capital target, arrangement, or financials increments `venture.version` and invalidates prior `APPROVED_FOR_FACILITATION` matches. |
| **DEP-06** | Cryptographic auth validation & `REVIEWER` registration block | Poorvisha | Teja (all Investor/Match/Appt/AI endpoints) | `backend/app/api/auth.py`, `schemas.py`, `main.py` | **Verified:** `auth.py:90-98` never verifies local token signature; `auth.py:39-45` swaps `password123`/`Password123!`; `schemas.py:32` allows `REVIEWER` signup; `/api/dev/reset` unauthenticated. | **Proposed:** Verify HMAC-SHA256 signature with mandatory `JWT_SECRET`, remove password backdoor, restrict `/register` to `FOUNDER`/`INVESTOR`, protect `/api/dev/reset`. | **In:** `Authorization: Bearer <token>`.<br>**Out:** Valid `User` or `401`/`403` on forged/unauthorized requests. | Milestone 1 (Security Blocker) | **BROKEN** | Forged base64 tokens return `401`; registering with `role=REVIEWER` returns `403`; `/api/dev/reset` returns `403` in prod. |
| **DEP-07** | Mutual 3-party consent & `POST /messages` `403` gate | Poorvisha | Teja (Investor Inquiry, `DirectChatView`, `VenturePDPView`) | `connections.py`, `messages.py`, `models.py`, `supabase_schema.sql` | **Verified:** `connections.py:131-159` auto-sets `CONNECTED` + all consents `True`; `messages.py:74-79` auto-upgrades `REQUESTED`/`DECLINED` to `CONNECTED`. | **Proposed:** `POST /connections/request` creates `REQUESTED` (`founder_consent=False`, `reviewer_approved=False`); `POST /messages` returns `403` unless `status == CONNECTED`. | **In:** `ConnectionRequestPayload` / `MessageSendPayload`.<br>**Out:** `REQUESTED` connection; `403` on premature/declined messages. | Milestone 1 (Security & Consent Blocker) | **BROKEN** | Investor request stays `REQUESTED` until Founder + Reviewer approve; `POST /messages` on `REQUESTED`/`DECLINED` returns `403`. |
| **DEP-08** | Postgres schema parity, `reviewer_approved DEFAULT FALSE`, RLS & `requirements.txt` | Poorvisha | Teja (all DB-backed Investor/Matching services & CI) | `supabase_schema.sql`, `models.py`, `main.py`, `alembic/` (new), `requirements.txt` (new) | **Verified:** `supabase_schema.sql:175` & `models.py:236` default `reviewer_approved=TRUE`; RLS on only `2/10` tables; no `requirements.txt` or Alembic; `seed_database` runs in prod. | **Proposed:** Fix `DEFAULT FALSE`, add `UniqueConstraint(venture_id, mandate_id)`, enable RLS on all 10 tables, gate `seed_database` to non-prod, commit `requirements.txt` + Alembic. | **In:** Clean Postgres DB + `DATABASE_URL`.<br>**Out:** 10 synced tables, `0` unintended demo seeds in prod. | Milestone 1 (DB Readiness) | **PARTIAL / MISSING** | Fresh Postgres migration passes schema check; `pytest` installs cleanly from `requirements.txt`. |

### 4B. What Poorvisha's Founder Side Depends On From Teja (`DEP-09`..`DEP-14`)

| Dependency ID | Description | Provider | Consumer | Related Files | Current Implementation | Required Change | Expected Input & Output | Required-by Milestone | Status | Acceptance Criteria |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **DEP-09** | Fix `Api.request()` error handling & `VITE_API_BASE_URL` | Teja | Poorvisha (Founder Login, Profile, Story Builder, Dashboard) | `frontend/src/shared/api.ts` | **Verified:** `api.ts:26` hardcodes `localhost:8000`; `api.ts:76-154` catches HTTP `401`/`403`/`500` into mock fallbacks (`SEED_VENTURES`, fake login). | **Proposed:** Separate network failures from `!res.ok` HTTP errors so `4xx`/`5xx` always reject cleanly; read `VITE_API_BASE_URL`. | **In:** `Api.login()` / `Api.updateMyVenture()` HTTP `401/422/500`.<br>**Out:** Rejected promise with backend `detail` message (never mock data). | Milestone 1 (Auth & Data Integrity) | **BROKEN** | Wrong Founder password shows real `401` error; failed venture save shows real error instead of fake success/fallback. |
| **DEP-10** | Logout/account-switch state reset & URL deep-linking | Teja | Poorvisha (Multi-Founder testing, Founder Dashboard isolation) | `frontend/src/App.tsx`, `frontend/src/shared/api.ts` | **Verified:** `App.tsx` retains `onboardingPayload`, `selectedVentureDetail`, `activeChatConnectionId`, `seenMsgIdsRef` on switch; `api.ts:195-198` leaves `nv_mandate`; no URL routing. | **Proposed:** Reset all user-scoped React state/refs and `localStorage` keys on logout/user switch; sync `activeTab`/`selectedVentureId` to URL query/hash. | **In:** `handleLogout()` or user switch.<br>**Out:** Clean zero-leak initial state + shareable `?venture=<id>` URLs. | Milestone 2 (UX & Isolation) | **PARTIAL / BROKEN** | Switching from Founder A to Founder B clears all prior venture/onboarding/chat state. |
| **DEP-11** | Matching Engine consumption of `venture.version` & Dimension 6/7/Missing-Info fixes | Teja | Poorvisha (Founder Match visibility & re-review lifecycle) | `backend/app/services/matching_service.py`, `matches.py` | **Verified:** `matching_service.py:190-211` reads unpopulated `repayment_schedule`; `L247` requires literal `'missing'`/`'pending'` keywords; `L402-410` overwrites MatchCase without resetting `review_stage`. | **Proposed:** Consume `venture.version` drift to mark stale cases & reset `APPROVED_FOR_FACILITATION`; fix Dimension 6 (`expected_holding_period_months`/`tenure_months`) & `missing_information` trigger; deduplicate Malabar seed case. | **In:** Updated `Venture` + `InvestorMandate`.<br>**Out:** Accurate `MatchCase` (`NEEDS_MORE_INFORMATION` when gaps exist; stale approvals reset). | Milestone 2 (Matching & Lifecycle) | **BROKEN / MISSING** | Updating Founder terms flags/re-evaluates matches accurately and clears prior `APPROVED_FOR_FACILITATION`. |
| **DEP-12** | AI Copilot authorized retrieval, 14-metric grounding & confidentiality redaction | Teja | Poorvisha (Founder Co-pilot & Investor Q&A on Founder data) | `backend/app/services/ai_service.py`, `ChatbotWidget.tsx` | **Verified:** `_serialize_venture_for_ai` lacks new 77 fields & 14 metrics; exposes `due_diligence_findings` & `missing_information` to unconnected investors; has `5` unstaged diffs in `Poori`. | **Proposed:** Read `custom_answers.founder_evidence`, structured financials & `calculated_metrics`; enforce `confidentiality_level` & pre-consent redaction (no indirect metric leakage of restricted profit); support missing-info clarification path. | **In:** `AIChatRequest` + `User` role/connections.<br>**Out:** Grounded reply hiding `POST_CONSENT` / restricted fields from unauthorized callers. | Milestone 3 (AI Copilot Integration) | **PARTIAL** | Unconnected investor asking about confidential net profit / restricted metrics receives redaction notice, not leaked numbers. |
| **DEP-13** | Role/ownership guards on Investor mandates, MatchCase review & Appointments | Teja | Poorvisha (Protecting Founder ventures from unauthorized approvals/calls) | `investors.py`, `matches.py`, `appointments.py` | **Verified:** `GET /mandates` open to Founders; `GET /matches/{id}` open to all; `PATCH /matches/{id}/review` & `PATCH /appointments/{id}/status` lack `REVIEWER` checks; Founder/Reviewer `POST /appointments` picks arbitrary first Investor. | **Proposed:** Enforce `REVIEWER` on match review & appointment confirmation, ownership on `GET /matches/{id}`, explicit `investor_id` + `match_case_id` validation on `POST /appointments`. | **In:** Investor/Founder mutation on review/appointment.<br>**Out:** `403 Forbidden` unless authorized `REVIEWER` or owner. | Milestone 1 (Security Blocker) | **BROKEN** | Investor cannot self-approve a MatchCase (`403`) or self-confirm an Appointment (`403`) on a Founder's venture. |
| **DEP-14** | Shared TypeScript types (`types.ts`) & CI regression suite | Teja | Poorvisha (Frontend type safety & shared PR verification) | `frontend/src/shared/types.ts`, `backend/tests/test_api.py` | **Verified:** `types.ts` lacks structured 77-field/14-metric/applicability types; `test_api.py` lacks negative `403`/consent/stale tests and is unrun in sandbox. | **Proposed:** Co-own `types.ts` updates matching `schemas.py` and integrate Poorvisha's new tests into CI (`pytest`, `oxlint`, `tsc`, `vite build`). | **In:** PRs touching shared contracts.<br>**Out:** Green CI build & regression suite. | Milestone 2–3 (Integration & QA) | **PARTIAL** | `tsc --noEmit`, `oxlint`, `vite build`, and full `pytest` pass on merged contracts. |

---

## 5. Missing / Incompatible Contracts & Proposed Changes Affecting Teja

### 5.1 Incompatible Contracts Requiring Immediate Reconciliation
1. **Consent Policy Conflict (`connections.py` vs. `FounderDashboard.tsx` / FAQ #5):** Commit `5023659` introduced auto-connect (`CONNECTED` immediately), breaking Founder consent UI and contradicting `LandingPageView` FAQ #5. Both developers must ratify restoring the 3-party `REQUESTED -> CONNECTED` flow (`DEP-07`).
2. **Evidence Ownership Conflict:** Frontend currently writes founder checklist items into `due_diligence_findings` (`FounderDashboard.tsx:311-315`). Moving founder evidence to `custom_answers.founder_evidence.claims[]` (`DEP-04`) means Teja's `ai_service.py` (and future Investor/Reviewer views) must read founder claims from `custom_answers.founder_evidence` and treat `due_diligence_findings` as Reviewer-verified output only.
3. **Offline Appointment Status Mismatch:** `api.ts:151` returns `'PENDING_FOUNDER_REVIEW'`, which does not exist in `AppointmentStatus` (`REQUESTED`, `CONFIRMED_SIMULATED`, `DECLINED`).
4. **Sector/Stage String Mismatch:** `FounderGuidedJourney.tsx:415` emits `'FOOD HOSPITALITY'` while `FounderDashboard.tsx` and `matching_service.py` expect normalized labels/enums.

### 5.2 Proposed Founder-Side Changes That Impact Teja
- **New `VentureDetailResponse` JSON payloads (`DEP-03`, `DEP-04`):** `operating_track_record`, `growth_plan`, `arrangement_details.funding_components[]`, `continuity_plan`, `custom_answers.founder_evidence`, `custom_answers.industry_metrics`, plus read-only `calculated_metrics` will be added cleanly with backward-compatible optional defaults so existing Teja UI/PDP code does not break.
- **Strict `403` on Premature Messaging (`DEP-07`):** `DirectChatView` and `VenturePDPView` inquiry flows must handle `REQUESTED` state gracefully instead of assuming `POST /connections/request` immediately unlocks chat.
- **Version Bumps on Material Edits (`DEP-05`):** Teja's `MatchCase` queries/UI should check `match_case.venture_version < venture.version` to show stale indicators.

---

## 6. Shared Files & Database Migrations Requiring Prior Agreement

| Shared Artifact | Owner(s) | Why Prior Mutual Agreement Is Required |
| :--- | :--- | :--- |
| `backend/app/schemas/schemas.py` & `frontend/src/shared/types.ts` | Poorvisha + Teja | Defines `VentureCreateRequest`/`UpdateRequest`/`DetailResponse`, `calculated_metrics`, applicability enum, and `ConnectionResponse` (`reviewer_approved`). |
| `backend/app/models/models.py` & `supabase_schema.sql` / `alembic/` | Poorvisha (lead) + Teja | Fixing `reviewer_approved DEFAULT FALSE`, `UniqueConstraint(venture_id, mandate_id)` on `match_cases`, RLS across 10 tables. *(Note: 77 Founder fields require **zero** new tables/columns.)* |
| `backend/app/services/ai_service.py` & `frontend/src/components/ChatbotWidget.tsx` | Teja (lead) + Poorvisha | Consuming `custom_answers.founder_evidence`, 77 fields & 14 metrics while enforcing `confidentiality_level`; reconciling current unstaged diffs in `Poori`. |
| `frontend/src/shared/api.ts` & `frontend/src/App.tsx` | Teja (lead) + Poorvisha | Removing `401`/`500` mock fallbacks (`DEP-09`), clearing session caches (`DEP-10`), and reconciling current unstaged diffs in `Poori`. |
| `backend/app/main.py` | Poorvisha + Teja | Gating `seed_database(db)` & `/api/dev/reset` behind `ENVIRONMENT == "development"`. |

---

## 7. Implementation Sequencing, Blockers & Handoffs

### Recommended Sequence
1. **Handoff 0 (Day 0 — Before Coding):**
   - Decide disposition of the `5` unstaged Copilot diffs on `Poori`.
   - User runs the `3` read-only SQL inspection queries in Supabase SQL Editor (`information_schema.columns`, `pg_tables`, `pg_policies`) and confirms Postgres table state + runs local `python -c "... select 1"` check.
   - Sign off on the **6 Shared Contracts** (`DEP-01`..`DEP-14`).
2. **Phase 1 (Days 1–3 — Security, Auth, Consent & Core Persistence):**
   - **Poorvisha:** `DEP-06` (Auth/JWT/`/dev/reset`), `DEP-07` (Consent & Messaging `403`), `DEP-01` (`POST /ventures`), `DEP-04` (Evidence separation), `DEP-08` (`requirements.txt`, `DEFAULT FALSE`, RLS, seed guard).
   - **Teja (parallel):** `DEP-09` (`api.ts` error propagation), `DEP-13` (Mandate/MatchReview/Appointment `403` guards), `DEP-02` (normalizer alignment).
   - **Handoff Gate 1:** Jointly verify Auth + Consent + `POST /ventures` + RBAC negative tests (`401`/`403`).
3. **Phase 2 (Days 4–6 — 77-Field Contracts, 14 Calculations & Matching Sync):**
   - **Poorvisha:** `DEP-03` (Pydantic contracts, applicability rules, `funding_components[]`, `14` `Decimal` calculations) + `DEP-05` (version bump & stale signal).
   - **Teja (parallel):** `DEP-10` (cache reset + URL routing) + `DEP-11` (matching engine stale invalidation & Dimension 6/missing-info fixes).
   - **Handoff Gate 2:** Jointly verify all `14` calculations + stale-match invalidation after Founder edits.
4. **Phase 3 (Days 7–10 — Founder Page UI, AI Grounding & Full E2E Regression):**
   - **Poorvisha:** Upgrade `FounderDashboard.tsx` & `FounderGuidedJourney.tsx` (10-section structured UI, 5 arrangement + 6 industry panels, readiness meter, `N/A` controls).
   - **Teja:** `DEP-12` (AI Copilot integration + `confidentiality_level` redaction + 100+ investor Q&A validation).
   - **Handoff Gate 3:** Full positive/negative `pytest`, `oxlint`, `tsc --noEmit`, `vite build`, and Founder→Reviewer→Investor E2E walkthrough.

### Current Blockers
1. **Unverified Live Supabase Schema/Connectivity:** `DATABASE_URL` was set manually, but live Postgres table/RLS state is unverified until the 3 read-only queries and connection test run locally.
2. **Sandbox Python Execution Block:** `python -m pytest` fails with `Access is denied` inside this sandbox; backend tests must be run locally in your terminal.
3. **Missing External Playbook/Directive Docs:** Unavailable in checkout; contracts in Section 4 serve as the actionable baseline once mutually signed off.

---

## 8. Integration Acceptance Tests Required

| Integration Area | Positive Test Cases | Negative / Security Test Cases |
| :--- | :--- | :--- |
| **Auth & Sessions (`DEP-06`, `DEP-09`, `DEP-10`)** | Valid Founder/Investor login returns HMAC-signed token; `/auth/me` restores session; logout clears `nv_token`, `nv_user`, `nv_mandate` & React state. | Forged base64 token -> `401`; wrong password -> `401` (never simulated fallback); `POST /auth/register` with `REVIEWER` -> `403`; `POST /api/dev/reset` in prod -> `403`. |
| **Venture Persistence & Taxonomy (`DEP-01`, `DEP-02`)** | New Founder `POST /api/ventures` persists full 10 sections, `funding_components[]`, `industry_metrics`, and canonical sector/stage/arrangement. | Unauthenticated `POST /ventures` -> `401`; non-owner `POST /ventures/{id}/images` -> `403`; `UNDER_REVIEW` submit missing mandatory or invalid `N/A` -> `422`. |
| **Evidence Separation (`DEP-04`)** | Founder submits claims to `custom_answers.founder_evidence.claims[]` with period, classification & confidentiality; Reviewer updates `due_diligence_findings`. | Founder `POST`/`PATCH` attempting to mutate `due_diligence_findings` or set `VERIFIED` -> rejected/ignored (`403`/stripped). |
| **14 Financial Calculations (`DEP-03`)** | Known inputs for all 14 metrics return exact `Decimal`-rounded outputs with formula version, period, and source refs. | Zero/negative equity (`Debt/Equity`), missing discount rate (`NPV`), non-convergent `XIRR`, or `N/A` inputs return `INSUFFICIENT_INPUTS`/`INVALID_INPUTS` (never `0`). |
| **Consent, Messaging & RBAC (`DEP-07`, `DEP-13`)** | `POST /connections/request` -> `REQUESTED`; Founder consent + Reviewer approval -> `CONNECTED`; `POST /messages` succeeds (`201`). | `POST /messages` on `REQUESTED` or `DECLINED` -> `403`; Investor `PATCH /matches/{id}/review` -> `403`; Investor/Founder `PATCH /appointments/{id}/status` -> `403`. |
| **Stale Matching & AI Privacy (`DEP-05`, `DEP-11`, `DEP-12`)** | Material Founder edit bumps `venture.version`, resets `APPROVED_FOR_FACILITATION`, and AI answers authorized Investor questions accurately using `calculated_metrics`. | Unconnected Investor querying `POST_CONSENT` / restricted financials or metrics via `POST /ai/chat` receives redaction notice without leaked profit/values. |

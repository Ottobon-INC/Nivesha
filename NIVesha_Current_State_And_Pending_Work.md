# Nivesha Ventures — Current State & Pending Work Audit Report

**Audit Date:** 2026-12-01  
**Target Repository:** `c:\Users\poorv\OneDrive\Desktop\OTTOBON\Nivesha Ventures\nivesha_ventures`  
**Branch / Commit:** `Poori` @ `c202aae` (matches `origin/main` / `origin/HEAD`, clean working tree)  
**Deliverables Reconciled:**  
- Report: [NIVesha_Current_State_And_Pending_Work.md](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/NIVesha_Current_State_And_Pending_Work.md)  
- Traceability Matrix: [NIVesha_Requirements_Traceability.csv](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/NIVesha_Requirements_Traceability.csv) (`87` items)

> [!CAUTION]
> **Plan Certification Notice:** Formal plan certification **cannot yet be issued** because several foundational requirement documents (including `AGENTS.md`, a formal PRD/SRS, the Match Case Preparation Agent architecture spec, the Document Grant spec, and a written product decision on consent-gated vs. instant messaging) are absent from this checkout. All findings below reconcile against the provisional `87`-item ledger derived from repository sources and the audit scope checklist.

---

## A. Audit Scope, Source Register & Limitations

### A.1 Operating Constraints Honored
- **Read-only inspection:** Zero edits were made to any file inside `nivesha_ventures/`, `.env`, SQLite database (`backend/nivesha.db`), seed scripts, schemas, or UI layouts.
- **No external side effects:** Zero live requests were dispatched to Supabase Auth, Google Gemini / OpenAI endpoints, or email/notification providers.
- **Secret hygiene:** `.env` and `.env.example` were inspected exclusively for **variable names and presence**; no credentials, keys, or tokens are printed or stored in audit outputs.

### A.2 Source Register

| Source ID | File / Reference | Date / Version / Commit | Governs | Currency Status |
| :--- | :--- | :--- | :--- | :--- |
| **SRC-01** | `nivesha_ventures/README.md` | Current checkout (`c202aae`) | Positioning, ₹10L total raise assumption, fees ("To be confirmed"), non-custodial promise, 6 DD categories, 3 investor scenarios, Malabar Coast Kitchen case, 7-step Story Builder summary, legacy test claim ("6 tests passing") | **Uncertain / Partially Superseded** (documents only 1 of 7 ventures and 6 of 11 backend tests; step labels diverge from UI) |
| **SRC-02** | `nivesha_ventures/supabase_schema.sql` & `backend/supabase_schema.sql` | Current checkout (`c202aae`) | Target PostgreSQL enums, tables, indexes, RLS policies, and partial 9-user SQL seed | **Superseded / Divergent** (backend runs on SQLite; SQL seed omits 2 investors and all ventures/mandates/questions; RLS covers only 2 of 10 tables) |
| **SRC-03** | `nivesha_ventures/backend/.env.example` & `.env` | Current checkout | Configuration keys (`PLATFORM_NAME`, `ENVIRONMENT`, `SUPABASE_*`, `DATABASE_URL`, `NIVESHA_DILIGENCE_ASSISTANT_*`) | **Current** (`ENVIRONMENT=production`, `DATABASE_URL` commented out, `JWT_SECRET` absent) |
| **SRC-04** | `nivesha_ventures/backend/app/core/config.py` | Current checkout | Authoritative runtime constants (`MIN_OPPORTUNITY_AMOUNT = 1000000.0`, `COMMERCIAL_FEE_STATUS = "To be confirmed"`, legal disclaimers) | **Current** |
| **SRC-05** | `nivesha_ventures/backend/tests/test_api.py` | Current checkout (`c202aae`) | Executable specification of 11 API contract & scenario tests | **Current (code)** / **Unverified at runtime** |
| **SRC-06** | Local Git History (`f4e9329`, `d43e885`, `14cd027`, `42b5d54`, `1683114`, `1bc9880`, `5b8ad9f`, `5023659`, `52225f3`, `2cb9cd0`, `086697c`, `c202aae`) | Through `c202aae` | Chronological feature additions and commit `5023659` consent/DM refactor | **Current** (exposes unratified behavioral divergence on consent gating) |
| **SRC-07** | `nivesha_ventures/docs/design-reference.html` | Current checkout | Visual/design reference tokens | **Current (reference)** |
| **SRC-08** | `nivesha_ventures/frontend/package.json`, `.oxlintrc.json`, `vite.config.ts`, `index.html` | Current checkout | Frontend dependency versions, lint rules, build setup | **Current** |
| **SRC-09** | Full Backend (`backend/app/**`) & Frontend (`frontend/src/**`) Codebase | Current checkout (`c202aae`) | Actual enforced backend behavior, data models, UI states, and client API behavior | **Current (Authoritative As-Built)** |

### A.3 Missing Sources Preventing Full Plan Certification
1. `AGENTS.md` or project governance rules file (absent from repository root and parent workspace).
2. Formal Product Requirements Document (PRD), Software Requirements Specification (SRS), or approved feature backlog detailing acceptance criteria beyond `README.md`.
3. Specification for the **Match Case Preparation Agent** (background completeness, evidence extraction, discrepancy checks, retry semantics).
4. Specification for **Document Uploads & Document Grants** (recipient, purpose, scope, expiry, revocation rules).
5. Approved change decision resolving the conflict between consent-gated messaging (`README.md`, `LandingPageView.tsx` FAQ #5, `DirectChatView.tsx`, `FounderDashboard.tsx`) and instant auto-connect introduced in commit `5023659`.
6. Original approved definition of the **7-step Story Builder** (to reconcile `README.md` step labels against `FounderGuidedJourney.tsx`) and formal inclusion status for the Film PDP / Generic PDP / 6 added ventures (`EXT-01`..`EXT-03`).

### A.4 Execution & Inspection Coverage Limitations
- **Static Inspection:** 100% of backend files (`main.py`, `core/*`, `models/*`, `schemas/*`, `services/*`, `seed/*`, all 10 routers in `app/api/*`, `tests/test_api.py`, `.env.example`, `.env` var names, `supabase_schema.sql`) and 100% of frontend files (`src/App.tsx`, `src/shared/*`, `src/components/*`, `src/features/**` including all 13 modular `venture/film/*` files) were read and analyzed.
- **Executed Safe Checks:** Frontend `npm run lint` (`oxlint`), `npx tsc --noEmit`, `npm run build`, and codebase keyword scans succeeded cleanly in sandbox.
- **Blocked / Withheld Checks:**
  - `python -m pytest -v` failed inside the Windows sandbox with `Access is denied` (`UnauthorizedAccessException`) on `C:\Users\poorv\python.exe`, and unsandboxed execution (`BypassSandbox: true`) is blocked by environment security policy. All 11 backend tests in `test_api.py` were inspected statically but **not executed**.
  - Live interactive browser walkthroughs against a running backend and live external Supabase Auth / Gemini API calls were **not executed** per operating constraints.

---

## B. Current Application Overview

### B.1 Verified Technology Stack
- **Frontend:** React (`19.x` via `package.json`), TypeScript, Vite (`8.x` / `tsc -b && vite build`), `oxlint`, CSS design system (`index.css`, modular film PDP stylesheets). Zero URL router library is installed (`window.location` routing is absent).
- **Backend:** FastAPI + SQLAlchemy (`backend/app/main.py`, `models/database.py`), Pydantic v2 (`schemas/schemas.py`), `supabase` Python client (`core/supabase.py`), custom Gemini/OpenAI REST helper (`services/ai_service.py`). **No `requirements.txt` or `pyproject.toml` exists in `backend/`.**
- **Active Database:** **Local SQLite (`backend/nivesha.db`)** — `DATABASE_URL` is commented out in `backend/.env`, causing `database.py:23-30` to fall back to SQLite. `Base.metadata.create_all()` initializes tables on startup with no Alembic migrations.
- **Authentication & AI Integrations:** `backend/.env` declares `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWKS_URL`, `NIVESHA_DILIGENCE_ASSISTANT_API_KEY`, `NIVESHA_DILIGENCE_ASSISTANT_API_URL`, and `NIVESHA_DILIGENCE_ASSISTANT_MODEL`. In practice, `SUPABASE_JWKS_URL` is unused in `auth.py`, `JWT_SECRET` is absent from `.env` (falling back to a hardcoded literal), and AI calls gracefully fall back to deterministic rule-based text if unconfigured/offline.

### B.2 Roles & Core Capabilities
1. **Unauthenticated / Public Visitor:** Views landing page (`LandingPageView.tsx`), platform boundaries, FAQs, demo account guide, and a fallback-cached venture showcase (`401` on live `/api/ventures` is masked by `api.ts`). Cannot log into real backend without credentials, though demo credentials are displayed on-screen.
2. **Founder:** Completes 12-step click-first discovery (`FounderOnboarding.tsx`), generates Story Builder dossier across 7 steps (`FounderGuidedJourney.tsx`), edits venture terms, 10 narrative sections, custom sections, media URLs, evidence checklist, and Founder Profile (`FounderDashboard.tsx`), reviews pending connection requests, and chats in `DirectChatView.tsx`.
3. **Investor:** Completes 15-step click-first discovery with NL note prefill & conflict detection (`InvestorOnboarding.tsx`), configures inline mandate preferences, views Recommended For You & Venture cards (`InvestorGuidedDiscovery.tsx`), inspects Film/Generic Venture PDPs (`VenturePDPView.tsx`), submits inquiries/appointments, edits `InvestorProfileView.tsx`, and chats in `DirectChatView.tsx`.
4. **Reviewer (Nivesha Team):** Uses Platform Review Desk (`PlatformReviewView.tsx`) to inspect Match Cases, Appointments, Ventures, Mandates, and Working Assumptions (`/api/config`), advance Match Case review stages, confirm/decline appointments, and query the dual-perspective AI widget (`ChatbotWidget.tsx`).

### B.3 Implementation Reality Matrix (Live vs. Fallback vs. Mocked vs. Broken)

| Subsystem | Data Flow & Persistence Status |
| :--- | :--- |
| **Core Entities & DB** | Live SQLAlchemy ORM against **SQLite `backend/nivesha.db`** (`10` tables, `11` seeded users, `7` seeded ventures, `3` mandates, `3` connections, `7` messages, `27` onboarding questions). **Not connected to Supabase PostgreSQL** in current `.env`. |
| **Auth & Sessions** | Hybrid Supabase + local HMAC-like token scheme, **critically broken**: `auth.py:90-98` never verifies local token signatures; `auth.py:39-45` allows `password123`/`Password123!` interchangeability; `api.ts:93-154` catches HTTP `401`/`500` into offline simulated sessions. |
| **Frontend Offline Fallback** | **Mixed/Dangerous:** `fallbackData.ts` bundles stale 4-venture `SEED_VENTURES` (with old Malabar founder name) and mock token responses, served automatically whenever `Api.request()` throws — including on HTTP `401`/`403`/`500` responses! |
| **7-Point Matching** | Live backend deterministic scoring (`matching_service.py`) + 30-pt `InvestorProfile` tie-breaker (`rank_ventures_for_investor`), **partially broken** by missing `repayment_schedule` population, `missing_information` keyword requirement, substring/casing mismatches, duplicate Malabar seed row, and lack of stale-match invalidation. |
| **Consent & Messaging** | **Mocked/Bypassed:** UI (`FounderDashboard`, `DirectChatView`) assumes `REQUESTED -> CONNECTED` consent gate, while `connections.py:131-159` auto-unlocks `CONNECTED` immediately and `messages.py:74-79` auto-upgrades even `DECLINED` connections on `POST /messages`. |
| **Appointments** | **Simulated & Unprotected:** Confirmation uses explicit `CONFIRMED_SIMULATED` status (no calendar invite sent), `appointments.py:116-138` lacks `REVIEWER` auth, PDP UI shows `"Call Request Confirmed!"` prematurely, and offline fallback returns invalid `"PENDING_FOUNDER_REVIEW"`. |
| **Due Diligence Badges** | **Fabricated UI Fallbacks:** `VenturePDPView.tsx:432,548-551` and `InvestorGuidedDiscovery.tsx:861-864` fabricate `"✓ Checked by Nivesha"` and `"VERIFIED"` / `"CHECKED_AGAINST_SOURCE"` when categories or verification are absent. |
| **AI Assistant & Onboarding Copilots** | Onboarding analyzers (`ai_service.py:337-664`) are 100% deterministic regex/rule engines. `POST /api/ai/chat` supports Gemini/OpenAI REST calls with `<untrusted_data>` wrapping and deterministic fallback (LLM path unexecuted in audit). |
| **Document Storage, Grants, Background Jobs** | **Absent (Missing):** No document upload/storage, no `DocumentGrant` model/ACL, no reviewer verification controls (`verification_status` omitted from `VentureUpdateRequest`), and no Match Case Preparation Agent / async job queue. |

---

## C. Coverage Totals & Ledger Reconciliation

All figures below reconcile **1:1** with [NIVesha_Requirements_Traceability.csv](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/NIVesha_Requirements_Traceability.csv) (verified via `Import-Csv`: `87` total rows, `0` malformed rows).

### C.1 Overall Totals

| Metric | All Traceability Rows (`87`) | Provisional Planned (`REQ-*`: `83`) | Existing Untraced (`EXT-*`: `4`) |
| :--- | :---: | :---: | :---: |
| **COMPLETE** | **2** (`2.3%`) | 1 (`REQ-AI-05`) | 1 (`EXT-03`) |
| **PARTIAL** | **47** (`54.0%`) | 45 | 2 (`EXT-02`, `EXT-04`) |
| **MISSING** | **17** (`19.5%`) | 17 | 0 |
| **BROKEN** | **16** (`18.4%`) | 16 | 0 |
| **UNVERIFIED** | **5** (`5.7%`) | 4 | 1 (`EXT-01`) |
| **BLOCKED** | **0** (`0.0%`) | 0 | 0 |
| **SUPERSEDED / OUT OF SCOPE** | **0** (`0.0%`) | 0 | 0 |
| **Total Non-COMPLETE (Backlog)** | **85** (`97.7%`) | **82** | **3** |

**Priority Distribution across all `87` items:**  
- **P0 (Critical Security / Consent / Data Loss):** `12` (`REQ-AUTH-02`, `REQ-AUTH-03`, `REQ-AUTH-06`, `REQ-AUTH-08`, `REQ-FND-06`, `REQ-DD-01`, `REQ-MC-03`, `REQ-CON-01`, `REQ-CON-02`, `REQ-MSG-01`, `REQ-APT-03`, `REQ-OPS-05`)  
- **P1 (Core Functional / Integrity / Workflow Bugs):** `32`  
- **P2 (Behavioral / UX / Isolation / Validation Gaps):** `28`  
- **P3 (Enhancements / Future Scope / Complete Items):** `15` (includes the `2` `COMPLETE` items `REQ-AI-05` & `EXT-03`, leaving `13` pending `P3` items)

### C.2 Module-by-Module Reconciliation Table

| Module | Total | COMPLETE | PARTIAL | MISSING | BROKEN | UNVERIFIED | BLOCKED |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Public Website & Entry Flows (`REQ-PUB-*`) | 6 | 0 | 4 | 1 | 1 | 0 | 0 |
| Authentication, Accounts & Roles (`REQ-AUTH-*`) | 8 | 0 | 3 | 1 | 4 | 0 | 0 |
| Founder Onboarding & Story Builder (`REQ-FND-*`) | 8 | 0 | 5 | 0 | 1 | 2 | 0 |
| Investor Onboarding & Mandates (`REQ-INV-*`) | 7 | 0 | 4 | 1 | 1 | 1 | 0 |
| Due Diligence & Evidence (`REQ-DD-*`) | 6 | 0 | 2 | 3 | 1 | 0 | 0 |
| Seven-Point Matching (`REQ-MATCH-*`) | 9 | 0 | 7 | 0 | 2 | 0 | 0 |
| Match Cases & Lifecycle (`REQ-MC-*`) | 4 | 0 | 2 | 1 | 1 | 0 | 0 |
| Reviewer Workspace (`REQ-REV-*`) | 5 | 0 | 2 | 3 | 0 | 0 | 0 |
| Consent & Introductions (`REQ-CON-*`) | 5 | 0 | 1 | 3 | 1 | 0 | 0 |
| Messaging (`REQ-MSG-*`) | 3 | 0 | 2 | 0 | 1 | 0 | 0 |
| Appointments (`REQ-APT-*`) | 5 | 0 | 2 | 2 | 1 | 0 | 0 |
| AI Chatbot (`REQ-AI-*`) | 6 | 1 | 5 | 0 | 0 | 0 | 0 |
| Background Assistance (`REQ-BG-*`) | 1 | 0 | 0 | 1 | 0 | 0 | 0 |
| Data, Integrations & Operations (`REQ-OPS-*`) | 6 | 0 | 3 | 1 | 1 | 1 | 0 |
| Complete User Experience (`REQ-UX-*`) | 4 | 0 | 3 | 0 | 1 | 0 | 0 |
| Existing Not Traced to Plan (`EXT-*`) | 4 | 1 | 2 | 0 | 0 | 1 | 0 |
| **TOTAL** | **87** | **2** | **47** | **17** | **16** | **5** | **0** |

---

## D. Module-by-Module Findings & Reconciliations

### A. Public Website & Entry Flows (`REQ-PUB-01`..`06`)
- **What works:** `LandingPageView.tsx` renders platform positioning, 3 core pillars, Nivesha comparison, 4-step workflow, non-custodial boundary ("never hold funds"), 5 FAQs, demo access cards, and venture cards (`Explore Businesses` / `Start Here` CTAs). `GET /api/config` exposes `config.py` constants cleanly.
- **Broken & partial behaviors:**
  - `REQ-PUB-02` (**BROKEN**): `App.tsx:65` calls `Api.getVentures()` on unauthenticated page load. `GET /api/ventures` (`ventures.py:70-79`) returns `401 Unauthorized`, which `api.ts:93-135` catches into its offline fallback and replaces with stale 4-venture `SEED_VENTURES` from `fallbackData.ts` (including outdated Malabar founder `"Chef K. N. Madhavan"` instead of seeded `"Arjun Nair"`).
  - `REQ-PUB-04`: `fallbackData.ts:54-310` compiles private `due_diligence_findings` and full `venture_story` payloads into the public frontend bundle.
  - `REQ-PUB-01`: FAQ #5 (`LandingPageView.tsx:78-80`) promises 1-on-1 messaging opens only after founder review and acceptance, contradicting `connections.py` auto-connect; `LandingPageView.tsx` hardcodes `₹10L` instead of reading `/api/config`; footer uses impure `new Date().getFullYear()` flagged by `oxlint`.
  - `REQ-PUB-03`: `LoginModal.tsx:21-22` stays mounted (`if (!isOpen) return null` at L30) and initializes `isRegister` / `role` via `useState` only once on mount — subsequent opens from Founder vs. Investor CTAs retain stale tab/role selections.
  - `REQ-PUB-06`: `FounderOnboarding.tsx:362` presents `"Keep Amount & Join Waitlist"`, which does not persist any waitlist or enquiry record (no model/endpoint exists).

### B. Authentication, Accounts & Roles (`REQ-AUTH-01`..`08`)
- **Critical security failures (P0):**
  - `REQ-AUTH-03` (**BROKEN**): In `backend/app/api/auth.py:90-98`, `get_current_user` parses a local Bearer token by splitting on `.`, base64-decoding the payload, checking `exp`, and **never verifying any cryptographic signature**. Any forged string `<base64({"sub":"<user_id>","exp":9999999999})>.anything` authenticates as any user (including `REVIEWER`). `JWT_SECRET` in `auth.py:24` defaults to a hardcoded literal because `backend/.env` omits `JWT_SECRET`, and `SUPABASE_JWKS_URL` is unused.
  - `REQ-AUTH-02` (**BROKEN**): (1) `api.ts:93-115` throws `new Error(...)` on HTTP `!res.ok` *inside* its `try` block, so HTTP `401` on invalid login falls straight into the offline fallback `catch` block (`L115-153`), signing the user into a simulated demo session even on a wrong password! (2) `auth.py:39-45` treats `'password123'` and `'Password123!'` as equivalent valid passwords.
  - `REQ-AUTH-06` (**BROKEN**): Severe missing object-level & role-based guards:
    - `POST /api/ventures/{id}/images` (`ventures.py:229-260`) — any authenticated user can add/overwrite images on any venture.
    - `GET /api/mandates` (`investors.py:24-31`) — accessible to Founders and Investors, exposing all mandates.
    - `GET /api/matches/{id}` (`matches.py:162-171`) — any authenticated user can inspect any MatchCase.
    - `PATCH /api/matches/{id}/review` (`matches.py:174-189`) — **no `REVIEWER` check**, allowing Investors or Founders to mark any MatchCase `APPROVED_FOR_FACILITATION`.
    - `PATCH /api/appointments/{id}/status` (`appointments.py:116-138`) — **no `REVIEWER` check**, allowing Investors or Founders to confirm their own appointments.
  - `REQ-AUTH-08` (**BROKEN**): `backend/.env` sets `ENVIRONMENT=production`, yet `main.py:63-70` exposes an **unauthenticated `POST /api/dev/reset`** endpoint that drops and re-seeds all rows, and `Navbar.tsx` / `LoginModal.tsx` expose 1-click demo switchers for all 9 `demoAccounts.ts` profiles (7 founders + Rohan + Reviewer) with `'password123'`.
- **Additional auth gaps:**
  - `REQ-AUTH-01`: `UserRegisterRequest` (`schemas.py:32`) accepts `role: UserRole`, enabling API clients to register directly as `REVIEWER`.
  - `REQ-AUTH-04` / `REQ-AUTH-05`: `Api.logout()` clears `nv_token` and `nv_user` but leaves `localStorage['nv_mandate']`; `App.tsx` does not clear `onboardingPayload`, `selectedVentureDetail`, `activeChatConnectionId`, or `seenMsgIdsRef` on logout/account switch.
  - `REQ-AUTH-07`: No password reset, forgot-password UI, or account recovery endpoint exists.

### C. Founder Onboarding & 7-Step Story Builder (`REQ-FND-01`..`08`)
- **What exists:**
  - 12 V1 click-first discovery questions (`seed_data.py:1164-1401`, `FounderOnboarding.tsx`) covering business type/arrangement (`proposed_arrangement`), total raise (`capital_target`), ticket bounds (`ticket_min`/`ticket_max`), revenue stage (`stage`), business age & team, location (`location`), collateral/yield expectations, dilution comfort, operational continuity, update cadence (`update_cadence`), investor involvement (`investor_involvement_pref`), and pitch narrative.
  - Deterministic onboarding analyzer (`ai_service.py:337-477`) checking `< ₹10L` baseline, `> 16%` yield with collateral, equity vs. no-dilution conflict, continuity risk, scaling reality checks, and story prefill.
  - `FounderGuidedJourney.tsx` 7-step builder: Step 1 `Business Type & Industry`, Step 2 `Funding Structure & Terms`, Step 3 `Funding & Budget Breakdown`, Step 4 `Current State & Milestones`, Step 5 `Investor Compatibility`, Step 6 `Evidence & Documents` (6 DD categories + checklist), Step 7 `10-Section Story Review & Publish` (`Business Overview`, `The Funding Ask`, `Financial Reality & Numbers`, `Use of Funds`, `Why Customers Love Us`, `Growth Roadmap`, `Team & Continuity`, `Evidence & Proof`, `What Could Go Wrong`, `Investor Compatibility`).
  - `FounderDashboard.tsx` editor supporting all 10 story sections, unlimited custom sections, deal terms, media URLs, evidence checklist, connections, and Founder Profile editing.
- **Defects & mismatches:**
  - `REQ-FND-06` (**BROKEN / P0**): `POST /api/ventures` (`ventures.py:161-180`) instantiates `Venture(...)` using only core fields and **silently drops** `proposed_arrangement`, `arrangement_details`, `operating_track_record`, `growth_plan`, `continuity_plan`, `due_diligence_findings`, `missing_information`, and `venture_story`! Any brand-new founder completing the 7-step Story Builder loses all 10 story sections, arrangement details, and evidence checklist on save.
  - `REQ-FND-05`: Four Story Builder defects: (1) raw `$\div$` LaTeX literal renders in JSX (`FounderGuidedJourney.tsx:889`); (2) Live Preview modal banner uses dark text on a dark gradient background (`L1640`, unreadable contrast); (3) opening Story Builder on an existing venture ignores existing sector/stage/arrangement/diligence details in steps 1, 2, 4, and 6 (falling back to hardcoded Film defaults); (4) step titles diverge from `README.md:124` (`Business Identity`, `Funding Structure`, `Operating Reality`, `Financial & Commercial Plan`, `Continuity & Governance`, `Evidence Checklist`, `Final Preview`).
  - `REQ-FND-07`: `FounderGuidedJourney.tsx:415` writes uppercase space-joined strings (`'FOOD HOSPITALITY'`, `'MANUFACTURING CONSUMER'`) while `FounderDashboard.tsx` `<select>` expects display labels (`'Food & Hospitality'`, `'Manufacturing / Consumer Brand'`), silently resetting sector/stage on dashboard save. Editing a venture increments `version` without recalculating or flagging MatchCases.
  - `REQ-FND-08`: `pitch_deck_url` and `video_url` are saved in `FounderDashboard.tsx` but **never rendered** in `VenturePDPView.tsx` or `VentureDetailModal.tsx`; `FounderDashboard` lacks multi-image `gallery_urls` editing; `POST /ventures/{id}/images` lacks ownership check.
  - `REQ-FND-02`: `POST /api/onboarding/analyze` has no auth dependency.

### D. Investor Onboarding & Mandates (`REQ-INV-01`..`07`)
- **What exists:** 15 seeded questions (`seed_data.py:1405-1710`) covering background/experience, primary goals, time horizon, involvement, follow-up comfort, ticket range, risk tolerance, accepted structures, sectors, and target stages (with `locations` and `expected_evidence` captured in UI on Q15). `ai_service.py:480-664` parses natural-language notes via regex/keywords and detects conflicts (conservative risk vs. equity, passive involvement vs. early stage, short horizon vs. equity). `InvestorProfileView.tsx` loads/saves identity & 15 answers cleanly (forbids Founders via `403`). `/api/matches/recommended` (`REQ-INV-06`) ranks ventures using 70-pt mandate rules + 30-pt `InvestorProfile` signals.
- **Defects & gaps:**
  - `REQ-INV-05` (**BROKEN**): `InvestorGuidedDiscovery.tsx:304-305` saves `[selectedArrangement]` (single-element array) into both `accepted_arrangements` and `acceptable_structures`, **silently destroying** multi-arrangement selections configured during 15-step onboarding. Inline editor also lacks controls for sectors, stages, locations, horizon, mandatory toggles, and `min <= max` validation.
  - `REQ-INV-03`: Backend mandate schemas (`schemas.py`) do not validate `ticket_min <= ticket_max` or positive bounds; mandate resubmission overwrites `MatchCase` records without resetting `review_stage`.
  - `REQ-INV-06`: `matching_service.py:364` falls back to `pool = evaluated` when no `POTENTIALLY_SUITABLE` / `NEEDS_MORE_INFORMATION` deal exists, returning `UNSUITABLE` ventures in `"Recommended For You"` (capped at score `<= 35`).
  - `REQ-INV-07` (**MISSING**): No mandate `is_active` / pause / deactivation capability exists.

### E. Due Diligence & Evidence (`REQ-DD-01`..`06`)
- **The 6 planned categories (`README.md`):**
  1. `Operational Reality` (`operational_reality`)
  2. `Track Record` (`track_record`)
  3. `Market Viability` (`market_viability`)
  4. `Offered Security` (`offered_security`)
  5. `Business Continuity` (`business_continuity`)
  6. `Investor Compatibility` (`investor_compatibility`)
- **Critical findings:**
  - `REQ-DD-01` (**BROKEN / P0**): **Fabricated verification badges.** `seed_data.py` populates only 4/6 keys on Malabar (`854-859`) and custom keys on the other 6 ventures, while `schemas.py:68-74` `DiligenceBrief` uses 5 differently named keys. Whenever a key is absent from `due_diligence_findings`, `InvestorGuidedDiscovery.tsx:861-864` fabricates `"CHECKED_AGAINST_SOURCE: Standard verification criteria satisfied"`, `VenturePDPView.tsx:548-551` fabricates `"VERIFIED: Operational records checked"`, and `VenturePDPView.tsx:432` **hardcodes `"✓ Checked by Nivesha"`** unconditionally across all ventures!
  - `REQ-DD-02` / `REQ-DD-03`: Malabar (`seed_data.py:844-851`) and `filmVentureModel.ts` preserve Founder-Declared vs. Projected vs. Checked distinctions, whereas generic cards/fallback blur them. Founders can edit their own evidence checklist without 403 (`ventures.py:196-226`), **but** UI/API allow Founders to mark their own evidence items `"VERIFIED"` (`FounderDashboard.tsx:1403-1593`) without reviewer sign-off!
  - `REQ-DD-04`, `REQ-DD-05`, `REQ-DD-06` (**ALL MISSING**): Zero file upload / Supabase Storage / signed download support; `VentureUpdateRequest` (`schemas.py:149-173`) **omits `verification_status`** entirely (preventing Reviewers from updating venture verification via API); zero `DocumentGrant` model or scoped/expiring/revocable access control (`GET /ventures/{id}` exposes diligence data to all authenticated users).

### F. Seven-Point Matching (`REQ-MATCH-01`..`09`)
Inspecting `backend/app/services/matching_service.py:35-411`:

| # | Dimension | Implemented Logic | Defects & Gaps |
| :-: | :--- | :--- | :--- |
| 1 | **Arrangement** | Uppercase string match against `mandatory_arrangements` (PASS/FAIL) & `accepted_arrangements` | Fails to normalize equivalent strings (`'Secured Loan'` vs `'SECURED_COLLATERAL_DEBT'`, `'Revenue-Share Loan'` vs `'LOAN'`); empty `accepted_arrangements` silently passes (`REQ-MATCH-01`) |
| 2 | **Sector** | Substring check `v_sector in s or s in v_sector` on `mandatory_sectors` (FAIL) & `target_sectors` (TRADE_OFF) | Empty `v_sector == ""` matches every mandate sector (`"" in s == True`); Story Builder `'MANUFACTURING CONSUMER'` misses `'Manufacturing / Consumer Brand'` (`REQ-MATCH-02`) |
| 3 | **Geography** | Substring check `v_loc in l or l in v_loc or "india" in l` (TRADE_OFF) | Empty `v_loc == ""` passes via `"" in l`; `"india"` anywhere passes everything (`REQ-MATCH-03`) |
| 4 | **Business Stage** | Substring check against `target_stages` (TRADE_OFF) | Divergent labels (`'Operating & Cash-Flow Positive (4 Years)'` vs `'Operating Business'`) trigger false stage trade-offs (`REQ-MATCH-04`) |
| 5 | **Ticket / Amount** | `[v_min, v_max]` vs `[m_min, m_max]` overlap check (PASS/FAIL); respects individual ticket vs ₹10L total raise | Missing bounds silently default (`v_min=5L, m_min=2.5L, m_max=50L`) instead of marking `UNKNOWN` / `NEEDS_MORE_INFORMATION` (`REQ-MATCH-05`) |
| 6 | **Investment Horizon** | Reads `arrangement_details.get("repayment_schedule", "2_TO_3_YEARS")` | **BROKEN (`REQ-MATCH-06`):** `repayment_schedule` is **never set** anywhere in `seed_data.py`, `FounderOnboarding`, or `FounderGuidedJourney`, so dimension 6 always tests hardcoded `'2_TO_3_YEARS'`! |
| 7 | **Investor Involvement** | Flags TRADE_OFF if `(v_arr == "LOAN" or "food" in v_sector or "restaurant" in v_sector)` and `willing_to_follow_up in ["NO_FOLLOW_UP", "PASSIVE"]` | Heuristic only covers `LOAN`/food/restaurant; ignores `FounderProfile.investor_involvement_pref`/`update_cadence` and `mandate.desired_involvement` (`REQ-MATCH-07`) |

- **Outcome precedence & execution gaps:**
  - `REQ-MATCH-08` (**BROKEN**): `matching_service.py:247` only triggers `NEEDS_MORE_INFORMATION` when `missing_information` strings literally contain `'unsupported'`, `'missing'`, or `'pending'`. Seeded ventures list concrete gaps without those words (e.g. `"Signed commercial lease agreement copy"`), wrongly returning `POTENTIALLY_SUITABLE`!
  - `REQ-MATCH-09`: Venture creation/update does **not** recompute matches, and `InvestorGuidedDiscovery.tsx:771` **defaults unassessed ventures (no MatchCase) to `POTENTIALLY_SUITABLE` (`"Good Fit"`)**!

### G. Match Cases & Lifecycle (`REQ-MC-01`..`04`)
- `REQ-MC-01`: `MatchCase` lacks `UniqueConstraint("venture_id", "mandate_id")` in `models.py:174-196`; `seed_data.py:1005-1037` creates **two duplicate rows** (`mc-rohan-ven-malabar-01` and `mc-malabar-compatible`) for `(ven-malabar-01, man-compatible-01)`.
- `REQ-MC-02`: `GET /api/matches` scopes properly by role, **but** `GET /api/matches/{id}` (`matches.py:162-171`) has zero authorization check.
- `REQ-MC-03` (**BROKEN / P0**): `PATCH /api/matches/{id}/review` (`matches.py:174-189`) has **no `REVIEWER` check**, **no transition state-machine check**, and permits approving `UNSUITABLE` or stale MatchCases for facilitation.
- `REQ-MC-04` (**MISSING**): `venture_version` and `mandate_version` snapshots are stored, `ventures.py:214` / `onboarding.py:231` increment `venture.version`, **but** stale cases are never detected/flagged, and `recompute_matches_for_mandate` overwrites outcomes while preserving `APPROVED_FOR_FACILITATION`.

### H. Reviewer Workspace (`REQ-REV-01`..`05`)
- `PlatformReviewView.tsx` exposes 5 tabs (`Match Cases`, `Appointments`, `Ventures`, `Mandates`, `Working Assumptions`) when mounted for `REVIEWER` in `App.tsx`, **but**:
  - Has no component-level role guard and leaves `onOpenLogin` & `onSelectVenture` props unused (`L24`) — venture cards in the Ventures tab are not clickable (`REQ-REV-02` **MISSING**).
  - Has no search, outcome/stage filters, or sorting (`REQ-REV-02` **MISSING**).
  - Has no reviewer assessment notes, founder clarification requests, or `Venture.verification_status` controls (`REQ-REV-03` **MISSING**).
  - Has no Connections / Introductions oversight tab or `reviewer_approved` action (`REQ-REV-04` **MISSING**).
  - Appointment confirmation (`REQ-REV-05`) lacks backend `REVIEWER` enforcement and uses `alert()` on failure.

### I. Consent & Introductions (`REQ-CON-01`..`05`)
- `REQ-CON-01` (**BROKEN / P0 — Plan Conflict**): `README.md`, `LandingPageView.tsx` FAQ #5, `FounderDashboard.tsx:1257-1339`, and `DirectChatView.tsx:398-432` describe a strict mutual-consent gate (`REQUESTED -> CONNECTED`). Commit `5023659` altered `POST /api/connections/request` (`connections.py:131-159`) to immediately write `status=CONNECTED`, `investor_consent=True`, `founder_consent=True`, `reviewer_approved=True` — making pending introductions dead in normal flows while contradicting public FAQ copy.
- `REQ-CON-02`: `POST /connections/{id}/consent` exists, **but** is undermined by auto-connect (`connections.py:131-159`) and auto-unlock on `POST /messages` (`messages.py:74-79`), plus `REVIEWER` calls leave booleans unchanged.
- `REQ-CON-03` / `REQ-CON-04` / `REQ-CON-05` (**ALL MISSING**): `Connection.reviewer_approved` defaults `True`, is omitted from `ConnectionResponse`, and cannot be gated or toggled by Reviewer; no pre-consent redaction protects founder contact/diligence data in `GET /ventures/{id}`; no consent timestamps, expiry, or revocation exist.

### J. Messaging (`REQ-MSG-01`..`03`)
- `REQ-MSG-01` (**BROKEN / P0**): `DirectChatView.tsx:398-433` hides the message box unless `CONNECTED`, **but `messages.py:74-79` silently upgrades ANY non-`CONNECTED` connection (including `DECLINED`) to `CONNECTED` with both consents `True` when `POST /api/connections/{id}/messages` is called!**
- `REQ-MSG-02`: Participant isolation is enforced on reads/sends (`REVIEWER` can read all channels via `GET /messages`, cannot send — policy needs confirmation); `MessageSendPayload.content` lacks `min_length=1` (accepts whitespace-only messages).
- `REQ-MSG-03`: (1) `App.tsx:71-81` overwrites `unreadCount` with connection count while `App.tsx:103` overwrites the same state with unread message count; (2) `DirectChatView.tsx:24` never syncs `activeConnectionId` when `initialConnectionId` updates; (3) `DirectChatView.tsx:437` falsely labels channel `"Encrypted Channel"`; (4) `notifications.ts:90` references an external GitHub image URL; errors trigger `alert()`.

### K. Appointments (`REQ-APT-01`..`05`)
- `REQ-APT-01`: `appointments.py:48-99` does not check that `match_case_id` belongs to `(venture_id, investor_id)` or isn't `UNSUITABLE`; when called by Founder/Reviewer it blindly picks the first `INVESTOR` user in the DB; `api.ts:151` returns non-enum `"PENDING_FOUNDER_REVIEW"` in offline fallback.
- `REQ-APT-02` (**MISSING**): PDP modal accepts `<input type="date">` only (no time slot, no timezone, no past-date or duplicate-open-request check) and displays **`"Call Request Confirmed!"`** (`VenturePDPView.tsx:365,802`) immediately upon `REQUESTED` submission!
- `REQ-APT-03` (**BROKEN / P0**): `PATCH /api/appointments/{id}/status` (`appointments.py:116-138`) has **zero role or ownership checks** — any Investor or Founder can confirm their own appointment (`CONFIRMED_SIMULATED`) and advance `MatchCase.review_stage` to `APPOINTMENT_SCHEDULED`.
- `REQ-APT-04`: `GET /api/appointments` scopes correctly per role in backend, **but Founders and Investors have zero UI anywhere** to inspect their requested/confirmed calls.
- `REQ-APT-05` (**MISSING**): No reschedule, cancel, or participant notification exists.

### L. AI Chatbot (`REQ-AI-01`..`06`)
- `REQ-AI-05` (**COMPLETE**): Confirmed zero legacy hardcoded names (`BharatPay`, `KisanDrone`) anywhere in `ai_service.py` or `ChatbotWidget.tsx` (present only as negative assertions in `test_api.py`).
- Remaining partial gaps (`REQ-AI-01`..`04`, `REQ-AI-06`):
  - `ChatbotWidget.tsx:97` sends `context="INVESTOR"` when logged in as `REVIEWER`; `App.tsx:410-413` never passes `selectedVentureId`; unauthenticated visitors can submit questions and hit `401` -> `Api.logout()`.
  - `ai_service.py:214` caps `REVIEWER` context at **4 ventures** (`INVESTOR` at 8); Investor context passes `due_diligence_findings` and `missing_information` for **unconnected** ventures.
  - Deterministic fallback `PLATFORM` and `BOTH` branches (`ai_service.py:878-905`) return static text ignoring specific ventures/mandates named by the user; LLM output fields (`perspective_used`, `grounding_labels`, `uncertainty_notes`) and client `history` lack strict server allowlist/sanitization; UI does not indicate when fallback ran instead of Gemini/OpenAI.

### M. Background Assistance (`REQ-BG-01`)
- **MISSING:** Zero async worker, task queue, job table, retry tracking, or Match Case Preparation Agent exists anywhere in `backend/` or `frontend/`. All matching and onboarding analyses run synchronously inside HTTP handlers.

### N. Data, Integrations & Operations (`REQ-OPS-01`..`06`)
- `REQ-OPS-01`: `models.py` defines **10 SQLAlchemy tables** (`User`, `Venture`, `InvestorMandate`, `MatchCase`, `AppointmentRequest`, `Connection`, `Message`, `FounderProfile`, `InvestorProfile`, `OnboardingQuestion`), but `MatchCase` lacks `UniqueConstraint("venture_id", "mandate_id")` and `seed_data.py:53-62` omits deleting `FounderProfile`/`InvestorProfile` before `User.delete()` (Postgres FK violation risk).
- `REQ-OPS-02`: `DATABASE_URL` is commented out -> SQLite `nivesha.db` is active; `supabase_schema.sql` omits `siddharth`/`meera` and all seeded ventures/mandates/questions, lacks RLS on 8 of 10 tables, and has no Alembic migrations.
- `REQ-OPS-03`: Live Supabase Auth verification was not safely runnable here; `auth.py` and `seed_data.py` catch Supabase exceptions silently.
- `REQ-OPS-04` (**MISSING**): No `requirements.txt` or `pyproject.toml` in `backend/`.
- `REQ-OPS-05` (**BROKEN / P0**): `api.ts:26` hardcodes `http://localhost:8000/api` and `api.ts:76-154` catches HTTP `!res.ok` errors inside its offline mock `catch` block.
- `REQ-OPS-06`: `main.py:42-48` configures `allow_origins=["*"]` with `allow_credentials=True`; `auth.py:24` has hardcoded `JWT_SECRET` fallback; evidence/metric status enums vary across seed records and components (`VERIFIED`, `SUPPORTED`, `PARTLY_VERIFIED`, `CHECKED_AGAINST_SOURCE`, `UNRESOLVED`, `UNRESOLVED_CHECK`, `NOT_ASSESSED`).

### O. Complete User Experience (`REQ-UX-01`..`04`)
- `REQ-UX-01` (**BROKEN**): `App.tsx` uses component state only (no URL paths/query params); `VenturePDPView.tsx:185` `"Share"` button copies `'/'`, failing to deep-link to any venture.
- `REQ-UX-02`: `11` native `alert()` calls across 7 components plus silent `console.error` catches replace inline error states.
- `REQ-UX-03`: Safe check runs produced `0` TypeScript errors (`npx tsc --noEmit`), `0` lint errors / `41` lint warnings (`oxlint` on `40` files), and `0` Vite build errors (`665.86 kB` single JS chunk warning).
- `REQ-UX-04`: Investor Navbar and Film PDP implement responsive layouts, `aria-*` attributes, and reduced motion; `DirectChatView.tsx:257` (`grid-template-columns: 320px 1fr`), `FounderDashboard.tsx`, and non-investor Navbar lack mobile breakpoints.

### Existing Features Absent from Plan (`EXT-01`..`04`)
- `EXT-01` (`UNVERIFIED`): Modular 12-section **Film Venture Storytelling PDP** + 30-second walkthrough (`features/venture/film/*`, `14` files including `filmVentureModel.ts`). Builds cleanly; shares premature `"Confirmed!"` appointment modal defect.
- `EXT-02` (`PARTIAL`): **Generic 5-Tab Non-Film Venture PDP** (`VenturePDPView.tsx:408-832`). Hardcodes `"✓ Checked by Nivesha"` (`L432`) and `"VERIFIED"` default findings (`L548-551`).
- `EXT-03` (`COMPLETE` as synthetic baseline, untraced to `README.md`): **6 additional multi-sector synthetic ventures** (`Garuda Film`, `StrideCraft Footwear`, `Apex Precision CNC`, `GramaBlink Logistics`, `Varma Healthcare`, `Suryam Meadows`) + demo accounts.
- `EXT-04` (`PARTIAL`): **Orphaned `InvestorDashboard.tsx`** (`312` lines) — never imported anywhere in `App.tsx`, while active `InvestorGuidedDiscovery.tsx` lacks its search/sector/stage filters.

### Reconciliation Against Investigation Leads (Section 6 Checklist)

| Investigation Lead | Verdict in Current Checkout | Verified Evidence |
| :--- | :--- | :--- |
| Cross-role data exposure | **Confirmed / Still Present** | `GET /mandates` open to Founders; `GET /ventures/{id}`, `GET /matches/{id}`, `POST /ventures/{id}/images` lack object checks |
| Frontend state retaining previous role's data | **Confirmed / Still Present** | `App.tsx` retains `onboardingPayload`, `selectedVentureDetail`, `activeChatConnectionId`, `seenMsgIdsRef`; `Api.logout()` preserves `localStorage['nv_mandate']` |
| Founder evidence checklist returning 403 | **Fixed for Owners (with new risk)** | `ventures.py:207` permits owning Founder `PATCH` (no 403), but allows self-marking `"VERIFIED"` without Reviewer |
| Stale matches after edits | **Confirmed / Still Present** | Venture edits increment `version` without flagging/recomputing `MatchCase`; mandate edits overwrite outcomes without resetting `APPROVED_FOR_FACILITATION` |
| Demo data mixing with real data | **Confirmed / Still Present** | Demo quick-switch UI active under `ENVIRONMENT=production`; `api.ts` serves stale `SEED_VENTURES` & fake tokens on backend `401`/`500` |
| Document grants broader than intended | **Missing Feature + Broad Exposure** | No `DocumentGrant` model/enforcement exists; `GET /ventures/{id}` exposes full `due_diligence_findings` to all authenticated users |
| Hardcoded/default auth secrets | **Confirmed / Still Present (Critical)** | `auth.py:24` defaults `JWT_SECRET`; `auth.py:90-98` never verifies local token signature; `auth.py:39-45` allows `password123`/`Password123!` interchangeability |
| Consent gates frontend-only | **Confirmed / Worse** | `DirectChatView` hides input when `!isConnected`, while backend `connections.py:131-159` auto-connects and `messages.py:74-79` auto-upgrades `DECLINED` |
| Messaging before approval | **Confirmed / Still Present** | `messages.py:74-79` auto-unlocks messaging regardless of `REQUESTED` or `DECLINED` state |
| Appointment confirmation bypassing reviewer rules | **Confirmed / Still Present** | `appointments.py:116-138` lacks any `REVIEWER` check on `PATCH /appointments/{id}/status` |
| AI fallback using outdated names (`BharatPay`, `KisanDrone`) | **Fixed** | Verified absent from `ai_service.py` and `ChatbotWidget.tsx` |
| Chatbot ignoring current authorized records | **Partially Fixed** | Uses live DB, but `PLATFORM`/`BOTH` fallbacks are static, Reviewer capped at 4 ventures, `ChatbotWidget` omits `venture_id` & sends `INVESTOR` for `REVIEWER` |
| DB/infra completeness claims unverified | **Confirmed Unfounded** | Active DB is SQLite (`DATABASE_URL` commented out); `supabase_schema.sql` incomplete; no migrations; no `requirements.txt` |

### Complete Codebase-to-Ledger Inventory Map
- **Frontend Modules (`frontend/src/`):** `App.tsx`, `shared/{api.ts, types.ts, demoAccounts.ts, fallbackData.ts, formatters.ts, notifications.ts}`, `components/{Navbar.tsx, LoginModal.tsx, ChatbotWidget.tsx, DirectChatView.tsx, VentureCard.tsx, VentureDetailModal.tsx}`, `features/landing/LandingPageView.tsx`, `features/founder/{FounderOnboarding.tsx, FounderGuidedJourney.tsx, FounderDashboard.tsx}`, `features/investor/{InvestorOnboarding.tsx, InvestorGuidedDiscovery.tsx, InvestorProfileView.tsx, InvestorDashboard.tsx [orphaned]}`, `features/platform/PlatformReviewView.tsx`, `features/venture/{VenturePDPView.tsx, film/* (14 files)}`.
- **Backend Routers (`backend/app/api/`):** `platform_config.py`, `auth.py`, `onboarding.py`, `ventures.py`, `investors.py`, `matches.py`, `appointments.py`, `connections.py`, `messages.py`, `ai_chat.py`, plus `main.py` (`/health`, `/api/dev/reset`).
- **ORM Models (`backend/app/models/models.py`, 10 tables):** `User`, `Venture`, `InvestorMandate`, `MatchCase`, `AppointmentRequest`, `Connection`, `Message`, `FounderProfile`, `InvestorProfile`, `OnboardingQuestion`.

---

## E. Complete Pending-Work Backlog (`85` Non-COMPLETE Items)

All **`85`** non-COMPLETE items from [NIVesha_Requirements_Traceability.csv](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/NIVesha_Requirements_Traceability.csv) (`12 P0`, `32 P1`, `28 P2`, `13 P3`) are tracked below. (`REQ-AI-05` and `EXT-03` are `COMPLETE` and omitted from pending work.)

### Priority P0 — Critical Security, Consent & Data-Loss Stoppers (`12` items)

| ID | Status | Affected Role(s) | Current vs. Expected State & Evidence | Dependencies | Remaining Work & Acceptance Criteria |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **REQ-AUTH-03** | BROKEN | All | `auth.py:90-98` skips signature check on local tokens & defaults `JWT_SECRET` (`L24`); `.env` omits `JWT_SECRET` and ignores `SUPABASE_JWKS_URL`. Expected: cryptographically verified JWT/HMAC tokens with expiry enforcement. | None | Verify HMAC-SHA256 signature on local tokens with mandatory `JWT_SECRET`; validate Supabase JWTs cleanly. **AC:** Tampered/unsigned tokens return `401` in automated tests. |
| **REQ-AUTH-02** | BROKEN | All | `api.ts:93-115` swallows HTTP `401` into offline demo login fallback; `auth.py:39-45` swaps `password123` / `Password123!`. Expected: wrong credentials always fail with `401`. | `REQ-OPS-05` | Separate HTTP `!res.ok` errors from network errors in `api.ts`; remove password backdoor in `auth.py`. **AC:** Bad password always returns `401` and surfaces login error. |
| **REQ-OPS-05** | BROKEN | System / All | `api.ts:26` hardcodes `localhost:8000`; `api.ts:76-154` catches backend `4xx`/`5xx` into mock fallbacks returning `SEED_VENTURES` & invalid `"PENDING_FOUNDER_REVIEW"`. Expected: env-configured `VITE_API_BASE_URL` & strict error propagation. | None | Read `import.meta.env.VITE_API_BASE_URL`; propagate all HTTP errors cleanly without mock substitution. **AC:** No HTTP `4xx/5xx` ever renders fallback mock data. |
| **REQ-AUTH-06** | BROKEN | All | Missing RBAC/ownership guards on `POST /ventures/{id}/images` (`ventures.py:229-260`), `GET /mandates` (`investors.py:24-31`), `GET /matches/{id}` & `PATCH /matches/{id}/review` (`matches.py:162-189`), `PATCH /appointments/{id}/status` (`appointments.py:116-138`). Expected: strict server-side role/owner `403`. | None | Enforce owner/`REVIEWER` guards on every listed endpoint. **AC:** Cross-user & cross-role requests return `403` across negative tests. |
| **REQ-AUTH-08** | BROKEN | All / Ops | `ENVIRONMENT=production` in `.env`, yet `main.py:63-70` exposes unauthenticated `POST /api/dev/reset` wiping DB, and `Navbar`/`LoginModal` expose 1-click demo switchers (`9` accounts). Expected: dev reset & demo switchers strictly disabled in production. | None | Disable/gate `/api/dev/reset` to `ENVIRONMENT=development` + `REVIEWER`; gate demo switchers behind `VITE_ENABLE_DEMO_MODE`. **AC:** `/api/dev/reset` returns `403/404` in production. |
| **REQ-FND-06** | BROKEN | Founder | `ventures.py:161-180` (`POST /ventures`) drops `proposed_arrangement`, `arrangement_details`, `operating_track_record`, `growth_plan`, `continuity_plan`, `due_diligence_findings`, `missing_information`, `venture_story`. Expected: all fields persisted. | None | Map all `VentureCreateRequest` fields into `Venture(...)` on creation. **AC:** New founder Story Builder submit persists all 10 sections & terms to DB. |
| **REQ-DD-01** | BROKEN | All | `InvestorGuidedDiscovery.tsx:861-864` & `VenturePDPView.tsx:432,548-551` fabricate `"✓ Checked by Nivesha"`, `"VERIFIED"`, `"CHECKED_AGAINST_SOURCE"` when category keys or verification are absent; keys mismatch `seed_data.py` & `schemas.py`. Expected: factual display of all 6 categories. | None | Remove hardcoded checked/verified fallbacks; display `UNVERIFIED`/`PENDING` honestly; unify 6 category keys. **AC:** Draft/unreviewed categories never show verified badges. |
| **REQ-MC-03** | BROKEN | Reviewer | `PATCH /api/matches/{id}/review` (`matches.py:174-189`) allows any user to set any `ReviewStage`, even `APPROVED_FOR_FACILITATION` on `UNSUITABLE` cases. Expected: `REVIEWER`-only transition state machine & suitability gate. | `REQ-AUTH-06` | Restrict to `REVIEWER`, validate allowed transitions, block approving `UNSUITABLE`/stale cases. **AC:** Non-reviewers get `403`; approving `UNSUITABLE` returns `400`. |
| **REQ-CON-01** | BROKEN | Investor / Founder / Reviewer | Commit `5023659` (`connections.py:131-159`) auto-connects (`CONNECTED`, all consents `True`) on `POST /connections/request`, contradicting `README.md`, FAQ #5, `FounderDashboard`, `DirectChatView`. Expected: resolved policy & consistent enforcement. | None | Product sign-off: restore `REQUESTED -> CONNECTED` consent gate (recommended) OR strip dead consent UI/FAQ copy. **AC:** Backend & UI enforce one consistent introduction rule. |
| **REQ-CON-02** | PARTIAL | Founder / Investor | `POST /connections/{id}/consent` (`connections.py:162-202`) is bypassed by auto-connect (`REQ-CON-01`) and `messages.py:74-79` reopening `DECLINED` connections. Expected: explicit consent decision respected and `DECLINED` blocks messaging. | `REQ-CON-01` | Make `DECLINED` immutable/terminal against messaging and require explicit founder consent (`founder_consent=True`). **AC:** Declined introductions remain `DECLINED` and cannot chat. |
| **REQ-MSG-01** | BROKEN | Founder / Investor | `messages.py:74-79` silently upgrades `REQUESTED` and `DECLINED` connections to `CONNECTED` with `True` consent flags on `POST /messages`. Expected: `403` unless `status == CONNECTED`. | `REQ-CON-01` | Replace `L74-79` auto-upgrade with `if conn.status != ConnectionStatus.CONNECTED: raise HTTPException(403, ...)`. **AC:** `POST /messages` on `REQUESTED`/`DECLINED` returns `403`. |
| **REQ-APT-03** | BROKEN | Reviewer | `PATCH /api/appointments/{id}/status` (`appointments.py:116-138`) lacks any role check, letting Investors/Founders confirm appointments. Expected: `REVIEWER` only. | `REQ-AUTH-06` | Enforce `current_user.role == UserRole.REVIEWER` in `update_appointment_status`. **AC:** Founder/Investor confirmation attempts fail with `403`. |

### Priority P1 — Core Functional, Workflow, Matching & Integrity Gaps (`32` items)

| ID | Status | Affected Role(s) | Summary Gap & Evidence | Dependencies | Remaining Work & Acceptance Criteria |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **REQ-PUB-02** | BROKEN | Public | Unauthenticated `/api/ventures` returns `401`; `api.ts` masks with stale 4-venture `SEED_VENTURES`. | `REQ-OPS-05` | Add sanitized public showcase endpoint or clean unauthenticated empty/CTA handling. **AC:** Public showcase reflects real ventures without masking `401`. |
| **REQ-AUTH-01** | PARTIAL | Public / Founder / Investor | `UserRegisterRequest` (`schemas.py:32`) permits registering as `REVIEWER`. | None | Reject non-`FOUNDER`/`INVESTOR` self-registration with `403` server-side. **AC:** API registration as `REVIEWER` fails with `403`. |
| **REQ-AUTH-04** | PARTIAL | All | `401` on `/auth/me` triggers `api.ts` offline cache instead of clearing invalid session. | `REQ-OPS-05` | Propagate `401` from `/auth/me` so `App.tsx` logs user out cleanly. **AC:** Expired/invalid token clears session on reload. |
| **REQ-AUTH-05** | PARTIAL | All | Logout/account switch keeps `localStorage['nv_mandate']`, `onboardingPayload`, `selectedVentureDetail`, `activeChatConnectionId`, `seenMsgIdsRef`. | None | Clear `nv_mandate` in `Api.logout()` and reset all user-scoped React state/refs in `App.tsx`. **AC:** Zero state leaks across account switches. |
| **REQ-FND-03** | PARTIAL | Founder | `POST /api/onboarding/submit` increments `venture.version` without updating/flagging MatchCases. | `REQ-MC-04` | Flag/recompute MatchCases when existing venture terms update. **AC:** Prior match approvals invalidate or refresh upon venture change. |
| **REQ-FND-05** | PARTIAL | Founder | `FounderGuidedJourney.tsx`: raw `$\div$` (`L889`), invisible dark preview text (`L1640`), incomplete hydration on edit, step labels differ from `README.md`. | `REQ-FND-06` | Fix LaTeX string & contrast, hydrate all venture fields on reopen, reconcile step titles. **AC:** Reopening & editing an existing venture preserves all steps cleanly. |
| **REQ-FND-07** | PARTIAL | Founder | Story Builder `'FOOD HOSPITALITY'` casing mismatches `FounderDashboard` `<select>` options, resetting sector/stage on save; no match recompute. | `REQ-MC-04` | Canonicalize sector/stage options across both components and flag/recompute matches. **AC:** Sector/stage persist across Dashboard edits and trigger match updates. |
| **REQ-INV-03** | PARTIAL | Investor | Backend mandate submit lacks `ticket_min <= ticket_max` validation and overwrites MatchCases without resetting `review_stage`. | `REQ-MC-04` | Add Pydantic bounds validation (`ticket_min <= ticket_max`, `>= 0`) and reset approvals on changes. **AC:** Inverted ticket ranges return `422`. |
| **REQ-INV-05** | BROKEN | Investor | `InvestorGuidedDiscovery.tsx:304-305` saves single-item `[selectedArrangement]`, wiping multi-structure mandates; inline editor omits sectors/stages/horizon/locations. | `REQ-INV-03` | Support multi-select structures + full mandate attributes & min/max check inline. **AC:** Inline save preserves multi-arrangement mandates accurately. |
| **REQ-DD-02** | PARTIAL | All | Generic fallback badges blur declared/projected/unverified claims outside Malabar & Film PDP. | `REQ-DD-01` | Apply explicit epistemic labels (`Founder-Declared`, `Projected`, `Verified`, `Pending`) uniformly. **AC:** Unverified items never display as verified. |
| **REQ-DD-03** | PARTIAL | Founder | Founders can self-mark evidence checklist items `VERIFIED` via UI/`PATCH /ventures/{id}`. | `REQ-DD-05` | Block `FOUNDER` from setting `VERIFIED` status server-side; use `SUBMITTED`/`PENDING_REVIEW`. **AC:** Founder save of `VERIFIED` status is rejected/downgraded. |
| **REQ-DD-05** | MISSING | Reviewer / Founder | `VentureUpdateRequest` (`schemas.py:149-173`) omits `verification_status`; `PlatformReviewView` has no diligence verification or clarification UI. | None | Add `REVIEWER`-only verification & clarification endpoint + UI controls. **AC:** Only `REVIEWER` updates `verification_status` and records notes/requests. |
| **REQ-MATCH-01** | PARTIAL | All | Arrangement matcher fails on formatted vs enum strings (`'Secured Loan'` vs `'SECURED_COLLATERAL_DEBT'`); empty `accepted_arrangements` passes all deals. | None | Add canonical arrangement mapping and handle empty mandate preferences explicitly. **AC:** Equivalent labels match consistently regardless of source format. |
| **REQ-MATCH-02** | PARTIAL | All | Empty `venture.sector` falsely passes via `"" in s`; Story Builder `'MANUFACTURING CONSUMER'` misses `'Manufacturing / Consumer Brand'`. | `REQ-FND-07` | Reject/flag empty sector as `NEEDS_MORE_INFORMATION` and normalize taxonomy. **AC:** Empty sectors never pass; formatted/enum sectors match accurately. |
| **REQ-MATCH-06** | BROKEN | All | `matching_service.py:190-211` reads `arrangement_details.repayment_schedule` which is never written in `seed_data.py`, `FounderOnboarding`, or Story Builder. | None | Persist venture horizon/tenure consistently and parse `tenure_months` in dimension 6. **AC:** Venture tenure edits change time-horizon evaluation accurately. |
| **REQ-MATCH-08** | BROKEN | All | `matching_service.py:247` requires literal `'unsupported'`/`'missing'`/`'pending'` words inside `missing_information`, so real gaps evaluate `POTENTIALLY_SUITABLE`. | None | Trigger `NEEDS_MORE_INFORMATION` for any non-empty unresolved `missing_information` or `UNKNOWN` rule. **AC:** Seeded ventures with doc gaps evaluate `NEEDS_MORE_INFORMATION`. |
| **REQ-MATCH-09** | PARTIAL | All | Venture creates/updates never trigger match computation; `InvestorGuidedDiscovery.tsx:771` defaults unassessed ventures to `POTENTIALLY_SUITABLE` (`"Good Fit"`). | `REQ-MC-04` | Show `"Pending Assessment"` when no `MatchCase` exists; evaluate/flag on venture edits. **AC:** Unmatched new ventures never display `"Good Fit"`. |
| **REQ-MC-01** | PARTIAL | All | `MatchCase` lacks `UniqueConstraint(venture_id, mandate_id)`; `seed_data.py:1005-1037` creates duplicate Malabar rows (`mc-rohan-ven-malabar-01` & `mc-malabar-compatible`). | None | Remove duplicate seed record and enforce `UniqueConstraint('venture_id', 'mandate_id')`. **AC:** One active MatchCase per venture-mandate pair. |
| **REQ-MC-02** | PARTIAL | Founder / Investor / Reviewer | `GET /api/matches/{id}` (`matches.py:162-171`) has no ownership/role guard. | `REQ-AUTH-06` | Restrict detail access to owning Investor, owning Founder, or Reviewer. **AC:** Unauthorized user gets `403`. |
| **REQ-MC-04** | MISSING | All | No stale-match invalidation when `venture.version` or `mandate.version` diverges from `MatchCase` snapshot; mandate recompute preserves `APPROVED_FOR_FACILITATION`. | `REQ-MATCH-09` | Detect version drift, reset prior approvals on material changes, and surface stale badge in UI. **AC:** Venture/mandate edits invalidate prior approval until re-reviewed. |
| **REQ-REV-01** | PARTIAL | Reviewer | `PlatformReviewView.tsx` has no role guard and leaves `onOpenLogin`/`onSelectVenture` unused. | `REQ-AUTH-06` | Gate view rendering to `REVIEWER` and wire callbacks cleanly. **AC:** Non-reviewers see access restriction / login prompt. |
| **REQ-REV-03** | MISSING | Reviewer / Founder | No reviewer notes, `reviewed_by`/`reviewed_at` audit columns, clarification workflow, or `verification_status` controls. | `REQ-DD-05` | Add reviewer audit fields/table and Review Desk assessment controls. **AC:** Reviewer notes & verification decisions persist with actor/timestamp. |
| **REQ-REV-04** | MISSING | Reviewer | `PlatformReviewView` has no Connections/Introductions tab and no endpoint toggles `Connection.reviewer_approved`. | `REQ-CON-03` | Build reviewer introductions queue & approval API. **AC:** Reviewer can view and approve/hold introductions from Review Desk. |
| **REQ-REV-05** | PARTIAL | Reviewer | Appointment confirmation lacks backend `REVIEWER` check (`REQ-APT-03`), declining ignores MatchCase notes, UI errors use `alert()`. | `REQ-APT-03` | Gate endpoint to `REVIEWER`, track decline notes, replace `alert()` with inline banners. **AC:** Only Reviewer confirms/declines cleanly with inline UI feedback. |
| **REQ-CON-03** | MISSING | Reviewer | `Connection.reviewer_approved` hardcoded `True`, omitted from `ConnectionResponse`, and unchecked during consent transitions. | `REQ-CON-01` | Expose `reviewer_approved` in schema, require it for `CONNECTED` (if planned), and add Reviewer toggle endpoint. **AC:** Unapproved connections stay pending until Reviewer approval. |
| **REQ-APT-01** | PARTIAL | Investor / Founder / Reviewer | `appointments.py:48-99` doesn't validate `match_case_id` ownership/suitability, picks arbitrary first Investor for Founder/Reviewer, and offline fallback uses invalid `"PENDING_FOUNDER_REVIEW"`. | `REQ-OPS-05` | Validate linked MatchCase ownership/suitability, require explicit `investor_id`, remove invalid fallback enum. **AC:** Invalid linkage/status rejected with `400/422`. |
| **REQ-OPS-01** | PARTIAL | System | `seed_data.py:53-62` omits deleting `FounderProfile`/`InvestorProfile` before `User.delete()`; `MatchCase` lacks unique constraint; enum mismatch in fallback. | None | Fix deletion order in `seed_data.py`, add uniqueness constraints, align enums. **AC:** Re-seed executes cleanly on Postgres without FK errors. |
| **REQ-OPS-02** | PARTIAL | System | `DATABASE_URL` commented out (SQLite active); `supabase_schema.sql` omits 2 investors & all ventures/mandates/questions, lacks RLS on 8 tables, no Alembic. | None | Sync DDL/RLS/seed data with `models.py`/`seed_data.py`, add Alembic migrations, test against Postgres. **AC:** Fresh Postgres deploy passes full seed & API tests. |
| **REQ-OPS-03** | UNVERIFIED | System | Live Supabase Auth signup/login/JWT validation unverified without network; silent exception catch blocks swallow errors. | `REQ-AUTH-03` | Test Supabase Auth integration in staging and log/handle provider errors explicitly. **AC:** Supabase signup/login & token verification pass end-to-end. |
| **REQ-OPS-04** | MISSING | System / DevOps | No `backend/requirements.txt` or `pyproject.toml` exists. | None | Pin and commit backend dependencies (`requirements.txt` / `pyproject.toml`). **AC:** Clean venv installs & runs `pytest` cleanly. |
| **REQ-OPS-06** | PARTIAL | System | `allow_origins=["*"]` with `allow_credentials=True` (`main.py:42-48`); hardcoded `JWT_SECRET` default (`auth.py:24`); inconsistent evidence status strings. | `REQ-AUTH-03` | Restrict CORS via env var, enforce non-default `JWT_SECRET` in production, unify evidence enums. **AC:** Wildcard CORS + credentials eliminated; unified status enums. |
| **EXT-02** | PARTIAL | Investor / Public | Generic 5-tab `VenturePDPView.tsx:408-832` hardcodes `"✓ Checked by Nivesha"` (`L432`) and `"VERIFIED"` default findings (`L548-551`). | `REQ-DD-01` | Render real `verification_status` and finding states without fabricated defaults. **AC:** Generic PDP accurately reflects verified vs. unverified fields. |

### Priority P2 — Behavioral, Validation, Isolation & UX Gaps (`28` items)

| ID | Status | Affected Role(s) | Summary Gap & Evidence | Dependencies | Remaining Work & Acceptance Criteria |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **REQ-PUB-01** | PARTIAL | Public / All | FAQ #5 contradicts backend auto-connect; footer impure `new Date()`; ₹10L hardcoded instead of `/api/config`. | `REQ-CON-01` | Align FAQ #5 with ratified consent policy; read `/api/config`; fix footer year lint warning. |
| **REQ-PUB-03** | PARTIAL | Public / Founder / Investor | `LoginModal.tsx:21-22` only initializes `role`/`isRegister` on mount, leaving stale values on reopen. | None | Sync `LoginModal` state via `useEffect` whenever `isOpen`/`initialRole`/`initialIsRegister` change. |
| **REQ-PUB-04** | PARTIAL | Public | `fallbackData.ts` bundles private diligence/story fields into public frontend build. | `REQ-PUB-02` | Strip private diligence/continuity fields from public fallback payloads. |
| **REQ-FND-01** | UNVERIFIED | Founder | 12-step `FounderOnboarding.tsx` + `/api/onboarding/questions` unexecuted in pytest/browser. | None | Execute `test_v1_onboarding_questions_and_ai_copilot` and verify 12-step UI flow end-to-end. |
| **REQ-FND-04** | UNVERIFIED | Founder | `FounderDashboard` profile edit + `/api/onboarding/founder-profile` unexecuted in pytest/browser. | None | Execute backend tests and verify `FounderProfile` updates persist cleanly across reloads. |
| **REQ-FND-08** | PARTIAL | Founder / Investor | `pitch_deck_url` & `video_url` never displayed in PDPs; `FounderDashboard` lacks multi-image gallery controls. | `REQ-AUTH-06` | Render deck/video links safely in PDP/Modal and support managing `gallery_urls` for owners. |
| **REQ-INV-04** | UNVERIFIED | Investor | `InvestorProfileView` + `/mandates/investor-profile` unexecuted in pytest; partial profiles can PATCH before onboarding completion. | None | Execute `test_investor_onboarding_and_profile_flow` and verify UI save/reload. |
| **REQ-INV-06** | PARTIAL | Investor | `rank_ventures_for_investor` (`matching_service.py:364`) falls back to `UNSUITABLE` pool when suitable pool is empty. | None | Exclude `UNSUITABLE` ventures from `"Recommended For You"` or segregate into separate non-match section. |
| **REQ-DD-04** | MISSING | Founder / Investor / Reviewer | No file upload UI, multipart API, `Document` table, or Supabase Storage download URLs. | `REQ-DD-06` | Implement `Document` model, Supabase Storage upload/signed-URL endpoints, and upload/view UI. |
| **REQ-DD-06** | MISSING | Investor / Founder / Reviewer | No `DocumentGrant` model, scope/purpose/expiry/revocation enforcement; `GET /ventures/{id}` exposes full diligence publicly to all roles. | `REQ-DD-04` | Implement `DocumentGrant` entity/endpoints and enforce scoped access on venture diligence payloads. |
| **REQ-MATCH-03** | PARTIAL | All | Empty `v_loc` passes via `"" in l`; `"india"` substring unconditionally passes all locations. | None | Require non-empty location and structured city/state/India-wide matching. |
| **REQ-MATCH-04** | PARTIAL | All | Seeded, Story Builder, Dashboard, and Investor Onboarding stage strings differ, causing false trade-offs. | None | Standardize stage vocabulary & canonical mapping in `matching_service.py`. |
| **REQ-MATCH-05** | PARTIAL | All | Missing `ticket_min`/`ticket_max` silently default (`5L` / `2.5L–50L`) instead of returning `UNKNOWN`. | None | Flag unset ticket bounds as `UNKNOWN` -> `NEEDS_MORE_INFORMATION`. |
| **REQ-MATCH-07** | PARTIAL | All | Dimension 7 hardcodes `LOAN`/`food`/`restaurant` instead of using `FounderProfile` involvement/cadence & `desired_involvement`. | None | Evaluate monitoring needs & `desired_involvement` + `willing_to_follow_up` generically. |
| **REQ-REV-02** | MISSING | Reviewer | `PlatformReviewView` lacks search, filtering, sorting, and clickable venture drill-down (`onSelectVenture` unused). | None | Wire `onSelectVenture` on venture/match cards and add search + outcome/stage/status filters. |
| **REQ-CON-04** | MISSING | Investor / Founder | Pre-consent `GET /ventures` & `GET /ventures/{id}` expose full `founder_name` & `due_diligence_findings` to unconnected investors. | `REQ-DD-06` | Implement pre-consent redacted projection vs. post-consent full disclosure. |
| **REQ-CON-05** | MISSING | Founder / Investor / Reviewer | `Connection` stores only `connected_at`; no consent timestamps, expiry, or revocation capability. | `REQ-CON-01` | Add audit timestamps, expiry, and revocation endpoint that blocks subsequent chat/document access. |
| **REQ-MSG-02** | PARTIAL | Founder / Investor / Reviewer | `MessageSendPayload.content` allows whitespace-only messages; Reviewer read access to private DMs needs policy ratification; pytest unrun. | None | Enforce non-empty trimmed message length >= 1, confirm Reviewer DM visibility rule, run pytest. |
| **REQ-MSG-03** | PARTIAL | Founder / Investor | `App.tsx` overwrites `unreadCount` from 2 sources; `DirectChatView` ignores prop change & claims `"Encrypted Channel"`; external icon URL; `alert()`. | None | Separate connection vs. message badges, sync `initialConnectionId`, remove false encryption claim, fix icon/errors. |
| **REQ-APT-02** | MISSING | Investor / Founder | `<input type="date">` lacks time slot, timezone, past-date & duplicate validation; PDP prematurely says `"Call Request Confirmed!"`. | None | Add time + timezone inputs, reject past/duplicate requests, fix copy to `"Call Request Submitted (Pending Review)"`. |
| **REQ-APT-04** | PARTIAL | Investor / Founder / Reviewer | `GET /api/appointments` filters per role, but Founders & Investors have zero UI views to see appointment status. | None | Add Appointments status panel to `FounderDashboard` and `InvestorGuidedDiscovery`. |
| **REQ-AI-01** | PARTIAL | All | `ChatbotWidget` sends `INVESTOR` context for `REVIEWER`, omits `venture_id`, calls `/ai/chat` while logged out; live Gemini call unverified. | None | Pass `selectedVentureId`, send `REVIEWER` context, handle logged-out state gracefully. |
| **REQ-AI-02** | PARTIAL | All | Deterministic `PLATFORM` & `BOTH` branches (`ai_service.py:878-905`) return static copy ignoring user's specific venture/mandate query. | None | Ground `PLATFORM` & `BOTH` fallback branches dynamically in authorized DB entities. |
| **REQ-AI-03** | PARTIAL | All | Reviewer AI context capped at 4 ventures; Investor context capped at 8 and leaks `due_diligence_findings` on unconnected ventures. | `REQ-CON-04` | Uncap Reviewer search across ventures and enforce pre-consent redaction in Investor AI context. |
| **REQ-AI-04** | PARTIAL | All | Client `history` & user prompt aren't isolated; LLM-returned `perspective_used`/`grounding_labels` aren't allowlist-validated server-side. | None | Validate/clamp LLM metadata fields and sanitize/truncate client `history` entries. |
| **REQ-BG-01** | MISSING | System / Reviewer | No Match Case Preparation Agent, async worker, job state table, or retry recovery exists. | `REQ-MC-04` | Confirm requirements in PRD; implement idempotent background case-prep worker & status UI. |
| **REQ-UX-01** | BROKEN | All | No URL routing; `VenturePDPView` Share button copies root URL `/`, breaking deep links & page refresh navigation. | None | Sync `activeTab` and `selectedVentureId` with URL path/query params (e.g. `?venture=...`). |
| **REQ-UX-02** | PARTIAL | All | `11` browser `alert()` popups and silent `console.error` catches across 7 components. | None | Replace all `alert()` and silent catches with consistent inline error banners/toasts. |

### Priority P3 — Enhancements, Future Scope & Non-Blocking Pending Items (`13` pending items; `REQ-AI-05` & `EXT-03` COMPLETE)

| ID | Status | Affected Role(s) | Summary Gap & Remaining Work | Dependencies |
| :--- | :--- | :--- | :--- | :--- |
| **REQ-PUB-05** | PARTIAL | All / Public | `LandingPageView` and Onboarding do not fetch `/api/config` dynamically; `test_platform_config` not run in sandbox. Wire `/api/config` & run pytest. | None |
| **REQ-PUB-06** | MISSING | Public / Founder | No public enquiry or persistent sub-₹10L waitlist form/table/endpoint (`FounderOnboarding:362` waitlist button is a no-op). Add model/endpoint/UI if scoped. | None |
| **REQ-AUTH-07** | MISSING | All | No forgot-password / password-reset flow in `LoginModal` or `auth.py`. Implement via Supabase recovery or reset token flow. | `REQ-AUTH-02` |
| **REQ-FND-02** | PARTIAL | Founder | `POST /api/onboarding/analyze` is unauthenticated and purely deterministic despite "AI Co-Pilot" naming. Add auth guard & run pytest. | None |
| **REQ-INV-01** | PARTIAL | Investor | Locations & expected evidence piggyback on Q15 UI rather than dedicated DB questions; pytest unrun. Confirm schema & run pytest. | None |
| **REQ-INV-02** | PARTIAL | Investor | `POST /api/mandates/onboarding/analyze` is unauthenticated and keyword/regex-based; pytest unrun. Add auth guard & run pytest. | None |
| **REQ-INV-07** | MISSING | Investor | No mandate active/paused toggle (`is_active`) in model, API, or UI. Add if required by final PRD. | None |
| **REQ-APT-05** | MISSING | Investor / Founder / Reviewer | No appointment rescheduling, cancellation, or participant notification triggers. Add `CANCELLED`/`RESCHEDULE_REQUESTED` & UI if scoped. | `REQ-APT-03` |
| **REQ-AI-06** | PARTIAL | Investor / Founder | Fallback lacks venture-specific diligence Q&A depth and fails to indicate offline fallback mode to users; pytest unrun. Enhance fallback transparency. | None |
| **REQ-UX-03** | PARTIAL | Dev / Ops | `oxlint` has `41` warnings (`react/set-state-in-effect`, `exhaustive-deps`, `react/purity`, unused vars); Vite bundle `665.86 kB` (`>500 kB`). Clean warnings & split chunks. | None |
| **REQ-UX-04** | PARTIAL | All | `DirectChatView` (`320px` sidebar), `FounderDashboard`, and shared Navbar lack mobile breakpoints. Add responsive layouts. | None |
| **EXT-01** | UNVERIFIED | Investor / Public | Modular Film PDP (`features/venture/film/*`) built cleanly, untested in live browser journey; shares `"Confirmed!"` wording defect. Ratify in PRD & test E2E. | `REQ-APT-02` |
| **EXT-04** | PARTIAL | Investor | Orphaned `InvestorDashboard.tsx` (`312` lines) unmounted dead code, while `InvestorGuidedDiscovery` lacks search/sector/stage filters. Port filters or remove dead file. | None |

---

## F. Role-Permission Matrix

| Resource / Action | Public (Unauth) | Founder | Investor | Reviewer | Current Code Enforcement & Gap |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **GET `/api/config`** | Allow | Allow | Allow | Allow | Public (`platform_config.py`). OK. |
| **POST `/api/dev/reset`** | **Deny** | **Deny** | **Deny** | Dev-only | **BROKEN (`main.py:63-70`):** Publicly accessible to ANY caller even with `ENVIRONMENT=production`! |
| **POST `/api/auth/register`** | Allow (`FOUNDER`/`INVESTOR`) | N/A | N/A | **Deny** | **PARTIAL (`schemas.py:32`):** API accepts `role=REVIEWER` (privilege escalation). |
| **POST `/api/onboarding/analyze` & `/mandates/onboarding/analyze`** | Deny | Allow (Founder endpoint) | Allow (Investor endpoint) | Optional | **PARTIAL:** Both endpoints lack `Depends(get_current_user)`! |
| **GET `/api/ventures`** | Sanitized summary or Deny | Own ventures (or public list) | Authorized ventures | All | Requires auth (`401`); UI `api.ts` masks `401` with stale `SEED_VENTURES` containing private fields. |
| **GET `/api/ventures/{id}`** | Sanitized or Deny | Own venture | Post-consent / scoped | All | **GAP:** Any authenticated user sees ALL diligence/story fields (`founder_name`, `due_diligence_findings`, `missing_information`). |
| **POST `/api/ventures`** | Deny | Allow (`FOUNDER`) | Deny | Optional | Enforces `FOUNDER`/`REVIEWER`, **but** `ventures.py:161-180` silently drops dossier/arrangement JSON fields! |
| **PATCH `/api/ventures/{id}`** | Deny | Own venture (non-verified fields) | Deny | All + `verification_status` | Enforces owner/`REVIEWER`, **but** Founders can self-set `"VERIFIED"` in checklist while `verification_status` cannot be updated by anyone! |
| **POST `/api/ventures/{id}/images`** | Deny | Own venture | Deny | Optional | **BROKEN (`ventures.py:229-260`):** Zero role or ownership check — ANY authenticated user can overwrite any venture's gallery! |
| **GET `/api/mandates`** | Deny | **Deny** | Own mandate only | All | **BROKEN (`investors.py:24-31`):** Any authenticated user (including Founders) can list all investor mandates. |
| **GET/PATCH `/api/mandates/investor-profile`** | Deny | **Deny (`403`)** | Own profile | Reviewer view | Enforced in code (`investors.py:134-195`); tested in `test_api.py` (unrun in sandbox). |
| **POST `/api/matches/run`** | Deny | Deny (or own) | Own mandate | All | **PARTIAL (`matches.py:39-57`):** Accepts arbitrary `mandate_id` without strict ownership check for Investor callers. |
| **GET `/api/matches/{id}`** | Deny | Own venture's cases | Own mandate's cases | All | **BROKEN (`matches.py:162-171`):** Zero role or ownership guard! |
| **PATCH `/api/matches/{id}/review`** | Deny | **Deny** | **Deny** | **Allow only** | **BROKEN (`matches.py:174-189`):** Zero role guard, zero transition guard — anyone can approve `UNSUITABLE` matches! |
| **POST `/api/connections/request`** | Deny | Allow (scoped) | Allow | Allow | Auto-sets `CONNECTED` + all consents `True` (`connections.py:131-159`), bypassing Founder/Reviewer! |
| **POST `/api/connections/{id}/consent`** | Deny | Own venture (`founder_consent`) | Own mandate (`investor_consent`) | Separate approval | Participant check present, **but** undermined by auto-connect and `POST /messages` override. |
| **GET/POST `/api/connections/{id}/messages`** | Deny | Own `CONNECTED` thread | Own `CONNECTED` thread | Policy TBD (`READ`?) | **BROKEN (`messages.py:74-79`):** `POST` silently upgrades `REQUESTED`/`DECLINED` to `CONNECTED`; Reviewer allowed read-only. |
| **POST `/api/appointments`** | Deny | Scoped | Own valid match case | All | Founder/Reviewer branch assigns arbitrary first Investor; `match_case_id` ownership/suitability unverified. |
| **PATCH `/api/appointments/{id}/status`** | Deny | **Deny** | **Deny** | **Allow only** | **BROKEN (`appointments.py:116-138`):** Zero role check — Investors/Founders can self-confirm appointments! |

---

## G. Workflow State-Transition Matrix

| Workflow Entity | State Field & Defined Values | Expected Transition & Preconditions | Actual Implemented Behavior | Missing Guards / Defects |
| :--- | :--- | :--- | :--- | :--- |
| **Venture Verification** | `Venture.verification_status`: `DRAFT`, `UNDER_REVIEW`, `VERIFIED`, `REJECTED` (plus mixed checklist strings) | `DRAFT -> UNDER_REVIEW` (Founder submit) -> `VERIFIED` / `REJECTED` (**Reviewer only** after 6-category audit) | Seeded ventures mix `VERIFIED` & `UNDER_REVIEW`; new ventures default `DRAFT`. `VentureUpdateRequest` **omits `verification_status`**, so no API transition exists! Meanwhile `VenturePDPView:432` hardcodes `"✓ Checked by Nivesha"`. | Missing `REVIEWER`-only verification endpoint; Founders can self-mark checklist items `VERIFIED`; UI fabricates checked status. |
| **Match Case Lifecycle** | `MatchCase.review_stage`: `AWAITING_REVIEW`, `MATCHED`, `REVIEWER_HOLD`, `APPROVED_FOR_FACILITATION`, `APPOINTMENT_REQUESTED`, `APPOINTMENT_SCHEDULED`, `DECLINED` (`models.py:47-53`) | **Reviewer only**: valid progressive transitions; `APPROVED_FOR_FACILITATION` forbidden if `outcome == UNSUITABLE` or version snapshot is stale; venture/mandate edits invalidate approval | `PATCH /matches/{id}/review` allows **any authenticated user** to jump between **any** two stages unconditionally; `POST /appointments` advances to `APPOINTMENT_REQUESTED`; `PATCH /appointments/{id}/status` advances to `APPOINTMENT_SCHEDULED`. | Missing `REVIEWER` role guard; missing transition state machine; missing `outcome != UNSUITABLE` check; missing stale-version invalidation on venture/mandate edits. |
| **Connection & Mutual Consent** | `Connection.status`: `REQUESTED`, `CONNECTED`, `DECLINED` | `REQUESTED` (on request with `investor_consent=True, founder_consent=False`) -> `CONNECTED` (only when `investor_consent && founder_consent && reviewer_approved`); `DECLINED` blocks messaging | `POST /connections/request` **skips `REQUESTED`** and writes `CONNECTED` with all 3 booleans `True`; `POST /messages` **forcibly upgrades `REQUESTED` and `DECLINED` to `CONNECTED`**; `reviewer_approved` has no toggle endpoint. | Missing `REQUESTED` initial enforcement; missing terminal `DECLINED` block on `/messages`; missing `reviewer_approved` gate & revocation (`REVOKED`/`EXPIRED`) state. |
| **Appointment Lifecycle** | `AppointmentRequest.status`: `REQUESTED`, `CONFIRMED_SIMULATED`, `DECLINED` | `REQUESTED` (valid investor + valid non-unsuitable MatchCase + future date/time) -> `CONFIRMED_SIMULATED` or `DECLINED` (**Reviewer only**); optional `CANCELLED` | Any user can `PATCH /appointments/{id}/status` to `CONFIRMED_SIMULATED`; UI shows `"Call Request Confirmed!"` immediately upon `REQUESTED`; offline `api.ts:151` returns invalid `"PENDING_FOUNDER_REVIEW"`. | Missing `REVIEWER` role check on confirmation; missing past-date/duplicate conflict validation; missing cancel/reschedule states; misleading PDP success text. |

---

## H. Integration & Configuration Gaps

*(Strict adherence: variable names and presence only; zero secret values exposed.)*

| Area | Configured State Observed | Verified Gaps & Risks |
| :--- | :--- | :--- |
| **PostgreSQL / Supabase DB** | `backend/.env` comments out `# DATABASE_URL`; `database.py:23-30` falls back to SQLite `backend/nivesha.db`. | App runs on local SQLite despite Supabase schema file. `supabase_schema.sql` omits `siddharth`, `meera`, ventures, mandates, questions, and enables RLS on only `2` of `10` tables (`founder_profiles`, `investor_profiles`). No Alembic migrations exist. |
| **Supabase Auth & JWT** | `backend/.env` defines `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWKS_URL`. | `SUPABASE_JWKS_URL` is unused in `auth.py`. `auth.py` catches Supabase exceptions silently and falls back to **unsigned** local base64 tokens (`L90-98`). `JWT_SECRET` is absent from `.env` and `.env.example`, causing hardcoded default literal (`L24`). Live Supabase connectivity unverified. |
| **Supabase Storage** | Not configured or integrated. | Zero bucket setup, upload endpoints, signed URLs, or `Document` metadata table (`REQ-DD-04`, `REQ-DD-06`). |
| **AI Service (`Gemini` / `OpenAI`)** | `backend/.env` configures `NIVESHA_DILIGENCE_ASSISTANT_API_KEY`, `NIVESHA_DILIGENCE_ASSISTANT_API_URL`, `NIVESHA_DILIGENCE_ASSISTANT_MODEL`. | Live LLM endpoint calls were intentionally withheld to avoid paid/external side effects; only deterministic fallback paths are inspectable/testable offline. Fallback omits explicit offline-mode indicator and uses static text for `PLATFORM`/`BOTH`. |
| **API Security & Environment Hygiene** | `ENVIRONMENT=production` in `.env`. | `POST /api/dev/reset` unauthenticated in `ENVIRONMENT=production`; demo quick-switchers active in UI; `main.py:42-48` sets CORS `allow_origins=["*"]` with `allow_credentials=True`. |
| **Frontend Build / API Config** | `frontend/package.json` + `package-lock.json` present. `api.ts:26` hardcodes `http://localhost:8000/api`. | `api.ts` cannot target staging/production without code edit (`VITE_API_BASE_URL` absent) and catches `401`/`500` into demo/offline mock fallbacks (`REQ-OPS-05`). |
| **Backend Packaging** | No `requirements.txt`, `pyproject.toml`, or lockfile in `backend/`. | Cannot reproducibly build/install backend environment or CI test runner (`REQ-OPS-04`). |

---

## I. Test & Verification Evidence

### I.1 Executed Safe Checks (Current Checkout `c202aae`)
1. **Frontend Lint (`cd nivesha_ventures/frontend && npm run lint`):**
   - Tool: `oxlint`
   - Result: **Exited `0`** — **`Found 41 warnings and 0 errors. Finished in 276ms on 40 files with 116 rules using 12 threads.`**
   - Key warnings: `react/set-state-in-effect`, `react-hooks/exhaustive-deps`, `react/purity` (`LandingPageView.tsx` `new Date()`), `react-refresh/only-export-components`, unused variables/props (`PlatformReviewView.tsx` `onSelectVenture`/`onOpenLogin`).
2. **Frontend Typecheck (`npx tsc --noEmit`):**
   - Result: **Exited `0`** (`0` errors).
3. **Frontend Production Build (`npm run build` -> `tsc -b && vite build`):**
   - Result: **Exited `0`** — `56 modules transformed`; built `dist/index.html (0.68 kB)`, `dist/assets/index-K9tfChC8.css (70.24 kB)`, `dist/assets/index-CI3B7lZc.js (665.86 kB)` in `652ms`.
   - Warning: Vite single chunk `> 500 kB`.
4. **Static Keyword / Antipattern Audit (`Select-String` across `backend/app` and `frontend/src`):**
   - `TODO|FIXME`: `0` hits.
   - `alert(`: `11` native browser alert calls across 7 UI components.
   - Legacy hardcoded AI venture names (`BharatPay`, `KisanDrone`): `0` hits in `ai_service.py` and `ChatbotWidget.tsx`.
   - Simulated/fallback hits: `CONFIRMED_SIMULATED`, `'PENDING_FOUNDER_REVIEW'` (`api.ts:151`), `fallbackData.ts` 4-venture fallback.

### I.2 Backend Test Suite Inspection (`backend/tests/test_api.py` — NOT EXECUTED)
- **Execution status:** **BLOCKED / UNVERIFIED in sandbox** (`python -m pytest -v` returned `Access is denied` on `C:\Users\poorv\python.exe`; unsandboxed execution blocked by security policy).
- **Documentation discrepancy:** `README.md:134` claims `"6 tests passing"`, whereas `backend/tests/test_api.py` actually contains **11** test functions:
  1. `test_platform_config`
  2. `test_auth_login_and_me`
  3. `test_unauthenticated_access_denied`
  4. `test_restaurant_venture_detail_and_story`
  5. `test_matching_scenarios_for_restaurant`
  6. `test_appointment_request_and_review`
  7. `test_direct_messaging_unlocked_when_connected`
  8. `test_v1_onboarding_questions_and_ai_copilot`
  9. `test_investor_onboarding_and_profile_flow`
  10. `test_recommended_matches_ranking`
  11. `test_dual_perspective_chatbot_security_and_grounding`
- **Critical Uncovered Scenarios (even if all 11 existing tests passed locally):**
  - Forged/unsigned local Bearer tokens (`REQ-AUTH-03`) and wrong-password `401` behavior in frontend `api.ts` (`REQ-AUTH-02`).
  - Negative `403` tests for `POST /ventures/{id}/images`, `GET /mandates` (Founder), `GET /matches/{id}`, `PATCH /matches/{id}/review` (non-Reviewer), `PATCH /appointments/{id}/status` (non-Reviewer), `POST /auth/register` (`REVIEWER`).
  - `POST /api/dev/reset` protection in production (`REQ-AUTH-08`).
  - Full `POST /api/ventures` Story Builder payload round-trip (`REQ-FND-06`).
  - Consent-gated `POST /connections/request` (`REQUESTED`) and `403` enforcement when `POST /messages` targets `REQUESTED`/`DECLINED` (`REQ-CON-01`, `REQ-MSG-01`).
  - Stale-match invalidation after Venture/Mandate edits (`REQ-MC-04`), Dimension 6 (`repayment_schedule`), and `missing_information` -> `NEEDS_MORE_INFORMATION`.

---

## J. Recommended Completion Sequence

### Phase 0 — Immediate Stoppers (Security, Auth, Consent & Data Integrity)
1. **Harden Authentication & Client Error Handling:** Implement real HMAC-SHA256 verification on local tokens with mandatory `JWT_SECRET` (`REQ-AUTH-03`), strip the `password123`/`Password123!` interchangeability hack (`REQ-AUTH-02`), prevent `REVIEWER` self-registration (`REQ-AUTH-01`), and refactor `api.ts` so HTTP `4xx`/`5xx` never fall into mock fallbacks (`REQ-OPS-05`).
2. **Enforce RBAC & Environment Protection:** Protect `/api/dev/reset` and gate demo switchers (`REQ-AUTH-08`); restrict `PATCH /matches/{id}/review`, `PATCH /appointments/{id}/status`, `POST /ventures/{id}/images`, `GET /mandates`, `GET /matches/{id}` (`REQ-AUTH-06`, `REQ-MC-03`, `REQ-APT-03`).
3. **Fix Consent Bypass & Data Loss:** Resolve & enforce the consent-gated workflow (`connections.py`, `messages.py:74-79` `403` guard — `REQ-CON-01`, `REQ-CON-02`, `REQ-MSG-01`), pass all Story Builder fields in `POST /api/ventures` (`REQ-FND-06`), and remove all fabricated `"Checked by Nivesha"` / `"VERIFIED"` UI defaults (`REQ-DD-01`).

### Phase 1 — Core Domain Logic, Matching Accuracy & Persistence Parity
4. **Repair 7-Point Matching & Lifecycle:** Populate & parse `tenure_months`/`repayment_schedule` (`REQ-MATCH-06`), trigger `NEEDS_MORE_INFORMATION` on any unresolved `missing_information` (`REQ-MATCH-08`), normalize arrangement/sector/stage vocabularies (`REQ-MATCH-01`, `02`, `04`), enforce unique `(venture_id, mandate_id)` (`REQ-MC-01`), show `"Pending Assessment"` when no MatchCase exists (`REQ-MATCH-09`), and add stale-match invalidation (`REQ-MC-04`).
5. **Fix Onboarding & Editor State Bugs:** Fix Investor inline multi-arrangement overwrite (`REQ-INV-05`), validate `ticket_min <= ticket_max` (`REQ-INV-03`), fix Story Builder LaTeX/contrast/re-hydration (`REQ-FND-05`) and Dashboard `<select>` casing mismatch (`REQ-FND-07`), and clear all React/localStorage caches on logout/switch (`REQ-AUTH-05`).
6. **Stabilize DB & Packaging:** Commit `backend/requirements.txt`, fix `seed_data.py` deletion order (`REQ-OPS-01`), synchronize `supabase_schema.sql` + RLS + Alembic (`REQ-OPS-02`), restrict CORS (`REQ-OPS-06`), and run the full `pytest` suite cleanly.

### Phase 2 — Reviewer Desk, Evidence Verification, Appointments & UX Polish
7. **Complete Reviewer Audit Controls:** Add `verification_status` + reviewer notes/clarifications (`REQ-DD-05`, `REQ-REV-03`), Introduction oversight tab (`REQ-REV-04`, `REQ-CON-03`), filter/drill-down (`REQ-REV-02`), and block Founders from self-certifying `VERIFIED` (`REQ-DD-03`).
8. **Fix Appointments, Messaging & UX:** Add Founder/Investor appointment visibility (`REQ-APT-04`), time/timezone/conflict checks & accurate PDP wording (`REQ-APT-02`), separate unread vs. connection badges (`REQ-MSG-03`), implement `?venture=<id>` deep-linking (`REQ-UX-01`), replace `11` `alert()` calls with inline feedback (`REQ-UX-02`), fix `ChatbotWidget` `REVIEWER` + `venture_id` wiring (`REQ-AI-01`..`04`).

### Phase 3 — Document Vault, Grants & Background Automation (Production Scaling)
9. Implement **Document Upload + Supabase Storage** (`REQ-DD-04`) and scoped/expirable/revocable **Document Grants** (`REQ-DD-06`, `REQ-CON-04`, `REQ-CON-05`).
10. Implement **Match Case Preparation Agent / async job queue** (`REQ-BG-01`) once external architecture specification is finalized, plus responsive/lint/chunk optimization (`REQ-UX-03`, `REQ-UX-04`).

### Readiness Split: Demo-Ready vs. Production-Ready
- **Safe Demo-Ready Baseline (Minimum Bar):** Requires **Phase 0 (minus strict prod lockdown if demo switchers are explicitly kept in staging)** + `REQ-FND-05`, `REQ-INV-05`, `REQ-MATCH-06`, `REQ-MATCH-08`, `REQ-APT-02` wording fix, and running `pytest` + browser E2E walkthrough on all 3 personas.
- **Production-Ready Milestone (Hard Gate):** Requires **Phases 0, 1, 2, and 3** complete, PostgreSQL + Supabase Auth + Storage verified end-to-end, `JWT_SECRET`/CORS/RLS enforced, consent/document grants audited, and comprehensive automated integration + negative security tests passing.

---

## K. Final Completeness & Verification Statement

- **Code & Configuration Inspection:** Complete (`100%` of backend `app/**`, `tests/test_api.py`, `supabase_schema.sql`, `.env.example`, `.env` var names, and `100%` of frontend `src/**` including `features/venture/film/*` inspected directly from checkout `c202aae`).
- **Executed Verification:** Frontend `oxlint` (`0` errors, `41` warnings), `npx tsc --noEmit` (`0` errors), and `vite build` (`0` errors) ran and passed after all audit work. CSV ledger integrity passed `Import-Csv` validation (`87` rows, `0` schema errors).
- **Unverified / Blocked Runtime Areas:** Backend `pytest` (`11` tests in `test_api.py`), live end-to-end browser journeys, live Supabase Auth / Postgres runtime behavior, and live Gemini/OpenAI LLM calls could **not** be executed under sandbox/audit constraints.
- **Plan Certification Status:** **Not Certified.** Because `AGENTS.md`, formal PRD/SRS documents, Match Case Preparation Agent specs, Document Grant specs, and the consent-vs-instant-DM policy decision are missing from this checkout, requirement completeness (`83` provisional + `4` existing untraced = `87` items) cannot yet be signed off against an authoritative master plan.

---

## Appendix: Auditor Improvement Suggestions (Distinct from Traced Requirements)

> [!NOTE]
> The items below are architectural/quality observations identified during inspection and are kept separate from traced planned requirements:
1. Extract shared epistemic-status and DD-category schema constants into a single shared JSON/enum contract between backend `schemas.py` and frontend `types.ts` to eliminate status drift (`VERIFIED` vs `CHECKED_AGAINST_SOURCE` vs `SUPPORTED`).
2. Replace monolithic component state in `App.tsx`, `FounderDashboard.tsx` (`1,816` lines), `InvestorGuidedDiscovery.tsx` (`1,858` lines), and `FounderGuidedJourney.tsx` (`1,670` lines) with dedicated route views and typed API hooks (e.g., TanStack Query) to prevent stale cross-account caches and enable code-splitting below Vite's `500 kB` chunk threshold.
3. Add automated CI workflows running `pytest` (including negative `401`/`403` security assertions), `oxlint --deny-warnings`, and `tsc --noEmit && vite build` on every pull request.

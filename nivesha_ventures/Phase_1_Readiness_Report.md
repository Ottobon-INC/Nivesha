# Nivesha Ventures — Phase 1 Readiness Report (`Phase_1_Readiness_Report.md`)

**Prepared By:** Principal Software Architect & Teja (Investor Side Lead)  
**Date:** `2026-12-02`  
**Target Branch:** `main` @ `c202aae`  
**Audit Posture:** Read-only code & environment verification (zero app source or live DB writes)

---

## 1. Environment, Git & Credential Verification Results

### 1.1 Git State Verification
- **Active branch:** `main` (`* main c202aae [origin/main] add AI chat service, backend schemas, frontend chat widget, and related tests`) — `0` ahead / `0` behind `origin/main`.
- **Other remote branches:** `origin/Akbar`, `origin/sampath`. *(Note: `origin/Poori` is **not** pushed to remote yet.)*
- **Working tree:** Clean across all tracked files (`0` modified/staged). One untracked file exists: [backend/requirements.txt](file:///c:/Users/TEJA/Desktop/nivesha_ventures/backend/requirements.txt).

### 1.2 Dependency, Build & Test Verification
- **`backend/requirements.txt`:** Verified present with `48` pinned packages generated from `backend\.venv` (`fastapi==0.165.0`, `uvicorn==0.55.0`, `SQLAlchemy==2.1.9`, `pydantic==2.14.4`, `bcrypt==5.1.0`, `httpx==0.28.1`, `python-dotenv==1.2.4`, `supabase==2.34.1`, `psycopg==3.3.9`, `psycopg-binary==3.3.9`, `psycopg2-binary==2.9.13`, `pytest==9.2.0`, `PyJWT==2.15.1`).
- **Backend tests (`.\.venv\Scripts\python.exe -m pytest -v` inside `backend/`):**
  - **Result:** **11 passed, 0 failed, 1 warning** (`StarletteDeprecationWarning: Using httpx with starlette.testclient is deprecated; install httpx2 instead`) in `11.35s`.
  - **Scope caveat:** `test_api.py` overrides `get_db` with in-memory `sqlite:///:memory:` and runs `test_dual_perspective_chatbot_security_and_grounding` with LLM keys monkeypatched out. Live PostgreSQL and live Gemini/OpenAI calls were **not** exercised.
- **Frontend checks (`frontend/`):**
  - `npm run lint` (`oxlint`): **0 errors, 41 pre-existing warnings** across `40` files in `222ms`.
  - `npx tsc --noEmit`: **0 errors**.
  - `npm run build` (`tsc -b && vite build`): **0 errors** (`56` modules transformed; `dist/assets/index-CI3B7lZc.js` `665.86 kB` chunk-size warning) in `861ms`.

### 1.3 Secrets & `.env` Commit-Safety Check
- **Tracked files check (`git ls-files "*env*" "*.db"`):** Only `backend/.env.example` is tracked. Neither `.env` nor `nivesha.db` is tracked in Git.
- **Ignore verification (`git check-ignore -v`):**
  - `backend/.env` → ignored by `.gitignore:28` (`.env`)
  - `frontend/.env` → ignored by `.gitignore:28` (`.env`)
  - `backend/.venv` → ignored by `.gitignore:9` (`.venv/`)
  - `frontend/node_modules` → ignored by `frontend/.gitignore:10` (`node_modules`)
- **Configured variable presence (values redacted):**
  - `backend/.env`: `PLATFORM_NAME`, `ENVIRONMENT`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWKS_URL`, `DATABASE_URL`, and `NIVESHA_DILIGENCE_ASSISTANT_API_KEY` are `<SET>`. **`JWT_SECRET` is NOT set** (commented out), so `auth.py:24` currently falls back to the hardcoded default string!
  - `frontend/.env`: `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` are `<SET>` (all public-safe; zero backend secrets present).

---

## 2. Unresolved Security & Architecture Gaps Before Phase 1

| Severity | Gap | Code Evidence | Required Resolution |
| :---: | :--- | :--- | :--- |
| **CRITICAL** | **Unsigned Local JWT Acceptance** | `backend/app/api/auth.py:90-98` decodes base64 payload and checks `exp`, never verifying signature; `JWT_SECRET` absent in `backend/.env` (`auth.py:24` uses hardcoded literal). | Set `JWT_SECRET` in `backend/.env`; Poorvisha implements HMAC-SHA256 verification (`DEP-06`). |
| **CRITICAL** | **Password Demo Backdoor & `REVIEWER` Signup** | `auth.py:39-45` treats `password123` / `Password123!` as interchangeable; `schemas.py:32` allows `role=REVIEWER` in `/auth/register`. | Remove password backdoor and block `REVIEWER` registration with `403` (`DEP-06`). |
| **CRITICAL** | **Frontend Swallows HTTP `401`/`422`/`500` Errors** | `frontend/src/shared/api.ts:76-154` throws `!res.ok` errors inside `try` and catches them into simulated demo login / stale `SEED_VENTURES` / invalid `'PENDING_FOUNDER_REVIEW'`. | Teja separates network vs. HTTP error handling in `api.ts` (`DEP-09`). |
| **CRITICAL** | **Unprotected Production Reset & CORS** | `ENVIRONMENT=production` is active in `backend/.env` while `main.py:63-70` exposes unauthenticated `POST /api/dev/reset` and `allow_origins=["*"]` with `allow_credentials=True` (`L42-48`). | Gate `/api/dev/reset` & startup seeding to `development` and restrict CORS (`DEP-06`). |
| **CRITICAL** | **Missing RBAC on Match Review, Appointments & Mandates** | `investors.py:24-31` (`GET /mandates`), `matches.py:162-189` (`GET /matches/{id}`, `PATCH /{id}/review`), `appointments.py:116-138` (`PATCH /{id}/status`), `ventures.py:229-260` (`POST /{id}/images`) lack role/ownership checks. | Teja enforces `DEP-13`; Poorvisha enforces venture media ownership (`DEP-01`). |
| **CRITICAL** | **Mutual Consent Bypassed in Connections & Chat** | `connections.py:131-159` auto-sets `CONNECTED` + all consents `True`; `messages.py:74-79` upgrades `REQUESTED`/`DECLINED` to `CONNECTED`. | Poorvisha restores `REQUESTED -> CONNECTED` and `403` gate (`DEP-07`). |
| **HIGH** | **Broken `PATCH /api/mandates/me` (HTTP 422)** | `schemas.py:212` requires `firm_name: str`, while `InvestorGuidedDiscovery.tsx:303` omits `firm_name`. | Teja makes `firm_name` optional in `InvestorMandateRequest` (`DEP-11`). |
| **HIGH** | **Fabricated Diligence & Verification Badges** | `InvestorGuidedDiscovery.tsx:861-864` and `VenturePDPView.tsx:432,548-551` fabricate `"✓ Checked by Nivesha"` / `"VERIFIED"` when categories are missing. | Teja removes fabricated defaults (`REQ-DD-01`, `EXT-02`). *(Needs PDP-change sign-off for `VenturePDPView.tsx`.)* |
| **HIGH** | **Unverified Live Supabase Postgres Schema & RLS** | `DATABASE_URL` is now set in `backend/.env`, but live table count, `match_cases` uniqueness, RLS policies (`2/10` tables in SQL file), and SQLAlchemy `psycopg` pooler compatibility have not been verified at runtime. | Run 3 read-only SQL checks in Supabase SQL Editor + local read-only `SELECT 1` before Phase 1 DB writes (`DEP-08`). |
| **HIGH** | **5 Uncommitted Files on `Poori` Overlap Teja Scope** | `ai_service.py`, `test_api.py`, `App.tsx`, `ChatbotWidget.tsx`, `api.ts` are modified on Poorvisha's unpushed `Poori` branch. | Poorvisha pushes `Poori` PR → Teja reviews & merges before starting `DEP-09`/`10`/`12`/`14`. |
| **MEDIUM** | **Policy & Scope Approvals Needed** | (1) Should Reviewer approve connections via `/connections/{id}/consent` or dedicated `PATCH /connections/{id}/review`? (2) Should Reviewer read private DMs? (3) Confirm `REQ-DD-04`/`06` (Docs/Grants) & `REQ-BG-01` (Prep Agent) are deferred past Phase 1–2; (4) Approve targeted `VenturePDPView.tsx` & `MatchCase` DB fixes. | Joint Poorvisha + Teja + stakeholder sign-off at Gate 0. |

---

## 3. Database Migration Assignments & Pre-Flight Plan

**Agreed Schema Owner:** **Poorvisha** (authoring DDL / Alembic baseline in `models.py`, `supabase_schema.sql`, `alembic/`), with **Teja** reviewing Investor/Match/Appointment schema impacts. **No schema migrations execute without explicit approval.**

| Migration Item | Owner | Current State | Required Change |
| :--- | :--- | :--- | :--- |
| `MatchCase` uniqueness (`DEP-08`, `REQ-MC-01`) | Poorvisha (DDL) + Teja (`seed_data.py` review) | `models.py:174-196` has no unique constraint; `seed_data.py:1005-1037` creates 2 rows for `(ven-malabar-01, man-compatible-01)`. | Deduplicate `seed_data.py` (`mc-malabar-compatible` vs `mc-rohan-ven-malabar-01`), then add `UniqueConstraint("venture_id", "mandate_id")` on `match_cases`. |
| `Connection.reviewer_approved` default (`DEP-07`, `DEP-08`) | Poorvisha | `models.py:236` & `supabase_schema.sql:175` default `TRUE`. | Change default to `FALSE` (ensure seeded connected rows set `True` explicitly). |
| Postgres re-seed FK fix (`REQ-OPS-01`) | Poorvisha | `seed_data.py:53-62` omits deleting `FounderProfile` & `InvestorProfile` before `User.delete()`. | Delete `FounderProfile` and `InvestorProfile` before `User` in `seed_database`. |
| RLS coverage & `backend/supabase_schema.sql` (`DEP-08`) | Poorvisha | Only `founder_profiles` & `investor_profiles` have RLS; `backend/supabase_schema.sql` uses `psql`-only `\i`. | Add RLS policies across all `10` tables and sync `supabase_schema.sql` with `seed_data.py` + Alembic baseline. |
| 77 Venture Fields & 14 Metrics (`DEP-03`, `DEP-04`) | Poorvisha | Stored inside existing `Venture` JSON/JSONB columns. | **Zero new SQL tables or columns required** (schema-safe JSON v2.0 envelopes). |

---

## 4. Teja's Execution Split: Ready Now vs. Blocked

### 4.1 Can Start Immediately (Independent of Poorvisha — Safe Files)
1. **Commit `backend/requirements.txt` (`DEP-08` artifact)** after confirming `psycopg[binary]` / `psycopg2-binary` parity.
2. **Fix `PATCH /api/mandates/me` 422 & Validation (`DEP-11`):** Make `firm_name` optional in `InvestorMandateRequest` (`schemas.py`), validate `ticket_min <= ticket_max >= 0` (`investors.py`), and preserve multi-select structures in `InvestorGuidedDiscovery.tsx`.
3. **Implement `DEP-13` RBAC Guards (`investors.py`, `matches.py`, `appointments.py`):**
   - `GET /api/mandates` (`REVIEWER` or own mandate only; `403` for Founders).
   - `GET /api/matches/{id}`, `POST /api/matches/run` (`403` on cross-investor mandate).
   - `PATCH /api/matches/{id}/review` (`REVIEWER` only + transition state machine + block `UNSUITABLE`/stale).
   - `PATCH /api/appointments/{id}/status` (`REVIEWER` only); validate `match_case_id` & `investor_id` in `POST /appointments`.
4. **Core Matching Engine Fixes (`DEP-11`):**
   - Fix `missing_information` trigger (`REQ-MATCH-08`), parse `tenure_months` in Dimension 6 (`REQ-MATCH-06`), normalize arrangement/sector/stage vocabularies (`REQ-MATCH-01`, `02`, `04`), exclude `UNSUITABLE` from `/matches/recommended` (`REQ-INV-06`), implement `recompute_matches_for_venture(db, venture)`, reset `APPROVED_FOR_FACILITATION` on recompute, and deduplicate Malabar `MatchCase` (`seed_data.py`).
5. **Investor Discovery & Chat UI Fixes (Non-overlapping files):**
   - `InvestorGuidedDiscovery.tsx`: Remove fake `CHECKED_AGAINST_SOURCE` fallback (`REQ-DD-01`), show `"Pending Assessment"` when `MatchCase` is missing (`REQ-MATCH-09`), sort by match outcome/score, add search/sector/stage/outcome filters, retire orphaned `InvestorDashboard.tsx`, add Investor Appointments panel (`REQ-APT-04`).
   - `DirectChatView.tsx` & `notifications.ts`: Sync `initialConnectionId`, remove `"Encrypted Channel"` claim, fix notification icon URL, replace `alert()` with inline error UI.

### 4.2 Wait for `Poori` PR (`5` Uncommitted Files) First
- `DEP-09` (`api.ts`), `DEP-10` (`App.tsx`), `DEP-12` (`ai_service.py`, `ChatbotWidget.tsx`), and `DEP-14` (`test_api.py` updates) — wait until Poorvisha pushes `Poori` and the 5 diffs are reviewed/merged into `main` so there are zero merge conflicts.

### 4.3 Blocked by Poorvisha's Phase 1–2 Deliverables / Explicit Approvals
- **Blocked by `DEP-05`:** End-to-end trigger of `recompute_matches_for_venture` on Founder `POST/PATCH /ventures` and `POST /onboarding/submit`.
- **Blocked by `DEP-03`/`DEP-04`:** Consuming v2.0 77-field JSON, `custom_answers.founder_evidence.claims[]`, `calculated_metrics` (`14`), and `confidentiality_level` redaction in `ai_service.py` (`DEP-12`) and `types.ts` (`DEP-14`).
- **Blocked by `DEP-07`:** End-to-end integration tests for `REQUESTED -> CONNECTED` mutual consent & `403` messaging + Reviewer Introductions tab (`PlatformReviewView.tsx`).
- **Blocked by Explicit PDP Approval:** Fixing `VenturePDPView.tsx:98` (non-film `MatchCase` banner), `L432,548-551` (removing fake `"✓ Checked by Nivesha"`/`"VERIFIED"`), and `L365,802` (`"Call Request Submitted (Pending Review)"`).

---

## 5. Shared Synthetic Test Fixtures & Integration Acceptance Suite

### 5.1 Canonical Shared Test Fixtures (`backend/tests/test_api.py` / Fixtures Module)
1. **Investor Fixtures:**
   - `usr-investor-01` (Rohan Varma, `man-compatible-01`) — broad credit/equity mandate.
   - `usr-investor-02` (Siddharth Rao, `man-incompatible-02`) — mandatory SaaS/Equity (`UNSUITABLE` against Malabar).
   - `usr-investor-03` (Meera Nair, `man-conflict-03`) — passive/no-follow-up (`POTENTIALLY_SUITABLE` with trade-off against Malabar).
   - *New Fixture:* `usr-investor-unconnected` — authenticated Investor with **no** `CONNECTED` relationship (for testing `POST_CONSENT` / `RESTRICTED_REVIEWER` AI & API redaction).
2. **Venture Fixtures:**
   - Legacy v1 Baseline: `ven-malabar-01`, `ven-debt-03`, `ven-film-01` (preserves backward compatibility).
   - *New Fixture:* `ven-v2-draft` (`VerificationStatus.DRAFT`, must be hidden from Investors).
   - *New Fixture:* `ven-v2-structured` (`schema_version: "2.0"`, `funding_components[]`, `tenure_months: 48`, `annual_financials`, `current_position` marked `POST_CONSENT`, `custom_answers.founder_evidence.claims[]`, known inputs for all `14` `calculated_metrics`, non-empty `missing_information`).
3. **Connection Fixtures:**
   - `conn-rohan-malabar-01` (`CONNECTED`, all 3 consent flags `True`).
   - *New Fixtures:* `conn-pending-01` (`REQUESTED`, `investor_consent=True, founder_consent=False, reviewer_approved=False`) and `conn-declined-01` (`DECLINED`).

### 5.2 Joint Integration Acceptance Tests (To Run at Phase 1 & Phase 2 Gates)
1. **Auth & Error Propagation (`DEP-06`, `DEP-09`, `DEP-10`):**
   - Forged local Bearer token -> `401`; wrong password -> `401` (and frontend `Api.login` rejects cleanly without demo login); `POST /register` with `REVIEWER` -> `403`; `POST /api/dev/reset` with `ENVIRONMENT=production` -> `403`; logout clears `nv_mandate` + `App.tsx` state.
2. **RBAC & Mandate Patch (`DEP-11`, `DEP-13`):**
   - Partial `PATCH /api/mandates/me` without `firm_name` -> `200`; `ticket_min > ticket_max` -> `422`; Founder `GET /mandates` -> `403`; Investor `PATCH /matches/{id}/review` -> `403`; Reviewer approving `UNSUITABLE` match -> `400`; Investor/Founder `PATCH /appointments/{id}/status` -> `403`.
3. **Venture Creation, Evidence Separation & Draft Gate (`DEP-01`, `DEP-02`, `DEP-04`):**
   - `POST /api/ventures` preserves `venture_story`, `arrangement_details`, `custom_answers`; Founder `PATCH` cannot mutate `due_diligence_findings` or `VERIFIED`; `DRAFT` venture excluded from Investor `GET /ventures`; non-owner `POST /ventures/{id}/images` -> `403`.
4. **Matching Lifecycle & 14 Metrics (`DEP-03`, `DEP-05`, `DEP-11`):**
   - Known `ven-v2-structured` inputs return exact `Decimal` values for all `14` metrics; zero equity returns `INVALID_INPUTS` on `debt_to_equity_ratio`; `missing_information` triggers `NEEDS_MORE_INFORMATION`; updating venture terms bumps `venture.version`, recomputes `MatchCase`, and resets `APPROVED_FOR_FACILITATION` to `AWAITING_REVIEW`.
5. **Consent, Messaging & AI Redaction (`DEP-07`, `DEP-12`):**
   - `POST /connections/request` creates `REQUESTED`; `POST /messages` on `conn-pending-01` or `conn-declined-01` returns `403`; Founder + Reviewer approvals unlock `CONNECTED` -> `POST /messages` returns `201`; unconnected Investor querying `POST_CONSENT` balance-sheet or `dscr`/`net_profit_margin_pct` via `POST /ai/chat` receives redaction notice without leaked numbers.

---

## 6. Recommended Gate-0 & Phase 1 Execution Sequence

1. **Gate 0 (Today — Before Coding):**
   - Poorvisha pushes `Poori` (`5` Copilot/context files) → PR `Poori -> main` reviewed & merged by Teja.
   - Add `JWT_SECRET` to `backend/.env` and verify live Supabase Postgres (`SELECT 1`, table count = 10, RLS status) via read-only check.
   - Jointly sign off on `Investor_Integration_Contract.md`, `Shared_Dependency_Register.md`, open policy items (Reviewer connection approval endpoint, Reviewer DM read policy, targeted `VenturePDPView` & `MatchCase` DB approvals, Phase 3 deferral of `REQ-DD-04`/`06`/`REQ-BG-01`).
2. **Phase 1A (Parallel — Security, RBAC & Contract Fixes):**
   - **Poorvisha:** `DEP-06` (`auth.py`, `main.py`), `DEP-07` (`connections.py`, `messages.py`), `DEP-01` + `DEP-04` (`ventures.py`, `schemas.py`), `DEP-08` (Alembic + RLS + `seed_data.py` FK fix).
   - **Teja:** `DEP-09` (`api.ts`), `DEP-13` (`investors.py`, `matches.py`, `appointments.py`), `DEP-11` (`InvestorMandateRequest` 422 fix + core matching fixes + `recompute_matches_for_venture`), `REQ-DD-01` in `InvestorGuidedDiscovery.tsx`.
3. **Gate 1 Verification:** Run joint `pytest` security/RBAC/consent/422 regression tests + frontend `oxlint` / `tsc` / `vite build`.
4. **Phase 2 & 3:** `DEP-03` (77 fields + 14 metrics) + `DEP-05` (founder hook) + `DEP-10` (state reset + URL routing) + `DEP-12` (AI v2.0 + redaction) + `DEP-14` (`types.ts` + full E2E QA).

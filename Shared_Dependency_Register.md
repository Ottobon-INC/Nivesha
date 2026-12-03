# Nivesha Ventures — Shared Dependency Register (`DEP-01`..`DEP-14`)

**Last Updated:** `2026-12-02`  
**Base Commit:** `c202aae` (`origin/main`)  
**Copilot PR Branch (`Poori`):** Commit `9bb754` (`5` reviewed files ready to push & PR into `develop`)  
**Scope Governance (Gate 0 Approved):**
- **Track 1 (Immediate Security & Persistence Sprint):**
  - **Poorvisha:** Authentication & Environment Safety (`DEP-06`), Venture Persistence (`DEP-01`), Evidence Separation (`DEP-04`), Consent & Messaging with dedicated `POST /api/connections/{id}/review` (`DEP-07`), Canonical Taxonomy & `DRAFT` exclusion (`DEP-02`), DB Migration Proposals (`DEP-08`).
  - **Teja:** `api.ts` `4xx`/`5xx` Error Propagation (`DEP-09`), Logout/Cache Reset (`DEP-10`), Investor/MatchReview/Appointment RBAC (`DEP-13`), Mandate `PATCH /api/mandates/me` 422 Fix & Matching Engine fixes (`DEP-11`), Shared AI Copilot & Confidentiality Redaction (`DEP-12`), Targeted PDP Safety Corrections, Shared Frontend Types & CI (`DEP-14`).
- **Track 2 (Tracked Separately):** `77`-field Founder Intelligence + `14` Financial Calculations (`DEP-03`) & Material-Change Stale Invalidation (`DEP-05`).
- **Explicitly Deferred:** Document Uploads (`documents`), Document Grants (`document_grants`), Background Preparation Agent.

---

## Consolidated Dependency Register

| ID | Description | Provider | Consumer | Target Files | Current Status | Notes / Contract Decision |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **PR-COPILOT** | Question-aware Copilot grounding & `selectedVentureId` wiring | Poorvisha | Teja | `ai_service.py`, `test_api.py`, `App.tsx`, `ChatbotWidget.tsx`, `api.ts` | **COMMITTED ON `Poori` (`9bb754`)** | Clean 5-file commit ready for `git push -u origin Poori` & PR to `develop` |
| **DEP-06** | Production JWT/HMAC verification, `REVIEWER` registration block, CORS & `/api/dev/reset` / demo-seed guard | Poorvisha | Teja | `auth.py`, `main.py`, `database.py`, `LoginModal.tsx`, `test_auth_security.py` | **IMPLEMENTED ON `founder/phase1-auth`** | Code & isolated unit tests written (`42` oxlint warnings / `0` errors, `vite build` pass); local `pytest` run pending; `Navbar.tsx`/`LandingPageView.tsx` demo gating queued for Teja coordination |
| **DEP-01** | Persist full dossier & arrangement JSON on `POST /api/ventures` (excluding `due_diligence_findings`) | Poorvisha | Teja | `ventures.py`, `schemas.py`, `FounderGuidedJourney.tsx` | **NEXT (Phase 1)** | Fix `ventures.py:161-180` drop; preserve existing seeded records |
| **DEP-02** | Canonical sector/stage/arrangement taxonomy & exclude `VerificationStatus.DRAFT` from Investors | Poorvisha | Teja | `ventures.py`, `onboarding.py`, `schemas.py`, `FounderGuidedJourney.tsx`, `FounderDashboard.tsx` | **PLANNED (Track 1)** | Exclude `DRAFT` from Investor `GET /ventures` & matching; sync `tenure_months` |
| **DEP-04** | Separate Founder Evidence (`custom_answers.founder_evidence.claims[]`) from Reviewer-only `due_diligence_findings` | Poorvisha | Teja | `ventures.py`, `schemas.py`, `FounderDashboard.tsx`, `FounderGuidedJourney.tsx` | **NEXT (Phase 1)** | Block/strip `FOUNDER` writes to `due_diligence_findings` & `VERIFIED` status |
| **DEP-07** | Mutual 3-party consent (`REQUESTED -> CONNECTED`), `reviewer_approved DEFAULT FALSE`, `POST /api/connections/{id}/review`, messaging `403` gate & consent withdrawal | Poorvisha | Teja | `connections.py`, `messages.py`, `models.py`, `schemas.py` | **PLANNED (Track 1)** | **Gate 0 decision:** dedicated `POST /api/connections/{id}/review` (`{approved: bool}`, `REVIEWER` only); block messages unless active consented `CONNECTED` |
| **DEP-08** | Database schema parity (`reviewer_approved DEFAULT FALSE`), `UniqueConstraint`, RLS & Alembic migration proposal | Poorvisha (+ Teja `requirements.txt`) | Both | `models.py`, `supabase_schema.sql`, `migrations/` (proposal) | **DESIGNED / PROPOSAL_ONLY** | Stage A–H SQL ready; migrations require explicit approval before running against shared/live DBs |
| **DEP-09** | Separate network vs HTTP `!res.ok` errors in `api.ts` + `VITE_API_BASE_URL` | Teja | Poorvisha | `frontend/src/shared/api.ts` | **OPEN (Teja)** | Prevent `401` login/API failures falling back into simulated tokens or `SEED_VENTURES` |
| **DEP-10** | Logout & account-switch state/cache clearing + deep-link URL routing | Teja | Poorvisha | `frontend/src/App.tsx`, `frontend/src/shared/api.ts` | **OPEN (Teja)** | Clear `nv_mandate`, `onboardingPayload`, `selectedVentureDetail`, `activeChatConnectionId`, `seenMsgIdsRef` |
| **DEP-11** | Fix `PATCH /api/mandates/me` 422, provide `recompute_matches_for_venture`, reset stale `APPROVED_FOR_FACILITATION`, fix Dimension 6 & `missing_information` | Teja | Poorvisha | `investors.py`, `matches.py`, `matching_service.py`, `seed_data.py` | **OPEN (Teja)** | Poorvisha hooks `recompute_matches_for_venture` once exposed by Teja |
| **DEP-12** | AI Copilot consumption of `custom_answers.founder_evidence`, `calculated_metrics` & `confidentiality_level` pre-consent redaction | Teja | Poorvisha | `ai_service.py`, `ChatbotWidget.tsx` | **OPEN (Teja — Track 2 sync)** | Merge `Poori` `9bb754` first; enforce redaction of `POST_CONSENT` fields & profit ratios |
| **DEP-13** | Enforce RBAC `403` guards on `GET /mandates`, `GET /matches/{id}`, `PATCH /matches/{id}/review`, `PATCH /appointments/{id}/status` | Teja | Poorvisha | `investors.py`, `matches.py`, `appointments.py` | **IN_PROGRESS (Teja)** | Coordinate shared `401`/`403` error semantics with `DEP-06` |
| **DEP-03** | Structured `77`-field Founder Intelligence JSON contracts + `14` `Decimal`-safe calculations + applicability states | Poorvisha | Teja | `schemas.py`, `financial_metrics_service.py`, `FounderDashboard.tsx` | **DEFERRED TO TRACK 2** | Per Gate 0; SQL/JSONB paths pre-validated |
| **DEP-05** | Material-change `venture.version` bumping + stale-approval invalidation across matching & evidence verification | Poorvisha ↔ Teja | Both | `ventures.py`, `onboarding.py`, `matching_service.py` | **TRACK 1 GUARD + TRACK 2 FULL** | Invalidate prior `VERIFIED` / `APPROVED_FOR_FACILITATION` on material venture changes |
| **DEP-14** | Sync `types.ts` with finalized contracts & shared CI (`pytest`, `oxlint`, `tsc`, `vite build`) | Teja + Poorvisha | Both | `frontend/src/shared/types.ts`, `backend/tests/*` | **CONTINUOUS** | Joint validation after Track 1 PR merges |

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

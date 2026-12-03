# Nivesha Ventures — Database-Independent Backlog, Track 1 Security Audit & Verification Spec

**Active Branch:** `founder/phase1-auth` (`c202aae`, matching `origin/main`)  
**Preserved Branches:** `Poori` (`9bb754` — untouched Copilot PR); all `5` `DEP-06` files untouched  
**Reconciled Spec:** [Founder_77_Requirement_Coverage_Matrix.md](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/Founder_77_Requirement_Coverage_Matrix.md) | [Founder_Deduplicated_Question_Catalogue.md](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/Founder_Deduplicated_Question_Catalogue.md) | [Founder_Question_Collection_Workflow.md](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/Founder_Question_Collection_Workflow.md)

---

## 1. Track 1 Implementation & Deep Security Review (`Section 4`)

### 1.1 Files Modified / Created for Track 1 (`DEP-01`, `DEP-02`, `DEP-04`, `DEP-05` guard, `DEP-07`)
*(Strictly separated from untouched `DEP-06` files `auth.py`, `main.py`, `database.py`, `LoginModal.tsx`, `test_auth_security.py`.)*

- [schemas.py](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/backend/app/schemas/schemas.py): Additive `verification_status: Optional[VerificationStatus] = None` on `VentureCreateRequest`; `reviewer_approved: bool = False` on `ConnectionResponse`; `ConnectionReviewPayload(approved: bool)`.
- [ventures.py](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/backend/app/api/ventures.py): Full `POST /api/ventures` persistence (`DEP-01`), multi-venture `GET /api/ventures/me`, owner-checked `POST /api/ventures/{id}/images`, `DRAFT` exclusion from Investors (`DEP-02`), legacy sector normalization, recursive nested JSON reviewer-key blocking (`DEP-04`), claim-status `VERIFIED` blocking without silent discard of valid founder metadata, and `invalidate_stale_venture_approvals(v, db)` resetting `Venture.verification_status`, `MatchCase.review_stage` (`APPROVED_FOR_FACILITATION -> AWAITING_REVIEW`), and un-finalized `Connection.reviewer_approved` (`DEP-05`).
- [onboarding.py](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/backend/app/api/onboarding.py): Calls `_validate_and_sanitize_founder_payload` on incoming `answers` and triggers `invalidate_stale_venture_approvals` whenever `POST /api/onboarding/submit` updates an existing `Venture`.
- [connections.py](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/backend/app/api/connections.py) & [messages.py](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/backend/app/api/messages.py): `DEP-07` 3-party consent enforcement, dedicated `POST /api/connections/{id}/review`, participant-only `/consent`, immediate `DECLINED` lockout & `403` gating on `GET`/`POST /messages`, non-empty message `422` validation.
- [FounderDashboard.tsx](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/frontend/src/features/founder/FounderDashboard.tsx) & [FounderGuidedJourney.tsx](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/frontend/src/features/founder/FounderGuidedJourney.tsx): `DEP-04` migration ONLY (evidence reads/writes routed cleanly to `custom_answers.founder_evidence.claims[]` via shared helper; self-`VERIFIED` buttons removed; Track 2 full questionnaire changes still held).
- [test_track1_core.py](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/backend/tests/test_track1_core.py): Isolated `sqlite:///:memory:` suite testing all 8 security invariants.

### 1.2 Invariant-by-Invariant Audit Status

| # | Security Invariant Audited | Current Code Enforcement | Runtime Verification Status |
| :-: | :--- | :--- | :--- |
| 1 | Founder-created connections cannot incorrectly assign investor consent | `POST /connections/request` requires `current_user.role == UserRole.INVESTOR` (`403` for `FOUNDER`); `_finalize_connection_if_ready` checks explicit `investor_consent && founder_consent && reviewer_approved`. | **Statically Verified; Runtime Pending** (`test_track1_core.py`) |
| 2 | Reviewer approval is independent of Founder/Investor consent | `POST /connections/{id}/review` strictly requires `REVIEWER` (`403` for participants) and sets only `reviewer_approved`; `POST /consent` strictly rejects `REVIEWER` (`403`). | **Statically Verified; Runtime Pending** |
| 3 | Unpublished (`DRAFT`) & unauthorized venture info cannot leak | `GET /ventures` filters `DRAFT` out for `INVESTOR` and other `FOUNDER`s; `GET /ventures/{id}` raises `403`; `POST /connections/request` & `/review` block `DRAFT` (`400`). | **Statically Verified; Runtime Pending** |
| 4 | Material venture changes invalidate stale facilitation approvals | `invalidate_stale_venture_approvals` in `ventures.py` + `onboarding.py` resets `VERIFIED`→`UNDER_REVIEW`, `MatchCase.APPROVED_FOR_FACILITATION`→`AWAITING_REVIEW`, and `REQUESTED` `reviewer_approved`→`False`. | **Statically Verified; Runtime Pending** |
| 5 | Reviewer-controlled fields cannot be modified via nested JSON payloads | `_assert_no_reviewer_fields_in_nested_json` recursively rejects (`403`) `due_diligence_findings`, `diligence_brief`, `verified_by_reviewer_id`, `verified_at`, `reviewer_approved`, `reviewer_notes`, `reviewer_status`, `verification_status` across `POST`/`PATCH /ventures` and `POST /onboarding/submit`. | **Statically Verified; Runtime Pending** |
| 6 | Founder evidence editing does not silently discard submitted information | `FounderDashboard.tsx` & `FounderGuidedJourney.tsx` now save via `buildFounderEvidencePayload` into `custom_answers.founder_evidence.claims[]` (preserving existing keys & all claim metadata); `ventures.py` explicitly rejects `due_diligence_findings` writes with `403` instead of silent `200 OK` drop! | **Statically Verified; Runtime Pending** |
| 7 | Existing Investor-side contracts remain compatible | `ConnectionResponse.reviewer_approved` defaults `False`; `GET /ventures/me/current` & seeded `conn-rohan-malabar-01` shapes preserved cleanly; Investor endpoints untouched. | **Statically Verified; Runtime Pending** |
| 8 | Unauthorized messages & state transitions are rejected | `GET`/`POST /messages` enforces `_has_active_three_party_consent` (`403` on `REQUESTED`/`DECLINED`/reviewer DM); `DECLINED` channels reject `/request`, `/consent(true)`, `/review(true)` with `409`. | **Statically Verified; Runtime Pending** |

### 1.3 Transactional & Database-Dependent Guarantees NOT Yet Establishable
*(Do NOT mark backend security production-verified until both isolated tests pass AND PostgreSQL/Supabase migration runs later:)*
1. **`connections.reviewer_approved` DDL Default (`models.py:236`, `supabase_schema.sql:175`):** Database schema default remains `TRUE` until `DEP-08` migration runs; currently guaranteed only through Python route construction.
2. **Concurrency & Unique Constraints (`connections(venture_id, investor_id)`, `match_cases(venture_id, mandate_id)`):** In-app pre-check queries cannot prevent simultaneous race inserts under multi-worker PostgreSQL concurrency without DB `UNIQUE` constraints + `IntegrityError` handling.
3. **PostgreSQL MVCC Row Locking (`SELECT ... FOR UPDATE`):** Parallel transitions across `/consent`, `/review`, `/messages`, and `invalidate_stale_venture_approvals` execute sequentially in single-process SQLite tests and remain unverified under multi-worker concurrent PostgreSQL transactions.
4. **Supabase RLS Policy Coverage (`2/10` tables):** Direct Supabase PostgREST authorization on `connections`, `messages`, `match_cases`, `founder_profiles`, etc. cannot be verified until `DEP-08` RLS DDL executes.
5. **Runtime Python Execution Blocked in Sandbox:** `python.exe` raises `Access is denied` in sandbox; all Python security & calculation suites remain pending local execution.

---

## 2. Independent Track 2 Core Foundation Built Now (`Section 5`)

*(Zero dependency on unresolved UI slots; zero DB or `.env` usage; zero Track 2 full questionnaire changes until matrix/catalogue sign-off.)*

| Deliverable File | Verified Scope | Verification Method |
| :--- | :--- | :--- |
| [financial_metrics_service.py](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/backend/app/services/financial_metrics_service.py) | Standalone `Decimal`-safe calculator for all **14 metrics** (`revenue_growth_pct`..`remaining_capital_requirement_inr` including Bisection/Newton XIRR), `max()` confidentiality inheritance, all structural derivations (`DER-01..11`), scenario contraction/trade-off & historical interest N/A validators. | Paired w/ [test_track2_calculations.py](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/backend/tests/test_track2_calculations.py) (local `pytest`) |
| [founderIntelligence.ts](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/frontend/src/features/founder/founderIntelligence.ts) | Canonical field taxonomies, `getVisibleArrangementBlocks`/`getActiveIndustryBlock`, shared `extractFounderEvidenceClaims`/`buildFounderEvidencePayload`, pure derivations & Section 5 validators. | Executed live in Node 24 via [verifyFounderLogic.ts](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/frontend/src/features/founder/verifyFounderLogic.ts) + `tsc` + `oxlint` |
| [FounderEmptyState.tsx](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/frontend/src/features/founder/components/FounderEmptyState.tsx) | Genuine zero-dummy-data empty state component + DB-disconnected in-memory draft indicator + clear next-action button. | Verified via `oxlint`, `tsc --noEmit`, `vite build` |
| [FounderMoneyInput.tsx](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/frontend/src/features/founder/components/FounderMoneyInput.tsx) | Founder-friendly Indian `₹` preview input with `Enter ₹ / Unavailable / N/A (reason)` state preservation & inline privacy-tier / `"Why investors ask"` explanation. | Verified via `oxlint`, `tsc --noEmit`, `vite build` |

---

## 3. Local Verification Commands (Outside Sandbox)

```powershell
cd "c:\Users\poorv\OneDrive\Desktop\OTTOBON\Nivesha Ventures\nivesha_ventures\backend"
$env:ENVIRONMENT="development"
$env:DATABASE_URL="sqlite:///:memory:"

python -m pytest tests/test_auth_security.py -v
python -m pytest tests/test_track1_core.py -v
python -m pytest tests/test_track2_calculations.py -v
python -m pytest tests/test_api.py -v
```

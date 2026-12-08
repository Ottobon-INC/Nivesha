# Nivesha Ventures — Universal PDP Security, Confidentiality & Acceptance Gate

> **Purpose:** Closes observed security/confidentiality drift between `ventures.py` and `ai_service.py`, documents the exact resolution for the remaining `test_investor_remediation.py:1008` regression, and sets Phase E acceptance criteria.

---

## 1. Critical Blocker Identified: AI Co-pilot Confidentiality Drift

Read-only comparison of [ventures.py](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/backend/app/api/ventures.py#L255-L353) vs [ai_service.py](file:///c:/Users/poorv/OneDrive/Desktop/OTTOBON/Nivesha%20Ventures/nivesha_ventures/backend/app/services/ai_service.py#L110-L337) confirms **4 server-side disclosure gaps**:
1. `ai_service.py:_serialize_venture_for_ai` (`L321`) passes raw `v.due_diligence_findings or {}` directly into LLM prompts without stripping Level C `_RESTRICTED_REVIEWER_SUBKEYS` (`internal_notes`, `reviewer_notes`, `working_papers`, `restricted_evidence`, `private_notes`, `internal_assessment`).
2. `ai_service.py` never runs `ventures.py`'s `_apply_level_visibility_envelopes()` (`L270–L352`), allowing `cap_table`, `partial_funding_strategy`, `deployment_milestones`, `#60` obligations, `growth_drivers.scenarios`, `founder_ownership_pct`, and `exit_conditions_and_dependencies` into AI context for pre-consent Investors.
3. `ai_service.py:L334–336` omits safe Level A `business_context` and `continuity_plan` summary fields unless `include_private=True`, creating asymmetric behavior between PDP Discovery and Co-pilot Q&A.
4. `AIChatRequest` history (`history: List[ChatMessage]`) needs server-side enforcement so prior conversation turns or cross-venture prompts cannot extract newly redacted fields after material edits or consent revocation.

---

## 2. Unified Authorization Contract (Zero Frontend Reliance)

Move `_strip_restricted_reviewer_subfields()` and `_apply_level_visibility_envelopes()` from `ventures.py` into **`backend/app/services/confidentiality_service.py`** as the single server-side gate invoked identically by:
1. `GET /api/ventures`, `GET /api/ventures/{id}`, `GET /api/ventures/me` (`ventures.py`)
2. `GET /api/ventures/{id}/preview?mode=...` (`FounderVenturePreview`)
3. `POST /api/ai/chat` (`ai_service.py:_serialize_venture_for_ai`)

### Access Enforcement Matrix Across All Surfaces

| Surface / Resource | Unauthenticated / Public | Pre-Consent Investor (`Rank 1`) | Post-Consent Investor (`Rank 2` — 3-Party + Non-Stale Match) | Owning Founder (`FOUNDER` / Preview) | Platform Reviewer (`Rank 3`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Non-`DRAFT` Discovery + Level A PDP (`M-01`, `M-02`, `M-03` mix, `M-05`, `M-06`, `M-07`)** | Visible (`PUBLIC` / summary only) | **Visible** | **Visible** | Visible (Preview shows `INVESTOR_PRE_CONSENT` accurately) | Visible |
| **Level B Disclosures (`POST_CONSENT` P&L `#12–#18`, Balance Sheet `#19–#30`, `CALC-05..09`, `scenarios`, `cap_table`, `founder_ownership_pct`, `cin_llpin`, `gstin`, `legal_disputes.details`, `deployment_milestones`, `#60`, `exit_conditions`)** | **Masked (`401` on protected endpoints)** | **Masked server-side** (`REDACTED_PRE_CONSENT` / `null` + `*_redacted: true`) in **API, PDP, Dossier & AI Co-pilot** | **Unlocked** only while `Connection.status == CONNECTED && investor_consent && founder_consent && reviewer_approved` | Visible in Dashboard & `FOUNDER_FULL`; **simulated** in `INVESTOR_POST_CONSENT` preview | Visible |
| **Calculated Metrics (`CALC-01..14`) & Summaries** | Masked | Strictly inherits `max(source_input.confidentiality)` (`CALC-05..09` always Level B) | Unlocked unless any input is `RESTRICTED_REVIEWER` | Visible | Visible |
| **Founder Evidence (`founder_evidence.claims[]`)** | Masked | Only `AUTHORIZED_INVESTOR` claims visible; `POST_CONSENT` & `RESTRICTED_REVIEWER` masked | `AUTHORIZED_INVESTOR` + `POST_CONSENT` unlocked; **`RESTRICTED_REVIEWER` stays masked** | Own submitted claims visible (`403` if self-assigning `VERIFIED`) | All visible |
| **Reviewer Internal Notes (`internal_notes`, `working_papers`, `reviewer_notes`, etc.)** | **Never exposed** | **Stripped server-side** | **Stripped server-side** | **Stripped server-side** (even in `FOUNDER_FULL`) | Visible |
| **Conversation History & Cross-Venture Isolation** | Denied (`401`) | Never leaks other Investors' mandates, `DRAFT` ventures, or redacted fields even if client replays edited `history` | Scoped strictly to authorized ventures + own active connections | Owning Founder sees **only own** ventures & profiles; zero Investor mandates | Full review scope |
| **Material Edit Invalidation (DEP-05)** | — | `Connection.reviewer_approved` reset to `False` + `status = REQUESTED` (`ventures.py:390`) → **Co-pilot & PDP immediately drop back to Level A (`Rank 1`) on next request!** | **Revoked automatically until Reviewer re-approves** | Material edit warning shown before preview-linked edits | Re-review queue notified |

### Required Backend Security Regression Tests (Phase B / D)
1. **AI vs PDP Parity Test:** Call `GET /api/ventures/{id}` and `POST /api/ai/chat` (including LLM prompt payload inspection / mock) for a Pre-Consent Investor and verify `cap_table`, `scenarios`, `founder_ownership_pct`, `legal_disputes.details`, `#60`, `CALC-05..09`, `POST_CONSENT` claims, `exit_conditions`, and `due_diligence_findings.internal_notes` are **absent from both responses and AI prompt JSON**.
2. **Material Edit Consent Drop Test:** Connect Investor + Venture (Level B active) → Founder triggers material `PATCH /api/ventures/{id}` → assert immediate `GET /api/ventures/{id}` and `POST /api/ai/chat` **revert to Level A redaction** (`reviewer_approved == False`, `status == REQUESTED`).
3. **Cross-Venture & Draft AI Leakage Test:** Ask AI Co-pilot specifically about another Investor's mandate, a `DRAFT` venture ID, or private founder emails → assert exclusion.
4. **Evidence Separation Test:** Attempt `POST`/`PATCH` with `VERIFIED` claim status or `due_diligence_findings` from Founder → assert HTTP `403`.

---

## 3. Shared Regression Resolution (`tests/test_investor_remediation.py:1008`)

### Root Cause Observed
In `tests/test_investor_remediation.py:952–1023` (`test_founder_venture_patch_stale_blocks_facilitation_and_review_blocks_appt_stages_6d_6e`, Teja-owned):
- Lines `980–981` state: *"Poorvisha's ventures.py increments v.version without calling recompute_matches_for_venture, so mc-approved-a1 becomes stale (venture_version=1 != venture.version=2)."*
- Because **DEP-05** is now implemented (`ventures.py:867–872` calls `invalidate_stale_venture_approvals` + `recompute_matches_for_venture`), `PATCH /api/ventures/ven-pub-1` bumps `version -> 2`, resets `mc-approved-a1.review_stage -> AWAITING_REVIEW`, **and** recomputes `mc-approved-a1.venture_version = 2`.
- Consequently: `stale_appt` fails with `409` (cannot book appointment on invalidated `AWAITING_REVIEW`), while `PATCH /api/matches/mc-approved-a1/review` succeeds (`200`) because the match is **already fresh** (`venture_version == 2 == venture.version`), whereas line `1008` still asserts `400`.

### Required Acceptance Conditions for Teja's Test Update
**Do NOT simply change `400` to `200`.** Teja's updated regression coverage in `tests/test_investor_remediation.py` must prove **all six** invariants cleanly:
1. Material edit (`PATCH /api/ventures/{id}`) increments `venture.version` and invalidates prior approvals (`review_stage` resets from `APPROVED_FOR_FACILITATION` → `AWAITING_REVIEW`; `verification_status` resets to `UNDER_REVIEW`; open `Connection.reviewer_approved` revokes to `False`; open `AppointmentRequest` is declined).
2. `recompute_matches_for_venture` recomputes outcome/reasons using current `venture.version` and `mandate.version`, **without restoring** `APPROVED_FOR_FACILITATION` or confidential access.
3. Subsequent `POST /api/appointments` against the invalidated `mc-approved-a1` stays **blocked** (`409`) until a Reviewer explicitly re-approves it.
4. Calling `PATCH /api/matches/{id}/review?stage=APPROVED_FOR_FACILITATION` on the **freshly recomputed suitable** match returns **`200`** only when triggered explicitly by a `REVIEWER` (never auto-restored).
5. **Genuine stale MatchCase protection remains enforced (`400`):** A separate test assertion constructs/retains a mismatched `mc.venture_version != v.version` (or `mc.mandate_version != m.version`) and proves `PATCH /api/matches/{id}/review` returns **`400`**, `POST /api/appointments` returns **`400`**, and DB state is **not mutated**.
6. Unrelated ventures (`ven-pub-2`) and unrelated Investors' match cases remain unaffected.

---

## 4. Phase E End-to-End Visual, Functional & Security Acceptance Gate

- [ ] **All 7 Representative Ventures + Pre-Revenue + Hybrid:** Render through one shared `VenturePDPView` shell (`Vayuputra Garuda`, `Malabar`, `Apex Precision`, `GramaBlink`, `StrideCraft`, `Varma Care`, `Suryam Meadows`, plus isolated v2.0 complete/incomplete/pre-revenue fixtures).
- [ ] **Independent Dimensions:** Sector, Stage, and Arrangement operate independently; no non-film deal shows `P&A` waterfall or unit-based locks unless units are contractually defined.
- [ ] **Accuracy & Honesty:** `cash_received` + `signed_commitments == capital_secured`; `verbal` excluded; missing inputs show `Insufficient Inputs` / `Not Applicable` / `Disclosed Post-Consent` (zero fake zeros or percentages); Material Risks stay permanently visible in Section 14.
- [ ] **Co-pilot & Preview Consistency:** Zero Level B/C leakage across API, PDP, and AI chat; `FounderVenturePreview` matches Investor view accurately with explicit simulation banner and non-mutating CTA handlers.
- [ ] **Responsive UI & Screenshots:** Verified in real browser with captured screenshots at **`375px`**, **`768px`**, **`1024px`**, and **`1440px`** (zero horizontal overflow, accessible chapter nav, working `30s Walkthrough`, no Co-pilot overlap).
- [ ] **Full Test Green:** `pytest tests/ -v` (`100%` passing, including `test_investor_remediation.py`), `verifyFounderLogic.ts`, `verifyFinancialParity.mjs`, `npx tsc --noEmit`, `npm run lint` (`0` errors), `npm run build` (`0` errors).

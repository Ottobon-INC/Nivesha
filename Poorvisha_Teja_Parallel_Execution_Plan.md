# Nivesha Ventures — Poorvisha & Teja Parallel Execution Plan

> **Gate Prerequisite:** Poorvisha + Teja sign off on `Universal_PDP_Final_Contract_Proposal.md`, `Founder_M01_M08_Implementation_Matrix.md`, and `Universal_PDP_Security_And_Acceptance_Gate.md` before modifying application files.  
> **Git Hygiene:** Branch `Poori` currently holds tested Friday Founder refinements (`FounderFinancialVisuals.tsx`, `onboarding.py`, `database.py`, etc.). Sync/commit Friday's baseline cleanly before opening Phase B diffs.

---

## 1. Exact File Ownership & Task Matrix

### Track J — Joint Contract & Integration Gate (First, Day 1)
| Owner | File(s) | Exact Deliverable | Unblocks |
| :--- | :--- | :--- | :--- |
| **Both** | `Shared_Integration_Contracts_And_Schemas.md`, `Founder_To_Investor_Visibility_Matrix.md` | Sign off `M-01`–`M-08` schemas (`growth_plan.market_model.comparables[]`, `capital_and_valuation.funding_mix`, `venture_story.why_reasons[]`, `industry_metrics.<sector>.readiness[]`, `returns.payout_definitions`/`payout_timeline`, `investor_benefits[]`) + Honesty submit rules | All Phase B & C code |
| **Teja** *(review by Poorvisha)* | `backend/app/services/confidentiality_service.py`, `backend/app/services/ai_service.py` | Move `apply_level_visibility_envelopes()` & `strip_restricted_reviewer_subfields()` into `confidentiality_service.py` and wire into `ai_service._serialize_venture_for_ai()` | Phase D Co-pilot security |
| **Teja** | `backend/tests/test_investor_remediation.py` (`L952–L1023`) | Update test `6d` for DEP-05 auto-recompute + add explicit genuine-stale (`mc.venture_version != v.version` → `400`) & no-auto-restore assertions | Clean `47/47+` pytest baseline |

---

### Track T — Teja (Shared Universal PDP, My Money Adapters, AI Co-pilot)
*(Can begin **immediately after Contract Gate** in parallel with Track P)*

| Task ID | File(s) | Exact Responsibility | Depends On |
| :--- | :--- | :--- | :--- |
| **T-01** | `frontend/src/shared/types.ts`, `frontend/src/shared/ventureDisplayHelpers.ts` | Add TS interfaces for `M-01`–`M-08` fields + shared formatters (keep legacy optional) | Track J |
| **T-02** | `frontend/src/features/venture/universal/universalVentureModel.ts` *(new)* + adapters (`film`, `debt`, `equity`, `revShare`, `buyout`, `hybrid`, `legacyV1`) | Refactor `filmVentureModel.ts` into Universal 15-section ViewModel orchestrator, deterministic **My Money** dual-mode adapters (`Units` vs `INR`), and read-only **v1.0 Legacy Adapter** (preserving `0` & `NOT_AVAILABLE`) | T-01 |
| **T-03** | `frontend/src/features/venture/universal/*` + `UniversalVenturePDP.css` | Generalize all 13 Garuda components (`VentureChapterNavigation`, `VentureHero`, `VentureWalkthroughDrawer`, `InvestorCompatibility`, `CapitalCompositionSection`, `UseOfFundsSection`, `MyMoneySection`, `FollowYourMoneySection`, `RevenueEcosystemSection`, `ReturnsAndDownsideSection`, `FounderAndTeamSection`, `BusinessReadinessSection`, `EvidenceAndRisksSection`, `ConnectWithFounderSection`) + build **Sec 03 `BusinessPerformanceSection`**, **Sec 04 `MarketAndGrowthSection`**, **Sec 13 `InvestorRightsAndExitSection`** | T-02 |
| **T-04** | `frontend/src/features/venture/VenturePDPView.tsx` | Remove `!isFilmSector` gate on `MatchCase`/`InvestorMandate` fetch (`L106`), retire legacy non-film JSX (`L422–L1066`), route **all sectors/stages/arrangements** through Common 15-section shell, accept `isPreviewMode` / `isPreviewSimulation` props for `FounderVenturePreview` | T-03 |
| **T-05** | `backend/app/services/ai_service.py`, `frontend/src/components/ChatbotWidget.tsx` | Pass active section + focused `venture_id` context cleanly, enforce unified Level A/B/C redaction + history re-validation, add Co-pilot security regression tests | Track J |
| **T-06** | `backend/app/seed/seed_data.py` *(or `ven-malabar-01` Supabase upgrade on approval)* | Upgrade `ven-malabar-01` to full v2.0 schema as shared showcase record (keeping other 6 v1.0 demo ventures safely fallback-compatible) | T-01 |

---

### Track P — Poorvisha (Founder Collection, Validation, Dashboard & Preview)
*(Can begin **immediately after Contract Gate** in parallel with Track T)*

| Task ID | File(s) | Exact Responsibility | Depends On |
| :--- | :--- | :--- | :--- |
| **P-01** | `frontend/src/features/founder/founderIntelligence.ts`, `verifyFounderLogic.ts` | Add canonical types, dossier summary builders, and **Stage 1 (`DRAFT`) vs Stage 2 (`UNDER_REVIEW`) Honesty Check validators** for `M-01`–`M-08` (`funding_mix`, `why_reasons`, `comparables`, sector `readiness[]`, `payout_definitions`/`timeline`) + unit assertions | Track J |
| **P-02** | `frontend/src/features/founder/FounderGuidedJourney.tsx` | Wire `M-01` (`why_reasons[]`) & `M-04` (multi-image gallery + captions) into Step 1; `M-06` outcome bands into Step 2; `M-07` & `M-08` into Step 3; `M-02` (`comparables[]`) & `M-05` (6 sector `readiness[]` checklists) into Step 4; `M-03` (`funding_mix`) into Step 5; Stage 2 Honesty Check panel into Step 7 *(never blocking `DRAFT`)* | P-01 |
| **P-03** | `frontend/src/features/founder/FounderDashboard.tsx`, `components/FounderFinancialVisuals.tsx` | Add `funding_mix` visual breakdown (`Cash Received` vs `Signed` vs `Verbal`) & quick editors for `M-01`–`M-08` in Tab 1/Tab 2 | P-01 |
| **P-04** | `backend/app/api/ventures.py`, `backend/app/schemas/schemas.py`, `backend/tests/test_track1_core.py` | Validate `M-03` (`cash + signed <= capital_secured`, `verbal` isolated), `M-05` (forbid founder `VERIFIED` status inside `readiness[]`), enforce Stage 2 (`UNDER_REVIEW`) honesty checks while keeping `DRAFT` permissive, use shared `confidentiality_service.apply_level_visibility_envelopes()`, add Founder + Privacy regression tests | Track J |
| **P-05** | `frontend/src/features/founder/FounderVenturePreview.tsx`, `founderPreviewVisibility.ts` | Align offline preview mirror with new `M-01`–`M-08` fields, pass `isPreviewMode` & `isPreviewSimulation` cleanly to upgraded `VenturePDPView`, verify section-edit targets & zero live mutations | T-04, P-02 |

---

## 2. Parallel Execution Timeline & Dependencies

```text
[Gate] Contract Sign-off + Shared Confidentiality Fix + test_investor_remediation Fix
   │
   ├──► [Parallel Track P - Poorvisha] P-01 -> P-02 + P-03 + P-04 (Founder v2.0 + M-01..M-08)
   │                                                                   │
   └──► [Parallel Track T - Teja]      T-01 -> T-02 -> T-03 -> T-04 -> T-05 (Universal PDP + My Money + Co-pilot)
                                                                       │
                                                                       ▼
                             [Joint Phase E] P-05 Preview Sync + 7-Venture / Responsive (`375..1440px`) / Full Pytest QA
```

- **Independent immediately after Contract Sign-Off:** `P-01`–`P-04` and `T-01`–`T-05` touch disjoint feature directories (`features/founder/*` + `ventures.py` vs `features/venture/*` + `ai_service.py`) and can proceed simultaneously with zero merge conflicts.
- **Single convergence point:** `P-05` (`FounderVenturePreview` prop sync on Teja's updated `VenturePDPView.tsx`) and **Phase E Joint Verification**.

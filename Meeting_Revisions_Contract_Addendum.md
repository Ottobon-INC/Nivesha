# Nivesha Ventures — Meeting Revisions Contract Addendum (Investor Side + Shared)

> **Status:** Agreed contract direction, 8 Dec 2026 (v4). Section 1 by Poorvisha, Sections 2–6 by Teja, Section 8 refinements by Poorvisha accepted by Teja. Exact database schemas (`venture_story_versions`, `venture_access_codes`) still require joint approval of the migration before implementation.
> **Baseline:** `main` at `aa24b7a` (Founder workspace + Track J security gate merged).
> **Adds to:** `Universal_PDP_Final_Contract_Proposal.md`, `Founder_M01_M08_Implementation_Matrix.md`, `Universal_PDP_Security_And_Acceptance_Gate.md`, `Poorvisha_Teja_Parallel_Execution_Plan.md`. Nothing in those documents is removed; M-01–M-08 stay as the data foundation.
> **Not in scope:** platform rename (later, "Ottobon"), individual founder websites, the mentor presentation (done).

**Guiding principle (from the mentor):** reduce the information gap between founders and investors so that unsuitable meetings never happen. Every feature below either tells the founder's story more honestly, does the investor's homework for them, or matches them better.

**Section owners:** Section 1 Poorvisha (story lifecycle, versioning, Story Agent). Sections 2–5 Teja. Sections 6 and 8 joint. Where Section 8 refines an earlier section, Section 8 wins.

---

## 1. Story lifecycle, versioning and Founder Story Agent

**Owner:** Poorvisha. **Investor integration:** Teja. **Status:** Proposed, pending joint technical sign-off.

### 1.1 Objective and data foundation
The agent prepares a balanced, evidence-grounded story, including strengths, weaknesses, risks and unknowns. Reuse all 77 Founder Intelligence fields, M-01-M-08, SUPP-01-04, CALC-01-14, Founder profile, canonical venture JSON, evidence claims, risk register and authorized investor Q&A. Canonical business data remains authoritative; story text is a derived presentation, not a second editable financial record. Preserve existing onboarding and Story Builder as manual collection and editing workflows.

### 1.2 Lifecycle
| State | Actor / entry | Next action |
| --- | --- | --- |
| DRAFT | Founder starts or saves incomplete information | Submit when applicable validation passes |
| SUBMITTED | Authenticated Founder submits | Authorized preparation workflow starts |
| STORY_IN_PREP | AI proposes and authorized staff refine | Send prepared revision for sign-off |
| AWAITING_FOUNDER_SIGNOFF | Staff freezes the review revision | Founder approves exact revision or requests changes |
| CHANGES_REQUESTED | Founder records correction request | Return to preparation; create a revised review revision |
| FOUNDER_APPROVED | Owner approves exact revision | Authorized publisher checks eligibility and publishes |
| PUBLISHED | Eligible approved revision privately available | Material change suspends publication and starts a new revision |

Keep this lifecycle distinct from venture verification_status, MatchCase review, and Connection consent. An approved story is not independently verified. Proposed invalidation metadata is separate from the lifecycle; an invalidated version is historical only. Every transition is authorized server-side, logged, and atomic. Failed operations leave the preceding valid state intact. Approval and publication must check the expected story revision and source venture version to prevent stale/concurrent approval.

### 1.3 Story Agent and editor
| Operation | Inputs | Output / control |
| --- | --- | --- |
| Understand | Founder explanation and existing canonical data | Proposed facts with field references |
| Clarify | Missing, contradictory or applicable data | Contextual questions, not a second fixed questionnaire |
| Assess | Claims, evidence and financial metrics | Balanced strengths, weaknesses, risks, uncertainties |
| Prepare | Validated Founder data | Structured narrative with provenance and confidentiality |
| Refine | Staff edits and Founder feedback | Revised story, correction history |
| Validate | Narrative and source data | Unsupported claims, contradictions and publication blockers |

Only authorized Founder actions may confirm proposed canonical data changes. Staff may edit narrative but not silently change business facts. The editor displays original submission, AI draft, evidence, missing information, risk references, corrections, review revision and preview. No editor or agent may assign independent verification. Define staff authorization explicitly before implementation; do not implicitly grant Reviewer privileges. AI failures leave the current draft intact; manual editing and retry remain available. Deterministic financial metrics come from the existing calculation service. Do not invent financial amounts, contracts, escrow or guarantees. Distinguish Founder-reported, evidence-submitted, independently verified, calculated, projected, missing and restricted claims.

### 1.4 Storage and versioning (proposal)
Recommend dedicated `venture_story_versions` rather than overwriting successive stories in canonical `venture_story` JSON. Existing fields remain the business data foundation. Proposed fields:

| Field | Meaning |
| --- | --- |
| id, venture_id, version_number | Stable identity; unique venture/version pair |
| source_venture_version | Data revision at preparation |
| status | Story lifecycle state |
| story_snapshot | Structured narrative with per-section confidentiality and referenced facts |
| source_references | Canonical field/evidence references and provenance |
| created_by, created_at, updated_at | Draft audit metadata |
| approved_by, approved_at | Authenticated Founder sign-off |
| published_at | Private publication time |
| invalidated_at, invalidation_reason | Approval invalidation |
| supersedes_version_id | Previous revision |

Finalize correction-request history, transition audit, active publication lookup, uniqueness and access control jointly. Freeze the exact review revision; approved content is immutable. Changes create a new revision. Only one eligible published version per venture; historical versions are not exposed to Investors. Approval and activation must be transactional and concurrency-safe. Snapshot facts are historical references, never independent editable source values. No schema migration or shared DB action without joint approval. This is a proposed exception to the earlier no-new-tables foundation, not an approved schema change.

### 1.5 Invalidation and publication
Capital, terms, ownership, dilution, financial claims, commitments, risks, evidence changes or other changes affecting story accuracy invalidate the affected approval. Coordinate with DEP-05 without conflating story approval, Reviewer verification or consent. Suspend materially inaccurate publication until a new version is approved. Non-material edits require an explicit policy; do not assume they are safe. Recheck current verification/publication eligibility and authorizations on every read. Live PDP data alongside the narrative must not contradict the approved facts. Existing Founder preview modes remain simulations and never create live consent.

### 1.6 Shared integration
Universal PDP, Discovery and Investor Co-pilot consume only an eligible active published story, through server-side access checks. No drafts, correction notes or unpublished content are sent to Investors or their AI context. Each narrative section inherits the strictest confidentiality of its sources; redact or omit restricted sections, not merely hide them in the UI. Story publication grants no extra consent. Internal diligence may prepare questions before publication under separately authorized staff/Founder context. Investor-facing diligence is restricted to published and authorized data. Founder clarification responses introducing material facts require canonical confirmation and story revision where applicable.

### 1.7 Acceptance gates
- End-to-end submission, contextual questions, balanced draft, staff refinement, repeated correction and exact Founder sign-off.
- No fabricated financial facts, duplicate authoritative records or automatic Reviewer verification.
- Reject stale approval, cross-venture access and unauthorized publication; no draft leaks via API, PDP or AI.
- Immutable approved content; material edit suspends publication and preserves historical audit records.
- Confidentiality and deterministic calculations preserved; manual fallback works when AI fails.
- Validate one isolated film fixture before expanding sectors.

Poorvisha owns Story Agent, editor, Founder review, corrections, versioning, clarification UI and preview. Teja owns Investor rendering and integration. Shared interfaces, permission model, storage and publication policy require joint sign-off before building.

---

## 2. Investor due-diligence questions (shared contract)

### 2.1 Approach
- Do **not** add a fixed 30-question form. The **Due Diligence Agent** generates the questions an investor in this sector/arrangement would ask, then:
  1. answers each from existing data (77 founder fields, M-01–M-08, `founder_evidence.claims[]`, `risk_register[]`, calculated metrics) where possible;
  2. marks the rest as **missing** and sends only those to the founder as clarification requests.
- Reviewer findings stay in `due_diligence_findings` (reviewer-only writes). Founder answers never become "verified" on their own.

### 2.2 Proposed storage (to confirm)
`custom_answers.investor_qa[]` — founder-side answers and the question list. Each item:

| Field | Type | Who writes | Notes |
| --- | --- | --- | --- |
| `id` | string | system | stable id |
| `question` | string | Due Diligence Agent / reviewer | plain English |
| `category` | enum | agent | e.g. `CAST_AND_TEAM`, `BUDGET_OVERRUN`, `PARTIAL_FUNDING`, `MONEY_PROTECTION`, `DELAY`, `MARKET`, `REPAYMENT` |
| `answer_source` | enum | system | `EXISTING_FIELD` \| `FOUNDER_RESPONSE` \| `MISSING` |
| `data_ref` | string\|null | system | canonical path of the existing answer (e.g. `arrangement_details.capital_and_valuation.funding_mix`) |
| `founder_response` | string\|null | founder | only when `answer_source = FOUNDER_RESPONSE` |
| `evidence_claim_ids` | string[] | founder | links to `founder_evidence.claims[]` |
| `risk` / `mitigation` | string\|null | founder (+ agent draft) | e.g. "budget overrun" / "escrow; refund if not raised in ~6 weeks" |
| `confidentiality` | enum | system | inherits the strictest level of its sources (`inherit_confidentiality`) |
| `status` | enum | system | `ANSWERED` \| `PENDING_FOUNDER` \| `UNRESOLVED` |

- **Verification is not stored here.** Whether an answer is independently checked comes from the reviewer's `due_diligence_findings` for that category, shown side by side.
- Changes to answers that affect money, terms or risks are **material** (DEP-05 applies).

### 2.3 Example (film)
| Question | Answered from |
| --- | --- |
| Why this lead actor? | `venture_story` / market rationale (M-01, M-02) |
| Is the actor contractually committed? | evidence claim (contract) or `MISSING` |
| What if the budget overruns — is my stake diluted? | `arrangement_details` dilution/contingency terms or `MISSING` |
| What if the full amount isn't raised? | `minimum_viable_funding_inr`, `funding_mix` (M-03) |
| How is my money protected? | escrow / safeguard terms, `payout_definitions` (M-07) |
| What if production is delayed? | readiness (M-05), `risk_register[]` |

---

## 3. AI agents (shared contract)

| Agent | Owner | Reads | Writes | Never |
| --- | --- | --- | --- | --- |
| **Story Agent** | Poorvisha | founder's own submission and evidence | draft story fields + follow-up questions for the founder | publishes without founder approval; marks anything verified |
| **Due Diligence Agent** | Teja | approved story + existing venture data at the requesting user's access level | `investor_qa[]` questions, `answer_source`, `data_ref`, `status` | writes `due_diligence_findings`; invents answers |
| **Matching / Discovery Agent** | Teja | investor's own mandate + profile; venture data via `matching_service` at pre-consent level | chat replies + recommended venture links | recommends `DRAFT` or unapproved ventures; shows other investors' data |
| **Investor Co-pilot** (existing) | Teja | venture data via `apply_level_visibility_envelopes` (Track J gate) | answers only | uses client-supplied assistant/system history |

Rules for all agents:
- Every agent reads venture data **only** through `confidentiality_service` (`get_max_confidentiality_rank`, `apply_level_visibility_envelopes`, `strip_restricted_reviewer_subfields`) for the user it is acting for.
- Deterministic numbers (CALC-01..14) come from `financial_metrics_service`, never from the model.
- Every agent answer labels what is founder-reported, reviewer-verified, calculated, projected, missing or restricted.
- Agents are backend services; no agent gets a database write path outside the endpoints listed above.

---

## 4. Private access (shared contract)

### 4.1 Levels
| Level | Who | What they see | Existing rank |
| --- | --- | --- | --- |
| 0 — Public | anyone | public landing page only; no venture detail | — |
| 1 — Invited | holder of a valid access code **or** logged-in investor matched to the venture | approved story, Level A venture page (`PUBLIC_SUMMARY` + `AUTHORIZED_INVESTOR`) | 1 |
| 2 — Connected | investor with `Connection.status = CONNECTED` + founder, investor and reviewer approval + non-stale match | adds `POST_CONSENT` data | 2 |
| Reviewer | reviewer | everything incl. `RESTRICTED_REVIEWER` | 3 |

An access code **never** grants more than Level 1. Level 2 still requires the existing three-party consent.

### 4.2 Access codes — proposed rules
- Issued per **venture** and per **intended recipient** (email or investor user), when an investor requests a venture or the platform sends a brochure.
- Expire (default proposal: 14 days), can be revoked by reviewer or founder, have a maximum use count, and every use is logged (who, when, venture).
- Stored hashed; validated server-side on every request; codes are never placed in URLs that get logged by third parties (send as a header or one-time exchange for a session).
- Proposed table `venture_access_codes` (`id`, `venture_id`, `code_hash`, `recipient_email`, `investor_id?`, `issued_by`, `expires_at`, `max_uses`, `use_count`, `revoked_at`, `created_at`) + `venture_access_log`. Alembic migration with RLS lockdown. **Only after we confirm** the existing `connections` table cannot cover this (it can't today: it requires a registered investor and has no expiry/revocation).

### 4.3 Shareable links & search engines
- Each venture gets its own URL (needs frontend routing — today the app switches screens with `activeTab` and has no per-venture URL). Proposed path `/v/{venture_id}` (a readable slug can come later).
- Venture pages and their API/media responses send `noindex, nofollow` (meta tag + `X-Robots-Tag` header). **Do not** block `/v/` in `robots.txt`: a blocked crawler never sees the `noindex` and may still list the bare URL (per Section 8.2). The public landing page stays indexable.
- `noindex` is hygiene, not security — access is enforced by 4.1/4.2.

---

## 5. AI-driven discovery (investor side)

- The investor's main journey is a **chat**, not a listing page. The Discovery Agent asks preferences (amount, risk appetite, income vs growth, sectors and personal interests, involvement), then calls `matching_service` and returns a **small number** of suitable ventures with links (usually up to 3). If nothing fits, it says so.
- Only eligible ventures: not `DRAFT`, approved story, not excluded by hard mandate rules.
- Each recommendation explains why it fits and the main caution ("aligned with your healthcare interest; review the 3-year lock-in").
- **Personality matching additions** (stored in existing `investor_profiles` JSON, no new table): motive (`RETURNS` / `ASSOCIATION_FAME` / `MIXED`), personal-interest sectors, decision style. Existing `risk_tolerance_level` and `primary_objective` are already used by `matching_service`. New inputs become a plain-English matching dimension, never a fake percentage.
- **Mentor decision (8 Dec 2026): both.** Chat-based recommendations are the investor's **main** entry point. A **full venture catalogue** is also available as a secondary option ("Browse all ventures"), for investors who prefer to look around.
- The catalogue follows the same rules as recommendations: only eligible, non-`DRAFT` ventures with an active published story; card-level (Level 0/1 summary) information only; every venture page still enforces the Section 4 access levels. Browsing never grants extra access or consent.
- Each catalogue card can show the investor's match result for that venture (from `matching_service`) in plain words, never a fake percentage.
- Reviewers keep their internal full list.

---

## 6. Responsibilities & order (joint)

| Area | Poorvisha | Teja | Joint |
| --- | --- | --- | --- |
| Story Agent, story editor, founder review/sign-off, versioning | ✅ | | |
| Approved-story rendering on venture page | | ✅ | |
| Due Diligence Agent + question generation | | ✅ | |
| Founder clarification responses (UI) | ✅ | | |
| `investor_qa[]` contract | | | ✅ |
| Discovery Agent, personality matching, secondary venture catalogue | | ✅ | |
| Routing, shareable links, access codes, noindex | | ✅ | |
| Agent permissions, confidentiality, DB/TS contracts | | | ✅ |
| Landing page | | | ✅ |
| Integration tests, CI | | | ✅ |

**Proposed order**
1. Sign off this addendum + Poorvisha's Section 1.
2. Poorvisha: F-02/F-03/F-05 follow-up PR.
3. Parallel: Track P (M-01–M-08 + Story Agent) and Track T (Universal venture page T-01..T-04 + routing).
4. Teja: access codes + noindex, then Discovery Agent + Due Diligence Agent.
5. First end-to-end journey on an **isolated film fixture** (not `ven-malabar-01`), then other sectors.

## 7. Open questions — resolved (see 8.1)
1. Access codes: 14 days / 5 successful redemptions, configurable, recipient-verified, revocable. ✅
2. Story versions: dedicated `venture_story_versions` table (schema to be jointly approved). ✅
3. Discovery: **both** (mentor decision, 8 Dec 2026). Chat-based recommendations are the main journey; a full venture catalogue is available as a secondary option under the same eligibility and access rules (Section 5). ✅
4. Landing page: joint; Poorvisha writes founder content, Teja writes investor content + routing; done before the first film demo. ✅


## 8. Poorvisha proposed answers and reconciliation notes (pending joint approval)

### 8.1 Answers to Section 7
1. **Codes:** 14 days / 5 successful redemptions as configurable defaults, not five API calls. Verify intended recipient (authenticated account or verified email). Hash secrets, enforce expiry, revoke derived sessions, cap redemption atomically and log attempts without secrets. Access is one venture, Level 1 only; reauthorize every protected request. Confirm table/session model before migrations.
2. **Story storage:** Dedicated `venture_story_versions` table proposed in Section 1.4; preserve canonical JSON and deterministic calculations. Joint approval required for schema, audit history and permissions.
3. **Discovery:** Chat-first as the main journey. Allow revisiting previously shared/recommended/connected ventures subject to current permissions. Internal list remains for authorized staff. **Mentor decided (8 Dec 2026): the optional full investor catalogue is also provided** as a secondary option (Section 5).
4. **Landing:** Joint content and acceptance; Poorvisha drafts Founder value proposition, Teja drafts Investor value proposition and proposed routing/implementation ownership. Build before first film journey demonstration, without blocking agent/PDP work. Public content only; contact/access-request CTA.

### 8.2 Proposed refinements to Teja's retained sections
- **Section 2:** Accept `custom_answers.investor_qa[]` in principle, subject to inspection of existing structures. Add source venture/version reference, question origin, source/evidence references, creation/update timestamps. Resolve existing answers by reference rather than duplicate financial facts. Apply strictest source confidentiality; system controls derived status/source metadata. Link risk register rather than duplicating canonical risks. No automatic verification; Reviewer findings remain separate. Invalidate stale answers after material changes.
- **Section 3:** Distinguish internal preparation from Investor-facing diligence. Internal agents use explicitly authorized context; Investor-facing agents use active published story and current access rank. No direct arbitrary database writes, no bypass of endpoint role checks, and no untrusted history as authoritative facts. Use existing deterministic metrics.
- **Section 4:** Define explicit owner/staff preview permissions separately from Investor ranks. Recipient identity must be verified, code exchange session must be scoped and revocable, and all API/media/AI access must be protected. Noindex is not authorization; robots.txt disallow alone does not prevent indexing and may prevent crawlers seeing noindex. Do not rely on it for privacy. Confirm secure session handling and access logs before schema approval.
- **Section 5:** Hard matching rules first; AI can explain/rank eligible results without overriding hard constraints. Only active published, non-invalidated stories qualify. Motivation and personal interests are explicit preferences, not inferred or fabricated personality scores. No suitable match is a valid answer.
- **Section 6:** Resolved — no conflict. Private access, shareable links and AI discovery are investor-side and owned by **Teja** (as in the Section 6 table and the original execution plan). Story lifecycle, Story Agent and founder clarification UI are owned by **Poorvisha**. Shared contracts are jointly approved. Founder validation closure may proceed in parallel with drafting; finish F-02/F-03/F-05 before new features or exposing affected workflows to real users.

### 8.3 Release and implementation gates
PR #3 merge at aa24b7a is reported by Teja; verify remote main before branching. F-02 (fabricated funding and malformed/nonfinite amounts), F-03 (capital/ticket integrity), F-05 (analysis auth and rate limits) remain immediate follow-up corrections. No production-release approval is implied. Do not implement new story/agent/access features until contract sign-off; no unauthorized migrations, shared DB access, or schema changes. First milestone is one isolated film venture journey, then other sectors. Existing branding remains unchanged; individual Founder websites remain out of scope.

## 9. Sign-off
| | Name | Date |
| --- | --- | --- |
| Founder side | Poorvisha | |
| Investor side | Teja | 8 Dec 2026 |

**Next:** Poorvisha's F-02/F-03/F-05 follow-up PR; schema proposals for `venture_story_versions` and `venture_access_codes` as separate reviewed PRs; then Track P and Track T start in parallel.

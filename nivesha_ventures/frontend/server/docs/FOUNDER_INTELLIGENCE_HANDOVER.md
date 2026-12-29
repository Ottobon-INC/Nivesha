# Founder Intelligence Agent — Technical Handover

Owner of `nivesha_ventures/frontend/server/`: Poorvisha. Owner of `nivesha_ventures/frontend/src/` and `nivesha_ventures/backend/app/`: Teja.
Status: development demo verified with the development mock provider. Live AI is disabled. Real-document accuracy is NOT EVALUATED.

## 1. Architecture

A separate Node 24 HTTP server (`server/index.ts`, port 8787, path prefix `/agent-api`). It uses no new npm dependencies and its own SQLite database (`AGENT_DB_PATH`). The Vite dev server proxies `/agent-api` to it (`vite.config.ts`). The shared Python backend is used read-only, for authentication and venture lookup.

The pipeline for one extraction run (`POST .../founder-intelligence/run`):

1. **Permission checks** (`permissions.ts`). Every selected source needs a recorded DOCUMENT_PROCESSING basis.
2. **Ingestion** (`ingest/`). PDF, PPTX, DOCX, text and captions. Optional local OCR, which is off unless configured.
3. **Provider call** (`providers/`). Gemini or OpenAI through `gateway.ts`. Calls are blocked unless `AI_LIVE_CALLS_ENABLED=true`. The development mock is `providers/mockProvider.ts`.
4. **Evidence and financial validation** (`contracts/founderIntelligence.ts`, `evidence.ts`, `financial*.ts`, `calculations.ts`, `language.ts`).
5. **Context-aware field mapping** (`contracts/mappingRegistry.ts`, `fieldMapping.ts`, `industrySemantics.ts`, `attribution.ts`). There is one rule per template data point, and nine checks before any field is populated.
6. **Cross-document reconciliation** (`crossDocument.ts`), **provenance** (`provenance.ts`) and **completeness** (`informationCompleteness.ts`).
7. **Stage 5 independent verification** (`independentVerification.ts`). Each proposed field is rechecked against the original stored text. Failures become Admin-only internal drafts.
8. **Staging** (`db.ts stageValidatedOutput`):
   - Every value becomes a `Draft`.
   - A value that differs from an approved one becomes a `Proposed Change`.
   - A previously rejected value is never silently restored.
   - Nothing is published.
9. **Clarification planning** (`clarifications.ts`), **extension records** for data points without an approved field (`extensionFields.ts`) and the **report** (`intelligenceReport.ts`).

The benchmark tooling (`server/benchmark/`) keeps confidential documents and reference answers outside Git, in a local `Ottobon_FI_Benchmarks` folder.

## 2. Authentication and authorisation

- **Admin routes** (`/agent-api/ventures/:id/...`):
  - The bearer token is validated with `GET {BACKEND_URL}/api/auth/me`, and the role must be `REVIEWER`.
  - The venture is confirmed with `GET {BACKEND_URL}/api/ventures/:id` using the caller's token.
- **Founder routes** (`/agent-api/founder/...`):
  - The role must be `FOUNDER`.
  - The founder's ventures come only from `GET {BACKEND_URL}/api/ventures/me`. A venture ID sent by the client is never trusted.
  - Founders see only released questions, their own responses, and their own approved non-internal values.
- **CORS:** only `ALLOWED_ORIGIN` is accepted.
- **Secrets:** API keys stay server-side in `server/.env`, which is gitignored. `server/.env.example` contains placeholders only.

## 3. API endpoints

All responses are JSON. Errors have the shape `{ "error": string }`, with 401, 403, 404, 409, 413, 415, 422 or 503.

| Method | Path (prefix `/agent-api`) | Role | Purpose |
|---|---|---|---|
| GET | `/health` | none | Service, provider (no key values) and templates |
| GET | `/templates/mapping-gaps` | Admin | Template fields without approved destinations |
| GET/POST | `/ventures/:id/permissions`, `/permissions/history`, `/permissions/events/:eid/{evidence,withdraw}` | Admin | Founder permissions (append-only) |
| POST | `/ventures/:id/sources` | Admin | Pasted text source `{kind, confidentialityLevel, fileName, text, transcriptOrigin?}` |
| POST | `/ventures/:id/documents` · `/documents/upload?fileName&kind&confidentialityLevel` | Admin | Upload as JSON+base64 or raw octet-stream. Returns `{id, units, pageStatus, warnings}` |
| GET | `/ventures/:id/sources` | Admin | Source summaries |
| GET | `/ventures/:id/founder-intelligence/readiness` | Admin | Selected template, AI state, processing permission |
| POST | `/ventures/:id/founder-intelligence/run` | Admin | Request `{mode: 'production'|'pilot', sourceIds?: string[], pages?: {sourceId: "1-5,8"}, asOfDate?}`. Returns `{persisted, templateKey, saved: {staged, internalFacts, suppressedRejected, reproposed, conflicts}, output}` |
| GET | `/ventures/:id/founder-intelligence` | Admin | Latest stored record: output, conflicts, research, corrections |
| GET | `/ventures/:id/founder-intelligence/report` | Admin | 15-section report `{version, runId, provider{developmentMock}, sections[{number,title,note?,items[{label,value,evidenceClass,refs[]}]}]}` |
| GET | `/ventures/:id/drafts` | Admin | Drafts with evidence, plus internal facts |
| POST | `/ventures/:id/drafts/:draftId/{approve,reject}` | Admin | Decide one proposal (Approved and Rejected are immutable) |
| POST | `/ventures/:id/conflicts/:cid/{resolve,dismiss}`, `/consent`, `/corrections` | Admin | Review actions |
| GET | `/ventures/:id/history` | Admin | Append-only audit log |
| GET | `/ventures/:id/extensions` | Admin | Extension records (not canonical) plus the gap summary |
| GET | `/ventures/:id/research` | Admin | Research tasks. Always returns `externalResearchEnabled: false` |
| GET | `/ventures/:id/clarifications` | Admin | `{ready, items[], revisions[]}` |
| POST | `/ventures/:id/clarifications` | Admin | Create a Draft `{questionText, reason, adminNote?, fieldPath?}` |
| POST | `/ventures/:id/clarifications/from-plan` | Admin | Drafts from the latest run. Returns `{created, skippedDuplicates[]}` |
| POST | `/ventures/:id/clarifications/:cid/{submit,approve,return,release,review,resolve,follow-up,reject,withdraw}` | Admin | Lifecycle transition `{note?}` |
| POST | `/ventures/:id/clarifications/:cid/propose-update` | Admin | `{canonicalPath, displayValue}` creates a reviewable Draft. The value must appear verbatim in the founder response |
| GET | `/founder/clarifications` | Founder | `{ventures[{id,name,clarifications[{id,question,status,lifecycleStatus,releasedAt,response,respondedAt}]}]}` |
| POST | `/founder/clarifications/:cid/respond` | Founder | `{response}` (1–5000 characters). Accepted only while awaiting a response |
| GET | `/founder/profile` | Founder | The founder's approved, non-internal values only |

## 4. Clarification workflow

The lifecycle is:

1. `Draft`
2. `Pending Admin approval`, reached by submit.
3. `Approved for founder`, reached by approve. From Pending, an Admin can also return the request to Draft or reject it.
4. `Awaiting founder response`, reached by release. **Only after this is the question visible to the founder.**
5. `Founder responded`, set by the founder's response.
6. `Under Admin review`, reached by review.
7. `Resolved`, `Rejected`, or back to `Awaiting founder response` for a follow-up. A request can also be `Withdrawn` before the founder responds.

How it behaves:
- **Revision history.** Every transition writes an append-only revision row with the actor and role. Database triggers block updates and deletes.
- **Duplicate prevention.** Only one open request may exist per venture and data point (or per question text). A unique partial index enforces this.
- **Founder answers.** The answer is stored as a FOUNDER_PRIVATE `founder_questionnaire` source, so any profile update cites it. Approved business data is never overwritten automatically.
- **No outbound messages.** No notifications or emails are sent.

## 5. Mock provider (development only)

Enable it with `AI_PROVIDER=mock` **and** `AGENT_DEV_MOCK_PROVIDER=true`. It is refused when `NODE_ENV=production`, and live calls are forced off.

- It reads only lines in the uploaded text that state an amount or a quantity.
- It contains no venture-specific answers.
- Its output goes through the full validation pipeline.
- Results are labelled provider `mock-dev`, model `rule-based-demo`. The report and UI show "DEVELOPMENT MOCK".

## 6. Database migration

- The base schema is created by `AgentStore` and is unchanged.
- The clarification tables come from the additive, versioned migration `fi-clarifications-v1` (`server/clarificationStore.ts`). It adds `fi_schema_migrations`, `fi_clarifications` and `fi_clarification_revisions`, plus triggers and a unique partial index.
- The migration is **opt-in**: `AGENT_APPLY_MIGRATIONS=true`. The server refuses it for the default `server/data/agents.dev.db`.
- It is tested on in-memory and temporary-file databases, with existing records preserved. `rollbackClarificationMigration` drops only the new objects.
- It has not been applied to any persistent or shared database. A production rollout needs a backup, a maintenance window and an explicit decision.

## 7. Portal modifications (Teja's area) — five files, already implemented

| File | Change |
|---|---|
| `src/portal/services/agentApi.ts` | Added client functions for clarifications, report, extensions, research and the founder routes (additions only) |
| `src/portal/pages/admin/AdminVentureWorkspace.tsx` | +2 lines: renders `FounderIntelligenceReviewPanel` under the existing `FounderIntelligencePanel` |
| `src/portal/pages/admin/FounderIntelligenceReviewPanel.tsx` (new) | Admin: Stage 5 results, clarification lifecycle and history, report (Label: Value), extension records, research readiness |
| `src/portal/pages/FounderDashboardPage.tsx` | +4 lines: renders `FounderClarificationsSection` inside the existing "My Venture" tab |
| `src/portal/pages/dashboard/FounderClarificationsSection.tsx` (new) | Founder: pending questions, response form, previous responses, approved information |

**What Teja needs to integrate or decide:**
- Review the five files and their placement and styling. They reuse existing classes.
- Decide whether founders get a dedicated navigation item and notification badge.
- Add evidence attachments to founder responses, if wanted. The server currently accepts text only.

## 8. Shared backend integrations required (Teja)

1. **Production clarification storage.** Choose between the agent-server tables (current single source of truth) and a backend model. Do not run both.
2. **Founder notifications** for released questions (currently none, by design).
3. **Approved-field publication.** Approved drafts stay in the agent database and never change the venture record. Publishing approved values to `backend/app` (venture/PDP data) needs an explicit endpoint with Admin approval and audit.
4. **Schema decisions for the 88 missing destinations** below, followed by mapping-rule updates.
5. **Manufacturing template activation.** `TPL-V2-MFG-40@1` is staged, so Manufacturing ventures cannot run production extraction until it is approved.
6. **Optional:** a backend endpoint for reviewer identity details, if four-eyes approval (creator ≠ approver) is required.

## 9. Live AI activation (not done)

1. Get approval for paid calls and for which documents may be sent to a provider.
2. Set `AI_PROVIDER=gemini|openai`, the key and the model in `server/.env` (never `VITE_*`), then `AI_LIVE_CALLS_ENABLED=true`.
3. Validate on non-confidential documents first. Then measure against human-reviewed references (blank templates are in `Ottobon_FI_Benchmarks/reference_templates/`, outside Git).
4. Keep the prompt checksum (`server/prompts`, LF line endings) and the extraction-validation rules unchanged.

## 10. The 88 distinct template destinations without an approved backend field

Classification:
- **conditional field:** appears only in arrangement-specific (COND-*) questions.
- **repeated destination:** used by more than one question.
- **genuine schema gap:** a single unsupported destination.

Information for these destinations is kept as Admin-only extension records and never treated as canonical fields.

| # | Template path | Classification | Industries | Example questions |
|---|---|---|---|---|
| 1 | `arrangement_details.buyout_scope` | conditional field | Film Production, Manufacturing, Technology Startups, Construction & Building Development, Real Estate, General Enterprise | FILM-40 COND-BUY-01; MFG COND-BUY-01; TECH COND-BUY-01; CONST COND-BUY-01 … |
| 2 | `arrangement_details.capital_and_valuation.equity_offered_pct` | genuine schema gap | Film Production | FILM-40 Q22 |
| 3 | `arrangement_details.capital_and_valuation.valuation_inr` | repeated destination | Film Production, Manufacturing, Technology Startups, Construction & Building Development, Real Estate, General Enterprise | FILM-40 Q22; FILM-40 COND-EQ-01; FILM-40 COND-BUY-01; MFG COND-EQ-01 … |
| 4 | `arrangement_details.collateral_and_security` | repeated destination | Manufacturing, General Enterprise | MFG Q6-MFG; GEN Q6-GEN … |
| 5 | `arrangement_details.development_timeline` | genuine schema gap | Construction & Building Development | CONST Q40-CONST |
| 6 | `arrangement_details.distribution_cadence` | conditional field | Film Production, Manufacturing, Technology Startups, Construction & Building Development, Real Estate, General Enterprise | FILM-40 COND-REV-01; MFG COND-REV-01; TECH COND-REV-01; CONST COND-REV-01 … |
| 7 | `arrangement_details.investment_scope` | genuine schema gap | Film Production | FILM-40 Q17 |
| 8 | `arrangement_details.operational_valuation_basis` | genuine schema gap | Construction & Building Development | CONST Q29-CONST |
| 9 | `arrangement_details.prior_fundraise_history` | genuine schema gap | Construction & Building Development | CONST Q26-CONST |
| 10 | `arrangement_details.proposed_equity_offered` | conditional field | Film Production, Manufacturing, Technology Startups, Construction & Building Development, Real Estate, General Enterprise | FILM-40 COND-EQ-01; MFG COND-EQ-01; TECH COND-EQ-01; CONST COND-EQ-01 … |
| 11 | `arrangement_details.recovery_waterfall` | conditional field | Film Production, Manufacturing, Technology Startups, Construction & Building Development, Real Estate, General Enterprise | FILM-40 COND-REV-01; MFG COND-REV-01; TECH COND-REV-01; CONST COND-REV-01 … |
| 12 | `arrangement_details.returns.proposed_return_pct` | genuine schema gap | Film Production | FILM-40 Q20 |
| 13 | `arrangement_details.returns.repayment_waterfall` | repeated destination | Film Production, Real Estate | FILM-40 Q20; FILM-40 Q38; FILM Q8-FILM; RE Q8-RE … |
| 14 | `arrangement_details.returns.tenure_months` | repeated destination | Film Production | FILM-40 Q20; FILM-40 Q39 |
| 15 | `arrangement_details.revenue_share_terms` | conditional field | Film Production, Manufacturing, Technology Startups, Construction & Building Development, Real Estate, General Enterprise | FILM-40 COND-REV-01; MFG COND-REV-01; TECH COND-REV-01; CONST COND-REV-01 … |
| 16 | `arrangement_details.security_and_collateral` | genuine schema gap | Film Production | FILM-40 Q23 |
| 17 | `business_stage` | genuine schema gap | Film Production | FILM-40 Q05 |
| 18 | `continuity_plan.ownership_governance` | conditional field | Film Production, Manufacturing, Technology Startups, Construction & Building Development, Real Estate, General Enterprise | FILM-40 COND-EQ-01; MFG COND-EQ-01; TECH COND-EQ-01; CONST COND-EQ-01 … |
| 19 | `custom_answers.certifications` | genuine schema gap | Manufacturing | MFG Q6-MFG |
| 20 | `custom_answers.content_formats` | genuine schema gap | Film Production | FILM-40 Q03 |
| 21 | `custom_answers.director_cast_status` | repeated destination | Film Production | FILM-40 Q30; FILM Q6-FILM … |
| 22 | `custom_answers.facility_details` | genuine schema gap | General Enterprise | GEN Q6-GEN |
| 23 | `custom_answers.talent_rights_clearances` | genuine schema gap | Film Production | FILM-40 Q26 |
| 24 | `diligence_brief.film_production_details.budget_summary` | repeated destination | Film Production | FILM-40 Q05; FILM-40 Q09 … |
| 25 | `diligence_brief.film_production_details.chain_of_title` | repeated destination | Film Production | FILM-40 Q25; FILM Q6-FILM … |
| 26 | `diligence_brief.film_production_details.creative_leadership` | repeated destination | Film Production | FILM-40 Q03; FILM-40 Q30; FILM Q6-FILM … |
| 27 | `diligence_brief.film_production_details.rights_monetization` | repeated destination | Film Production | FILM-40 Q07; FILM-40 Q28; FILM-40 Q35; FILM Q8-FILM … |
| 28 | `financial_operations.budget_control_process` | genuine schema gap | Film Production | FILM-40 Q10 |
| 29 | `financials.historical.annual_profit_inr` | genuine schema gap | Film Production | FILM-40 Q08 |
| 30 | `financials.historical.annual_revenue_inr` | repeated destination | Film Production | FILM-40 Q08; FILM-40 Q15 … |
| 31 | `financials.historical.existing_capital_invested_inr` | genuine schema gap | Film Production | FILM-40 Q21 |
| 32 | `financials.project_cost_summary` | genuine schema gap | Film Production | FILM-40 Q15 |
| 33 | `financials.projections` | genuine schema gap | Film Production | FILM-40 Q37 |
| 34 | `growth_plan.breakeven_timeline` | genuine schema gap | Technology Startups | TECH Q8-TECH |
| 35 | `growth_plan.market_model.key_accounts` | genuine schema gap | Manufacturing | MFG Q7-MFG |
| 36 | `growth_plan.market_model.target_customer_profile` | repeated destination | Technology Startups, Construction & Building Development | TECH Q7-TECH; CONST Q08-CONST … |
| 37 | `growth_plan.milestones` | repeated destination | Film Production, Manufacturing, Technology Startups, Construction & Building Development, Real Estate, General Enterprise | FILM-40 Q32; FILM-40 Q39; FILM-40 COND-BUY-01; MFG COND-BUY-01 … |
| 38 | `growth_plan.revenue_scenarios` | genuine schema gap | Film Production | FILM-40 Q37 |
| 39 | `operating_track_record.active_customers` | genuine schema gap | Technology Startups | TECH Q7-TECH |
| 40 | `operating_track_record.active_project_count` | genuine schema gap | Construction & Building Development | CONST Q39-CONST |
| 41 | `operating_track_record.annual_financials` | genuine schema gap | Manufacturing | MFG Q8-MFG |
| 42 | `operating_track_record.capacity_or_footprint` | genuine schema gap | General Enterprise | GEN Q6-GEN |
| 43 | `operating_track_record.capital_invested_inr` | genuine schema gap | Film Production | FILM-40 Q09 |
| 44 | `operating_track_record.completed_project_count` | genuine schema gap | Construction & Building Development | CONST Q39-CONST |
| 45 | `operating_track_record.construction_progress` | genuine schema gap | Real Estate | RE Q8-RE |
| 46 | `operating_track_record.contracted_recovery_inr` | repeated destination | Film Production | FILM-40 Q13; FILM-40 Q36; FILM Q8-FILM … |
| 47 | `operating_track_record.cost_variance_summary` | genuine schema gap | Construction & Building Development | CONST Q15-CONST |
| 48 | `operating_track_record.customer_billing_terms` | genuine schema gap | Construction & Building Development | CONST Q38-CONST |
| 49 | `operating_track_record.customer_payments_received_inr` | genuine schema gap | Construction & Building Development | CONST Q17-CONST |
| 50 | `operating_track_record.distributor_count` | genuine schema gap | Manufacturing | MFG Q7-MFG |
| 51 | `operating_track_record.ebitda_margin` | repeated destination | Manufacturing, Construction & Building Development | MFG Q8-MFG; CONST Q16-CONST |
| 52 | `operating_track_record.installed_capacity` | genuine schema gap | Manufacturing | MFG Q6-MFG |
| 53 | `operating_track_record.loss_making_projects_flag` | genuine schema gap | Construction & Building Development | CONST Q19-CONST |
| 54 | `operating_track_record.monthly_burn_inr` | genuine schema gap | Technology Startups | TECH Q8-TECH |
| 55 | `operating_track_record.monthly_gmv` | genuine schema gap | Technology Startups | TECH Q7-TECH |
| 56 | `operating_track_record.ongoing_projects_total_value_inr` | genuine schema gap | Construction & Building Development | CONST Q12-CONST |
| 57 | `operating_track_record.order_book` | genuine schema gap | Manufacturing | MFG Q7-MFG |
| 58 | `operating_track_record.overdue_obligations_flag` | genuine schema gap | Construction & Building Development | CONST Q19-CONST |
| 59 | `operating_track_record.past_developments` | genuine schema gap | Construction & Building Development | CONST Q05-CONST |
| 60 | `operating_track_record.pending_receivables_payables` | genuine schema gap | Construction & Building Development | CONST Q17-CONST |
| 61 | `operating_track_record.pipeline_summary` | genuine schema gap | Film Production | FILM-40 Q07 |
| 62 | `operating_track_record.plant_utilization` | genuine schema gap | Manufacturing | MFG Q6-MFG |
| 63 | `operating_track_record.previous_release_financials` | genuine schema gap | Film Production | FILM-40 Q13 |
| 64 | `operating_track_record.previous_releases` | repeated destination | Film Production | FILM-40 Q04; FILM Q9-FILM … |
| 65 | `operating_track_record.primary_clients` | genuine schema gap | Construction & Building Development | CONST Q08-CONST |
| 66 | `operating_track_record.prior_fundraising_history` | genuine schema gap | Film Production | FILM-40 Q21 |
| 67 | `operating_track_record.project_wise_financial_breakdown` | genuine schema gap | Construction & Building Development | CONST Q20-CONST |
| 68 | `operating_track_record.rights_pre_sold` | repeated destination | Film Production | FILM-40 Q28; FILM-40 Q36; FILM Q8-FILM … |
| 69 | `operating_track_record.runway_months` | genuine schema gap | Technology Startups | TECH Q8-TECH |
| 70 | `operating_track_record.sales_velocity` | genuine schema gap | Real Estate | RE Q8-RE |
| 71 | `operating_track_record.schedule_track_record` | genuine schema gap | Film Production | FILM-40 Q32 |
| 72 | `operating_track_record.shoot_progress_pct` | genuine schema gap | Film Production | FILM-40 Q15 |
| 73 | `operating_track_record.total_budget_inr` | genuine schema gap | Film Production | FILM-40 Q09 |
| 74 | `operating_track_record.unit_economics` | genuine schema gap | Technology Startups | TECH Q7-TECH |
| 75 | `operating_track_record.working_capital_cycle_days` | genuine schema gap | Manufacturing | MFG Q8-MFG |
| 76 | `operating_track_record.working_capital_management` | genuine schema gap | Construction & Building Development | CONST Q13-CONST |
| 77 | `target_market` | genuine schema gap | Film Production | FILM-40 Q06 |
| 78 | `venture_story.current_position` | genuine schema gap | Construction & Building Development | CONST Q05-CONST |
| 79 | `venture_story.current_traction_and_metrics` | genuine schema gap | Film Production | FILM-40 Q05 |
| 80 | `venture_story.founder_story.prior_experience_track_record` | genuine schema gap | Film Production | FILM-40 Q04 |
| 81 | `venture_story.governance_risk_exit.escrow_and_safeguards` | repeated destination | Film Production | FILM-40 Q10; FILM-40 Q23; FILM-40 Q38; FILM Q9-FILM … |
| 82 | `venture_story.governance_risk_exit.insurance_coverage` | genuine schema gap | Film Production | FILM-40 Q34 |
| 83 | `venture_story.governance_risk_exit.ip_and_title_clearance` | genuine schema gap | Film Production | FILM-40 Q25 |
| 84 | `venture_story.governance_risk_exit.legal_agreements_status` | genuine schema gap | Film Production | FILM-40 Q26 |
| 85 | `venture_story.market_and_demand_analysis` | genuine schema gap | Film Production | FILM-40 Q06 |
| 86 | `venture_story.revenue_model` | repeated destination | Film Production | FILM-40 Q08; FILM-40 Q35 |
| 87 | `venture_story.target_customer_profile` | genuine schema gap | Film Production | FILM-40 Q06 |
| 88 | `venture_story.use_of_funds` | genuine schema gap | Film Production | FILM-40 Q17 |
The staged Manufacturing 40-question template has 34 data points with no template path at all. These need field design rather than a mapping.

## 11. Tests

```
cd nivesha_ventures/frontend
npm run test:server
FI_BENCHMARK_DIR=<local Ottobon_FI_Benchmarks> FI_LOCAL_OCR=windows npm run test:server
```

- Without the env vars: 285 tests, with 3 skipped because they are opt-in.
- With the env vars: all 285 pass. These need the local benchmark folder, which is outside Git.

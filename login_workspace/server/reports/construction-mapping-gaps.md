# Construction-40 mapping-gap report (TPL-V2-CONST@2)

Generated from the template registry and server field schema (`mappingGapReport`). Read-only: the shared backend was not modified and no mapping was forced.
Information for these paths is preserved only as INTERNAL_ADMIN drafts and is never written to backend fields.

## Summary

| Section | Questions | Affected questions | Unique unsupported fields | Question-field occurrences |
|---|---|---|---|---|
| Original questions | 40 | 29 | 40 | 40 |
| Conditional arrangement questions | 5 | 5 | 12 | 13 |
| Both (distinct fields) | | | 47 | |

Affected original question IDs: Q03-CONST, Q05-CONST, Q06-CONST, Q07-CONST, Q08-CONST, Q09-CONST, Q10-CONST, Q11-CONST, Q12-CONST, Q13-CONST, Q14-CONST, Q15-CONST, Q16-CONST, Q17-CONST, Q18-CONST, Q19-CONST, Q20-CONST, Q22-CONST, Q25-CONST, Q26-CONST, Q28-CONST, Q29-CONST, Q31-CONST, Q34-CONST, Q35-CONST, Q36-CONST, Q38-CONST, Q39-CONST, Q40-CONST.

## Original questions

| Q | Question ID | Unsupported backend paths |
|---|---|---|
| 3 | Q03-CONST | `custom_answers.building_specializations` |
| 5 | Q05-CONST | `operating_track_record.past_developments`, `venture_story.current_position` |
| 6 | Q06-CONST | `operating_track_record.ongoing_projects`, `growth_plan.pipeline_projects` |
| 7 | Q07-CONST | `operating_track_record.construction_progress`, `arrangement_details.total_budget` |
| 8 | Q08-CONST | `growth_plan.market_model.target_customer_profile`, `operating_track_record.primary_clients` |
| 9 | Q09-CONST | `operating_track_record.project_pipeline_breakdown` |
| 10 | Q10-CONST | `growth_plan.expansion_strategy` |
| 11 | Q11-CONST | `operating_track_record.annual_financials` |
| 12 | Q12-CONST | `operating_track_record.ongoing_projects_total_value_inr` |
| 13 | Q13-CONST | `operating_track_record.working_capital_management` |
| 14 | Q14-CONST | `operating_track_record.existing_bank_debt` |
| 15 | Q15-CONST | `operating_track_record.cost_variance_summary` |
| 16 | Q16-CONST | `operating_track_record.ebitda_margin` |
| 17 | Q17-CONST | `operating_track_record.customer_payments_received_inr`, `operating_track_record.pending_receivables_payables` |
| 18 | Q18-CONST | `operating_track_record.cost_to_complete_inr` |
| 19 | Q19-CONST | `operating_track_record.overdue_obligations_flag`, `operating_track_record.loss_making_projects_flag` |
| 20 | Q20-CONST | `operating_track_record.project_wise_financial_breakdown` |
| 22 | Q22-CONST | `arrangement_details.funding_scope` |
| 25 | Q25-CONST | `arrangement_details.target_return_range` |
| 26 | Q26-CONST | `arrangement_details.prior_fundraise_history` |
| 28 | Q28-CONST | `arrangement_details.proposed_equity_offered`, `arrangement_details.collateral_and_security`, `arrangement_details.downside_contingency_terms` |
| 29 | Q29-CONST | `arrangement_details.capital_and_valuation.valuation_inr`, `arrangement_details.operational_valuation_basis` |
| 31 | Q31-CONST | `operating_track_record.rera_status` |
| 34 | Q34-CONST | `arrangement_details.existing_encumbrances` |
| 35 | Q35-CONST | `custom_answers.founder_evidence.verification_cooperation` |
| 36 | Q36-CONST | `diligence_brief.business_model.description` |
| 38 | Q38-CONST | `operating_track_record.customer_billing_terms` |
| 39 | Q39-CONST | `operating_track_record.completed_project_count`, `operating_track_record.active_project_count` |
| 40 | Q40-CONST | `arrangement_details.development_timeline`, `growth_plan.milestones` |

## Conditional arrangement questions

| Arrangement | Question ID | Unsupported backend paths |
|---|---|---|
| EQUITY | COND-EQ-01 | `arrangement_details.proposed_equity_offered`, `arrangement_details.capital_and_valuation.valuation_inr`, `continuity_plan.ownership_governance` |
| SECURED_DEBT | COND-DEBT-01 | `arrangement_details.target_return_range`, `arrangement_details.repayment_source`, `arrangement_details.collateral_valuation_inr` |
| DEBT | COND-DEBT-02 | `operating_track_record.annual_financials` |
| PROFIT_REV_SHARE | COND-REV-01 | `arrangement_details.revenue_share_terms`, `arrangement_details.recovery_waterfall`, `arrangement_details.distribution_cadence` |
| BUYOUT_PROJECT | COND-BUY-01 | `arrangement_details.buyout_scope`, `arrangement_details.capital_and_valuation.valuation_inr`, `growth_plan.milestones` |

## Decision pending

Add these fields to the shared backend schema, or approve a remap to existing fields. Until then answers stay Admin-only drafts.

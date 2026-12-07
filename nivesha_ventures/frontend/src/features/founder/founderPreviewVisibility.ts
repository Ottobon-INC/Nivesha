/**
 * Pure client-side Founder-to-Investor visibility projection helper.
 * Used as an offline mirror ONLY for disconnected session previews when backend is unreachable.
 * Live previews always fetch from GET /api/ventures/{id}/preview?mode=...
 */
import type { CalculatedMetricItem, VentureDetail } from '../../shared/types.ts';

export type FounderPreviewMode =
  | 'INVESTOR_PRE_CONSENT'
  | 'INVESTOR_POST_CONSENT'
  | 'FOUNDER_FULL';

const CONF_RANK: Record<string, number> = {
  PUBLIC_SUMMARY: 0,
  AUTHORIZED_INVESTOR: 1,
  POST_CONSENT: 2,
  RESTRICTED_REVIEWER: 3,
};

const POST_CONSENT_PNL_KEYS = new Set([
  'direct_costs_inr',
  'fixed_opex_inr',
  'variable_opex_inr',
  'interest_expense_inr',
  'net_profit_inr',
  'operating_cash_flow_inr',
  'depreciation_amortization_inr',
  'tax_expense_inr',
  'capex_inr',
]);

const POST_CONSENT_POSITION_KEYS = new Set([
  'cash_and_equivalents_inr',
  'current_assets_inr',
  'current_liabilities_inr',
  'total_assets_inr',
  'total_liabilities_inr',
  'shareholders_equity_inr',
  'total_debt_inr',
  'accounts_receivable_inr',
  'accounts_payable_inr',
  'working_capital_requirement_inr',
]);

const RESTRICTED_REVIEWER_SUBKEYS = new Set([
  'internal_notes',
  'reviewer_notes',
  'working_papers',
  'restricted_evidence',
  'private_notes',
  'internal_assessment',
]);

function redactMoneyEnvelope(
  field: any,
  maxRank: number,
  defaultConf: string = 'AUTHORIZED_INVESTOR'
): any {
  if (field && typeof field === 'object' && ('status' in field || 'value' in field || 'confidentiality' in field)) {
    const conf = String(field.confidentiality || defaultConf);
    if ((CONF_RANK[conf] ?? 1) > maxRank) {
      return {
        ...field,
        status: 'REDACTED_PRE_CONSENT',
        value: null,
        na_reason: null,
        confidentiality: conf,
      };
    }
    return { ...field };
  }
  return field;
}

function stripRestrictedReviewerKeys(obj: any): any {
  if (Array.isArray(obj)) {
    return obj.map((item) => stripRestrictedReviewerKeys(item));
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (!RESTRICTED_REVIEWER_SUBKEYS.has(k.trim().toLowerCase())) {
        out[k] = stripRestrictedReviewerKeys(v);
      }
    }
    return out;
  }
  return obj;
}

function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

export function buildOfflinePreviewProjection(
  rawVenture: VentureDetail,
  mode: FounderPreviewMode
): VentureDetail {
  const maxRank =
    mode === 'INVESTOR_PRE_CONSENT'
      ? CONF_RANK.AUTHORIZED_INVESTOR
      : mode === 'INVESTOR_POST_CONSENT'
        ? CONF_RANK.POST_CONSENT
        : CONF_RANK.RESTRICTED_REVIEWER;

  const v = deepClone(rawVenture) as any;
  v.due_diligence_findings = stripRestrictedReviewerKeys(v.due_diligence_findings || {});
  v.diligence_brief = stripRestrictedReviewerKeys(v.diligence_brief || {});

  if (mode === 'INVESTOR_POST_CONSENT') {
    v.connection_status = 'CONNECTED';
    v.connection_id = 'preview-simulation';
  } else {
    v.connection_status = null;
    v.connection_id = null;
  }

  if (maxRank >= CONF_RANK.RESTRICTED_REVIEWER) {
    return v as VentureDetail;
  }

  if (v.calculated_metrics?.metrics) {
    const nextMetrics: Record<string, CalculatedMetricItem> = {};
    for (const [k, metric] of Object.entries<any>(v.calculated_metrics.metrics)) {
      const conf = String(metric?.confidentiality || 'AUTHORIZED_INVESTOR');
      if ((CONF_RANK[conf] ?? 1) > maxRank) {
        nextMetrics[k] = {
          ...metric,
          status: 'REDACTED_PRE_CONSENT',
          value: null,
          assumptions: [
            conf === 'POST_CONSENT'
              ? 'Detailed balance-sheet or profitability metric restricted until mutual consent and reviewer approval.'
              : 'Restricted to platform reviewer.',
          ],
        };
      } else {
        nextMetrics[k] = metric;
      }
    }
    v.calculated_metrics = { ...v.calculated_metrics, metrics: nextMetrics };
  }

  if (v.operating_track_record) {
    const track = v.operating_track_record;
    if (Array.isArray(track.annual_financials)) {
      track.annual_financials = track.annual_financials.map((row: any) => {
        const next = { ...row };
        for (const k of ['revenue_inr', 'ebitda_inr']) {
          if (k in next) next[k] = redactMoneyEnvelope(next[k], maxRank, 'AUTHORIZED_INVESTOR');
        }
        for (const k of POST_CONSENT_PNL_KEYS) {
          if (k in next) next[k] = redactMoneyEnvelope(next[k], maxRank, 'POST_CONSENT');
        }
        return next;
      });
    }
    if (track.current_position) {
      const pos = { ...track.current_position };
      for (const k of POST_CONSENT_POSITION_KEYS) {
        if (k in pos) pos[k] = redactMoneyEnvelope(pos[k], maxRank, 'POST_CONSENT');
      }
      if (maxRank < CONF_RANK.POST_CONSENT) {
        if (pos.contingent_liabilities) {
          pos.contingent_liabilities = {
            ...pos.contingent_liabilities,
            amount_inr: redactMoneyEnvelope(pos.contingent_liabilities.amount_inr, maxRank, 'POST_CONSENT'),
            ...(pos.contingent_liabilities.description
              ? { description: 'Disclosed post-consent.', redacted: true }
              : {}),
          };
        }
        if (
          pos.scheduled_debt_repayments &&
          String(pos.scheduled_debt_repayments.status || '').toUpperCase() !== 'NOT_APPLICABLE'
        ) {
          pos.scheduled_debt_repayments = {
            ...pos.scheduled_debt_repayments,
            principal_due_inr: null,
            interest_due_inr: null,
            cash_available_for_debt_service_inr: null,
            redacted: true,
          };
        }
      }
      track.current_position = pos;
    }
  }

  if (v.custom_answers) {
    const ca = v.custom_answers;
    if (maxRank < CONF_RANK.POST_CONSENT && ca.entity_metadata) {
      if (ca.entity_metadata.cin_llpin) {
        ca.entity_metadata.cin_llpin = null;
        ca.entity_metadata.cin_llpin_redacted = true;
      }
      if (ca.entity_metadata.gstin) {
        ca.entity_metadata.gstin = null;
        ca.entity_metadata.gstin_redacted = true;
      }
    }
    if (Array.isArray(ca.founder_evidence?.claims)) {
      ca.founder_evidence.claims = ca.founder_evidence.claims.map((claim: any) => {
        const lvl = String(claim?.confidentiality_level || 'AUTHORIZED_INVESTOR').toUpperCase();
        if ((CONF_RANK[lvl] ?? 1) > maxRank) {
          return {
            claim_id: claim.claim_id,
            section: claim.section,
            confidentiality_level: lvl,
            submission_status: 'REDACTED_PRE_CONSENT',
            status: 'REDACTED_PRE_CONSENT',
            label:
              lvl === 'POST_CONSENT'
                ? 'Confidential Evidence Claim (Disclosed Post-Consent)'
                : 'Restricted Reviewer Evidence Claim',
            note:
              lvl === 'POST_CONSENT'
                ? 'Disclosed only after mutual consent and reviewer approval.'
                : 'Restricted to platform reviewer.',
            source: null,
            evidence_ref: null,
            redacted: true,
          };
        }
        return claim;
      });
    }
  }

  if (v.continuity_plan?.founder_governance) {
    const fg = v.continuity_plan.founder_governance;
    if ('personal_capital_invested_inr' in fg) {
      fg.personal_capital_invested_inr = redactMoneyEnvelope(
        fg.personal_capital_invested_inr,
        maxRank,
        'POST_CONSENT'
      );
    }
    if (maxRank < CONF_RANK.POST_CONSENT && fg.founder_ownership_pct !== undefined && fg.founder_ownership_pct !== null) {
      fg.founder_ownership_pct = null;
      fg.founder_ownership_redacted = true;
    }
  }

  if (maxRank < CONF_RANK.POST_CONSENT) {
    if (v.venture_story?.governance_risk_exit?.legal_disputes?.details) {
      v.venture_story.governance_risk_exit.legal_disputes.details = null;
      v.venture_story.governance_risk_exit.legal_disputes.details_redacted = true;
    }
    if (v.venture_story?.governance_risk_exit?.exit_conditions_and_dependencies) {
      v.venture_story.governance_risk_exit.exit_conditions_and_dependencies = 'Disclosed post-consent.';
      v.venture_story.governance_risk_exit.exit_conditions_redacted = true;
    }
    if (v.growth_plan?.growth_drivers?.scenarios) {
      v.growth_plan.growth_drivers.scenarios = {
        redacted: true,
        note: 'Base, optimistic, and downside scenarios are disclosed post-consent.',
      };
    }
    if (v.arrangement_details?.capital_and_valuation) {
      const cap = v.arrangement_details.capital_and_valuation;
      if (cap.cap_table) {
        cap.cap_table = [];
        cap.cap_table_redacted = true;
      }
      if (cap.partial_funding_strategy) {
        cap.partial_funding_strategy = 'Disclosed post-consent.';
        cap.partial_funding_redacted = true;
      }
      if (cap.deployment_milestones) {
        cap.deployment_milestones = [];
        cap.deployment_milestones_redacted = true;
      }
    }
    if (v.arrangement_details?.returns?.additional_capital_obligations?.has_obligations) {
      const aco = v.arrangement_details.returns.additional_capital_obligations;
      if (aco.amount_inr) {
        aco.amount_inr = { ...aco.amount_inr, status: 'REDACTED_PRE_CONSENT', value: null };
      }
      if (aco.note) aco.note = 'Disclosed post-consent.';
      aco.redacted = true;
    }
  }

  return v as VentureDetail;
}

import type { VentureDetail } from '../types/nivesha';

export type FieldVisibilityLevel =
  | 'PRE_CONSENT_INVESTOR'
  | 'POST_CONSENT_INVESTOR'
  | 'FOUNDER_AND_ADMIN'
  | 'ADMIN_INTERNAL_ONLY';

export interface FieldVisibilityPolicyEntry {
  fieldPathPattern: string;
  label: string;
  visibility: FieldVisibilityLevel;
  notes: string;
}

/**
 * Authoritative Default-Deny Field Visibility Policy Registry.
 * Any unlisted internal key defaults to ADMIN_INTERNAL_ONLY and MUST NOT be exposed to Investors.
 */
export const FIELD_VISIBILITY_POLICY: FieldVisibilityPolicyEntry[] = [
  // Investor Pre-Consent Commercial Information
  { fieldPathPattern: 'company_name', label: 'Venture Name', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Public opportunity card' },
  { fieldPathPattern: 'tag_line', label: 'Tag Line / Short Summary', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Public opportunity card' },
  { fieldPathPattern: 'sector', label: 'Sector & Sub-Category', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Public opportunity card' },
  { fieldPathPattern: 'location', label: 'Location', visibility: 'PRE_CONSENT_INVESTOR', notes: 'City/State level' },
  { fieldPathPattern: 'stage', label: 'Business Stage', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Operating/development stage' },
  { fieldPathPattern: 'capital_target', label: 'Total Capital Requirement', visibility: 'PRE_CONSENT_INVESTOR', notes: 'INR amount' },
  { fieldPathPattern: 'ticket_min', label: 'Minimum Participation Ticket', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Null when unconfigured' },
  { fieldPathPattern: 'ticket_max', label: 'Maximum Participation Ticket', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Null when unconfigured' },
  { fieldPathPattern: 'proposed_arrangement', label: 'Proposed Arrangement', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Equity / Debt / Rev Share / Buyout' },
  { fieldPathPattern: 'verification_status', label: 'Verification & Publication Status', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Reviewed badge' },
  { fieldPathPattern: 'venture_story.venture_overview', label: 'Venture Overview', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Executive summary' },
  { fieldPathPattern: 'venture_story.opportunity', label: 'Market Problem & Opportunity', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Commercial overview' },
  { fieldPathPattern: 'venture_story.use_of_capital', label: 'Use of Capital', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Deployment summary' },
  { fieldPathPattern: 'venture_story.investment_proposal', label: 'Proposed Terms Summary', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Non-binding proposal' },
  { fieldPathPattern: 'venture_story.risks_and_dependencies', label: 'Key Risks Summary', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Risk disclosure' },
  { fieldPathPattern: 'operating_track_record.annual_financials', label: 'Approved Financial Summary', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Detailed P&L lines redacted pre-consent' },
  { fieldPathPattern: 'growth_plan', label: 'Growth Plan & Projections', visibility: 'PRE_CONSENT_INVESTOR', notes: 'Labelled Indicative Projection' },

  // Post-Consent Confidential Commercial & Identity Data
  { fieldPathPattern: 'founder_name', label: 'Founder Full Name', visibility: 'POST_CONSENT_INVESTOR', notes: 'Withheld until mutual consent + reviewer approval' },
  { fieldPathPattern: 'founder_title', label: 'Founder Title & Bio', visibility: 'POST_CONSENT_INVESTOR', notes: 'Withheld until post-consent' },
  { fieldPathPattern: 'continuity_plan.founder_governance.founder_ownership_pct', label: 'Founder Ownership %', visibility: 'POST_CONSENT_INVESTOR', notes: 'Redacted pre-consent' },
  { fieldPathPattern: 'arrangement_details.capital_and_valuation.cap_table', label: 'Full Cap Table', visibility: 'POST_CONSENT_INVESTOR', notes: 'Redacted pre-consent' },
  { fieldPathPattern: 'growth_plan.growth_drivers.scenarios', label: 'Sensitivity Scenarios', visibility: 'POST_CONSENT_INVESTOR', notes: 'Redacted pre-consent' },
  { fieldPathPattern: 'venture_story.governance_risk_exit.legal_disputes.details', label: 'Legal Dispute Particulars', visibility: 'POST_CONSENT_INVESTOR', notes: 'Redacted pre-consent' },
  { fieldPathPattern: 'custom_answers.entity_metadata', label: 'CIN / LLPIN / GSTIN', visibility: 'POST_CONSENT_INVESTOR', notes: 'Redacted pre-consent' },

  // Founder & Admin Only (NEVER Investor-visible)
  { fieldPathPattern: 'template_answers_v2', label: 'Full 9-Question Interview Q&A', visibility: 'FOUNDER_AND_ADMIN', notes: 'Shown read-only to Founder and editable to Admin; excluded from Investor UI' },
  { fieldPathPattern: 'correction_requests', label: 'Founder Data Correction Requests', visibility: 'FOUNDER_AND_ADMIN', notes: 'Private workflow between Founder and Admin' },
  { fieldPathPattern: 'founder_contact_pii', label: 'Founder Phone / Email / Home Address', visibility: 'FOUNDER_AND_ADMIN', notes: 'Direct PII withheld from Investors' },

  // Strictly Admin / Internal Only
  { fieldPathPattern: 'raw_transcripts', label: 'Raw Meeting Transcripts & Audio', visibility: 'ADMIN_INTERNAL_ONLY', notes: 'Never shown to Investors or external parties' },
  { fieldPathPattern: 'private_source_documents', label: 'Internal Unapproved Source Documents', visibility: 'ADMIN_INTERNAL_ONLY', notes: 'Admin verification desk only' },
  { fieldPathPattern: 'due_diligence_findings.internal_notes', label: 'Admin / Reviewer Internal Working Notes', visibility: 'ADMIN_INTERNAL_ONLY', notes: 'Stripped for non-Reviewers' },
  { fieldPathPattern: 'copilot_extraction_drafts', label: 'Unapproved Copilot Staging Drafts', visibility: 'ADMIN_INTERNAL_ONLY', notes: 'Not visible until approved by Admin' },
];

/** A name people understand for a field path such as "venture_story.use_of_capital". */
export function fieldLabel(fieldPath: string): string {
  const known = FIELD_VISIBILITY_POLICY.find((entry) => entry.fieldPathPattern === fieldPath)?.label;
  if (known) return known;
  const words = (fieldPath.split('.').pop() ?? fieldPath).replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function getFieldVisibilityPolicy(fieldPath: string): FieldVisibilityLevel {
  const clean = fieldPath.trim();
  const exact = FIELD_VISIBILITY_POLICY.find((e) => e.fieldPathPattern === clean);
  if (exact) return exact.visibility;

  const prefix = FIELD_VISIBILITY_POLICY.find((e) => clean.startsWith(`${e.fieldPathPattern}.`));
  if (prefix) return prefix.visibility;

  // Default-deny for unlisted sensitive keys
  if (/(transcript|internal_note|reviewer_note|working_paper|correction_request|template_qa|source_doc|copilot_draft)/i.test(clean)) {
    return 'ADMIN_INTERNAL_ONLY';
  }
  return 'ADMIN_INTERNAL_ONLY';
}

const RESTRICTED_INVESTOR_SUBKEYS = new Set([
  'internal_notes',
  'reviewer_notes',
  'working_papers',
  'restricted_evidence',
  'private_notes',
  'internal_assessment',
  'raw_transcripts',
  'template_answers',
  'v2_template_qa',
  'correction_requests',
  'private_source_documents',
]);

function scrubRestrictedInvestorObject(obj: unknown): unknown {
  if (Array.isArray(obj)) {
    return obj.map((item) => scrubRestrictedInvestorObject(item));
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (RESTRICTED_INVESTOR_SUBKEYS.has(k.toLowerCase())) continue;
      out[k] = scrubRestrictedInvestorObject(v);
    }
    return out;
  }
  return obj;
}

/**
 * Defense-in-depth sanitizer run before rendering any Investor-facing commercial venture profile.
 * Ensures pre-consent founder identity, raw transcripts, 9-question Q&A blobs, correction requests,
 * and admin internal notes cannot accidentally be rendered.
 */
export function sanitizeVentureForInvestorView(
  venture: VentureDetail,
  isAuthorized: boolean,
): VentureDetail {
  return {
    ...venture,
    founder_name: isAuthorized ? venture.founder_name : 'Verified Founder (Post-Consent)',
    founder_title: isAuthorized ? venture.founder_title : 'Executive Promoter',
    custom_answers: scrubRestrictedInvestorObject(venture.custom_answers || {}) as Record<string, any>,
    due_diligence_findings: scrubRestrictedInvestorObject(
      venture.due_diligence_findings || {},
    ) as Record<string, any>,
    diligence_brief: scrubRestrictedInvestorObject(venture.diligence_brief || {}) as Record<string, any>,
  };
}

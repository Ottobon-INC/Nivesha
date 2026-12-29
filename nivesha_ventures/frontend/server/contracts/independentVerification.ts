// Stage 5: independent evidence verification. Every proposed field claim is rechecked against the ORIGINAL stored
// source text, independently of the extraction validator and the mapping layer. A claim that does not pass every check
// is moved to an Admin-only internal draft with the reasons; nothing ambiguous becomes accepted information.
// This is deterministic re-verification against the uploaded evidence. It is not independent third-party verification.
import type { AcceptedClaim, InternalDraftFact, ValidatedAgentOutput } from './agentContracts.ts';
import { attributeToVenture } from './attribution.ts';
import { finCategory } from './financialSemantics.ts';

export const VERIFICATION_CHECKS = ['value_source', 'entity', 'classification', 'period', 'unit_currency', 'nature', 'cross_document'] as const;
export type VerificationCheck = (typeof VERIFICATION_CHECKS)[number];
export interface ClaimVerification {
  canonicalPath: string;
  questionId: string;
  dataPointIndex: number | null;
  sourceId: string;
  location: string;
  verdict: 'verified_against_source' | 'requires_review';
  checks: Record<VerificationCheck, { outcome: 'pass' | 'fail' | 'unable_to_verify' | 'not_applicable'; reason: string | null }>;
}
export interface VerificationContext {
  /** Original stored source text by source ID (the claim's own quotation is never trusted on its own). */
  sourceText: Map<string, string>;
  ventureNames: string[];
  /** Facts or values involved in unresolved cross-document relations, by canonical path. */
  unresolvedPaths: Set<string>;
}

const norm = (s: string) => s.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
const FORWARD = /\b(will|expect(ed|s)?|project(ed|ion)?|forecast|target(ed|s)?|plan(ned|s)? to|anticipate[ds]?|next year|by fy|estimated)\b/i;
const PROPOSAL = /\b(seeking|raise|raising|looking to raise|investment sought|capital requirement|propose[ds]?|offer(ing)?|ask)\b/i;

function digitsOf(c: AcceptedClaim): string[] {
  const t = c.typedValue as { kind: string; amount?: number; value?: unknown };
  if (typeof t.amount === 'number') return [String(t.amount)];
  if (typeof t.value === 'number') return [String(t.value)];
  return [];
}

export function verifyClaim(c: AcceptedClaim, ctx: VerificationContext): ClaimVerification {
  const checks = Object.fromEntries(VERIFICATION_CHECKS.map((k) => [k, { outcome: 'not_applicable', reason: null }])) as ClaimVerification['checks'];
  const src = ctx.sourceText.get(c.evidence.sourceId);
  const quote = norm(c.evidence.quote);
  const plainQuote = quote.replace(/,/g, '');
  if (!src) checks.value_source = { outcome: 'fail', reason: 'the cited source is not available for this venture' };
  else if (!norm(src).includes(quote)) checks.value_source = { outcome: 'fail', reason: 'the quotation is not found in the original source text' };
  else {
    const missing = digitsOf(c).filter((d) => !plainQuote.includes(d.replace(/\.0+$/, '')));
    checks.value_source = missing.length ? { outcome: 'fail', reason: `the value ${missing.join(', ')} is not stated in the quotation` } : { outcome: 'pass', reason: null };
  }
  const att = attributeToVenture(c.evidence.quote, ctx.ventureNames);
  checks.entity = att.outcome === 'venture' ? { outcome: 'pass', reason: null } : { outcome: att.outcome === 'third_party' ? 'fail' : 'unable_to_verify', reason: `${att.reason}; founder clarification required` };
  if (c.metric) {
    const claimed = finCategory(String(c.metric));
    const stated = finCategory(c.evidence.quote);
    if (claimed && stated && claimed !== stated && !(claimed === 'funding_requested' && stated === 'funding_requested')) checks.classification = { outcome: 'fail', reason: `the quotation describes ${stated}, the claim says ${claimed}` };
    else if (claimed && !stated && !PROPOSAL.test(c.evidence.quote)) checks.classification = { outcome: 'unable_to_verify', reason: `the quotation does not name the measure (${claimed})` };
    else checks.classification = { outcome: 'pass', reason: null };
  }
  if (c.period) {
    const years = c.period.match(/\d{2,4}/g) ?? [];
    checks.period = years.length && years.every((y) => plainQuote.includes(y) || plainQuote.includes(y.slice(-2))) ? { outcome: 'pass', reason: null } : { outcome: 'fail', reason: `the period ${c.period} is not stated in the quotation` };
  }
  if (c.typedValue.kind === 'money') {
    checks.unit_currency = /₹|\brs\.?\b|\binr\b|rupee|crore|lakh/i.test(c.evidence.quote) ? { outcome: 'pass', reason: null } : { outcome: 'unable_to_verify', reason: 'currency is not stated in the quotation' };
  }
  const forward = FORWARD.test(c.evidence.quote);
  if (c.periodNature === 'Historical' || c.periodNature === 'Current') checks.nature = forward ? { outcome: 'fail', reason: 'the quotation is forward-looking but the claim is an actual figure' } : { outcome: 'pass', reason: null };
  else if (c.periodNature === 'Projected') checks.nature = forward ? { outcome: 'pass', reason: null } : { outcome: 'unable_to_verify', reason: 'projection wording not found' };
  else if (c.periodNature === 'Proposed Terms') checks.nature = PROPOSAL.test(c.evidence.quote) || forward ? { outcome: 'pass', reason: null } : { outcome: 'unable_to_verify', reason: 'the quotation does not state a proposal' };
  checks.cross_document = ctx.unresolvedPaths.has(c.canonicalPath) ? { outcome: 'unable_to_verify', reason: 'other evidence for this field is unresolved' } : { outcome: 'pass', reason: null };
  const ok = VERIFICATION_CHECKS.every((k) => checks[k].outcome === 'pass' || checks[k].outcome === 'not_applicable');
  return { canonicalPath: c.canonicalPath, questionId: c.questionId, dataPointIndex: c.dataPointIndex, sourceId: c.evidence.sourceId, location: c.evidence.location, verdict: ok ? 'verified_against_source' : 'requires_review', checks };
}

/** Rechecks every claim; failing claims become INTERNAL_ADMIN drafts with reasons (claim indexes are remapped). */
export function applyIndependentVerification(out: ValidatedAgentOutput, ctx: VerificationContext): { output: ValidatedAgentOutput; verifications: ClaimVerification[] } {
  const verifications = out.claims.map((c) => verifyClaim(c, ctx));
  const keep: AcceptedClaim[] = [];
  const moved: InternalDraftFact[] = [];
  const remap = new Map<number, number>();
  out.claims.forEach((c, i) => {
    const v = verifications[i];
    if (v.verdict === 'verified_against_source') { remap.set(i, keep.length); keep.push(c); return; }
    const why = VERIFICATION_CHECKS.filter((k) => v.checks[k].outcome === 'fail' || v.checks[k].outcome === 'unable_to_verify').map((k) => `${k}: ${v.checks[k].reason}`).join('; ');
    moved.push({
      proposedQuestionId: c.questionId, dataPointIndex: c.dataPointIndex, proposedPath: c.canonicalPath, fieldLabel: c.fieldLabel, displayValue: c.displayValue, period: c.period,
      periodNature: c.periodNature, classification: c.classification, confidentialityLevel: 'INTERNAL_ADMIN', evidence: c.evidence, evidenceCheck: c.evidenceCheck,
      retainReason: `Stage 5 independent verification: ${why}`.slice(0, 1000), reviewStatus: 'Draft', requiresAdminReview: true,
    });
  });
  const mapIdx = (xs: number[]) => xs.filter((x) => remap.has(x)).map((x) => remap.get(x)!);
  return {
    verifications,
    output: {
      ...out, claims: keep, internalDrafts: [...out.internalDrafts, ...moved],
      completeness: out.completeness.map((d) => ({ ...d, claimIndexes: mapIdx(d.claimIndexes) })),
      summary: out.summary.map((s) => ({ ...s, claimIndexes: mapIdx(s.claimIndexes) })).filter((s) => s.claimIndexes.length > 0),
    },
  };
}

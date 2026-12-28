import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AcceptedClaim, ValidatedAgentOutput } from '../contracts/agentContracts.ts';
import { AgentStore, StoreError } from '../db.ts';

const ACTOR = 'reviewer-1';

function setup() {
  const store = new AgentStore(':memory:');
  const a = store.addSource({ ventureId: 'ven-a', kind: 'meeting_transcript', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'a.txt', text: 'Revenue FY2023-24 was ₹4.5 crore.' }, ACTOR);
  const b = store.addSource({ ventureId: 'ven-b', kind: 'meeting_transcript', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'b.txt', text: 'Revenue FY2023-24 was ₹7 crore.' }, ACTOR);
  return { store, a, b };
}

function claim(sourceId: string, amount: number): AcceptedClaim {
  return {
    questionId: 'Q14-MFG40', dataPointIndex: 1, canonicalPath: 'operating_track_record.annual_financials.revenue_inr', fieldLabel: 'Revenue',
    metric: 'revenue', displayValue: `₹${amount} crore`, typedValue: { kind: 'money', amount, scale: 'crore', currency: 'INR', amountInr: amount * 1e7 },
    period: 'FY2023-24', periodNature: 'Historical', classification: 'Founder Declared', coverage: 'full', confidentialityLevel: 'INVESTOR_POST_CONSENT',
    evidence: { sourceId, sourceKind: 'meeting_transcript', quote: `Revenue FY2023-24 was ₹${amount} crore`, location: 'Line 1' },
    evidenceCheck: { quoteLocated: true, figuresLocated: true, metricTermsLocated: true, semanticallyVerified: false },
    reviewStatus: 'Draft', requiresAdminReview: true,
  };
}

function output(ventureId: string, claims: AcceptedClaim[], mode: 'production' | 'review_only' = 'production'): ValidatedAgentOutput {
  return { agent: 'founder_intelligence', ventureId, templateKey: 'TPL-TEST@1', mode, claims, internalDrafts: [], completeness: [], summary: [] };
}

test('sources: unknown kind rejected, duplicates rejected, unknown confidentiality fails closed', () => {
  const { store } = setup();
  assert.throws(() => store.addSource({ ventureId: 'ven-a', kind: 'tweet', confidentialityLevel: 'INTERNAL_ADMIN', fileName: 'x', text: 'x' }, ACTOR), StoreError);
  assert.throws(() => store.addSource({ ventureId: 'ven-a', kind: 'meeting_transcript', confidentialityLevel: 'INTERNAL_ADMIN', fileName: 'dup', text: 'Revenue FY2023-24 was ₹4.5 crore.' }, ACTOR), /identical source/);
  const odd = store.addSource({ ventureId: 'ven-a', kind: 'pitch_deck', confidentialityLevel: 'PUBLIC', fileName: 'deck', text: 'deck text' }, ACTOR);
  assert.equal(odd.confidentialityLevel, 'INTERNAL_ADMIN');
});

test('approved answers are protected from automatic overwrite', () => {
  const { store, a } = setup();
  const first = store.stageValidatedOutput(output('ven-a', [claim(a.id, 4.5)]), { actor: ACTOR });
  assert.equal(first.staged[0].status, 'Draft');
  store.decideDraft('ven-a', first.staged[0].draftId, 'Approved', ACTOR);

  const same = store.stageValidatedOutput(output('ven-a', [claim(a.id, 4.5)]), { actor: ACTOR });
  assert.deepEqual([same.staged.length, same.unchanged.length], [0, 1], 'identical value is not re-staged');

  const changed = store.stageValidatedOutput(output('ven-a', [claim(a.id, 5)]), { actor: ACTOR });
  assert.equal(changed.staged[0].status, 'Proposed Change');
  const rows = store.listDrafts('ven-a');
  const approved = rows.find((r) => r.review_status === 'Approved')!;
  assert.equal(approved.display_value, '₹4.5 crore', 'approved value untouched');
  assert.equal(rows.find((r) => r.review_status === 'Proposed Change')!.supersedes_draft_id, approved.id);

  assert.throws(() => store.db.prepare("UPDATE drafts SET display_value = 'x' WHERE id = ?").run(approved.id as string), /immutable/);
  assert.throws(() => store.db.prepare('DELETE FROM drafts WHERE id = ?').run(approved.id as string), /cannot be deleted/);
  assert.throws(() => store.decideDraft('ven-a', approved.id as string, 'Rejected', ACTOR), /already Approved/);
});

test('venture isolation: evidence, drafts and decisions never cross ventures', () => {
  const { store, a, b } = setup();
  assert.throws(() => store.stageValidatedOutput(output('ven-a', [claim(b.id, 7)]), { actor: ACTOR }), /same venture/);
  assert.equal(store.listDrafts('ven-a').length, 0, 'failed stage rolled back');
  const staged = store.stageValidatedOutput(output('ven-a', [claim(a.id, 4.5)]), { actor: ACTOR });
  assert.equal(store.listDrafts('ven-b').length, 0);
  assert.throws(() => store.decideDraft('ven-b', staged.staged[0].draftId, 'Approved', ACTOR), /not found for this venture/);
  assert.ok(store.history('ven-b').every((h) => h.venture_id === 'ven-b'));
});

test('review-only output cannot be staged; internal facts stay INTERNAL_ADMIN; audit log is append-only', () => {
  const { store, a } = setup();
  assert.throws(() => store.stageValidatedOutput(output('ven-a', [], 'review_only'), { actor: ACTOR }), /review_only/);
  const out = output('ven-a', []);
  out.internalDrafts.push({
    proposedQuestionId: null, dataPointIndex: null, proposedPath: null, fieldLabel: 'Note', displayValue: 'x', period: null,
    periodNature: 'Not Applicable', classification: 'Founder Declared', confidentialityLevel: 'INTERNAL_ADMIN',
    evidence: { sourceId: a.id, sourceKind: 'meeting_transcript', quote: 'Revenue FY2023-24', location: 'Line 1' },
    evidenceCheck: { quoteLocated: true, figuresLocated: false, metricTermsLocated: false, semanticallyVerified: false },
    retainReason: 'no template question proposed', reviewStatus: 'Draft', requiresAdminReview: true,
  });
  store.stageValidatedOutput(out, { actor: ACTOR });
  assert.equal(store.listInternalFacts('ven-a')[0].confidentiality_level, 'INTERNAL_ADMIN');
  assert.throws(() => store.db.prepare("UPDATE internal_facts SET confidentiality_level = 'INVESTOR_PRE_CONSENT'").run(), /CHECK/);
  assert.throws(() => store.db.prepare("UPDATE audit_log SET actor = 'x'").run(), /append-only/);
});

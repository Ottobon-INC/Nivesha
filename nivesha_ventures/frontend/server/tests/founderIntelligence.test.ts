// Founder Intelligence regression tests: synthetic fixtures and fake model responses only (no live AI calls).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { buildRequest, FI_PROMPT_SHA256, loadApprovedPrompt, normaliseIndustry, runFounderIntelligence, selectTemplate } from '../agents/founderIntelligence.ts';
import { validateFounderIntelligence } from '../contracts/founderIntelligence.ts';
import type { FiContext } from '../contracts/founderIntelligence.ts';
import { isKnownFieldPath } from '../contracts/fieldSchema.ts';
import { mappingGapReport } from '../contracts/templateRegistry.ts';
import { AgentStore } from '../db.ts';
import { makeUnit } from '../ingest/types.ts';
import {
  blankOutput, CONST, CONST_TRANSCRIPT, fact, fakeGateway, imageSource, MFG40, MFG_TRANSCRIPT, questionsOf, setPoint, textSource,
} from './fixtures/fiFixtures.ts';

const V = 'ven-c';
const src = textSource('src-c', V, CONST_TRANSCRIPT);
const ctxConst = (over: Partial<FiContext> = {}): FiContext => ({
  ventureId: V, template: CONST(), questions: questionsOf('CONST'), recordIndustry: 'Construction & Building Development', sources: [src], ...over,
});
const validate = (out: unknown, over: Partial<FiContext> = {}) => {
  const r = validateFounderIntelligence(out, ctxConst(over));
  assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  return r.value;
};
const qNum = (re: RegExp) => questionsOf('CONST').find((q) => re.test(q.questionText))!.questionNumber!;

test('approved runtime prompt is pinned, kept outside reference/, and sent verbatim with exact template questions', () => {
  assert.equal(loadApprovedPrompt(), readFileSync(new URL('../prompts/founderIntelligence.v3.md', import.meta.url), 'utf8'));
  assert.match(FI_PROMPT_SHA256, /^[0-9a-f]{64}$/);
  const req = buildRequest({ ventureId: V, template: CONST(), arrangementGroups: [], sources: [imageSource('img', V)] });
  const payload = JSON.parse(req.messages[0].content.slice(req.messages[0].content.indexOf('{')));
  assert.equal(payload.template.questions.length, 40);
  assert.deepEqual(payload.template.questions.map((q: { question: string }) => q.question), questionsOf('CONST').map((q) => q.questionText));
  assert.equal(req.attachments?.[0].label, 'img page 1 image');
});

test('exactly the 11 top-level keys; benchmark/answer-key fields are refused', () => {
  const out = { ...blankOutput(V, 'CONST'), benchmarkAnswers: {} };
  const r = validateFounderIntelligence(out, ctxConst());
  assert.ok(!r.ok && /unexpected: benchmarkAnswers/.test(r.errors[0]));
  const { story: _s, ...missing } = blankOutput(V, 'CONST');
  assert.ok(!validateFounderIntelligence(missing, ctxConst()).ok);
});

test('direct vs contextual evidence; statuses derived server-side; answer-level references complete', () => {
  const out = blankOutput(V, 'CONST');
  out.facts.push(
    fact('F1', src.id, 2, 'We build residential apartments and villas on the city outskirts.'),
    fact('F2', src.id, 3, 'We are looking to raise ₹12 crore in total.', { metric: 'capital sought', kind: 'proposal', value: 12, scale: 'crore', currency: 'INR' }),
  );
  const q3 = qNum(/types of buildings/i);
  const a = setPoint(out, q3, 1, 'provided', ['F1']);
  a.factIds = []; // model forgot answer-level refs
  a.status = 'provided';
  const q21 = qNum(/investment amount you are currently looking to raise/i);
  const a21 = out.answers.find((x: { number: string }) => Number(x.number) === q21);
  a21.points[0] = { ...a21.points[0], status: 'missing', factIds: ['F2'], gap: 'none' }; // direct facts on a missing point
  const v = validate(out);
  const ans3 = v.answers.find((x) => x.number === q3)!;
  assert.ok(ans3.factIds.includes('F1') && ans3.contextualFactIds.length === 0);
  assert.equal(ans3.status, ans3.points.every((p) => p.status === 'provided') ? 'provided' : 'partial');
  assert.ok(v.corrections.some((c) => c.path === `answers[Q${q3}]` && /every point reference/.test(c.reason)));
  const ans21 = v.answers.find((x) => x.number === q21)!;
  assert.deepEqual(ans21.points[0].directFactIds, []);
  assert.deepEqual(ans21.contextualFactIds, ['F2'], 'context retained but never satisfies the measure');
  assert.equal(ans21.status, 'missing');
});

test('every reference must resolve; excerpts must be at the stated location; other-venture sources rejected', () => {
  const out = blankOutput(V, 'CONST');
  out.facts.push(
    fact('F1', src.id, 2, 'We build residential apartments and villas on the city outskirts.'),
    fact('F-wrong-line', src.id, 5, 'We build residential apartments'),
    fact('F-other', 'src-other-venture', 1, 'anything at all here'),
  );
  setPoint(out, qNum(/types of buildings/i), 1, 'provided', ['F1', 'F-ghost']);
  out.story.push({ sentence: 'Builds villas.', factIds: ['F-ghost'] });
  const v = validate(out, { sources: [src, textSource('src-other-venture', 'ven-z', 'anything at all here')] });
  assert.deepEqual(v.facts.map((f) => f.id), ['F1']);
  assert.ok(v.rejected.some((r) => /F-ghost does not resolve/.test(r.reason)));
  assert.ok(v.rejected.some((r) => /excerpt not found at Line 5/.test(r.reason)));
  assert.ok(v.rejected.some((r) => /not an authorised source of this venture/.test(r.reason)));
  assert.equal(v.story.length, 0);
});

test('qualitative values are preserved verbatim; unmapped facts equal all facts outside answers', () => {
  const out = blankOutput(V, 'CONST');
  out.facts.push(fact('F1', src.id, 2, 'We build residential apartments and villas on the city outskirts.'));
  out.unmappedFactIds = [];
  const v = validate(out);
  assert.equal(v.facts[0].raw, 'We build residential apartments and villas on the city outskirts.');
  assert.equal(v.facts[0].value, null);
  assert.deepEqual(v.unmappedFactIds, ['F1']);
  assert.ok(v.corrections.some((c) => c.path === 'unmappedFactIds'));
});

test('never infers identity, ownership, approvals, revenue or investment terms', () => {
  const out = blankOutput(V, 'CONST');
  out.facts.push(
    fact('F-own', src.id, 2, 'We build residential apartments and villas', { subject: 'Site land', metric: 'land ownership' }),
    fact('F-appr', src.id, 2, 'We build residential apartments and villas', { metric: 'building approval status' }),
    fact('F-rev-calc', src.id, 4, 'Our revenue in FY2023-24 was ₹8.5 crore.', { metric: 'revenue FY2024-25', kind: 'calculation', formula: 'growth', inputFactIds: [] }),
    fact('F-own-calc', src.id, 6, 'The site land is owned by a landowner', { metric: 'land ownership', kind: 'calculation', formula: 'x', inputFactIds: ['F-name'] }),
    fact('F-name', src.id, 1, 'I am Arjun Rao, founder and managing director', { subject: 'Arjun Rao', metric: 'role' }),
    fact('F-perm', src.id, 9, 'Building permission for the second tower is still pending.', { metric: 'building permission status' }),
  );
  out.profile.people.push({ name: 'Arjun Rao', role: 'Founder', factIds: ['F-name'] }, { name: 'Arjun Rao', role: 'Chief Financial Officer', factIds: ['F-name'] });
  const v = validate(out);
  const ids = v.facts.map((f) => f.id);
  assert.ok(!ids.includes('F-own') && !ids.includes('F-appr') && !ids.includes('F-rev-calc') && !ids.includes('F-own-calc'));
  assert.ok(ids.includes('F-name') && ids.includes('F-perm'));
  assert.ok(v.rejected.some((r) => /ownership is not expressly stated/.test(r.reason)));
  assert.ok(v.rejected.some((r) => /ownership cannot be calculated/.test(r.reason)));
  assert.equal(v.profile.people[0].role, 'Founder');
  assert.equal(v.profile.people[1].role, 'unknown (not expressly stated)');
});

test('conflicts: issue prefixes enforced; conflicting without a contradiction downgraded; forward wording flagged', () => {
  const out = blankOutput(V, 'CONST');
  out.facts.push(
    fact('F-rev', src.id, 4, 'Our revenue in FY2023-24 was ₹8.5 crore.', { metric: 'revenue', kind: 'claimed_actual', value: 8.5, scale: 'crore', currency: 'INR', period: 'FY2023-24' }),
    fact('F-fc', src.id, 5, 'We expect revenue to reach ₹20 crore next year.', { metric: 'revenue', kind: 'claimed_actual', value: 20, scale: 'crore' }),
  );
  out.conflicts.push({ factIds: ['F-rev', 'F-fc'], issue: 'numbers differ', resolutionNeeded: 'x' });
  const qRev = qNum(/annual revenue and profitability/i);
  setPoint(out, qRev, 1, 'conflicting', ['F-rev', 'F-fc']);
  const v = validate(out);
  assert.ok(v.rejected.some((r) => /issue must begin with/.test(r.reason)));
  assert.equal(v.answers.find((a) => a.number === qRev)!.points[0].status, 'partial');
  assert.ok(v.conflicts.some((c) => c.issueType === 'timing ambiguity' && c.factIds.includes('F-fc')));
});

test('visual-only evidence is accepted only as unverified transcription of an available page', () => {
  const img = imageSource('img', V);
  const out = blankOutput(V, 'CONST');
  out.facts.push(
    { ...fact('F-vis', img.id, 1, ''), evidence: [{ sourceId: img.id, location: 'visual summary, page 1, chart', excerpt: 'Transcription: 3 towers shown', sourceAuthor: null }] },
    { ...fact('F-vis-bad', img.id, 1, ''), evidence: [{ sourceId: img.id, location: 'visual summary, page 1, chart', excerpt: '3 towers shown', sourceAuthor: null }] },
    { ...fact('F-vis-nopage', src.id, 1, ''), evidence: [{ sourceId: src.id, location: 'visual summary, page 4, photo', excerpt: 'Visual summary: site photo', sourceAuthor: null }] },
  );
  out.facts.forEach((f: { raw: string }) => (f.raw = 'Three towers shown in a chart'));
  setPoint(out, qNum(/major building construction projects your company has completed/i), 1, 'provided', ['F-vis']);
  const v = validate(out, { sources: [src, img] });
  const f = v.facts.find((x) => x.id === 'F-vis')!;
  assert.ok(f.visualOnly && f.independentlyVerified === false);
  assert.deepEqual(v.facts.map((x) => x.id), ['F-vis']);
  assert.ok(v.answers.some((a) => a.points.some((p) => p.visualOnly)));
});

test('coverage incomplete for unreadable pages; mismatched venture ID blocks persistence', () => {
  const bad = { ...imageSource('img', V), units: [makeUnit('page', 1, 0, 1, false)] };
  const v = validate(blankOutput('ven-other', 'CONST'), { sources: [src, bad] });
  assert.equal(v.run.coverage, 'incomplete');
  assert.equal(v.run.persistable, false);
  assert.ok(v.adminFollowUp.some((x) => /^Do not save/.test(x)));
  assert.throws(() => new AgentStore(':memory:').saveFounderIntelligence(v, null, { actor: 'a' }), /cannot be saved/);
});

test('template selection: production uses only active templates; staged Manufacturing-40 only in offline pilot', () => {
  assert.equal(normaliseIndustry('Manufacturing'), 'Manufacturing');
  assert.equal(normaliseIndustry('Construction'), 'Construction & Building Development');
  assert.equal(normaliseIndustry('Pottery'), null);
  assert.equal(selectTemplate('Manufacturing', 'production'), null, 'MFG-40 is staged; legacy 9Q is never used');
  assert.equal(selectTemplate('Manufacturing', 'pilot')?.key, 'TPL-V2-MFG-40@1');
  assert.equal(selectTemplate('Construction & Building Development', 'production')?.key, 'TPL-V2-CONST@2');
  assert.equal(MFG40().status, 'staged');
});

test('no matching template: answers must be empty and every fact stays unmapped', () => {
  const out = blankOutput(V, null);
  out.facts.push(fact('F1', src.id, 2, 'We build residential apartments and villas on the city outskirts.'));
  out.answers = [{ number: '1', question: 'x', points: [], status: 'missing', draft: '', factIds: ['F1'] }];
  const v = validate(out, { template: null, questions: [] });
  assert.deepEqual(v.answers, []);
  assert.deepEqual(v.unmappedFactIds, ['F1']);
  assert.ok(v.adminFollowUp.some((x) => /Admin routing required/.test(x)));
});

test('all 40 questions, IDs and wording preserved; altered wording discards the answer', () => {
  const out = blankOutput(V, 'CONST');
  out.answers[0].question = 'Tell us about yourself.';
  const v = validate(out);
  assert.equal(v.answers.length, 40);
  assert.deepEqual(v.answers.map((a) => a.questionId), questionsOf('CONST').map((q) => q.questionId));
  assert.ok(v.rejected.some((r) => /wording does not match/.test(r.reason)));
  assert.equal(v.run.coverage, 'incomplete');
});

test('consent is derived server-side from the consent question; an invitation never grants consent', async () => {
  const out = blankOutput(V, 'CONST');
  out.facts.push(fact('F-c', src.id, 7, 'Yes, we are comfortable sharing documents and cooperating with independent experts.'));
  const qc = qNum(/comfortable sharing/i);
  questionsOf('CONST').find((q) => q.questionNumber === qc)!.expectedDataPoints.forEach((_, i) => setPoint(out, qc, i + 1, 'provided', ['F-c']));
  const v = validate(out);
  assert.equal(v.consent.state, 'declared_willing_unconfirmed');
  assert.ok(v.research.some((t) => t.category === 'consent' && t.status === 'pending'));
  assert.equal(validate(blankOutput(V, 'CONST')).consent.state, 'not_stated');

  // Manufacturing pilot: decline wording detected.
  const m = textSource('src-m', 'ven-m', MFG_TRANSCRIPT);
  const mo = blankOutput('ven-m', 'MFG40');
  mo.facts.push(fact('F-d', m.id, 4, 'We are not comfortable sharing financial documents at this stage.'));
  setPoint(mo, 40, 1, 'partial', ['F-d'], 'Scope unclear');
  const r = validateFounderIntelligence(mo, { ventureId: 'ven-m', template: MFG40(), questions: questionsOf('MFG40'), recordIndustry: 'Manufacturing', sources: [m] });
  assert.ok(r.ok && r.value.consent.state === 'declined_by_founder');

  // Only Admin can grant consent; agent-derived 'granted' is impossible at the database level.
  const store = new AgentStore(':memory:');
  assert.throws(() => store.recordConsent('ven-m', 'declared_willing_unconfirmed', 'n', 'a'), /state must be one of/);
  store.recordConsent('ven-m', 'granted', 'Signed consent letter received', 'admin-1');
  assert.throws(() => store.db.prepare("INSERT INTO consent_events VALUES ('x','ven-m',NULL,'granted','agent_derived','{}','a','t')").run(), /CHECK constraint/);
  assert.throws(() => store.db.prepare("UPDATE consent_events SET state = 'declined'").run(), /append-only/);
});

test('research: consolidated, pending, identity-safe; identity/ownership/permissions/consent always covered', () => {
  const out = blankOutput(V, 'CONST');
  out.facts.push(
    fact('F-name', src.id, 1, 'I am Arjun Rao, founder and managing director', { subject: 'Arjun Rao', metric: 'role' }),
    fact('F1', src.id, 8, 'Our ongoing projects are worth about ₹45 crore in total.'),
  );
  const base = { subjectType: 'venture', subject: 'Example Buildcon Pvt Ltd', sourceToCheck: 'Public lookup: company registry filings', reviewer: 'Admin', priority: 'medium' };
  out.research.push(
    { ...base, claimOrGap: 'Ongoing project value', factIds: ['F1'], evidenceNeeded: 'Filed accounts', questionNumbers: [12], status: 'complete' },
    { ...base, claimOrGap: 'Order book', factIds: ['F-name'], evidenceNeeded: 'Filed accounts', questionNumbers: [37], priority: 'high' },
    { subjectType: 'person', subject: 'Arjun Rao', claimOrGap: 'Career history', factIds: ['F-name'], matchKeys: ['Arjun Rao', '2 acre plot, Example Road'], missingKeys: [], sourceToCheck: 'Public lookup: director records', evidenceNeeded: 'Directorships', reviewer: 'Admin', questionNumbers: [1] },
  );
  out.profile.people.push({ name: 'Arjun Rao', role: 'founder and managing director', factIds: ['F-name'] });
  const v = validate(out);
  const venture = v.research.filter((t) => t.subject === 'Example Buildcon Pvt Ltd');
  assert.equal(venture.length, 1);
  assert.deepEqual(venture[0].factIds.sort(), ['F-name', 'F1'].sort());
  assert.deepEqual(venture[0].questionNumbers, [12, 37]);
  assert.equal(venture[0].priority, 'high');
  const person = v.research.find((t) => t.subjectType === 'person')!;
  assert.deepEqual(person.matchKeys, ['Arjun Rao']);
  assert.match(person.evidenceNeeded, /^Blocked pending identity/);
  assert.ok(v.research.every((t) => t.status === 'pending'));
  for (const cat of ['ownership', 'permissions', 'consent'] as const) assert.ok(v.research.some((t) => t.category === cat), cat);
  assert.ok(!JSON.stringify(v).includes('98765'), 'contact details never stored in narrative or tasks');
});

test('Construction unsupported fields stay internal drafts; mapping-gap report lists them', async () => {
  const gaps = mappingGapReport(CONST());
  assert.equal(gaps.totalUnsupported, CONST().unknownPaths.length);
  const q12 = questionsOf('CONST').find((q) => q.questionNumber === 12)!;
  assert.ok(q12.canonicalFieldPaths.length === 1 && !isKnownFieldPath(q12.canonicalFieldPaths[0]));
  const out = blankOutput(V, 'CONST');
  out.facts.push(fact('F1', src.id, 8, 'Our ongoing projects are worth about ₹45 crore in total.', { metric: 'ongoing project value', value: 45, scale: 'crore', currency: 'INR' }));
  setPoint(out, 12, 1, 'provided', ['F1']);
  const res = await runFounderIntelligence({ gateway: fakeGateway(out), ventureId: V, ventureRecord: { id: V, sector: 'Construction' }, mode: 'production', sources: [src], asOfDate: '2026-12-23' });
  assert.ok(res.ok && res.claims?.ok);
  if (!res.ok || !res.claims?.ok) return;
  assert.equal(res.claims.value.claims.length, 0);
  const d = res.claims.value.internalDrafts[0];
  assert.equal(d.confidentialityLevel, 'INTERNAL_ADMIN');
  assert.match(d.retainReason, /not a schema field/);
});

test('end-to-end production save: confidentiality server-derived, approved answers protected, history kept', async () => {
  const store = new AgentStore(':memory:');
  const rec = store.addSource({ ventureId: V, kind: 'meeting_transcript', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'c.txt', text: CONST_TRANSCRIPT }, 'admin-1');
  const sources = store.listFiSources(V);
  const q21 = qNum(/investment amount you are currently looking to raise/i);
  const make = (amount: number, line: number, text: string) => {
    const out = blankOutput(V, 'CONST');
    out.facts.push(fact('F2', rec.id, line, text, { metric: 'capital sought', kind: 'proposal', value: amount, scale: 'crore', currency: 'INR' }));
    setPoint(out, q21, 1, 'provided', ['F2']);
    return out;
  };
  const run = async (out: unknown) => {
    const r = await runFounderIntelligence({ gateway: fakeGateway(out), ventureId: V, ventureRecord: { id: V, sector: 'Construction' }, mode: 'production', sources, asOfDate: '2026-12-23' });
    assert.ok(r.ok && r.claims?.ok, JSON.stringify(r.ok ? r.claims?.rejected : r.errors));
    if (!r.ok || !r.claims?.ok) throw new Error('unreachable');
    return store.saveFounderIntelligence(r.fi, r.claims.value, { actor: 'admin-1' });
  };
  const first = await run(make(12, 3, 'We are looking to raise ₹12 crore in total.'));
  assert.equal(first.staged.length, 1);
  const draft = store.listDrafts(V)[0];
  assert.notEqual(draft.confidentiality_level, undefined);
  store.decideDraft(V, first.staged[0].draftId, 'Approved', 'admin-1');

  const store2Text = `${CONST_TRANSCRIPT}\nRevised: we are looking to raise ₹15 crore in total.`;
  const rec2 = store.addSource({ ventureId: V, kind: 'meeting_transcript', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'c2.txt', text: store2Text }, 'admin-1');
  const out2 = make(15, 11, 'we are looking to raise ₹15 crore in total.');
  out2.facts[0].evidence[0].sourceId = rec2.id;
  sources.push(...store.listFiSources(V, [rec2.id]));
  const second = await run(out2);
  assert.equal(second.staged[0].status, 'Proposed Change');
  const approved = store.listDrafts(V).find((d) => d.id === first.staged[0].draftId)!;
  assert.equal(approved.review_status, 'Approved');
  assert.match(String(approved.display_value), /12 crore/);

  // Corrections never touch the approved draft.
  store.addCorrection(V, { targetType: 'draft', targetId: first.staged[0].draftId, correctedValue: '₹13 crore', reason: 'Founder clarified' }, 'admin-1');
  assert.equal(store.listDrafts(V).find((d) => d.id === first.staged[0].draftId)!.review_status, 'Approved');
  assert.throws(() => store.addCorrection('ven-other', { targetType: 'draft', targetId: first.staged[0].draftId, correctedValue: 'x', reason: 'y' }, 'a'), /not found for this venture/);

  const fi = store.getFounderIntelligence(V) as { latest: { output: { run: { access: string } } }; research: unknown[]; consentHistory: unknown[]; corrections: unknown[] };
  assert.equal(fi.latest.output.run.access, 'admin_only');
  assert.ok(fi.research.length >= 4 && fi.consentHistory.length === 2 && fi.corrections.length === 1);
  assert.throws(() => store.db.prepare("UPDATE research_tasks SET status = 'done'").run(), /CHECK constraint/);
  assert.throws(() => store.db.prepare("UPDATE fi_outputs SET coverage = 'complete'").run(), /immutable/);
  assert.equal((store.getFounderIntelligence('ven-other') as { latest: unknown }).latest, null);
});

test('benchmark guard: no benchmark venture data in server code, prompt or templates', () => {
  const needle = new RegExp(['na', 'ndi'].join(''), 'i');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (n === 'data' || n === 'node_modules') continue;
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|md|json)$/.test(n)) files.push(p);
    }
  };
  walk(root);
  files.push(fileURLToPath(new URL('../../src/portal/data/manufacturingTemplate.ts', import.meta.url)));
  assert.ok(files.length > 10);
  for (const f of files) assert.ok(!needle.test(readFileSync(f, 'utf8')), `benchmark text found in ${f}`);
});

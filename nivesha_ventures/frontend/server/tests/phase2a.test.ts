// Phase 2A: Founder Intelligence integration (document list, readiness, extraction request, draft review model).
// Synthetic ventures and documents, in-memory database, fake shared backend, fake model (no live AI).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { loadConfig } from '../config.ts';
import { SOURCE_KINDS as SERVER_KINDS, CONFIDENTIALITY_LEVELS as SERVER_LEVELS } from '../contracts/agentContracts.ts';
import { AgentStore } from '../db.ts';
import { createHandler } from '../http.ts';
import type { FetchLike } from '../providers/types.ts';
import {
  CONFIDENTIALITY_LEVELS, SOURCE_KINDS, buildExtractionRequest, extractionBlocker, sourceProcessingStatus,
} from '../../src/portal/data/agentSources.ts';
import type { DraftRow, FiState, InternalFactRow, Readiness, SourceSummary } from '../../src/portal/data/agentSources.ts';
import { OTHER_FIELDS_TITLE, buildExtractionReview } from '../../src/portal/data/extractionReview.ts';
import type { VentureDetail } from '../../src/portal/types/nivesha.ts';
import { CONST_TRANSCRIPT, blankOutput, fact, fakeGateway, grantProcessing, questionsOf, samplePptx, setPoint } from './fixtures/fiFixtures.ts';

const VENTURES: Record<string, Record<string, unknown>> = {
  'ven-2a': { id: 'ven-2a', sector: 'Construction', capital_target: 100_000_000 },
  'ven-2b': { id: 'ven-2b', sector: 'Construction' },
  'ven-2m': { id: 'ven-2m', sector: 'Manufacturing' },
  'ven-2x': { id: 'ven-2x', sector: 'Pottery' },
};
const USERS: Record<string, { id: string; role: string }> = { 'tok-admin': { id: 'admin-1', role: 'REVIEWER' }, 'tok-founder': { id: 'f-1', role: 'FOUNDER' } };
const outbound: string[] = [];
const fakeBackend: FetchLike = async (url, init) => {
  outbound.push(url);
  const user = USERS[String((init.headers as Record<string, string>).authorization ?? '').replace('Bearer ', '')];
  if (!user) return new Response('{}', { status: 401 });
  if (url.endsWith('/api/auth/me')) return Response.json(user);
  const m = url.match(/\/api\/ventures\/([^/]+)$/);
  if (m) return VENTURES[m[1]] ? Response.json(VENTURES[m[1]]) : new Response('{}', { status: 404 });
  return new Response('{}', { status: 500 });
};
let model: unknown = {};
let modelCalls = 0;
const gateway = { generateJson: (req: Parameters<ReturnType<typeof fakeGateway>['generateJson']>[0]) => { modelCalls++; return fakeGateway(model).generateJson(req); } };
const store = new AgentStore(':memory:');
const cfg = loadConfig({ BACKEND_URL: 'http://backend.test', ALLOWED_ORIGIN: 'http://localhost:5174', AI_LIVE_CALLS_ENABLED: 'false' });
const servers = [createServer(createHandler({ cfg, store, fetchImpl: fakeBackend, gateway })), createServer(createHandler({ cfg, store, fetchImpl: fakeBackend }))];
let base = '';
let baseLiveOff = '';
before(async () => {
  for (const s of servers) await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(servers[0].address() as AddressInfo).port}/agent-api/ventures`;
  baseLiveOff = `http://127.0.0.1:${(servers[1].address() as AddressInfo).port}/agent-api/ventures`;
});
after(() => {
  servers.forEach((s) => s.close());
  store.close();
});
const call = (path: string, body?: unknown, token = 'tok-admin', root = base) =>
  fetch(`${root}${path}`, { method: body ? 'POST' : 'GET', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
const upload = (v: string, fileName: string, bytes: Buffer, params: Record<string, string>) =>
  fetch(`${base}/${v}/documents/upload?${new URLSearchParams({ fileName, ...params })}`, { method: 'POST', headers: { authorization: 'Bearer tok-admin', 'content-type': 'application/octet-stream' }, body: bytes as unknown as BodyInit });
const json = async <T>(r: Response | Promise<Response>) => (await (await r).json()) as T;
const q21 = questionsOf('CONST').find((q) => /investment amount you are currently looking to raise/i.test(q.questionText))!.questionNumber!;
const TRANSCRIPT_META = { kind: 'meeting_transcript', confidentialityLevel: 'INVESTOR_POST_CONSENT', transcriptOrigin: 'MANUAL_NOTES' };
const ids: Record<string, string> = {};

test('frontend constants mirror the agent server contracts', () => {
  assert.deepEqual([...SOURCE_KINDS], [...SERVER_KINDS]);
  assert.deepEqual([...CONFIDENTIALITY_LEVELS], [...SERVER_LEVELS]);
});

test('readiness: template selection per venture, Manufacturing-40 stays staged, live AI disabled, Admin only', async () => {
  const c = await json<Readiness>(call('/ven-2a/founder-intelligence/readiness'));
  assert.deepEqual([c.industry, c.productionTemplate?.key, c.productionTemplate?.status, c.stagedTemplate], ['Construction & Building Development', 'TPL-V2-CONST@2', 'active', null]);
  assert.deepEqual([c.ai.liveCallsEnabled, c.ai.keyConfigured, c.ventureDocumentProcessing.state], [false, false, 'NOT_REQUESTED']);
  assert.ok(c.limits.maxUploadBytes >= 1024 * 1024);
  const m = await json<Readiness>(call('/ven-2m/founder-intelligence/readiness'));
  assert.equal(m.productionTemplate, null, 'no compatible active Manufacturing template');
  assert.deepEqual([m.stagedTemplate?.key, m.stagedTemplate?.status], ['TPL-V2-MFG-40@1', 'staged']);
  const x = await json<Readiness>(call('/ven-2x/founder-intelligence/readiness'));
  assert.deepEqual([x.industry, x.productionTemplate], [null, null]);
  assert.equal((await call('/ven-2a/founder-intelligence/readiness', undefined, 'tok-founder')).status, 403);
  assert.equal((await call('/ven-2a/founder-intelligence/readiness', undefined, '')).status, 401);
  assert.equal(extractionBlocker(c, 1), 'Live AI extraction is disabled on the agent server. It will be enabled only after approval.');
});

test('ingestion requires permission; withdrawn permission blocks; source list shows page status without content', async () => {
  const deck = samplePptx();
  const denied = await upload('ven-2a', 'deck.pptx', deck, { kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT' });
  assert.equal(denied.status, 403);
  assert.match((await json<{ error: string }>(denied)).error, /Document processing permission/);
  grantProcessing(store, 'ven-2a');
  const up = await upload('ven-2a', 'deck.pptx', deck, { kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT' });
  assert.equal(up.status, 201);
  const t = await upload('ven-2a', 'notes.txt', Buffer.from(CONST_TRANSCRIPT), TRANSCRIPT_META);
  assert.equal(t.status, 201);
  ids.transcript = (await json<{ id: string }>(t)).id;
  assert.equal((await upload('ven-2a', 'meeting.vtt', Buffer.from('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello'), TRANSCRIPT_META)).status, 400, 'captions cannot be manual notes');

  const list = await json<SourceSummary[]>(call('/ven-2a/sources'));
  assert.equal(list.length, 2);
  const d = list.find((s) => s.fileName === 'deck.pptx')!;
  assert.deepEqual([d.format, d.unitLabel, d.unitCount, d.visualAttachments, d.origin], ['pptx', 'slide', 2, 1, 'DOCUMENT']);
  assert.ok(Object.values(d.statusCounts).reduce((a, b) => a + b, 0) === 2);
  const n = list.find((s) => s.fileName === 'notes.txt')!;
  assert.deepEqual([n.format, n.unitCount, n.origin], ['transcript', 0, 'MANUAL_NOTES']);
  assert.ok(!JSON.stringify(list).includes('Arjun'), 'no document text in the list');
  assert.ok(list.every((s) => !('text' in s)));
  assert.equal(sourceProcessingStatus(n, { latest: null, conflicts: [], research: [] }), 'Stored — not yet extracted');
  assert.equal((await json<unknown[]>(call('/ven-2b/sources'))).length, 0, 'venture isolation');
  assert.equal((await call('/ven-2a/sources', undefined, 'tok-founder')).status, 403);
});

test('extraction request construction: explicit selection, valid page ranges only', () => {
  const s = (id: string, unitCount: number): SourceSummary => ({ id, kind: 'pitch_deck', confidentialityLevel: 'INTERNAL_ADMIN', fileName: `${id}.pdf`, sha256: '', createdAt: '', format: 'pdf', unitLabel: unitCount ? 'page' : null, unitCount, statusCounts: {}, unreadableUnits: [], visualReviewUnits: [], warnings: [], visualAttachments: 0, origin: 'DOCUMENT' });
  const src = [s('a', 10), s('b', 0)];
  assert.deepEqual(buildExtractionRequest(src, [], {}), { ok: false, error: 'Select at least one source document.' });
  assert.equal(buildExtractionRequest(src, ['zzz'], {}).ok, false);
  assert.deepEqual(buildExtractionRequest(src, ['a', 'b'], {}), { ok: true, body: { mode: 'production', sourceIds: ['a', 'b'] } });
  assert.deepEqual(buildExtractionRequest(src, ['a'], { a: ' 1-3, 9 ' }), { ok: true, body: { mode: 'production', sourceIds: ['a'], pages: { a: '1-3,9' } } });
  assert.match((buildExtractionRequest(src, ['a'], { a: '2-11' }) as { error: string }).error, /outside 1–10/);
  assert.match((buildExtractionRequest(src, ['a'], { a: 'all' }) as { error: string }).error, /must look like/);
  assert.match((buildExtractionRequest(src, ['b'], { b: '1' }) as { error: string }).error, /no pages or slides/);
  assert.deepEqual(buildExtractionRequest(src, ['a'], { b: '1' }), { ok: true, body: { mode: 'production', sourceIds: ['a'] } }, 'pages of unselected sources ignored');
});

test('live AI disabled: the default gateway refuses and nothing is persisted', async () => {
  const before = { calls: modelCalls, drafts: (await json<{ drafts: unknown[] }>(call('/ven-2a/drafts'))).drafts.length };
  const r = await call('/ven-2a/founder-intelligence/run', { mode: 'production', sourceIds: [ids.transcript] }, 'tok-admin', baseLiveOff);
  assert.equal(r.status, 503);
  // No credentials are configured either, so the gateway refuses with CONFIG before the live-call switch; both are 503 refusals.
  assert.ok(['LIVE_CALLS_DISABLED', 'CONFIG'].includes((await json<{ code: string }>(r)).code));
  assert.equal(modelCalls, before.calls);
  assert.equal((await json<{ drafts: unknown[] }>(call('/ven-2a/drafts'))).drafts.length, before.drafts);
  assert.equal((await json<FiState>(call('/ven-2a/founder-intelligence'))).latest, null);
});

test('synthetic extraction: drafts populated with traceable evidence; unmapped facts kept as Additional Information; missing and conflicts reported', async () => {
  const out = blankOutput('ven-2a', 'CONST');
  out.facts.push(fact('F1', ids.transcript, 3, 'We are looking to raise ₹12 crore in total.', { metric: 'capital sought', kind: 'proposal', value: 12, scale: 'crore', currency: 'INR' }));
  out.facts.push(fact('F2', ids.transcript, 9, 'Building permission for the second tower is still pending.', { metric: 'building permission status' }));
  setPoint(out, q21, 1, 'provided', ['F1']);
  out.unmappedFactIds = ['F2'];
  out.conflicts = [{ factIds: ['F1', 'F2'], issueType: 'verification gap', issue: 'verification gap: capital plan depends on a pending permission', resolutionNeeded: 'Confirm permission timeline' }];
  model = out;
  const res = await call('/ven-2a/founder-intelligence/run', { mode: 'production', sourceIds: [ids.transcript] });
  assert.equal(res.status, 201, await res.clone().text());
  const runBody = await json<{ persisted: boolean; claimRejections: unknown[]; saved: { staged: Array<{ draftId: string; status: string }>; internalFacts: string[]; researchTasks: number } }>(res);
  const saved = runBody.saved;
  assert.equal(saved.staged.length, 1);
  assert.equal(saved.staged[0].status, 'Draft');
  assert.ok(saved.internalFacts.length >= 1, JSON.stringify(runBody.claimRejections));
  ids.draft1 = saved.staged[0].draftId;

  const { drafts, internalFacts } = await json<{ drafts: DraftRow[]; internalFacts: InternalFactRow[] }>(call('/ven-2a/drafts'));
  const d = drafts.find((x) => x.id === ids.draft1)!;
  assert.deepEqual([d.canonical_path, d.source_id, d.location, d.quote, d.period_nature, d.review_status], ['capital_target', ids.transcript, 'Line 3', 'We are looking to raise ₹12 crore in total.', 'Proposed Terms', 'Draft']);
  assert.deepEqual([d.questionNumber, d.fieldLabel], [q21, 'Total capital requirement (INR)']);

  const fi = await json<FiState>(call('/ven-2a/founder-intelligence'));
  const sources = await json<SourceSummary[]>(call('/ven-2a/sources'));
  const review = buildExtractionReview({ venture: VENTURES['ven-2a'] as unknown as VentureDetail, drafts, internalFacts, fi, sources });
  const sec = review.sections.find((s) => s.title === 'Funding Requirements & Development Plans')!;
  assert.ok(sec, 'draft placed in the structured profile section');
  const row = sec.projected.find((r) => r.draftId === ids.draft1)!;
  assert.deepEqual([row.fieldName, row.sourceName, row.location, row.reviewStatus, row.approvedValue], ['Total Capital Requirement (INR)', 'notes.txt', 'Line 3', 'Draft', null]);
  assert.ok(row.recordValue && /10/.test(row.recordValue), `record value shown for comparison (${row.recordValue})`);
  assert.equal(sec.historical.length, 0, 'proposed terms are kept apart from historical figures');
  const extra = review.additional.find((a) => a.excerpt === 'Building permission for the second tower is still pending.');
  assert.ok(extra && extra.sourceName === 'notes.txt' && extra.location === 'Line 9', 'unmapped fact retained with its source');
  assert.ok(review.missing.length > 0 && review.missing.every((m) => m.status === 'missing' || m.status === 'partial'));
  assert.ok(!review.missing.some((m) => m.questionNumber === q21), 'answered point not listed as missing');
  assert.ok(review.conflicts.some((c) => c.origin === 'agent_conflict' && /pending permission/.test(c.detail)));
  assert.equal(sourceProcessingStatus(sources.find((s) => s.id === ids.transcript)!, fi), 'Extracted');

  // research is recorded as inactive tasks only; nothing ran
  assert.ok(fi.research.length > 0 && fi.research.every((t) => t.status === 'pending'));
  assert.ok(outbound.every((u) => u.startsWith('http://backend.test/api/')), 'no external research or other outbound calls');
  assert.equal((await json<{ drafts: unknown[] }>(call('/ven-2b/drafts'))).drafts.length, 0, 'venture isolation');
});

test('approved values are protected: a later different value becomes a Proposed Change with the approved value shown', async () => {
  assert.equal((await call(`/ven-2a/drafts/${ids.draft1}/approve`, {})).status, 200);
  const rev = await upload('ven-2a', 'revised.txt', Buffer.from('Revised: we are looking to raise ₹15 crore in total.'), TRANSCRIPT_META);
  const revId = (await json<{ id: string }>(rev)).id;
  const out = blankOutput('ven-2a', 'CONST');
  out.facts.push(fact('F9', revId, 1, 'we are looking to raise ₹15 crore in total.', { metric: 'capital sought', kind: 'proposal', value: 15, scale: 'crore', currency: 'INR' }));
  setPoint(out, q21, 1, 'provided', ['F9']);
  model = out;
  assert.equal((await call('/ven-2a/founder-intelligence/run', { mode: 'production', sourceIds: [revId] })).status, 201);
  const { drafts, internalFacts } = await json<{ drafts: DraftRow[]; internalFacts: InternalFactRow[] }>(call('/ven-2a/drafts'));
  const approved = drafts.find((x) => x.id === ids.draft1)!;
  assert.deepEqual([approved.review_status, approved.quote], ['Approved', 'We are looking to raise ₹12 crore in total.']);
  const proposed = drafts.find((x) => x.review_status === 'Proposed Change')!;
  assert.equal(proposed.supersedes_draft_id, ids.draft1);
  const review = buildExtractionReview({
    venture: VENTURES['ven-2a'] as unknown as VentureDetail, drafts, internalFacts,
    fi: await json<FiState>(call('/ven-2a/founder-intelligence')), sources: await json<SourceSummary[]>(call('/ven-2a/sources')),
  });
  const row = review.sections.flatMap((s) => s.projected).find((r) => r.draftId === proposed.id)!;
  assert.deepEqual([row.approvedValue, row.sourceName, Boolean(row.conflict)], [approved.display_value, 'revised.txt', true]);
  assert.equal(review.sections.flatMap((s) => s.projected)[0].reviewStatus, 'Proposed Change', 'items needing review first');
  assert.ok(review.conflicts.some((c) => c.origin === 'approved_value'));
  assert.equal((await call(`/ven-2a/drafts/${ids.draft1}/reject`, {})).status, 409, 'approved drafts cannot be changed');
});

test('withdrawn permission blocks further ingestion and extraction', async () => {
  const grant = (await json<Array<{ id: string; status: string; permissionType: string }>>(call('/ven-2a/permissions/history?type=DOCUMENT_PROCESSING'))).find((e) => e.status === 'GRANTED')!;
  assert.equal((await call(`/ven-2a/permissions/events/${grant.id}/withdraw`, { notes: 'Synthetic withdrawal' })).status, 201);
  assert.equal((await upload('ven-2a', 'more.txt', Buffer.from('More synthetic notes.'), TRANSCRIPT_META)).status, 403);
  const calls = modelCalls;
  assert.equal((await call('/ven-2a/founder-intelligence/run', { mode: 'production', sourceIds: [ids.transcript] })).status, 403);
  assert.equal(modelCalls, calls, 'model never called without permission');
});

test('review model: historical vs projected separation, unmatched fields, visual-only unmapped facts, no inferred values', () => {
  const venture = { id: 'v', sector: 'Construction' } as unknown as VentureDetail;
  const base: DraftRow = {
    id: 'd1', run_id: 'r', template_key: 'TPL-V2-CONST@2', question_id: 'Q99-NONE', data_point_index: 1, canonical_path: 'operating_track_record.unknown_metric',
    metric: null, period: 'FY2023-24', period_nature: 'Historical', display_value: '₹8.5 crore', classification: 'Founder Declared', coverage: 'full',
    review_status: 'Draft', conflict_reason: null, supersedes_draft_id: null, created_at: '', decided_by: null, decided_at: null, source_id: 's1',
    quote: 'Our revenue in FY2023-24 was ₹8.5 crore.', location: 'Line 4', questionNumber: null, questionText: null, fieldLabel: 'Revenue',
  };
  const drafts = [base, { ...base, id: 'd2', period: 'FY2025-26', period_nature: 'Projected', classification: 'Projection', display_value: '₹20 crore' }];
  const fi: FiState = {
    latest: { runId: 'r', templateKey: null, coverage: 'incomplete', createdAt: '', output: {
      run: { ventureId: 'v', templateKey: null, coverage: 'incomplete', persistable: true, blockers: [] }, sources: [], answers: [], adminFollowUp: ['Ask for audited accounts'],
      facts: [{ id: 'V1', subject: 'x', metric: 'site photo shows two towers', raw: 'two towers', period: null, kind: 'declaration', visualOnly: true, evidence: [{ sourceId: 's1', location: 'Page 2', excerpt: 'two towers', support: 'visual_only' }] }],
      unmappedFactIds: ['V1'],
    } },
    conflicts: [], research: [],
  };
  const r = buildExtractionReview({ venture, drafts, internalFacts: [], fi, sources: [{ id: 's1', fileName: 'deck.pdf' } as SourceSummary] });
  const other = r.sections.find((s) => s.title === OTHER_FIELDS_TITLE)!;
  assert.deepEqual([other.historical.map((x) => x.draftId), other.projected.map((x) => x.draftId)], [['d1'], ['d2']]);
  assert.equal(other.historical[0].fieldName, 'Revenue');
  assert.equal(other.historical[0].recordValue, null, 'nothing in the record: shown as not provided, never inferred');
  assert.deepEqual(r.additional.map((a) => [a.origin, a.sourceName, a.location]), [['visual_only_fact', 'deck.pdf', 'Page 2']]);
  assert.deepEqual(r.followUps, ['Ask for audited accounts']);
  assert.deepEqual(r.counts, { drafts: 2, pending: 2, approved: 0, rejected: 0 });
  const empty = buildExtractionReview({ venture, drafts: [], internalFacts: [], fi: { latest: null, conflicts: [], research: [] }, sources: [] });
  assert.deepEqual([empty.sections.length, empty.missing.length, empty.additional.length, empty.conflicts.length], [0, 0, 0, 0]);
});

test('no unsupported persistence: schema unchanged and no browser storage in the new UI', () => {
  const tables = (store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>).map((t) => t.name);
  assert.deepEqual(tables, ['agent_runs', 'audit_log', 'conflicts', 'consent_events', 'corrections', 'drafts', 'evidence', 'fi_outputs', 'founder_permission_events', 'internal_facts', 'research_tasks', 'source_assets', 'source_permission_basis', 'sources']);
  for (const f of ['src/portal/pages/admin/FounderIntelligencePanel.tsx', 'src/portal/data/agentSources.ts', 'src/portal/data/extractionReview.ts', 'src/portal/services/agentApi.ts']) {
    assert.ok(!/\b(?:localStorage|sessionStorage|indexedDB)\s*[.[]/.test(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')), f);
  }
});

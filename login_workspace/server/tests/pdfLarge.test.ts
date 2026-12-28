// PDF extraction (pdfjs-dist), visual-only / mixed pages, render limits, malformed files, evidence traceability,
// page selection, projection safety, large binary uploads and pilot protection. Synthetic documents only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { assertWithinBudget, MAX_ATTACHMENT_B64_CHARS, MAX_SOURCE_CHARS, parsePageSpec, runFounderIntelligence, toAgentClaims } from '../agents/founderIntelligence.ts';
import { resolveLocation } from '../contracts/agentContracts.ts';
import { validateFounderIntelligence } from '../contracts/founderIntelligence.ts';
import { loadConfig } from '../config.ts';
import { AgentStore } from '../db.ts';
import { createHandler } from '../http.ts';
import { extractPdf, loadPdfJs, PDF_LIMITS } from '../ingest/pdf.ts';
import { ingestDocument, IngestError } from '../ingest/index.ts';
import { base64Len } from '../ingest/types.ts';
import type { FetchLike, LlmJsonRequest } from '../providers/types.ts';
import { buildPdf } from './fixtures/pdfFixtures.ts';
import { blankOutput, CONST, CONST_TRANSCRIPT, fact, fakeGateway, grantProcessing, imageSource, questionsOf, setPoint, textSource } from './fixtures/fiFixtures.ts';

const V = 'ven-c';
const REVENUE = 'Our revenue in FY2023-24 was Rs 8.5 crore.';
const PERMIT = 'Building permission for tower two is still pending.';
const qNum = (re: RegExp) => questionsOf('CONST').find((q) => re.test(q.questionText))!.questionNumber!;
const pdfFact = (id: string, sourceId: string, page: number, excerpt: string, extra: Record<string, unknown> = {}) => {
  const f = fact(id, sourceId, 1, excerpt, extra);
  f.evidence[0].location = `Page ${page}`;
  return f;
};
const visFact = (id: string, sourceId: string, page: number) => ({
  ...fact(id, sourceId, 1, 'x'),
  raw: 'Site photo shows a tower under construction',
  evidence: [{ sourceId, location: `visual summary, page ${page}, photo`, excerpt: 'Transcription: tower under construction', sourceAuthor: null }],
});

async function ingestToStore(store: AgentStore, pages: Parameters<typeof buildPdf>[0], limits = PDF_LIMITS) {
  const doc = await extractPdf(buildPdf(pages), loadPdfJs, limits);
  const rec = store.addIngestedSource({ ventureId: V, kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'deck.pdf' }, doc, 'admin-1');
  return { doc, sources: store.listFiSources(V, [rec.id]), id: rec.id };
}
const validate = (out: unknown, sources: Parameters<typeof validateFounderIntelligence>[1]['sources']) => {
  const r = validateFounderIntelligence(out, { ventureId: V, template: CONST(), questions: questionsOf('CONST'), recordIndustry: 'Construction & Building Development', sources });
  assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  return r.value;
};

test('pdfjs-dist installed: page text extracted with page numbers; text-only PDFs send no attachment', async () => {
  assert.ok(await loadPdfJs(), 'pdfjs-dist must be installed');
  const doc = await ingestDocument('deck.pdf', buildPdf([{ text: ['Example Buildcon company profile', REVENUE] }, { text: [PERMIT] }]));
  assert.deepEqual(doc.units.map((u) => [u.n, u.status]), [[1, 'text_extracted'], [2, 'text_extracted']]);
  assert.equal(doc.attachments.length, 0, 'nothing visual to analyse, so nothing is sent');
  const p2 = resolveLocation(doc.text, 'Page 2');
  assert.ok('text' in p2 && p2.text.includes(PERMIT) && !p2.text.includes(REVENUE));
});

test('image-only and mixed-content pages: rendered individually, explicit status, every page accounted for', async () => {
  const doc = await ingestDocument('deck.pdf', buildPdf([{ text: [REVENUE] }, { image: true }, { image: true, text: [PERMIT] }]));
  assert.deepEqual(doc.units.map((u) => u.status), ['text_extracted', 'visual_only', 'text_and_visual']);
  assert.deepEqual(doc.attachments.map((a) => [a.label, a.mimeType]), [['page 2 image', 'image/jpeg'], ['page 3 image', 'image/jpeg']]);
  assert.ok(doc.units.every((u) => u.status && typeof u.visualAvailable === 'boolean'));
  const p3 = resolveLocation(doc.text, 'Page 3');
  assert.ok('text' in p3 && p3.text.includes(PERMIT), 'mixed page keeps its text layer');
});

test('render limits: pages over the cap are flagged for manual check, never dropped', async () => {
  const doc = await extractPdf(buildPdf([{ image: true }, { image: true }, { image: true, text: [PERMIT] }]), loadPdfJs, { ...PDF_LIMITS, maxRenderPages: 1 });
  assert.equal(doc.units.length, 3);
  assert.deepEqual(doc.units.map((u) => u.status), ['visual_only', 'unreadable', 'text_and_visual']);
  assert.equal(doc.units[2].visualAvailable, false);
  assert.match(doc.units[2].reason ?? '', /manual check/);
  assert.match(doc.warnings.join(' | '), /pages not rendered \(render limits\): 2, 3/);
  assert.match(doc.warnings.join(' | '), /unreadable pages \(no text, no visual copy\): 2/);
});

test('malformed, encrypted and over-length PDFs are refused explicitly', async () => {
  await assert.rejects(ingestDocument('x.pdf', Buffer.from('%PDF-1.7\nnot really a pdf', 'latin1')), (e: unknown) => e instanceof IngestError && e.status === 422);
  await assert.rejects(ingestDocument('x.pdf', Buffer.from('%PDF-1.4\n<< /Encrypt 9 0 R >>', 'latin1')), /encrypted PDF/);
  await assert.rejects(extractPdf(buildPdf([{ text: [REVENUE] }, { text: [REVENUE] }, { text: [REVENUE] }]), loadPdfJs, { ...PDF_LIMITS, maxPages: 2 }), (e: unknown) => e instanceof IngestError && e.status === 413);
  await assert.rejects(ingestDocument('x.pdf', Buffer.from('PK\u0003\u0004 fake', 'latin1')), /unsupported archive/);
});

test('evidence traceability: text verified against the cited page; visual only on rendered pages; direct vs contextual kept', async () => {
  const store = new AgentStore(':memory:');
  const { sources, id } = await ingestToStore(store, [{ text: [REVENUE] }, { image: true }, { image: true }], { ...PDF_LIMITS, maxRenderPages: 1 });
  const out = blankOutput(V, 'CONST');
  out.facts.push(
    pdfFact('F-rev', id, 1, REVENUE, { metric: 'revenue', kind: 'claimed_actual', value: 8.5, scale: 'crore', currency: 'INR', period: 'FY2023-24' }),
    pdfFact('F-wrong-page', id, 2, REVENUE, { metric: 'revenue', kind: 'claimed_actual' }),
    visFact('F-vis2', id, 2),
    visFact('F-vis3', id, 3),
  );
  const qRev = qNum(/annual revenue and profitability/i);
  const a = setPoint(out, qRev, 1, 'provided', ['F-rev']);
  a.factIds.push('F-vis2'); // answer-level only: contextual
  const v = validate(out, sources);
  assert.deepEqual(v.facts.map((f) => f.id), ['F-rev', 'F-vis2']);
  assert.ok(v.rejected.some((r) => /F-wrong-page|excerpt/.test(r.path + r.reason)));
  assert.ok(v.rejected.some((r) => /page 3 was not available for visual analysis/.test(r.reason)));
  const vis = v.facts.find((f) => f.id === 'F-vis2')!;
  assert.ok(vis.visualOnly && vis.independentlyVerified === false);
  const ans = v.answers.find((x) => x.number === qRev)!;
  assert.deepEqual(ans.points[0].directFactIds, ['F-rev']);
  assert.deepEqual(ans.contextualFactIds, ['F-vis2']);
  assert.equal(v.run.coverage, 'incomplete', 'unreadable page 3 prevents a complete run');
  assert.ok(v.sources[0].unreadable.includes('page 3'));
  store.close();
});

test('page selection: unselected pages reported and uncitable; over-budget input refused, never truncated', async () => {
  const store = new AgentStore(':memory:');
  const { sources, id } = await ingestToStore(store, [{ text: [REVENUE] }, { text: [PERMIT] }]);
  const out = blankOutput(V, 'CONST');
  out.facts.push(pdfFact('F-rev', id, 1, REVENUE, { metric: 'revenue', kind: 'claimed_actual' }), pdfFact('F-perm', id, 2, PERMIT, { metric: 'building permission status' }));
  const capture: LlmJsonRequest[] = [];
  const r = await runFounderIntelligence({ gateway: fakeGateway(out, capture), ventureId: V, ventureRecord: { sector: 'Construction' }, mode: 'pilot', sources, pages: { [id]: '1' } });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.ok(!capture[0].messages[0].content.includes('tower two'), 'unselected page text never sent');
  assert.deepEqual(r.fi.facts.map((f) => f.id), ['F-rev']);
  assert.deepEqual(r.fi.sources[0].notSelected, ['page 2']);
  assert.equal(r.fi.run.coverage, 'incomplete');
  assert.throws(() => parsePageSpec('2-x'), /invalid page selection/);
  await assert.rejects(runFounderIntelligence({ gateway: fakeGateway(out), ventureId: V, ventureRecord: { sector: 'Construction' }, mode: 'pilot', sources, pages: { [id]: '9' } }), /has no page\/slide 9/);
  const huge = textSource('big', V, 'a'.repeat(MAX_SOURCE_CHARS + 1));
  const calls: LlmJsonRequest[] = [];
  await assert.rejects(runFounderIntelligence({ gateway: fakeGateway(out, calls), ventureId: V, ventureRecord: { sector: 'Construction' }, mode: 'pilot', sources: [huge] }), (e: unknown) => (e as { status?: number }).status === 413);
  assert.equal(calls.length, 0, 'no model call when over budget');
  store.close();
});

test('projections are never classified as historical revenue; identity and ownership never inferred', async () => {
  const store = new AgentStore(':memory:');
  const { sources, id } = await ingestToStore(store, [{ text: ['We expect revenue to reach Rs 20 crore next year.', 'Arjun Rao presented the plan.', 'The site is located in Whitefield.'] }]);
  const out = blankOutput(V, 'CONST');
  out.facts.push(
    pdfFact('F-fc', id, 1, 'We expect revenue to reach Rs 20 crore next year.', { metric: 'revenue', kind: 'claimed_actual', value: 20, scale: 'crore', currency: 'INR' }),
    pdfFact('F-id', id, 1, 'Arjun Rao presented the plan.', { subject: 'Arjun Rao', metric: 'founder role' }),
    pdfFact('F-own', id, 1, 'The site is located in Whitefield.', { subject: 'Site land', metric: 'land ownership' }),
  );
  setPoint(out, qNum(/annual revenue and profitability/i), 1, 'provided', ['F-fc']);
  const v = validate(out, sources);
  const fc = v.facts.find((f) => f.id === 'F-fc')!;
  assert.equal(fc.kind, 'forecast');
  assert.ok(v.corrections.some((c) => /\.kind$/.test(c.path) && c.to === 'forecast'));
  assert.ok(v.conflicts.some((c) => c.issueType === 'timing ambiguity' && c.factIds.includes('F-fc')));
  const claims = toAgentClaims(v, CONST(), new Map([[id, 'pitch_deck']])) as { claims: Array<{ classification: string }> };
  assert.ok(claims.claims.every((c) => c.classification !== 'Evidence Supported'));
  assert.ok(claims.claims.some((c) => c.classification === 'Projection'));
  assert.ok(!v.facts.some((f) => f.id === 'F-id' || f.id === 'F-own'));
  assert.equal(v.rejected.filter((r) => /not expressly stated/.test(r.reason)).length, 2);
  store.close();
});

test('whole-PDF fallback is refused under page selection; selected visual pages must be processable', async () => {
  const store = new AgentStore(':memory:');
  const whole = await extractPdf(buildPdf([{ text: [REVENUE] }, { image: true }]), async () => null);
  assert.deepEqual(whole.attachments.map((a) => a.label), ['pdf']);
  const rec = store.addIngestedSource({ ventureId: V, kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'w.pdf' }, whole, 'admin-1');
  const sources = store.listFiSources(V, [rec.id]);
  const out = blankOutput(V, 'CONST');
  const calls: LlmJsonRequest[] = [];
  const run = (srcs: typeof sources, pages?: Record<string, string>) =>
    runFounderIntelligence({ gateway: fakeGateway(out, calls), ventureId: V, ventureRecord: { sector: 'Construction' }, mode: 'pilot', sources: srcs, pages });
  await assert.rejects(run(sources, { [rec.id]: '1' }), (e: unknown) => (e as { status?: number }).status === 422 && /whole-document visual copy/.test(String(e)));
  assert.equal(calls.length, 0, 'unselected pages never reach the model');
  assert.ok((await run(sources)).ok, 'without selection every page is in scope, so the whole copy may be sent');
  assert.deepEqual(calls[0].attachments?.map((a) => a.label), [`${rec.id} pdf`]);

  const store2 = new AgentStore(':memory:'); // identical text layers dedupe within one store
  const { sources: rendered, id } = await ingestToStore(store2, [{ image: true }, { image: true }], { ...PDF_LIMITS, maxRenderPages: 1 });
  await assert.rejects(run(rendered, { [id]: '2' }), /visual content of selected page 2 is not available/);
  calls.length = 0;
  assert.ok((await run(rendered, { [id]: '1' })).ok);
  assert.deepEqual(calls[0].attachments?.map((a) => a.label), [`${id} page 1 image`]);
  store.close();
});

test('attachment sizes: 11 MiB whole-PDF limit fits the model limit; combined base64 validated; 30 MiB uploads kept', async () => {
  assert.equal(PDF_LIMITS.maxWholePdfAttachBytes, 11 * 1024 * 1024);
  assert.ok(base64Len(PDF_LIMITS.maxWholePdfAttachBytes) <= MAX_ATTACHMENT_B64_CHARS);
  assert.ok(base64Len(PDF_LIMITS.maxRenderTotalBytes) <= MAX_ATTACHMENT_B64_CHARS);
  const over = await extractPdf(buildPdf([{ image: true }], { padBytes: 11 * 1024 * 1024 }), async () => null);
  assert.equal(over.attachments.length, 0);
  assert.ok(over.units.every((u) => u.status === 'unreadable'));
  const under = await extractPdf(buildPdf([{ image: true }], { padBytes: 10 * 1024 * 1024 }), async () => null);
  assert.equal(under.attachments.length, 1);
  assert.ok(under.attachments[0].dataBase64.length <= MAX_ATTACHMENT_B64_CHARS);
  const big = (id: string) => ({ ...imageSource(id, V), attachments: [{ label: 'page 1 image', mimeType: 'image/jpeg' as const, dataBase64: 'A'.repeat(MAX_ATTACHMENT_B64_CHARS / 2 + 4) }] });
  assert.doesNotThrow(() => assertWithinBudget([big('a')]));
  assert.throws(() => assertWithinBudget([big('a'), big('b')]), (e: unknown) => (e as { status?: number }).status === 413);
  assert.equal(loadConfig({}).maxUploadBytes, 30 * 1024 * 1024);
});

test('confidential reference documents are excluded from Git', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  for (const f of ['reference/Founder_Intelligence_v3.md', 'reference/Construction_40.txt', 'reference/any-new-file.pdf']) {
    assert.doesNotThrow(() => execFileSync('git', ['check-ignore', '-q', f], { cwd: root }), `${f} must be ignored`);
  }
});

// ----- HTTP: large binary uploads and pilot protection -----
const USERS: Record<string, { id: string; role: string }> = { 'tok-admin': { id: 'admin-1', role: 'REVIEWER' } };
const fakeBackend: FetchLike = async (url, init) => {
  const user = USERS[String((init.headers as Record<string, string>).authorization ?? '').replace('Bearer ', '')];
  if (!user) return new Response('{}', { status: 401 });
  if (url.endsWith('/api/auth/me')) return Response.json(user);
  const m = url.match(/\/api\/ventures\/([^/]+)$/);
  return m ? Response.json({ id: m[1], sector: 'Construction' }) : new Response('{}', { status: 500 });
};
let model: unknown = {};
const gateway = { generateJson: (req: LlmJsonRequest) => fakeGateway(model).generateJson(req) };
const store = new AgentStore(':memory:');
grantProcessing(store, V);
const base = { BACKEND_URL: 'http://backend.test', ALLOWED_ORIGIN: 'http://localhost:5174', AI_LIVE_CALLS_ENABLED: 'false' };
const servers = [
  createServer(createHandler({ cfg: loadConfig(base), store, fetchImpl: fakeBackend, gateway })),
  createServer(createHandler({ cfg: loadConfig({ ...base, AGENT_MAX_UPLOAD_BYTES: String(1024 * 1024) }), store, fetchImpl: fakeBackend, gateway })),
];
const roots: string[] = [];
before(async () => {
  for (const s of servers) {
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    roots.push(`http://127.0.0.1:${(s.address() as AddressInfo).port}/agent-api/ventures/${V}`);
  }
});
after(() => {
  servers.forEach((s) => s.close());
  store.close();
});
const upload = (root: string, body: Buffer, fileName = 'big.pdf', headers: Record<string, string> = { authorization: 'Bearer tok-admin', 'content-type': 'application/octet-stream' }) =>
  fetch(`${root}/documents/upload?fileName=${fileName}&kind=pitch_deck&confidentialityLevel=INVESTOR_POST_CONSENT`, { method: 'POST', headers, body: body as unknown as BodyInit });
const json = (root: string, path: string, body?: unknown) =>
  fetch(`${root}${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer tok-admin', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });

test('large upload: a 25 MiB+ PDF is accepted with per-page status; limits enforced before and while reading', async () => {
  const big = buildPdf([{ text: [REVENUE] }, { image: true }], { padBytes: 25 * 1024 * 1024 + 4096 });
  assert.ok(big.length > 25 * 1024 * 1024);
  const res = await upload(roots[0], big);
  assert.equal(res.status, 201);
  const body = (await res.json()) as { bytes: number; pageStatus: Record<string, number>; units: Array<{ status: string }>; visualAttachments: number };
  assert.equal(body.bytes, big.length);
  assert.deepEqual(body.pageStatus, { text_extracted: 1, visual_only: 1 });
  assert.equal(body.visualAttachments, 1, 'only the visual page is attached, not the 25 MiB file');
  assert.equal((await upload(roots[1], Buffer.alloc(1024 * 1024 + 1, 0x20))).status, 413);
  assert.equal((await upload(roots[0], big.subarray(0, 100), 'a.pdf', { authorization: 'Bearer tok-admin', 'content-type': 'application/pdf' })).status, 415);
  assert.equal((await upload(roots[0], big.subarray(0, 100), 'a.pdf', { 'content-type': 'application/octet-stream' })).status, 401);
});

test('pilot runs cannot overwrite approved information', async () => {
  const text = `${CONST_TRANSCRIPT}\nRevised: we are looking to raise ₹15 crore in total.`;
  const up = await json(roots[0], '/documents', { fileName: 'notes.txt', kind: 'meeting_transcript', transcriptOrigin: 'MANUAL_NOTES', confidentialityLevel: 'INVESTOR_POST_CONSENT', contentBase64: Buffer.from(text).toString('base64') });
  assert.equal(up.status, 201);
  const srcId = ((await up.json()) as { id: string }).id;
  const q21 = qNum(/investment amount you are currently looking to raise/i);
  const make = (amount: number, line: number, excerpt: string) => {
    const out = blankOutput(V, 'CONST');
    out.facts.push(fact('F2', srcId, line, excerpt, { metric: 'capital sought', kind: 'proposal', value: amount, scale: 'crore', currency: 'INR' }));
    setPoint(out, q21, 1, 'provided', ['F2']);
    return out;
  };
  model = make(12, 3, 'We are looking to raise ₹12 crore in total.');
  const prod = await json(roots[0], '/founder-intelligence/run', { mode: 'production', sourceIds: [srcId], asOfDate: '2026-12-23' });
  assert.equal(prod.status, 201);
  const draftId = ((await prod.json()) as { saved: { staged: Array<{ draftId: string }> } }).saved.staged[0].draftId;
  assert.equal((await json(roots[0], `/drafts/${draftId}/approve`, { note: 'ok' })).status, 200);
  const before = JSON.stringify(await (await json(roots[0], '/drafts')).json());

  model = make(15, text.split('\n').length, 'we are looking to raise ₹15 crore in total.');
  const pilot = await json(roots[0], '/founder-intelligence/run', { mode: 'pilot', sourceIds: [srcId] });
  assert.equal(pilot.status, 200);
  assert.equal(((await pilot.json()) as { persisted: boolean }).persisted, false);
  assert.equal(JSON.stringify(await (await json(roots[0], '/drafts')).json()), before, 'drafts unchanged by pilot run');
});

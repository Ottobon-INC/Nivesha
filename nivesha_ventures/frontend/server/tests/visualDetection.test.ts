// Vector chart / table / diagram detection, adaptive rendering, byte-level duplicate detection, venture isolation,
// approved-answer protection and page-selection confidentiality. Synthetic PDFs only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runFounderIntelligence } from '../agents/founderIntelligence.ts';
import { resolveLocation } from '../contracts/agentContracts.ts';
import { AgentStore } from '../db.ts';
import { ingestDocument } from '../ingest/index.ts';
import { extractPdf, loadPdfJs, PDF_LIMITS } from '../ingest/pdf.ts';
import type { LlmJsonRequest } from '../providers/types.ts';
import { buildPdf } from './fixtures/pdfFixtures.ts';
import type { PdfPageSpec } from './fixtures/pdfFixtures.ts';
import { blankOutput, CONST_TRANSCRIPT, fact, fakeGateway, questionsOf, setPoint } from './fixtures/fiFixtures.ts';

const BAR_CHART = '1 w 100 100 m 100 500 l S 100 100 m 500 100 l S 120 100 40 120 re f 190 100 40 260 re f 260 100 40 180 re f 330 100 40 300 re f 400 100 40 90 re f';
const LINE_CHART = '1 w 72 300 m 150 350 l 230 320 l 310 420 l 390 380 l 470 460 l S';
const rows = ['Revenue', 'Gross profit', 'Operating cost', 'Net profit', 'Capex'];
const FIN_TABLE: PdfPageSpec = {
  ops: '0.5 w ' + [600, 580, 560, 540, 520, 500].map((y) => `72 ${y} m 540 ${y} l S`).join(' '),
  placed: [
    { x: 80, y: 605, s: 'Metric' }, { x: 300, y: 605, s: 'FY2023' }, { x: 380, y: 605, s: 'FY2024' }, { x: 460, y: 605, s: 'FY2025' },
    ...rows.flatMap((label, i) => [
      { x: 80, y: 585 - i * 20, s: label },
      { x: 300, y: 585 - i * 20, s: `${(10 + i * 1.5).toFixed(1)}` },
      { x: 380, y: 585 - i * 20, s: `${(12 + i * 1.25).toFixed(2)}` },
      { x: 460, y: 585 - i * 20, s: `${(1200 + i * 75).toLocaleString('en-IN')}` },
    ]),
  ],
};
const LABEL_VALUE: PdfPageSpec = { placed: rows.flatMap((label, i) => [{ x: 80, y: 600 - i * 20, s: label }, { x: 400, y: 600 - i * 20, s: `${(i + 2) * 3}.5 Cr` }]) };
const DECORATIVE: PdfPageSpec = {
  ops: [
    '0.95 g 0 0 612 792 re f', // full-page background
    '0 g 0.5 w 72 400 m 540 400 l S', // single divider
    '20 750 m 30 770 40 770 50 750 c f 22 752 m 30 765 38 765 46 752 c f 25 755 m 30 760 35 760 40 755 c f', // small logo
    '0.9 g 72 450 468 100 re f 72 330 468 100 re f 72 210 468 100 re f', // stacked content cards
  ].join(' '),
  text: ['Company overview and founding story', 'Est. 2015', 'Team of 40', 'Offices: 3', 'Clients 120+'],
};

const kinds = async (pages: PdfPageSpec[]) => (await ingestDocument('t.pdf', buildPdf(pages))).units.map((u) => u.visualKinds ?? []);

test('vector-only chart (no embedded image, no text) is detected and rendered at detail resolution', async () => {
  const doc = await ingestDocument('chart.pdf', buildPdf([{ ops: BAR_CHART }]));
  const u = doc.units[0];
  assert.ok(u.visualKinds!.includes('bar_chart'));
  assert.equal(u.status, 'visual_only');
  assert.equal(Math.max(u.render!.width, u.render!.height), PDF_LIMITS.renderDetailMaxDim);
  assert.ok(Math.abs(u.render!.width / u.render!.height - 612 / 792) < 0.01, 'aspect ratio preserved');
  assert.deepEqual(doc.attachments.map((a) => a.label), ['page 1 image']);
});

test('financial tables with selectable text keep their text and gain a visual copy (ruled and unruled)', async () => {
  const doc = await ingestDocument('fin.pdf', buildPdf([FIN_TABLE, LABEL_VALUE]));
  const [ruled, unruled] = doc.units;
  assert.ok(ruled.visualKinds!.includes('table_rules') && ruled.visualKinds!.includes('numeric_table'));
  assert.ok(unruled.visualKinds!.includes('numeric_table'));
  assert.deepEqual([ruled.status, unruled.status], ['text_and_visual', 'text_and_visual']);
  const p1 = resolveLocation(doc.text, 'Page 1');
  assert.ok('text' in p1 && p1.text.includes('Net profit') && p1.text.includes('14.50'), 'table text remains text-verifiable');
  assert.deepEqual(doc.attachments.map((a) => a.label), ['page 1 image', 'page 2 image']);
  assert.ok(doc.units.every((u) => u.render!.detailed));
});

test('mixed text and vector page: line chart detected, paragraph text preserved', async () => {
  const doc = await ingestDocument('mix.pdf', buildPdf([{ ops: LINE_CHART, text: ['Quarterly order volumes rose steadily through the year.'] }]));
  assert.ok(doc.units[0].visualKinds!.includes('line_chart'));
  assert.equal(doc.units[0].status, 'text_and_visual');
  assert.match(doc.text, /order volumes rose steadily/);
});

test('decorative vectors (background, divider, logo, content cards) and prose figures are not visual evidence', async () => {
  const doc = await ingestDocument('deco.pdf', buildPdf([DECORATIVE]));
  assert.deepEqual(doc.units[0].visualKinds, []);
  assert.equal(doc.units[0].status, 'text_extracted');
  assert.equal(doc.attachments.length, 0);
  // Density is relative: an ordinary page in a document of similar pages is not "dense".
  assert.deepEqual(await kinds([DECORATIVE, DECORATIVE, { text: ['Plain page of narrative text only.'] }]), [[], [], []]);
});

test('rendering limits: never above 2400px, degrades or skips explicitly, small text flagged for manual review', async () => {
  const pdf = buildPdf([{ ops: BAR_CHART }]);
  const full = await extractPdf(pdf, loadPdfJs);
  const size = Buffer.from(full.attachments[0].dataBase64, 'base64').length;
  const tight = await extractPdf(pdf, loadPdfJs, { ...PDF_LIMITS, maxImageBytes: size - 1 });
  const r = tight.units[0].render!;
  assert.ok(Math.max(r.width, r.height) <= 2400 && Buffer.from(tight.attachments[0].dataBase64, 'base64').length <= size - 1);
  if (Math.max(r.width, r.height) < 2400) assert.match(tight.units[0].flags!.join(' '), /reduced resolution/);
  const none = await extractPdf(pdf, loadPdfJs, { ...PDF_LIMITS, maxImageBytes: 1 });
  assert.equal(none.units[0].status, 'unreadable');
  assert.match(none.warnings.join(' | '), /pages not rendered \(render limits\): 1/);
  const tiny = await extractPdf(buildPdf([FIN_TABLE]), loadPdfJs, { ...PDF_LIMITS, renderMaxDim: 300, renderDetailMaxDim: 300 });
  assert.match(tiny.units[0].flags!.join(' '), /may be illegible; Admin manual review/);
  assert.match(tiny.warnings.join(' | '), /flagged for Admin manual review of rendering quality: 1/);
});

const add = (store: AgentStore, venture: string, name: string, bytes: Buffer) =>
  ingestDocument(name, bytes).then((doc) => store.addIngestedSource({ ventureId: venture, kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: name }, doc, 'admin-1'));

test('duplicates are exact file bytes per venture: scans with empty text and same-text documents stay distinct', async () => {
  const store = new AgentStore(':memory:');
  const scanA = buildPdf([{ image: true }], { padBytes: 10 });
  const scanB = buildPdf([{ image: true }], { padBytes: 20 });
  const [a, b] = [await add(store, 'ven-a', 'scan-a.pdf', scanA), await add(store, 'ven-a', 'scan-b.pdf', scanB)];
  assert.notEqual(a.id, b.id);
  assert.equal(a.text, b.text, 'identical (empty) text layers');
  const t1 = await add(store, 'ven-a', 'same-1.pdf', buildPdf([{ text: ['Identical extracted wording on this page.'] }]));
  const t2 = await add(store, 'ven-a', 'same-2.pdf', buildPdf([{ text: ['Identical extracted wording on this page.'], ops: '0.5 w 72 100 m 300 100 l S' }]));
  assert.equal(t1.text, t2.text);
  assert.notEqual(t1.sha256, t2.sha256);
  await assert.rejects(add(store, 'ven-a', 'scan-a-again.pdf', scanA), (e: unknown) => (e as { status?: number }).status === 409);
  assert.equal(store.listSources('ven-a').length, 4);
  store.close();
});

test('cross-venture isolation: the same file may exist per venture but is never visible across ventures', async () => {
  const store = new AgentStore(':memory:');
  const bytes = buildPdf([{ text: ['Shared synthetic deck page with enough text.'] }]);
  const a = await add(store, 'ven-a', 'deck.pdf', bytes);
  const b = await add(store, 'ven-b', 'deck.pdf', bytes);
  assert.equal(a.sha256, b.sha256);
  assert.deepEqual(store.listFiSources('ven-a').map((s) => s.id), [a.id]);
  assert.throws(() => store.listFiSources('ven-a', [b.id]), /not found for this venture/);
  store.close();
});

test('approved answers survive byte-level duplicate detection and re-uploads', async () => {
  const V = 'ven-c';
  const store = new AgentStore(':memory:');
  const notes = Buffer.from(CONST_TRANSCRIPT);
  const rec = await ingestDocument('notes.txt', notes).then((d) => store.addIngestedSource({ ventureId: V, kind: 'meeting_transcript', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'notes.txt' }, d, 'admin-1'));
  const q21 = questionsOf('CONST').find((q) => /investment amount you are currently looking to raise/i.test(q.questionText))!.questionNumber!;
  const out = blankOutput(V, 'CONST');
  out.facts.push(fact('F2', rec.id, 3, 'We are looking to raise ₹12 crore in total.', { metric: 'capital sought', kind: 'proposal', value: 12, scale: 'crore', currency: 'INR' }));
  setPoint(out, q21, 1, 'provided', ['F2']);
  const r = await runFounderIntelligence({ gateway: fakeGateway(out), ventureId: V, ventureRecord: { sector: 'Construction' }, mode: 'production', sources: store.listFiSources(V), asOfDate: '2026-12-23' });
  assert.ok(r.ok && r.claims?.ok);
  if (!r.ok || !r.claims?.ok) return;
  const saved = store.saveFounderIntelligence(r.fi, r.claims.value, { actor: 'admin-1' });
  store.decideDraft(V, saved.staged[0].draftId, 'Approved', 'admin-1');
  const before = JSON.stringify(store.listDrafts(V));
  await assert.rejects(ingestDocument('notes-copy.txt', notes).then((d) => store.addIngestedSource({ ventureId: V, kind: 'meeting_transcript', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'notes-copy.txt' }, d, 'admin-1')), /identical source/);
  assert.equal(JSON.stringify(store.listDrafts(V)), before);
  assert.equal(store.listDrafts(V).find((d) => d.id === saved.staged[0].draftId)!.review_status, 'Approved');
  store.close();
});

test('page selection confidentiality: unselected text and rendered images never reach the model', async () => {
  const V = 'ven-c';
  const store = new AgentStore(':memory:');
  const rec = await add(store, V, 'sel.pdf', buildPdf([{ ops: BAR_CHART }, { text: ['Unselected narrative about a private matter.'] }, FIN_TABLE]));
  const sources = store.listFiSources(V, [rec.id]);
  const page3 = sources[0].attachments.find((a) => a.label === 'page 3 image')!;
  assert.ok(page3, 'page 3 was rendered at ingestion');
  const capture: LlmJsonRequest[] = [];
  const r = await runFounderIntelligence({ gateway: fakeGateway(blankOutput(V, 'CONST'), capture), ventureId: V, ventureRecord: { sector: 'Construction' }, mode: 'pilot', sources, pages: { [rec.id]: '1' } });
  assert.ok(r.ok);
  const req = capture[0];
  assert.ok(!req.messages[0].content.includes('private matter') && !req.messages[0].content.includes('Net profit'));
  assert.deepEqual(req.attachments?.map((a) => a.label), [`${rec.id} page 1 image`]);
  assert.ok(!req.attachments!.some((a) => a.dataBase64 === page3.dataBase64));
  if (r.ok) assert.deepEqual(r.fi.sources[0].notSelected, ['page 2', 'page 3']);
  store.close();
});

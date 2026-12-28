// Document ingestion: PPTX (Node 24 zlib), PDF (pdfjs-dist optional), images, transcripts, unsupported formats.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveLocation } from '../contracts/agentContracts.ts';
import { ingestDocument, IngestError } from '../ingest/index.ts';
import { loadPdfJs } from '../ingest/pdf.ts';
import { GeminiProvider } from '../providers/gemini.ts';
import { OpenAiProvider } from '../providers/openai.ts';
import type { LlmJsonRequest } from '../providers/types.ts';
import { PNG_BYTES, samplePptx, zip } from './fixtures/fiFixtures.ts';

test('PPTX: Node 24 zlib archive read, presentation order, slide markers, visual slides flagged with attachments', async () => {
  const doc = await ingestDocument('deck.pptx', samplePptx());
  assert.equal(doc.format, 'pptx');
  assert.deepEqual(doc.units.map((u) => [u.n, u.needsVisualReview, u.unreadable]), [[1, false, false], [2, true, false]]);
  const s1 = resolveLocation(doc.text, 'Slide 1');
  assert.ok('text' in s1 && s1.text.includes('Residential apartments & villas'), 'entities decoded, presentation order respected');
  assert.equal(doc.attachments.length, 1);
  assert.match(doc.attachments[0].label, /^slide 2 image/);
});

test('PPTX: corrupt or non-presentation archives and unsafe entries are refused', async () => {
  await assert.rejects(ingestDocument('x.pptx', zip({ 'word/document.xml': '<w/>' })), (e: unknown) => e instanceof IngestError && e.status === 415);
  await assert.rejects(ingestDocument('x.docx', zip({ 'word/document.xml': '<w/>' })), /unsupported archive/);
  await assert.rejects(ingestDocument('x.pptx', zip({ '../evil.xml': 'x', 'ppt/presentation.xml': 'x' })), /unreadable presentation/);
  const truncated = samplePptx().subarray(0, 60);
  await assert.rejects(ingestDocument('x.pptx', truncated), /unreadable presentation/);
});

test('unsupported formats are flagged explicitly', async () => {
  for (const name of ['a.doc', 'a.xls', 'a.heic', 'a.gif']) {
    await assert.rejects(ingestDocument(name, Buffer.from('binary')), (e: unknown) => e instanceof IngestError && e.status === 415);
  }
  await assert.rejects(ingestDocument('a.bin', Buffer.from([1, 2, 3, 4])), /unrecognised file format/);
  await assert.rejects(ingestDocument('a.txt', Buffer.alloc(0)), /empty file/);
});

const MIN_PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Pages /Count 2 >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Type /Page >> endobj\n%%EOF', 'latin1');

test('PDF without pdfjs-dist: every page flagged for visual review, PDF attached, warning raised', async () => {
  const doc = await ingestDocument('a.pdf', MIN_PDF, { pdfLoader: async () => null });
  assert.equal(doc.units.length, 2);
  assert.ok(doc.units.every((u) => u.needsVisualReview && !u.unreadable));
  assert.equal(doc.attachments[0].mimeType, 'application/pdf');
  assert.match(doc.warnings.join(' '), /pdfjs-dist not installed/);
  assert.ok('text' in resolveLocation(doc.text, 'Page 2'));
});

test('PDF with a text layer (pdfjs-compatible loader): page text extracted, image-only page flagged', async () => {
  const pages = [
    { items: [{ str: 'Revenue FY2023-24 was ₹8.5 crore', hasEOL: true }], ops: [] },
    { items: [], ops: [85] },
  ];
  const loader = async () => ({
    OPS: { paintImageXObject: 85 },
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: 2,
        getPage: async (n: number) => ({ getTextContent: async () => ({ items: pages[n - 1].items }), getOperatorList: async () => ({ fnArray: pages[n - 1].ops }) }),
        destroy: async () => undefined,
      }),
    }),
  });
  const doc = await ingestDocument('a.pdf', MIN_PDF, { pdfLoader: loader });
  assert.deepEqual(doc.units.map((u) => [u.n, u.needsVisualReview, u.visualElements]), [[1, false, 0], [2, true, 1]]);
  const p1 = resolveLocation(doc.text, 'Page 1');
  assert.ok('text' in p1 && p1.text.includes('₹8.5 crore'));
});

test('encrypted PDFs are refused; pdfjs-dist availability is reported, not assumed', async () => {
  await assert.rejects(ingestDocument('a.pdf', Buffer.from('%PDF-1.4 /Encrypt 5 0 R', 'latin1')), /encrypted PDF/);
  const lib = await loadPdfJs();
  assert.ok(lib === null || typeof lib.getDocument === 'function');
});

test('images are visual-only sources; transcripts keep timestamps addressable', async () => {
  const img = await ingestDocument('photo.png', PNG_BYTES);
  assert.equal(img.format, 'image');
  assert.ok(img.units[0].needsVisualReview && img.attachments.length === 1);
  assert.match(img.warnings[0], /visual and remains unverified/);
  const vtt = await ingestDocument('call.vtt', Buffer.from('WEBVTT\n\n00:00:05.000 --> 00:00:09.000\nWe build villas.\n\n00:01:10.000 --> 00:01:12.000\nRevenue was ₹8.5 crore.'));
  assert.match(vtt.text, /^\[00:05\] We build villas\./);
  const span = resolveLocation(vtt.text, '01:10');
  assert.ok('text' in span && span.text.includes('₹8.5 crore'));
});

test('providers attach visual evidence on the first user message (Gemini inline_data, OpenAI file/image parts)', async () => {
  const req: LlmJsonRequest = {
    system: 's',
    messages: [{ role: 'user', content: 'u' }],
    attachments: [
      { label: 'src-1 pdf', mimeType: 'application/pdf', dataBase64: 'JVBERg==' },
      { label: 'src-2 page 1 image', mimeType: 'image/png', dataBase64: 'iVBORw==' },
    ],
  };
  const bodies: any[] = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({ candidates: [{ content: { parts: [{ text: '{}' }] } }], choices: [{ message: { content: '{}' } }] });
  };
  await new GeminiProvider({ apiKey: 'test-key-000', model: 'm', baseUrl: 'http://g.test', fetchImpl }).completeJson(req, new AbortController().signal);
  await new OpenAiProvider({ apiKey: 'test-key-000', model: 'm', baseUrl: 'http://o.test', fetchImpl }).completeJson(req, new AbortController().signal);
  const gParts = bodies[0].contents[0].parts;
  assert.equal(gParts.filter((p: any) => p.inline_data).length, 2);
  const oParts = bodies[1].messages[1].content;
  assert.ok(oParts.some((p: any) => p.type === 'file') && oParts.some((p: any) => p.type === 'image_url'));
});

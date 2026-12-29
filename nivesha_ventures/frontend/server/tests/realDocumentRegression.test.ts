// Opt-in real-document regression (development cases only). Skipped unless FI_BENCHMARK_DIR points at the local
// benchmark folder outside the repository. The documents and every document-specific expectation are read from that
// folder (regression/real-documents.json); this file contains no confidential text. OCR assertions additionally need
// FI_LOCAL_OCR=windows. These scenarios are regression checks written from the accuracy rules, not human-reviewed
// reference answers, and they do not measure AI accuracy.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { benchmarkDirectory } from '../benchmark/referenceAnswers.ts';
import { validateFounderIntelligence } from '../contracts/founderIntelligence.ts';
import type { FiSource } from '../contracts/founderIntelligence.ts';
import { ingestDocument } from '../ingest/index.ts';
import type { IngestedDocument } from '../ingest/index.ts';
import { configuredOcr } from '../ingest/ocr.ts';
import { blankOutput } from './fixtures/fiFixtures.ts';

type Json = Record<string, any>;
const repo = resolve(import.meta.dirname, '..', '..', '..', '..');
const configured = !!process.env.FI_BENCHMARK_DIR;
const dir = configured ? benchmarkDirectory(process.env.FI_BENCHMARK_DIR, repo) : '';
const specFile = configured ? join(dir, 'regression', 'real-documents.json') : '';
const spec: Json | null = configured && existsSync(specFile) ? JSON.parse(readFileSync(specFile, 'utf8')) : null;
const ocr = configuredOcr();
const skip = !spec ? 'FI_BENCHMARK_DIR is not set or has no regression/real-documents.json' : false;

const ingested = new Map<string, Promise<IngestedDocument>>();
const ingest = (d: Json) => {
  if (!ingested.has(d.documentId)) ingested.set(d.documentId, ingestDocument('document.pdf', readFileSync(join(dir, d.file)), { ocr }));
  return ingested.get(d.documentId)!;
};

test('real documents: identity, page count, glyph warnings and OCR with coordinates', { skip }, async () => {
  for (const d of spec!.documents as Json[]) {
    const buf = readFileSync(join(dir, d.file));
    assert.equal(createHash('sha256').update(buf).digest('hex'), d.sha256, `${d.documentId}: the benchmark copy must be byte-identical to the recorded original`);
    const doc = await ingest(d);
    assert.equal(doc.units.length, d.pages, `${d.documentId}: every page is preserved`);
    assert.deepEqual(doc.units.filter((u) => (u.glyphWarnings ?? []).length).map((u) => u.n), d.glyphWarningPages, `${d.documentId}: glyph warnings`);
    if (!ocr) continue;
    assert.deepEqual(doc.units.filter((u) => u.ocr).map((u) => u.n), d.ocrPages, `${d.documentId}: OCR runs on image-dominant pages only`);
    for (const u of doc.units.filter((x) => x.ocr)) {
      assert.equal(u.ocr!.status, 'unverified_ocr');
      for (const l of u.ocr!.lines) for (const k of ['x', 'y', 'width', 'height'] as const) assert.ok(l.region[k] >= 0 && l.region[k] <= 1, `${d.documentId} page ${u.n}: normalised coordinates`);
      // OCR text is kept apart from the native text layer.
      for (const l of u.ocr!.lines.filter((x) => x.uncertain)) assert.ok(!doc.text.includes(l.text), `${d.documentId} page ${u.n}: OCR text is never merged into the native text layer`);
    }
    for (const [page, needles] of Object.entries(d.ocrMustContain as Record<string, string[]>)) {
      const text = doc.units.find((u) => u.n === Number(page))!.ocr!.text;
      for (const n of needles) assert.ok(text.includes(n), `${d.documentId} page ${page}: OCR should read "${n}"`);
    }
    for (const [page, min] of Object.entries(d.ocrUncertainMin as Record<string, number>)) {
      assert.ok(doc.units.find((u) => u.n === Number(page))!.ocr!.lines.filter((l) => l.uncertain).length >= min, `${d.documentId} page ${page}: misread-prone lines are flagged`);
    }
  }
});

test('real documents: validator scenarios (currency never inferred, ambiguity preserved, OCR unverified, nothing invented)', { skip }, async () => {
  for (const sc of spec!.scenarios as Json[]) {
    if (sc.requiresOcr && !ocr) continue;
    const d = (spec!.documents as Json[]).find((x) => x.documentId === sc.documentId)!;
    const doc = await ingest(d);
    const V = `dev-${sc.documentId}`;
    const src: FiSource = { id: 'src', ventureId: V, kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', text: doc.text, fileName: 'document.pdf', units: doc.units, hasVisualAttachment: true };
    const out = blankOutput(V, null);
    out.facts = (sc.facts as Json[]).map((f) => ({
      id: f.id, subject: sc.ventureName, metric: f.metric, raw: f.excerpt, value: f.value, unit: f.unit ?? null, currency: f.currency, scale: f.scale, period: f.period, kind: f.kind,
      formula: null, inputFactIds: [],
      // A figure and its label may be separate lines (e.g. an OCR'd infographic); the scenario then cites both.
      evidence: [{ location: f.location, excerpt: f.excerpt }, ...((f.alsoCites ?? []) as Json[])].map((e) => ({ sourceId: 'src', location: e.location, excerpt: e.excerpt, sourceAuthor: 'founder' })),
    }));
    out.unmappedFactIds = out.facts.map((f: Json) => f.id);
    out.conflicts = (sc.conflicts as Json[]).map((c) => ({ factIds: c.factIds, issue: `${c.issueType}: the documents state different values`, resolutionNeeded: 'Founder to clarify which statement is correct' }));
    const r = validateFounderIntelligence(out, { ventureId: V, template: null, questions: [], recordIndustry: null, sources: [src], trustedEntities: [{ id: V, name: sc.ventureName, type: 'venture' }] });
    assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
    if (!r.ok) continue;
    const v = r.value;
    const why = (id: string) => `${sc.id}/${id}: ${v.rejected.filter((x) => x.reason.startsWith(`${id}:`)).map((x) => x.reason).join(' | ') || v.facts.find((x) => x.id === id)?.validation.reasons.join(' | ')}`;
    for (const f of sc.facts as Json[]) {
      const got = v.facts.find((x) => x.id === f.id);
      const e = f.expect as Json;
      if (e.accepted !== undefined) assert.equal(!!got, e.accepted, why(f.id));
      if (got && e.resultNot) assert.notEqual(got.validation.result, e.resultNot, why(f.id));
      if (got && e.review) assert.equal(got.statuses.review, e.review, why(f.id));
      if (got && e.currencyEvidence) assert.equal(got.financial?.currency.evidence, e.currencyEvidence, why(f.id));
      if (got && e.flagIncludes) assert.ok(got.flags.some((x) => x.includes(e.flagIncludes)), why(f.id));
      if (e.notSupportedAs) assert.ok(!got || got.validation.result !== 'supported' || got.financial?.category !== e.notSupportedAs, why(f.id));
      // Universal rules for real decks: nothing is verified or published by extraction.
      if (got) assert.equal(got.statuses.verification, 'unverified');
    }
    for (const rc of sc.reconciliations as Json[]) {
      const rec = v.financialValidation.reconciliations.find((x) => x.check === rc.check);
      assert.ok(rec, `${sc.id}: ${rc.check} reconciliation expected`);
      assert.equal(rec!.status, rc.status, `${sc.id}: ${rc.check}`);
      if (rc.arithmeticHolds !== undefined) assert.equal(rec!.arithmetic?.holds, rc.arithmeticHolds, `${sc.id}: arithmetic only`);
    }
    for (const c of sc.conflicts as Json[]) {
      assert.ok(v.conflicts.some((x) => c.factIds.every((id: string) => x.factIds.includes(id))), `${sc.id}: conflict ${c.factIds.join('/')} must be preserved for clarification`);
    }
  }
});

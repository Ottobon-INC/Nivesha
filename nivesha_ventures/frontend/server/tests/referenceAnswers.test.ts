// Reference-answer structure: synthetic, fictional entries only. No real benchmark answers are stored in the repository.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { benchmarkDirectory, REFERENCE_SCHEMA_VERSION, validateReferenceSet } from '../benchmark/referenceAnswers.ts';
import type { ReferenceField, ReviewerRoster } from '../benchmark/referenceAnswers.ts';

const roster: ReviewerRoster = {
  schemaVersion: REFERENCE_SCHEMA_VERSION,
  reviewers: [
    { id: 'rev-a', role: 'financial reviewer', confirmedBy: 'admin-x', confirmedAt: '2026-12-28' },
    { id: 'rev-b', role: 'financial reviewer', confirmedBy: 'admin-x', confirmedAt: '2026-12-28' },
    { id: 'rev-auto', role: 'unconfirmed', confirmedBy: '', confirmedAt: '' },
  ],
};
const SHA = 'b'.repeat(64);
const field = (over: Partial<ReferenceField> = {}): ReferenceField => ({
  fieldId: 'synthetic-001', caseId: 'case-synthetic-1', split: 'development', industry: 'Film Production', documentType: 'pitch_deck', fieldCategory: 'funding',
  criticality: 'critical',
  expected: { status: 'provided', value: '₹48 crore', normalized: { amount: 48, scale: 'crore', currency: 'INR' }, classification: 'proposed', period: null, entity: 'Fictional Studios Pvt Ltd' },
  sourceLocations: [{ documentId: 'doc-1', documentSha256: SHA, location: 'Page 4' }],
  acceptableAlternatives: ['Rs 48 crore', '480000000 INR'],
  reviews: [
    { reviewerId: 'rev-a', status: 'provided', value: '₹48 crore', reviewedAt: '2026-12-28' },
    { reviewerId: 'rev-b', status: 'provided', value: '₹48 crore', reviewedAt: '2026-12-28' },
  ],
  provenance: 'human_review',
  ...over,
});
const set = (...fields: unknown[]) => ({ schemaVersion: REFERENCE_SCHEMA_VERSION, fields });

test('a fully reviewed critical field is accepted', () => {
  assert.deepEqual(validateReferenceSet(set(field()), roster), []);
});

test('AI-generated answers are never accepted as ground truth', () => {
  const errs = validateReferenceSet(set({ ...field(), provenance: 'ai_generated' }), roster);
  assert.ok(errs.some((e) => /provenance must be "human_review"/.test(e)));
});

test('critical fields need two independent, confirmed reviewers; disagreements need a recorded resolution', () => {
  const one = field({ reviews: [{ reviewerId: 'rev-a', status: 'provided', value: '₹48 crore', reviewedAt: '2026-12-28' }] });
  assert.ok(validateReferenceSet(set(one), roster).some((e) => /two independent reviewers/.test(e)));
  const unconfirmed = field({ reviews: [{ reviewerId: 'rev-a', status: 'provided', value: '₹48 crore', reviewedAt: 'x' }, { reviewerId: 'rev-auto', status: 'provided', value: '₹48 crore', reviewedAt: 'x' }] });
  assert.ok(validateReferenceSet(set(unconfirmed), roster).some((e) => /rev-auto is not a confirmed reviewer/.test(e)));
  const disagree = field({ reviews: [{ reviewerId: 'rev-a', status: 'provided', value: '₹48 crore', reviewedAt: 'x' }, { reviewerId: 'rev-b', status: 'provided', value: '₹50 crore', reviewedAt: 'x' }] });
  assert.ok(validateReferenceSet(set(disagree), roster).some((e) => /reviewers disagree; record a resolution/.test(e)));
  assert.deepEqual(validateReferenceSet(set({ ...disagree, resolution: { decidedBy: 'admin-x', decidedAt: '2026-12-29', rationale: 'Page 4 states 48 crore' } }), roster), []);
});

test('missing fields carry no guessed value; provided fields need a hashed source location', () => {
  const missing = field({ fieldId: 's-2', criticality: 'standard', expected: { status: 'missing', value: '₹10 crore', classification: null, period: null, entity: null }, reviews: [{ reviewerId: 'rev-a', status: 'missing', value: null, reviewedAt: 'x' }] });
  assert.ok(validateReferenceSet(set(missing), roster).some((e) => /null expected value \(never a guessed one\)/.test(e)));
  const noSource = field({ sourceLocations: [] });
  assert.ok(validateReferenceSet(set(noSource), roster).some((e) => /supporting source location is required/.test(e)));
  const badHash = field({ sourceLocations: [{ documentId: 'doc-1', documentSha256: 'nothex', location: 'Page 4' }] });
  assert.ok(validateReferenceSet(set(badHash), roster).some((e) => /SHA-256/.test(e)));
});

test('development and final evaluation cases are kept separate', () => {
  const errs = validateReferenceSet(set(field(), field({ fieldId: 'synthetic-002', split: 'evaluation' })), roster);
  assert.ok(errs.some((e) => /appears in both development and evaluation splits/.test(e)));
});

test('the benchmark folder must be outside the Git repository', () => {
  const repo = resolve(import.meta.dirname, '..', '..', '..', '..');
  assert.throws(() => benchmarkDirectory(join(repo, 'nivesha_ventures', 'bench'), repo), /outside the Git repository/);
  assert.throws(() => benchmarkDirectory(repo, repo), /outside the Git repository/);
  assert.throws(() => benchmarkDirectory(undefined, repo), /not configured/);
  assert.equal(benchmarkDirectory(join(repo, '..', 'Ottobon_FI_Benchmarks'), repo), resolve(repo, '..', 'Ottobon_FI_Benchmarks'));
});

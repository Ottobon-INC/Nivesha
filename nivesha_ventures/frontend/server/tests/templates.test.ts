import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { DEFAULT_MEETING_TEMPLATES } from '../../src/portal/data/meetingTemplates.ts';
import { MANUFACTURING_40Q_TEMPLATE } from '../../src/portal/data/manufacturingTemplate.ts';
import { FIELD_SCHEMA, isKnownFieldPath } from '../contracts/fieldSchema.ts';
import { buildRegistry, getRegisteredTemplate, listRegisteredTemplates, TemplateRegistryError } from '../contracts/templateRegistry.ts';

const T = MANUFACTURING_40Q_TEMPLATE;

test('Manufacturing template: exactly 40 questions, IDs and order preserved', () => {
  assert.equal(T.questions.length, 40);
  T.questions.forEach((q, i) => {
    assert.equal(q.questionNumber, i + 1);
    assert.equal(q.questionId, `Q${String(i + 1).padStart(2, '0')}-MFG40`);
  });
  assert.equal(new Set(T.questions.map((q) => q.questionId)).size, 40);
});

test('Manufacturing template: 9 source sections in order with original boundaries', () => {
  const firstOfSection = [1, 4, 8, 14, 18, 27, 31, 35, 40];
  const sections = [...new Set(T.questions.map((q) => q.sectionLabel))];
  assert.equal(sections.length, 9);
  sections.forEach((s, i) => {
    assert.ok(s!.startsWith(`SECTION 0${i + 1} –`));
    assert.equal(T.questions.find((q) => q.sectionLabel === s)!.questionNumber, firstOfSection[i]);
  });
});

test('Manufacturing template: verbatim wording is locked (checksum + spot checks)', () => {
  const digest = createHash('sha256').update(T.questions.map((q) => q.questionText).join('\n')).digest('hex');
  // Locked after manual line-by-line comparison with the source PDF (pages 2–4). Any wording change fails here.
  assert.equal(digest, '0c69a53f25833c2ba044193684b6d84fd0f10522648f5aadf81ddc854b880a15');
  assert.ok(T.questions[0].questionText.startsWith('Could you briefly introduce yourself and describe'));
  assert.ok(T.questions[16].questionText.endsWith('identify any loss-making product lines or customer contracts.'));
  assert.ok(T.questions[39].questionText.startsWith('Would you be comfortable sharing relevant company'));
});

test('Manufacturing template: data points, schema-valid mappings, derived visibility', () => {
  for (const q of T.questions) {
    assert.ok(q.expectedDataPoints.length > 0, `${q.questionId} has expectedDataPoints`);
    for (const p of q.canonicalFieldPaths) assert.ok(isKnownFieldPath(p), `${q.questionId}: ${p} in field schema`);
  }
  const byNum = (n: number) => T.questions[n - 1].canonicalFieldPaths;
  assert.ok(!byNum(2).includes('company_name'), 'Q2 asks about the company, not its name');
  assert.deepEqual(byNum(13), [], 'Q13 yield/rejection is not the D2C returns allowance');
  assert.ok(!byNum(15).some((p) => /ebitda/.test(p)), 'Q15 gross/operating margin is not EBITDA');
  assert.ok(!byNum(18).includes('ticket_min') && byNum(18).includes('arrangement_details.capital_and_valuation.min_viable_funding_inr'));
  assert.ok(!byNum(28).includes('arrangement_details.collateral_offered'), 'Q28 premises tenure is not a collateral offer');
  assert.ok(!byNum(9).includes('operating_track_record.factory_capacity'), 'actual output ≠ installed capacity');
  assert.equal(T.questions[12].defaultVisibility, 'INTERNAL_ADMIN', 'unmapped questions default to internal');
});

test('Manufacturing template is staged, not activated; existing templates unchanged', () => {
  assert.equal(getRegisteredTemplate('TPL-V2-MFG-40', 1)!.status, 'staged');
  assert.equal(DEFAULT_MEETING_TEMPLATES.length, 4);
  assert.ok(!DEFAULT_MEETING_TEMPLATES.some((t) => t.id === 'TPL-V2-MFG-40'));
  assert.equal(DEFAULT_MEETING_TEMPLATES.find((t) => t.id === 'TPL-V2-MFG')!.questions.length, 9);
  assert.equal(getRegisteredTemplate('TPL-V2-MFG', 2)!.status, 'legacy');
  assert.equal(getRegisteredTemplate('TPL-V2-FILM-40', 2)!.template.questions.length, 40);
  assert.equal(getRegisteredTemplate('TPL-V2-CONST', 2)!.template.questions.length, 40);
});

test('Field schema: no duplicate paths, no path nested under a scalar field', () => {
  const paths = FIELD_SCHEMA.map((f) => f.path);
  assert.equal(new Set(paths).size, paths.length);
  for (const f of FIELD_SCHEMA) {
    if (['list', 'object'].includes(f.kind)) continue;
    assert.ok(!paths.some((p) => p.startsWith(`${f.path}.`)), `${f.path} is scalar but has children`);
  }
  assert.ok(!isKnownFieldPath('operating_track_record.current_position.inventory_inr'), 'unknown nested path');
});

test('Registry rejects bad version, industry, duplicate IDs and wrong 40-question counts', () => {
  const base = { ...T, questions: T.questions.slice() };
  assert.throws(() => buildRegistry([{ ...base, version: 0 }]), TemplateRegistryError);
  assert.throws(() => buildRegistry([{ ...base, applicableIndustry: 'Space Mining' }]), TemplateRegistryError);
  assert.throws(() => buildRegistry([{ ...base, questions: [...T.questions, T.questions[0]] }]), TemplateRegistryError);
  assert.throws(() => buildRegistry([{ ...base, questions: T.questions.slice(0, 39) }]), TemplateRegistryError);
  const badPath = T.questions.map((q, i) => (i === 0 ? { ...q, canonicalFieldPaths: ['operating_track_record.made_up'] } : q));
  assert.throws(() => buildRegistry([{ ...base, questions: badPath }]), /unknown canonical paths/);
});

test('BLOCKER report: Film/Construction 40Q mappings reference fields outside the schema', () => {
  const report = listRegisteredTemplates().filter((t) => t.unknownPaths > 0);
  console.log('Templates with unmapped schema paths:', JSON.stringify(report.map((r) => `${r.key}:${r.unknownPaths}`)));
  assert.ok(report.some((r) => r.key === 'TPL-V2-FILM-40@2'));
  assert.ok(report.some((r) => r.key === 'TPL-V2-CONST@2'));
});

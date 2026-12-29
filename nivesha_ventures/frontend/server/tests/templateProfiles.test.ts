// Industry structured profiles (used for Admin venture fields): seven-section profiles must cover every original data point, keep the
// underlying questionnaires untouched and never invent a profile for a template without one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_MEETING_TEMPLATES } from '../../src/portal/data/meetingTemplates.ts';
import { MANUFACTURING_40Q_TEMPLATE } from '../../src/portal/data/manufacturingTemplate.ts';
import { CONVERSATION_GUIDES } from '../../src/portal/data/conversationGuides.ts';
import { exportProfileMarkdown, profileCoverage, profileForTemplate, sectionSourceQuestions, TEMPLATE_PROFILES } from '../../src/portal/data/templateProfiles.ts';

const displayed = DEFAULT_MEETING_TEMPLATES.filter((t) => t.id !== 'TPL-V2-RE' && t.id !== 'TPL-V2-GEN');

test('every displayed industry template has a curated seven-section profile with full data-point coverage', () => {
  assert.deepEqual(displayed.map((t) => t.id).sort(), Object.keys(TEMPLATE_PROFILES).sort());
  for (const t of displayed) {
    const { profile, curated } = profileForTemplate(t);
    assert.ok(curated, t.id);
    assert.equal(profile.sections.length, 7, `${t.id} has seven sections`);
    assert.deepEqual(profile.sections.map((s) => s.number), [1, 2, 3, 4, 5, 6, 7]);
    const cov = profileCoverage(t, profile);
    assert.deepEqual(cov.invalidSources, [], `${t.id} field sources resolve`);
    assert.deepEqual(cov.unmapped, [], `${t.id} every original data point is represented`);
    assert.equal(cov.mappedPoints, cov.totalPoints);
  }
});

test('field labels are concise, unique per section group, and never repeat question wording', () => {
  for (const t of displayed) {
    const { profile } = profileForTemplate(t);
    const labels = profile.sections.flatMap((s) => s.fields.map((f) => f.label));
    assert.equal(new Set(labels).size, labels.length, `${t.id} has no duplicate visible fields`);
    const keys = [...profile.sections.flatMap((s) => s.fields), ...profile.conditional.flatMap((g) => g.fields)].map((f) => f.key);
    assert.equal(new Set(keys).size, keys.length, `${t.id} field keys unique`);
    for (const l of labels) assert.ok(l.length <= 60 && !l.includes('?'), `${t.id}: "${l}" is a label, not a question`);
    for (const s of profile.sections) assert.ok(sectionSourceQuestions(t, s).length > 0, `${t.id} section ${s.number} keeps its revision sources`);
  }
});

test('underlying questionnaires are unchanged: IDs, counts and conditional questions preserved', () => {
  const counts = Object.fromEntries(displayed.map((t) => [t.id, [t.questions.length, t.conditionalQuestions?.length ?? 0]]));
  assert.deepEqual(counts, { 'TPL-V2-FILM-40': [40, 5], 'TPL-V2-MFG': [9, 5], 'TPL-V2-TECH': [9, 5], 'TPL-V2-CONST': [40, 5] });
  const film = displayed.find((t) => t.id === 'TPL-V2-FILM-40')!;
  assert.deepEqual(film.questions.map((q) => q.questionId), Array.from({ length: 40 }, (_, i) => `Q${String(i + 1).padStart(2, '0')}`));
  const cons = displayed.find((t) => t.id === 'TPL-V2-CONST')!;
  assert.deepEqual(cons.questions.map((q) => q.questionId), Array.from({ length: 40 }, (_, i) => `Q${String(i + 1).padStart(2, '0')}-CONST`));
});

test('no profile is invented: staged Manufacturing-40 is not displayed or curated; fallback mirrors data points', () => {
  assert.ok(!displayed.some((t) => t.id === MANUFACTURING_40Q_TEMPLATE.id));
  assert.equal(TEMPLATE_PROFILES[MANUFACTURING_40Q_TEMPLATE.id], undefined);
  const { profile, curated } = profileForTemplate(MANUFACTURING_40Q_TEMPLATE);
  assert.equal(curated, false);
  assert.deepEqual(profileCoverage(MANUFACTURING_40Q_TEMPLATE, profile).unmapped, []);
});

test('Construction conversation guide keeps the 7 mentor prompts verbatim and adds a closing next-steps prompt', () => {
  const original = TEMPLATE_PROFILES['TPL-V2-CONST'].guide!;
  assert.equal(original.prompts.length, 7);
  const guide = CONVERSATION_GUIDES['TPL-V2-CONST'];
  assert.equal(guide.prompts.length, 8);
  original.prompts.forEach((p, i) => {
    assert.equal(guide.prompts[i].topic, p.title);
    assert.equal(guide.prompts[i].prompt, p.prompt);
    assert.equal(guide.prompts[i].capture, p.captureTopics);
  });
  assert.equal(guide.closing.toLowerCase(), original.closing.toLowerCase());
  assert.equal(guide.afterMeeting, original.afterMeeting);
  assert.match(guide.prompts[7].topic, /next steps/i);
  assert.match(guide.prompts[7].capture, /permissions are recorded separately/i);
  const md = exportProfileMarkdown(displayed.find((t) => t.id === 'TPL-V2-CONST')!, TEMPLATE_PROFILES['TPL-V2-CONST']);
  assert.ok(!/Q\d{2}-CONST/.test(md), 'no question identifiers in the clean profile export');
});

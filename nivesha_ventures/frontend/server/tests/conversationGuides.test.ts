// Admin Templates tab: industry founder conversation guides (8 story-led prompts each), the optional static
// follow-up bank, separate founder permissions and exports. The detailed questionnaires stay unchanged.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_MEETING_TEMPLATES } from '../../src/portal/data/meetingTemplates.ts';
import { MANUFACTURING_40Q_TEMPLATE } from '../../src/portal/data/manufacturingTemplate.ts';
import {
  AUTHORIZATIONS, AUTHORIZATION_RULE, CONVERSATION_GUIDES, TRIGGER_LABELS,
  exportConversationGuideMarkdown, exportInterviewerGuideMarkdown,
} from '../../src/portal/data/conversationGuides.ts';

const displayed = DEFAULT_MEETING_TEMPLATES.filter((t) => t.id !== 'TPL-V2-RE' && t.id !== 'TPL-V2-GEN');
const guides = Object.values(CONVERSATION_GUIDES);
const ID_RE = /\bQ\d{1,2}(-[A-Z0-9]+)?\b|COND-|TPL-/;

test('exactly four industries, eight primary prompts each, 32 in total, no duplicates', () => {
  assert.deepEqual(Object.keys(CONVERSATION_GUIDES).sort(), displayed.map((t) => t.id).sort());
  assert.equal(CONVERSATION_GUIDES[MANUFACTURING_40Q_TEMPLATE.id], undefined, 'Manufacturing-40 stays staged');
  assert.equal(guides.reduce((n, g) => n + g.prompts.length, 0), 32);
  for (const g of guides) {
    assert.equal(g.prompts.length, 8, g.templateId);
    assert.equal(new Set(g.prompts.map((p) => p.topic)).size, 8, `${g.templateId} unique topics`);
    assert.equal(new Set(g.prompts.map((p) => p.prompt)).size, 8, `${g.templateId} unique prompts`);
    for (const p of g.prompts) {
      assert.ok(p.topic && p.prompt && p.capture && p.checklist.length && p.evidence.length, `${g.templateId}: ${p.topic} complete`);
      const text = [p.topic, p.prompt, p.capture, ...p.checklist, ...p.evidence, ...p.followUps.map((f) => `${f.question} ${f.clarifies}`)].join(' ');
      assert.ok(!ID_RE.test(text), `${g.templateId}: no internal IDs in guide text`);
    }
    assert.equal(g.principles.length, 5);
    for (const rule of [/listen/i, /missing/i, /permission/i, /consent/i, /approval/i]) assert.ok(g.principles.some((x) => rule.test(x)));
  }
});

test('storytelling guards: open prompts, no leading assumptions, consent kept out of the storytelling prompts', () => {
  for (const g of guides) {
    for (const p of g.prompts) {
      assert.ok(!/^(is|are|do|does|did|have|has|would|can|will)\b/i.test(p.prompt), `${g.templateId}: "${p.prompt}" is open-ended`);
      assert.ok(!/keep choosing|will work commercially|hard to copy|how is that growing|money get tied up/i.test(p.prompt), `${g.templateId}: no leading assumption`);
      assert.ok(!/\bconsent|comfortable with us (checking|verifying)/i.test(p.prompt), `${g.templateId}: permission is not part of a story prompt`);
    }
    const closing = g.prompts[7];
    assert.match(closing.topic, /next steps/i);
    for (const theme of [/records/i, /prepare|put together/i, /confidential/i, /help/i]) assert.match(closing.prompt, theme);
    assert.ok(g.prompts.some((p) => /looking back/i.test(p.prompt)), `${g.templateId} invites setbacks`);
  }
});

test('traceability: every prompt links to real questions and every question is reachable from a prompt', () => {
  for (const t of displayed) {
    const g = CONVERSATION_GUIDES[t.id];
    const qids = new Set(t.questions.map((q) => q.questionId));
    const linked = new Set<string>();
    for (const p of g.prompts) {
      assert.ok(p.sourceQuestionIds.length > 0, `${t.id}: ${p.topic} has sources`);
      for (const id of p.sourceQuestionIds) {
        assert.ok(qids.has(id), `${t.id}: ${id} exists`);
        linked.add(id);
      }
    }
    assert.deepEqual([...qids].filter((id) => !linked.has(id)), [], `${t.id}: all questions covered`);
  }
});

test('follow-up bank: optional, valid references, explicit unmapped topics, valid triggers and priorities', () => {
  const mfg40 = new Map(MANUFACTURING_40Q_TEMPLATE.questions.map((q) => [q.questionId, q]));
  for (const t of displayed) {
    const g = CONVERSATION_GUIDES[t.id];
    const byId = new Map(t.questions.map((q) => [q.questionId, q]));
    for (const p of g.prompts) {
      assert.ok(p.followUps.length >= 3, `${t.id}: ${p.topic} has follow-ups`);
      assert.equal(new Set(p.followUps.map((f) => f.question)).size, p.followUps.length, `${t.id}: no duplicate follow-ups`);
      for (const f of p.followUps) {
        assert.ok(/[?.]$/.test(f.question) && f.clarifies, f.question);
        assert.ok(f.priority === 'essential' || f.priority === 'supplementary');
        assert.ok(f.when.length > 0 && f.when.every((w) => w in TRIGGER_LABELS), `${f.question}: valid triggers`);
        for (const ref of f.dataPoints) {
          const [qid, idx] = [ref.slice(0, ref.lastIndexOf(':')), Number(ref.slice(ref.lastIndexOf(':') + 1))];
          const q = byId.get(qid);
          assert.ok(q, `${t.id}: ${ref} question exists`);
          assert.ok(Number.isInteger(idx) && idx >= 0 && idx < q!.expectedDataPoints.length, `${t.id}: ${ref} data point exists`);
        }
        assert.deepEqual(f.questionIds, [...new Set(f.dataPoints.map((r) => r.slice(0, r.lastIndexOf(':'))))]);
        if (f.dataPoints.length === 0) assert.ok(f.unmapped, `${t.id}: "${f.question}" must be flagged as an unmapped topic`);
        else assert.equal(f.unmapped, undefined, `${t.id}: mapped follow-up is not flagged unmapped`);
        if (f.stagedRefs) {
          assert.equal(t.id, 'TPL-V2-MFG', 'staged comparison refs only for Manufacturing');
          for (const ref of f.stagedRefs) {
            const q = mfg40.get(ref.slice(0, ref.lastIndexOf(':')));
            const idx = Number(ref.slice(ref.lastIndexOf(':') + 1));
            assert.ok(q && idx < q.expectedDataPoints.length, `staged ${ref} resolves`);
          }
        }
      }
    }
  }
});

test('explicit permissions are distinct, recording comes first, and permission is never inferred', () => {
  assert.deepEqual(AUTHORIZATIONS.map((a) => a.key), ['recording', 'documents', 'verification', 'research', 'disclosure', 'summary']);
  assert.match(AUTHORIZATIONS[0].timing, /before any recording/i);
  assert.match(AUTHORIZATIONS.find((a) => a.key === 'research')!.timing, /due diligence/i);
  assert.match(AUTHORIZATION_RULE, /upload/i);
  assert.match(AUTHORIZATION_RULE, /not infer/i);
});

test('concise export has exactly the eight prompts; interviewer export adds follow-ups and evidence; neither shows IDs', () => {
  for (const t of displayed) {
    const g = CONVERSATION_GUIDES[t.id];
    const concise = exportConversationGuideMarkdown(t.applicableIndustry, g, t.suggestedDuration);
    const detailed = exportInterviewerGuideMarkdown(t.applicableIndustry, g, t.suggestedDuration);
    for (const md of [concise, detailed]) {
      assert.equal((md.match(/^### /gm) || []).length, 8);
      g.prompts.forEach((p, i) => {
        assert.ok(md.includes(`### ${i + 1}. ${p.topic}`));
        assert.ok(md.includes(`“${p.prompt}”`));
        assert.ok(md.includes(p.capture));
      });
      for (const s of ['Founder / venture:', 'Date / location:', '## Closing the conversation', '## After the meeting', '## Founder permissions']) assert.ok(md.includes(s));
      assert.ok(!/\bQ\d{1,2}(-[A-Z0-9]+)?\b|TPL-V2/.test(md), `${t.id} export has no internal IDs`);
    }
    assert.ok(!concise.includes('Optional follow-ups'), 'concise export stays concise');
    for (const p of g.prompts) {
      for (const f of p.followUps) assert.ok(detailed.includes(f.question));
      for (const e of p.evidence) assert.ok(detailed.includes(e));
    }
    assert.ok(detailed.includes('Do Due Diligence'));
  }
});

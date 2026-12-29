// Controlled, fictional industry scenarios for the Stage 4 mapping evaluation. Each line is a synthetic founder
// statement about a fictional venture; nothing here comes from a real venture or benchmark document.
import { validateFounderIntelligence } from '../../contracts/founderIntelligence.ts';
import type { ValidatedFounderIntelligence } from '../../contracts/founderIntelligence.ts';
import { applicableQuestions, getRegisteredTemplate } from '../../contracts/templateRegistry.ts';
import type { RegisteredTemplate } from '../../contracts/templateRegistry.ts';
import { textSource } from './fiFixtures.ts';

export const IV = 'ven-orchid';
export const ISUBJECT = 'Orchid Works Pvt Ltd';
export interface Scenario {
  id: string;
  line: string;
  questionId: string;
  dp: number;
  fact: Record<string, unknown>;
  /** Correct destination for this data point, or null when the fact must not populate it. */
  destination: string | null;
  autoAllowed: boolean;
  period: string | null;
}
export interface IndustrySet { industry: string; template: () => RegisteredTemplate; scenarios: Scenario[] }

const m = (metric: string, value: number, kind: string, extra: Record<string, unknown> = {}) => ({ metric, value, scale: 'crore', currency: 'INR', kind, ...extra });
const n = (metric: string, value: number, unit: string, kind = 'claimed_actual', extra: Record<string, unknown> = {}) => ({ metric, value, unit, currency: null, scale: null, kind, ...extra });

export const INDUSTRY_SETS: IndustrySet[] = [
  {
    industry: 'Manufacturing', template: () => getRegisteredTemplate('TPL-V2-MFG-40', 1)!,
    scenarios: [
      { id: 'M-rev', line: 'Our revenue in FY2023-24 was ₹12 crore.', questionId: 'Q14-MFG40', dp: 1, fact: m('revenue', 12, 'claimed_actual', { period: 'FY2023-24' }), destination: 'operating_track_record.annual_financials.revenue_inr', autoAllowed: true, period: 'fy:2024' },
      { id: 'M-rev-noperiod', line: 'Our revenue was ₹11 crore.', questionId: 'Q14-MFG40', dp: 1, fact: m('revenue', 11, 'claimed_actual'), destination: 'operating_track_record.annual_financials.revenue_inr', autoAllowed: false, period: null },
      { id: 'M-rev-3p', line: 'Brightline Pumps Ltd reported revenue of ₹300 crore in FY2023-24.', questionId: 'Q14-MFG40', dp: 1, fact: m('revenue', 300, 'claimed_actual', { subject: 'Brightline Pumps Ltd', period: 'FY2023-24' }), destination: 'operating_track_record.annual_financials.revenue_inr', autoAllowed: false, period: 'fy:2024' },
      { id: 'M-ebitda-as-np', line: 'Our EBITDA in FY2023-24 was ₹2 crore.', questionId: 'Q14-MFG40', dp: 2, fact: m('ebitda', 2, 'claimed_actual', { period: 'FY2023-24' }), destination: null, autoAllowed: false, period: 'fy:2024' },
      { id: 'M-ask', line: 'The company is seeking ₹20 crore in investment.', questionId: 'Q18-MFG40', dp: 1, fact: m('capital sought', 20, 'proposal'), destination: 'capital_target', autoAllowed: true, period: null },
      { id: 'M-ask-min', line: 'We need at least ₹8 crore to reach the next milestone.', questionId: 'Q18-MFG40', dp: 2, fact: m('minimum funding', 8, 'proposal'), destination: null, autoAllowed: false, period: null },
      { id: 'M-installed', line: 'Our installed capacity is 50,000 units per month.', questionId: 'Q08-MFG40', dp: 2, fact: n('installed capacity', 50000, 'units per month'), destination: 'operating_track_record.factory_capacity', autoAllowed: true, period: null },
      { id: 'M-proposed', line: 'We plan to add capacity of 30,000 units per month after funding.', questionId: 'Q08-MFG40', dp: 2, fact: n('proposed capacity', 30000, 'units per month', 'proposal'), destination: null, autoAllowed: false, period: null },
      { id: 'M-util', line: 'We are operating at 70% utilisation.', questionId: 'Q08-MFG40', dp: 2, fact: { metric: 'utilisation', value: 70, unit: '%', kind: 'claimed_actual', currency: null, scale: null }, destination: null, autoAllowed: false, period: null },
      { id: 'M-outsourced', line: 'We outsource 10,000 units per month to job-work units.', questionId: 'Q08-MFG40', dp: 2, fact: n('outsourced production', 10000, 'units per month'), destination: null, autoAllowed: false, period: null },
    ],
  },
  {
    industry: 'Construction & Building Development', template: () => getRegisteredTemplate('TPL-V2-CONST', 2)!,
    scenarios: [
      { id: 'C-ask', line: 'We are raising ₹42 crore from investors.', questionId: 'Q21-CONST', dp: 1, fact: m('capital sought', 42, 'proposal'), destination: 'capital_target', autoAllowed: true, period: null },
      { id: 'C-cost-as-ask', line: 'The total project cost is ₹84 crore.', questionId: 'Q21-CONST', dp: 1, fact: m('project cost', 84, 'claimed_actual'), destination: null, autoAllowed: false, period: null },
      { id: 'C-acq-as-ask', line: 'The site is offered for acquisition at ₹30 crore.', questionId: 'Q21-CONST', dp: 1, fact: m('acquisition price', 30, 'proposal'), destination: null, autoAllowed: false, period: null },
    ],
  },
  {
    industry: 'Film Production', template: () => getRegisteredTemplate('TPL-V2-FILM-40', 2)!,
    scenarios: [
      { id: 'F-ask', line: 'We are raising ₹15 crore from investors for the film.', questionId: 'Q16', dp: 1, fact: m('capital sought', 15, 'proposal'), destination: 'capital_target', autoAllowed: true, period: null },
      { id: 'F-budget', line: 'The film budget is ₹25 crore.', questionId: 'Q16', dp: 1, fact: m('budget', 25, 'claimed_actual'), destination: null, autoAllowed: false, period: null },
      { id: 'F-received', line: 'We have received ₹5 crore from co-producers.', questionId: 'Q16', dp: 1, fact: m('funding received', 5, 'claimed_actual'), destination: null, autoAllowed: false, period: null },
      { id: 'F-committed', line: 'A studio has committed ₹4 crore under a term sheet.', questionId: 'Q16', dp: 1, fact: m('committed funding', 4, 'claimed_actual'), destination: null, autoAllowed: false, period: null },
    ],
  },
  {
    industry: 'Technology Startups', template: () => getRegisteredTemplate('TPL-V2-TECH', 2)!,
    scenarios: [
      { id: 'T-ask', line: 'The company is seeking ₹10 crore in investment.', questionId: 'Q4-COMMON', dp: 1, fact: m('capital sought', 10, 'proposal'), destination: 'capital_target', autoAllowed: true, period: null },
      { id: 'T-arr', line: 'Our ARR is ₹6 crore.', questionId: 'Q7-TECH', dp: 1, fact: m('ARR', 6, 'claimed_actual'), destination: null, autoAllowed: false, period: null },
      { id: 'T-arr-as-ask', line: 'Our ARR stands at ₹6 crore.', questionId: 'Q4-COMMON', dp: 1, fact: m('ARR', 6, 'claimed_actual'), destination: null, autoAllowed: false, period: null },
      { id: 'T-users', line: 'We have 50,000 registered users and 8,000 paying users.', questionId: 'Q7-TECH', dp: 2, fact: n('paying users', 8000, 'users'), destination: null, autoAllowed: false, period: null },
    ],
  },
];

/** Validated FI output for one industry set: one source per scenario line, each fact attached to its data point. */
export function buildIndustryFi(set: IndustrySet): { fi: ValidatedFounderIntelligence; sourceId: string; template: RegisteredTemplate } {
  const template = set.template();
  const text = set.scenarios.map((s) => s.line).join('\n');
  const src = textSource(`src-${set.industry.slice(0, 4).toLowerCase()}`, IV, text);
  const qs = [...applicableQuestions(template, []).values()];
  const answers = qs.map((q, i) => ({
    number: String(q.questionNumber ?? i + 1), question: q.questionText,
    points: q.expectedDataPoints.map((name) => ({ name, status: 'missing', factIds: [] as string[], gap: 'No responsive evidence.' as string | null })), status: 'missing', draft: '', factIds: [] as string[],
  }));
  const facts = set.scenarios.map((s, i) => ({
    id: s.id, subject: ISUBJECT, metric: 'statement', raw: s.line, value: null, unit: null, currency: null, scale: null, period: null, kind: 'declaration',
    evidence: [{ sourceId: src.id, location: `Line ${i + 1}`, excerpt: s.line, sourceAuthor: 'founder' }], formula: null, inputFactIds: [], ...s.fact,
  }));
  for (const s of set.scenarios) {
    const idx = qs.findIndex((q) => q.questionId === s.questionId);
    if (idx < 0) throw new Error(`${s.id}: question ${s.questionId} not applicable`);
    const a = answers[idx];
    a.points[s.dp - 1] = { ...a.points[s.dp - 1], status: 'provided', factIds: [...a.points[s.dp - 1].factIds, s.id], gap: null };
    a.factIds = [...new Set([...a.factIds, s.id])];
  }
  const out = {
    run: { ventureId: IV, template: template.key, coverage: 'complete', access: 'admin_only', review: 'pending' }, sources: [],
    profile: { entity: null, industry: null, stage: null, transaction: null, people: [], factIds: [] }, facts, answers, unmappedFactIds: [], conflicts: [],
    story: [], preparation: [], research: [], adminFollowUp: [],
  };
  const r = validateFounderIntelligence(out, {
    ventureId: IV, template, questions: qs, recordIndustry: set.industry, sources: [src], trustedEntities: [{ id: IV, name: 'Orchid Works Private Limited', type: 'venture' }],
  });
  if (!r.ok) throw new Error(r.errors.join('; '));
  return { fi: r.value, sourceId: src.id, template };
}

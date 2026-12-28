// Deterministic validator for Founder Intelligence v3 model output (the 11-key pilot structure).
// The model's output is untrusted. The server re-derives every status, reference set, coverage flag, consent state
// and research requirement; anything unsupported is rejected (never relabelled), and every correction is reported.
import type { TemplateQuestion } from '../../src/portal/types/templates.ts';
import type { IngestUnit } from '../ingest/types.ts';
import type { ContractSource } from './agentContracts.ts';
import { normaliseForMatch, resolveLocation } from './agentContracts.ts';
import type { RegisteredTemplate } from './templateRegistry.ts';

export const FI_TOP_LEVEL_KEYS = [
  'run', 'sources', 'profile', 'facts', 'answers', 'unmappedFactIds', 'conflicts', 'story', 'preparation', 'research', 'adminFollowUp',
] as const;
export const FACT_KINDS = ['claimed_actual', 'forecast', 'proposal', 'declaration', 'calculation'] as const;
export type FactKind = (typeof FACT_KINDS)[number];
export const POINT_STATUSES = ['provided', 'partial', 'missing', 'conflicting'] as const;
export type PointStatus = (typeof POINT_STATUSES)[number];
export const ISSUE_TYPES = ['contradiction', 'label ambiguity', 'timing ambiguity', 'terms ambiguity', 'verification gap'] as const;
export type IssueType = (typeof ISSUE_TYPES)[number];
export const CONSENT_STATES_AGENT = ['not_assessed', 'not_stated', 'declared_willing_unconfirmed', 'declined_by_founder', 'unclear'] as const;
export type AgentConsentState = (typeof CONSENT_STATES_AGENT)[number];
const MAX_PREPARATION = 5;

export interface FiSource extends ContractSource {
  fileName: string;
  units: IngestUnit[];
  hasVisualAttachment: boolean;
}

export interface FiContext {
  /** Trusted venture ID from the authenticated request (null blocks persistence). */
  ventureId: string | null;
  template: RegisteredTemplate | null;
  /** Ordered applicable questions of the selected template ([] when template is null). */
  questions: TemplateQuestion[];
  /** Industry from the venture record (authoritative); the model's classification is advisory. */
  recordIndustry: string | null;
  sources: FiSource[];
}

export interface FiEvidence {
  sourceId: string;
  location: string;
  excerpt: string;
  sourceAuthor: string | null;
  /** text_located: excerpt found at a resolvable text location. visual_only: transcription/summary of an image region. */
  support: 'text_located' | 'visual_only';
}

export interface FiFact {
  id: string;
  subject: string;
  metric: string;
  raw: string;
  value: number | string | null;
  unit: string | null;
  currency: string | null;
  scale: string | null;
  period: string | null;
  kind: FactKind;
  evidence: FiEvidence[];
  formula: string | null;
  inputFactIds: string[];
  sensitiveCategories: SensitiveCategory[];
  visualOnly: boolean;
  /** Always false at extraction time; independent verification is a Due Diligence (Phase 3) outcome. */
  independentlyVerified: false;
  flags: string[];
}

export interface FiPoint {
  index: number;
  name: string;
  status: PointStatus;
  /** Facts that directly answer the requested measure. */
  directFactIds: string[];
  gap: string | null;
  visualOnly: boolean;
}

export interface FiAnswer {
  number: number;
  questionId: string;
  question: string;
  points: FiPoint[];
  status: PointStatus;
  draft: string;
  /** Answer-level references: all direct point facts plus contextual facts. */
  factIds: string[];
  /** Facts cited for background only; they never satisfy a requested measure. */
  contextualFactIds: string[];
}

export interface FiResearchTask {
  subjectType: 'person' | 'venture';
  subject: string;
  claimOrGap: string;
  factIds: string[];
  matchKeys: string[];
  missingKeys: string[];
  sourceToCheck: string;
  evidenceNeeded: string;
  priority: 'high' | 'medium' | 'low';
  reviewer: string;
  status: 'pending';
  questionNumbers: number[];
  category: ResearchCategory;
  origin: 'model' | 'server_required';
}

export type ResearchCategory = 'identity' | 'ownership' | 'permissions' | 'consent' | 'financial' | 'operations' | 'market' | 'other';

export interface FiConflict {
  factIds: string[];
  issueType: IssueType;
  issue: string;
  resolutionNeeded: string;
}

export interface FiConsent {
  state: AgentConsentState;
  questionNumber: number | null;
  basisFactIds: string[];
  note: string;
}

export interface FiCorrection {
  path: string;
  from: unknown;
  to: unknown;
  reason: string;
}

export interface FiRejection {
  path: string;
  reason: string;
}

export interface ValidatedFounderIntelligence {
  run: {
    ventureId: string | null;
    templateKey: string | null;
    coverage: 'complete' | 'incomplete';
    access: 'admin_only';
    review: 'pending';
    persistable: boolean;
    blockers: string[];
  };
  sources: Array<{ id: string; title: string; inspected: string[]; unreadable: string[]; needsVisualReview: string[]; notSelected: string[] }>;
  profile: {
    entity: string | null;
    industryModel: string | null;
    industryRecord: string | null;
    stage: string | null;
    transaction: string | null;
    people: Array<{ name: string; role: string; factIds: string[] }>;
    factIds: string[];
  };
  facts: FiFact[];
  answers: FiAnswer[];
  unmappedFactIds: string[];
  conflicts: FiConflict[];
  story: Array<{ sentence: string; factIds: string[] }>;
  preparation: Array<{ question: string; draftAnswer: string | null; factIds: string[]; gap: string | null }>;
  research: FiResearchTask[];
  consent: FiConsent;
  adminFollowUp: string[];
  corrections: FiCorrection[];
  rejected: FiRejection[];
}

export type FiValidationResult = { ok: true; value: ValidatedFounderIntelligence } | { ok: false; errors: string[] };

// ---------- helpers ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const s = (v: unknown, max = 4000): string | null => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const sOrNull = (v: unknown, max = 400): string | null => s(v, max);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strArr = (v: unknown, max = 400): string[] => arr(v).map((x) => s(x, max)).filter((x): x is string => x !== null);
const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];
const norm = (t: string) => normaliseForMatch(t);

const CONTACT_RE = /[\w.+-]+@[\w-]+\.[\w.-]+|(?:\+?\d[\d\s-]{8,}\d)/g;
const CONTACT_TEST = new RegExp(CONTACT_RE.source);
/** Personal contact details never appear in narrative, drafts or research requests. */
export function redactContacts(text: string): string {
  return text.replace(CONTACT_RE, (m) => (/@/.test(m) || m.replace(/\D/g, '').length >= 10 ? '[contact redacted]' : m));
}

export type SensitiveCategory = 'identity_role' | 'ownership' | 'approvals' | 'revenue' | 'investment_terms';
const SENSITIVE: Array<{ cat: SensitiveCategory; topic: RegExp; cue: RegExp; calculable: boolean }> = [
  { cat: 'identity_role', topic: /\b(founder|co-?founder|director|promoter|proprietor|owner of the (company|business)|ceo|managing|role|identity)\b/, cue: /\b(founder|co-?founder|director|promoter|proprietor|partner|ceo|managing|chair\w*|owner)\b/, calculable: false },
  { cat: 'ownership', topic: /\b(owner\w*|title|lease\w*|freehold|shareholding|cap table|equity holding|land holding|property rights?)\b/, cue: /\b(own\w*|title|lease\w*|freehold|deed|registered in|shareholding|shares?|holds?|proprietor)\b/, calculable: false },
  { cat: 'approvals', topic: /\b(approv\w*|sanction\w*|permit\w*|permission\w*|licen[cs]\w*|clearance\w*|noc|certif\w*|rera|registration)\b/, cue: /\b(approv\w*|sanction\w*|permit\w*|permission\w*|licen[cs]\w*|clearance\w*|noc|certif\w*|rera|register\w*|registration)\b/, calculable: false },
  { cat: 'revenue', topic: /\b(revenue|turnover|sales|top ?line)\b/, cue: /\b(revenue|turnover|sales|top ?line|billing|income)\b/, calculable: true },
  { cat: 'investment_terms', topic: /\b(valuation|equity offered|stake|return|interest rate|coupon|repayment|ticket|investment terms?|collateral|security|tenure|profit share)\b/, cue: /\b(valuation|equity|stake|return|interest|coupon|repay\w*|ticket|invest\w*|collateral|security|tenure|profit|share|%|per ?cent)\b/, calculable: true },
];

export function sensitiveCategories(subject: string, metric: string): SensitiveCategory[] {
  const t = norm(`${subject} ${metric}`);
  return SENSITIVE.filter((x) => x.topic.test(t)).map((x) => x.cat);
}

const VISUAL_LOC = /^visual summary,\s*(page|slide)\s+(\d+)\b/i;
const VISUAL_EXCERPT = /^(transcription|visual summary)\b/i;
const DECLINE_CUES = /\b(not comfortable|uncomfortable|decline\w*|refus\w*|unwilling|will not share|won't share|cannot share|prefer not)\b/;
const PROPERTY_KEY = /\b(acres?|sq\.?\s?(ft|m|yd)|square|plot|survey|khasra|parcel|project|village|district|locality|road|nagar|layout|site)\b/;
const PROJECTION_CUES = /\b(expect\w*|project\w*|forecast\w*|target\w*|plan\w*|will|estimat\w*|anticipat\w*|budget\w*)\b/;

function parseIssueType(issue: string): IssueType | null {
  const n = norm(issue);
  return ISSUE_TYPES.find((t) => n.startsWith(t)) ?? null;
}

function categoryOf(text: string): ResearchCategory {
  const t = norm(text);
  if (/\b(consent|permission to share|authori[sz]ation to share)\b/.test(t)) return 'consent';
  if (/\b(identity|identif\w*|din|directorship|career|professional history|who is|responsible party|authority)\b/.test(t)) return 'identity';
  if (/\b(owner\w*|title|encumbrance|shareholding|cap table|charges?|mortgage|lease)\b/.test(t)) return 'ownership';
  if (/\b(licen[cs]\w*|permit\w*|approv\w*|clearance|registration|rera|sanction)\b/.test(t)) return 'permissions';
  if (/\b(revenue|financial|audit\w*|gst|tax|loan|debt|liabilit\w*|receivable|filing)\b/.test(t)) return 'financial';
  if (/\b(capacity|order\w*|customer|supplier|plant|factory|site|operations?)\b/.test(t)) return 'operations';
  if (/\b(market|competitor|industry)\b/.test(t)) return 'market';
  return 'other';
}

const PRIORITY_RANK = { high: 3, medium: 2, low: 1 } as const;

/** The consent question is identified from the template text, never from model output. */
export function consentQuestion(questions: TemplateQuestion[]): TemplateQuestion | null {
  return questions.find((q) => /comfortable sharing/i.test(q.questionText) && /verification/i.test(q.questionText)) ?? null;
}

// ---------- entry point ----------

export function validateFounderIntelligence(raw: unknown, ctx: FiContext): FiValidationResult {
  if (!isObj(raw)) return { ok: false, errors: ['output is not a JSON object'] };
  const keys = Object.keys(raw);
  const missing = FI_TOP_LEVEL_KEYS.filter((k) => !(k in raw));
  const extra = keys.filter((k) => !(FI_TOP_LEVEL_KEYS as readonly string[]).includes(k));
  if (missing.length || extra.length) {
    return { ok: false, errors: [`output must have exactly the 11 top-level keys (missing: ${missing.join(', ') || 'none'}; unexpected: ${extra.join(', ') || 'none'})`] };
  }
  if (ctx.template === null && ctx.questions.length) return { ok: false, errors: ['questions supplied without a template'] };

  const corrections: FiCorrection[] = [];
  const rejected: FiRejection[] = [];
  const followUp = strArr(raw.adminFollowUp, 1000).map(redactContacts);
  const blockers: string[] = [];
  const sources = new Map(ctx.sources.filter((x) => ctx.ventureId !== null && x.ventureId === ctx.ventureId).map((x) => [x.id, x]));

  // ----- run -----
  const run = isObj(raw.run) ? raw.run : {};
  if (ctx.ventureId === null) blockers.push('no trusted venture ID');
  else if (run.ventureId !== ctx.ventureId) blockers.push('model run.ventureId does not match the trusted venture ID');
  const templateKey = ctx.template?.key ?? null;
  if ((run.template ?? null) !== templateKey) corrections.push({ path: 'run.template', from: run.template ?? null, to: templateKey, reason: 'template is selected server-side' });

  // ----- facts (pass 1: evidence) -----
  const facts: FiFact[] = [];
  const factIds = new Set<string>();
  arr(raw.facts).forEach((f, i) => {
    const path = `facts[${i}]`;
    if (!isObj(f)) return rejected.push({ path, reason: 'fact is not an object' });
    const id = s(f.id, 80);
    if (!id) return rejected.push({ path, reason: 'missing fact id' });
    if (factIds.has(id)) return rejected.push({ path, reason: `duplicate fact id ${id}` });
    const rawText = s(f.raw, 2000);
    if (!rawText) return rejected.push({ path, reason: `${id}: raw value is required (qualitative values are kept verbatim)` });
    let kind = f.kind as FactKind;
    if (!FACT_KINDS.includes(kind)) return rejected.push({ path, reason: `${id}: invalid kind "${String(f.kind)}"` });
    const subject = s(f.subject, 300) ?? '';
    const metric = s(f.metric, 200) ?? '';
    if (!subject) return rejected.push({ path, reason: `${id}: subject is required (attribute facts to the entity actually described)` });

    const evidence: FiEvidence[] = [];
    arr(f.evidence).forEach((e, j) => {
      const ep = `${path}.evidence[${j}]`;
      if (!isObj(e)) return rejected.push({ path: ep, reason: 'evidence is not an object' });
      const src = typeof e.sourceId === 'string' ? sources.get(e.sourceId) : undefined;
      if (!src) return rejected.push({ path: ep, reason: 'sourceId is not an authorised source of this venture' });
      const location = s(e.location, 120);
      const excerpt = s(e.excerpt, 1000);
      if (!location || !excerpt) return rejected.push({ path: ep, reason: 'location and excerpt are required' });
      const vis = location.match(VISUAL_LOC);
      if (vis) {
        const label = vis[1].toLowerCase();
        const n = Number(vis[2]);
        const unit = src.units.find((u) => u.label === label && u.n === n);
        if (!unit) return rejected.push({ path: ep, reason: `visual location ${label} ${n} does not exist in the source` });
        if (!src.hasVisualAttachment || unit.unreadable || unit.status === 'not_selected' || unit.visualAvailable === false) return rejected.push({ path: ep, reason: `${label} ${n} was not available for visual analysis` });
        if (!VISUAL_EXCERPT.test(excerpt)) return rejected.push({ path: ep, reason: 'visual evidence excerpt must begin with "Transcription" or "Visual summary"' });
        evidence.push({ sourceId: src.id, location, excerpt, sourceAuthor: sOrNull(e.sourceAuthor), support: 'visual_only' });
        return;
      }
      const span = resolveLocation(src.text, location);
      if ('error' in span) return rejected.push({ path: ep, reason: span.error });
      if (norm(excerpt).length < 4 || !norm(span.text).includes(norm(excerpt))) return rejected.push({ path: ep, reason: `excerpt not found at ${location}` });
      evidence.push({ sourceId: src.id, location, excerpt, sourceAuthor: sOrNull(e.sourceAuthor), support: 'text_located' });
    });

    const inputFactIds = strArr(f.inputFactIds, 80);
    const formula = sOrNull(f.formula, 500);
    if (kind === 'calculation') {
      if (!formula || !inputFactIds.length) return rejected.push({ path, reason: `${id}: calculations require a formula and cited input facts` });
    } else if (!evidence.length) {
      return rejected.push({ path, reason: `${id}: no resolvable evidence (unsupported fact rejected)` });
    }

    const cats = sensitiveCategories(subject, metric);
    const flags: string[] = [];
    for (const c of cats) {
      const rule = SENSITIVE.find((x) => x.cat === c)!;
      if (kind === 'calculation' && !rule.calculable) return rejected.push({ path, reason: `${id}: ${c} cannot be calculated or inferred` });
      if (kind !== 'calculation' && !evidence.some((e) => rule.cue.test(norm(e.excerpt)))) {
        return rejected.push({ path, reason: `${id}: ${c} is not expressly stated in the cited excerpt (inference rejected)` });
      }
    }
    if (kind === 'claimed_actual' && evidence.some((e) => PROJECTION_CUES.test(norm(e.excerpt)))) {
      // A projection is never stored as a historical actual: reclassify and raise a timing ambiguity.
      flags.push('timing ambiguity: excerpt contains forward-looking wording for a claimed actual');
      corrections.push({ path: `${path}.kind`, from: 'claimed_actual', to: 'forecast', reason: 'forward-looking wording; not treated as historical' });
      kind = 'forecast';
    }
    const value = typeof f.value === 'number' && Number.isFinite(f.value) ? f.value : s(f.value, 500);
    const visualOnly = evidence.length > 0 && evidence.every((e) => e.support === 'visual_only');
    if (visualOnly) flags.push('visual-only evidence: unverified transcription/summary');
    factIds.add(id);
    facts.push({
      id, subject, metric, raw: rawText, value, unit: sOrNull(f.unit, 60), currency: sOrNull(f.currency, 10), scale: sOrNull(f.scale, 30),
      period: sOrNull(f.period, 60), kind, evidence, formula, inputFactIds, sensitiveCategories: cats, visualOnly, independentlyVerified: false, flags,
    });
  });

  // Calculation inputs must resolve to accepted, non-calculated-cycle facts (iterate until stable).
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = facts.length - 1; i >= 0; i -= 1) {
      const f = facts[i];
      if (f.kind === 'calculation' && f.inputFactIds.some((x) => x === f.id || !factIds.has(x))) {
        rejected.push({ path: `fact ${f.id}`, reason: 'calculation input facts do not resolve' });
        factIds.delete(f.id);
        facts.splice(i, 1);
        changed = true;
      }
    }
  }
  const factById = new Map(facts.map((f) => [f.id, f]));

  /** Keeps resolvable fact references; records each dropped reference. */
  const refs = (v: unknown, path: string): string[] => {
    const ids = uniq(strArr(v, 80));
    const ok = ids.filter((x) => factIds.has(x));
    for (const bad of ids.filter((x) => !factIds.has(x))) rejected.push({ path, reason: `reference ${bad} does not resolve to an accepted fact` });
    return ok;
  };

  // ----- conflicts -----
  const conflicts: FiConflict[] = [];
  arr(raw.conflicts).forEach((c, i) => {
    const path = `conflicts[${i}]`;
    if (!isObj(c)) return rejected.push({ path, reason: 'conflict is not an object' });
    const issue = s(c.issue, 1000);
    const issueType = issue ? parseIssueType(issue) : null;
    if (!issue || !issueType) return rejected.push({ path, reason: `issue must begin with one of: ${ISSUE_TYPES.join(', ')}` });
    const ids = refs(c.factIds, path);
    const resolutionNeeded = s(c.resolutionNeeded, 1000);
    if (!ids.length || !resolutionNeeded) return rejected.push({ path, reason: 'conflict needs resolvable facts and a resolution' });
    if (issueType === 'contradiction' && ids.length < 2) return rejected.push({ path, reason: 'a contradiction must cite both competing facts' });
    conflicts.push({ factIds: ids, issueType, issue, resolutionNeeded });
  });
  for (const f of facts) for (const flag of f.flags.filter((x) => x.startsWith('timing ambiguity'))) {
    if (!conflicts.some((c) => c.issueType === 'timing ambiguity' && c.factIds.includes(f.id))) {
      conflicts.push({ factIds: [f.id], issueType: 'timing ambiguity', issue: `timing ambiguity: ${f.id} ${flag.slice(18)}`, resolutionNeeded: 'Confirm whether the figure is historical or forecast, with period.' });
      corrections.push({ path: `conflicts`, from: null, to: f.id, reason: 'server added timing ambiguity for forward-looking wording' });
    }
  }

  // ----- answers -----
  const answers: FiAnswer[] = [];
  const modelAnswers = new Map<number, Record<string, unknown>>();
  arr(raw.answers).forEach((a, i) => {
    if (!isObj(a)) return rejected.push({ path: `answers[${i}]`, reason: 'answer is not an object' });
    const n = Number(String(a.number ?? '').replace(/^q/i, ''));
    if (!Number.isInteger(n) || !ctx.questions.some((q, qi) => (q.questionNumber ?? qi + 1) === n)) {
      return rejected.push({ path: `answers[${i}]`, reason: ctx.template ? `question ${String(a.number)} is not in the selected template` : 'no template selected; answers must be empty' });
    }
    if (modelAnswers.has(n)) return rejected.push({ path: `answers[${i}]`, reason: `duplicate answer for question ${n}` });
    modelAnswers.set(n, a);
  });

  const unanswered: number[] = [];
  ctx.questions.forEach((q, qi) => {
    const number = q.questionNumber ?? qi + 1;
    const path = `answers[Q${number}]`;
    let a = modelAnswers.get(number) ?? null;
    if (a && norm(String(a.question ?? '')) !== norm(q.questionText)) {
      rejected.push({ path, reason: 'question wording does not match the template; answer discarded' });
      a = null;
    }
    if (!a) {
      unanswered.push(number);
      corrections.push({ path, from: null, to: 'missing', reason: 'question not answered (or answer discarded); all points marked missing' });
    }
    const expected = q.expectedDataPoints.length ? q.expectedDataPoints : [q.questionText];
    const modelPoints = new Map<string, Record<string, unknown>>();
    for (const p of arr(a?.points)) {
      if (!isObj(p)) continue;
      const nm = norm(String(p.name ?? ''));
      const match = expected.find((e) => norm(e) === nm);
      if (!match) rejected.push({ path, reason: `point "${String(p.name)}" is not a requested data point of question ${number}` });
      else modelPoints.set(norm(match), p);
    }
    const contextual = new Set<string>(a ? refs(a.factIds, path) : []);
    const points: FiPoint[] = expected.map((name, pi) => {
      const pp = `${path}.points[${pi + 1}]`;
      const p = modelPoints.get(norm(name));
      if (!p) return { index: pi + 1, name, status: 'missing', directFactIds: [], gap: 'Not assessed by the model; Admin to review.', visualOnly: false };
      let status = (POINT_STATUSES as readonly string[]).includes(String(p.status)) ? (p.status as PointStatus) : null;
      let direct = refs(p.factIds, pp);
      let gap = sOrNull(p.gap, 1000);
      if (!status) {
        rejected.push({ path: pp, reason: `invalid point status "${String(p.status)}"` });
        status = direct.length ? 'partial' : 'missing';
        gap ??= 'Status could not be determined; Admin to review.';
      }
      if (status === 'missing' && direct.length) {
        corrections.push({ path: pp, from: direct, to: [], reason: 'missing point cannot cite direct facts; moved to contextual evidence' });
        direct.forEach((x) => contextual.add(x));
        direct = [];
      }
      if ((status === 'provided' || status === 'partial' || status === 'conflicting') && !direct.length) {
        corrections.push({ path: pp, from: status, to: 'missing', reason: 'no resolvable direct evidence for the requested measure' });
        status = 'missing';
      }
      if (status === 'conflicting') {
        const covered = conflicts.some((c) => c.issueType === 'contradiction' && c.factIds.filter((x) => direct.includes(x)).length >= 2);
        if (!covered) {
          corrections.push({ path: pp, from: 'conflicting', to: 'partial', reason: 'no recorded contradiction between two of the cited facts' });
          status = 'partial';
        }
      }
      if (status === 'partial' && !gap) {
        gap = 'Gap not specified by the model; Admin to define what is still needed.';
        corrections.push({ path: pp, from: null, to: gap, reason: 'partial point requires a specific gap' });
      }
      if (status === 'missing' && !gap) gap = 'No responsive evidence.';
      if (status === 'provided' && gap) {
        corrections.push({ path: pp, from: 'provided', to: 'partial', reason: 'a provided point cannot carry an outstanding gap' });
        status = 'partial';
      }
      const visualOnly = direct.length > 0 && direct.every((x) => factById.get(x)!.visualOnly);
      return { index: pi + 1, name, status, directFactIds: direct, gap, visualOnly };
    });
    const directAll = uniq(points.flatMap((p) => p.directFactIds));
    const modelAnswerRefs = new Set(a ? strArr(a.factIds, 80) : []);
    const missingFromAnswer = directAll.filter((x) => !modelAnswerRefs.has(x));
    if (a && missingFromAnswer.length) corrections.push({ path, from: null, to: missingFromAnswer, reason: 'answer-level references must include every point reference' });
    directAll.forEach((x) => contextual.delete(x));
    const status = deriveStatus(points);
    if (a && a.status !== status) corrections.push({ path: `${path}.status`, from: a.status ?? null, to: status, reason: 'overall status derived from responsive points' });
    answers.push({
      number,
      questionId: q.questionId,
      question: q.questionText,
      points,
      status,
      draft: redactContacts(s(a?.draft, 4000) ?? ''),
      factIds: [...directAll, ...contextual],
      contextualFactIds: [...contextual],
    });
  });

  // ----- unmapped -----
  const inAnswers = new Set(answers.flatMap((a) => a.factIds));
  const unmappedFactIds = facts.map((f) => f.id).filter((id) => !inAnswers.has(id));
  const modelUnmapped = uniq(strArr(raw.unmappedFactIds, 80)).sort();
  if (JSON.stringify(modelUnmapped) !== JSON.stringify([...unmappedFactIds].sort())) {
    corrections.push({ path: 'unmappedFactIds', from: modelUnmapped, to: unmappedFactIds, reason: 'unmapped facts must equal every accepted fact outside answers' });
  }

  // ----- profile -----
  const prof = isObj(raw.profile) ? raw.profile : {};
  const people: Array<{ name: string; role: string; factIds: string[] }> = [];
  arr(prof.people).forEach((p, i) => {
    const path = `profile.people[${i}]`;
    if (!isObj(p)) return;
    const name = s(p.name, 200);
    const ids = refs(p.factIds, path);
    if (!name || !ids.length) return rejected.push({ path, reason: 'person requires a name and resolvable facts naming them' });
    const excerpts = ids.flatMap((x) => factById.get(x)!.evidence.map((e) => norm(e.excerpt)));
    if (!excerpts.some((e) => e.includes(norm(name).split(' ')[0]))) return rejected.push({ path, reason: `${name} is not named in the cited evidence` });
    let role = s(p.role, 200) ?? 'unknown';
    const roleTokens = norm(role).split(/[^a-z-]+/).filter((t) => t.length >= 3 && !['the', 'and', 'of'].includes(t));
    const roleSupported = role !== 'unknown' && roleTokens.some((t) => excerpts.some((e) => e.includes(t))) && (!/founder/i.test(role) || excerpts.some((e) => /founder/.test(e)));
    if (!roleSupported && role !== 'unknown') {
      corrections.push({ path: `${path}.role`, from: role, to: 'unknown (not expressly stated)', reason: 'roles are never inferred from job titles or context' });
      role = 'unknown (not expressly stated)';
    }
    people.push({ name, role, factIds: ids });
  });
  const industryModel = sOrNull(prof.industry, 120);
  if (industryModel && ctx.recordIndustry && norm(industryModel) !== norm(ctx.recordIndustry)) {
    followUp.push(`Industry routing: model classified "${industryModel}" but the venture record says "${ctx.recordIndustry}". The record governs template selection; Admin to confirm.`);
  }

  // ----- story / preparation -----
  const story: Array<{ sentence: string; factIds: string[] }> = [];
  arr(raw.story).forEach((x, i) => {
    const path = `story[${i}]`;
    if (!isObj(x)) return;
    const sentence = s(x.sentence, 1000);
    const ids = refs(x.factIds, path);
    if (!sentence || !ids.length) return rejected.push({ path, reason: 'story sentences must cite resolvable facts' });
    story.push({ sentence: redactContacts(sentence), factIds: ids });
  });
  const preparation: Array<{ question: string; draftAnswer: string | null; factIds: string[]; gap: string | null }> = [];
  arr(raw.preparation).forEach((x, i) => {
    const path = `preparation[${i}]`;
    if (!isObj(x)) return;
    if (preparation.length >= MAX_PREPARATION) return rejected.push({ path, reason: `at most ${MAX_PREPARATION} preparation questions` });
    const question = s(x.question, 500);
    const ids = refs(x.factIds, path);
    let draftAnswer = sOrNull(x.draftAnswer, 2000);
    let gap = sOrNull(x.gap, 1000);
    if (!question) return rejected.push({ path, reason: 'missing question' });
    if (draftAnswer && !ids.length) {
      corrections.push({ path, from: draftAnswer, to: null, reason: 'draft answers must cite resolvable facts' });
      draftAnswer = null;
    }
    if (!draftAnswer && !gap) gap = 'No supported answer; founder to address.';
    preparation.push({ question: redactContacts(question), draftAnswer: draftAnswer && redactContacts(draftAnswer), factIds: ids, gap });
  });

  // ----- consent (server-derived from the template's consent question) -----
  const consent = deriveConsent(ctx.questions, answers, factById);

  // ----- research -----
  const research = consolidateResearch(raw.research, ctx, people, answers, consent, refs, rejected, corrections);

  // ----- sources inventory and coverage -----
  const inventory = [...sources.values()].map((src) => ({
    id: src.id,
    title: src.fileName,
    inspected: src.units.length ? src.units.filter((u) => !u.unreadable && u.status !== 'not_selected').map((u) => `${u.label} ${u.n}`) : ['full text'],
    unreadable: src.units.filter((u) => u.unreadable).map((u) => `${u.label} ${u.n}`),
    needsVisualReview: src.units.filter((u) => u.needsVisualReview && u.status !== 'not_selected').map((u) => `${u.label} ${u.n}`),
    notSelected: src.units.filter((u) => u.status === 'not_selected').map((u) => `${u.label} ${u.n}`),
  }));
  const coverageReasons: string[] = [];
  if (!sources.size) coverageReasons.push('no authorised sources supplied');
  for (const inv of inventory) if (inv.unreadable.length) coverageReasons.push(`${inv.title}: unreadable ${inv.unreadable.join(', ')} (manual check required)`);
  for (const inv of inventory) if (inv.notSelected.length) coverageReasons.push(`${inv.title}: not selected for this run ${inv.notSelected.join(', ')}`);
  if (unanswered.length) coverageReasons.push(`questions not answered or discarded: ${unanswered.join(', ')}`);
  if (run.coverage === 'incomplete') coverageReasons.push('model reported incomplete coverage');
  const coverage = coverageReasons.length ? 'incomplete' : 'complete';
  if (run.coverage !== coverage) corrections.push({ path: 'run.coverage', from: run.coverage ?? null, to: coverage, reason: coverageReasons.join('; ') || 'all inspected input was readable' });
  for (const r of coverageReasons) followUp.push(`Coverage: ${r}.`);
  if (!ctx.template) followUp.push('No active questionnaire matches this venture; answers left empty and all facts kept unmapped. Admin routing required.');
  if (blockers.length) followUp.push(`Do not save: ${blockers.join('; ')}.`);

  return {
    ok: true,
    value: {
      run: { ventureId: ctx.ventureId, templateKey, coverage, access: 'admin_only', review: 'pending', persistable: blockers.length === 0, blockers },
      sources: inventory,
      profile: {
        entity: sOrNull(prof.entity, 300),
        industryModel,
        industryRecord: ctx.recordIndustry,
        stage: sOrNull(prof.stage, 200),
        transaction: sOrNull(prof.transaction, 300),
        people,
        factIds: refs(prof.factIds, 'profile.factIds'),
      },
      facts,
      answers,
      unmappedFactIds,
      conflicts,
      story,
      preparation,
      research,
      consent,
      adminFollowUp: uniq(followUp),
      corrections,
      rejected,
    },
  };
}

export function deriveStatus(points: FiPoint[]): PointStatus {
  if (points.some((p) => p.status === 'conflicting')) return 'conflicting';
  if (points.every((p) => p.status === 'provided')) return 'provided';
  if (points.every((p) => p.status === 'missing')) return 'missing';
  return 'partial';
}

function deriveConsent(questions: TemplateQuestion[], answers: FiAnswer[], facts: Map<string, FiFact>): FiConsent {
  const q = consentQuestion(questions);
  if (!q) return { state: 'not_assessed', questionNumber: null, basisFactIds: [], note: 'No consent question in the selected questionnaire.' };
  const a = answers.find((x) => x.questionId === q.questionId)!;
  const direct = uniq(a.points.flatMap((p) => p.directFactIds));
  const declined = direct.some((id) => DECLINE_CUES.test(norm(facts.get(id)!.raw)) || facts.get(id)!.evidence.some((e) => DECLINE_CUES.test(norm(e.excerpt))));
  const base = { questionNumber: a.number, basisFactIds: direct };
  if (declined) return { ...base, state: 'declined_by_founder', note: 'Founder statement indicates unwillingness to share documents or cooperate.' };
  if (a.status === 'missing') return { ...base, state: 'not_stated', note: 'Founder has not stated willingness to share documents. An invitation does not grant consent.' };
  if (a.status === 'provided') {
    return { ...base, state: 'declared_willing_unconfirmed', note: 'Founder declared willingness. This is not consent: documented consent must be recorded by Admin before permission-based checks.' };
  }
  return { ...base, state: 'unclear', note: 'Willingness to share is partial or conflicting; Admin to clarify scope.' };
}

function consolidateResearch(
  rawTasks: unknown,
  ctx: FiContext,
  people: Array<{ name: string; role: string; factIds: string[] }>,
  answers: FiAnswer[],
  consent: FiConsent,
  refs: (v: unknown, path: string) => string[],
  rejected: FiRejection[],
  corrections: FiCorrection[],
): FiResearchTask[] {
  const validNumbers = new Set(ctx.questions.map((q, i) => q.questionNumber ?? i + 1));
  const groups = new Map<string, FiResearchTask>();
  const add = (t: FiResearchTask) => {
    const key = [t.subjectType, norm(t.subject), norm(t.sourceToCheck), norm(t.reviewer)].join('|');
    const g = groups.get(key);
    if (!g) return void groups.set(key, t);
    corrections.push({ path: 'research', from: t.claimOrGap, to: g.subject, reason: 'merged duplicate research task (same subject, record and reviewer)' });
    g.factIds = uniq([...g.factIds, ...t.factIds]);
    g.questionNumbers = uniq([...g.questionNumbers, ...t.questionNumbers]).sort((x, y) => x - y);
    g.matchKeys = uniq([...g.matchKeys, ...t.matchKeys]);
    g.missingKeys = uniq([...g.missingKeys, ...t.missingKeys]);
    if (!norm(g.claimOrGap).includes(norm(t.claimOrGap))) g.claimOrGap = `${g.claimOrGap}; ${t.claimOrGap}`;
    if (!norm(g.evidenceNeeded).includes(norm(t.evidenceNeeded))) g.evidenceNeeded = `${g.evidenceNeeded}; ${t.evidenceNeeded}`;
    if (PRIORITY_RANK[t.priority] > PRIORITY_RANK[g.priority]) g.priority = t.priority;
    if (g.origin === 'server_required' && t.origin === 'model') g.origin = 'model';
  };

  arr(rawTasks).forEach((t, i) => {
    const path = `research[${i}]`;
    if (!isObj(t)) return rejected.push({ path, reason: 'task is not an object' });
    const subjectType = t.subjectType === 'person' || t.subjectType === 'venture' ? t.subjectType : null;
    const subject = s(t.subject, 300);
    const claimOrGap = s(t.claimOrGap, 1000);
    const sourceToCheck = s(t.sourceToCheck, 500);
    let evidenceNeeded = s(t.evidenceNeeded, 1000);
    if (!subjectType || !subject || !claimOrGap || !sourceToCheck || !evidenceNeeded) {
      return rejected.push({ path, reason: 'task needs subjectType, subject, claimOrGap, one specific sourceToCheck and evidenceNeeded' });
    }
    if (t.status !== undefined && t.status !== 'pending') corrections.push({ path, from: t.status, to: 'pending', reason: 'research tasks stay pending until Phase 3' });
    let matchKeys = strArr(t.matchKeys, 200).filter((k) => !CONTACT_TEST.test(k));
    let missingKeys = strArr(t.missingKeys, 200);
    if (subjectType === 'person') {
      const dropped = matchKeys.filter((k) => PROPERTY_KEY.test(norm(k)));
      if (dropped.length) corrections.push({ path: `${path}.matchKeys`, from: dropped, to: [], reason: 'property size, locality or project names are never person match keys' });
      matchKeys = matchKeys.filter((k) => !PROPERTY_KEY.test(norm(k)));
      // A name alone is insufficient: require a reliable identifier or multiple independent professional attributes.
      if (matchKeys.length < 2) {
        if (!/^blocked pending identity/i.test(evidenceNeeded)) {
          corrections.push({ path, from: evidenceNeeded, to: 'Blocked pending identity', reason: 'insufficient identity match keys' });
          evidenceNeeded = `Blocked pending identity: ${evidenceNeeded}`;
        }
        if (!missingKeys.length) missingKeys = ['reliable professional identifier or two independent professional attributes'];
      }
    }
    const priority = t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium';
    const questionNumbers = uniq(arr(t.questionNumbers).map((n) => Number(String(n).replace(/^q/i, '')))).filter((n) => validNumbers.has(n));
    add({
      subjectType, subject, claimOrGap: redactContacts(claimOrGap), factIds: refs(t.factIds, path), matchKeys, missingKeys,
      sourceToCheck, evidenceNeeded: redactContacts(evidenceNeeded), priority, reviewer: s(t.reviewer, 120) ?? 'Admin', status: 'pending',
      questionNumbers, category: categoryOf(`${claimOrGap} ${evidenceNeeded} ${sourceToCheck}`), origin: 'model',
    });
  });

  // Server-required coverage: identity, ownership, permissions and consent are always represented.
  const tasks = () => [...groups.values()];
  const qNums = (re: RegExp) => answers.filter((a) => re.test(a.question)).map((a) => a.number);
  const venture = (category: ResearchCategory, subject: string, claimOrGap: string, sourceToCheck: string, evidenceNeeded: string, priority: 'high' | 'medium', questionNumbers: number[]) =>
    add({ subjectType: 'venture', subject, claimOrGap, factIds: [], matchKeys: [], missingKeys: [], sourceToCheck, evidenceNeeded, priority, reviewer: 'Admin', status: 'pending', questionNumbers, category, origin: 'server_required' });

  if (!people.length && !tasks().some((t) => t.category === 'identity')) {
    venture('identity', 'Responsible party', 'No individual is identified with an expressly stated role and authority.', 'Specialist review: authority documents supplied by the venture',
      'Name, role and evidence of authority of the person proposing the transaction.', 'high', qNums(/introduce yourself/i));
  }
  for (const p of people) {
    if (!tasks().some((t) => t.subjectType === 'person' && norm(t.subject) === norm(p.name))) {
      add({ subjectType: 'person', subject: p.name, claimOrGap: `Identity and stated role (${p.role}) need corroboration.`, factIds: p.factIds, matchKeys: [p.name], missingKeys: ['reliable professional identifier or two independent professional attributes'],
        sourceToCheck: 'Public lookup: company registry director records', evidenceNeeded: 'Blocked pending identity: confirm identity, directorships and professional history.', priority: 'high', reviewer: 'Admin', status: 'pending', questionNumbers: qNums(/introduce yourself/i), category: 'identity', origin: 'server_required' });
    }
  }
  if (!tasks().some((t) => t.category === 'ownership')) {
    venture('ownership', 'Venture ownership and asset rights', 'Ownership structure and rights over key assets are not independently established.', 'Permission-based documents: shareholding register and title/lease documents',
      'Current shareholding, and who may transfer rights or receive payment, under what authority.', 'high', qNums(/ownership|land|title/i));
  }
  if (!tasks().some((t) => t.category === 'permissions')) {
    venture('permissions', 'Operating permissions and approvals', 'Licences, approvals and regulatory clearances are not independently established.', 'Public lookup: applicable licensing and registration records',
      'List of applicable licences/approvals with identifiers and validity.', 'medium', qNums(/licen|approv|regulat|permission/i));
  }
  if (!tasks().some((t) => t.category === 'consent')) {
    venture('consent', 'Document-sharing consent', `Consent state: ${consent.state}. ${consent.note}`, 'Permission-based documents: written consent from an authorised representative',
      'Documented consent covering scope of documents and expert verification before any permission-based check.', 'high', consent.questionNumber ? [consent.questionNumber] : []);
  }
  return tasks();
}

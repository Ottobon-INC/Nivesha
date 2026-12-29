// Deterministic validator for Founder Intelligence v3 model output (the 11-key pilot structure).
// The model's output is untrusted. The server re-derives every status, reference set, coverage flag, consent state
// and research requirement; anything unsupported is rejected (never relabelled), and every correction is reported.
import { createHash } from 'node:crypto';
import type { TemplateQuestion } from '../../src/portal/types/templates.ts';
import type { IngestUnit } from '../ingest/types.ts';
import type { ContractSource } from './agentContracts.ts';
import { FOUNDER_AUTHORED_SOURCE_KINDS, normaliseForMatch, resolveLocation } from './agentContracts.ts';
import {
  checkClassification, checkEntity, checkValue, deriveFactStatuses, EVIDENCE_VALIDATOR_VERSION, LEGACY_VALIDATOR_VERSION,
  originOf, periodInfo, proposalWording, resolveEntity, tag, UNTRUSTED_STATUS_KEYS,
} from './evidence.ts';
import { ANNUALISATION_ASSUMPTION, circularIds, recompute, reconcile } from './calculations.ts';
import type { CalcInput, CalculationRecord, Reconciliation, ReconFact } from './calculations.ts';
import { Dec, FIN_SCALE, isFinScale } from './financial.ts';
import { declaredFrequency, finCategory } from './financialSemantics.ts';
import { analyseFigure, FINANCIAL_VALIDATOR_VERSION } from './financialValidation.ts';
import { asciiDigits, unsupportedLanguages } from './language.ts';
import type { MappingDecision } from './fieldMapping.ts';
import type { CompletenessReport } from './informationCompleteness.ts';
import type { FactProvenance } from './provenance.ts';
import type { FactRelation, Relation } from './crossDocument.ts';
import type { ClarificationPlan } from './clarifications.ts';
import type { ClaimVerification } from './independentVerification.ts';
import type { ExtensionRecord } from './extensionFields.ts';
import type { Ambiguity, FiFinancial } from './financialValidation.ts';
import type {
  CheckResult, Completeness, EntityRecord, EvidenceValidation, FactCheck, FactStatuses, MetricCategory, NormalizedValue, Origin, PeriodInfo,
  ReviewStatus, TrustedEntity, Verification,
} from './evidence.ts';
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
  /** Immutable content hash recorded when the source was stored (absent for in-memory sources). */
  sha256?: string;
}

/** Run metadata supplied by the agent (never by the model). */
export interface FiProvenance {
  provider: string | null;
  model: string | null;
  promptVersion: string | null;
  promptSha256: string | null;
  extractedAt: string | null;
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
  /** Entities identified by authoritative records (e.g. the venture record). Facts are resolved against these only. */
  trustedEntities?: TrustedEntity[];
  provenance?: FiProvenance;
}

export interface FiEvidence {
  sourceId: string;
  location: string;
  excerpt: string;
  sourceAuthor: string | null;
  /** text_located: excerpt found at a resolvable text location. visual_only: transcription/summary of an image region. */
  support: 'text_located' | 'visual_only';
  /** Version of the cited document the excerpt was checked against. */
  documentVersion: { sha256: string; basis: 'stored_content_hash' | 'computed_text_hash' };
  /** ocr_transcription: matched in the server's local OCR of an image-only page (unverified, Admin visual check). */
  evidenceType: 'text_quote' | 'visual_transcription' | 'ocr_transcription';
  /** Normalised [0,1] region of the page/slide, when the model supplied a valid one for visual evidence. */
  visualRegion: VisualRegion | null;
  /** A, B and C: document authorised for this venture, location exists, quotation found at that location. */
  checks: { document: 'pass'; location: 'pass'; quotation: 'pass' | 'not_applicable' };
}

export interface VisualRegion { x: number; y: number; width: number; height: number }

export interface FiFactValidation {
  method: 'deterministic_rules';
  validatorVersion: string;
  checks: Record<FactCheck, CheckResult>;
  result: EvidenceValidation;
  /** Actionable reasons for every check that did not pass. */
  reasons: string[];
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
  metricCategory: MetricCategory | null;
  entity: EntityRecord;
  normalized: NormalizedValue | null;
  periodInfo: PeriodInfo;
  extractionMethod: 'model_text_extraction' | 'model_visual_transcription' | 'model_calculation';
  validation: FiFactValidation;
  statuses: FactStatuses;
  /** Stage 2 deterministic financial record (exact amounts, currency evidence, frequency, period, nature, scope). */
  financial: FiFinancial | null;
  /** Stage 2 independent recomputation of a model calculation. */
  calculation: CalculationRecord | null;
}

export interface FiFinancialValidation {
  validatorVersion: string;
  reconciliations: Reconciliation[];
  calculations: Array<{ factId: string; result: CalculationRecord['result']; reason: string | null }>;
}

export interface FiPoint {
  index: number;
  name: string;
  status: PointStatus;
  /** Facts that directly answer the requested measure. */
  directFactIds: string[];
  gap: string | null;
  visualOnly: boolean;
  completeness: Completeness;
  /** Weakest evidence status among the direct facts (null when no fact answers the point). */
  evidenceValidation: EvidenceValidation | null;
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
  /** Stage 4 cross-document relation of a two-fact conflict (set by the agent; never resolves the conflict). */
  relation?: Relation;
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
    provenance: FiProvenance & { validatorVersion: string };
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
  financialValidation: FiFinancialValidation;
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
  /** Stage 4 field-mapping decisions (set by the agent when a template applies; saved with the record). */
  mappingDecisions?: MappingDecision[];
  /** Stage 4 information completeness (separate from correctness) and per-fact provenance. */
  informationCompleteness?: CompletenessReport;
  provenance?: FactProvenance[];
  /** Stage 4 relations among facts that share a business concept (explanations only; nothing is preferred). */
  reconciliation?: FactRelation[];
  /** Stage 4 clarification plan: Admin queue first, grouped founder question drafts (never sent automatically). */
  clarificationPlan?: ClarificationPlan;
  /** Stage 5 independent re-verification of every proposed field against the original source text. */
  verifications?: ClaimVerification[];
  /** Admin-only extension records for information without an approved destination (never canonical fields). */
  extensions?: ExtensionRecord[];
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

/** A visual region is accepted only as normalised page coordinates; anything else is discarded (never guessed). */
function parseRegion(v: unknown): VisualRegion | null | 'invalid' {
  if (v === undefined || v === null) return null;
  if (!isObj(v)) return 'invalid';
  const [x, y, width, height] = [v.x, v.y, v.width, v.height].map(Number);
  const ok = [x, y, width, height].every((n) => Number.isFinite(n) && n >= 0 && n <= 1) && width > 0 && height > 0 && x + width <= 1 && y + height <= 1;
  return ok ? { x, y, width, height } : 'invalid';
}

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
  const trustedEntities = ctx.trustedEntities ?? [];
  const ambiguousIds = new Set<string>();
  /** Facts whose meaning only the founder can settle (review: requires_clarification). */
  const clarifyIds = new Set<string>();
  const ambiguitiesById = new Map<string, Ambiguity[]>();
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

    for (const key of UNTRUSTED_STATUS_KEYS) {
      if (key in f && f[key] !== undefined && f[key] !== null && f[key] !== false) {
        corrections.push({ path: `${path}.${key}`, from: f[key], to: null, reason: 'verification, review, approval, publication and entity identifiers are assigned by the server and Admins, never by the model' });
      }
    }

    const evidence: FiEvidence[] = [];
    const spans = new Map<FiEvidence, string>();
    const ocrUncertain = new Set<string>();
    arr(f.evidence).forEach((e, j) => {
      const ep = `${path}.evidence[${j}]`;
      if (!isObj(e)) return rejected.push({ path: ep, reason: tag('document', 'evidence is not an object') });
      const src = typeof e.sourceId === 'string' ? sources.get(e.sourceId) : undefined;
      if (!src) {
        const foreign = typeof e.sourceId === 'string' && ctx.sources.some((x) => x.id === e.sourceId);
        return rejected.push({ path: ep, reason: tag('document', foreign
          ? `sourceId ${String(e.sourceId)} belongs to a different venture; cross-venture evidence is refused (not an authorised source of this venture)`
          : `sourceId ${String(e.sourceId ?? '(missing)')} is not an authorised source of this venture`) });
      }
      const location = s(e.location, 120);
      const excerpt = s(e.excerpt, 1000);
      if (!location || !excerpt) return rejected.push({ path: ep, reason: tag(location ? 'quotation' : 'location', 'location and excerpt are required') });
      const documentVersion = src.sha256 && /^[0-9a-f]{64}$/.test(src.sha256)
        ? { sha256: src.sha256, basis: 'stored_content_hash' as const }
        : { sha256: createHash('sha256').update(src.text).digest('hex'), basis: 'computed_text_hash' as const };
      const vis = location.match(VISUAL_LOC);
      if (vis) {
        const label = vis[1].toLowerCase();
        const n = Number(vis[2]);
        const unit = src.units.find((u) => u.label === label && u.n === n);
        if (!unit) return rejected.push({ path: ep, reason: tag('location', `visual location ${label} ${n} does not exist in the source`) });
        if (!src.hasVisualAttachment || unit.unreadable || unit.status === 'not_selected' || unit.visualAvailable === false) return rejected.push({ path: ep, reason: tag('location', `${label} ${n} was not available for visual analysis`) });
        if (!VISUAL_EXCERPT.test(excerpt)) return rejected.push({ path: ep, reason: tag('quotation', 'visual evidence excerpt must begin with "Transcription" or "Visual summary"') });
        const region = parseRegion(e.visualRegion ?? e.region);
        if (region === 'invalid') corrections.push({ path: `${ep}.visualRegion`, from: e.visualRegion ?? e.region, to: null, reason: 'visual region must be {x, y, width, height} within [0, 1]; discarded' });
        evidence.push({
          sourceId: src.id, location, excerpt, sourceAuthor: sOrNull(e.sourceAuthor), support: 'visual_only', documentVersion, evidenceType: 'visual_transcription',
          visualRegion: region === 'invalid' ? null : region, checks: { document: 'pass', location: 'pass', quotation: 'not_applicable' },
        });
        return;
      }
      const ocrRef = location.match(/^ocr,?\s*(page|slide)\s+(\d+)$/i);
      if (ocrRef) {
        // Server-side local OCR transcript of an image-only page: the excerpt must be found in it; the region comes
        // from the OCR line coordinates, never from the model. Always unverified (Admin visual verification).
        const label = ocrRef[1].toLowerCase();
        const n = Number(ocrRef[2]);
        const unit = src.units.find((u) => u.label === label && u.n === n);
        if (!unit?.ocr) return rejected.push({ path: ep, reason: tag('location', `no local OCR transcript exists for ${label} ${n}`) });
        if (unit.status === 'not_selected') return rejected.push({ path: ep, reason: tag('location', `${label} ${n} was not selected for this run and cannot be cited`) });
        const ex = norm(excerpt);
        const lines = unit.ocr.lines.filter((l) => ex.includes(norm(l.text)) || norm(l.text).includes(ex));
        if (ex.length < 4 || !norm(unit.ocr.text.replace(/\n/g, ' ')).includes(ex)) return rejected.push({ path: ep, reason: tag('quotation', `excerpt not found in the OCR transcript of ${label} ${n}`) });
        const box = lines.length ? lines.map((l) => l.region).reduce((a, b) => {
          const x = Math.min(a.x, b.x); const y = Math.min(a.y, b.y);
          return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
        }) : null;
        if (lines.some((l) => l.uncertain)) ocrUncertain.add(excerpt);
        evidence.push({
          sourceId: src.id, location, excerpt, sourceAuthor: sOrNull(e.sourceAuthor), support: 'visual_only', documentVersion, evidenceType: 'ocr_transcription',
          visualRegion: box, checks: { document: 'pass', location: 'pass', quotation: 'pass' },
        });
        spans.set(evidence[evidence.length - 1], unit.ocr.text);
        return;
      }
      const unitRef = location.match(/^(page|slide)\s+(\d+)$/i);
      const unit = unitRef ? src.units.find((u) => u.label === unitRef[1].toLowerCase() && u.n === Number(unitRef[2])) : undefined;
      if (unit?.unreadable) return rejected.push({ path: ep, reason: tag('location', `${location} is marked unreadable and cannot support a fact; manual check required`) });
      if (unit?.status === 'not_selected') return rejected.push({ path: ep, reason: tag('location', `${location} was not selected for this run and cannot be cited`) });
      const span = resolveLocation(src.text, location);
      if ('error' in span) return rejected.push({ path: ep, reason: tag('location', span.error) });
      if (norm(excerpt).length < 4 || !norm(span.text).includes(norm(excerpt))) return rejected.push({ path: ep, reason: tag('quotation', `excerpt not found at ${location}`) });
      const ev: FiEvidence = {
        sourceId: src.id, location, excerpt, sourceAuthor: sOrNull(e.sourceAuthor), support: 'text_located', documentVersion, evidenceType: 'text_quote',
        visualRegion: null, checks: { document: 'pass', location: 'pass', quotation: 'pass' },
      };
      spans.set(ev, span.text);
      evidence.push(ev);
    });

    const inputFactIds = strArr(f.inputFactIds, 80);
    const formula = sOrNull(f.formula, 500);
    if (kind === 'calculation') {
      if (!formula || !inputFactIds.length) return rejected.push({ path, reason: `${id}: calculations require a formula and cited input facts` });
    } else if (!evidence.length) {
      return rejected.push({ path, reason: `${id}: no resolvable evidence (unsupported fact rejected)` });
    }

    // Quotations in a language the deterministic rules do not interpret are routed to Admin review (never accepted
    // automatically, never rejected only because English cue words are absent). The excerpt is kept verbatim.
    const languages = kind === 'calculation' ? [] : unsupportedLanguages(evidence.map((e) => e.excerpt).join(' '));
    const languageNote = `the quotation contains ${languages.join(' and ')} text, which the deterministic validator does not interpret (labels, negation, conditions, periods, scale words); the original-language evidence is preserved for Admin review`;
    // An English financial label in the quotation ("Our EBITDA ... ₹9 करोड़") is still read: the language rule never
    // rescues a figure whose English label names a different measure.
    const englishLabel = languages.length > 0 && evidence.some((e) => finCategory(e.excerpt) !== null);
    const cats = sensitiveCategories(subject, metric);
    const flags: string[] = [];
    for (const c of cats) {
      const rule = SENSITIVE.find((x) => x.cat === c)!;
      if (kind === 'calculation' && !rule.calculable) return rejected.push({ path, reason: `${id}: ${c} cannot be calculated or inferred` });
      if (kind !== 'calculation' && !evidence.some((e) => rule.cue.test(norm(e.excerpt)))) {
        if (languages.length && !englishLabel) continue; // classification is held at unable_to_verify below
        return rejected.push({ path, reason: `${id}: ${tag('classification', `${c} is not expressly stated in the cited excerpt (inference rejected)`)}` });
      }
    }
    const value = typeof f.value === 'number' && Number.isFinite(f.value) ? f.value : s(f.value, 500);
    const unit = sOrNull(f.unit, 60);
    const currency = sOrNull(f.currency, 10);
    const scale = sOrNull(f.scale, 30);
    const period = sOrNull(f.period, 60);
    const visualOnly = evidence.length > 0 && evidence.every((e) => e.support === 'visual_only');
    // Indic digits are read as ASCII digits for locating the numeral only; evidence excerpts are never altered.
    const quotes = evidence.map((e) => (languages.length ? asciiDigits(e.excerpt) : e.excerpt));
    const firstText = evidence.find((e) => e.support === 'text_located');
    const sourceKind = (firstText ?? evidence[0]) ? sources.get((firstText ?? evidence[0]).sourceId)!.kind : null;
    const founderAuthored = evidence.some((e) => (FOUNDER_AUTHORED_SOURCE_KINDS as readonly string[]).includes(sources.get(e.sourceId)!.kind));
    const entity = resolveEntity(subject, trustedEntities);
    let ambiguous = false;

    // D-G: deterministic support checks. A hard failure rejects the fact with the reason; uncertainty is kept and flagged.
    const checks: Record<FactCheck, CheckResult> = {
      value: { outcome: 'not_applicable', reason: null },
      entity: { outcome: 'not_applicable', reason: null },
      period: { outcome: 'not_applicable', reason: null },
      classification: { outcome: 'not_applicable', reason: null },
    };
    let normalized: NormalizedValue | null = null;
    let category: MetricCategory | null = null;
    const contextTexts = evidence.map((e) => spans.get(e)).filter((t): t is string => !!t);
    // Stage 2 financial analysis (exact arithmetic, currency evidence, frequency, period, clause-scoped semantics).
    const fa = analyseFigure({
      raw: rawText, value, scale, currency, unit, period, metric, subject, kind, quotes, contextTexts,
      subjectIsVenture: entity.resolution === 'trusted' || (founderAuthored && entity.resolution !== 'ambiguous_similar_name'),
    });
    const rank = (c: CheckResult) => ({ fail: 3, unable_to_verify: 2, pass: 1, not_applicable: 0 })[c.outcome];
    /**
     * Stage 2 only tightens a check. A Stage 2 pass replaces a Stage 1 failure only when a documented equivalence
     * (loss, zero words, signed figure) resolves exactly Stage 1's "value ... is not stated" failure for this same
     * value; every other Stage 1 failure (scale, currency, raw figure, percentage) is preserved.
     */
    const resolvable = (s1: CheckResult): boolean => {
      if (typeof value !== 'number' || s1.reason === null) return false;
      const sc = (scale ?? 'units').toLowerCase();
      if (fa.equivalence === 'figure_currency') return new RegExp(`^\\[D value\\] currency ${(currency ?? '').toUpperCase()} contradicts the quotation, which states (INR|USD|EUR|GBP)$`).test(s1.reason);
      if (fa.equivalence === 'range_scale') return s1.reason === tag('value', `value ${value} ${sc} does not match the quotation, which states ${value} units; correct the scale`);
      return [`value ${value} ${sc} is not stated in the cited quotation`, `value ${value}% is not stated in the cited quotation`].map((r) => tag('value', r)).includes(s1.reason);
    };
    const tighten = (s1: CheckResult, s2: CheckResult | null): CheckResult => {
      if (!s2) return s1;
      // A documented equivalence may replace only the exact Stage 1 failure it explains (with a pass or an abstention).
      if (s1.outcome === 'fail' && fa.equivalence && resolvable(s1) && s2.outcome !== 'fail') return s2;
      if (s2.outcome === 'pass') return s1;
      if (rank(s2) > rank(s1)) return s2;
      // Same severity: keep every independent reason (Stage 1 first), so a more specific Stage 2 reason is not lost.
      if (rank(s2) === rank(s1) && s1.outcome !== 'pass' && s2.reason && s2.reason !== s1.reason) return { outcome: s1.outcome, reason: [s1.reason, s2.reason].filter(Boolean).join('; ') };
      return s1;
    };
    if (kind === 'calculation') {
      checks.value = { outcome: 'unable_to_verify', reason: tag('value', 'calculation pending independent recomputation') };
    } else {
      const vs = checkValue({ raw: rawText, value, scale, currency, unit }, quotes);
      checks.value = tighten(vs.check, fa.value);
      normalized = vs.normalized;
      // Mixed evidence: native text quotes and OCR/visual transcriptions are never pooled to support a value. When
      // the value is found only in the OCR/visual excerpt, the fact stays unverified (Admin visual confirmation).
      const nativeQuotes = evidence.filter((e) => e.evidenceType === 'text_quote').map((e) => e.excerpt);
      if (nativeQuotes.length && nativeQuotes.length < quotes.length && checks.value.outcome === 'pass' && checkValue({ raw: rawText, value, scale, currency, unit }, nativeQuotes).check.outcome !== 'pass') {
        checks.value = { outcome: 'unable_to_verify', reason: tag('value', 'the value is stated only in OCR or visual-transcription evidence, not in the cited native text; Admin visual confirmation required') };
      }
      // Unsupported language: only the scale failure (the numeral is stated, the scale word is not in English) becomes
      // an abstention. A numeral that is absent still rejects the fact.
      if (languages.length && checks.value.outcome === 'fail' && typeof value === 'number' && checks.value.reason === tag('value', `value ${value} ${(scale ?? 'units').toLowerCase()} does not match the quotation, which states ${value} units; correct the scale`)) {
        checks.value = { outcome: 'unable_to_verify', reason: tag('value', `the figure ${value} is stated with a scale word in ${languages.join(' and ')} text; Admin to confirm the scale`) };
      }
      if (checks.value.outcome !== 'fail') {
        const numeric = typeof value === 'number';
        const cls = checkClassification(metric, vs, quotes);
        category = cls.category;
        // A located figure is classified from its own clause (Stage 2); otherwise the Stage 1 rule applies.
        const located = numeric && fa.financial.located !== null && fa.classification !== null;
        checks.classification = located ? fa.classification! : numeric || category ? cls.check : { outcome: 'not_applicable', reason: null };
        checks.period = fa.period ?? { outcome: 'not_applicable', reason: null };
        checks.entity = checkEntity(subject, entity, quotes, founderAuthored, trustedEntities);
        // OCR'd infographics place a label on its own line next to the figure ("150 ft." above "Road Frontage"). When a
        // cited OCR label line is directly adjacent to the figure's OCR line and names the claimed measure, a missing
        // in-line label is an abstention for Admin visual confirmation, never a pass.
        if (checks.classification.outcome === 'fail' && /gives no .+ label for this figure|not expressly stated/.test(checks.classification.reason ?? '')) {
          const label = ocrAdjacentLabel(evidence, metric);
          if (label) checks.classification = { outcome: 'unable_to_verify', reason: tag('classification', `the label "${label}" is a separate OCR line adjacent to the figure; the association rests on page layout only; Admin to confirm against the page image`) };
        }
        if (languages.length) {
          const c = checks.classification;
          const why = tag('classification', languageNote);
          if (c.outcome === 'pass' || c.outcome === 'not_applicable') checks.classification = { outcome: 'unable_to_verify', reason: why };
          else if (c.outcome === 'unable_to_verify' || (!englishLabel && /not expressly stated|the quotation does not describe an? /.test(c.reason ?? ''))) checks.classification = { outcome: 'unable_to_verify', reason: [c.reason, why].filter(Boolean).join('; ') };
        }
      }
    }
    const hard = (Object.keys(checks) as FactCheck[]).filter((k) => checks[k].outcome === 'fail');
    if (hard.length) return rejected.push({ path, reason: `${id}: unsupported fact rejected: ${hard.map((k) => checks[k].reason).join('; ')}` });

    // Kind consistency (G): an amount being sought is a proposal, never an existing actual or a received amount.
    if (kind === 'claimed_actual' && (category === 'funding_requested' || (category !== null && proposalWording(quotes)))) {
      flags.push('terms ambiguity: an amount being sought or proposed was extracted as an existing actual');
      corrections.push({ path: `${path}.kind`, from: 'claimed_actual', to: 'proposal', reason: 'proposal wording; not treated as an existing figure' });
      kind = 'proposal';
      ambiguous = true;
    }
    if (category === 'funding_received' && (kind === 'proposal' || kind === 'forecast')) {
      flags.push('terms ambiguity: a received amount was extracted as a proposal or forecast');
      ambiguous = true;
    }
    // Forward-looking wording is judged in the figure's own clause when the figure is located ("projected revenue is
    // ₹42 crore, while historical revenue was ₹30 crore" leaves the ₹30 crore historical); otherwise excerpt-wide.
    const labelledActual = fa.ambiguities.some((a) => a.issueType === 'label ambiguity');
    const forward = fa.forwardInClause ?? evidence.some((e) => PROJECTION_CUES.test(norm(e.excerpt)));
    for (const a of fa.ambiguities) {
      flags.push(`${a.issueType}: ${a.text}`);
      ambiguous = true;
      if (a.clarify) clarifyIds.add(id);
    }
    if (ocrUncertain.size) {
      flags.push('OCR uncertainty: the cited OCR lines contain characters typical of misreads; Admin to verify against the page image');
      ambiguous = true;
    }
    if (evidence.some((e) => e.evidenceType === 'ocr_transcription')) flags.push('OCR evidence: local OCR transcription of an image-only page; unverified, Admin visual verification required');
    if (kind === 'claimed_actual' && !labelledActual && forward) {
      // A projection is never stored as a historical actual: reclassify and raise a timing ambiguity.
      flags.push('timing ambiguity: excerpt contains forward-looking wording for a claimed actual');
      corrections.push({ path: `${path}.kind`, from: 'claimed_actual', to: 'forecast', reason: 'forward-looking wording; not treated as historical' });
      kind = 'forecast';
    }
    if (languages.length) {
      flags.push(`unsupported language: ${languageNote}`);
      ambiguous = true;
    }
    if (entity.resolution === 'ambiguous_similar_name') ambiguous = true;
    if (entity.note) flags.push(`entity: ${entity.note}`);
    if (visualOnly) flags.push('visual-only evidence: unverified transcription/summary');
    const reasons = (Object.keys(checks) as FactCheck[]).map((k) => checks[k].reason).filter((x): x is string => !!x);
    factIds.add(id);
    facts.push({
      id, subject, metric, raw: rawText, value, unit, currency, scale, period, kind, evidence, formula, inputFactIds, sensitiveCategories: cats, visualOnly,
      independentlyVerified: false, flags,
      metricCategory: category,
      entity,
      normalized,
      periodInfo: periodInfo(period, kind),
      extractionMethod: kind === 'calculation' ? 'model_calculation' : visualOnly ? 'model_visual_transcription' : 'model_text_extraction',
      validation: { method: 'deterministic_rules', validatorVersion: EVIDENCE_VALIDATOR_VERSION, checks, result: 'supported', reasons },
      // Provisional; finalised after conflicts are known.
      statuses: { completeness: 'provided', evidenceValidation: 'supported', verification: 'unverified', review: 'pending', origin: originOf(kind, visualOnly, sourceKind) },
      financial: { ...fa.financial, nature: kind === 'calculation' ? 'derived' : fa.financial.nature === 'unknown' ? 'unknown' : natureOfKind(kind, fa.financial.nature) },
      calculation: null,
    });
    if (fa.ambiguities.length) ambiguitiesById.set(id, fa.ambiguities);
    if (ambiguous) ambiguousIds.add(id);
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

  // Ambiguities found by the financial rules become explicit issues for the founder or Admin (never silently resolved).
  for (const [fid, list] of ambiguitiesById) for (const a of list) {
    if (!factIds.has(fid)) continue;
    conflicts.push({ factIds: [fid], issueType: a.issueType, issue: `${a.issueType}: ${fid} ${a.text}`, resolutionNeeded: a.clarify ? 'Founder clarification required: confirm what the figure measures, whether it is actual or projected, and its period.' : 'Admin to confirm the terms before relying on the figure.' });
  }

  // Deterministic conflict detection (Stage 2). Two figures contradict only when venture/entity, measure, currency,
  // unit, period, frequency, actual/projected nature, scope, scenario and reporting basis all coincide. A missing
  // period never establishes a shared period; projections and proposals that differ are possible updates, not
  // contradictions. Every value is preserved.
  const measureKey = (f: FiFact) => {
    const fin = f.financial!;
    return [f.entity.key, fin.category, fin.currency.declared ?? fin.currency.stated ?? 'unstated', fin.percent ? '%' : norm(f.unit ?? ''), fin.frequency.stated ?? fin.frequency.declared ?? 'unstated', fin.nature, fin.scope, fin.scenario ?? '', fin.basis].join('|');
  };
  const comparable = facts.filter((f) => f.kind !== 'calculation' && f.financial?.category && f.financial.baseAmount !== null && f.financial.located);
  const byMeasure = new Map<string, FiFact[]>();
  for (const f of comparable) {
    const key = `${measureKey(f)}|${f.financial!.period.key ?? '∅'}`;
    byMeasure.set(key, [...(byMeasure.get(key) ?? []), f]);
  }
  const amountOf = (f: FiFact) => `${f.financial!.baseAmount}${f.financial!.baseAmountMax ? `-${f.financial!.baseAmountMax}` : ''}`;
  const sameSentenceSequence = (g: FiFact[]) => g.every((f) => f.financial!.role) && uniq(g.map((f) => f.financial!.located!.sentence)).length === 1;
  for (const group of byMeasure.values()) {
    if (uniq(group.map(amountOf)).length < 2 || sameSentenceSequence(group)) continue;
    const ids = group.map((f) => f.id);
    const f0 = group[0];
    const label = f0.financial!.category!.replace(/_/g, ' ');
    const stated = group.map((f) => f.raw).join(' and ');
    if (f0.financial!.period.key === null) {
      conflicts.push({ factIds: ids, issueType: 'timing ambiguity', issue: `timing ambiguity: ${label} for ${f0.subject} is stated as ${stated} with no period; they may be different periods or an updated figure`, resolutionNeeded: 'Confirm the period of each figure; both values are preserved until then.' });
      ids.forEach((x) => clarifyIds.add(x));
      ids.forEach((x) => ambiguousIds.add(x));
      corrections.push({ path: 'conflicts', from: null, to: ids, reason: 'server found different amounts for one measure with no stated period (not treated as a contradiction)' });
      continue;
    }
    if (f0.financial!.nature !== 'actual') {
      conflicts.push({ factIds: ids, issueType: 'timing ambiguity', issue: `timing ambiguity: ${f0.financial!.nature} ${label} for ${f0.subject} (${f0.period}) is stated as ${stated}; possibly an updated estimate`, resolutionNeeded: 'Confirm which estimate is current; earlier values are preserved.' });
      ids.forEach((x) => clarifyIds.add(x));
      ids.forEach((x) => ambiguousIds.add(x));
      corrections.push({ path: 'conflicts', from: null, to: ids, reason: 'server found differing projected or proposed amounts (possible update, not a contradiction)' });
      continue;
    }
    if (conflicts.some((c) => c.issueType === 'contradiction' && ids.every((x) => c.factIds.includes(x)))) continue;
    conflicts.push({
      factIds: ids,
      issueType: 'contradiction',
      issue: `contradiction: ${label} for ${f0.subject}${f0.period ? ` (${f0.period})` : ''} is stated as ${stated}`,
      resolutionNeeded: 'Confirm which figure is correct, for which period, and from which document.',
    });
    corrections.push({ path: 'conflicts', from: null, to: ids, reason: 'server detected different amounts for the same measure, entity, currency, unit, period, frequency, nature, scope, scenario and basis' });
  }

  // Final, independent statuses (never taken from the model).
  const contradicted = new Set(conflicts.filter((c) => c.issueType === 'contradiction').flatMap((c) => c.factIds));
  for (const f of facts) {
    const statuses = deriveFactStatuses({
      checks: Object.values(f.validation.checks).map((c) => c.outcome),
      ambiguous: ambiguousIds.has(f.id),
      conflicting: contradicted.has(f.id),
      visualOnly: f.visualOnly,
      calculation: f.kind === 'calculation',
      entityResolved: f.entity.resolution === 'trusted',
      origin: f.statuses.origin,
    });
    f.statuses = statuses;
    f.validation.result = statuses.evidenceValidation;
    if (f.visualOnly && !f.validation.reasons.some((r) => r.includes('visual'))) f.validation.reasons.push('visual-only evidence is a model transcription and cannot be source-confirmed');
    if (ambiguousIds.has(f.id)) f.validation.reasons.push(...f.flags.filter((x) => /ambiguity|resembles|uncertainty/.test(x)));
    if (contradicted.has(f.id)) f.validation.reasons.push('the figure conflicts with another accepted fact; founder clarification required');
    if (clarifyIds.has(f.id) && f.statuses.evidenceValidation !== 'supported' && f.statuses.evidenceValidation !== 'unsupported') f.statuses.review = 'requires_clarification';
  }

  // ----- Stage 2: reconciliations over accepted figures (before calculations, so a downgraded input downgrades
  // every calculation that depends on it) -----
  const reconFacts: ReconFact[] = facts.filter((f) => f.kind !== 'calculation' && f.financial && f.financial.baseAmount !== null).map((f) => {
    const sc = (f.scale ?? 'units').toLowerCase();
    return {
      id: f.id, category: f.financial!.category, allocation: f.financial!.allocation, base: Dec.parse(f.financial!.baseAmount!), numberText: f.financial!.numberText ?? String(f.value),
      scaleMultiplier: isFinScale(sc) ? FIN_SCALE[sc] : new Dec(1n), percent: f.financial!.percent, currency: f.financial!.currency.stated, // evidenced in the source only; the model's currency field is not proof
      frequency: f.financial!.frequency.stated ?? f.financial!.frequency.declared, periodKey: f.financial!.period.key, kind: f.kind, status: f.statuses.evidenceValidation,
      qualifier: f.financial!.qualifier === 'not_applicable' ? 'exact' : f.financial!.qualifier, entityKey: f.entity.key, role: f.financial!.role, scope: f.financial!.scope, scenario: f.financial!.scenario,
    };
  });
  const reconciliations = reconcile(reconFacts);
  for (const r of reconciliations.filter((x) => x.status === 'inconsistent' || x.status === 'requires_review')) {
    conflicts.push({ factIds: r.factIds, issueType: r.status === 'inconsistent' ? 'contradiction' : 'terms ambiguity', issue: `${r.status === 'inconsistent' ? 'contradiction' : 'terms ambiguity'}: ${r.check.replace(/_/g, ' ')} reconciliation ${r.status}: ${r.reason}`, resolutionNeeded: 'Founder to confirm the figures and how they relate.' });
    for (const fid of r.factIds) {
      const f = factById.get(fid);
      if (!f || f.statuses.evidenceValidation === 'unsupported') continue;
      if (r.status === 'inconsistent') f.statuses.evidenceValidation = 'conflicting';
      f.statuses.verification = 'unverified';
      f.statuses.review = 'requires_clarification';
      f.validation.result = f.statuses.evidenceValidation;
      f.validation.reasons.push(`${r.check.replace(/_/g, ' ')} reconciliation ${r.status}: ${r.reason}`);
    }
  }

  // ----- Stage 2: independent recomputation of calculations (dependency order; cycles and mismatches rejected) -----
  const calcIds = new Map(facts.filter((f) => f.kind === 'calculation').map((f) => [f.id, f.inputFactIds]));
  const dropFact = (fid: string, reason: string) => {
    const i = facts.findIndex((x) => x.id === fid);
    if (i < 0) return;
    rejected.push({ path: `fact ${fid}`, reason });
    facts.splice(i, 1);
    factIds.delete(fid);
    factById.delete(fid);
  };
  for (const fid of circularIds(calcIds)) dropFact(fid, `${fid}: ${tag('value', 'circular calculation: the formula depends on its own result')}`);
  const calcResults: FiFinancialValidation['calculations'] = [];
  const done = new Set<string>();
  const baseOf = (f: FiFact): Dec | null => {
    if (f.financial?.baseAmount) return Dec.parse(f.financial.baseAmount);
    if (typeof f.value !== 'number') return null;
    const sc = (f.scale ?? 'units').toLowerCase();
    return isFinScale(sc) ? Dec.of(f.value).mul(FIN_SCALE[sc]) : null;
  };
  const isPct = (u: string | null) => !!u && /^(%|percent|per ?cent|pct)$/i.test(u.trim());
  for (let progress = true; progress;) {
    progress = false;
    for (const f of [...facts]) {
      if (f.kind !== 'calculation' || done.has(f.id)) continue;
      const inputs = f.inputFactIds.map((x) => factById.get(x));
      if (inputs.some((x) => !x)) { done.add(f.id); progress = true; dropFact(f.id, `${f.id}: calculation input facts do not resolve`); continue; }
      if (inputs.some((x) => x!.kind === 'calculation' && !done.has(x!.id))) continue;
      done.add(f.id);
      progress = true;
      const calcInputs: CalcInput[] = inputs.map((x) => ({
        id: x!.id, base: baseOf(x!), percent: isPct(x!.unit), currency: x!.financial?.currency.stated ?? null, unit: x!.unit,
        entityKey: x!.entity.key, scope: x!.financial?.scope ?? 'unknown', scenario: x!.financial?.scenario ?? null, periodKey: x!.financial?.period.key ?? null,
        period: x!.period, frequency: x!.financial?.frequency.stated ?? x!.financial?.frequency.declared ?? null,
        evidence: x!.evidence.map((e) => ({ sourceId: e.sourceId, location: e.location })), status: x!.statuses.evidenceValidation,
        qualifier: x!.financial?.qualifier === 'not_applicable' || !x!.financial ? 'exact' : x!.financial.qualifier, kind: x!.kind,
      }));
      const sc = (f.scale ?? 'units').toLowerCase();
      const rec = recompute(f.formula!, calcInputs, {
        value: typeof f.value === 'number' ? f.value : null, scaleMultiplier: isFinScale(sc) ? FIN_SCALE[sc] : new Dec(1n), percent: isPct(f.unit),
        currency: f.currency?.toUpperCase() ?? null, unit: f.unit, period: f.period, entityKey: f.entity.key,
      });
      // A matched calculation carries its inputs' evidenced currency forward (never the model's unproven field).
      const inCur = [...new Set(calcInputs.filter((x) => !x.percent).map((x) => x.currency))];
      if (f.financial) f.financial.currency.stated = rec.result === 'match' && inCur.length === 1 && inCur[0] ? (inCur[0] as FiFinancial['currency']['stated']) : null;
      if (f.financial) f.financial.scope = calcInputs.every((x) => x.scope === 'venture') ? 'venture' : 'unknown';
      // Annualisation is only ever a labelled derivation.
      if (/\b12\b/.test(f.formula!) && calcInputs.some((x) => x.frequency === 'monthly')) {
        rec.assumptions.push(ANNUALISATION_ASSUMPTION);
        f.flags.push(`derived annualisation: ${ANNUALISATION_ASSUMPTION}`);
        if (f.financial) { f.financial.basis = 'derived'; f.financial.frequency.stated = 'run_rate'; }
      }
      if (declaredFrequency(f.metric, f.period, f.unit) === 'annual' && calcInputs.some((x) => x.frequency === 'monthly') && !/run.?rate|annuali[sz]ed|derived/i.test(f.metric)) {
        rec.result = 'invalid';
        rec.reason = 'a monthly figure was converted into annual revenue; annualisation must be labelled as a derived run-rate, never as reported annual revenue';
      }
      f.calculation = rec;
      calcResults.push({ factId: f.id, result: rec.result, reason: rec.reason });
      if (rec.result === 'mismatch' || rec.result === 'invalid') {
        dropFact(f.id, `${f.id}: ${tag('value', `calculation rejected: ${rec.reason}`)}`);
        continue;
      }
      f.validation.checks.value = rec.result === 'match' ? { outcome: 'pass', reason: null } : { outcome: 'unable_to_verify', reason: tag('value', rec.reason ?? 'calculation could not be recomputed') };
      f.validation.reasons = (Object.keys(f.validation.checks) as FactCheck[]).map((k) => f.validation.checks[k].reason).filter((x): x is string => !!x);
      if (rec.assumptions.length) f.validation.reasons.push(...rec.assumptions.map((a) => `assumption: ${a}`));
      f.statuses = deriveFactStatuses({
        checks: Object.values(f.validation.checks).map((c) => c.outcome), ambiguous: ambiguousIds.has(f.id), conflicting: contradicted.has(f.id),
        visualOnly: false, calculation: rec.result !== 'match', entityResolved: f.entity.resolution === 'trusted', origin: f.statuses.origin,
      });
      // A recomputed calculation is derived, never source-confirmed.
      f.statuses.verification = 'unverified';
      f.validation.result = f.statuses.evidenceValidation;
    }
  }
  for (const f of [...facts]) if (f.kind === 'calculation' && !done.has(f.id)) dropFact(f.id, `${f.id}: calculation inputs could not be resolved in dependency order`);
  // Conflicts that referenced a rejected calculation keep only accepted facts.
  for (let i = conflicts.length - 1; i >= 0; i -= 1) {
    conflicts[i].factIds = conflicts[i].factIds.filter((x) => factIds.has(x));
    if (!conflicts[i].factIds.length || (conflicts[i].issueType === 'contradiction' && conflicts[i].factIds.length < 2)) conflicts.splice(i, 1);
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

  // "Unreadable" completeness is used only when nothing selected could be read at all; otherwise a gap is "missing".
  const selectedUnits = [...sources.values()].flatMap((x) => x.units.filter((u) => u.status !== 'not_selected'));
  const missingCompleteness: Completeness = sources.size > 0 && selectedUnits.length > 0 && selectedUnits.every((u) => u.unreadable) ? 'unreadable' : 'missing';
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
      if (!p) return { index: pi + 1, name, status: 'missing', directFactIds: [], gap: 'Not assessed by the model; Admin to review.', visualOnly: false, completeness: missingCompleteness, evidenceValidation: null };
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
      const completeness: Completeness = status === 'missing' ? missingCompleteness : status === 'partial' ? 'partial' : 'provided';
      const evidenceValidation = status === 'conflicting' ? 'conflicting' : weakest(direct.map((x) => factById.get(x)!.statuses.evidenceValidation));
      return { index: pi + 1, name, status, directFactIds: direct, gap, visualOnly, completeness, evidenceValidation };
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
  // Document extraction limitations are reported separately and never silently dropped.
  for (const src of sources.values()) for (const u of src.units) {
    if (u.status === 'not_selected') continue;
    if (u.ocr) followUp.push(`Extraction: ${src.fileName} ${u.label} ${u.n} is image-only text transcribed by local OCR (${u.ocr.engine}, ${u.ocr.lines.length} lines${u.ocr.lines.some((l) => l.uncertain) ? ', some uncertain' : ''}); unverified, Admin visual verification required.`);
    for (const g of u.glyphWarnings ?? []) followUp.push(`Extraction: ${src.fileName} ${u.label} ${u.n}: ${g}.`);
  }
  if (!ctx.template) followUp.push('No active questionnaire matches this venture; answers left empty and all facts kept unmapped. Admin routing required.');
  if (blockers.length) followUp.push(`Do not save: ${blockers.join('; ')}.`);

  return {
    ok: true,
    value: {
      run: {
        ventureId: ctx.ventureId, templateKey, coverage, access: 'admin_only', review: 'pending', persistable: blockers.length === 0, blockers,
        provenance: {
          provider: ctx.provenance?.provider ?? null,
          model: ctx.provenance?.model ?? null,
          promptVersion: ctx.provenance?.promptVersion ?? null,
          promptSha256: ctx.provenance?.promptSha256 ?? null,
          extractedAt: ctx.provenance?.extractedAt ?? null,
          validatorVersion: EVIDENCE_VALIDATOR_VERSION,
        },
      },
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
      financialValidation: { validatorVersion: FINANCIAL_VALIDATOR_VERSION, reconciliations, calculations: calcResults },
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

/** The text of a cited OCR line directly adjacent to the cited OCR figure line that names the claimed metric, or null. */
function ocrAdjacentLabel(evidence: FiEvidence[], metric: string): string | null {
  const ocr = evidence.filter((e) => e.evidenceType === 'ocr_transcription' && e.visualRegion);
  if (ocr.length < 2 || ocr.length !== evidence.length) return null;
  const words = (t: string) => norm(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const want = words(metric);
  for (const fig of ocr.filter((e) => /\d/.test(e.excerpt))) {
    const a = fig.visualRegion!;
    for (const lab of ocr) {
      if (lab === fig || /\d/.test(lab.excerpt)) continue;
      const have = words(lab.excerpt);
      if (!want.length || !have.length || !want.every((w) => have.includes(w))) continue;
      const b = lab.visualRegion!;
      const overlap = b.x < a.x + a.width && a.x < b.x + b.width;
      const gap = b.y >= a.y ? b.y - (a.y + a.height) : a.y - (b.y + b.height);
      if (overlap && gap <= 2 * Math.max(a.height, b.height)) return lab.excerpt;
    }
  }
  return null;
}

function natureOfKind(kind: FactKind, analysed: FiFinancial['nature']): FiFinancial['nature'] {
  if (kind === 'forecast') return analysed === 'estimated' ? 'estimated' : 'projected';
  return kind === 'claimed_actual' ? 'actual' : kind === 'proposal' ? 'proposed' : kind === 'calculation' ? 'derived' : 'not_applicable';
}

const EVIDENCE_RANK: Record<EvidenceValidation, number> = { unsupported: 0, conflicting: 1, ambiguous: 2, unable_to_verify: 3, supported: 4 };
function weakest(xs: EvidenceValidation[]): EvidenceValidation | null {
  return xs.length ? xs.reduce((a, b) => (EVIDENCE_RANK[b] < EVIDENCE_RANK[a] ? b : a)) : null;
}

// ---------- per-fact evidence records ----------

/** One flat, complete record per extracted fact: everything needed to trace and re-check the value. */
export interface FactEvidenceRecord {
  factId: string;
  ventureId: string | null;
  runId: string | null;
  legacy: boolean;
  entity: { id: string | null; key: string; description: string; type: string; resolution: string };
  metric: string;
  metricCategory: string | null;
  kind: string;
  originalValue: string;
  normalizedValue: NormalizedValue | null;
  originalUnit: string | null;
  originalCurrency: string | null;
  originalScale: string | null;
  period: PeriodInfo;
  extractionMethod: string;
  evidence: Array<{
    documentId: string;
    documentVersion: { sha256: string; basis: string } | null;
    location: string;
    quotation: string;
    evidenceType: string;
    visualRegion: VisualRegion | null;
  }>;
  validation: { method: string; validatorVersion: string; result: EvidenceValidation; checks: Record<string, CheckResult>; failureReasons: string[] };
  statuses: { completeness: Completeness; evidenceValidation: EvidenceValidation; verification: Verification; review: ReviewStatus; origin: Origin };
  provenance: { provider: string | null; model: string | null; promptVersion: string | null; promptSha256: string | null; validatorVersion: string; extractedAt: string | null };
}

/**
 * Composes the full record for every fact of a stored or fresh FI output. Outputs validated before the evidence model
 * (no run.provenance.validatorVersion) are reported as legacy: never supported, never source-confirmed, Admin review.
 */
export function factEvidenceRecords(output: unknown, runId: string | null = null): FactEvidenceRecord[] {
  if (!isObj(output) || !Array.isArray(output.facts)) return [];
  const run = isObj(output.run) ? output.run : {};
  const prov = isObj(run.provenance) ? run.provenance : null;
  const legacy = !prov || typeof prov.validatorVersion !== 'string';
  const provenance = {
    provider: (prov?.provider as string | null) ?? null,
    model: (prov?.model as string | null) ?? null,
    promptVersion: (prov?.promptVersion as string | null) ?? null,
    promptSha256: (prov?.promptSha256 as string | null) ?? null,
    validatorVersion: legacy ? LEGACY_VALIDATOR_VERSION : String(prov!.validatorVersion),
    extractedAt: (prov?.extractedAt as string | null) ?? null,
  };
  return (output.facts as Array<Record<string, any>>).map((f) => {
    const evidence = (Array.isArray(f.evidence) ? f.evidence : []).map((e: Record<string, any>) => ({
      documentId: String(e.sourceId),
      documentVersion: e.documentVersion ?? null,
      location: String(e.location),
      quotation: String(e.excerpt),
      evidenceType: e.evidenceType ?? (e.support === 'visual_only' ? 'visual_transcription' : 'text_quote'),
      visualRegion: e.visualRegion ?? null,
    }));
    const base = {
      factId: String(f.id), ventureId: (run.ventureId as string | null) ?? null, runId, metric: String(f.metric ?? ''), kind: String(f.kind),
      originalValue: String(f.raw), originalUnit: f.unit ?? null, originalCurrency: f.currency ?? null, originalScale: f.scale ?? null, evidence, provenance,
    };
    if (legacy || !f.validation || !f.statuses || !f.entity) {
      const reason = `legacy assessment: validated before ${EVIDENCE_VALIDATOR_VERSION}; value, entity, period and classification support were never checked`;
      return {
        ...base, legacy: true,
        entity: { id: null, key: `unresolved:${norm(String(f.subject ?? ''))}`, description: String(f.subject ?? ''), type: 'unknown', resolution: 'unresolved' },
        metricCategory: null, normalizedValue: null, period: periodInfo(f.period ?? null, String(f.kind)),
        extractionMethod: f.kind === 'calculation' ? 'model_calculation' : f.visualOnly ? 'model_visual_transcription' : 'model_text_extraction',
        validation: { method: 'none', validatorVersion: LEGACY_VALIDATOR_VERSION, result: 'unable_to_verify' as const, checks: {}, failureReasons: [reason] },
        statuses: { completeness: 'provided' as const, evidenceValidation: 'unable_to_verify' as const, verification: 'unverified' as const, review: 'requires_admin_review' as const, origin: (f.kind === 'calculation' ? 'derived_calculation' : f.visualOnly ? 'ai_interpretation' : 'uploaded_document') as Origin },
      };
    }
    return {
      ...base, legacy: false,
      entity: { id: f.entity.id, key: f.entity.key, description: f.entity.description, type: f.entity.type, resolution: f.entity.resolution },
      metricCategory: f.metricCategory ?? null, normalizedValue: f.normalized ?? null, period: f.periodInfo, extractionMethod: f.extractionMethod,
      validation: { method: f.validation.method, validatorVersion: f.validation.validatorVersion, result: f.validation.result, checks: f.validation.checks, failureReasons: f.validation.reasons },
      statuses: f.statuses,
    };
  });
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

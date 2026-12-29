// Server-side template registry. Reuses the frontend template modules as the single source of truth and
// validates them against the canonical field schema at load time.
import {
  DEFAULT_MEETING_TEMPLATES,
  FILM_V2_9Q_TEMPLATE,
  GENERAL_ENTERPRISE_V2_TEMPLATE,
  REAL_ESTATE_V2_9Q_TEMPLATE,
} from '../../src/portal/data/meetingTemplates.ts';
import { MANUFACTURING_40Q_TEMPLATE } from '../../src/portal/data/manufacturingTemplate.ts';
import type {
  ConditionalArrangementGroup,
  MeetingTemplate,
  TemplateQuestion,
} from '../../src/portal/types/templates.ts';
import { isKnownFieldPath } from './fieldSchema.ts';

/**
 * active  – current template, usable for new extraction
 * staged  – imported and validated but NOT activated (selectable only after explicit approval)
 * legacy  – retained only to validate/read drafts produced by earlier template versions
 */
export type TemplateStatus = 'active' | 'staged' | 'legacy';

export const VALID_INDUSTRIES = new Set([
  'Film Production',
  'Manufacturing',
  'Real Estate',
  'Technology Startups',
  'Construction & Building Development',
  'General Enterprise',
]);

export const EXPECTED_QUESTION_COUNTS: Record<string, number> = {
  'TPL-V2-MFG-40@1': 40,
  'TPL-V2-FILM-40@2': 40,
  'TPL-V2-CONST@2': 40,
};

/** Templates whose canonical paths must all exist in the field schema (load fails otherwise). */
const STRICT_PATH_TEMPLATES = new Set(['TPL-V2-MFG-40@1']);

const STATUS: Record<string, TemplateStatus> = {
  'TPL-V2-MFG-40@1': 'staged',
  'TPL-V2-FILM-40@2': 'active',
  'TPL-V2-CONST@2': 'active',
};

export interface RegisteredTemplate {
  key: string;
  status: TemplateStatus;
  template: MeetingTemplate;
  /** Core + conditional questions by ID (conditional ones are filtered per venture by applicableQuestions). */
  questionsById: Map<string, TemplateQuestion>;
  /** Template paths that are not in the field schema (legacy/existing templates only; claims on them are rejected). */
  unknownPaths: string[];
}

export class TemplateRegistryError extends Error {}

export function buildRegistry(templates: MeetingTemplate[]): Map<string, RegisteredTemplate> {
  const registry = new Map<string, RegisteredTemplate>();
  for (const t of templates) {
    const key = `${t.id}@${t.version}`;
    if (registry.has(key)) continue; // same object exported under two names
    if (!Number.isInteger(t.version) || t.version < 1) throw new TemplateRegistryError(`${t.id}: invalid version ${t.version}`);
    if (!VALID_INDUSTRIES.has(String(t.applicableIndustry))) {
      throw new TemplateRegistryError(`${key}: unknown industry "${t.applicableIndustry}"`);
    }
    const all = [...t.questions, ...(t.conditionalQuestions ?? [])];
    const byId = new Map<string, TemplateQuestion>();
    for (const q of all) {
      if (byId.has(q.questionId)) throw new TemplateRegistryError(`${key}: duplicate questionId ${q.questionId}`);
      byId.set(q.questionId, q);
    }
    for (const q of t.questions) {
      if (q.templateId !== t.id || q.templateVersion !== t.version) {
        throw new TemplateRegistryError(`${key}: question ${q.questionId} declares ${q.templateId}@${q.templateVersion}`);
      }
    }
    const expected = EXPECTED_QUESTION_COUNTS[key];
    if (expected !== undefined && t.questions.length !== expected) {
      throw new TemplateRegistryError(`${key}: expected ${expected} questions, found ${t.questions.length}`);
    }
    const unknownPaths = [...new Set(all.flatMap((q) => q.canonicalFieldPaths).filter((p) => !isKnownFieldPath(p)))];
    if (STRICT_PATH_TEMPLATES.has(key) && unknownPaths.length) {
      throw new TemplateRegistryError(`${key}: unknown canonical paths ${unknownPaths.join(', ')}`);
    }
    registry.set(key, { key, status: STATUS[key] ?? 'legacy', template: t, questionsById: byId, unknownPaths });
  }
  return registry;
}

const REGISTRY = buildRegistry([
  ...DEFAULT_MEETING_TEMPLATES,
  FILM_V2_9Q_TEMPLATE,
  REAL_ESTATE_V2_9Q_TEMPLATE,
  GENERAL_ENTERPRISE_V2_TEMPLATE,
  MANUFACTURING_40Q_TEMPLATE,
]);

export function getRegisteredTemplate(templateId: string, version: number): RegisteredTemplate | null {
  return REGISTRY.get(`${templateId}@${version}`) ?? null;
}

export function listRegisteredTemplates(): Array<{ key: string; status: TemplateStatus; questionCount: number; unknownPaths: number }> {
  return [...REGISTRY.values()].map((r) => ({
    key: r.key,
    status: r.status,
    questionCount: r.template.questions.length,
    unknownPaths: r.unknownPaths.length,
  }));
}

export function allRegisteredTemplates(): RegisteredTemplate[] {
  return [...REGISTRY.values()];
}

/** Per-question canonical paths that the backend field schema does not define (read-only report). */
export interface MappingGapSection {
  questionCount: number;
  /** Question IDs with at least one unsupported path. */
  affectedQuestionIds: string[];
  /** Distinct unsupported backend field paths in this section. */
  uniqueUnsupportedFields: string[];
  /** Question-to-path occurrences (a path used by two questions counts twice). */
  occurrences: number;
  questions: Array<{ number: number | null; questionId: string; arrangement: string | null; unsupportedPaths: string[] }>;
}
export interface MappingGapReport {
  key: string;
  status: TemplateStatus;
  /** The template's original (core) questions. */
  original: MappingGapSection;
  /** Conditional arrangement questions, reported separately. */
  conditional: MappingGapSection;
  /** Distinct unsupported fields across both sections. */
  uniqueUnsupportedFields: string[];
  totalUnsupported: number;
}

function gapSection(qs: TemplateQuestion[], conditional: boolean): MappingGapSection {
  const questions = qs
    .map((q, i) => ({
      number: conditional ? null : (q.questionNumber ?? i + 1),
      questionId: q.questionId,
      arrangement: conditional ? String(q.applicableArrangement ?? 'ALL') : null,
      unsupportedPaths: q.canonicalFieldPaths.filter((p) => !isKnownFieldPath(p)),
    }))
    .filter((q) => q.unsupportedPaths.length > 0);
  return {
    questionCount: qs.length,
    affectedQuestionIds: questions.map((q) => q.questionId),
    uniqueUnsupportedFields: [...new Set(questions.flatMap((q) => q.unsupportedPaths))].sort(),
    occurrences: questions.reduce((s, q) => s + q.unsupportedPaths.length, 0),
    questions,
  };
}

/** Unsupported backend paths, original questions and conditional arrangement questions reported separately. */
export function mappingGapReport(reg: RegisteredTemplate): MappingGapReport {
  const original = gapSection(reg.template.questions, false);
  const conditional = gapSection(reg.template.conditionalQuestions ?? [], true);
  const uniqueUnsupportedFields = [...new Set([...original.uniqueUnsupportedFields, ...conditional.uniqueUnsupportedFields])].sort();
  return { key: reg.key, status: reg.status, original, conditional, uniqueUnsupportedFields, totalUnsupported: uniqueUnsupportedFields.length };
}

/** Core questions plus only those conditional questions applicable to the venture's arrangement groups. */
export function applicableQuestions(
  reg: RegisteredTemplate,
  arrangementGroups: ConditionalArrangementGroup[],
): Map<string, TemplateQuestion> {
  const groups = new Set<ConditionalArrangementGroup>(['ALL', ...arrangementGroups]);
  const out = new Map<string, TemplateQuestion>();
  for (const q of reg.template.questions) out.set(q.questionId, q);
  for (const q of reg.template.conditionalQuestions ?? []) {
    if (q.enabled !== false && groups.has(q.applicableArrangement)) out.set(q.questionId, q);
  }
  return out;
}

/** A path is acceptable for a question only if it is mapped by that question AND exists in the field schema. */
export function isValidQuestionPath(q: TemplateQuestion, path: string): boolean {
  return q.canonicalFieldPaths.includes(path) && isKnownFieldPath(path);
}

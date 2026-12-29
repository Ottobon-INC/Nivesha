// Admin-only, versioned extension storage for information whose template destination has no approved backend field.
//
// Extension records are stored inside the existing FI output record (fi_outputs payload, INTERNAL_ADMIN) — no new
// columns. They are NOT canonical fields: canonical:false, never staged as drafts, never shown to investors or founders.
// The catalogue groups the unknown template paths into unique destinations, repeated destinations, conditional
// (arrangement-dependent) fields and genuine schema gaps, so a schema owner can decide what to approve.
import type { MappingDecision } from './fieldMapping.ts';
import type { ValidatedFounderIntelligence } from './founderIntelligence.ts';
import { rulesForQuestion } from './mappingRegistry.ts';
import type { RegisteredTemplate } from './templateRegistry.ts';
import { allRegisteredTemplates } from './templateRegistry.ts';

export const EXTENSION_SCHEMA_VERSION = 'fi-ext/1.0.0';

export interface ExtensionCatalogueEntry {
  extensionKey: string;
  templatePath: string;
  classification: 'genuine_schema_gap' | 'repeated_destination' | 'conditional_field';
  industries: string[];
  occurrences: Array<{ templateKey: string; status: string; questionId: string; dataPointIndex: number; dataPoint: string }>;
}

export function extensionCatalogue(templates: RegisteredTemplate[] = allRegisteredTemplates()): ExtensionCatalogueEntry[] {
  const byPath = new Map<string, ExtensionCatalogueEntry>();
  for (const t of templates) {
    const industry = String(t.template.applicableIndustry);
    for (const q of t.questionsById.values()) {
      for (const r of rulesForQuestion(t.key, industry, q)) {
        if (r.status !== 'unsupported_backend_destination') continue;
        for (const p of r.unsupportedPaths) {
          const e = byPath.get(p) ?? { extensionKey: `ext:${p}`, templatePath: p, classification: 'genuine_schema_gap' as const, industries: [], occurrences: [] };
          if (!e.industries.includes(industry)) e.industries.push(industry);
          e.occurrences.push({ templateKey: t.key, status: t.status, questionId: q.questionId, dataPointIndex: r.dataPointIndex, dataPoint: r.dataPoint });
          byPath.set(p, e);
        }
      }
    }
  }
  for (const e of byPath.values()) {
    e.classification = e.occurrences.every((o) => o.questionId.startsWith('COND-')) ? 'conditional_field' : new Set(e.occurrences.map((o) => `${o.templateKey}:${o.questionId}`)).size > 1 ? 'repeated_destination' : 'genuine_schema_gap';
  }
  return [...byPath.values()].sort((a, b) => a.templatePath.localeCompare(b.templatePath));
}

/** Per-template data-point accounting of unsupported destinations, with the distinct paths they need. */
export function extensionGapSummary(templates: RegisteredTemplate[] = allRegisteredTemplates()) {
  const cat = extensionCatalogue(templates);
  return templates.map((t) => {
    const industry = String(t.template.applicableIndustry);
    const rules = [...t.questionsById.values()].flatMap((q) => rulesForQuestion(t.key, industry, q)).filter((r) => r.status === 'unsupported_backend_destination');
    const paths = new Set(rules.flatMap((r) => r.unsupportedPaths));
    const entries = cat.filter((e) => paths.has(e.templatePath));
    return {
      templateKey: t.key, status: t.status, industry, unsupportedDataPoints: rules.length, distinctPaths: paths.size,
      conditional: entries.filter((e) => e.classification === 'conditional_field').length,
      repeated: entries.filter((e) => e.classification === 'repeated_destination').length,
      genuineGaps: entries.filter((e) => e.classification === 'genuine_schema_gap').length,
      dataPointsWithoutAnyPath: rules.filter((r) => r.unsupportedPaths.length === 0).length,
    };
  });
}

export interface ExtensionRecord {
  schemaVersion: typeof EXTENSION_SCHEMA_VERSION;
  canonical: false;
  confidentialityLevel: 'INTERNAL_ADMIN';
  extensionKeys: string[];
  templateKey: string;
  templateVersion: string;
  industry: string;
  questionId: string;
  dataPointIndex: number;
  dataPoint: string;
  factId: string;
  entity: { id: string | null; key: string; resolution: string };
  originalValue: string;
  normalizedValue: { baseAmount: string | null; unit: string | null; currency: string | null; percent: boolean } | null;
  period: string | null;
  evidence: Array<{ sourceId: string; location: string; excerpt: string; evidenceType: string }>;
  verification: { evidenceValidation: string; verificationStatus: string; independentlyVerified: false };
  reviewStatus: 'Pending Admin review';
  mappingRuleId: string | null;
  mappingReason: string;
  /** Earlier Admin decisions on the same extension key and data point (filled when read from the store). */
  previousDecisions: Array<{ runId: string; at: string; reviewStatus: string }>;
}

/** Extension records for facts that answer a data point without an approved destination. Nothing is discarded. */
export function extensionRecords(fi: ValidatedFounderIntelligence, template: RegisteredTemplate, decisions: MappingDecision[]): ExtensionRecord[] {
  const industry = String(template.template.applicableIndustry);
  const rules = new Map([...template.questionsById.values()].flatMap((q) => rulesForQuestion(template.key, industry, q)).map((r) => [`${r.questionId}:${r.dataPointIndex}`, r]));
  const facts = new Map(fi.facts.map((f) => [f.id, f]));
  const out: ExtensionRecord[] = [];
  for (const d of decisions) {
    const r = d.questionId ? rules.get(`${d.questionId}:${d.dataPointIndex}`) : undefined;
    const f = facts.get(d.factId);
    if (!r || !f || r.status !== 'unsupported_backend_destination') continue;
    out.push({
      schemaVersion: EXTENSION_SCHEMA_VERSION, canonical: false, confidentialityLevel: 'INTERNAL_ADMIN',
      extensionKeys: r.unsupportedPaths.length ? r.unsupportedPaths.map((p) => `ext:${p}`) : [`ext:${template.key}:${r.questionId}:${r.dataPointIndex}`],
      templateKey: template.key, templateVersion: String(template.template.version), industry, questionId: r.questionId, dataPointIndex: r.dataPointIndex, dataPoint: r.dataPoint,
      factId: f.id, entity: { id: f.entity.id, key: f.entity.key, resolution: f.entity.resolution }, originalValue: f.raw,
      normalizedValue: f.financial ? { baseAmount: f.financial.baseAmount, unit: f.unit, currency: f.financial.currency.stated, percent: f.financial.percent } : null,
      period: f.financial?.period.key ?? f.period,
      evidence: f.evidence.map((e) => ({ sourceId: e.sourceId, location: e.location, excerpt: e.excerpt, evidenceType: e.evidenceType })),
      verification: { evidenceValidation: f.validation.result, verificationStatus: f.statuses.verification, independentlyVerified: false },
      reviewStatus: 'Pending Admin review', mappingRuleId: d.ruleId, mappingReason: d.reason, previousDecisions: [],
    });
  }
  return out;
}

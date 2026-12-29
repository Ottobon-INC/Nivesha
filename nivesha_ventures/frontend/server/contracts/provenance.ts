// Source reliability and provenance, kept separate per source class. Extraction never assigns independent verification:
// a claim repeated across founder-provided documents is still one founder claim, and an uploaded financial statement's
// audit status cannot be established from its kind alone.
import type { SourceKind } from './agentContracts.ts';
import type { FiFact, FiSource } from './founderIntelligence.ts';

export const SOURCE_CLASSES = [
  'founder_statement', 'pitch_deck_claim', 'meeting_transcript', 'financial_statement', 'official_record', 'contract', 'public_source', 'derived_calculation',
] as const;
export type SourceClass = (typeof SOURCE_CLASSES)[number];

export const SOURCE_CLASS_OF_KIND: Record<SourceKind, SourceClass> = {
  meeting_transcript: 'meeting_transcript', founder_questionnaire: 'founder_statement', founder_document: 'founder_statement', pitch_deck: 'pitch_deck_claim',
  financial_statement: 'financial_statement', bank_statement: 'official_record', tax_filing: 'official_record', certificate: 'official_record',
  contract: 'contract', third_party_report: 'public_source',
};
const FOUNDER_CLASSES: SourceClass[] = ['founder_statement', 'pitch_deck_claim', 'meeting_transcript'];

export interface FactProvenance {
  factId: string;
  classes: SourceClass[];
  /** Distinct documents (identical content counted once). */
  distinctDocuments: number;
  /** 'founder_provided_only' never counts as corroboration, however many documents repeat the claim. */
  independence: 'founder_provided_only' | 'includes_documentary_source' | 'derived';
  /** Audit status of a financial statement is not determinable from the upload; recorded as not established. */
  auditStatus: 'not_established' | 'not_applicable';
  independentlyVerified: false;
  /** Facts this one depends on (calculation inputs) and sources that are content-identical copies. */
  dependsOnFactIds: string[];
  duplicateSourceIds: string[][];
  note: string;
}

export function factProvenance(f: FiFact, sources: FiSource[]): FactProvenance {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const cited = [...new Set(f.evidence.map((e) => e.sourceId))].map((id) => byId.get(id)).filter((s): s is FiSource => !!s);
  const classes = [...new Set([...cited.map((s) => SOURCE_CLASS_OF_KIND[s.kind]), ...(f.kind === 'calculation' ? ['derived_calculation' as const] : [])])];
  const byContent = new Map<string, string[]>();
  for (const s of cited) { const k = s.sha256 ?? s.text; byContent.set(k, [...(byContent.get(k) ?? []), s.id]); }
  const duplicateSourceIds = [...byContent.values()].filter((g) => g.length > 1);
  const independence = f.kind === 'calculation' ? 'derived' : classes.every((c) => FOUNDER_CLASSES.includes(c)) ? 'founder_provided_only' : 'includes_documentary_source';
  const note = independence === 'founder_provided_only'
    ? `${byContent.size} founder-provided document(s); repetition across founder documents is not independent verification`
    : independence === 'derived' ? 'derived from other facts; reliability is that of its inputs' : 'includes a documentary source; independence and authenticity still require Admin verification';
  return {
    factId: f.id, classes, distinctDocuments: byContent.size, independence, auditStatus: classes.includes('financial_statement') ? 'not_established' : 'not_applicable',
    independentlyVerified: false, dependsOnFactIds: [...f.inputFactIds], duplicateSourceIds, note,
  };
}

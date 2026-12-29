// Mapping-layer accuracy, measured independently of any AI on controlled, already-validated facts.
// Results describe the deterministic mapping rules only. They are SYNTHETIC mapping results and must never be reported
// as live-provider extraction accuracy.
import type { MappingDecision } from '../contracts/fieldMapping.ts';
import { fieldSemantic } from '../contracts/mappingRegistry.ts';

export const MAPPING_RESULT_KIND = 'synthetic_mapping_layer' as const;

export interface MappingExpectation {
  /** decisionId of the decision under test (rule|fact). */
  decisionId: string;
  /** The destination a correct mapping would use, or null when the fact must not populate any field of this data point. */
  destination: string | null;
  /** Whether automatic population is acceptable for this fact (false: it must be held or abstained). */
  autoAllowed: boolean;
  entityId: string;
  period: string | null;
}

export interface MappingMetrics {
  kind: typeof MAPPING_RESULT_KIND;
  cases: number;
  correctFieldMapping: number;
  wrongFieldAssignment: number;
  incorrectEntityAttribution: number;
  incorrectTemporalAttribution: number;
  duplicatePopulation: number;
  unsupportedAutomaticPopulation: number;
  appropriateAbstention: number;
  incorrectAbstention: number;
  missingInformationDetection: { detected: number; expected: number };
  unnecessaryClarificationQuestions: number;
  /** Zero-tolerance violations within the tested scenarios (each list must be empty). */
  zeroTolerance: {
    unsupportedCriticalPopulation: string[];
    crossVentureMixing: string[];
    automaticAcceptanceOfConflicts: string[];
  };
  unmatchedExpectations: string[];
}

export function evaluateMapping(
  decisions: MappingDecision[], expectations: MappingExpectation[],
  extra: { expectedMissing?: string[]; detectedMissing?: string[]; founderQuestionKeys?: string[]; availableKeys?: string[]; foreignSourceIds?: string[]; conflictingFactIds?: string[] } = {},
): MappingMetrics {
  const byId = new Map(decisions.map((d) => [d.decisionId, d]));
  const m: MappingMetrics = {
    kind: MAPPING_RESULT_KIND, cases: expectations.length, correctFieldMapping: 0, wrongFieldAssignment: 0, incorrectEntityAttribution: 0, incorrectTemporalAttribution: 0,
    duplicatePopulation: 0, unsupportedAutomaticPopulation: 0, appropriateAbstention: 0, incorrectAbstention: 0,
    missingInformationDetection: { detected: 0, expected: extra.expectedMissing?.length ?? 0 }, unnecessaryClarificationQuestions: 0,
    zeroTolerance: { unsupportedCriticalPopulation: [], crossVentureMixing: [], automaticAcceptanceOfConflicts: [] }, unmatchedExpectations: [],
  };
  for (const e of expectations) {
    const d = byId.get(e.decisionId);
    if (!d) { m.unmatchedExpectations.push(e.decisionId); continue; }
    const auto = d.outcome === 'auto_populate';
    if (d.destination && d.destination === e.destination) m.correctFieldMapping++;
    else if (d.destination && d.destination !== e.destination) m.wrongFieldAssignment++;
    if (auto && d.entity.id !== e.entityId) m.incorrectEntityAttribution++;
    if (auto && (d.period ?? null) !== e.period) m.incorrectTemporalAttribution++;
    if (auto && !e.autoAllowed) {
      m.unsupportedAutomaticPopulation++;
      if (fieldSemantic(d.destination ?? '')?.critical) m.zeroTolerance.unsupportedCriticalPopulation.push(d.decisionId);
    }
    if (!auto && !e.autoAllowed) m.appropriateAbstention++;
    if (!auto && e.autoAllowed) m.incorrectAbstention++;
  }
  const autoKeys = new Map<string, number>();
  for (const d of decisions.filter((x) => x.outcome === 'auto_populate')) {
    const k = `${d.destination}|${d.period ?? ''}`;
    autoKeys.set(k, (autoKeys.get(k) ?? 0) + 1);
    if (d.evidence.some((ev) => extra.foreignSourceIds?.includes(ev.sourceId))) m.zeroTolerance.crossVentureMixing.push(d.decisionId);
    if (extra.conflictingFactIds?.includes(d.factId)) m.zeroTolerance.automaticAcceptanceOfConflicts.push(d.decisionId);
  }
  m.duplicatePopulation = [...autoKeys.values()].filter((n) => n > 1).reduce((a, n) => a + n - 1, 0);
  const detected = new Set(extra.detectedMissing ?? []);
  m.missingInformationDetection.detected = (extra.expectedMissing ?? []).filter((k) => detected.has(k)).length;
  const available = new Set(extra.availableKeys ?? []);
  m.unnecessaryClarificationQuestions = (extra.founderQuestionKeys ?? []).filter((k) => available.has(k)).length;
  return m;
}

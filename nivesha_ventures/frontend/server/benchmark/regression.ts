// Versioned benchmark summaries and regression protection against an approved baseline.
//
// A summary records the implementation versions, the reference-set and dataset hashes, the split and the headline
// metrics with their sample sizes. A new implementation is compared with the approved baseline on the same split and
// reference set; every decrease is flagged. A regression is never accepted automatically: a baseline changes only
// through an explicit, recorded human approval.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { benchmarkDirectory } from './referenceAnswers.ts';
import type { BenchmarkReport } from './scoring.ts';

export const SUMMARY_SCHEMA_VERSION = 'fi-benchmark-summary/1.0.0';

export const GUARDED_METRICS = ['criticalFinancialAccuracy', 'evidenceCorrectness', 'extractionCoverage', 'classificationAccuracy', 'fieldPrecision', 'fieldRecall'] as const;
export const GUARDED_COUNTS = ['crossVentureContamination', 'unauthorizedDisclosure', 'automaticPublication', 'criticalUnsupportedClaims'] as const;
export type GuardedMetric = (typeof GUARDED_METRICS)[number];
export type GuardedCount = (typeof GUARDED_COUNTS)[number];

export interface BenchmarkSummary {
  schemaVersion: string;
  summaryId: string;
  createdAt: string;
  split: string;
  implementation: Record<string, string>;
  referenceSetSha256: string;
  datasetSha256: string;
  metrics: Record<GuardedMetric, { rate: number | null; n: number }>;
  counts: Record<GuardedCount, number>;
  /** Privacy and authorisation test results recorded alongside the benchmark (passed / total). */
  privacyTests: { passed: number; total: number };
  approval: { approvedBy: string; approvedAt: string; rationale: string } | null;
}

export function summarize(report: BenchmarkReport, meta: { summaryId: string; createdAt: string; implementation: Record<string, string>; referenceSetSha256: string; datasetSha256: string; privacyTests: { passed: number; total: number } }): BenchmarkSummary {
  const r = (x: { rate: number | null; n: number }) => ({ rate: x.rate, n: x.n });
  return {
    schemaVersion: SUMMARY_SCHEMA_VERSION, summaryId: meta.summaryId, createdAt: meta.createdAt, split: report.split, implementation: meta.implementation,
    referenceSetSha256: meta.referenceSetSha256, datasetSha256: meta.datasetSha256,
    metrics: {
      criticalFinancialAccuracy: r(report.accuracy.criticalExactMatch), evidenceCorrectness: r(report.accuracy.citationSupport), extractionCoverage: r(report.accuracy.coverage),
      classificationAccuracy: r(report.accuracy.classification), fieldPrecision: r(report.accuracy.precision), fieldRecall: r(report.accuracy.recall),
    },
    counts: { ...report.privacy },
    privacyTests: meta.privacyTests,
    approval: null,
  };
}

export interface RegressionFlag { metric: string; baseline: number | null; current: number | null; change: number | null; note: string }
export interface RegressionResult {
  comparable: boolean;
  reasons: string[];
  flags: RegressionFlag[];
  /** Always false: a comparison never accepts anything. Approval is a separate, recorded human action. */
  accepted: false;
  decision: 'regression_detected' | 'no_decrease_detected' | 'not_comparable';
}

/**
 * Compares a candidate with the approved baseline. Any decrease larger than `tolerance` (default 0: every decrease)
 * in a guarded rate, any increase in a guarded count, any newly failing privacy test, or a metric that is no longer
 * measured is flagged.
 */
export function compareToBaseline(current: BenchmarkSummary, baseline: BenchmarkSummary, tolerance = 0): RegressionResult {
  const reasons: string[] = [];
  if (!baseline.approval) reasons.push('the baseline has no recorded human approval');
  if (current.split !== baseline.split) reasons.push(`different splits (${baseline.split} vs ${current.split})`);
  if (current.referenceSetSha256 !== baseline.referenceSetSha256) reasons.push('different reference sets');
  if (current.datasetSha256 !== baseline.datasetSha256) reasons.push('different dataset manifests');
  if (reasons.length) return { comparable: false, reasons, flags: [], accepted: false, decision: 'not_comparable' };
  const flags: RegressionFlag[] = [];
  for (const m of GUARDED_METRICS) {
    const b = baseline.metrics[m].rate, c = current.metrics[m].rate;
    if (b !== null && c === null) flags.push({ metric: m, baseline: b, current: null, change: null, note: 'no longer measured' });
    else if (b !== null && c !== null && b - c > tolerance) flags.push({ metric: m, baseline: b, current: c, change: c - b, note: 'decrease' });
  }
  for (const k of GUARDED_COUNTS) {
    if (current.counts[k] > baseline.counts[k]) flags.push({ metric: k, baseline: baseline.counts[k], current: current.counts[k], change: current.counts[k] - baseline.counts[k], note: 'increase in a zero-tolerance count' });
  }
  const failedNow = current.privacyTests.total - current.privacyTests.passed, failedBefore = baseline.privacyTests.total - baseline.privacyTests.passed;
  if (failedNow > failedBefore || current.privacyTests.total < baseline.privacyTests.total) {
    flags.push({ metric: 'privacyAndAuthorizationTests', baseline: baseline.privacyTests.passed, current: current.privacyTests.passed, change: current.privacyTests.passed - baseline.privacyTests.passed, note: 'privacy or authorisation behaviour decreased' });
  }
  return { comparable: true, reasons: [], flags, accepted: false, decision: flags.length ? 'regression_detected' : 'no_decrease_detected' };
}

/** Records a human approval of a summary as the new baseline. Approving a summary with a detected regression requires a rationale that addresses it. */
export function approveBaseline(summary: BenchmarkSummary, approval: { approvedBy: string; approvedAt: string; rationale: string }, comparison: RegressionResult | null): BenchmarkSummary {
  if (!approval.approvedBy.trim() || !approval.approvedAt.trim() || !approval.rationale.trim()) throw new Error('a baseline approval needs approvedBy, approvedAt and a rationale');
  if (comparison?.decision === 'regression_detected' && !/regression/i.test(approval.rationale)) throw new Error('this summary contains a detected regression; the rationale must explicitly address the regression');
  return { ...summary, approval: { ...approval } };
}

/** Stores a summary under <FI_BENCHMARK_DIR>/runs/summaries (outside the repository); summaries are never overwritten. */
export function storeSummary(summary: BenchmarkSummary, benchmarkDir: string | undefined, repositoryRoot: string): string {
  const dir = join(benchmarkDirectory(benchmarkDir, repositoryRoot), 'runs', 'summaries');
  mkdirSync(dir, { recursive: true });
  if (!/^[A-Za-z0-9._-]+$/.test(summary.summaryId)) throw new Error('summaryId may contain only letters, digits, dot, dash and underscore');
  const file = join(dir, `${summary.summaryId}.json`);
  writeFileSync(file, JSON.stringify(summary, null, 2), { flag: 'wx' });
  return file;
}

export function loadSummary(file: string): BenchmarkSummary {
  const s = JSON.parse(readFileSync(file, 'utf8')) as BenchmarkSummary;
  if (s.schemaVersion !== SUMMARY_SCHEMA_VERSION) throw new Error(`unsupported summary schema ${String(s.schemaVersion)}`);
  return s;
}

/**
 * Cross-runtime parity verification: runs client computeAllMetricsClient against
 * the exact same backend golden_financial_vectors.json used by pytest.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeAllMetricsClient } from './founderIntelligence.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(
  __dirname,
  '../../../../backend/tests/fixtures/golden_financial_vectors.json'
);

const vectors = JSON.parse(fs.readFileSync(fixturePath, 'utf-8'));
if (!Array.isArray(vectors) || vectors.length < 3) {
  throw new Error('Expected at least 3 golden financial vectors');
}

for (const vec of vectors) {
  const inp = vec.inputs;
  const result = computeAllMetricsClient({
    capital_target: inp.capital_target,
    operating_track_record: inp.operating_track_record,
    growth_plan: inp.growth_plan,
    arrangement_details: inp.arrangement_details,
  }).metrics;

  for (const [metricKey, expectedFields] of Object.entries(vec.expected)) {
    const actual = result[metricKey];
    if (!actual) {
      throw new Error(`${vec.name}: missing metric ${metricKey}`);
    }
    if (actual.calculation_source !== 'CLIENT_MIRROR_PENDING_BACKEND') {
      throw new Error(`${vec.name}.${metricKey}: must tag CLIENT_MIRROR_PENDING_BACKEND`);
    }
    for (const [fieldName, expectedVal] of Object.entries(expectedFields)) {
      if (actual[fieldName] !== expectedVal) {
        throw new Error(
          `${vec.name}.${metricKey}.${fieldName}: expected ${JSON.stringify(expectedVal)}, got ${JSON.stringify(actual[fieldName])}`
        );
      }
    }
  }
}

console.log(`GOLDEN_PARITY_PASSED (${vectors.length} vectors across 14 metrics)`);

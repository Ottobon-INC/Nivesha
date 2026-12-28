// Admin Venture structured profile: displays only stored values, edits write to confirmed canonical paths, keeps
// sibling data and never touches another venture.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TEMPLATE_PROFILES, GENERAL_VENTURE_PROFILE } from '../../src/portal/data/templateProfiles.ts';
import { FIELD_SCHEMA } from '../contracts/fieldSchema.ts';
import {
  FIELD_BINDINGS, PATCHABLE_ROOTS, bindingFor, buildFieldPatch, displayValue, isEditable, profileForVenture, ventureFieldCoverage,
} from '../../src/portal/data/ventureProfiles.ts';
import type { VentureDetail } from '../../src/portal/types/nivesha.ts';

// Synthetic, non-confidential test records.
const make = (over: Record<string, unknown>): VentureDetail =>
  ({ id: 'test-a', version: 3, sector: 'Manufacturing', capital_target: 1000, venture_story: {}, operating_track_record: {}, continuity_plan: {}, arrangement_details: {}, growth_plan: {}, custom_answers: {}, missing_information: [], ...over }) as unknown as VentureDetail;

test('every binding targets a registered canonical path or an existing Admin Q&A path, and labels exist in profiles', () => {
  const schema = new Set(FIELD_SCHEMA.map((f) => f.path));
  const labels = new Set([...Object.values(TEMPLATE_PROFILES), GENERAL_VENTURE_PROFILE].flatMap((p) => p.sections.flatMap((s) => s.fields.map((f) => f.label))));
  for (const [label, b] of Object.entries(FIELD_BINDINGS)) {
    assert.ok(labels.has(label), `"${label}" is a profile field`);
    if (b.origin === 'schema') {
      const path = b.kind === 'periods' ? `${b.path}.${b.periodKey}` : b.path;
      assert.ok(schema.has(path), `${path} registered`);
    }
    if (isEditable(b)) assert.ok(PATCHABLE_ROOTS.has(b.path.split('.')[0]));
  }
  for (const p of Object.values(TEMPLATE_PROFILES)) assert.ok(ventureFieldCoverage(p).bound > 0);
});

test('industry is selected from the stored sector; construction is recognised', () => {
  assert.equal(profileForVenture(make({ sector: 'Construction' })).profile.templateId, 'TPL-V2-CONST');
  assert.equal(profileForVenture(make({ sector: 'Film & Entertainment' })).profile.templateId, 'TPL-V2-FILM-40');
  assert.equal(profileForVenture(make({ sector: 'SaaS' })).profile.templateId, 'TPL-V2-TECH');
  assert.equal(profileForVenture(make({ sector: 'Manufacturing' })).profile.templateId, 'TPL-V2-MFG');
  assert.equal(profileForVenture(make({ sector: 'Hospitality' })).profile.templateId, 'GENERAL');
});

test('display shows stored values only; missing values are null (rendered "Not provided"), never invented', () => {
  const v = make({
    continuity_plan: { founder_governance: { founder_ownership_pct: 60, personal_capital_invested_inr: { status: 'PROVIDED', value: 500000 } } },
    operating_track_record: { annual_financials: [{ period: 'FY2024-25', revenue_inr: { status: 'PROVIDED', value: 2000000 } }] },
  });
  const b = (l: string) => FIELD_BINDINGS[l];
  assert.equal(displayValue(v, b('Ownership Percentage')), '60%');
  assert.ok(displayValue(v, b('Promoter Capital Invested (INR)')));
  assert.match(displayValue(v, b('Actual Historical Revenue'))!, /^FY2024-25: /);
  assert.equal(displayValue(v, b('Installed Capacity')), null);
  assert.equal(displayValue(v, b('Key Risks')), null);
  assert.equal(bindingFor({ key: 'x', label: 'Distributor Count', sources: [] }), null, 'unbound fields stay unbound');
});

test('edit patch writes only changed fields, preserves siblings and MoneyINR metadata, and validates input', () => {
  const v = make({
    venture_story: { founder_background: 'kept narrative', risks_and_dependencies: 'old' },
    continuity_plan: { founder_governance: { personal_capital_invested_inr: { status: 'PROVIDED', value: 1, confidentiality: 'AUTHORIZED_INVESTOR' } }, other: 1 },
    location: 'Pune',
  });
  const bindings = Object.values(FIELD_BINDINGS);
  const { payload, errors, changed } = buildFieldPatch(v, {
    'venture_story.risks_and_dependencies': 'new risk',
    'continuity_plan.founder_governance.personal_capital_invested_inr': '250000',
    'operating_track_record.factory_capacity': '1,000 units / month',
    location: 'Pune',
  }, bindings);
  assert.deepEqual(errors, []);
  assert.deepEqual(changed.sort(), ['continuity_plan.founder_governance.personal_capital_invested_inr', 'operating_track_record.factory_capacity', 'venture_story.risks_and_dependencies']);
  assert.deepEqual(payload.venture_story, { founder_background: 'kept narrative', risks_and_dependencies: 'new risk' });
  assert.deepEqual(payload.continuity_plan, { founder_governance: { personal_capital_invested_inr: { status: 'PROVIDED', value: 250000, confidentiality: 'AUTHORIZED_INVESTOR' } }, other: 1 });
  assert.equal('location' in payload, false, 'unchanged values are not sent');
  assert.equal((v.venture_story as Record<string, unknown>).risks_and_dependencies, 'old', 'source record not mutated');
  assert.ok(!('id' in payload) && Object.keys(payload).every((k) => PATCHABLE_ROOTS.has(k)), 'no identity or non-patchable keys');

  const bad = buildFieldPatch(v, { 'continuity_plan.founder_governance.founder_ownership_pct': '140', proposed_arrangement: 'MADE_UP', founder_name: 'X', capital_target: '' }, bindings);
  assert.equal(bad.errors.length, 3, 'percent range, unknown arrangement and read-only founder name are rejected');
  assert.equal('capital_target' in bad.payload, false, 'top-level columns are never cleared');
});

test('no cross-venture overwrite: a patch is derived only from its own venture record', () => {
  const a = make({ id: 'test-a', venture_story: { opportunity: 'A' } });
  const b = make({ id: 'test-b', venture_story: { opportunity: 'B', risks_and_dependencies: 'B-risk' } });
  const pa = buildFieldPatch(a, { 'venture_story.risks_and_dependencies': 'A-risk' }, Object.values(FIELD_BINDINGS)).payload;
  assert.deepEqual(pa.venture_story, { opportunity: 'A', risks_and_dependencies: 'A-risk' });
  assert.deepEqual(b.venture_story, { opportunity: 'B', risks_and_dependencies: 'B-risk' });
});

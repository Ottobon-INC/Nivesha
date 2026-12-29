// Benchmark coverage: which required case categories (document quality, language, cross-document consistency and
// industry-specific topics) have cases in each split. A category without cases is reported NOT EVALUATED, never as
// passed. Industry topics map only to approved field definitions (contracts/fieldSchema.ts); topics without an approved
// field are reported as such, and no new field or production template is created or activated for a benchmark.
import { isKnownFieldPath } from '../contracts/fieldSchema.ts';
import { CROSS_DOCUMENT_TAGS, DATASET_SPLITS, DOCUMENT_QUALITY_TAGS, LANGUAGE_TAGS } from './datasets.ts';
import type { DatasetManifest, DatasetSplit } from './datasets.ts';
import type { ReferenceField } from './referenceAnswers.ts';

export interface IndustryTopic { industry: string; topic: string; fields: string[]; note: string }

/** Industry topics and the approved fields that can hold them (empty when no approved field exists). */
export const INDUSTRY_TOPICS: IndustryTopic[] = [
  { industry: 'Manufacturing', topic: 'production capacity', fields: ['operating_track_record.factory_capacity'], note: '' },
  { industry: 'Manufacturing', topic: 'installed and utilised capacity', fields: ['operating_track_record.factory_capacity', 'traction_metrics'], note: 'utilisation is held as text or a traction metric' },
  { industry: 'Manufacturing', topic: 'machinery', fields: ['arrangement_details.capital_and_valuation.capital_allocation_items', 'operating_track_record.annual_financials.capex_inr'], note: 'no dedicated machinery field; held under allocation items or capex' },
  { industry: 'Manufacturing', topic: 'manufacturing costs', fields: ['operating_track_record.annual_financials.direct_costs_inr', 'operating_track_record.annual_financials.variable_opex_inr'], note: '' },
  { industry: 'Manufacturing', topic: 'export information', fields: ['growth_plan.market_model.revenue_breakdown'], note: 'no dedicated export field; held in the revenue breakdown' },
  { industry: 'Manufacturing', topic: 'inventory and working capital', fields: ['operating_track_record.current_position.working_capital_requirement_inr', 'operating_track_record.current_position.current_assets_inr'], note: 'no dedicated inventory field' },
  { industry: 'Construction & Building Development', topic: 'land ownership', fields: ['operating_track_record.land_ownership'], note: '' },
  { industry: 'Construction & Building Development', topic: 'development rights', fields: [], note: 'no approved field' },
  { industry: 'Construction & Building Development', topic: 'project approvals', fields: ['venture_story.governance_risk_exit.pending_regulatory_approvals'], note: 'pending approvals only' },
  { industry: 'Construction & Building Development', topic: 'construction progress', fields: [], note: 'the template path is not an approved field definition' },
  { industry: 'Construction & Building Development', topic: 'proposed and existing structures', fields: [], note: 'no approved field' },
  { industry: 'Construction & Building Development', topic: 'acquisition cost', fields: ['arrangement_details.capital_and_valuation.capital_allocation_items'], note: 'held as a use-of-funds allocation item' },
  { industry: 'Construction & Building Development', topic: 'project cost', fields: [], note: 'the template path is not an approved field definition' },
  { industry: 'Film Production', topic: 'film budget', fields: [], note: 'the template budget paths are not approved field definitions' },
  { industry: 'Film Production', topic: 'production status', fields: ['stage'], note: 'held as the venture stage' },
  { industry: 'Film Production', topic: 'cast and technical commitments', fields: [], note: 'no approved field' },
  { industry: 'Film Production', topic: 'distribution rights', fields: [], note: 'no approved field' },
  { industry: 'Film Production', topic: 'revenue estimates', fields: ['growth_plan.growth_drivers.scenarios'], note: '' },
  { industry: 'Film Production', topic: 'funding arrangements', fields: ['capital_target', 'proposed_arrangement', 'capital_structures'], note: '' },
  { industry: 'Technology Startups', topic: 'product readiness', fields: ['stage'], note: 'no active Technology template (legacy only)' },
  { industry: 'Technology Startups', topic: 'active users', fields: [], note: 'no approved field' },
  { industry: 'Technology Startups', topic: 'paying customers', fields: [], note: 'no approved field' },
  { industry: 'Technology Startups', topic: 'ARR and MRR', fields: ['operating_track_record.monthly_revenue_inr'], note: 'MRR only; no approved ARR field' },
  { industry: 'Technology Startups', topic: 'customer retention', fields: [], note: 'no approved field' },
  { industry: 'Technology Startups', topic: 'intellectual property', fields: [], note: 'no approved field' },
  { industry: 'Technology Startups', topic: 'revenue and growth', fields: ['operating_track_record.annual_financials.revenue_inr'], note: '' },
];

/** Topic fields that are not approved field definitions (must be empty). */
export function unapprovedTopicFields(): string[] {
  return INDUSTRY_TOPICS.flatMap((t) => t.fields.filter((f) => !isKnownFieldPath(f)).map((f) => `${t.industry} / ${t.topic}: ${f}`));
}

export interface CoverageRow { requirement: string; category: string; documents: Record<DatasetSplit, number>; references: Record<DatasetSplit, number>; status: Record<DatasetSplit, 'covered' | 'NOT EVALUATED' | 'NO APPROVED FIELD'> }

export function coverageReport(manifest: DatasetManifest, references: ReferenceField[]): CoverageRow[] {
  const zero = () => Object.fromEntries(DATASET_SPLITS.map((s) => [s, 0])) as Record<DatasetSplit, number>;
  const rows: CoverageRow[] = [];
  const docRow = (requirement: string, category: string, has: (d: DatasetManifest['documents'][number]) => boolean) => {
    const documents = zero(), refs = zero();
    const cases = new Set<string>();
    for (const d of manifest.documents) if (has(d)) {
      documents[d.split]++;
      cases.add(d.caseId);
    }
    for (const r of references) if (cases.has(r.caseId)) refs[r.split as DatasetSplit]++;
    rows.push({ requirement, category, documents, references: refs, status: Object.fromEntries(DATASET_SPLITS.map((s) => [s, documents[s] ? 'covered' : 'NOT EVALUATED'])) as CoverageRow['status'] });
  };
  for (const t of DOCUMENT_QUALITY_TAGS) docRow('document quality', t, (d) => d.qualityTags.includes(t));
  for (const t of LANGUAGE_TAGS) docRow('language', t, (d) => d.languageTags.includes(t));
  for (const t of CROSS_DOCUMENT_TAGS) docRow('cross-document consistency', t, (d) => d.crossDocumentTags.includes(t));
  for (const t of INDUSTRY_TOPICS) {
    const documents = zero(), refs = zero();
    const cases = new Set(references.filter((r) => r.industry === t.industry && r.fieldPath && t.fields.includes(r.fieldPath)).map((r) => { refs[r.split as DatasetSplit]++; return r.caseId; }));
    for (const d of manifest.documents) if (cases.has(d.caseId)) documents[d.split]++;
    rows.push({
      requirement: `industry: ${t.industry}`, category: t.topic, documents, references: refs,
      status: Object.fromEntries(DATASET_SPLITS.map((s) => [s, !t.fields.length ? 'NO APPROVED FIELD' : refs[s] ? 'covered' : 'NOT EVALUATED'])) as CoverageRow['status'],
    });
  }
  return rows;
}

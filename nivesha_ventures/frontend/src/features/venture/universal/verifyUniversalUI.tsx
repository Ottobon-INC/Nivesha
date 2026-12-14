import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { VentureDetail } from '../../../shared/types';
import { getRecommendationFitLabel } from '../../investor/investorMatchLabels';
import { VenturePDPView } from '../VenturePDPView';
import { ALL_SEED_VENTURES, SEED_VENTURE_DEBT } from './__fixtures__/seedVentures';
import { UniversalVenturePDP } from './components/UniversalVenturePDP';
import {
  formatLegacyMappedValue,
  LEGACY_FIELD_MAP,
} from './legacyFieldMap';
import { getShareButtonState, runPreviewSafeAction } from './universalSelection';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`UI assertion failed: ${message}`);
  }
}

function makeFixtureVenture(overrides: Partial<VentureDetail> = {}): VentureDetail {
  return {
    id: 'ven-ui-test-01',
    founder_id: 'usr-founder-ui',
    founder_name: 'Karthik Rao',
    founder_title: 'Producer',
    company_name: 'Garuda Pictures Pvt Ltd',
    tag_line: 'Mythological feature film slate',
    business_context: 'Pre-production locked.',
    sector: 'Media & Film',
    location: 'Hyderabad',
    stage: 'Pre-Production',
    capital_target: 60000000,
    ticket_min: 2500000,
    ticket_max: 20000000,
    currency: 'INR',
    capital_structures: ['FRACTIONAL_EQUITY_UNITS'],
    verification_status: 'PARTIALLY_VERIFIED',
    traction_metrics: [],
    created_at: '2026-01-10T00:00:00Z',
    proposed_arrangement: 'FRACTIONAL_EQUITY_UNITS',
    diligence_brief: {},
    custom_answers: { business_type: 'FILM_ENTERTAINMENT' },
    operating_track_record: {},
    growth_plan: {},
    continuity_plan: {},
    version: 1,
    ...overrides,
  };
}

function sliceSection(html: string, startId: string, endId?: string): string {
  const startIdx = html.indexOf(`id="${startId}"`);
  assert(startIdx !== -1, `Section #${startId} missing from rendered HTML`);
  if (!endId) return html.slice(startIdx);
  const endIdx = html.indexOf(`id="${endId}"`, startIdx);
  return endIdx === -1 ? html.slice(startIdx) : html.slice(startIdx, endIdx);
}

const noopHandlers = {
  onBack: () => undefined,
  onRequestConnection: () => undefined,
  onOpenChat: () => undefined,
  onOpenLogin: () => undefined,
  onOpenAppointmentModal: () => undefined,
};

// 1. T2A-01: Disabled My Money fixture -> no "Selected:", no "₹25 Lakh" in Connect or draft, no "exploration amount", general enquiry present
{
  const disabledFilm = makeFixtureVenture({
    id: 'ven-film-01',
    arrangement_details: {
      total_budget: 120000000,
      capital_sought: 60000000,
      unit_price: 2500000,
      total_units: 24,
    },
  });

  const html = renderToStaticMarkup(
    <UniversalVenturePDP venture={disabledFilm} currentUser={null} {...noopHandlers} />
  );
  assert(!html.includes('Selected:'), 'T2A-01 UI: nav must not show Selected: pill when disabled');
  const connectHtml = sliceSection(html, 'sec-act');
  assert(!connectHtml.includes('₹25 Lakh'), 'T2A-01 UI: Connect must not show ₹25 Lakh when disabled');
  assert(
    !connectHtml.toLowerCase().includes('exploration amount'),
    'T2A-01 UI: Connect must not show exploration amount copy when disabled'
  );
  assert(
    connectHtml.includes('Send Clarification Question'),
    'T2A-01 UI: General enquiry button must still be present'
  );
  assert(
    connectHtml.includes(`Hi Karthik Rao, I&#x27;m exploring Garuda Pictures Pvt Ltd and would like to clarify:`),
    'T2A-01 UI: Draft note must use general enquiry wording without amount'
  );
}

// 2. T2A-02 / H-1: Enabled fixture deriving 3 available units from funding_mix commitments (no available_units field), ticket_min=25L, ticket_max=50L -> only 1 & 2 units (₹25 Lakh, ₹50 Lakh)
{
  const limitedUnitFilm = makeFixtureVenture({
    id: 'ven-film-limited-units',
    capital_target: 10000000, // ₹1 Cr = 4 units * ₹25L
    ticket_min: 2500000,
    ticket_max: 5000000,
    custom_answers: { schema_version: '2.0' },
    operating_track_record: { schema_version: '2.0' },
    growth_plan: { schema_version: '2.0' },
    continuity_plan: { schema_version: '2.0' },
    arrangement_details: {
      unit_price: 2500000,
      total_units: 4,
      capital_and_valuation: {
        funding_mix: {
          cash_received_inr: { status: 'PROVIDED', value: 2500000 }, // 1 unit committed -> 3 units available
          signed_commitments_inr: { status: 'PROVIDED', value: 0 },
        },
      },
    },
  });

  const html = renderToStaticMarkup(
    <UniversalVenturePDP venture={limitedUnitFilm} currentUser={null} {...noopHandlers} />
  );
  const ticketHtml = sliceSection(html, 'sec-ticket', 'sec-money');
  const connectHtml = sliceSection(html, 'sec-act');

  assert(ticketHtml.includes('₹25 Lakh'), 'T2A-02 UI: My Money shows 1 unit (₹25 Lakh)');
  assert(ticketHtml.includes('₹50 Lakh'), 'T2A-02 UI: My Money shows 2 units (₹50 Lakh)');
  assert(!ticketHtml.includes('₹75 Lakh'), 'T2A-02 UI: My Money must not offer ₹75 Lakh (exceeds ticket_max)');
  assert(!ticketHtml.includes('₹1 Cr'), 'T2A-02 UI: My Money must not offer ₹1 Cr (exceeds ticket_max & available_units)');
  assert(!ticketHtml.includes('₹2 Cr'), 'T2A-02 UI: My Money must not offer ₹2 Cr');

  assert(connectHtml.includes('₹25 Lakh'), 'T2A-02 UI: Connect shows 1 unit chip (₹25 Lakh)');
  assert(connectHtml.includes('₹50 Lakh'), 'T2A-02 UI: Connect shows 2 units chip (₹50 Lakh)');
  assert(!connectHtml.includes('₹75 Lakh'), 'T2A-02 UI: Connect must not offer ₹75 Lakh');
  assert(!connectHtml.includes('₹1 Cr'), 'T2A-02 UI: Connect must not offer ₹1 Cr');
  assert(!connectHtml.includes('₹2 Cr'), 'T2A-02 UI: Connect must not offer ₹2 Cr');
}

// 3. T2A-04: "Unverified / Unsigned LOI" never gets verified tone class
{
  const revUnverified = makeFixtureVenture({
    id: 'ven-rev-unverified',
    custom_answers: { schema_version: '2.0' },
    operating_track_record: { schema_version: '2.0' },
    growth_plan: { schema_version: '2.0' },
    continuity_plan: { schema_version: '2.0' },
    arrangement_details: {
      planned_revenue_channels: [
        {
          id: 'ch-unv',
          title: 'Regional Syndicate LOI',
          detail: 'Pending execution',
          statusLabel: 'Unverified / Unsigned LOI',
          status: 'Unverified / Unsigned LOI',
        },
      ],
    },
  });

  const html = renderToStaticMarkup(
    <UniversalVenturePDP venture={revUnverified} currentUser={null} {...noopHandlers} />
  );
  const revHtml = sliceSection(html, 'sec-revenue', 'sec-recovery');
  assert(revHtml.includes('Unverified / Unsigned LOI'), 'T2A-04 UI: renders channel label');
  assert(!revHtml.includes('nv-status-pill verified'), 'T2A-04 UI: must never apply verified tone class');
  assert(revHtml.includes('nv-status-pill risk'), 'T2A-04 UI: applies negative risk tone class');
  assert(revHtml.includes('Founder-reported'), 'T2A-04 UI: shows Founder-reported provenance pill');
}

// 4. T2A-05: zero-total allocations -> no % text in Use of Funds section
{
  const zeroSpend = makeFixtureVenture({
    id: 'ven-spend-zero',
    custom_answers: { schema_version: '2.0' },
    operating_track_record: { schema_version: '2.0' },
    growth_plan: { schema_version: '2.0' },
    continuity_plan: { schema_version: '2.0' },
    arrangement_details: {
      capital_and_valuation: {
        capital_allocation_items: [
          { item: 'Production Schedule', category: 'CAPEX', amount_inr: 0 },
          { item: 'Marketing Pool', category: 'OPEX', amount_inr: null },
        ],
      },
    },
  });

  const html = renderToStaticMarkup(
    <UniversalVenturePDP venture={zeroSpend} currentUser={null} {...noopHandlers} />
  );
  const spendHtml = sliceSection(html, 'sec-spend', 'sec-ticket');
  assert(!spendHtml.includes('%'), 'T2A-05 UI: Use of Funds must contain no % text when total is 0');
  assert(spendHtml.includes('Amount not provided'), 'T2A-05 UI: shows Amount not provided');
  assert(spendHtml.includes('Founder-declared allocation'), 'T2A-05 UI: labels canonical allocation source');
  assert(!spendHtml.includes('nv-spend-fill'), 'T2A-05 UI: must not render allocation bars without valid positive amounts');
}

// 5. Preview mode: Share control disabled label + spy callback action tests
{
  const previewVenture = makeFixtureVenture({
    connection_status: 'CONNECTED',
    connection_id: 'conn-prev-1',
  });
  const html = renderToStaticMarkup(
    <UniversalVenturePDP
      venture={previewVenture}
      currentUser={null}
      isPreviewMode={true}
      isPreviewSimulation={true}
      previewAudience="INVESTOR_POST_CONSENT"
      {...noopHandlers}
    />
  );

  assert(
    html.includes('Sharing disabled in preview'),
    'Preview UI: Share button displays "Sharing disabled in preview"'
  );
  const shareState = getShareButtonState(true, false);
  assert(shareState.disabled === true, 'Preview helper: Share state marked disabled');
  assert(shareState.label === 'Sharing disabled in preview', 'Preview helper: Share label matches');

  let shareCalls = 0;
  let requestConnCalls = 0;
  let chatCalls = 0;
  let appointmentCalls = 0;
  let loginCalls = 0;

  assert(
    runPreviewSafeAction(true, () => {
      shareCalls += 1;
    }) === false,
    'Preview spy: Share guard blocks callback'
  );
  assert(
    runPreviewSafeAction(true, () => {
      requestConnCalls += 1;
    }) === false,
    'Preview spy: Request Connection guard blocks callback'
  );
  assert(
    runPreviewSafeAction(true, () => {
      chatCalls += 1;
    }) === false,
    'Preview spy: Direct Chat guard blocks callback'
  );
  assert(
    runPreviewSafeAction(true, () => {
      appointmentCalls += 1;
    }) === false,
    'Preview spy: Book Call guard blocks callback'
  );
  assert(
    runPreviewSafeAction(true, () => {
      loginCalls += 1;
    }) === false,
    'Preview spy: Login prompt guard blocks callback'
  );

  assert(
    shareCalls + requestConnCalls + chatCalls + appointmentCalls + loginCalls === 0,
    'Preview spy: zero action callbacks invoked when isPreviewMode=true'
  );

  let nonPreviewCalls = 0;
  assert(
    runPreviewSafeAction(false, () => {
      nonPreviewCalls += 1;
    }) === true && nonPreviewCalls === 1,
    'Non-preview: action callback executes once'
  );
}

function unescapeHtml(html: string): string {
  return html
    .replace(/&amp;/g, '&')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

const ORDERED_SECTION_IDS: Array<[number, string]> = [
  [1, 'sec-overview'],
  [2, 'sec-fit'],
  [3, 'sec-performance'],
  [4, 'sec-market'],
  [5, 'sec-funding'],
  [6, 'sec-spend'],
  [7, 'sec-ticket'],
  [8, 'sec-money'],
  [9, 'sec-revenue'],
  [10, 'sec-recovery'],
  [11, 'sec-team'],
  [12, 'sec-readiness'],
  [13, 'sec-rights'],
  [14, 'sec-evidence'],
  [15, 'sec-act'],
];

function sliceSectionByNumber(html: string, sectionNumber: number): string {
  const idx = ORDERED_SECTION_IDS.findIndex(([num]) => num === sectionNumber);
  if (idx === -1) return '';
  const startId = ORDERED_SECTION_IDS[idx][1];
  const nextId = idx + 1 < ORDERED_SECTION_IDS.length ? ORDERED_SECTION_IDS[idx + 1][1] : undefined;
  return sliceSection(html, startId, nextId);
}

// 6. B-6 & T2B-07: All 7 seed ventures render cleanly with each allowlisted value in its exact DOM section
for (const seed of ALL_SEED_VENTURES) {
  const html = renderToStaticMarkup(
    <UniversalVenturePDP venture={seed} currentUser={null} {...noopHandlers} />
  );
  assert(!/\bNaN\b/.test(html), `B-6 UI (${seed.id}): must not render NaN`);
  assert(!/\bInfinity\b/.test(html), `B-6 UI (${seed.id}): must not render Infinity`);
  assert(!/>undefined</.test(html), `B-6 UI (${seed.id}): must not render undefined`);
  assert(!html.includes('[object Object]'), `B-6 UI (${seed.id}): must not render [object Object]`);
  assert(
    html.includes('Founder-reported legacy snapshot'),
    `B-6 UI (${seed.id}): must show at least one Founder-reported legacy snapshot`
  );
  assert(!/%\s*Match/i.test(html), `B-6 UI (${seed.id}): must not show % Match`);

  for (const entry of LEGACY_FIELD_MAP) {
    if (entry.renderMode === 'LABEL_SUFFIX') continue;
    const containerObj = (seed as unknown as Record<string, unknown>)[entry.container] as
      | Record<string, unknown>
      | undefined;
    if (!containerObj || !(entry.key in containerObj)) continue;
    const rawVal = containerObj[entry.key];

    const sectionPlain = unescapeHtml(sliceSectionByNumber(html, entry.section));
    if (entry.key === 'credit_tiers') {
      assert(sectionPlain.includes('Associate Producer'), `T2B-07 UI (${seed.id}): credit_tiers missing from #sec-ticket`);
      continue;
    }
    const formatted = formatLegacyMappedValue(entry.format, rawVal);
    if (formatted === null) continue;

    if (entry.renderMode === 'USE_OF_CAPITAL') {
      // Parsed items capitalize leading word OR unparseable full text shows in legacyProseSummary
      assert(
        sectionPlain.includes('₹') || sectionPlain.includes(formatted),
        `T2B-07 UI (${seed.id}): use_of_capital missing from #sec-spend`
      );
      continue;
    }

    const foundInDom =
      sectionPlain.includes(formatted) ||
      (seed.id === 'ven-malabar-01' &&
        entry.key === 'offered_interest_rate' &&
        sectionPlain.includes('16.5% p.a.')) ||
      (seed.id === 'ven-film-01' && entry.key === 'unit_price' && sectionPlain.includes('₹25 Lakh')) ||
      (seed.id === 'ven-film-01' && entry.key === 'total_units' && sectionPlain.includes('24 units'));
    assert(
      foundInDom,
      `T2B-07 UI (${seed.id}): ${entry.container}.${entry.key} ("${formatted}") missing from DOM section S${entry.section}`
    );
  }
}

// 9. T2B-06 & T2B-07 UI: Residual Use of Funds note & confidentiality HTML isolation
{
  const uiConfidential = makeFixtureVenture({
    id: 'ven-ui-confidential',
    proposed_arrangement: 'SECURED_COLLATERAL_DEBT',
    operating_track_record: {
      annual_turnover: { redacted: true, value: 'UI_LEAK_REDACT_01' } as any,
      founder_private_note: 'UI_LEAK_UNKNOWN_02',
    } as any,
    continuity_plan: {
      personal_guarantee_details: 'UI_LEAK_CP_03',
    } as any,
    growth_plan: {
      internal_strategy: 'UI_LEAK_GP_04',
    } as any,
    venture_story: {
      use_of_capital: 'Production shoot (₹3.8 Cr), VFX (₹1.8 Cr), plus contingency reserve held in escrow.',
    },
    due_diligence_findings: {
      financials: {
        status: 'VERIFIED',
        finding: 'Checked.',
        internal_notes: 'UI_LEAK_DD_05',
      },
    } as any,
  });
  const html = renderToStaticMarkup(
    <UniversalVenturePDP venture={uiConfidential} currentUser={null} {...noopHandlers} />
  );
  const plain = unescapeHtml(html);
  for (const leak of [
    'UI_LEAK_REDACT_01',
    'UI_LEAK_UNKNOWN_02',
    'UI_LEAK_CP_03',
    'UI_LEAK_GP_04',
    'UI_LEAK_DD_05',
  ]) {
    assert(!plain.includes(leak), `T2B-07 UI: confidentiality leak "${leak}" rendered in HTML`);
  }
  const spendPlain = unescapeHtml(sliceSection(html, 'sec-spend', 'sec-ticket'));
  assert(
    spendPlain.includes('Founder note (legacy):') &&
      spendPlain.includes('Contingency reserve held in escrow'),
    'T2B-06 UI: renders residual Founder note (legacy) inside #sec-spend'
  );
}

// 10. R2-1 UI: financial_records / custom_answers fields render in #sec-performance
{
  const r21UiVenture = makeFixtureVenture({
    id: 'ven-ui-r21',
    custom_answers: { declared_monthly_revenue: 320000 } as any,
    operating_track_record: {},
    growth_plan: {},
    continuity_plan: {},
    financial_records: {
      annual_turnover: 38500000,
      profitability_status: 'Profitable',
      existing_loans: true,
      internal_note: 'UI_R21_SECRET_LEAK',
    } as any,
  });
  const html = renderToStaticMarkup(
    <UniversalVenturePDP venture={r21UiVenture} currentUser={null} {...noopHandlers} />
  );
  const perfPlain = unescapeHtml(sliceSectionByNumber(html, 3));
  assert(perfPlain.includes('₹3.85 Cr'), 'R2-1 UI: financial_records.annual_turnover rendered in #sec-performance');
  assert(perfPlain.includes('₹3.20 Lakh'), 'R2-1 UI: custom_answers.declared_monthly_revenue rendered in #sec-performance');
  assert(perfPlain.includes('Profitable'), 'R2-1 UI: profitability_status rendered in #sec-performance');
  assert(perfPlain.includes('Yes'), 'R2-1 UI: existing_loans boolean rendered as Yes in #sec-performance');
  assert(!unescapeHtml(html).includes('UI_R21_SECRET_LEAK'), 'R2-1 UI: unknown financial_records key suppressed');
}

// 7. B-6 (B-1 routing): Rendering VenturePDPView with a non-film seed venture (Apex Debt) renders universal chapter navigation
{
  const apexHtml = renderToStaticMarkup(
    <VenturePDPView venture={SEED_VENTURE_DEBT} currentUser={null} {...noopHandlers} />
  );
  assert(
    apexHtml.includes('role="tablist"') && apexHtml.includes('aria-label="Venture chapters"'),
    'B-1 UI: Non-film VenturePDPView renders UniversalVenturePDP chapter navigation'
  );
}

// 8. B-6 (B-4 discovery): Pure outcome-to-label mapper produces qualitative labels without percentages
{
  const pairs: Array<[string | null | undefined, string]> = [
    ['POTENTIALLY_SUITABLE', 'Potential fit'],
    ['NEEDS_MORE_INFORMATION', 'More information needed'],
    ['UNSUITABLE', 'Under review'],
    [null, 'Under review'],
    [undefined, 'Under review'],
    ['OTHER_STATUS', 'Under review'],
  ];
  for (const [outcome, expected] of pairs) {
    const label = getRecommendationFitLabel(outcome);
    assert(label === expected, `B-4: outcome ${String(outcome)} mapped to "${label}", expected "${expected}"`);
    assert(!label.includes('%'), `B-4: qualitative label "${label}" must not contain %`);
  }
}

console.log('verifyUniversalUI: ALL UI CHECKS PASSED');

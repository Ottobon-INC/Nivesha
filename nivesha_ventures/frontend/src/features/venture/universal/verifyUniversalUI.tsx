import { formatINR } from '../../../shared/formatters';
import { buildUniversalVentureModel } from './universalVentureModel';
import { readStoryFacts, rupees } from './story/storyFacts';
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
    founder_identity_visible: true,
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

/** One section of the page: from its id up to the next section, whatever the order on the page. */
function sliceSection(html: string, sectionId: string): string {
  const startIdx = html.indexOf(`id="${sectionId}"`);
  assert(startIdx !== -1, `Section #${sectionId} missing from rendered HTML`);
  const rest = html.slice(startIdx + 1).search(/id="(?:sec|part)-/);
  return rest === -1 ? html.slice(startIdx) : html.slice(startIdx, startIdx + 1 + rest);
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
    connectHtml.includes('Send Question'),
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
  const ticketHtml = sliceSection(html, 'sec-ticket');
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
  const revHtml = sliceSection(html, 'sec-revenue');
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
  const spendHtml = sliceSection(html, 'sec-spend');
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

const SECTION_IDS: Record<number, string[]> = {
  1: ['sec-overview'],
  2: ['sec-fit'],
  3: ['sec-performance'],
  4: ['sec-market'],
  5: ['sec-funding'],
  6: ['sec-spend'],
  7: ['sec-ticket'],
  8: ['sec-money'],
  9: ['sec-revenue'],
  10: ['sec-recovery'],
  11: ['sec-team'],
  12: ['sec-readiness'],
  13: ['sec-rights'],
  14: ['sec-risks', 'sec-evidence'],
  15: ['sec-act'],
};

const sliceSectionByNumber = (html: string, sectionNumber: number): string =>
  (SECTION_IDS[sectionNumber] ?? []).map((id) => sliceSection(html, id)).join('');

/** The parts of the page an investor reads, in the agreed order. */
const PAGE_ORDER = [
  'sec-overview',
  'sec-story',
  'sec-fit',
  'sec-spend',
  'sec-money-back',
  'sec-ticket',
  'sec-risks',
  'sec-evidence',
  'sec-team',
  'sec-act',
];

const INTERNAL_WORDING =
  /legacy|CALC-\d|post-consent|insufficient inputs|unstructured|not computed|mandate|backend (?:calc|financial)|\bv2\b|Section 14/i;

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
    html.includes('What the founder told us') && html.includes('Founder-reported'),
    `B-6 UI (${seed.id}): must mark what comes only from the founder`
  );
  const positions = PAGE_ORDER.map((id) => html.indexOf(`id="${id}"`));
  assert(
    positions.every((pos, i) => pos !== -1 && (i === 0 || pos > positions[i - 1])),
    `Order UI (${seed.id}): the page must follow the agreed order`
  );
  const beforeRisks = html.slice(0, html.indexOf('id="sec-risks"'));
  assert(
    (beforeRisks.match(/<details/g) ?? []).length === (beforeRisks.match(/<\/details>/g) ?? []).length &&
      !sliceSection(html, 'sec-risks').includes('<details'),
    `Risks UI (${seed.id}): risks must never be folded away`
  );
  assert(
    sliceSection(html, 'sec-risks').includes('you could lose some or all of'),
    `Risks UI (${seed.id}): the loss warning must always be shown`
  );
  assert(!html.includes('Not yet provided by the founder'), `Short page (${seed.id}): empty parts belong in the list, not in boxes`);
  const words = unescapeHtml(html).replace(/<[^>]*>/g, ' ').match(INTERNAL_WORDING);
  assert(!words, `Wording UI (${seed.id}): internal wording "${words?.[0]}" shown to investors`);
  assert(!/%\s*Match/i.test(html), `B-6 UI (${seed.id}): must not show % Match`);

  for (const entry of LEGACY_FIELD_MAP) {
    if (entry.renderMode === 'LABEL_SUFFIX') continue;
    const containerObj = (seed as unknown as Record<string, unknown>)[entry.container] as
      | Record<string, unknown>
      | undefined;
    if (!containerObj || !(entry.key in containerObj)) continue;
    const rawVal = containerObj[entry.key];

    if (entry.container === 'venture_story' && entry.key === 'current_position') {
      const story = unescapeHtml(sliceSection(html, 'sec-story').replace(/<[^>]*>/g, ''));
      assert(story.includes(String(rawVal)), `Story UI (${seed.id}): where the business stands must be told in the story`);
      assert(!unescapeHtml(html.slice(html.indexOf('id="part-numbers"'))).includes(String(rawVal)), `Story UI (${seed.id}): it must not be repeated further down`);
      continue;
    }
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
      // Story text has marked figures and tappable words inside the sentence
      unescapeHtml(sliceSectionByNumber(html, entry.section).replace(/<[^>]*>/g, '')).includes(formatted) ||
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
  const spendPlain = unescapeHtml(sliceSection(html, 'sec-spend'));
  assert(
    spendPlain.includes('Founder note:') &&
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
  assert(perfPlain.includes('₹3.2 Lakh'), 'R2-1 UI: custom_answers.declared_monthly_revenue rendered in #sec-performance');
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

// 11. R3-1 UI: Section 3 partial redaction shows authorized ₹90 Lakh + locked cells, all-provided hides locks, all-redacted hides ₹ values
{
  const redactedMoney = { status: 'REDACTED_PRE_CONSENT', value: null } as any;
  const r3Partial = makeFixtureVenture({
    id: 'ven-ui-r3-1-partial',
    custom_answers: { schema_version: '2.0' },
    operating_track_record: {
      schema_version: '2.0',
      annual_financials: [
        {
          period: 'FY24',
          period_type: 'FULL_FY',
          period_end: '2024-03-31',
          data_classification: 'HISTORICAL',
          revenue_inr: { status: 'PROVIDED', value: 9000000 },
          direct_costs_inr: { status: 'PROVIDED', value: 4500000 },
          fixed_opex_inr: { status: 'PROVIDED', value: 1800000 },
          variable_opex_inr: { status: 'PROVIDED', value: 900000 },
          ebitda_inr: { status: 'PROVIDED', value: 1800000 },
          interest_expense_inr: { status: 'PROVIDED', value: 200000 },
          net_profit_inr: redactedMoney,
          operating_cash_flow_inr: redactedMoney,
          cogs_inr: redactedMoney,
        },
      ],
      current_position: {
        cash_and_equivalents_inr: { status: 'PROVIDED', value: 1200000 },
        total_debt_inr: redactedMoney,
      },
    },
    growth_plan: { schema_version: '2.0' },
    continuity_plan: { schema_version: '2.0' },
  });

  const partialHtml = renderToStaticMarkup(
    <UniversalVenturePDP venture={r3Partial} currentUser={null} {...noopHandlers} />
  );
  const partialS3 = unescapeHtml(sliceSectionByNumber(partialHtml, 3));
  assert(partialS3.includes('₹90 Lakh'), 'R3-1 UI: partial S3 shows ₹90 Lakh revenue');
  assert(partialS3.includes('₹18 Lakh'), 'R3-1 UI: partial S3 shows ₹18 Lakh EBITDA');
  assert(partialS3.includes('₹12 Lakh'), 'R3-1 UI: partial S3 shows available balance-sheet cash');
  assert(partialS3.includes('Shared after approval'), 'R3-1 UI: partial S3 shows locked Shared after approval cells');
  assert(
    partialS3.includes('Detailed financial statements and balance-sheet disclosures unlock after connection approval.'),
    'R3-1 UI: partial S3 shows unlock note under table'
  );

  const r3AllProvided = makeFixtureVenture({
    id: 'ven-ui-r3-1-available',
    custom_answers: { schema_version: '2.0' },
    operating_track_record: {
      schema_version: '2.0',
      annual_financials: [
        {
          period: 'FY24',
          period_type: 'FULL_FY',
          period_end: '2024-03-31',
          data_classification: 'HISTORICAL',
          revenue_inr: { status: 'PROVIDED', value: 9000000 },
          direct_costs_inr: { status: 'PROVIDED', value: 4500000 },
          fixed_opex_inr: { status: 'PROVIDED', value: 1800000 },
          variable_opex_inr: { status: 'PROVIDED', value: 900000 },
          ebitda_inr: { status: 'PROVIDED', value: 1800000 },
          interest_expense_inr: { status: 'PROVIDED', value: 200000 },
          net_profit_inr: { status: 'PROVIDED', value: 1100000 },
          operating_cash_flow_inr: { status: 'PROVIDED', value: 1400000 },
          cogs_inr: { status: 'PROVIDED', value: 4500000 },
        },
      ],
    },
    growth_plan: { schema_version: '2.0' },
    continuity_plan: { schema_version: '2.0' },
  });
  const availableS3 = unescapeHtml(
    sliceSectionByNumber(
      renderToStaticMarkup(<UniversalVenturePDP venture={r3AllProvided} currentUser={null} {...noopHandlers} />),
      3
    )
  );
  assert(availableS3.includes('₹90 Lakh') && availableS3.includes('₹11 Lakh'), 'R3-1 UI: all-provided S3 renders all figures');
  assert(!availableS3.includes('Shared after approval'), 'R3-1 UI: all-provided S3 has no locked cells');

  const r3AllRedacted = makeFixtureVenture({
    id: 'ven-ui-r3-1-all-redacted',
    custom_answers: { schema_version: '2.0' },
    operating_track_record: {
      schema_version: '2.0',
      annual_financials: [
        {
          period: 'FY24',
          period_type: 'FULL_FY',
          period_end: '2024-03-31',
          data_classification: 'HISTORICAL',
          revenue_inr: redactedMoney,
          direct_costs_inr: redactedMoney,
          fixed_opex_inr: redactedMoney,
          variable_opex_inr: redactedMoney,
          ebitda_inr: redactedMoney,
          interest_expense_inr: redactedMoney,
          net_profit_inr: redactedMoney,
          operating_cash_flow_inr: redactedMoney,
          cogs_inr: redactedMoney,
        },
      ],
    },
    growth_plan: { schema_version: '2.0' },
    continuity_plan: { schema_version: '2.0' },
  });
  const redactedS3 = unescapeHtml(
    sliceSectionByNumber(
      renderToStaticMarkup(<UniversalVenturePDP venture={r3AllRedacted} currentUser={null} {...noopHandlers} />),
      3
    )
  );
  assert(!redactedS3.includes('₹'), 'R3-1 UI: all-redacted S3 contains zero ₹ values');
  assert(redactedS3.includes('Shared after approval'), 'R3-1 UI: all-redacted S3 renders locked table cells');
}

// 12. R3-2 & R3-3 UI: Section 14 founder_evidence.claims[] outside <details> + entity_metadata visibility & redaction
{
  const r3TrustHtml = renderToStaticMarkup(
    <UniversalVenturePDP
      venture={makeFixtureVenture({
        id: 'ven-ui-r3-2-3',
        verification_status: 'PARTIALLY_VERIFIED',
        custom_answers: {
          schema_version: '2.0',
          founder_evidence: {
            claims: [
              {
                claim_id: 'c1',
                claim_key: 'gst_turnover',
                label: 'Audited FY24 Revenue Certificate',
                section: 'Business Performance',
                reporting_period: 'FY24',
                data_classification: 'HISTORICAL',
                confidentiality_level: 'AUTHORIZED_INVESTOR',
                submission_status: 'SUBMITTED',
                source: 'CA Certificate #441',
                evidence_ref: 'REF-CA-441',
                nested: { reviewer_notes: 'UI_SECRET_REVIEWER_NOTE' },
              },
              {
                claim_id: 'c2',
                label: 'Confidential Evidence Claim (Disclosed Post-Consent)',
                submission_status: 'REDACTED_PRE_CONSENT',
                redacted: true,
                source: 'UI_REDACTED_CLAIM_SOURCE',
                evidence_ref: 'UI_REDACTED_CLAIM_REF',
                note: 'Unlocks post consent.',
              },
              {
                claim_id: 'c3',
                label: 'Founder Self-Marked Verified Claim',
                status: 'VERIFIED',
                source: 'Internal Deck',
              },
            ],
          },
          entity_metadata: {
            legal_entity_type: 'Private Limited',
            incorporation_year: 2020,
            cin_llpin: 'U12345KA2020PTC000000',
            gstin: '29ABCDE1234F1Z5',
          },
        },
        operating_track_record: { schema_version: '2.0' },
        growth_plan: { schema_version: '2.0' },
        continuity_plan: { schema_version: '2.0' },
      })}
      currentUser={null}
      {...noopHandlers}
    />
  );

  const s1Html = unescapeHtml(sliceSectionByNumber(r3TrustHtml, 1));
  assert(!s1Html.includes('U12345KA2020PTC000000') && !s1Html.includes('29ABCDE1234F1Z5'), 'R3-3 UI: no CIN/GSTIN in Section 1');

  const s14Html = sliceSectionByNumber(r3TrustHtml, 14);
  const s14Plain = unescapeHtml(s14Html);
  const s14OutsideDetails = unescapeHtml(s14Html.replace(/<details[\s\S]*?<\/details>/g, ''));

  assert(s14OutsideDetails.includes('Papers from the founder'), 'R3-2 UI: Papers from the founder heading visible outside <details>');
  assert(s14OutsideDetails.includes('Audited FY24 Revenue Certificate'), 'R3-2 UI: authorized claim label outside <details>');
  assert(s14OutsideDetails.includes('CA Certificate #441'), 'R3-2 UI: authorized claim source outside <details>');
  assert(s14OutsideDetails.includes('REF-CA-441'), 'R3-2 UI: authorized claim ref outside <details>');
  assert(s14OutsideDetails.includes('Confidential Evidence Claim'), 'R3-2 UI: redacted stub label rendered');
  assert(s14OutsideDetails.includes('Unlocks post consent.'), 'R3-2 UI: redacted stub note rendered');
  assert(!s14Plain.includes('UI_REDACTED_CLAIM_SOURCE') && !s14Plain.includes('UI_REDACTED_CLAIM_REF'), 'R3-2 UI: redacted stub never shows source/ref');
  assert(!s14Plain.includes('UI_SECRET_REVIEWER_NOTE'), 'R3-2 UI: nested reviewer_notes never rendered');

  const claimsBlockStart = s14Html.indexOf('Papers from the founder');
  const entityBlockStart = s14Html.indexOf('Company registration');
  assert(claimsBlockStart !== -1 && entityBlockStart !== -1, 'R3-2/R3-3 UI: both blocks present in Section 14');
  const claimsBlockHtml = s14Html.slice(claimsBlockStart, entityBlockStart);
  assert(!claimsBlockHtml.includes('nv-status-pill verified'), 'R3-2 UI: founder claim status=VERIFIED never gets verified tone class');
  assert(claimsBlockHtml.includes('Founder-reported'), 'R3-2 UI: founder claims carry Founder-reported badge');

  assert(s14OutsideDetails.includes('U12345KA2020PTC000000'), 'R3-3 UI: CIN shown in Company registration');
  assert(s14OutsideDetails.includes('29ABCDE1234F1Z5'), 'R3-3 UI: GSTIN shown in Company registration');

  // Empty claims -> no list, and redacted CIN/GSTIN -> Shared after approval with zero CIN pattern
  const r3RedactedEntityHtml = renderToStaticMarkup(
    <UniversalVenturePDP
      venture={makeFixtureVenture({
        id: 'ven-ui-r3-redacted-entity',
        custom_answers: {
          schema_version: '2.0',
          founder_evidence: { claims: [] },
          entity_metadata: {
            legal_entity_type: 'Private Limited',
            incorporation_year: 2020,
            cin_llpin: null,
            gstin: null,
            cin_llpin_redacted: true,
            gstin_redacted: true,
          },
        },
        operating_track_record: { schema_version: '2.0' },
        growth_plan: { schema_version: '2.0' },
        continuity_plan: { schema_version: '2.0' },
      })}
      currentUser={null}
      {...noopHandlers}
    />
  );
  const redactedEntityPlain = unescapeHtml(sliceSectionByNumber(r3RedactedEntityHtml, 14));
  assert(!redactedEntityPlain.includes('Papers from the founder'), 'R3-2 UI: no claims -> no list rendered');
  assert(redactedEntityPlain.includes('Company registration') && redactedEntityPlain.includes('Shared after approval'), 'R3-3 UI: redacted CIN/GSTIN shows Shared after approval');
  assert(!/[UL]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}/.test(unescapeHtml(r3RedactedEntityHtml)), 'R3-3 UI: no CIN pattern anywhere in page HTML when redacted');
}

// 13. R4-1 UI: RESTRICTED_REVIEWER vs POST_CONSENT pills & table notes across S3 and S14
{
  const r4ReviewerVenture = makeFixtureVenture({
    id: 'ven-ui-r4-1-reviewer',
    custom_answers: {
      schema_version: '2.0',
      founder_evidence: {
        claims: [
          {
            claim_id: 'clm-rev',
            label: 'Restricted Reviewer Evidence Claim',
            confidentiality_level: 'RESTRICTED_REVIEWER',
            submission_status: 'REDACTED_PRE_CONSENT',
            redacted: true,
            source: null,
            evidence_ref: null,
          },
          {
            claim_id: 'clm-post',
            label: 'Confidential Evidence Claim (Disclosed Post-Consent)',
            confidentiality_level: 'POST_CONSENT',
            submission_status: 'REDACTED_PRE_CONSENT',
            redacted: true,
            source: null,
            evidence_ref: null,
          },
        ],
      },
    },
    operating_track_record: {
      schema_version: '2.0',
      annual_financials: [
        {
          period: 'FY24',
          period_type: 'FULL_FY',
          period_end: '2024-03-31',
          data_classification: 'HISTORICAL',
          revenue_inr: { status: 'PROVIDED', value: 9000000 },
          direct_costs_inr: { status: 'PROVIDED', value: 4500000 },
          fixed_opex_inr: { status: 'PROVIDED', value: 1800000 },
          variable_opex_inr: { status: 'PROVIDED', value: 900000 },
          ebitda_inr: { status: 'PROVIDED', value: 1800000 },
          interest_expense_inr: { status: 'PROVIDED', value: 200000 },
          net_profit_inr: {
            status: 'REDACTED_PRE_CONSENT',
            value: null,
            confidentiality: 'RESTRICTED_REVIEWER',
          } as any,
          operating_cash_flow_inr: { status: 'PROVIDED', value: 1400000 },
        },
      ],
    },
    calculated_metrics: {
      schema_version: '2.0',
      metrics: {
        net_profit_margin_pct: {
          status: 'REDACTED_PRE_CONSENT',
          value: null,
          unit: 'PERCENT',
          formula_version: '2.0',
          measurement_period: 'FY24',
          assumptions: [],
          source_inputs: ['net_profit_inr'],
          confidentiality: 'RESTRICTED_REVIEWER',
        },
      },
    },
    growth_plan: { schema_version: '2.0' },
    continuity_plan: { schema_version: '2.0' },
  });

  const r4Html = renderToStaticMarkup(
    <UniversalVenturePDP venture={r4ReviewerVenture} currentUser={null} {...noopHandlers} />
  );
  const r4S3 = unescapeHtml(sliceSectionByNumber(r4Html, 3));
  assert(r4S3.includes('₹90 Lakh'), 'R4-1 UI: S3 shows authorized ₹90 Lakh revenue');
  assert(r4S3.includes('Restricted by Reviewer'), 'R4-1 UI: S3 shows Restricted by Reviewer for reviewer-restricted cell & metric');
  assert(!r4S3.includes('Shared after approval'), 'R4-1 UI: S3 never shows Shared after approval when all locked items are reviewer-restricted');
  assert(
    r4S3.includes('Some figures are restricted by the platform reviewer.'),
    'R4-1 UI: S3 shows reviewer-restricted table note when no locked item is POST_CONSENT'
  );
  assert(
    !r4S3.includes('Detailed financial statements and balance-sheet disclosures unlock after connection approval.'),
    'R4-1 UI: S3 omits consent unlock note when no locked item is POST_CONSENT'
  );

  // Period redacted at POST_CONSENT -> Shared after approval (unchanged) + unlock note
  const r4PostVenture = makeFixtureVenture({
    id: 'ven-ui-r4-1-post',
    custom_answers: { schema_version: '2.0' },
    operating_track_record: {
      schema_version: '2.0',
      annual_financials: [
        {
          period: 'FY24',
          period_type: 'FULL_FY',
          period_end: '2024-03-31',
          data_classification: 'HISTORICAL',
          revenue_inr: { status: 'PROVIDED', value: 9000000 },
          direct_costs_inr: { status: 'PROVIDED', value: 4500000 },
          fixed_opex_inr: { status: 'PROVIDED', value: 1800000 },
          variable_opex_inr: { status: 'PROVIDED', value: 900000 },
          ebitda_inr: { status: 'PROVIDED', value: 1800000 },
          interest_expense_inr: { status: 'PROVIDED', value: 200000 },
          net_profit_inr: {
            status: 'REDACTED_PRE_CONSENT',
            value: null,
            confidentiality: 'POST_CONSENT',
          } as any,
          operating_cash_flow_inr: { status: 'PROVIDED', value: 1400000 },
        },
      ],
    },
    growth_plan: { schema_version: '2.0' },
    continuity_plan: { schema_version: '2.0' },
  });
  const r4PostS3 = unescapeHtml(
    sliceSectionByNumber(
      renderToStaticMarkup(<UniversalVenturePDP venture={r4PostVenture} currentUser={null} {...noopHandlers} />),
      3
    )
  );
  assert(r4PostS3.includes('Shared after approval'), 'R4-1 UI: POST_CONSENT period cell shows Shared after approval');
  assert(
    r4PostS3.includes('Detailed financial statements and balance-sheet disclosures unlock after connection approval.'),
    'R4-1 UI: POST_CONSENT period shows unlock note'
  );

  // S14 claim stubs: RESTRICTED_REVIEWER -> Restricted by Reviewer; POST_CONSENT -> Shared after approval
  const r4S14 = unescapeHtml(sliceSectionByNumber(r4Html, 14));
  const revClaimIdx = r4S14.indexOf('Restricted Reviewer Evidence Claim');
  const postClaimIdx = r4S14.indexOf('Confidential Evidence Claim');
  assert(revClaimIdx !== -1 && postClaimIdx !== -1, 'R4-1 UI: both claim stubs present in S14');
  const revClaimChunk = r4S14.slice(revClaimIdx, postClaimIdx);
  const postClaimChunk = r4S14.slice(postClaimIdx, postClaimIdx + 300);
  assert(revClaimChunk.includes('Restricted by Reviewer'), 'R4-1 UI: reviewer claim stub shows Restricted by Reviewer');
  assert(!revClaimChunk.includes('Shared after approval'), 'R4-1 UI: reviewer claim stub never shows Shared after approval');
  assert(postClaimChunk.includes('Shared after approval'), 'R4-1 UI: POST_CONSENT claim stub shows Shared after approval');
}

// The pictures show only what the founder wrote
{
  const facts = (id: string) => readStoryFacts(ALL_SEED_VENTURES.find((v) => v.id === id)!);
  const scenes = Object.fromEntries(ALL_SEED_VENTURES.map((v) => [v.id, readStoryFacts(v).scene?.kind]));
  assert(new Set(Object.values(scenes)).size === ALL_SEED_VENTURES.length, `Pictures: every demo venture has its own drawing, got ${JSON.stringify(scenes)}`);
  assert(facts('ven-malabar-01').security?.value === null, 'Pictures: a value that is only in a sentence is not compared');

  const terms = (arrangement_details: Record<string, unknown>, venture_story: Record<string, unknown> = {}) =>
    readStoryFacts(makeFixtureVenture({ business_context: '', arrangement_details, venture_story } as never));
  // The founder keeps 74% and offers 26%: 74% must never be shown as the offer
  for (const text of ['Founder retains 74% and offers 26%', '74% retained, 26% offered', '26% (founder keeps 74%)', '26% or 18% debt', 'Up to 26%']) {
    assert(terms({ equity_offered: text }).moneyBack === null, `Share: "${text}" is unclear and must not be drawn`);
  }
  assert(terms({}, { investment_proposal: 'Founder keeps a 74% equity stake.' }).moneyBack === null, 'Share: never read from a sentence');
  assert(JSON.stringify(terms({ equity_offered: '12.5% to 15.0%' }).moneyBack) === '{"kind":"share","from":12.5,"to":15}', 'Share: a clear range is drawn');

  // Loans: the picture and "Try an amount" must agree, and an unknown plan is never guessed
  const debt = (type?: string) => ({ loan_amount: 2500000, arrangement_specific: { debt: { interest_rate_pct: 18, tenure_months: 18, repayment_structure_type: type } } });
  const plan = (t: Record<string, unknown>) => {
    const money = terms(t).moneyBack;
    return money?.kind === 'loan' ? money.plan : undefined;
  };
  const emi = plan(debt('EMI_REDUCING_BALANCE'));
  const tried = buildUniversalVentureModel(
    makeFixtureVenture({ proposed_arrangement: 'DEBT', capital_target: 2500000, ticket_min: 2500000, ticket_max: 2500000, arrangement_details: debt('EMI_REDUCING_BALANCE') }),
    { selectedAmountINR: 2500000 }
  ).sections.interactiveMyMoney.data.schedule;
  assert(emi?.type === 'EMI' && emi.atEnd === 0 && emi.monthly === tried?.[0].totalINR && emi.total === tried?.[1].totalINR, `Loan: EMI must match "Try an amount", got ${JSON.stringify({ emi, tried })}`);
  assert(plan(debt('SIMPLE_MONTHLY_BULLET'))?.monthly === 37500, 'Loan: interest first, everything at the end');
  assert(plan(debt()) === null, 'Loan: no repayment type, no plan');
  const old = { loan_amount: 2500000, tenure_months: 18, interest_rate: '18.0% per annum' };
  assert(plan({ ...old, calculation_basis: 'EMI of ₹1,59,514 per month', total_interest_payable: 371252 }) === null, 'Loan: an EMI in words is not drawn as interest only');
  assert(plan({ ...old, calculation_basis: 'Monthly interest on reducing balance', total_interest_payable: 675000 }) === null, 'Loan: reducing balance is not interest only');

  // Plans are not achievements
  const says = (current_position: string) => terms({}, { current_position });
  assert(says('620 daily orders from 3 dark stores').scene?.kind === 'orders', 'Counts: today is drawn');
  for (const text of ['Targeting 620 daily orders from 3 dark stores', 'We plan 620 daily orders and 3 dark stores', '620 daily orders from 3 dark stores by March 2027', 'Projected 620 daily orders, 3 dark stores']) {
    assert(says(text).scene?.kind !== 'orders', `Counts: "${text}" is a plan`);
  }
  assert(says('Expected to be 60% complete by June').progress === null && says('Work is 60% complete').progress?.pct === 60, 'Counts: expected progress is not progress');

  for (const [amount, shown] of [[9999999, '₹1 Cr'], [9994999, '₹99.95 Lakh'], [92000000, '₹9.2 Cr'], [150000, '₹1.5 Lakh'], [99999, '₹99,999'], [15000000000, '₹1,500 Cr'], [-150000, '-₹1.5 Lakh']] as const) {
    assert(formatINR(amount) === shown, `Amounts: ${amount} must read ${shown}, got ${formatINR(amount)}`);
  }
  for (const [text, value] of [['₹1.15 Cr', 11500000], ['₹14 Lakhs', 1400000], ['₹1,59,514', 159514], ['₹50k', 50000], ['₹6–7 Cr', null], ['₹6 to ₹7 Cr', null]] as const) {
    assert(rupees(text) === value, `Amounts: "${text}" must be read as ${value}, got ${rupees(text)}`);
  }

  const bare = makeFixtureVenture({ venture_story: undefined, arrangement_details: undefined, business_context: 'We make films.' });
  const none = readStoryFacts(bare);
  assert(none.moneyBack === null && none.security === null && none.progress === null, 'Pictures: nothing is drawn without numbers');
  assert(none.scene?.kind === 'pieces', 'Pictures: a new venture shows the amount needed in pieces');
  assert(readStoryFacts({ ...bare, capital_target: 0, ticket_min: null as never }).scene === null, 'Pictures: no amounts, no drawing');

  const hidden = readStoryFacts({
    ...bare,
    venture_story: { current_position: { status: 'REDACTED', note: '60% complete' }, opportunity: { status: 'REDACTED' } },
    arrangement_details: { loan_amount: { status: 'REDACTED' }, tenure_months: { status: 'REDACTED' }, collateral_valuation: { status: 'REDACTED' } },
  } as unknown as VentureDetail);
  assert(hidden.progress === null && hidden.moneyBack === null && hidden.security === null, 'Pictures: hidden information is never drawn');

  const photoPage = (url: string) =>
    renderToStaticMarkup(<UniversalVenturePDP venture={{ ...bare, gallery_urls: [url] }} currentUser={null} {...noopHandlers} />);
  assert(photoPage('https://files.example.in/plant.jpg').includes('plant.jpg'), "Photos: a founder's own photo is shown");
  assert(!photoPage('https://images.unsplash.com/photo-1').includes('unsplash'), 'Photos: a stock photo is never shown');

  for (const seed of ALL_SEED_VENTURES) {
    const page = renderToStaticMarkup(<UniversalVenturePDP venture={seed} currentUser={null} {...noopHandlers} />);
    assert(!page.includes('nvs-spend'), `Spending (${seed.id}): amounts from the founder's sentence are never drawn`);
    assert(page.includes('id="sec-spend"'), `Spending (${seed.id}): the written explanation stays`);
  }
}

// Founder identity: hidden when the flag is false AND when it is missing from the reply
for (const flag of [false, undefined] as const) {
  const v = {
    ...ALL_SEED_VENTURES[0],
    founder_name: 'Leaky Founder',
    founder_title: 'Leaky Title',
    founder_identity_visible: flag,
  } as VentureDetail;
  const html = renderToStaticMarkup(<UniversalVenturePDP venture={v} currentUser={null} {...noopHandlers} />);
  assert(!html.includes('Leaky'), `Identity UI: founder must stay hidden when the flag is ${String(flag)}`);
  assert(html.includes('shared once your connection is approved'), 'Identity UI: hidden founder is explained');
}


// Warnings that live in the folded parts are repeated next to the risks, so nobody has to open anything to see them
{
  const html = renderToStaticMarkup(
    <UniversalVenturePDP
      venture={makeFixtureVenture({
        id: 'ven-ui-warnings',
        custom_answers: { schema_version: '2.0' },
        operating_track_record: { schema_version: '2.0' },
        growth_plan: { schema_version: '2.0' },
        continuity_plan: { schema_version: '2.0' },
        arrangement_details: {
          returns: {
            repayment_conflict_note: 'WARN_CONFLICT order is disputed',
            downside_assumptions: 'WARN_DOWNSIDE sales may halve',
          },
        },
      })}
      currentUser={null}
      {...noopHandlers}
    />
  );
  const risks = sliceSection(html, 'sec-risks');
  assert(risks.includes('WARN_CONFLICT'), 'Risks UI: a payout conflict is shown next to the risks');
  assert(risks.includes('WARN_DOWNSIDE'), 'Risks UI: the bad-case note is shown next to the risks');
}

console.log('verifyUniversalUI: ALL UI CHECKS PASSED');

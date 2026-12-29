/**
 * Static SSR and helper regression verification for PR #8 T2B-01 Founder Preview integration.
 * Note: `renderToStaticMarkup` does not run `useEffect` lifecycle hooks; mounted browser
 * interaction verification covers live `FounderVenturePreview` mode switching and network guards.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import type { User, VentureDetail } from '../../shared/types.ts';
import { VenturePDPView } from '../venture/VenturePDPView.tsx';
import { getShareButtonState, runPreviewSafeAction } from '../venture/universal/universalSelection.ts';
import { FounderVenturePreview } from './FounderVenturePreview.tsx';
import { resolveFounderApiBase } from './founderApi.ts';
import { buildOfflinePreviewProjection } from './founderPreviewVisibility.ts';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`FounderPreview assertion failed: ${message}`);
  }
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

function extractButtonHtml(html: string, labelFragment: string): string {
  const idx = html.indexOf(labelFragment);
  assert(idx !== -1, `Button containing "${labelFragment}" not found in HTML`);
  const start = html.lastIndexOf('<button', idx);
  const end = html.indexOf('</button>', idx);
  assert(start !== -1 && end !== -1, `Could not isolate <button> for "${labelFragment}"`);
  return html.slice(start, end + '</button>'.length);
}

const FOUNDER_USER: User = {
  id: 'usr-fnd-t2b01',
  email: 'founder.t2b01@nivesha.in',
  full_name: 'Karthik Rao',
  role: 'FOUNDER',
  firm_or_company: 'Garuda Pictures Pvt Ltd',
  title: 'Producer',
  created_at: '2026-01-01T00:00:00Z',
};

const INVESTOR_USER: User = {
  id: 'usr-inv-t2b01',
  email: 'investor.t2b01@nivesha.in',
  full_name: 'Rohan Varma',
  role: 'INVESTOR',
  firm_or_company: 'Peak India Capital',
  title: 'Managing Partner',
  created_at: '2026-01-01T00:00:00Z',
};

function makePreviewTestVenture(): VentureDetail {
  return {
    id: 'ven-t2b01-preview',
    founder_id: FOUNDER_USER.id,
    founder_name: FOUNDER_USER.full_name,
    founder_identity_visible: true,
    founder_title: 'Producer',
    company_name: 'Garuda Pictures Pvt Ltd',
    tag_line: 'Mythological feature film production slate',
    business_context: 'Confirmed theatrical & OTT production plan.',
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
    arrangement_details: {
      unit_price: 2500000,
      total_units: 24,
      capital_and_valuation: {
        cap_table: [{ holder: 'Promoter Family HoldCo', ownership_pct: 78 }],
        partial_funding_strategy: 'POST_CONSENT_BRIDGE_STRATEGY_T2B',
      },
    },
    operating_track_record: {
      schema_version: '2.0',
      annual_financials: [
        {
          period: 'FY24-25',
          period_type: 'FULL_FY',
          period_end: '2025-03-31',
          data_classification: 'HISTORICAL',
          revenue_inr: { status: 'PROVIDED', value: 10000000, confidentiality: 'AUTHORIZED_INVESTOR' },
          direct_costs_inr: { status: 'PROVIDED', value: 4000000, confidentiality: 'POST_CONSENT' },
          fixed_opex_inr: { status: 'PROVIDED', value: 1500000, confidentiality: 'POST_CONSENT' },
          variable_opex_inr: { status: 'PROVIDED', value: 1000000, confidentiality: 'POST_CONSENT' },
          ebitda_inr: { status: 'PROVIDED', value: 3500000, confidentiality: 'AUTHORIZED_INVESTOR' },
          interest_expense_inr: { status: 'PROVIDED', value: 200000, confidentiality: 'POST_CONSENT' },
          net_profit_inr: { status: 'PROVIDED', value: 1200000, confidentiality: 'POST_CONSENT' },
        },
      ],
    },
    growth_plan: {
      schema_version: '2.0',
      growth_drivers: {
        scenarios: {
          base: { projected_incremental_revenue_inr: 4500000, assumptions: 'POST_CONSENT_SCENARIO_ASSUMP' },
        },
      },
    },
    continuity_plan: {
      schema_version: '2.0',
      founder_governance: {
        founder_ownership_pct: 78,
        personal_capital_invested_inr: { status: 'PROVIDED', value: 5000000, confidentiality: 'POST_CONSENT' },
      },
    },
    due_diligence_findings: {
      operational_reality: {
        status: 'VERIFIED',
        finding: 'Studio schedule reviewed.',
        internal_notes: 'SECRET_REVIEWER_NOTE_T2B01',
        working_papers: { note: 'SECRET_WORKING_PAPER_T2B01' },
      },
    },
    diligence_brief: {
      financials: {
        title: 'Financial Review',
        description: 'Audited summary.',
        status: 'VERIFIED',
      },
      questions_for_founder: ['Confirm completion bond insurer?'],
    },
    venture_story: {
      governance_risk_exit: {
        legal_disputes: {
          pending_litigation: true,
          details: 'POST_CONSENT_LITIGATION_DETAIL_T2B01',
        },
      },
    },
    custom_answers: {
      schema_version: '2.0',
      business_type: 'FILM_ENTERTAINMENT',
      entity_metadata: {
        cin_llpin: 'U92100TG2020PTC888888',
        gstin: '36AABCG8888R1ZN',
      },
      founder_evidence: {
        claims: [
          {
            claim_id: 'cl-pub',
            label: 'Public Slate Announcement',
            confidentiality_level: 'AUTHORIZED_INVESTOR',
            submission_status: 'SUBMITTED',
          },
          {
            claim_id: 'cl-post',
            label: 'POST_CONSENT_DISTRIBUTION_LOG_T2B01',
            confidentiality_level: 'POST_CONSENT',
            submission_status: 'SUBMITTED',
          },
          {
            claim_id: 'cl-rev',
            label: 'RESTRICTED_REVIEWER_AUDIT_MEMO_T2B01',
            confidentiality_level: 'RESTRICTED_REVIEWER',
            submission_status: 'SUBMITTED',
          },
        ],
      },
    },
    calculated_metrics: {
      schema_version: '2.0',
      metrics: {
        ebitda_margin_pct: {
          status: 'COMPUTED',
          value: '35.0',
          unit: 'PERCENT',
          formula_version: '1.0',
          measurement_period: 'FY24-25',
          assumptions: [],
          source_inputs: ['revenue_inr', 'ebitda_inr'],
          confidentiality: 'AUTHORIZED_INVESTOR',
        },
        net_profit_margin_pct: {
          status: 'COMPUTED',
          value: '12.0',
          unit: 'PERCENT',
          formula_version: '1.0',
          measurement_period: 'FY24-25',
          assumptions: [],
          source_inputs: ['revenue_inr', 'net_profit_inr'],
          confidentiality: 'POST_CONSENT',
        },
        reviewer_stress_ratio: {
          status: 'COMPUTED',
          value: '99.9',
          unit: 'RATIO',
          formula_version: '1.0',
          measurement_period: 'FY24-25',
          assumptions: [],
          source_inputs: [],
          confidentiality: 'RESTRICTED_REVIEWER',
        },
      },
    },
    version: 1,
  };
}

const sourceVenture = makePreviewTestVenture();

// 1. FounderVenturePreview wrapper mounts cleanly in initial pre-consent control state
{
  const wrapperHtml = renderToStaticMarkup(
    <FounderVenturePreview
      venture={sourceVenture}
      currentUser={FOUNDER_USER}
      dbDisconnected={true}
      hasActiveApprovalsOrConnections={true}
      onBackToDashboard={() => undefined}
      onEditSection={() => undefined}
    />
  );
  const plain = unescapeHtml(wrapperHtml);
  assert(plain.includes('Investor: Before Consent'), 'FounderVenturePreview defaults to Before Consent selector');
  assert(plain.includes('aria-label="Back to Dashboard"') || wrapperHtml.includes('aria-label="Back to Dashboard"'), 'Founder Back button preserved');
}

// 2. Pre-Consent Investor Preview Projection & VenturePDPView Forwarded Flags
{
  const preVenture = buildOfflinePreviewProjection(sourceVenture, 'INVESTOR_PRE_CONSENT');
  const html = renderToStaticMarkup(
    <VenturePDPView
      venture={preVenture}
      ventureId={preVenture.id}
      currentUser={FOUNDER_USER}
      isPreviewMode={true}
      isPreviewSimulation={false}
      previewAudience="INVESTOR_PRE_CONSENT"
      onBack={() => undefined}
      onRequestConnection={() => undefined}
      onOpenChat={() => undefined}
      onOpenLogin={() => undefined}
    />
  );
  const plain = unescapeHtml(html);

  assert(plain.includes('Preview Mode · Pre-Consent Investor View'), 'PRE_CONSENT banner label missing');
  assert(!plain.includes('Simulated Preview'), 'PRE_CONSENT must not display Simulated Preview');
  assert(!plain.includes('Selected:'), 'Disabled My Money must not show Selected: amount pill');
  assert(plain.includes('Sharing disabled in preview'), 'PRE_CONSENT Share button label disabled');
  assert(extractButtonHtml(html, 'Sharing disabled in preview').includes('disabled=""'), 'PRE_CONSENT Share button disabled attr');
  assert(plain.includes('Disabled in Preview Mode'), 'PRE_CONSENT Connect panel disabled badge');
  assert(extractButtonHtml(html, 'Send Clarification Question').includes('disabled=""'), 'PRE_CONSENT connection request disabled');
  assert(extractButtonHtml(html, 'Book 15-Min Call').includes('disabled=""'), 'PRE_CONSENT call booking disabled');
  assert(html.includes('<textarea') && html.slice(html.indexOf('<textarea'), html.indexOf('</textarea>')).includes('disabled=""'), 'PRE_CONSENT composer textarea disabled');

  for (const masked of [
    'POST_CONSENT_BRIDGE_STRATEGY_T2B',
    'POST_CONSENT_SCENARIO_ASSUMP',
    'POST_CONSENT_LITIGATION_DETAIL_T2B01',
    'POST_CONSENT_DISTRIBUTION_LOG_T2B01',
    'U92100TG2020PTC888888',
    '36AABCG8888R1ZN',
    'SECRET_REVIEWER_NOTE_T2B01',
    'SECRET_WORKING_PAPER_T2B01',
    'RESTRICTED_REVIEWER_AUDIT_MEMO_T2B01',
  ]) {
    assert(!plain.includes(masked), `PRE_CONSENT leak detected: ${masked}`);
  }
}

// 3. Post-Consent Simulated Investor Preview Projection & VenturePDPView Forwarded Flags
{
  const postVenture = buildOfflinePreviewProjection(sourceVenture, 'INVESTOR_POST_CONSENT');
  assert(postVenture.connection_id === 'preview-simulation', 'Offline post-consent projection marks preview-simulation');
  const html = renderToStaticMarkup(
    <VenturePDPView
      venture={postVenture}
      ventureId={postVenture.id}
      currentUser={FOUNDER_USER}
      isPreviewMode={true}
      isPreviewSimulation={true}
      previewAudience="INVESTOR_POST_CONSENT"
      onBack={() => undefined}
      onRequestConnection={() => undefined}
      onOpenChat={() => undefined}
      onOpenLogin={() => undefined}
    />
  );
  const plain = unescapeHtml(html);

  assert(plain.includes('Simulated Preview · Post-Consent Investor View'), 'POST_CONSENT simulated banner label missing');
  assert(extractButtonHtml(html, 'Sharing disabled in preview').includes('disabled=""'), 'POST_CONSENT Share disabled');
  assert(extractButtonHtml(html, 'Send Question &amp; Open Chat').includes('disabled=""'), 'POST_CONSENT Send Question disabled');
  assert(extractButtonHtml(html, 'Open Direct Chat').includes('disabled=""'), 'POST_CONSENT Direct Chat disabled');
  assert(extractButtonHtml(html, 'Book 15-Min Call').includes('disabled=""'), 'POST_CONSENT Call Booking disabled');
  assert(plain.includes('POST_CONSENT_DISTRIBUTION_LOG_T2B01'), 'POST_CONSENT unlocks Level B claim');
  assert(plain.includes('POST_CONSENT_LITIGATION_DETAIL_T2B01'), 'POST_CONSENT unlocks litigation details');

  for (const secret of [
    'SECRET_REVIEWER_NOTE_T2B01',
    'SECRET_WORKING_PAPER_T2B01',
    'RESTRICTED_REVIEWER_AUDIT_MEMO_T2B01',
    '99.9',
  ]) {
    assert(!plain.includes(secret), `POST_CONSENT exposed reviewer-restricted item: ${secret}`);
  }

  assert(sourceVenture.connection_status === undefined, 'Source venture must not be mutated with connection_status');
  assert(sourceVenture.connection_id === undefined, 'Source venture must not be mutated with connection_id');
}

// 4. Founder Full View Preview Projection & VenturePDPView Forwarded Flags
{
  const fullVenture = buildOfflinePreviewProjection(sourceVenture, 'FOUNDER_FULL');
  const html = renderToStaticMarkup(
    <VenturePDPView
      venture={fullVenture}
      ventureId={fullVenture.id}
      currentUser={FOUNDER_USER}
      isPreviewMode={true}
      isPreviewSimulation={false}
      previewAudience="FOUNDER_FULL"
      onBack={() => undefined}
      onRequestConnection={() => undefined}
      onOpenChat={() => undefined}
      onOpenLogin={() => undefined}
    />
  );
  const plain = unescapeHtml(html);

  assert(plain.includes('Preview Mode · Founder Full View'), 'FOUNDER_FULL banner label missing');
  assert(!plain.includes('Simulated Preview'), 'FOUNDER_FULL must not show Simulated Preview');
  assert(extractButtonHtml(html, 'Sharing disabled in preview').includes('disabled=""'), 'FOUNDER_FULL Share stays disabled');
  assert(extractButtonHtml(html, 'Send Clarification Question').includes('disabled=""'), 'FOUNDER_FULL connection request stays disabled');
  assert(extractButtonHtml(html, 'Book 15-Min Call').includes('disabled=""'), 'FOUNDER_FULL call booking stays disabled');
  assert(plain.includes('Founder Ownership: 78%'), 'FOUNDER_FULL displays own Founder Ownership percentage');
  assert(plain.includes('POST_CONSENT_DISTRIBUTION_LOG_T2B01'), 'FOUNDER_FULL displays Founder POST_CONSENT evidence claim');
  assert(plain.includes('POST_CONSENT_LITIGATION_DETAIL_T2B01'), 'FOUNDER_FULL displays own litigation disclosure');
  assert(fullVenture.custom_answers?.entity_metadata?.cin_llpin === 'U92100TG2020PTC888888', 'FOUNDER_FULL preserves Founder CIN');
  assert(!plain.includes('SECRET_REVIEWER_NOTE_T2B01'), 'FOUNDER_FULL strips private reviewer internal_notes');
  assert(!plain.includes('SECRET_WORKING_PAPER_T2B01'), 'FOUNDER_FULL strips private reviewer working_papers');
}

// 5. Helper guards & Normal Investor PDP Unchanged
{
  let callbackCount = 0;
  assert(runPreviewSafeAction(true, () => { callbackCount += 1; }) === false && callbackCount === 0, 'Preview guard blocks callback');
  assert(getShareButtonState(true, false).disabled === true, 'Share state disabled in preview');

  const normalHtml = renderToStaticMarkup(
    <VenturePDPView
      venture={sourceVenture}
      currentUser={INVESTOR_USER}
      onBack={() => undefined}
      onRequestConnection={() => undefined}
      onOpenChat={() => undefined}
      onOpenLogin={() => undefined}
    />
  );
  const normalPlain = unescapeHtml(normalHtml);
  assert(!normalPlain.includes('nv-univ-preview-banner') && !normalPlain.includes('Preview Mode ·'), 'Normal Investor PDP must not render preview banner');
  assert(!normalPlain.includes('Sharing disabled in preview'), 'Normal Investor PDP enables Share button');
  assert(!extractButtonHtml(normalHtml, 'Share').includes('disabled=""'), 'Normal Share button is clickable');
  assert(!extractButtonHtml(normalHtml, 'Send Clarification Question').includes('disabled=""'), 'Normal Investor enquiry button is clickable');
  assert(!extractButtonHtml(normalHtml, 'Book 15-Min Call').includes('disabled=""'), 'Normal Investor call booking button is clickable');
}

// 6. Configured Founder API base URL resolution (VITE_API_BASE_URL convention)
{
  assert(
    resolveFounderApiBase('http://127.0.0.1:8011/api') === 'http://127.0.0.1:8011/api',
    'Preserves configured VITE_API_BASE_URL without duplicating /api'
  );
  assert(
    resolveFounderApiBase('http://127.0.0.1:8011/api/') === 'http://127.0.0.1:8011/api',
    'Strips trailing slash from configured VITE_API_BASE_URL'
  );
  assert(
    resolveFounderApiBase('  ') === 'http://localhost:8000/api' &&
      resolveFounderApiBase('') === 'http://localhost:8000/api',
    'Falls back cleanly to development localhost:8000/api when unset or blank'
  );
}

console.log('ALL_FOUNDER_PREVIEW_T2B01_STATIC_CHECKS_PASSED');

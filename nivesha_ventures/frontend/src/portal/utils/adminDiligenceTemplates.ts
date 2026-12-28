import type {
  DiligenceItemStatus,
  DueDiligenceItem,
  OverallDiligenceStatus,
} from '../types/admin';
import type { VentureDetail } from '../types/nivesha';
import { formatINR } from './formatters';
import { detectVentureCategory } from './ventureMapping';

interface ItemTemplate {
  id: string;
  requirement: string;
  group: DueDiligenceItem['group'];
  pillarKey: string;
  visibility: DueDiligenceItem['investorVisibility'];
  claimFn: (v: VentureDetail) => string;
  evidenceFn: (v: VentureDetail) => string;
  missingFn?: (v: VentureDetail) => string;
}

function findMatchingClaim(venture: VentureDetail, keywords: string[]): string {
  const claims = Array.isArray(venture.custom_answers?.founder_evidence?.claims)
    ? (venture.custom_answers.founder_evidence.claims as Array<{
        label?: string;
        note?: string;
        source?: string;
        verification_status?: string;
      }>)
    : [];
  const hit = claims.find((c) =>
    keywords.some((kw) => `${c.label || ''} ${c.note || ''}`.toLowerCase().includes(kw)),
  );
  if (!hit) return 'No attached documentary claim on file';
  return `${hit.label || 'Evidence'}: ${hit.note || hit.source || 'Attached'} (${hit.verification_status || 'DECLARED'})`;
}

function findMissingMatch(venture: VentureDetail, keywords: string[]): string {
  const missing = Array.isArray(venture.missing_information) ? venture.missing_information : [];
  const hits = missing.filter((m) => keywords.some((kw) => m.toLowerCase().includes(kw)));
  return hits.length > 0 ? hits.join('; ') : '';
}

function mapBackendPillarFinding(
  venture: VentureDetail,
  pillarKey: string,
): { status: DiligenceItemStatus; note: string } {
  const findings = (venture.due_diligence_findings || {}) as Record<string, unknown>;
  const raw = findings[pillarKey];
  if (typeof raw === 'string' && raw.trim()) {
    const upper = raw.toUpperCase();
    if (upper.includes('DISCREPANCY') || upper.includes('CONFLICT')) {
      return { status: 'Discrepancy Identified', note: raw };
    }
    if (upper === 'VERIFIED' || upper.startsWith('VERIFIED')) {
      return { status: 'Verified', note: raw };
    }
    if (upper.includes('PARTIAL') || upper.includes('UNDER_REVIEW')) {
      return { status: 'Under Review', note: raw };
    }
    if (upper.includes('OPEN_QUESTION') || upper.includes('PENDING')) {
      return { status: 'Pending Evidence', note: raw };
    }
    return { status: 'Under Review', note: raw };
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as { status?: string; note?: string; summary?: string };
    const st = (obj.status || '').toUpperCase();
    const note = obj.note || obj.summary || obj.status || 'Reviewed';
    if (st === 'VERIFIED') return { status: 'Verified', note };
    if (st === 'PARTIALLY_VERIFIED' || st === 'UNDER_REVIEW') return { status: 'Under Review', note };
    if (st === 'DISCREPANCY') return { status: 'Discrepancy Identified', note };
    if (st === 'OPEN_QUESTION' || st === 'PENDING') return { status: 'Pending Evidence', note };
    return { status: 'Under Review', note };
  }
  return { status: 'Not Started', note: 'Pending reviewer assessment' };
}

function buildCommonTemplates(): ItemTemplate[] {
  return [
    {
      id: 'com-founder-bg',
      requirement: '1. Founder and team background',
      group: 'Common',
      pillarKey: 'track_record',
      visibility: 'Post-Consent',
      claimFn: (v) =>
        v.venture_story?.execution_capability ||
        `${v.founder_name || 'Founder'} (${v.founder_title || 'Promoter'})`,
      evidenceFn: (v) => findMatchingClaim(v, ['founder', 'experience', 'director', 'team']),
      missingFn: (v) => findMissingMatch(v, ['founder', 'team', 'bio']),
    },
    {
      id: 'com-entity-reg',
      requirement: '2. Business entity and registration',
      group: 'Common',
      pillarKey: 'operational_reality',
      visibility: 'Post-Consent',
      claimFn: (v) =>
        v.custom_answers?.entity_meta?.legal_entity_type ||
        `${v.company_name} (${v.location})`,
      evidenceFn: (v) => findMatchingClaim(v, ['cin', 'gst', 'rera', 'registration', 'license']),
      missingFn: (v) => findMissingMatch(v, ['cin', 'gst', 'registration', 'incorporation']),
    },
    {
      id: 'com-ownership-gov',
      requirement: '3. Ownership and governance',
      group: 'Common',
      pillarKey: 'business_continuity',
      visibility: 'Post-Consent',
      claimFn: (v) =>
        v.continuity_plan?.ownership_governance ||
        v.continuity_plan?.founder_governance?.role_and_authority ||
        'Governance structure per founder declaration',
      evidenceFn: (v) => findMatchingClaim(v, ['shareholding', 'ownership', 'board', 'partner']),
    },
    {
      id: 'com-biz-model',
      requirement: '4. Business model and current operations',
      group: 'Common',
      pillarKey: 'operational_reality',
      visibility: 'Pre-Consent',
      claimFn: (v) => v.diligence_brief?.business_model?.description || v.business_context,
      evidenceFn: (v) => findMatchingClaim(v, ['order', 'revenue', 'customer', 'operations', 'facility']),
    },
    {
      id: 'com-hist-fin',
      requirement: '5. Historical financial information',
      group: 'Common',
      pillarKey: 'track_record',
      visibility: 'Post-Consent',
      claimFn: (v) =>
        v.operating_track_record?.operating_history_summary ||
        (v.operating_track_record?.monthly_revenue_inr
          ? `Monthly revenue: ${formatINR(Number(v.operating_track_record.monthly_revenue_inr))}`
          : 'No historical revenue statement on file'),
      evidenceFn: (v) => findMatchingClaim(v, ['gst', 'audited', 'p&l', 'bank', 'tax', 'financial']),
      missingFn: (v) => findMissingMatch(v, ['gst', 'financial', 'audited', 'tax', 'revenue']),
    },
    {
      id: 'com-cap-use',
      requirement: '6. Capital requirement and proposed use of funds',
      group: 'Common',
      pillarKey: 'investor_compatibility',
      visibility: 'Pre-Consent',
      claimFn: (v) =>
        `${formatINR(v.capital_target)} — ${v.venture_story?.use_of_capital || v.venture_story?.capital_requirement || 'Use of capital stated'}`,
      evidenceFn: (v) => findMatchingClaim(v, ['quotation', 'capex', 'budget', 'allocation', 'escrow']),
      missingFn: (v) => findMissingMatch(v, ['quotation', 'escrow', 'budget', 'use of']),
    },
    {
      id: 'com-liabilities',
      requirement: '7. Existing liabilities and financial commitments',
      group: 'Common',
      pillarKey: 'offered_security',
      visibility: 'Post-Consent',
      claimFn: (v) =>
        v.operating_track_record?.existing_debt_inr != null
          ? `Declared existing debt: ${formatINR(Number(v.operating_track_record.existing_debt_inr))}`
          : v.arrangement_details?.existing_obligations || 'Not declared on record',
      evidenceFn: (v) => findMatchingClaim(v, ['debt', 'loan', 'encumbrance', 'liability']),
      missingFn: (v) => findMissingMatch(v, ['debt', 'liability', 'encumbrance']),
    },
    {
      id: 'com-arrangement',
      requirement: '8. Proposed investment arrangement',
      group: 'Common',
      pillarKey: 'investor_compatibility',
      visibility: 'Pre-Consent',
      claimFn: (v) =>
        `${v.proposed_arrangement}: ${v.venture_story?.investment_proposal || 'Terms summarized in arrangement details'}`,
      evidenceFn: (v) => findMatchingClaim(v, ['term', 'agreement', 'equity', 'repayment', 'share']),
    },
    {
      id: 'com-docs',
      requirement: '9. Supporting documents',
      group: 'Common',
      pillarKey: 'operational_reality',
      visibility: 'Internal Only',
      claimFn: (v) =>
        [v.pitch_deck_url ? 'Pitch deck' : null, v.video_url ? 'Video' : null]
          .filter(Boolean)
          .join(', ') || 'Supporting files referenced via evidence claims',
      evidenceFn: (v) => findMatchingClaim(v, ['agreement', 'certificate', 'deed', 'report', 'statement']),
      missingFn: (v) => findMissingMatch(v, ['agreement', 'document', 'quotation', 'certificate']),
    },
    {
      id: 'com-risks',
      requirement: '10. Material risks and unresolved discrepancies',
      group: 'Common',
      pillarKey: 'business_continuity',
      visibility: 'Pre-Consent',
      claimFn: (v) =>
        v.venture_story?.risks_and_dependencies || 'Risk disclosures per venture story',
      evidenceFn: (v) => findMatchingClaim(v, ['risk', 'bond', 'insurance', 'mitigation', 'continuity']),
      missingFn: (v) => findMissingMatch(v, ['risk', 'insurance', 'bond', 'clarification']),
    },
  ];
}

function buildCategoryTemplates(venture: VentureDetail): ItemTemplate[] {
  const category = detectVentureCategory(venture);

  if (category === 'Film Production') {
    const arr = venture.arrangement_details || {};
    const ops = venture.operating_track_record || {};
    const items: Array<[string, string, string, string]> = [
      ['film-producer', 'Producer and production company', 'track_record', venture.company_name],
      ['film-track', 'Previous production track record', 'track_record', ops.declared_prior_releases || 'Prior film releases declared'],
      ['film-cast', 'Director, cast and team commitments', 'operational_reality', arr.director_cast_status || 'Creative team commitments'],
      ['film-budget', 'Production budget and allocation', 'investor_compatibility', arr.total_budget ? formatINR(Number(arr.total_budget)) : formatINR(venture.capital_target)],
      ['film-committed', 'Funds already committed', 'operational_reality', arr.promoter_contribution || 'Declared promoter & deferred share'],
      ['film-remaining', 'Remaining capital requirement', 'investor_compatibility', formatINR(venture.capital_target)],
      ['film-schedule', 'Production schedule and current stage', 'operational_reality', venture.stage],
      ['film-ip', 'Intellectual property and film rights', 'offered_security', arr.ip_ownership || 'IP retained by production entity'],
      ['film-dist', 'Distribution arrangements', 'market_viability', arr.distribution_plan || 'Theatrical distribution plan'],
      ['film-rights', 'OTT, satellite and music rights', 'market_viability', arr.ott_satellite_rights || 'Non-theatrical rights status'],
      ['film-revshare', 'Proposed revenue-sharing arrangement', 'investor_compatibility', arr.revenue_share_terms || venture.proposed_arrangement],
      ['film-waterfall', 'Recovery waterfall', 'investor_compatibility', arr.recovery_waterfall || 'Investor recovery priority order'],
      ['film-contracts', 'Supporting contracts and agreements', 'operational_reality', 'Cast, DOP, music & distribution agreements'],
      ['film-risks', 'Production and commercial risks', 'business_continuity', venture.venture_story?.risks_and_dependencies || 'Release window & overrun risks'],
    ];
    return items.map(([id, requirement, pillarKey, claim]) => ({
      id,
      requirement,
      group: 'Film Production',
      pillarKey,
      visibility: 'Post-Consent',
      claimFn: () => String(claim),
      evidenceFn: (v) => findMatchingClaim(v, requirement.toLowerCase().split(/\s+/)),
      missingFn: (v) => findMissingMatch(v, requirement.toLowerCase().split(/\s+/)),
    }));
  }

  if (category === 'Manufacturing') {
    const items: Array<[string, string, string]> = [
      ['mfg-entity', 'Manufacturing entity and ownership', 'operational_reality'],
      ['mfg-facility', 'Production facility ownership or lease', 'operational_reality'],
      ['mfg-machinery', 'Machinery and infrastructure', 'offered_security'],
      ['mfg-capacity', 'Installed production capacity', 'operational_reality'],
      ['mfg-util', 'Actual capacity utilization', 'track_record'],
      ['mfg-orders', 'Existing customers and purchase orders', 'market_viability'],
      ['mfg-suppliers', 'Supplier relationships', 'business_continuity'],
      ['mfg-unit', 'Production costs and selling prices', 'track_record'],
      ['mfg-hist', 'Historical revenue and profitability', 'track_record'],
      ['mfg-wc', 'Working capital requirements', 'investor_compatibility'],
      ['mfg-debt', 'Existing debt', 'offered_security'],
      ['mfg-expand', 'Expansion plans', 'market_viability'],
      ['mfg-approvals', 'Applicable operational approvals', 'operational_reality'],
      ['mfg-risks', 'Production and market risks', 'business_continuity'],
    ];
    return items.map(([id, requirement, pillarKey]) => ({
      id,
      requirement,
      group: 'Manufacturing',
      pillarKey,
      visibility: 'Post-Consent',
      claimFn: (v) => v.operating_track_record?.operating_history_summary || v.business_context,
      evidenceFn: (v) => findMatchingClaim(v, requirement.toLowerCase().split(/\s+/)),
      missingFn: (v) => findMissingMatch(v, requirement.toLowerCase().split(/\s+/)),
    }));
  }

  if (category === 'Real Estate') {
    const items: Array<[string, string, string]> = [
      ['re-track', 'Developer track record', 'track_record'],
      ['re-loc', 'Project location', 'operational_reality'],
      ['re-title', 'Land ownership and title documents', 'offered_security'],
      ['re-enc', 'Encumbrances and existing obligations', 'offered_security'],
      ['re-rera', 'Applicable project registrations and approvals (Reviewer confirmation required)', 'operational_reality'],
      ['re-status', 'Development or construction status', 'operational_reality'],
      ['re-cost', 'Total project cost', 'investor_compatibility'],
      ['re-sales', 'Existing sales or bookings', 'market_viability'],
      ['re-unsold', 'Unsold inventory', 'market_viability'],
      ['re-sched', 'Project completion schedule', 'business_continuity'],
      ['re-use', 'Proposed use of funds', 'investor_compatibility'],
      ['re-escrow', 'Escrow or collateral arrangements', 'offered_security'],
      ['re-part', 'Proposed investor participation', 'investor_compatibility'],
      ['re-risks', 'Project execution risks', 'business_continuity'],
    ];
    return items.map(([id, requirement, pillarKey]) => ({
      id,
      requirement,
      group: 'Real Estate',
      pillarKey,
      visibility: 'Post-Consent',
      claimFn: (v) => v.arrangement_details?.project_summary || v.business_context,
      evidenceFn: (v) => findMatchingClaim(v, requirement.toLowerCase().split(/\s+/)),
      missingFn: (v) => findMissingMatch(v, requirement.toLowerCase().split(/\s+/)),
    }));
  }

  if (category === 'Technology Startups') {
    const isLogistics = /logistic|delivery|fleet|hub/i.test(`${venture.sector} ${venture.business_context}`);
    const techItems: Array<[string, string, string, DueDiligenceItem['group']]> = [
      ['tech-team', 'Founder and technical team', 'track_record', 'Technology Startup'],
      ['tech-stage', 'Product development stage', 'operational_reality', 'Technology Startup'],
      ['tech-mvp', 'Prototype, MVP or live product', 'operational_reality', 'Technology Startup'],
      ['tech-ip', 'Technology ownership and intellectual property', 'offered_security', 'Technology Startup'],
      ['tech-users', 'Active users and customer traction', 'market_viability', 'Technology Startup'],
      ['tech-rev', 'Revenue model', 'market_viability', 'Technology Startup'],
      ['tech-ret', 'Customer retention', 'track_record', 'Technology Startup'],
      ['tech-unit', 'Unit economics', 'track_record', 'Technology Startup'],
      ['tech-burn', 'Burn rate and runway, where available', 'track_record', 'Technology Startup'],
      ['tech-cap', 'Existing investors and capitalization', 'offered_security', 'Technology Startup'],
      ['tech-road', 'Product roadmap', 'market_viability', 'Technology Startup'],
      ['tech-fund', 'Funding requirement', 'investor_compatibility', 'Technology Startup'],
      ['tech-miles', 'Expected milestones', 'market_viability', 'Technology Startup'],
      ['tech-risks', 'Technology and commercial risks', 'business_continuity', 'Technology Startup'],
    ];
    if (isLogistics) {
      techItems.push(
        ['log-orders', 'Daily/monthly order volumes', 'track_record', 'Logistics'],
        ['log-merchants', 'Merchant and dark-store partner relationships', 'market_viability', 'Logistics'],
        ['log-econ', 'Per-delivery economics and fulfillment cost', 'track_record', 'Logistics'],
        ['log-hub', 'Hub capacity and fleet utilization', 'operational_reality', 'Logistics'],
      );
    }
    return techItems.map(([id, requirement, pillarKey, group]) => ({
      id,
      requirement,
      group,
      pillarKey,
      visibility: 'Post-Consent',
      claimFn: (v) => v.business_context,
      evidenceFn: (v) => findMatchingClaim(v, requirement.toLowerCase().split(/\s+/)),
      missingFn: (v) => findMissingMatch(v, requirement.toLowerCase().split(/\s+/)),
    }));
  }

  if (/health|hospital|clinic|medical/i.test(venture.sector || '')) {
    const items: Array<[string, string, string]> = [
      ['hc-facility', 'Facility ownership', 'offered_security'],
      ['hc-capacity', 'Operational capacity (beds / OTs)', 'operational_reality'],
      ['hc-occ', 'Occupancy and patient volumes', 'track_record'],
      ['hc-reg', 'Applicable operating registrations (NABH / clinical)', 'operational_reality'],
      ['hc-emp', 'Empanelments where relevant (TPA / insurance / schemes)', 'market_viability'],
      ['hc-fin', 'Existing financial performance', 'track_record'],
      ['hc-equip', 'Equipment and expansion requirements', 'investor_compatibility'],
      ['hc-terms', 'Acquisition or buyout terms', 'investor_compatibility'],
    ];
    return items.map(([id, requirement, pillarKey]) => ({
      id,
      requirement,
      group: 'Healthcare',
      pillarKey,
      visibility: 'Post-Consent',
      claimFn: (v) => v.business_context,
      evidenceFn: (v) => findMatchingClaim(v, requirement.toLowerCase().split(/\s+/)),
      missingFn: (v) => findMissingMatch(v, requirement.toLowerCase().split(/\s+/)),
    }));
  }

  if (/food|beverage|hospitality|restaurant|kitchen|f&b/i.test(venture.sector || '')) {
    const items: Array<[string, string, string]> = [
      ['hosp-ops', 'Existing business operations', 'operational_reality'],
      ['hosp-lease', 'Location ownership or lease', 'business_continuity'],
      ['hosp-footfall', 'Customer footfall', 'market_viability'],
      ['hosp-rev', 'Historical revenue', 'track_record'],
      ['hosp-opex', 'Operating expenses', 'track_record'],
      ['hosp-expand', 'Expansion plans', 'market_viability'],
      ['hosp-liab', 'Existing liabilities', 'offered_security'],
      ['hosp-equip', 'Equipment and other assets', 'offered_security'],
      ['hosp-terms', 'Proposed repayment or investment arrangement', 'investor_compatibility'],
    ];
    return items.map(([id, requirement, pillarKey]) => ({
      id,
      requirement,
      group: 'Hospitality',
      pillarKey,
      visibility: 'Post-Consent',
      claimFn: (v) => v.business_context,
      evidenceFn: (v) => findMatchingClaim(v, requirement.toLowerCase().split(/\s+/)),
      missingFn: (v) => findMissingMatch(v, requirement.toLowerCase().split(/\s+/)),
    }));
  }

  return [
    {
      id: 'gen-ops',
      requirement: 'Enterprise operating model & customer concentration',
      group: 'General Enterprise',
      pillarKey: 'operational_reality',
      visibility: 'Post-Consent',
      claimFn: (v) => v.business_context,
      evidenceFn: (v) => findMatchingClaim(v, ['operations', 'customer', 'revenue']),
    },
  ];
}

function buildArrangementTemplates(venture: VentureDetail): ItemTemplate[] {
  const code = (venture.proposed_arrangement || '').toUpperCase();
  const templates: ItemTemplate[] = [];

  if (code === 'EARLY_STAGE_EQUITY' || code === 'EQUITY') {
    const rows: Array<[string, string]> = [
      ['arr-eq-own', 'Existing ownership structure'],
      ['arr-eq-pct', 'Proposed equity percentage'],
      ['arr-eq-val', 'Valuation basis'],
      ['arr-eq-gov', 'Governance rights'],
      ['arr-eq-dil', 'Dilution implications'],
      ['arr-eq-sha', 'Shareholder documentation'],
    ];
    for (const [id, requirement] of rows) {
      templates.push({
        id,
        requirement,
        group: 'Arrangement',
        pillarKey: 'investor_compatibility',
        visibility: 'Post-Consent',
        claimFn: (v) => v.venture_story?.investment_proposal || code,
        evidenceFn: (v) => findMatchingClaim(v, ['equity', 'valuation', 'shareholder', 'cap']),
      });
    }
  }

  if (code === 'LOAN' || code === 'DEBT' || code === 'SECURED_COLLATERAL_DEBT') {
    const debtRows: Array<[string, string]> = [
      ['arr-debt-prin', 'Principal amount'],
      ['arr-debt-rate', 'Interest and tenure'],
      ['arr-debt-repay', 'Repayment mechanism'],
      ['arr-debt-exist', 'Existing debt and obligations'],
      ['arr-debt-cf', 'Cash flow supporting repayment'],
    ];
    for (const [id, requirement] of debtRows) {
      templates.push({
        id,
        requirement,
        group: 'Arrangement',
        pillarKey: 'offered_security',
        visibility: 'Post-Consent',
        claimFn: (v) =>
          `${formatINR(v.capital_target)} · ${v.arrangement_details?.tenure_months ? `${v.arrangement_details.tenure_months}m` : 'Tenure per terms'}`,
        evidenceFn: (v) => findMatchingClaim(v, ['repayment', 'interest', 'loan', 'dscr', 'cash']),
      });
    }
  }

  if (code === 'SECURED_COLLATERAL_DEBT') {
    const secRows: Array<[string, string]> = [
      ['arr-sec-own', 'Collateral ownership'],
      ['arr-sec-val', 'Independent collateral valuation evidence'],
      ['arr-sec-enc', 'Existing encumbrances'],
      ['arr-sec-terms', 'Proposed security arrangement'],
    ];
    for (const [id, requirement] of secRows) {
      templates.push({
        id,
        requirement,
        group: 'Arrangement',
        pillarKey: 'offered_security',
        visibility: 'Post-Consent',
        claimFn: (v) =>
          v.arrangement_details?.collateral_coverage_ratio
            ? `Collateral coverage: ${v.arrangement_details.collateral_coverage_ratio}`
            : 'Tangible asset security offered',
        evidenceFn: (v) => findMatchingClaim(v, ['collateral', 'valuation', 'mortgage', 'asset']),
      });
    }
  }

  if (
    code === 'GROWTH_EQUITY_WITH_REV_SHARE' ||
    code === 'REVENUE_SHARE' ||
    code === 'FRACTIONAL_EQUITY_UNITS'
  ) {
    const revRows: Array<[string, string]> = [
      ['arr-rev-basis', 'Basis of calculation'],
      ['arr-rev-def', 'Revenue or profit definition'],
      ['arr-rev-dist', 'Distribution terms'],
      ['arr-rev-rep', 'Revenue reporting mechanism'],
      ['arr-rev-fin', 'Supporting financial information'],
    ];
    for (const [id, requirement] of revRows) {
      templates.push({
        id,
        requirement,
        group: 'Arrangement',
        pillarKey: 'investor_compatibility',
        visibility: 'Post-Consent',
        claimFn: (v) => v.venture_story?.investment_proposal || code,
        evidenceFn: (v) => findMatchingClaim(v, ['revenue', 'share', 'royalty', 'payout', 'waterfall']),
      });
    }
  }

  if (
    code === 'PARTIAL_EQUITY_BUYOUT' ||
    code === 'PARTIAL_BUYOUT' ||
    code === 'PROJECT_DEVELOPMENT_FINANCING'
  ) {
    const buyRows: Array<[string, string]> = [
      ['arr-buy-own', 'Ownership being acquired'],
      ['arr-buy-val', 'Valuation basis'],
      ['arr-buy-alloc', 'Capital allocation'],
      ['arr-buy-mile', 'Project milestones'],
      ['arr-buy-gov', 'Proposed governance and completion conditions'],
    ];
    for (const [id, requirement] of buyRows) {
      templates.push({
        id,
        requirement,
        group: 'Arrangement',
        pillarKey: 'investor_compatibility',
        visibility: 'Post-Consent',
        claimFn: (v) => v.venture_story?.investment_proposal || code,
        evidenceFn: (v) => findMatchingClaim(v, ['buyout', 'milestone', 'escrow', 'valuation']),
      });
    }
  }

  return templates;
}

export function buildVentureDiligenceChecklist(
  venture: VentureDetail,
  savedOverrides: Record<string, Partial<DueDiligenceItem>> = {},
): DueDiligenceItem[] {
  const allTemplates = [
    ...buildCommonTemplates(),
    ...buildCategoryTemplates(venture),
    ...buildArrangementTemplates(venture),
  ];

  return allTemplates.map((tpl) => {
    const pillar = mapBackendPillarFinding(venture, tpl.pillarKey);
    const override = savedOverrides[tpl.id];
    const defaultMissing = tpl.missingFn ? tpl.missingFn(venture) : '';
    const baseStatus: DiligenceItemStatus = override?.verificationStatus || pillar.status;

    return {
      id: tpl.id,
      requirement: tpl.requirement,
      group: tpl.group,
      pillarKey: tpl.pillarKey,
      founderClaim: override?.founderClaim ?? tpl.claimFn(venture),
      supportingEvidence: override?.supportingEvidence ?? tpl.evidenceFn(venture),
      reviewerFinding: override?.reviewerFinding ?? pillar.note,
      verificationStatus: baseStatus,
      notApplicableReason: override?.notApplicableReason,
      missingInformation: override?.missingInformation ?? defaultMissing,
      riskOrDiscrepancy:
        override?.riskOrDiscrepancy ??
        (baseStatus === 'Discrepancy Identified' ? pillar.note : ''),
      reviewer: override?.reviewer || 'Platform Review Desk',
      lastReviewedDate: override?.lastReviewedDate || venture.created_at.slice(0, 10),
      investorVisibility: override?.investorVisibility || tpl.visibility,
    };
  });
}

export function computeDiligenceProgress(
  venture: VentureDetail,
  items: DueDiligenceItem[],
): {
  reviewedCount: number;
  applicableCount: number;
  overallStatus: OverallDiligenceStatus;
} {
  const applicable = items.filter((i) => i.verificationStatus !== 'Not Applicable');
  const reviewed = applicable.filter((i) =>
    ['Verified', 'Discrepancy Identified'].includes(i.verificationStatus),
  );
  const hasDiscrepancy = applicable.some(
    (i) => i.verificationStatus === 'Discrepancy Identified',
  );
  const hasPendingEvidence = applicable.some(
    (i) => i.verificationStatus === 'Pending Evidence',
  );

  let overallStatus: OverallDiligenceStatus = 'In Progress';
  if (venture.verification_status === 'VERIFIED') {
    overallStatus = 'Review Completed';
  } else if (hasDiscrepancy || hasPendingEvidence) {
    overallStatus = 'Awaiting Clarification';
  } else if (applicable.length > 0 && reviewed.length === applicable.length) {
    overallStatus = 'Ready for Reviewer Decision';
  } else if (reviewed.length === 0 && applicable.every((i) => i.verificationStatus === 'Not Started')) {
    overallStatus = 'Not Started';
  }

  return {
    reviewedCount: reviewed.length,
    applicableCount: applicable.length,
    overallStatus,
  };
}

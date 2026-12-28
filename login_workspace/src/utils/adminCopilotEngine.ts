import { selectV2TemplateForVenture } from '../data/meetingTemplates';
import type {
  AdminCopilotMessage,
  CopilotCitation,
  DueDiligenceItem,
  ExtractedFieldDraft,
  VentureSourceMaterial,
} from '../types/admin';
import type { MeetingTemplate, QuestionCoverageStatus } from '../types/templates';
import type { VentureDetail } from '../types/nivesha';
import { formatINR, humanizeArrangement } from './formatters';
import { buildVentureDiligenceChecklist, computeDiligenceProgress } from './adminDiligenceTemplates';
import { detectVentureCategory } from './ventureMapping';

export function parseIndianCurrencyAmount(raw: string): {
  amountInr: number | null;
  unitLabel: 'Cr' | 'Lakh' | 'INR';
  isNegativeOrZero: boolean;
} {
  const cleaned = raw.replace(/,/g, '').trim();
  const match = cleaned.match(/(-?\d+(?:\.\d+)?)\s*(cr(?:ore)?s?|l(?:akh)?s?)?/i);
  if (!match) return { amountInr: null, unitLabel: 'INR', isNegativeOrZero: false };
  const num = parseFloat(match[1]);
  if (!Number.isFinite(num)) return { amountInr: null, unitLabel: 'INR', isNegativeOrZero: false };
  const rawUnit = (match[2] || '').toLowerCase();
  const unitLabel: 'Cr' | 'Lakh' | 'INR' = rawUnit.startsWith('cr')
    ? 'Cr'
    : rawUnit.startsWith('l')
    ? 'Lakh'
    : 'INR';
  const amountInr =
    unitLabel === 'Cr' ? num * 10000000 : unitLabel === 'Lakh' ? num * 100000 : num;
  return { amountInr, unitLabel, isNegativeOrZero: amountInr <= 0 };
}

function findQuoteAndLocation(
  text: string,
  regex: RegExp,
): { quote: string; pageOrTimestamp: string } {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (regex.test(line)) {
      const tsMatch = line.match(/(\[?\d{1,2}:\d{2}(?::\d{2})?\]?|page\s*\d+|slide\s*\d+)/i);
      return {
        quote: line.trim().slice(0, 180),
        pageOrTimestamp: tsMatch ? tsMatch[1] : `Line ${i + 1}`,
      };
    }
  }
  const m = text.match(regex);
  return {
    quote: m ? m[0].trim().slice(0, 180) : 'Matched in source document',
    pageOrTimestamp: 'Source excerpt',
  };
}

export function detectTranscriptVentureMismatch(
  text: string,
  selectedVenture: VentureDetail,
  allVentures: VentureDetail[] = [],
): { mismatch: boolean; warning: string | null; detectedVentureName?: string } {
  const lower = text.toLowerCase();
  if (!lower.trim()) return { mismatch: false, warning: null };

  // 1. Explicit mention of a different known venture
  for (const other of allVentures) {
    if (other.id === selectedVenture.id) continue;
    const tokens = [
      other.company_name.toLowerCase(),
      ...other.company_name
        .toLowerCase()
        .replace(/['"-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 6 && !['ventures', 'production', 'productions', 'engineering', 'logistics', 'footwear', 'multispeciality', 'meadows', 'plotted', 'layout'].includes(w)),
    ];
    const hit = tokens.find((t) => lower.includes(t));
    if (hit && !lower.includes(selectedVenture.company_name.toLowerCase().split(' ')[0])) {
      return {
        mismatch: true,
        detectedVentureName: other.company_name,
        warning: `Cross-venture mismatch detected: source references "${other.company_name}" ("${hit}"), which differs from selected Venture ID ${selectedVenture.id} (${selectedVenture.company_name}). Review carefully before approving any drafts.`,
      };
    }
  }

  // 2. Strong industry terminology mismatch check
  const cat = detectVentureCategory(selectedVenture);
  if (cat !== 'Film Production' && /\b(shoot_progress|cbfc|ott\s*rights|satellite\s*rights|box[-\s]*office|theatrical\s*release|hero\s*remuneration)\b/i.test(lower)) {
    return {
      mismatch: true,
      warning: `Template/industry mismatch: source contains Film Production terms, while selected venture (${selectedVenture.company_name}) belongs to ${cat}. Verify selected venture ID and template before applying.`,
    };
  }
  if (cat !== 'Real Estate' && /\b(rera\s*id|dtcp\s*layout|plotted\s*layout|gross\s*development\s*value|encumbrance\s*certificate)\b/i.test(lower)) {
    return {
      mismatch: true,
      warning: `Template/industry mismatch: source contains Real Estate / Land terms, while selected venture (${selectedVenture.company_name}) belongs to ${cat}.`,
    };
  }
  return { mismatch: false, warning: null };
}

export function extractStructuredDraftFromSource(
  source: VentureSourceMaterial,
  venture: VentureDetail,
  templateInput?: MeetingTemplate | null,
  existingDrafts: ExtractedFieldDraft[] = [],
  allVentures: VentureDetail[] = [],
): ExtractedFieldDraft[] {
  const template = templateInput || selectV2TemplateForVenture(venture);
  const category = detectVentureCategory(venture);
  const text = source.rawText || '';
  const nowIso = new Date().toISOString();
  const drafts: ExtractedFieldDraft[] = [];

  const mismatchCheck = detectTranscriptVentureMismatch(text, venture, allVentures);

  const findTemplateQuestionId = (canonicalPath: string): string | undefined => {
    const coreHit = template.questions.find((q) =>
      q.canonicalFieldPaths.some(
        (p) => canonicalPath === p || canonicalPath.startsWith(`${p}.`) || p.startsWith(`${canonicalPath}.`),
      ),
    );
    if (coreHit) return coreHit.questionId;
    const condHit = (template.conditionalQuestions || []).find((q) =>
      q.canonicalFieldPaths.some(
        (p) => canonicalPath === p || canonicalPath.startsWith(`${p}.`) || p.startsWith(`${canonicalPath}.`),
      ),
    );
    return condHit?.questionId;
  };

  const pushDraft = (params: {
    discoveryArea: number;
    discoveryLabel: string;
    fieldKey: string;
    fieldLabel: string;
    canonicalPath: string;
    extractedValue: string;
    publishedValue: string;
    humanAnswerSummary?: string;
    sourceQuote: string;
    pageOrTimestamp?: string;
    financialPeriod?: string;
    currency?: string;
    unit?: string;
    historicalOrProjected?: ExtractedFieldDraft['historicalOrProjected'];
    classification?: ExtractedFieldDraft['classification'];
    confidentialityLevel?: ExtractedFieldDraft['confidentialityLevel'];
    conflictDetected?: boolean;
    conflictReason?: string;
    questionId?: string;
  }) => {
    const qId = params.questionId || findTemplateQuestionId(params.canonicalPath);
    const priorApproved = existingDrafts.find(
      (d) =>
        d.ventureId === venture.id &&
        d.reviewStatus === 'Approved' &&
        (d.fieldKey === params.fieldKey || d.canonicalPath === params.canonicalPath),
    );
    const preservesPriorApproval =
      Boolean(priorApproved) && priorApproved!.extractedValue !== params.extractedValue;
    const hasConflict = Boolean(params.conflictDetected || preservesPriorApproval);
    const conflictReason = preservesPriorApproval
      ? `Safe re-extraction preserved previously approved answer ("${priorApproved!.extractedValue}"). Review before replacing.`
      : params.conflictReason;

    drafts.push({
      id: `draft-${source.id}-${params.fieldKey}`,
      ventureId: venture.id,
      discoveryArea: params.discoveryArea,
      discoveryLabel: params.discoveryLabel,
      fieldKey: params.fieldKey,
      fieldLabel: params.fieldLabel,
      canonicalPath: params.canonicalPath,
      extractedValue: params.extractedValue,
      publishedValue: params.publishedValue,
      previousApprovedValue: priorApproved?.extractedValue || params.publishedValue,
      humanAnswerSummary:
        params.humanAnswerSummary || `${params.fieldLabel}: ${params.extractedValue}`,
      sourceId: source.id,
      sourceReference: `${source.fileName} (v${source.version})`,
      sourceQuote: params.sourceQuote || 'Matched in uploaded source document',
      pageOrTimestamp: params.pageOrTimestamp || 'Source excerpt',
      financialPeriod: params.financialPeriod || 'Current',
      currency: params.currency || 'INR',
      unit: params.unit || 'Text',
      historicalOrProjected: params.historicalOrProjected || 'Not Applicable',
      verificationStatus:
        params.classification === 'Evidence Supported'
          ? 'Evidence Supported'
          : params.classification === 'Independently Verified'
          ? 'Independently Verified'
          : 'Founder Declared',
      confidentialityLevel:
        params.confidentialityLevel || source.confidentialityLevel || 'INTERNAL_ADMIN',
      classification: hasConflict
        ? 'Conflicting'
        : params.classification || 'Founder Declared',
      reviewStatus:
        hasConflict || params.extractedValue !== params.publishedValue
          ? 'Proposed Change'
          : 'Draft',
      conflictDetected: hasConflict,
      conflictReason,
      ventureMismatchDetected: mismatchCheck.mismatch,
      updatedAt: nowIso,
      templateId: template.id,
      templateVersion: template.version,
      questionId: qId,
    });
  };

  // Q1-COMMON: Founder introduction & industry experience
  const expMatch = text.match(/(\d{1,2})\s*\+?\s*(?:years?|yrs?)\s*(?:of)?\s*(?:industry|operating|experience|domain)/i);
  if (expMatch) {
    const loc = findQuoteAndLocation(text, /(\d{1,2})\s*\+?\s*(?:years?|yrs?)/i);
    pushDraft({
      questionId: 'Q1-COMMON',
      discoveryArea: 1,
      discoveryLabel: 'Q1 · Founder Profile & Governance',
      fieldKey: 'experience_years',
      fieldLabel: 'Industry Experience',
      canonicalPath: 'continuity_plan.founder_governance.industry_experience_years',
      extractedValue: `${expMatch[1]} years`,
      publishedValue: venture.continuity_plan?.founder_governance?.industry_experience_years
        ? `${venture.continuity_plan.founder_governance.industry_experience_years} years`
        : 'Not yet provided',
      humanAnswerSummary: `Founder reports ${expMatch[1]} years of domain experience.`,
      sourceQuote: loc.quote,
      pageOrTimestamp: loc.pageOrTimestamp,
      unit: 'Years',
      historicalOrProjected: 'Historical',
      confidentialityLevel: 'INVESTOR_POST_CONSENT',
    });
  }

  // Q1-COMMON: Founder ownership %
  const ownMatch = text.match(/(?:founder\s*ownership|promoter\s*(?:stake|holding)|equity\s*held)[:\s]*(\d{1,3}(?:\.\d+)?)\s*%/i);
  if (ownMatch) {
    const loc = findQuoteAndLocation(text, /(?:founder\s*ownership|promoter\s*(?:stake|holding)|equity\s*held)/i);
    pushDraft({
      questionId: 'Q1-COMMON',
      discoveryArea: 1,
      discoveryLabel: 'Q1 · Founder Profile & Governance',
      fieldKey: 'founder_ownership_pct',
      fieldLabel: 'Founder Ownership %',
      canonicalPath: 'continuity_plan.founder_governance.founder_ownership_pct',
      extractedValue: `${ownMatch[1]}%`,
      publishedValue:
        venture.continuity_plan?.founder_governance?.founder_ownership_pct != null
          ? `${venture.continuity_plan.founder_governance.founder_ownership_pct}%`
          : 'Not yet provided',
      sourceQuote: loc.quote,
      pageOrTimestamp: loc.pageOrTimestamp,
      unit: '%',
      historicalOrProjected: 'Historical',
      confidentialityLevel: 'INVESTOR_POST_CONSENT',
    });
  }

  // Q2-COMMON: Market Problem / Opportunity & Target Customers (matches anywhere in transcript)
  const oppMatch = text.match(/(?:problem|market\s*opportunity|market\s*gap|differentiator|target\s*customers?)[:\s]*([^\n.]{12,200})/i);
  if (oppMatch) {
    const loc = findQuoteAndLocation(text, /(?:problem|market\s*opportunity|market\s*gap|differentiator|target\s*customers?)/i);
    pushDraft({
      questionId: 'Q2-COMMON',
      discoveryArea: 2,
      discoveryLabel: 'Q2 · Opportunity & Differentiation',
      fieldKey: 'venture_opportunity',
      fieldLabel: 'Opportunity & Target Customers',
      canonicalPath: 'venture_story.opportunity',
      extractedValue: oppMatch[1].trim(),
      publishedValue: venture.venture_story?.opportunity || 'Not yet provided',
      sourceQuote: loc.quote,
      pageOrTimestamp: loc.pageOrTimestamp,
      confidentialityLevel: 'INVESTOR_PRE_CONSENT',
    });
  }

  // Q3-COMMON: Historical Revenue (distinguishes Monthly vs Annual & Lakhs vs Crores)
  const revMatch = text.match(/(monthly\s*revenue|current\s*revenue|annual\s*revenue|annual\s*turnover|turnover|historical\s*revenue)[:\s]*(?:₹|rs\.?|inr)?\s*(-?[\d.,]+\s*(?:cr(?:ore)?s?|l(?:akh)?s?)?)/i);
  if (revMatch) {
    const periodWord = /monthly/i.test(revMatch[1]) ? 'Monthly (Historical)' : 'Annual (Historical)';
    const parsed = parseIndianCurrencyAmount(revMatch[2]);
    const formatted = parsed.amountInr !== null ? formatINR(parsed.amountInr) : revMatch[2].trim();
    const loc = findQuoteAndLocation(text, /(?:monthly\s*revenue|current\s*revenue|annual\s*revenue|annual\s*turnover|turnover|historical\s*revenue)/i);
    const pubMonthly = venture.operating_track_record?.monthly_revenue_inr
      ? formatINR(Number(venture.operating_track_record.monthly_revenue_inr))
      : venture.operating_track_record?.annual_turnover
      ? String(venture.operating_track_record.annual_turnover)
      : 'Not yet provided';
    pushDraft({
      questionId: 'Q3-COMMON',
      discoveryArea: 3,
      discoveryLabel: 'Q3 · Financial Track Record',
      fieldKey: 'historical_revenue',
      fieldLabel: /monthly/i.test(revMatch[1]) ? 'Historical Monthly Revenue' : 'Historical Annual Revenue',
      canonicalPath: /monthly/i.test(revMatch[1])
        ? 'operating_track_record.monthly_revenue_inr'
        : 'operating_track_record.annual_turnover',
      extractedValue: formatted,
      publishedValue: pubMonthly,
      humanAnswerSummary: `${periodWord} revenue extracted as ${formatted}.`,
      sourceQuote: loc.quote,
      pageOrTimestamp: loc.pageOrTimestamp,
      financialPeriod: periodWord,
      currency: 'INR',
      unit: parsed.unitLabel,
      historicalOrProjected: 'Historical',
      confidentialityLevel: 'INVESTOR_PRE_CONSENT',
      conflictDetected: parsed.isNegativeOrZero,
      conflictReason: parsed.isNegativeOrZero ? 'Invalid non-positive revenue extracted; verify source period.' : undefined,
    });
  }

  // Q3-COMMON: Capital Already Invested
  const investedMatch = text.match(/(?:already\s*invested|promoter\s*capital|personal\s*capital\s*invested|invested\s*so\s*far)[:\s]*(?:₹|rs\.?|inr)?\s*(-?[\d.,]+\s*(?:cr(?:ore)?s?|l(?:akh)?s?)?)/i);
  if (investedMatch) {
    const parsed = parseIndianCurrencyAmount(investedMatch[1]);
    const formatted = parsed.amountInr !== null ? formatINR(parsed.amountInr) : investedMatch[1].trim();
    const loc = findQuoteAndLocation(text, /(?:already\s*invested|promoter\s*capital|personal\s*capital\s*invested|invested\s*so\s*far)/i);
    pushDraft({
      questionId: 'Q3-COMMON',
      discoveryArea: 3,
      discoveryLabel: 'Q3 · Financial Track Record',
      fieldKey: 'personal_capital_invested_inr',
      fieldLabel: 'Capital Already Invested',
      canonicalPath: 'continuity_plan.founder_governance.personal_capital_invested_inr',
      extractedValue: formatted,
      publishedValue: venture.continuity_plan?.founder_governance?.personal_capital_invested_inr
        ? formatINR(Number(venture.continuity_plan.founder_governance.personal_capital_invested_inr))
        : 'Not yet provided',
      sourceQuote: loc.quote,
      pageOrTimestamp: loc.pageOrTimestamp,
      financialPeriod: 'To Date (Historical)',
      unit: parsed.unitLabel,
      historicalOrProjected: 'Historical',
      confidentialityLevel: 'INVESTOR_PRE_CONSENT',
    });
  }

  // Q4-COMMON: Capital Target (validates unit Cr vs Lakh and flags invalid <= 0)
  const capMatch = text.match(/(?:capital\s*(?:target|requirement|sought|needed)|raising\s*target|investment\s*(?:sought|required)|funding\s*requirement)[:\s]*(?:₹|rs\.?|inr)?\s*(-?[\d.,]+\s*(?:cr(?:ore)?s?|l(?:akh)?s?)?)/i);
  if (capMatch) {
    const parsed = parseIndianCurrencyAmount(capMatch[1]);
    const formatted = parsed.amountInr !== null ? formatINR(parsed.amountInr) : capMatch[1].trim();
    const loc = findQuoteAndLocation(text, /(?:capital\s*(?:target|requirement|sought|needed)|raising\s*target|investment\s*(?:sought|required)|funding\s*requirement)/i);
    const pubCap = formatINR(venture.capital_target);
    const differsFromCanonical = parsed.amountInr !== null && Math.abs(parsed.amountInr - venture.capital_target) > 1000;
    const conflict = differsFromCanonical || parsed.isNegativeOrZero;
    pushDraft({
      questionId: 'Q4-COMMON',
      discoveryArea: 4,
      discoveryLabel: 'Q4 · Funding Requirement & Arrangement',
      fieldKey: 'capital_target',
      fieldLabel: 'Total Capital Requirement',
      canonicalPath: 'capital_target',
      extractedValue: formatted,
      publishedValue: pubCap,
      humanAnswerSummary: `Total capital requirement is ${formatted} (unit: ${parsed.unitLabel}).`,
      sourceQuote: loc.quote,
      pageOrTimestamp: loc.pageOrTimestamp,
      financialPeriod: 'Current Round',
      currency: 'INR',
      unit: parsed.unitLabel,
      historicalOrProjected: 'Proposed Terms',
      confidentialityLevel: 'INVESTOR_PRE_CONSENT',
      conflictDetected: conflict,
      conflictReason: parsed.isNegativeOrZero
        ? `Invalid non-positive capital amount (${formatted}) rejected from automatic application.`
        : differsFromCanonical
        ? `Extracted ${formatted} differs from published ${pubCap}`
        : undefined,
    });
  }

  // Q4-COMMON: Use of Capital
  const useMatch = text.match(/(?:use\s*of\s*(?:funds|capital)|capital\s*allocation|fund\s*utilization)[:\s]*([^\n.]{12,200})/i);
  if (useMatch) {
    const loc = findQuoteAndLocation(text, /(?:use\s*of\s*(?:funds|capital)|capital\s*allocation|fund\s*utilization)/i);
    pushDraft({
      questionId: 'Q4-COMMON',
      discoveryArea: 4,
      discoveryLabel: 'Q4 · Funding Requirement & Arrangement',
      fieldKey: 'use_of_capital',
      fieldLabel: 'Use of Capital',
      canonicalPath: 'venture_story.use_of_capital',
      extractedValue: useMatch[1].trim(),
      publishedValue: venture.venture_story?.use_of_capital || 'Not yet provided',
      sourceQuote: loc.quote,
      pageOrTimestamp: loc.pageOrTimestamp,
      historicalOrProjected: 'Proposed Terms',
      confidentialityLevel: 'INVESTOR_PRE_CONSENT',
    });
  }

  // Q4-COMMON: Arrangement, Equity %, Revenue Share %, Tenure
  const arrMatch = text.match(/(?:proposed\s*arrangement|deal\s*structure|offered\s*equity|equity\s*stake|revenue\s*share|secured\s*debt|interest\s*rate|tenure)[:\s]*([^\n.]{8,180})/i);
  if (arrMatch) {
    const loc = findQuoteAndLocation(text, /(?:proposed\s*arrangement|deal\s*structure|offered\s*equity|equity\s*stake|revenue\s*share|secured\s*debt|interest\s*rate|tenure)/i);
    pushDraft({
      questionId: 'Q4-COMMON',
      discoveryArea: 4,
      discoveryLabel: 'Q4 · Funding Requirement & Arrangement',
      fieldKey: 'proposed_arrangement_notes',
      fieldLabel: 'Proposed Arrangement Terms',
      canonicalPath: 'venture_story.investment_proposal',
      extractedValue: arrMatch[0].trim(),
      publishedValue: `${humanizeArrangement(venture.proposed_arrangement)} — ${venture.venture_story?.investment_proposal || 'Per terms'}`,
      sourceQuote: loc.quote,
      pageOrTimestamp: loc.pageOrTimestamp,
      unit: /%/.test(arrMatch[0]) ? '%' : /month|year/i.test(arrMatch[0]) ? 'Months' : 'Text',
      historicalOrProjected: 'Proposed Terms',
      confidentialityLevel: 'INVESTOR_PRE_CONSENT',
    });
  }

  // Q4-COMMON: Growth Projections (explicitly labelled Projected!)
  const projMatch = text.match(/(?:projected|forecast|3-year|three-year|expected\s*(?:growth|revenue|milestones?))[:\s]*([^\n.]{10,200})/i);
  if (projMatch) {
    const loc = findQuoteAndLocation(text, /(?:projected|forecast|3-year|three-year|expected\s*(?:growth|revenue|milestones?))/i);
    pushDraft({
      questionId: 'Q4-COMMON',
      discoveryArea: 4,
      discoveryLabel: 'Q4 · Funding Requirement & Arrangement',
      fieldKey: 'growth_projections',
      fieldLabel: 'Growth Milestones (Projection)',
      canonicalPath: 'growth_plan.three_year_vision',
      extractedValue: projMatch[1].trim(),
      publishedValue: venture.growth_plan?.three_year_vision || 'Not yet provided',
      sourceQuote: loc.quote,
      pageOrTimestamp: loc.pageOrTimestamp,
      financialPeriod: '12–36 Months Forward (Projection)',
      historicalOrProjected: 'Projected',
      classification: 'Projection',
      confidentialityLevel: 'INVESTOR_PRE_CONSENT',
    });
  }

  // Q5-COMMON: Risks & Challenges
  const riskMatch = text.match(/(?:risks?|challenges?|dependencies|bottleneck|dispute)[:\s]*([^\n.]{10,200})/i);
  if (riskMatch) {
    const loc = findQuoteAndLocation(text, /(?:risks?|challenges?|dependencies|bottleneck|dispute)/i);
    pushDraft({
      questionId: 'Q5-COMMON',
      discoveryArea: 5,
      discoveryLabel: 'Q5 · Risks & Supporting Evidence',
      fieldKey: 'risks_and_dependencies',
      fieldLabel: 'Material Risks & Dependencies',
      canonicalPath: 'venture_story.risks_and_dependencies',
      extractedValue: riskMatch[1].trim(),
      publishedValue: venture.venture_story?.risks_and_dependencies || 'Not yet provided',
      sourceQuote: loc.quote,
      pageOrTimestamp: loc.pageOrTimestamp,
      confidentialityLevel: 'INVESTOR_PRE_CONSENT',
    });
  }

  // Q6–Q9 INDUSTRY-SPECIFIC EXTRACTIONS (Out-of-order resilient)
  if (category === 'Film Production') {
    const budgetMatch = text.match(/(?:total\s*(?:production\s*|project\s*)?budget|project\s*cost)[:\s]*(?:₹|rs\.?|inr)?\s*(-?[\d.,]+\s*(?:cr(?:ore)?s?|l(?:akh)?s?)?)/i);
    if (budgetMatch) {
      const parsed = parseIndianCurrencyAmount(budgetMatch[1]);
      const formatted = parsed.amountInr !== null ? formatINR(parsed.amountInr) : budgetMatch[1];
      const loc = findQuoteAndLocation(text, /(?:total\s*(?:production\s*|project\s*)?budget|project\s*cost)/i);
      pushDraft({
        questionId: 'Q7-FILM',
        discoveryArea: 7,
        discoveryLabel: 'Q7 · Production Budget & Progress',
        fieldKey: 'total_project_budget',
        fieldLabel: 'Total Production Budget',
        canonicalPath: 'arrangement_details.total_budget',
        extractedValue: formatted,
        publishedValue: venture.arrangement_details?.total_budget
          ? formatINR(Number(venture.arrangement_details.total_budget))
          : 'Not yet provided',
        sourceQuote: loc.quote,
        pageOrTimestamp: loc.pageOrTimestamp,
        unit: parsed.unitLabel,
        historicalOrProjected: 'Proposed Terms',
      });
    }
    const rightsMatch = text.match(/(?:ott\s*rights|satellite\s*rights|music\s*rights|theatrical|distribution\s*loi|minimum\s*guarantee|pre-?sold)[:\s]*([^\n.]{8,180})/i);
    if (rightsMatch) {
      const loc = findQuoteAndLocation(text, /(?:ott\s*rights|satellite\s*rights|music\s*rights|theatrical|distribution\s*loi|minimum\s*guarantee|pre-?sold)/i);
      pushDraft({
        questionId: 'Q8-FILM',
        discoveryArea: 8,
        discoveryLabel: 'Q8 · Rights Monetization & Waterfall',
        fieldKey: 'film_rights_monetization',
        fieldLabel: 'Rights Pre-Sales & Recovery',
        canonicalPath: 'operating_track_record.distribution_loi',
        extractedValue: rightsMatch[0].trim(),
        publishedValue: String(venture.operating_track_record?.distribution_loi || 'Not yet provided'),
        sourceQuote: loc.quote,
        pageOrTimestamp: loc.pageOrTimestamp,
        historicalOrProjected: 'Proposed Terms',
      });
    }
  } else if (category === 'Manufacturing') {
    const orderMatch = text.match(/(?:order\s*book|confirmed\s*(?:orders?|po)|utilization|installed\s*capacity)[:\s]*([^\n.]{8,180})/i);
    if (orderMatch) {
      const loc = findQuoteAndLocation(text, /(?:order\s*book|confirmed\s*(?:orders?|po)|utilization|installed\s*capacity)/i);
      pushDraft({
        questionId: /capacity|utilization/i.test(orderMatch[0]) ? 'Q6-MFG' : 'Q7-MFG',
        discoveryArea: /capacity|utilization/i.test(orderMatch[0]) ? 6 : 7,
        discoveryLabel: 'Manufacturing Capacity & Orders',
        fieldKey: 'operational_capacity_orders',
        fieldLabel: 'Capacity Utilization / Confirmed Orders',
        canonicalPath: 'operating_track_record.confirmed_purchase_orders',
        extractedValue: orderMatch[0].trim(),
        publishedValue: String(venture.operating_track_record?.confirmed_purchase_orders || 'Not yet provided'),
        sourceQuote: loc.quote,
        pageOrTimestamp: loc.pageOrTimestamp,
        historicalOrProjected: 'Historical',
      });
    }
    const debtMatch = text.match(/(?:existing\s*debt|outstanding\s*loan|collateral\s*(?:coverage|valuation)|machinery)[:\s]*([^\n.]{8,180})/i);
    if (debtMatch) {
      const loc = findQuoteAndLocation(text, /(?:existing\s*debt|outstanding\s*loan|collateral\s*(?:coverage|valuation)|machinery)/i);
      pushDraft({
        questionId: 'Q6-MFG',
        discoveryArea: 6,
        discoveryLabel: 'Q6 · Plant & Collateral Backing',
        fieldKey: 'existing_debt_or_collateral',
        fieldLabel: 'Existing Debt / Machinery Collateral',
        canonicalPath: 'arrangement_details.collateral_offered',
        extractedValue: debtMatch[0].trim(),
        publishedValue: String(venture.arrangement_details?.collateral_offered || 'Not yet provided'),
        sourceQuote: loc.quote,
        pageOrTimestamp: loc.pageOrTimestamp,
        historicalOrProjected: 'Historical',
      });
    }
  } else if (category === 'Real Estate') {
    const reraMatch = text.match(/(?:rera|encumbrance|land\s*(?:title|ownership|area)|dtcp)[:\s]*([^\n.]{6,180})/i);
    if (reraMatch) {
      const loc = findQuoteAndLocation(text, /(?:rera|encumbrance|land\s*(?:title|ownership|area)|dtcp)/i);
      pushDraft({
        questionId: /rera|dtcp/i.test(reraMatch[0]) ? 'Q7-RE' : 'Q6-RE',
        discoveryArea: /rera|dtcp/i.test(reraMatch[0]) ? 7 : 6,
        discoveryLabel: 'Real Estate Title & Statutory Approvals',
        fieldKey: 'rera_title_approvals',
        fieldLabel: 'Land Title / RERA / DTCP Status',
        canonicalPath: 'operating_track_record.land_ownership',
        extractedValue: reraMatch[0].trim(),
        publishedValue: String(venture.operating_track_record?.land_ownership || venture.stage),
        sourceQuote: loc.quote,
        pageOrTimestamp: loc.pageOrTimestamp,
        historicalOrProjected: 'Historical',
      });
    }
  } else {
    const burnMatch = text.match(/(?:burn\s*rate|runway|monthly\s*burn|mrr|arr|monthly\s*gmv|active\s*(?:users|merchants|orders|beds|outlets)|occupancy)[:\s]*([^\n;]{6,180})/i);
    if (burnMatch) {
      const loc = findQuoteAndLocation(text, /(?:burn\s*rate|runway|monthly\s*burn|mrr|arr|monthly\s*gmv|active\s*(?:users|merchants|orders|beds|outlets)|occupancy)/i);
      const qId =
        category === 'Technology Startups'
          ? /burn|runway/i.test(burnMatch[0])
            ? 'Q8-TECH'
            : 'Q7-TECH'
          : 'Q7-GEN';
      pushDraft({
        questionId: qId,
        discoveryArea: 7,
        discoveryLabel: `${category} Operational Metrics`,
        fieldKey: 'operational_metrics_extract',
        fieldLabel: 'Operating Metrics / Traction / Runway',
        canonicalPath: 'operating_track_record.monthly_gmv',
        extractedValue: burnMatch[0].trim(),
        publishedValue: String(
          venture.operating_track_record?.monthly_gmv ||
            venture.operating_track_record?.operational_beds ||
            'Not yet provided',
        ),
        sourceQuote: loc.quote,
        pageOrTimestamp: loc.pageOrTimestamp,
        historicalOrProjected: 'Historical',
      });
    }
  }

  // Fallback general note if unstructured narrative source had no regex hits
  if (drafts.length === 0 && text.trim().length > 0) {
    pushDraft({
      questionId: 'Q2-COMMON',
      discoveryArea: 2,
      discoveryLabel: 'Q2 · Venture Overview',
      fieldKey: 'source_summary_note',
      fieldLabel: 'Extracted Source Note',
      canonicalPath: 'venture_story.venture_overview',
      extractedValue: text.trim().slice(0, 260),
      publishedValue: venture.venture_story?.venture_overview || venture.business_context,
      sourceQuote: text.trim().slice(0, 140),
      pageOrTimestamp: 'Source excerpt',
    });
  }

  return drafts;
}

export function exportMeetingGuideMarkdown(
  template: MeetingTemplate,
  venture: VentureDetail | null,
  coverageMap: Record<string, QuestionCoverageStatus>,
): string {
  const lines: string[] = [
    `# ${template.name} (v${template.version})`,
    `- **Meeting Stage:** ${template.meetingStage}`,
    `- **Applicable Industry:** ${template.applicableIndustry}`,
    `- **Suggested Duration:** ${template.suggestedDuration}`,
    venture ? `- **Venture:** ${venture.company_name} (${venture.founder_name})` : '- **Venture:** General Guide',
    '',
    '## Core Questions',
  ];

  for (const q of template.questions) {
    const status = coverageMap[q.questionId] || 'Not Answered';
    lines.push(`### ${q.questionId}. ${q.questionText} [${status}]`);
    lines.push(`- **Expected Data:** ${q.expectedDataPoints.join(', ')}`);
    lines.push(`- **Canonical Fields:** ${q.canonicalFieldPaths.join(', ')}`);
    lines.push('');
  }

  lines.push('## Supporting Documents to Request');
  for (const doc of template.supportingDocuments) {
    lines.push(`- ${doc}`);
  }
  return lines.join('\n');
}

export function buildCopilotVentureKnowledgeSummary(
  venture: VentureDetail,
  sources: VentureSourceMaterial[],
  drafts: ExtractedFieldDraft[],
  diligenceItems: DueDiligenceItem[],
): string {
  const progress = computeDiligenceProgress(venture, diligenceItems);
  const unresolved = diligenceItems.filter(
    (i) => i.verificationStatus !== 'Verified' && i.verificationStatus !== 'Not Applicable',
  );
  const claims = Array.isArray(venture.custom_answers?.founder_evidence?.claims)
    ? (venture.custom_answers.founder_evidence.claims as Array<{ label?: string; note?: string }>)
    : [];

  return [
    `Venture: ${venture.company_name} (${venture.id}) | Sector: ${venture.sector} | Stage: ${venture.stage} | Status: ${venture.verification_status}`,
    `Capital Target: ${formatINR(venture.capital_target)} | Ticket: ${venture.ticket_min ? formatINR(venture.ticket_min) : 'Flexible'} - ${venture.ticket_max ? formatINR(venture.ticket_max) : 'Flexible'} | Arrangement: ${humanizeArrangement(venture.proposed_arrangement)}`,
    `Budget/Arrangement Details: ${JSON.stringify(venture.arrangement_details || {})}`,
    `Missing Info (${(venture.missing_information || []).length}): ${(venture.missing_information || []).join(' | ') || 'None'}`,
    `Diligence Progress: ${progress.reviewedCount}/${progress.applicableCount} verified (${progress.overallStatus}); Unresolved items: ${unresolved.slice(0, 6).map((u) => u.requirement).join('; ')}`,
    `Evidence Claims (${claims.length}): ${claims.map((c) => `${c.label}: ${c.note}`).join(' | ') || 'None'}`,
    `Uploaded Sources (${sources.length}): ${sources.map((s) => `${s.fileName} (v${s.version})`).join(', ') || 'None'}`,
    `Pending Draft Fields (${drafts.length}): ${drafts.map((d) => `${d.fieldLabel}=${d.extractedValue} [${d.classification}]`).join('; ') || 'None'}`,
  ].join('\n');
}

export function answerAdminCopilotDeterministic(params: {
  question: string;
  selectedVenture: VentureDetail | null;
  allVentures: VentureDetail[];
  sources: VentureSourceMaterial[];
  drafts: ExtractedFieldDraft[];
}): Omit<AdminCopilotMessage, 'id' | 'role' | 'timestamp'> {
  const q = params.question.toLowerCase();
  const targetVenture =
    params.allVentures.find((v) =>
      q.includes(v.company_name.toLowerCase()) ||
      (v.company_name.toLowerCase().includes('garuda') && q.includes('garuda')) ||
      (v.company_name.toLowerCase().includes('apex') && q.includes('apex')) ||
      (v.company_name.toLowerCase().includes('stridecraft') && q.includes('stridecraft')) ||
      (v.company_name.toLowerCase().includes('gramablink') && q.includes('gramablink')) ||
      (v.company_name.toLowerCase().includes('varma') && q.includes('varma')) ||
      (v.company_name.toLowerCase().includes('suryam') && q.includes('suryam')) ||
      (v.company_name.toLowerCase().includes('malabar') && q.includes('malabar')),
    ) || params.selectedVenture;

  const citations: CopilotCitation[] = [];
  const missingFlags: string[] = [];

  if (q.includes('which ventures') && (q.includes('pending') || q.includes('due diligence'))) {
    const pending = params.allVentures.filter((v) => v.verification_status !== 'VERIFIED');
    const lines = pending.map((v) => {
      const items = buildVentureDiligenceChecklist(v);
      const prog = computeDiligenceProgress(v, items);
      return `• ${v.company_name} (${v.verification_status}) — ${prog.reviewedCount}/${prog.applicableCount} verified (${prog.overallStatus})`;
    });
    return {
      content:
        lines.length > 0
          ? `Ventures with pending due diligence or partial verification (${lines.length}):\n${lines.join('\n')}`
          : 'All listed ventures have completed due diligence.',
      ventureId: targetVenture?.id ?? null,
      citations: [{ sourceLabel: 'Live Venture Repository', excerpt: `${pending.length} of ${params.allVentures.length} ventures require further review` }],
      groundingLabels: ['CANONICAL_VENTURE_DB', 'ADMIN_GUARDRAIL_READONLY'],
    };
  }

  if (!targetVenture) {
    return {
      content:
        'Select a venture from the Ventures list or mention a venture name (e.g. Garuda, Apex Precision Engineering, StrideCraft) to query exact budgets, repayment terms, evidence claims, or missing diligence items.',
      ventureId: null,
      citations: [],
      groundingLabels: ['ADMIN_SCOPE_PROMPT'],
    };
  }

  const diligence = buildVentureDiligenceChecklist(targetVenture);
  const progress = computeDiligenceProgress(targetVenture, diligence);
  const vSources = params.sources.filter((s) => s.ventureId === targetVenture.id);
  const vDrafts = params.drafts.filter((d) => d.ventureId === targetVenture.id);

  // Specific budget / financial query
  if (q.includes('budget') || q.includes('capital') || q.includes('raising')) {
    const arr = targetVenture.arrangement_details || {};
    const totalBudget = arr.total_budget || arr.total_project_budget;
    const lines = [`${targetVenture.company_name}`];
    if (totalBudget) {
      lines.push(`• Total Budget: ${formatINR(Number(totalBudget))}`);
    }
    lines.push(`• Capital Requirement: ${formatINR(targetVenture.capital_target)}`);
    if (totalBudget && Number(totalBudget) > targetVenture.capital_target) {
      lines.push(`• Promoter / Other Capital: ${formatINR(Number(totalBudget) - targetVenture.capital_target)}`);
    }
    if (targetVenture.ticket_min != null || targetVenture.ticket_max != null) {
      lines.push(
        `• Ticket Range: ${targetVenture.ticket_min ? formatINR(targetVenture.ticket_min) : 'Flexible'} – ${targetVenture.ticket_max ? formatINR(targetVenture.ticket_max) : formatINR(targetVenture.capital_target)}`,
      );
    }
    citations.push({
      sourceLabel: `${targetVenture.company_name} · arrangement_details`,
      excerpt: lines.slice(1).join(' | '),
    });
    return {
      content: lines.join('\n'),
      ventureId: targetVenture.id,
      citations,
      groundingLabels: ['CANONICAL_VENTURE_DB'],
    };
  }

  // Specific repayment / arrangement / security query
  if (q.includes('repayment') || q.includes('structure') || q.includes('arrangement') || q.includes('collateral')) {
    const arr = targetVenture.arrangement_details || {};
    const lines = [
      `${targetVenture.company_name}`,
      `• Arrangement: ${humanizeArrangement(targetVenture.proposed_arrangement)}`,
    ];
    if (arr.structure_name) lines.push(`• Structure: ${String(arr.structure_name)}`);
    if (arr.interest_rate || arr.offered_interest_rate) {
      lines.push(`• Rate: ${String(arr.interest_rate || arr.offered_interest_rate)}`);
    }
    if (arr.proposed_equity_offered || arr.equity_offered) {
      lines.push(`• Equity Offered: ${String(arr.proposed_equity_offered || arr.equity_offered)}`);
    }
    if (arr.tenure_months != null) lines.push(`• Tenure: ${arr.tenure_months} months`);
    if (arr.repayment_source || targetVenture.growth_plan?.repayment_source) {
      lines.push(`• Repayment: ${String(arr.repayment_source || targetVenture.growth_plan?.repayment_source)}`);
    }
    if (arr.collateral_offered || arr.security_structure) {
      lines.push(
        `• Collateral: ${String(arr.collateral_offered || arr.security_structure)}${arr.collateral_coverage_ratio ? ` (${arr.collateral_coverage_ratio})` : ''}`,
      );
    }
    if (arr.waterfall_recovery_order) lines.push(`• Waterfall: ${String(arr.waterfall_recovery_order)}`);
    citations.push({
      sourceLabel: `${targetVenture.company_name} · arrangement_details`,
      excerpt: lines.slice(1, 4).join(' | '),
    });
    return {
      content: lines.join('\n'),
      ventureId: targetVenture.id,
      citations,
      groundingLabels: ['CANONICAL_VENTURE_DB', 'ARRANGEMENT_DILIGENCE'],
    };
  }

  // Missing / required documents / unresolved diligence query
  if (q.includes('missing') || q.includes('required') || q.includes('still') || q.includes('evidence')) {
    const missingList = targetVenture.missing_information || [];
    const unresolved = diligence.filter(
      (i) => i.verificationStatus !== 'Verified' && i.verificationStatus !== 'Not Applicable',
    );
    missingList.forEach((m) => missingFlags.push(m));
    citations.push({
      sourceLabel: `${targetVenture.company_name} · Missing & Diligence`,
      excerpt: `${missingList.length} missing item(s) · ${progress.reviewedCount}/${progress.applicableCount} verified`,
    });
    const lines = [
      `${targetVenture.company_name} (${progress.reviewedCount}/${progress.applicableCount} verified)`,
      ...missingList.map((m) => `• Missing: ${m}`),
      ...(missingList.length === 0 ? ['• Missing Info: None'] : []),
      ...unresolved.slice(0, 4).map((u) => `• Pending Check: ${u.requirement}`),
    ];
    return {
      content: lines.join('\n'),
      ventureId: targetVenture.id,
      citations,
      missingInfoFlags: missingFlags,
      groundingLabels: ['DILIGENCE_CHECKLIST', 'MISSING_INFO_AUDIT'],
    };
  }

  // Source citation lookup across uploaded docs
  if (vSources.length > 0) {
    for (const s of vSources.slice(0, 2)) {
      citations.push({
        sourceLabel: `${s.fileName} (v${s.version})`,
        excerpt: s.rawText.slice(0, 140),
      });
    }
  }
  citations.push({
    sourceLabel: `${targetVenture.company_name} · Canonical Record`,
    excerpt: `${targetVenture.sector} · ${formatINR(targetVenture.capital_target)} · ${targetVenture.verification_status}`,
  });

  return {
    content: [
      `${targetVenture.company_name}`,
      `• Stage: ${targetVenture.stage}`,
      `• Capital: ${formatINR(targetVenture.capital_target)} (${humanizeArrangement(targetVenture.proposed_arrangement)})`,
      `• Diligence: ${progress.reviewedCount}/${progress.applicableCount} verified · Sources: ${vSources.length} · Drafts: ${vDrafts.length}`,
    ].join('\n'),
    ventureId: targetVenture.id,
    citations,
    missingInfoFlags: targetVenture.missing_information || [],
    groundingLabels: ['CANONICAL_VENTURE_DB', 'SOURCE_RETRIEVAL'],
  };
}

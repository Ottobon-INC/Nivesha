// Admin Venture structured profile: industry-specific fields (from templateProfiles) bound to the venture
// record's existing canonical storage. A field is bound only through a confirmed compatible path:
//   'schema'    – registered in the canonical field schema mirrored from the shared backend
//   'legacy-qa' – already read and written by the existing Admin Q&A editor (v2TemplateQa.ts)
// Unbound fields display "—" and are reported as storage gaps; nothing is invented, split or inferred.
// Saving uses the existing PATCH /api/ventures/{id} contract: only the changed top-level sections are sent,
// with every other key in those sections preserved.
import type { VentureDetail } from '../types/nivesha';
import { detectVentureCategory } from '../utils/ventureMapping';
import { formatINR, humanizeArrangement } from '../utils/formatters';
import { GENERAL_VENTURE_PROFILE, TEMPLATE_PROFILES } from './templateProfiles';
import type { ProfileField, TemplateProfile } from './templateProfiles';

export type StorageKind = 'text' | 'integer' | 'percent' | 'money' | 'enum' | 'semicolonList' | 'list' | 'object' | 'periods';

export interface StorageBinding {
  path: string;
  kind: StorageKind;
  origin: 'schema' | 'legacy-qa';
  /** For 'periods' (annual_financials rows): the money key shown per period. */
  periodKey?: string;
  /** Read-only reason (owned elsewhere, or a structured list/object needing its own editor). */
  readOnly?: string;
}

/** Top-level venture keys accepted by the existing PATCH /api/ventures/{id} request. */
export const PATCHABLE_ROOTS = new Set([
  'company_name', 'tag_line', 'business_context', 'sector', 'location', 'stage', 'capital_target', 'ticket_min',
  'ticket_max', 'proposed_arrangement', 'arrangement_details', 'operating_track_record', 'growth_plan',
  'continuity_plan', 'missing_information', 'venture_story', 'custom_answers',
]);

export const ARRANGEMENT_CODES = [
  'EQUITY', 'EARLY_STAGE_EQUITY', 'EQUITY_EXPANSION', 'FRACTIONAL_EQUITY_UNITS', 'GROWTH_EQUITY_WITH_REV_SHARE',
  'EQUITY_REVENUE_SHARE', 'REV_SHARE', 'LOAN', 'DEBT', 'SECURED_DEBT', 'SECURED_COLLATERAL_DEBT', 'HYBRID',
  'PARTIAL_BUYOUT', 'PARTIAL_EQUITY_BUYOUT', 'PROJECT_FINANCING', 'PROJECT_DEVELOPMENT_FINANCING',
] as const;

const FG = 'continuity_plan.founder_governance';
const GRE = 'venture_story.governance_risk_exit';
const S = (path: string, kind: StorageKind, extra: Partial<StorageBinding> = {}): StorageBinding => ({ path, kind, origin: 'schema', ...extra });
const L = (path: string, kind: StorageKind, extra: Partial<StorageBinding> = {}): StorageBinding => ({ path, kind, origin: 'legacy-qa', ...extra });
const STRUCTURED = 'Structured list — edit through the source record';

/** Confirmed field-label -> storage bindings (labels are shared across industry profiles). */
export const FIELD_BINDINGS: Record<string, StorageBinding> = {
  'Founder Name': S('founder_name', 'text', { readOnly: 'Managed in the founder account' }),
  Designation: S('founder_title', 'text', { readOnly: 'Managed in the founder account' }),
  'Industry Experience': S(`${FG}.industry_experience_years`, 'integer'),
  'Construction Experience': S(`${FG}.industry_experience_years`, 'integer'),
  'Ownership Percentage': S(`${FG}.founder_ownership_pct`, 'percent'),
  'Management Team': S(`${FG}.management_team`, 'list', { readOnly: STRUCTURED }),
  'Core Team': S(`${FG}.management_team`, 'list', { readOnly: STRUCTURED }),
  'Business Description': S('venture_story.venture_overview', 'text'),
  'Business Location': S('location', 'text'),
  'Business Stage': S('stage', 'text'),
  'Current Production Stage': S('stage', 'text'),
  'Market Opportunity': S('venture_story.opportunity', 'text'),
  'Market Problem / Opportunity': S('venture_story.opportunity', 'text'),
  'Competitive Advantage': S('growth_plan.market_model.competitive_advantages', 'list', { readOnly: STRUCTURED }),
  'Top Customer Concentration (%)': S('growth_plan.market_model.customer_concentration', 'object', { readOnly: STRUCTURED }),
  'Promoter Capital Invested (INR)': S(`${FG}.personal_capital_invested_inr`, 'money'),
  'Actual Historical Revenue': S('operating_track_record.annual_financials', 'periods', { periodKey: 'revenue_inr', readOnly: 'Period-wise financials — edit through the source record' }),
  'Actual Annual Revenue (2–3 Years)': S('operating_track_record.annual_financials', 'periods', { periodKey: 'revenue_inr', readOnly: 'Period-wise financials — edit through the source record' }),
  'Net Profit / EBITDA (2–3 Years)': S('operating_track_record.annual_financials', 'periods', { periodKey: 'net_profit_inr', readOnly: 'Period-wise financials — edit through the source record' }),
  'Profitability (2–3 Years)': S('operating_track_record.annual_financials', 'periods', { periodKey: 'net_profit_inr', readOnly: 'Period-wise financials — edit through the source record' }),
  'Existing Debt & Liabilities': S('operating_track_record.existing_debt_inr', 'money'),
  'Bank Debt & Term Loans': S('operating_track_record.existing_debt_inr', 'money'),
  'Installed Capacity': S('operating_track_record.factory_capacity', 'text'),
  'Confirmed Order Book': S('operating_track_record.confirmed_purchase_orders', 'text'),
  'Land Status (Owned / Leased / JDA / Third-party)': S('operating_track_record.land_ownership', 'text'),
  'Total Capital Requirement (INR)': S('capital_target', 'money'),
  'Total Capital Required (INR)': S('capital_target', 'money'),
  'Minimum Ticket Size': S('ticket_min', 'money'),
  'Maximum Ticket Size': S('ticket_max', 'money'),
  'Minimum Tranche': S('arrangement_details.capital_and_valuation.min_viable_funding_inr', 'money'),
  'Use of Funds': S('venture_story.use_of_capital', 'text'),
  'Use of Funds Allocation': S('venture_story.use_of_capital', 'text'),
  'Use of Funds by Stage': S('venture_story.use_of_capital', 'text'),
  'Proposed Arrangement': S('proposed_arrangement', 'enum'),
  'Proposed Terms (Return / Equity / Tenure)': S('venture_story.investment_proposal', 'text'),
  'Tenure (Months)': S('arrangement_details.tenure_months', 'integer'),
  'Investment Period': S('arrangement_details.tenure_months', 'integer'),
  'Collateral & Security': S('arrangement_details.collateral_offered', 'text'),
  'Guaranteed Floors / Collateral': S('arrangement_details.collateral_offered', 'text'),
  'Key Risks': S('venture_story.risks_and_dependencies', 'text'),
  'Key Project Risks': S('venture_story.risks_and_dependencies', 'text'),
  'Pending Approvals': S(`${GRE}.pending_regulatory_approvals`, 'list', { readOnly: STRUCTURED }),
  'Legal Disputes': S(`${GRE}.legal_disputes`, 'object', { readOnly: STRUCTURED }),
  'Active Legal Disputes': S(`${GRE}.legal_disputes`, 'object', { readOnly: STRUCTURED }),
  'Litigation & Title Disputes': S(`${GRE}.legal_disputes`, 'object', { readOnly: STRUCTURED }),
  'Missing Information': L('missing_information', 'semicolonList'),
  // Paths the existing Admin Q&A editor already reads/writes for these industries.
  'EBITDA Margin (%)': L('operating_track_record.ebitda_margin', 'text'),
  'Working Capital Cycle (Days)': L('operating_track_record.working_capital_cycle_days', 'integer'),
  'Monthly Burn (INR)': L('operating_track_record.monthly_burn_inr', 'money'),
  'Runway (Months)': L('operating_track_record.runway_months', 'integer'),
  'Product Roadmap': L('growth_plan.product_roadmap', 'text'),
  'Approved All-in Budget': L('arrangement_details.total_budget', 'money'),
  'Payment Waterfall': L('arrangement_details.waterfall_recovery_order', 'text'),
  'Completed Titles & Formats': L('operating_track_record.past_projects', 'text'),
};

const CONSTRUCTION_RE = /construct|building|civil works|contractor|\bepc\b/i;

/** Industry profile for a venture (adapts to its sector). Ventures outside the four industries get the general profile. */
export function profileForVenture(venture: VentureDetail): { profile: TemplateProfile; industry: string } {
  const sector = `${venture.sector || ''} ${venture.custom_answers?.business_type || ''}`;
  if (CONSTRUCTION_RE.test(sector)) return { profile: TEMPLATE_PROFILES['TPL-V2-CONST'], industry: 'Construction & Building Development' };
  const cat = detectVentureCategory(venture);
  if (cat === 'Film Production') return { profile: TEMPLATE_PROFILES['TPL-V2-FILM-40'], industry: cat };
  if (cat === 'Manufacturing') return { profile: TEMPLATE_PROFILES['TPL-V2-MFG'], industry: cat };
  if (cat === 'Technology Startups') return { profile: TEMPLATE_PROFILES['TPL-V2-TECH'], industry: cat };
  return { profile: GENERAL_VENTURE_PROFILE, industry: cat };
}

export function bindingFor(field: ProfileField): StorageBinding | null {
  return FIELD_BINDINGS[field.label] ?? null;
}

export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const seg of path.split('.')) {
    if (cur === null || typeof cur !== 'object' || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

/** Numeric value of a plain number or a MoneyINR-style object ({ value, status }). */
const numeric = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v && typeof v === 'object' && !Array.isArray(v) && 'value' in v) {
    const n = (v as { value?: unknown }).value;
    return typeof n === 'number' && Number.isFinite(n) ? n : null;
  }
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return null;
};

const listItem = (x: unknown): string => {
  if (typeof x === 'string' || typeof x === 'number') return String(x);
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    const main = o.name ?? o.title ?? o.label ?? o.item ?? o.description ?? o.approval ?? o.project_or_business;
    const role = o.role ?? o.status;
    if (main) return role ? `${String(main)} (${String(role)})` : String(main);
  }
  return '';
};

/** Display text for a bound field, or null when nothing is recorded (never fabricated). */
export function displayValue(venture: VentureDetail, b: StorageBinding): string | null {
  const raw = getPath(venture, b.path);
  if (raw === undefined || raw === null || raw === '') return null;
  switch (b.kind) {
    case 'money': {
      const n = numeric(raw);
      if (n !== null) return formatINR(n);
      if (raw && typeof raw === 'object' && 'status' in raw) {
        const o = raw as { status?: string; na_reason?: string };
        if (o.status === 'NOT_APPLICABLE') return `Not applicable${o.na_reason ? ` — ${o.na_reason}` : ''}`;
        if (o.status === 'PENDING_EVIDENCE') return 'Pending evidence';
        return null;
      }
      return typeof raw === 'string' ? raw : null;
    }
    case 'integer':
    case 'percent': {
      const n = numeric(raw);
      if (n === null) return typeof raw === 'string' ? raw : null;
      return b.kind === 'percent' ? `${n}%` : String(n);
    }
    case 'enum':
      return humanizeArrangement(String(raw));
    case 'semicolonList':
    case 'list': {
      if (!Array.isArray(raw)) return typeof raw === 'string' ? raw : null;
      const items = raw.map(listItem).filter(Boolean);
      return items.length ? items.join('; ') : raw.length ? `${raw.length} recorded item(s)` : null;
    }
    case 'periods': {
      if (!Array.isArray(raw)) return null;
      const rows = raw
        .map((r) => {
          const o = (r ?? {}) as Record<string, unknown>;
          const n = numeric(o[b.periodKey ?? 'revenue_inr']);
          if (n === null) return null;
          const cls = typeof o.data_classification === 'string' && o.data_classification !== 'HISTORICAL' ? ` (${o.data_classification.toLowerCase()})` : '';
          return `${String(o.period || 'Period')}: ${formatINR(n)}${cls}`;
        })
        .filter(Boolean);
      return rows.length ? rows.join(' · ') : null;
    }
    case 'object': {
      if (typeof raw !== 'object') return String(raw);
      const entries = Object.entries(raw as Record<string, unknown>).filter(([, v]) => v !== null && v !== '' && v !== undefined);
      if (!entries.length) return null;
      return entries
        .slice(0, 4)
        .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? (Array.isArray(v) ? `${v.length} item(s)` : 'recorded') : String(v)}`)
        .join('; ');
    }
    default:
      return typeof raw === 'string' ? raw : typeof raw === 'number' ? String(raw) : null;
  }
}

export const isEditable = (b: StorageBinding | null): b is StorageBinding =>
  !!b && !b.readOnly && PATCHABLE_ROOTS.has(b.path.split('.')[0]) && ['text', 'integer', 'percent', 'money', 'enum', 'semicolonList'].includes(b.kind);

/** Current value as an edit-box string. */
export function editValue(venture: VentureDetail, b: StorageBinding): string {
  const raw = getPath(venture, b.path);
  if (raw === undefined || raw === null) return '';
  if (b.kind === 'money' || b.kind === 'integer' || b.kind === 'percent') {
    const n = numeric(raw);
    return n === null ? (typeof raw === 'string' ? raw : '') : String(n);
  }
  if (b.kind === 'semicolonList') return Array.isArray(raw) ? raw.map(listItem).filter(Boolean).join('; ') : String(raw);
  return typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '';
}

const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/**
 * Builds a PATCH payload from edited field strings keyed by storage path. Only changed values are applied; nested
 * values are written into a copy of their top-level section so sibling keys (narratives, sources, other fields)
 * are preserved. Empty input clears a nested value; top-level columns are never cleared (left unchanged).
 */
export function buildFieldPatch(
  venture: VentureDetail,
  edits: Record<string, string>,
  bindings: StorageBinding[],
): { payload: Record<string, unknown>; errors: string[]; changed: string[] } {
  const payload: Record<string, unknown> = {};
  const errors: string[] = [];
  const changed: string[] = [];
  const byPath = new Map(bindings.map((b) => [b.path, b]));
  for (const [path, input] of Object.entries(edits)) {
    const b = byPath.get(path);
    if (!b || !isEditable(b)) {
      errors.push(`${path} is not editable`);
      continue;
    }
    if (input.trim() === editValue(venture, b).trim()) continue;
    const text = input.trim();
    const segs = path.split('.');
    const root = segs[0];
    let value: unknown;
    if (!text) {
      if (segs.length === 1) continue; // never clear top-level columns
      value = undefined;
    } else if (b.kind === 'money' || b.kind === 'integer' || b.kind === 'percent') {
      const n = Number(text.replace(/,/g, ''));
      if (!Number.isFinite(n) || n < 0 || (b.kind === 'integer' && !Number.isInteger(n)) || (b.kind === 'percent' && n > 100)) {
        errors.push(`${path}: enter a valid ${b.kind === 'percent' ? 'percentage (0–100)' : b.kind === 'integer' ? 'whole number' : 'amount in INR'}`);
        continue;
      }
      const existing = getPath(venture, path);
      // Preserve MoneyINR-style objects (status, confidentiality) when that is how the value is stored.
      value = b.kind === 'money' && existing && typeof existing === 'object' && !Array.isArray(existing) && 'value' in existing
        ? { ...(existing as object), value: n, status: 'PROVIDED' }
        : n;
    } else if (b.kind === 'enum') {
      const code = text.toUpperCase();
      if (!(ARRANGEMENT_CODES as readonly string[]).includes(code)) {
        errors.push(`${path}: choose a listed arrangement`);
        continue;
      }
      value = code;
    } else if (b.kind === 'semicolonList') {
      value = text.split(';').map((s) => s.trim()).filter(Boolean);
    } else {
      value = text;
    }
    if (segs.length === 1) {
      payload[root] = value;
    } else {
      const base = (root in payload ? payload[root] : clone((venture as unknown as Record<string, unknown>)[root])) ?? {};
      if (typeof base !== 'object' || Array.isArray(base)) {
        errors.push(`${path}: stored section has an unexpected shape`);
        continue;
      }
      let cur = base as Record<string, unknown>;
      let ok = true;
      for (const seg of segs.slice(1, -1)) {
        if (cur[seg] === undefined || cur[seg] === null) cur[seg] = {};
        if (typeof cur[seg] !== 'object' || Array.isArray(cur[seg])) {
          ok = false;
          break;
        }
        cur = cur[seg] as Record<string, unknown>;
      }
      if (!ok) {
        errors.push(`${path}: stored section has an unexpected shape`);
        continue;
      }
      const leaf = segs[segs.length - 1];
      if (value === undefined) delete cur[leaf];
      else cur[leaf] = value;
      payload[root] = base;
    }
    changed.push(path);
  }
  return { payload, errors, changed };
}

export interface VentureFieldCoverage {
  fields: number;
  bound: number;
  editable: number;
  unbound: string[];
}

/** Storage coverage of a profile: which visible fields have a confirmed storage binding. */
export function ventureFieldCoverage(profile: TemplateProfile): VentureFieldCoverage {
  const fields = [...profile.sections.flatMap((s) => s.fields), ...profile.conditional.flatMap((g) => g.fields)];
  const unbound = fields.filter((f) => !bindingFor(f)).map((f) => f.label);
  return { fields: fields.length, bound: fields.length - unbound.length, editable: fields.filter((f) => isEditable(bindingFor(f))).length, unbound };
}

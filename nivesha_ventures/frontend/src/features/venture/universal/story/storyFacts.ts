import type { VentureDetail } from '../../../../shared/types';

/**
 * Reads the countable facts out of what the founder wrote, so the page can draw them.
 * Nothing is guessed: if a number is not there, that picture is not drawn.
 */

export type Scene =
  | { kind: 'plots'; total: number; sold: number; pledged: number }
  | { kind: 'units'; total: number; unitPrice: number; mostPerInvestor: number }
  | { kind: 'price'; price: number; cost: number; royalty: number }
  | { kind: 'home'; value: number; loan: number }
  | { kind: 'orders'; perDay: number; hubs: number; orderValue: number | null; left: number | null }
  | { kind: 'beds'; beds: number; sharePct: number | null }
  | { kind: 'seats'; seats: number }
  | { kind: 'pieces'; target: number; piece: number };

export type MoneyBack =
  | { kind: 'loan'; principal: number; months: number; monthly: number | null; rate: string; fromSales: boolean }
  | { kind: 'order'; steps: Array<{ text: string; isInvestor: boolean }> }
  | { kind: 'share'; from: number; to: number; of: 'company' | 'profit' };

export interface Security {
  value: number;
  asked: number;
  what: string;
}

export interface StoryFacts {
  scene: Scene | null;
  moneyBack: MoneyBack | null;
  security: Security | null;
  /** Share of a job the founder says is finished, or of a plant that is in use. */
  progress: { pct: number; label: string } | null;
  /** The spending plan, when it is only written as "(₹1.2 Cr stock, ₹80 L tools)" next to the amount needed. */
  spending: Array<{ item: string; amountINR: number }>;
}

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');
const asNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

const count = (text: string, pattern: RegExp): number | null => {
  const found = text.match(pattern)?.slice(1).find(Boolean);
  return found ? asNumber(Number(found.replace(/,/g, ''))) : null;
};

/** "₹1.15 Cr", "₹14 Lakhs", "₹37,500" in rupees. */
const RUPEES = String.raw`₹\s?([\d.,]+)\s*(crores?|cr|lakhs?|l)?\b`;
function rupees(text: string, before = '', after = ''): number | null {
  const m = text.match(new RegExp(before + RUPEES + after, 'i'));
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, '').replace(/\.$/, ''));
  const unit = (m[2] ?? '').toLowerCase();
  return asNumber(n * (unit.startsWith('c') ? 1e7 : unit.startsWith('l') ? 1e5 : 1));
}

const strings = (value: unknown): string[] =>
  value && typeof value === 'object' ? Object.values(value).filter((v): v is string => typeof v === 'string') : [];

function readScene(v: VentureDetail, text: string, terms: Record<string, unknown>): Scene | null {
  const totalUnits = asNumber(terms.total_units);
  const unitPrice = asNumber(terms.unit_price);
  if (totalUnits && unitPrice && Number.isInteger(totalUnits) && totalUnits <= 60) {
    const most = Math.floor((asNumber(v.ticket_max) ?? totalUnits * unitPrice) / unitPrice);
    return { kind: 'units', total: totalUnits, unitPrice, mostPerInvestor: Math.max(1, Math.min(totalUnits, most)) };
  }

  const plots = count(text, /(\d+) (?:villa |plotted )?(?:plots|units across)/i);
  const sold = count(text, /sold out \((\d+) plots\)|(\d+) plots sold/i) ?? 0;
  const pledged = count(text, /(\d+) (?:unsold|unencumbered) (?:villa )?plots/i) ?? 0;
  if (plots && plots <= 400 && (sold || pledged) && sold + pledged <= plots) {
    return { kind: 'plots', total: plots, sold, pledged };
  }

  const loan = asNumber(terms.loan_amount);
  const homeValue = asNumber(terms.collateral_valuation);
  if (loan && homeValue && homeValue > loan && /\b(BHK|apartment|flat|house)\b/i.test(asText(terms.collateral_offered))) {
    return { kind: 'home', value: homeValue, loan };
  }

  const price = rupees(text, 'At ', ' retail price');
  const cost = rupees(text, 'cost of goods ');
  const royalty = rupees(text, '', '/pair');
  if (price && cost && royalty && cost + royalty < price) return { kind: 'price', price, cost, royalty };

  const perDay = count(text, /([\d,]+) daily orders/i);
  const hubs = count(text, /(\d+) dark stores/i);
  if (perDay && hubs && perDay <= 2000 && hubs <= 12) {
    return {
      kind: 'orders',
      perDay,
      hubs,
      orderValue: rupees(text, String.raw`Average Order Value \(AOV\) `),
      left: rupees(text, 'contribution margin ', '/order'),
    };
  }

  const beds = count(text, /(\d+)(?:-bed| (?:operational )?beds)\b/i);
  if (beds && beds <= 400) {
    return { kind: 'beds', beds, sharePct: count(asText(v.venture_story?.investment_proposal), /(\d+)% equity stake/i) };
  }

  const seats = count(text, /(\d+)-seat/i);
  if (seats && seats <= 200) return { kind: 'seats', seats };

  const target = asNumber(v.capital_target);
  const piece = asNumber(v.ticket_min);
  if (target && piece && piece < target && target / piece <= 60) return { kind: 'pieces', target, piece };
  return null;
}

function readMoneyBack(text: string, terms: Record<string, unknown>, target: number | null): MoneyBack | null {
  const order = asText(terms.waterfall_recovery_order);
  if (order.includes('->')) {
    const steps = order
      .split('->')
      .map((step) => step.replace(/^\s*\d+\.\s*/, '').trim())
      .filter(Boolean)
      .map((step) => ({ text: step, isInvestor: /investor/i.test(step) }));
    if (steps.length > 1) return { kind: 'order', steps };
  }

  const months = asNumber(terms.tenure_months);
  const rate = asText(terms.interest_rate) || asText(terms.offered_interest_rate);
  const principal = asNumber(terms.loan_amount) ?? target;
  if (months && months <= 120 && rate && principal) {
    const monthly = rupees(asText(terms.calculation_basis), '', ' monthly interest');
    return { kind: 'loan', principal, months, monthly, rate: rate.replace(/\.0(?=%)/, ''), fromSales: /revenue-linked/i.test(text) };
  }

  const offered = asText(terms.proposed_equity_offered) || asText(terms.equity_offered);
  const range = offered.match(/([\d.]+)%(?:\s*(?:to|–|-)\s*([\d.]+)%)?/);
  const stake = range ? null : count(text, /(\d+)% equity stake/i);
  const from = range ? asNumber(Number(range[1])) : stake;
  if (from && from <= 100) return { kind: 'share', from, to: range?.[2] ? Number(range[2]) : from, of: 'company' };

  const profit = count(asText(terms.proposed_return), /(\d+)% (?:net )?project profit share/i);
  if (profit && profit <= 100) return { kind: 'share', from: profit, to: profit, of: 'profit' };
  return null;
}

function readSecurity(terms: Record<string, unknown>, asked: number | null): Security | null {
  const what = asText(terms.collateral_offered) || asText(terms.security_structure);
  const value =
    asNumber(terms.collateral_valuation) ?? rupees(what, 'valued at ') ?? rupees(what, 'market value ');
  return what && value && asked ? { value, asked, what: what.replace(/\s*\((?:market value|valued at)[^)]*\)/i, '') } : null;
}

function readSpending(requirement: string, target: number | null): StoryFacts['spending'] {
  const list = requirement.match(/\(([^)]*₹[^)]*)\)/)?.[1];
  if (!list || !target) return [];
  const items = list.split(/,\s*(?:and\s+)?|\s\+\s/).flatMap((part) => {
    const amountINR = rupees(part);
    const item = part.replace(new RegExp(RUPEES, 'i'), '').trim();
    return amountINR && item ? [{ item, amountINR }] : [];
  });
  // Drawn only if the parts really add up to the amount the founder asks for
  const total = items.reduce((sum, it) => sum + it.amountINR, 0);
  return items.length > 1 && Math.abs(total - target) < target * 0.01 ? items : [];
}

export function readStoryFacts(venture: VentureDetail): StoryFacts {
  const terms = (venture.arrangement_details ?? {}) as Record<string, unknown>;
  const story = (venture.venture_story ?? {}) as Record<string, unknown>;
  const text = [asText(venture.business_context), asText(venture.tag_line), ...strings(story), ...strings(terms)].join('\n');
  const target = asNumber(venture.capital_target);

  const now = asText(story.current_position);
  const done = count(now, /(\d+)% complete/i);
  const capacity = count(now, /(\d+)% capacity/i);

  return {
    scene: readScene(venture, text, terms),
    moneyBack: readMoneyBack(text, terms, target),
    security: readSecurity(terms, asNumber(terms.loan_amount) ?? target),
    spending: readSpending(asText(story.capital_requirement), target),
    progress: done
      ? { pct: done, label: 'of this phase is complete' }
      : capacity
        ? { pct: capacity, label: 'of the plant is in use' }
        : null,
  };
}

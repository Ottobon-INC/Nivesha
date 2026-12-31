import type { VentureDetail } from '../../../../shared/types';

/**
 * Chooses what the page may draw.
 *
 * Money (share, loan, security, units) is drawn only from its own field, never from a sentence: "the founder keeps
 * 74% and offers 26%" must not become a 74% offer. If a field is missing, unclear or hidden, there is no picture,
 * and the investor reads the founder's words instead.
 * Counts (plots, beds, orders) may come from the founder's description of today. A plan or a target is left out,
 * or drawn as planned.
 */

export type Scene =
  | { kind: 'plots'; total: number; sold: number; pledged: number }
  | { kind: 'units'; total: number; unitPrice: number; mostPerInvestor: number }
  | { kind: 'output'; perMonth: number; each: number }
  | { kind: 'home'; value: number; loan: number }
  | { kind: 'orders'; perDay: number; hubs: number }
  | { kind: 'beds'; beds: number }
  | { kind: 'seats'; seats: number }
  | { kind: 'pieces'; target: number; piece: number };

export type MoneyBack =
  | {
      kind: 'loan';
      principal: number;
      months: number;
      ratePct: number;
      /** What the business pays each month, and what it pays on top in the last month. Null: not confirmed. */
      plan: { type: 'EMI' | 'INTEREST_THEN_ALL'; monthly: number; atEnd: number; total: number } | null;
    }
  | { kind: 'order'; steps: Array<{ text: string; isInvestor: boolean }> }
  | { kind: 'share'; from: number; to: number };

export interface Security {
  /** Null when the value is not in its own field, so there is nothing to compare. */
  value: number | null;
  asked: number | null;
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

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const count = (text: string, pattern: RegExp): number | null => {
  const found = text.match(pattern)?.slice(1).find(Boolean);
  return found ? asNumber(Number(found.replace(/,/g, ''))) : null;
};

/** "₹1.15 Cr", "₹14 Lakhs", "₹37,500", "₹50k" in rupees. A range such as "₹6–7 Cr" is not one amount. */
const RUPEES = String.raw`(?:₹|rs\.?|inr)\s?(\d[\d,]*(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|l|k|thousand|million|mn)?(?![\w.])`;
export function rupees(text: string): number | null {
  const m = text.match(new RegExp(RUPEES, 'i'));
  if (!m || /^\s*(?:–|-|to)\s*(?:₹\s?)?\d/i.test(text.slice(m.index! + m[0].length))) return null;
  const unit = (m[2] ?? '').toLowerCase();
  const size = /^cr/.test(unit) ? 1e7 : /^l/.test(unit) ? 1e5 : /^(k|th)/.test(unit) ? 1e3 : /^m/.test(unit) ? 1e6 : 1;
  return asNumber(Math.round(Number(m[1].replace(/,/g, '')) * size));
}

const PLAN_WORDS =
  /\b(target(?:s|ed|ing)?|aim(?:s|ed|ing)?|plan(?:s|ned|ning)?|expect(?:s|ed|ing)?|project(?:ed|s|ing|ions?)(?! manage)|forecast(?:s|ed)?|estimate[ds]?|will|would|could|goal|intend(?:s|ed)?|hope(?:s|d)?|propos(?:e|es|ed|al)|seek(?:s|ing)?|to (?:build|open|reach|fit out|launch|become)|upcoming|soon|future|(?:by|in) (?:\w+ )?(?:FY ?)?20(?:2[7-9]|[3-9]\d))\b/i;

/** Only the sentences that say how things are now. A sentence with a plan in it is left out completely. */
export const saidAsFact = (text: string): string =>
  text
    .split(/[;\n]|\.(?=\s|$)/)
    .filter((sentence) => !PLAN_WORDS.test(sentence))
    .join('\n');

function readScene(v: VentureDetail, terms: Record<string, unknown>, story: Record<string, unknown>): Scene | null {
  const target = asNumber(v.capital_target);
  const totalUnits = asNumber(terms.total_units);
  const unitPrice = asNumber(terms.unit_price);
  // Units are drawn only if they really add up to the amount asked for
  if (totalUnits && unitPrice && Number.isInteger(totalUnits) && totalUnits <= 60 && totalUnits * unitPrice === target) {
    const most = Math.floor((asNumber(v.ticket_max) ?? target) / unitPrice);
    return { kind: 'units', total: totalUnits, unitPrice, mostPerInvestor: Math.max(1, Math.min(totalUnits, most)) };
  }

  const loan = asNumber(terms.loan_amount);
  const homeValue = asNumber(terms.collateral_valuation);
  if (loan && homeValue && homeValue > loan && /\b(BHK|apartment|flat|house)\b/i.test(asText(terms.collateral_offered))) {
    return { kind: 'home', value: homeValue, loan };
  }

  const said = [asText(story.venture_overview), asText(story.current_position), asText(v.business_context)].join('\n');
  const today = saidAsFact(said);

  const plots = count(today, /(\d+) (?:villa |plotted )?plots/i);
  const sold = count(saidAsFact(asText(story.current_position)), /sold out \((\d+) plots\)|(\d+) plots sold/i) ?? 0;
  const pledged = count(saidAsFact(asText(terms.security_structure)), /(\d+) (?:unsold|unencumbered) (?:villa )?plots/i) ?? 0;
  if (plots && plots <= 400 && (sold || pledged) && sold + pledged <= plots) {
    return { kind: 'plots', total: plots, sold, pledged };
  }

  const perDay = count(today, /([\d,]+) daily orders/i);
  const hubs = count(today, /(\d+) dark stores/i);
  if (perDay && hubs && perDay <= 2000 && hubs <= 12) return { kind: 'orders', perDay, hubs };

  const pairs = count(today, /([\d,]+) pairs\/month/i);
  if (pairs && pairs >= 1000) {
    const each = [10, 50, 100, 500, 1000, 5000].find((size) => pairs / size <= 400);
    if (each && pairs % each === 0) return { kind: 'output', perMonth: pairs, each };
  }

  const beds = count(today, /(\d+)(?:-bed| (?:operational )?beds)\b/i);
  if (beds && beds <= 400) return { kind: 'beds', beds };

  // Drawn as "not built yet", so only if the sentence says that it is a plan
  const planned = said.split(/[;\n]|\.(?=\s|$)/).filter((sentence) => PLAN_WORDS.test(sentence)).join('\n');
  const seats = count(planned, /(\d+)-seat/i);
  if (seats && seats <= 200) return { kind: 'seats', seats };

  const piece = asNumber(v.ticket_min);
  if (target && piece && piece < target && target / piece <= 60) return { kind: 'pieces', target, piece };
  return null;
}

/** "15%" or "12.5% to 15%". Anything that also mentions what the founder keeps, or a second share, is unclear. */
export function readOfferedShare(value: unknown): { from: number; to: number } | null {
  if (typeof value === 'number') return value > 0 && value <= 100 ? { from: value, to: value } : null;
  const text = asText(value).trim();
  const m = text.match(/^(\d+(?:\.\d+)?)\s*%(?:\s*(?:to|–|-)\s*(\d+(?:\.\d+)?)\s*%)?/);
  if (!m || /\d\s*%/.test(text.slice(m[0].length)) || /retain|keep|kept|hold|remain|existing|dilut|\bor\b/i.test(text)) return null;
  const from = Number(m[1]);
  const to = m[2] ? Number(m[2]) : from;
  return from > 0 && from <= to && to <= 100 ? { from, to } : null;
}

const asRate = (value: unknown): number | null => {
  if (typeof value === 'number') return asNumber(value);
  const m = asText(value).trim().match(/^(\d+(?:\.\d+)?)\s*%\s*(?:p\.?\s?a\.?|per annum|per year)$/i);
  return m ? asNumber(Number(m[1])) : null;
};

function readLoan(terms: Record<string, unknown>): MoneyBack | null {
  const specific = asRecord(asRecord(terms.arrangement_specific).debt);
  const principal = asNumber(specific.loan_amount) ?? asNumber(terms.loan_amount);
  const months = asNumber(specific.tenure_months) ?? asNumber(terms.tenure_months);
  const ratePct = asRate(specific.interest_rate_pct) ?? asRate(specific.offered_interest_rate) ?? asRate(terms.interest_rate) ?? asRate(terms.offered_interest_rate);
  if (!months || !Number.isInteger(months) || months > 120 || !ratePct || ratePct > 100) return null;
  if (!principal) return { kind: 'loan', principal: 0, months, ratePct, plan: null };

  const type = asText(specific.repayment_structure_type).trim().toUpperCase();
  const monthlyRate = ratePct / 1200;
  if (type === 'EMI_REDUCING_BALANCE') {
    // The same calculation as "Try an amount" (adapters/debt.ts)
    const emi = Math.round((principal * monthlyRate * (1 + monthlyRate) ** months) / Math.expm1(months * Math.log1p(monthlyRate)));
    return { kind: 'loan', principal, months, ratePct, plan: { type: 'EMI', monthly: emi, atEnd: 0, total: emi * months } };
  }

  // Older records have no repayment type. Total interest settles it: an EMI loan costs less than simple interest
  const simpleInterest = Math.round(principal * monthlyRate * months);
  const statedInterest = asNumber(terms.total_interest_payable);
  const isSimple = !type && statedInterest !== null && Math.abs(statedInterest - simpleInterest) <= 1;
  const saysMonthly = /monthly interest/i.test(asText(terms.calculation_basis)) && !/\bEMI\b|instal|amorti|reducing/i.test(asText(terms.calculation_basis));
  if (type === 'SIMPLE_MONTHLY_BULLET' || type === 'INTEREST_ONLY_BALLOON' || (isSimple && saysMonthly)) {
    const monthly = Math.round(principal * monthlyRate);
    return { kind: 'loan', principal, months, ratePct, plan: { type: 'INTEREST_THEN_ALL', monthly, atEnd: principal, total: principal + simpleInterest } };
  }
  return { kind: 'loan', principal, months, ratePct, plan: null };
}

function readMoneyBack(terms: Record<string, unknown>): MoneyBack | null {
  const order = asText(terms.waterfall_recovery_order);
  if (order.includes('->')) {
    const steps = order
      .split('->')
      .map((step) => step.replace(/^\s*\d+\.\s*/, '').trim())
      .filter(Boolean)
      .map((step) => ({ text: step, isInvestor: /investor/i.test(step) }));
    if (steps.length > 1) return { kind: 'order', steps };
  }
  const loan = readLoan(terms);
  if (loan) return loan;
  const share = readOfferedShare(terms.proposed_equity_offered ?? terms.equity_offered);
  return share ? { kind: 'share', ...share } : null;
}

function readSecurity(terms: Record<string, unknown>, asked: number | null): StoryFacts['security'] {
  const what = asText(terms.collateral_offered) || asText(terms.security_structure);
  return what ? { value: asNumber(terms.collateral_valuation), asked, what } : null;
}

/** Pictures from stock-photo sites say nothing true about a venture. */
export const isStockPhoto = (url: string): boolean =>
  /^https?:\/\/(?:[\w-]+\.)*(?:unsplash|pexels|pixabay|shutterstock|istockphoto|gettyimages|freepik)\.com\//i.test(url);

/** A written list is drawn only if its parts add up to exactly the amount the founder asks for. */
function readSpending(requirement: string, target: number | null): StoryFacts['spending'] {
  const list = requirement.match(/\(([^)]*₹[^)]*)\)/)?.[1];
  if (!list || !target) return [];
  const items = list.split(/,\s*(?:and\s+)?|\s\+\s/).flatMap((part) => {
    const amountINR = rupees(part);
    const item = part.replace(new RegExp(RUPEES, 'i'), '').trim();
    return amountINR && item ? [{ item, amountINR }] : [];
  });
  return items.length > 1 && items.reduce((sum, it) => sum + it.amountINR, 0) === target ? items : [];
}

export function readStoryFacts(venture: VentureDetail): StoryFacts {
  const terms = asRecord(venture.arrangement_details);
  const story = asRecord(venture.venture_story);
  const target = asNumber(venture.capital_target);
  const today = saidAsFact(asText(story.current_position));
  const done = count(today, /(\d+)% complete/i);
  const capacity = count(today, /(\d+)% capacity/i);
  const progress = done ?? capacity;

  return {
    scene: readScene(venture, terms, story),
    moneyBack: readMoneyBack(terms),
    security: readSecurity(terms, asNumber(terms.loan_amount) ?? target),
    spending: readSpending(asText(story.capital_requirement), target),
    progress: progress && progress <= 100 ? { pct: progress, label: done ? 'of this phase is complete' : 'of the plant is in use' } : null,
  };
}

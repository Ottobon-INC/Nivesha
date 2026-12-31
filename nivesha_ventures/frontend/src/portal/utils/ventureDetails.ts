import type { VentureDetail } from '../types/nivesha';

/** What a founder can tell us about a venture before our team has checked it. */
export interface VentureDetailsDraft {
  companyName: string;
  tagLine: string;
  about: string;
  industry: string;
  otherIndustry: string;
  location: string;
  stage: string;
  amount: string;
  perInvestorMin: string;
  perInvestorMax: string;
  arrangement: string;
  useOfMoney: string;
}

export interface VentureDetailsPayload {
  company_name: string;
  tag_line: string;
  business_context: string;
  sector: string;
  location: string;
  stage: string;
  capital_target: number;
  ticket_min: number | null;
  ticket_max: number | null;
  proposed_arrangement: string;
  capital_structures: string[];
  venture_story: Record<string, unknown>;
}

export const INDUSTRIES = [
  { value: 'Film / Entertainment', label: 'Film production' },
  { value: 'Manufacturing / Industrial', label: 'Manufacturing' },
  { value: 'Real Estate / Land Development', label: 'Construction and real estate' },
  { value: 'Technology / SaaS', label: 'Technology startup' },
];
export const OTHER = 'OTHER';

export const STAGES = [
  { value: 'Pre-Revenue / Idea', label: 'Idea, not earning yet' },
  { value: 'Early-stage', label: 'Just started' },
  { value: 'Growing / Expansion', label: 'Running and growing' },
  { value: 'Established', label: 'Well established' },
];

export const ARRANGEMENTS = [
  { value: 'NEED_GUIDANCE', label: 'Not sure yet, help me decide' },
  { value: 'LOAN', label: 'Loan, paid back with interest' },
  { value: 'EQUITY', label: 'A share of the company' },
  { value: 'REVENUE_SHARE', label: 'A share of the sales' },
];

export const MIN_AMOUNT = 1000000;

/** Only a venture that is not published can be edited by its founder directly. */
export const canFounderEdit = (venture: VentureDetail): boolean =>
  venture.verification_status === 'UNDER_REVIEW' || venture.verification_status === 'DRAFT';

export function draftFromVenture(venture: VentureDetail | null, companyName = ''): VentureDetailsDraft {
  const known = INDUSTRIES.some((i) => i.value === venture?.sector);
  const amount = (value?: number | null) => (value ? String(value) : '');
  return {
    companyName: venture?.company_name ?? companyName,
    tagLine: venture?.tag_line ?? '',
    about: venture?.business_context ?? '',
    industry: venture ? (known ? venture.sector : OTHER) : '',
    otherIndustry: venture && !known ? venture.sector : '',
    location: venture?.location ?? '',
    stage: venture?.stage ?? '',
    amount: amount(venture?.capital_target),
    perInvestorMin: amount(venture?.ticket_min),
    perInvestorMax: amount(venture?.ticket_max),
    arrangement: venture?.proposed_arrangement ?? '',
    useOfMoney: String(venture?.venture_story?.use_of_capital ?? ''),
  };
}

export type DraftErrors = Partial<Record<keyof VentureDetailsDraft, string>>;

const readMoney = (text: string): number | null => {
  const value = Number(text);
  return text.trim() !== '' && Number.isFinite(value) && value > 0 ? value : null;
};

export function checkDraft(d: VentureDetailsDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!d.companyName.trim()) errors.companyName = 'Enter the name of your venture.';
  if (!d.tagLine.trim()) errors.tagLine = 'Describe your venture in one line.';
  if (d.about.trim().length < 20) errors.about = 'Tell us a little more, at least a sentence or two.';
  if (!d.industry) errors.industry = 'Choose your industry.';
  if (d.industry === OTHER && !d.otherIndustry.trim()) errors.otherIndustry = 'Tell us which industry.';
  if (!d.location.trim()) errors.location = 'Enter the city or town.';
  if (!d.stage) errors.stage = 'Choose where the business is today.';
  if (!d.arrangement) errors.arrangement = 'Choose one. "Not sure yet" is fine.';

  const amount = readMoney(d.amount);
  if (amount === null) errors.amount = 'Enter the amount you need.';
  else if (amount < MIN_AMOUNT) errors.amount = 'The smallest amount we can work with is ₹10 lakh.';

  const min = readMoney(d.perInvestorMin);
  const max = readMoney(d.perInvestorMax);
  if (d.perInvestorMin.trim() && min === null) errors.perInvestorMin = 'Enter an amount above zero, or leave it empty.';
  if (d.perInvestorMax.trim() && max === null) errors.perInvestorMax = 'Enter an amount above zero, or leave it empty.';
  if (min !== null && max !== null && min > max) errors.perInvestorMax = 'This cannot be less than the smallest amount.';
  if (amount !== null && min !== null && min > amount) errors.perInvestorMin = 'This cannot be more than the amount you need.';
  if (amount !== null && max !== null && max > amount) errors.perInvestorMax = 'This cannot be more than the amount you need.';
  return errors;
}

export function toPayload(d: VentureDetailsDraft): VentureDetailsPayload {
  return {
    company_name: d.companyName.trim(),
    tag_line: d.tagLine.trim(),
    business_context: d.about.trim(),
    sector: d.industry === OTHER ? d.otherIndustry.trim() : d.industry,
    location: d.location.trim(),
    stage: d.stage,
    capital_target: Number(d.amount),
    ticket_min: readMoney(d.perInvestorMin),
    ticket_max: readMoney(d.perInvestorMax),
    proposed_arrangement: d.arrangement,
    capital_structures: d.arrangement === 'NEED_GUIDANCE' ? [] : [d.arrangement],
    // Only the founder's own part: the server keeps the rest of the story, which may be our team's work
    venture_story: { use_of_capital: d.useOfMoney.trim() },
  };
}

/** Only what the founder changed, with what they saw before, so the server can refuse if our team changed it too. */
export function changedOnly(
  draft: VentureDetailsDraft,
  venture: VentureDetail,
): Partial<VentureDetailsPayload> & { based_on?: Record<string, unknown> } {
  const before = toPayload(draftFromVenture(venture));
  const after = toPayload(draft);
  const keys = (Object.keys(after) as Array<keyof VentureDetailsPayload>).filter(
    (key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]),
  );
  if (keys.length === 0) return {};
  const pick = (from: Record<string, any>) => Object.fromEntries(keys.map((key) => [key, from[key]]));
  const seen = pick(venture);
  if ('venture_story' in seen) seen.venture_story = { use_of_capital: venture.venture_story?.use_of_capital ?? null };
  return { ...pick(after), based_on: seen };
}

import { formatINR } from '../../shared/formatters';
import type { InvestorMandate, OnboardingOption } from '../../shared/types';

type Answers = Record<string, any>;

/** A positive amount, or null when nothing usable was entered. */
export const readAmount = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
};

/** "FRACTIONAL_EQUITY_UNITS" becomes "Fractional equity units"; ordinary text stays as it is. */
export const plainCode = (value: string): string =>
  /^[A-Z0-9]+(_[A-Z0-9]+)+$/.test(value) ? value[0] + value.slice(1).replace(/_/g, ' ').toLowerCase() : value;

const hasText = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && String(value).trim() !== '';

export const isAnswered = (answers: Answers, key: string): boolean =>
  key === 'ticket_range'
    ? readAmount(answers.ticket_min) !== null || readAmount(answers.ticket_max) !== null
    : hasText(answers[key]);

/** The problem with the two amounts, or null. Leaving both empty is fine. */
export function checkAmounts(answers: Answers): string | null {
  const entered = [answers.ticket_min, answers.ticket_max].filter((v) => v !== undefined && v !== null && v !== '');
  if (entered.some((v) => readAmount(v) === null)) return 'Please enter an amount above zero, or leave it empty.';
  const min = readAmount(answers.ticket_min);
  const max = readAmount(answers.ticket_max);
  if (min !== null && max !== null && min > max) return 'The smallest amount cannot be more than the largest amount.';
  return null;
}

/** What the investor answered, in the words of the form. Null when the question was skipped. */
export function describeAnswer(
  answers: Answers,
  key: string,
  options: Array<OnboardingOption | string> = []
): string | null {
  if (!isAnswered(answers, key)) return null;
  if (key === 'ticket_range') {
    const min = readAmount(answers.ticket_min);
    const max = readAmount(answers.ticket_max);
    if (min !== null && max !== null) return `${formatINR(min)} to ${formatINR(max)}`;
    return min !== null ? `From ${formatINR(min)}` : `Up to ${formatINR(max as number)}`;
  }
  const own = String(answers[`${key}_other`] ?? '').trim();
  const label = (value: string): string => {
    if (value === 'Other' && own) return own;
    const match = options.find((o) => (typeof o === 'string' ? o : o.value) === value);
    return match ? (typeof match === 'string' ? match : match.label) : plainCode(value);
  };
  const value = answers[key];
  return (Array.isArray(value) ? value : [value]).map((v) => label(String(v))).join(', ');
}

const NOT_SPECIFIED = 'NOT_SPECIFIED';
const LISTS = ['target_sectors', 'target_stages', 'accepted_arrangements', 'locations'] as const;
const CHOICES = ['time_horizon', 'desired_involvement'] as const;

/** Saved preferences as answers for this form. What was never stated is left out. */
export function answersFromMandate(mandate: InvestorMandate): Answers {
  const saved = mandate as unknown as Answers;
  const answers: Answers = {
    mandatory_sectors: saved.mandatory_sectors ?? [],
    mandatory_arrangements: saved.mandatory_arrangements ?? [],
    ticket_min: readAmount(saved.ticket_min),
    ticket_max: readAmount(saved.ticket_max),
  };
  for (const key of LISTS) answers[key] = saved[key] ?? [];
  for (const key of CHOICES) answers[key] = saved[key] === NOT_SPECIFIED ? '' : (saved[key] ?? '');
  return answers;
}

/** Answers the investor removed, so that saving removes them too. Questions never touched are left out. */
export function clearedAnswers(answers: Answers): Answers {
  const cleared: Answers = {};
  for (const key of LISTS) if (Array.isArray(answers[key]) && answers[key].length === 0) cleared[key] = [];
  for (const key of CHOICES) if (answers[key] === '') cleared[key] = NOT_SPECIFIED;
  if (answers.desired_involvement === '') cleared.willing_to_follow_up = NOT_SPECIFIED;
  if (answers.ticket_min === null) cleared.ticket_min = null;
  if (answers.ticket_max === null) cleared.ticket_max = null;
  return cleared;
}

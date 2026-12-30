/** Words an investor from another field may not know, each in one plain sentence. */
const WORDS: Array<[string, string]> = [
  ['mezzanine debt', 'A loan that is repaid after bank loans, so it usually pays more interest and carries more risk.'],
  ['mezzanine', 'Money that sits between a bank loan and ownership. It is repaid after bank loans.'],
  ['escrow', 'An account held by a third party. Money leaves it only when the agreed conditions are met.'],
  ['valuation cap', 'The highest company value used to work out how many shares your money buys.'],
  ['post-money', 'The value of the company after the new money has gone in.'],
  ['pre-money', 'The value of the company before the new money goes in.'],
  ['right of first refusal', 'You are offered new shares first, before anyone else can buy them.'],
  ['IRR', 'Yearly return, taking into account when the money comes back. Here it is a target, not a promise.'],
  ['recoupment', 'Getting back the money that was put in.'],
  ['P&A', 'Prints and advertising: what it costs to bring a film to cinemas and tell people about it.'],
  ['OTT', 'Streaming services that show films over the internet.'],
  ['DOP', 'Director of photography: the person in charge of the camera work.'],
  ['VFX', 'Visual effects made on a computer.'],
  ['completion bond', 'Insurance that the film will be finished, on time and within budget.'],
  ['RERA', 'The state authority that registers property projects to protect buyers.'],
  ['DTCP', 'The state town planning office that approves plot layouts.'],
  ['STP', 'Sewage treatment plant.'],
  ['NOC', 'No-objection certificate: written permission from an authority or an association.'],
  ['first charge', 'If the loan is not repaid, you are first in line when the property is sold.'],
  ['mortgage', 'The property can be sold to repay you if the loan is not repaid.'],
  ['bullet repayment', 'The full loan amount is paid back in one go at the end.'],
  ['personal guarantee', 'The founder promises to repay from their own pocket if the business cannot.'],
  ['PSU', 'A company owned by the government.'],
  ['HAL', 'Hindustan Aeronautics Limited, the government aircraft maker.'],
  ['CNC', 'Machines controlled by a computer that cut metal very precisely.'],
  ['OEM', 'Making products that other brands sell under their own name.'],
  ['D2C', 'Selling straight to customers, without shops in between.'],
  ['coupon', 'The interest a loan pays.'],
  ['revenue kicker', 'A small extra share of sales, paid on top of the interest.'],
  ['CAC', 'What it costs in advertising to win one new customer.'],
  ['dilution', 'Your share of the company gets smaller when new shares are issued.'],
  ['unit economics', 'What is earned and spent on one single order.'],
  ['dark store', 'A small storeroom for deliveries only. Customers do not walk in.'],
  ['DWACRA', "A government programme that supports women's savings groups in villages and small towns."],
  ['MIS', 'A regular report with the main business numbers.'],
  ['inventory float', 'Money tied up in stock, ready to be sold.'],
  ['Series A', 'A later, usually larger, round of raising money.'],
  ['Cath Lab', 'A room where doctors look at and open blocked heart arteries.'],
  ['NABH', 'The national body that checks hospital quality.'],
  ['secondary', 'Buying shares from someone who already owns them. This money goes to the seller, not to the business.'],
  ['dividend', 'A share of the profit paid out to owners.'],
  ['indemnity', 'Insurance that pays if someone makes a claim.'],
  ['revenue-linked', 'Repayments go up and down with sales.'],
  ['FSSAI', 'The food safety licence every restaurant needs.'],
  ['GST', 'Tax on sales. The returns show how much a business really sells.'],
  ['equity', 'Part ownership of the company.'],
];

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Short names must match exactly; ordinary words match in any case and with a plural ending
const pattern = new RegExp(`(?<![\\w-])(?<!brand )(${[...WORDS].sort((a, b) => b[0].length - a[0].length).map(([w]) => `${escape(w)}s?`).join('|')})(?![\\w])`, 'gi');

const lookUp = (found: string): [string, string] | undefined =>
  WORDS.find(([word]) => {
    const isName = word === word.toUpperCase();
    const same = (a: string) => (isName ? a === word : a.toLowerCase() === word.toLowerCase());
    return same(found) || same(found.replace(/s$/, ''));
  });

export interface TextPart {
  text: string;
  meaning?: string;
}

/** Splits a sentence so that the first use of each hard word can be explained. */
export function explainWords(text: string): TextPart[] {
  const parts: TextPart[] = [];
  const seen = new Set<string>();
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const entry = lookUp(match[0]);
    if (!entry || seen.has(entry[0])) continue;
    seen.add(entry[0]);
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: match[0], meaning: entry[1] });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

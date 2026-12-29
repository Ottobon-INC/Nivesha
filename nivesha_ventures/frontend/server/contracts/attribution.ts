// Attribution of a figure to the venture. First-person wording alone is not enough: a founder's own sentence may
// report a client's, competitor's, subsidiary's or partner's figures ("our client's revenue", "unlike our competitor",
// "our subsidiary earned"). Any such relationship in the figure's clause, any other named organisation, or a
// third-person possessive makes the attribution uncertain, so it goes to Admin review / founder clarification.

const RELATION = /\b(client|clients|customer|customers|competitor|competitors|rival|rivals|subsidiary|subsidiaries|parent (company|entity|group)|holding company|group company|sister concern|associate company|joint venture partner|partner|partners|supplier|suppliers|vendor|vendors|distributor|distributors|licensee|franchisee|investee|portfolio company|peer|peers|industry|market leader|market size|sector)\b/i;
const ORGANISATION = /\b[A-Z][A-Za-z0-9&]*(?:\s+[A-Z][A-Za-z0-9&]*){0,4}\s+(?:Pvt\.?\s+Ltd\.?|Private Limited|Ltd\.?|Limited|LLP|Inc\.?|Corp\.?|Corporation|plc|GmbH|Group)\b/;
const THIRD_POSSESSIVE = /\b(their|its|his|her)\s+(revenue|turnover|profit|ebitda|sales|valuation|funding|capacity|users|customers|order book)\b/i;
const FIRST_PERSON = /\b(we|our|us|i|my|the company|our company|the business)\b/i;
/** Capitalised words that look like a proper name used as the subject (e.g. "Acme earned ₹5 crore"). */
const PROPER_SUBJECT = /(?:^|[.;:]\s+)(?!We\b|Our\b|The\b|In\b|For\b|By\b|At\b|This\b|Revenue\b|Net\b|Total\b)([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3})\s+(reported|earned|posted|recorded|raised|generated|has|had|was|is)\b/;

/** A named party mid-sentence whose own figure is reported ("we supply Orbis, which posted ₹70 crore"). */
const NAMED_RELATIVE = /\b([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+){0,3}),?\s+(?:which|who|whose)\s+(?:posted|reported|earned|recorded|generated|raised|has|had|is|was)\b/;

export interface AttributionResult {
  outcome: 'venture' | 'uncertain' | 'third_party';
  reason: string | null;
}

/** Whether the figure's clause attributes it to the venture itself (not merely whether a company name is absent). */
export function attributeToVenture(clause: string, ventureNames: string[] = []): AttributionResult {
  const text = clause.replace(/\s+/g, ' ').trim();
  const own = (s: string) => ventureNames.some((n) => n && s.toLowerCase().includes(n.toLowerCase()));
  const org = text.match(ORGANISATION)?.[0];
  if (org && !own(org)) return { outcome: 'third_party', reason: `the clause names another organisation ("${org}"); the figure may belong to it` };
  const rel = text.match(RELATION)?.[0];
  if (rel) return { outcome: 'uncertain', reason: `the clause refers to a ${rel.toLowerCase()}; whose figure this is must be confirmed` };
  const poss = text.match(THIRD_POSSESSIVE)?.[0];
  if (poss) return { outcome: 'uncertain', reason: `third-person possessive ("${poss}"); the figure may belong to another party` };
  const named = text.match(NAMED_RELATIVE)?.[1];
  if (named && !own(named)) return { outcome: 'uncertain', reason: `the figure is reported for "${named}"; attribution to the venture must be confirmed` };
  const proper = text.match(PROPER_SUBJECT)?.[1];
  if (proper && !own(proper)) return { outcome: 'uncertain', reason: `"${proper}" appears to be the subject of the figure; attribution to the venture must be confirmed` };
  if (FIRST_PERSON.test(text) || ventureNames.some((n) => own(text) && n)) return { outcome: 'venture', reason: null };
  return { outcome: 'uncertain', reason: 'the clause does not identify whose figure this is' };
}

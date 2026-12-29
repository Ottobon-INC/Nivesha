// Language readiness for the deterministic validator.
//
// The validator's financial rules (labels, negation, conditions, periods, scale words) are written for English and
// Indian-English business wording. Text in other scripts, and romanised Hindi or Telugu, is never interpreted: it is
// identified so the fact is routed to Admin review with the original-language evidence preserved, instead of being
// accepted automatically or silently rejected because English cue words are absent. Multilingual extraction accuracy
// is not claimed; it has to be measured on reviewed benchmark cases.

export const SUPPORTED_VALIDATION_LANGUAGES = ['en'] as const;

const SCRIPTS: Array<{ name: string; from: number; to: number }> = [
  { name: 'Devanagari (Hindi)', from: 0x0900, to: 0x097f },
  { name: 'Bengali', from: 0x0980, to: 0x09ff },
  { name: 'Gurmukhi', from: 0x0a00, to: 0x0a7f },
  { name: 'Gujarati', from: 0x0a80, to: 0x0aff },
  { name: 'Odia', from: 0x0b00, to: 0x0b7f },
  { name: 'Tamil', from: 0x0b80, to: 0x0bff },
  { name: 'Telugu', from: 0x0c00, to: 0x0c7f },
  { name: 'Kannada', from: 0x0c80, to: 0x0cff },
  { name: 'Malayalam', from: 0x0d00, to: 0x0d7f },
  { name: 'Arabic', from: 0x0600, to: 0x06ff },
  { name: 'Chinese/Japanese/Korean', from: 0x3040, to: 0x9fff },
];

/** Distinctive romanised Hindi and Telugu words (two different ones are required, to avoid English false positives). */
const ROMANISED = /\b(hai|hain|tha|thi|nahi|nahin|hamara|hamari|hamare|humne|hamne|mein|lekin|karod|karode|rupaye|ledu|kaadu|kadu|undi|unnadi|unnayi|vachindi|chesamu|kotlu|kotla|lakshalu|maaku)\b/g;

/** Names of the scripts (and romanised languages) in the text that the deterministic validator does not interpret. */
export function unsupportedLanguages(text: string): string[] {
  const found = new Set<string>();
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x0600) continue;
    const s = SCRIPTS.find((x) => cp >= x.from && cp <= x.to);
    if (s) found.add(s.name);
  }
  const romanised = new Set((text.toLowerCase().match(ROMANISED) ?? []));
  if (romanised.size >= 2) found.add('romanised Hindi/Telugu');
  return [...found];
}

/** Indic digits (०-९, ౦-౯ and the other Indic blocks) as ASCII digits, so a stated numeral can still be located. */
export function asciiDigits(text: string): string {
  return text.replace(/[\u0966-\u096f\u09e6-\u09ef\u0a66-\u0a6f\u0ae6-\u0aef\u0b66-\u0b6f\u0be6-\u0bef\u0c66-\u0c6f\u0ce6-\u0cef\u0d66-\u0d6f]/g, (d) => String((d.codePointAt(0)! & 0x7f) - 0x66));
}

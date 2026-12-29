import type { LlmAttachment } from '../providers/types.ts';
import type { OcrResult } from './ocr.ts';

export type IngestFormat = 'pdf' | 'pptx' | 'transcript' | 'image';

/** One addressable unit (PDF page, slide, or a whole image/transcript). */
export interface IngestUnit {
  label: 'page' | 'slide';
  n: number;
  textChars: number;
  /** Pictures, charts or other non-text elements present on the unit. */
  visualElements: number;
  /** Text alone cannot represent this unit; a visual analysis (and Admin manual check) is required. */
  needsVisualReview: boolean;
  /** No usable content could be read locally. A relevant unreadable unit prevents a complete run. */
  unreadable: boolean;
  reason: string | null;
  /** Explicit processing status; every page/slide carries one. */
  status: UnitStatus;
  /** A visual copy of this unit (rendered page, slide image or whole file) was made available for visual analysis. */
  visualAvailable: boolean;
  /** Detected visual structures (image, table_rules, bar_chart, ...). */
  visualKinds?: string[];
  /** Rendering details when a page image was produced. */
  render?: { width: number; height: number; quality: number; detailed: boolean; minTextPx: number | null };
  /** Explicit Admin manual-review flags (reduced resolution, small text). */
  flags?: string[];
  /** Unverified local OCR transcription of image text on this unit (kept apart from the text layer). */
  ocr?: OcrResult;
  /** Text-layer glyphs that may not represent what is printed (e.g. symbol-font letters before figures). */
  glyphWarnings?: string[];
}

/**
 * text_extracted: local text layer read, no visual content.
 * text_and_visual: text read locally; images/charts also present (visual content is never independently verified).
 * visual_only: no usable text layer; only a visual copy is available (unverified).
 * unreadable: neither text nor a visual copy is available; Admin manual check required.
 * not_selected: excluded from this run by explicit page selection.
 */
export type UnitStatus = 'text_extracted' | 'text_and_visual' | 'visual_only' | 'unreadable' | 'not_selected';

export interface IngestedDocument {
  format: IngestFormat;
  /** Text with `--- Page N ---` / `--- Slide N ---` markers so resolveLocation can address it. */
  text: string;
  units: IngestUnit[];
  /** Binary evidence for visual analysis by the model (never treated as independently verified). */
  attachments: LlmAttachment[];
  warnings: string[];
  /** SHA-256 of the original uploaded bytes (exact-duplicate detection). */
  sha256?: string;
}

export class IngestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Text shorter than this on a page/slide is treated as "no usable text layer". */
export const MIN_TEXT_CHARS = 20;

/** Combined base64 characters of visual attachments one model request may carry (provider inline-data limit). */
export const MAX_ATTACHMENT_B64_CHARS = 16_000_000;
/** Base64 length of n raw bytes. */
export const base64Len = (n: number) => Math.ceil(n / 3) * 4;
/** Actual combined base64 size of a set of attachments. */
export const attachmentB64Chars = (atts: ReadonlyArray<{ dataBase64: string }>) => atts.reduce((s, a) => s + a.dataBase64.length, 0);

/** Builds a unit with a consistent status, flags and reason. */
export function makeUnit(label: 'page' | 'slide', n: number, textChars: number, visualElements: number, visualAvailable: boolean, unreadableReason?: string): IngestUnit {
  const hasText = textChars >= MIN_TEXT_CHARS;
  const status: UnitStatus = !hasText ? (visualAvailable ? 'visual_only' : 'unreadable') : visualElements > 0 ? 'text_and_visual' : 'text_extracted';
  const reason =
    status === 'text_extracted'
      ? null
      : status === 'text_and_visual'
        ? visualAvailable
          ? 'contains images or charts; visual copy sent for analysis (unverified)'
          : 'contains images or charts with no visual copy available; Admin manual check of visual content required'
        : status === 'visual_only'
          ? 'little or no text layer; visual analysis only (unverified)'
          : (unreadableReason ?? 'no text layer and no visual copy available; Admin manual check required');
  return { label, n, textChars, visualElements, needsVisualReview: status !== 'text_extracted', unreadable: status === 'unreadable', reason, status, visualAvailable };
}

// PDF extraction with pdfjs-dist (local text layer, per page). Pass 1 reads text, positions, images and vector
// geometry for every page; pass 2 renders only pages whose content text alone cannot represent (images, charts,
// tables, diagrams, scanned pages), one page at a time, at an adaptive resolution within fixed budgets.
// Every page gets an explicit status; nothing is silently dropped. Visual-only evidence is never independently verified.
import { createHash } from 'node:crypto';
import type { LlmAttachment } from '../providers/types.ts';
import { analyseLayout, collectShapes, hasDetailedImage } from './pdfLayout.ts';
import type { ImagePlacement, PageSignals, Shape, TextBox } from './pdfLayout.ts';
import type { IngestedDocument, IngestUnit } from './types.ts';
import type { OcrEngine, OcrResult } from './ocr.ts';
import { toOcrResult } from './ocr.ts';
import { attachmentB64Chars, base64Len, IngestError, makeUnit, MAX_ATTACHMENT_B64_CHARS, MIN_TEXT_CHARS } from './types.ts';

export interface PdfLimits {
  /** Documents with more pages are refused (413) rather than partially processed. */
  maxPages: number;
  /** At most this many visual-review pages are rendered per document. */
  maxRenderPages: number;
  /** Total bytes of rendered page images per document. */
  maxRenderTotalBytes: number;
  /** One rendered page image may not exceed this. */
  maxImageBytes: number;
  /** Longest rendered edge for ordinary visual pages (pictures). */
  renderMaxDim: number;
  /** Longest rendered edge for detailed pages (charts, tables, diagrams, small text, scans). */
  renderDetailMaxDim: number;
  /** Whole-PDF attachment is used only when page rendering is unavailable and the file is at most this size. */
  maxWholePdfAttachBytes: number;
}

export const PDF_LIMITS: PdfLimits = {
  maxPages: 500,
  maxRenderPages: 40,
  maxRenderTotalBytes: 11 * 1024 * 1024,
  maxImageBytes: 1536 * 1024,
  renderMaxDim: 1600,
  renderDetailMaxDim: 2400,
  maxWholePdfAttachBytes: 11 * 1024 * 1024,
};
// Both visual budgets must fit the model's combined base64 limit once encoded.
if (base64Len(PDF_LIMITS.maxWholePdfAttachBytes) > MAX_ATTACHMENT_B64_CHARS || base64Len(PDF_LIMITS.maxRenderTotalBytes) > MAX_ATTACHMENT_B64_CHARS) {
  throw new Error('PDF visual limits exceed the model attachment limit');
}
/** Shapes/text boxes kept per page for layout analysis (memory bound); counts beyond this are still "dense". */
const MAX_GEOMETRY_PER_PAGE = 5000;
/** Rendered text smaller than this many pixels is flagged as possibly illegible. */
const MIN_LEGIBLE_TEXT_PX = 9;
/** A rendered page with pictures and less text layer than this is image-dominant (OCR candidate). */
const IMAGE_DOMINANT_TEXT_CHARS = 400;

interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
  fontName?: string;
  transform?: number[];
  width?: number;
  height?: number;
}
interface CanvasAndContext {
  canvas: { toBuffer(mime: 'image/jpeg' | 'image/png', quality?: number): Buffer };
  context: unknown;
}
interface PdfPageLike {
  getTextContent(): Promise<{ items: PdfTextItem[] }>;
  getOperatorList(): Promise<{ fnArray: number[]; argsArray?: unknown[] }>;
  commonObjs?: { get(id: string): unknown };
  getViewport?(opts: { scale: number }): { width: number; height: number };
  render?(opts: { canvasContext: unknown; canvas: unknown; viewport: unknown }): { promise: Promise<void> };
  cleanup?(): unknown;
}
interface PdfDocLike {
  numPages: number;
  getPage(n: number): Promise<PdfPageLike>;
  canvasFactory?: { create(w: number, h: number): CanvasAndContext; destroy(c: CanvasAndContext): void };
}
interface PdfJsLike {
  getDocument(opts: Record<string, unknown>): { promise: Promise<PdfDocLike>; destroy?(): Promise<void> };
  OPS?: Record<string, number>;
}

export type PdfJsLoader = () => Promise<PdfJsLike | null>;

/** Loads pdfjs-dist. The specifier is a variable so a missing install degrades to visual-review mode. */
export const loadPdfJs: PdfJsLoader = async () => {
  const spec = 'pdfjs-dist/legacy/build/pdf.mjs';
  try {
    return (await import(spec)) as PdfJsLike;
  } catch {
    return null;
  }
};

/** Rough page count from the raw PDF object table (used only when no parser is available). */
export function estimatePageCount(buf: Buffer): number {
  return (buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
}

/** Encryption dictionaries are referenced from the trailer (end, or start for linearized files); scanning only those regions bounds memory. */
function looksEncrypted(buf: Buffer): boolean {
  const W = 64 * 1024;
  const head = buf.subarray(0, W).toString('latin1');
  const tail = buf.length > W ? buf.subarray(Math.max(W, buf.length - W)).toString('latin1') : '';
  return /\/Encrypt\b/.test(head) || /\/Encrypt\b/.test(tail);
}

function wholePdf(buf: Buffer): LlmAttachment {
  return { label: 'pdf', mimeType: 'application/pdf', dataBase64: buf.toString('base64') };
}

interface Rendered {
  jpg: Buffer;
  width: number;
  height: number;
  scale: number;
  quality: number;
}

/**
 * Renders one page to JPEG, aspect ratio preserved, trying the requested resolution first and degrading only as
 * needed to fit the per-image limit. Returns null when the page cannot fit, or rendering is unavailable.
 */
async function renderPage(doc: PdfDocLike, page: PdfPageLike, limits: PdfLimits, maxDim: number): Promise<Rendered | null> {
  if (!doc.canvasFactory || !page.getViewport || !page.render) return null;
  const base = page.getViewport({ scale: 1 });
  const longest = Math.max(base.width, base.height, 1);
  const ladder = [
    { dim: maxDim, q: 85 },
    { dim: maxDim, q: 72 },
    { dim: Math.min(maxDim, limits.renderMaxDim), q: 72 },
    { dim: Math.min(maxDim, 1100), q: 65 },
  ];
  for (const step of ladder) {
    const scale = Math.min(4, step.dim / longest);
    const viewport = page.getViewport({ scale });
    const w = Math.ceil(viewport.width);
    const h = Math.ceil(viewport.height);
    const cc = doc.canvasFactory.create(w, h);
    try {
      await page.render({ canvasContext: cc.context, canvas: cc.canvas, viewport }).promise;
      const jpg = cc.canvas.toBuffer('image/jpeg', step.q);
      if (jpg.length <= limits.maxImageBytes) return { jpg, width: w, height: h, scale, quality: step.q };
    } finally {
      doc.canvasFactory.destroy(cc);
    }
  }
  return null;
}

/**
 * Lossless render for local OCR only (never attached to a model request). JPEG artefacts measurably drop OCR lines
 * (a figure line on an image-only benchmark page was lost at JPEG quality 85 and read from PNG at the same size).
 * Returns null when PNG output is unavailable; the caller then OCRs the JPEG.
 */
async function renderOcrPng(doc: PdfDocLike, page: PdfPageLike, scale: number): Promise<Buffer | null> {
  if (!doc.canvasFactory || !page.getViewport || !page.render) return null;
  const viewport = page.getViewport({ scale });
  const cc = doc.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
  try {
    await page.render({ canvasContext: cc.context, canvas: cc.canvas, viewport }).promise;
    const png = cc.canvas.toBuffer('image/png');
    return png.length > 8 && png[0] === 0x89 && png[1] === 0x50 ? png : null;
  } catch {
    return null;
  } finally {
    doc.canvasFactory.destroy(cc);
  }
}

interface PageScan {
  n: number;
  textChars: number;
  images: number;
  w: number;
  h: number;
  shapes: Shape[];
  texts: TextBox[];
  placed: ImagePlacement[];
  failed: boolean;
  /** Single-letter glyphs from a symbol font (or a font used only for such glyphs) placed before a figure. */
  glyphs?: { chars: string[]; count: number; font: string | null };
}

/**
 * Glyphs that a text layer reports as ordinary letters but that come from a symbol font (e.g. a Wingdings "n"
 * standing where a currency sign was intended) and sit directly before a figure. They are reported, never replaced.
 */
export function symbolGlyphs(items: PdfTextItem[], page: PdfPageLike): PageScan['glyphs'] {
  const fontLabel = (id: string): string | null => {
    try {
      const f = page.commonObjs?.get(id) as { name?: string; loadedName?: string; fallbackName?: string } | undefined;
      return [f?.name, f?.loadedName].find((x) => typeof x === 'string' && x) ?? null;
    } catch {
      return null;
    }
  };
  const byFont = new Map<string, PdfTextItem[]>();
  for (const it of items) if (it.fontName) byFont.set(it.fontName, [...(byFont.get(it.fontName) ?? []), it]);
  const chars = new Set<string>();
  let count = 0;
  let font: string | null = null;
  items.forEach((it, i) => {
    const ch = (it.str ?? '').trim();
    if (!/^[A-Za-z]$/.test(ch) || !it.fontName) return;
    const next = items.slice(i + 1).find((x) => (x.str ?? '').trim());
    if (!next || !/^\s*\d/.test(next.str ?? '') || next.fontName === it.fontName) return;
    const label = fontLabel(it.fontName);
    const symbolFont = !!label && /dingbat|symbol|wingding|webding/i.test(label);
    const glyphOnlyFont = (byFont.get(it.fontName) ?? []).every((x) => (x.str ?? '').trim().length <= 1);
    if (!symbolFont && !glyphOnlyFont) return;
    chars.add(ch);
    count += 1;
    font = font ?? label;
  });
  return count ? { chars: [...chars], count, font } : undefined;
}

export interface PdfExtractOptions {
  /** Local OCR for image-dominant rendered pages (opt-in). The result is stored as an unverified transcription. */
  ocr?: OcrEngine | null;
}

export async function extractPdf(buf: Buffer, loader: PdfJsLoader = loadPdfJs, limits: PdfLimits = PDF_LIMITS, options: PdfExtractOptions = {}): Promise<IngestedDocument> {
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new IngestError(415, 'not a PDF document');
  if (looksEncrypted(buf)) throw new IngestError(422, 'encrypted PDF; provide an unprotected copy');
  const sha256 = createHash('sha256').update(buf).digest('hex');
  const warnings: string[] = [];
  const pdfjs = await loader();

  if (!pdfjs) {
    const pages = estimatePageCount(buf);
    if (pages < 1) throw new IngestError(422, 'PDF page structure could not be read');
    if (pages > limits.maxPages) throw new IngestError(413, `PDF exceeds ${limits.maxPages} pages`);
    const attachable = buf.length <= limits.maxWholePdfAttachBytes && base64Len(buf.length) <= MAX_ATTACHMENT_B64_CHARS;
    warnings.push('local PDF text extraction unavailable (pdfjs-dist not installed); all pages flagged for visual review');
    if (!attachable) warnings.push('PDF too large for visual analysis attachment; every page requires an Admin manual check');
    const units = Array.from({ length: pages }, (_, i) => makeUnit('page', i + 1, 0, 0, attachable, 'no local text layer and PDF too large to attach'));
    return { format: 'pdf', text: units.map((u) => `--- Page ${u.n} ---`).join('\n'), units, attachments: attachable ? [wholePdf(buf)] : [], warnings, sha256 };
  }

  const task = pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  let doc: PdfDocLike;
  try {
    doc = await task.promise;
  } catch (e) {
    if (e instanceof Error && e.name === 'PasswordException') throw new IngestError(422, 'encrypted PDF; provide an unprotected copy');
    throw new IngestError(422, 'PDF could not be parsed');
  }
  try {
    if (doc.numPages < 1) throw new IngestError(422, 'PDF contains no pages');
    if (doc.numPages > limits.maxPages) throw new IngestError(413, `PDF exceeds ${limits.maxPages} pages; split the document`);
    const OPS = pdfjs.OPS ?? {};
    const imageOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject].filter((v): v is number => v !== undefined));
    const lines: string[] = [];

    // ----- pass 1: text, positions, images and vector geometry for every page -----
    const scans: PageScan[] = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      lines.push(`--- Page ${n} ---`);
      try {
        const page = await doc.getPage(n);
        const vp = page.getViewport?.({ scale: 1 }) ?? { width: 612, height: 792 };
        const content = await page.getTextContent();
        const pageText = content.items.map((it) => (it.str ?? '') + (it.hasEOL ? '\n' : ' ')).join('');
        const pageLines = pageText.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
        lines.push(...pageLines);
        const texts: TextBox[] = content.items
          .filter((it) => it.str && it.transform)
          .slice(0, MAX_GEOMETRY_PER_PAGE)
          .map((it) => ({ x: it.transform![4], y: it.transform![5], w: it.width ?? 0, h: it.height || Math.abs(it.transform![3]), s: it.str! }));
        const ol = await page.getOperatorList();
        const glyphs = symbolGlyphs(content.items, page);
        const images = ol.fnArray.filter((op) => imageOps.has(op)).length;
        const geo = ol.argsArray && OPS.constructPath !== undefined ? collectShapes(ol.fnArray, ol.argsArray, OPS) : { shapes: [], images: [] };
        const shapes = geo.shapes.slice(0, MAX_GEOMETRY_PER_PAGE);
        scans.push({ n, textChars: pageLines.join(' ').length, images, w: vp.width, h: vp.height, shapes, texts, placed: geo.images.slice(0, MAX_GEOMETRY_PER_PAGE), failed: false, ...(glyphs ? { glyphs } : {}) });
        page.cleanup?.();
      } catch {
        warnings.push(`page ${n}: content could not be parsed; Admin manual check required`);
        scans.push({ n, textChars: 0, images: 0, w: 612, h: 792, shapes: [], texts: [], placed: [], failed: true });
      }
    }

    // ----- layout classification relative to this document -----
    const counts = scans.map((s) => s.shapes.filter((x) => (x.x1 - x.x0) * (x.y1 - x.y0) < 0.6 * s.w * s.h).length).sort((a, b) => a - b);
    const median = counts.length ? counts[Math.floor(counts.length / 2)] : 0;
    const signals = new Map<number, PageSignals>();
    const detailedImage = new Set<number>();
    for (const s of scans) {
      signals.set(s.n, analyseLayout(s.shapes, s.texts, s.w, s.h, median));
      if (hasDetailedImage(s.placed, s.w, s.h, limits.renderMaxDim)) detailedImage.add(s.n);
      s.shapes = [];
      s.texts = [];
      s.placed = [];
    }

    // ----- pass 2: render visual pages one at a time within budgets -----
    const attachments: LlmAttachment[] = [];
    const visualAvailable = new Set<number>();
    const renderInfo = new Map<number, { width: number; height: number; quality: number; detailed: boolean; minTextPx: number | null }>();
    const ocrResults = new Map<number, OcrResult>();
    const flags = new Map<number, string[]>();
    const flag = (n: number, f: string) => flags.set(n, [...(flags.get(n) ?? []), f]);
    let renderBytes = 0;
    let renderUnavailable = false;
    const skippedRender: number[] = [];
    const needsVisual = (s: PageScan) => !s.failed && (s.images > 0 || signals.get(s.n)!.kinds.length > 0 || s.textChars < MIN_TEXT_CHARS);

    for (const s of scans) {
      if (!needsVisual(s) || renderUnavailable) continue;
      if (visualAvailable.size >= limits.maxRenderPages || renderBytes >= limits.maxRenderTotalBytes) {
        skippedRender.push(s.n);
        continue;
      }
      const sig = signals.get(s.n)!;
      const smallText = sig.minTextPt !== null && sig.minTextPt * (limits.renderMaxDim / Math.max(s.w, s.h)) < MIN_LEGIBLE_TEXT_PX;
      const detailed = sig.kinds.length > 0 || s.textChars < MIN_TEXT_CHARS || smallText || detailedImage.has(s.n);
      const target = detailed ? limits.renderDetailMaxDim : limits.renderMaxDim;
      try {
        const page = await doc.getPage(s.n);
        const r = await renderPage(doc, page, limits, target);
        const ocrPng = r && options.ocr && s.images > 0 && s.textChars < IMAGE_DOMINANT_TEXT_CHARS ? await renderOcrPng(doc, page, r.scale) : null;
        page.cleanup?.();
        if (r === null && !doc.canvasFactory) {
          renderUnavailable = true;
          continue;
        }
        if (r === null || renderBytes + r.jpg.length > limits.maxRenderTotalBytes) {
          skippedRender.push(s.n);
          continue;
        }
        renderBytes += r.jpg.length;
        visualAvailable.add(s.n);
        attachments.push({ label: `page ${s.n} image`, mimeType: 'image/jpeg', dataBase64: r.jpg.toString('base64') });
        const minTextPx = sig.minTextPt === null ? null : Number((sig.minTextPt * r.scale).toFixed(1));
        renderInfo.set(s.n, { width: r.width, height: r.height, quality: r.quality, detailed, minTextPx });
        if (Math.max(r.width, r.height) < target - 1) flag(s.n, `rendered at reduced resolution (${Math.max(r.width, r.height)}px of ${target}px) to fit the image limit; Admin manual review`);
        if (minTextPx !== null && minTextPx < MIN_LEGIBLE_TEXT_PX) flag(s.n, `smallest text renders at ${minTextPx}px and may be illegible; Admin manual review`);
        // Image-dominant page (pictures with little text layer): local OCR, kept apart from the text layer.
        if (options.ocr && s.images > 0 && s.textChars < IMAGE_DOMINANT_TEXT_CHARS) {
          const lines = ocrPng ? await options.ocr.recognize(ocrPng, 'png') : await options.ocr.recognize(r.jpg, 'jpg');
          if (lines === null) warnings.push(`page ${s.n}: local OCR (${options.ocr.name}) unavailable; image text requires an Admin manual check`);
          else {
            const res = toOcrResult(options.ocr.name, lines, r.width, r.height);
            ocrResults.set(s.n, res);
            flag(s.n, `image text transcribed by local OCR (${res.lines.length} lines${res.lines.some((l) => l.uncertain) ? ', some uncertain' : ''}); unverified, Admin visual verification required`);
          }
        }
      } catch {
        // A failure before any page renders means rendering is unavailable here (fall back below).
        if (visualAvailable.size === 0) renderUnavailable = true;
        else {
          warnings.push(`page ${s.n}: could not be rendered for visual analysis`);
          skippedRender.push(s.n);
        }
      }
    }

    const visualPages = scans.filter(needsVisual).map((s) => s.n);
    if (renderUnavailable && visualPages.length) {
      attachments.splice(0, attachments.length);
      renderInfo.clear();
      if (buf.length <= limits.maxWholePdfAttachBytes && base64Len(buf.length) <= MAX_ATTACHMENT_B64_CHARS) {
        attachments.push(wholePdf(buf));
        for (const n of visualPages) visualAvailable.add(n);
        warnings.push('page rendering unavailable; whole PDF attached for visual analysis');
      } else {
        visualAvailable.clear();
        warnings.push('page rendering unavailable and PDF too large to attach; visual pages require an Admin manual check');
      }
    }
    if (attachmentB64Chars(attachments) > MAX_ATTACHMENT_B64_CHARS) warnings.push('visual attachments exceed the model attachment limit; select pages for each run');
    if (skippedRender.length) warnings.push(`pages not rendered (render limits): ${skippedRender.join(', ')}; Admin manual check of their visual content required`);

    const units: IngestUnit[] = scans.map((s) => {
      const sig = signals.get(s.n)!;
      const vectorKinds = sig.kinds;
      const u = makeUnit('page', s.n, s.textChars, s.images + vectorKinds.length, visualAvailable.has(s.n));
      const info = renderInfo.get(s.n);
      return {
        ...u,
        visualKinds: [...(s.images ? (['image'] as const) : []), ...vectorKinds],
        ...(info ? { render: info } : {}),
        ...(flags.get(s.n) ? { flags: flags.get(s.n) } : {}),
        ...(ocrResults.get(s.n) ? { ocr: ocrResults.get(s.n) } : {}),
        ...(s.glyphs ? { glyphWarnings: [`${s.glyphs.count} single-letter glyph(s) "${s.glyphs.chars.join('", "')}" from ${s.glyphs.font ? `symbol font ${s.glyphs.font}` : 'a glyph-only font'} precede figures; a currency or symbol sign may be unmapped in the text layer. Never substituted: confirm visually`] } : {}),
      };
    });
    const unreadable = units.filter((u) => u.unreadable).map((u) => u.n);
    if (unreadable.length) warnings.push(`unreadable pages (no text, no visual copy): ${unreadable.join(', ')}`);
    const glyphPages = units.filter((u) => u.glyphWarnings?.length).map((u) => u.n);
    if (glyphPages.length) warnings.push(`symbol-font glyphs extracted as letters before figures on pages ${glyphPages.join(', ')}; currency signs are not identified from these glyphs`);
    const ocrPages = units.filter((u) => u.ocr).map((u) => u.n);
    if (ocrPages.length) warnings.push(`image-only text on pages ${ocrPages.join(', ')} transcribed by local OCR (unverified); Admin visual verification required`);
    const flagged = units.filter((u) => u.flags?.length).map((u) => u.n);
    if (flagged.length) warnings.push(`pages flagged for Admin manual review of rendering quality: ${flagged.join(', ')}`);
    return { format: 'pdf', text: lines.join('\n'), units, attachments, warnings, sha256 };
  } finally {
    await task.destroy?.().catch(() => undefined);
  }
}

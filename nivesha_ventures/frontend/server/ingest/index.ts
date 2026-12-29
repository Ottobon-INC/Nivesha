// Format detection by content (magic bytes), not by file name alone. Unsupported formats are refused explicitly.
import { createHash } from 'node:crypto';
import type { LlmAttachment } from '../providers/types.ts';
import { extractPdf, loadPdfJs } from './pdf.ts';
import type { OcrEngine } from './ocr.ts';
import { configuredOcr } from './ocr.ts';
import type { PdfJsLoader, PdfLimits } from './pdf.ts';
import { extractPptx } from './pptx.ts';
import type { IngestedDocument } from './types.ts';
import { IngestError, makeUnit } from './types.ts';

export { IngestError } from './types.ts';
export type { IngestedDocument, IngestUnit } from './types.ts';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function imageMime(buf: Buffer): LlmAttachment['mimeType'] | null {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Plain text / WebVTT / SRT transcripts. Cue timestamps are kept as `[mm:ss]` / `[hh:mm:ss]` line prefixes. */
export function extractTranscript(raw: string): IngestedDocument {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const isCues = /^WEBVTT/.test(text) || /^\d+\n\d{2}:\d{2}:\d{2}[,.]\d{3} --> /m.test(text);
  let out = text;
  if (isCues) {
    const lines: string[] = [];
    for (const block of text.split(/\n{2,}/)) {
      const m = block.match(/(\d{2}):(\d{2}):(\d{2})[,.]\d{3}\s*-->/);
      if (!m) continue;
      const body = block.split('\n').filter((l) => !/-->/.test(l) && !/^\d+$/.test(l.trim()) && l.trim()).join(' ');
      if (body) lines.push(`[${m[1] === '00' ? `${m[2]}:${m[3]}` : `${m[1]}:${m[2]}:${m[3]}`}] ${body.replace(/<[^>]+>/g, '')}`);
    }
    out = lines.join('\n');
  }
  if (!out.trim()) throw new IngestError(422, 'transcript contains no text');
  return { format: 'transcript', text: out, units: [], attachments: [], warnings: [] };
}

export async function ingestDocument(fileName: string, buf: Buffer, opts: { pdfLoader?: PdfJsLoader; pdfLimits?: PdfLimits; ocr?: OcrEngine | null } = {}): Promise<IngestedDocument> {
  const doc = await ingestBytes(fileName, buf, opts);
  // Exact-duplicate identity is the original file bytes, never the extracted text.
  return { ...doc, sha256: createHash('sha256').update(buf).digest('hex') };
}

async function ingestBytes(fileName: string, buf: Buffer, opts: { pdfLoader?: PdfJsLoader; pdfLimits?: PdfLimits; ocr?: OcrEngine | null }): Promise<IngestedDocument> {
  if (!buf.length) throw new IngestError(400, 'empty file');
  const lower = fileName.toLowerCase();
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return extractPdf(buf, opts.pdfLoader ?? loadPdfJs, opts.pdfLimits, { ocr: opts.ocr === undefined ? configuredOcr() : opts.ocr });
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) {
    if (lower.endsWith('.pptx')) return extractPptx(buf);
    throw new IngestError(415, 'unsupported archive format (only .pptx presentations are supported; export other files to PDF)');
  }
  const mime = imageMime(buf);
  if (mime) {
    if (buf.length > MAX_IMAGE_BYTES) throw new IngestError(413, 'image exceeds size limit');
    return {
      format: 'image',
      // Placeholder marker so locations ("Page 1") resolve; the content is visual-only.
      text: '--- Page 1 ---\n[visual-only source: no text layer]',
      units: [makeUnit('page', 1, 0, 1, true)],
      attachments: [{ label: 'page 1 image', mimeType: mime, dataBase64: buf.toString('base64') }],
      warnings: ['image-only source: all evidence is visual and remains unverified'],
    };
  }
  if (/\.(txt|vtt|srt|md)$/.test(lower)) {
    const text = buf.toString('utf8');
    if (text.includes('\u0000') || text.includes('\uFFFD')) throw new IngestError(415, 'transcript is not valid UTF-8 text');
    return extractTranscript(text);
  }
  if (/\.(ppt|doc|docx|xls|xlsx|key|heic|tiff?|gif|bmp)$/.test(lower)) {
    throw new IngestError(415, `unsupported format "${lower.split('.').pop()}"; export to PDF, PPTX, PNG/JPEG or a text transcript`);
  }
  throw new IngestError(415, 'unrecognised file format');
}

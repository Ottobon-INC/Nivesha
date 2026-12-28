// PPTX slide-specific text extraction (node:zlib only). Slides are emitted in presentation order with
// `--- Slide N ---` markers. Slides carrying pictures/charts or too little text are flagged for visual review,
// and their embedded raster images are attached for visual analysis.
import type { LlmAttachment } from '../providers/types.ts';
import type { IngestedDocument, IngestUnit } from './types.ts';
import { IngestError, makeUnit } from './types.ts';
import { readZip, ZipError } from './zip.ts';

const MAX_ATTACHED_IMAGES = 20;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

function paragraphs(xml: string): string[] {
  return xml
    .split(/<\/a:p>/)
    .map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXml(m[1])).join(''))
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function rels(xml: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/\bId="([^"]+)"/)?.[1];
    const target = m[0].match(/\bTarget="([^"]+)"/)?.[1];
    if (id && target) out.set(id, target);
  }
  return out;
}

function resolvePath(baseDir: string, target: string): string {
  const parts = `${baseDir}/${target}`.split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p && p !== '.') out.push(p);
  }
  return out.join('/');
}

const IMAGE_MIME: Record<string, LlmAttachment['mimeType']> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

export function extractPptx(buf: Buffer): IngestedDocument {
  let zip;
  try {
    zip = readZip(buf);
  } catch (e) {
    throw new IngestError(422, `unreadable presentation: ${e instanceof ZipError ? e.message : 'invalid archive'}`);
  }
  const pres = zip.get('ppt/presentation.xml');
  const presRels = zip.get('ppt/_rels/presentation.xml.rels');
  if (!pres || !presRels) throw new IngestError(415, 'not a PowerPoint (.pptx) presentation');

  const relMap = rels(presRels.read().toString('utf8'));
  const order = [...pres.read().toString('utf8').matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)]
    .map((m) => relMap.get(m[1]))
    .filter((t): t is string => Boolean(t))
    .map((t) => resolvePath('ppt', t));

  const units: IngestUnit[] = [];
  const attachments: LlmAttachment[] = [];
  const warnings: string[] = [];
  const lines: string[] = [];

  order.forEach((path, i) => {
    const n = i + 1;
    const entry = zip.get(path);
    lines.push(`--- Slide ${n} ---`);
    if (!entry) {
      units.push(makeUnit('slide', n, 0, 0, false, 'slide part missing from archive; Admin manual check required'));
      return;
    }
    const xml = entry.read().toString('utf8');
    const text = paragraphs(xml);
    lines.push(...text);
    const visualElements = (xml.match(/<p:pic\b/g) ?? []).length + (xml.match(/<c:chart\b/g) ?? []).length + (xml.match(/<dgm:relIds\b/g) ?? []).length;
    const textChars = text.join(' ').length;

    // Embedded raster images referenced by this slide.
    const slideDir = path.slice(0, path.lastIndexOf('/'));
    const relEntry = zip.get(`${slideDir}/_rels/${path.slice(path.lastIndexOf('/') + 1)}.rels`);
    let unsupportedVisual = 0;
    const attachedBefore = attachments.length;
    if (relEntry && visualElements > 0) {
      for (const target of rels(relEntry.read().toString('utf8')).values()) {
        if (!/\/media\//.test(`/${target}`)) continue;
        const ext = target.split('.').pop()?.toLowerCase() ?? '';
        const mime = IMAGE_MIME[ext];
        const media = zip.get(resolvePath(slideDir, target));
        if (!mime || !media) {
          unsupportedVisual += 1;
          continue;
        }
        const data = media.read();
        if (data.length > MAX_IMAGE_BYTES || attachments.length >= MAX_ATTACHED_IMAGES) {
          warnings.push(`slide ${n}: image ${target} not attached (size or count limit)`);
          unsupportedVisual += 1;
          continue;
        }
        attachments.push({ label: `slide ${n} image ${attachments.length + 1}`, mimeType: mime, dataBase64: data.toString('base64') });
      }
    }
    if (unsupportedVisual) warnings.push(`slide ${n}: ${unsupportedVisual} visual element(s) in unsupported format or over limit; manual check required`);
    // Unreadable when neither text nor an attached image carries the slide content.
    units.push(makeUnit('slide', n, textChars, visualElements, attachments.length > attachedBefore));
  });
  if (!order.length) throw new IngestError(422, 'presentation contains no slides');
  return { format: 'pptx', text: lines.join('\n'), units, attachments, warnings };
}

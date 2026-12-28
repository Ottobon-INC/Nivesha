// Synthetic PDF builder for tests. Produces small, valid PDFs with text pages, image-only pages and mixed pages.
// No real documents are used.

export interface PdfPageSpec {
  text?: string[];
  image?: boolean;
  /** Raw content-stream drawing operators (vector graphics). */
  ops?: string;
  /** Text placed at absolute positions (x, y in points). */
  placed?: Array<{ x: number; y: number; s: string }>;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

/** Builds a PDF. `padBytes` adds an unreferenced stream so large-upload limits can be exercised with a valid file. */
export function buildPdf(pages: PdfPageSpec[], opts: { padBytes?: number } = {}): Buffer {
  const objs: Buffer[] = [];
  const add = (body: Buffer | string) => {
    objs.push(typeof body === 'string' ? Buffer.from(body, 'latin1') : body);
    return objs.length;
  };
  const stream = (dict: string, data: Buffer) =>
    Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]);

  const catalog = add(''); // placeholders filled below
  const pagesObj = add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  // 2x2 RGB image (red, green / blue, white).
  const img = add(stream('/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8', Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255])));
  const kids: number[] = [];
  for (const p of pages) {
    let ops = '';
    if (p.image) ops += 'q 300 0 0 300 72 300 cm /Im1 Do Q\n';
    if (p.ops) ops += `q\n${p.ops}\nQ\n`;
    if (p.placed?.length) {
      ops += 'BT /F1 9 Tf\n';
      for (const t of p.placed) ops += `1 0 0 1 ${t.x} ${t.y} Tm (${esc(t.s)}) Tj\n`;
      ops += 'ET\n';
    }
    if (p.text?.length) {
      ops += 'BT /F1 12 Tf 72 720 Td 14 TL\n';
      for (const line of p.text) ops += `(${esc(line)}) Tj T*\n`;
      ops += 'ET\n';
    }
    const content = add(stream('', Buffer.from(ops, 'latin1')));
    kids.push(
      add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> /XObject << /Im1 ${img} 0 R >> >> /Contents ${content} 0 R >>`),
    );
  }
  if (opts.padBytes) add(stream('', Buffer.alloc(opts.padBytes, 0x20)));
  objs[catalog - 1] = Buffer.from(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`, 'latin1');
  objs[pagesObj - 1] = Buffer.from(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`, 'latin1');

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let offset = parts[0].length;
  const offsets: number[] = [];
  objs.forEach((body, i) => {
    offsets.push(offset);
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
    parts.push(chunk);
    offset += chunk.length;
  });
  const xref =
    `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
    offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
  parts.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(parts);
}

// Page layout signals for PDF visual detection: vector charts, table rules, filled table bands, diagrams and
// numeric tables laid out as positioned text. Generic geometry only: no document-, company- or page-specific rules.
// Decorative elements (full-page backgrounds, isolated dividers, small logo clusters, clip paths) are discounted.

export type VisualKind = 'image' | 'table_rules' | 'table_bands' | 'numeric_table' | 'bar_chart' | 'line_chart' | 'curved_diagram' | 'dense_vector';

export interface Shape {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  paint: 'fill' | 'stroke';
  curves: number;
  segments: number;
}
/** A placed raster image: page-space box plus native pixel size. */
export interface ImagePlacement {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  pxW: number;
  pxH: number;
}
export interface TextBox {
  x: number;
  y: number;
  w: number;
  h: number;
  s: string;
}
export interface PageSignals {
  kinds: VisualKind[];
  /** Painted, non-decorative vector shapes. */
  meaningfulShapes: number;
  decorativeShapes: number;
  /** Fraction of the page covered by the union bounding box of meaningful shapes. */
  vectorCoverage: number;
  /** Smallest text height in points (null when there is no text). */
  minTextPt: number | null;
}

type M = [number, number, number, number, number, number];
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
];
const apply = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Walks a pdfjs operator list, tracking the transform stack, and returns painted paths and placed images in page space. */
export function collectShapes(fnArray: number[], argsArray: unknown[], OPS: Record<string, number>): { shapes: Shape[]; images: ImagePlacement[] } {
  const out: Shape[] = [];
  const images: ImagePlacement[] = [];
  let ctm: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [];
  const FILL = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const STROKE = new Set([OPS.stroke, OPS.closeStroke]);
  for (let i = 0; i < fnArray.length; i += 1) {
    const fn = fnArray[i];
    const args = argsArray[i] as unknown[] | null;
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform && args) ctm = mul(args as unknown as M, ctm);
    else if (fn === OPS.paintFormXObjectBegin && args) {
      stack.push(ctm);
      if (Array.isArray(args[0]) || ArrayBuffer.isView(args[0])) ctm = mul(Array.from(args[0] as ArrayLike<number>) as M, ctm);
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if ((fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) && args) {
      // Images are drawn into the unit square under the current transform.
      const c = [apply(ctm, 0, 0), apply(ctm, 1, 1), apply(ctm, 0, 1), apply(ctm, 1, 0)];
      const inline = args[0] as { width?: number; height?: number } | null;
      const pxW = Number(fn === OPS.paintInlineImageXObject ? inline?.width : args[1]) || 0;
      const pxH = Number(fn === OPS.paintInlineImageXObject ? inline?.height : args[2]) || 0;
      images.push({ x0: Math.min(...c.map((p) => p[0])), x1: Math.max(...c.map((p) => p[0])), y0: Math.min(...c.map((p) => p[1])), y1: Math.max(...c.map((p) => p[1])), pxW, pxH });
    } else if (fn === OPS.constructPath && args) {
      const paintOp = args[0] as number;
      const paint = FILL.has(paintOp) ? 'fill' : STROKE.has(paintOp) ? 'stroke' : null;
      if (!paint) continue; // clip-only or unpainted path
      const mm = args[2] as ArrayLike<number> | null;
      if (!mm || mm.length < 4) continue;
      const corners = [apply(ctm, mm[0], mm[1]), apply(ctm, mm[2], mm[3]), apply(ctm, mm[0], mm[3]), apply(ctm, mm[2], mm[1])];
      let curves = 0;
      let segments = 0;
      for (const sub of (args[1] as ArrayLike<number>[] | undefined) ?? []) {
        const d = Array.from(sub ?? []);
        for (let k = 0; k < d.length; ) {
          const code = d[k];
          if (code === 0 || code === 1) {
            segments += code;
            k += 3;
          } else if (code === 2) {
            curves += 1;
            k += 7;
          } else if (code === 3) {
            curves += 1;
            k += 5;
          } else k += 1;
        }
      }
      out.push({
        x0: Math.min(...corners.map((c) => c[0])), x1: Math.max(...corners.map((c) => c[0])),
        y0: Math.min(...corners.map((c) => c[1])), y1: Math.max(...corners.map((c) => c[1])),
        paint, curves, segments,
      });
    }
  }
  return { shapes: out, images };
}

/**
 * True when a placed image is large on the page and carries more native detail than a standard render would show
 * (e.g. a raster infographic or scanned table), so a higher-resolution render preserves its small print.
 */
export function hasDetailedImage(images: ImagePlacement[], pageW: number, pageH: number, standardDim: number): boolean {
  const scale = standardDim / Math.max(pageW, pageH);
  return images.some((im) => {
    const w = Math.min(im.x1, pageW) - Math.max(im.x0, 0);
    const h = Math.min(im.y1, pageH) - Math.max(im.y0, 0);
    return w > 0 && h > 0 && (w * h) / (pageW * pageH) >= 0.2 && im.pxW > 1.2 * w * scale;
  });
}

const cluster = (vals: number[], tol: number): number[][] => {
  const sorted = [...vals].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const v of sorted) {
    const g = groups[groups.length - 1];
    if (g && v - g[g.length - 1] <= tol) g.push(v);
    else groups.push([v]);
  }
  return groups;
};
/** A short cell holding a figure, optionally with a unit or period (e.g. "12.5%", "4.20 Cr / yr", "(1,200)"). */
const isNumericCell = (s: string) => {
  const t = s.trim();
  return t.length > 0 && t.length <= 28 && /\d/.test(t) && t.split(/\s+/).length <= 5 && (t.match(/\d/g) ?? []).length >= Math.min(2, t.replace(/\s/g, '').length);
};

/** Classifies a page's vector and text layout. `docMedianShapes` makes density relative to the document. */
export function analyseLayout(shapes: Shape[], texts: TextBox[], pageW: number, pageH: number, docMedianShapes: number): PageSignals {
  const pageArea = pageW * pageH;
  const area = (s: Shape) => Math.max(0, s.x1 - s.x0) * Math.max(0, s.y1 - s.y0);
  const onPage = shapes.filter((s) => s.x1 > 0 && s.y1 > 0 && s.x0 < pageW && s.y0 < pageH);
  // Backgrounds and full-bleed panels are decorative.
  const background = (s: Shape) => area(s) >= 0.6 * pageArea;
  let decorative = onPage.filter(background).length;
  const cand = onPage.filter((s) => !background(s));

  const hLine = (s: Shape) => s.y1 - s.y0 <= 2.5 && s.x1 - s.x0 >= 0.12 * pageW;
  const vLine = (s: Shape) => s.x1 - s.x0 <= 2.5 && s.y1 - s.y0 >= 0.04 * pageH;
  const kinds = new Set<VisualKind>();

  // Table rules: >=3 horizontal rules at distinct heights sharing a common horizontal span, or a grid of h + v rules.
  const hs = cand.filter(hLine);
  const vs = cand.filter(vLine);
  const rows = cluster(hs.map((s) => (s.y0 + s.y1) / 2), 2);
  const spanShared = hs.length >= 3 && Math.min(...hs.map((s) => s.x1)) - Math.max(...hs.map((s) => s.x0)) >= 0.1 * pageW;
  if ((rows.length >= 3 && spanShared) || (rows.length >= 2 && cluster(vs.map((s) => (s.x0 + s.x1) / 2), 2).length >= 2)) kinds.add('table_rules');

  // Filled rectangles (no curves) for bands and bars.
  const rects = cand.filter((s) => s.paint === 'fill' && s.curves === 0 && !hLine(s) && !vLine(s) && area(s) >= 0.0004 * pageArea);
  const groupBy = (key: (s: Shape) => number) => {
    const m = new Map<number, Shape[]>();
    for (const r of rects) {
      const k = Math.round(key(r) / 3);
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.values()];
  };
  const spread = (v: number[]) => (Math.max(...v) - Math.min(...v)) / Math.max(...v, 1e-6);
  const varies = (v: number[]) => spread(v) > 0.15;
  const similar = (v: number[]) => spread(v) <= 0.25;
  // Regular spacing: gaps between consecutive starts differ by at most 35% (charts and table rows are evenly laid out).
  const regular = (starts: number[]) => {
    const s = [...starts].sort((x, y) => x - y);
    const gaps = s.slice(1).map((v, i) => v - s[i]).filter((g) => g > 0.5);
    return gaps.length >= 2 && spread(gaps) <= 0.35;
  };
  const textIn = (r: Shape) => texts.some((t) => t.s.trim() && t.y >= r.y0 - 1 && t.y <= r.y1 + 1 && t.x >= r.x0 - 1 && t.x <= r.x1 + 1);
  // Vertical bars: shared baseline, similar narrow widths, distinct evenly spaced x, varying heights.
  for (const g of groupBy((r) => r.y0)) {
    if (g.length < 3 || new Set(g.map((r) => Math.round(r.x0))).size < 3) continue;
    const widths = g.map((r) => r.x1 - r.x0);
    if (similar(widths) && widths.every((w) => w <= 0.12 * pageW) && varies(g.map((r) => r.y1 - r.y0)) && regular(g.map((r) => r.x0))) kinds.add('bar_chart');
  }
  // Same left edge, similar small heights, evenly spaced: varying widths are horizontal bars; equal widths holding
  // text are table row bands. Tall stacked panels (cards) are layout decoration, not tables or charts.
  for (const g of groupBy((r) => r.x0)) {
    if (g.length < 3 || new Set(g.map((r) => Math.round(r.y0))).size < 3) continue;
    const heights = g.map((r) => r.y1 - r.y0);
    if (!similar(heights) || heights.some((h) => h > 0.06 * pageH) || !regular(g.map((r) => r.y0))) continue;
    if (varies(g.map((r) => r.x1 - r.x0))) kinds.add('bar_chart');
    else if (g.every((r) => r.x1 - r.x0 >= 0.3 * pageW) && g.filter(textIn).length >= 3) kinds.add('table_bands');
  }
  // Line charts: multi-segment strokes spanning a meaningful area in both directions.
  if (cand.some((s) => s.paint === 'stroke' && s.segments >= 4 && s.x1 - s.x0 >= 0.2 * pageW && s.y1 - s.y0 >= 0.05 * pageH)) kinds.add('line_chart');
  // Curved diagrams (pies, donuts, flows): several curved fills spread over a non-trivial region. Small curved
  // clusters (logos, icons, rounded buttons) are decorative.
  const curved = cand.filter((s) => s.curves > 0 && s.paint === 'fill');
  if (curved.length >= 3) {
    const bx = [Math.min(...curved.map((s) => s.x0)), Math.min(...curved.map((s) => s.y0)), Math.max(...curved.map((s) => s.x1)), Math.max(...curved.map((s) => s.y1))];
    if ((bx[2] - bx[0]) * (bx[3] - bx[1]) >= 0.04 * pageArea) kinds.add('curved_diagram');
    else decorative += curved.length;
  }

  // Numeric tables from text positions (tables often have no ruling at all).
  // A: >=3 rows holding >=2 numeric cells, with >=2 columns aligned (by left or right edge) over >=3 rows.
  // B (label/value table): one numeric column aligned over >=4 rows, each row also holding a label that shares a
  //    left edge to the left of the figures. Loose prose with occasional numbers matches neither.
  const nums = texts.filter((t) => isNumericCell(t.s));
  const rowsY = cluster(nums.map((t) => t.y), 2);
  const rowOf = (y: number) => rowsY.findIndex((r) => r.some((v) => Math.abs(v - y) <= 2));
  const columns = (edge: (t: TextBox) => number, items: TextBox[]) => {
    const m = new Map<number, { rows: Set<number>; items: TextBox[] }>();
    for (const t of items) {
      const r = rowOf(t.y);
      if (r < 0) continue;
      const k = Math.round(edge(t) / 6);
      const e = m.get(k) ?? { rows: new Set<number>(), items: [] };
      e.rows.add(r);
      e.items.push(t);
      m.set(k, e);
    }
    return [...m.values()];
  };
  const left = (t: TextBox) => t.x;
  const right = (t: TextBox) => t.x + t.w;
  const multiRows = rowsY.filter((r) => r.length >= 2).length;
  const aligned = <C extends { rows: Set<number> }>(cols: C[], min: number): C[] => cols.filter((x) => x.rows.size >= min);
  if (multiRows >= 3 && (aligned(columns(left, nums), 3).length >= 2 || aligned(columns(right, nums), 3).length >= 2)) kinds.add('numeric_table');
  if (!kinds.has('numeric_table')) {
    const labels = texts.filter((t) => t.s.trim() && !isNumericCell(t.s));
    for (const col of [...aligned(columns(left, nums), 4), ...aligned(columns(right, nums), 4)]) {
      const minX = Math.min(...col.items.map((t) => t.x));
      const rowLabels = labels.filter((t) => t.x + t.w <= minX + 2 && col.rows.has(rowOf(t.y)));
      if (aligned(columns(left, rowLabels), 4).length >= 1) {
        kinds.add('numeric_table');
        break;
      }
    }
  }

  // Density relative to the document (not a fixed count alone) plus a minimum covered area.
  const meaningful = cand.filter((s) => !(curved.length && !kinds.has('curved_diagram') && s.curves > 0 && s.paint === 'fill'));
  const isolated = hs.length + vs.length <= 2 && !kinds.size ? hs.length + vs.length : 0; // lone dividers
  decorative += isolated;
  const counted = meaningful.length - isolated;
  let coverage = 0;
  if (meaningful.length) {
    const ux = Math.min(...meaningful.map((s) => s.x0));
    const uy = Math.min(...meaningful.map((s) => s.y0));
    coverage = Math.min(1, ((Math.max(...meaningful.map((s) => s.x1)) - ux) * (Math.max(...meaningful.map((s) => s.y1)) - uy)) / pageArea);
  }
  if (counted >= Math.max(12, 2.5 * docMedianShapes) && coverage >= 0.15) kinds.add('dense_vector');

  const heights = texts.filter((t) => t.s.trim()).map((t) => t.h).filter((h) => h > 0);
  return { kinds: [...kinds], meaningfulShapes: Math.max(0, counted), decorativeShapes: decorative, vectorCoverage: Number(coverage.toFixed(3)), minTextPt: heights.length ? Math.min(...heights) : null };
}

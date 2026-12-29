import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClosingEnquirySection } from './ClosingEnquirySection';
import type { ContactDraft } from './contactRequest';
import { clamp } from './frameSequenceUtils';
import {
  LANDING_DISCLOSURE_COPY,
  LANDING_FOOTER_COPY,
  LANDING_HERO_COPY,
  LANDING_HOW_IT_WORKS,
  LANDING_INDUSTRIES,
  LANDING_OPENING_COPY,
  type IndustryKey,
  type VisitorRole,
} from './landingContent';
import { StoryAutoplay, type AutoplayStop } from './components/StoryAutoplay';
import type { TimelineWaypoint } from './frameSequenceUtils';
import './MobileCinematicStory.css';

export type MobileClipId = '00' | '01' | '02A' | '02B' | '03A' | '03B' | '04' | '05' | '06';

export interface MobileClipSpec {
  id: MobileClipId;
  frameCount: number; // 12 fps effective (every 2nd source frame)
  scrollSvh: number;
  focalX: number; // 0..1 for cover draw
  focalY: number; // 0..1 for cover draw
  overlapPrevFrames: number;
}

export interface MobileDebugTelemetry {
  canvasW: number;
  canvasH: number;
  canvasPx: number;
  requested: number;
  decoded: number;
  failed: number;
  bitmapOk: number;
  imgFallback: number;
  clip: string;
  frame: number;
  posterReason: string;
  errors: string[];
}

const FRAME_SRC_W = 540;
const FRAME_SRC_H = 960;
const BOOK_SRC_W = 720;
const BOOK_SRC_H = 1280;
const BOOK_RIBBON_RIGHT_RATIO = 0.112; // 76/720 = 10.56% dark edge + shadow buffer

const CTA_HEIGHT_PX = 65; // 10px top + 44px button + 10px bottom + 1px border
const CAPTION_CTA_GAP_PX = 12;
const BLEND_FADE_PX = 72;

const MAX_CANVAS_AREA_PX = 4_000_000;
const MOBILE_MAX_DECODED_BITMAPS = 8;
const MOBILE_MAX_CONCURRENT_FETCHES = 4;
const NEXT_CLIP_PREFETCH_COUNT = 16;
const PREV_CLIP_TAIL_KEEP = 16;
const LERP_FACTOR = 0.18;
/** Just above both heads in scene 01, in 540x960 source pixels */
const SCENE_01_HEADROOM_SRC_Y = 228;
const HEIGHT_CHANGE_THRESHOLD_PX = 150;

const CLIP_CATALOG: Record<MobileClipId, Omit<MobileClipSpec, 'overlapPrevFrames'>> = {
  '00': { id: '00', frameCount: 122, scrollSvh: 110, focalX: 0.5, focalY: 0.48 },
  '01': { id: '01', frameCount: 48, scrollSvh: 185, focalX: 0.5, focalY: 0.53 },
  '02A': { id: '02A', frameCount: 72, scrollSvh: 115, focalX: 0.46, focalY: 0.48 },
  '02B': { id: '02B', frameCount: 72, scrollSvh: 115, focalX: 0.54, focalY: 0.48 },
  '03A': { id: '03A', frameCount: 84, scrollSvh: 125, focalX: 0.44, focalY: 0.44 },
  '03B': { id: '03B', frameCount: 54, scrollSvh: 115, focalX: 0.56, focalY: 0.42 },
  '04': { id: '04', frameCount: 72, scrollSvh: 165, focalX: 0.5, focalY: 0.58 },
  '05': { id: '05', frameCount: 72, scrollSvh: 115, focalX: 0.5, focalY: 0.54 },
  // Exact 0, 0 (left top) matches 06-last.png object-position: left top for zero-seam hand-off
  '06': { id: '06', frameCount: 122, scrollSvh: 90, focalX: 0, focalY: 0 },
};

// Baked-in horizontal navy-to-picture edge Y in 540x960 source pixels (0 = no edge).
// Verified against public/scene-mobile-frames: all keyframes & midpoints within <= 5px.
const CLIP_TOP_EDGE_TABLE: Partial<Record<MobileClipId, ReadonlyArray<[number, number]>>> = {
  '01': [
    [1, 249],
    [45, 194],
    [48, 188],
  ],
  '02A': [
    [1, 222],
    [24, 210],
    [36, 172],
    [46, 122],
    [57, 37],
    [61, 0],
    [72, 0],
  ],
  '02B': [
    [1, 227],
    [14, 202],
    [25, 148],
    [32, 89],
    [38, 18],
    [39, 0],
    [72, 0],
  ],
  '03A': [
    [1, 226],
    [78, 213],
    [84, 210],
  ],
  '03B': [
    [1, 225],
    [26, 210],
    [46, 173],
    [54, 145],
  ],
  '04': [
    [1, 250],
    [72, 224],
  ],
  '05': [
    [1, 223],
    [72, 215],
  ],
  '06': [
    [1, 211],
    [9, 199],
    [17, 160],
    [25, 92],
    [31, 19],
    [32, 0],
    [122, 0],
  ],
};

function getClipTopEdgeSrcY(clipId: MobileClipId, localFrame: number): number {
  const pts = CLIP_TOP_EDGE_TABLE[clipId];
  if (!pts || pts.length === 0) return 0;
  if (localFrame <= pts[0][0]) return pts[0][1];
  const last = pts[pts.length - 1];
  if (localFrame >= last[0]) return last[1];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [f0, y0] = pts[i];
    const [f1, y1] = pts[i + 1];
    if (localFrame >= f0 && localFrame <= f1) {
      const t = (localFrame - f0) / Math.max(1, f1 - f0);
      return y0 + (y1 - y0) * t;
    }
  }
  return 0;
}

function getClipTopFeatherSrcPx(clipId: MobileClipId): number {
  return clipId === '03B' ? 90 : 150;
}

// One representative still frame per scene when reduced motion is active
const STILL_FRAME_BY_CLIP: Record<MobileClipId, number> = {
  '00': 1,
  '01': 24,
  '02A': 36,
  '02B': 36,
  '03A': 42,
  '03B': 27,
  '04': 36,
  '05': 36,
  '06': 122,
};

// Sensible initial bottom caption heights before DOM measurement
const DEFAULT_CAPTION_HEIGHT: Record<MobileClipId, number> = {
  '00': 28,
  '01': 176,
  '02A': 142,
  '02B': 142,
  '03A': 154,
  '03B': 154,
  '04': 248,
  '05': 122,
  '06': 0,
};

function getJoinOverlapFrames(prev: MobileClipId | null, curr: MobileClipId): number {
  if (!prev) return 0;
  if (prev === '00' && curr === '01') return 16;
  if (prev === '01' && (curr === '02A' || curr === '02B')) return 6;
  if (prev === '01' && curr === '04') return 8;
  if ((prev === '02A' && curr === '03A') || (prev === '02B' && curr === '03B')) return 7;
  if (prev === '03A' && curr === '04') return 12;
  if (prev === '03B' && curr === '04') return 12;
  if (prev === '04' && curr === '05') return 4;
  if (prev === '05' && curr === '06') return 2;
  return 4;
}

function buildMobileJourney(role: VisitorRole | null, stillMode: boolean): MobileClipSpec[] {
  const ids: MobileClipId[] =
    role === 'FOUNDER'
      ? ['00', '01', '02A', '03A', '04', '05', '06']
      : role === 'INVESTOR'
        ? ['00', '01', '02B', '03B', '04', '05', '06']
        : ['00', '01', '04', '05', '06'];

  return ids.map((id, idx) => ({
    ...CLIP_CATALOG[id],
    scrollSvh: stillMode ? (id === '06' ? 85 : 95) : CLIP_CATALOG[id].scrollSvh,
    overlapPrevFrames: idx === 0 ? 0 : getJoinOverlapFrames(ids[idx - 1], id),
  }));
}

interface ClipWindow {
  spec: MobileClipSpec;
  start: number;
  end: number;
  globalStart: number;
  globalEnd: number;
}

function computeClipWindows(journey: MobileClipSpec[]): ClipWindow[] {
  const totalSvh = journey.reduce((sum, c) => sum + c.scrollSvh, 0);
  let cursor = 0;
  let gCursor = 1;
  return journey.map((spec) => {
    const span = spec.scrollSvh / Math.max(1, totalSvh);
    const start = cursor;
    const end = cursor + span;
    const globalStart = gCursor;
    const globalEnd = gCursor + spec.frameCount - 1;
    cursor = end;
    gCursor += spec.frameCount;
    return { spec, start, end, globalStart, globalEnd };
  });
}

function resolveWindowByGlobal(windows: ClipWindow[], globalFrame: number): {
  winIdx: number;
  win: ClipWindow;
  localFrame: number;
} {
  for (let i = 0; i < windows.length; i += 1) {
    const w = windows[i];
    if (globalFrame <= w.globalEnd || i === windows.length - 1) {
      return {
        winIdx: i,
        win: w,
        localFrame: clamp(globalFrame - w.globalStart + 1, 1, w.spec.frameCount),
      };
    }
  }
  const last = windows[windows.length - 1];
  return { winIdx: windows.length - 1, win: last, localFrame: last.spec.frameCount };
}

function formatMobileFrameUrl(baseUrl: string, clipId: MobileClipId, localFrame: number): string {
  const padded = String(localFrame).padStart(4, '0');
  return `${baseUrl}/scene-mobile-frames/${clipId}/f_${padded}.webp`;
}

function computeBookMetrics(vw: number, vh: number, isLandscape: boolean) {
  const renderedW = isLandscape
    ? (vh * BOOK_SRC_W) / BOOK_SRC_H
    : Math.max(vw, (vh * BOOK_SRC_W) / BOOK_SRC_H);
  const ribbonRightPx = Math.ceil(renderedW * BOOK_RIBBON_RIGHT_RATIO);
  return {
    ribbonRightPx,
    leftInsetPx: ribbonRightPx + 20,
  };
}

function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

type FrameSource = ImageBitmap | HTMLImageElement;

interface DecodedFrame {
  source: FrameSource;
  objUrl?: string;
  decoder: 'bitmap' | 'img';
}

function closeDecodedFrame(entry: DecodedFrame) {
  if (
    entry.decoder === 'bitmap' &&
    'close' in entry.source &&
    typeof entry.source.close === 'function'
  ) {
    try {
      entry.source.close();
    } catch {
      // ignore
    }
  }
  if (entry.objUrl) {
    try {
      URL.revokeObjectURL(entry.objUrl);
    } catch {
      // ignore
    }
  }
}

function decodeBlobViaImage(blob: Blob): Promise<DecodedFrame> {
  return new Promise((resolve, reject) => {
    const objUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img
          .decode()
          .then(() => resolve({ source: img, objUrl, decoder: 'img' }))
          .catch(() => resolve({ source: img, objUrl, decoder: 'img' }));
      } else {
        resolve({ source: img, objUrl, decoder: 'img' });
      }
    };
    img.onerror = () => {
      try {
        URL.revokeObjectURL(objUrl);
      } catch {
        // ignore
      }
      reject(new Error('HTMLImageElement decode failed'));
    };
    img.src = objUrl;
  });
}

async function decodeBlobSafe(
  blob: Blob,
  onBitmapFallback?: (msg: string) => void
): Promise<DecodedFrame> {
  if (typeof window.createImageBitmap === 'function') {
    try {
      // Call WITHOUT resize options for maximum iOS 17/18 WebKit compatibility.
      const bmp = await window.createImageBitmap(blob);
      if (bmp && bmp.width > 0 && bmp.height > 0) {
        return { source: bmp, decoder: 'bitmap' };
      }
      try {
        bmp?.close();
      } catch {
        // ignore
      }
      onBitmapFallback?.('createImageBitmap returned empty dimensions; using <img>');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onBitmapFallback?.(`createImageBitmap failed (${msg}); using <img>`);
    }
  }
  return decodeBlobViaImage(blob);
}

interface StackTransition {
  fadeAlpha: number;
  windowEase: number;
  topContentEase: number;
  botContentEase: number;
  showFullBleedCrossfade: boolean;
}

/**
 * Pure scroll-driven progression into stacked scenes (01 & 04):
 * - Phase 1: Full-bleed cross-fade over overlap frames (prev → curr)
 * - Phase 2: Film eases smoothly from full-bleed into safe framed position; top navy band eases down
 * - Phase 3: Heading/roles AND bottom chips/stages fade in early so NO empty navy band appears
 */
function computeStackTransition(
  localFrame: number,
  frameCount: number,
  prevId: MobileClipId | null,
  overlap: number,
  stillMode: boolean
): StackTransition {
  const localT = clamp((localFrame - 1) / Math.max(1, frameCount - 1), 0, 1);
  if (stillMode) {
    return {
      fadeAlpha: 1,
      windowEase: 1,
      topContentEase: 1,
      botContentEase: 1,
      showFullBleedCrossfade: false,
    };
  }

  if (prevId === '01') {
    const fadeAlpha =
      overlap > 0 && localFrame <= overlap
        ? smoothstep((localFrame - 1) / Math.max(1, overlap - 1))
        : 1;
    return {
      fadeAlpha,
      windowEase: 1,
      topContentEase: smoothstep(clamp((localT - 0.1) / 0.16, 0, 1)),
      botContentEase: smoothstep(clamp((localT - 0.14) / 0.16, 0, 1)),
      showFullBleedCrossfade: false,
    };
  }

  const overlapEndT = clamp((Math.max(1, overlap) - 1) / Math.max(1, frameCount - 1), 0, 0.42);
  const fadeAlpha =
    overlap > 0 && localFrame <= overlap
      ? smoothstep((localFrame - 1) / Math.max(1, overlap - 1))
      : 1;

  // Phase 2: frame & top band ease immediately as cross-fade finishes
  const winStart = Math.max(0.08, overlapEndT - 0.06);
  const winSpan = 0.2;
  const windowEase = smoothstep(clamp((localT - winStart) / winSpan, 0, 1));

  // Phase 3: words arrive as the picture settles, so they never sit on something still moving
  const isFirstScene = prevId === '00';
  const topStart = winStart + (isFirstScene ? 0.05 : 0.11);
  const topContentEase = smoothstep(clamp((localT - topStart) / 0.14, 0, 1));

  const botStart = winStart + (isFirstScene ? 0.08 : 0.15);
  const botContentEase = smoothstep(clamp((localT - botStart) / 0.14, 0, 1));

  return {
    fadeAlpha,
    windowEase,
    topContentEase,
    botContentEase,
    showFullBleedCrossfade: overlap > 0 && localFrame <= overlap,
  };
}

/**
 * Edge-attached top fade drawn straight onto the canvas using the exact draw transform (dy, scale):
 * - Fills everything above the baked picture edge with solid #08111f (matching the heading band)
 * - Draws a smoothstep gradient (7 stops) from the edge downward (150 src px; 90 src px for 03B)
 * - Shortens & fades out smoothly as the edge approaches 0 so it never pops
 */
function drawEdgeAttachedTopFade(
  ctx: CanvasRenderingContext2D,
  clipId: MobileClipId,
  localFrame: number,
  cw: number,
  dy: number,
  scale: number,
  alpha: number,
  gradientScale = 1
) {
  if (alpha <= 0.001) return;
  const edgeSrcY = getClipTopEdgeSrcY(clipId, localFrame);
  if (edgeSrcY <= 0.1) return;

  const edgeFade = smoothstep(clamp(edgeSrcY / 50, 0, 1));
  const featherSrcPx = getClipTopFeatherSrcPx(clipId) * (0.35 + 0.65 * edgeFade);
  const edgeY = dy + edgeSrcY * scale;
  const featherCanvasPx = Math.max(1, featherSrcPx * scale);

  ctx.save();
  ctx.globalAlpha = alpha;

  // Solid #08111f fill above the baked seam (exact match to heading band navy)
  if (edgeY > 0) {
    ctx.fillStyle = '#08111f';
    ctx.fillRect(0, 0, cw, Math.ceil(edgeY) + 1);
  }

  // Smoothstep gradient (7 colour stops) scaled by (1 - underFadeOpacity) to avoid doubled darkening behind the heading band
  const peakAlpha = edgeFade * clamp(gradientScale, 0, 1);
  const gradStartY = edgeY;
  const gradEndY = edgeY + featherCanvasPx;
  if (peakAlpha > 0.002 && gradEndY > 0) {
    const grad = ctx.createLinearGradient(0, gradStartY, 0, gradEndY);
    const stops = [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1];
    for (const s of stops) {
      const a = Number(((1 - smoothstep(s)) * peakAlpha).toFixed(4));
      grad.addColorStop(s, `rgba(8, 17, 31, ${a})`);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, Math.max(0, gradStartY), cw, gradEndY - Math.max(0, gradStartY));
  }

  ctx.restore();
}

function drawBitmapCover(
  ctx: CanvasRenderingContext2D,
  bmp: FrameSource,
  cw: number,
  ch: number,
  scale: number,
  focalX: number,
  focalY: number,
  alpha: number,
  clipId?: MobileClipId,
  localFrame?: number,
  gradientScale = 1,
  scratchCanvas?: HTMLCanvasElement | null
) {
  const drawW = FRAME_SRC_W * scale;
  const drawH = FRAME_SRC_H * scale;
  const dx = (cw - drawW) * focalX;
  const dy = (ch - drawH) * focalY;

  // During cross-fades, seal frame + edge-attached fade at alpha=1 on a plain scratch 2D canvas
  // before compositing so (1-alpha)*alpha*(picture-navy) never leaks a seam line.
  if (alpha < 0.999 && clipId && typeof localFrame === 'number' && scratchCanvas) {
    if (scratchCanvas.width !== cw || scratchCanvas.height !== ch) {
      scratchCanvas.width = cw;
      scratchCanvas.height = ch;
    }
    const sctx = scratchCanvas.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, cw, ch);
      sctx.globalAlpha = 1;
      sctx.drawImage(bmp, dx, dy, drawW, drawH);
      drawEdgeAttachedTopFade(sctx, clipId, localFrame, cw, dy, scale, 1, gradientScale);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(scratchCanvas, 0, 0);
      ctx.restore();
      return dy;
    }
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(bmp, dx, dy, drawW, drawH);
  ctx.restore();
  if (clipId && typeof localFrame === 'number') {
    drawEdgeAttachedTopFade(ctx, clipId, localFrame, cw, dy, scale, alpha, gradientScale);
  }
  return dy;
}

/**
 * Full-width frameless positioning for Scenes 01 & 04:
 * targetDy comes from getStackLayout: heads clear of the heading, arches or book above the caption,
 * and never below 0 so no hard dark edge ever appears under the top navy band.
 * The film continues underneath into the persistent shared bottom navy blend.
 */
function drawFrameSoftFramed(
  ctx: CanvasRenderingContext2D,
  bmp: FrameSource,
  cw: number,
  ch: number,
  fullScale: number,
  fullFocalX: number,
  fullFocalY: number,
  targetDy: number,
  windowEase: number,
  alpha: number,
  clipId?: MobileClipId,
  localFrame?: number,
  gradientScale = 1,
  scratchCanvas?: HTMLCanvasElement | null
): { scale: number; dy: number } {
  const fullDrawW = FRAME_SRC_W * fullScale;
  const fullDrawH = FRAME_SRC_H * fullScale;
  const fullDx = (cw - fullDrawW) * fullFocalX;
  const fullDy = (ch - fullDrawH) * fullFocalY;

  const targetScale = cw / FRAME_SRC_W;
  const targetDrawW = FRAME_SRC_W * targetScale;
  const targetDx = (cw - targetDrawW) * 0.5;
  const currScale = lerp(fullScale, targetScale, windowEase);
  const currDrawW = FRAME_SRC_W * currScale;
  const currDrawH = FRAME_SRC_H * currScale;
  const currDx = lerp(fullDx, targetDx, windowEase);
  const currDy = lerp(fullDy, targetDy, windowEase);

  if (alpha < 0.999 && clipId && typeof localFrame === 'number' && scratchCanvas) {
    if (scratchCanvas.width !== cw || scratchCanvas.height !== ch) {
      scratchCanvas.width = cw;
      scratchCanvas.height = ch;
    }
    const sctx = scratchCanvas.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, cw, ch);
      sctx.globalAlpha = 1;
      sctx.drawImage(bmp, currDx, currDy, currDrawW, currDrawH);
      drawEdgeAttachedTopFade(sctx, clipId, localFrame, cw, currDy, currScale, 1, gradientScale);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(scratchCanvas, 0, 0);
      ctx.restore();
      return { scale: currScale, dy: currDy };
    }
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(bmp, currDx, currDy, currDrawW, currDrawH);
  ctx.restore();
  if (clipId && typeof localFrame === 'number') {
    drawEdgeAttachedTopFade(ctx, clipId, localFrame, cw, currDy, currScale, alpha, gradientScale);
  }
  return { scale: currScale, dy: currDy };
}

/**
 * Computes heading band under-fade opacity and canvas gradient strength from delta = edgeScreenY - bandBottomPx:
 * - delta >= 0 (edge visible): canvas gradient ALWAYS at full strength (1); heading under-fade eases 0 -> 1 over 40px -> 0.
 * - delta in [0 .. -40px] (edge hidden behind band): heading under-fade stays 1; canvas gradient eases 1 -> 0.
 * - no edge (edgeSrcY <= 0.1): heading under-fade stays 1; canvas gradient 0.
 */
function computeTopFadeHandoff(
  clipId: MobileClipId,
  localFrame: number,
  dy: number,
  scale: number,
  dpr: number,
  bandBottomPx: number
): { underFade: number; canvasGradScale: number } {
  const edgeSrcY = getClipTopEdgeSrcY(clipId, localFrame);
  if (edgeSrcY <= 0.1) return { underFade: 1, canvasGradScale: 0 };
  const edgeScreenY = (dy + edgeSrcY * scale) / dpr;
  const delta = edgeScreenY - bandBottomPx;
  if (delta >= 0) {
    return {
      underFade: smoothstep(clamp(1 - delta / 40, 0, 1)),
      canvasGradScale: 1,
    };
  }
  return {
    underFade: 1,
    canvasGradScale: smoothstep(clamp(1 + delta / 40, 0, 1)),
  };
}

function drawBitmapContain(
  ctx: CanvasRenderingContext2D,
  bmp: FrameSource,
  cw: number,
  ch: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  alpha: number
) {
  const safeW = Math.max(1, boxW);
  const safeH = Math.max(1, boxH);
  const scale = Math.min(safeW / FRAME_SRC_W, safeH / FRAME_SRC_H);
  const drawW = FRAME_SRC_W * scale;
  const drawH = FRAME_SRC_H * scale;
  const dx = boxX + (safeW - drawW) * 0.5;
  const dy = boxY + (safeH - drawH) * 0.5;
  ctx.save();
  ctx.fillStyle = '#08111f';
  ctx.fillRect(0, 0, cw, ch);
  ctx.globalAlpha = alpha;
  ctx.drawImage(bmp, dx, dy, drawW, drawH);
  ctx.restore();
  return scale;
}

/** The fading copy of the industries row opens on the same button the visitor was looking at */
function showSelectedTab(row: HTMLDivElement | null) {
  const tab = row?.querySelector<HTMLElement>('.nv-mob-arch-tab.is-selected');
  if (!row || !tab) return;
  const offset = tab.getBoundingClientRect().left - row.getBoundingClientRect().left;
  row.scrollLeft += offset - (row.clientWidth - tab.offsetWidth) / 2;
}

interface JoinState {
  prevId: MobileClipId;
  currId: MobileClipId;
  alpha: number;
}

interface LockedGeom {
  w: number;
  lvhH: number;
  svhH: number;
  dpr: number;
  coverScale: number;
}

export interface MobileCinematicStoryProps {
  baseUrl: string;
  selectedRole: VisitorRole | null;
  onSelectRole: (
    role: VisitorRole | null,
    origin: 'opening' | 'how-it-works' | 'contact-form'
  ) => void;
  selectedIndustry: IndustryKey;
  onSelectIndustry: (key: IndustryKey) => void;
  formDraft: ContactDraft;
  onChangeDraft: (patch: Partial<ContactDraft>) => void;
  /** True when reduced-motion portrait still-frame mode is active */
  stillMode: boolean;
  /** True when user opted in to play the film under reduced-motion preference */
  onRequestPlayFilm?: () => void;
  onJumpReady?: (fn: (targetId: string) => void) => void;
  onDebugTelemetry?: (data: MobileDebugTelemetry) => void;
  closingHeadingRef: React.RefObject<HTMLHeadingElement | null>;
  formFounderBtnRef: React.RefObject<HTMLButtonElement | null>;
  formInvestorBtnRef: React.RefObject<HTMLButtonElement | null>;
}

export const MobileCinematicStory: React.FC<MobileCinematicStoryProps> = ({
  baseUrl,
  selectedRole,
  onSelectRole,
  selectedIndustry,
  onSelectIndustry,
  formDraft,
  onChangeDraft,
  stillMode,
  onRequestPlayFilm,
  onJumpReady,
  onDebugTelemetry,
  closingHeadingRef,
  formFounderBtnRef,
  formInvestorBtnRef,
}) => {
  const journey = useMemo(
    () => buildMobileJourney(selectedRole, stillMode),
    [selectedRole, stillMode]
  );
  const windows = useMemo(() => computeClipWindows(journey), [journey]);
  const totalFrames = useMemo(
    () => journey.reduce((sum, c) => sum + c.frameCount, 0),
    [journey]
  );
  const totalTrackSvh = useMemo(
    () => journey.reduce((sum, c) => sum + c.scrollSvh, 0),
    [journey]
  );

  const rootRef = useRef<HTMLDivElement | null>(null);
  const pinnedStageRef = useRef<HTMLDivElement | null>(null);
  const overlayLayerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const blendScratchRef = useRef<HTMLCanvasElement | null>(null);
  const formSectionRef = useRef<HTMLElement | null>(null);
  const scene01TopRef = useRef<HTMLDivElement | null>(null);
  const activeTopBandRef = useRef<HTMLDivElement | null>(null);
  const activeBottomCaptionRef = useRef<HTMLDivElement | null>(null);

  const bandHeightMapRef = useRef<Partial<Record<MobileClipId, number>>>({});
  const captionHeightMapRef = useRef<Record<MobileClipId, number>>({ ...DEFAULT_CAPTION_HEIGHT });

  const blobCacheRef = useRef<Map<string, Blob>>(new Map());
  const bitmapCacheRef = useRef<Map<string, DecodedFrame>>(new Map());
  const inflightRef = useRef<Set<string>>(new Set());
  const decodingRef = useRef<Set<string>>(new Set());
  const fetchQueueRef = useRef<string[]>([]);
  const activeFetchesRef = useRef<number>(0);
  const failedUrlsRef = useRef<Set<string>>(new Set());
  const requestedCountRef = useRef<number>(0);
  const decodedCountRef = useRef<number>(0);
  const failedCountRef = useRef<number>(0);
  const bitmapOkCountRef = useRef<number>(0);
  const imgFallbackCountRef = useRef<number>(0);
  const debugErrorsRef = useRef<string[]>([]);
  const lastPosterReasonRef = useRef<string>('none');
  const drawnUrlRef = useRef<string>('');
  const drawnCountRef = useRef<number>(0);

  const targetGlobalRef = useRef<number>(1);
  const smoothedGlobalRef = useRef<number>(1);
  const lastUiGlobalRef = useRef<number>(1);
  const windowsRef = useRef<ClipWindow[]>(windows);
  const activeClipRef = useRef<MobileClipId>('00');
  const lastJoinKeyRef = useRef<string>('');
  const lastStackKeyRef = useRef<string>('');
  const isLandscapeRef = useRef<boolean>(false);

  const lockedGeomRef = useRef<LockedGeom>({
    w: 390,
    lvhH: 844,
    svhH: 844,
    dpr: 1,
    coverScale: 844 / FRAME_SRC_H,
  });

  const [activeClipId, setActiveClipId] = useState<MobileClipId>('00');
  const [joinState, setJoinState] = useState<JoinState | null>(null);
  const [stackTrans, setStackTrans] = useState<StackTransition>({
    fadeAlpha: 1,
    windowEase: 1,
    topContentEase: 1,
    botContentEase: 1,
    showFullBleedCrossfade: false,
  });
  const [clipProgress, setClipProgress] = useState<number>(0);
  const [trackProgress, setTrackProgress] = useState<number>(0);
  const [hasDrawnFrame, setHasDrawnFrame] = useState<boolean>(false);
  const [drawnFrameIdx, setDrawnFrameIdx] = useState<number>(1);
  const [headingUnderFade, setHeadingUnderFade] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBreathIn, setIsBreathIn] = useState<boolean>(true);
  useEffect(() => {
    if (!isPlaying) return undefined;
    const timer = window.setInterval(() => setIsBreathIn((prev) => !prev), 12000);
    return () => window.clearInterval(timer);
  }, [isPlaying]);
  // Short phones show the industries in a sideways row: keep the current one in view during playback
  useEffect(() => {
    if (!isPlaying) return;
    const tab = rootRef.current?.querySelector<HTMLElement>('.nv-mob-arch-tab.is-selected');
    const row = tab?.parentElement;
    if (!tab || !row || row.scrollWidth <= row.clientWidth) return;
    const offset = tab.getBoundingClientRect().left - row.getBoundingClientRect().left;
    row.scrollTo({
      left: row.scrollLeft + offset - (row.clientWidth - tab.offsetWidth) / 2,
      behavior: 'smooth',
    });
  }, [isPlaying, selectedIndustry]);

  const [formInView, setFormInView] = useState<boolean>(false);
  const [formFadeOpacity, setFormFadeOpacity] = useState<number>(0);
  const [pastTrackEnd, setPastTrackEnd] = useState<boolean>(false);
  const [nearClosing, setNearClosing] = useState<boolean>(false);
  const [bookBgReady, setBookBgReady] = useState<boolean>(false);
  const [blendHeightPx, setBlendHeightPx] = useState<number>(
    DEFAULT_CAPTION_HEIGHT['00'] + CTA_HEIGHT_PX + CAPTION_CTA_GAP_PX + BLEND_FADE_PX
  );
  const [stageDims, setStageDims] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 390, h: 844 }
  );

  const pushDebugError = useCallback((msg: string) => {
    const clean = msg.slice(0, 140);
    const arr = debugErrorsRef.current;
    arr.push(clean);
    if (arr.length > 5) arr.splice(0, arr.length - 5);
  }, []);

  // Push live telemetry upward for LandingPageView's unified ?mobdebug=1 overlay
  useEffect(() => {
    if (!onDebugTelemetry) return;
    const emit = () => {
      const canvas = canvasRef.current;
      const cw = canvas?.width ?? 0;
      const ch = canvas?.height ?? 0;
      onDebugTelemetry({
        canvasW: cw,
        canvasH: ch,
        canvasPx: cw * ch,
        requested: requestedCountRef.current,
        decoded: decodedCountRef.current,
        failed: failedCountRef.current,
        bitmapOk: bitmapOkCountRef.current,
        imgFallback: imgFallbackCountRef.current,
        clip: activeClipRef.current,
        frame: lastUiGlobalRef.current,
        posterReason: lastPosterReasonRef.current,
        errors: [...debugErrorsRef.current],
      });
    };
    emit();
    const id = window.setInterval(emit, 250);
    return () => window.clearInterval(id);
  }, [onDebugTelemetry]);

  // Locked viewport geometry (ignores height-only changes < 150px for address-bar stability)
  useEffect(() => {
    const stageEl = pinnedStageRef.current;
    const rootEl = rootRef.current;
    if (!stageEl || !rootEl) return;

    const applyLockedGeometry = (force: boolean) => {
      const nextW = Math.max(1, Math.round(window.innerWidth));
      const measuredStageH = Math.max(
        1,
        Math.round(stageEl.getBoundingClientRect().height || window.innerHeight)
      );
      const nextWinH = Math.max(1, Math.round(window.innerHeight));
      const prev = lockedGeomRef.current;

      const widthChanged = Math.abs(nextW - prev.w) >= 2;
      const majorHeightChanged =
        Math.abs(measuredStageH - prev.lvhH) >= HEIGHT_CHANGE_THRESHOLD_PX;
      if (!force && !widthChanged && !majorHeightChanged) return;

      const rawDpr = Math.min(2, window.devicePixelRatio || 1);
      const lvhH = Math.max(measuredStageH, nextWinH);
      const svhH = Math.min(measuredStageH, nextWinH);
      const landscape = nextW > svhH && svhH <= 560;
      let cw = Math.max(1, Math.round(nextW * rawDpr));
      let ch = Math.max(1, Math.round(lvhH * rawDpr));
      if (cw * ch > MAX_CANVAS_AREA_PX) {
        const areaScale = Math.sqrt(MAX_CANVAS_AREA_PX / (cw * ch));
        cw = Math.max(1, Math.floor(cw * areaScale));
        ch = Math.max(1, Math.floor(ch * areaScale));
      }
      const effDpr = cw / nextW;
      const coverScale = Math.max(cw / FRAME_SRC_W, ch / FRAME_SRC_H);

      lockedGeomRef.current = { w: nextW, lvhH, svhH, dpr: effDpr, coverScale };
      isLandscapeRef.current = landscape;

      const canvas = canvasRef.current;
      if (canvas && (canvas.width !== cw || canvas.height !== ch)) {
        canvas.width = cw;
        canvas.height = ch;
      }

      const metrics = computeBookMetrics(nextW, lvhH, landscape);
      rootEl.style.setProperty('--nv-mob-overlay-h', `${svhH}px`);
      rootEl.style.setProperty('--nv-mob-stage-h', `${lvhH}px`);
      rootEl.style.setProperty('--nv-mob-ribbon-right', `${metrics.ribbonRightPx}px`);
      rootEl.style.setProperty('--nv-mob-book-left-inset', `${metrics.leftInsetPx}px`);

      trackRef.current?.setAttribute('data-draw-scale', (coverScale / effDpr).toFixed(6));
      trackRef.current?.setAttribute('data-canvas-size', `${cw}x${ch}`);

      setStageDims((p) => (p.w === nextW && p.h === svhH ? p : { w: nextW, h: svhH }));
      drawnUrlRef.current = '';
    };

    applyLockedGeometry(true);
    const onResize = () => applyLockedGeometry(false);
    const onOrient = () => window.requestAnimationFrame(() => applyLockedGeometry(true));
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onOrient, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onOrient);
    };
  }, []);

  const isCompactLandscape = stageDims.w > stageDims.h && stageDims.h <= 560;
  const bookMetrics = useMemo(
    () => computeBookMetrics(stageDims.w, stageDims.h, isCompactLandscape),
    [stageDims.w, stageDims.h, isCompactLandscape]
  );

  // Measure the active bottom caption block height so the shared blend hugs it precisely
  useEffect(() => {
    const el = activeBottomCaptionRef.current;
    if (!el || activeClipId === '06') return;
    const h = Math.round(el.offsetHeight);
    if (h > 0) {
      captionHeightMapRef.current[activeClipId] = h;
    }
    const bandH = Math.round(activeTopBandRef.current?.offsetHeight ?? 0);
    if (bandH > 0) bandHeightMapRef.current[activeClipId] = bandH;
  }, [activeClipId, selectedRole, selectedIndustry, stillMode, stageDims.w, stageDims.h]);

  // Compute smoothly interpolated shared bottom blend height
  useEffect(() => {
    const getTargetBlend = (id: MobileClipId) => {
      if (id === '06') return CTA_HEIGHT_PX + CAPTION_CTA_GAP_PX;
      const capH = captionHeightMapRef.current[id] ?? DEFAULT_CAPTION_HEIGHT[id];
      return capH + CTA_HEIGHT_PX + CAPTION_CTA_GAP_PX + BLEND_FADE_PX;
    };

    let targetH = getTargetBlend(activeClipId);
    if (activeClipId === '01' || activeClipId === '04') {
      const prevH = joinState ? getTargetBlend(joinState.prevId) : getTargetBlend('00');
      if (stackTrans.windowEase < 1) {
        targetH = lerp(prevH, getTargetBlend(activeClipId), stackTrans.windowEase);
      }
    } else if (joinState) {
      targetH = lerp(
        getTargetBlend(joinState.prevId),
        getTargetBlend(joinState.currId),
        smoothstep(joinState.alpha)
      );
    }

    const rounded = Math.round(targetH);
    setBlendHeightPx((prev) => (Math.abs(prev - rounded) <= 1 ? prev : rounded));
  }, [activeClipId, joinState, stackTrans.windowEase, stillMode, selectedRole, stageDims.w, stageDims.h]);

  useEffect(() => {
    windowsRef.current = windows;
  }, [windows]);

  useEffect(() => {
    const bitmaps = bitmapCacheRef.current;
    return () => {
      for (const entry of bitmaps.values()) closeDecodedFrame(entry);
      bitmaps.clear();
    };
  }, []);

  useEffect(() => {
    const formEl = formSectionRef.current;
    if (!formEl || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        const inView = entries.some((e) => e.isIntersecting);
        setFormInView(inView);
        if (inView) setBookBgReady(true);
      },
      // The form starts rising under the closing shot, so it only counts as in view past the middle of the screen
      { threshold: 0, rootMargin: '0px 0px -49% 0px' }
    );
    obs.observe(formEl);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    document.body.classList.toggle('nv-mob-form-in-view', formInView);
    return () => document.body.classList.remove('nv-mob-form-in-view');
  }, [formInView]);

  const lastRoleRef = useRef<VisitorRole | null>(selectedRole);
  const lastClipRef = useRef<MobileClipId>('00');
  const lastLocalProgressRef = useRef<number>(0);

  useEffect(() => {
    if (lastRoleRef.current === selectedRole) return;
    const prevClip = lastClipRef.current;
    lastRoleRef.current = selectedRole;
    const raf = window.requestAnimationFrame(() => {
      const trackEl = trackRef.current;
      if (!trackEl) return;
      const trackTop = window.scrollY + trackEl.getBoundingClientRect().top;
      const scrollable = Math.max(1, trackEl.offsetHeight - lockedGeomRef.current.svhH);
      let idx = windows.findIndex((w) => w.spec.id === prevClip);
      if (idx < 0 && (prevClip === '02A' || prevClip === '02B')) {
        idx = windows.findIndex((w) => w.spec.id === '02A' || w.spec.id === '02B');
      } else if (idx < 0 && (prevClip === '03A' || prevClip === '03B')) {
        idx = windows.findIndex((w) => w.spec.id === '03A' || w.spec.id === '03B');
      }
      if (idx < 0) idx = Math.min(1, windows.length - 1);
      const win = windows[idx];
      const prog = win.start + (win.end - win.start) * clamp(lastLocalProgressRef.current, 0, 1);
      window.scrollTo({
        top: Math.max(0, Math.round(trackTop + scrollable * clamp(prog, 0, 1))),
        behavior: 'auto',
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [selectedRole, windows]);

  const putBitmap = useCallback((url: string, entry: DecodedFrame) => {
    const cache = bitmapCacheRef.current;
    if (cache.has(url)) {
      const prev = cache.get(url);
      cache.delete(url);
      if (prev && prev !== entry) closeDecodedFrame(prev);
    }
    cache.set(url, entry);
    while (cache.size > MOBILE_MAX_DECODED_BITMAPS) {
      const oldestKey = cache.keys().next().value;
      if (!oldestKey || oldestKey === url) break;
      const oldEntry = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (oldEntry) closeDecodedFrame(oldEntry);
    }
  }, []);

  const ensureBitmap = useCallback(
    (url: string) => {
      if (bitmapCacheRef.current.has(url)) return;
      const blob = blobCacheRef.current.get(url);
      if (!blob || decodingRef.current.has(url)) return;
      decodingRef.current.add(url);
      decodeBlobSafe(blob, (fallbackMsg) => {
        pushDebugError(fallbackMsg);
      })
        .then((entry) => {
          decodedCountRef.current += 1;
          if (entry.decoder === 'bitmap') bitmapOkCountRef.current += 1;
          else imgFallbackCountRef.current += 1;
          putBitmap(url, entry);
        })
        .catch((err) => {
          failedCountRef.current += 1;
          const msg = err instanceof Error ? err.message : String(err);
          pushDebugError(`dec ${url.slice(-16)}: ${msg}`);
          if (drawnCountRef.current === 0) {
            lastPosterReasonRef.current = `decode-error:${msg.slice(0, 40)}`;
          }
        })
        .finally(() => decodingRef.current.delete(url));
    },
    [putBitmap, pushDebugError]
  );

  const pumpFetchQueue = useCallback(() => {
    const pump = () => {
      while (
        activeFetchesRef.current < MOBILE_MAX_CONCURRENT_FETCHES &&
        fetchQueueRef.current.length > 0
      ) {
        const url = fetchQueueRef.current.shift()!;
        if (
          blobCacheRef.current.has(url) ||
          inflightRef.current.has(url) ||
          failedUrlsRef.current.has(url)
        ) {
          continue;
        }
        inflightRef.current.add(url);
        activeFetchesRef.current += 1;
        requestedCountRef.current += 1;
        fetch(url)
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.blob();
          })
          .then((blob) => {
            blobCacheRef.current.set(url, blob);
            ensureBitmap(url);
          })
          .catch((err) => {
            failedUrlsRef.current.add(url);
            failedCountRef.current += 1;
            const msg = err instanceof Error ? err.message : String(err);
            pushDebugError(`fetch ${url.slice(-16)}: ${msg}`);
            if (drawnCountRef.current === 0) {
              lastPosterReasonRef.current = `fetch-error:${msg.slice(0, 40)}`;
            }
          })
          .finally(() => {
            inflightRef.current.delete(url);
            activeFetchesRef.current -= 1;
            pump();
          });
      }
    };
    pump();
  }, [ensureBitmap, pushDebugError]);

  const refreshPrefetchQueue = useCallback(
    (globalFrame: number) => {
      const ws = windowsRef.current;
      const seen = new Set<string>();
      const queue: string[] = [];
      const push = (clipId: MobileClipId, frame: number) => {
        const u = formatMobileFrameUrl(baseUrl, clipId, frame);
        if (!seen.has(u) && !blobCacheRef.current.has(u) && !failedUrlsRef.current.has(u)) {
          seen.add(u);
          queue.push(u);
        }
      };

      if (stillMode) {
        // Reduced motion still mode: fetch ONLY 1 still frame per scene in the active journey
        for (const w of ws) {
          push(w.spec.id, STILL_FRAME_BY_CLIP[w.spec.id]);
        }
        fetchQueueRef.current = queue;
        pumpFetchQueue();
        return;
      }

      const { winIdx, win, localFrame } = resolveWindowByGlobal(ws, globalFrame);
      push(win.spec.id, localFrame);
      for (let d = 1; d <= 12; d += 1) {
        if (localFrame + d <= win.spec.frameCount) push(win.spec.id, localFrame + d);
        if (localFrame - d >= 1) push(win.spec.id, localFrame - d);
      }

      if (winIdx > 0) {
        const prev = ws[winIdx - 1];
        const startPrev = Math.max(1, prev.spec.frameCount - PREV_CLIP_TAIL_KEEP + 1);
        for (let f = prev.spec.frameCount; f >= startPrev; f -= 1) {
          push(prev.spec.id, f);
        }
      }

      for (let d = 13; d <= win.spec.frameCount; d += 1) {
        if (localFrame + d <= win.spec.frameCount) push(win.spec.id, localFrame + d);
        if (localFrame - d >= 1) push(win.spec.id, localFrame - d);
      }

      if (winIdx + 1 < ws.length) {
        const next = ws[winIdx + 1];
        const localProg = (localFrame - 1) / Math.max(1, win.spec.frameCount - 1);
        const cap =
          localProg >= 0.55
            ? next.spec.frameCount
            : Math.min(NEXT_CLIP_PREFETCH_COUNT, next.spec.frameCount);
        for (let f = 1; f <= cap; f += 1) push(next.spec.id, f);
      }

      fetchQueueRef.current = queue;
      pumpFetchQueue();
    },
    [baseUrl, pumpFetchQueue, stillMode]
  );

  // Scroll mapping uses locked svh height so showing/hiding the browser bar causes zero jumps
  useEffect(() => {
    const onScroll = () => {
      const trackEl = trackRef.current;
      if (!trackEl) return;
      const y = window.scrollY;

      const rect = trackEl.getBoundingClientRect();
      const trackTop = y + rect.top;
      const svhH = lockedGeomRef.current.svhH;
      const scrollable = Math.max(1, trackEl.offsetHeight - svhH);
      const rawProg = clamp((y - trackTop) / scrollable, 0, 1);
      setTrackProgress(rawProg);

      const ws = windowsRef.current;
      let winIdx = ws.length - 1;
      for (let i = 0; i < ws.length; i += 1) {
        if (rawProg <= ws[i].end || i === ws.length - 1) {
          winIdx = i;
          break;
        }
      }
      const win = ws[winIdx];
      const localT = clamp((rawProg - win.start) / Math.max(1e-5, win.end - win.start), 0, 1);
      if (stillMode) {
        // Snap target strictly to the scene's still frame (zero camera movement within a scene)
        targetGlobalRef.current = win.globalStart + STILL_FRAME_BY_CLIP[win.spec.id] - 1;
      } else {
        targetGlobalRef.current = win.globalStart + localT * Math.max(0, win.spec.frameCount - 1);
      }

      const formEl = formSectionRef.current;
      const reachedEnd = y >= trackTop + scrollable - 24;
      setPastTrackEnd((prev) => (prev === reachedEnd ? prev : reachedEnd));
      if (formEl) {
        const fr = formEl.getBoundingClientRect();
        if (fr.top < svhH + 900) setBookBgReady(true);
        const headingEl = formEl.querySelector('.nv-book-heading') as HTMLElement | null;
        const anchorTop = headingEl ? headingEl.getBoundingClientRect().top : fr.top + 110;
        const fadeStartY = svhH * 0.8;
        const fadeSpan = Math.max(120, svhH * 0.22);
        const atRest = y >= trackTop + trackEl.offsetHeight - svhH - 8 || anchorTop <= svhH * 0.56;
        const nextOpacity = atRest ? 1 : clamp((fadeStartY - anchorTop) / fadeSpan, 0, 1);
        setFormFadeOpacity((prev) => (Math.abs(prev - nextOpacity) < 0.01 ? prev : nextOpacity));
      }
      if (win.spec.id === '05' || win.spec.id === '06') setNearClosing(true);

      refreshPrefetchQueue(Math.round(targetGlobalRef.current));
    };

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('orientationchange', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('orientationchange', onScroll);
    };
  }, [windows, refreshPrefetchQueue, stillMode]);

  const getBestCachedBitmap = useCallback(
    (
      clipId: MobileClipId,
      localFrame: number,
      frameCount: number
    ): { url: string; bmp: FrameSource } | null => {
      const exactUrl = formatMobileFrameUrl(baseUrl, clipId, localFrame);
      const exactEntry = bitmapCacheRef.current.get(exactUrl);
      if (exactEntry) return { url: exactUrl, bmp: exactEntry.source };
      ensureBitmap(exactUrl);

      if (stillMode) return null;

      for (let d = 1; d <= 16; d += 1) {
        if (localFrame - d >= 1) {
          const u = formatMobileFrameUrl(baseUrl, clipId, localFrame - d);
          const b = bitmapCacheRef.current.get(u);
          if (b) return { url: u, bmp: b.source };
        }
        if (localFrame + d <= frameCount) {
          const u = formatMobileFrameUrl(baseUrl, clipId, localFrame + d);
          const b = bitmapCacheRef.current.get(u);
          if (b) return { url: u, bmp: b.source };
        }
      }
      return null;
    },
    [baseUrl, ensureBitmap, stillMode]
  );

  // When switching stillMode <-> film mode, force immediate redraw
  useEffect(() => {
    drawnUrlRef.current = '';
    lastStackKeyRef.current = '';
    lastJoinKeyRef.current = '';
    refreshPrefetchQueue(Math.round(targetGlobalRef.current));
  }, [stillMode, refreshPrefetchQueue]);

  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      rafId = window.requestAnimationFrame(tick);
      const target = targetGlobalRef.current;
      const current = smoothedGlobalRef.current;
      const diff = target - current;

      if (stillMode || Math.abs(diff) < 0.04) {
        smoothedGlobalRef.current = target;
      } else {
        smoothedGlobalRef.current = current + diff * LERP_FACTOR;
      }

      const displayGlobal = clamp(Math.round(smoothedGlobalRef.current), 1, totalFrames);
      const ws = windowsRef.current;
      const { winIdx, win, localFrame } = resolveWindowByGlobal(ws, displayGlobal);
      const effectiveLocalFrame = stillMode ? STILL_FRAME_BY_CLIP[win.spec.id] : localFrame;
      const localT = (effectiveLocalFrame - 1) / Math.max(1, win.spec.frameCount - 1);
      const prevId = winIdx > 0 ? ws[winIdx - 1].spec.id : null;

      const overlap = stillMode ? 0 : win.spec.overlapPrevFrames;
      const isStackedScene = win.spec.id === '01' || win.spec.id === '04';
      const nextStack = isStackedScene
        ? computeStackTransition(
            effectiveLocalFrame,
            win.spec.frameCount,
            prevId,
            overlap,
            stillMode
          )
        : {
            fadeAlpha: 1,
            windowEase: 1,
            topContentEase: 1,
            botContentEase: 1,
            showFullBleedCrossfade: false,
          };

      const isInJoin = !stillMode && winIdx > 0 && overlap > 0 && localFrame <= overlap;
      const blendAlpha = isStackedScene
        ? nextStack.fadeAlpha
        : isInJoin
          ? clamp((localFrame - 1) / Math.max(1, overlap - 1), 0, 1)
          : 1;
      const nextJoinKey = isInJoin
        ? `${ws[winIdx - 1].spec.id}:${win.spec.id}:${blendAlpha.toFixed(2)}`
        : '';
      const nextStackKey = isStackedScene
        ? `${win.spec.id}:${nextStack.windowEase.toFixed(3)}:${nextStack.topContentEase.toFixed(2)}:${nextStack.botContentEase.toFixed(2)}:${nextStack.fadeAlpha.toFixed(2)}`
        : '';

      if (
        win.spec.id !== activeClipRef.current ||
        Math.abs(displayGlobal - lastUiGlobalRef.current) >= 1 ||
        nextJoinKey !== lastJoinKeyRef.current ||
        nextStackKey !== lastStackKeyRef.current
      ) {
        activeClipRef.current = win.spec.id;
        lastClipRef.current = win.spec.id;
        lastLocalProgressRef.current = localT;
        lastUiGlobalRef.current = displayGlobal;
        lastJoinKeyRef.current = nextJoinKey;
        lastStackKeyRef.current = nextStackKey;
        setActiveClipId(win.spec.id);
        setClipProgress(localT);
        setJoinState(
          isInJoin && prevId ? { prevId, currId: win.spec.id, alpha: blendAlpha } : null
        );
        if (isStackedScene) setStackTrans(nextStack);
      }

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      if (!blendScratchRef.current && typeof document !== 'undefined') {
        blendScratchRef.current = document.createElement('canvas');
      }
      const scratchCanvas = blendScratchRef.current;

      const cw = canvas.width;
      const ch = canvas.height;
      const geom = lockedGeomRef.current;
      const currHit = getBestCachedBitmap(win.spec.id, effectiveLocalFrame, win.spec.frameCount);
      if (!currHit) return;

      // A cross-fade needs the old picture under the new one. If it is not decoded yet, keep what is
      // on screen for a moment instead of flashing to black.
      if (isInJoin && winIdx > 0 && drawnCountRef.current > 0) {
        const prevSpec = ws[winIdx - 1].spec;
        if (!getBestCachedBitmap(prevSpec.id, prevSpec.frameCount, prevSpec.frameCount)) return;
      }

      const drawKey =
        isInJoin || isStackedScene
          ? `${bandHeightMapRef.current[win.spec.id]}:${captionHeightMapRef.current[win.spec.id]}:${currHit.url}:${winIdx}:${effectiveLocalFrame}:${blendAlpha.toFixed(2)}:${nextStack.windowEase.toFixed(3)}:${cw}x${ch}`
          : `${currHit.url}:${win.spec.id}:${stillMode ? 'still' : 'film'}:${cw}x${ch}`;
      if (drawKey === drawnUrlRef.current) return;

      try {
        let activeScale = geom.coverScale;
        let nextUnderFade = 0;
        const headerPx = rootRef.current?.classList.contains('has-role-bar') ? 94 : 56;
        // The first and last scenes have no heading band, only the header
        const bandBottomOf = (id: MobileClipId) =>
          id === '00' || id === '06' ? headerPx : (bandHeightMapRef.current[id] ?? headerPx + 90);
        // While a heading band is still fading in, the picture keeps its own soft top edge
        const bandBottomPx = lerp(headerPx, bandBottomOf(win.spec.id), nextStack.topContentEase);

        // Where scenes 01 and 04 sit between their heading and their caption
        const getStackLayout = (id: MobileClipId) => {
          const capH = captionHeightMapRef.current[id] ?? DEFAULT_CAPTION_HEIGHT[id];
          const isShortPhone = geom.svhH <= 700;
          const extraClearPx = id === '01' ? 4 : isShortPhone ? 6 : 18;
          const safeBotPx = geom.svhH - (capH + CTA_HEIGHT_PX + CAPTION_CTA_GAP_PX + extraClearPx);
          const ratio = id === '01' ? 0.768 : 0.78;
          const targetScale = cw / FRAME_SRC_W;
          const drawH = FRAME_SRC_H * targetScale;
          const maxLiftPx = Math.round(drawH * (ratio >= 0.782 ? 0.08 : 0.27));
          let dy = clamp(safeBotPx * geom.dpr - ratio * drawH, -maxLiftPx, 0);
          // Faces always win: the heads never slide under the heading, the lower page fades out instead
          if (id === '01') {
            dy = Math.min(0, Math.max(dy, bandBottomOf('01') * geom.dpr - SCENE_01_HEADROOM_SRC_Y * targetScale));
          }
          return { dy, ratio };
        };

        // The outgoing scene keeps exactly the position it had, so nothing jumps during a cross-fade
        const drawPrevStacked = (id: MobileClipId, frame: number, bmp: FrameSource) => {
          const layout = getStackLayout(id);
          const scale = cw / FRAME_SRC_W;
          const handoff = computeTopFadeHandoff(id, frame, layout.dy, scale, geom.dpr, bandBottomOf(id));
          drawFrameSoftFramed(
            ctx, bmp, cw, ch, geom.coverScale, 0.5, 0.5, layout.dy, 1, 1, id, frame, handoff.canvasGradScale
          );
          return handoff.underFade;
        };

        const predictSoftFramedPose = (
          fullScale: number,
          fullFocalY: number,
          targetDy: number,
          windowEase: number
        ) => {
          const fullDy = (ch - FRAME_SRC_H * fullScale) * fullFocalY;
          const targetScale = cw / FRAME_SRC_W;
          return {
            scale: lerp(fullScale, targetScale, windowEase),
            dy: lerp(fullDy, targetDy, windowEase),
          };
        };

        ctx.fillStyle = '#08111f';
        ctx.fillRect(0, 0, cw, ch);

        if (isStackedScene && !isLandscapeRef.current) {
          const { dy: targetDy } = getStackLayout(win.spec.id);

          const currPose = predictSoftFramedPose(
            geom.coverScale,
            win.spec.focalY,
            targetDy,
            isInJoin && prevId === '01' ? 1 : nextStack.windowEase
          );
          const currHandoff = computeTopFadeHandoff(
            win.spec.id,
            effectiveLocalFrame,
            currPose.dy,
            currPose.scale,
            geom.dpr,
            bandBottomPx
          );
          nextUnderFade = currHandoff.underFade;
          const currGradScale = currHandoff.canvasGradScale;

          if (isInJoin && winIdx > 0 && nextStack.showFullBleedCrossfade) {
            const prev = ws[winIdx - 1];
            const prevHit = getBestCachedBitmap(
              prev.spec.id,
              prev.spec.frameCount,
              prev.spec.frameCount
            );
            if (prevHit) {
              const prevDy = (ch - FRAME_SRC_H * geom.coverScale) * prev.spec.focalY;
              const prevHandoff = computeTopFadeHandoff(
                prev.spec.id,
                prev.spec.frameCount,
                prevDy,
                geom.coverScale,
                geom.dpr,
                bandBottomOf(prev.spec.id)
              );
              nextUnderFade = lerp(prevHandoff.underFade, nextUnderFade, nextStack.fadeAlpha);
              drawBitmapCover(
                ctx,
                prevHit.bmp,
                cw,
                ch,
                geom.coverScale,
                prev.spec.focalX,
                prev.spec.focalY,
                1,
                prev.spec.id,
                prev.spec.frameCount,
                prevHandoff.canvasGradScale
              );
            }
            const res = drawFrameSoftFramed(
              ctx,
              currHit.bmp,
              cw,
              ch,
              geom.coverScale,
              win.spec.focalX,
              win.spec.focalY,
              targetDy,
              nextStack.windowEase,
              nextStack.fadeAlpha,
              win.spec.id,
              effectiveLocalFrame,
              currGradScale,
              scratchCanvas
            );
            activeScale = res.scale;
          } else if (isInJoin && winIdx > 0 && prevId === '01') {
            const prev = ws[winIdx - 1];
            const prevHit = getBestCachedBitmap(
              prev.spec.id,
              prev.spec.frameCount,
              prev.spec.frameCount
            );
            if (prevHit) {
              nextUnderFade = lerp(
                drawPrevStacked(prev.spec.id, prev.spec.frameCount, prevHit.bmp),
                nextUnderFade,
                nextStack.fadeAlpha
              );
            }
            const res = drawFrameSoftFramed(
              ctx,
              currHit.bmp,
              cw,
              ch,
              geom.coverScale,
              win.spec.focalX,
              win.spec.focalY,
              targetDy,
              1,
              nextStack.fadeAlpha,
              win.spec.id,
              effectiveLocalFrame,
              currGradScale,
              scratchCanvas
            );
            activeScale = res.scale;
          } else {
            const res = drawFrameSoftFramed(
              ctx,
              currHit.bmp,
              cw,
              ch,
              geom.coverScale,
              win.spec.focalX,
              win.spec.focalY,
              targetDy,
              nextStack.windowEase,
              1,
              win.spec.id,
              effectiveLocalFrame,
              currGradScale
            );
            activeScale = res.scale;
          }
        } else if (isLandscapeRef.current) {
          activeScale = drawBitmapContain(ctx, currHit.bmp, cw, ch, 0, 0, cw * 0.44, ch, 1);
        } else if (isInJoin && winIdx > 0) {
          const prev = ws[winIdx - 1];
          const prevHit = getBestCachedBitmap(
            prev.spec.id,
            prev.spec.frameCount,
            prev.spec.frameCount
          );
          let prevUnderFade: number | null = null;
          if (prevHit && (prev.spec.id === '01' || prev.spec.id === '04')) {
            prevUnderFade = drawPrevStacked(prev.spec.id, prev.spec.frameCount, prevHit.bmp);
          } else if (prevHit) {
            const prevDy = (ch - FRAME_SRC_H * geom.coverScale) * prev.spec.focalY;
            const prevHandoff = computeTopFadeHandoff(
              prev.spec.id,
              prev.spec.frameCount,
              prevDy,
              geom.coverScale,
              geom.dpr,
              bandBottomOf(prev.spec.id)
            );
            prevUnderFade = prevHandoff.underFade;
            drawBitmapCover(
              ctx,
              prevHit.bmp,
              cw,
              ch,
              geom.coverScale,
              prev.spec.focalX,
              prev.spec.focalY,
              1,
              prev.spec.id,
              prev.spec.frameCount,
              prevHandoff.canvasGradScale
            );
          }
          const currDy = (ch - FRAME_SRC_H * geom.coverScale) * win.spec.focalY;
          const currHandoff = computeTopFadeHandoff(
            win.spec.id,
            effectiveLocalFrame,
            currDy,
            geom.coverScale,
            geom.dpr,
            bandBottomPx
          );
          nextUnderFade = lerp(prevUnderFade ?? currHandoff.underFade, currHandoff.underFade, blendAlpha);
          drawBitmapCover(
            ctx,
            currHit.bmp,
            cw,
            ch,
            geom.coverScale,
            win.spec.focalX,
            win.spec.focalY,
            blendAlpha,
            win.spec.id,
            effectiveLocalFrame,
            currHandoff.canvasGradScale,
            scratchCanvas
          );
        } else {
          const currDy = (ch - FRAME_SRC_H * geom.coverScale) * win.spec.focalY;
          const currHandoff = computeTopFadeHandoff(
            win.spec.id,
            effectiveLocalFrame,
            currDy,
            geom.coverScale,
            geom.dpr,
            bandBottomPx
          );
          nextUnderFade = currHandoff.underFade;
          drawBitmapCover(
            ctx,
            currHit.bmp,
            cw,
            ch,
            geom.coverScale,
            win.spec.focalX,
            win.spec.focalY,
            1,
            win.spec.id,
            effectiveLocalFrame,
            currHandoff.canvasGradScale
          );
        }

        const ufRounded = win.spec.id === '00' || win.spec.id === '06' ? 0 : Number(nextUnderFade.toFixed(3));
        setHeadingUnderFade((prev) => (Math.abs(prev - ufRounded) < 0.01 ? prev : ufRounded));

        drawnUrlRef.current = drawKey;
        drawnCountRef.current += 1;
        setDrawnFrameIdx(displayGlobal);
        if (!hasDrawnFrame) setHasDrawnFrame(true);
        const trackEl = trackRef.current;
        if (trackEl) {
          trackEl.setAttribute('data-drawn-frames', String(drawnCountRef.current));
          trackEl.setAttribute('data-draw-scale', (activeScale / geom.dpr).toFixed(6));
          trackEl.setAttribute('data-under-fade', ufRounded.toFixed(3));
          trackEl.setAttribute(
            'data-stack-ease',
            isStackedScene ? nextStack.windowEase.toFixed(3) : 'na'
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        pushDebugError(`draw: ${msg}`);
        if (drawnCountRef.current === 0) {
          lastPosterReasonRef.current = `draw-error:${msg.slice(0, 40)}`;
        }
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [stillMode, totalFrames, getBestCachedBitmap, hasDrawnFrame, pushDebugError]);

  useEffect(() => {
    refreshPrefetchQueue(1);
  }, [refreshPrefetchQueue]);

  const jumpToTarget = useCallback(
    (targetId: string) => {
      if (targetId === 'request-conversation' || targetId === 'your-page') {
        const formEl = formSectionRef.current;
        if (formEl) {
          setBookBgReady(true);
          formEl.scrollIntoView({ behavior: stillMode ? 'auto' : 'smooth', block: 'start' });
          window.setTimeout(
            () => closingHeadingRef.current?.focus({ preventScroll: true }),
            stillMode ? 20 : 480
          );
        }
        return;
      }

      const trackEl = trackRef.current;
      if (!trackEl) return;
      const trackTop = window.scrollY + trackEl.getBoundingClientRect().top;
      const scrollable = Math.max(1, trackEl.offsetHeight - lockedGeomRef.current.svhH);

      let targetProg = 0;
      if (targetId === 'hero-scene' || targetId === 'entrance') {
        targetProg = 0;
      } else if (
        targetId === 'opening-question' ||
        targetId === 'conversation' ||
        targetId === 'industries'
      ) {
        const idx = windows.findIndex((w) => w.spec.id === '01');
        if (idx >= 0) {
          targetProg =
            windows[idx].start +
            (windows[idx].end - windows[idx].start) * (targetId === 'industries' ? 0.62 : 0.58);
        }
      } else if (targetId === 'how-it-works') {
        const idx = windows.findIndex((w) => w.spec.id === '02A' || w.spec.id === '02B');
        if (idx >= 0) {
          targetProg = windows[idx].start + (windows[idx].end - windows[idx].start) * 0.2;
        } else {
          const oneIdx = windows.findIndex((w) => w.spec.id === '01');
          targetProg =
            oneIdx >= 0
              ? windows[oneIdx].start + (windows[oneIdx].end - windows[oneIdx].start) * 0.58
              : 0;
        }
      } else if (targetId === 'confidentiality') {
        const idx = windows.findIndex((w) => w.spec.id === '04');
        if (idx >= 0) {
          targetProg = windows[idx].start + (windows[idx].end - windows[idx].start) * 0.5;
        }
      }

      window.scrollTo({
        top: Math.max(0, Math.round(trackTop + scrollable * clamp(targetProg, 0, 1))),
        behavior: stillMode ? 'auto' : 'smooth',
      });
    },
    [windows, stillMode, closingHeadingRef]
  );

  useEffect(() => {
    onJumpReady?.(jumpToTarget);
  }, [onJumpReady, jumpToTarget]);

  const activeIndustryObj =
    LANDING_INDUSTRIES.items.find((i) => i.key === selectedIndustry) || LANDING_INDUSTRIES.items[0];
  const howRoleCopy =
    selectedRole === 'FOUNDER'
      ? LANDING_HOW_IT_WORKS.founder
      : selectedRole === 'INVESTOR'
        ? LANDING_HOW_IT_WORKS.investor
        : null;
  const disclosureCopy =
    selectedRole === 'FOUNDER'
      ? LANDING_DISCLOSURE_COPY.founder
      : selectedRole === 'INVESTOR'
        ? LANDING_DISCLOSURE_COPY.investor
        : LANDING_DISCLOSURE_COPY.neutral;
  const openingRoleCopy =
    selectedRole === 'FOUNDER'
      ? LANDING_OPENING_COPY.founder
      : selectedRole === 'INVESTOR'
        ? LANDING_OPENING_COPY.investor
        : null;

  const showClosingFinalStill =
    (activeClipId === '06' && (stillMode || clipProgress >= 0.94)) || pastTrackEnd || formInView;
  const showRoleBarPadding = selectedRole !== null;
  const effectiveFormOpacity = showClosingFinalStill ? formFadeOpacity : 0;

  // Shared bottom blend opacity: persistent across 00..05, fades smoothly out in Scene 06 before paper arrives
  const sharedBlendOpacity =
    formInView || pastTrackEnd
      ? 0
      : activeClipId === '06'
        ? clamp(1 - clipProgress / 0.28, 0, 1)
        : 1;

  // Pictures cross-fade, words do not: the old text leaves before the new text arrives, so they never overlap
  const textOut = joinState ? clamp(1 - joinState.alpha * 2.1, 0, 1) : 0;
  const textIn = joinState ? clamp((joinState.alpha - 0.45) / 0.4, 0, 1) : 1;
  const isSameHeading =
    joinState !== null && joinState.prevId.startsWith('02') && activeClipId.startsWith('03');

  // Every playback begins with the first industry, not the last one the visitor saw
  const startIndustries = useCallback(
    () => onSelectIndustry(LANDING_INDUSTRIES.items[0].key),
    [onSelectIndustry]
  );

  // Play the story: same playback as desktop, on the phone film's own timeline
  const autoplayWaypoints = useMemo<TimelineWaypoint[]>(() => {
    const points = windows.flatMap((w) => [
      { progress: w.start, globalFrame: w.globalStart },
      { progress: w.end, globalFrame: w.globalEnd },
    ]);
    // The last stretch brings the form up to the header at a calm speed
    points.push({ progress: 1.2, globalFrame: totalFrames + 130 });
    return points;
  }, [windows, totalFrames]);

  const autoplayStops = useMemo<AutoplayStop[]>(() => {
    const at = (id: string, t: number) => {
      const w = windows.find((win) => win.spec.id.startsWith(id));
      return w ? w.start + (w.end - w.start) * t : null;
    };
    const items = LANDING_INDUSTRIES.items;
    const tourIndustries = (t: number) =>
      onSelectIndustry(items[Math.min(items.length - 1, Math.floor(t * items.length))].key);
    // The form page already has room for the header, so its top goes to the top of the screen
    const formProgress = 1 + 0.4 / Math.max(1, totalTrackSvh / 100 - 1);
    const list: Array<[number | null, number, ((t: number) => void)?]> = [
      [at('01', 0.56), 5000],
      [at('01', 0.74), 12000, tourIndustries],
      [at('02', 0.6), 5000],
      [at('03', 0.6), 6000],
      [at('04', 0.6), 9000],
      [at('05', 0.55), 2500],
      [formProgress, 0],
    ];
    return list.flatMap(([progress, hold, onHold]) =>
      progress === null ? [] : [{ progress, hold, onHold }]
    );
  }, [windows, totalTrackSvh, onSelectIndustry]);

  const topScrimOpacity = activeClipId === '00' && !formInView ? 1 : 0;
  const showFallbackPoster = !hasDrawnFrame && activeClipId !== '06';
  const posterSrc =
    activeClipId === '06'
      ? `${baseUrl}/scene-mobile/06-last.png`
      : `${baseUrl}/scene-mobile/00-first.png`;

  const handleIndustryKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const items = LANDING_INDUSTRIES.items;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSelectIndustry(items[(idx + 1) % items.length].key);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSelectIndustry(items[(idx - 1 + items.length) % items.length].key);
    }
  };

  // Top locked caption overlay (per scene)
  const renderSceneOverlay = (clipId: MobileClipId, opacity: number, isExiting: boolean) => {
    const pointerStyle: React.CSSProperties = {
      opacity,
      pointerEvents: isExiting ? 'none' : undefined,
    };
    const key = isExiting ? `exit-${clipId}` : `curr-${clipId}`;

    if (clipId === '00') {
      return (
        <div
          key={key}
          id={isExiting ? undefined : 'hero-scene'}
          className="nv-mob-scene-hero"
          style={pointerStyle}
        >
          <div className="nv-mob-hero-top">
            <h1 className="nv-mob-hero-headline">
              <span className="nv-mob-hero-lead">{LANDING_HERO_COPY.headlineLead}</span>
              <em className="nv-mob-hero-italic">{LANDING_HERO_COPY.headlineItalic}</em>
            </h1>
            <p className="nv-mob-hero-subhead">{LANDING_HERO_COPY.subheadline}</p>
            <p className="nv-mob-hero-method">{LANDING_HERO_COPY.methodLine}</p>
          </div>
        </div>
      );
    }

    if (clipId === '01') {
      const we = isExiting || isCompactLandscape || stillMode ? 1 : stackTrans.windowEase;
      const tce = isExiting || isCompactLandscape || stillMode ? 1 : stackTrans.topContentEase;
      const topBandStyle: React.CSSProperties = isCompactLandscape
        ? {}
        : {
            opacity: we,
            pointerEvents: tce > 0.2 && !isExiting ? 'auto' : 'none',
          };
      const topContentStyle: React.CSSProperties = {
        opacity: tce,
        pointerEvents: tce > 0.2 && !isExiting ? 'auto' : 'none',
      };

      return (
        <div
          key={key}
          id={isExiting ? undefined : 'opening-question'}
          className="nv-mob-scene-stack"
          style={isExiting ? pointerStyle : { opacity: 1, pointerEvents: 'none' }}
        >
          <div
            ref={isExiting ? undefined : (el) => {
              scene01TopRef.current = el;
              activeTopBandRef.current = el;
            }}
            className={`nv-mob-stack-top ${headingUnderFade > 0.01 ? 'has-under-fade' : ''}`}
            style={{
              ...topBandStyle,
              '--nv-mob-under-fade-opacity': String(headingUnderFade),
            } as React.CSSProperties}
          >
            <div className="nv-mob-top-band" style={topContentStyle}>
              <span className="nv-mob-eyebrow">
                {openingRoleCopy ? openingRoleCopy.eyebrow : LANDING_OPENING_COPY.chooseViewLabel}
              </span>
              <h2 className="nv-mob-heading-sm">
                {openingRoleCopy
                  ? openingRoleCopy.heading
                  : LANDING_OPENING_COPY.neutral.heading}
              </h2>
              {openingRoleCopy && (
                <p className="nv-mob-opening-body">{openingRoleCopy.paragraphs[0]}</p>
              )}
              {selectedRole === null && (
                <div
                  className="nv-mob-role-row"
                  role="group"
                  aria-label={LANDING_OPENING_COPY.chooseViewLabel}
                >
                  <button
                    type="button"
                    aria-pressed={false}
                    className="nv-mob-role-btn"
                    onClick={() => onSelectRole('FOUNDER', 'opening')}
                  >
                    {LANDING_OPENING_COPY.founderOption}
                  </button>
                  <button
                    type="button"
                    aria-pressed={false}
                    className="nv-mob-role-btn"
                    onClick={() => onSelectRole('INVESTOR', 'opening')}
                  >
                    {LANDING_OPENING_COPY.investorOption}
                  </button>
                  <button
                    type="button"
                    aria-pressed={true}
                    className="nv-mob-role-link is-active"
                    onClick={() => onSelectRole(null, 'opening')}
                  >
                    {LANDING_OPENING_COPY.notSureOption}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    if ((clipId === '02A' || clipId === '02B') && howRoleCopy) {
      return (
        <div
          key={key}
          id={isExiting ? undefined : 'how-it-works'}
          className="nv-mob-scene-stack"
          style={pointerStyle}
        >
          <div
            ref={isExiting ? undefined : activeTopBandRef}
            className={`nv-mob-stack-top ${headingUnderFade > 0.01 ? 'has-under-fade' : ''}`}
            style={{ '--nv-mob-under-fade-opacity': String(headingUnderFade) } as React.CSSProperties}
          >
            <div className="nv-mob-top-band">
              <span className="nv-mob-eyebrow">{howRoleCopy.label ?? howRoleCopy.eyebrow}</span>
              <h2 className="nv-mob-heading-sm">{howRoleCopy.heading}</h2>
            </div>
          </div>
        </div>
      );
    }

    if ((clipId === '03A' || clipId === '03B') && howRoleCopy) {
      return (
        <div
          key={key}
          id={isExiting ? undefined : 'how-it-works-detail'}
          className="nv-mob-scene-stack"
          style={pointerStyle}
        >
          <div
            ref={isExiting ? undefined : activeTopBandRef}
            className={`nv-mob-stack-top ${headingUnderFade > 0.01 ? 'has-under-fade' : ''}`}
            style={{ '--nv-mob-under-fade-opacity': String(headingUnderFade) } as React.CSSProperties}
          >
            <div className="nv-mob-top-band">
              <span className="nv-mob-eyebrow">{howRoleCopy.eyebrow}</span>
              <h2 className="nv-mob-heading-sm">{howRoleCopy.heading}</h2>
            </div>
          </div>
        </div>
      );
    }

    if (clipId === '04') {
      const we = isExiting || isCompactLandscape || stillMode ? 1 : stackTrans.windowEase;
      const tce = isExiting || isCompactLandscape || stillMode ? 1 : stackTrans.topContentEase;
      const topBandStyle: React.CSSProperties = isCompactLandscape
        ? {}
        : {
            opacity: we,
            pointerEvents: tce > 0.2 && !isExiting ? 'auto' : 'none',
          };
      const topContentStyle: React.CSSProperties = {
        opacity: tce,
        pointerEvents: tce > 0.2 && !isExiting ? 'auto' : 'none',
      };

      return (
        <div
          key={key}
          id={isExiting ? undefined : 'confidentiality'}
          className="nv-mob-scene-stack"
          style={isExiting ? pointerStyle : { opacity: 1, pointerEvents: 'none' }}
        >
          <div
            ref={isExiting ? undefined : activeTopBandRef}
            className={`nv-mob-stack-top ${headingUnderFade > 0.01 ? 'has-under-fade' : ''}`}
            style={{
              ...topBandStyle,
              '--nv-mob-under-fade-opacity': String(headingUnderFade),
            } as React.CSSProperties}
          >
            <div className="nv-mob-top-band" style={topContentStyle}>
              <span className="nv-mob-eyebrow">{disclosureCopy.eyebrow}</span>
              <h2 className="nv-mob-heading-sm">{disclosureCopy.heading}</h2>
            </div>
          </div>
        </div>
      );
    }

    if (clipId === '05') {
      return (
        <div
          key={key}
          id={isExiting ? undefined : 'mutual-interest'}
          className="nv-mob-scene-stack"
          style={pointerStyle}
        >
          <div
            ref={isExiting ? undefined : activeTopBandRef}
            className={`nv-mob-stack-top ${headingUnderFade > 0.01 ? 'has-under-fade' : ''}`}
            style={{ '--nv-mob-under-fade-opacity': String(headingUnderFade) } as React.CSSProperties}
          >
            <div className="nv-mob-top-band">
              <span className="nv-mob-eyebrow">{LANDING_HERO_COPY.brand}</span>
              <h2 className="nv-mob-heading-sm">When both sides are ready.</h2>
            </div>
          </div>
        </div>
      );
    }

    return null;
  };

  // ALL bottom blocks (00, 01, 02A/02B, 03A/03B, 04, 05) share the single persistent bottom blend layer (z-index: 60)
  const renderFixedBottomCaption = (clipId: MobileClipId, opacity: number, isExiting: boolean) => {
    const key = isExiting ? `exit-bot-${clipId}` : `curr-bot-${clipId}`;

    if (clipId === '00') {
      // Stay until the next scene is close: the hero text does not change, so the visitor needs to know there is more
      const cueHidden = !stillMode && (isPlaying || isExiting || clipProgress > 0.7);
      const isTouch = window.matchMedia?.('(pointer: coarse)').matches ?? true;
      return (
        <div
          key={key}
          ref={isExiting ? undefined : activeBottomCaptionRef}
          className={`nv-mob-fixed-bottom-caption is-hero-bottom ${cueHidden && !stillMode ? 'is-hidden' : ''}`}
          data-caption-clip="00"
          style={{
            opacity: isExiting ? opacity : 1,
            pointerEvents: isExiting ? 'none' : undefined,
          }}
        >
          <div className="nv-mob-hero-bottom-inner">
            {stillMode && onRequestPlayFilm && (
              <button
                type="button"
                className="nv-mob-play-film-btn"
                onClick={onRequestPlayFilm}
              >
                Play the film
              </button>
            )}
            <div
              className={`nv-mob-hero-scroll-cue-inline ${cueHidden ? 'is-hidden' : ''}`}
              aria-hidden={cueHidden || isExiting}
            >
              <span className="nv-mob-swipe-arrow" aria-hidden="true">
                {isTouch ? '\u2191' : '\u2193'}
              </span>
              <span>{isTouch ? LANDING_HERO_COPY.swipeCue : LANDING_HERO_COPY.scrollCue}</span>
            </div>
          </div>
        </div>
      );
    }

    if (clipId === '01') {
      const bce = isExiting || isCompactLandscape || stillMode ? opacity : stackTrans.botContentEase;
      return (
        <div
          key={key}
          ref={isExiting ? undefined : activeBottomCaptionRef}
          id={isExiting ? undefined : 'industries'}
          className="nv-mob-fixed-bottom-caption is-industries-caption"
          data-caption-clip="01"
          style={{
            opacity: bce,
            pointerEvents: bce > 0.5 && !isExiting ? 'auto' : 'none',
          }}
        >
          <div className="nv-mob-bottom-band nv-mob-industries">
            <div
              ref={isExiting ? showSelectedTab : undefined}
              className="nv-mob-arch-tabs"
              role="tablist"
              aria-label={LANDING_INDUSTRIES.tablistLabel}
            >
              {LANDING_INDUSTRIES.items.map((item, idx) => {
                const active = selectedIndustry === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`nv-mob-arch-tab ${active ? 'is-selected' : ''}`}
                    onClick={() => onSelectIndustry(item.key)}
                    onKeyDown={(e) => handleIndustryKeyDown(e, idx)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
            <div
              className="nv-mob-arch-detail"
              role="tabpanel"
              aria-label={activeIndustryObj.label}
            >
              <p className="nv-mob-arch-example">{activeIndustryObj.example}</p>
              <p className="nv-mob-arch-q">
                {selectedRole === 'INVESTOR'
                  ? activeIndustryObj.investorQuestion
                  : activeIndustryObj.founderQuestion}
              </p>
              <p className="nv-mob-arch-note">{LANDING_INDUSTRIES.disclaimer}</p>
            </div>
          </div>
        </div>
      );
    }

    if ((clipId === '02A' || clipId === '02B') && howRoleCopy) {
      return (
        <div
          key={key}
          ref={isExiting ? undefined : activeBottomCaptionRef}
          className="nv-mob-fixed-bottom-caption"
          data-caption-clip={clipId}
          style={{ opacity, pointerEvents: 'none' }}
        >
          <div className="nv-mob-bottom-band">
            <ol className="nv-mob-steps">
              {howRoleCopy.steps.slice(0, 2).map((step) => (
                <li key={step.number} className="nv-mob-step-item">
                  <span className="nv-mob-step-num" aria-hidden="true">
                    {step.number}
                  </span>
                  <div>
                    <h3 className="nv-mob-step-title">{step.title}</h3>
                    <p className="nv-mob-step-body">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      );
    }

    if ((clipId === '03A' || clipId === '03B') && howRoleCopy) {
      return (
        <div
          key={key}
          ref={isExiting ? undefined : activeBottomCaptionRef}
          className="nv-mob-fixed-bottom-caption"
          data-caption-clip={clipId}
          style={{ opacity, pointerEvents: 'none' }}
        >
          <div className="nv-mob-bottom-band">
            <ol className="nv-mob-steps">
              {howRoleCopy.steps.slice(2, 4).map((step) => (
                <li key={step.number} className="nv-mob-step-item">
                  <span className="nv-mob-step-num" aria-hidden="true">
                    {step.number}
                  </span>
                  <div>
                    <h3 className="nv-mob-step-title">{step.title}</h3>
                    <p className="nv-mob-step-body">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      );
    }

    if (clipId === '04') {
      const bce = isExiting || isCompactLandscape || stillMode ? opacity : stackTrans.botContentEase;
      return (
        <div
          key={key}
          ref={isExiting ? undefined : activeBottomCaptionRef}
          className="nv-mob-fixed-bottom-caption is-stages-caption"
          data-caption-clip="04"
          style={{
            opacity: bce,
            pointerEvents: 'none',
          }}
        >
          <div className="nv-mob-bottom-band">
            <ol className="nv-mob-stages">
              {disclosureCopy.stages.map((stage) => (
                <li key={stage.number} className="nv-mob-stage-item">
                  <span className="nv-mob-step-num" aria-hidden="true">
                    {stage.number}
                  </span>
                  <div>
                    <h3 className="nv-mob-stage-title">{stage.title}</h3>
                    <p className="nv-mob-stage-body">{stage.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="nv-mob-trust">{disclosureCopy.trustStatement}</p>
            {disclosureCopy.trustNote && (
              <p className="nv-mob-trust-note">{disclosureCopy.trustNote}</p>
            )}
          </div>
        </div>
      );
    }

    if (clipId === '05') {
      return (
        <div
          key={key}
          ref={isExiting ? undefined : activeBottomCaptionRef}
          className="nv-mob-fixed-bottom-caption"
          data-caption-clip="05"
          style={{ opacity, pointerEvents: 'none' }}
        >
          <div className="nv-mob-bottom-band">
            <p className="nv-mob-mutual-body">You decide whether to continue the conversation.</p>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div
      ref={rootRef}
      className={`nv-mob-root ${showRoleBarPadding ? 'has-role-bar' : ''} ${isCompactLandscape ? 'is-landscape' : ''} ${stillMode ? 'is-still-mode' : ''} ${isPlaying ? 'is-playing' : ''} ${isPlaying && isBreathIn && activeClipId !== '05' && activeClipId !== '06' ? 'is-breath-in' : ''}`.trim()}
      style={
        {
          '--nv-mob-ribbon-right': `${bookMetrics.ribbonRightPx}px`,
          '--nv-mob-book-left-inset': `${bookMetrics.leftInsetPx}px`,
          '--nv-mob-blend-h': `${blendHeightPx}px`,
        } as React.CSSProperties
      }
    >
      {/* SINGLE pinned 100lvh visual layer — bottom sliver sits under browser bar when shown */}
      <div ref={pinnedStageRef} className="nv-mob-stage-pinned" aria-hidden="true">
        <div className="nv-mob-media-layer">
          {(activeClipId === '00' || showFallbackPoster) && (
            <img
              src={posterSrc}
              alt=""
              className={`nv-mob-poster ${hasDrawnFrame ? 'is-under' : ''}`}
              loading="eager"
              decoding="async"
              fetchPriority="high"
            />
          )}

          <canvas ref={canvasRef} className="nv-mob-canvas" aria-hidden="true" />

          {(nearClosing || bookBgReady || showClosingFinalStill) && (
            <>
              <img
                src={`${baseUrl}/scene-mobile/06-last.png`}
                alt=""
                className={`nv-mob-closing-still ${showClosingFinalStill ? 'is-visible' : ''}`}
                loading="eager"
                decoding="async"
              />
              <div
                className={`nv-mob-book-parchment ${showClosingFinalStill ? 'is-visible' : ''}`}
              />
            </>
          )}

          {topScrimOpacity > 0.01 && (
            <div
              className="nv-mob-scrim-top"
              style={{ opacity: Number(topScrimOpacity.toFixed(3)) }}
            />
          )}
        </div>

        {/* Locked top-anchored 100svh caption layer */}
        <div ref={overlayLayerRef} className="nv-mob-overlay-layer">
          {!formInView && (
            <>
              {joinState &&
                joinState.prevId !== '06' &&
                !isSameHeading &&
                renderSceneOverlay(joinState.prevId, textOut, true)}
              {renderSceneOverlay(activeClipId, isSameHeading ? 1 : textIn, false)}
            </>
          )}
        </div>

        <div className="nv-mob-progress-line" aria-hidden="true">
          <span style={{ transform: `scaleX(${trackProgress.toFixed(4)})` }} />
        </div>
      </div>

      {/* Stable svh scroll track driving scenes 00..06 */}
      <div
        ref={trackRef}
        className="nv-mob-track"
        style={{ height: `${totalTrackSvh}svh` }}
        data-active-clip={activeClipId}
        data-drawn-frame-idx={drawnFrameIdx}
        data-drawn-frames={0}
        data-draw-scale="0"
        data-stack-ease="na"
        data-still-mode={stillMode ? 'true' : 'false'}
        data-role={selectedRole ?? 'NEUTRAL'}
      />

      {/* Form comes to rest with heading right under header; stops cleanly at last line (+24px + safe area) */}
      <section
        id="request-conversation"
        ref={formSectionRef}
        className="nv-mob-book-section"
        aria-labelledby="request-conversation-editorial-heading"
      >
        <div
          className="nv-mob-book-inner"
          style={{
            opacity: effectiveFormOpacity,
            pointerEvents: effectiveFormOpacity > 0.05 ? 'auto' : 'none',
          }}
        >
          <ClosingEnquirySection
            selectedRole={selectedRole}
            onChangeRole={(role) => onSelectRole(role, 'contact-form')}
            draft={formDraft}
            onChangeDraft={onChangeDraft}
            variant="book-editorial"
            stageDims={stageDims}
            baseUrl={baseUrl}
            isInteractive={true}
            isSettled={true}
            reducedMotion={stillMode}
            hideBookBanner={true}
            headingRef={closingHeadingRef}
            founderRoleRef={formFounderBtnRef}
            investorRoleRef={formInvestorBtnRef}
          />
        </div>
      </section>

      {!stillMode && !isCompactLandscape && (
        <StoryAutoplay
          trackRef={trackRef}
          waypoints={autoplayWaypoints}
          stops={autoplayStops}
          versionKey={selectedRole ?? 'NEUTRAL'}
          isHero={activeClipId === '00' && clipProgress < 0.7}
          isHidden={formInView || pastTrackEnd}
          playLabel={LANDING_HERO_COPY.playStory}
          pauseLabel={LANDING_HERO_COPY.pauseStory}
          onStart={startIndustries}
          onPlayingChange={setIsPlaying}
        />
      )}

      {/* ONE PERSISTENT SHARED BOTTOM BLEND across scenes 00–05; fades smoothly out in Scene 06 */}
      <div
        className="nv-mob-shared-bottom-blend"
        data-testid="shared-bottom-blend"
        style={{ opacity: Number(sharedBlendOpacity.toFixed(3)) }}
        aria-hidden="true"
      />

      {!formInView && !pastTrackEnd && (
        <>
          {joinState &&
            joinState.prevId !== '06' &&
            renderFixedBottomCaption(joinState.prevId, textOut, true)}
          {renderFixedBottomCaption(activeClipId, textIn, false)}
          <div className="nv-mob-sticky-cta" role="region" aria-label="Request a conversation">
            <button
              type="button"
              className="nv-mob-sticky-cta-btn"
              onClick={() => jumpToTarget('request-conversation')}
            >
              <span>{LANDING_FOOTER_COPY.links[2].label}</span>
              <span aria-hidden="true">&rarr;</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};

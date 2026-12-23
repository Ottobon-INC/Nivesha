import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClosingEnquirySection } from './ClosingEnquirySection';
import type { ContactDraft } from './contactRequest';
import { clamp, detectScrubModeDiagnostic } from './frameSequenceUtils';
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
import './MobileCinematicStory.css';

export type MobileClipId = '00' | '01' | '02A' | '02B' | '03A' | '03B' | '04' | '05' | '06';

export interface MobileClipSpec {
  id: MobileClipId;
  frameCount: number; // 12 fps effective (every 2nd source frame)
  scrollSvh: number;
  focalX: number; // 0..1 for cover draw
  focalY: number; // 0..1 for cover draw
  /** Overlap frames (at 12 fps) dissolving into the previous clip */
  overlapPrevFrames: number;
}

const FRAME_SRC_W = 540;
const FRAME_SRC_H = 960;
const BOOK_SRC_W = 720;
const BOOK_SRC_H = 1280;
const BOOK_RIBBON_RIGHT_RATIO = 0.112; // 76/720 = 10.56% dark edge + shadow buffer

const MAX_CANVAS_AREA_PX = 4_000_000;
const MOBILE_MAX_DECODED_BITMAPS = 8;
const MOBILE_MAX_CONCURRENT_FETCHES = 4;
const NEXT_CLIP_PREFETCH_COUNT = 16;
const PREV_CLIP_TAIL_KEEP = 16;
const LERP_FACTOR = 0.18;
const HEIGHT_CHANGE_THRESHOLD_PX = 150;

const CLIP_CATALOG: Record<MobileClipId, Omit<MobileClipSpec, 'overlapPrevFrames'>> = {
  '00': { id: '00', frameCount: 122, scrollSvh: 145, focalX: 0.5, focalY: 0.48 },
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
  if (entry.decoder === 'bitmap' && 'close' in entry.source && typeof entry.source.close === 'function') {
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

function parseIosSafariVersion(ua: string): string {
  const iosMatch = ua.match(/OS (\d+[_\d]*) like Mac OS X/i);
  const safariMatch = ua.match(/Version\/(\d+(?:\.\d+)*)/i);
  const parts: string[] = [];
  if (iosMatch) parts.push(`iOS ${iosMatch[1].replace(/_/g, '.')}`);
  if (safariMatch) parts.push(`Safari ${safariMatch[1]}`);
  if (parts.length === 0) {
    const chromeMatch = ua.match(/Chrome\/(\d+(?:\.\d+)*)/i);
    if (chromeMatch) parts.push(`Chrome ${chromeMatch[1]}`);
  }
  return parts.length > 0 ? parts.join(' / ') : 'unknown';
}

interface StackTransition {
  fadeAlpha: number;
  windowEase: number;
  topContentEase: number;
  botContentEase: number;
  showFullBleedCrossfade: boolean;
}

/**
 * Pure function driving continuous entry into stacked scenes (01 & 04):
 * 1) Full-bleed cross-fade over overlap frames (prev → curr, both full-bleed)
 * 2) Film window eases smoothly from full-bleed into the band while navy bars slide in from edges
 * 3) Heading & role buttons fade in (opacity + max 8px rise)
 * 4) Chips / stages & example text fade in (opacity + max 8px rise)
 * Scrubbing backward reverses every phase identically.
 */
function computeStackTransition(
  localFrame: number,
  frameCount: number,
  prevId: MobileClipId | null,
  overlap: number,
  reducedMotion: boolean
): StackTransition {
  const localT = clamp((localFrame - 1) / Math.max(1, frameCount - 1), 0, 1);
  if (reducedMotion) {
    const fadeAlpha = overlap > 0 && localFrame <= overlap ? clamp((localFrame - 1) / Math.max(1, overlap - 1), 0, 1) : 1;
    return {
      fadeAlpha,
      windowEase: 1,
      topContentEase: fadeAlpha,
      botContentEase: fadeAlpha,
      showFullBleedCrossfade: false,
    };
  }

  // Neutral 01 -> 04 is already stacked; do a gentle cross-fade inside the band.
  if (prevId === '01') {
    const fadeAlpha = overlap > 0 && localFrame <= overlap ? smoothstep((localFrame - 1) / Math.max(1, overlap - 1)) : 1;
    const contentEase = smoothstep(clamp((localT - 0.14) / 0.2, 0, 1));
    return {
      fadeAlpha,
      windowEase: 1,
      topContentEase: contentEase,
      botContentEase: smoothstep(clamp((localT - 0.26) / 0.2, 0, 1)),
      showFullBleedCrossfade: false,
    };
  }

  const overlapEndT = clamp((Math.max(1, overlap) - 1) / Math.max(1, frameCount - 1), 0, 0.45);
  const fadeAlpha =
    overlap > 0 && localFrame <= overlap
      ? smoothstep((localFrame - 1) / Math.max(1, overlap - 1))
      : 1;

  // Phase 2: ease full-bleed -> window right as cross-fade completes (tiny overlap for silky motion)
  const winStart = Math.max(0.08, overlapEndT - 0.04);
  const winSpan = 0.21;
  const windowEase = smoothstep(clamp((localT - winStart) / winSpan, 0, 1));

  // Phase 3: heading + role buttons fade in with max 8px rise
  const topStart = winStart + 0.16;
  const topContentEase = smoothstep(clamp((localT - topStart) / 0.14, 0, 1));

  // Phase 4: chips / stages + example text fade in with max 8px rise
  const botStart = topStart + 0.10;
  const botContentEase = smoothstep(clamp((localT - botStart) / 0.14, 0, 1));

  return {
    fadeAlpha,
    windowEase,
    topContentEase,
    botContentEase,
    showFullBleedCrossfade: overlap > 0 && localFrame <= overlap,
  };
}

function buildMobileJourney(role: VisitorRole | null): MobileClipSpec[] {
  const ids: MobileClipId[] =
    role === 'FOUNDER'
      ? ['00', '01', '02A', '03A', '04', '05', '06']
      : role === 'INVESTOR'
        ? ['00', '01', '02B', '03B', '04', '05', '06']
        : ['00', '01', '04', '05', '06'];

  return ids.map((id, idx) => ({
    ...CLIP_CATALOG[id],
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

function drawBitmapCover(
  ctx: CanvasRenderingContext2D,
  bmp: FrameSource,
  cw: number,
  ch: number,
  scale: number,
  focalX: number,
  focalY: number,
  alpha: number
) {
  const drawW = FRAME_SRC_W * scale;
  const drawH = FRAME_SRC_H * scale;
  const dx = (cw - drawW) * focalX;
  const dy = (ch - drawH) * focalY;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(bmp, dx, dy, drawW, drawH);
  ctx.restore();
}

/**
 * Eased full-bleed → horizontal window draw (used for continuous 00→01 and 03→04 entries).
 * windowEase === 0 matches full-bleed cover exactly; windowEase === 1 matches the stacked band exactly.
 */
function drawFrameCoverBandEased(
  ctx: CanvasRenderingContext2D,
  bmp: FrameSource,
  cw: number,
  ch: number,
  fullScale: number,
  fullFocalX: number,
  fullFocalY: number,
  boxY: number,
  boxH: number,
  subjectCenterY: number,
  windowEase: number,
  alpha: number,
  clearBg: boolean
) {
  const safeH = Math.max(1, boxH);
  const fullDrawW = FRAME_SRC_W * fullScale;
  const fullDrawH = FRAME_SRC_H * fullScale;
  const fullDx = (cw - fullDrawW) * fullFocalX;
  const fullDy = (ch - fullDrawH) * fullFocalY;

  const bandScale = Math.max(cw / FRAME_SRC_W, safeH / FRAME_SRC_H);
  const bandDrawW = FRAME_SRC_W * bandScale;
  const bandDrawH = FRAME_SRC_H * bandScale;
  const bandDx = (cw - bandDrawW) * 0.5;
  const idealDy = boxY + safeH * 0.5 - subjectCenterY * bandDrawH;
  const bandDy = clamp(idealDy, boxY + safeH - bandDrawH, boxY);

  const currBoxY = lerp(0, boxY, windowEase);
  const currBoxH = lerp(ch, safeH, windowEase);
  const currScale = lerp(fullScale, bandScale, windowEase);
  const currDrawW = FRAME_SRC_W * currScale;
  const currDrawH = FRAME_SRC_H * currScale;
  const currDx = lerp(fullDx, bandDx, windowEase);
  const currDy = lerp(fullDy, bandDy, windowEase);

  ctx.save();
  if (clearBg) {
    ctx.fillStyle = '#08111f';
    ctx.fillRect(0, 0, cw, ch);
  }
  if (windowEase > 0.002) {
    ctx.beginPath();
    ctx.rect(0, currBoxY, cw, currBoxH);
    ctx.clip();
  }
  ctx.globalAlpha = alpha;
  ctx.drawImage(bmp, currDx, currDy, currDrawW, currDrawH);
  ctx.restore();
  return currScale;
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
  reducedMotion: boolean;
  closingHeadingRef: React.RefObject<HTMLHeadingElement | null>;
  formFounderBtnRef: React.RefObject<HTMLButtonElement | null>;
  formInvestorBtnRef: React.RefObject<HTMLButtonElement | null>;
  onJumpReady?: (fn: (targetId: string) => void) => void;
  onFallbackToStatic?: () => void;
}

export const MobileCinematicStory: React.FC<MobileCinematicStoryProps> = ({
  baseUrl,
  selectedRole,
  onSelectRole,
  selectedIndustry,
  onSelectIndustry,
  formDraft,
  onChangeDraft,
  reducedMotion,
  closingHeadingRef,
  formFounderBtnRef,
  formInvestorBtnRef,
  onJumpReady,
  onFallbackToStatic,
}) => {
  const journey = useMemo(() => buildMobileJourney(selectedRole), [selectedRole]);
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
  const formSectionRef = useRef<HTMLElement | null>(null);
  const scene01TopRef = useRef<HTMLDivElement | null>(null);
  const scene01BottomRef = useRef<HTMLDivElement | null>(null);
  const scene04TopRef = useRef<HTMLDivElement | null>(null);
  const scene04BottomRef = useRef<HTMLDivElement | null>(null);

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

  const mobDebugEnabled = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('mobdebug') === '1';
    } catch {
      return false;
    }
  }, []);

  const pushDebugError = useCallback((msg: string) => {
    const clean = msg.slice(0, 140);
    const arr = debugErrorsRef.current;
    arr.push(clean);
    if (arr.length > 5) {
      arr.splice(0, arr.length - 5);
    }
  }, []);

  // Silence unused prop while preserving LandingPageView compatibility (never tear down to static after mount)
  void onFallbackToStatic;

  // Locked viewport geometry: computed ONCE per width/orientation/large-height change (>= 150px).
  // Height-only changes under 150px (Android Chrome address bar show/hide) NEVER rescale canvas or move text.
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
  const [formInView, setFormInView] = useState<boolean>(false);
  const [formFadeOpacity, setFormFadeOpacity] = useState<number>(0);
  const [pastTrackEnd, setPastTrackEnd] = useState<boolean>(false);
  const [isScrollCueHidden, setIsScrollCueHidden] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.scrollY > 36 : false
  );
  const [nearClosing, setNearClosing] = useState<boolean>(false);
  const [bookBgReady, setBookBgReady] = useState<boolean>(false);
  const [stageDims, setStageDims] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 390, h: 844 }
  );
  const [debugSnapshot, setDebugSnapshot] = useState<{
    ua: string;
    iosSafari: string;
    rawDpr: number;
    innerW: number;
    innerH: number;
    mode: string;
    reason: string;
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
  } | null>(null);

  // Capture global errors + unhandled rejections for ?mobdebug=1 panel
  useEffect(() => {
    if (!mobDebugEnabled) return;
    const onError = (ev: ErrorEvent) => {
      pushDebugError(`err: ${ev.message || 'unknown'}`);
    };
    const onRejection = (ev: PromiseRejectionEvent) => {
      const r = ev.reason;
      const msg = r instanceof Error ? r.message : String(r ?? 'rejected');
      pushDebugError(`rej: ${msg}`);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [mobDebugEnabled, pushDebugError]);

  useEffect(() => {
    if (!mobDebugEnabled) return;
    const update = () => {
      const diag = detectScrubModeDiagnostic();
      const canvas = canvasRef.current;
      const cw = canvas?.width ?? 0;
      const ch = canvas?.height ?? 0;
      const ua = navigator.userAgent || '';
      setDebugSnapshot({
        ua: ua.slice(0, 120),
        iosSafari: parseIosSafariVersion(ua),
        rawDpr: Number((window.devicePixelRatio || 1).toFixed(2)),
        innerW: window.innerWidth,
        innerH: window.innerHeight,
        mode: diag.mode,
        reason: diag.reason,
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
    update();
    const id = window.setInterval(update, 220);
    return () => window.clearInterval(id);
  }, [mobDebugEnabled]);

  // Apply locked geometry once per width/orientation change (or height delta >= 150px).
  // Never rescales canvas, cover crop, or overlay height on address-bar hide/show (< 150px).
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
      const majorHeightChanged = Math.abs(measuredStageH - prev.lvhH) >= HEIGHT_CHANGE_THRESHOLD_PX;
      if (!force && !widthChanged && !majorHeightChanged) {
        return;
      }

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

      // Publish locked CSS cover scale (independent of DPR) for deterministic inspection
      trackRef.current?.setAttribute('data-draw-scale', (coverScale / effDpr).toFixed(6));
      trackRef.current?.setAttribute('data-canvas-size', `${cw}x${ch}`);

      setStageDims((p) => (p.w === nextW && p.h === svhH ? p : { w: nextW, h: svhH }));
      // Trigger single redraw at the new locked geometry
      drawnUrlRef.current = '';
    };

    applyLockedGeometry(true);

    const onResize = () => applyLockedGeometry(false);
    const onOrient = () => {
      window.requestAnimationFrame(() => applyLockedGeometry(true));
    };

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

  useEffect(() => {
    windowsRef.current = windows;
  }, [windows]);

  useEffect(() => {
    const bitmaps = bitmapCacheRef.current;
    return () => {
      for (const entry of bitmaps.values()) {
        closeDecodedFrame(entry);
      }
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
        if (inView) {
          setBookBgReady(true);
        }
      },
      { threshold: 0.01 }
    );
    obs.observe(formEl);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    document.body.classList.toggle('nv-mob-form-in-view', formInView);
    return () => {
      document.body.classList.remove('nv-mob-form-in-view');
    };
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
          if (entry.decoder === 'bitmap') {
            bitmapOkCountRef.current += 1;
          } else {
            imgFallbackCountRef.current += 1;
          }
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
      const { winIdx, win, localFrame } = resolveWindowByGlobal(ws, globalFrame);
      const seen = new Set<string>();
      const queue: string[] = [];
      const push = (clipId: MobileClipId, frame: number) => {
        const u = formatMobileFrameUrl(baseUrl, clipId, frame);
        if (!seen.has(u) && !blobCacheRef.current.has(u) && !failedUrlsRef.current.has(u)) {
          seen.add(u);
          queue.push(u);
        }
      };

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
        for (let f = 1; f <= cap; f += 1) {
          push(next.spec.id, f);
        }
      }

      fetchQueueRef.current = queue;
      pumpFetchQueue();
    },
    [baseUrl, pumpFetchQueue]
  );

  // Scroll mapping uses locked svh height so showing/hiding the browser bar causes zero jumps
  useEffect(() => {
    const onScroll = () => {
      const trackEl = trackRef.current;
      if (!trackEl) return;
      const y = window.scrollY;
      setIsScrollCueHidden((prev) => (y > 36 ? true : y < 24 ? false : prev));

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
      targetGlobalRef.current = win.globalStart + localT * Math.max(0, win.spec.frameCount - 1);

      const formEl = formSectionRef.current;
      const reachedEnd = y >= trackTop + scrollable - 24;
      setPastTrackEnd((prev) => (prev === reachedEnd ? prev : reachedEnd));
      if (formEl) {
        const fr = formEl.getBoundingClientRect();
        if (fr.top < svhH + 900) setBookBgReady(true);
        const headingEl = formEl.querySelector('.nv-book-heading') as HTMLElement | null;
        const anchorTop = headingEl ? headingEl.getBoundingClientRect().top : fr.top + 110;
        // Fade form in cleanly once its heading enters on paper above the bottom 20%, reaching 1 well before rest
        const fadeStartY = svhH * 0.80;
        const fadeSpan = Math.max(120, svhH * 0.22);
        const atRest = y >= trackTop + trackEl.offsetHeight - svhH - 8 || anchorTop <= svhH * 0.56;
        const nextOpacity = atRest ? 1 : clamp((fadeStartY - anchorTop) / fadeSpan, 0, 1);
        setFormFadeOpacity((prev) => (Math.abs(prev - nextOpacity) < 0.01 ? prev : nextOpacity));
      }
      if (win.spec.id === '05' || win.spec.id === '06') {
        setNearClosing(true);
      }

      refreshPrefetchQueue(Math.round(targetGlobalRef.current));
    };

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('orientationchange', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('orientationchange', onScroll);
    };
  }, [windows, refreshPrefetchQueue]);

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
    [baseUrl, ensureBitmap]
  );

  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      rafId = window.requestAnimationFrame(tick);
      const target = targetGlobalRef.current;
      const current = smoothedGlobalRef.current;
      const diff = target - current;

      if (reducedMotion || Math.abs(diff) < 0.04) {
        smoothedGlobalRef.current = target;
      } else {
        smoothedGlobalRef.current = current + diff * LERP_FACTOR;
      }

      const displayGlobal = clamp(Math.round(smoothedGlobalRef.current), 1, totalFrames);
      const ws = windowsRef.current;
      const { winIdx, win, localFrame } = resolveWindowByGlobal(ws, displayGlobal);
      const localT = (localFrame - 1) / Math.max(1, win.spec.frameCount - 1);
      const prevId = winIdx > 0 ? ws[winIdx - 1].spec.id : null;

      const overlap = win.spec.overlapPrevFrames;
      const isStackedScene = win.spec.id === '01' || win.spec.id === '04';
      const nextStack = isStackedScene
        ? computeStackTransition(localFrame, win.spec.frameCount, prevId, overlap, reducedMotion)
        : {
            fadeAlpha: 1,
            windowEase: 1,
            topContentEase: 1,
            botContentEase: 1,
            showFullBleedCrossfade: false,
          };

      const isInJoin = winIdx > 0 && overlap > 0 && localFrame <= overlap;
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
          isInJoin && prevId
            ? { prevId, currId: win.spec.id, alpha: blendAlpha }
            : null
        );
        if (isStackedScene) {
          setStackTrans(nextStack);
        }
      }

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cw = canvas.width;
      const ch = canvas.height;
      const geom = lockedGeomRef.current;
      const currHit = getBestCachedBitmap(win.spec.id, localFrame, win.spec.frameCount);
      if (!currHit) return;

      const drawKey = isInJoin || (isStackedScene && nextStack.windowEase < 1)
        ? `${winIdx}:${localFrame}:${blendAlpha.toFixed(2)}:${nextStack.windowEase.toFixed(3)}:${cw}x${ch}`
        : `${currHit.url}:${win.spec.id}:${cw}x${ch}`;
      if (drawKey === drawnUrlRef.current) return;

      try {
        let activeScale = geom.coverScale;
        if (isStackedScene && !isLandscapeRef.current) {
          // Use offsetHeight (transform-invariant) so sliding bands never feedback-loop into canvas crop
          const topEl = win.spec.id === '01' ? scene01TopRef.current : scene04TopRef.current;
          const botEl = win.spec.id === '01' ? scene01BottomRef.current : scene04BottomRef.current;
          const topRestingH = topEl?.offsetHeight ?? (win.spec.id === '01' ? 160 : 150);
          const botRestingH = botEl?.offsetHeight ?? (win.spec.id === '01' ? 210 : 330);
          const boxY = Math.max(0, topRestingH * geom.dpr);
          const boxH = Math.max(140, (geom.svhH - topRestingH - botRestingH) * geom.dpr);
          const subjectCenterY = win.spec.id === '01' ? 0.515 : 0.56;

          ctx.fillStyle = '#08111f';
          ctx.fillRect(0, 0, cw, ch);

          if (isInJoin && winIdx > 0 && nextStack.showFullBleedCrossfade) {
            const prev = ws[winIdx - 1];
            const prevHit = getBestCachedBitmap(prev.spec.id, prev.spec.frameCount, prev.spec.frameCount);
            if (prevHit) {
              drawBitmapCover(ctx, prevHit.bmp, cw, ch, geom.coverScale, prev.spec.focalX, prev.spec.focalY, 1);
            }
            activeScale = drawFrameCoverBandEased(
              ctx,
              currHit.bmp,
              cw,
              ch,
              geom.coverScale,
              win.spec.focalX,
              win.spec.focalY,
              boxY,
              boxH,
              subjectCenterY,
              nextStack.windowEase,
              nextStack.fadeAlpha,
              false
            );
          } else if (isInJoin && winIdx > 0 && prevId === '01') {
            // Neutral 01 -> 04 already-stacked cross-fade
            const prev = ws[winIdx - 1];
            const prevHit = getBestCachedBitmap(prev.spec.id, prev.spec.frameCount, prev.spec.frameCount);
            if (prevHit) {
              drawFrameCoverBandEased(
                ctx,
                prevHit.bmp,
                cw,
                ch,
                geom.coverScale,
                prev.spec.focalX,
                prev.spec.focalY,
                boxY,
                boxH,
                0.515,
                1,
                1,
                false
              );
            }
            activeScale = drawFrameCoverBandEased(
              ctx,
              currHit.bmp,
              cw,
              ch,
              geom.coverScale,
              win.spec.focalX,
              win.spec.focalY,
              boxY,
              boxH,
              subjectCenterY,
              1,
              nextStack.fadeAlpha,
              false
            );
          } else {
            activeScale = drawFrameCoverBandEased(
              ctx,
              currHit.bmp,
              cw,
              ch,
              geom.coverScale,
              win.spec.focalX,
              win.spec.focalY,
              boxY,
              boxH,
              subjectCenterY,
              nextStack.windowEase,
              1,
              false
            );
          }
        } else if (isLandscapeRef.current) {
          ctx.fillStyle = '#08111f';
          ctx.fillRect(0, 0, cw, ch);
          activeScale = drawBitmapContain(ctx, currHit.bmp, cw, ch, 0, 0, cw * 0.44, ch, 1);
        } else if (isInJoin && winIdx > 0) {
          const prev = ws[winIdx - 1];
          const prevHit = getBestCachedBitmap(prev.spec.id, prev.spec.frameCount, prev.spec.frameCount);
          if (prevHit) {
            drawBitmapCover(ctx, prevHit.bmp, cw, ch, geom.coverScale, prev.spec.focalX, prev.spec.focalY, 1);
          } else {
            ctx.fillStyle = '#08111f';
            ctx.fillRect(0, 0, cw, ch);
          }
          drawBitmapCover(ctx, currHit.bmp, cw, ch, geom.coverScale, win.spec.focalX, win.spec.focalY, blendAlpha);
        } else {
          drawBitmapCover(ctx, currHit.bmp, cw, ch, geom.coverScale, win.spec.focalX, win.spec.focalY, 1);
        }

        drawnUrlRef.current = drawKey;
        drawnCountRef.current += 1;
        setDrawnFrameIdx(displayGlobal);
        if (!hasDrawnFrame) setHasDrawnFrame(true);
        const trackEl = trackRef.current;
        if (trackEl) {
          trackEl.setAttribute('data-drawn-frames', String(drawnCountRef.current));
          trackEl.setAttribute('data-draw-scale', (activeScale / geom.dpr).toFixed(6));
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
  }, [reducedMotion, totalFrames, getBestCachedBitmap, hasDrawnFrame, pushDebugError]);

  useEffect(() => {
    refreshPrefetchQueue(1);
  }, [refreshPrefetchQueue]);

  const jumpToTarget = useCallback(
    (targetId: string) => {
      if (targetId === 'request-conversation' || targetId === 'your-page') {
        const formEl = formSectionRef.current;
        if (formEl) {
          setBookBgReady(true);
          formEl.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
          window.setTimeout(() => {
            closingHeadingRef.current?.focus({ preventScroll: true });
          }, reducedMotion ? 20 : 480);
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
            (windows[idx].end - windows[idx].start) * (targetId === 'industries' ? 0.42 : 0.2);
        }
      } else if (targetId === 'how-it-works') {
        const idx = windows.findIndex((w) => w.spec.id === '02A' || w.spec.id === '02B');
        if (idx >= 0) {
          targetProg = windows[idx].start + (windows[idx].end - windows[idx].start) * 0.2;
        } else {
          const oneIdx = windows.findIndex((w) => w.spec.id === '01');
          targetProg =
            oneIdx >= 0
              ? windows[oneIdx].start + (windows[oneIdx].end - windows[oneIdx].start) * 0.2
              : 0;
        }
      } else if (targetId === 'confidentiality') {
        const idx = windows.findIndex((w) => w.spec.id === '04');
        if (idx >= 0) {
          targetProg = windows[idx].start + (windows[idx].end - windows[idx].start) * 0.35;
        }
      }

      window.scrollTo({
        top: Math.max(0, Math.round(trackTop + scrollable * clamp(targetProg, 0, 1))),
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    },
    [windows, reducedMotion, closingHeadingRef]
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

  // Seamless swap to 06-last.png inside the EXACT SAME pinned 100lvh layer (left top, cover)
  const showClosingFinalStill =
    (activeClipId === '06' && clipProgress >= 0.94) || pastTrackEnd || formInView;
  const showRoleBarPadding = selectedRole !== null;
  const showSplitBands = activeClipId === '01' || activeClipId === '04';
  const effectiveFormOpacity = showClosingFinalStill ? formFadeOpacity : 0;
  const topScrimOpacity =
    activeClipId === '06' || formInView
      ? 0
      : showSplitBands
        ? Math.max(0, 1 - stackTrans.windowEase)
        : 1;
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

  // Renders any scene's locked TOP caption/stack overlay at fixed coordinates
  const renderSceneOverlay = (clipId: MobileClipId, opacity: number, isExiting: boolean) => {
    const pointerStyle: React.CSSProperties = {
      opacity,
      pointerEvents: isExiting ? 'none' : undefined,
    };
    const key = isExiting ? `exit-${clipId}` : `curr-${clipId}`;

    if (clipId === '00') {
      // Hero grouped cleanly in the midnight navy sky area (like desktop); no bottom text scrim
      return (
        <div key={key} id={isExiting ? undefined : 'hero-scene'} className="nv-mob-scene-hero" style={pointerStyle}>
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
      const we = isExiting || isCompactLandscape ? 1 : stackTrans.windowEase;
      const tce = isExiting || isCompactLandscape ? 1 : stackTrans.topContentEase;
      const bce = isExiting || isCompactLandscape ? 1 : stackTrans.botContentEase;
      const topBandStyle: React.CSSProperties = isCompactLandscape
        ? {}
        : {
            transform: `translate3d(0, ${(-(1 - we) * 100).toFixed(2)}%, 0)`,
            opacity: we <= 0.01 ? 0 : 1,
            pointerEvents: tce > 0.5 && !isExiting ? 'auto' : 'none',
          };
      const botBandStyle: React.CSSProperties = isCompactLandscape
        ? {}
        : {
            transform: `translate3d(0, calc(${((1 - we) * 100).toFixed(2)}% + ${((1 - we) * 120).toFixed(1)}px), 0)`,
            opacity: we <= 0.01 ? 0 : 1,
            pointerEvents: bce > 0.5 && !isExiting ? 'auto' : 'none',
          };
      const topContentStyle: React.CSSProperties = {
        opacity: tce,
        transform: reducedMotion ? undefined : `translate3d(0, ${((1 - tce) * 8).toFixed(2)}px, 0)`,
        pointerEvents: tce > 0.5 && !isExiting ? 'auto' : 'none',
      };
      const botContentStyle: React.CSSProperties = {
        opacity: bce,
        transform: reducedMotion ? undefined : `translate3d(0, ${((1 - bce) * 8).toFixed(2)}px, 0)`,
        pointerEvents: bce > 0.5 && !isExiting ? 'auto' : 'none',
      };

      return (
        <div
          key={key}
          id={isExiting ? undefined : 'opening-question'}
          className="nv-mob-scene-stack"
          style={isExiting ? pointerStyle : { opacity: 1, pointerEvents: 'none' }}
        >
          <div
            ref={isExiting ? undefined : scene01TopRef}
            className="nv-mob-stack-top"
            style={topBandStyle}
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

          <div className="nv-mob-stack-film-gap" aria-hidden="true" />

          <div
            ref={isExiting ? undefined : scene01BottomRef}
            id={isExiting ? undefined : 'industries'}
            className="nv-mob-stack-bottom"
            style={botBandStyle}
          >
            <div className="nv-mob-bottom-band nv-mob-industries" style={botContentStyle}>
              <div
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
        </div>
      );
    }

    if ((clipId === '02A' || clipId === '02B') && howRoleCopy) {
      return (
        <div key={key} id={isExiting ? undefined : 'how-it-works'} className="nv-mob-scene-steps" style={pointerStyle}>
          <div className="nv-mob-top-band">
            <span className="nv-mob-eyebrow">{howRoleCopy.label ?? howRoleCopy.eyebrow}</span>
            <h2 className="nv-mob-heading-sm">{howRoleCopy.heading}</h2>
          </div>
        </div>
      );
    }

    if ((clipId === '03A' || clipId === '03B') && howRoleCopy) {
      return (
        <div
          key={key}
          id={isExiting ? undefined : 'how-it-works-detail'}
          className="nv-mob-scene-steps"
          style={pointerStyle}
        >
          <div className="nv-mob-top-band">
            <span className="nv-mob-eyebrow">{howRoleCopy.eyebrow}</span>
            <h2 className="nv-mob-heading-sm">{howRoleCopy.heading}</h2>
          </div>
        </div>
      );
    }

    if (clipId === '04') {
      const we = isExiting || isCompactLandscape ? 1 : stackTrans.windowEase;
      const tce = isExiting || isCompactLandscape ? 1 : stackTrans.topContentEase;
      const bce = isExiting || isCompactLandscape ? 1 : stackTrans.botContentEase;
      const topBandStyle: React.CSSProperties = isCompactLandscape
        ? {}
        : {
            transform: `translate3d(0, ${(-(1 - we) * 100).toFixed(2)}%, 0)`,
            opacity: we <= 0.01 ? 0 : 1,
            pointerEvents: tce > 0.5 && !isExiting ? 'auto' : 'none',
          };
      const botBandStyle: React.CSSProperties = isCompactLandscape
        ? {}
        : {
            transform: `translate3d(0, calc(${((1 - we) * 100).toFixed(2)}% + ${((1 - we) * 120).toFixed(1)}px), 0)`,
            opacity: we <= 0.01 ? 0 : 1,
            pointerEvents: bce > 0.5 && !isExiting ? 'auto' : 'none',
          };
      const topContentStyle: React.CSSProperties = {
        opacity: tce,
        transform: reducedMotion ? undefined : `translate3d(0, ${((1 - tce) * 8).toFixed(2)}px, 0)`,
        pointerEvents: tce > 0.5 && !isExiting ? 'auto' : 'none',
      };
      const botContentStyle: React.CSSProperties = {
        opacity: bce,
        transform: reducedMotion ? undefined : `translate3d(0, ${((1 - bce) * 8).toFixed(2)}px, 0)`,
        pointerEvents: bce > 0.5 && !isExiting ? 'auto' : 'none',
      };

      return (
        <div
          key={key}
          id={isExiting ? undefined : 'confidentiality'}
          className="nv-mob-scene-stack"
          style={isExiting ? pointerStyle : { opacity: 1, pointerEvents: 'none' }}
        >
          <div
            ref={isExiting ? undefined : scene04TopRef}
            className="nv-mob-stack-top"
            style={topBandStyle}
          >
            <div className="nv-mob-top-band" style={topContentStyle}>
              <span className="nv-mob-eyebrow">{disclosureCopy.eyebrow}</span>
              <h2 className="nv-mob-heading-sm">{disclosureCopy.heading}</h2>
            </div>
          </div>

          <div className="nv-mob-stack-film-gap is-book-window" aria-hidden="true" />

          <div
            ref={isExiting ? undefined : scene04BottomRef}
            className="nv-mob-stack-bottom is-stages-band"
            style={botBandStyle}
          >
            <div className="nv-mob-bottom-band" style={botContentStyle}>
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
        </div>
      );
    }

    if (clipId === '05') {
      return (
        <div key={key} id={isExiting ? undefined : 'mutual-interest'} className="nv-mob-scene-mutual" style={pointerStyle}>
          <div className="nv-mob-top-band">
            <span className="nv-mob-eyebrow">{LANDING_HERO_COPY.brand}</span>
            <h2 className="nv-mob-heading-sm">{disclosureCopy.stages[2].title}</h2>
          </div>
        </div>
      );
    }

    return null;
  };

  // Fixed viewport-bottom caption blocks (anchored directly above the sticky CTA bar with attached scrim)
  const renderFixedBottomCaption = (clipId: MobileClipId, opacity: number, isExiting: boolean) => {
    const style: React.CSSProperties = {
      opacity,
      pointerEvents: isExiting ? 'none' : undefined,
    };
    const key = isExiting ? `exit-bot-${clipId}` : `curr-bot-${clipId}`;

    if (clipId === '00') {
      return (
        <div
          key={key}
          className={`nv-mob-hero-scroll-cue ${isScrollCueHidden ? 'is-hidden' : ''}`}
          style={style}
          aria-hidden={isScrollCueHidden || isExiting}
        >
          <span>{LANDING_HERO_COPY.scrollCue}</span>
          <span aria-hidden="true">&darr;</span>
        </div>
      );
    }

    if ((clipId === '02A' || clipId === '02B') && howRoleCopy) {
      return (
        <div
          key={key}
          className="nv-mob-fixed-bottom-caption"
          data-caption-clip={clipId}
          style={style}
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
          className="nv-mob-fixed-bottom-caption"
          data-caption-clip={clipId}
          style={style}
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

    if (clipId === '05') {
      return (
        <div
          key={key}
          className="nv-mob-fixed-bottom-caption"
          data-caption-clip={clipId}
          style={style}
        >
          <div className="nv-mob-bottom-band">
            <p className="nv-mob-mutual-body">{LANDING_DISCLOSURE_COPY.serviceStatement}</p>
            <p className="nv-mob-mutual-caption">{LANDING_OPENING_COPY.illustrationCaption}</p>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div
      ref={rootRef}
      className={`nv-mob-root ${showRoleBarPadding ? 'has-role-bar' : ''} ${isCompactLandscape ? 'is-landscape' : ''}`.trim()}
      style={
        {
          '--nv-mob-ribbon-right': `${bookMetrics.ribbonRightPx}px`,
          '--nv-mob-book-left-inset': `${bookMetrics.leftInsetPx}px`,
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

        {/* Locked top-anchored 100svh caption layer — zero movement while scrolling or on address-bar resize */}
        <div ref={overlayLayerRef} className="nv-mob-overlay-layer">
          {!formInView && (
            <>
              {joinState &&
                joinState.prevId !== '06' &&
                renderSceneOverlay(joinState.prevId, 1 - joinState.alpha, true)}
              {renderSceneOverlay(activeClipId, joinState ? joinState.alpha : 1, false)}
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
            reducedMotion={reducedMotion}
            hideBookBanner={true}
            headingRef={closingHeadingRef}
            founderRoleRef={formFounderBtnRef}
            investorRoleRef={formInvestorBtnRef}
          />
        </div>
      </section>

      {!formInView && !pastTrackEnd && (
        <>
          {joinState &&
            joinState.prevId !== '06' &&
            renderFixedBottomCaption(joinState.prevId, 1 - joinState.alpha, true)}
          {renderFixedBottomCaption(activeClipId, joinState ? joinState.alpha : 1, false)}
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

      {mobDebugEnabled && debugSnapshot && (
        <aside className="nv-mob-debug-panel" data-testid="mob-debug-panel" aria-label="Mobile debug overlay">
          <div>
            <strong>MOB DEBUG</strong> · {debugSnapshot.iosSafari}
          </div>
          <div>
            UA: {debugSnapshot.ua}
          </div>
          <div>
            VP: {debugSnapshot.innerW}x{debugSnapshot.innerH} · DPR: {debugSnapshot.rawDpr} · Canvas: {debugSnapshot.canvasW}x{debugSnapshot.canvasH} ({(debugSnapshot.canvasPx / 1e6).toFixed(2)}MP)
          </div>
          <div>
            Mode: {debugSnapshot.mode} ({debugSnapshot.reason})
          </div>
          <div>
            Clip: {debugSnapshot.clip} · Frame: {debugSnapshot.frame} · Poster: {debugSnapshot.posterReason}
          </div>
          <div>
            Frames req/dec/fail: {debugSnapshot.requested}/{debugSnapshot.decoded}/{debugSnapshot.failed} (bmp:{debugSnapshot.bitmapOk} img:{debugSnapshot.imgFallback})
          </div>
          <div>
            Errors ({debugSnapshot.errors.length}/5):
            {debugSnapshot.errors.length === 0 ? ' none' : (
              <ul className="nv-mob-debug-errors">
                {debugSnapshot.errors.map((e, i) => (
                  <li key={`${i}-${e.slice(0, 12)}`}>{e}</li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      )}
    </div>
  );
};

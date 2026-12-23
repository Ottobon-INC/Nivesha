export interface NetworkConnectionLike {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export type ScrubMode = 'desktop' | 'mobile-band' | 'static';
export type FrameAssetFolder = 'desktop' | 'mobile';

export interface BlendSnapRange {
  startLocalFrame: number;
  endLocalFrame: number;
  prevCleanLocalFrame: number;
  nextCleanLocalFrame: number;
}

export interface SequenceSegment {
  slug: string;
  frameCount: number;
  sourceWidth?: number;
  sourceHeight?: number;
  /** Optional custom asset URL used for the final frame of this segment (e.g. Final-Page.webp) */
  terminalUrl?: string;
  /** Built-in crossfade ranges whose ghosted intermediate frames must settle on a clean endpoint */
  blendSnapRanges?: BlendSnapRange[];
}

export interface TimelineWaypoint {
  progress: number;
  globalFrame: number;
  focalY?: number;
}

export interface MobileSectionRange {
  sectionId: string;
  segmentIndex: number;
  startLocalFrame: number;
  endLocalFrame: number;
}

export interface ResolvedFrame {
  globalFrame: number;
  segmentIndex: number;
  localFrame: number;
  segment: SequenceSegment;
  url: string;
}

export const DESKTOP_BOOK_SAFE_TOP_PX = 112;
export const DESKTOP_BOOK_SAFE_BOTTOM_PX = 14;

export interface FittedBookFrame {
  leftPx: number;
  topPx: number;
  widthPx: number;
  heightPx: number;
}

export function computeFittedBookFrame(stageW: number, stageH: number): FittedBookFrame {
  const availH = Math.max(460, stageH - DESKTOP_BOOK_SAFE_TOP_PX - DESKTOP_BOOK_SAFE_BOTTOM_PX);
  const availW = Math.max(800, stageW - 24);
  const fitH = Math.min(availH, (availW * 9) / 16);
  const fitW = (fitH * 16) / 9;
  const leftPx = (stageW - fitW) * 0.5;
  const topPx = DESKTOP_BOOK_SAFE_TOP_PX + (availH - fitH) * 0.5;
  return {
    leftPx,
    topPx,
    widthPx: fitW,
    heightPx: fitH,
  };
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function mapProgressToFrame(
  progress: number,
  frameCount: number,
  holdStart: number = 0.05,
  holdEnd: number = 0.9
): number {
  if (frameCount <= 1) return 1;
  if (progress <= holdStart) return 1;
  if (progress >= holdEnd) return frameCount;
  const span = Math.max(0.01, holdEnd - holdStart);
  const t = clamp((progress - holdStart) / span, 0, 1);
  return Math.round(1 + (frameCount - 1) * t);
}

export function mapTimelineWaypoints(
  progress: number,
  waypoints: TimelineWaypoint[]
): { globalFrame: number; focalY?: number } {
  if (waypoints.length === 0) return { globalFrame: 1 };
  if (progress <= waypoints[0].progress) {
    return { globalFrame: Math.round(waypoints[0].globalFrame), focalY: waypoints[0].focalY };
  }
  const last = waypoints[waypoints.length - 1];
  if (progress >= last.progress) {
    return { globalFrame: Math.round(last.globalFrame), focalY: last.focalY };
  }
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    if (progress >= a.progress && progress <= b.progress) {
      const span = Math.max(1e-6, b.progress - a.progress);
      const t = clamp((progress - a.progress) / span, 0, 1);
      const frame = Math.round(a.globalFrame + (b.globalFrame - a.globalFrame) * t);
      const focalY =
        typeof a.focalY === 'number' && typeof b.focalY === 'number'
          ? a.focalY + (b.focalY - a.focalY) * t
          : a.focalY ?? b.focalY;
      return { globalFrame: frame, focalY };
    }
  }
  return { globalFrame: Math.round(last.globalFrame), focalY: last.focalY };
}

export function findProgressForGlobalFrame(
  targetGlobal: number,
  waypoints: TimelineWaypoint[]
): number {
  if (waypoints.length === 0) return 0;
  if (targetGlobal <= waypoints[0].globalFrame) return waypoints[0].progress;
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    if (targetGlobal >= a.globalFrame && targetGlobal <= b.globalFrame) {
      const fSpan = b.globalFrame - a.globalFrame;
      if (fSpan <= 0) return a.progress;
      const t = (targetGlobal - a.globalFrame) / fSpan;
      return a.progress + (b.progress - a.progress) * t;
    }
  }
  return waypoints[waypoints.length - 1].progress;
}

export function snapGlobalFrameOffBlend(
  globalFrame: number,
  segments: SequenceSegment[]
): number {
  let offset = 0;
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (globalFrame <= offset + seg.frameCount || i === segments.length - 1) {
      const local = clamp(globalFrame - offset, 1, seg.frameCount);
      if (seg.blendSnapRanges) {
        for (const r of seg.blendSnapRanges) {
          if (local >= r.startLocalFrame && local <= r.endLocalFrame) {
            const dPrev = Math.abs(local - r.prevCleanLocalFrame);
            const dNext = Math.abs(r.nextCleanLocalFrame - local);
            const cleanLocal = dPrev <= dNext ? r.prevCleanLocalFrame : r.nextCleanLocalFrame;
            return offset + clamp(cleanLocal, 1, seg.frameCount);
          }
        }
      }
      return globalFrame;
    }
    offset += seg.frameCount;
  }
  return globalFrame;
}

export function formatFrameUrl(
  baseUrl: string,
  sceneSlug: string,
  frameIndex: number,
  frameFolder: FrameAssetFolder = 'desktop'
): string {
  const padded = String(frameIndex).padStart(4, '0');
  return `${baseUrl}/${sceneSlug}/${frameFolder}/frame_${padded}.webp`;
}

export function resolveSegmentFrame(
  globalFrame: number,
  segments: SequenceSegment[],
  baseUrl: string,
  frameFolder: FrameAssetFolder = 'desktop'
): ResolvedFrame {
  let offset = 0;
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (globalFrame <= offset + seg.frameCount || i === segments.length - 1) {
      const localFrame = clamp(globalFrame - offset, 1, seg.frameCount);
      const url =
        seg.terminalUrl && localFrame === seg.frameCount
          ? seg.terminalUrl
          : formatFrameUrl(baseUrl, seg.slug, localFrame, frameFolder);
      return {
        globalFrame,
        segmentIndex: i,
        localFrame,
        segment: seg,
        url,
      };
    }
    offset += seg.frameCount;
  }
  const fallback = segments[0];
  return {
    globalFrame: 1,
    segmentIndex: 0,
    localFrame: 1,
    segment: fallback,
    url: formatFrameUrl(baseUrl, fallback.slug, 1, frameFolder),
  };
}

export function buildPrefetchQueue(
  targetGlobal: number,
  segments: SequenceSegment[],
  nextExternalFrames: number = 20
): number[] {
  const totalFrames = segments.reduce((acc, s) => acc + s.frameCount, 0);
  if (totalFrames <= 0) return [];

  let activeIdx = 0;
  let activeStart = 1;
  let running = 0;
  for (let i = 0; i < segments.length; i += 1) {
    const segStart = running + 1;
    const segEnd = running + segments[i].frameCount;
    if (targetGlobal <= segEnd || i === segments.length - 1) {
      activeIdx = i;
      activeStart = segStart;
      break;
    }
    running = segEnd;
  }

  const activeSeg = segments[activeIdx];
  const activeEnd = activeStart + activeSeg.frameCount - 1;
  const seen = new Set<number>();
  const queue: number[] = [];
  const push = (g: number) => {
    if (g >= 1 && g <= totalFrames && !seen.has(g)) {
      seen.add(g);
      queue.push(g);
    }
  };

  push(targetGlobal);
  for (let d = 1; d <= 14; d += 1) {
    push(targetGlobal + d);
    push(targetGlobal - d);
  }

  push(activeEnd);
  push(totalFrames);

  for (let d = 1; d <= activeSeg.frameCount; d += 1) {
    if (targetGlobal + d <= activeEnd) push(targetGlobal + d);
    if (targetGlobal - d >= activeStart) push(targetGlobal - d);
  }

  if (activeIdx + 1 < segments.length) {
    const nextStart = activeEnd + 1;
    const nextSegCount = segments[activeIdx + 1].frameCount;
    const cap = Math.min(nextExternalFrames, nextSegCount);
    for (let k = 0; k < cap; k += 1) {
      push(nextStart + k);
    }
    const localProgress = (targetGlobal - activeStart) / Math.max(1, activeSeg.frameCount - 1);
    if (localProgress >= 0.65) {
      for (let k = cap; k < nextSegCount; k += 1) {
        push(nextStart + k);
      }
    }
  }

  return queue;
}

export interface ScrubModeDiagnostic {
  mode: ScrubMode;
  reason: string;
  reducedMotion: boolean;
  saveData: boolean | null;
  deviceMemory: number | null;
  effectiveType: string | null;
  hasCreateImageBitmap: boolean;
}

export function detectScrubModeDiagnostic(): ScrubModeDiagnostic {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      mode: 'static',
      reason: 'ssr-no-window',
      reducedMotion: false,
      saveData: null,
      deviceMemory: null,
      effectiveType: null,
      hasCreateImageBitmap: false,
    };
  }

  const reducedMotion =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  const nav = navigator as Navigator & {
    connection?: NetworkConnectionLike;
    deviceMemory?: number;
  };
  const conn = nav.connection;
  const saveData = conn && typeof conn.saveData === 'boolean' ? conn.saveData : null;
  const effectiveType =
    conn && typeof conn.effectiveType === 'string'
      ? conn.effectiveType.toLowerCase()
      : null;
  const deviceMemory = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const hasCreateImageBitmap = typeof window.createImageBitmap === 'function';

  // Static mode is ONLY for explicit reduced-motion preference or explicit saveData === true.
  // Never downgrade iOS/Safari for undefined connection/deviceMemory or missing createImageBitmap
  // (MobileCinematicStory falls back to HTMLImageElement + img.decode()).
  if (reducedMotion) {
    return {
      mode: 'static',
      reason: 'reduced-motion',
      reducedMotion,
      saveData,
      deviceMemory,
      effectiveType,
      hasCreateImageBitmap,
    };
  }

  if (saveData === true) {
    return {
      mode: 'static',
      reason: 'saveData',
      reducedMotion,
      saveData,
      deviceMemory,
      effectiveType,
      hasCreateImageBitmap,
    };
  }

  const isDesktopLandscape =
    window.innerWidth >= 1024 && window.innerWidth > window.innerHeight;
  const finePointer =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: fine)').matches
      : false;

  if (isDesktopLandscape && finePointer) {
    return {
      mode: 'desktop',
      reason: 'desktop-landscape-fine-pointer',
      reducedMotion,
      saveData,
      deviceMemory,
      effectiveType,
      hasCreateImageBitmap,
    };
  }

  return {
    mode: 'mobile-band',
    reason: 'capable',
    reducedMotion,
    saveData,
    deviceMemory,
    effectiveType,
    hasCreateImageBitmap,
  };
}

export function detectScrubMode(): ScrubMode {
  return detectScrubModeDiagnostic().mode;
}

export function detectScrubEligibility(): boolean {
  return detectScrubMode() !== 'static';
}

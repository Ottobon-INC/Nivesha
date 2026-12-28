import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildPrefetchQueue,
  clamp,
  computeFittedBookFrame,
  detectScrubMode,
  mapProgressToFrame,
  mapTimelineWaypoints,
  resolveSegmentFrame,
  snapGlobalFrameOffBlend,
  type FrameAssetFolder,
  type MobileSectionRange,
  type NetworkConnectionLike,
  type ScrubMode,
  type SequenceSegment,
  type TimelineWaypoint,
} from './frameSequenceUtils';

export interface CinematicFrameSequenceProps {
  sceneSlug?: string;
  frameCount?: number;
  segments?: SequenceSegment[];
  sourceWidth?: number;
  sourceHeight?: number;
  desktopPosterFile?: string;
  mobilePosterFile?: string;
  alt: string;
  shouldLoad: boolean;
  holdStart?: number;
  holdEnd?: number;
  timelineWaypoints?: TimelineWaypoint[];
  /** Interpolate desktop draw rect smoothly from cover to fitted book rect over [start..end] */
  enableDesktopBookFit?: boolean;
  fitBookStartGlobalFrame?: number;
  fitBookEndGlobalFrame?: number;
  focalX?: number;
  focalY?: number;
  containerRef?: React.RefObject<HTMLDivElement | null>;
  onProgressChange?: (
    globalFrame: number,
    progress: number,
    scrubMode: ScrubMode,
    segmentIndex: number,
    localFrame: number,
    effectiveFocalY: number
  ) => void;
  /** DOM element IDs inside mobileBandChildren mapped 1:1 to segments[] */
  mobileSectionIds?: string[];
  /** Flexible mobile section-to-frame-range mapping (supports multi-section segments) */
  mobileSectionRanges?: MobileSectionRange[];
  /** Custom DOM-aware mobile timeline mapper (overrides mobileSectionIds/Ranges when supplied) */
  resolveMobileFrame?: (traveled: number, travel: number, bandH: number) => number;
  /** Fires when the mobile cinema band releases past its pinned travel range */
  onMobileBandReleaseChange?: (released: boolean) => void;
  /** Fires when the drawn frame is actively lerping or scrolling towards target */
  onFramesChanging?: (changing: boolean) => void;
  /** Optional anchor ID placed at bottom of desktop track (100vh stage height) */
  trackAnchorId?: string;
  /** Rendered when scrubMode === 'mobile-band' (flow content below the sticky 4:3 cinema band) */
  mobileBandChildren?: React.ReactNode;
  /** Rendered when scrubMode === 'static' */
  staticFallback?: React.ReactNode;
  stageClassName?: string;
  trackClassName?: string;
  mobileBandClassName?: string;
  mobileSectionClassName?: string;
  backdropColor?: string;
  children?: React.ReactNode;
}

const DESKTOP_MAX_DECODED_BITMAPS = 10;
const MOBILE_MAX_DECODED_BITMAPS = 6;
const DESKTOP_MAX_CONCURRENT_FETCHES = 6;
const MOBILE_MAX_CONCURRENT_FETCHES = 4;
const NEXT_SCENE_PREFETCH_COUNT = 20;
const MAX_BLOB_CACHE_ENTRIES = 820;

export const CinematicFrameSequence: React.FC<CinematicFrameSequenceProps> = ({
  sceneSlug = 'scene1',
  frameCount = 121,
  segments: providedSegments,
  sourceWidth = 1920,
  sourceHeight = 1080,
  desktopPosterFile = 'poster-open-book.webp',
  mobilePosterFile = 'poster-mobile.webp',
  alt,
  shouldLoad,
  holdStart = 0.04,
  holdEnd = 0.9,
  timelineWaypoints,
  enableDesktopBookFit = false,
  fitBookStartGlobalFrame = 700,
  fitBookEndGlobalFrame = 754,
  focalX = 0.5,
  focalY = 0.8,
  containerRef: externalContainerRef,
  onProgressChange,
  mobileSectionIds,
  mobileSectionRanges,
  resolveMobileFrame,
  onMobileBandReleaseChange,
  onFramesChanging,
  trackAnchorId,
  mobileBandChildren,
  staticFallback,
  stageClassName = '',
  trackClassName = '',
  mobileBandClassName = '',
  mobileSectionClassName = '',
  backdropColor = '#08111f',
  children,
}) => {
  const baseUrl = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  const internalRef = useRef<HTMLDivElement | null>(null);
  const trackRef = externalContainerRef ?? internalRef;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const blobCacheRef = useRef<Map<string, Blob>>(new Map());
  const bitmapCacheRef = useRef<Map<string, ImageBitmap>>(new Map());
  const drawnUrlRef = useRef<string>('');
  const lastViewportWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 0
  );

  const segments: SequenceSegment[] = useMemo(() => {
    if (providedSegments && providedSegments.length > 0) {
      return providedSegments;
    }
    return [{ slug: sceneSlug, frameCount, sourceWidth, sourceHeight }];
  }, [providedSegments, sceneSlug, frameCount, sourceWidth, sourceHeight]);

  const totalFrames = useMemo(
    () => segments.reduce((sum, s) => sum + s.frameCount, 0),
    [segments]
  );

  const [detectedMode, setDetectedMode] = useState<ScrubMode>(() => detectScrubMode());
  const [renderFailed, setRenderFailed] = useState<boolean>(false);
  const [hasDrawnFrame, setHasDrawnFrame] = useState<boolean>(false);
  const [bandPastRelease, setBandPastRelease] = useState<boolean>(false);

  const activeMode: ScrubMode = renderFailed ? 'static' : detectedMode;
  const frameFolder: FrameAssetFolder = activeMode === 'mobile-band' ? 'mobile' : 'desktop';
  const maxDecodedBitmaps =
    activeMode === 'mobile-band' ? MOBILE_MAX_DECODED_BITMAPS : DESKTOP_MAX_DECODED_BITMAPS;
  const maxConcurrentFetches =
    activeMode === 'mobile-band' ? MOBILE_MAX_CONCURRENT_FETCHES : DESKTOP_MAX_CONCURRENT_FETCHES;
  const effectiveSourceW = activeMode === 'mobile-band' ? 768 : sourceWidth;
  const effectiveSourceH = activeMode === 'mobile-band' ? 576 : sourceHeight;

  const onProgressRef = useRef(onProgressChange);
  useEffect(() => {
    onProgressRef.current = onProgressChange;
  }, [onProgressChange]);

  const onReleaseRef = useRef(onMobileBandReleaseChange);
  useEffect(() => {
    onReleaseRef.current = onMobileBandReleaseChange;
  }, [onMobileBandReleaseChange]);

  const onFramesChangingRef = useRef(onFramesChanging);
  useEffect(() => {
    onFramesChangingRef.current = onFramesChanging;
  }, [onFramesChanging]);

  useEffect(() => {
    if (activeMode === 'static') {
      for (const bmp of bitmapCacheRef.current.values()) {
        try {
          bmp.close();
        } catch {
          // ignore already closed
        }
      }
      bitmapCacheRef.current.clear();
      drawnUrlRef.current = '';
    }
  }, [activeMode]);

  useEffect(() => {
    const bitmaps = bitmapCacheRef.current;
    const blobs = blobCacheRef.current;
    return () => {
      for (const bmp of bitmaps.values()) {
        try {
          bmp.close();
        } catch {
          // ignore
        }
      }
      bitmaps.clear();
      blobs.clear();
    };
  }, []);

  // Re-evaluate scrub mode on width/media/connection changes; ignore height-only iOS toolbar jitters
  useEffect(() => {
    const evaluateOnWidthChange = () => {
      const nextWidth = window.innerWidth;
      if (nextWidth === lastViewportWidthRef.current) return;
      lastViewportWidthRef.current = nextWidth;
      setDetectedMode(detectScrubMode());
    };
    const evaluateDirect = () => {
      lastViewportWidthRef.current = window.innerWidth;
      setDetectedMode(detectScrubMode());
    };

    window.addEventListener('resize', evaluateOnWidthChange, { passive: true });
    const mqMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const mqPointer = window.matchMedia?.('(pointer: fine)');
    mqMotion?.addEventListener?.('change', evaluateDirect);
    mqPointer?.addEventListener?.('change', evaluateDirect);

    const nav = navigator as Navigator & { connection?: NetworkConnectionLike };
    nav.connection?.addEventListener?.('change', evaluateDirect);

    return () => {
      window.removeEventListener('resize', evaluateOnWidthChange);
      mqMotion?.removeEventListener?.('change', evaluateDirect);
      mqPointer?.removeEventListener?.('change', evaluateDirect);
      nav.connection?.removeEventListener?.('change', evaluateDirect);
    };
  }, []);

  useEffect(() => {
    if (!shouldLoad || activeMode === 'static') {
      onProgressRef.current?.(1, 0, 'static', 0, 1, focalY);
      return;
    }

    let disposed = false;
    const blobCache = blobCacheRef.current;
    const bitmapCache = bitmapCacheRef.current;
    const inFlightFetches = new Map<string, AbortController>();
    const decodingUrls = new Set<string>();

    const urlByGlobal = (g: number) =>
      resolveSegmentFrame(g, segments, baseUrl, frameFolder).url;
    const globalByActiveUrl = new Map<string, number>();
    for (let g = 1; g <= totalFrames; g += 1) {
      globalByActiveUrl.set(urlByGlobal(g), g);
    }

    // Evict any leftover decoded bitmaps from a switched mode/folder immediately if above cap
    while (bitmapCache.size > maxDecodedBitmaps) {
      const firstKey = bitmapCache.keys().next().value;
      if (!firstKey) break;
      const bmp = bitmapCache.get(firstKey);
      bitmapCache.delete(firstKey);
      try {
        bmp?.close();
      } catch {
        // ignore
      }
    }

    let targetFrame = 1;
    let renderedFloatFrame = 1;
    let lastReportedFrame = -1;
    let activeFocalY = focalY;
    let lastProgress = -1;
    let lastPastRelease = false;
    let lastFramesChanging = false;
    let needsRedraw = true;
    let isScrollSettled = true;
    let settleTimerId: number | null = null;
    let rafId = 0;
    let consecutiveFailures = 0;
    let slowSampleCount = 0;
    let checkedNetworkSamples = 0;

    const pruneBlobCache = () => {
      if (blobCache.size <= MAX_BLOB_CACHE_ENTRIES) return;
      for (const key of blobCache.keys()) {
        if (!globalByActiveUrl.has(key)) {
          blobCache.delete(key);
          if (blobCache.size <= MAX_BLOB_CACHE_ENTRIES) return;
        }
      }
    };

    const evictFurthestBitmapIfNeeded = () => {
      while (bitmapCache.size > maxDecodedBitmaps) {
        let furthestKey: string | null = null;
        let maxDist = -1;
        for (const key of bitmapCache.keys()) {
          const g = globalByActiveUrl.get(key);
          const dist = g === undefined ? 10000 : Math.abs(g - targetFrame);
          if (dist > maxDist) {
            maxDist = dist;
            furthestKey = key;
          }
        }
        if (furthestKey === null) break;
        const bmp = bitmapCache.get(furthestKey);
        bitmapCache.delete(furthestKey);
        if (bmp) {
          try {
            bmp.close();
          } catch {
            // ignore
          }
        }
      }
    };

    const findBestAvailableBitmap = (
      desiredGlobal: number
    ): { frame: number; url: string; bmp: ImageBitmap } | null => {
      const exactUrl = urlByGlobal(desiredGlobal);
      const exact = bitmapCache.get(exactUrl);
      if (exact) return { frame: desiredGlobal, url: exactUrl, bmp: exact };

      let bestFrame = -1;
      let bestUrl = '';
      let bestDist = Infinity;
      for (const [url] of bitmapCache.entries()) {
        const g = globalByActiveUrl.get(url);
        if (g === undefined) continue;
        const d = Math.abs(g - desiredGlobal);
        if (d < bestDist) {
          bestDist = d;
          bestFrame = g;
          bestUrl = url;
        }
      }
      if (bestFrame !== -1) {
        const bmp = bitmapCache.get(bestUrl);
        if (bmp) return { frame: bestFrame, url: bestUrl, bmp };
      }
      return null;
    };

    const syncCanvasSize = (): { w: number; h: number } | null => {
      const canvas = canvasRef.current;
      const stage = stageRef.current;
      if (!canvas || !stage) return null;
      const wCss = stage.clientWidth;
      const hCss = stage.clientHeight;
      if (wCss <= 0 || hCss <= 0) return null;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.min(Math.round(wCss * dpr), effectiveSourceW));
      const targetH = Math.max(1, Math.min(Math.round(hCss * dpr), effectiveSourceH));

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        needsRedraw = true;
      }
      return { w: targetW, h: targetH };
    };

    const drawBitmap = (bmp: ImageBitmap, frameIdx: number, url: string) => {
      const dims = syncCanvasSize();
      const canvas = canvasRef.current;
      const stage = stageRef.current;
      if (!dims || !canvas || !stage) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const cw = dims.w;
      const ch = dims.h;
      const imgRatio = bmp.width / bmp.height;

      let coverW = cw;
      let coverH = cw / imgRatio;
      if (coverH < ch) {
        coverH = ch;
        coverW = ch * imgRatio;
      }
      const coverX = (cw - coverW) * clamp(focalX, 0, 1);
      const coverY = (ch - coverH) * clamp(activeFocalY, 0, 1);

      let drawX = coverX;
      let drawY = coverY;
      let drawW = coverW;
      let drawH = coverH;

      let fitT = 0;
      if (
        enableDesktopBookFit &&
        activeMode === 'desktop' &&
        frameIdx >= fitBookStartGlobalFrame
      ) {
        const span = Math.max(1, fitBookEndGlobalFrame - fitBookStartGlobalFrame);
        const lin = clamp((frameIdx - fitBookStartGlobalFrame) / span, 0, 1);
        fitT = lin * lin * (3 - 2 * lin);
      }

      if (fitT > 0.0005 && stage.clientWidth > 0 && stage.clientHeight > 0) {
        const fitted = computeFittedBookFrame(stage.clientWidth, stage.clientHeight);
        const sxRatio = cw / stage.clientWidth;
        const syRatio = ch / stage.clientHeight;
        const fitX = fitted.leftPx * sxRatio;
        const fitY = fitted.topPx * syRatio;
        const fitW = fitted.widthPx * sxRatio;
        const fitH = fitted.heightPx * syRatio;

        drawX = coverX + (fitX - coverX) * fitT;
        drawY = coverY + (fitY - coverY) * fitT;
        drawW = coverW + (fitW - coverW) * fitT;
        drawH = coverH + (fitH - coverH) * fitT;
      }

      // Draw seamless mirrored walnut tabletop extensions using ONLY pure outer wood strips
      if (drawX > 0.5 || drawY > 0.5 || drawX + drawW < cw - 0.5 || drawY + drawH < ch - 0.5) {
        const bw = bmp.width;
        const bh = bmp.height;
        // Sample strictly outside the navy cover (left wood <= 1.8%, right wood >= 96%, top <= 2%, bottom <= 1.8%)
        const leftWoodW = Math.max(6, Math.round(bw * 0.018));
        const rightWoodSrcX = Math.max(0, Math.round(bw * 0.962));
        const rightWoodW = Math.max(6, bw - rightWoodSrcX);
        const topWoodH = Math.max(6, Math.round(bh * 0.02));
        const botWoodSrcY = Math.max(0, Math.round(bh * 0.982));
        const botWoodH = Math.max(6, bh - botWoodSrcY);

        const rightW = Math.max(0, cw - (drawX + drawW));
        const botH = Math.max(0, ch - (drawY + drawH));

        ctx.fillStyle = '#2d1e14';
        ctx.fillRect(0, 0, cw, ch);

        if (drawY > 0.5) {
          ctx.save();
          ctx.translate(0, drawY);
          ctx.scale(1, -1);
          ctx.drawImage(bmp, 0, 0, bw, topWoodH, drawX - 1, 0, drawW + 2, drawY + 2);
          ctx.restore();
        }
        if (botH > 0.5) {
          ctx.save();
          ctx.translate(0, drawY + drawH);
          ctx.scale(1, -1);
          ctx.drawImage(
            bmp,
            0,
            botWoodSrcY,
            bw,
            botWoodH,
            drawX - 1,
            -botH - 2,
            drawW + 2,
            botH + 2
          );
          ctx.restore();
        }
        if (drawX > 0.5) {
          ctx.save();
          ctx.translate(drawX, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(bmp, 0, 0, leftWoodW, bh, 0, drawY - 1, drawX + 2, drawH + 2);
          ctx.restore();
          if (drawY > 0.5) {
            ctx.save();
            ctx.translate(drawX, drawY);
            ctx.scale(-1, -1);
            ctx.drawImage(bmp, 0, 0, leftWoodW, topWoodH, 0, 0, drawX + 2, drawY + 2);
            ctx.restore();
          }
          if (botH > 0.5) {
            ctx.save();
            ctx.translate(drawX, drawY + drawH);
            ctx.scale(-1, -1);
            ctx.drawImage(
              bmp,
              0,
              botWoodSrcY,
              leftWoodW,
              botWoodH,
              0,
              -botH - 2,
              drawX + 2,
              botH + 2
            );
            ctx.restore();
          }
        }
        if (rightW > 0.5) {
          ctx.save();
          ctx.translate(drawX + drawW, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(
            bmp,
            rightWoodSrcX,
            0,
            rightWoodW,
            bh,
            -rightW - 2,
            drawY - 1,
            rightW + 2,
            drawH + 2
          );
          ctx.restore();
          if (drawY > 0.5) {
            ctx.save();
            ctx.translate(drawX + drawW, drawY);
            ctx.scale(-1, -1);
            ctx.drawImage(
              bmp,
              rightWoodSrcX,
              0,
              rightWoodW,
              topWoodH,
              -rightW - 2,
              0,
              rightW + 2,
              drawY + 2
            );
            ctx.restore();
          }
          if (botH > 0.5) {
            ctx.save();
            ctx.translate(drawX + drawW, drawY + drawH);
            ctx.scale(-1, -1);
            ctx.drawImage(
              bmp,
              rightWoodSrcX,
              botWoodSrcY,
              rightWoodW,
              botWoodH,
              -rightW - 2,
              -botH - 2,
              rightW + 2,
              botH + 2
            );
            ctx.restore();
          }
        }
      }

      ctx.drawImage(bmp, drawX, drawY, drawW, drawH);

      drawnUrlRef.current = url;
      canvas.setAttribute('data-drawn-frame', String(frameIdx));
      canvas.setAttribute('data-decoded-count', String(bitmapCache.size));
      setHasDrawnFrame(true);
    };

    const segmentStartOffset = (segIndex: number): number => {
      let off = 0;
      for (let i = 0; i < segIndex && i < segments.length; i += 1) {
        off += segments[i].frameCount;
      }
      return off;
    };

    const computeTimelineState = (): {
      prog: number;
      globalFrame: number;
      nextFocalY: number;
      pastRelease: boolean;
    } => {
      const track = trackRef.current;
      const stage = stageRef.current;
      if (!track || !stage) {
        return { prog: 0, globalFrame: 1, nextFocalY: focalY, pastRelease: false };
      }
      const rect = track.getBoundingClientRect();

      if (activeMode === 'mobile-band') {
        const stickyTop = parseFloat(window.getComputedStyle(stage).top || '0') || 0;
        const travel = Math.max(1, track.offsetHeight - stage.offsetHeight);
        const traveled = stickyTop - rect.top;
        const globalProg = clamp(traveled / travel, 0, 1);
        const pastRelease = traveled > travel + 2;

        if (resolveMobileFrame) {
          const resolvedGlobal = resolveMobileFrame(
            clamp(traveled, 0, travel),
            travel,
            stage.offsetHeight
          );
          return {
            prog: globalProg,
            globalFrame: clamp(Math.round(resolvedGlobal), 1, totalFrames),
            nextFocalY: focalY,
            pastRelease,
          };
        }

        // Flexible mobile section-to-frame-range mapping (multi-section closing support)
        if (mobileSectionRanges && mobileSectionRanges.length > 0) {
          let cursor = 0;
          const clampedTraveled = clamp(traveled, 0, travel);
          for (let i = 0; i < mobileSectionRanges.length; i += 1) {
            const range = mobileSectionRanges[i];
            const el = document.getElementById(range.sectionId);
            const segIdx = clamp(range.segmentIndex, 0, Math.max(0, segments.length - 1));
            const frameSpan = Math.max(1, Math.abs(range.endLocalFrame - range.startLocalFrame) + 1);
            const isLast = i === mobileSectionRanges.length - 1;
            const spanPx = isLast
              ? Math.max(1, travel - cursor)
              : Math.max(frameSpan * 1.5, el?.offsetHeight || frameSpan * 1.5);
            if (clampedTraveled <= cursor + spanPx || isLast) {
              const localT = clamp((clampedTraveled - cursor) / spanPx, 0, 1);
              const rawLocal = Math.round(
                range.startLocalFrame + (range.endLocalFrame - range.startLocalFrame) * localT
              );
              const segOffset = segmentStartOffset(segIdx);
              return {
                prog: globalProg,
                globalFrame: segOffset + clamp(rawLocal, 1, segments[segIdx]?.frameCount || 1),
                nextFocalY: focalY,
                pastRelease,
              };
            }
            cursor += spanPx;
          }
        }

        // Map each segment strictly 1:1 to its own section's scroll height
        if (mobileSectionIds && mobileSectionIds.length === segments.length) {
          let cursor = 0;
          let globalOffset = 0;
          const clampedTraveled = clamp(traveled, 0, travel);
          for (let i = 0; i < segments.length; i += 1) {
            const seg = segments[i];
            const el = document.getElementById(mobileSectionIds[i]);
            const isLast = i === segments.length - 1;
            const spanPx = isLast
              ? Math.max(1, travel - cursor)
              : Math.max(seg.frameCount * 1.5, el?.offsetHeight || seg.frameCount * 1.5);
            if (clampedTraveled <= cursor + spanPx || isLast) {
              const localT = clamp((clampedTraveled - cursor) / spanPx, 0, 1);
              const localFrame = Math.round(1 + (seg.frameCount - 1) * localT);
              return {
                prog: globalProg,
                globalFrame: globalOffset + localFrame,
                nextFocalY: focalY,
                pastRelease,
              };
            }
            cursor += spanPx;
            globalOffset += seg.frameCount;
          }
        }

        const fallbackFrame = mapProgressToFrame(globalProg, totalFrames, holdStart, holdEnd);
        return { prog: globalProg, globalFrame: fallbackFrame, nextFocalY: focalY, pastRelease };
      }

      const scrollable = track.offsetHeight - window.innerHeight;
      if (scrollable <= 0) {
        return { prog: 0, globalFrame: 1, nextFocalY: focalY, pastRelease: false };
      }
      const p = clamp(-rect.top / scrollable, 0, 1);
      if (timelineWaypoints && timelineWaypoints.length > 0) {
        const mapped = mapTimelineWaypoints(p, timelineWaypoints);
        return {
          prog: p,
          globalFrame: clamp(mapped.globalFrame, 1, totalFrames),
          nextFocalY: mapped.focalY ?? focalY,
          pastRelease: false,
        };
      }
      return {
        prog: p,
        globalFrame: mapProgressToFrame(p, totalFrames, holdStart, holdEnd),
        nextFocalY: focalY,
        pastRelease: false,
      };
    };

    const decodeBlob = async (frameIdx: number, url: string, blob: Blob) => {
      if (disposed || bitmapCache.has(url) || decodingUrls.has(url)) return;
      decodingUrls.add(url);
      try {
        const bmp = await window.createImageBitmap(blob);
        if (disposed) {
          bmp.close();
          return;
        }
        bitmapCache.set(url, bmp);
        evictFurthestBitmapIfNeeded();
        const desiredUrl = urlByGlobal(targetFrame);
        if (
          url === desiredUrl ||
          Math.abs(frameIdx - targetFrame) <= 4 ||
          drawnUrlRef.current !== desiredUrl
        ) {
          needsRedraw = true;
          scheduleTick();
        }
      } catch {
        // Ignore single decode error
      } finally {
        decodingUrls.delete(url);
      }
    };

    const pumpNetworkQueue = () => {
      if (disposed) return;

      const priorities = buildPrefetchQueue(targetFrame, segments, NEXT_SCENE_PREFETCH_COUNT);

      const decodeLookahead = activeMode === 'mobile-band' ? 4 : 8;
      for (let i = 0; i < Math.min(decodeLookahead, priorities.length); i += 1) {
        const g = priorities[i];
        const url = urlByGlobal(g);
        if (!bitmapCache.has(url) && blobCache.has(url) && !decodingUrls.has(url)) {
          void decodeBlob(g, url, blobCache.get(url)!);
        }
      }

      const urgentMissing = priorities.slice(0, 7).some((g) => {
        const url = urlByGlobal(g);
        return !blobCache.has(url) && !inFlightFetches.has(url);
      });
      if (urgentMissing && inFlightFetches.size >= maxConcurrentFetches) {
        for (const [inflightUrl, controller] of inFlightFetches.entries()) {
          const g = globalByActiveUrl.get(inflightUrl);
          if (g === undefined || Math.abs(g - targetFrame) > 16) {
            controller.abort();
            inFlightFetches.delete(inflightUrl);
          }
        }
      }

      for (const g of priorities) {
        if (inFlightFetches.size >= maxConcurrentFetches) break;
        const url = urlByGlobal(g);
        if (blobCache.has(url) || inFlightFetches.has(url)) continue;

        const controller = new AbortController();
        inFlightFetches.set(url, controller);
        const fetchStartMs = performance.now();

        fetch(url, { signal: controller.signal })
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.blob();
          })
          .then((blob) => {
            inFlightFetches.delete(url);
            if (disposed) return;
            consecutiveFailures = 0;

            // Detect real Fast 3G / constrained cellular latency (>125ms per ~15KB WebP after warm-up)
            if (activeMode === 'mobile-band' && g > 1 && checkedNetworkSamples < 4) {
              const elapsedMs = performance.now() - fetchStartMs;
              checkedNetworkSamples += 1;
              if (elapsedMs >= 125) {
                slowSampleCount += 1;
                if (slowSampleCount >= 2) {
                  setRenderFailed(true);
                  return;
                }
              }
            }

            blobCache.set(url, blob);
            pruneBlobCache();
            if (g === targetFrame || Math.abs(g - targetFrame) <= 3 || g === 1) {
              void decodeBlob(g, url, blob);
            }
            pumpNetworkQueue();
          })
          .catch((err: unknown) => {
            inFlightFetches.delete(url);
            if (disposed) return;
            if ((err as { name?: string })?.name === 'AbortError') return;
            consecutiveFailures += 1;
            if (consecutiveFailures >= 8 && bitmapCache.size === 0) {
              setRenderFailed(true);
            } else {
              pumpNetworkQueue();
            }
          });
      }
    };

    const tick = () => {
      if (disposed) return;
      rafId = 0;

      const { prog, globalFrame: nextFrame, nextFocalY, pastRelease } = computeTimelineState();
      const safeTarget = isScrollSettled
        ? snapGlobalFrameOffBlend(nextFrame, segments)
        : nextFrame;

      const frameDelta = safeTarget - renderedFloatFrame;
      if (Math.abs(frameDelta) <= 0.5) {
        renderedFloatFrame = safeTarget;
      } else {
        renderedFloatFrame += frameDelta * 0.18;
      }

      const lerpedInt = clamp(Math.round(renderedFloatFrame), 1, totalFrames);
      const isSettledOnTarget = isScrollSettled && renderedFloatFrame === safeTarget;
      const displayGlobal = isSettledOnTarget
        ? snapGlobalFrameOffBlend(lerpedInt, segments)
        : lerpedInt;
      const desiredUrl = urlByGlobal(displayGlobal);
      const isAnimatingFrames = !isSettledOnTarget;

      if (isAnimatingFrames !== lastFramesChanging) {
        lastFramesChanging = isAnimatingFrames;
        onFramesChangingRef.current?.(isAnimatingFrames);
      }

      if (Math.abs(nextFocalY - activeFocalY) > 0.0005) {
        activeFocalY = nextFocalY;
        needsRedraw = true;
      }

      if (pastRelease !== lastPastRelease) {
        lastPastRelease = pastRelease;
        setBandPastRelease(pastRelease);
        onReleaseRef.current?.(pastRelease);
      }

      if (
        safeTarget !== targetFrame ||
        displayGlobal !== lastReportedFrame ||
        Math.abs(prog - lastProgress) > 0.0005
      ) {
        const frameChanged = displayGlobal !== lastReportedFrame || safeTarget !== targetFrame;
        targetFrame = safeTarget;
        lastReportedFrame = displayGlobal;
        lastProgress = prog;
        needsRedraw = true;
        if (canvasRef.current) {
          canvasRef.current.setAttribute('data-target-frame', String(nextFrame));
          canvasRef.current.setAttribute('data-drawn-frame', String(displayGlobal));
        }
        if (frameChanged || isSettledOnTarget) {
          const resolved = resolveSegmentFrame(displayGlobal, segments, baseUrl, frameFolder);
          onProgressRef.current?.(
            displayGlobal,
            prog,
            activeMode,
            resolved.segmentIndex,
            resolved.localFrame,
            activeFocalY
          );
          pumpNetworkQueue();
        }
      }

      if (!bitmapCache.has(desiredUrl) && blobCache.has(desiredUrl) && !decodingUrls.has(desiredUrl)) {
        void decodeBlob(displayGlobal, desiredUrl, blobCache.get(desiredUrl)!);
      }
      const targetUrl = urlByGlobal(safeTarget);
      if (!bitmapCache.has(targetUrl) && blobCache.has(targetUrl) && !decodingUrls.has(targetUrl)) {
        void decodeBlob(safeTarget, targetUrl, blobCache.get(targetUrl)!);
      }

      if (needsRedraw || drawnUrlRef.current !== desiredUrl) {
        const best = findBestAvailableBitmap(displayGlobal);
        if (best && (best.url !== drawnUrlRef.current || needsRedraw)) {
          drawBitmap(best.bmp, best.frame, best.url);
        }
        needsRedraw = false;
      }

      if (renderedFloatFrame !== safeTarget) {
        scheduleTick();
      }
    };

    const scheduleTick = () => {
      if (disposed || rafId !== 0) return;
      rafId = window.requestAnimationFrame(tick);
    };

    const onScroll = () => {
      isScrollSettled = false;
      if (settleTimerId !== null) window.clearTimeout(settleTimerId);
      settleTimerId = window.setTimeout(() => {
        settleTimerId = null;
        isScrollSettled = true;
        needsRedraw = true;
        scheduleTick();
      }, 55);
      scheduleTick();
    };

    const onScrollEnd = () => {
      if (settleTimerId !== null) {
        window.clearTimeout(settleTimerId);
        settleTimerId = null;
      }
      isScrollSettled = true;
      needsRedraw = true;
      scheduleTick();
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scrollend', onScrollEnd, { passive: true });

    let resizeObs: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && stageRef.current) {
      resizeObs = new ResizeObserver(() => {
        needsRedraw = true;
        scheduleTick();
      });
      resizeObs.observe(stageRef.current);
    }

    const initState = computeTimelineState();
    isScrollSettled = true;
    activeFocalY = initState.nextFocalY;
    targetFrame = snapGlobalFrameOffBlend(initState.globalFrame, segments);
    renderedFloatFrame = targetFrame;
    lastReportedFrame = targetFrame;
    lastProgress = initState.prog;
    lastPastRelease = initState.pastRelease;
    lastFramesChanging = false;
    onFramesChangingRef.current?.(false);
    setBandPastRelease(initState.pastRelease);
    onReleaseRef.current?.(initState.pastRelease);
    if (canvasRef.current) {
      canvasRef.current.setAttribute('data-target-frame', String(initState.globalFrame));
      canvasRef.current.setAttribute('data-drawn-frame', String(targetFrame));
    }
    const initResolved = resolveSegmentFrame(targetFrame, segments, baseUrl, frameFolder);
    onProgressRef.current?.(
      targetFrame,
      lastProgress,
      activeMode,
      initResolved.segmentIndex,
      initResolved.localFrame,
      activeFocalY
    );
    pumpNetworkQueue();
    scheduleTick();

    return () => {
      disposed = true;
      if (settleTimerId !== null) window.clearTimeout(settleTimerId);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('scrollend', onScrollEnd);
      resizeObs?.disconnect();
      for (const ctrl of inFlightFetches.values()) {
        ctrl.abort();
      }
      inFlightFetches.clear();
    };
  }, [
    shouldLoad,
    activeMode,
    frameFolder,
    maxDecodedBitmaps,
    maxConcurrentFetches,
    segments,
    totalFrames,
    effectiveSourceW,
    effectiveSourceH,
    holdStart,
    holdEnd,
    timelineWaypoints,
    enableDesktopBookFit,
    fitBookStartGlobalFrame,
    fitBookEndGlobalFrame,
    focalX,
    focalY,
    baseUrl,
    trackRef,
    mobileSectionIds,
    mobileSectionRanges,
    resolveMobileFrame,
  ]);

  if (activeMode === 'static' && staticFallback) {
    return <>{staticFallback}</>;
  }

  const firstSlug = segments[0]?.slug || sceneSlug;

  if (activeMode === 'mobile-band') {
    const mobileInitialSrc = `${baseUrl}/${firstSlug}/${mobilePosterFile}`;
    return (
      <div
        ref={trackRef}
        className={`nv-mobile-cinema-section ${mobileSectionClassName}`.trim()}
      >
        <div
          ref={stageRef}
          className={`nv-mobile-cinema-band ${bandPastRelease ? 'is-released' : ''} ${mobileBandClassName}`.trim()}
          style={{ backgroundColor: backdropColor }}
        >
          <img
            src={mobileInitialSrc}
            alt={alt}
            className={`nv-cine-poster ${hasDrawnFrame ? 'is-behind' : ''}`.trim()}
            style={{
              objectPosition: `${Math.round(focalX * 100)}% ${Math.round(focalY * 100)}%`,
            }}
            loading="eager"
            decoding="async"
            onError={() => setRenderFailed(true)}
          />
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className={`nv-cine-canvas ${hasDrawnFrame ? 'is-ready' : ''}`.trim()}
          />
        </div>

        <div className="nv-mobile-cinema-body">{mobileBandChildren}</div>
      </div>
    );
  }

  const posterSrc = `${baseUrl}/${firstSlug}/${desktopPosterFile}`;

  return (
    <div
      ref={trackRef}
      className={`nv-cine-track is-scrub ${trackClassName}`.trim()}
    >
      <div
        ref={stageRef}
        className={`nv-cine-stage is-scrub ${stageClassName}`.trim()}
        style={{ backgroundColor: backdropColor }}
      >
        <img
          src={posterSrc}
          alt={alt}
          className={`nv-cine-poster ${hasDrawnFrame ? 'is-behind' : ''}`.trim()}
          style={{
            objectPosition: `${Math.round(focalX * 100)}% ${Math.round(focalY * 100)}%`,
          }}
          loading="eager"
          decoding="async"
          onError={() => setRenderFailed(true)}
        />

        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={`nv-cine-canvas ${hasDrawnFrame ? 'is-ready' : ''}`.trim()}
        />

        {children}
      </div>

      {trackAnchorId && (
        <div
          id={trackAnchorId}
          aria-hidden="true"
          className="nv-track-bottom-anchor"
        />
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { User, VentureCard } from '../../shared/types';
import './landingFonts';
import { CinematicFrameSequence } from './CinematicFrameSequence';
import { ClosingEnquirySection } from './ClosingEnquirySection';
import { MobileCinematicStory, type MobileDebugTelemetry } from './MobileCinematicStory';
import { ChapterRail, type ChapterId } from './components/ChapterRail';
import { CinematicAtmosphere } from './components/CinematicAtmosphere';
import { EditorialHeading, RoleFlipBlock } from './components/MotionText';
import { StarBorder } from './components/StarBorder';
import { StoryAutoplay, type AutoplayStop } from './components/StoryAutoplay';
import { EMPTY_CONTACT_DRAFT, type ContactDraft } from './contactRequest';
import {
  clamp,
  detectScrubMode,
  detectScrubModeDiagnostic,
  findProgressForGlobalFrame,
  type ScrubMode,
  type SequenceSegment,
  type TimelineWaypoint,
} from './frameSequenceUtils';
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
import {
  getStoredMotionOverride,
  publishLandingRole,
  publishMobileMotionState,
  setStoredMotionOverride,
  subscribeLandingRoleRequest,
  subscribeMobileMotionToggle,
  type MobileMotionOverride,
} from './landingRoleBus';
import './LandingPageView.css';
import './landingPremium.css';
import './landingMotionGraphics.css';
import './landingTextMotion.css';
import './landingStory.css';

interface LandingPageViewProps {
  ventures: VentureCard[];
  currentUser: User | null;
  onExploreVentures: () => void;
  onStartOnboarding: () => void;
  onOpenLogin: (role?: 'FOUNDER' | 'INVESTOR' | 'REVIEWER', isRegister?: boolean) => void;
  onSelectVenture: (venture: VentureCard) => void;
  onNavigateToDashboard?: () => void;
}

// Normalized center X positions (0..1) of the four arches in Scene 04 (16:9 composition)
const ARCH_CENTER_X: Record<IndustryKey, number> = {
  film: 0.15,
  manufacturing: 0.385,
  real_estate: 0.62,
  technology: 0.855,
};

// Piecewise desktop scroll waypoints when a role (Founder or Investor) is active:
// Total 755 slots = Scene 01 (121) + Scene 02 (121) + Scene 03 (121) + Scene 04 (145) + Closing (247)
// Closing slots inside Scene 05 -> 06A -> 06B -> Final-Page:
// - 509..588 (closing 1..80): Scene 05 retreat (master 0..162); hold around 587..588 (master 155..162)
// - 588..595 (closing 80..87): Blend 1 (master 162..170) compressed to ~2.8-3.8 px/frame + clean-endpoint settle
// - 595..677 (closing 87..169): Scene 06A handshake (master 170..333)
// - 677..687 (closing 169..179): Blend 2 (master 333..343) compressed to ~2.8-3.8 px/frame + clean-endpoint settle
// - 687..755 (closing 179..247): Scene 06B camera approach -> Final-Page.webp (slot 247)
const DESKTOP_ROLE_WAYPOINTS: TimelineWaypoint[] = [
  { progress: 0.0, globalFrame: 1, focalY: 0.8 },
  { progress: 0.025, globalFrame: 1, focalY: 0.8 },
  { progress: 0.125, globalFrame: 121, focalY: 0.8 },
  { progress: 0.215, globalFrame: 214, focalY: 0.8 },
  { progress: 0.265, globalFrame: 242, focalY: 0.8 },
  { progress: 0.365, globalFrame: 363, focalY: 0.8 },
  { progress: 0.460, globalFrame: 464, focalY: 0.8 },
  { progress: 0.495, globalFrame: 508, focalY: 0.8 },
  { progress: 0.570, globalFrame: 508, focalY: 0.8 },
  { progress: 0.575, globalFrame: 509, focalY: 0.8 },
  { progress: 0.675, globalFrame: 587, focalY: 0.8 },
  { progress: 0.755, globalFrame: 588, focalY: 0.8 },
  { progress: 0.757, globalFrame: 595, focalY: 0.8 },
  { progress: 0.855, globalFrame: 677, focalY: 0.8 },
  { progress: 0.858, globalFrame: 687, focalY: 0.8 },
  { progress: 0.960, globalFrame: 755, focalY: 0.5 },
  { progress: 1.0, globalFrame: 755, focalY: 0.5 },
];

// Piecewise desktop scroll waypoints for Neutral visitors (staying inside scene1 + scene2 + scene-closing = 489 frames;
// zero role-branch scene3-* or scene4-* frames are ever loaded):
// - 1..121: Scene 01
// - 122..242: Scene 02 Conversation (0.235..0.285), then holds at 242 for Neutral How it works (0.315..0.425)
// - 0.425..0.455: Quiet fade through navy into closing-master frame 0 (global 243 = Arches)
// - 0.455..0.560: Neutral Industries held on Arches (global 243)
// - 0.560..1.000: Shared Closing (Scene 05 -> Blend1 -> 06A -> Blend2 -> 06B -> Final-Page 489)
const DESKTOP_NEUTRAL_WAYPOINTS: TimelineWaypoint[] = [
  { progress: 0.0, globalFrame: 1, focalY: 0.8 },
  { progress: 0.030, globalFrame: 1, focalY: 0.8 },
  { progress: 0.145, globalFrame: 121, focalY: 0.8 },
  { progress: 0.235, globalFrame: 214, focalY: 0.8 },
  { progress: 0.285, globalFrame: 242, focalY: 0.8 },
  { progress: 0.439, globalFrame: 242, focalY: 0.8 },
  { progress: 0.440, globalFrame: 243, focalY: 0.8 },
  { progress: 0.560, globalFrame: 243, focalY: 0.8 },
  { progress: 0.655, globalFrame: 321, focalY: 0.8 },
  { progress: 0.746, globalFrame: 322, focalY: 0.8 },
  { progress: 0.748, globalFrame: 329, focalY: 0.8 },
  { progress: 0.850, globalFrame: 411, focalY: 0.8 },
  { progress: 0.854, globalFrame: 421, focalY: 0.8 },
  { progress: 0.960, globalFrame: 489, focalY: 0.5 },
  { progress: 1.0, globalFrame: 489, focalY: 0.5 },
];

const CLOSING_BLEND_RANGES = [
  {
    startLocalFrame: 81,
    endLocalFrame: 86,
    prevCleanLocalFrame: 80,
    nextCleanLocalFrame: 87,
  },
  {
    startLocalFrame: 170,
    endLocalFrame: 178,
    prevCleanLocalFrame: 169,
    nextCleanLocalFrame: 179,
  },
];

declare const __NV_BUILD_TIME__: string;

function parseBrowserSummary(ua: string): string {
  const ios = ua.match(/OS (\d+[_\d]*) like Mac OS X/i);
  const safari = ua.match(/Version\/(\d+(?:\.\d+)*)/i);
  const chrome = ua.match(/Chrome\/(\d+(?:\.\d+)*)/i);
  const parts: string[] = [];
  if (ios) parts.push(`iOS ${ios[1].replace(/_/g, '.')}`);
  if (safari) parts.push(`Safari ${safari[1]}`);
  else if (chrome) parts.push(`Chrome ${chrome[1]}`);
  return parts.length > 0 ? parts.join(' / ') : 'unknown';
}

function isDesktopLandscapeFinePointer(): boolean {
  if (typeof window === 'undefined') return false;
  const fine =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: fine)').matches
      : false;
  return window.innerWidth >= 1024 && window.innerWidth > window.innerHeight && fine;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

function scrollToElement(el: HTMLElement | null) {
  if (!el) return;
  el.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block: 'start',
  });
}

function computeArchLeftPercent(archX: number, viewportWidth: number, viewportHeight: number): number {
  if (viewportWidth <= 0 || viewportHeight <= 0) return archX * 100;
  const imgRatio = 16 / 9;
  let drawW = viewportWidth;
  if (viewportWidth / viewportHeight < imgRatio) {
    drawW = viewportHeight * imgRatio;
  }
  const dx = (viewportWidth - drawW) * 0.5;
  const rawX = dx + archX * drawW;
  const minMargin = Math.min(115, viewportWidth * 0.12);
  const clampedPx = clamp(rawX, minMargin, viewportWidth - minMargin);
  return (clampedPx / viewportWidth) * 100;
}

export const LandingPageView: React.FC<LandingPageViewProps> = ({
  currentUser,
  onNavigateToDashboard,
}) => {
  const [selectedRole, setSelectedRole] = useState<VisitorRole | null>(null);
  const [hasChosenAnyRole, setHasChosenAnyRole] = useState<boolean>(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => prefersReducedMotion());

  // Text entrance plays once when the page opens, never again on scroll back
  const [isIntro, setIsIntro] = useState<boolean>(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsIntro(false), 3200);
    return () => window.clearTimeout(timer);
  }, []);
  const [isScrollCueHidden, setIsScrollCueHidden] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.scrollY > 40 : false
  );
  const [isFramesChanging, setIsFramesChanging] = useState<boolean>(false);
  const [selectedIndustry, setSelectedIndustry] = useState<IndustryKey>('film');
  const [formDraft, setFormDraft] = useState<ContactDraft>(EMPTY_CONTACT_DRAFT);
  const [mobileBandReleased, setMobileBandReleased] = useState<boolean>(false);
  const [isPointerNav, setIsPointerNav] = useState<boolean>(false);
  const [idleHintVisible, setIdleHintVisible] = useState<boolean>(false);
  const [motionOverride, setMotionOverride] = useState<MobileMotionOverride>(() =>
    getStoredMotionOverride()
  );
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    isDesktopLandscapeFinePointer()
  );
  const [isSaveData, setIsSaveData] = useState<boolean>(
    () => detectScrubModeDiagnostic().saveData === true
  );
  const [mobDebugTelemetry, setMobDebugTelemetry] = useState<MobileDebugTelemetry | null>(null);
  const [globalDebugErrors, setGlobalDebugErrors] = useState<string[]>([]);
  const mobileJumpRef = useRef<((targetId: string) => void) | null>(null);
  const mobDebugEnabled = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('mobdebug') === '1';
    } catch {
      return false;
    }
  }, []);
  const [enteredPanels, setEnteredPanels] = useState<{
    open: boolean;
    how: boolean;
    neutralHow: boolean;
    ind: boolean;
    conf: boolean;
  }>({ open: false, how: false, neutralHow: false, ind: false, conf: false });
  const [stageDims, setStageDims] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 1440, h: 900 }
  );
  const [isAutoplaying, setIsAutoplaying] = useState<boolean>(false);
  const [storyState, setStoryState] = useState<{
    segmentIndex: number;
    localFrame: number;
    progress: number;
    scrubMode: ScrubMode;
    focalY: number;
  }>(() => ({
    segmentIndex: 0,
    localFrame: 1,
    progress: 0,
    // Real mode from the first paint, so no later section's card shows over the hero
    scrubMode: detectScrubMode(),
    focalY: 0.72,
  }));

  const landingRootRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const idleHintShownCountRef = useRef<number>(0);
  const idleHintTimerRef = useRef<number | null>(null);
  const storyTrackRef = useRef<HTMLDivElement | null>(null);
  const heroOverlayRef = useRef<HTMLDivElement | null>(null);
  const openingPanelRef = useRef<HTMLDivElement | null>(null);
  const openingHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const howItWorksPanelRef = useRef<HTMLDivElement | null>(null);
  const howItWorksHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const neutralHowItWorksPanelRef = useRef<HTMLDivElement | null>(null);
  const neutralHowItWorksHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const industriesPanelRef = useRef<HTMLDivElement | null>(null);
  const industriesHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const confidentialityPanelRef = useRef<HTMLDivElement | null>(null);
  const confidentialityHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const closingBookOverlayRef = useRef<HTMLDivElement | null>(null);
  const closingHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const pendingClosingFocusRef = useRef<boolean>(false);
  const flowOpeningRef = useRef<HTMLElement | null>(null);
  const formFounderBtnRef = useRef<HTMLButtonElement | null>(null);
  const formInvestorBtnRef = useRef<HTMLButtonElement | null>(null);
  const glideCancelRef = useRef<(() => void) | null>(null);

  const pendingScrollTargetRef = useRef<{
    type: 'frame' | 'progress' | 'element' | 'none';
    globalFrame?: number;
    totalFrames?: number;
    holdStart?: number;
    holdEnd?: number;
    waypoints?: TimelineWaypoint[];
    progress?: number;
    glideToGlobalFrame?: number;
    glideToWaypoints?: TimelineWaypoint[];
    elementId?: string;
    behavior?: ScrollBehavior;
    focusHeading?: 'opening' | 'how' | 'neutralHow' | 'industries' | 'confidentiality' | 'closing';
    focusTarget?: 'bar-founder' | 'bar-investor' | 'form-founder' | 'form-investor';
  } | null>(null);

  const baseUrl = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

  const startScrollGlide = useCallback((targetY: number, onComplete?: () => void) => {
    glideCancelRef.current?.();

    if (prefersReducedMotion() || Math.abs(targetY - window.scrollY) < 2) {
      window.scrollTo({ top: targetY, behavior: 'auto' });
      onComplete?.();
      return;
    }

    const startY = window.scrollY;
    const delta = targetY - startY;
    const duration = 2200;
    let startTime: number | null = null;
    let rafId = 0;
    let stopped = false;
    let deferredListenersAttached = false;

    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const cleanup = () => {
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchstart', cancel);
      window.removeEventListener('keydown', cancel);
      window.removeEventListener('pointerdown', cancel);
      if (glideCancelRef.current === cancel) {
        glideCancelRef.current = null;
      }
    };

    const cancel = () => {
      if (stopped) return;
      stopped = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      cleanup();
    };

    glideCancelRef.current = cancel;
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchstart', cancel, { passive: true });

    const step = (now: number) => {
      if (stopped) return;
      if (!deferredListenersAttached) {
        deferredListenersAttached = true;
        window.addEventListener('keydown', cancel, { passive: true });
        window.addEventListener('pointerdown', cancel, { passive: true });
      }
      if (startTime === null) {
        startTime = now;
      }
      const elapsed = now - startTime;
      const t = clamp(elapsed / duration, 0, 1);
      const eased = easeInOutCubic(t);
      window.scrollTo({ top: Math.round(startY + delta * eased), behavior: 'auto' });

      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        stopped = true;
        cleanup();
        onComplete?.();
      }
    };

    rafId = window.requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = LANDING_HERO_COPY.pageTitle;
    document.documentElement.classList.add('nv-landing-no-scrollbar', 'nv-boot');
    return () => {
      document.title = previousTitle;
      document.documentElement.classList.remove('nv-landing-no-scrollbar', 'nv-boot');
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => {
      mq.removeEventListener?.('change', onChange);
    };
  }, []);

  useEffect(() => {
    return () => {
      glideCancelRef.current?.();
    };
  }, []);

  // Distinguish pointer navigation from keyboard navigation for programmatic focus outlines
  useEffect(() => {
    const markPointer = () => setIsPointerNav(true);
    const markKeyboard = (e: KeyboardEvent) => {
      if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ' || e.key.startsWith('Arrow')) {
        setIsPointerNav(false);
      }
    };
    window.addEventListener('pointerdown', markPointer, { passive: true });
    window.addEventListener('keydown', markKeyboard, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', markPointer);
      window.removeEventListener('keydown', markKeyboard);
    };
  }, []);

  // Only update height on desktop viewports so iOS URL-bar resizing never triggers mobile layout churn
  useEffect(() => {
    const updateDims = () => {
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      setStageDims((prev) => {
        if (nextW < 1024) {
          return prev.w === nextW ? prev : { w: nextW, h: prev.h };
        }
        return prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH };
      });
    };
    window.addEventListener('resize', updateDims, { passive: true });
    return () => window.removeEventListener('resize', updateDims);
  }, []);

  const storySegments: SequenceSegment[] = useMemo(() => {
    const base: SequenceSegment[] = [
      { slug: 'scene1', frameCount: 121, sourceWidth: 1920, sourceHeight: 1080 },
      { slug: 'scene2', frameCount: 121, sourceWidth: 1600, sourceHeight: 900 },
    ];
    const closingSeg: SequenceSegment = {
      slug: 'scene-closing',
      frameCount: 247,
      sourceWidth: 1600,
      sourceHeight: 900,
      terminalUrl: `${baseUrl}/scene-closing/Final-Page.webp`,
      blendSnapRanges: CLOSING_BLEND_RANGES,
    };
    if (selectedRole === 'FOUNDER') {
      return [
        ...base,
        { slug: 'scene3-founder', frameCount: 121, sourceWidth: 1600, sourceHeight: 900 },
        { slug: 'scene4-founder', frameCount: 145, sourceWidth: 1600, sourceHeight: 900 },
        closingSeg,
      ];
    }
    if (selectedRole === 'INVESTOR') {
      return [
        ...base,
        { slug: 'scene3-investor', frameCount: 121, sourceWidth: 1600, sourceHeight: 900 },
        { slug: 'scene4-investor', frameCount: 145, sourceWidth: 1600, sourceHeight: 900 },
        closingSeg,
      ];
    }
    // Neutral visitors stay inside the cinema using scene1 + scene2 + shared scene-closing (never loading scene3-*/scene4-*)
    return [...base, closingSeg];
  }, [selectedRole, baseUrl]);

  const closingSegmentIndex = selectedRole !== null ? 4 : 2;
  const fitBookStartGlobalFrame = selectedRole !== null ? 700 : 434;
  const fitBookEndGlobalFrame = selectedRole !== null ? 754 : 488;

  const resolveMobileFrame = useCallback(
    (traveled: number, travel: number, _bandH: number): number => {
      const trackEl = storyTrackRef.current;
      const bodyEl = trackEl?.querySelector('.nv-mobile-cinema-body') as HTMLElement | null;
      const openEl = document.getElementById('opening-question');
      const howEl = document.getElementById('how-it-works');
      const indEl = document.getElementById('industries');
      const confEl = document.getElementById('confidentiality');
      const mutEl = document.getElementById('mutual-interest');

      const bodyTopDoc = bodyEl ? bodyEl.getBoundingClientRect().top + window.scrollY : 0;
      const relTop = (el: HTMLElement | null, fb: number) =>
        el ? Math.max(0, el.getBoundingClientRect().top + window.scrollY - bodyTopDoc) : fb;

      const openY = relTop(openEl, 300);
      const howY = relTop(howEl, openY + 380);
      const indY = relTop(indEl, howY + 460);
      const confY = relTop(confEl, indY + 520);
      const confH = confEl?.offsetHeight || 340;
      const mutY = relTop(mutEl, confY + confH);

      const mapSeg = (x: number, x0: number, x1: number, f0: number, f1: number) => {
        const t = clamp((x - x0) / Math.max(1, x1 - x0), 0, 1);
        return Math.round(f0 + (f1 - f0) * t);
      };

      if (selectedRole !== null) {
        const approachStart = Math.max(indY + Math.round(145 * 1.5), confY - 260);
        const confHoldStart = Math.max(approachStart + 120, confY - 60);
        const confHoldEnd = Math.max(confHoldStart + 120, mutY - 240);
        const handEnd = Math.max(confHoldEnd + 130, Math.min(travel - 110, mutY + 50));

        if (traveled <= openY) return mapSeg(traveled, 0, openY, 1, 121);
        if (traveled <= howY) return mapSeg(traveled, openY, howY, 122, 242);
        if (traveled <= indY) return mapSeg(traveled, howY, indY, 243, 363);
        if (traveled <= approachStart) return mapSeg(traveled, indY, approachStart, 364, 508);
        if (traveled <= confHoldStart) return mapSeg(traveled, approachStart, confHoldStart, 509, 586);
        if (traveled <= confHoldEnd) return 587;
        if (traveled <= handEnd) return mapSeg(traveled, confHoldEnd, handEnd, 595, 677);
        return mapSeg(traveled, handEnd, travel, 687, 754);
      }

      // Neutral mobile-band mapping over scene1 (1..121), scene2 (122..242), and scene-closing (243..489)
      const indSwitchY = Math.max(howY + 80, indY - 120);
      const neutralApproachStart = Math.max(indY + 260, confY - 220);
      const neutralConfHoldStart = Math.max(neutralApproachStart + 110, confY - 60);
      const neutralConfHoldEnd = Math.max(neutralConfHoldStart + 120, mutY - 220);
      const neutralHandEnd = Math.max(neutralConfHoldEnd + 130, Math.min(travel - 110, mutY + 50));

      if (traveled <= openY) return mapSeg(traveled, 0, openY, 1, 121);
      if (traveled <= howY) return mapSeg(traveled, openY, howY, 122, 242);
      if (traveled <= indSwitchY) return 242; // Neutral How it works holds at end of scene2
      if (traveled <= neutralApproachStart) return 243; // Neutral Industries holds on closing-master frame 0 (arches)
      if (traveled <= neutralConfHoldStart) {
        return mapSeg(traveled, neutralApproachStart, neutralConfHoldStart, 243, 320);
      }
      if (traveled <= neutralConfHoldEnd) return 321; // closing local 79 (confidentiality)
      if (traveled <= neutralHandEnd) return mapSeg(traveled, neutralConfHoldEnd, neutralHandEnd, 329, 411);
      return mapSeg(traveled, neutralHandEnd, travel, 421, 489);
    },
    [selectedRole]
  );

  const isDesktopScrub = storyState.scrubMode === 'desktop';
  const isMobileBand = storyState.scrubMode === 'mobile-band';
  const useBookStageOverlay = isDesktopScrub && stageDims.w >= 1180 && stageDims.h >= 680;

  const holdStart = isMobileBand ? 0 : 0.04;
  const holdEnd = isMobileBand ? 1 : 0.9;
  const desktopWaypoints = isDesktopScrub
    ? selectedRole !== null
      ? DESKTOP_ROLE_WAYPOINTS
      : DESKTOP_NEUTRAL_WAYPOINTS
    : undefined;
  const totalStoryFrames = storySegments.reduce((sum, s) => sum + s.frameCount, 0);

  useLayoutEffect(() => {
    const pending = pendingScrollTargetRef.current;
    if (!pending) return;
    pendingScrollTargetRef.current = null;

    if (pending.type === 'element' && pending.elementId) {
      glideCancelRef.current?.();
      const el = document.getElementById(pending.elementId);
      el?.scrollIntoView({ behavior: pending.behavior || 'auto', block: 'start' });
    } else if (pending.type === 'progress' && storyTrackRef.current && pending.progress !== undefined) {
      glideCancelRef.current?.();
      const track = storyTrackRef.current;
      const trackTop = window.scrollY + track.getBoundingClientRect().top;
      const scrollable = Math.max(0, track.offsetHeight - window.innerHeight);
      window.scrollTo({
        top: trackTop + Math.round(scrollable * clamp(pending.progress, 0, 1)),
        behavior: pending.behavior || 'auto',
      });
    } else if (pending.type === 'frame' && storyTrackRef.current && pending.globalFrame) {
      const track = storyTrackRef.current;
      const trackTop = window.scrollY + track.getBoundingClientRect().top;
      const scrollable = Math.max(0, track.offsetHeight - window.innerHeight);
      let prog = 0;
      if (pending.waypoints && pending.waypoints.length > 0) {
        prog = findProgressForGlobalFrame(pending.globalFrame, pending.waypoints);
      } else {
        const hs = pending.holdStart ?? holdStart;
        const he = pending.holdEnd ?? holdEnd;
        const tf = pending.totalFrames ?? totalStoryFrames;
        const t = clamp((pending.globalFrame - 1) / Math.max(1, tf - 1), 0, 1);
        prog = hs + (he - hs) * t;
      }
      const targetY = trackTop + Math.round(scrollable * prog);
      glideCancelRef.current?.();
      window.scrollTo({ top: targetY, behavior: pending.behavior || 'auto' });

      if (pending.glideToGlobalFrame !== undefined && pending.glideToWaypoints) {
        const glideProg = findProgressForGlobalFrame(
          pending.glideToGlobalFrame,
          pending.glideToWaypoints
        );
        const glideTargetY = trackTop + Math.round(scrollable * glideProg);
        const focusTarget = pending.focusHeading;
        const focusCb = focusTarget
          ? () => {
              if (focusTarget === 'how') howItWorksHeadingRef.current?.focus({ preventScroll: true });
              else if (focusTarget === 'industries') {
                industriesHeadingRef.current?.focus({ preventScroll: true });
              }
            }
          : undefined;
        window.requestAnimationFrame(() => {
          startScrollGlide(glideTargetY, focusCb);
        });
        return;
      }
    }

    if (pending.focusTarget) {
      const focusTarget = pending.focusTarget;
      window.setTimeout(() => {
        if (focusTarget === 'form-founder') formFounderBtnRef.current?.focus({ preventScroll: true });
        else if (focusTarget === 'form-investor') formInvestorBtnRef.current?.focus({ preventScroll: true });
      }, 20);
    } else if (pending.focusHeading) {
      const focusDelay = pending.behavior === 'smooth' ? 420 : 20;
      const target = pending.focusHeading;
      window.setTimeout(() => {
        if (target === 'opening') openingHeadingRef.current?.focus({ preventScroll: true });
        else if (target === 'how') howItWorksHeadingRef.current?.focus({ preventScroll: true });
        else if (target === 'neutralHow') {
          neutralHowItWorksHeadingRef.current?.focus({ preventScroll: true });
        } else if (target === 'industries') industriesHeadingRef.current?.focus({ preventScroll: true });
        else if (target === 'closing') closingHeadingRef.current?.focus({ preventScroll: true });
      }, focusDelay);
    }
  }, [selectedRole, holdStart, holdEnd, totalStoryFrames, startScrollGlide]);

  const heroCopyOpacity = isDesktopScrub
    ? storyState.segmentIndex === 0
      ? Math.max(0, Math.min(1, 1 - (storyState.localFrame - 10) / 16))
      : 0
    : 1;
  const heroHidden =
    isDesktopScrub && (storyState.segmentIndex > 0 || storyState.localFrame >= 26);

  // Lines in the empty corridor between the hero and the conversation (global frames 1 to 213)
  const corridorFrame = isDesktopScrub
    ? storyState.segmentIndex === 0
      ? storyState.localFrame
      : storyState.segmentIndex === 1
        ? 121 + storyState.localFrame
        : 0
    : 0;
  const corridorOpacity = (start: number, end: number) =>
    clamp(Math.min((corridorFrame - start) / 12, (end - corridorFrame) / 12), 0, 1);

  const openingVisible = !isDesktopScrub
    ? true
    : selectedRole !== null
      ? storyState.segmentIndex === 1 && storyState.localFrame >= 92
      : storyState.segmentIndex === 1 &&
        storyState.localFrame >= 92 &&
        storyState.progress <= 0.305;

  const neutralHowItWorksVisible =
    isDesktopScrub &&
    selectedRole === null &&
    storyState.segmentIndex === 1 &&
    storyState.localFrame >= 118 &&
    storyState.progress >= 0.315 &&
    storyState.progress <= 0.425;

  // Quiet fade through midnight navy across the cut from end of Scene 02 (242) into Arches (243)
  const neutralNavyVeilOpacity = (() => {
    if (!isDesktopScrub || selectedRole !== null) return 0;
    const p = storyState.progress;
    if (p < 0.422 || p > 0.458) return 0;
    if (p <= 0.44) return clamp((p - 0.422) / 0.017, 0, 1);
    return clamp((0.458 - p) / 0.018, 0, 1);
  })();

  const howItWorksVisible =
    isDesktopScrub &&
    selectedRole !== null &&
    storyState.segmentIndex === 2 &&
    storyState.localFrame >= 34;

  const industriesVisible =
    isDesktopScrub &&
    (selectedRole !== null
      ? storyState.segmentIndex === 3 &&
        storyState.localFrame >= 100 &&
        storyState.progress <= 0.562
      : storyState.segmentIndex === 2 &&
        storyState.localFrame <= 2 &&
        storyState.progress >= 0.448 &&
        storyState.progress <= 0.562);

  const confidentialityVisible =
    isDesktopScrub &&
    storyState.segmentIndex === closingSegmentIndex &&
    storyState.localFrame >= 68 &&
    storyState.localFrame <= 80 &&
    storyState.progress <= 0.746;

  const closingBookVisible =
    useBookStageOverlay &&
    storyState.segmentIndex === closingSegmentIndex &&
    storyState.localFrame >= 247;

  useEffect(() => {
    if (reducedMotion || !isDesktopScrub) return;
    const needOpen = openingVisible && !enteredPanels.open;
    const needHow = howItWorksVisible && !enteredPanels.how;
    const needNeutralHow = neutralHowItWorksVisible && !enteredPanels.neutralHow;
    const needInd = industriesVisible && !enteredPanels.ind;
    const needConf = confidentialityVisible && !enteredPanels.conf;
    if (!needOpen && !needHow && !needNeutralHow && !needInd && !needConf) return;
    const raf = window.requestAnimationFrame(() => {
      setEnteredPanels((prev) => ({
        open: prev.open || openingVisible,
        how: prev.how || howItWorksVisible,
        neutralHow: prev.neutralHow || neutralHowItWorksVisible,
        ind: prev.ind || industriesVisible,
        conf: prev.conf || confidentialityVisible,
      }));
    });
    return () => window.cancelAnimationFrame(raf);
  }, [
    reducedMotion,
    isDesktopScrub,
    openingVisible,
    howItWorksVisible,
    neutralHowItWorksVisible,
    industriesVisible,
    confidentialityVisible,
    enteredPanels,
  ]);

  useEffect(() => {
    if (useBookStageOverlay && closingBookVisible && pendingClosingFocusRef.current) {
      pendingClosingFocusRef.current = false;
      window.requestAnimationFrame(() => {
        closingHeadingRef.current?.focus({ preventScroll: true });
      });
    }
  }, [useBookStageOverlay, closingBookVisible]);

  // Focus guards apply strictly on desktop full-bleed scrub overlays
  useEffect(() => {
    if (!isDesktopScrub) return;
    const active = document.activeElement;
    if (!active || !(active instanceof HTMLElement)) return;
    if (heroHidden && heroOverlayRef.current?.contains(active)) {
      active.blur();
    } else if (!openingVisible && openingPanelRef.current?.contains(active)) {
      active.blur();
    } else if (!neutralHowItWorksVisible && neutralHowItWorksPanelRef.current?.contains(active)) {
      active.blur();
    } else if (selectedRole && !howItWorksVisible && howItWorksPanelRef.current?.contains(active)) {
      active.blur();
    } else if (!industriesVisible && industriesPanelRef.current?.contains(active)) {
      active.blur();
    } else if (!closingBookVisible && closingBookOverlayRef.current?.contains(active)) {
      active.blur();
    }
  }, [
    isDesktopScrub,
    heroHidden,
    openingVisible,
    neutralHowItWorksVisible,
    howItWorksVisible,
    industriesVisible,
    closingBookVisible,
    selectedRole,
  ]);

  const handleStoryProgress = useCallback(
    (
      _globalFrame: number,
      progress: number,
      scrubMode: ScrubMode,
      segmentIndex: number,
      localFrame: number,
      focalY: number
    ) => {
      setStoryState((prev) =>
        prev.segmentIndex === segmentIndex &&
        prev.localFrame === localFrame &&
        Math.abs(prev.progress - progress) < 0.0005 &&
        Math.abs(prev.focalY - focalY) < 0.001 &&
        prev.scrubMode === scrubMode
          ? prev
          : { segmentIndex, localFrame, progress, scrubMode, focalY }
      );
    },
    []
  );

  const jumpToTarget = useCallback(
    (
      opts: { globalFrame?: number; progress?: number; waypoints?: TimelineWaypoint[] },
      useGlideIfLong: boolean = false,
      focusHeading?: 'opening' | 'how' | 'neutralHow' | 'industries' | 'confidentiality' | 'closing'
    ) => {
      const track = storyTrackRef.current;
      if (!track || !isDesktopScrub) return;
      const trackTop = window.scrollY + track.getBoundingClientRect().top;
      const scrollable = Math.max(0, track.offsetHeight - window.innerHeight);
      const activeWaypoints = opts.waypoints ?? desktopWaypoints;
      let prog = opts.progress ?? 0;
      if (opts.progress === undefined && opts.globalFrame !== undefined) {
        if (activeWaypoints && activeWaypoints.length > 0) {
          prog = findProgressForGlobalFrame(opts.globalFrame, activeWaypoints);
        } else {
          const t = clamp((opts.globalFrame - 1) / Math.max(1, totalStoryFrames - 1), 0, 1);
          prog = holdStart + (holdEnd - holdStart) * t;
        }
      }
      const targetY = trackTop + Math.round(scrollable * clamp(prog, 0, 1));
      const distance = Math.abs(targetY - window.scrollY);
      const focusCb = () => {
        if (focusHeading === 'opening') openingHeadingRef.current?.focus({ preventScroll: true });
        else if (focusHeading === 'how') howItWorksHeadingRef.current?.focus({ preventScroll: true });
        else if (focusHeading === 'neutralHow') {
          neutralHowItWorksHeadingRef.current?.focus({ preventScroll: true });
        } else if (focusHeading === 'industries') {
          industriesHeadingRef.current?.focus({ preventScroll: true });
        } else if (focusHeading === 'confidentiality') {
          confidentialityHeadingRef.current?.focus({ preventScroll: true });
        } else if (focusHeading === 'closing') closingHeadingRef.current?.focus({ preventScroll: true });
      };

      if (useGlideIfLong && distance > 850 && !prefersReducedMotion()) {
        startScrollGlide(targetY, focusCb);
        return;
      }

      glideCancelRef.current?.();
      const behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';
      window.scrollTo({ top: targetY, behavior });
      if (focusHeading) {
        const delay = behavior === 'smooth' ? 420 : 20;
        window.setTimeout(focusCb, delay);
      }
    },
    [isDesktopScrub, desktopWaypoints, totalStoryFrames, holdStart, holdEnd, startScrollGlide]
  );

  // Hide the hero scroll cue past 40px of scroll and bring it back whenever returning < 40px
  useEffect(() => {
    const onScrollCue = () => {
      const y = window.scrollY;
      setIsScrollCueHidden((prev) => {
        if (y > 40) return true;
        if (y < 40) return false;
        return prev;
      });
    };
    onScrollCue();
    window.addEventListener('scroll', onScrollCue, { passive: true });
    return () => window.removeEventListener('scroll', onScrollCue);
  }, []);

  // Sync scrub mode across viewport resize, orientation changes, and reduced-motion toggles
  useEffect(() => {
    const syncMode = () => {
      const diag = detectScrubModeDiagnostic();
      setReducedMotion((prev) => (prev === diag.reducedMotion ? prev : diag.reducedMotion));
      setIsSaveData((prev) => (prev === (diag.saveData === true) ? prev : diag.saveData === true));
      const desk = isDesktopLandscapeFinePointer();
      setIsDesktopViewport((prev) => (prev === desk ? prev : desk));
    };
    syncMode();
    window.addEventListener('resize', syncMode, { passive: true });
    window.addEventListener('orientationchange', syncMode, { passive: true });
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    mq?.addEventListener?.('change', syncMode);
    return () => {
      window.removeEventListener('resize', syncMode);
      window.removeEventListener('orientationchange', syncMode);
      mq?.removeEventListener?.('change', syncMode);
    };
  }, []);

  const handleMobileJumpReady = useCallback((fn: (targetId: string) => void) => {
    mobileJumpRef.current = fn;
  }, []);

  const handleMotionToggle = useCallback((next: 'play' | 'reduce') => {
    setStoredMotionOverride(next);
    setMotionOverride(next);
  }, []);

  useEffect(() => {
    return subscribeMobileMotionToggle((next) => {
      handleMotionToggle(next);
    });
  }, [handleMotionToggle]);

  // Capture global errors + unhandled rejections for ?mobdebug=1 across ALL modes
  useEffect(() => {
    if (!mobDebugEnabled) return;
    const appendErr = (msg: string) => {
      const clean = msg.slice(0, 140);
      setGlobalDebugErrors((prev) => [...prev, clean].slice(-5));
    };
    const onErr = (ev: ErrorEvent) => appendErr(`err: ${ev.message || 'unknown'}`);
    const onRej = (ev: PromiseRejectionEvent) => {
      const r = ev.reason;
      appendErr(`rej: ${r instanceof Error ? r.message : String(r ?? 'rejected')}`);
    };
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
    };
  }, [mobDebugEnabled]);

  // Desktop reduced-motion unchanged. Mobile keeps old stacked page ONLY for saveData === true.
  const useMobilePortraitCinema = !isDesktopViewport && !isSaveData;
  // Never turn film on automatically when OS reduced motion is set unless user explicitly chose 'play'.
  const mobileStillMode =
    motionOverride === 'reduce' ? true : motionOverride === 'play' ? false : reducedMotion;

  useEffect(() => {
    publishMobileMotionState({
      showMenuToggle: useMobilePortraitCinema,
      isStillMode: mobileStillMode,
    });
    return () => publishMobileMotionState({ showMenuToggle: false, isStillMode: false });
  }, [useMobilePortraitCinema, mobileStillMode]);

  // Publish selected role to LandingHeader and reset on unmount
  useEffect(() => {
    publishLandingRole(selectedRole);
  }, [selectedRole]);

  useEffect(() => {
    return () => publishLandingRole(null);
  }, []);

  // Narrow-screen (< 1180px) fixed 2px gold scroll progress line updated via rAF
  useEffect(() => {
    let rafId = 0;
    const updateProgress = () => {
      rafId = 0;
      const fillEl = progressFillRef.current;
      if (!fillEl || window.innerWidth >= 1180) return;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const ratio = maxScroll > 0 ? clamp(window.scrollY / maxScroll, 0, 1) : 0;
      fillEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
    };
    const scheduleUpdate = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(updateProgress);
    };
    updateProgress();
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, []);

  const isIdleHintBlockedRef = useRef<() => boolean>(() => true);
  useEffect(() => {
    isIdleHintBlockedRef.current = () => {
      if (!isDesktopScrub && !isMobileBand) return true;
      const y = window.scrollY;
      const vh = window.innerHeight;
      const docH = document.documentElement.scrollHeight;
      if (y <= 40 || y + vh >= docH - 40) return true;

      const root = landingRootRef.current;
      const active = document.activeElement;
      if (
        root &&
        active instanceof HTMLElement &&
        root.contains(active) &&
        active.matches('input, textarea, select, button, [contenteditable="true"]')
      ) {
        return true;
      }

      if (isDesktopScrub) {
        if (openingVisible || closingBookVisible) return true;
        return false;
      }

      // Mobile band: block when Scene 02 (role choice) or 06C form is active in view
      const bandEl = storyTrackRef.current?.querySelector('.nv-mobile-cinema-band') as HTMLElement | null;
      const readableTop = bandEl ? Math.max(0, bandEl.getBoundingClientRect().bottom) : vh * 0.42;
      const midY = (readableTop + vh) * 0.5;
      const openingEl = flowOpeningRef.current;
      if (openingEl) {
        const r = openingEl.getBoundingClientRect();
        if (r.height > 0 && r.top <= midY && r.bottom >= midY) return true;
      }
      const formEl = document.getElementById('request-conversation');
      if (formEl) {
        const r = formEl.getBoundingClientRect();
        if (r.height > 0 && r.top < vh * 0.85 && r.bottom > readableTop + 40) return true;
      }
      return false;
    };
  }, [isDesktopScrub, isMobileBand, openingVisible, closingBookVisible]);

  // Hide idle hint immediately if state changes into a blocked scene/focus/boundary
  useEffect(() => {
    if (!idleHintVisible) return;
    if (isIdleHintBlockedRef.current()) {
      const raf = window.requestAnimationFrame(() => setIdleHintVisible(false));
      return () => window.cancelAnimationFrame(raf);
    }
  }, [idleHintVisible, isDesktopScrub, isMobileBand, openingVisible, closingBookVisible]);

  // Idle scroll hint: 5s idle, max 3 times per visit, never in static mode / Scene 02 / 06C / top / end / focused control
  useEffect(() => {
    if (!isDesktopScrub && !isMobileBand) {
      if (idleHintTimerRef.current !== null) {
        window.clearTimeout(idleHintTimerRef.current);
        idleHintTimerRef.current = null;
      }
      return;
    }

    const scheduleIdleCheck = () => {
      if (idleHintTimerRef.current !== null) {
        window.clearTimeout(idleHintTimerRef.current);
        idleHintTimerRef.current = null;
      }
      if (idleHintShownCountRef.current >= 3) return;
      idleHintTimerRef.current = window.setTimeout(() => {
        idleHintTimerRef.current = null;
        if (idleHintShownCountRef.current >= 3) return;
        if (isIdleHintBlockedRef.current()) return;
        idleHintShownCountRef.current += 1;
        setIdleHintVisible(true);
      }, 5000);
    };

    const onScrollOrInput = () => {
      setIdleHintVisible(false);
      scheduleIdleCheck();
    };

    const onFocusIn = (e: FocusEvent) => {
      const root = landingRootRef.current;
      const target = e.target;
      if (
        root &&
        target instanceof HTMLElement &&
        root.contains(target) &&
        target.matches('input, textarea, select, button, [contenteditable="true"]')
      ) {
        setIdleHintVisible(false);
        if (idleHintTimerRef.current !== null) {
          window.clearTimeout(idleHintTimerRef.current);
          idleHintTimerRef.current = null;
        }
      }
    };

    const onFocusOut = () => {
      scheduleIdleCheck();
    };

    scheduleIdleCheck();
    window.addEventListener('scroll', onScrollOrInput, { passive: true });
    window.addEventListener('wheel', onScrollOrInput, { passive: true });
    window.addEventListener('touchstart', onScrollOrInput, { passive: true });
    window.addEventListener('touchmove', onScrollOrInput, { passive: true });
    window.addEventListener('keydown', onScrollOrInput, { passive: true });
    const root = landingRootRef.current;
    root?.addEventListener('focusin', onFocusIn);
    root?.addEventListener('focusout', onFocusOut);

    return () => {
      if (idleHintTimerRef.current !== null) {
        window.clearTimeout(idleHintTimerRef.current);
        idleHintTimerRef.current = null;
      }
      window.removeEventListener('scroll', onScrollOrInput);
      window.removeEventListener('wheel', onScrollOrInput);
      window.removeEventListener('touchstart', onScrollOrInput);
      window.removeEventListener('touchmove', onScrollOrInput);
      window.removeEventListener('keydown', onScrollOrInput);
      root?.removeEventListener('focusin', onFocusIn);
      root?.removeEventListener('focusout', onFocusOut);
    };
  }, [isDesktopScrub, isMobileBand]);

  const handleSelectRole = (
    role: VisitorRole | null,
    origin: 'opening' | 'how-it-works' | 'industries' | 'bar' | 'contact-form'
  ) => {
    if (role !== null && !hasChosenAnyRole) {
      setHasChosenAnyRole(true);
    }
    const prevRole = selectedRole;
    if (role === prevRole) {
      return;
    }

    const inScene2PanelWindow =
      storyState.segmentIndex === 1 && storyState.progress <= 0.305;
    const inNeutralHowWindow =
      prevRole === null &&
      storyState.segmentIndex === 1 &&
      storyState.progress > 0.305;
    const inNeutralIndustriesWindow =
      prevRole === null &&
      storyState.segmentIndex === 2 &&
      storyState.localFrame <= 10;
    const inSharedClosing =
      storyState.segmentIndex === closingSegmentIndex &&
      !(prevRole === null && storyState.localFrame <= 10);

    const currentScene2GlobalFrame = clamp(
      121 + (storyState.segmentIndex === 1 ? storyState.localFrame : 121),
      213,
      242
    );

    if (isDesktopScrub) {
      if (prevRole === null && role !== null) {
        if (storyState.segmentIndex === 0) {
          // Shared Scene 01: keep scroll position / local frame
          pendingScrollTargetRef.current = {
            type: 'frame',
            globalFrame: clamp(storyState.localFrame, 1, 121),
            waypoints: DESKTOP_ROLE_WAYPOINTS,
            behavior: 'auto',
          };
        } else if (origin === 'how-it-works' || inNeutralHowWindow) {
          // Neutral How it works -> sync at frame 242 and glide 2.2s to role Scene 03 (instant under reduced motion)
          pendingScrollTargetRef.current = prefersReducedMotion()
            ? {
                type: 'frame',
                globalFrame: 340,
                waypoints: DESKTOP_ROLE_WAYPOINTS,
                behavior: 'auto',
                focusHeading: 'how',
              }
            : {
                type: 'frame',
                globalFrame: 242,
                waypoints: DESKTOP_ROLE_WAYPOINTS,
                behavior: 'auto',
                glideToGlobalFrame: 340,
                glideToWaypoints: DESKTOP_ROLE_WAYPOINTS,
                focusHeading: 'how',
              };
        } else if (origin === 'industries' || inNeutralIndustriesWindow) {
          // Neutral Industries -> sync into arches and glide 2.2s to role Scene 04 arches (instant under reduced motion)
          pendingScrollTargetRef.current = prefersReducedMotion()
            ? {
                type: 'frame',
                globalFrame: 508,
                waypoints: DESKTOP_ROLE_WAYPOINTS,
                behavior: 'auto',
                focusHeading: 'industries',
              }
            : {
                type: 'frame',
                globalFrame: 472,
                waypoints: DESKTOP_ROLE_WAYPOINTS,
                behavior: 'auto',
                glideToGlobalFrame: 508,
                glideToWaypoints: DESKTOP_ROLE_WAYPOINTS,
                focusHeading: 'industries',
              };
        } else if (inSharedClosing || origin === 'contact-form') {
          // Shared Scenes 05 / 06A / 06B / 06C: preserve exact closing frame without re-typing
          const closingLocal =
            origin === 'contact-form'
              ? 247
              : clamp(storyState.localFrame, 1, 247);
          pendingScrollTargetRef.current = {
            type: 'frame',
            globalFrame: 508 + closingLocal,
            waypoints: DESKTOP_ROLE_WAYPOINTS,
            behavior: 'auto',
            focusTarget:
              origin === 'contact-form'
                ? role === 'FOUNDER'
                  ? 'form-founder'
                  : 'form-investor'
                : undefined,
          };
        } else if (inScene2PanelWindow || origin === 'opening') {
          pendingScrollTargetRef.current = {
            type: 'frame',
            globalFrame: currentScene2GlobalFrame,
            waypoints: DESKTOP_ROLE_WAYPOINTS,
            behavior: 'auto',
          };
        }
      } else if (prevRole !== null && role === null) {
        if (storyState.segmentIndex === 0) {
          pendingScrollTargetRef.current = {
            type: 'frame',
            globalFrame: clamp(storyState.localFrame, 1, 121),
            waypoints: DESKTOP_NEUTRAL_WAYPOINTS,
            behavior: 'auto',
          };
        } else if (storyState.segmentIndex === 1) {
          pendingScrollTargetRef.current = {
            type: 'frame',
            globalFrame: currentScene2GlobalFrame,
            waypoints: DESKTOP_NEUTRAL_WAYPOINTS,
            behavior: 'auto',
          };
        } else if (storyState.segmentIndex === 2) {
          pendingScrollTargetRef.current = {
            type: 'progress',
            progress: 0.37,
            behavior: 'auto',
            focusHeading: 'neutralHow',
          };
        } else if (storyState.segmentIndex === 3) {
          pendingScrollTargetRef.current = {
            type: 'progress',
            progress: 0.5,
            behavior: 'auto',
            focusHeading: 'industries',
          };
        } else {
          // Shared closing (Scene 05 / 06): keep exact closing frame cleanly
          pendingScrollTargetRef.current = {
            type: 'frame',
            globalFrame: 242 + clamp(storyState.localFrame, 1, 247),
            waypoints: DESKTOP_NEUTRAL_WAYPOINTS,
            behavior: 'auto',
          };
        }
      } else if (prevRole !== null && role !== null) {
        if (origin === 'contact-form') {
          pendingScrollTargetRef.current = {
            type: 'none',
            focusTarget: role === 'FOUNDER' ? 'form-founder' : 'form-investor',
          };
        } else if (origin === 'bar') {
          pendingScrollTargetRef.current = {
            type: 'none',
            focusTarget: role === 'FOUNDER' ? 'bar-founder' : 'bar-investor',
          };
        }
      }
    } else if (origin === 'contact-form' && role !== null) {
      pendingScrollTargetRef.current = {
        type: 'none',
        focusTarget: role === 'FOUNDER' ? 'form-founder' : 'form-investor',
      };
    } else if (origin === 'bar' && role !== null) {
      pendingScrollTargetRef.current = {
        type: 'none',
        focusTarget: role === 'FOUNDER' ? 'bar-founder' : 'bar-investor',
      };
    }

    setSelectedRole(role);
  };

  const handleSelectRoleRef = useRef(handleSelectRole);
  useEffect(() => {
    handleSelectRoleRef.current = handleSelectRole;
  });

  useEffect(() => {
    return subscribeLandingRoleRequest((role) => {
      handleSelectRoleRef.current(role, 'bar');
    });
  }, []);

  const handleScrollToSection = useCallback(
    (id: string) => {
      glideCancelRef.current?.();
      pendingClosingFocusRef.current = false;
      if (useMobilePortraitCinema && mobileJumpRef.current) {
        mobileJumpRef.current(id);
        return;
      }
      if (isDesktopScrub) {
        const useGlide = true;
        if (id === 'hero-scene' || id === 'entrance') {
          jumpToTarget({ globalFrame: 1 }, useGlide);
          return;
        }
        if (id === 'opening-question' || id === 'conversation') {
          jumpToTarget({ globalFrame: 228 }, useGlide, 'opening');
          return;
        }
        if (id === 'how-it-works') {
          if (selectedRole !== null) {
            jumpToTarget({ globalFrame: 340 }, useGlide, 'how');
          } else {
            jumpToTarget({ progress: 0.37 }, useGlide, 'neutralHow');
          }
          return;
        }
        if (id === 'industries') {
          if (selectedRole !== null) {
            jumpToTarget({ globalFrame: 508 }, useGlide, 'industries');
          } else {
            jumpToTarget({ progress: 0.5 }, useGlide, 'industries');
          }
          return;
        }
        if (id === 'confidentiality') {
          jumpToTarget(
            { globalFrame: selectedRole !== null ? 587 : 321 },
            useGlide,
            'confidentiality'
          );
          return;
        }
        if (
          (id === 'request-conversation' || id === 'your-page') &&
          useBookStageOverlay &&
          storyTrackRef.current
        ) {
          if (closingBookVisible) {
            jumpToTarget({ progress: 1 }, false, 'closing');
          } else {
            pendingClosingFocusRef.current = true;
            jumpToTarget({ progress: 1 }, useGlide, 'closing');
            window.setTimeout(() => {
              pendingClosingFocusRef.current = false;
            }, 3500);
          }
          return;
        }
      }
      scrollToElement(document.getElementById(id));
        if (id === 'request-conversation') {
        const delay = prefersReducedMotion() ? 20 : 480;
        window.setTimeout(() => {
          closingHeadingRef.current?.focus({ preventScroll: true });
        }, delay);
      }
    },
    [useMobilePortraitCinema, isDesktopScrub, selectedRole, useBookStageOverlay, closingBookVisible, jumpToTarget]
  );

  const autoplayStops = useMemo((): AutoplayStop[] => {
    if (!desktopWaypoints) return [];
    const frame = (globalFrame: number) => findProgressForGlobalFrame(globalFrame, desktopWaypoints);
    const hasRole = selectedRole !== null;
    // During the industries hold the light walks through all four arches
    const tourIndustries = (t: number) => {
      const items = LANDING_INDUSTRIES.items;
      const next = Math.min(items.length - 1, Math.floor(t * items.length));
      setSelectedIndustry(items[next].key);
    };
    return [
      { progress: frame(236), hold: hasRole ? 5000 : 5500 },
      hasRole ? { progress: frame(350), hold: 6500 } : { progress: 0.37, hold: 5000 },
      { progress: hasRole ? frame(508) + 0.03 : 0.5, hold: 12000, onHold: tourIndustries },
      { progress: frame(hasRole ? 587 : 321) + 0.02, hold: 7000 },
      { progress: 1, hold: 0 },
    ];
  }, [desktopWaypoints, selectedRole]);

  const cancelGlide = useCallback(() => glideCancelRef.current?.(), []);

  const handleSelectChapter = useCallback(
    (chapterId: ChapterId) => {
      if (chapterId === 'entrance') handleScrollToSection('hero-scene');
      else if (chapterId === 'conversation') handleScrollToSection('opening-question');
      else if (chapterId === 'how-it-works') handleScrollToSection('how-it-works');
      else if (chapterId === 'industries') handleScrollToSection('industries');
      else if (chapterId === 'confidentiality') handleScrollToSection('confidentiality');
      else if (chapterId === 'your-page') handleScrollToSection('request-conversation');
    },
    [handleScrollToSection]
  );

  const activeChapter: ChapterId = (() => {
    if (closingBookVisible || (storyState.segmentIndex === closingSegmentIndex && storyState.localFrame >= 240)) {
      return 'your-page';
    }
    if (
      confidentialityVisible ||
      (storyState.segmentIndex === closingSegmentIndex &&
        storyState.localFrame >= 50 &&
        storyState.localFrame < 240)
    ) {
      return 'confidentiality';
    }
    if (
      industriesVisible ||
      (selectedRole !== null && storyState.segmentIndex === 3) ||
      (selectedRole === null &&
        storyState.segmentIndex === closingSegmentIndex &&
        storyState.localFrame < 50 &&
        storyState.progress >= 0.44)
    ) {
      return 'industries';
    }
    if (
      howItWorksVisible ||
      neutralHowItWorksVisible ||
      (selectedRole !== null && storyState.segmentIndex === 2) ||
      (selectedRole === null && storyState.segmentIndex === 1 && storyState.progress > 0.305)
    ) {
      return 'how-it-works';
    }
    if (openingVisible || storyState.segmentIndex === 1) {
      return 'conversation';
    }
    return 'entrance';
  })();

  const activeIndustryObj =
    LANDING_INDUSTRIES.items.find((i) => i.key === selectedIndustry) || LANDING_INDUSTRIES.items[0];

  const openingRoleCopy =
    selectedRole === 'FOUNDER'
      ? LANDING_OPENING_COPY.founder
      : selectedRole === 'INVESTOR'
        ? LANDING_OPENING_COPY.investor
        : null;

  const howItWorksRoleCopy =
    selectedRole === 'FOUNDER'
      ? LANDING_HOW_IT_WORKS.founder
      : selectedRole === 'INVESTOR'
        ? LANDING_HOW_IT_WORKS.investor
        : null;

  const confidentialityRoleCopy =
    selectedRole === 'FOUNDER'
      ? LANDING_DISCLOSURE_COPY.founder
      : selectedRole === 'INVESTOR'
        ? LANDING_DISCLOSURE_COPY.investor
        : LANDING_DISCLOSURE_COPY.neutral;

  const confidentialityOverlayOpacity = (() => {
    if (!isDesktopScrub || storyState.segmentIndex !== closingSegmentIndex) return 0;
    const f = storyState.localFrame;
    const p = storyState.progress;
    // Appear on navy wall from slot 68..76, hold at closing 79..80, fade out completely before Blend 1 (slot 81)
    if (f < 68 || f > 80 || p > 0.746) return 0;
    if (f < 75) return clamp((f - 68) / 7, 0, 1);
    if (p > 0.735) return clamp((0.746 - p) / 0.011, 0, 1);
    return 1;
  })();

  useEffect(() => {
    const listener = (e: Event) => {
      const detail = (e as CustomEvent<{ targetId?: string }>).detail;
      if (detail?.targetId) {
        e.preventDefault();
        handleScrollToSection(detail.targetId);
      }
    };
    window.addEventListener('nivesha:landing-jump', listener);
    return () => window.removeEventListener('nivesha:landing-jump', listener);
  }, [handleScrollToSection]);

  const handleIndustryKeyDown = (e: React.KeyboardEvent, currentIndex: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const items = LANDING_INDUSTRIES.items;
    const nextIndex = (currentIndex + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
    setSelectedIndustry(items[nextIndex].key);
    // Move focus too, so holding the arrow key walks through all four
    const tabs = e.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]');
    tabs?.[nextIndex]?.focus({ preventScroll: true });
  };

  const [openingWordCount, setOpeningWordCount] = useState<number>(5);
  const [howWordCount, setHowWordCount] = useState<number>(7);
  const [neutralHowWordCount, setNeutralHowWordCount] = useState<number>(3);
  const [industriesWordCount, setIndustriesWordCount] = useState<number>(7);
  const [confidentialityWordCount, setConfidentialityWordCount] = useState<number>(6);

  const revealBodyClass = (
    entered: boolean,
    enableAnim: boolean
  ): string => {
    if (!enableAnim || reducedMotion) return '';
    return entered ? 'nv-body-reveal-active' : 'nv-body-reveal-pending';
  };

  const revealBodyStyle = (
    entered: boolean,
    wordCount: number,
    enableAnim: boolean
  ): React.CSSProperties | undefined => {
    if (!enableAnim || reducedMotion || !entered) return undefined;
    return { animationDelay: `${Math.min(540, wordCount * 60 + 80)}ms` };
  };

  const renderIndustryPanelContent = (
    canFocus: boolean,
    showStaticArchTabs: boolean,
    animateMotion: boolean = false
  ) => {
    const headingText =
      selectedRole === 'FOUNDER'
        ? LANDING_INDUSTRIES.founderHeading
        : selectedRole === 'INVESTOR'
          ? LANDING_INDUSTRIES.investorHeading
          : LANDING_INDUSTRIES.neutralHeading;
    const subText =
      selectedRole === 'FOUNDER'
        ? ''
        : selectedRole === 'INVESTOR'
          ? ''
          : LANDING_INDUSTRIES.neutralSub;

    return (
      <div className="nv-industries-card nv-smoked-glass">
        <div className="nv-industries-card-header">
          <div>
            <p className="nv-industries-disclaimer">{LANDING_INDUSTRIES.disclaimer}</p>
            <EditorialHeading
              as="h2"
              id="industries-heading"
              headingRef={!showStaticArchTabs ? industriesHeadingRef : undefined}
              tabIndex={-1}
              className="nv-industries-heading"
              text={headingText}
              isVisible={animateMotion ? industriesVisible : true}
              reducedMotion={!animateMotion || reducedMotion}
              blurInOnEnter={animateMotion}
              flipOnChange={animateMotion}
              onWordsCount={setIndustriesWordCount}
            />
            {subText && (
              <p
                className={`nv-industries-sub ${revealBodyClass(enteredPanels.ind, animateMotion)}`.trim()}
                style={revealBodyStyle(enteredPanels.ind, industriesWordCount, animateMotion)}
              >
                {subText}
              </p>
            )}
          </div>
        </div>

        {showStaticArchTabs && (
          <div className="nv-industry-tabstrip" role="tablist" aria-label={LANDING_INDUSTRIES.tablistLabel}>
            {LANDING_INDUSTRIES.items.map((item, idx) => {
              const isSelected = selectedIndustry === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  tabIndex={canFocus ? undefined : -1}
                  className={`nv-industry-tab-btn ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => setSelectedIndustry(item.key)}
                  onKeyDown={(e) => handleIndustryKeyDown(e, idx)}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        )}

        <div
          id="nv-industry-tabpanel"
          role="tabpanel"
          aria-label={activeIndustryObj.label}
          className={`nv-industry-detail-grid ${revealBodyClass(enteredPanels.ind, animateMotion)}`.trim()}
          style={revealBodyStyle(enteredPanels.ind, industriesWordCount, animateMotion)}
        >
          <div key={`example-${activeIndustryObj.key}`} className="nv-industry-example-col">
            <span className="nv-industry-badge">{activeIndustryObj.label}</span>
            <p className="nv-industry-example-text">{activeIndustryObj.example}</p>
          </div>

          {selectedRole === 'FOUNDER' ? (
            <div key={`qa-${activeIndustryObj.key}`} className="nv-industry-qa-col">
              <h3 className="nv-industry-question">{activeIndustryObj.founderQuestion}</h3>
              <p className="nv-industry-detail">
                <span className="nv-industry-lookat-label">{LANDING_INDUSTRIES.lookAtLabel}</span>{' '}
                {activeIndustryObj.lookAt}
              </p>
            </div>
          ) : selectedRole === 'INVESTOR' ? (
            <div key={`qa-${activeIndustryObj.key}`} className="nv-industry-qa-col">
              <h3 className="nv-industry-question">{activeIndustryObj.investorQuestion}</h3>
              <p className="nv-industry-detail">
                <span className="nv-industry-lookat-label">{LANDING_INDUSTRIES.lookAtLabel}</span>{' '}
                {activeIndustryObj.lookAt}
              </p>
            </div>
          ) : (
            <div className="nv-industry-neutral-wrap">
              <div className="nv-industry-neutral-questions">
                <div className="nv-industry-neutral-q-col">
                  <span className="nv-industry-q-label">{LANDING_INDUSTRIES.forFoundersLabel}</span>
                  <p className="nv-industry-question-sm">{activeIndustryObj.founderQuestion}</p>
                </div>
                <div className="nv-industry-neutral-q-col">
                  <span className="nv-industry-q-label">{LANDING_INDUSTRIES.forInvestorsLabel}</span>
                  <p className="nv-industry-question-sm">{activeIndustryObj.investorQuestion}</p>
                </div>
              </div>
              <p className="nv-industry-detail nv-industry-neutral-lookat">
                <span className="nv-industry-lookat-label">{LANDING_INDUSTRIES.lookAtLabel}</span>{' '}
                {activeIndustryObj.lookAt}
              </p>
            </div>
          )}
        </div>
      </div>
    );
  };

  const heroInner = (animateHero: boolean) => (
    <div className="nv-hero-copy">
      <h1 className="nv-hero-headline">
        <span
          className={`nv-hero-line ${animateHero && !reducedMotion ? 'nv-hero-line-first' : ''}`.trim()}
        >
          {LANDING_HERO_COPY.headlineLead}
        </span>
        <em
          className={`nv-hero-line nv-hero-headline-italic ${animateHero && !reducedMotion ? 'is-dia-sweep' : ''}`.trim()}
        >
          {LANDING_HERO_COPY.headlineItalic}
        </em>
      </h1>
      <p className="nv-hero-subhead">{LANDING_HERO_COPY.subheadline}</p>
      <p className="nv-hero-sub">{LANDING_HERO_COPY.methodLine}</p>
    </div>
  );

  const renderRoleStarButtons = (
    canFocus: boolean,
    origin: 'opening' | 'how-it-works',
    includeNotSure: boolean
  ) => (
    <div className="nv-opening-choice-block">
      <span className="nv-section-eyebrow">{LANDING_OPENING_COPY.chooseViewLabel}</span>
      <div
        className="nv-opening-choice-row"
        role="group"
        aria-label={LANDING_OPENING_COPY.chooseViewLabel}
      >
        <StarBorder
          color="#C6A56B"
          trailColor="#C6A56B"
          stars={1}
          duration={6}
          thickness={1.25}
          radius={6}
          trailLength={0.35}
          glow={0.5}
          sparkle={false}
          hover="lap"
          clickPulse={true}
          theme="dark"
          backgroundColor="rgba(16,25,35,0.75)"
          textColor="#F3F0E9"
          borderColor="rgba(198,165,107,0.35)"
          isSelected={selectedRole === 'FOUNDER'}
          shinyLabel={!hasChosenAnyRole}
          label={LANDING_OPENING_COPY.founderOption}
          tabIndex={canFocus ? undefined : -1}
          aria-pressed={selectedRole === 'FOUNDER'}
          onClick={() => handleSelectRole('FOUNDER', origin)}
        >
          {LANDING_OPENING_COPY.founderOption}
        </StarBorder>
        <StarBorder
          color="#C6A56B"
          trailColor="#C6A56B"
          stars={1}
          duration={6}
          thickness={1.25}
          radius={6}
          trailLength={0.35}
          glow={0.5}
          sparkle={false}
          hover="lap"
          clickPulse={true}
          theme="dark"
          backgroundColor="rgba(16,25,35,0.75)"
          textColor="#F3F0E9"
          borderColor="rgba(198,165,107,0.35)"
          isSelected={selectedRole === 'INVESTOR'}
          shinyLabel={!hasChosenAnyRole}
          label={LANDING_OPENING_COPY.investorOption}
          tabIndex={canFocus ? undefined : -1}
          aria-pressed={selectedRole === 'INVESTOR'}
          onClick={() => handleSelectRole('INVESTOR', origin)}
        >
          {LANDING_OPENING_COPY.investorOption}
        </StarBorder>
        {includeNotSure && (
          <button
            type="button"
            tabIndex={canFocus ? undefined : -1}
            aria-pressed={selectedRole === null}
            className={`nv-not-sure-btn ${selectedRole === null ? 'is-active' : ''}`}
            onClick={() => handleSelectRole(null, 'opening')}
          >
            {LANDING_OPENING_COPY.notSureOption}
          </button>
        )}
      </div>
    </div>
  );

  const openingCardContent = (canFocus: boolean, animateMotion: boolean) => {
    const headingText = openingRoleCopy
      ? openingRoleCopy.heading
      : LANDING_OPENING_COPY.neutral.heading;

    return (
      <div className="nv-opening-card nv-smoked-glass">
        {openingRoleCopy && (
          <span className="nv-section-eyebrow">{openingRoleCopy.eyebrow}</span>
        )}
        <EditorialHeading
          as="h2"
          id="opening-question-heading"
          headingRef={openingHeadingRef}
          tabIndex={-1}
          className="nv-opening-heading"
          text={headingText}
          isVisible={animateMotion ? openingVisible : true}
          reducedMotion={!animateMotion || reducedMotion}
          blurInOnEnter={animateMotion}
          flipOnChange={animateMotion}
          onWordsCount={setOpeningWordCount}
        />

        <div
          className={revealBodyClass(enteredPanels.open, animateMotion)}
          style={revealBodyStyle(enteredPanels.open, openingWordCount, animateMotion)}
        >
          {openingRoleCopy ? (
            openingRoleCopy.paragraphs.map((p, idx) => (
              <p key={idx} className="nv-opening-body">
                {p}
              </p>
            ))
          ) : (
            <p className="nv-opening-body">{LANDING_OPENING_COPY.neutral.body}</p>
          )}

          {renderRoleStarButtons(canFocus, 'opening', true)}

          <div className="nv-opening-actions">
            {openingRoleCopy && (
              <button
                type="button"
                tabIndex={canFocus ? undefined : -1}
                className="nv-opening-cta nv-btn-primary-light nv-btn-shine-hover"
                onClick={() => handleScrollToSection('request-conversation')}
              >
                <span className="nv-btn-label">{openingRoleCopy.ctaLabel}</span>
              </button>
            )}
            <button
              type="button"
              tabIndex={canFocus ? undefined : -1}
              className="nv-opening-howitworks-link"
              onClick={() => handleScrollToSection('how-it-works')}
            >
              {openingRoleCopy
                ? LANDING_HERO_COPY.fallbackLink
                : LANDING_OPENING_COPY.neutral.fallbackLink}{' '}
              &darr;
            </button>
          </div>
          <p className="nv-illustration-note">{LANDING_OPENING_COPY.illustrationCaption}</p>
        </div>
      </div>
    );
  };

  const howItWorksCardContent = (canFocus: boolean, animateMotion: boolean) =>
    howItWorksRoleCopy ? (
      <div className="nv-howitworks-card nv-smoked-glass">
        <span className="nv-section-eyebrow">
          {howItWorksRoleCopy.label ?? howItWorksRoleCopy.eyebrow}
        </span>
        <EditorialHeading
          as="h2"
          id="how-it-works-heading"
          headingRef={howItWorksHeadingRef}
          tabIndex={-1}
          className="nv-howitworks-heading"
          text={howItWorksRoleCopy.heading}
          isVisible={animateMotion ? howItWorksVisible : true}
          reducedMotion={!animateMotion || reducedMotion}
          blurInOnEnter={animateMotion}
          flipOnChange={animateMotion}
          onWordsCount={setHowWordCount}
        />
        <div
          className={revealBodyClass(enteredPanels.how, animateMotion)}
          style={revealBodyStyle(enteredPanels.how, howWordCount, animateMotion)}
        >
          <ol className="nv-steps-list">
            {howItWorksRoleCopy.steps.map((step) => (
              <li key={step.number} className="nv-step-item">
                <span className="nv-step-num" aria-hidden="true">
                  {step.number}
                </span>
                <div>
                  <h3 className="nv-step-title">{step.title}</h3>
                  <p className="nv-step-body">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="nv-howitworks-footer">
            <button
              type="button"
              tabIndex={canFocus ? undefined : -1}
              className="nv-opening-secondary nv-btn-secondary-rise nv-btn-secondary-on-dark"
              onClick={() => handleScrollToSection('industries')}
            >
              <span className="nv-btn-rise-label">{LANDING_HOW_IT_WORKS.exploreLink}</span>
              <span className="nv-btn-rise-arrow" aria-hidden="true">
                &darr;
              </span>
            </button>
          </div>
        </div>
      </div>
    ) : null;

  const neutralHowItWorksCardContent = (canFocus: boolean, animateMotion: boolean) => (
    <div className="nv-neutral-how-card nv-smoked-glass">
      <span className="nv-section-eyebrow">{LANDING_HOW_IT_WORKS.neutral.eyebrow}</span>
      <EditorialHeading
        as="h2"
        id="how-it-works-heading"
        headingRef={neutralHowItWorksHeadingRef}
        tabIndex={-1}
        className="nv-howitworks-heading"
        text={LANDING_HOW_IT_WORKS.neutral.heading}
        isVisible={animateMotion ? neutralHowItWorksVisible : true}
        reducedMotion={!animateMotion || reducedMotion}
        blurInOnEnter={animateMotion}
        flipOnChange={animateMotion}
        onWordsCount={setNeutralHowWordCount}
      />
      <div
        className={revealBodyClass(enteredPanels.neutralHow, animateMotion)}
        style={revealBodyStyle(enteredPanels.neutralHow, neutralHowWordCount, animateMotion)}
      >
        <p className="nv-opening-body">{LANDING_HOW_IT_WORKS.neutral.body}</p>
        {renderRoleStarButtons(canFocus, 'how-it-works', false)}
        <div className="nv-opening-actions">
          <button
            type="button"
            tabIndex={canFocus ? undefined : -1}
            className="nv-opening-howitworks-link"
            onClick={() => handleScrollToSection('industries')}
          >
            {LANDING_HOW_IT_WORKS.exploreLink} &darr;
          </button>
        </div>
      </div>
    </div>
  );

  const staticScene3Poster =
    selectedRole === 'FOUNDER'
      ? `${baseUrl}/scene3-founder/poster.webp`
      : selectedRole === 'INVESTOR'
        ? `${baseUrl}/scene3-investor/poster.webp`
        : `${baseUrl}/scene2/poster.webp`;

  const staticScene4Poster =
    selectedRole === 'FOUNDER'
      ? `${baseUrl}/scene4-founder/poster.webp`
      : selectedRole === 'INVESTOR'
        ? `${baseUrl}/scene4-investor/poster.webp`
        : `${baseUrl}/scene-closing/desktop/frame_0001.webp`;

  // Reading-order flow below the pinned 4:3 mobile cinema band (both Role and Neutral stay inside cinema)
  const mobileBandFlowContent = (
    <div className="nv-mobile-flow-stack">
      <section
        id="hero-scene"
        className="nv-mobile-flow-hero nv-mobile-scroll-target"
        aria-label="Ottobon Ventures introduction"
      >
        <div className="nv-hero-overlay nv-hero-static-panel">{heroInner(true)}</div>
      </section>

      <section
        id="opening-question"
        ref={flowOpeningRef}
        className="nv-opening-overlay nv-opening-static-panel is-visible nv-mobile-scroll-target"
        aria-labelledby="opening-question-heading"
      >
        {openingCardContent(true, false)}
      </section>

      <section
        id="how-it-works"
        className="nv-static-band nv-mobile-howitworks nv-mobile-scroll-target"
        aria-labelledby="how-it-works-heading"
      >
        <div className="nv-static-panel-wrap">
          {howItWorksRoleCopy
            ? howItWorksCardContent(true, false)
            : neutralHowItWorksCardContent(true, false)}
        </div>
      </section>

      <section
        id="industries"
        className="nv-static-band nv-band-ivory nv-mobile-industries-band nv-mobile-scroll-target"
        aria-labelledby="industries-heading"
      >
        <div className="nv-static-panel-wrap nv-industries-static-wrap">
          {renderIndustryPanelContent(true, true, false)}
        </div>
      </section>

      <section
        id="confidentiality"
        className="nv-static-band nv-band-navy nv-mobile-confidentiality nv-mobile-scroll-target"
        aria-labelledby="confidentiality-heading-mobile"
      >
        <div className="nv-static-panel-wrap">
          <div className="nv-disclosure-editorial is-dark">
            <span className="nv-section-eyebrow">
              {selectedRole ? (selectedRole === 'FOUNDER' ? 'For Founders · ' : 'For Investors · ') : ''}
              {confidentialityRoleCopy.eyebrow}
            </span>
            <h2 id="confidentiality-heading-mobile" className="nv-anchor-heading is-light">
              {confidentialityRoleCopy.heading}
            </h2>
            <ol className="nv-disclosure-stages is-light">
              {confidentialityRoleCopy.stages.map((stage) => (
                <li key={stage.number} className="nv-disclosure-stage-item">
                  <span className="nv-disclosure-stage-num" aria-hidden="true">
                    {stage.number}
                  </span>
                  <div>
                    <h3 className="nv-disclosure-stage-title">{stage.title}</h3>
                    <p className="nv-disclosure-stage-body">{stage.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="nv-disclosure-trust is-light">{confidentialityRoleCopy.trustStatement}</p>
            {confidentialityRoleCopy.trustNote && (
              <p className="nv-disclosure-note is-light">{confidentialityRoleCopy.trustNote}</p>
            )}
            <p className="nv-disclosure-service is-light">
              {LANDING_DISCLOSURE_COPY.serviceStatement}
            </p>
          </div>
        </div>
      </section>

      <section
        id="mutual-interest"
        className="nv-static-band nv-mobile-mutual nv-mobile-scroll-target"
        aria-label="When both sides are ready."
      />
    </div>
  );

  const staticFallbackLayout = (
    <div className="nv-static-story">
      <section
        id="hero-scene"
        className="nv-static-scene nv-scene1-static"
        aria-label="Ottobon Ventures introduction"
      >
        <img
          src={
            stageDims.w >= 768 || (stageDims.w === 0 && typeof window !== 'undefined' && window.innerWidth >= 768)
              ? `${baseUrl}/scene1/desktop/frame_0001.webp`
              : `${baseUrl}/scene1/poster-mobile.webp`
          }
          alt="A founder in cream and an investor in navy standing on opposite sides of an open navy book leading into a sunlit stone gallery"
          className="nv-cine-poster"
          loading="eager"
          decoding="async"
        />
        <div className="nv-hero-overlay nv-hero-static-panel">{heroInner(false)}</div>
      </section>

      <section
        id="opening-question"
        ref={flowOpeningRef}
        className="nv-static-scene nv-scene2-static"
        aria-labelledby="opening-question-heading"
      >
        <img
          src={`${baseUrl}/scene2/poster.webp`}
          alt="A founder in cream and an investor in navy speaking in a sunlit stone colonnade"
          className="nv-cine-poster"
          loading="lazy"
          decoding="async"
        />
        <div ref={openingPanelRef} className="nv-opening-overlay nv-opening-static-panel is-visible">
          {openingCardContent(true, false)}
        </div>
      </section>

      <section id="how-it-works" className="nv-static-scene nv-scene3-static">
        <img
          src={staticScene3Poster}
          alt={
            selectedRole === 'FOUNDER'
              ? 'Founder looking ahead toward the stone gallery arches'
              : selectedRole === 'INVESTOR'
                ? 'Investor looking toward the gallery of businesses'
                : 'Founder and investor speaking in the stone gallery'
          }
          className="nv-cine-poster"
          loading="lazy"
          decoding="async"
        />
        <div className="nv-static-band nv-band-navy">
          <div className="nv-static-panel-wrap">
            {howItWorksRoleCopy
              ? howItWorksCardContent(true, false)
              : neutralHowItWorksCardContent(true, false)}
          </div>
        </div>
      </section>

      <section id="industries" className="nv-static-scene nv-scene4-static">
        <img
          src={staticScene4Poster}
          alt="Four stone gallery arches showing Film production, Manufacturing, Construction, and Technology startups"
          className="nv-cine-poster"
          loading="lazy"
          decoding="async"
        />
        <div className="nv-static-band nv-band-ivory">
          <div className="nv-static-panel-wrap nv-industries-static-wrap">
            {renderIndustryPanelContent(true, true, false)}
          </div>
        </div>
      </section>

      <section
        id="confidentiality"
        className="nv-static-scene nv-scene5-static"
        aria-labelledby="confidentiality-heading-static"
      >
        <img
          src={`${baseUrl}/scene-closing/poster-meeting.webp`}
          alt="A founder in cream and an investor in navy seated opposite each other across the open Ottobon book containing the four architectural arches"
          className="nv-cine-poster"
          loading="lazy"
          decoding="async"
        />
        <div className="nv-static-band nv-band-navy">
          <div className="nv-static-panel-wrap">
            <div className="nv-disclosure-editorial is-dark">
              <span className="nv-section-eyebrow">{confidentialityRoleCopy.eyebrow}</span>
              <h2 id="confidentiality-heading-static" className="nv-anchor-heading is-light">
                {confidentialityRoleCopy.heading}
              </h2>
              <ol className="nv-disclosure-stages is-light">
                {confidentialityRoleCopy.stages.map((stage) => (
                  <li key={stage.number} className="nv-disclosure-stage-item">
                    <span className="nv-disclosure-stage-num" aria-hidden="true">
                      {stage.number}
                    </span>
                    <div>
                      <h3 className="nv-disclosure-stage-title">{stage.title}</h3>
                      <p className="nv-disclosure-stage-body">{stage.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="nv-disclosure-trust is-light">{confidentialityRoleCopy.trustStatement}</p>
              {confidentialityRoleCopy.trustNote && (
                <p className="nv-disclosure-note is-light">{confidentialityRoleCopy.trustNote}</p>
              )}
              <p className="nv-disclosure-service is-light">
                {LANDING_DISCLOSURE_COPY.serviceStatement}
              </p>
            </div>
          </div>
        </div>
      </section>

      <section
        id="mutual-interest"
        className="nv-static-scene nv-scene6a-static"
        aria-label="When both sides are ready."
      >
        <img
          src={`${baseUrl}/scene-closing/poster-handshake.webp`}
          alt="Founder and investor shaking hands warmly across the open Ottobon book"
          className="nv-cine-poster"
          loading="lazy"
          decoding="async"
        />
      </section>
    </div>
  );

  return (
    <div
      ref={landingRootRef}
      className={`nv-landing-cinematic ${!useMobilePortraitCinema && isMobileBand ? 'is-mobile-band' : ''} ${!useMobilePortraitCinema && mobileBandReleased ? 'is-mobile-band-released' : ''} ${useMobilePortraitCinema ? 'is-mobile-portrait-cinema' : ''} ${isPointerNav ? 'is-pointer-nav' : ''} ${selectedRole ? 'has-role-bar' : ''} ${isIntro ? 'is-intro' : ''} ${isAutoplaying ? 'is-autoplaying' : ''}`.trim()}
    >
      {/* Narrow-screen (< 1180px) fixed gold scroll progress line (hidden when portrait cinema provides its own) */}
      {!useMobilePortraitCinema && (
        <div className="nv-scroll-progress-track" aria-hidden="true">
          <div ref={progressFillRef} className="nv-scroll-progress-fill" />
        </div>
      )}

      {currentUser && onNavigateToDashboard && (
        <div className="nv-signedin-bar">
          <div className="nv-signedin-bar-inner">
            <span className="nv-signedin-label">
              Signed in as {currentUser.full_name} ({currentUser.role.toLowerCase()})
            </span>
            <button type="button" onClick={onNavigateToDashboard} className="nv-signedin-btn">
              Go to your{' '}
              {currentUser.role === 'FOUNDER'
                ? 'Founder Dashboard'
                : currentUser.role === 'INVESTOR'
                  ? 'Investor Dashboard'
                  : 'Review Desk'}{' '}
              &rarr;
            </button>
          </div>
        </div>
      )}

      {useMobilePortraitCinema ? (
        <MobileCinematicStory
          baseUrl={baseUrl}
          selectedRole={selectedRole}
          onSelectRole={(role, origin) => handleSelectRole(role, origin)}
          selectedIndustry={selectedIndustry}
          onSelectIndustry={setSelectedIndustry}
          formDraft={formDraft}
          onChangeDraft={(patch) => setFormDraft((prev) => ({ ...prev, ...patch }))}
          stillMode={mobileStillMode}
          onRequestPlayFilm={() => handleMotionToggle('play')}
          onJumpReady={handleMobileJumpReady}
          onDebugTelemetry={mobDebugEnabled ? setMobDebugTelemetry : undefined}
          closingHeadingRef={closingHeadingRef}
          formFounderBtnRef={formFounderBtnRef}
          formInvestorBtnRef={formInvestorBtnRef}
        />
      ) : (
        <>
          {/* ── CONTINUOUS SINGLE-CAMERA STAGE (Desktop fullscreen OR Mobile 4:3 Cinema Band) ── */}
          <section id="story-stage" aria-label="Ottobon Ventures walkthrough">
        <CinematicFrameSequence
          segments={storySegments}
          sourceWidth={1920}
          sourceHeight={1080}
          desktopPosterFile="poster-open-book.webp"
          mobilePosterFile="poster-mobile.webp"
          alt="A continuous architectural passage from the open Ottobon book through founder-investor conversation to four industry arches"
          shouldLoad={true}
          holdStart={holdStart}
          holdEnd={holdEnd}
          timelineWaypoints={desktopWaypoints}
          enableDesktopBookFit={useBookStageOverlay}
          fitBookStartGlobalFrame={fitBookStartGlobalFrame}
          fitBookEndGlobalFrame={fitBookEndGlobalFrame}
          focalX={0.5}
          focalY={0.72}
          containerRef={storyTrackRef}
          onProgressChange={handleStoryProgress}
          onFramesChanging={setIsFramesChanging}
          stageClassName={`nv-story-stage ${isFramesChanging ? 'is-frames-changing' : ''}`.trim()}
          trackClassName={`nv-story-track ${selectedRole ? 'is-role-active' : 'is-neutral-active'}`.trim()}
          backdropColor="#08111f"
          resolveMobileFrame={isMobileBand ? resolveMobileFrame : undefined}
          onMobileBandReleaseChange={setMobileBandReleased}
          mobileBandChildren={mobileBandFlowContent}
          staticFallback={staticFallbackLayout}
        >
          <CinematicAtmosphere
            scene={closingBookVisible ? 'your-page' : activeChapter}
            role={selectedRole}
            isScrubbing={isFramesChanging}
            isAutoplaying={isAutoplaying}
            reducedMotion={reducedMotion}
          />

          {/* Quiet navy fade veil between neutral Scene 02 end and closing-master arches */}
          {neutralNavyVeilOpacity > 0 && (
            <div
              aria-hidden="true"
              className="nv-neutral-navy-veil"
              style={{ opacity: neutralNavyVeilOpacity }}
            />
          )}

          {/* Desktop overlays (hidden on mobile-band / static) */}
          <div
            aria-hidden="true"
            className={`nv-hero-sky-scrim ${heroHidden ? 'is-hidden' : ''}`}
            style={{ opacity: heroCopyOpacity }}
          />

          <div
            id="hero-scene"
            ref={heroOverlayRef}
            className={`nv-hero-overlay ${heroHidden ? 'is-hidden' : ''}`}
            style={{ opacity: heroCopyOpacity }}
            aria-hidden={heroHidden}
          >
            {heroInner(true)}
          </div>

          <div className="nv-corridor-lines">
            <p className="nv-corridor-line" style={{ opacity: corridorOpacity(28, 98) }}>
              <span>{LANDING_HERO_COPY.corridorFirst}</span>
            </p>
            <p className="nv-corridor-line" style={{ opacity: corridorOpacity(104, 188) }}>
              <span>{LANDING_HERO_COPY.corridorSecond}</span>
              <em>{LANDING_HERO_COPY.corridorThird}</em>
            </p>
          </div>

          <div
            className={`nv-scroll-cue ${heroHidden || isScrollCueHidden ? 'is-dismissed' : ''}`}
            style={{ opacity: isScrollCueHidden ? 0 : heroCopyOpacity }}
            aria-hidden={heroHidden || isScrollCueHidden}
          >
            <span className="nv-scroll-cue-caption">{LANDING_HERO_COPY.scrollCue}</span>
            <span className="nv-scroll-cue-chevron" aria-hidden="true">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="M2.5 4.25L6 7.75L9.5 4.25"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </div>

          <div
            id="opening-question"
            ref={openingPanelRef}
            className={`nv-opening-overlay ${openingVisible ? 'is-visible' : 'is-pending'}`}
            aria-hidden={!openingVisible}
          >
            {openingCardContent(openingVisible, true)}
          </div>

          {selectedRole ? (
            <div
              id="how-it-works-stage"
              ref={howItWorksPanelRef}
              className={`nv-howitworks-overlay ${selectedRole === 'FOUNDER' ? 'is-side-right' : 'is-side-left'} ${howItWorksVisible ? 'is-visible' : 'is-pending'}`}
              aria-hidden={!howItWorksVisible}
            >
              {howItWorksCardContent(howItWorksVisible, true)}
            </div>
          ) : (
            <div
              id="neutral-how-it-works-stage"
              ref={neutralHowItWorksPanelRef}
              className={`nv-opening-overlay nv-neutral-how-overlay ${neutralHowItWorksVisible ? 'is-visible' : 'is-pending'}`}
              aria-hidden={!neutralHowItWorksVisible}
            >
              {neutralHowItWorksCardContent(neutralHowItWorksVisible, true)}
            </div>
          )}

          <div
            id="industries-stage"
            ref={industriesPanelRef}
            className={`nv-industries-overlay ${industriesVisible ? 'is-visible' : 'is-pending'}`}
            aria-hidden={!industriesVisible}
          >
            <div className="nv-arch-light-layer" aria-hidden="true">
              {LANDING_INDUSTRIES.items.map((item) => (
                <span
                  key={item.key}
                  className={`nv-arch-light ${selectedIndustry === item.key ? 'is-lit' : ''}`}
                  style={{
                    left: `${computeArchLeftPercent(ARCH_CENTER_X[item.key], stageDims.w, stageDims.h).toFixed(2)}%`,
                  }}
                />
              ))}
            </div>
            <div className="nv-arch-hotspot-layer" role="tablist" aria-label="Industries">
              {LANDING_INDUSTRIES.items.map((item, idx) => {
                const isSelected = selectedIndustry === item.key;
                const leftPct = computeArchLeftPercent(
                  ARCH_CENTER_X[item.key],
                  stageDims.w,
                  stageDims.h
                );
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    tabIndex={industriesVisible ? undefined : -1}
                    style={{ left: `${leftPct.toFixed(2)}%` }}
                    className={`nv-arch-hotspot-btn ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => setSelectedIndustry(item.key)}
                    onKeyDown={(e) => handleIndustryKeyDown(e, idx)}
                  >
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="nv-industries-dock">
              {renderIndustryPanelContent(industriesVisible, false, true)}
            </div>
          </div>

          <div
            id="confidentiality-stage"
            ref={confidentialityPanelRef}
            className={`nv-confidentiality-overlay ${confidentialityVisible ? 'is-visible' : 'is-pending'}`}
            style={{ opacity: confidentialityOverlayOpacity }}
            aria-hidden={!confidentialityVisible}
          >
            <div className="nv-confidentiality-wall">
              <EditorialHeading
                as="span"
                className="nv-confidentiality-eyebrow"
                text={confidentialityRoleCopy.eyebrow}
                isVisible={confidentialityVisible}
                reducedMotion={reducedMotion}
                blurInOnEnter={false}
                flipOnChange={true}
              />
              <EditorialHeading
                as="h2"
                headingRef={confidentialityHeadingRef}
                tabIndex={-1}
                className="nv-confidentiality-heading"
                text={confidentialityRoleCopy.heading}
                isVisible={confidentialityVisible}
                reducedMotion={reducedMotion}
                blurInOnEnter={true}
                flipOnChange={true}
                onWordsCount={setConfidentialityWordCount}
              />
              <div className="nv-confidentiality-rule" aria-hidden="true" />
            </div>

            <div
              className={`nv-confidentiality-lower nv-smoked-glass ${revealBodyClass(enteredPanels.conf, true)}`.trim()}
              style={revealBodyStyle(enteredPanels.conf, confidentialityWordCount, true)}
            >
              <RoleFlipBlock
                flipKey={selectedRole === 'INVESTOR' ? 'investor' : 'founder'}
                isVisible={confidentialityVisible}
                reducedMotion={reducedMotion}
                className="nv-confidentiality-flip"
              >
                <div className="nv-confidentiality-lower-inner">
                  <ol className="nv-disclosure-stages is-compact">
                    {confidentialityRoleCopy.stages.map((stage) => (
                      <li key={stage.number} className="nv-disclosure-stage-item">
                        <span className="nv-disclosure-stage-num" aria-hidden="true">
                          {stage.number}
                        </span>
                        <div>
                          <h3 className="nv-disclosure-stage-title">{stage.title}</h3>
                          <p className="nv-disclosure-stage-body">{stage.body}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                  <div className="nv-confidentiality-meta">
                    <p className="nv-confidentiality-trust">
                      {confidentialityRoleCopy.trustStatement}
                    </p>
                    {confidentialityRoleCopy.trustNote && (
                      <p className="nv-confidentiality-note">
                        {confidentialityRoleCopy.trustNote}
                      </p>
                    )}
                  </div>
                </div>
              </RoleFlipBlock>
            </div>
          </div>

          {useBookStageOverlay && (
            <div
              ref={closingBookOverlayRef}
              className={`nv-closing-book-overlay ${closingBookVisible ? 'is-visible' : 'is-pending'}`}
              aria-hidden={!closingBookVisible}
            >
              <ClosingEnquirySection
                selectedRole={selectedRole}
                onChangeRole={(role) => handleSelectRole(role, 'contact-form')}
                draft={formDraft}
                onChangeDraft={(patch) => setFormDraft((prev) => ({ ...prev, ...patch }))}
                variant="book-overlay"
                stageDims={stageDims}
                baseUrl={baseUrl}
                isInteractive={closingBookVisible}
                isSettled={closingBookVisible && storyState.localFrame >= 247 && !isFramesChanging}
                reducedMotion={reducedMotion}
                headingRef={closingHeadingRef}
                founderRoleRef={formFounderBtnRef}
                investorRoleRef={formInvestorBtnRef}
              />
            </div>
          )}

          {/* B3 Desktop Chapter Rail (>= 1180px only, hidden over Scene 06C book spread) */}
          <ChapterRail
            activeChapter={activeChapter}
            isHidden={!useBookStageOverlay || closingBookVisible}
            isDimmed={howItWorksVisible || neutralHowItWorksVisible || industriesVisible}
            onSelectChapter={handleSelectChapter}
          />
        </CinematicFrameSequence>
      </section>

      {/* Scene 06C Interactive Book Spread (shown in-flow whenever desktop full-stage book overlay is not active) */}
      {!useBookStageOverlay && (
        <section
          id="request-conversation"
          className="nv-closing-editorial-band"
          aria-labelledby="request-conversation-editorial-heading"
        >
          <ClosingEnquirySection
            selectedRole={selectedRole}
            onChangeRole={(role) => handleSelectRole(role, 'contact-form')}
            draft={formDraft}
            onChangeDraft={(patch) => setFormDraft((prev) => ({ ...prev, ...patch }))}
            variant="book-editorial"
            stageDims={stageDims}
            baseUrl={baseUrl}
            isInteractive={true}
            isSettled={true}
            reducedMotion={reducedMotion}
            hideBookBanner={isDesktopScrub}
            headingRef={closingHeadingRef}
            founderRoleRef={formFounderBtnRef}
            investorRoleRef={formInvestorBtnRef}
          />
        </section>
      )}

      {isDesktopScrub && useBookStageOverlay && !reducedMotion && (
        <StoryAutoplay
          trackRef={storyTrackRef}
          waypoints={desktopWaypoints}
          stops={autoplayStops}
          versionKey={selectedRole ?? 'NEUTRAL'}
          isHero={!heroHidden}
          isHidden={closingBookVisible}
          playLabel={LANDING_HERO_COPY.playStory}
          pauseLabel={LANDING_HERO_COPY.pauseStory}
          onStart={cancelGlide}
          onPlayingChange={setIsAutoplaying}
        />
      )}

      {/* Idle scroll hint (never rendered in static mode, decorative only) */}
      {(isDesktopScrub || isMobileBand) && (
        <div
          className={`nv-scroll-cue nv-idle-scroll-cue ${isDesktopScrub && confidentialityVisible ? 'is-above-lower-bar' : ''} ${isDesktopScrub && industriesVisible ? 'is-above-industries-card' : ''} ${idleHintVisible ? 'is-visible' : ''}`.trim()}
          aria-hidden="true"
        >
          <span className="nv-scroll-cue-caption">{LANDING_HERO_COPY.idleScrollCue}</span>
          <span className="nv-scroll-cue-chevron" aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M2.5 4.25L6 7.75L9.5 4.25"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </div>
      )}
        </>
      )}

      <footer className="nv-landing-footer">
        <div className="nv-landing-footer-inner">
          <div className="nv-footer-brand">{LANDING_FOOTER_COPY.brand}</div>
          <nav className="nv-footer-links" aria-label="Footer navigation">
            {LANDING_FOOTER_COPY.links.map((link) => (
              <button
                key={link.targetId}
                type="button"
                className="nv-footer-link"
                onClick={() => handleScrollToSection(link.targetId)}
              >
                {link.label}
              </button>
            ))}
          </nav>
        </div>
      </footer>

      {mobDebugEnabled && (() => {
        const diag = detectScrubModeDiagnostic();
        const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
        const browserSummary = parseBrowserSummary(ua);
        const effMode = useMobilePortraitCinema
          ? mobileStillMode
            ? 'mobile-still'
            : 'mobile-film'
          : isDesktopViewport
            ? diag.mode
            : 'static';
        const effReason = useMobilePortraitCinema
          ? motionOverride === 'play'
            ? 'override:play'
            : motionOverride === 'reduce'
              ? 'override:reduce'
              : diag.reducedMotion
                ? 'reduced-motion'
                : 'capable'
          : diag.reason;
        const mergedErrors = [...globalDebugErrors, ...(mobDebugTelemetry?.errors ?? [])].slice(-5);
        const scrW = typeof window !== 'undefined' ? window.innerWidth : 0;
        const scrH = typeof window !== 'undefined' ? window.innerHeight : 0;
        const dpr = typeof window !== 'undefined' ? Number((window.devicePixelRatio || 1).toFixed(2)) : 1;
        return (
          <aside className="nv-mob-debug-panel" data-testid="mob-debug-panel" aria-label="Debug overlay">
            <div>
              <strong>DEBUG</strong> · {browserSummary} · build {typeof __NV_BUILD_TIME__ === 'string' ? __NV_BUILD_TIME__ : 'dev'}
            </div>
            <div>
              Mode: {effMode} ({effReason}) · raw: {diag.mode}/{diag.reason}
            </div>
            <div>
              reducedMotion: {String(diag.reducedMotion)} (override: {motionOverride ?? 'none'}) · saveData: {String(diag.saveData)}
            </div>
            <div>
              Screen: {scrW}x{scrH} · DPR: {dpr}
              {mobDebugTelemetry
                ? ` · Canvas: ${mobDebugTelemetry.canvasW}x${mobDebugTelemetry.canvasH} (${(mobDebugTelemetry.canvasPx / 1e6).toFixed(2)}MP)`
                : ' · Canvas: none'}
            </div>
            {mobDebugTelemetry && (
              <div>
                Clip: {mobDebugTelemetry.clip} · Frame: {mobDebugTelemetry.frame} · req/dec/fail: {mobDebugTelemetry.requested}/{mobDebugTelemetry.decoded}/{mobDebugTelemetry.failed} (bmp:{mobDebugTelemetry.bitmapOk} img:{mobDebugTelemetry.imgFallback})
              </div>
            )}
            <div>
              Errors ({mergedErrors.length}/5):
              {mergedErrors.length === 0 ? ' none' : (
                <ul className="nv-mob-debug-errors">
                  {mergedErrors.map((e, i) => (
                    <li key={`${i}-${e.slice(0, 12)}`}>{e}</li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        );
      })()}
    </div>
  );
};

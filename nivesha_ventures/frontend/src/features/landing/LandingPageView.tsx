import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { User, VentureCard } from '../../shared/types';
import { CinematicFrameSequence } from './CinematicFrameSequence';
import { ClosingEnquirySection } from './ClosingEnquirySection';
import type { ContactDraft } from './contactRequest';
import {
  clamp,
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
import './LandingPageView.css';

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
  const [selectedIndustry, setSelectedIndustry] = useState<IndustryKey>('film');
  const [formDraft, setFormDraft] = useState<ContactDraft>({
    name: '',
    contact: '',
    message: '',
  });
  const [mobileBandReleased, setMobileBandReleased] = useState<boolean>(false);
  const [isPointerNav, setIsPointerNav] = useState<boolean>(false);
  const [stageDims, setStageDims] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 1440, h: 900 }
  );
  const [storyState, setStoryState] = useState<{
    segmentIndex: number;
    localFrame: number;
    progress: number;
    scrubMode: ScrubMode;
    focalY: number;
  }>({ segmentIndex: 0, localFrame: 1, progress: 0, scrubMode: 'static', focalY: 0.8 });

  const storyTrackRef = useRef<HTMLDivElement | null>(null);
  const heroOverlayRef = useRef<HTMLDivElement | null>(null);
  const openingPanelRef = useRef<HTMLDivElement | null>(null);
  const openingHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const howItWorksPanelRef = useRef<HTMLDivElement | null>(null);
  const howItWorksHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const industriesPanelRef = useRef<HTMLDivElement | null>(null);
  const industriesHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const confidentialityPanelRef = useRef<HTMLDivElement | null>(null);
  const closingBookOverlayRef = useRef<HTMLDivElement | null>(null);
  const closingHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const pendingClosingFocusRef = useRef<boolean>(false);
  const flowOpeningRef = useRef<HTMLElement | null>(null);
  const roleBarBtnRef = useRef<HTMLButtonElement | null>(null);
  const barInvestorBtnRef = useRef<HTMLButtonElement | null>(null);
  const formFounderBtnRef = useRef<HTMLButtonElement | null>(null);
  const formInvestorBtnRef = useRef<HTMLButtonElement | null>(null);

  const pendingScrollTargetRef = useRef<{
    type: 'frame' | 'element' | 'none';
    globalFrame?: number;
    totalFrames?: number;
    holdStart?: number;
    holdEnd?: number;
    waypoints?: TimelineWaypoint[];
    elementId?: string;
    behavior?: ScrollBehavior;
    focusHeading?: 'opening' | 'how' | 'industries' | 'closing';
    focusTarget?: 'bar-founder' | 'bar-investor' | 'form-founder' | 'form-investor';
  } | null>(null);

  const baseUrl = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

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
    return base;
  }, [selectedRole, baseUrl]);

  const mobileSectionIds = useMemo(() => {
    return selectedRole === null ? ['hero-scene', 'opening-question'] : undefined;
  }, [selectedRole]);

  const resolveRoleMobileClosingFrame = useCallback(
    (traveled: number, travel: number, _bandH: number): number => {
      const trackEl = storyTrackRef.current;
      const bodyEl = trackEl?.querySelector('.nv-mobile-cinema-body') as HTMLElement | null;
      const openEl = document.getElementById('opening-question');
      const howEl = document.getElementById('how-it-works');
      const indEl = document.getElementById('industries');
      const confEl = document.getElementById('confidentiality');
      const mutEl = document.getElementById('mutual-interest');

      // Measure top of each flow section relative to start of .nv-mobile-cinema-body (right under the band at traveled=0)
      const bodyTopDoc = bodyEl ? bodyEl.getBoundingClientRect().top + window.scrollY : 0;
      const relTop = (el: HTMLElement | null, fb: number) =>
        el ? Math.max(0, el.getBoundingClientRect().top + window.scrollY - bodyTopDoc) : fb;

      // Scroll distance `traveled` at which a section's top reaches the bottom of the band (readable right below band)
      const openY = relTop(openEl, 300);
      const howY = relTop(howEl, openY + 380);
      const indY = relTop(indEl, howY + 600);
      const confY = relTop(confEl, indY + 560);
      const confH = confEl?.offsetHeight || 340;
      const mutY = relTop(mutEl, confY + confH);
      const mutH = mutEl?.offsetHeight || 280;

      const mapSeg = (x: number, x0: number, x1: number, f0: number, f1: number) => {
        const t = clamp((x - x0) / Math.max(1, x1 - x0), 0, 1);
        return Math.round(f0 + (f1 - f0) * t);
      };

      // Band releases at `traveled === travel` when `.nv-mobile-cinema-section` bottom reaches `stickyTop + bandH`,
      // which happens cleanly right as `request-conversation` approaches!
      // 1) Frames 509..586 play as Confidentiality approaches ([approachStart .. confY + 20])
      // 2) Frame 587 holds while Confidentiality heading & body are readable ([confY + 20 .. mutY - 60])
      // 3) Handshake (closing 170..333 -> global 595..677) plays while Mutual Interest line is readable ([mutY - 60 .. handEnd])
      // 4) 06B (687..754) plays across the final padding/approach right up to `travel`, then band releases!
      // Unused local var guard cleanly satisfied via relTop measurements above
      void mutH;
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
    },
    []
  );

  const isDesktopScrub = storyState.scrubMode === 'desktop';
  const isMobileBand = storyState.scrubMode === 'mobile-band';
  const useBookStageOverlay =
    isDesktopScrub && selectedRole !== null && stageDims.w >= 1180 && stageDims.h >= 680;

  const holdStart = isMobileBand ? 0 : 0.04;
  const holdEnd = isMobileBand ? 1 : 0.9;
  const desktopWaypoints =
    isDesktopScrub && selectedRole !== null ? DESKTOP_ROLE_WAYPOINTS : undefined;
  const totalStoryFrames = storySegments.reduce((sum, s) => sum + s.frameCount, 0);

  useLayoutEffect(() => {
    const pending = pendingScrollTargetRef.current;
    if (!pending) return;
    pendingScrollTargetRef.current = null;

    if (pending.type === 'element' && pending.elementId) {
      const el = document.getElementById(pending.elementId);
      el?.scrollIntoView({ behavior: pending.behavior || 'auto', block: 'start' });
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
      window.scrollTo({ top: targetY, behavior: pending.behavior || 'auto' });
    }

    if (pending.focusTarget) {
      const focusTarget = pending.focusTarget;
      window.setTimeout(() => {
        if (focusTarget === 'bar-founder') roleBarBtnRef.current?.focus({ preventScroll: true });
        else if (focusTarget === 'bar-investor') barInvestorBtnRef.current?.focus({ preventScroll: true });
        else if (focusTarget === 'form-founder') formFounderBtnRef.current?.focus({ preventScroll: true });
        else if (focusTarget === 'form-investor') formInvestorBtnRef.current?.focus({ preventScroll: true });
      }, 20);
    } else if (pending.focusHeading) {
      const focusDelay = pending.behavior === 'smooth' ? 420 : 20;
      const target = pending.focusHeading;
      window.setTimeout(() => {
        if (target === 'opening') openingHeadingRef.current?.focus({ preventScroll: true });
        else if (target === 'how') howItWorksHeadingRef.current?.focus({ preventScroll: true });
        else if (target === 'industries') industriesHeadingRef.current?.focus({ preventScroll: true });
        else if (target === 'closing') closingHeadingRef.current?.focus({ preventScroll: true });
      }, focusDelay);
    }
  }, [selectedRole, holdStart, holdEnd, totalStoryFrames]);

  const heroCopyOpacity = isDesktopScrub
    ? storyState.segmentIndex === 0
      ? Math.max(0, Math.min(1, 1 - (storyState.localFrame - 10) / 16))
      : 0
    : 1;
  const heroHidden =
    isDesktopScrub && (storyState.segmentIndex > 0 || storyState.localFrame >= 26);

  const openingVisible =
    !isDesktopScrub || (storyState.segmentIndex === 1 && storyState.localFrame >= 92);

  const howItWorksVisible =
    isDesktopScrub &&
    selectedRole !== null &&
    storyState.segmentIndex === 2 &&
    storyState.localFrame >= 34;

  const industriesVisible =
    isDesktopScrub &&
    selectedRole !== null &&
    storyState.segmentIndex === 3 &&
    storyState.localFrame >= 100 &&
    storyState.progress <= 0.562;

  const confidentialityVisible =
    isDesktopScrub &&
    selectedRole !== null &&
    storyState.segmentIndex === 4 &&
    storyState.localFrame >= 68 &&
    storyState.localFrame <= 80 &&
    storyState.progress <= 0.746;

  const closingBookVisible =
    useBookStageOverlay &&
    storyState.segmentIndex === 4 &&
    storyState.localFrame >= 247;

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
      if (openingVisible && openingHeadingRef.current) {
        openingHeadingRef.current.focus({ preventScroll: true });
      } else if (roleBarBtnRef.current) {
        roleBarBtnRef.current.focus({ preventScroll: true });
      } else {
        active.blur();
      }
    } else if (!openingVisible && openingPanelRef.current?.contains(active)) {
      active.blur();
    } else if (selectedRole && !howItWorksVisible && howItWorksPanelRef.current?.contains(active)) {
      active.blur();
    } else if (selectedRole && !industriesVisible && industriesPanelRef.current?.contains(active)) {
      active.blur();
    } else if (
      selectedRole &&
      !closingBookVisible &&
      closingBookOverlayRef.current?.contains(active)
    ) {
      active.blur();
    }
  }, [
    isDesktopScrub,
    heroHidden,
    openingVisible,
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

  const jumpToGlobalFrame = useCallback(
    (
      globalFrame: number,
      totalFramesOverride?: number,
      behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth',
      focusHeading?: 'opening' | 'how' | 'industries' | 'closing',
      waypointsOverride?: TimelineWaypoint[]
    ) => {
      const track = storyTrackRef.current;
      if (!track || !isDesktopScrub) return;
      const trackTop = window.scrollY + track.getBoundingClientRect().top;
      const scrollable = Math.max(0, track.offsetHeight - window.innerHeight);
      const activeWaypoints = waypointsOverride ?? desktopWaypoints;
      let prog = 0;
      if (activeWaypoints && activeWaypoints.length > 0) {
        prog = findProgressForGlobalFrame(globalFrame, activeWaypoints);
      } else {
        const tf = totalFramesOverride ?? totalStoryFrames;
        const t = clamp((globalFrame - 1) / Math.max(1, tf - 1), 0, 1);
        prog = holdStart + (holdEnd - holdStart) * t;
      }
      window.scrollTo({ top: trackTop + Math.round(scrollable * prog), behavior });
      if (focusHeading) {
        const delay = behavior === 'smooth' ? 420 : 20;
        window.setTimeout(() => {
          if (focusHeading === 'opening') openingHeadingRef.current?.focus({ preventScroll: true });
          else if (focusHeading === 'how') howItWorksHeadingRef.current?.focus({ preventScroll: true });
          else if (focusHeading === 'industries') industriesHeadingRef.current?.focus({ preventScroll: true });
          else if (focusHeading === 'closing') closingHeadingRef.current?.focus({ preventScroll: true });
        }, delay);
      }
    },
    [isDesktopScrub, desktopWaypoints, totalStoryFrames, holdStart, holdEnd]
  );

  const handleSelectRole = (
    role: VisitorRole | null,
    origin: 'hero' | 'opening' | 'how-it-works' | 'industries' | 'bar' | 'contact-form'
  ) => {
    const prevRole = selectedRole;
    if (role === prevRole) {
      if (origin === 'hero' && role !== null) {
        if (isDesktopScrub) {
          jumpToGlobalFrame(242, 755, undefined, 'opening', DESKTOP_ROLE_WAYPOINTS);
        } else {
          scrollToElement(flowOpeningRef.current);
        }
      }
      return;
    }

    const behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';

    if (isDesktopScrub) {
      if (prevRole === null && role !== null) {
        if (origin === 'hero') {
          pendingScrollTargetRef.current = {
            type: 'frame',
            globalFrame: 242,
            waypoints: DESKTOP_ROLE_WAYPOINTS,
            behavior,
            focusHeading: 'opening',
          };
        } else if (origin === 'opening') {
          pendingScrollTargetRef.current = {
            type: 'frame',
            globalFrame: 242,
            waypoints: DESKTOP_ROLE_WAYPOINTS,
            behavior: 'auto',
          };
        } else if (origin === 'how-it-works') {
          pendingScrollTargetRef.current = {
            type: 'frame',
            globalFrame: 325,
            waypoints: DESKTOP_ROLE_WAYPOINTS,
            behavior: 'auto',
            focusHeading: 'how',
          };
        } else if (origin === 'industries') {
          pendingScrollTargetRef.current = {
            type: 'frame',
            globalFrame: 508,
            waypoints: DESKTOP_ROLE_WAYPOINTS,
            behavior: 'auto',
            focusHeading: 'industries',
          };
        } else if (origin === 'contact-form') {
          const willUseOverlay = isDesktopScrub && stageDims.w >= 1180 && stageDims.h >= 680;
          pendingScrollTargetRef.current = willUseOverlay
            ? {
                type: 'frame',
                globalFrame: 755,
                waypoints: DESKTOP_ROLE_WAYPOINTS,
                behavior: 'auto',
                focusTarget: role === 'FOUNDER' ? 'form-founder' : 'form-investor',
              }
            : {
                type: 'element',
                elementId: 'request-conversation',
                behavior: 'auto',
                focusTarget: role === 'FOUNDER' ? 'form-founder' : 'form-investor',
              };
        }
      } else if (prevRole !== null && role === null) {
        if (storyState.segmentIndex >= 4) {
          pendingScrollTargetRef.current = {
            type: 'element',
            elementId: storyState.localFrame >= 240 ? 'request-conversation' : 'confidentiality',
            behavior: 'auto',
          };
        } else if (storyState.segmentIndex === 3) {
          pendingScrollTargetRef.current = {
            type: 'element',
            elementId: 'industries',
            behavior: 'auto',
          };
        } else if (storyState.segmentIndex === 2) {
          pendingScrollTargetRef.current = {
            type: 'element',
            elementId: 'how-it-works',
            behavior: 'auto',
          };
        } else if (storyState.segmentIndex === 1) {
          pendingScrollTargetRef.current = {
            type: 'frame',
            globalFrame: 242,
            totalFrames: 242,
            holdStart: 0.04,
            holdEnd: 0.9,
            behavior: 'auto',
          };
        }
      } else if (prevRole !== null && role !== null) {
        if (origin === 'hero') {
          jumpToGlobalFrame(242, 755, behavior, 'opening', DESKTOP_ROLE_WAYPOINTS);
        } else if (origin === 'contact-form') {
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
    } else if (origin === 'hero' && role !== null) {
      window.setTimeout(() => {
        scrollToElement(flowOpeningRef.current);
        window.setTimeout(() => {
          openingHeadingRef.current?.focus({ preventScroll: true });
        }, prefersReducedMotion() ? 20 : 420);
      }, 30);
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

  const handleScrollToSection = useCallback(
    (id: string) => {
      pendingClosingFocusRef.current = false;
      if (isDesktopScrub && selectedRole !== null) {
        const behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';
        if (id === 'how-it-works') {
          jumpToGlobalFrame(325, 755, behavior, 'how', DESKTOP_ROLE_WAYPOINTS);
          return;
        }
        if (id === 'industries') {
          jumpToGlobalFrame(508, 755, behavior, 'industries', DESKTOP_ROLE_WAYPOINTS);
          return;
        }
        if (id === 'confidentiality') {
          jumpToGlobalFrame(587, 755, behavior, undefined, DESKTOP_ROLE_WAYPOINTS);
          return;
        }
        if (id === 'request-conversation' && useBookStageOverlay && storyTrackRef.current) {
          const track = storyTrackRef.current;
          const trackTop = window.scrollY + track.getBoundingClientRect().top;
          const scrollable = Math.max(0, track.offsetHeight - window.innerHeight);
          if (closingBookVisible) {
            window.scrollTo({ top: trackTop + scrollable, behavior });
            window.requestAnimationFrame(() => {
              closingHeadingRef.current?.focus({ preventScroll: true });
            });
          } else {
            pendingClosingFocusRef.current = true;
            window.scrollTo({ top: trackTop + scrollable, behavior });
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
    [isDesktopScrub, selectedRole, useBookStageOverlay, closingBookVisible, jumpToGlobalFrame]
  );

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
    if (!isDesktopScrub || selectedRole === null || storyState.segmentIndex !== 4) return 0;
    const f = storyState.localFrame;
    const p = storyState.progress;
    // Appear on navy wall from slot 68..76, hold at 155..162, fade out completely before frame 163 (slot 81)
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
    const items = LANDING_INDUSTRIES.items;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = items[(currentIndex + 1) % items.length];
      setSelectedIndustry(next.key);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = items[(currentIndex - 1 + items.length) % items.length];
      setSelectedIndustry(prev.key);
    }
  };

  const renderIndustryPanelContent = (
    canFocus: boolean,
    showStaticArchTabs: boolean,
    omitRepeatedHeader: boolean = false
  ) => {
    const headingText =
      selectedRole === 'FOUNDER'
        ? LANDING_INDUSTRIES.founderHeading
        : selectedRole === 'INVESTOR'
          ? LANDING_INDUSTRIES.investorHeading
          : LANDING_INDUSTRIES.neutralHeading;
    const subText =
      selectedRole === 'FOUNDER'
        ? LANDING_INDUSTRIES.founderSub
        : selectedRole === 'INVESTOR'
          ? LANDING_INDUSTRIES.investorSub
          : LANDING_INDUSTRIES.neutralSub;

    return (
      <div className="nv-industries-card">
        {!omitRepeatedHeader ? (
          <div className="nv-industries-card-header">
            <div>
              <p className="nv-industries-disclaimer">{LANDING_INDUSTRIES.disclaimer}</p>
              <h2
                id="industries-heading"
                ref={!showStaticArchTabs ? industriesHeadingRef : undefined}
                tabIndex={-1}
                className="nv-industries-heading"
              >
                {headingText}
              </h2>
              <p className="nv-industries-sub">{subText}</p>
            </div>
            {selectedRole && (
              <button
                type="button"
                tabIndex={canFocus ? undefined : -1}
                className="nv-industries-cta"
                onClick={() => handleScrollToSection('request-conversation')}
              >
                {selectedRole === 'FOUNDER'
                  ? 'Request a founder conversation'
                  : 'Request an investor conversation'}
              </button>
            )}
          </div>
        ) : (
          <p className="nv-industries-disclaimer" style={{ marginBottom: '12px' }}>
            {LANDING_INDUSTRIES.disclaimer}
          </p>
        )}

        {showStaticArchTabs && (
          <div className="nv-industry-tabstrip" role="tablist" aria-label="Industries">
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
          className="nv-industry-detail-grid"
        >
          <div className="nv-industry-example-col">
            <span className="nv-industry-badge">{activeIndustryObj.label}</span>
            <p className="nv-industry-example-text">{activeIndustryObj.example}</p>
          </div>

          {selectedRole === 'FOUNDER' ? (
            <div className="nv-industry-qa-col">
              <h3 className="nv-industry-question">{activeIndustryObj.founderQuestion}</h3>
              <p className="nv-industry-detail">{activeIndustryObj.founderDetail}</p>
            </div>
          ) : selectedRole === 'INVESTOR' ? (
            <div className="nv-industry-qa-col">
              <h3 className="nv-industry-question">{activeIndustryObj.investorQuestion}</h3>
              <p className="nv-industry-detail">{activeIndustryObj.investorDetail}</p>
            </div>
          ) : (
            <div className="nv-industry-neutral-questions">
              <div className="nv-industry-neutral-q-box">
                <span className="nv-industry-q-label">For founders</span>
                <p className="nv-industry-question-sm">{activeIndustryObj.founderQuestion}</p>
              </div>
              <div className="nv-industry-neutral-q-box">
                <span className="nv-industry-q-label">For investors</span>
                <p className="nv-industry-question-sm">{activeIndustryObj.investorQuestion}</p>
              </div>
              <div className="nv-industry-neutral-unlock">
                <span>Choose a perspective to view how we work through the details:</span>
                <div className="nv-neutral-role-actions">
                  <button
                    type="button"
                    className="nv-mini-role-btn"
                    onClick={() => handleSelectRole('FOUNDER', 'industries')}
                  >
                    {LANDING_HERO_COPY.founderOption}
                  </button>
                  <button
                    type="button"
                    className="nv-mini-role-btn"
                    onClick={() => handleSelectRole('INVESTOR', 'industries')}
                  >
                    {LANDING_HERO_COPY.investorOption}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const heroInner = (isHidden: boolean) => (
    <div className="nv-hero-copy">
      <h1 className="nv-hero-headline">
        <span className="nv-hero-line">{LANDING_HERO_COPY.headlineLead}</span>
        <em className="nv-hero-line nv-hero-headline-italic">
          {LANDING_HERO_COPY.headlineItalic}
        </em>
      </h1>
      <p className="nv-hero-sub">{LANDING_HERO_COPY.subtitle}</p>

      <div className="nv-hero-selector-block">
        <span className="nv-hero-prompt">{LANDING_HERO_COPY.selectorPrompt}</span>
        <div className="nv-role-selector" role="group" aria-label="Choose your role">
          <button
            type="button"
            tabIndex={isHidden ? -1 : undefined}
            aria-pressed={selectedRole === 'FOUNDER'}
            className={`nv-role-btn ${selectedRole === 'FOUNDER' ? 'is-selected' : ''}`}
            onClick={() => handleSelectRole('FOUNDER', 'hero')}
          >
            {LANDING_HERO_COPY.founderOption}
          </button>
          <button
            type="button"
            tabIndex={isHidden ? -1 : undefined}
            aria-pressed={selectedRole === 'INVESTOR'}
            className={`nv-role-btn ${selectedRole === 'INVESTOR' ? 'is-selected' : ''}`}
            onClick={() => handleSelectRole('INVESTOR', 'hero')}
          >
            {LANDING_HERO_COPY.investorOption}
          </button>
        </div>
        <button
          type="button"
          tabIndex={isHidden ? -1 : undefined}
          className="nv-hero-fallback-link"
          onClick={() => handleScrollToSection('how-it-works')}
        >
          {LANDING_HERO_COPY.fallbackLink} &darr;
        </button>
      </div>
    </div>
  );

  const openingCardContent = (canFocus: boolean) => (
    <div className="nv-opening-card">
      <div className="nv-opening-role-row" role="group" aria-label="Perspective selector">
        <button
          type="button"
          tabIndex={canFocus ? undefined : -1}
          aria-pressed={selectedRole === 'FOUNDER'}
          className={`nv-mini-role-btn ${selectedRole === 'FOUNDER' ? 'is-active' : ''}`}
          onClick={() => handleSelectRole('FOUNDER', 'opening')}
        >
          {LANDING_HERO_COPY.founderOption}
        </button>
        <button
          type="button"
          tabIndex={canFocus ? undefined : -1}
          aria-pressed={selectedRole === 'INVESTOR'}
          className={`nv-mini-role-btn ${selectedRole === 'INVESTOR' ? 'is-active' : ''}`}
          onClick={() => handleSelectRole('INVESTOR', 'opening')}
        >
          {LANDING_HERO_COPY.investorOption}
        </button>
      </div>

      {openingRoleCopy ? (
        <>
          <h2
            id="opening-question-heading"
            ref={openingHeadingRef}
            tabIndex={-1}
            className="nv-opening-heading"
          >
            {openingRoleCopy.heading}
          </h2>
          {openingRoleCopy.paragraphs.map((p, idx) => (
            <p key={idx} className="nv-opening-body">
              {p}
            </p>
          ))}
          <div className="nv-opening-actions">
            <button
              type="button"
              tabIndex={canFocus ? undefined : -1}
              className="nv-opening-cta"
              onClick={() => handleScrollToSection('request-conversation')}
            >
              {openingRoleCopy.ctaLabel}
            </button>
            <button
              type="button"
              tabIndex={canFocus ? undefined : -1}
              className="nv-opening-secondary"
              onClick={() => handleScrollToSection('how-it-works')}
            >
              {LANDING_HERO_COPY.fallbackLink} &darr;
            </button>
          </div>
        </>
      ) : (
        <>
          <h2
            id="opening-question-heading"
            ref={openingHeadingRef}
            tabIndex={-1}
            className="nv-opening-heading"
          >
            {LANDING_OPENING_COPY.neutral.heading}
          </h2>
          <p className="nv-opening-body">{LANDING_OPENING_COPY.neutral.body}</p>
          <div className="nv-opening-actions">
            <button
              type="button"
              tabIndex={canFocus ? undefined : -1}
              className="nv-opening-secondary"
              onClick={() => handleScrollToSection('how-it-works')}
            >
              {LANDING_OPENING_COPY.neutral.fallbackLink} &darr;
            </button>
          </div>
        </>
      )}

      <p className="nv-illustration-note">{LANDING_OPENING_COPY.illustrationCaption}</p>
    </div>
  );

  const howItWorksCardContent = (canFocus: boolean) =>
    howItWorksRoleCopy ? (
      <div className="nv-howitworks-card">
        <span className="nv-section-eyebrow">
          {selectedRole === 'FOUNDER' ? 'For Founders' : 'For Investors'} · How it works
        </span>
        <h2
          id="how-it-works-heading"
          ref={howItWorksHeadingRef}
          tabIndex={-1}
          className="nv-howitworks-heading"
        >
          {howItWorksRoleCopy.heading}
        </h2>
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
            className="nv-opening-secondary"
            onClick={() => handleScrollToSection('industries')}
          >
            Explore industries &darr;
          </button>
        </div>
      </div>
    ) : null;

  const neutralHowItWorksCard = (
    <div className="nv-neutral-card">
      <h2 className="nv-anchor-heading">{LANDING_HOW_IT_WORKS.neutral.heading}</h2>
      <p className="nv-anchor-copy">{LANDING_HOW_IT_WORKS.neutral.body}</p>
      <div className="nv-neutral-role-actions" style={{ marginTop: '16px' }}>
        <button
          type="button"
          className="nv-mini-role-btn is-light"
          onClick={() => handleSelectRole('FOUNDER', 'how-it-works')}
        >
          {LANDING_HERO_COPY.founderOption}
        </button>
        <button
          type="button"
          className="nv-mini-role-btn is-light"
          onClick={() => handleSelectRole('INVESTOR', 'how-it-works')}
        >
          {LANDING_HERO_COPY.investorOption}
        </button>
      </div>
    </div>
  );

  const staticScene3Poster =
    selectedRole === 'FOUNDER'
      ? `${baseUrl}/scene3-founder/poster.webp`
      : selectedRole === 'INVESTOR'
        ? `${baseUrl}/scene3-investor/poster.webp`
        : `${baseUrl}/scene1/poster-gallery.webp`;

  const staticScene4Poster =
    selectedRole === 'FOUNDER'
      ? `${baseUrl}/scene4-founder/poster.webp`
      : selectedRole === 'INVESTOR'
        ? `${baseUrl}/scene4-investor/poster.webp`
        : `${baseUrl}/scene1/poster-gallery.webp`;

  // Reading-order flow below the pinned 4:3 mobile cinema band (no text over video, no duplicate posters)
  const mobileBandFlowContent = (
    <div className="nv-mobile-flow-stack">
      <section
        id="hero-scene"
        className="nv-mobile-flow-hero nv-mobile-scroll-target"
        aria-label="Nivesha introduction"
      >
        <div className="nv-hero-overlay nv-hero-static-panel">{heroInner(false)}</div>
      </section>

      <section
        id="opening-question"
        ref={flowOpeningRef}
        className="nv-opening-overlay nv-opening-static-panel is-visible nv-mobile-scroll-target"
        aria-labelledby="opening-question-heading"
      >
        {openingCardContent(true)}
      </section>

      {selectedRole && howItWorksRoleCopy && (
        <section
          id="how-it-works"
          className="nv-static-band nv-mobile-howitworks nv-mobile-scroll-target"
          aria-labelledby="how-it-works-heading"
        >
          <div className="nv-static-panel-wrap">{howItWorksCardContent(true)}</div>
        </section>
      )}

      {selectedRole && (
        <section
          id="industries"
          className="nv-static-band nv-band-ivory nv-mobile-industries-band nv-mobile-scroll-target"
          aria-labelledby="industries-heading"
        >
          <div className="nv-static-panel-wrap nv-industries-static-wrap">
            {renderIndustryPanelContent(true, true, false)}
          </div>
        </section>
      )}

      {selectedRole && (
        <section
          id="confidentiality"
          className="nv-static-band nv-mobile-confidentiality nv-mobile-scroll-target"
          aria-labelledby="confidentiality-heading-mobile"
        >
          <div className="nv-static-panel-wrap">
            <div className="nv-disclosure-card">
              <span className="nv-section-eyebrow">
                {selectedRole === 'FOUNDER' ? 'For Founders' : 'For Investors'} ·{' '}
                {LANDING_DISCLOSURE_COPY.eyebrow}
              </span>
              <h2 id="confidentiality-heading-mobile" className="nv-howitworks-heading">
                {confidentialityRoleCopy.heading}
              </h2>
              <p className="nv-disclosure-body">{confidentialityRoleCopy.body}</p>
              <p className="nv-disclosure-trust">{LANDING_DISCLOSURE_COPY.trustStatement}</p>
              <p className="nv-disclosure-service">{LANDING_DISCLOSURE_COPY.serviceStatement}</p>
            </div>
          </div>
        </section>
      )}

      {selectedRole && (
        <section
          id="mutual-interest"
          className="nv-static-band nv-mobile-mutual nv-mobile-scroll-target"
          aria-label="Handshake moment"
        >
          <div className="nv-static-panel-wrap">
            <div className="nv-disclosure-card nv-handshake-card">
              <p className="nv-handshake-caption">{LANDING_DISCLOSURE_COPY.trustStatement}</p>
            </div>
          </div>
        </section>
      )}
    </div>
  );

  const staticFallbackLayout = (
    <div className="nv-static-story">
      <section
        id="hero-scene"
        className="nv-static-scene nv-scene1-static"
        aria-label="Nivesha introduction"
      >
        <img
          src={`${baseUrl}/scene1/poster-mobile.webp`}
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
          {openingCardContent(true)}
        </div>
      </section>

      <section id="how-it-works" className="nv-static-scene nv-scene3-static">
        {selectedRole && (
          <img
            src={staticScene3Poster}
            alt={
              selectedRole === 'FOUNDER'
                ? 'Founder looking ahead toward the stone gallery arches'
                : 'Investor looking toward the gallery of businesses'
            }
            className="nv-cine-poster"
            loading="lazy"
            decoding="async"
          />
        )}
        <div className="nv-static-band">
          <div className="nv-static-panel-wrap">
            {howItWorksRoleCopy ? howItWorksCardContent(true) : neutralHowItWorksCard}
          </div>
        </div>
      </section>

      <section id="industries" className="nv-static-scene nv-scene4-static">
        <img
          src={staticScene4Poster}
          alt={
            selectedRole
              ? 'Four stone gallery arches showing Film production, Manufacturing, Real estate and construction, and Technology startups'
              : 'Sunlit architectural gallery corridor'
          }
          className="nv-cine-poster"
          loading="lazy"
          decoding="async"
        />
        <div className="nv-static-band nv-band-ivory">
          <div className="nv-static-panel-wrap nv-industries-static-wrap">
            {renderIndustryPanelContent(true, true)}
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
          alt="A founder in cream and an investor in navy seated opposite each other across the open Nivesha book containing the four architectural arches"
          className="nv-cine-poster"
          loading="lazy"
          decoding="async"
        />
        <div className="nv-static-band nv-band-navy">
          <div className="nv-static-panel-wrap">
            <div className="nv-disclosure-static-dark">
              <span className="nv-section-eyebrow">{LANDING_DISCLOSURE_COPY.eyebrow}</span>
              <h2 id="confidentiality-heading-static" className="nv-anchor-heading is-light">
                {confidentialityRoleCopy.heading}
              </h2>
              <p className="nv-anchor-copy is-light">{confidentialityRoleCopy.body}</p>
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
        aria-label="Handshake moment"
      >
        <img
          src={`${baseUrl}/scene-closing/poster-handshake.webp`}
          alt="Founder and investor shaking hands warmly across the open Nivesha book"
          className="nv-cine-poster"
          loading="lazy"
          decoding="async"
        />
        <div className="nv-static-band">
          <div className="nv-static-panel-wrap">
            <p className="nv-handshake-caption">{LANDING_DISCLOSURE_COPY.trustStatement}</p>
          </div>
        </div>
      </section>
    </div>
  );

  return (
    <div
      className={`nv-landing-cinematic ${isMobileBand ? 'is-mobile-band' : ''} ${mobileBandReleased ? 'is-mobile-band-released' : ''} ${isPointerNav ? 'is-pointer-nav' : ''} ${selectedRole ? 'has-role-bar' : ''}`.trim()}
    >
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

      {selectedRole && (
        <div className="nv-perspective-bar" role="region" aria-label="Selected perspective">
          <div className="nv-perspective-bar-inner">
            <span className="nv-perspective-status">
              <span className="nv-perspective-prefix">Perspective: </span>
              <strong>{selectedRole === 'FOUNDER' ? 'Founder' : 'Investor'}</strong>
            </span>
            <div className="nv-perspective-actions" role="group" aria-label="Switch perspective">
              <button
                ref={roleBarBtnRef}
                type="button"
                aria-pressed={selectedRole === 'FOUNDER'}
                className={`nv-perspective-btn ${selectedRole === 'FOUNDER' ? 'is-active' : ''}`}
                onClick={() => handleSelectRole('FOUNDER', 'bar')}
              >
                I’m a Founder
              </button>
              <button
                ref={barInvestorBtnRef}
                type="button"
                aria-pressed={selectedRole === 'INVESTOR'}
                className={`nv-perspective-btn ${selectedRole === 'INVESTOR' ? 'is-active' : ''}`}
                onClick={() => handleSelectRole('INVESTOR', 'bar')}
              >
                I’m an Investor
              </button>
              <button
                type="button"
                className="nv-perspective-reset"
                onClick={() => handleSelectRole(null, 'bar')}
              >
                View neutral
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── CONTINUOUS SINGLE-CAMERA STAGE (Desktop fullscreen OR Mobile 4:3 Cinema Band) ── */}
      <section id="story-stage" aria-label="Nivesha walkthrough">
        <CinematicFrameSequence
          segments={storySegments}
          sourceWidth={1920}
          sourceHeight={1080}
          desktopPosterFile="poster-open-book.webp"
          mobilePosterFile="poster-mobile.webp"
          alt="A continuous architectural passage from the open Nivesha book through founder-investor conversation to four industry arches"
          shouldLoad={true}
          holdStart={holdStart}
          holdEnd={holdEnd}
          timelineWaypoints={desktopWaypoints}
          enableDesktopBookFit={useBookStageOverlay}
          fitBookStartGlobalFrame={700}
          fitBookEndGlobalFrame={754}
          focalX={0.5}
          focalY={0.8}
          containerRef={storyTrackRef}
          onProgressChange={handleStoryProgress}
          stageClassName="nv-story-stage"
          trackClassName={`nv-story-track ${selectedRole ? 'is-role-active' : ''}`.trim()}
          backdropColor="#08111f"
          mobileSectionIds={mobileSectionIds}
          resolveMobileFrame={selectedRole !== null ? resolveRoleMobileClosingFrame : undefined}
          onMobileBandReleaseChange={setMobileBandReleased}
          mobileBandChildren={mobileBandFlowContent}
          staticFallback={staticFallbackLayout}
        >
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
            {heroInner(heroHidden)}
          </div>

          <div
            id="opening-question"
            ref={openingPanelRef}
            className={`nv-opening-overlay ${openingVisible ? 'is-visible' : 'is-pending'}`}
            aria-hidden={!openingVisible}
          >
            {openingCardContent(openingVisible)}
          </div>

          {selectedRole && (
            <div
              id="how-it-works-stage"
              ref={howItWorksPanelRef}
              className={`nv-howitworks-overlay ${selectedRole === 'FOUNDER' ? 'is-side-right' : 'is-side-left'} ${howItWorksVisible ? 'is-visible' : 'is-pending'}`}
              aria-hidden={!howItWorksVisible}
            >
              {howItWorksCardContent(howItWorksVisible)}
            </div>
          )}

          {selectedRole && (
            <div
              id="industries-stage"
              ref={industriesPanelRef}
              className={`nv-industries-overlay ${industriesVisible ? 'is-visible' : 'is-pending'}`}
              aria-hidden={!industriesVisible}
            >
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
                      <span className="nv-arch-num" aria-hidden="true">
                        {idx + 1}
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="nv-industries-dock">
                {renderIndustryPanelContent(industriesVisible, false)}
              </div>
            </div>
          )}

          {selectedRole && (
            <div
              id="confidentiality-stage"
              ref={confidentialityPanelRef}
              className={`nv-confidentiality-overlay ${confidentialityVisible ? 'is-visible' : 'is-pending'}`}
              style={{ opacity: confidentialityOverlayOpacity }}
              aria-hidden={!confidentialityVisible}
            >
              <div className="nv-confidentiality-wall">
                <span className="nv-confidentiality-eyebrow">
                  {LANDING_DISCLOSURE_COPY.eyebrow}
                </span>
                <h2 className="nv-confidentiality-heading">
                  {confidentialityRoleCopy.heading}
                </h2>
                <div className="nv-confidentiality-rule" aria-hidden="true" />
              </div>

              <div className="nv-confidentiality-lower">
                <div className="nv-confidentiality-lower-inner">
                  <p className="nv-confidentiality-body">{confidentialityRoleCopy.body}</p>
                  <div className="nv-confidentiality-meta">
                    <p className="nv-confidentiality-trust">
                      {LANDING_DISCLOSURE_COPY.trustStatement}
                    </p>
                    <p className="nv-confidentiality-service">
                      {LANDING_DISCLOSURE_COPY.serviceStatement}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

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
                headingRef={closingHeadingRef}
                founderRoleRef={formFounderBtnRef}
                investorRoleRef={formInvestorBtnRef}
              />
            </div>
          )}
        </CinematicFrameSequence>
      </section>

      {/* Mobile-Band: Neutral sections below Scene 01->02 (role-active uses mobileBandChildren above) */}
      {isMobileBand && selectedRole === null && (
        <>
          <section id="how-it-works" className="nv-static-band nv-mobile-scroll-target">
            <div className="nv-static-panel-wrap">{neutralHowItWorksCard}</div>
          </section>

          <section id="industries" className="nv-static-scene nv-scene4-static">
            <img
              src={staticScene4Poster}
              alt="Sunlit architectural gallery corridor"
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
            className="nv-static-band nv-band-navy nv-mobile-scroll-target"
            aria-labelledby="confidentiality-heading-neutral-mobile"
          >
            <div className="nv-static-panel-wrap">
              <div className="nv-disclosure-static-dark">
                <span className="nv-section-eyebrow">{LANDING_DISCLOSURE_COPY.eyebrow}</span>
                <h2
                  id="confidentiality-heading-neutral-mobile"
                  className="nv-anchor-heading is-light"
                >
                  {LANDING_DISCLOSURE_COPY.neutral.heading}
                </h2>
                <p className="nv-anchor-copy is-light">{LANDING_DISCLOSURE_COPY.neutral.body}</p>
                <p className="nv-disclosure-trust is-light">
                  {LANDING_DISCLOSURE_COPY.trustStatement}
                </p>
                <p className="nv-disclosure-service is-light">
                  {LANDING_DISCLOSURE_COPY.serviceStatement}
                </p>
              </div>
            </div>
          </section>
        </>
      )}

      {/* Desktop Neutral sections (below Scene 01->02) */}
      {isDesktopScrub && selectedRole === null && (
        <>
          <section id="how-it-works" className="nv-stage2-neutral-band">
            <div className="nv-neutral-split">
              <div className="nv-neutral-media">
                <img
                  src={`${baseUrl}/scene1/poster-gallery.webp`}
                  alt="Sunlit architectural gallery corridor"
                  className="nv-neutral-gallery-img"
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div className="nv-neutral-copy">
                <span className="nv-section-eyebrow">Overview · Neutral view</span>
                <h2 className="nv-anchor-heading">{LANDING_HOW_IT_WORKS.neutral.heading}</h2>
                <p className="nv-anchor-copy">{LANDING_HOW_IT_WORKS.neutral.body}</p>
                <div className="nv-neutral-role-actions" style={{ marginTop: '18px' }}>
                  <button
                    type="button"
                    className="nv-mini-role-btn is-light"
                    onClick={() => handleSelectRole('FOUNDER', 'how-it-works')}
                  >
                    {LANDING_HERO_COPY.founderOption}
                  </button>
                  <button
                    type="button"
                    className="nv-mini-role-btn is-light"
                    onClick={() => handleSelectRole('INVESTOR', 'how-it-works')}
                  >
                    {LANDING_HERO_COPY.investorOption}
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section id="industries" className="nv-stage2-neutral-band nv-band-alt">
            <div className="nv-neutral-industries-wrap">
              <div className="nv-neutral-gallery-banner">
                <img
                  src={`${baseUrl}/scene1/poster-gallery.webp`}
                  alt="Sunlit architectural gallery corridor leading to sectors"
                  className="nv-neutral-gallery-banner-img"
                  loading="lazy"
                  decoding="async"
                />
              </div>
              {renderIndustryPanelContent(true, true)}
            </div>
          </section>

          <section
            id="confidentiality"
            className="nv-stage2-neutral-band nv-neutral-confidentiality-band"
          >
            <div className="nv-neutral-split">
              <div className="nv-neutral-media">
                <img
                  src={`${baseUrl}/scene-closing/poster-meeting.webp`}
                  alt="Founder and investor seated opposite each other across the open Nivesha book containing the four industry arches"
                  className="nv-neutral-gallery-img"
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div className="nv-neutral-copy">
                <span className="nv-section-eyebrow">{LANDING_DISCLOSURE_COPY.eyebrow}</span>
                <h2 className="nv-anchor-heading">{LANDING_DISCLOSURE_COPY.neutral.heading}</h2>
                <p className="nv-anchor-copy">{LANDING_DISCLOSURE_COPY.neutral.body}</p>
                <p className="nv-disclosure-trust">{LANDING_DISCLOSURE_COPY.trustStatement}</p>
                <p className="nv-disclosure-service">{LANDING_DISCLOSURE_COPY.serviceStatement}</p>
              </div>
            </div>
          </section>
        </>
      )}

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
            hideBookBanner={isDesktopScrub && selectedRole !== null}
            headingRef={closingHeadingRef}
            founderRoleRef={formFounderBtnRef}
            investorRoleRef={formInvestorBtnRef}
          />
        </section>
      )}

      <footer className="nv-landing-footer">
        <div className="nv-landing-footer-inner">
          <div>
            <div className="nv-footer-brand">{LANDING_FOOTER_COPY.brand}</div>
            <p className="nv-footer-tagline">{LANDING_FOOTER_COPY.tagline}</p>
          </div>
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
    </div>
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { TimelineWaypoint } from '../frameSequenceUtils';

export interface AutoplayStop {
  /** Story progress, 0 to 1 */
  progress: number;
  /** Reading time there, in ms */
  hold: number;
  /** Called during the hold with 0 to 1, so the scene can stay alive */
  onHold?: (t: number) => void;
}

interface StoryAutoplayProps {
  trackRef: React.RefObject<HTMLElement | null>;
  waypoints: TimelineWaypoint[] | undefined;
  stops: AutoplayStop[];
  /** Changes when the visitor switches Founder / Investor. Playback then carries on in that version. */
  versionKey: string;
  /** On the hero the control is a labelled button, later a small round one */
  isHero: boolean;
  isHidden: boolean;
  playLabel: string;
  pauseLabel: string;
  onStart: () => void;
  onPlayingChange: (playing: boolean) => void;
}

const FILM_FPS = 20; // film frames shown per second of playback
const STATIC_MS_PER_PROGRESS = 7000; // stretches where the picture does not change
const RAMP_IN_MS = 700;
const RAMP_OUT_MS = 1300;
const VERSION_HOLD_MS = 5000; // time to read the new card after a role change
/** Only keys that mean "I want to move". A screenshot shortcut must not stop the story. */
const STOP_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', 'Escape', 'Tab', ' ', 'Enter',
]);

/** Time map between two progress points, so the film runs at an even speed whatever the scroll distance */
function buildLeg(from: number, to: number, waypoints: TimelineWaypoint[]) {
  const frameAt = (p: number) => {
    for (let i = 1; i < waypoints.length; i += 1) {
      const a = waypoints[i - 1];
      const b = waypoints[i];
      if (p <= b.progress) {
        const span = b.progress - a.progress;
        return span > 0 ? a.globalFrame + ((b.globalFrame - a.globalFrame) * (p - a.progress)) / span : b.globalFrame;
      }
    }
    return waypoints[waypoints.length - 1].globalFrame;
  };
  const points = [from, ...waypoints.map((w) => w.progress).filter((p) => p > from && p < to), to];
  const nodes = [{ time: 0, progress: from }];
  for (let i = 1; i < points.length; i += 1) {
    const span = points[i] - points[i - 1];
    const frames = Math.abs(frameAt(points[i]) - frameAt(points[i - 1]));
    const isQuickCut = span > 0 && frames / span > 1500;
    const cost = isQuickCut ? 50 : Math.max((frames / FILM_FPS) * 1000, span * STATIC_MS_PER_PROGRESS);
    nodes.push({ time: nodes[i - 1].time + cost, progress: points[i] });
  }
  const run = nodes[nodes.length - 1].time;
  const rampIn = Math.min(RAMP_IN_MS, run * 0.6);
  const rampOut = Math.min(RAMP_OUT_MS, run * 0.6);
  const total = run + (rampIn + rampOut) / 2;

  const progressAt = (elapsed: number) => {
    // Speed rises from 0 to 1, stays at 1, then falls back to 0
    let s = elapsed - rampIn / 2;
    if (elapsed < rampIn) s = (elapsed * elapsed) / (2 * rampIn);
    else if (elapsed > total - rampOut) s = run - (total - elapsed) ** 2 / (2 * rampOut);
    for (let i = 1; i < nodes.length; i += 1) {
      const a = nodes[i - 1];
      const b = nodes[i];
      if (s <= b.time) {
        const span = b.time - a.time;
        return span > 0 ? a.progress + ((b.progress - a.progress) * Math.max(0, s - a.time)) / span : b.progress;
      }
    }
    return to;
  };
  return { total, progressAt };
}

/** Opt-in story playback. It only scrolls the page; the visitor's own scroll, tap or movement key stops it. */
export const StoryAutoplay: React.FC<StoryAutoplayProps> = ({
  trackRef,
  waypoints,
  stops,
  versionKey,
  isHero,
  isHidden,
  playLabel,
  pauseLabel,
  onStart,
  onPlayingChange,
}) => {
  const [playing, setPlaying] = useState<boolean>(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const lastTapStopRef = useRef<number>(-Infinity);
  const liveRef = useRef({ waypoints, stops });

  useEffect(() => {
    liveRef.current = { waypoints, stops };
  });

  const play = useCallback(
    (initialHold: number) => {
      stopRef.current?.();
      const track = trackRef.current;
      const live = liveRef.current;
      if (!track || !live.waypoints) return;
      const timeline = live.waypoints;

      const measure = () => ({
        top: window.scrollY + track.getBoundingClientRect().top,
        range: Math.max(1, track.offsetHeight - window.innerHeight),
      });
      let box = measure();
      const progressNow = () => Math.min(1, Math.max(0, (window.scrollY - box.top) / box.range));

      let queue: AutoplayStop[] = [];
      let leg: ReturnType<typeof buildLeg> | null = null;
      let holding: AutoplayStop | null = { progress: 0, hold: initialHold };
      let clock = 0;
      let last = 0;
      let rafId = 0;

      const onResize = () => {
        box = measure();
      };
      const stop = () => {
        window.cancelAnimationFrame(rafId);
        window.removeEventListener('wheel', onWheel);
        window.removeEventListener('touchstart', onTap);
        window.removeEventListener('pointerdown', onTap);
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('resize', onResize);
        stopRef.current = null;
        setPlaying(false);
        onPlayingChange(false);
      };
      const isOnControl = (event: Event) =>
        event.target instanceof Node && Boolean(buttonRef.current?.contains(event.target));
      const onWheel = (event: WheelEvent) => {
        if (Math.abs(event.deltaY) >= 4) stop();
      };
      const onTap = (event: Event) => {
        if (isOnControl(event)) return;
        lastTapStopRef.current = performance.now();
        stop();
      };
      const onKey = (event: KeyboardEvent) => {
        if (!STOP_KEYS.has(event.key)) return;
        if (isOnControl(event) && (event.key === 'Enter' || event.key === ' ')) return;
        stop();
      };

      const step = (now: number) => {
        // A hidden tab or a slow moment pauses the clock instead of making the film jump
        clock += last ? Math.min(50, now - last) : 0;
        last = now;

        if (holding) {
          holding.onHold?.(Math.min(1, clock / Math.max(1, holding.hold)));
          if (clock >= holding.hold) {
            if (!leg && queue.length === 0) {
              onStart();
              const here = progressNow();
              queue = live.stops.filter((s) => s.progress > here + 0.004);
              if (queue.length === 0) {
                stop();
                return;
              }
            }
            leg = buildLeg(progressNow(), queue[0].progress, timeline);
            holding = null;
            clock = 0;
          }
        } else if (leg) {
          const progress = clock >= leg.total ? queue[0].progress : leg.progressAt(clock);
          window.scrollTo(0, box.top + box.range * progress);
          if (clock >= leg.total) {
            holding = queue.shift() ?? null;
            clock = 0;
            if (queue.length === 0) {
              stop();
              return;
            }
          }
        }
        rafId = window.requestAnimationFrame(step);
      };

      window.addEventListener('wheel', onWheel, { passive: true });
      window.addEventListener('touchstart', onTap, { passive: true });
      window.addEventListener('pointerdown', onTap, { passive: true });
      window.addEventListener('keydown', onKey);
      window.addEventListener('resize', onResize);
      stopRef.current = stop;
      setPlaying(true);
      onPlayingChange(true);
      rafId = window.requestAnimationFrame(step);
    },
    [trackRef, onStart, onPlayingChange]
  );

  // Choosing Founder or Investor while it plays: carry on in that version after time to read the card
  const versionRef = useRef(versionKey);
  useEffect(() => {
    if (versionRef.current === versionKey) return undefined;
    versionRef.current = versionKey;
    if (!stopRef.current && performance.now() - lastTapStopRef.current > 1200) return undefined;
    const timer = window.setTimeout(() => play(VERSION_HOLD_MS), 60);
    return () => window.clearTimeout(timer);
  }, [versionKey, play]);

  useEffect(() => () => stopRef.current?.(), []);

  if (isHidden && !playing) return null;

  const isPill = isHero && !playing;
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`nv-autoplay ${isPill ? 'is-pill' : 'is-round'} ${playing ? 'is-playing' : ''}`.trim()}
      aria-label={playing ? pauseLabel : playLabel}
      title={playing ? pauseLabel : playLabel}
      onClick={() => (playing ? stopRef.current?.() : play(0))}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
        {playing ? (
          <path d="M2.5 1.5h2.4v9H2.5zM7.1 1.5h2.4v9H7.1z" />
        ) : (
          <path d="M3 1.4v9.2L10.4 6z" />
        )}
      </svg>
      {isPill && <span>{playLabel}</span>}
    </button>
  );
};

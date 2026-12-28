import React, { useEffect, useRef } from 'react';
import type { ChapterId } from './ChapterRail';

export interface CinematicAtmosphereProps {
  scene: ChapterId;
  /** Light sits on the opposite side of the How it works panel */
  role: 'FOUNDER' | 'INVESTOR' | null;
  isScrubbing: boolean;
  isAutoplaying: boolean;
  reducedMotion: boolean;
}

/** Scenes where the picture may drift. Industries and the form have UI pinned to the artwork, so they never move. */
const DRIFT_SCENES: ReadonlySet<ChapterId> = new Set<ChapterId>([
  'entrance',
  'conversation',
  'how-it-works',
  'confidentiality',
]);

/** Dust in the sunlight, hero only: left %, top %, size px, seconds, head start in seconds */
const MOTES: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [36, 66, 3, 19, 2],
  [41, 58, 2, 23, 11],
  [45, 72, 4, 26, 6],
  [48, 61, 2, 21, 15],
  [51, 68, 3, 24, 3],
  [54, 56, 2, 20, 9],
  [57, 74, 3, 27, 18],
  [61, 63, 2, 22, 13],
  [65, 70, 4, 25, 7],
  [30, 74, 2, 28, 20],
];

const BASE_ZOOM = 1.016; // hides the edge while the picture shifts
const PUSH_ZOOM = 0.02; // extra slow push-in while the visitor is still
const PUSH_MS = 16000;
const PLAY_ZOOM = 0.05; // story playback: the camera breathes in and out and never rests
const PLAY_CYCLE_MS = 26000;
const MAX_SHIFT = 0.0065; // share of the stage size

/**
 * Decorative desktop light over the film: vignette, scene light and fine grain, plus a slow camera drift.
 * It only writes CSS variables on the stage. It never touches scroll, frames or copy.
 */
export const CinematicAtmosphere: React.FC<CinematicAtmosphereProps> = ({
  scene,
  role,
  isScrubbing,
  isAutoplaying,
  reducedMotion,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef({ scene, isScrubbing, isAutoplaying });
  const wakeRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    liveRef.current = { scene, isScrubbing, isAutoplaying };
    wakeRef.current();
  }, [scene, isScrubbing, isAutoplaying]);

  useEffect(() => {
    const stage = rootRef.current?.closest<HTMLElement>('.nv-story-stage');
    if (!stage || reducedMotion) return undefined;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return undefined;

    let raf = 0;
    let last = 0;
    let pointerX = 0;
    let pointerY = 0;
    let x = 0;
    let y = 0;
    let zoom = 1;
    let still = 0;
    let playMs = 0;

    const tick = (now: number) => {
      raf = 0;
      const dt = Math.min(64, last ? now - last : 16);
      last = now;

      const { scene: activeScene, isScrubbing: scrubbing, isAutoplaying: playing } = liveRef.current;
      const drift = DRIFT_SCENES.has(activeScene);
      still = scrubbing || !drift ? 0 : Math.min(PUSH_MS, still + dt);

      const p = still / PUSH_MS;
      const push = p * p * (3 - 2 * p);
      playMs = playing ? playMs + dt : 0;
      const breath = (1 - Math.cos((2 * Math.PI * playMs) / PLAY_CYCLE_MS)) / 2;
      const sway = Math.sin((2 * Math.PI * playMs) / PLAY_CYCLE_MS);
      const targetZoom = !drift ? 1 : BASE_ZOOM + (playing ? PLAY_ZOOM * breath : PUSH_ZOOM * push);
      const targetX = !drift ? 0 : (playing ? sway : -pointerX) * MAX_SHIFT * stage.clientWidth;
      const targetY = drift ? -pointerY * MAX_SHIFT * stage.clientHeight : 0;

      // Return to the exact artwork position faster than we leave it
      const ease = 1 - Math.exp(-dt / (drift ? (playing ? 900 : 420) : playing ? 500 : 160));
      x += (targetX - x) * ease;
      y += (targetY - y) * ease;
      zoom += (targetZoom - zoom) * ease;

      const settled =
        Math.abs(targetX - x) < 0.04 && Math.abs(targetY - y) < 0.04 && Math.abs(targetZoom - zoom) < 0.00004;
      if (settled) {
        x = targetX;
        y = targetY;
        zoom = targetZoom;
      }

      stage.style.setProperty('--nv-cam-x', `${x.toFixed(2)}px`);
      stage.style.setProperty('--nv-cam-y', `${y.toFixed(2)}px`);
      stage.style.setProperty('--nv-cam-zoom', zoom.toFixed(5));

      const pushing = playing || (drift && !scrubbing && still < PUSH_MS);
      if (!settled || pushing) raf = window.requestAnimationFrame(tick);
      else last = 0;
    };

    const wake = () => {
      if (raf === 0 && !document.hidden) raf = window.requestAnimationFrame(tick);
    };
    wakeRef.current = wake;

    const onPointerMove = (event: PointerEvent) => {
      pointerX = (event.clientX / window.innerWidth) * 2 - 1;
      pointerY = (event.clientY / window.innerHeight) * 2 - 1;
      wake();

      const panel = (event.target as Element | null)?.closest?.<HTMLElement>('.nv-smoked-glass');
      if (panel) {
        const box = panel.getBoundingClientRect();
        panel.style.setProperty('--nv-light-x', `${Math.round(event.clientX - box.left)}px`);
        panel.style.setProperty('--nv-light-y', `${Math.round(event.clientY - box.top)}px`);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('visibilitychange', wake);
    wake();

    return () => {
      wakeRef.current = () => undefined;
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', wake);
      if (raf !== 0) window.cancelAnimationFrame(raf);
      stage.style.removeProperty('--nv-cam-x');
      stage.style.removeProperty('--nv-cam-y');
      stage.style.removeProperty('--nv-cam-zoom');
    };
  }, [reducedMotion]);

  return (
    <div
      ref={rootRef}
      className="nv-atmos"
      data-scene={scene}
      data-role={role ?? 'NEUTRAL'}
      aria-hidden="true"
    >
      <div className="nv-atmos-light" />
      <div className="nv-atmos-vignette" />
      <div className="nv-atmos-grain" />
      <div className="nv-atmos-motes">
        {MOTES.map(([left, top, size, seconds, delay]) => (
          <span
            key={`${left}-${top}`}
            style={{
              left: `${left}%`,
              top: `${top}%`,
              width: size,
              height: size,
              animationDuration: `${seconds}s`,
              animationDelay: `-${delay}s`,
            }}
          />
        ))}
      </div>
    </div>
  );
};

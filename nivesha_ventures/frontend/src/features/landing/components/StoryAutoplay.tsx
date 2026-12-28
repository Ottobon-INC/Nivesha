import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface AutoplayStop {
  /** Document scroll position in px */
  y: number;
  /** How long to rest there, in ms */
  hold: number;
}

interface StoryAutoplayProps {
  /** Read when play starts, so positions match the current role and window size */
  getStops: () => AutoplayStop[];
  /** On the hero the control is a labelled button, later a small round one */
  isHero: boolean;
  isHidden: boolean;
  playLabel: string;
  pauseLabel: string;
  onPlayingChange: (playing: boolean) => void;
}

/** Average px per second: close to the film's own natural speed */
const SPEED = 420;
const MIN_TRAVEL_MS = 1400;

const ease = (t: number) => 0.5 - Math.cos(Math.PI * t) / 2;

/** Opt-in story playback. It only scrolls the page; the visitor's first scroll, tap or key stops it. */
export const StoryAutoplay: React.FC<StoryAutoplayProps> = ({
  getStops,
  isHero,
  isHidden,
  playLabel,
  pauseLabel,
  onPlayingChange,
}) => {
  const [playing, setPlaying] = useState<boolean>(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const stopRef = useRef<(() => void) | null>(null);

  const play = useCallback(() => {
    stopRef.current?.();
    const stops = getStops().filter((stop) => stop.y > window.scrollY + 24);
    if (stops.length === 0) return;

    let rafId = 0;
    let index = 0;
    let fromY = window.scrollY;
    let startedAt: number | null = null;

    const stop = () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', onInput);
      window.removeEventListener('pointerdown', onInput);
      window.removeEventListener('keydown', onInput);
      window.removeEventListener('resize', stop);
      document.removeEventListener('visibilitychange', stop);
      stopRef.current = null;
      setPlaying(false);
      onPlayingChange(false);
    };

    // The control's own click toggles playback, so it is not treated as an interruption
    const onInput = (event: Event) => {
      const onControl = event.target instanceof Node && buttonRef.current?.contains(event.target);
      const isToggle =
        !(event instanceof KeyboardEvent) || event.key === 'Enter' || event.key === ' ';
      if (onControl && isToggle) return;
      stop();
    };

    const step = (now: number) => {
      const target = stops[index];
      if (startedAt === null) startedAt = now;
      const elapsed = now - startedAt;
      const travel = Math.max(MIN_TRAVEL_MS, ((target.y - fromY) / SPEED) * 1000);

      if (elapsed < travel) {
        window.scrollTo(0, Math.round(fromY + (target.y - fromY) * ease(elapsed / travel)));
      } else {
        window.scrollTo(0, target.y);
        if (index === stops.length - 1) {
          stop();
          return;
        }
        if (elapsed >= travel + target.hold) {
          index += 1;
          fromY = target.y;
          startedAt = now;
        }
      }
      rafId = window.requestAnimationFrame(step);
    };

    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchstart', onInput, { passive: true });
    window.addEventListener('pointerdown', onInput, { passive: true });
    window.addEventListener('keydown', onInput);
    window.addEventListener('resize', stop);
    document.addEventListener('visibilitychange', stop);
    stopRef.current = stop;
    setPlaying(true);
    onPlayingChange(true);
    rafId = window.requestAnimationFrame(step);
  }, [getStops, onPlayingChange]);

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
      onClick={() => (playing ? stopRef.current?.() : play())}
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

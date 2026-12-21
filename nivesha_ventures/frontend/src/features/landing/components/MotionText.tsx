import React, { useEffect, useRef, useState } from 'react';
import './MotionText.css';

export interface EditorialHeadingProps {
  as?: 'h2' | 'h3' | 'span';
  id?: string;
  headingRef?: React.RefObject<HTMLHeadingElement | null>;
  tabIndex?: number;
  className?: string;
  text: string;
  /** True when the containing scene/panel is actively visible on screen */
  isVisible: boolean;
  /** Optional settle gate (e.g. for Scene 06C typing after book settles) */
  isSettled?: boolean;
  /** Disable all motion cleanly (e.g. prefers-reduced-motion or static fallback) */
  reducedMotion?: boolean;
  /** Animate word-by-word blur-in once on first appearance */
  blurInOnEnter?: boolean;
  /** Flip 3D (rotateX) when text changes while on screen after initial reveal */
  flipOnChange?: boolean;
  /** Type character-by-character once on first settled visibility (Scene 06C) */
  typingOnEntry?: boolean;
  /** Called once blur-in completes or starts so sibling body copy can coordinate */
  onWordsCount?: (count: number) => void;
}

type MotionMode = 'pending-blur' | 'blur-in' | 'idle' | 'flip-out' | 'flip-in' | 'typing' | 'caret-blink';

export const EditorialHeading: React.FC<EditorialHeadingProps> = ({
  as = 'h2',
  id,
  headingRef,
  tabIndex,
  className = '',
  text,
  isVisible,
  isSettled = true,
  reducedMotion = false,
  blurInOnEnter = false,
  flipOnChange = true,
  typingOnEntry = false,
  onWordsCount,
}) => {
  const Tag = as;

  const [state, setState] = useState<{
    displayText: string;
    mode: MotionMode;
    typedCount: number;
  }>(() => ({
    displayText: text,
    mode: reducedMotion
      ? 'idle'
      : typingOnEntry || blurInOnEnter
        ? 'pending-blur'
        : 'idle',
    typedCount: text.length,
  }));

  const hasEnteredRef = useRef<boolean>(reducedMotion || (!blurInOnEnter && !typingOnEntry));
  const hasTypedOnceRef = useRef<boolean>(reducedMotion);
  const currentShownTextRef = useRef<string>(text);
  const flipTimerRef = useRef<number | null>(null);
  const typingIntervalRef = useRef<number | null>(null);
  const caretTimerRef = useRef<number | null>(null);

  const clearAllTimers = () => {
    if (flipTimerRef.current !== null) {
      window.clearTimeout(flipTimerRef.current);
      flipTimerRef.current = null;
    }
    if (typingIntervalRef.current !== null) {
      window.clearInterval(typingIntervalRef.current);
      typingIntervalRef.current = null;
    }
    if (caretTimerRef.current !== null) {
      window.clearTimeout(caretTimerRef.current);
      caretTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearAllTimers();
  }, []);

  useEffect(() => {
    onWordsCount?.(text.trim().split(/\s+/).filter(Boolean).length);
  }, [text, onWordsCount]);

  useEffect(() => {
    if (reducedMotion) {
      clearAllTimers();
      hasEnteredRef.current = true;
      hasTypedOnceRef.current = true;
      currentShownTextRef.current = text;
      const raf = window.requestAnimationFrame(() => {
        setState({ displayText: text, mode: 'idle', typedCount: text.length });
      });
      return () => window.cancelAnimationFrame(raf);
    }

    // First-time entry reveal (either word blur-in OR Scene 06C typing)
    if (!hasEnteredRef.current) {
      if (typingOnEntry) {
        if (isVisible && isSettled && !hasTypedOnceRef.current) {
          const target = text;
          const raf = window.requestAnimationFrame(() => {
            if (hasTypedOnceRef.current) return;
            hasEnteredRef.current = true;
            hasTypedOnceRef.current = true;
            currentShownTextRef.current = target;
            setState({ displayText: target, mode: 'typing', typedCount: 0 });
            let idx = 0;
            typingIntervalRef.current = window.setInterval(() => {
              idx += 1;
              if (idx >= target.length) {
                if (typingIntervalRef.current !== null) {
                  window.clearInterval(typingIntervalRef.current);
                  typingIntervalRef.current = null;
                }
                setState({ displayText: target, mode: 'caret-blink', typedCount: target.length });
                caretTimerRef.current = window.setTimeout(() => {
                  caretTimerRef.current = null;
                  setState((prev) =>
                    prev.displayText === target ? { ...prev, mode: 'idle' } : prev
                  );
                }, 1050);
              } else {
                setState({ displayText: target, mode: 'typing', typedCount: idx });
              }
            }, 28);
          });
          return () => window.cancelAnimationFrame(raf);
        }
        // Keep silent copy synced while pending entry
        if (currentShownTextRef.current !== text) {
          currentShownTextRef.current = text;
          const raf = window.requestAnimationFrame(() => {
            setState((prev) => ({ ...prev, displayText: text, typedCount: text.length }));
          });
          return () => window.cancelAnimationFrame(raf);
        }
        return;
      }

      if (blurInOnEnter && isVisible) {
        const target = text;
        const raf = window.requestAnimationFrame(() => {
          hasEnteredRef.current = true;
          currentShownTextRef.current = target;
          setState({ displayText: target, mode: 'blur-in', typedCount: target.length });
        });
        return () => window.cancelAnimationFrame(raf);
      }

      if (currentShownTextRef.current !== text) {
        currentShownTextRef.current = text;
        const raf = window.requestAnimationFrame(() => {
          setState((prev) => ({ ...prev, displayText: text, typedCount: text.length }));
        });
        return () => window.cancelAnimationFrame(raf);
      }
      return;
    }

    // Already entered: handle subsequent text changes (e.g. role switch)
    if (currentShownTextRef.current !== text) {
      const nextText = text;
      currentShownTextRef.current = nextText;
      clearAllTimers();

      if (!isVisible || !flipOnChange) {
        const raf = window.requestAnimationFrame(() => {
          setState({ displayText: nextText, mode: 'idle', typedCount: nextText.length });
        });
        return () => window.cancelAnimationFrame(raf);
      }

      // 3D role-switch flip: 200ms rotate out (0 -> -90deg), swap, 200ms rotate in (90deg -> 0)
      const raf = window.requestAnimationFrame(() => {
        setState((prev) => ({ ...prev, mode: 'flip-out' }));
        flipTimerRef.current = window.setTimeout(() => {
          flipTimerRef.current = window.setTimeout(() => {
            flipTimerRef.current = null;
            setState({ displayText: nextText, mode: 'idle', typedCount: nextText.length });
          }, 210);
          setState({ displayText: nextText, mode: 'flip-in', typedCount: nextText.length });
        }, 200);
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [text, isVisible, isSettled, reducedMotion, blurInOnEnter, flipOnChange, typingOnEntry]);

  const words = state.displayText.split(' ');
  const isFlipping = state.mode === 'flip-out' || state.mode === 'flip-in';
  const visibleSlice =
    state.mode === 'typing'
      ? state.displayText.slice(0, state.typedCount)
      : state.displayText;

  return (
    <Tag
      id={id}
      ref={headingRef}
      tabIndex={tabIndex}
      className={`${className} ${flipOnChange ? 'nv-motion-flip-host' : ''}`.trim()}
    >
      {/* Full heading kept in DOM for screen readers at all times */}
      <span className="nv-sr-only">{text}</span>

      <span
        aria-hidden="true"
        className={`nv-motion-flip-inner ${state.mode === 'flip-out' ? 'is-flip-out' : ''} ${state.mode === 'flip-in' ? 'is-flip-in' : ''}`.trim()}
      >
        {state.mode === 'typing' || state.mode === 'caret-blink' ? (
          <span className="nv-typing-wrap">
            <span>{visibleSlice}</span>
            <span
              className={`nv-typing-caret ${state.mode === 'caret-blink' ? 'is-blinking' : ''}`}
            />
          </span>
        ) : blurInOnEnter && !isFlipping && state.mode !== 'idle' ? (
          <span className={`nv-blur-words ${state.mode === 'blur-in' ? 'is-active' : 'is-pending'}`}>
            {words.map((word, idx) => (
              <React.Fragment key={`${state.displayText}-${idx}`}>
                <span
                  className="nv-blur-word"
                  style={{ animationDelay: `${idx * 60}ms` }}
                >
                  {word}
                </span>
                {idx < words.length - 1 ? ' ' : null}
              </React.Fragment>
            ))}
          </span>
        ) : (
          <span>{state.displayText}</span>
        )}
      </span>
    </Tag>
  );
};

export interface RoleFlipBlockProps {
  flipKey: string;
  isVisible: boolean;
  reducedMotion?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** Reuses the EditorialHeading 3D flip animation for multi-element role-specific blocks */
export const RoleFlipBlock: React.FC<RoleFlipBlockProps> = ({
  flipKey,
  isVisible,
  reducedMotion = false,
  className = '',
  children,
}) => {
  const [phase, setPhase] = useState<'idle' | 'flip-out' | 'flip-in'>('idle');
  const [shownContent, setShownContent] = useState<{ key: string; node: React.ReactNode }>({
    key: flipKey,
    node: children,
  });
  const currentKeyRef = useRef<string>(flipKey);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (reducedMotion || !isVisible) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      currentKeyRef.current = flipKey;
      const raf = window.requestAnimationFrame(() => {
        setShownContent({ key: flipKey, node: children });
        setPhase('idle');
      });
      return () => window.cancelAnimationFrame(raf);
    }

    if (currentKeyRef.current === flipKey) return;
    currentKeyRef.current = flipKey;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const nextNode = children;
    const raf = window.requestAnimationFrame(() => {
      setPhase('flip-out');
      timerRef.current = window.setTimeout(() => {
        setShownContent({ key: flipKey, node: nextNode });
        setPhase('flip-in');
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          setPhase('idle');
        }, 210);
      }, 200);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [flipKey, isVisible, reducedMotion, children]);

  return (
    <div className={`nv-motion-flip-host ${className}`.trim()}>
      <div
        className={`nv-motion-flip-inner ${phase === 'flip-out' ? 'is-flip-out' : ''} ${phase === 'flip-in' ? 'is-flip-in' : ''}`.trim()}
      >
        {shownContent.key === flipKey ? children : shownContent.node}
      </div>
    </div>
  );
};

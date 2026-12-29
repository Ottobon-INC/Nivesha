import React, { useEffect, useRef, useState } from 'react';
import './StarBorder.css';

export interface StarBorderProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'color'> {
  color?: string;
  trailColor?: string;
  stars?: number;
  duration?: number;
  thickness?: number;
  radius?: number;
  trailLength?: number;
  glow?: number;
  sparkle?: boolean;
  hover?: 'lap' | 'none';
  clickPulse?: boolean;
  theme?: 'dark' | 'light';
  backgroundColor?: string;
  textColor?: string;
  borderColor?: string;
  isSelected?: boolean;
  shinyLabel?: boolean;
  label?: string;
}

interface PerimeterPoint {
  x: number;
  y: number;
}

function pointOnRoundedRect(
  dist: number,
  w: number,
  h: number,
  r: number
): PerimeterPoint {
  const rx = Math.min(r, w * 0.5, h * 0.5);
  const topStraight = Math.max(0, w - 2 * rx);
  const rightStraight = Math.max(0, h - 2 * rx);
  const arcLen = 0.5 * Math.PI * rx;
  const total = 2 * topStraight + 2 * rightStraight + 4 * arcLen;
  if (total <= 0) return { x: 0, y: 0 };

  let d = ((dist % total) + total) % total;

  // Top edge (left -> right)
  if (d <= topStraight) {
    return { x: rx + d, y: 0 };
  }
  d -= topStraight;

  // Top-right corner
  if (d <= arcLen && rx > 0) {
    const a = -Math.PI * 0.5 + (d / arcLen) * (Math.PI * 0.5);
    return { x: w - rx + Math.cos(a) * rx, y: rx + Math.sin(a) * rx };
  }
  d -= arcLen;

  // Right edge (top -> bottom)
  if (d <= rightStraight) {
    return { x: w, y: rx + d };
  }
  d -= rightStraight;

  // Bottom-right corner
  if (d <= arcLen && rx > 0) {
    const a = (d / arcLen) * (Math.PI * 0.5);
    return { x: w - rx + Math.cos(a) * rx, y: h - rx + Math.sin(a) * rx };
  }
  d -= arcLen;

  // Bottom edge (right -> left)
  if (d <= topStraight) {
    return { x: w - rx - d, y: h };
  }
  d -= topStraight;

  // Bottom-left corner
  if (d <= arcLen && rx > 0) {
    const a = Math.PI * 0.5 + (d / arcLen) * (Math.PI * 0.5);
    return { x: rx + Math.cos(a) * rx, y: h - rx + Math.sin(a) * rx };
  }
  d -= arcLen;

  // Left edge (bottom -> top)
  if (d <= rightStraight) {
    return { x: 0, y: h - rx - d };
  }
  d -= rightStraight;

  // Top-left corner
  if (rx > 0) {
    const a = Math.PI + (d / arcLen) * (Math.PI * 0.5);
    return { x: rx + Math.cos(a) * rx, y: rx + Math.sin(a) * rx };
  }
  return { x: 0, y: 0 };
}

function getRoundedRectPerimeter(w: number, h: number, r: number): number {
  const rx = Math.min(r, w * 0.5, h * 0.5);
  return 2 * Math.max(0, w - 2 * rx) + 2 * Math.max(0, h - 2 * rx) + 2 * Math.PI * rx;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return Number.isNaN(r) ? null : { r, g, b };
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r) ? null : { r, g, b };
  }
  return null;
}

export const StarBorder: React.FC<StarBorderProps> = ({
  color = '#C6A56B',
  trailColor = '#C6A56B',
  stars = 1,
  duration = 6,
  thickness = 1.25,
  radius = 6,
  trailLength = 0.35,
  glow = 0.5,
  sparkle = false,
  hover = 'lap',
  clickPulse = true,
  theme = 'dark',
  backgroundColor = 'rgba(16, 25, 35, 0.75)',
  textColor = '#F3F0E9',
  borderColor = 'rgba(198, 165, 107, 0.35)',
  isSelected = false,
  shinyLabel = false,
  label,
  className = '',
  style,
  onClick,
  onMouseEnter,
  onMouseLeave,
  children,
  ...rest
}) => {
  const rootRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isHoveredRef = useRef<boolean>(false);
  const pulseEndRef = useRef<number>(0);
  const [isVisible, setIsVisible] = useState<boolean>(true);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      : false
  );

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        const anyVisible = entries.some((entry) => entry.isIntersecting);
        setIsVisible(anyVisible);
      },
      { threshold: 0.01 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const btn = rootRef.current;
    if (!canvas || !btn || reducedMotion || !isVisible) {
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let progress = 0;
    const starRgb = hexToRgb(color) ?? { r: 198, g: 165, b: 107 };
    const trailRgb = hexToRgb(trailColor) ?? starRgb;

    const BLEED = 10;

    const syncSize = () => {
      const btnRect = btn.getBoundingClientRect();
      const canvasRect = canvas.getBoundingClientRect();
      const bwPx = Math.round(btnRect.width);
      const bhPx = Math.round(btnRect.height);
      if (bwPx <= 0 || bhPx <= 0) return null;

      const cs = window.getComputedStyle(btn);
      const borderWidth = parseFloat(cs.borderLeftWidth) || 1;
      const centerInset = borderWidth * 0.5;

      const cssW = canvasRect.width > 0 ? canvasRect.width : bwPx + BLEED * 2;
      const cssH = canvasRect.height > 0 ? canvasRect.height : bhPx + BLEED * 2;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.round(cssW * dpr);
      const ph = Math.round(cssH * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }

      const ox =
        canvasRect.width > 0 ? btnRect.left - canvasRect.left + centerInset : BLEED + centerInset;
      const oy =
        canvasRect.height > 0 ? btnRect.top - canvasRect.top + centerInset : BLEED + centerInset;
      const pathW = Math.max(2, btnRect.width - borderWidth);
      const pathH = Math.max(2, btnRect.height - borderWidth);
      const pathR = Math.max(0, radius - centerInset);

      return { cssW, cssH, dpr, ox, oy, pathW, pathH, pathR };
    };

    const draw = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const speedMult = hover === 'lap' && isHoveredRef.current ? 2.4 : 1;
      const safeDuration = Math.max(0.5, duration);
      progress = (progress + (dt * speedMult) / safeDuration) % 1;

      const dims = syncSize();
      if (dims) {
        const { cssW, cssH, dpr, ox, oy, pathW, pathH, pathR } = dims;
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, cssW, cssH);

        const perim = getRoundedRectPerimeter(pathW, pathH, pathR);
        const trailDist = perim * Math.max(0.05, Math.min(0.9, trailLength));
        const segments = 28;

        const isPulsing = clickPulse && now < pulseEndRef.current;
        const pulseBoost = isPulsing ? 1 + 0.65 * Math.sin(((pulseEndRef.current - now) / 360) * Math.PI) : 1;

        for (let s = 0; s < Math.max(1, stars); s += 1) {
          const headDist = ((progress + s / Math.max(1, stars)) % 1) * perim;

          // Draw segmented gradient trail centered directly on the 1px button border
          for (let i = 0; i < segments; i += 1) {
            const t0 = i / segments;
            const t1 = (i + 1) / segments;
            const p0 = pointOnRoundedRect(headDist - trailDist * t1, pathW, pathH, pathR);
            const p1 = pointOnRoundedRect(headDist - trailDist * t0, pathW, pathH, pathR);
            const alpha = Math.pow(1 - t0, 1.65) * 0.88;
            ctx.beginPath();
            ctx.moveTo(ox + p0.x, oy + p0.y);
            ctx.lineTo(ox + p1.x, oy + p1.y);
            ctx.strokeStyle = `rgba(${trailRgb.r}, ${trailRgb.g}, ${trailRgb.b}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = thickness * pulseBoost;
            ctx.lineCap = 'round';
            ctx.stroke();
          }

          // Head star point with controlled glow
          const headPt = pointOnRoundedRect(headDist, pathW, pathH, pathR);
          ctx.save();
          ctx.shadowColor = `rgba(${starRgb.r}, ${starRgb.g}, ${starRgb.b}, ${Math.min(1, glow * 1.6)})`;
          ctx.shadowBlur = Math.max(0, glow * 16 * pulseBoost);
          ctx.fillStyle = `rgb(${starRgb.r}, ${starRgb.g}, ${starRgb.b})`;
          ctx.beginPath();
          ctx.arc(ox + headPt.x, oy + headPt.y, Math.max(1.4, thickness * 1.45 * pulseBoost), 0, Math.PI * 2);
          ctx.fill();

          if (sparkle) {
            ctx.strokeStyle = `rgba(255, 255, 255, 0.75)`;
            ctx.lineWidth = 0.8;
            const arm = thickness * 2.6;
            ctx.beginPath();
            ctx.moveTo(ox + headPt.x - arm, oy + headPt.y);
            ctx.lineTo(ox + headPt.x + arm, oy + headPt.y);
            ctx.moveTo(ox + headPt.x, oy + headPt.y - arm);
            ctx.lineTo(ox + headPt.x, oy + headPt.y + arm);
            ctx.stroke();
          }
          ctx.restore();
        }

        ctx.restore();
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    color,
    trailColor,
    stars,
    duration,
    thickness,
    radius,
    trailLength,
    glow,
    sparkle,
    hover,
    clickPulse,
    reducedMotion,
    isVisible,
  ]);

  const cssVars = {
    '--sb-bg': backgroundColor,
    '--sb-text': textColor,
    '--sb-border': isSelected ? color : borderColor,
    '--sb-radius': `${radius}px`,
  } as React.CSSProperties;

  const textContent = label ?? (typeof children === 'string' ? children : undefined);

  return (
    <button
      ref={rootRef}
      type={rest.type ?? 'button'}
      className={`nv-star-border-btn ${theme === 'light' ? 'is-theme-light' : 'is-theme-dark'} ${isSelected ? 'is-selected' : ''} ${className}`.trim()}
      style={{ ...cssVars, ...style }}
      onMouseEnter={(e) => {
        isHoveredRef.current = true;
        onMouseEnter?.(e);
      }}
      onMouseLeave={(e) => {
        isHoveredRef.current = false;
        onMouseLeave?.(e);
      }}
      onClick={(e) => {
        if (clickPulse && !reducedMotion) {
          pulseEndRef.current = performance.now() + 360;
        }
        onClick?.(e);
      }}
      {...rest}
    >
      <canvas ref={canvasRef} className="nv-star-border-canvas" aria-hidden="true" />
      <span className="nv-star-border-content">
        {shinyLabel && textContent ? (
          <span className="nv-shiny-label is-shining" data-text={textContent}>
            {textContent}
          </span>
        ) : (
          children
        )}
      </span>
    </button>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatINR } from '../../../../shared/formatters';
import type {
  CapitalCompositionData,
  MyMoneySimulationOutput,
  UniversalSectionEnvelope,
  VentureOverviewData,
} from '../universalTypes';
import { ProvenanceBadge } from './SectionPrimitives';

interface VentureOverviewSectionProps {
  section: UniversalSectionEnvelope<VentureOverviewData>;
  capitalSection: UniversalSectionEnvelope<CapitalCompositionData>;
  myMoneySection: UniversalSectionEnvelope<MyMoneySimulationOutput>;
  founderName: string;
  founderTitle?: string | null;
  founderIdentityWithheld?: boolean;
  declaredTotalBudgetINR?: number | null;
  onOpenWalkthrough: () => void;
  onJumpToMyMoney: () => void;
}

const parseOrgAndTitle = (raw: string): { org: string | null; title: string } => {
  const m = raw.match(/^(.+?)\s+[-—–:]\s+(['"]?)(.+?)\2$/);
  if (m) {
    return { org: m[1].trim(), title: m[3].trim() };
  }
  return { org: null, title: raw.trim() };
};

const IMAGERY_LABELS: Record<string, string> = {
  ACTUAL_SITE: 'Actual site / venture asset on file',
  PRODUCT: 'Product imagery on file',
  EQUIPMENT: 'Equipment & operations imagery',
  ILLUSTRATIVE_MOOD: 'Illustrative mood reference',
};

export const VentureOverviewSection: React.FC<VentureOverviewSectionProps> = ({
  section,
  capitalSection,
  myMoneySection,
  founderName,
  founderTitle,
  founderIdentityWithheld = false,
  declaredTotalBudgetINR,
  onOpenWalkthrough,
  onJumpToMyMoney,
}) => {
  const { data, provenance } = section;
  const { org, title } = parseOrgAndTitle(data.companyName);
  const gallery = data.gallery.slice(0, 6);

  const [prefersReduced, setPrefersReduced] = useState<boolean>(() =>
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(() => !prefersReduced);
  const [parallaxY, setParallaxY] = useState(0);
  const heroRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => {
      setPrefersReduced(mq.matches);
      if (mq.matches) {
        setIsPlaying(false);
        setParallaxY(0);
      }
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (!isPlaying || prefersReduced || gallery.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveImgIdx((prev) => (prev + 1) % gallery.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [isPlaying, prefersReduced, gallery.length]);

  useEffect(() => {
    if (prefersReduced || gallery.length === 0 || typeof window === 'undefined') {
      return;
    }
    let rafId = 0;
    const handleScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (!heroRef.current) return;
        const rect = heroRef.current.getBoundingClientRect();
        if (rect.bottom < 0) return;
        const scrolled = Math.max(0, -rect.top);
        setParallaxY(Math.min(26, Math.round(scrolled * 0.08 * 10) / 10));
      });
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [prefersReduced, gallery.length]);

  const safeImgIdx = gallery.length > 0 ? activeImgIdx % gallery.length : 0;
  const activeGalleryItem = gallery[safeImgIdx] || null;
  const mediaDisclosure = useMemo(() => {
    if (!activeGalleryItem) return 'No official imagery uploaded on file';
    if (activeGalleryItem.caption) return activeGalleryItem.caption;
    if (/pre-production/i.test(data.stage || '') && activeGalleryItem.imageryType === 'ACTUAL_SITE') {
      return 'Illustrative reference · Pre-production stage';
    }
    return IMAGERY_LABELS[activeGalleryItem.imageryType] || 'Venture imagery on file';
  }, [activeGalleryItem, data.stage]);

  const bounds = myMoneySection.data.bounds;
  const hasBudget = typeof declaredTotalBudgetINR === 'number' && Number.isFinite(declaredTotalBudgetINR) && declaredTotalBudgetINR > 0;
  const entryValue = bounds.unitPriceINR
    ? formatINR(bounds.unitPriceINR)
    : bounds.minINR
      ? formatINR(bounds.minINR)
      : 'Pending';
  const entrySub = bounds.unitPriceINR && bounds.totalUnits
    ? `${bounds.totalUnits} total issued units`
    : bounds.minINR && bounds.maxINR
      ? `Up to ${formatINR(bounds.maxINR)}`
      : 'Ticket terms pending';

  return (
    <section
      id="sec-overview"
      ref={heroRef}
      className={`nv-cine-hero ${prefersReduced ? 'reduced-motion' : ''}`}
    >
      {gallery.length > 0 ? (
        <div
          className="nv-cine-bg-stack"
          style={{ transform: prefersReduced ? undefined : `translate3d(0, ${parallaxY}px, 0)` }}
          aria-hidden="true"
        >
          {gallery.map((item, idx) => {
            const isActive = idx === safeImgIdx;
            return (
              <img
                key={item.url + idx}
                src={item.url}
                alt=""
                className={`nv-cine-bg-img ${isActive ? 'active' : ''} ${isPlaying && isActive && !prefersReduced ? 'zooming' : ''}`}
              />
            );
          })}
        </div>
      ) : (
        <div className="nv-cine-bg-fallback" aria-hidden="true" />
      )}

      <div className="nv-cine-scrim" aria-hidden="true" />
      <div className="nv-cine-bottom-blend" aria-hidden="true" />

      <div className="nv-univ-wrap nv-cine-inner">
        <div className="nv-cine-content">
          <div className="nv-hero-badges nv-stagger-1">
            <span className="nv-dark-chip">{data.sector}</span>
            <span>{data.location}</span>
            <span>&bull;</span>
            <span>{data.stage || 'Stage Undisclosed'}</span>
            <span
              className={`nv-status-pill ${data.verificationBadge.tone}`}
              style={{
                backgroundColor: data.verificationBadge.bg,
                color: data.verificationBadge.color,
                border: `1px solid ${data.verificationBadge.border}`,
              }}
            >
              {data.verificationBadge.pillText}
            </span>
            <ProvenanceBadge spec={provenance} dark />
          </div>

          <div className="nv-cine-studio-row nv-stagger-1">
            <span className="nv-cine-accent-rule" aria-hidden="true" />
            <span className="nv-cine-studio">{org || founderTitle || data.location}</span>
          </div>

          <h1 className="nv-cine-title nv-stagger-2">{title}</h1>

          {(data.businessContext || data.tagLine) && (
            <p className="nv-cine-desc nv-stagger-2">{data.businessContext || data.tagLine}</p>
          )}

          <div className="nv-cine-promoter nv-stagger-3">
            Founder / Lead:{' '}
            <strong>{founderIdentityWithheld ? 'name shared once your connection is approved' : founderName}</strong>
            {founderTitle ? ` · ${founderTitle}` : ''}
          </div>

          {data.whyReasons.length > 0 && (
            <ul className="nv-univ-why-list nv-stagger-3" aria-label="Why this venture stands out">
              {data.whyReasons.slice(0, 4).map((reason, idx) => (
                <li key={idx} className="nv-univ-why-item">
                  {reason}
                </li>
              ))}
            </ul>
          )}

          <div className="nv-cine-figures nv-stagger-3" aria-label="Primary financial overview">
            {hasBudget ? (
              <div className="nv-hero-fig">
                <span className="nv-hero-fig-lbl">Declared Project Budget</span>
                <span className="nv-hero-fig-val">{formatINR(declaredTotalBudgetINR)}</span>
                <span className="nv-hero-fig-sub">Founder-reported total cost</span>
              </div>
            ) : (
              <div className="nv-hero-fig">
                <span className="nv-hero-fig-lbl">Operating Stage</span>
                <span className="nv-hero-fig-val">{data.stage || 'Undisclosed'}</span>
                <span className="nv-hero-fig-sub">{data.location}</span>
              </div>
            )}

            <div className="nv-hero-fig">
              <span className="nv-hero-fig-lbl">External Target</span>
              <span className="nv-hero-fig-val">{capitalSection.data.externalCapitalTarget.display}</span>
              <span className="nv-hero-fig-sub">
                {capitalSection.data.totalSecuredDeclared.disclosureState === 'complete'
                  ? `Secured: ${capitalSection.data.totalSecuredDeclared.display}`
                  : 'Secured capital pending confirmation'}
              </span>
            </div>

            <div className="nv-hero-fig">
              <span className="nv-hero-fig-lbl">{bounds.unitPriceINR ? 'Unit Entry' : 'Minimum Ticket'}</span>
              <span className="nv-hero-fig-val">{entryValue}</span>
              <span className="nv-hero-fig-sub">{entrySub}</span>
            </div>
          </div>

          <div className="nv-hero-cta-row nv-stagger-4">
            <button
              type="button"
              onClick={onJumpToMyMoney}
              className="nv-pdp-blue-btn"
              style={{ width: 'auto', padding: '10px 20px' }}
            >
              <span>Explore Participation →</span>
            </button>
            <button type="button" onClick={onOpenWalkthrough} className="nv-ghost-dark-btn">
              <span>▶ Watch 30-Sec Walkthrough</span>
            </button>
          </div>
        </div>

        <div className="nv-cine-media-dock">
          <div className="nv-cine-disclosure">
            <span>{mediaDisclosure}</span>
            {gallery.length > 0 && (
              <span className="nv-cine-count">
                {safeImgIdx + 1} / {gallery.length}
              </span>
            )}
          </div>

          {gallery.length > 1 && (
            <div className="nv-cine-controls" role="group" aria-label="Hero gallery controls">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                disabled={prefersReduced}
                className="nv-cine-ctrl-btn"
                aria-label={isPlaying ? 'Pause background slideshow' : 'Play background slideshow'}
                title={prefersReduced ? 'Paused (reduced motion enabled)' : isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying && !prefersReduced ? '⏸' : '▶'}
              </button>

              {gallery.map((item, idx) => (
                <button
                  key={item.url + idx}
                  type="button"
                  onClick={() => {
                    setActiveImgIdx(idx);
                    setIsPlaying(false);
                  }}
                  aria-label={`Show background image ${idx + 1} of ${gallery.length}`}
                  aria-pressed={idx === safeImgIdx}
                  className={`nv-cine-pip ${idx === safeImgIdx ? 'active' : ''}`}
                >
                  <img src={item.url} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

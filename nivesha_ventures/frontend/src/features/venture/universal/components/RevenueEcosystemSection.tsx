import React, { useEffect, useRef, useState } from 'react';
import { formatINR } from '../../../../shared/formatters';
import type {
  GalleryMediaItem,
  RevenueEcosystemData,
  UniversalSectionEnvelope,
} from '../universalTypes';
import { SectionHeader, SectionStatusCard } from './SectionPrimitives';

interface RevenueEcosystemSectionProps {
  section: UniversalSectionEnvelope<RevenueEcosystemData>;
  companyName: string;
  stage: string;
  gallery: GalleryMediaItem[];
}

export const RevenueEcosystemSection: React.FC<RevenueEcosystemSectionProps> = ({
  section,
  companyName,
  stage,
  gallery,
}) => {
  const prefersReduced =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [inView, setInView] = useState(prefersReduced);
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (section.status === 'not_applicable' || inView || !ref.current || !('IntersectionObserver' in window)) {
      setInView(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInView(true);
          obs.disconnect();
        }
      },
      { threshold: 0.12 }
    );
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, [inView, section.status]);

  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const channels = data.plannedChannels;
  const breakdown = data.revenueBreakdown;
  const mid = Math.ceil(channels.length / 2);
  const leftChannels = channels.slice(0, mid);
  const rightChannels = channels.slice(mid);
  const hubImg = gallery[0]?.url || null;

  const toneForLabel = (label: string): 'verified' | 'partial' | 'risk' | 'neutral' => {
    if (/verified|signed|active/i.test(label)) return 'verified';
    if (/unconfirmed|loi|early|talks|pending/i.test(label)) return 'partial';
    if (/missing|not on file|risk/i.test(label)) return 'risk';
    return 'neutral';
  };

  return (
    <section
      id="sec-revenue"
      ref={ref}
      className={`nv-story-band nv-band-dark-constellation ${inView ? 'in-view' : ''}`}
    >
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Revenue Ecosystem"
          title={
            channels.length > 0
              ? `${channels.length} Planned Revenue Channels`
              : breakdown.length > 0
                ? `${breakdown.length} Active Revenue Lines`
                : 'Revenue Channels & Customer Mix'
          }
          subtitle="Reported revenue streams and their current contractual or operational status."
          status={status}
          provenance={provenance}
          dark
        />

        {status === 'restricted' ? (
          <SectionStatusCard status="restricted" dark />
        ) : status === 'missing' ? (
          <SectionStatusCard status="missing" dark />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {channels.length > 0 && (
              <div className="nv-rev-stage">
                <div className="nv-rev-col">
                  {leftChannels.map((ch, idx) => (
                    <div key={ch.id} className="nv-rev-stream" style={{ transitionDelay: `${idx * 100}ms` }}>
                      <div className="nv-rev-stream-head">
                        <strong>{ch.title}</strong>
                        <span className={`nv-status-pill ${toneForLabel(ch.statusLabel)}`}>{ch.statusLabel}</span>
                      </div>
                      <p>{ch.detail}</p>
                    </div>
                  ))}
                </div>

                <div className="nv-rev-hub-center">
                  {hubImg ? (
                    <div className="nv-rev-aperture">
                      <img src={hubImg} alt={companyName} />
                    </div>
                  ) : (
                    <div className="nv-rev-aperture nv-rev-aperture-text">
                      <span>{companyName.charAt(0)}</span>
                    </div>
                  )}
                  <div style={{ fontWeight: 700, fontSize: '15px', marginTop: '8px', color: '#ffffff' }}>
                    {companyName}
                  </div>
                  <div style={{ fontSize: '11.5px', color: '#cbd5e1' }}>
                    {stage || 'Stage Undisclosed'}
                  </div>
                </div>

                <div className="nv-rev-col">
                  {rightChannels.map((ch, idx) => (
                    <div key={ch.id} className="nv-rev-stream" style={{ transitionDelay: `${(idx + mid) * 100}ms` }}>
                      <div className="nv-rev-stream-head">
                        <strong>{ch.title}</strong>
                        <span className={`nv-status-pill ${toneForLabel(ch.statusLabel)}`}>{ch.statusLabel}</span>
                      </div>
                      <p>{ch.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {breakdown.length > 0 && (
              <div className="nv-univ-summary-grid">
                {breakdown.map((line) => (
                  <div key={line.name} className="nv-univ-summary-cell">
                    <span className="nv-tk-out-lbl">
                      {line.sharePct !== null && line.sharePct !== undefined ? `${line.sharePct}% share` : 'Product / Service Line'}
                    </span>
                    <span className="nv-tk-out-val" style={{ fontSize: '15px', marginTop: '4px' }}>
                      {line.name}
                    </span>
                    <span className="nv-tk-out-sub">
                      {line.annualRevenueINR !== null ? formatINR(line.annualRevenueINR) : 'Revenue not itemized'}
                      {line.note ? ` · ${line.note}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {data.legacySnapshot && (
              <div
                style={{
                  padding: '16px 18px',
                  borderRadius: '14px',
                  background: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '8px',
                    marginBottom: '10px',
                  }}
                >
                  <strong style={{ fontSize: '14px', color: '#ffffff' }}>{data.legacySnapshot.label}</strong>
                  <span className="nv-status-pill partial">Unstructured Summary</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {data.legacySnapshot.items.map((it) => (
                    <div
                      key={it.label}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap',
                        fontSize: '12.5px',
                        borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                        paddingTop: '6px',
                      }}
                    >
                      <span style={{ color: '#94a3b8' }}>{it.label}</span>
                      <span style={{ color: '#f8fafc', fontWeight: 500 }}>{it.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

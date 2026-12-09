import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { GalleryMediaItem, UniversalSectionEnvelope, UseOfFundsData } from '../universalTypes';
import { ProvenanceBadge, SectionHeader, SectionStatusCard, parseDisplayAmountINR } from './SectionPrimitives';

interface UseOfFundsSectionProps {
  section: UniversalSectionEnvelope<UseOfFundsData>;
  capitalTargetDisplay: string;
  gallery: GalleryMediaItem[];
}

export const UseOfFundsSection: React.FC<UseOfFundsSectionProps> = ({
  section,
  capitalTargetDisplay,
  gallery,
}) => {
  const prefersReduced =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [visible, setVisible] = useState(prefersReduced);
  const [activeIdx, setActiveIdx] = useState(0);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (section.status === 'not_applicable' || visible || !ref.current || !('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, [visible, section.status]);

  const { data, status, provenance } = section;
  const colors = ['#0f172a', '#0066cc', '#b48a3e', '#64748b'];

  const enrichedItems = useMemo(() => {
    const items = data.allocationItems;
    const numericTotals = items.map((it) => it.amountINR ?? parseDisplayAmountINR(it.amountDisplay));
    const sum = numericTotals.reduce((acc, v) => acc + v, 0);
    return items.map((it, idx) => {
      const val = numericTotals[idx];
      const pct = sum > 0 ? Math.round((val / sum) * 1000) / 10 : items.length > 0 ? Math.round(100 / items.length) : 0;
      const imageUrl = gallery[Math.min(idx, Math.max(0, gallery.length - 1))]?.url || '';
      return {
        ...it,
        pct,
        imageUrl,
      };
    });
  }, [data.allocationItems, gallery]);

  if (section.status === 'not_applicable') return null;

  const activeItem = enrichedItems[activeIdx] || enrichedItems[0] || null;

  return (
    <section id="sec-spend" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Use of Funds"
          title={`Where the ${capitalTargetDisplay} Target Goes`}
          subtitle={
            data.estimatedFromLegacy
              ? 'Allocation categories parsed from founder legacy summary; itemized schedule pending v2 breakdown.'
              : 'Tap or select an allocation category to inspect its planned deployment.'
          }
          status={status}
          provenance={provenance}
          rightSlot={
            data.estimatedFromLegacy ? (
              <span className="nv-status-pill partial">Estimated from Legacy Summary</span>
            ) : undefined
          }
        />

        {status === 'missing' && !data.partialFundingStrategy.redacted && !data.deploymentMilestones.redacted ? (
          <SectionStatusCard status="missing" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {enrichedItems.length > 0 ? (
              <div className="nv-spend-split">
                <div ref={ref}>
                  <div className="nv-spend-bars">
                    {enrichedItems.map((item, idx) => (
                      <button
                        key={`${item.item}-${idx}`}
                        type="button"
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => setActiveIdx(idx)}
                        className={`nv-spend-row ${idx === activeIdx ? 'active' : ''}`}
                        aria-pressed={idx === activeIdx}
                      >
                        <div className="nv-spend-top">
                          <span>{item.item}</span>
                          <span>
                            {item.amountDisplay} ({item.pct}%)
                          </span>
                        </div>
                        <div className="nv-spend-track">
                          <div
                            className="nv-spend-fill"
                            style={{
                              width: visible ? `${item.pct}%` : '0%',
                              backgroundColor: colors[idx % colors.length],
                            }}
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {activeItem && (
                  <div className="nv-spend-spotlight">
                    {activeItem.imageUrl ? (
                      <img src={activeItem.imageUrl} alt={activeItem.item} />
                    ) : (
                      <div className="nv-spend-img-fallback">No reference image on file</div>
                    )}
                    <div className="nv-spend-spotlight-body">
                      <strong>
                        {activeItem.item} · {activeItem.amountDisplay} ({activeItem.pct}%)
                      </strong>
                      <p>
                        Category: {activeItem.category.replace(/_/g, ' ')}
                        {activeItem.timingMonth ? ` · Target timing: ${activeItem.timingMonth}` : ''}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <SectionStatusCard status="missing" note="Itemized allocation lines not yet provided by the founder." />
            )}

            {(data.contingencyAllocation.state !== 'missing' ||
              data.deploymentTimelineMonths !== null ||
              data.partialFundingStrategy.redacted ||
              data.partialFundingStrategy.text ||
              data.deploymentMilestones.redacted ||
              data.deploymentMilestones.items.length > 0) && (
              <div className="nv-univ-grid-2">
                <div className="nv-univ-card mist">
                  <h3 className="nv-univ-card-title">Contingency & Partial Funding</h3>
                  <div className="nv-univ-kv-list">
                    {data.contingencyAllocation.state !== 'missing' && (
                      <div className="nv-univ-kv-row">
                        <span className="nv-univ-kv-label">Contingency Allocation</span>
                        <span className="nv-univ-kv-val">
                          <span>{data.contingencyAllocation.displayText}</span>
                          <ProvenanceBadge spec={data.contingencyAllocation.provenance} />
                        </span>
                      </div>
                    )}
                    {data.deploymentTimelineMonths !== null && (
                      <div className="nv-univ-kv-row">
                        <span className="nv-univ-kv-label">Deployment Horizon</span>
                        <span className="nv-univ-kv-val">{data.deploymentTimelineMonths} months</span>
                      </div>
                    )}
                  </div>
                  {data.partialFundingStrategy.redacted ? (
                    <div style={{ marginTop: '8px' }}>
                      <SectionStatusCard
                        status="restricted"
                        note="Partial funding contingency plan unlocks after connection approval."
                      />
                    </div>
                  ) : (
                    data.partialFundingStrategy.text && (
                      <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '8px', marginBottom: 0 }}>
                        {data.partialFundingStrategy.text}
                      </p>
                    )
                  )}
                </div>

                <div className="nv-univ-card mist">
                  <h3 className="nv-univ-card-title">Deployment Milestones</h3>
                  {data.deploymentMilestones.redacted ? (
                    <SectionStatusCard
                      status="restricted"
                      note="Deployment milestones unlock after connection approval."
                    />
                  ) : data.deploymentMilestones.items.length > 0 ? (
                    <div className="nv-univ-kv-list">
                      {data.deploymentMilestones.items.map((m, idx) => (
                        <div key={idx} className="nv-univ-kv-row">
                          <span className="nv-univ-kv-label">
                            <strong>{m.milestone}</strong> ({m.monthTarget})
                          </span>
                          <span className="nv-univ-kv-val">{m.unlockCondition}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                      Not yet provided by the founder
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

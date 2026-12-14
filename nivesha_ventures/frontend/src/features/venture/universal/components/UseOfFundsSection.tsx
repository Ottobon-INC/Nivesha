import React, { useMemo, useState } from 'react';
import type { GalleryMediaItem, UniversalSectionEnvelope, UseOfFundsData } from '../universalTypes';
import { ProvenanceBadge, SectionHeader, SectionStatusCard } from './SectionPrimitives';
import { parseDisplayAmountINR } from './universalDisplayUtils';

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
  const [activeIdx, setActiveIdx] = useState(0);

  const { data, status, provenance } = section;
  const colors = ['#0f172a', '#0066cc', '#b48a3e', '#64748b'];

  const { enrichedItems, hasPositiveTotal, showPercentages } = useMemo(() => {
    const items = data.allocationItems;
    const numericTotals = items.map((it) => {
      const candidate = data.estimatedFromLegacy
        ? (it.amountINR ?? parseDisplayAmountINR(it.amountDisplay))
        : it.amountINR;
      return typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0
        ? candidate
        : null;
    });
    const allValid = items.length > 0 && numericTotals.every((v) => v !== null);
    const sum = numericTotals.reduce<number>((acc, v) => acc + (v ?? 0), 0);
    const totalValid = Number.isFinite(sum) && sum > 0;
    const canShowPercentages = items.length >= 2 && allValid && totalValid;

    return {
      hasPositiveTotal: totalValid,
      showPercentages: canShowPercentages,
      enrichedItems: items.map((it, idx) => {
        const val = numericTotals[idx];
        const hasValidAmount = val !== null;
        const pct =
          canShowPercentages && val !== null ? Math.round((val / sum) * 1000) / 10 : null;
        const barWidthPct =
          hasValidAmount && totalValid && val !== null
            ? Math.round((val / sum) * 1000) / 10
            : null;
        const imageUrl = gallery[Math.min(idx, Math.max(0, gallery.length - 1))]?.url || '';
        return {
          ...it,
          hasValidAmount,
          displayAmountText: hasValidAmount ? it.amountDisplay : 'Amount not provided',
          pct,
          barWidthPct,
          imageUrl,
        };
      }),
    };
  }, [data.allocationItems, data.estimatedFromLegacy, gallery]);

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
              ? 'Estimated from legacy summary; itemized v2 schedule pending founder disclosure.'
              : 'Tap or select an allocation category to inspect its planned deployment.'
          }
          status={status}
          provenance={provenance}
        />

        {status === 'missing' && !data.partialFundingStrategy.redacted && !data.deploymentMilestones.redacted ? (
          <SectionStatusCard status="missing" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {enrichedItems.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  {data.estimatedFromLegacy ? (
                    <>
                      <span className="nv-status-pill partial">Legacy estimate</span>
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        Estimated from legacy summary — excluded from financial calculations
                      </span>
                    </>
                  ) : (
                    <>
                      <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-main)' }}>
                        Founder-declared allocation
                      </span>
                      <ProvenanceBadge spec={provenance} />
                    </>
                  )}
                </div>

                <div className="nv-spend-split">
                  <div>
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
                              {hasPositiveTotal ? item.displayAmountText : 'Amount not provided'}
                              {showPercentages && item.pct !== null ? ` (${item.pct}%)` : ''}
                            </span>
                          </div>
                          {hasPositiveTotal && item.hasValidAmount && item.barWidthPct !== null && (
                            <div className="nv-spend-track">
                              <div
                                className={
                                  data.estimatedFromLegacy
                                    ? 'nv-spend-fill nv-spend-fill-legacy'
                                    : 'nv-spend-fill'
                                }
                                style={{
                                  width: `${item.barWidthPct}%`,
                                  backgroundColor: data.estimatedFromLegacy
                                    ? undefined
                                    : colors[idx % colors.length],
                                }}
                              />
                            </div>
                          )}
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
                          {activeItem.item} ·{' '}
                          {hasPositiveTotal ? activeItem.displayAmountText : 'Amount not provided'}
                          {showPercentages && activeItem.pct !== null ? ` (${activeItem.pct}%)` : ''}
                        </strong>
                        <p>
                          Category: {activeItem.category.replace(/_/g, ' ')}
                          {activeItem.timingMonth ? ` · Target timing: ${activeItem.timingMonth}` : ''}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {data.legacyResidualNote && (
                  <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                    <strong style={{ color: 'var(--text-main)' }}>Founder note (legacy):</strong>{' '}
                    {data.legacyResidualNote}
                  </p>
                )}
              </div>
            ) : data.legacyProseSummary ? null : (
              <SectionStatusCard status="missing" note="Itemized allocation lines not yet provided by the founder." />
            )}

            {enrichedItems.length === 0 && data.legacyProseSummary && (
              <div className="nv-univ-card mist">
                <div className="nv-univ-card-title">
                  <span>Founder-reported legacy snapshot</span>
                  <span className="nv-status-pill neutral">Unstructured Summary</span>
                </div>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.55 }}>
                  {data.legacyProseSummary}
                </p>
              </div>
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

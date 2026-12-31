import React, { useMemo } from 'react';
import type { UniversalSectionEnvelope, UseOfFundsData } from '../universalTypes';
import { formatINR } from '../../../../shared/formatters';
import type { StoryFacts } from '../story/storyFacts';
import { SpendPicture } from '../story/StorySections';
import { ProvenanceBadge, SectionHeader, SectionStatusCard } from './SectionPrimitives';
import { parseDisplayAmountINR, FOUNDER_TOLD_US } from './universalDisplayUtils';

interface UseOfFundsSectionProps {
  section: UniversalSectionEnvelope<UseOfFundsData>;
  capitalTargetDisplay: string;
  capitalTargetINR: number | null;
  /** Used when the section itself has no amounts. */
  writtenPlan?: StoryFacts['spending'];
}

export const UseOfFundsSection: React.FC<UseOfFundsSectionProps> = ({
  section,
  capitalTargetDisplay,
  capitalTargetINR,
  writtenPlan = [],
}) => {
  const { data, status, provenance } = section;

  const enrichedItems = useMemo(
    () =>
      data.allocationItems.map((it) => {
        const amount = data.estimatedFromLegacy ? (it.amountINR ?? parseDisplayAmountINR(it.amountDisplay)) : it.amountINR;
        return { ...it, size: typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : 0 };
      }),
    [data.allocationItems, data.estimatedFromLegacy]
  );
  // Amounts read from a sentence are drawn only if they add up to exactly what the founder asks for
  const total = enrichedItems.reduce((sum, it) => sum + it.size, 0);
  const canDraw = total > 0 && (!data.estimatedFromLegacy || total === capitalTargetINR);

  if (section.status === 'not_applicable') return null;

  return (
    <section id="sec-spend" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <SectionHeader
          title={`What the ${capitalTargetDisplay.replace(' ', '\u00a0')} pays for`}
          subtitle={
            data.estimatedFromLegacy
              ? 'Based on the founder\'s summary. A detailed plan is still to come.'
              : undefined
          }
          status={status}
          provenance={provenance}
        />

        {status === 'missing' && !data.partialFundingStrategy.redacted && !data.deploymentMilestones.redacted ? (
          <SectionStatusCard status="missing" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {enrichedItems.length === 0 && writtenPlan.length > 0 && (
              <SpendPicture
                items={writtenPlan.map((it) => ({ ...it, size: it.amountINR, category: '', amountDisplay: formatINR(it.amountINR) }))}
              />
            )}
            {enrichedItems.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  {data.estimatedFromLegacy ? (
                    <>
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        Not checked against documents yet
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

                {canDraw && (
                  <SpendPicture items={enrichedItems.filter((it) => it.size > 0)} />
                )}
                {enrichedItems.some((it) => it.size === 0 || !canDraw) && (
                  <ul className="nv-spend-plain">
                    {enrichedItems
                      .filter((it) => it.size === 0 || !canDraw)
                      .map((it) => (
                        <li key={it.item}>{it.item}: {it.size > 0 ? it.amountDisplay : 'Amount not provided'}</li>
                      ))}
                  </ul>
                )}

                {data.legacyResidualNote && (
                  <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                    <strong style={{ color: 'var(--text-main)' }}>Founder note:</strong>{' '}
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
                  <span>{FOUNDER_TOLD_US}</span>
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
                  <h3 className="nv-univ-card-title">If less money comes in</h3>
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

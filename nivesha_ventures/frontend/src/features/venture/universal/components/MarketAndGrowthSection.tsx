import React from 'react';
import type { MarketAndGrowthData, UniversalSectionEnvelope } from '../universalTypes';
import { ProvenanceBadge, SectionHeader, SectionStatusCard } from './SectionPrimitives';

interface MarketAndGrowthSectionProps {
  section: UniversalSectionEnvelope<MarketAndGrowthData>;
  legacyBenchmarkMultiplier?: string | null;
}

export const MarketAndGrowthSection: React.FC<MarketAndGrowthSectionProps> = ({
  section,
  legacyBenchmarkMultiplier,
}) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const scenarioEntries = (
    [
      { key: 'downside', label: 'Downside Scenario', data: data.scenarios.downside },
      { key: 'base', label: 'Base Scenario', data: data.scenarios.base },
      { key: 'optimistic', label: 'Optimistic Scenario', data: data.scenarios.optimistic },
    ] as const
  ).filter((s) => Boolean(s.data));

  return (
    <section id="sec-market" className="nv-story-band nv-band-mist">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Market & Growth Outlook"
          title="Market Demand, Peers & Growth Assumptions"
          subtitle="Peer comparables are historical references only; growth scenarios are unverified projections."
          status={status}
          provenance={provenance}
        />

        {status === 'restricted' ? (
          <SectionStatusCard
            status="restricted"
            note={data.scenariosNote || 'Growth scenario projections unlock after connection approval.'}
          />
        ) : status === 'missing' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <SectionStatusCard status="missing" />
            {legacyBenchmarkMultiplier && (
              <div className="nv-univ-card">
                <div className="nv-univ-card-title">
                  <span>Founder-reported legacy snapshot</span>
                  <span className="nv-status-pill partial">Historical Reference Only ≠ Forecast</span>
                </div>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                  {legacyBenchmarkMultiplier} — cited by founder as historical peer context only, never a projected return.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {data.legacySnapshot && (
              <div className="nv-univ-card">
                <div className="nv-univ-card-title">
                  <span>{data.legacySnapshot.label}</span>
                  <span className="nv-status-pill partial">Historical Reference Only ≠ Forecast</span>
                </div>
                <div className="nv-univ-kv-list">
                  {data.legacySnapshot.items.map((it) => (
                    <div key={it.label} className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">{it.label}</span>
                      <span className="nv-univ-kv-val" style={{ fontWeight: 500, textAlign: 'right' }}>
                        {it.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="nv-univ-grid-2">
              {(data.marketDemand.sam.state === 'available' ||
                data.marketDemand.catchment ||
                data.growthDriversSummary) && (
                <div className="nv-univ-card">
                  <h3 className="nv-univ-card-title">Addressable Market & Drivers</h3>
                  <div className="nv-univ-kv-list">
                    {data.marketDemand.sam.state === 'available' && (
                      <div className="nv-univ-kv-row">
                        <span className="nv-univ-kv-label">Estimated Demand (SAM)</span>
                        <span className="nv-univ-kv-val">
                          <span>{data.marketDemand.sam.displayText}</span>
                          <ProvenanceBadge spec={data.marketDemand.sam.provenance} />
                        </span>
                      </div>
                    )}
                    {data.marketDemand.catchment && (
                      <div className="nv-univ-kv-row">
                        <span className="nv-univ-kv-label">Catchment</span>
                        <span className="nv-univ-kv-val">{data.marketDemand.catchment}</span>
                      </div>
                    )}
                  </div>
                  {data.marketDemand.rationale && (
                    <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '10px', marginBottom: 0 }}>
                      {data.marketDemand.rationale}
                    </p>
                  )}
                  {data.growthDriversSummary && (
                    <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '10px', marginBottom: 0 }}>
                      <strong>Growth Assumptions:</strong> {data.growthDriversSummary}
                    </p>
                  )}
                </div>
              )}

              {(data.competitors.length > 0 || data.competitiveAdvantages.length > 0) && (
                <div className="nv-univ-card">
                  <h3 className="nv-univ-card-title">Competitive Landscape</h3>
                  {data.competitors.length > 0 && (
                    <div className="nv-univ-kv-list" style={{ marginBottom: '10px' }}>
                      {data.competitors.map((comp) => (
                        <div key={comp.name} className="nv-univ-kv-row">
                          <span className="nv-univ-kv-label">{comp.name}</span>
                          <span className="nv-univ-kv-val" style={{ fontWeight: 500 }}>
                            {comp.positioning}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {data.competitiveAdvantages.length > 0 && (
                    <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12.5px', color: 'var(--text-muted)' }}>
                      {data.competitiveAdvantages.map((adv, idx) => (
                        <li key={idx}>{adv}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {data.comparables.length > 0 && (
              <div className="nv-univ-card">
                <div className="nv-univ-card-title">
                  <span>Historical Peer Comparables</span>
                  <span className="nv-status-pill neutral">Historical Peer Reference</span>
                </div>
                <div className="nv-univ-grid-auto">
                  {data.comparables.map((comp, idx) => (
                    <div key={`${comp.name}-${idx}`} className="nv-univ-card mist">
                      <strong style={{ display: 'block', fontSize: '13.5px' }}>{comp.name}</strong>
                      <div style={{ fontSize: '15px', fontWeight: 700, marginTop: '4px' }}>
                        {comp.metric_label}: {comp.metric_value}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                        {comp.attributionLabel}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {scenarioEntries.length > 0 && (
              <div className="nv-univ-grid-3">
                {scenarioEntries.map((sc) => (
                  <div key={sc.key} className="nv-univ-card">
                    <div className="nv-univ-card-title">
                      <span>{sc.label}</span>
                      <ProvenanceBadge spec={sc.data!.projectedIncrementalRevenue.provenance} />
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-main)' }}>
                      {sc.data!.projectedIncrementalRevenue.displayText}
                    </div>
                    {typeof sc.data!.marginPct === 'number' && (
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                        Projected EBITDA Margin: {sc.data!.marginPct}%
                      </div>
                    )}
                    {sc.data!.assumptions && (
                      <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px', marginBottom: 0 }}>
                        {sc.data!.assumptions}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

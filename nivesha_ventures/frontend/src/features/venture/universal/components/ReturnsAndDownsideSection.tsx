import React from 'react';
import { formatINR } from '../../../../shared/formatters';
import { CALCULATED_METRIC_CATALOG, formatCalculatedMetricDisplay } from '../../../../shared/ventureDisplayHelpers';
import type { ReturnsAndDownsideData, UniversalSectionEnvelope } from '../universalTypes';
import { SectionHeader, SectionStatusCard } from './SectionPrimitives';

interface ReturnsAndDownsideSectionProps {
  section: UniversalSectionEnvelope<ReturnsAndDownsideData>;
  selectedCapital: number | null;
  calculationEnabled?: boolean;
  legacyBenchmarkMultiplier?: string | null;
}

const RETURN_METRIC_KEYS = new Set(['roi_pct', 'irr_xirr_pct', 'payback_period_years', 'npv_inr']);

export const ReturnsAndDownsideSection: React.FC<ReturnsAndDownsideSectionProps> = ({
  section,
  selectedCapital,
  calculationEnabled = false,
  legacyBenchmarkMultiplier,
}) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const activeCapitalLabel =
    calculationEnabled && selectedCapital !== null ? formatINR(selectedCapital) : null;
  const metricEntries = CALCULATED_METRIC_CATALOG.filter(
    (m) => RETURN_METRIC_KEYS.has(m.key) && data.calculatedReturnMetrics[m.key]
  );

  return (
    <section id="sec-recovery" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Return Projections & Downside"
          title={
            activeCapitalLabel
              ? `Recovery Context & Downside Risk on ${activeCapitalLabel}`
              : 'Recovery Context & Downside Risk'
          }
          subtitle="All return figures are analytical projections or historical references — never guaranteed outcomes."
          status={status}
          provenance={provenance}
        />

        {status === 'restricted' ? (
          <SectionStatusCard
            status="restricted"
            note="Downside sensitivity and return projections unlock after connection approval."
          />
        ) : status === 'missing' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <SectionStatusCard status="missing" />
            {legacyBenchmarkMultiplier && (
              <div className="nv-univ-card mist">
                <div className="nv-univ-card-title">
                  <span>Founder-reported legacy snapshot</span>
                  <span className="nv-status-pill partial">Historical Reference Only</span>
                </div>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                  Comparable peer benchmark noted by founder: <strong>{legacyBenchmarkMultiplier}</strong>. This is not a projected return for this venture.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {metricEntries.length > 0 && (
              <div className="nv-univ-grid-auto">
                {metricEntries.map((item) => {
                  const disp = formatCalculatedMetricDisplay(data.calculatedReturnMetrics[item.key]);
                  return (
                    <div key={item.key} className="nv-univ-card mist">
                      <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-subtle)' }}>
                        {item.code} · {item.label}
                      </div>
                      <div style={{ fontSize: '17px', fontWeight: 700, color: 'var(--text-main)', marginTop: '4px' }}>
                        {disp.valueText}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {disp.statusLabel}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="nv-univ-grid-2">
              <div className="nv-outcome-panel ok">
                <strong className="nv-out-heading">Declared Return Basis & Sources</strong>
                <p className="nv-out-desc">
                  {data.returnAssumptions || 'Return assumptions follow signed participation terms without guaranteed yield.'}
                </p>
                {data.payoutFrequency && (
                  <div style={{ fontSize: '12px', color: '#14532d', marginTop: '6px' }}>
                    <strong>Payout Cadence:</strong> {data.payoutFrequency}
                  </div>
                )}
                {data.expectedPaymentSources.length > 0 && (
                  <div style={{ fontSize: '12px', color: '#166534', marginTop: '6px' }}>
                    <strong>Payment Sources:</strong> {data.expectedPaymentSources.join(' · ')}
                  </div>
                )}
              </div>

              <div className="nv-outcome-panel loss">
                <strong className="nv-out-heading">
                  {activeCapitalLabel
                    ? `Downside & Capital Loss Risk (${activeCapitalLabel})`
                    : 'Downside & Capital Loss Risk'}
                </strong>
                {data.downsideRedacted ? (
                  <p className="nv-out-desc">
                    Detailed downside assumptions are disclosed after connection approval.
                  </p>
                ) : (
                  <p className="nv-out-desc">
                    {data.downsideAssumptions ||
                      (activeCapitalLabel
                        ? `Weak operating receipts, cost overruns, or prior claims can delay recovery or cause partial or total loss of ${activeCapitalLabel}.`
                        : 'Weak operating receipts, cost overruns, or prior claims can delay recovery or cause partial or total loss of investor capital.')}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

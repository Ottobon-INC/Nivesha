import React from 'react';
import { formatINR } from '../../../../shared/formatters';
import { CALCULATED_METRIC_CATALOG, formatCalculatedMetricDisplay } from '../../../../shared/ventureDisplayHelpers';
import type { ReturnsAndDownsideData, UniversalSectionEnvelope } from '../universalTypes';
import { SectionHeader, SectionStatusCard } from './SectionPrimitives';
import { isUsefulMetric } from './universalDisplayUtils';

interface ReturnsAndDownsideSectionProps {
  section: UniversalSectionEnvelope<ReturnsAndDownsideData>;
  selectedCapital: number | null;
  calculationEnabled?: boolean;
}

const RETURN_METRIC_KEYS = new Set(['roi_pct', 'irr_xirr_pct', 'payback_period_years', 'npv_inr']);

export const ReturnsAndDownsideSection: React.FC<ReturnsAndDownsideSectionProps> = ({
  section,
  selectedCapital,
  calculationEnabled = false,
}) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const activeCapitalLabel =
    calculationEnabled && selectedCapital !== null ? formatINR(selectedCapital) : null;
  const metricEntries = CALCULATED_METRIC_CATALOG.filter(
    (m) => RETURN_METRIC_KEYS.has(m.key) && isUsefulMetric(data.calculatedReturnMetrics[m.key])
  );

  return (
    <section id="sec-recovery" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Returns"
          title={
            activeCapitalLabel
              ? `What could happen to ${activeCapitalLabel}`
              : 'What could happen to your money'
          }
          subtitle="These are projections, never guaranteed."
          status={status}
          provenance={provenance}
        />

        {status === 'restricted' ? (
          <SectionStatusCard
            status="restricted"
            note="Downside sensitivity and return projections unlock after connection approval."
          />
        ) : status === 'missing' ? (
          <SectionStatusCard status="missing" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {metricEntries.length > 0 && (
              <div className="nv-univ-grid-auto">
                {metricEntries.map((item) => {
                  const disp = formatCalculatedMetricDisplay(data.calculatedReturnMetrics[item.key]);
                  return (
                    <div key={item.key} className="nv-univ-card mist">
                      <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-subtle)' }}>
                        {item.label}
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
                <strong className="nv-out-heading">Where returns would come from</strong>
                <p className="nv-out-desc">
                  {data.returnAssumptions || 'The founder has not explained this yet. Nothing is guaranteed.'}
                </p>
                {data.payoutFrequency && (
                  <div style={{ fontSize: '12px', color: '#14532d', marginTop: '6px' }}>
                    <strong>How often you are paid:</strong> {data.payoutFrequency}
                  </div>
                )}
                {data.expectedPaymentSources.length > 0 && (
                  <div style={{ fontSize: '12px', color: '#166534', marginTop: '6px' }}>
                    <strong>Paid from:</strong> {data.expectedPaymentSources.join(' · ')}
                  </div>
                )}
              </div>

              <div className="nv-outcome-panel loss">
                <strong className="nv-out-heading">
                  {activeCapitalLabel
                    ? `If things go wrong (${activeCapitalLabel})`
                    : 'If things go wrong'}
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

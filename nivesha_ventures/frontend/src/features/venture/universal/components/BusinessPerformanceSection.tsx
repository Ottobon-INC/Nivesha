import React from 'react';
import { CALCULATED_METRIC_CATALOG, formatCalculatedMetricDisplay } from '../../../../shared/ventureDisplayHelpers';
import type { ResolvedMoneyDisplay } from '../../../../shared/ventureDisplayHelpers';
import type { BusinessPerformanceData, UniversalSectionEnvelope } from '../universalTypes';
import { ProvenanceBadge, SectionHeader, SectionStatusCard } from './SectionPrimitives';
import { getRestrictionLabel, isUsefulMetric, FOUNDER_TOLD_US, plainLabel } from './universalDisplayUtils';

interface BusinessPerformanceSectionProps {
  section: UniversalSectionEnvelope<BusinessPerformanceData>;
}

const PERF_METRIC_KEYS = new Set([
  'revenue_growth_pct',
  'cagr_pct',
  'growth_potential_pct',
  'ebitda_margin_pct',
  'net_profit_margin_pct',
  'break_even_revenue_inr',
  'debt_to_equity_ratio',
  'current_ratio',
  'dscr',
]);

const RESTRICTED_PERF_NOTE =
  'Detailed financial statements and balance-sheet disclosures unlock after connection approval.';

const REVIEWER_RESTRICTED_PERF_NOTE =
  'Some figures are restricted by the platform reviewer.';

const LockedValuePill: React.FC<{ label: string }> = ({ label }) => (
  <span className="nv-status-pill locked">{label}</span>
);

const MoneyCellValue: React.FC<{ field: ResolvedMoneyDisplay; showNaReason?: boolean }> = ({
  field,
  showNaReason = false,
}) => {
  if (field.state === 'restricted') {
    return <LockedValuePill label={field.displayText} />;
  }
  return (
    <>
      <span>{field.displayText}</span>
      {showNaReason && field.naReason && (
        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{field.naReason}</div>
      )}
    </>
  );
};

export const BusinessPerformanceSection: React.FC<BusinessPerformanceSectionProps> = ({ section }) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const pos = data.currentPosition;
  const positionRows = [
    { label: 'Cash in hand', field: pos.cashAndEquivalents },
    { label: 'Short-term assets', field: pos.currentAssets },
    { label: 'Payments due soon', field: pos.currentLiabilities },
    { label: 'Total loans', field: pos.totalDebt },
    { label: "Owners' equity", field: pos.shareholdersEquity },
    { label: 'Working money needed', field: pos.workingCapitalRequirement },
  ].filter((r) => r.field.state !== 'missing');

  // Figures that could not be worked out yet are left out instead of filling the page with empty boxes
  const metricEntries = CALCULATED_METRIC_CATALOG.filter(
    (m) => PERF_METRIC_KEYS.has(m.key) && isUsefulMetric(data.calculatedMetrics[m.key])
  );

  const restrictedNote = data.hasPostConsentDisclosures
    ? RESTRICTED_PERF_NOTE
    : REVIEWER_RESTRICTED_PERF_NOTE;

  const hasRenderableBody =
    data.periods.length > 0 ||
    Boolean(data.legacySnapshot) ||
    positionRows.length > 0 ||
    Boolean(pos.contingentLiabilitiesNote) ||
    pos.contingentLiabilitiesRedacted ||
    metricEntries.length > 0;

  return (
    <section id="sec-performance" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Business numbers"
          title="Results so far"
          subtitle="Past results reported by the founder, and what they mean."
          status={status}
          provenance={provenance}
        />

        {status === 'missing' ? (
          <SectionStatusCard status="missing" />
        ) : status === 'restricted' && !hasRenderableBody ? (
          <SectionStatusCard status="restricted" note={restrictedNote} />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {data.periods.length > 0 && (
              <div>
                <div className="nv-univ-table-wrap">
                  <table className="nv-univ-table">
                    <thead>
                      <tr>
                        <th>Period</th>
                        <th>Type</th>
                        <th>Revenue</th>
                        <th>Operating profit (EBITDA)</th>
                        <th>Net profit</th>
                        <th>Cash from operations</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.periods.map((p, idx) => (
                        <tr key={`${p.period}-${idx}`}>
                          <td>
                            <strong>{p.period || `Period ${idx + 1}`}</strong>
                          </td>
                          <td>{p.dataClassification}</td>
                          <td>
                            <MoneyCellValue field={p.revenue} showNaReason />
                          </td>
                          <td>
                            <MoneyCellValue field={p.ebitda} />
                          </td>
                          <td>
                            <MoneyCellValue field={p.netProfit} />
                          </td>
                          <td>
                            <MoneyCellValue field={p.operatingCashFlow} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {data.hasRestrictedDisclosures && (
                  <p className="nv-univ-restricted-note">{restrictedNote}</p>
                )}
              </div>
            )}

            {data.legacySnapshot && (
              <div className="nv-univ-card mist">
                <div className="nv-univ-card-title">
                  <span>{FOUNDER_TOLD_US}</span>
                </div>
                <div className="nv-univ-kv-list">
                  {data.legacySnapshot.items.map((it) => (
                    <div key={it.label} className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">{plainLabel(it.label)}</span>
                      <span className="nv-univ-kv-val">{it.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(positionRows.length > 0 ||
              pos.contingentLiabilitiesNote ||
              pos.contingentLiabilitiesRedacted ||
              pos.debtScheduleRedacted) && (
              <div className="nv-univ-card">
                <div className="nv-univ-card-title">
                  <span>Financial position today{pos.asOfDate ? ` (as of ${pos.asOfDate})` : ''}</span>
                </div>
                <div className="nv-univ-kv-list">
                  {positionRows.map((row) => (
                    <div key={row.label} className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">{row.label}</span>
                      <span className="nv-univ-kv-val">
                        {row.field.state === 'restricted' ? (
                          <LockedValuePill label={row.field.displayText} />
                        ) : (
                          <>
                            <span>{row.field.displayText}</span>
                            <ProvenanceBadge spec={row.field.provenance} />
                          </>
                        )}
                      </span>
                    </div>
                  ))}
                  {pos.contingentLiabilitiesNote ? (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Possible future payments</span>
                      <span className="nv-univ-kv-val">
                        {pos.contingentLiabilitiesRedacted ? (
                          <>
                            <LockedValuePill
                              label={pos.contingentLiabilitiesRestrictedLabel || 'Shared after approval'}
                            />
                            <span>{pos.contingentLiabilitiesNote}</span>
                          </>
                        ) : (
                          pos.contingentLiabilitiesNote
                        )}
                      </span>
                    </div>
                  ) : (
                    pos.contingentLiabilitiesRedacted && (
                      <div className="nv-univ-kv-row">
                        <span className="nv-univ-kv-label">Possible future payments</span>
                        <span className="nv-univ-kv-val">
                          <LockedValuePill
                            label={pos.contingentLiabilitiesRestrictedLabel || 'Shared after approval'}
                          />
                        </span>
                      </div>
                    )
                  )}
                  {pos.debtScheduleRedacted && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Loan repayment schedule</span>
                      <span className="nv-univ-kv-val">
                        <LockedValuePill
                          label={pos.debtScheduleRestrictedLabel || 'Shared after approval'}
                        />
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {metricEntries.length > 0 && (
              <details className="nv-film-accordion">
                <summary>
                  <span>Detailed calculations ({metricEntries.length})</span>
                  <span className="nv-more-action">Show details</span>
                </summary>
                <div className="nv-film-acc-body">
              <div className="nv-univ-grid-auto">
                {metricEntries.map((item) => {
                  const metric = data.calculatedMetrics[item.key];
                  const disp = formatCalculatedMetricDisplay(metric);
                  const isLocked = disp.tone === 'locked';
                  return (
                    <div key={item.key} className="nv-univ-card mist">
                      <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-subtle)' }}>
                        {item.label}
                      </div>
                      <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-main)', marginTop: '4px' }}>
                        {isLocked ? (
                          <LockedValuePill label={getRestrictionLabel(metric?.confidentiality).pill} />
                        ) : (
                          disp.valueText
                        )}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {isLocked ? 'Not shown yet' : disp.statusLabel}
                      </div>
                    </div>
                  );
                })}
              </div>
                </div>
              </details>
            )}

            {data.periods.length === 0 && data.hasRestrictedDisclosures && (
              <p className="nv-univ-restricted-note">{restrictedNote}</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

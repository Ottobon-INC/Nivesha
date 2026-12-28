import React from 'react';
import { CALCULATED_METRIC_CATALOG, formatCalculatedMetricDisplay } from '../../../../shared/ventureDisplayHelpers';
import type { BusinessPerformanceData, UniversalSectionEnvelope } from '../universalTypes';
import { ProvenanceBadge, SectionHeader, SectionStatusCard } from './SectionPrimitives';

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

export const BusinessPerformanceSection: React.FC<BusinessPerformanceSectionProps> = ({ section }) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const pos = data.currentPosition;
  const positionRows = [
    { label: 'Cash & Equivalents', field: pos.cashAndEquivalents },
    { label: 'Current Assets', field: pos.currentAssets },
    { label: 'Current Liabilities', field: pos.currentLiabilities },
    { label: 'Total Debt', field: pos.totalDebt },
    { label: 'Shareholders Equity', field: pos.shareholdersEquity },
    { label: 'Working Capital Req.', field: pos.workingCapitalRequirement },
  ].filter((r) => r.field.state !== 'missing');

  const metricEntries = CALCULATED_METRIC_CATALOG.filter(
    (m) => PERF_METRIC_KEYS.has(m.key) && data.calculatedMetrics[m.key]
  );

  return (
    <section id="sec-performance" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Business Performance"
          title="Financial Track Record & Current Position"
          subtitle="Historical results, current balance-sheet disclosures, and backend-computed financial metrics."
          status={status}
          provenance={provenance}
        />

        {status === 'restricted' ? (
          <SectionStatusCard
            status="restricted"
            note="Detailed financial statements and balance sheet disclosures unlock after connection approval."
          />
        ) : status === 'missing' ? (
          <SectionStatusCard status="missing" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {data.periods.length > 0 && (
              <div className="nv-univ-table-wrap">
                <table className="nv-univ-table">
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>Classification</th>
                      <th>Revenue</th>
                      <th>EBITDA</th>
                      <th>Net Profit</th>
                      <th>Operating Cash Flow</th>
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
                          <span>{p.revenue.displayText}</span>
                          {p.revenue.naReason && (
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{p.revenue.naReason}</div>
                          )}
                        </td>
                        <td>{p.ebitda.displayText}</td>
                        <td>{p.netProfit.displayText}</td>
                        <td>{p.operatingCashFlow.displayText}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {data.legacySnapshot && (
              <div className="nv-univ-card mist">
                <div className="nv-univ-card-title">
                  <span>{data.legacySnapshot.label}</span>
                  <span className="nv-status-pill partial">Legacy Snapshot</span>
                </div>
                <div className="nv-univ-kv-list">
                  {data.legacySnapshot.items.map((it) => (
                    <div key={it.label} className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">{it.label}</span>
                      <span className="nv-univ-kv-val">{it.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(positionRows.length > 0 || pos.contingentLiabilitiesNote || pos.debtScheduleRedacted) && (
              <div className="nv-univ-card">
                <div className="nv-univ-card-title">
                  <span>Current Financial Position{pos.asOfDate ? ` (as of ${pos.asOfDate})` : ''}</span>
                </div>
                <div className="nv-univ-kv-list">
                  {positionRows.map((row) => (
                    <div key={row.label} className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">{row.label}</span>
                      <span className="nv-univ-kv-val">
                        <span>{row.field.displayText}</span>
                        <ProvenanceBadge spec={row.field.provenance} />
                      </span>
                    </div>
                  ))}
                  {pos.contingentLiabilitiesNote && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Contingent Liabilities</span>
                      <span className="nv-univ-kv-val">{pos.contingentLiabilitiesNote}</span>
                    </div>
                  )}
                  {pos.debtScheduleRedacted && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Scheduled Debt Repayments</span>
                      <span className="nv-univ-kv-val">Disclosed after connection approval</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {metricEntries.length > 0 && (
              <div className="nv-univ-grid-auto">
                {metricEntries.map((item) => {
                  const disp = formatCalculatedMetricDisplay(data.calculatedMetrics[item.key]);
                  return (
                    <div key={item.key} className="nv-univ-card mist">
                      <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-subtle)' }}>
                        {item.code} · {item.label}
                      </div>
                      <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-main)', marginTop: '4px' }}>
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
          </div>
        )}
      </div>
    </section>
  );
};

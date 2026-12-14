import React, { useState } from 'react';
import {
  CALCULATED_METRIC_CATALOG,
  formatCalculatedMetricDisplay,
} from '../../../../shared/ventureDisplayHelpers';
import type { CalculatedMetricItem } from '../../../../shared/types';
import type { TrustEvidenceAndRisksData, UniversalSectionEnvelope } from '../universalTypes';
import { ProvenanceBadge, SectionStatusCard } from './SectionPrimitives';
import { getRestrictionLabel } from './universalDisplayUtils';

interface TrustEvidenceRisksSectionProps {
  section: UniversalSectionEnvelope<TrustEvidenceAndRisksData>;
  calculatedMetrics?: Record<string, CalculatedMetricItem>;
}

export const TrustEvidenceRisksSection: React.FC<TrustEvidenceRisksSectionProps> = ({
  section,
  calculatedMetrics,
}) => {
  const [filter, setFilter] = useState<'ALL' | 'CHECKED' | 'NEEDS_CHECK'>('ALL');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const { data, status, provenance } = section;
  const legacyRiskItems =
    data.riskRegister.length === 0 && data.legacySnapshot
      ? data.legacySnapshot.items.filter((it) => /risk/i.test(it.label))
      : [];
  const legacyEvidenceItems = data.legacySnapshot
    ? data.legacySnapshot.items.filter((it) => !/risk/i.test(it.label))
    : [];

  const checkedCount = data.diligenceFindings.filter((f) => f.badge.status === 'VERIFIED').length;
  const needsCheckCount = data.diligenceFindings.length - checkedCount;

  const filtered = data.diligenceFindings.filter((item) => {
    if (filter === 'CHECKED') return item.badge.status === 'VERIFIED';
    if (filter === 'NEEDS_CHECK') return item.badge.status !== 'VERIFIED';
    return true;
  });

  const riskCount =
    data.riskRegister.length +
    data.contradictions.length +
    (data.missingInformation.length > 0 ? 1 : 0) +
    legacyRiskItems.length;

  return (
    <section id="sec-evidence" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <div className="nv-ev-risk-grid">
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                  <span className="nv-zone-kicker" style={{ marginBottom: 0 }}>Trust & Diligence Evidence</span>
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
                  {status === 'partial' && <span className="nv-status-pill partial">Some information pending</span>}
                  {status === 'missing' && <span className="nv-status-pill neutral">Not yet provided</span>}
                  {status === 'restricted' && <span className="nv-status-pill neutral">Disclosed post-consent</span>}
                  {provenance.kind !== 'MISSING' && provenance.kind !== 'RESTRICTED' && (
                    <ProvenanceBadge spec={provenance} />
                  )}
                </div>
                <h2 className="nv-story-h2" style={{ fontSize: '21px' }}>
                  Reviewer Checks ({data.diligenceFindings.length})
                </h2>
              </div>

              <div className="nv-filter-row" role="group" aria-label="Filter evidence checks" style={{ marginBottom: 0 }}>
                <button type="button" onClick={() => setFilter('ALL')} className={`nv-filter-chip ${filter === 'ALL' ? 'active' : ''}`}>
                  All ({data.diligenceFindings.length})
                </button>
                <button type="button" onClick={() => setFilter('CHECKED')} className={`nv-filter-chip ${filter === 'CHECKED' ? 'active' : ''}`}>
                  Checked ({checkedCount})
                </button>
                <button type="button" onClick={() => setFilter('NEEDS_CHECK')} className={`nv-filter-chip ${filter === 'NEEDS_CHECK' ? 'active' : ''}`}>
                  Partly / Open ({needsCheckCount})
                </button>
              </div>
            </div>

            <div className="nv-z4-evidence-list">
              {filtered.length > 0 ? (
                filtered.map((ev) => {
                  const isOpen = expandedKey === ev.key;
                  return (
                    <div key={ev.key} className="nv-z4-ev-item">
                      <button
                        type="button"
                        onClick={() => setExpandedKey(isOpen ? null : ev.key)}
                        className="nv-evidence-toggle-btn"
                        aria-expanded={isOpen}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontWeight: 600, color: 'var(--text-main)' }}>
                          <span className={`nv-ev-dot ${ev.badge.tone}`} aria-hidden="true" />
                          <span>{ev.label}</span>
                          <span style={{ fontSize: '11px', color: 'var(--text-subtle)' }}>{isOpen ? '▴' : '▾'}</span>
                        </span>
                        <span
                          className={`nv-status-pill ${ev.badge.tone}`}
                          style={{
                            backgroundColor: ev.badge.bg,
                            color: ev.badge.color,
                            border: `1px solid ${ev.badge.border}`,
                          }}
                        >
                          {ev.badge.pillText}
                        </span>
                      </button>
                      {isOpen && <div className="nv-z4-ev-detail">{ev.badge.text}</div>}
                    </div>
                  );
                })
              ) : (
                <div style={{ padding: '14px 4px', fontSize: '13px', color: 'var(--text-subtle)' }}>
                  No reviewer findings match this filter.
                </div>
              )}
            </div>

            {data.founderEvidenceClaims.length > 0 && (
              <div className="nv-univ-card" style={{ marginTop: '12px' }}>
                <div className="nv-univ-card-title">
                  <span>Founder-submitted evidence ({data.founderEvidenceClaims.length})</span>
                  <span className="nv-status-pill neutral">Founder-reported</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {data.founderEvidenceClaims.map((claim) => {
                    if (claim.redacted) {
                      const restriction = getRestrictionLabel(claim.confidentialityLevel);
                      return (
                        <div key={claim.id} className="nv-evidence-claim-row locked">
                          <div>
                            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#9a3412' }}>
                              {claim.label}
                            </div>
                            <div style={{ fontSize: '11.5px', color: '#9a3412', marginTop: '2px' }}>
                              {claim.note || restriction.note}
                            </div>
                          </div>
                          <span className="nv-status-pill locked">{restriction.pill}</span>
                        </div>
                      );
                    }

                    const metaParts = [
                      claim.section,
                      claim.reportingPeriod,
                      claim.dataClassification,
                      claim.submissionStatus,
                    ].filter(Boolean);
                    const sourceParts = [
                      claim.source ? `Source: ${claim.source}` : null,
                      claim.evidenceRef ? `Ref: ${claim.evidenceRef}` : null,
                    ].filter(Boolean);

                    return (
                      <div key={claim.id} className="nv-evidence-claim-row">
                        <div>
                          <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-main)' }}>
                            {claim.label}
                          </div>
                          {metaParts.length > 0 && (
                            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                              {metaParts.join(' · ')}
                            </div>
                          )}
                          {sourceParts.length > 0 && (
                            <div style={{ fontSize: '11.5px', color: 'var(--text-main)', marginTop: '2px' }}>
                              {sourceParts.join(' · ')}
                            </div>
                          )}
                          {claim.note && (
                            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                              {claim.note}
                            </div>
                          )}
                        </div>
                        <span className="nv-status-pill neutral">{claim.badgeLabel}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {data.entityDetails && (
              <div className="nv-univ-card" style={{ marginTop: '12px' }}>
                <div className="nv-univ-card-title">
                  <span>Entity details</span>
                  <span className="nv-status-pill neutral">Founder-reported</span>
                </div>
                <div className="nv-univ-kv-list">
                  {data.entityDetails.legalEntityType && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Legal Entity Type</span>
                      <span className="nv-univ-kv-val">{data.entityDetails.legalEntityType}</span>
                    </div>
                  )}
                  {data.entityDetails.incorporationYear && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Incorporation Year</span>
                      <span className="nv-univ-kv-val">{data.entityDetails.incorporationYear}</span>
                    </div>
                  )}
                  {data.entityDetails.cinLlpin && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">CIN / LLPIN</span>
                      <span className="nv-univ-kv-val">
                        {data.entityDetails.cinLlpin.state === 'restricted' ? (
                          <span className="nv-status-pill locked">Disclosed post-consent</span>
                        ) : (
                          data.entityDetails.cinLlpin.displayText
                        )}
                      </span>
                    </div>
                  )}
                  {data.entityDetails.gstin && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">GSTIN</span>
                      <span className="nv-univ-kv-val">
                        {data.entityDetails.gstin.state === 'restricted' ? (
                          <span className="nv-status-pill locked">Disclosed post-consent</span>
                        ) : (
                          data.entityDetails.gstin.displayText
                        )}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {calculatedMetrics && Object.keys(calculatedMetrics).length > 0 && (
              <details className="nv-film-accordion" style={{ marginTop: '12px' }}>
                <summary>
                  <span>Backend Financial Calculations (CALC-01 – CALC-14)</span>
                  <span style={{ color: 'var(--accent-blue)' }}>Expand ▾</span>
                </summary>
                <div className="nv-film-acc-body">
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '8px' }}>
                    {CALCULATED_METRIC_CATALOG.map((item) => {
                      const disp = formatCalculatedMetricDisplay(calculatedMetrics[item.key]);
                      return (
                        <div key={item.key} style={{ padding: '8px 10px', borderRadius: '8px', background: '#ffffff', border: '1px solid rgba(15, 23, 42, 0.08)' }}>
                          <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-subtle)' }}>{item.code} · {item.label}</div>
                          <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-main)', marginTop: '2px' }}>{disp.valueText}</div>
                          <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '2px' }}>{disp.statusLabel}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </details>
            )}

            {legacyEvidenceItems.length > 0 && (
              <div className="nv-univ-card mist" style={{ marginTop: '12px' }}>
                <div className="nv-univ-card-title">
                  <span>Founder-reported legacy snapshot</span>
                  <span className="nv-status-pill neutral">Unstructured Summary</span>
                </div>
                <div className="nv-univ-kv-list">
                  {legacyEvidenceItems.map((it) => (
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
          </div>

          {/* MATERIAL RISKS: ALWAYS VISIBLE, NEVER COLLAPSED BY DEFAULT */}
          <div className="nv-risk-alert-panel" aria-label="Material risks and contradictions">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <span className="nv-zone-kicker" style={{ color: '#991b1b', marginBottom: 0 }}>Always Visible</span>
              <span className="nv-status-pill risk">{riskCount} Material Item{riskCount === 1 ? '' : 's'}</span>
            </div>
            <h3 style={{ fontSize: '18px', color: '#7f1d1d', marginBottom: '10px', marginTop: 0 }}>
              Material Risks, Gaps &amp; Legal Disputes
            </h3>

            <ul className="nv-risk-bullets">
              {data.riskRegister.map((rk, i) => (
                <li key={`${rk.category}-${i}`}>
                  <strong>{i + 1}. {rk.category} ({rk.severity}):</strong> {rk.description}
                  {rk.mitigation ? ` — Mitigation: ${rk.mitigation}` : ''}
                </li>
              ))}

              {legacyRiskItems.map((rk) => (
                <li key={rk.label}>
                  <strong>{rk.label}:</strong> {rk.value}
                </li>
              ))}

              {data.missingInformation.length > 0 && (
                <li>
                  <strong>Missing Information:</strong> {data.missingInformation.join(' · ')}
                </li>
              )}

              <li>
                <strong>Legal Disputes:</strong> {data.legalDisputes.pendingLitigationState.label}
                {data.legalDisputes.detailsRedacted
                  ? ' — Disclosed after connection approval.'
                  : data.legalDisputes.details
                    ? ` — ${data.legalDisputes.details}`
                    : ''}
              </li>
            </ul>

            {data.legalDisputes.detailsRedacted && (
              <div style={{ marginTop: '10px' }}>
                <SectionStatusCard
                  status="restricted"
                  note="Specific legal dispute details unlock after connection approval."
                />
              </div>
            )}

            {data.contradictions.map((c, idx) => (
              <div
                key={idx}
                style={{
                  marginTop: '8px',
                  fontSize: '12.5px',
                  color: '#7f1d1d',
                  borderTop: '1px solid rgba(220,38,38,0.16)',
                  paddingTop: '6px',
                }}
              >
                <strong>Contradiction:</strong> {c}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

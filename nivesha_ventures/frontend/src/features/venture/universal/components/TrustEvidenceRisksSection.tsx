import React, { useState } from 'react';
import type { TrustEvidenceAndRisksData, UniversalSectionEnvelope } from '../universalTypes';
import { getRestrictionLabel, FOUNDER_TOLD_US, plainLabel } from './universalDisplayUtils';

interface TrustEvidenceRisksSectionProps {
  section: UniversalSectionEnvelope<TrustEvidenceAndRisksData>;
}

export const TrustEvidenceRisksSection: React.FC<TrustEvidenceRisksSectionProps> = ({
  section,
}) => {
  const [filter, setFilter] = useState<'ALL' | 'CHECKED' | 'NEEDS_CHECK'>('ALL');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const { data } = section;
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

  return (
    <section id="sec-evidence" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <div>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                  <span className="nv-zone-kicker" style={{ marginBottom: 0 }}>Our checks</span>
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
                </div>
                <h2 className="nv-story-h2" style={{ fontSize: '21px' }}>
                  What our team has checked
                </h2>
              </div>

              {data.diligenceFindings.length > 0 && (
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
              )}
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
                  {data.diligenceFindings.length === 0 ? 'Our team has not finished any checks yet.' : 'Nothing here under this filter.'}
                </div>
              )}
            </div>

            {data.founderEvidenceClaims.length > 0 && (
              <div className="nv-univ-card" style={{ marginTop: '12px' }}>
                <div className="nv-univ-card-title">
                  <span>Papers from the founder ({data.founderEvidenceClaims.length})</span>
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
                              {plainLabel(claim.label)}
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
                            {plainLabel(claim.label)}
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
                  <span>Company registration</span>
                  <span className="nv-status-pill neutral">Founder-reported</span>
                </div>
                <div className="nv-univ-kv-list">
                  {data.entityDetails.legalEntityType && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Type of company</span>
                      <span className="nv-univ-kv-val">{data.entityDetails.legalEntityType}</span>
                    </div>
                  )}
                  {data.entityDetails.incorporationYear && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Year started</span>
                      <span className="nv-univ-kv-val">{data.entityDetails.incorporationYear}</span>
                    </div>
                  )}
                  {data.entityDetails.cinLlpin && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">CIN / LLPIN</span>
                      <span className="nv-univ-kv-val">
                        {data.entityDetails.cinLlpin.state === 'restricted' ? (
                          <span className="nv-status-pill locked">Shared after approval</span>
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
                          <span className="nv-status-pill locked">Shared after approval</span>
                        ) : (
                          data.entityDetails.gstin.displayText
                        )}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {legacyEvidenceItems.length > 0 && (
              <div className="nv-univ-card mist" style={{ marginTop: '12px' }}>
                <div className="nv-univ-card-title">
                  <span>{FOUNDER_TOLD_US}</span>
                </div>
                <div className="nv-univ-kv-list">
                  {legacyEvidenceItems.map((it) => (
                    <div key={it.label} className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">{plainLabel(it.label)}</span>
                      <span className="nv-univ-kv-val" style={{ fontWeight: 500, textAlign: 'right' }}>
                        {it.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

import React from 'react';
import type {
  BusinessReadinessData,
  UniversalSectionEnvelope,
} from '../universalTypes';
import { SectionHeader, SectionStatusCard } from './SectionPrimitives';
import { FOUNDER_TOLD_US, plainLabel } from './universalDisplayUtils';

interface BusinessReadinessSectionProps {
  section: UniversalSectionEnvelope<BusinessReadinessData>;
}

export const BusinessReadinessSection: React.FC<BusinessReadinessSectionProps> = ({
  section,
}) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;

  return (
    <section id="sec-readiness" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Readiness"
          title="Permits and steps so far"
          subtitle="Reported by the founder. This is separate from our team's checks."
          status={status}
          provenance={provenance}
        />

        {status === 'restricted' ? (
          <SectionStatusCard status="restricted" />
        ) : status === 'missing' ? (
          <SectionStatusCard status="missing" />
        ) : (
          <div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {data.readinessItems.length > 0 ? (
                <div className="nv-ms-rail" role="list" aria-label="Operational readiness milestones">
                  {data.readinessItems.map((ms, idx) => {
                    const kind =
                      ms.status === 'done'
                        ? 'done'
                        : ms.status === 'in_progress'
                          ? 'current'
                          : 'target';
                    return (
                      <div key={ms.key || idx} className={`nv-ms-card ${kind}`} role="listitem">
                        <span className={`nv-ms-bar ${kind}`} />
                        <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-subtle)', marginBottom: '2px' }}>
                          {String(idx + 1).padStart(2, '0')} · {ms.status.toUpperCase()}
                        </div>
                        <strong style={{ display: 'block', fontSize: '13.5px', color: 'var(--text-main)' }}>
                          {ms.label}
                        </strong>
                        {(ms.evidence_note || ms.target_date) && (
                          <span style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' }}>
                            {ms.evidence_note || `Target: ${ms.target_date}`}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {data.pendingRegulatoryApprovals.length > 0 && (
                <div className="nv-univ-card mist">
                  <h3 className="nv-univ-card-title">Regulatory Approvals & Permits</h3>
                  <div className="nv-univ-kv-list">
                    {data.pendingRegulatoryApprovals.map((ap, idx) => (
                      <div key={`${ap.permit_name}-${idx}`} className="nv-univ-kv-row">
                        <span className="nv-univ-kv-label">
                          <strong>{ap.permit_name}</strong> · {ap.authority}
                        </span>
                        <span className="nv-univ-kv-val">
                          {ap.status}
                          {ap.expected_date ? ` (${ap.expected_date})` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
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
        )}
      </div>
    </section>
  );
};

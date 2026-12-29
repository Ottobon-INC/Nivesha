import React from 'react';
import type {
  BusinessReadinessData,
  GalleryMediaItem,
  UniversalSectionEnvelope,
} from '../universalTypes';
import { SectionHeader, SectionStatusCard } from './SectionPrimitives';

interface BusinessReadinessSectionProps {
  section: UniversalSectionEnvelope<BusinessReadinessData>;
  gallery: GalleryMediaItem[];
}

export const BusinessReadinessSection: React.FC<BusinessReadinessSectionProps> = ({
  section,
  gallery,
}) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const visibleGallery = gallery.slice(0, 6);

  return (
    <section id="sec-readiness" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Business Readiness & Approvals"
          title={
            data.usesGeneralDiligenceFallback
              ? 'General Diligence Checks (Detailed Sector Checklist Pending)'
              : `${data.sectorKey} Operational Milestones & Regulatory Approvals`
          }
          subtitle="Readiness reflects founder-declared operational steps and permits, distinct from reviewer verification."
          status={status}
          provenance={provenance}
          rightSlot={<span className="nv-status-pill neutral">No Aggregate Trust Score</span>}
        />

        {status === 'restricted' ? (
          <SectionStatusCard status="restricted" />
        ) : status === 'missing' ? (
          <SectionStatusCard status="missing" />
        ) : (
          <div className="nv-readiness-layout">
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
              ) : (
                <div className="nv-univ-card mist">
                  <div className="nv-univ-card-title">
                    <span>General Diligence Checks (Detailed Sector Checklist Pending)</span>
                    <span className="nv-status-pill partial">Sector Checklist Pending</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                    Structured sector milestones for {data.sectorKey} have not been itemized yet; see Section 14 for reviewer document checks and open gaps.
                  </p>
                </div>
              )}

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
                    <span>{data.legacySnapshot.label}</span>
                    <span className="nv-status-pill neutral">Unstructured Summary</span>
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
            </div>

            <div className="nv-assets-panel">
              <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-subtle)', marginBottom: '8px' }}>
                {visibleGallery.length > 0
                  ? `Uploaded Visual Assets (${visibleGallery.length} of max 6)`
                  : 'Visual Assets Status'}
              </div>
              {visibleGallery.length > 0 ? (
                <div className="nv-assets-strip">
                  {visibleGallery.map((item, idx) => (
                    <div key={item.url + idx} className="nv-asset-thumb">
                      <img src={item.url} alt={item.caption || `Venture asset ${idx + 1}`} />
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                  No visual assets uploaded on file yet.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

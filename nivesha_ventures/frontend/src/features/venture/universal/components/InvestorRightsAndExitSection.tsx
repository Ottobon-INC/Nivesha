import React from 'react';
import type { InvestorRightsAndExitData, UniversalSectionEnvelope } from '../universalTypes';
import { SectionHeader, SectionStatusCard } from './SectionPrimitives';

interface InvestorRightsAndExitSectionProps {
  section: UniversalSectionEnvelope<InvestorRightsAndExitData>;
}

export const InvestorRightsAndExitSection: React.FC<InvestorRightsAndExitSectionProps> = ({
  section,
}) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;

  return (
    <section id="sec-rights" className="nv-story-band nv-band-mist">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Investor Rights & Exit Path"
          title="Reporting Cadence, Governance Rights & Exit Terms"
          subtitle="Investor update frequency, dispute resolution, and exit conditions disclosed by the founder."
          status={status}
          provenance={provenance}
        />

        {status === 'restricted' && !data.reportingFrequency && !data.proposedExitMechanism ? (
          <SectionStatusCard
            status="restricted"
            note="Exit conditions and governance rights unlock after connection approval."
          />
        ) : status === 'missing' ? (
          <SectionStatusCard status="missing" />
        ) : data.legacySnapshot &&
          !data.reportingFrequency &&
          !data.updateCadence &&
          !data.investorInvolvementPref &&
          !data.disputeResolutionMechanism &&
          !data.proposedExitMechanism &&
          !data.exitConditions.text &&
          !data.exitConditions.redacted ? (
          <div className="nv-univ-card">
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
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="nv-univ-grid-2">
              <div className="nv-univ-card">
                <h3 className="nv-univ-card-title">Reporting & Information Rights</h3>
                <div className="nv-univ-kv-list">
                  {data.reportingFrequency && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Reporting Frequency</span>
                      <span className="nv-univ-kv-val">{data.reportingFrequency}</span>
                    </div>
                  )}
                  {data.updateCadence && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Founder Update Cadence</span>
                      <span className="nv-univ-kv-val">{data.updateCadence}</span>
                    </div>
                  )}
                  {data.investorInvolvementPref && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Investor Involvement</span>
                      <span className="nv-univ-kv-val">{data.investorInvolvementPref}</span>
                    </div>
                  )}
                  {data.disputeResolutionMechanism && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Dispute Resolution</span>
                      <span className="nv-univ-kv-val">{data.disputeResolutionMechanism}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="nv-univ-card">
                <h3 className="nv-univ-card-title">Proposed Exit Path</h3>
                {data.proposedExitMechanism && (
                  <div className="nv-univ-kv-row" style={{ marginBottom: '8px' }}>
                    <span className="nv-univ-kv-label">Exit Mechanism</span>
                    <span className="nv-univ-kv-val">{data.proposedExitMechanism}</span>
                  </div>
                )}
                {data.exitConditions.redacted ? (
                  <SectionStatusCard
                    status="restricted"
                    note="Detailed exit conditions unlock after connection approval."
                  />
                ) : data.exitConditions.text ? (
                  <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                    {data.exitConditions.text}
                  </p>
                ) : (
                  <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                    Detailed exit dependencies not yet provided by the founder.
                  </p>
                )}
              </div>
            </div>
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
        )}
      </div>
    </section>
  );
};

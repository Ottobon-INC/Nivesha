import React from 'react';
import type { FounderAndTeamData, UniversalSectionEnvelope } from '../universalTypes';
import { SectionHeader, SectionStatusCard } from './SectionPrimitives';
import { plainLabel } from './universalDisplayUtils';

interface FounderAndTeamSectionProps {
  section: UniversalSectionEnvelope<FounderAndTeamData>;
  companyName: string;
}

export const FounderAndTeamSection: React.FC<FounderAndTeamSectionProps> = ({
  section,
  companyName,
}) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;

  return (
    <section id="sec-team" className="nv-story-band nv-band-mist">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Founder and team"
          title={data.founderName}
          subtitle={
            data.founderIdentityWithheld
              ? `Name shared once your connection is approved · ${companyName}`
              : `${data.founderTitle || 'Founder / Promoter'} · ${companyName}`
          }
          status={status}
          provenance={provenance}
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="nv-prod-metrics-row" style={{ marginTop: 0 }}>
            {data.industryExperienceYears !== null && data.industryExperienceYears !== undefined && (
              <span className="nv-prod-fact">{data.industryExperienceYears} years in this industry</span>
            )}
            {(data.founderOwnershipPct.redacted || data.founderOwnershipPct.value !== null) && (
              <span className="nv-prod-fact">
                Founder owns:{' '}
                {data.founderOwnershipPct.redacted
                  ? 'shared after approval'
                  : data.founderOwnershipPct.display}
              </span>
            )}
            {data.managementTeam.isSoloOperator !== null && (
              <span className="nv-prod-fact">
                {data.managementTeam.isSoloOperator ? 'Runs it alone' : 'Has a team'}
              </span>
            )}
          </div>

            <div className="nv-univ-card">
              <h3 className="nv-univ-card-title">Past work</h3>
              {data.executionHistory.length > 0 ? (
                <div className="nv-univ-kv-list">
                  {data.executionHistory.map((item, idx) => (
                    <div key={`${item.projectOrBusiness}-${idx}`} className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">
                        <strong>{item.projectOrBusiness}</strong> ({item.role} · {item.period})
                        <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{item.outcomeSummary}</div>
                      </span>
                      <span className="nv-univ-kv-val">
                        {item.outcomeBand || item.resultMetric || 'Reported'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : data.noPriorHistoryReason ? (
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                  {data.noPriorHistoryReason}
                </p>
              ) : data.legacySnapshot ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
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
              ) : (
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                  Still to come from the founder
                </p>
              )}
            </div>

          {data.founderOwnershipPct.redacted && (
            <SectionStatusCard
              status="restricted"
              note="Exact founder ownership percentage unlocks after connection approval."
            />
          )}

          {(data.managementTeam.members.length > 0 || data.successionPlan) && (
            <div className="nv-univ-grid-2">
              {data.managementTeam.members.length > 0 && (
                <div className="nv-univ-card">
                  <h3 className="nv-univ-card-title">Team</h3>
                  <div className="nv-univ-kv-list">
                    {data.managementTeam.members.map((m, idx) => (
                      <div key={`${m.name}-${idx}`} className="nv-univ-kv-row">
                        <span className="nv-univ-kv-label">
                          <strong>{m.name}</strong> · {m.role}
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{m.responsibilities}</div>
                        </span>
                        <span className="nv-univ-kv-val">{m.fullTime ? 'Full-Time' : 'Part-Time'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {data.successionPlan && (
                <div className="nv-univ-card">
                  <h3 className="nv-univ-card-title">If the founder is away</h3>
                  <div className="nv-univ-kv-list">
                    {data.successionPlan.interim_operator && (
                      <div className="nv-univ-kv-row">
                        <span className="nv-univ-kv-label">Interim Operator</span>
                        <span className="nv-univ-kv-val">{data.successionPlan.interim_operator}</span>
                      </div>
                    )}
                    {data.successionPlan.continuity_protocol && (
                      <div className="nv-univ-kv-row">
                        <span className="nv-univ-kv-label">Protocol</span>
                        <span className="nv-univ-kv-val">{data.successionPlan.continuity_protocol}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

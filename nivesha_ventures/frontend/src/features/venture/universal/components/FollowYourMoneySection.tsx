import React from 'react';
import type { FollowYourMoneyData, UniversalSectionEnvelope } from '../universalTypes';
import { ProvenanceBadge, SectionHeader, SectionStatusCard } from './SectionPrimitives';

interface FollowYourMoneySectionProps {
  section: UniversalSectionEnvelope<FollowYourMoneyData>;
}

export const FollowYourMoneySection: React.FC<FollowYourMoneySectionProps> = ({ section }) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const extra = data.additionalCapitalObligations;
  const hasExtra = extra.redacted || typeof extra.hasObligations === 'boolean';
  const allRules: Array<[string, string | null | undefined]> = [
    ['Who gets paid first', data.waterfallRecoveryOrder],
    ['Your place in the order', data.payoutDefinitions.priorityOrder],
    ['What payouts are based on', data.payoutDefinitions.eligiblePoolDefinition],
    ['Costs taken out first', data.payoutDefinitions.permittedDeductions],
    ['First payout expected', data.payoutTimeline.firstPayoutExpected],
    ['Full recovery expected', data.payoutTimeline.fullRecoveryExpected],
    [
      'Only paid if the business is sold',
      typeof data.payoutTimeline.isExitDependent === 'boolean' ? (data.payoutTimeline.isExitDependent ? 'Yes' : 'No') : null,
    ],
  ];
  const rules = allRules.filter(([, value]) => value);

  return (
    <section id="sec-money" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Payout order"
          title="Who gets paid, and when"
          subtitle="Payouts depend on the business earning enough. You may get less, later, or nothing."
          status={status}
          provenance={provenance}
        />

        {status === 'missing' ? (
          <SectionStatusCard status="missing" />
        ) : status === 'restricted' ? (
          <SectionStatusCard status="restricted" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {data.repaymentConflictNote && <div className="nv-univ-amber-note">{data.repaymentConflictNote}</div>}
            <div className={hasExtra && rules.length > 0 ? 'nv-univ-grid-2' : undefined}>
              {rules.length > 0 && (
              <div className="nv-univ-card">
                <h3 className="nv-univ-card-title">Payout rules</h3>
                <div className="nv-univ-kv-list">
                  {rules.map(([label, value]) => (
                    <div key={label} className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">{label}</span>
                      <span className="nv-univ-kv-val" style={{ maxWidth: '65%' }}>
                        {value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              )}

              {hasExtra && (
              <div className="nv-univ-card">
                <h3 className="nv-univ-card-title">Could you be asked for more money?</h3>
                {extra.redacted ? (
                  <SectionStatusCard
                    status="restricted"
                    note="Shared after your connection is approved."
                  />
                ) : (
                  <div className="nv-univ-kv-list">
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Asked for more later?</span>
                      <span className="nv-univ-kv-val">
                        {extra.hasObligations ? 'Yes' : 'No'}
                      </span>
                    </div>
                    {extra.hasObligations && (
                      <>
                        <div className="nv-univ-kv-row">
                          <span className="nv-univ-kv-label">How much</span>
                          <span className="nv-univ-kv-val">
                            <span>{extra.amount.displayText}</span>
                            <ProvenanceBadge spec={extra.amount.provenance} />
                          </span>
                        </div>
                        {extra.obligationDate && (
                          <div className="nv-univ-kv-row">
                            <span className="nv-univ-kv-label">When</span>
                            <span className="nv-univ-kv-val">{extra.obligationDate}</span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

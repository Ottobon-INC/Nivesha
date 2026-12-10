import React, { useEffect, useState } from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { FollowYourMoneyData, UniversalSectionEnvelope } from '../universalTypes';
import { ProvenanceBadge, SectionHeader, SectionStatusCard } from './SectionPrimitives';

interface FollowYourMoneySectionProps {
  section: UniversalSectionEnvelope<FollowYourMoneyData>;
  selectedCapital: number | null;
  capitalTargetDisplay: string;
  calculationEnabled?: boolean;
}

export const FollowYourMoneySection: React.FC<FollowYourMoneySectionProps> = ({
  section,
  selectedCapital,
  capitalTargetDisplay,
  calculationEnabled = false,
}) => {
  const [prefersReduced, setPrefersReduced] = useState<boolean>(() =>
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const hasEnabledSelection = calculationEnabled && selectedCapital !== null;
  const capitalLabel = hasEnabledSelection ? formatINR(selectedCapital) : null;
  const entryBoxValue = capitalLabel ?? 'Investor Capital';
  const entryBoxSub = hasEnabledSelection ? 'Selected for review' : 'Terms pending confirmation';
  const deductionsSummary =
    data.payoutDefinitions.permittedDeductions ||
    data.waterfallRecoveryOrder ||
    'Deductions & payout order per signed agreement';
  const prioritySummary =
    data.payoutDefinitions.priorityOrder ||
    data.waterfallRecoveryOrder ||
    'Exact priority order pending confirmation in definitive agreement';

  return (
    <section id="sec-money" className="nv-story-band nv-band-conduit">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Follow Your Money"
          title={
            capitalLabel
              ? `How ${capitalLabel} Travels From Commitment to Payout`
              : 'How investor capital travels'
          }
          subtitle={data.repaymentConflictNote || prioritySummary}
          status={status}
          provenance={provenance}
        />

        {status === 'missing' ? (
          <SectionStatusCard status="missing" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="nv-conduit-shell">
              <svg
                className="nv-conduit-desktop"
                viewBox="0 0 1000 280"
                role="img"
                aria-label={`Payout rules diagram for ${capitalLabel ?? capitalTargetDisplay} showing capital entry, permitted deductions, and outcome paths`}
              >
                <defs>
                  <marker id="nvUnivArrG" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#16a34a" />
                  </marker>
                  <marker id="nvUnivArrR" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#dc2626" />
                  </marker>
                </defs>

                <line x1="255" y1="20" x2="255" y2="260" stroke="rgba(15,23,42,0.06)" strokeDasharray="4 4" />
                <line x1="505" y1="20" x2="505" y2="260" stroke="rgba(15,23,42,0.06)" strokeDasharray="4 4" />
                <line x1="725" y1="20" x2="725" y2="260" stroke="rgba(15,23,42,0.06)" strokeDasharray="4 4" />

                <text x="135" y="28" textAnchor="middle" fontSize="11" fontWeight="700" fill="#64748b">1. CAPITAL ENTRY</text>
                <text x="380" y="28" textAnchor="middle" fontSize="11" fontWeight="700" fill="#64748b">2. ELIGIBLE POOL</text>
                <text x="615" y="28" textAnchor="middle" fontSize="11" fontWeight="700" fill="#b45309">
                  {data.repaymentConflictNote ? '3. PRIORITY CHECK' : '3. WATERFALL ORDER'}
                </text>
                <text x="855" y="28" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a">4. OUTCOME PATHS</text>

                <path d="M 85 138 L 490 138" className="nv-pipe-base" />
                <path d="M 490 138 L 685 138" stroke="#fde68a" strokeWidth="18" strokeLinecap="round" fill="none" />
                <path d="M 490 138 L 685 138" stroke="#d97706" strokeWidth="4" strokeDasharray="6 6" fill="none" />
                <path d="M 685 138 C 715 138, 720 96, 748 96" className="nv-pipe-base" style={{ strokeWidth: 8 }} />
                <path d="M 685 138 C 715 138, 720 190, 748 190" className="nv-pipe-base" style={{ strokeWidth: 8 }} />

                <path d="M 85 138 L 490 138" className="nv-pipe-flow" />
                <path d="M 685 138 C 715 138, 720 96, 748 96" className="nv-pipe-green" markerEnd="url(#nvUnivArrG)" />
                <path d="M 685 138 C 715 138, 720 190, 748 190" className="nv-pipe-red" markerEnd="url(#nvUnivArrR)" />

                {!prefersReduced && (
                  <circle cx="0" cy="0" r="6" fill="#0066cc">
                    <animateMotion dur="3.6s" repeatCount="indefinite" path="M 85 138 L 490 138 L 685 138" />
                  </circle>
                )}

                <rect x="38" y="102" width="160" height="70" rx="14" fill="#0f172a" />
                <text x="118" y="132" textAnchor="middle" fontSize={capitalLabel ? '17' : '14'} fontWeight="700" fill="#ffffff">
                  {entryBoxValue}
                </text>
                <text x="118" y="152" textAnchor="middle" fontSize="10.5" fill="#94a3b8">
                  {entryBoxSub}
                </text>

                <rect x="295" y="102" width="175" height="70" rx="14" fill="#eff6ff" stroke="#93c5fd" />
                <text x="382" y="128" textAnchor="middle" fontSize="11" fontWeight="700" fill="#1e3a8a">
                  {data.payoutDefinitions.eligiblePoolDefinition ? 'Defined Eligible Pool' : 'Operations & Revenue'}
                </text>
                <text x="382" y="148" textAnchor="middle" fontSize="10" fill="#334155">
                  {data.payoutTimeline.firstPayoutExpected
                    ? `First payout: ${data.payoutTimeline.firstPayoutExpected}`
                    : 'Payout timeline per agreement'}
                </text>

                <polygon points="615,86 672,138 615,190 558,138" fill="#fffbeb" stroke="#d97706" strokeWidth="2.5" />
                <text x="615" y="133" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#92400e">WATERFALL</text>
                <text x="615" y="149" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#b45309">Priority Rules</text>

                <rect x="748" y="60" width="222" height="72" rx="14" fill="#ecfdf5" stroke="#16a34a" strokeWidth="1.8" />
                <text x="859" y="84" textAnchor="middle" fontSize="12" fontWeight="700" fill="#14532d">Potential Recovery</text>
                <text x="859" y="102" textAnchor="middle" fontSize="10.5" fill="#166534">Surplus after prior deductions</text>
                <text x="859" y="118" textAnchor="middle" fontSize="9.5" fill="#15803d">Non-guaranteed · Terms agreed offline</text>

                <rect x="748" y="154" width="222" height="72" rx="14" fill="#fef2f2" stroke="#dc2626" strokeWidth="1.5" />
                <text x="859" y="178" textAnchor="middle" fontSize="12" fontWeight="700" fill="#7f1d1d">Shortfall / Downside</text>
                <text x="859" y="196" textAnchor="middle" fontSize="10.5" fill="#991b1b">Delayed, partial, or zero recovery</text>
                <text x="859" y="212" textAnchor="middle" fontSize="9.5" fill="#b91c1c">Prior claims absorb receipts first</text>
              </svg>

              <div className="nv-conduit-mobile" aria-label="Mobile capital journey steps">
                <div className="nv-cm-step">
                  <div className="nv-cm-rail"><div className="nv-cm-dot">1</div><div className="nv-cm-line" /></div>
                  <div className="nv-cm-body">
                    <strong>
                      {capitalLabel ? `${capitalLabel} Participation Reference` : 'Investor Capital Participation'}
                    </strong>
                    <span>{data.payoutDefinitions.eligiblePoolDefinition || 'Committed capital deployed per agreement'}</span>
                  </div>
                </div>
                <div className="nv-cm-step">
                  <div className="nv-cm-rail"><div className="nv-cm-dot warn">!</div><div className="nv-cm-line" /></div>
                  <div className="nv-cm-body">
                    <strong style={{ color: '#b45309' }}>Priority &amp; Permitted Deductions</strong>
                    <span>{deductionsSummary}</span>
                  </div>
                </div>
                <div className="nv-cm-step">
                  <div className="nv-cm-rail"><div className="nv-cm-dot ok">3</div></div>
                  <div className="nv-cm-body">
                    <strong>Recovery vs. Shortfall</strong>
                    <span>Surplus after prior deductions determines recovery; shortfalls carry partial or total loss risk.</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="nv-univ-grid-2">
              <div className="nv-univ-card">
                <h3 className="nv-univ-card-title">Payout Definitions & Waterfall</h3>
                <div className="nv-univ-kv-list">
                  {data.waterfallRecoveryOrder && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Recovery Order</span>
                      <span className="nv-univ-kv-val" style={{ maxWidth: '65%' }}>{data.waterfallRecoveryOrder}</span>
                    </div>
                  )}
                  {data.payoutDefinitions.eligiblePoolDefinition && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Eligible Pool</span>
                      <span className="nv-univ-kv-val">{data.payoutDefinitions.eligiblePoolDefinition}</span>
                    </div>
                  )}
                  {data.payoutDefinitions.permittedDeductions && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Permitted Deductions</span>
                      <span className="nv-univ-kv-val">{data.payoutDefinitions.permittedDeductions}</span>
                    </div>
                  )}
                  {data.payoutTimeline.firstPayoutExpected && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Expected First Payout</span>
                      <span className="nv-univ-kv-val">{data.payoutTimeline.firstPayoutExpected}</span>
                    </div>
                  )}
                  {typeof data.payoutTimeline.isExitDependent === 'boolean' && (
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Exit-Dependent</span>
                      <span className="nv-univ-kv-val">{data.payoutTimeline.isExitDependent ? 'Yes' : 'No'}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="nv-univ-card">
                <h3 className="nv-univ-card-title">Additional Capital Obligations</h3>
                {data.additionalCapitalObligations.redacted ? (
                  <SectionStatusCard
                    status="restricted"
                    note="Follow-on capital obligation details unlock after connection approval."
                  />
                ) : data.additionalCapitalObligations.hasObligations === null ? (
                  <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                    Not yet provided by the founder
                  </div>
                ) : (
                  <div className="nv-univ-kv-list">
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Obligations Declared</span>
                      <span className="nv-univ-kv-val">
                        {data.additionalCapitalObligations.hasObligations ? 'Yes' : 'None declared'}
                      </span>
                    </div>
                    {data.additionalCapitalObligations.hasObligations && (
                      <>
                        <div className="nv-univ-kv-row">
                          <span className="nv-univ-kv-label">Obligation Amount</span>
                          <span className="nv-univ-kv-val">
                            <span>{data.additionalCapitalObligations.amount.displayText}</span>
                            <ProvenanceBadge spec={data.additionalCapitalObligations.amount.provenance} />
                          </span>
                        </div>
                        {data.additionalCapitalObligations.obligationDate && (
                          <div className="nv-univ-kv-row">
                            <span className="nv-univ-kv-label">Expected Date</span>
                            <span className="nv-univ-kv-val">{data.additionalCapitalObligations.obligationDate}</span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

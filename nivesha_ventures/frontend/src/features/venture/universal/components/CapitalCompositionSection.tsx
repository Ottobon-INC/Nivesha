import React, { useEffect, useRef, useState } from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { CapitalCompositionData, UniversalSectionEnvelope } from '../universalTypes';
import { ProvenanceBadge, SectionHeader, SectionStatusCard } from './SectionPrimitives';

interface CapitalCompositionSectionProps {
  section: UniversalSectionEnvelope<CapitalCompositionData>;
  declaredTotalBudgetINR?: number | null;
}

export const CapitalCompositionSection: React.FC<CapitalCompositionSectionProps> = ({
  section,
  declaredTotalBudgetINR,
}) => {
  const prefersReduced =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [visible, setVisible] = useState(prefersReduced);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (section.status === 'not_applicable' || visible || !ref.current || !('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, [visible, section.status]);

  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const extTarget = data.externalCapitalTarget.value;
  const budgetTotal =
    typeof declaredTotalBudgetINR === 'number' &&
    Number.isFinite(declaredTotalBudgetINR) &&
    extTarget !== null &&
    declaredTotalBudgetINR > extTarget
      ? declaredTotalBudgetINR
      : null;
  const nonExternalBudget = budgetTotal !== null && extTarget !== null ? budgetTotal - extTarget : 0;
  const raisePctOfBudget = budgetTotal && extTarget ? Math.round((extTarget / budgetTotal) * 100) : null;
  const promoterPctOfBudget = raisePctOfBudget !== null ? 100 - raisePctOfBudget : null;

  return (
    <section id="sec-funding" className="nv-story-band nv-band-mist">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Capital Composition & Round Status"
          title="Target Capital, Confirmed Commitments & Funding Gap"
          subtitle="Cash received and signed commitments are tracked separately from non-binding verbal interest. Remaining funding gap comes directly from backend CALC-14."
          status={status}
          provenance={provenance}
        />

        {status === 'missing' ? (
          <SectionStatusCard status="missing" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {budgetTotal !== null && extTarget !== null && raisePctOfBudget !== null && promoterPctOfBudget !== null && (
              <div ref={ref} className="nv-univ-card">
                <div className="nv-univ-card-title">
                  <span>Declared Project Budget vs. External Investor Target</span>
                  <ProvenanceBadge spec={data.externalCapitalTarget.provenance} />
                </div>
                <div
                  className="nv-funding-bar-track"
                  role="img"
                  aria-label="Breakdown between declared promoter/deferred contribution and external raise target"
                >
                  <div className="nv-fb-seg promoter" style={{ width: visible ? `${promoterPctOfBudget}%` : '0%' }}>
                    {formatINR(nonExternalBudget)} Promoter / Other ({promoterPctOfBudget}%)
                  </div>
                  <div className="nv-fb-seg external" style={{ width: visible ? `${raisePctOfBudget}%` : '0%' }}>
                    {formatINR(extTarget)} External Target ({raisePctOfBudget}%)
                  </div>
                </div>
                <div className="nv-funding-notes">
                  <div>
                    <strong style={{ color: 'var(--text-main)' }}>Declared Project Share:</strong> Founder-reported allocation outside this external raise.
                  </div>
                  <div>
                    <strong style={{ color: 'var(--accent-blue)' }}>External Raise Target:</strong> {data.externalCapitalTarget.display} open to investors.
                  </div>
                </div>
              </div>
            )}

            <div className="nv-univ-grid-2">
              <div className="nv-univ-card">
                <h3 className="nv-univ-card-title">Round Capital Breakdown</h3>
                <div className="nv-univ-kv-list">
                  <div className="nv-univ-kv-row">
                    <span className="nv-univ-kv-label">External Capital Target</span>
                    <span className="nv-univ-kv-val">
                      <span>{data.externalCapitalTarget.display}</span>
                      <ProvenanceBadge spec={data.externalCapitalTarget.provenance} />
                    </span>
                  </div>
                  <div className="nv-univ-kv-row">
                    <span className="nv-univ-kv-label">Actual Cash Received</span>
                    <span className="nv-univ-kv-val">
                      <span>{data.cashReceived.displayText}</span>
                      <ProvenanceBadge spec={data.cashReceived.provenance} />
                    </span>
                  </div>
                  <div className="nv-univ-kv-row">
                    <span className="nv-univ-kv-label">Signed Binding Commitments</span>
                    <span className="nv-univ-kv-val">
                      <span>{data.signedCommitments.displayText}</span>
                      <ProvenanceBadge spec={data.signedCommitments.provenance} />
                    </span>
                  </div>
                  <div className="nv-univ-kv-row">
                    <span className="nv-univ-kv-label">Total Secured Capital</span>
                    <span className="nv-univ-kv-val">
                      <span>{data.totalSecuredDeclared.display}</span>
                      <ProvenanceBadge spec={data.totalSecuredDeclared.provenance} />
                    </span>
                  </div>
                </div>
                {data.totalSecuredDeclared.partialDisclosureNote && (
                  <div className="nv-univ-amber-note">{data.totalSecuredDeclared.partialDisclosureNote}</div>
                )}
                {data.totalSecuredDeclared.mixMismatchNote && (
                  <div className="nv-univ-amber-note">{data.totalSecuredDeclared.mixMismatchNote}</div>
                )}
              </div>

              <div className="nv-univ-card">
                <h3 className="nv-univ-card-title">Gap, Minimum Viable & Promoter Stake</h3>
                <div className="nv-univ-kv-list">
                  <div className="nv-univ-kv-row">
                    <span className="nv-univ-kv-label">Remaining Funding Gap (CALC-14)</span>
                    <span className="nv-univ-kv-val">
                      <span>{data.remainingFundingGap.display}</span>
                      <ProvenanceBadge spec={data.remainingFundingGap.provenance} />
                    </span>
                  </div>
                  <div className="nv-univ-kv-row">
                    <span className="nv-univ-kv-label">Minimum Viable Funding</span>
                    <span className="nv-univ-kv-val">
                      <span>{data.minimumViableFunding.displayText}</span>
                      <ProvenanceBadge spec={data.minimumViableFunding.provenance} />
                    </span>
                  </div>
                  <div className="nv-univ-kv-row">
                    <span className="nv-univ-kv-label">Promoter Personal Capital Invested</span>
                    <span className="nv-univ-kv-val">
                      <span>{data.promoterContribution.displayText}</span>
                      <ProvenanceBadge spec={data.promoterContribution.provenance} />
                    </span>
                  </div>
                </div>

                {data.verbalCommitments.display.state !== 'missing' && (
                  <div className="nv-univ-amber-note">
                    <strong>Verbal Interest ({data.verbalCommitments.display.displayText}):</strong>{' '}
                    {data.verbalCommitments.note}
                  </div>
                )}
              </div>
            </div>

            {data.capTable.redacted ? (
              <SectionStatusCard
                status="restricted"
                note="Detailed capitalization table is disclosed after connection approval."
              />
            ) : (
              data.capTable.rows.length > 0 && (
                <div className="nv-univ-card">
                  <h3 className="nv-univ-card-title">Cap Table Snapshot</h3>
                  <div className="nv-univ-kv-list">
                    {data.capTable.rows.map((row, idx) => (
                      <div key={idx} className="nv-univ-kv-row">
                        <span className="nv-univ-kv-label">
                          {String(row.holder_name || row.name || `Shareholder ${idx + 1}`)}
                          {row.role ? ` · ${String(row.role)}` : ''}
                        </span>
                        <span className="nv-univ-kv-val">
                          {row.pre_pct !== undefined ? `${row.pre_pct}%` : String(row.share_pct ?? 'Disclosed')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            )}
          </div>
        )}
      </div>
    </section>
  );
};

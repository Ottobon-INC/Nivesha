import React from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { CapitalCompositionData, UniversalSectionEnvelope } from '../universalTypes';
import { ProvenanceBadge, SectionHeader, SectionStatusCard } from './SectionPrimitives';
import { FOUNDER_TOLD_US, isSplitKnown, plainLabel, SPLIT_NOT_KNOWN } from './universalDisplayUtils';

interface CapitalCompositionSectionProps {
  section: UniversalSectionEnvelope<CapitalCompositionData>;
  declaredTotalBudgetINR?: number | null;
}

export const CapitalCompositionSection: React.FC<CapitalCompositionSectionProps> = ({
  section,
  declaredTotalBudgetINR,
}) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const extTarget = data.externalCapitalTarget.value;
  const budgetTotal =
    typeof declaredTotalBudgetINR === 'number' &&
    Number.isFinite(declaredTotalBudgetINR) &&
    declaredTotalBudgetINR > 0
      ? declaredTotalBudgetINR
      : null;
  const nonExternalBudget =
    budgetTotal !== null && extTarget !== null && budgetTotal > extTarget
      ? budgetTotal - extTarget
      : null;
  const raisePctOfBudget =
    budgetTotal !== null && extTarget !== null && extTarget > 0 && budgetTotal > extTarget
      ? Math.round((extTarget / budgetTotal) * 100)
      : null;
  const promoterPctOfBudget = raisePctOfBudget !== null ? 100 - raisePctOfBudget : null;
  const canDrawBudgetBar =
    budgetTotal !== null &&
    extTarget !== null &&
    nonExternalBudget !== null &&
    nonExternalBudget > 0 &&
    raisePctOfBudget !== null &&
    raisePctOfBudget > 0 &&
    promoterPctOfBudget !== null &&
    promoterPctOfBudget > 0;

  const allRows = [
    { label: 'Raising now', value: data.externalCapitalTarget.display, provenance: data.externalCapitalTarget.provenance },
    { label: 'Money received', value: data.cashReceived.displayText, provenance: data.cashReceived.provenance },
    { label: 'Signed promises, not received yet', value: data.signedCommitments.displayText, provenance: data.signedCommitments.provenance },
    // One total would mix money in the bank with promises, so it is shown only when nothing finer is known
    ...(isSplitKnown(data)
      ? []
      : [{ label: 'Secured, as stated by the founder', value: data.totalSecuredDeclared.display, provenance: data.totalSecuredDeclared.provenance }]),
    { label: 'Still needed', value: data.remainingFundingGap.display, provenance: data.remainingFundingGap.provenance },
    { label: 'Smallest amount needed to start', value: data.minimumViableFunding.displayText, provenance: data.minimumViableFunding.provenance },
    { label: "Founder's own money", value: data.promoterContribution.displayText, provenance: data.promoterContribution.provenance },
  ];
  const rows = allRows.filter((row) => row.provenance.kind !== 'MISSING');

  // The amount being raised is already at the top of the page, so alone it does not need a card
  const hasRoundDetail = rows.length > 1 || (budgetTotal === null && !data.legacySnapshot);

  return (
    <section id="sec-funding" className="nv-story-band nv-band-mist">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Funding round"
          title="How much is raised and what is left"
          subtitle="Money received and signed promises are counted separately from verbal interest."
          status={status}
          provenance={provenance}
        />

        {status === 'missing' ? (
          <SectionStatusCard status="missing" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {budgetTotal !== null && (
              <div className="nv-univ-card">
                <div className="nv-univ-card-title">
                  <span>Total budget and this round</span>
                  <ProvenanceBadge spec={data.externalCapitalTarget.provenance} />
                </div>
                {canDrawBudgetBar ? (
                  <div
                    className="nv-funding-bar-track"
                    role="img"
                    aria-label="Breakdown between declared promoter/deferred contribution and external raise target"
                  >
                    <div className="nv-fb-seg promoter" style={{ width: `${promoterPctOfBudget}%` }}>
                      {formatINR(nonExternalBudget)} From the founder / others ({promoterPctOfBudget}%)
                    </div>
                    <div className="nv-fb-seg external" style={{ width: `${raisePctOfBudget}%` }}>
                      {formatINR(extTarget!)} Raising now ({raisePctOfBudget}%)
                    </div>
                  </div>
                ) : (
                  <div className="nv-univ-kv-list" style={{ marginBottom: '8px' }}>
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Total budget</span>
                      <span className="nv-univ-kv-val">{formatINR(budgetTotal)}</span>
                    </div>
                    <div className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">Raising now</span>
                      <span className="nv-univ-kv-val">{data.externalCapitalTarget.display}</span>
                    </div>
                  </div>
                )}
                <div className="nv-funding-notes">
                  <div>
                    <strong style={{ color: 'var(--text-main)' }}>Total budget:</strong>{' '}
                    {formatINR(budgetTotal)} in total, reported by the founder.
                  </div>
                  <div>
                    <strong style={{ color: 'var(--accent-blue)' }}>Raising now:</strong>{' '}
                    {data.externalCapitalTarget.display} open to investors.
                  </div>
                </div>
              </div>
            )}

            {hasRoundDetail && (
              <div className="nv-univ-card">
                <h3 className="nv-univ-card-title">This round</h3>
                <div className="nv-univ-kv-list">
                  {rows.map((row) => (
                    <div key={row.label} className="nv-univ-kv-row">
                      <span className="nv-univ-kv-label">{row.label}</span>
                      <span className="nv-univ-kv-val">
                        <span>{row.value}</span>
                        <ProvenanceBadge spec={row.provenance} />
                      </span>
                    </div>
                  ))}
                </div>
                {data.totalSecuredDeclared.value !== null && !isSplitKnown(data) && (
                  <div className="nv-univ-amber-note">{SPLIT_NOT_KNOWN}</div>
                )}
                {data.totalSecuredDeclared.partialDisclosureNote && (
                  <div className="nv-univ-amber-note">{data.totalSecuredDeclared.partialDisclosureNote}</div>
                )}
                {data.totalSecuredDeclared.mixMismatchNote && (
                  <div className="nv-univ-amber-note">{data.totalSecuredDeclared.mixMismatchNote}</div>
                )}
                {data.verbalCommitments.display.state !== 'missing' && (
                  <div className="nv-univ-amber-note">
                    <strong>Verbal interest ({data.verbalCommitments.display.displayText}):</strong>{' '}
                    {data.verbalCommitments.note}
                  </div>
                )}
              </div>
            )}

            {data.capTable.redacted ? (
              <SectionStatusCard
                status="restricted"
                note="Who owns the company is shared after your connection is approved."
              />
            ) : (
              data.capTable.rows.length > 0 && (
                <div className="nv-univ-card">
                  <h3 className="nv-univ-card-title">Who owns the company</h3>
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

            {data.legacySnapshot && (
              <div className="nv-univ-card">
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
        )}
      </div>
    </section>
  );
};

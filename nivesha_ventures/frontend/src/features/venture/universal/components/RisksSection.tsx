import React from 'react';
import type { TrustEvidenceAndRisksData, UniversalSectionEnvelope } from '../universalTypes';
import type { Security } from '../story/storyFacts';
import { SecurityPicture } from '../story/StorySections';
import { plainLabel } from './universalDisplayUtils';

interface RisksSectionProps {
  section: UniversalSectionEnvelope<TrustEvidenceAndRisksData>;
  /** Warnings that belong to other parts of the page but must be read up front. */
  warnings: string[];
  /** Parts of the page the founder has not filled in yet. */
  stillToCome: string[];
  security: Security | null;
}

/** Always open on the page: a risk is never folded away. */
export const RisksSection: React.FC<RisksSectionProps> = ({ section, warnings, stillToCome, security }) => {
  const { data } = section;
  const reportedRisks =
    data.riskRegister.length === 0
      ? (data.legacySnapshot?.items ?? []).filter((it) => /risk/i.test(it.label))
      : [];
  const disputes = data.legalDisputes;

  return (
    <section id="sec-risks" className="nv-story-band nv-band-white">
      <div className="nv-univ-wrap">
        <div className="nv-univ-section-head">
          <h2 className="nv-story-h2">What could go wrong</h2>
        </div>

        {security ? (
          <SecurityPicture security={security} />
        ) : (
          <p className="nvs-prose">The founder has not named anything that would protect your money, such as property.</p>
        )}

        <div className="nv-ev-risk-grid nv-risk-grid">
          <div className="nv-risk-alert-panel" aria-label="Risks">
            <h3 className="nv-risk-title">Risks</h3>
            <ul className="nv-risk-bullets">
              <li>
                <strong>You could lose money:</strong> returns are not guaranteed, and you could lose some or all of
                what you put in.
              </li>
              {data.riskRegister.map((rk, i) => (
                <li key={`${rk.category}-${i}`}>
                  <strong>
                    {rk.category} ({rk.severity}):
                  </strong>{' '}
                  {rk.description}
                  {rk.mitigation ? ` How the founder plans to handle it: ${rk.mitigation}` : ''}
                </li>
              ))}
              {reportedRisks.map((rk) => (
                <li key={rk.label}>
                  <strong>{plainLabel(rk.label)}:</strong> {rk.value}
                </li>
              ))}
              {warnings.map((text) => (
                <li key={text}>{text}</li>
              ))}
              {data.contradictions.map((text) => (
                <li key={text}>
                  <strong>Details that do not match:</strong> {text}
                </li>
              ))}
              <li>
                <strong>Legal disputes:</strong> {disputes.pendingLitigationState.state === 'missing'
                  ? 'the founder has not told us yet'
                  : disputes.pendingLitigationState.label}
                {disputes.detailsRedacted
                  ? '. Details are shared after approval.'
                  : disputes.details
                    ? `. ${disputes.details}`
                    : ''}
              </li>
            </ul>
          </div>

          <div className="nv-to-come">
            <h3 className="nv-risk-title">Still to come from the founder</h3>
            {data.missingInformation.length + stillToCome.length > 0 ? (
              <ul className="nv-risk-bullets">
                {data.missingInformation.map((text) => (
                  <li key={text}>{text}</li>
                ))}
                {stillToCome.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            ) : (
              <p>Nothing is listed as missing right now.</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

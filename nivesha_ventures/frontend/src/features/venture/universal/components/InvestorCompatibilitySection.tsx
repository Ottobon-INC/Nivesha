import React from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { InvestorMandate } from '../../../../shared/types';
import type { InvestorCompatibilityData, UniversalSectionEnvelope } from '../universalTypes';
import { plainReason } from './universalDisplayUtils';

interface InvestorCompatibilitySectionProps {
  section: UniversalSectionEnvelope<InvestorCompatibilityData>;
  mandate?: InvestorMandate | null;
  loadingMatch?: boolean;
  /** Missing papers already listed next to the risks, so they are not repeated here. */
  listedElsewhere?: string[];
  isPreview?: boolean;
}

export const InvestorCompatibilitySection: React.FC<InvestorCompatibilitySectionProps> = ({
  section,
  mandate,
  loadingMatch = false,
  listedElsewhere = [],
  isPreview = false,
}) => {
  if (section.status === 'not_applicable') return null;

  const { data } = section;

  if (loadingMatch) {
    return (
      <section id="sec-fit" className="nv-story-band nv-band-fit">
        <div className="nv-univ-wrap">
          <div className="nv-fit-split">
            <div>
              <span className="nv-zone-kicker">Fit</span>
              <h2 className="nv-story-h2">Checking your match...</h2>
            </div>
            <p className="nv-story-sub" style={{ margin: 0 }}>
              Comparing this venture with the preferences you saved.
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (!data.evaluated && !mandate) {
    return (
      <section id="sec-fit" className="nv-story-band nv-band-fit">
        <div className="nv-univ-wrap">
          <div className="nv-fit-split">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                <span className="nv-zone-kicker" style={{ marginBottom: 0 }}>Fit</span>
              </div>
              <h2 className="nv-story-h2">{isPreview ? 'How it fits the investor' : 'Does it fit you?'}</h2>
            </div>
            <p className="nv-story-sub" style={{ margin: 0 }}>
              {isPreview
                ? 'Each investor sees here how your venture fits what they are looking for.'
                : 'Save your investment preferences to see how this venture fits you.'}
            </p>
          </div>
        </div>
      </section>
    );
  }

  const outcomeTone =
    data.outcome === 'POTENTIALLY_SUITABLE' && data.mandatoryMismatches.length === 0
      ? 'verified'
      : data.mandatoryMismatches.length > 0
        ? 'risk'
        : 'partial';

  const ticketRange =
    mandate?.ticket_min && mandate?.ticket_max
      ? `${formatINR(mandate.ticket_min)} – ${formatINR(mandate.ticket_max)}`
      : null;

  return (
    <section id="sec-fit" className="nv-story-band nv-band-fit">
      <div className="nv-univ-wrap">
        <div className="nv-fit-split">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
              <span className="nv-zone-kicker" style={{ marginBottom: 0 }}>
                Your match{mandate?.firm_name ? ` · ${mandate.firm_name}` : ''}
              </span>
              <span className={`nv-status-pill ${outcomeTone}`}>{data.outcomeLabel}</span>
            </div>
            <h2 className="nv-story-h2">How it fits your preferences</h2>
            <p className="nv-story-sub">
              {data.mandatoryMismatches.length > 0
                ? plainReason(data.mandatoryMismatches[0])
                : data.tradeOffs.length > 0
                  ? plainReason(data.tradeOffs[0])
                  : 'Compared with the preferences you saved.'}
            </p>
            {ticketRange && (
              <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text-subtle)' }}>
                Your range: <strong style={{ color: 'var(--text-main)' }}>{ticketRange}</strong>
              </div>
            )}
          </div>

          <div className="nv-fit-checklist">
            {data.reasons.slice(0, 4).map((r, idx) => (
              <div key={`r-${idx}`} className="nv-fit-row">
                <strong>✓ Fits</strong>
                <span>{plainReason(r)}</span>
              </div>
            ))}
            {data.mandatoryMismatches.map((m, idx) => (
              <div key={`m-${idx}`} className="nv-fit-row danger">
                <strong>✕ Does not fit</strong>
                <span>{plainReason(m)}</span>
              </div>
            ))}
            {data.tradeOffs.map((t, idx) => (
              <div key={`t-${idx}`} className="nv-fit-row warn">
                <strong>! Something to weigh</strong>
                <span>{plainReason(t)}</span>
              </div>
            ))}
            {data.missingInformation.filter((text) => !listedElsewhere.includes(text)).slice(0, 2).map((mi, idx) => (
              <div key={`mi-${idx}`} className="nv-fit-row warn">
                <strong>? Not known yet</strong>
                <span>{plainReason(mi)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

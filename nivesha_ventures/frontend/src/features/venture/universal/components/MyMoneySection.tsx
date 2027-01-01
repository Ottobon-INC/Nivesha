import React from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { MyMoneySimulationOutput, UniversalSectionEnvelope } from '../universalTypes';
import { getSelectableParticipationOptions } from '../universalSelection';
import { ProvenanceBadge, SectionStatusCard } from './SectionPrimitives';
import { FOUNDER_TOLD_US, plainLabel } from './universalDisplayUtils';

export const MANDATORY_SIMULATION_DISCLAIMER =
  'Illustration based on the founder’s stated terms. It is not an offer, a commitment or a guaranteed return. The final terms are in the signed agreement.';

interface MyMoneySectionProps {
  section: UniversalSectionEnvelope<MyMoneySimulationOutput>;
  selectedUnits: number | null;
  selectedAmountINR: number | null;
  onSelectUnits: (units: number) => void;
  onSelectAmountINR: (amountINR: number) => void;
}

/** The founder's own summary of the offer reads best at the top of the list. */
const offerFirst = (items: Array<{ label: string; value: string }>) =>
  [...items].sort((a, b) => Number(/proposal summary/i.test(b.label)) - Number(/proposal summary/i.test(a.label)));

export const MyMoneySection: React.FC<MyMoneySectionProps> = ({
  section,
  selectedUnits,
  selectedAmountINR,
  onSelectUnits,
  onSelectAmountINR,
}) => {
  if (section.status === 'not_applicable') return null;

  const { data, status, provenance } = section;
  const { bounds } = data;

  const minINR = bounds.minINR;
  const maxINR = bounds.maxINR;
  const currentINR =
    data.calculationEnabled && selectedAmountINR !== null
      ? selectedAmountINR
      : data.calculationEnabled
        ? bounds.selectedINR
        : null;

  // The amount already shows on the slider, and a note reads better as a sentence than as a figure
  const note = data.summaryLines.find((line) => line.label === 'Schedule Note');
  const figures = data.summaryLines.filter(
    (line) => line !== note && !(data.mode === 'INR_AMOUNT' && data.calculationEnabled && line.label === 'Selected Principal')
  );

  const participationOptions = getSelectableParticipationOptions(bounds, data.calculationEnabled);
  const unitPresets = participationOptions.filter((opt) => opt.kind === 'UNIT' && opt.units !== null);

  return (
    <section id="sec-ticket" className="nv-story-band nv-band-dark-ticket">
      <div className="nv-univ-wrap">
        <div className="nv-univ-section-head">
          <div>
            <span className="nv-dark-kicker">Your amount</span>
            <h2 className="nv-story-h2" style={{ color: '#ffffff' }}>
              {data.calculationEnabled
                ? 'Try an amount'
                : 'What the founder is offering'}
            </h2>
            <p style={{ fontSize: '13.5px', color: '#cbd5e1', marginTop: '4px', maxWidth: '680px' }}>
              {data.calculationEnabled
                ? 'Move the slider to see what the founder\'s terms mean for your amount.'
                : 'You can try amounts here once the founder confirms all the terms.'}
            </p>
          </div>
          <div className="nv-univ-head-badges">
            {status === 'restricted' && <span className="nv-status-pill neutral">Shared after approval</span>}
            {provenance.kind !== 'MISSING' && provenance.kind !== 'RESTRICTED' && (
              <ProvenanceBadge spec={provenance} dark />
            )}
          </div>
        </div>

        {status === 'restricted' ? (
          <SectionStatusCard
            status="restricted"
            dark
            note={data.disabledReason || 'Participation terms unlock after connection approval.'}
          />
        ) : !data.calculationEnabled ? (
          data.mismatchFlag && (
            <div className="nv-univ-disabled-box" role="status">
              {data.mismatchFlag}
            </div>
          )
        ) : (
          <div style={{ marginTop: '14px' }}>
            {data.mode === 'UNITS' && unitPresets.length > 0 && (
              <div className="nv-ticket-pills" role="group" aria-label="Select proposed unit count">
                {unitPresets.map((opt) => {
                  const u = opt.units!;
                  const amt = opt.amountINR;
                  const matchedTier = data.investorBenefits.find(
                    (b) => b.min_investment_inr === amt || b.tier_name.toLowerCase().includes(`${u} unit`)
                  );
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={selectedUnits === u}
                      onClick={() => onSelectUnits(u)}
                      className={`nv-tk-btn ${selectedUnits === u ? 'active' : ''}`}
                    >
                      <strong>{opt.label}</strong>
                      <span>
                        {u} unit{u > 1 ? 's' : ''}
                        {matchedTier ? ` · ${matchedTier.tier_name}` : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {data.mode === 'INR_AMOUNT' && minINR !== null && maxINR !== null && currentINR !== null && (
              <div
                style={{
                  padding: '14px 16px',
                  borderRadius: '14px',
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.14)',
                  marginBottom: '14px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '12px', color: '#cbd5e1', fontWeight: 600 }}>
                    Your amount
                  </span>
                  <strong style={{ fontSize: '18px', color: '#ffffff' }}>{formatINR(currentINR)}</strong>
                </div>
                <input
                  type="range"
                  min={minINR}
                  max={maxINR}
                  step={Math.max(10000, Math.round((maxINR - minINR) / 20))}
                  value={currentINR}
                  onChange={(e) => onSelectAmountINR(Number(e.target.value))}
                  aria-label="Participation amount in INR"
                  className="nv-univ-range-slider"
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#94a3b8' }}>
                  <span>Min: {formatINR(minINR)}</span>
                  <span>Max: {formatINR(maxINR)}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {figures.length > 0 && (
          <div className="nv-univ-summary-grid">
            {figures.map((line) => (
              <div key={line.label} className="nv-univ-summary-cell">
                <span className="nv-tk-out-lbl">{plainLabel(line.label)}</span>
                <span className="nv-tk-out-val" style={{ fontSize: '15px', marginTop: '4px' }}>
                  {line.value}
                </span>
                {line.provenance.kind !== provenance.kind && line.provenance.kind !== 'MISSING' && (
                  <div style={{ marginTop: '6px' }}>
                    <ProvenanceBadge spec={line.provenance} dark />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {note && <p style={{ margin: '12px 0 0', fontSize: '13px', color: '#cbd5e1' }}>{note.value}</p>}

        {data.tranches && data.tranches.length > 0 && (
          <div className="nv-univ-summary-grid">
            {data.tranches.map((tr) => (
              <div key={tr.name} className="nv-univ-summary-cell">
                <span className="nv-tk-out-lbl">
                  {tr.instrumentType}
                  {tr.paymentPriority !== null ? ` · Priority #${tr.paymentPriority}` : ''}
                </span>
                <span className="nv-tk-out-val" style={{ fontSize: '15px', marginTop: '4px' }}>
                  {tr.name} ({tr.weightPct ?? 0}%)
                </span>
                <span className="nv-tk-out-sub">{tr.summary}</span>
              </div>
            ))}
          </div>
        )}

        {data.schedule && data.schedule.length > 0 && (
          <div style={{ marginTop: '16px', overflowX: 'auto' }}>
            <table className="nv-univ-table" style={{ background: 'rgba(255,255,255,0.04)', color: '#f8fafc' }}>
              <thead>
                <tr>
                  <th style={{ background: 'rgba(255,255,255,0.08)', color: '#cbd5e1' }}>Period</th>
                  <th style={{ background: 'rgba(255,255,255,0.08)', color: '#cbd5e1' }}>Principal</th>
                  <th style={{ background: 'rgba(255,255,255,0.08)', color: '#cbd5e1' }}>Interest</th>
                  <th style={{ background: 'rgba(255,255,255,0.08)', color: '#cbd5e1' }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {data.schedule.map((row) => (
                  <tr key={row.periodLabel}>
                    <td>{row.periodLabel}</td>
                    <td>{row.principalINR !== undefined ? formatINR(row.principalINR) : '—'}</td>
                    <td>{row.interestINR !== undefined ? formatINR(row.interestINR) : '—'}</td>
                    <td><strong>{formatINR(row.totalINR)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data.investorBenefits.length > 0 && (
          <div style={{ marginTop: '18px' }}>
            <div className="nv-tk-out-lbl" style={{ marginBottom: '8px' }}>
              Extra benefits by amount
            </div>
            <div className="nv-univ-benefits-row">
              {data.investorBenefits.map((b, idx) => (
                <div key={`${b.tier_name}-${idx}`} className="nv-univ-benefit-card">
                  <strong>{b.tier_name}</strong>
                  {b.min_investment_inr ? (
                    <div style={{ fontSize: '11.5px', color: '#7dd3fc', marginBottom: '3px' }}>
                      Minimum: {formatINR(b.min_investment_inr)}
                    </div>
                  ) : null}
                  <span>{b.benefit_summary}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {data.legacySnapshot && status !== 'restricted' && (
          <div
            style={{
              marginTop: '16px',
              padding: '16px 18px',
              borderRadius: '14px',
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '8px',
                marginBottom: '10px',
              }}
            >
              <strong style={{ fontSize: '14px', color: '#ffffff' }}>{FOUNDER_TOLD_US}</strong>
            </div>
            <div>
              {offerFirst(data.legacySnapshot.items).map((it) => (
                <div key={it.label} className="nv-offer-row">
                  <span>{plainLabel(it.label)}</span>
                  <span>{it.value}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="nv-univ-mymoney-disclaimer" role="note">
          {MANDATORY_SIMULATION_DISCLAIMER}
        </div>
      </div>
    </section>
  );
};

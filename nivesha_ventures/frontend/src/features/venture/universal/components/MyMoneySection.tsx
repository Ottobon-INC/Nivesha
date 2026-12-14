import React from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { MyMoneySimulationOutput, UniversalSectionEnvelope } from '../universalTypes';
import { getSelectableParticipationOptions } from '../universalSelection';
import { ProvenanceBadge, SectionStatusCard } from './SectionPrimitives';

export const MANDATORY_SIMULATION_DISCLAIMER =
  'Illustrative simulation from founder-declared terms — indicative and non-binding. Not an offer, commitment or guaranteed return. Actual terms are agreed offline.';

interface MyMoneySectionProps {
  section: UniversalSectionEnvelope<MyMoneySimulationOutput>;
  selectedUnits: number | null;
  selectedAmountINR: number | null;
  onSelectUnits: (units: number) => void;
  onSelectAmountINR: (amountINR: number) => void;
}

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

  const participationOptions = getSelectableParticipationOptions(bounds, data.calculationEnabled);
  const unitPresets = participationOptions.filter((opt) => opt.kind === 'UNIT' && opt.units !== null);

  return (
    <section id="sec-ticket" className="nv-story-band nv-band-dark-ticket">
      <div className="nv-univ-wrap">
        <div className="nv-univ-section-head">
          <div>
            <span className="nv-dark-kicker">Interactive Participation (&ldquo;My Money&rdquo;)</span>
            <h2 className="nv-story-h2" style={{ color: '#ffffff' }}>
              {data.calculationEnabled
                ? 'Simulate Your Participation Terms'
                : 'Declared Participation Structure & Status'}
            </h2>
            <p style={{ fontSize: '13.5px', color: '#cbd5e1', marginTop: '4px', maxWidth: '680px' }}>
              {data.calculationEnabled
                ? 'Changing your amount synchronises across the sticky navigation, Follow Your Money, Returns, and your Connect enquiry.'
                : 'Simulation calculations stay disabled until all contractual inputs required by this arrangement are confirmed.'}
            </p>
          </div>
          <div className="nv-univ-head-badges">
            {status === 'partial' && <span className="nv-status-pill partial">Some information pending</span>}
            {status === 'missing' && <span className="nv-status-pill neutral">Not yet provided</span>}
            {status === 'restricted' && <span className="nv-status-pill neutral">Disclosed post-consent</span>}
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
          <div className="nv-univ-disabled-box" role="status">
            <div className="nv-univ-disabled-reason">
              {data.disabledReason || 'Terms pending founder disclosure'}
            </div>
            <div style={{ fontSize: '13px', color: '#cbd5e1' }}>
              Interactive return/allocation calculations are paused for this venture so no unconfirmed estimates are presented.
            </div>
            {data.mismatchFlag && (
              <div
                style={{
                  marginTop: '10px',
                  padding: '9px 12px',
                  borderRadius: '10px',
                  background: 'rgba(220, 38, 38, 0.18)',
                  border: '1px solid rgba(252, 165, 165, 0.45)',
                  color: '#fecaca',
                  fontSize: '12.5px',
                }}
              >
                {data.mismatchFlag}
              </div>
            )}
          </div>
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
                    Selected Participation Amount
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

        {data.summaryLines.length > 0 && (
          <div className="nv-univ-summary-grid">
            {data.summaryLines.map((line) => (
              <div key={line.label} className="nv-univ-summary-cell">
                <span className="nv-tk-out-lbl">{line.label}</span>
                <span className="nv-tk-out-val" style={{ fontSize: '15px', marginTop: '4px' }}>
                  {line.value}
                </span>
                <div style={{ marginTop: '6px' }}>
                  <ProvenanceBadge spec={line.provenance} dark />
                </div>
              </div>
            ))}
          </div>
        )}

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
                  <th style={{ background: 'rgba(255,255,255,0.08)', color: '#cbd5e1' }}>Schedule Period</th>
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
              Non-Cash Participation Benefits / Tiers (Founder-reported)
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
              <strong style={{ fontSize: '14px', color: '#ffffff' }}>{data.legacySnapshot.label}</strong>
              <span className="nv-status-pill neutral">Unstructured Terms</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {data.legacySnapshot.items.map((it) => (
                <div
                  key={it.label}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '12px',
                    flexWrap: 'wrap',
                    fontSize: '12.5px',
                    borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                    paddingTop: '6px',
                  }}
                >
                  <span style={{ color: '#94a3b8' }}>{it.label}</span>
                  <span style={{ color: '#f8fafc', fontWeight: 500, textAlign: 'right' }}>{it.value}</span>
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

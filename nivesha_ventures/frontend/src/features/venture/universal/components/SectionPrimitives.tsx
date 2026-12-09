import React from 'react';
import type { ProvenanceBadgeSpec } from '../../../../shared/ventureDisplayHelpers';
import type { SectionStatus } from '../universalTypes';

export const cleanEnumText = (text: string): string =>
  text
    .replace(/FRACTIONAL_EQUITY_UNITS/g, 'Fractional Equity Units')
    .replace(/SECURED_COLLATERAL_DEBT/g, 'Secured Collateral Debt')
    .replace(/GROWTH_EQUITY_WITH_REV_SHARE/g, 'Growth Equity with Rev-Share')
    .replace(/PROJECT_DEVELOPMENT_FINANCING/g, 'Project Development Financing')
    .replace(/EARLY_STAGE_EQUITY/g, 'Early Stage Equity')
    .replace(/PARTIAL_EQUITY_BUYOUT/g, 'Partial Equity Buyout')
    .replace(/ACTIVE_ADVISORY/g, 'Active Advisory')
    .replace(/MONTHLY_CHECK_IN/g, 'Monthly Check-In')
    .replace(/PERIODIC_CHECK_IN/g, 'Periodic Check-In')
    .replace(/1_TO_3_YEARS/g, '1–3 Years')
    .replace(/2_TO_3_YEARS/g, '2–3 Years')
    .replace(/3_TO_5_YEARS/g, '3–5 Years')
    .replace(/_/g, ' ');

/**
 * Parse a display currency string (e.g. "₹3.8 Cr", "₹40 L") solely for visual bar ratios
 * when structured numeric amountINR is null on legacy string-parsed items.
 */
export function parseDisplayAmountINR(raw: string): number {
  const n = parseFloat(raw.replace(/[^0-9.]/g, '')) || 0;
  if (/cr/i.test(raw)) return n * 10000000;
  if (/lakh|l\b/i.test(raw)) return n * 100000;
  return n;
}

interface ProvenanceBadgeProps {
  spec: ProvenanceBadgeSpec;
  dark?: boolean;
}

export const ProvenanceBadge: React.FC<ProvenanceBadgeProps> = ({ spec, dark = false }) => (
  <span
    className={`nv-prov-badge ${dark ? 'dark' : ''}`}
    style={
      dark
        ? undefined
        : {
            backgroundColor: spec.bg,
            color: spec.color,
            border: `1px solid ${spec.border}`,
          }
    }
  >
    {spec.label}
  </span>
);

interface SectionHeaderProps {
  kicker: string;
  title: string;
  subtitle?: string;
  status: SectionStatus;
  provenance: ProvenanceBadgeSpec;
  dark?: boolean;
  rightSlot?: React.ReactNode;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  kicker,
  title,
  subtitle,
  status,
  provenance,
  dark = false,
  rightSlot,
}) => (
  <div className="nv-univ-section-head">
    <div>
      <span className={dark ? 'nv-dark-kicker' : 'nv-zone-kicker'}>{kicker}</span>
      <h2 className="nv-story-h2" style={dark ? { color: '#ffffff' } : undefined}>
        {title}
      </h2>
      {subtitle && (
        <p className="nv-story-sub" style={dark ? { color: '#cbd5e1' } : undefined}>
          {subtitle}
        </p>
      )}
    </div>

    <div className="nv-univ-head-badges">
      {status === 'partial' && (
        <span className="nv-status-pill partial">Some information pending</span>
      )}
      <ProvenanceBadge spec={provenance} dark={dark} />
      {rightSlot}
    </div>
  </div>
);

interface SectionStatusCardProps {
  status: 'missing' | 'restricted';
  dark?: boolean;
  note?: string;
}

export const SectionStatusCard: React.FC<SectionStatusCardProps> = ({
  status,
  dark = false,
  note,
}) => {
  if (status === 'restricted') {
    return (
      <div className={`nv-univ-state-card ${dark ? 'dark-restricted' : 'restricted'}`}>
        <div>
          <strong>Disclosed after connection approval</strong>
          <div style={{ fontSize: '12.5px', marginTop: '3px' }}>
            {note || 'Available after mutual consent and platform reviewer approval.'}
          </div>
        </div>
        <span className="nv-status-pill partial">Post-Consent Gated</span>
      </div>
    );
  }

  return (
    <div className={`nv-univ-state-card ${dark ? 'dark-missing' : 'missing'}`}>
      <span>{note || 'Not yet provided by the founder'}</span>
    </div>
  );
};

import React from 'react';
import type { ProvenanceBadgeSpec } from '../../../../shared/ventureDisplayHelpers';
import type { SectionStatus } from '../universalTypes';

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
  /** Left out where the part is not something the founder reported. */
  provenance?: ProvenanceBadgeSpec;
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
}) => {
  // What is missing is listed once, next to the risks, so only a locked part is marked here
  const isLocked = status === 'restricted';

  const showProvenanceBadge =
    provenance && provenance.kind !== 'MISSING' && provenance.kind !== 'RESTRICTED';

  return (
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
        {isLocked && <span className="nv-status-pill neutral">Shared after approval</span>}
        {showProvenanceBadge && <ProvenanceBadge spec={provenance} dark={dark} />}
        {rightSlot}
      </div>
    </div>
  );
};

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
        <span className="nv-status-pill partial">After approval</span>
      </div>
    );
  }

  return (
    <div className={`nv-univ-state-card ${dark ? 'dark-missing' : 'missing'}`}>
      <span>{note || 'Not yet provided by the founder'}</span>
    </div>
  );
};

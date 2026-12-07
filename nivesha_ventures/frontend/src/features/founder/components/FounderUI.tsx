import React from 'react';

export type FounderStatusTone = 'green' | 'blue' | 'amber' | 'red' | 'neutral';

export const FounderStatusBadge: React.FC<{
  tone?: FounderStatusTone;
  children: React.ReactNode;
}> = ({ tone = 'neutral', children }) => (
  <span className={`nv-fnd-badge nv-fnd-badge--${tone}`}>{children}</span>
);

export const FounderButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'accent' | 'secondary' | 'subtle' | 'danger';
    size?: 'md' | 'sm';
  }
> = ({ variant = 'secondary', size = 'md', className = '', children, ...rest }) => (
  <button
    className={`nv-fnd-btn nv-fnd-btn--${variant}${size === 'sm' ? ' nv-fnd-btn--sm' : ''} ${className}`.trim()}
    {...rest}
  >
    {children}
  </button>
);

export const FounderCard: React.FC<{
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  compact?: boolean;
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ title, subtitle, actions, compact = false, children, style }) => (
  <section
    className={`nv-fnd-card${compact ? ' nv-fnd-card--compact' : ''}`}
    style={style}
  >
    {(title || actions) && (
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '12px',
          flexWrap: 'wrap',
          marginBottom: '14px',
        }}
      >
        <div>
          {title && (
            <h3
              style={{
                margin: 0,
                fontSize: '16px',
                fontWeight: 700,
                color: '#0f172a',
                letterSpacing: '-0.01em',
              }}
            >
              {title}
            </h3>
          )}
          {subtitle && (
            <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: '#475569' }}>
              {subtitle}
            </p>
          )}
        </div>
        {actions && <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>{actions}</div>}
      </div>
    )}
    {children}
  </section>
);

export const FounderKpiTile: React.FC<{
  label: string;
  value: string;
  helper: string;
  tone?: FounderStatusTone;
}> = ({ label, value, helper, tone = 'neutral' }) => {
  const accentColor =
    tone === 'green'
      ? '#15803d'
      : tone === 'blue'
        ? '#1d4ed8'
        : tone === 'amber'
          ? '#b45309'
          : tone === 'red'
            ? '#b91c1c'
            : '#0f172a';
  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '8px',
        padding: '13px 15px',
      }}
    >
      <div
        style={{
          fontSize: '11px',
          fontWeight: 700,
          color: '#64748b',
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontSize: '19px',
          fontWeight: 700,
          color: accentColor,
          marginTop: '4px',
          lineHeight: 1.2,
          wordBreak: 'break-word',
        }}
      >
        {value}
      </div>
      <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '4px' }}>{helper}</div>
    </div>
  );
};

export const FounderNoticeBanner: React.FC<{
  tone?: 'info' | 'warning' | 'danger' | 'success';
  title?: string;
  children: React.ReactNode;
}> = ({ tone = 'info', title, children }) => {
  const palette =
    tone === 'warning'
      ? { bg: '#fffbeb', border: '#fde68a', text: '#92400e' }
      : tone === 'danger'
        ? { bg: '#fef2f2', border: '#fecaca', text: '#991b1b' }
        : tone === 'success'
          ? { bg: '#f0fdf4', border: '#bbf7d0', text: '#166534' }
          : { bg: '#eff6ff', border: '#bfdbfe', text: '#1e40af' };
  return (
    <div
      role="status"
      style={{
        padding: '10px 14px',
        background: palette.bg,
        border: `1px solid ${palette.border}`,
        color: palette.text,
        borderRadius: '8px',
        fontSize: '12.5px',
        lineHeight: 1.5,
      }}
    >
      {title && <strong>{title}: </strong>}
      {children}
    </div>
  );
};

export const FounderAccordionItem: React.FC<{
  numberLabel: string;
  title: string;
  tag?: string;
  badgeText?: string;
  previewText: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({
  numberLabel,
  title,
  tag,
  badgeText,
  previewText,
  expanded,
  onToggle,
  children,
}) => (
  <div className="nv-fnd-accordion">
    <button
      type="button"
      className="nv-fnd-accordion-trigger"
      aria-expanded={expanded}
      onClick={onToggle}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: '#1d4ed8',
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: '4px',
              padding: '1px 6px',
            }}
          >
            {numberLabel}
          </span>
          <strong style={{ fontSize: '14px', color: '#0f172a' }}>{title}</strong>
          {tag && (
            <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 500 }}>{tag}</span>
          )}
          {badgeText && <FounderStatusBadge tone="amber">{badgeText}</FounderStatusBadge>}
        </div>
        {!expanded && (
          <div
            style={{
              marginTop: '4px',
              fontSize: '12.5px',
              color: '#475569',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {previewText}
          </div>
        )}
      </div>
      <span
        style={{
          fontSize: '12px',
          fontWeight: 600,
          color: '#1d4ed8',
          flexShrink: 0,
        }}
      >
        {expanded ? 'Collapse ▴' : 'Expand ▾'}
      </span>
    </button>
    {expanded && (
      <div
        style={{
          padding: '0 16px 16px',
          borderTop: '1px solid #f1f5f9',
          background: '#ffffff',
        }}
      >
        {children}
      </div>
    )}
  </div>
);

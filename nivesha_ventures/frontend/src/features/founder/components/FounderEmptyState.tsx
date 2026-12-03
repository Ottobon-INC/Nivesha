import React from 'react';

interface FounderEmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  sessionNotice?: string;
  isDatabaseDisconnected?: boolean;
}

/**
 * Genuine zero-dummy-data empty state component for DB-independent Founder views.
 */
export const FounderEmptyState: React.FC<FounderEmptyStateProps> = ({
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  sessionNotice,
  isDatabaseDisconnected = false,
}) => {
  return (
    <div
      style={{
        maxWidth: '760px',
        margin: '32px auto',
        padding: '32px 28px',
        backgroundColor: '#ffffff',
        border: '1px solid rgba(15, 23, 42, 0.12)',
        borderRadius: '10px',
        textAlign: 'center',
      }}
    >
      {isDatabaseDisconnected && (
        <div
          style={{
            marginBottom: '16px',
            padding: '10px 14px',
            backgroundColor: '#fffbeb',
            border: '1px solid #f59e0b',
            color: '#92400e',
            fontSize: '12.5px',
            fontWeight: 500,
            borderRadius: '6px',
          }}
        >
          {sessionNotice || 'In-memory session active (database disconnected): entries run live in this browser session and reset on refresh.'}
        </div>
      )}

      <h3
        style={{
          margin: '0 0 10px',
          fontSize: '20px',
          fontWeight: 600,
          color: '#0f172a',
        }}
      >
        {title}
      </h3>

      <p
        style={{
          margin: '0 0 22px',
          fontSize: '14px',
          lineHeight: 1.55,
          color: '#4c5262',
        }}
      >
        {description}
      </p>

      <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', flexWrap: 'wrap' }}>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            style={{
              padding: '10px 22px',
              backgroundColor: '#0f172a',
              color: '#f5f5f7',
              border: 'none',
              borderRadius: '6px',
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {actionLabel}
          </button>
        )}
        {secondaryActionLabel && onSecondaryAction && (
          <button
            type="button"
            onClick={onSecondaryAction}
            style={{
              padding: '10px 22px',
              backgroundColor: '#ffffff',
              color: '#0f172a',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {secondaryActionLabel}
          </button>
        )}
      </div>
    </div>
  );
};

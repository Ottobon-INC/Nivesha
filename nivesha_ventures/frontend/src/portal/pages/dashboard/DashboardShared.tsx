import type { ReactNode } from 'react';
import type { BadgeTone } from '../../utils/formatters';
import type { KeyValueRow } from '../../utils/ventureMapping';

export type DashboardNavKey =
  | 'overview'
  | 'my-venture'
  | 'investor-preview'
  | 'investor-interest'
  | 'conversations'
  | 'meetings'
  | 'updates';

export interface DashboardFocusTarget {
  tab: DashboardNavKey;
  ventureId?: string;
  connectionId?: string;
  investorName?: string;
  meetingId?: string;
  correctionContext?: string;
}

export function BadgePill({ label, tone = 'neutral' }: { label: string; tone?: BadgeTone }) {
  return <span className={`nv-badge nv-badge--${tone}`}>{label}</span>;
}

export function EmptyPanel({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="nv-empty-state">
      <p className="nv-empty-title">{title}</p>
      <p className="nv-empty-msg">{message}</p>
      {action && <div className="nv-empty-action">{action}</div>}
    </div>
  );
}

export function KeyValueRows({ rows }: { rows: KeyValueRow[] }) {
  if (rows.length === 0) return null;
  return (
    <dl className="nv-kv-list">
      {rows.map((row) => (
        <div key={`${row.label}-${row.value}`} className="nv-kv-row">
          <dt className="nv-kv-term">{row.label}</dt>
          <dd className="nv-kv-desc">{row.value || 'Not yet provided'}</dd>
        </div>
      ))}
    </dl>
  );
}

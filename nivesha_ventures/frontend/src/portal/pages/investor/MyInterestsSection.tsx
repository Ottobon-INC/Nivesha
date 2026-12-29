import { useState } from 'react';
import { submitInvestorConnectionConsent } from '../../services/investorDashboardApi';
import type { Connection, VentureDetail } from '../../types/nivesha';
import { formatDateShort, formatINR } from '../../utils/formatters';
import { BadgePill, EmptyPanel } from '../dashboard/DashboardShared';
import {
  connectionStatusMeta,
  isAuthorizedInvestorConnection,
} from './InvestorShared';

interface MyInterestsSectionProps {
  connections: Connection[];
  ventures: VentureDetail[];
  token: string;
  focusedConnectionId?: string | null;
  onClearFocus?: () => void;
  onViewVenture: (ventureId: string) => void;
  onOpenConversation: (connectionId: string) => void;
  onConnectionUpdated: (updated: Connection) => void;
  onExploreVentures: () => void;
}

export function MyInterestsSection({
  connections,
  ventures,
  token,
  focusedConnectionId,
  onClearFocus,
  onViewVenture,
  onOpenConversation,
  onConnectionUpdated,
  onExploreVentures,
}: MyInterestsSectionProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const visibleConnections = focusedConnectionId
    ? connections.filter((c) => c.id === focusedConnectionId)
    : connections;

  const handleWithdraw = async (connectionId: string) => {
    if (busyId) return;
    setBusyId(connectionId);
    setErrorMsg(null);
    try {
      const updated = await submitInvestorConnectionConsent(connectionId, false, token);
      onConnectionUpdated(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to withdraw interest.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="nv-surface">
      {focusedConnectionId && onClearFocus && (
        <div className="nv-surface-head">
          <span className="nv-muted">Filtered view</span>
          <button type="button" className="nv-link-btn" onClick={onClearFocus}>
            Show all ({connections.length})
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="status-banner status-banner--error" style={{ marginBottom: 12 }}>
          {errorMsg}
        </div>
      )}

      {visibleConnections.length === 0 ? (
        <EmptyPanel
          title="No ventures of interest yet"
          message="Browse Explore Ventures and click Express Interest on any opportunity."
          action={
            <button type="button" className="nv-btn-primary" onClick={onExploreVentures}>
              Explore Ventures
            </button>
          }
        />
      ) : (
        <table className="nv-table">
          <thead>
            <tr>
              <th>Venture</th>
              <th>Capital Requirement</th>
              <th>Interest Date</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {visibleConnections.map((conn) => {
              const venture = ventures.find((v) => v.id === conn.venture_id);
              const meta = connectionStatusMeta(conn);
              const authorized = isAuthorizedInvestorConnection(conn);
              const declined = conn.status === 'DECLINED';

              return (
                <tr key={conn.id}>
                  <td><strong>{conn.company_name}</strong></td>
                  <td>{venture ? formatINR(venture.capital_target) : '—'}</td>
                  <td>{formatDateShort(conn.created_at)}</td>
                  <td><BadgePill label={meta.label} tone={meta.tone} /></td>
                  <td>
                    <div className="nv-inline-actions">
                      <button
                        type="button"
                        className="nv-link-btn"
                        onClick={() => onViewVenture(conn.venture_id)}
                      >
                        View Venture
                      </button>
                      {authorized && (
                        <button
                          type="button"
                          className="nv-link-btn"
                          onClick={() => onOpenConversation(conn.id)}
                        >
                          Open Conversation
                        </button>
                      )}
                      {!authorized && !declined && (
                        <button
                          type="button"
                          className="nv-link-btn"
                          disabled={busyId === conn.id}
                          onClick={() => handleWithdraw(conn.id)}
                        >
                          {busyId === conn.id ? 'Updating...' : 'Withdraw'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

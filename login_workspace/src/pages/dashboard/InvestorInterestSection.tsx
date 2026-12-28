import { useState } from 'react';
import { submitFounderConnectionConsent } from '../../services/founderDashboardApi';
import type { Connection } from '../../types/nivesha';
import { formatDateTime } from '../../utils/formatters';
import { BadgePill, EmptyPanel } from './DashboardShared';

interface InvestorInterestSectionProps {
  connections: Connection[];
  token: string;
  focusedConnectionId?: string | null;
  focusedInvestorName?: string | null;
  onClearFocus?: () => void;
  onConnectionUpdated: (updated: Connection) => void;
  onOpenConversation: (connectionId: string) => void;
}

export function InvestorInterestSection({
  connections,
  token,
  focusedConnectionId,
  focusedInvestorName,
  onClearFocus,
  onConnectionUpdated,
  onOpenConversation,
}: InvestorInterestSectionProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const visibleConnections = focusedConnectionId
    ? connections.filter((c) => c.id === focusedConnectionId)
    : focusedInvestorName
    ? connections.filter(
        (c) => c.investor_name.toLowerCase() === focusedInvestorName.toLowerCase(),
      )
    : connections;

  const isFiltered = Boolean(focusedConnectionId || focusedInvestorName);

  const handleConsent = async (connId: string, consent: boolean) => {
    setBusyId(connId);
    setErrorMsg(null);
    try {
      const updated = await submitFounderConnectionConsent(connId, consent, token);
      onConnectionUpdated(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update consent.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="nv-stack">
      <section className="nv-surface">
        <div className="nv-surface-head">
          <h2 className="nv-section-title" style={{ margin: 0 }}>Investor Interest</h2>
          <div className="nv-inline-actions">
            {isFiltered && onClearFocus && (
              <button type="button" className="nv-link-btn" onClick={onClearFocus}>
                Show all ({connections.length})
              </button>
            )}
            <span className="nv-muted">{visibleConnections.length} shown</span>
          </div>
        </div>

        {errorMsg && (
          <div className="status-banner status-banner--error" style={{ marginTop: 12 }}>
            {errorMsg}
          </div>
        )}

        {visibleConnections.length === 0 ? (
          <EmptyPanel
            title={
              focusedInvestorName
                ? `No connection request yet from ${focusedInvestorName}`
                : 'No investor enquiries yet'
            }
            message={
              focusedInvestorName
                ? `${focusedInvestorName} has a match stage entry on this venture, but has not sent a connection inquiry yet.`
                : 'Investor connection requests and authorization statuses will appear here.'
            }
            action={
              isFiltered && onClearFocus ? (
                <button type="button" className="nv-btn-secondary" onClick={onClearFocus}>
                  Show All Inquiries
                </button>
              ) : undefined
            }
          />
        ) : (
          <ul className="nv-flat-list" style={{ marginTop: 14 }}>
            {visibleConnections.map((conn) => {
              const isConnected =
                conn.status === 'CONNECTED' &&
                conn.investor_consent &&
                conn.founder_consent &&
                conn.reviewer_approved;
              const isDeclined = conn.status === 'DECLINED';
              const awaitingFounder = !isDeclined && !conn.founder_consent;
              const awaitingReviewer = !isDeclined && conn.founder_consent && !conn.reviewer_approved;

              return (
                <li key={conn.id} className="nv-flat-row nv-flat-row--block">
                  <div className="nv-surface-head" style={{ marginBottom: 6 }}>
                    <div>
                      <div className="nv-row-primary">
                        {conn.investor_name}
                        {conn.investor_firm ? ` · ${conn.investor_firm}` : ''}
                      </div>
                      <span className="nv-muted">
                        {conn.company_name} · {formatDateTime(conn.created_at)}
                      </span>
                    </div>
                    <BadgePill
                      label={
                        isConnected
                          ? 'Connected'
                          : isDeclined
                          ? 'Declined'
                          : awaitingReviewer
                          ? 'Awaiting Reviewer'
                          : 'Pending Consent'
                      }
                      tone={isConnected ? 'verified' : isDeclined ? 'risk' : 'partial'}
                    />
                  </div>

                  {conn.request_note && <p className="nv-muted">“{conn.request_note}”</p>}

                  <div className="nv-inline-actions" style={{ marginTop: 10 }}>
                    {awaitingFounder && (
                      <>
                        <button
                          type="button"
                          className="nv-btn-primary"
                          disabled={busyId === conn.id}
                          onClick={() => handleConsent(conn.id, true)}
                        >
                          {busyId === conn.id ? 'Saving...' : 'Accept Consent'}
                        </button>
                        <button
                          type="button"
                          className="nv-btn-secondary"
                          disabled={busyId === conn.id}
                          onClick={() => handleConsent(conn.id, false)}
                        >
                          Decline
                        </button>
                      </>
                    )}
                    {isConnected && (
                      <button
                        type="button"
                        className="nv-btn-primary"
                        onClick={() => onOpenConversation(conn.id)}
                      >
                        Open Conversation
                      </button>
                    )}
                    {awaitingReviewer && (
                      <span className="nv-muted">Awaiting Nivesha Reviewer approval before messaging opens.</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

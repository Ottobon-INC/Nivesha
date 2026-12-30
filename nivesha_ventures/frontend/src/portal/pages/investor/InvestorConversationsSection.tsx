import { FormEvent, useEffect, useState } from 'react';
import {
  fetchInvestorConnectionMessages,
  sendInvestorConnectionMessage,
} from '../../services/investorDashboardApi';
import type { Connection, Message, User, VentureDetail } from '../../types/nivesha';
import { formatDateTime } from '../../utils/formatters';
import { BadgePill, EmptyPanel } from '../dashboard/DashboardShared';
import { isAuthorizedInvestorConnection } from './InvestorShared';

interface InvestorConversationsSectionProps {
  connections: Connection[];
  ventures: VentureDetail[];
  unreadMessages: Message[];
  currentUser: User | null;
  token: string;
  initialSelectedConnectionId?: string | null;
  onMessagesRead: (connectionId: string) => void;
}

export function InvestorConversationsSection({
  connections,
  ventures,
  unreadMessages,
  currentUser,
  token,
  initialSelectedConnectionId,
  onMessagesRead,
}: InvestorConversationsSectionProps) {
  const authorizedConnections = connections.filter(isAuthorizedInvestorConnection);

  const [selectedId, setSelectedId] = useState<string | null>(
    () => initialSelectedConnectionId || authorizedConnections[0]?.id || null,
  );
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (
      initialSelectedConnectionId &&
      authorizedConnections.some((c) => c.id === initialSelectedConnectionId)
    ) {
      setSelectedId(initialSelectedConnectionId);
    } else if (!selectedId && authorizedConnections.length > 0) {
      setSelectedId(authorizedConnections[0].id);
    }
  }, [initialSelectedConnectionId, authorizedConnections, selectedId]);

  const activeConnection =
    authorizedConnections.find((c) => c.id === selectedId) || null;

  useEffect(() => {
    if (!activeConnection) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingThread(true);
    setThreadError(null);
    fetchInvestorConnectionMessages(activeConnection.id, token)
      .then((rows) => {
        if (!cancelled) {
          setMessages(rows);
          setLoadingThread(false);
          onMessagesRead(activeConnection.id);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setThreadError(err instanceof Error ? err.message : 'Unable to load messages.');
          setLoadingThread(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeConnection?.id, token, onMessagesRead]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeConnection || !draft.trim() || sending) return;
    setSending(true);
    setThreadError(null);
    try {
      const sent = await sendInvestorConnectionMessage(
        activeConnection.id,
        draft.trim(),
        token,
      );
      setMessages((prev) => [...prev, sent]);
      setDraft('');
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  if (authorizedConnections.length === 0) {
    return (
      <div className="nv-surface">
        <EmptyPanel
          title="No active conversations"
          message="Direct messaging unlocks only after mutual investor consent, founder consent, and Nivesha review approval."
        />
      </div>
    );
  }

  const activeVenture = activeConnection
    ? ventures.find((v) => v.id === activeConnection.venture_id)
    : undefined;
  const activeFounderName = activeVenture?.founder_name || 'Connected Founder';

  return (
    <div className="nv-chat-layout">
      <aside className="nv-surface nv-chat-sidebar" aria-label="Authorized founder conversations">
        <div className="nv-surface-head" style={{ marginBottom: 10 }}>
          <h2 className="nv-section-title" style={{ margin: 0 }}>Connected Founders</h2>
          <span className="nv-muted">{authorizedConnections.length}</span>
        </div>
        <div className="nv-thread-list">
          {authorizedConnections.map((conn) => {
            const unreadForConn = unreadMessages.filter((m) => m.connection_id === conn.id);
            const isSelected = conn.id === activeConnection?.id;
            const venture = ventures.find((v) => v.id === conn.venture_id);
            const founderLabel = venture?.founder_name || conn.company_name;
            const preview =
              isSelected && messages.length > 0
                ? messages[messages.length - 1].content
                : unreadForConn[0]?.content || 'Authorized · Ready to message';

            return (
              <button
                key={conn.id}
                type="button"
                className={`nv-thread-item ${isSelected ? 'is-selected' : ''}`}
                onClick={() => setSelectedId(conn.id)}
              >
                <div className="nv-thread-top">
                  <strong>{founderLabel}</strong>
                  {unreadForConn.length > 0 && (
                    <span className="nv-unread-pill">{unreadForConn.length}</span>
                  )}
                </div>
                <span className="nv-thread-preview">{conn.company_name}</span>
                <span className="nv-thread-preview">{preview}</span>
              </button>
            );
          })}
        </div>
      </aside>

      <section className="nv-surface nv-chat-main">
        {activeConnection && (
          <>
            <header className="nv-chat-header">
              <div>
                <h2 className="nv-section-title" style={{ margin: 0 }}>{activeFounderName}</h2>
                <span className="nv-muted">{activeConnection.company_name}</span>
              </div>
              <BadgePill label="Connected" tone="verified" />
            </header>

            {threadError && (
              <div className="status-banner status-banner--error" style={{ marginBottom: 10 }}>
                {threadError}
              </div>
            )}

            <div className="nv-chat-messages">
              {loadingThread ? (
                <p className="nv-muted">Loading messages...</p>
              ) : messages.length === 0 && threadError ? null : messages.length === 0 ? (
                <p className="nv-muted">No messages exchanged yet. Send an introductory message below.</p>
              ) : (
                messages.map((msg) => {
                  const isMine = currentUser
                    ? msg.sender_id === currentUser.id
                    : msg.sender_role === 'INVESTOR';
                  return (
                    <div
                      key={msg.id}
                      className={`nv-msg-bubble ${isMine ? 'nv-msg-bubble--mine' : 'nv-msg-bubble--peer'}`}
                    >
                      <div className="nv-msg-meta">
                        <strong>{msg.sender_name}</strong>
                        <span>{formatDateTime(msg.timestamp)}</span>
                      </div>
                      <p className="nv-msg-text">{msg.content}</p>
                    </div>
                  );
                })
              )}
            </div>

            <form onSubmit={handleSend} className="nv-chat-composer">
              <input
                type="text"
                className="field-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Write a message to the founder..."
                aria-label="Message content"
              />
              <button
                type="submit"
                className="nv-btn-primary"
                disabled={sending || !draft.trim()}
              >
                {sending ? 'Sending...' : 'Send'}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}

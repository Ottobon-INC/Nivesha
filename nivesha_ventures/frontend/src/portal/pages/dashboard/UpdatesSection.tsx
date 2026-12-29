import type {
  AppointmentRequest,
  Connection,
  MatchCase,
  Message,
  VentureDetail,
} from '../../types/nivesha';
import {
  formatDateTime,
  getPublicationBadge,
  plainStatus,
} from '../../utils/formatters';
import { DashboardFocusTarget, EmptyPanel } from './DashboardShared';

interface UpdatesSectionProps {
  ventures: VentureDetail[];
  connections: Connection[];
  unreadMessages: Message[];
  appointments: AppointmentRequest[];
  matches: MatchCase[];
  onNavigateFocus: (target: DashboardFocusTarget) => void;
}

export function filterDistinctMatchUpdates(matches: MatchCase[]): MatchCase[] {
  const seenMatchKeys = new Set<string>();
  return matches.filter((mc) => {
    // Include mandate_id so two distinct investors matching the same venture are never collapsed
    const key = `${mc.venture_id}|${mc.mandate_id}|${mc.review_stage}|${mc.outcome}`;
    if (seenMatchKeys.has(key)) return false;
    seenMatchKeys.add(key);
    return true;
  });
}

export function UpdatesSection({
  ventures,
  connections,
  unreadMessages,
  appointments,
  matches,
  onNavigateFocus,
}: UpdatesSectionProps) {
  const uniqueMatches = filterDistinctMatchUpdates(matches);

  const events: Array<{
    id: string;
    timestamp: string;
    title: string;
    detail: string;
    focus: DashboardFocusTarget;
  }> = [
    ...ventures.map((v) => ({
      id: `v-${v.id}`,
      timestamp: v.created_at,
      title: `${getPublicationBadge(v.verification_status).label}: ${v.company_name}`,
      detail: `Version v${v.version}`,
      focus: { tab: 'my-venture' as const, ventureId: v.id },
    })),
    ...connections.map((c) => {
      const fullyConnected =
        c.status === 'CONNECTED' &&
        c.investor_consent &&
        c.founder_consent &&
        c.reviewer_approved;
      return {
        id: `c-${c.id}`,
        timestamp: fullyConnected ? c.connected_at || c.created_at : c.created_at,
        title: fullyConnected
          ? `Connection active with ${c.investor_name}`
          : c.status === 'DECLINED'
          ? `Connection declined with ${c.investor_name}`
          : `Interest received from ${c.investor_name}`,
        detail: c.company_name,
        focus: fullyConnected
          ? { tab: 'conversations' as const, ventureId: c.venture_id, connectionId: c.id }
          : { tab: 'investor-interest' as const, ventureId: c.venture_id, connectionId: c.id },
      };
    }),
    ...unreadMessages.map((m) => ({
      id: `m-${m.id}`,
      timestamp: m.timestamp,
      title: `Unread message from ${m.sender_name}`,
      detail: m.content,
      focus: { tab: 'conversations' as const, connectionId: m.connection_id },
    })),
    ...appointments.map((a) => ({
      id: `a-${a.id}`,
      timestamp: a.created_at,
      title: `Meeting ${plainStatus(a.status).toLowerCase()} with ${a.investor_name || 'Investor'}`,
      detail: a.meeting_purpose,
      focus: { tab: 'meetings' as const, ventureId: a.venture_id, meetingId: a.id },
    })),
    ...uniqueMatches.map((mc) => ({
      id: `mc-${mc.id}`,
      timestamp: mc.updated_at || mc.created_at,
      title: `Match ${mc.review_stage.replace(/_/g, ' ').toLowerCase()} (${mc.outcome.replace(/_/g, ' ').toLowerCase()})`,
      detail: [mc.venture_name || mc.venture_id, mc.investor_name].filter(Boolean).join(' · '),
      focus: {
        tab: 'investor-interest' as const,
        ventureId: mc.venture_id,
        investorName: mc.investor_name || undefined,
      },
    })),
  ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return (
    <section className="nv-surface">
      <div className="nv-surface-head">
        <h2 className="nv-section-title" style={{ margin: 0 }}>Updates</h2>
        <span className="nv-muted">{events.length} updates</span>
      </div>

      {events.length === 0 ? (
        <EmptyPanel
          title="No updates yet"
          message="Venture updates, investor inquiries, messages, and meeting changes will appear here."
        />
      ) : (
        <ul className="nv-flat-list" style={{ marginTop: 14 }}>
          {events.map((ev) => (
            <li key={ev.id} className="nv-flat-row">
              <div>
                <div className="nv-row-primary">{ev.title}</div>
                <span className="nv-muted">
                  {ev.detail} · {formatDateTime(ev.timestamp)}
                </span>
              </div>
              <button
                type="button"
                className="nv-link-btn"
                onClick={() => onNavigateFocus(ev.focus)}
              >
                View
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

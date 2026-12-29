import type {
  AppointmentRequest,
  Connection,
  Message,
  VentureDetail,
} from '../../types/nivesha';
import {
  formatDateTime,
  formatINR,
  getPublicationBadge,
  plainStatus,
} from '../../utils/formatters';
import {
  detectVentureCategory,
  extractCanonicalPendingClarifications,
} from '../../utils/ventureMapping';
import { DashboardFocusTarget, DashboardNavKey, KeyValueRows } from './DashboardShared';

interface OverviewSectionProps {
  venture: VentureDetail;
  connections: Connection[];
  unreadMessages: Message[];
  appointments: AppointmentRequest[];
  onNavigate: (tab: DashboardNavKey) => void;
  onNavigateFocus: (target: DashboardFocusTarget) => void;
  onViewVenturePdp: () => void;
}

export function OverviewSection({
  venture,
  connections,
  unreadMessages,
  appointments,
  onNavigate,
  onNavigateFocus,
  onViewVenturePdp,
}: OverviewSectionProps) {
  const pubBadge = getPublicationBadge(venture.verification_status);
  const category = detectVentureCategory(venture);

  const ventureConnections = connections.filter((c) => c.venture_id === venture.id);
  const interestCount = ventureConnections.filter((c) => c.status !== 'DECLINED').length;
  const activeConversationCount = ventureConnections.filter(
    (c) =>
      c.status === 'CONNECTED' &&
      c.investor_consent &&
      c.founder_consent &&
      c.reviewer_approved,
  ).length;
  const upcomingMeetingCount = appointments.filter(
    (a) => a.venture_id === venture.id && a.status === 'CONFIRMED_SIMULATED',
  ).length;

  const pendingActions: Array<{
    id: string;
    text: string;
    focus: DashboardFocusTarget;
  }> = [];

  for (const item of extractCanonicalPendingClarifications(venture)) {
    pendingActions.push({
      id: item.id,
      text:
        item.kind === 'question'
          ? `Clarification question: ${item.text}`
          : `Missing information: ${item.text}`,
      focus: {
        tab: 'my-venture',
        ventureId: venture.id,
        correctionContext: item.text,
      },
    });
  }
  for (const conn of ventureConnections.filter((c) => c.status === 'REQUESTED' && !c.founder_consent)) {
    pendingActions.push({
      id: `c-${conn.id}`,
      text: `Consent requested by ${conn.investor_name}`,
      focus: {
        tab: 'investor-interest',
        ventureId: conn.venture_id,
        connectionId: conn.id,
      },
    });
  }
  for (const appt of appointments.filter((a) => a.venture_id === venture.id && a.status === 'REQUESTED')) {
    pendingActions.push({
      id: `a-${appt.id}`,
      text: `Pending meeting: ${appt.meeting_purpose}`,
      focus: {
        tab: 'meetings',
        ventureId: appt.venture_id,
        meetingId: appt.id,
      },
    });
  }

  const latestUpdates: Array<{
    id: string;
    timestamp: string;
    label: string;
    focus: DashboardFocusTarget;
  }> = [
    {
      id: `v-${venture.id}`,
      timestamp: venture.created_at,
      label: `${pubBadge.label}: ${venture.company_name} (v${venture.version})`,
      focus: { tab: 'my-venture' as const, ventureId: venture.id },
    },
    ...ventureConnections.map((c) => {
      const fullyConnected =
        c.status === 'CONNECTED' &&
        c.investor_consent &&
        c.founder_consent &&
        c.reviewer_approved;
      return {
        id: `u-c-${c.id}`,
        timestamp: fullyConnected ? c.connected_at || c.created_at : c.created_at,
        label: fullyConnected
          ? `Connected with ${c.investor_name}`
          : `Interest from ${c.investor_name} (${c.status.toLowerCase()})`,
        focus: fullyConnected
          ? { tab: 'conversations' as const, ventureId: c.venture_id, connectionId: c.id }
          : { tab: 'investor-interest' as const, ventureId: c.venture_id, connectionId: c.id },
      };
    }),
    ...unreadMessages
      .filter((m) => ventureConnections.some((c) => c.id === m.connection_id))
      .map((m) => ({
        id: `u-m-${m.id}`,
        timestamp: m.timestamp,
        label: `New message from ${m.sender_name}`,
        focus: { tab: 'conversations' as const, connectionId: m.connection_id },
      })),
    ...appointments
      .filter((a) => a.venture_id === venture.id)
      .map((a) => ({
        id: `u-a-${a.id}`,
        timestamp: a.created_at,
        label: `Meeting ${plainStatus(a.status).toLowerCase()} · ${a.investor_name || 'Investor'}`,
        focus: { tab: 'meetings' as const, ventureId: a.venture_id, meetingId: a.id },
      })),
  ]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 5);

  return (
    <div className="nv-stack">
      {/* 1. Venture Summary */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <h2 className="nv-section-title">Venture Summary</h2>
          <button
            type="button"
            className="nv-btn-primary"
            onClick={onViewVenturePdp}
          >
            Preview Venture
          </button>
        </div>

        <KeyValueRows
          rows={[
            { label: 'Venture Name', value: venture.company_name },
            { label: 'Category', value: `${category} (${venture.sector})` },
            { label: 'Current Business Stage', value: venture.stage || 'Not yet provided' },
            { label: 'Funding Requirement', value: formatINR(venture.capital_target) },
            { label: 'Profile Status', value: pubBadge.label },
          ]}
        />
      </section>

      {/* 2. Investor Engagement */}
      <section className="nv-surface">
        <h2 className="nv-section-title">Investor Engagement</h2>
        <div className="nv-metrics-3">
          <button
            type="button"
            className="nv-metric-cell"
            onClick={() => onNavigate('investor-interest')}
          >
            <span className="nv-metric-label">Investor Interests</span>
            <strong className="nv-metric-value">{interestCount}</strong>
          </button>
          <button
            type="button"
            className="nv-metric-cell"
            onClick={() => onNavigate('conversations')}
          >
            <span className="nv-metric-label">Active Conversations</span>
            <strong className="nv-metric-value">{activeConversationCount}</strong>
          </button>
          <button
            type="button"
            className="nv-metric-cell"
            onClick={() => onNavigate('meetings')}
          >
            <span className="nv-metric-label">Upcoming Meetings</span>
            <strong className="nv-metric-value">{upcomingMeetingCount}</strong>
          </button>
        </div>
      </section>

      {/* 3. Recent Activity */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <h2 className="nv-section-title">Recent Activity</h2>
          <button type="button" className="nv-link-btn" onClick={() => onNavigate('updates')}>
            View All
          </button>
        </div>

        <div className="nv-activity-split">
          <div>
            <h3 className="nv-subhead">Latest Updates</h3>
            {latestUpdates.length === 0 ? (
              <p className="nv-muted">No recent updates yet.</p>
            ) : (
              <ul className="nv-flat-list">
                {latestUpdates.map((item) => (
                  <li key={item.id} className="nv-flat-row">
                    <div>
                      <div className="nv-row-primary">{item.label}</div>
                      <span className="nv-muted">{formatDateTime(item.timestamp)}</span>
                    </div>
                    <button
                      type="button"
                      className="nv-link-btn"
                      onClick={() => onNavigateFocus(item.focus)}
                    >
                      Open
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="nv-subhead">Pending Actions</h3>
            {pendingActions.length === 0 ? (
              <p className="nv-muted">No pending actions.</p>
            ) : (
              <ul className="nv-flat-list">
                {pendingActions.map((act) => (
                  <li key={act.id} className="nv-flat-row">
                    <div className="nv-row-primary">{act.text}</div>
                    <button
                      type="button"
                      className="nv-link-btn"
                      onClick={() => onNavigateFocus(act.focus)}
                    >
                      Review
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

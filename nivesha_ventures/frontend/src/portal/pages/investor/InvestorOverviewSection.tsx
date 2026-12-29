import type {
  AppointmentRequest,
  Connection,
  MatchCase,
  RecommendedVentureMatch,
  VentureDetail,
} from '../../types/nivesha';
import { formatINR, humanizeArrangement } from '../../utils/formatters';
import { BadgePill, EmptyPanel } from '../dashboard/DashboardShared';
import {
  InvestorFocusTarget,
  InvestorNavKey,
  isAuthorizedInvestorConnection,
  selectAuthoritativeRecommendedVentures,
} from './InvestorShared';

interface InvestorOverviewSectionProps {
  ventures: VentureDetail[];
  matches: MatchCase[];
  recommendedMatches: RecommendedVentureMatch[];
  preferencesNotSet: boolean;
  connections: Connection[];
  appointments: AppointmentRequest[];
  onNavigate: (tab: InvestorNavKey) => void;
  onNavigateFocus: (target: InvestorFocusTarget) => void;
}

export function InvestorOverviewSection({
  ventures,
  matches,
  recommendedMatches,
  preferencesNotSet,
  connections,
  appointments,
  onNavigate,
  onNavigateFocus,
}: InvestorOverviewSectionProps) {
  const recommendedVentures = selectAuthoritativeRecommendedVentures(
    ventures,
    recommendedMatches,
    matches,
  );

  const interestsCount = connections.filter((c) => c.status !== 'DECLINED').length;
  const activeConversationsCount = connections.filter(isAuthorizedInvestorConnection).length;
  const upcomingMeetings = appointments.filter((a) => a.status === 'CONFIRMED_SIMULATED');

  return (
    <div className="nv-stack">
      {/* Three Summary Cards */}
      <div className="nv-metrics-3">
        <button
          type="button"
          className="nv-metric-cell"
          onClick={() => onNavigate('interests')}
        >
          <span className="nv-metric-label">Ventures of Interest</span>
          <strong className="nv-metric-value">{interestsCount}</strong>
        </button>

        <button
          type="button"
          className="nv-metric-cell"
          onClick={() => onNavigate('conversations')}
        >
          <span className="nv-metric-label">Active Conversations</span>
          <strong className="nv-metric-value">{activeConversationsCount}</strong>
        </button>

        <button
          type="button"
          className="nv-metric-cell"
          onClick={() => onNavigate('meetings')}
        >
          <span className="nv-metric-label">Upcoming Meetings</span>
          <strong className="nv-metric-value">{upcomingMeetings.length}</strong>
        </button>
      </div>

      {/* Authoritative Relevant / Recommended Ventures */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <h2 className="nv-section-title">Relevant Ventures</h2>
          <button type="button" className="nv-link-btn" onClick={() => onNavigate('explore')}>
            View all
          </button>
        </div>

        {recommendedVentures.length === 0 ? (
          <EmptyPanel
            title={preferencesNotSet ? 'Set your preferences first' : 'No matching ventures yet'}
            message={
              preferencesNotSet
                ? 'Tell us what you are looking for, and ventures that fit will appear here.'
                : 'No published ventures satisfy your current Investment Preferences and mandatory constraints. Review your preferences or browse all published ventures.'
            }
            action={
              <div className="nv-inline-actions" style={{ justifyContent: 'center' }}>
                <button
                  type="button"
                  className="nv-btn-secondary"
                  onClick={() => onNavigate('preferences')}
                >
                  {preferencesNotSet ? 'Set Preferences' : 'Review Preferences'}
                </button>
                <button
                  type="button"
                  className="nv-btn-primary"
                  onClick={() => onNavigate('explore')}
                >
                  Browse All Ventures
                </button>
              </div>
            }
          />
        ) : (
          <ul className="nv-flat-list">
            {recommendedVentures.slice(0, 5).map((item) => (
              <li key={item.venture.id} className="nv-flat-row">
                <div>
                  <div className="nv-inline-actions">
                    <span className="nv-row-primary">{item.venture.company_name}</span>
                    <BadgePill
                      label={
                        item.outcome === 'POTENTIALLY_SUITABLE'
                          ? 'Suitable Match'
                          : 'Needs Clarification'
                      }
                      tone={item.outcome === 'POTENTIALLY_SUITABLE' ? 'verified' : 'partial'}
                    />
                  </div>
                  <span className="nv-muted">
                    {item.venture.sector} · {formatINR(item.venture.capital_target)} ·{' '}
                    {humanizeArrangement(item.venture.proposed_arrangement)}
                  </span>
                </div>
                <button
                  type="button"
                  className="nv-link-btn"
                  onClick={() => onNavigateFocus({ tab: 'explore', ventureId: item.venture.id })}
                >
                  View Venture
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Upcoming Meetings — rendered only when records exist */}
      {upcomingMeetings.length > 0 && (
        <section className="nv-surface">
          <div className="nv-surface-head">
            <h2 className="nv-section-title">Upcoming Meetings</h2>
            <button type="button" className="nv-link-btn" onClick={() => onNavigate('meetings')}>
              All meetings
            </button>
          </div>
          <ul className="nv-flat-list">
            {upcomingMeetings.slice(0, 4).map((m) => (
              <li key={m.id} className="nv-flat-row">
                <div>
                  <div className="nv-row-primary">{m.venture_name || m.venture_id}</div>
                  <span className="nv-muted">
                    {(() => {
                      const conn = connections.find((c) => c.venture_id === m.venture_id);
                      return conn && isAuthorizedInvestorConnection(conn)
                        ? m.founder_name || 'Founder'
                        : 'Disclosed post-consent';
                    })()}{' '}
                    ·{' '}
                    {m.preferred_times?.length ? m.preferred_times[0] : 'Confirmed'}
                  </span>
                </div>
                <button
                  type="button"
                  className="nv-link-btn"
                  onClick={() => onNavigateFocus({ tab: 'meetings', meetingId: m.id })}
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

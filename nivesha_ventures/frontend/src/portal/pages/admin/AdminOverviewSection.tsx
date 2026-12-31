import type {
  AccountSummary,
  AdminNavKey,
  DiscoveryMeetingRecord,
  FounderEnquiry,
  InvestorEnquiry,
} from '../../types/admin';
import type {
  AppointmentRequest,
  Connection,
  MatchCase,
  VentureDetail,
} from '../../types/nivesha';
import { formatDateShort, formatINR, getPublicationBadge } from '../../utils/formatters';
import { BadgePill, EmptyPanel } from '../dashboard/DashboardShared';

interface AdminOverviewSectionProps {
  ventures: VentureDetail[];
  matches?: MatchCase[];
  connections: Connection[];
  appointments: AppointmentRequest[];
  /** Null when the list could not be loaded. */
  accounts: AccountSummary[] | null;
  enquiriesFailed: boolean;
  founderEnquiries: FounderEnquiry[];
  investorEnquiries: InvestorEnquiry[];
  discoveryMeetings: DiscoveryMeetingRecord[];
  onNavigate: (nav: AdminNavKey) => void;
  onOpenVenture: (ventureId: string) => void;
}

export function AdminOverviewSection({
  ventures,
  matches = [],
  connections,
  appointments,
  accounts,
  enquiriesFailed,
  founderEnquiries,
  investorEnquiries,
  discoveryMeetings,
  onNavigate,
  onOpenVenture,
}: AdminOverviewSectionProps) {
  const newFounderEnquiries = founderEnquiries.filter((e) => e.status === 'New');
  const newInvestorEnquiries = investorEnquiries.filter((e) => e.status === 'New');
  const undergoingDiligence = ventures.filter(
    (v) => v.verification_status === 'UNDER_REVIEW' || v.verification_status === 'PARTIALLY_VERIFIED',
  );
  const awaitingPublication = ventures.filter(
    (v) => v.verification_status === 'DRAFT' || v.verification_status === 'UNDER_REVIEW',
  );
  const pendingConnections = connections.filter(
    (c) => c.status !== 'DECLINED' && !c.reviewer_approved,
  );
  const pendingMatches = matches.filter(
    (m) => m.review_stage === 'AWAITING_REVIEW' || m.review_stage === 'DRAFT',
  );
  const upcomingFacilitationMeetings = appointments.filter(
    (a) => a.status === 'REQUESTED' || a.status === 'CONFIRMED_SIMULATED',
  );
  const upcomingDiscoveryMeetings = discoveryMeetings.filter((m) => m.status === 'Scheduled');

  return (
    <div className="nv-stack">
      <div className="nv-admin-metrics-row">
        <button type="button" className="nv-metric-cell" onClick={() => onNavigate('accounts')}>
          <span className="nv-metric-label">Accounts</span>
          <strong className="nv-metric-value">{accounts?.length ?? '–'}</strong>
        </button>
        <button type="button" className="nv-metric-cell" onClick={() => onNavigate('founder-enquiries')}>
          <span className="nv-metric-label">New Founder Enquiries</span>
          <strong className="nv-metric-value">{enquiriesFailed ? '–' : newFounderEnquiries.length}</strong>
        </button>
        <button type="button" className="nv-metric-cell" onClick={() => onNavigate('investor-enquiries')}>
          <span className="nv-metric-label">New Investor Enquiries</span>
          <strong className="nv-metric-value">{enquiriesFailed ? '–' : newInvestorEnquiries.length}</strong>
        </button>
        <button type="button" className="nv-metric-cell" onClick={() => onNavigate('ventures')}>
          <span className="nv-metric-label">Total Ventures</span>
          <strong className="nv-metric-value">{ventures.length}</strong>
        </button>
        <button type="button" className="nv-metric-cell" onClick={() => onNavigate('ventures')}>
          <span className="nv-metric-label">Undergoing Diligence</span>
          <strong className="nv-metric-value">{undergoingDiligence.length}</strong>
        </button>
        <button type="button" className="nv-metric-cell" onClick={() => onNavigate('review-publish')}>
          <span className="nv-metric-label">Awaiting Publication</span>
          <strong className="nv-metric-value">{awaitingPublication.length}</strong>
        </button>
        <button type="button" className="nv-metric-cell" onClick={() => onNavigate('connections')}>
          <span className="nv-metric-label">Pending Approvals</span>
          <strong className="nv-metric-value">{pendingConnections.length + pendingMatches.length}</strong>
        </button>
        <button type="button" className="nv-metric-cell" onClick={() => onNavigate('meetings')}>
          <span className="nv-metric-label">Upcoming Meetings</span>
          <strong className="nv-metric-value">
            {upcomingFacilitationMeetings.length + upcomingDiscoveryMeetings.length}
          </strong>
        </button>
      </div>

      {/* Actions Requiring Attention */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <h2 className="nv-section-title">Actions Requiring Attention</h2>
          <button type="button" className="nv-link-btn" onClick={() => onNavigate('connections')}>
            Review Queue
          </button>
        </div>
        {pendingConnections.length === 0 && pendingMatches.length === 0 && newFounderEnquiries.length === 0 ? (
          <EmptyPanel
            title="No urgent blockers"
            message="All connection approvals, match reviews, and new founder enquiries are currently up to date."
          />
        ) : (
          <ul className="nv-flat-list">
            {pendingConnections.map((c) => (
              <li key={c.id} className="nv-flat-row">
                <div>
                  <div className="nv-row-primary">
                    Connection Approval: {c.investor_name} → {c.company_name}
                  </div>
                  <div className="nv-muted">
                    Founder consent: {c.founder_consent ? 'Yes' : 'Pending'} · Reviewer approval:{' '}
                    {c.reviewer_approved ? 'Approved' : 'Pending'}
                  </div>
                </div>
                <button type="button" className="nv-link-btn" onClick={() => onNavigate('connections')}>
                  Open
                </button>
              </li>
            ))}
            {pendingMatches.slice(0, 5).map((m) => (
              <li key={m.id} className="nv-flat-row">
                <div>
                  <div className="nv-row-primary">
                    Match Review: {m.venture_name || m.venture_id}
                  </div>
                  <div className="nv-muted">
                    {m.investor_name || 'Investor'} · Outcome: {m.outcome === 'POTENTIALLY_SUITABLE' ? 'Suitable' : m.outcome === 'UNSUITABLE' ? 'Unsuitable' : 'Needs Info'} · Stage: {m.review_stage === 'AWAITING_REVIEW' ? 'Awaiting Review' : 'Draft'}
                  </div>
                </div>
                <button type="button" className="nv-link-btn" onClick={() => onNavigate('connections')}>
                  Review
                </button>
              </li>
            ))}
            {newFounderEnquiries.map((e) => (
              <li key={e.id} className="nv-flat-row">
                <div>
                  <span className="nv-row-primary">
                    New Founder Enquiry: {e.founderName}{e.ventureName ? ` (${e.ventureName})` : ''}
                  </span>
                  <span className="nv-muted">
                    {e.category ? `${e.category} · ` : ''}Received {formatDateShort(e.receivedDate)}
                  </span>
                </div>
                <button
                  type="button"
                  className="nv-link-btn"
                  onClick={() => onNavigate('founder-enquiries')}
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Pending Reviews */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <h2 className="nv-section-title">Pending Venture Reviews</h2>
          <button type="button" className="nv-link-btn" onClick={() => onNavigate('review-publish')}>
            Open Review &amp; Publish
          </button>
        </div>
        {ventures.filter((v) => v.verification_status !== 'VERIFIED').length === 0 ? (
          <EmptyPanel title="All ventures verified" message="No pending verification items." />
        ) : (
          <ul className="nv-flat-list">
            {ventures
              .filter((v) => v.verification_status !== 'VERIFIED')
              .map((v) => (
                <li key={v.id} className="nv-flat-row">
                  <div>
                    <div className="nv-inline-actions">
                      <span className="nv-row-primary">{v.company_name}</span>
                      <BadgePill
                        label={getPublicationBadge(v.verification_status).label}
                        tone={v.verification_status === 'PARTIALLY_VERIFIED' ? 'partial' : 'locked'}
                      />
                    </div>
                    <span className="nv-muted">
                      {v.founder_name} · {v.sector} · {formatINR(v.capital_target)} ·{' '}
                      {(v.missing_information || []).length} missing item(s)
                    </span>
                  </div>
                  <button
                    type="button"
                    className="nv-link-btn"
                    onClick={() => onOpenVenture(v.id)}
                  >
                    Open Venture
                  </button>
                </li>
              ))}
          </ul>
        )}
      </section>

      {/* Upcoming Meetings */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <h2 className="nv-section-title">Upcoming Meetings</h2>
          <button type="button" className="nv-link-btn" onClick={() => onNavigate('meetings')}>
            Manage Meetings
          </button>
        </div>
        {upcomingFacilitationMeetings.length === 0 && upcomingDiscoveryMeetings.length === 0 ? (
          <EmptyPanel
            title="No upcoming meetings"
            message="Discovery meetings and founder-investor facilitation calls will appear here."
          />
        ) : (
          <ul className="nv-flat-list">
            {upcomingDiscoveryMeetings.map((m) => (
              <li key={m.id} className="nv-flat-row">
                <div>
                  <span className="nv-row-primary">Discovery: {m.ventureName}</span>
                  <span className="nv-muted">
                    {m.founderName} · {m.scheduledAt} · {m.purpose}
                  </span>
                </div>
                <BadgePill label="Discovery" tone="partial" />
              </li>
            ))}
            {upcomingFacilitationMeetings.map((a) => (
              <li key={a.id} className="nv-flat-row">
                <div>
                  <span className="nv-row-primary">
                    Facilitation: {a.venture_name || a.venture_id}
                  </span>
                  <span className="nv-muted">
                    {a.investor_name} &amp; {a.founder_name} ·{' '}
                    {a.preferred_times?.length ? a.preferred_times[0] : 'Time pending'}
                  </span>
                </div>
                <BadgePill
                  label={a.status === 'CONFIRMED_SIMULATED' ? 'Confirmed' : 'Pending'}
                  tone={a.status === 'CONFIRMED_SIMULATED' ? 'verified' : 'partial'}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

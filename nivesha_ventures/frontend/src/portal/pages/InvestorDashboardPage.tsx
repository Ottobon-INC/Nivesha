import { useCallback, useEffect, useState } from 'react';
import {
  fetchInvestorDashboardSnapshot,
  fetchInvestorMatches,
  fetchInvestorVentures,
  fetchRecommendedVentures,
  InvestorDashboardSnapshot,
} from '../services/investorDashboardApi';
import type {
  AppointmentRequest,
  Connection,
  InvestorMandate,
  User,
} from '../types/nivesha';
import { BadgePill, EmptyPanel, LoadFailedPanel } from './dashboard/DashboardShared';
import { ExploreVenturesSection } from './investor/ExploreVenturesSection';
import { PreferenceQuestions } from './investor/PreferenceQuestions';
import { InvestmentPreferencesSection } from './investor/InvestmentPreferencesSection';
import { InvestorConversationsSection } from './investor/InvestorConversationsSection';
import { InvestorMeetingsSection } from './investor/InvestorMeetingsSection';
import { InvestorOverviewSection } from './investor/InvestorOverviewSection';
import {
  InvestorFocusTarget,
  InvestorNavKey,
  isAuthorizedInvestorConnection,
} from './investor/InvestorShared';
import { MyInterestsSection } from './investor/MyInterestsSection';

interface InvestorDashboardPageProps {
  investorUser: User | null;
  accessToken: string | null;
  authMode?: 'backend' | 'demo-local' | null;
  /** True right after creating an account: start with the preferences. */
  isNewAccount?: boolean;
  onSignOut: () => void;
}

const SIDEBAR_ITEMS: Array<{ key: InvestorNavKey; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'preferences', label: 'Investment Preferences' },
  { key: 'explore', label: 'Explore Ventures' },
  { key: 'interests', label: 'My Interests' },
  { key: 'conversations', label: 'Conversations' },
  { key: 'meetings', label: 'Meetings' },
];

function SidebarIcon({ navKey }: { navKey: InvestorNavKey }) {
  const common = {
    width: 15,
    height: 15,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };

  if (navKey === 'overview') {
    return (
      <svg {...common}>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </svg>
    );
  }
  if (navKey === 'preferences') {
    return (
      <svg {...common}>
        <line x1="4" y1="6" x2="20" y2="6" />
        <circle cx="9" cy="6" r="2" />
        <line x1="4" y1="12" x2="20" y2="12" />
        <circle cx="15" cy="12" r="2" />
        <line x1="4" y1="18" x2="20" y2="18" />
        <circle cx="10" cy="18" r="2" />
      </svg>
    );
  }
  if (navKey === 'explore') {
    return (
      <svg {...common}>
        <circle cx="11" cy="11" r="7" />
        <line x1="20" y1="20" x2="16.2" y2="16.2" />
      </svg>
    );
  }
  if (navKey === 'interests') {
    return (
      <svg {...common}>
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
      </svg>
    );
  }
  if (navKey === 'conversations') {
    return (
      <svg {...common}>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  );
}

function readVentureParamFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const val = new URLSearchParams(window.location.search).get('venture');
  return val && val.trim() ? val.trim() : null;
}

function writeVentureParamToLocation(ventureId: string | null) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (ventureId) {
    url.searchParams.set('venture', ventureId);
  } else {
    url.searchParams.delete('venture');
  }
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}

/** What each section cannot be shown without. */
/** Everything a section shows. If one part failed, the section says so instead of showing it as empty. */
const SECTION_NEEDS: Partial<Record<InvestorNavKey, string[]>> = {
  overview: ['ventures', 'matches', 'recommendedMatches', 'connections', 'appointments'],
  preferences: ['mandate'],
  explore: ['ventures', 'matches', 'recommendedMatches', 'connections'],
  interests: ['connections', 'ventures'],
  conversations: ['connections', 'ventures'],
  meetings: ['appointments', 'matches', 'ventures', 'connections'],
};

const MATCH_PARTS = ['matches', 'recommendedMatches'];

export function InvestorDashboardPage({
  investorUser,
  accessToken,
  authMode,
  isNewAccount = false,
  onSignOut,
}: InvestorDashboardPageProps) {
  const initialVentureParam = readVentureParamFromLocation();
  const [activeNav, setActiveNav] = useState<InvestorNavKey>(
    initialVentureParam ? 'explore' : isNewAccount ? 'preferences' : 'overview',
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [questionsOpen, setQuestionsOpen] = useState(false);

  const [focusedVentureId, setFocusedVentureId] = useState<string | null>(initialVentureParam);
  const [focusedConnectionId, setFocusedConnectionId] = useState<string | null>(null);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [focusedMeetingId, setFocusedMeetingId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<InvestorDashboardSnapshot>({
    ventures: [],
    mandate: null,
    investorProfile: null,
    matches: [],
    recommendedMatches: [],
    connections: [],
    unreadMessages: [],
    appointments: [],
    failedParts: [],
    backendReachable: true,
    errorMessage: null,
  });

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    const data = await fetchInvestorDashboardSnapshot(accessToken || '', authMode ?? null);
    setSnapshot(data);
    setLoading(false);
  }, [accessToken, authMode]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const selectFocusedVenture = useCallback((ventureId: string | null) => {
    setFocusedVentureId(ventureId);
    writeVentureParamToLocation(ventureId);
  }, []);

  const handleNavigate = (tab: InvestorNavKey) => {
    selectFocusedVenture(null);
    setFocusedConnectionId(null);
    setFocusedMeetingId(null);
    setQuestionsOpen(false);
    setActiveNav(tab);
    setMobileNavOpen(false);
  };

  const handleNavigateFocus = (target: InvestorFocusTarget) => {
    selectFocusedVenture(target.tab === 'explore' ? target.ventureId ?? null : null);
    setFocusedConnectionId(target.tab === 'interests' ? target.connectionId ?? null : null);
    setFocusedMeetingId(target.tab === 'meetings' ? target.meetingId ?? null : null);
    if (target.tab === 'conversations' && target.connectionId) {
      setSelectedConversationId(target.connectionId);
    }
    setActiveNav(target.tab);
    setMobileNavOpen(false);
  };

  const handleMandateUpdated = async (updated: InvestorMandate) => {
    setSnapshot((prev) => ({ ...prev, mandate: updated, preferencesNotSet: false }));
    if (!accessToken) return;
    try {
      const [recommended, matches] = await Promise.all([
        fetchRecommendedVentures(accessToken),
        fetchInvestorMatches(accessToken),
      ]);
      setSnapshot((prev) => ({
        ...prev,
        recommendedMatches: recommended,
        matches,
        failedParts: prev.failedParts.filter((part) => !MATCH_PARTS.includes(part)),
      }));
    } catch {
      // The preferences are saved, but the matches on screen belong to the old ones: ask for a reload instead
      setSnapshot((prev) => ({ ...prev, failedParts: [...new Set([...prev.failedParts, ...MATCH_PARTS])] }));
    }
  };

  const handleConnectionUpsert = (conn: Connection) => {
    setSnapshot((prev) => {
      const exists = prev.connections.some((c) => c.id === conn.id);
      return {
        ...prev,
        connections: exists
          ? prev.connections.map((c) => (c.id === conn.id ? conn : c))
          : [conn, ...prev.connections],
      };
    });
    if (accessToken && (conn.status === 'DECLINED' || conn.status === 'CONNECTED')) {
      fetchInvestorVentures(accessToken)
        .then((ventures) => {
          setSnapshot((prev) => ({ ...prev, ventures }));
        })
        .catch(() => {
          // The list may still name a founder this investor may no longer see, so it is not kept after a refusal
          if (conn.status !== 'DECLINED') return;
          setSnapshot((prev) => ({
            ...prev,
            ventures: [],
            failedParts: [...prev.failedParts.filter((part) => part !== 'ventures'), 'ventures'],
            errorMessage: 'The ventures could not be refreshed. Please try again.',
          }));
        });
    }
  };

  const handleAccessRefused = useCallback((ventureId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      ventures: prev.ventures.filter((v) => v.id !== ventureId),
      recommendedMatches: prev.recommendedMatches.filter((r) => r.venture_id !== ventureId),
    }));
  }, []);

  const handleOpenConversation = (connectionId: string) => {
    setSelectedConversationId(connectionId);
    setActiveNav('conversations');
    setMobileNavOpen(false);
  };

  const handleViewVenture = (ventureId: string) => {
    selectFocusedVenture(ventureId);
    setActiveNav('explore');
    setMobileNavOpen(false);
  };

  const handleMessagesRead = useCallback((connectionId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      unreadMessages: prev.unreadMessages.filter((m) => m.connection_id !== connectionId),
    }));
  }, []);

  const handleAppointmentCreated = (created: AppointmentRequest, matchCaseId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      appointments: [created, ...prev.appointments],
      matches: prev.matches.map((m) =>
        m.id === matchCaseId ? { ...m, review_stage: 'APPOINTMENT_REQUESTED' } : m,
      ),
    }));
  };

  if (!investorUser || !accessToken) {
    return (
      <div className="dashboard-shell">
        <div className="nv-surface">
          <EmptyPanel
            title="Investor sign-in required"
            message="Please sign in through the Investor Login portal to continue."
            action={
              <button type="button" className="nv-btn-primary" onClick={onSignOut}>
                Go to Investor Login
              </button>
            }
          />
        </div>
      </div>
    );
  }

  const unreadCount = snapshot.unreadMessages.length;
  const pendingInterestsCount = snapshot.connections.filter(
    (c) => !isAuthorizedInvestorConnection(c) && c.status !== 'DECLINED',
  ).length;

  return (
    <div className="nv-app-frame">
      {mobileNavOpen && (
        <div
          className="nv-sidebar-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Compact Left Sidebar */}
      <aside className={`nv-sidebar nv-inv-sidebar ${mobileNavOpen ? 'is-open' : ''}`} aria-label="Investor Navigation">
        <div className="nv-sidebar-brand">
          <span className="nv-brand-name">Nivesha Ventures</span>
        </div>

        <nav className="nv-nav-list">
          {SIDEBAR_ITEMS.map((item) => {
            const countBadge =
              item.key === 'conversations' && unreadCount > 0
                ? unreadCount
                : item.key === 'interests' && pendingInterestsCount > 0
                ? pendingInterestsCount
                : null;

            return (
              <button
                key={item.key}
                type="button"
                className={`nv-nav-item ${activeNav === item.key ? 'is-active' : ''}`}
                aria-current={activeNav === item.key ? 'page' : undefined}
                onClick={() => handleNavigate(item.key)}
              >
                <span className="nv-nav-item-inner">
                  <SidebarIcon navKey={item.key} />
                  <span>{item.label}</span>
                </span>
                {countBadge !== null && <span className="nv-nav-count">{countBadge}</span>}
              </button>
            );
          })}
        </nav>

        <div className="nv-sidebar-foot">
          <div className="nv-sidebar-user">
            <strong className="nv-list-title">{investorUser.full_name}</strong>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="nv-main-column">
        <header className="nv-topbar nv-inv-topbar">
          <div className="nv-topbar-left">
            <button
              type="button"
              className="nv-menu-toggle"
              aria-label="Open menu"
              onClick={() => setMobileNavOpen(true)}
            >
              Menu
            </button>
            <h1 className="nv-topbar-title">
              {SIDEBAR_ITEMS.find((i) => i.key === activeNav)?.label}
            </h1>
          </div>

          <div className="nv-topbar-right">
            <button
              type="button"
              className="nv-btn-secondary"
              onClick={loadSnapshot}
              disabled={loading}
            >
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>

            <div className="nv-account-wrap">
              <button
                type="button"
                className="nv-account-btn"
                aria-expanded={accountMenuOpen}
                onClick={() => setAccountMenuOpen((o) => !o)}
              >
                <span className="nv-avatar-circle">
                  {investorUser.full_name.slice(0, 1).toUpperCase()}
                </span>
                <span className="nv-account-name">{investorUser.full_name}</span>
              </button>

              {accountMenuOpen && (
                <div className="nv-account-menu" role="menu">
                  <div className="nv-account-menu-head">
                    <strong>{investorUser.full_name}</strong>
                    <span>{investorUser.email}</span>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className="nv-account-menu-item"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setProfileModalOpen(true);
                    }}
                  >
                    Profile
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="nv-account-menu-item nv-account-menu-item--danger"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onSignOut();
                    }}
                  >
                    Log Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className={activeNav === 'explore' && focusedVentureId ? 'nv-workspace-pdp' : 'nv-workspace-content'}>
          {snapshot.errorMessage && (
            <div className="status-banner status-banner--error" style={{ marginBottom: 16 }}>
              {snapshot.errorMessage}
            </div>
          )}

          {loading ? (
            <div className="nv-surface">
              <p className="nv-muted">Loading...</p>
            </div>
          ) : (SECTION_NEEDS[activeNav] ?? []).some((part) => snapshot.failedParts.includes(part)) ? (
            <LoadFailedPanel onRetry={() => void loadSnapshot()} />
          ) : (
            <>
              {activeNav === 'overview' && (
                <InvestorOverviewSection
                  ventures={snapshot.ventures}
                  matches={snapshot.matches}
                  recommendedMatches={snapshot.recommendedMatches}
                  preferencesNotSet={Boolean(snapshot.preferencesNotSet)}
                  connections={snapshot.connections}
                  appointments={snapshot.appointments}
                  onNavigate={handleNavigate}
                  onNavigateFocus={handleNavigateFocus}
                />
              )}

              {activeNav === 'preferences' && questionsOpen && (
                <PreferenceQuestions
                  investor={investorUser}
                  token={accessToken}
                  onClose={() => setQuestionsOpen(false)}
                  onSaved={() => {
                    handleNavigate('explore');
                    void loadSnapshot();
                  }}
                />
              )}

              {activeNav === 'preferences' && !questionsOpen && (
                <InvestmentPreferencesSection
                  mandate={snapshot.mandate}
                  preferencesNotSet={Boolean(snapshot.preferencesNotSet)}
                  defaultFirmName={investorUser.firm_or_company || investorUser.full_name}
                  token={accessToken}
                  onMandateUpdated={handleMandateUpdated}
                  onOpenQuestions={() => {
                    setQuestionsOpen(true);
                    window.scrollTo({ top: 0 });
                  }}
                />
              )}

              {activeNav === 'explore' && (
                <ExploreVenturesSection
                  ventures={snapshot.ventures}
                  matches={snapshot.matches}
                  recommendedMatches={snapshot.recommendedMatches}
                  preferencesNotSet={Boolean(snapshot.preferencesNotSet)}
                  mandate={snapshot.mandate}
                  connections={snapshot.connections}
                  currentUser={investorUser}
                  token={accessToken}
                  onOpenMeetings={() => handleNavigate('meetings')}
                  focusedVentureId={focusedVentureId}
                  onSelectVenture={selectFocusedVenture}
                  onConnectionCreated={handleConnectionUpsert}
                  onAccessRefused={handleAccessRefused}
                  onOpenConversation={handleOpenConversation}
                />
              )}

              {activeNav === 'interests' && (
                <MyInterestsSection
                  connections={snapshot.connections}
                  ventures={snapshot.ventures}
                  token={accessToken}
                  focusedConnectionId={focusedConnectionId}
                  onClearFocus={() => setFocusedConnectionId(null)}
                  onViewVenture={handleViewVenture}
                  onOpenConversation={handleOpenConversation}
                  onConnectionUpdated={handleConnectionUpsert}
                  onExploreVentures={() => handleNavigate('explore')}
                />
              )}

              {activeNav === 'conversations' && (
                <InvestorConversationsSection
                  connections={snapshot.connections}
                  ventures={snapshot.ventures}
                  unreadMessages={snapshot.unreadMessages}
                  currentUser={investorUser}
                  token={accessToken}
                  initialSelectedConnectionId={selectedConversationId}
                  onMessagesRead={handleMessagesRead}
                />
              )}

              {activeNav === 'meetings' && (
                <InvestorMeetingsSection
                  appointments={snapshot.appointments}
                  matches={snapshot.matches}
                  ventures={snapshot.ventures}
                  connections={snapshot.connections}
                  token={accessToken}
                  focusedMeetingId={focusedMeetingId}
                  onClearFocus={() => setFocusedMeetingId(null)}
                  onViewVenture={handleViewVenture}
                  onAppointmentCreated={handleAppointmentCreated}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Investor Account Modal */}
      {profileModalOpen && (
        <div className="nv-modal-backdrop" onClick={() => setProfileModalOpen(false)}>
          <div
            className="nv-modal-card"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Investor Profile"
          >
            <div className="nv-surface-head">
              <h2 className="nv-section-title" style={{ margin: 0 }}>Account</h2>
              <button
                type="button"
                className="nv-btn-secondary"
                onClick={() => setProfileModalOpen(false)}
              >
                Close
              </button>
            </div>
            <dl className="nv-kv-list" style={{ marginTop: 12 }}>
              <div className="nv-kv-row">
                <dt className="nv-kv-term">Name</dt>
                <dd className="nv-kv-desc">{investorUser.full_name}</dd>
              </div>
              <div className="nv-kv-row">
                <dt className="nv-kv-term">Email</dt>
                <dd className="nv-kv-desc">{investorUser.email}</dd>
              </div>
              <div className="nv-kv-row">
                <dt className="nv-kv-term">Firm</dt>
                <dd className="nv-kv-desc">
                  {snapshot.mandate?.firm_name ||
                    investorUser.firm_or_company ||
                    (snapshot.failedParts.includes('mandate') ? 'Could not be loaded' : 'Not specified')}
                </dd>
              </div>
            </dl>
            <div style={{ marginTop: 16 }}>
              <BadgePill
                label={authMode === 'backend' ? 'Connected to Nivesha Backend' : 'Offline Fallback'}
                tone={authMode === 'backend' ? 'verified' : 'partial'}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

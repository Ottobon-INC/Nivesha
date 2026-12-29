import { useCallback, useEffect, useState } from 'react';
import { FounderClarificationsSection } from './dashboard/FounderClarificationsSection';
import { PortalVenturePage } from '../components/PortalVenturePage';
import { fetchFounderDashboardSnapshot, FounderDashboardSnapshot } from '../services/founderDashboardApi';
import type { Connection, User, VentureDetail } from '../types/nivesha';
import { canFounderEdit } from '../utils/ventureDetails';
import { getPublicationBadge } from '../utils/formatters';
import { ConversationsSection } from './dashboard/ConversationsSection';
import { BadgePill, DashboardFocusTarget, DashboardNavKey, EmptyPanel, LoadFailedPanel } from './dashboard/DashboardShared';
import { InvestorInterestSection } from './dashboard/InvestorInterestSection';
import { VentureDetailsForm } from './dashboard/VentureDetailsForm';
import { InvestorPreviewSection } from './dashboard/InvestorPreviewSection';
import { MeetingsSection } from './dashboard/MeetingsSection';
import { MyVentureSection } from './dashboard/MyVentureSection';
import { OverviewSection } from './dashboard/OverviewSection';
import { UpdatesSection } from './dashboard/UpdatesSection';

interface FounderDashboardPageProps {
  founderUser: User | null;
  accessToken: string | null;
  authMode?: 'backend' | 'demo-local' | null;
  onSignOut: () => void;
}

const SIDEBAR_ITEMS: Array<{ key: DashboardNavKey; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'my-venture', label: 'My Venture' },
  { key: 'investor-preview', label: 'Investor Preview' },
  { key: 'investor-interest', label: 'Investor Interest' },
  { key: 'conversations', label: 'Conversations' },
  { key: 'meetings', label: 'Meetings' },
  { key: 'updates', label: 'Updates' },
];

/** What each section cannot be shown without. */
const SECTION_NEEDS: Partial<Record<DashboardNavKey, string[]>> = {
  overview: ['ventures', 'connections', 'unreadMessages', 'appointments'],
  'my-venture': ['ventures'],
  'investor-preview': ['ventures'],
  'investor-interest': ['connections'],
  conversations: ['connections'],
  meetings: ['appointments'],
  updates: ['ventures', 'connections', 'unreadMessages', 'appointments', 'matches'],
};

export function FounderDashboardPage({
  founderUser,
  accessToken,
  authMode,
  onSignOut,
}: FounderDashboardPageProps) {
  const [activeNav, setActiveNav] = useState<DashboardNavKey>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [selectedVentureId, setSelectedVentureId] = useState<string | null>(null);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [focusedConnectionId, setFocusedConnectionId] = useState<string | null>(null);
  const [focusedInvestorName, setFocusedInvestorName] = useState<string | null>(null);
  const [focusedMeetingId, setFocusedMeetingId] = useState<string | null>(null);
  const [correctionContext, setCorrectionContext] = useState<string | null>(null);
  const [showingExactPdp, setShowingExactPdp] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<FounderDashboardSnapshot>({
    ventures: [],
    founderProfile: null,
    connections: [],
    unreadMessages: [],
    appointments: [],
    matches: [],
    failedParts: [],
    backendReachable: true,
    errorMessage: null,
  });

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    const data = await fetchFounderDashboardSnapshot(accessToken || '', authMode ?? null);
    setSnapshot(data);
    setSelectedVentureId((prev) => {
      if (prev && data.ventures.some((v) => v.id === prev)) return prev;
      return data.ventures[0]?.id || null;
    });
    setLoading(false);
  }, [accessToken, authMode]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const activeVenture =
    snapshot.ventures.find((v) => v.id === selectedVentureId) || snapshot.ventures[0] || null;

  const handleNavigate = (tab: DashboardNavKey) => {
    setShowingExactPdp(false);
    setCorrectionContext(null);
    setFocusedConnectionId(null);
    setFocusedInvestorName(null);
    setFocusedMeetingId(null);
    setEditingDetails(false);
    setSavedNote(null);
    setActiveNav(tab);
    setMobileNavOpen(false);
  };

  const handleNavigateFocus = (target: DashboardFocusTarget) => {
    setShowingExactPdp(false);
    if (target.ventureId) {
      setSelectedVentureId(target.ventureId);
    }
    setCorrectionContext(target.correctionContext ?? null);
    setFocusedConnectionId(target.tab === 'investor-interest' ? target.connectionId ?? null : null);
    setFocusedInvestorName(target.tab === 'investor-interest' ? target.investorName ?? null : null);
    setFocusedMeetingId(target.tab === 'meetings' ? target.meetingId ?? null : null);
    if (target.tab === 'conversations' && target.connectionId) {
      setSelectedConnectionId(target.connectionId);
    }
    setActiveNav(target.tab);
    setMobileNavOpen(false);
  };

  const handleDetailsSaved = (saved: VentureDetail) => {
    const isNew = !snapshot.ventures.some((v) => v.id === saved.id);
    setSnapshot((prev) => ({
      ...prev,
      ventures: isNew ? [saved, ...prev.ventures] : prev.ventures.map((v) => (v.id === saved.id ? saved : v)),
    }));
    setSelectedVentureId(saved.id);
    setEditingDetails(false);
    setActiveNav('my-venture');
    setSavedNote(isNew ? 'Thank you. Our team has your details and will check them.' : 'Your changes are saved.');
    window.scrollTo({ top: 0 });
  };

  const handleConnectionUpdated = (updated: Connection) => {
    setSnapshot((prev) => ({
      ...prev,
      connections: prev.connections.map((c) => (c.id === updated.id ? updated : c)),
    }));
  };

  const handleOpenConversation = (connectionId: string) => {
    setSelectedConnectionId(connectionId);
    setActiveNav('conversations');
  };

  const handleMessagesRead = useCallback((connectionId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      unreadMessages: prev.unreadMessages.filter((m) => m.connection_id !== connectionId),
    }));
  }, []);

  if (!founderUser || !accessToken) {
    return (
      <div className="dashboard-shell">
        <div className="nv-surface">
          <EmptyPanel
            title="Founder sign-in required"
            message="Please sign in through the Founder Login portal to view your venture dashboard."
            action={
              <button type="button" className="nv-btn-primary" onClick={onSignOut}>
                Go to Founder Login
              </button>
            }
          />
        </div>
      </div>
    );
  }

  const unreadCount = snapshot.unreadMessages.length;
  const pendingInterestCount = snapshot.connections.filter(
    (c) => c.status === 'REQUESTED' && !c.founder_consent,
  ).length;

  const renderVentureRequiredFallback = (sectionLabel: string) => (
    <div className="nv-surface">
      <EmptyPanel
        title="Your venture is not here yet"
        message={`Tell us the basics first. After that, ${sectionLabel} will appear here.`}
        action={
          <button type="button" className="nv-btn-primary" onClick={() => handleNavigate('my-venture')}>
            Add your venture details
          </button>
        }
      />
    </div>
  );

  return (
    <div className="nv-app-frame">
      {/* Mobile Overlay */}
      {mobileNavOpen && (
        <div
          className="nv-sidebar-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar */}
      <aside className={`nv-sidebar ${mobileNavOpen ? 'is-open' : ''}`} aria-label="Founder Dashboard Navigation">
        <div className="nv-sidebar-brand">
          <span className="nv-brand-name">Nivesha Ventures</span>
        </div>

        {snapshot.ventures.length > 1 && (
          <div className="nv-venture-switcher">
            <select
              id="founder-venture-select"
              className="field-input"
              aria-label="Active venture"
              value={activeVenture?.id || ''}
              onChange={(e) => setSelectedVentureId(e.target.value)}
            >
              {snapshot.ventures.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.company_name}
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="nv-nav-list">
          {SIDEBAR_ITEMS.map((item) => {
            const countBadge =
              item.key === 'conversations' && unreadCount > 0
                ? unreadCount
                : item.key === 'investor-interest' && pendingInterestCount > 0
                ? pendingInterestCount
                : null;

            return (
              <button
                key={item.key}
                type="button"
                className={`nv-nav-item ${activeNav === item.key ? 'is-active' : ''}`}
                aria-current={activeNav === item.key ? 'page' : undefined}
                onClick={() => handleNavigate(item.key)}
              >
                <span>{item.label}</span>
                {countBadge !== null && <span className="nv-nav-count">{countBadge}</span>}
              </button>
            );
          })}
        </nav>

        <div className="nv-sidebar-foot">
          <div className="nv-sidebar-user">
            <strong className="nv-list-title">{founderUser.full_name}</strong>
            <span className="nv-muted-sm">{founderUser.email}</span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="nv-main-column">
        <header className="nv-topbar">
          <div className="nv-topbar-left">
            <button
              type="button"
              className="nv-menu-toggle"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
            >
              Menu
            </button>
            <div>
              <h1 className="nv-topbar-title">
                {SIDEBAR_ITEMS.find((i) => i.key === activeNav)?.label}
              </h1>
              {activeVenture && (
                <span className="nv-muted-sm">
                  {activeVenture.company_name} · {getPublicationBadge(activeVenture.verification_status).label}
                </span>
              )}
            </div>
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
                  {founderUser.full_name.slice(0, 1).toUpperCase()}
                </span>
                <span className="nv-account-name">{founderUser.full_name}</span>
              </button>

              {accountMenuOpen && (
                <div className="nv-account-menu" role="menu">
                  <div className="nv-account-menu-head">
                    <strong>{founderUser.full_name}</strong>
                    <span>{founderUser.email}</span>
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

        <main className={(showingExactPdp || activeNav === 'investor-preview') && activeVenture ? 'nv-workspace-pdp' : 'nv-workspace-content'}>
          {snapshot.errorMessage && (
            <div className="status-banner status-banner--error" style={{ marginBottom: 16 }}>
              {snapshot.errorMessage}
            </div>
          )}

          {loading ? (
            <div className="nv-surface">
              <p className="nv-muted">Loading venture dashboard...</p>
            </div>
          ) : (SECTION_NEEDS[activeNav] ?? []).some((part) => snapshot.failedParts.includes(part)) ? (
            <LoadFailedPanel onRetry={() => void loadSnapshot()} />
          ) : (
            <>
              {activeNav === 'overview' &&
                (activeVenture ? (
                  showingExactPdp ? (
                    <PortalVenturePage
                      venture={activeVenture}
                      viewer={founderUser}
                      previewAudience="FOUNDER_FULL"
                      backLabel="Back to Overview"
                      onBack={() => setShowingExactPdp(false)}
                    />
                  ) : (
                    <OverviewSection
                      venture={activeVenture}
                      connections={snapshot.connections}
                      unreadMessages={snapshot.unreadMessages}
                      appointments={snapshot.appointments}
                      onNavigate={handleNavigate}
                      onNavigateFocus={handleNavigateFocus}
                      onViewVenturePdp={() => setShowingExactPdp(true)}
                    />
                  )
                ) : (
                  renderVentureRequiredFallback('your venture overview')
                ))}

              {activeNav === 'my-venture' && savedNote && (
                <div className="status-banner status-banner--success" role="status" style={{ marginBottom: 16 }}>
                  {savedNote}
                </div>
              )}

              {activeNav === 'my-venture' &&
                (!activeVenture || (editingDetails && canFounderEdit(activeVenture)) ? (
                  <VentureDetailsForm
                    key={activeVenture?.id ?? 'new'}
                    venture={activeVenture}
                    companyName={founderUser.firm_or_company ?? ''}
                    token={accessToken}
                    onSaved={handleDetailsSaved}
                    onCancel={activeVenture ? () => setEditingDetails(false) : undefined}
                  />
                ) : (
                  <MyVentureSection
                    venture={activeVenture}
                    founderProfile={snapshot.founderProfile}
                    currentUser={founderUser}
                    token={accessToken}
                    initialCorrectionContext={correctionContext}
                    onEditDetails={() => {
                      setSavedNote(null);
                      setEditingDetails(true);
                    }}
                  />
                ))}
              {activeNav === 'my-venture' && activeVenture && !editingDetails && (
                <FounderClarificationsSection token={accessToken} />
              )}

              {activeNav === 'investor-preview' &&
                (activeVenture ? (
                  <InvestorPreviewSection
                    venture={activeVenture}
                    token={accessToken}
                    onBack={() => setActiveNav('overview')}
                  />
                ) : (
                  renderVentureRequiredFallback('the investor preview')
                ))}

              {activeNav === 'investor-interest' && (
                <InvestorInterestSection
                  connections={snapshot.connections}
                  token={accessToken}
                  focusedConnectionId={focusedConnectionId}
                  focusedInvestorName={focusedInvestorName}
                  onClearFocus={() => {
                    setFocusedConnectionId(null);
                    setFocusedInvestorName(null);
                  }}
                  onConnectionUpdated={handleConnectionUpdated}
                  onOpenConversation={handleOpenConversation}
                />
              )}

              {activeNav === 'conversations' && (
                <ConversationsSection
                  connections={snapshot.connections}
                  unreadMessages={snapshot.unreadMessages}
                  currentUser={founderUser}
                  token={accessToken}
                  initialSelectedConnectionId={selectedConnectionId}
                  onMessagesRead={handleMessagesRead}
                />
              )}

              {activeNav === 'meetings' && (
                <MeetingsSection
                  appointments={snapshot.appointments}
                  focusedMeetingId={focusedMeetingId}
                  onClearFocus={() => setFocusedMeetingId(null)}
                />
              )}

              {activeNav === 'updates' && (
                <UpdatesSection
                  ventures={snapshot.ventures}
                  connections={snapshot.connections}
                  unreadMessages={snapshot.unreadMessages}
                  appointments={snapshot.appointments}
                  matches={snapshot.matches}
                  onNavigateFocus={handleNavigateFocus}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Founder Profile Drawer / Modal */}
      {profileModalOpen && (
        <div className="nv-modal-backdrop" onClick={() => setProfileModalOpen(false)}>
          <div className="nv-modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Founder Profile">
            <div className="nv-section-head">
              <h2 className="nv-heading-md">Founder Account & Profile</h2>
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
                <dt className="nv-kv-term">Full Name</dt>
                <dd className="nv-kv-desc">{founderUser.full_name}</dd>
              </div>
              <div className="nv-kv-row">
                <dt className="nv-kv-term">Email</dt>
                <dd className="nv-kv-desc">{founderUser.email}</dd>
              </div>
              <div className="nv-kv-row">
                <dt className="nv-kv-term">Firm / Company</dt>
                <dd className="nv-kv-desc">{founderUser.firm_or_company || 'Not specified'}</dd>
              </div>
              <div className="nv-kv-row">
                <dt className="nv-kv-term">Title</dt>
                <dd className="nv-kv-desc">{founderUser.title || 'Founder'}</dd>
              </div>
              <div className="nv-kv-row">
                <dt className="nv-kv-term">Industry Experience</dt>
                <dd className="nv-kv-desc">
                  {snapshot.founderProfile?.experience_years || 'Not yet recorded'}
                </dd>
              </div>
              <div className="nv-kv-row">
                <dt className="nv-kv-term">Core Expertise</dt>
                <dd className="nv-kv-desc">
                  {snapshot.founderProfile?.core_expertise?.length
                    ? snapshot.founderProfile.core_expertise.join(', ')
                    : 'Not yet recorded'}
                </dd>
              </div>
            </dl>
            {authMode !== 'backend' && (
              <div style={{ marginTop: 16 }}>
                <BadgePill label="Offline demo" tone="partial" />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

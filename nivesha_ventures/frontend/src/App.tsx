import React, { useState, useEffect, useCallback, useRef } from 'react';
import { User, UserRole, VentureCard as IVentureCard, VentureDetail } from './shared/types';
import { Api } from './shared/api';
import { playNotificationChime, showInternetNotification } from './shared/notifications';
import { Navbar } from './components/Navbar';
import { VentureDetailModal } from './components/VentureDetailModal';
import { DirectChatView } from './components/DirectChatView';
import { ChatbotWidget } from './components/ChatbotWidget';
import { PortalApp } from './portal/PortalApp';
import { LandingPageView } from './features/landing/LandingPageView';
import { InvestorGuidedDiscovery } from './features/investor/InvestorGuidedDiscovery';
import { InvestorOnboarding } from './features/investor/InvestorOnboarding';
import { InvestorProfileView } from './features/investor/InvestorProfileView';
import { FounderGuidedJourney } from './features/founder/FounderGuidedJourney';
import { FounderOnboarding, OnboardingCompletionPayload } from './features/founder/FounderOnboarding';
import { FounderDashboard } from './features/founder/FounderDashboard';
import { PlatformReviewView } from './features/platform/PlatformReviewView';
import { VenturePDPView } from './features/venture/VenturePDPView';
import { clearFounderSessionState } from './features/founder/founderSessionStore';

function isPortalPath(pathname: string, hash: string): boolean {
  const p = pathname.toLowerCase();
  const h = hash.toLowerCase();
  return (
    /^\/(admin|founder|investor)(\/|$)/.test(p) ||
    /^#\/?(admin|founder|investor)(\/|$)/.test(h)
  );
}

function MainApp({
  onNavigateToPortal,
}: {
  onNavigateToPortal: (role?: UserRole, isRegister?: boolean) => void;
}) {
  const [currentUser, setCurrentUser] = useState<User | null>(Api.getCurrentUser());
  const [activeTab, setActiveTab] = useState<string>(() => {
    const user = Api.getCurrentUser();
    if (user?.role === 'INVESTOR') return 'INVESTOR_DISCOVERY';
    return 'LANDING';
  });

  const [ventures, setVentures] = useState<IVentureCard[]>([]);
  const [selectedVentureDetail, setSelectedVentureDetail] = useState<VentureDetail | null>(null);
  const [selectedVentureId, setSelectedVentureId] = useState<string | null>(null);
  const [previousTab, setPreviousTab] = useState<string>('INVESTOR_DISCOVERY');
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [activeChatConnectionId, setActiveChatConnectionId] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [notification, setNotification] = useState<string | null>(null);
  const [onboardingPayload, setOnboardingPayload] = useState<OnboardingCompletionPayload | null>(null);
  const seenMsgIdsRef = useRef<Set<string>>(new Set());

  const resetSession = useCallback((nextUser: User | null = null) => {
    if (!nextUser) {
      Api.logout();
    } else {
      localStorage.removeItem('nv_mandate');
    }
    clearFounderSessionState();
    setVentures([]);
    setSelectedVentureDetail(null);
    setSelectedVentureId(null);
    setPreviousTab('INVESTOR_DISCOVERY');
    setDetailModalOpen(false);
    setActiveChatConnectionId(null);
    setUnreadCount(0);
    setOnboardingPayload(null);
    seenMsgIdsRef.current.clear();
    setCurrentUser(nextUser);
  }, []);

  const showToast = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 4000);
  };

  // Check and verify authentic session on startup
  useEffect(() => {
    const token = Api.getToken();
    if (token) {
      Api.getMe()
        .then((user) => {
          setCurrentUser(user);
        })
        .catch(() => {
          // Token expired or invalid
          resetSession(null);
        });
    }
  }, []);

  // Load ventures and calculate unread / pending items
  const loadData = useCallback(async () => {
    if (!Api.getToken()) {
      setVentures([]);
      setUnreadCount(0);
      return;
    }
    try {
      const data = await Api.getVentures();
      setVentures(data);

      if (Api.getToken()) {
        try {
          const connections = await Api.getConnections();
          if (currentUser?.role === 'FOUNDER') {
            const pendingReqs = connections.filter(
              (c) => c.status === 'REQUESTED' && !c.founder_consent
            ).length;
            setUnreadCount(pendingReqs);
          } else if (currentUser?.role === 'INVESTOR') {
            const newlyConnected = connections.filter(
              (c) => c.status === 'CONNECTED'
            ).length;
            setUnreadCount(newlyConnected);
          }
        } catch {
          // not logged in or invalid token
        }
      }
    } catch (err) {
      setVentures([]);
      console.error('Failed to load initial data:', err);
    }
  }, [currentUser]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Global background internet notification sync
  useEffect(() => {
    if (!currentUser || !Api.getToken()) return;

    const checkIncomingNotifications = async () => {
      try {
        const unreadMsgs = await Api.getUnreadMessages();
        setUnreadCount(unreadMsgs.length);

        if (unreadMsgs.length > 0) {
          unreadMsgs.forEach((msg) => {
            if (!seenMsgIdsRef.current.has(msg.id)) {
              seenMsgIdsRef.current.add(msg.id);
              // Trigger desktop internet notification + audio chime
              playNotificationChime();
              showInternetNotification(`💬 New message from ${msg.sender_name}`, {
                body: msg.content,
                onClick: () => {
                  setActiveChatConnectionId(msg.connection_id);
                  setActiveTab('MESSAGES');
                },
              });
              showToast(`💬 Direct text from ${msg.sender_name}: "${msg.content.slice(0, 45)}${msg.content.length > 45 ? '...' : ''}"`);
            }
          });
        }
      } catch (err) {
        // network or background error
      }
    };

    checkIncomingNotifications();
    const interval = setInterval(checkIncomingNotifications, 3500);
    return () => clearInterval(interval);
  }, [currentUser]);

  // Open full venture PDP page
  const handleSelectVenture = async (venture: IVentureCard | string) => {
    const id = typeof venture === 'string' ? venture : venture.id;
    try {
      setSelectedVentureId(id);
      setPreviousTab(activeTab);
      const detail = await Api.getVentureDetail(id);
      setSelectedVentureDetail(detail);
      setActiveTab('VENTURE_PDP');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      showToast(`Error opening venture detail: ${err.message}`);
    }
  };

  // Investor directly messaging founder
  const handleRequestConnection = async (ventureId: string, note?: string) => {
    if (!currentUser) {
      onNavigateToPortal('INVESTOR', false);
      return;
    }
    try {
      const conn = await Api.requestConnection(ventureId, note);
      showToast('Direct message sent! 1-on-1 direct chat channel opened.');
      setDetailModalOpen(false);
      await loadData();
      handleOpenChat(conn.id);
    } catch (err: any) {
      showToast(`Direct message failed: ${err.message}`);
    }
  };

  // Open Direct Chat
  const handleOpenChat = (connectionId: string) => {
    setActiveChatConnectionId(connectionId);
    setActiveTab('MESSAGES');
    setDetailModalOpen(false);
  };

  // Route Sign In / Join clicks directly to unified portal routes (/founder, /investor, /admin)
  const handleOpenLogin = (role: UserRole = 'INVESTOR', isRegister: boolean = false) => {
    onNavigateToPortal(role, isRegister);
  };

  const handleUserChanged = (user: User | null) => {
    if (!user || !currentUser || currentUser.id !== user.id) {
      resetSession(user);
      return;
    }
    setCurrentUser(user);
    loadData();
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-primary)' }}>
      {/* Toast Notification */}
      {notification && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            top: '76px',
            right: '24px',
            background: 'var(--bg-dark)',
            color: '#ffffff',
            padding: '12px 20px',
            borderRadius: '8px',
            boxShadow: 'var(--shadow-lg)',
            zIndex: 9999,
            fontSize: '13.5px',
            fontWeight: 500,
            borderLeft: '4px solid var(--accent-gold)',
            animation: 'fadeIn 0.2s ease',
            maxWidth: '420px',
          }}
        >
          {notification}
        </div>
      )}

      {/* Navigation Bar (hidden on full-immersion Venture PDP pages) */}
      {activeTab !== 'VENTURE_PDP' && (
        <Navbar
          currentUser={currentUser}
          activeTab={activeTab}
          onNavigate={(tab) => {
            setActiveTab(tab);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenLogin={handleOpenLogin}
          onUserChanged={handleUserChanged}
          unreadCount={unreadCount}
        />
      )}

      {/* Main View Switcher */}
      <main style={{ flex: 1 }}>
        {activeTab === 'LANDING' && (
          <LandingPageView
            ventures={ventures}
            currentUser={currentUser}
            onExploreVentures={() => setActiveTab('INVESTOR_DISCOVERY')}
            onStartOnboarding={() => {
              if (currentUser?.role === 'FOUNDER') {
                setActiveTab('ONBOARDING');
              } else {
                handleOpenLogin('FOUNDER', true);
              }
            }}
            onOpenLogin={(role, isRegister) => handleOpenLogin(role ?? 'INVESTOR', Boolean(isRegister))}
            onSelectVenture={handleSelectVenture}
            onNavigateToDashboard={() => {
              if (currentUser?.role === 'FOUNDER') setActiveTab('FOUNDER_DASHBOARD');
              else if (currentUser?.role === 'INVESTOR') setActiveTab('INVESTOR_DISCOVERY');
              else if (currentUser?.role === 'REVIEWER') setActiveTab('PLATFORM_REVIEW');
            }}
          />
        )}

        {(activeTab === 'INVESTOR_DISCOVERY' || activeTab === 'DIRECTORY') && (
          <InvestorGuidedDiscovery
            currentUser={currentUser}
            onOpenLogin={() => handleOpenLogin('INVESTOR', false)}
            onOpenOnboarding={() => setActiveTab('INVESTOR_ONBOARDING')}
            onOpenDirectChat={handleOpenChat}
            onSelectVenture={handleSelectVenture}
          />
        )}

        {activeTab === 'INVESTOR_ONBOARDING' && (
          <InvestorOnboarding
            currentUser={currentUser}
            onComplete={() => {
              showToast('Investor mandate confirmed! Venture matches updated.');
              loadData();
              setActiveTab('INVESTOR_DISCOVERY');
            }}
            onCancel={() => setActiveTab('INVESTOR_DISCOVERY')}
            onOpenLogin={() => handleOpenLogin('INVESTOR', false)}
          />
        )}

        {activeTab === 'INVESTOR_PROFILE' && (
          <InvestorProfileView
            currentUser={currentUser}
            onOpenOnboarding={() => setActiveTab('INVESTOR_ONBOARDING')}
            onBackToMatches={() => setActiveTab('INVESTOR_DISCOVERY')}
          />
        )}

        {(activeTab === 'FOUNDER_DASHBOARD' || activeTab === 'FOUNDER_PORTAL' || activeTab === 'FOUNDER_PROFILE') && (
          <FounderDashboard
            currentUser={currentUser}
            initialTab={activeTab === 'FOUNDER_PROFILE' ? 'FOUNDER_PROFILE' : 'SECTIONS'}
            onOpenBuilder={() => setActiveTab('FOUNDER_JOURNEY')}
            onOpenOnboarding={() => setActiveTab('ONBOARDING')}
            onOpenChat={handleOpenChat}
            onOpenLogin={() => handleOpenLogin('FOUNDER', false)}
            onSelectVenture={handleSelectVenture}
          />
        )}

        {activeTab === 'ONBOARDING' && (
          <FounderOnboarding
            currentUser={currentUser}
            onComplete={(payload) => {
              setOnboardingPayload(payload);
              showToast('Founder discovery saved! Pre-populating your Story Builder.');
              setActiveTab('FOUNDER_JOURNEY');
            }}
            onCancel={() => setActiveTab('FOUNDER_DASHBOARD')}
            onOpenLogin={() => handleOpenLogin('FOUNDER', false)}
          />
        )}

        {activeTab === 'FOUNDER_JOURNEY' && (
          <FounderGuidedJourney
            currentUser={currentUser}
            initialDiscovery={onboardingPayload}
            onComplete={() => {
              showToast('Venture profile and story saved successfully!');
              setActiveTab('FOUNDER_DASHBOARD');
            }}
            onCancel={() => setActiveTab('FOUNDER_DASHBOARD')}
            onOpenLogin={() => handleOpenLogin('FOUNDER', false)}
          />
        )}

        {activeTab === 'VENTURE_PDP' && (
          <VenturePDPView
            venture={selectedVentureDetail}
            ventureId={selectedVentureId}
            currentUser={currentUser}
            onBack={() => {
              setActiveTab(previousTab || (currentUser?.role === 'INVESTOR' ? 'INVESTOR_DISCOVERY' : 'LANDING'));
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onRequestConnection={handleRequestConnection}
            onOpenChat={handleOpenChat}
            onOpenLogin={handleOpenLogin}
          />
        )}

        {activeTab === 'PLATFORM_REVIEW' && (
          <PlatformReviewView
            currentUser={currentUser}
            onOpenLogin={() => handleOpenLogin('REVIEWER', false)}
            onSelectVenture={handleSelectVenture}
          />
        )}

        {activeTab === 'MESSAGES' && (
          currentUser ? (
            <DirectChatView
              currentUser={currentUser}
              initialConnectionId={activeChatConnectionId}
              onNavigateToDirectory={() => setActiveTab('INVESTOR_DISCOVERY')}
            />
          ) : (
            <div style={{ textAlign: 'center', padding: '100px 20px' }}>
              <h2 style={{ fontFamily: "Newsreader, Georgia, serif", fontSize: '24px', color: '#121a29' }}>
                Sign in to view direct messages
              </h2>
              <p style={{ color: '#4c5262', fontSize: '14px', margin: '8px 0 20px' }}>
                Direct communication is unlocked once introductions are reviewed and approved.
              </p>
              <button
                onClick={() => handleOpenLogin('INVESTOR', false)}
                style={{
                  padding: '10px 24px',
                  border: 'none',
                  background: '#0c1826',
                  color: '#ffffff',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Sign In
              </button>
            </div>
          )
        )}
      </main>

      {/* Diligence Report Modal */}
      <VentureDetailModal
        venture={selectedVentureDetail}
        isOpen={detailModalOpen}
        onClose={() => setDetailModalOpen(false)}
        onRequestConnection={handleRequestConnection}
        onOpenChat={handleOpenChat}
      />

      {/* Floating AI Assistant Chatbot Widget */}
      <ChatbotWidget
        currentUser={currentUser}
        selectedVentureId={activeTab === 'VENTURE_PDP' ? selectedVentureId : null}
        onSelectVenture={(id) => handleSelectVenture(id)}
        compactOnLanding={!currentUser && activeTab === 'LANDING'}
      />
    </div>
  );
}

export function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [hash, setHash] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.hash : ''
  );

  useEffect(() => {
    const sync = () => {
      setPathname(window.location.pathname);
      setHash(window.location.hash);
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  if (isPortalPath(pathname, hash)) {
    return <PortalApp />;
  }

  return (
    <MainApp
      onNavigateToPortal={(role = 'INVESTOR', isRegister = false) => {
        const segment =
          role === 'FOUNDER' ? 'founder' : role === 'REVIEWER' ? 'admin' : 'investor';
        const target = isRegister ? `/${segment}?intent=join` : `/${segment}`;
        window.history.pushState({}, '', target);
        setPathname(`/${segment}`);
        setHash('');
        window.scrollTo({ top: 0, behavior: 'auto' });
      }}
    />
  );
}

export default App;

import './portal.css';
import { useEffect, useState } from 'react';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { FounderDashboardPage } from './pages/FounderDashboardPage';
import { FounderLoginPage } from './pages/FounderLoginPage';
import { InvestorDashboardPage } from './pages/InvestorDashboardPage';
import { InvestorLoginPage } from './pages/InvestorLoginPage';
import { JoinPage } from './pages/JoinPage';
import { LoginRole, RoleLoginSuccessPayload } from './pages/RoleLoginPage';
import { loadStoredSession, LoginResult, onSessionEnded, signOut } from './services/session';

const ROLE_ORDER: { role: LoginRole; label: string; path: string }[] = [
  { role: 'admin', label: 'Admin', path: '/admin' },
  { role: 'founder', label: 'Founder', path: '/founder' },
  { role: 'investor', label: 'Investor', path: '/investor' },
];

type AppRoute = LoginRole | 'admin-dashboard' | 'founder-dashboard' | 'investor-dashboard';

function resolveRouteFromLocation(): AppRoute {
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  if (path.includes('/admin/dashboard') || hash.includes('admin/dashboard')) {
    return 'admin-dashboard';
  }
  if (path.includes('/founder/dashboard') || hash.includes('founder/dashboard')) {
    return 'founder-dashboard';
  }
  if (path.includes('/investor/dashboard') || hash.includes('investor/dashboard')) {
    return 'investor-dashboard';
  }
  if (path.includes('admin') || hash.includes('admin')) return 'admin';
  if (path.includes('investor') || hash.includes('investor')) return 'investor';
  return 'founder';
}

const isJoinLocation = () => new URLSearchParams(window.location.search).get('intent') === 'join';

const ROLE_OF: Record<string, LoginRole> = { REVIEWER: 'admin', FOUNDER: 'founder', INVESTOR: 'investor' };

/** Someone already signed in goes straight to their dashboard instead of signing in again. */
function resolveInitialRoute(): AppRoute {
  const route = resolveRouteFromLocation();
  const signedInAs = ROLE_OF[loadStoredSession()?.user.role ?? ''];
  if (route !== signedInAs || isJoinLocation()) return route;
  window.history.replaceState({}, '', `/${route}/dashboard`);
  return `${route}-dashboard`;
}

export function PortalApp() {
  const [route, setRoute] = useState<AppRoute>(resolveInitialRoute);
  const [session, setSession] = useState<LoginResult | null>(() => loadStoredSession());
  const [joining, setJoining] = useState(isJoinLocation);
  const [isNewAccount, setIsNewAccount] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const syncRoute = () => {
      setRoute(resolveRouteFromLocation());
      setJoining(isJoinLocation());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  // The session could not be renewed: back to the right sign-in page, saying why
  useEffect(
    () =>
      onSessionEnded(() => {
        const current = resolveRouteFromLocation();
        const role: LoginRole = current.startsWith('admin')
          ? 'admin'
          : current.startsWith('investor')
            ? 'investor'
            : 'founder';
        setSession(null);
        setJoining(false);
        setRoute(role);
        setNotice('Your session has ended. Please sign in again to continue.');
        window.history.pushState({}, '', `/${role}`);
      }),
    [],
  );

  const openAccess = (role: LoginRole, join: boolean) => {
    setNotice(null);
    setRoute(role);
    setJoining(join);
    window.history.pushState({}, '', join ? `/${role}?intent=join` : `/${role}`);
  };

  const openDashboard = (role: LoginRole, result: LoginResult, isNew = false) => {
    setNotice(null);
    setJoining(false);
    setIsNewAccount(isNew);
    setSession({
      user: result.user,
      accessToken: result.accessToken,
      authMode: result.authMode,
      expiresAt: result.expiresAt,
      sessionId: result.sessionId,
    });
    setRoute(`${role}-dashboard`);
    window.history.pushState({}, '', `/${role}/dashboard`);
  };

  const handleLoginSuccess = (payload: RoleLoginSuccessPayload) => openDashboard(payload.portalRole, payload);

  const handleSignOut = (redirectRole: LoginRole = 'founder') => {
    signOut();
    setSession(null);
    openAccess(redirectRole, false);
  };

  if (route === 'admin-dashboard') {
    const adminUser = session?.user.role === 'REVIEWER' ? session.user : null;
    return (
      <div className="nv-portal-root">
        <AdminDashboardPage
        key={adminUser?.id ?? 'admin-anon'}
        adminUser={
          adminUser
            ? {
                ...adminUser,
                created_at: adminUser.created_at || new Date().toISOString(),
              }
            : null
        }
        accessToken={adminUser ? session?.accessToken || null : null}
        authMode={session?.authMode ?? null}
        onSignOut={() => handleSignOut('admin')}
      />
      </div>
    );
  }

  if (route === 'founder-dashboard') {
    const founderUser = session?.user.role === 'FOUNDER' ? session.user : null;
    return (
      <div className="nv-portal-root">
        <FounderDashboardPage
        key={founderUser?.id ?? 'founder-anon'}
        founderUser={
          founderUser
            ? {
                ...founderUser,
                created_at: founderUser.created_at || new Date().toISOString(),
              }
            : null
        }
        accessToken={founderUser ? session?.accessToken || null : null}
        authMode={session?.authMode ?? null}
        onSignOut={() => handleSignOut('founder')}
      />
      </div>
    );
  }

  if (route === 'investor-dashboard') {
    const investorUser = session?.user.role === 'INVESTOR' ? session.user : null;
    return (
      <div className="nv-portal-root">
        <InvestorDashboardPage
        key={investorUser?.id ?? 'investor-anon'}
        investorUser={
          investorUser
            ? {
                ...investorUser,
                created_at: investorUser.created_at || new Date().toISOString(),
              }
            : null
        }
        accessToken={investorUser ? session?.accessToken || null : null}
        authMode={session?.authMode ?? null}
        isNewAccount={isNewAccount}
        onSignOut={() => handleSignOut('investor')}
      />
      </div>
    );
  }

  const showJoin = joining && route !== 'admin';

  return (
    <div className="nv-portal-root">
      <main className="login-shell">
      <header className="brand-header">
        <p className="brand-kicker">Nivesha Ventures</p>
        <h1 className="brand-title">Access Portal</h1>
      </header>

      <nav className="role-tabs" aria-label={showJoin ? 'Choose your account type' : 'Select login portal'}>
        {ROLE_ORDER.filter((item) => !showJoin || item.role !== 'admin').map((item) => (
          <button
            key={item.role}
            type="button"
            className={`role-tab ${route === item.role ? 'is-active' : ''}`}
            aria-current={route === item.role ? 'page' : undefined}
            onClick={() => openAccess(item.role, showJoin)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {notice && (
        <div className="status-banner status-banner--error access-notice" role="alert">
          {notice}
        </div>
      )}

      {showJoin && (route === 'founder' || route === 'investor') ? (
        <JoinPage
          key={route}
          role={route}
          onJoined={(result) => openDashboard(route, result, true)}
          onSignIn={() => openAccess(route, false)}
        />
      ) : (
        <>
          {route === 'admin' && <AdminLoginPage onLoginSuccess={handleLoginSuccess} />}
          {route === 'founder' && <FounderLoginPage onLoginSuccess={handleLoginSuccess} />}
          {route === 'investor' && <InvestorLoginPage onLoginSuccess={handleLoginSuccess} />}
          {(route === 'founder' || route === 'investor') && (
            <p className="access-switch">
              New here?{' '}
              <button type="button" className="access-link" onClick={() => openAccess(route, true)}>
                Create an account
              </button>
            </p>
          )}
        </>
      )}
    </main>
    </div>
  );
}

export default PortalApp;

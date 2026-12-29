import './portal.css';
import { useEffect, useState } from 'react';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { FounderDashboardPage } from './pages/FounderDashboardPage';
import { FounderLoginPage } from './pages/FounderLoginPage';
import { InvestorDashboardPage } from './pages/InvestorDashboardPage';
import { InvestorLoginPage } from './pages/InvestorLoginPage';
import { LoginRole, RoleLoginSuccessPayload } from './pages/RoleLoginPage';
import { clearStoredSession, loadStoredSession, LoginResult } from './services/authClient';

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

export function PortalApp() {
  const [route, setRoute] = useState<AppRoute>(resolveRouteFromLocation);
  const [session, setSession] = useState<LoginResult | null>(() => loadStoredSession());

  useEffect(() => {
    const syncRoute = () => setRoute(resolveRouteFromLocation());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const selectRole = (role: LoginRole, path: string) => {
    setRoute(role);
    window.history.pushState({}, '', path);
  };

  const handleAdminLoginSuccess = (payload: RoleLoginSuccessPayload) => {
    setSession({
      user: payload.user,
      accessToken: payload.accessToken,
      authMode: payload.authMode,
    });
    setRoute('admin-dashboard');
    window.history.pushState({}, '', '/admin/dashboard');
  };

  const handleFounderLoginSuccess = (payload: RoleLoginSuccessPayload) => {
    setSession({
      user: payload.user,
      accessToken: payload.accessToken,
      authMode: payload.authMode,
    });
    setRoute('founder-dashboard');
    window.history.pushState({}, '', '/founder/dashboard');
  };

  const handleInvestorLoginSuccess = (payload: RoleLoginSuccessPayload) => {
    setSession({
      user: payload.user,
      accessToken: payload.accessToken,
      authMode: payload.authMode,
    });
    setRoute('investor-dashboard');
    window.history.pushState({}, '', '/investor/dashboard');
  };

  const handleSignOut = (redirectRole: LoginRole = 'founder') => {
    clearStoredSession();
    setSession(null);
    setRoute(redirectRole);
    window.history.pushState({}, '', `/${redirectRole}`);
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
        onSignOut={() => handleSignOut('investor')}
      />
      </div>
    );
  }

  return (
    <div className="nv-portal-root">
      <main className="login-shell">
      <header className="brand-header">
        <p className="brand-kicker">Nivesha Ventures</p>
        <h1 className="brand-title">Access Portal</h1>
      </header>

      <nav className="role-tabs" aria-label="Select login portal">
        {ROLE_ORDER.map((item) => (
          <button
            key={item.role}
            type="button"
            className={`role-tab ${route === item.role ? 'is-active' : ''}`}
            aria-current={route === item.role ? 'page' : undefined}
            onClick={() => selectRole(item.role, item.path)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {route === 'admin' && <AdminLoginPage onLoginSuccess={handleAdminLoginSuccess} />}
      {route === 'founder' && <FounderLoginPage onLoginSuccess={handleFounderLoginSuccess} />}
      {route === 'investor' && <InvestorLoginPage onLoginSuccess={handleInvestorLoginSuccess} />}
    </main>
    </div>
  );
}

export default PortalApp;

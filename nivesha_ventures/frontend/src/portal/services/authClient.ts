import {
  BackendRole,
  DEMO_ACCOUNTS,
  DEMO_PASSWORD,
  PORTAL_TO_BACKEND_ROLE,
} from '../data/demoAccounts';
import { LoginRole } from '../pages/RoleLoginPage';

export interface AuthenticatedUser {
  id: string;
  email: string;
  full_name: string;
  role: BackendRole;
  firm_or_company?: string | null;
  title?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  created_at?: string;
}

export interface LoginResult {
  user: AuthenticatedUser;
  accessToken: string;
  authMode: 'backend' | 'demo-local';
}

const SESSION_USER_KEY = 'nv_login_ws_user';
const SESSION_TOKEN_KEY = 'nv_login_ws_token';
const SESSION_MODE_KEY = 'nv_login_ws_mode';

function persistSession(result: LoginResult, remember: boolean) {
  const storage = remember ? window.localStorage : window.sessionStorage;
  window.localStorage.removeItem(SESSION_USER_KEY);
  window.localStorage.removeItem(SESSION_TOKEN_KEY);
  window.localStorage.removeItem(SESSION_MODE_KEY);
  window.sessionStorage.removeItem(SESSION_USER_KEY);
  window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
  window.sessionStorage.removeItem(SESSION_MODE_KEY);

  storage.setItem(SESSION_TOKEN_KEY, result.accessToken);
  storage.setItem(SESSION_USER_KEY, JSON.stringify(result.user));
  storage.setItem(SESSION_MODE_KEY, result.authMode);
}

export function loadStoredSession(): LoginResult | null {
  for (const storage of [window.sessionStorage, window.localStorage]) {
    const rawUser = storage.getItem(SESSION_USER_KEY);
    const token = storage.getItem(SESSION_TOKEN_KEY);
    const mode = storage.getItem(SESSION_MODE_KEY);
    if (rawUser && token && (mode === 'backend' || mode === 'demo-local')) {
      try {
        return {
          user: JSON.parse(rawUser) as AuthenticatedUser,
          accessToken: token,
          authMode: mode,
        };
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function clearStoredSession() {
  for (const storage of [window.sessionStorage, window.localStorage]) {
    storage.removeItem(SESSION_USER_KEY);
    storage.removeItem(SESSION_TOKEN_KEY);
    storage.removeItem(SESSION_MODE_KEY);
  }
}

export async function loginWithNiveshaAuth(params: {
  portalRole: LoginRole;
  email: string;
  password: string;
  rememberSession: boolean;
}): Promise<LoginResult> {
  const cleanEmail = params.email.trim().toLowerCase();
  const expectedBackendRole = PORTAL_TO_BACKEND_ROLE[params.portalRole];

  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password: params.password }),
    });

    if (!response.ok) {
      let detail = 'Authentication failed. Please check your credentials.';
      try {
        const errBody = (await response.json()) as { detail?: string };
        if (errBody?.detail) detail = errBody.detail;
      } catch {
        // non-JSON response fallback
      }
      throw new Error(detail);
    }

    const data = (await response.json()) as {
      access_token: string;
      user: AuthenticatedUser;
    };

    if (data.user.role !== expectedBackendRole) {
      throw new Error(
        `This account has role ${data.user.role}, which cannot sign in through the ${params.portalRole.toUpperCase()} portal.`,
      );
    }

    const result: LoginResult = {
      user: data.user,
      accessToken: data.access_token,
      authMode: 'backend',
    };
    persistSession(result, params.rememberSession);
    return result;
  } catch (err) {
    // Only fall back to local demo accounts on network error when matching seeded demo credentials
    if (err instanceof TypeError) {
      const demo = DEMO_ACCOUNTS.find(
        (acc) => acc.email.toLowerCase() === cleanEmail && acc.portalRole === params.portalRole,
      );
      if (demo && params.password === DEMO_PASSWORD) {
        const fallbackResult: LoginResult = {
          user: {
            id: demo.id,
            email: demo.email,
            full_name: demo.name,
            role: demo.backendRole,
            firm_or_company: demo.firm,
            title: demo.title,
          },
          accessToken: `demo-local-${demo.id}`,
          authMode: 'demo-local',
        };
        persistSession(fallbackResult, params.rememberSession);
        return fallbackResult;
      }
      throw new Error(
        'Backend server at localhost:8000 is unreachable. Start the backend or use a Quick Login demo account.',
      );
    }
    throw err;
  }
}

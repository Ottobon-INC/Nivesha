import {
  BackendRole,
  DEMO_ACCOUNTS,
  DEMO_PASSWORD,
  PORTAL_TO_BACKEND_ROLE,
} from '../data/demoAccounts';
import type { LoginRole } from '../pages/RoleLoginPage';
import { persistSession, toSession } from './session';
import type { LoginResult, TokenReply } from './session';

export { clearStoredSession, loadStoredSession, signOut } from './session';
export type { AuthenticatedUser, LoginResult } from './session';

const UNREACHABLE = 'We cannot reach the server right now. Please try again in a moment.';

async function readAuthReply(response: Response, fallback: string): Promise<TokenReply> {
  if (!response.ok) {
    let detail = fallback;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body?.detail === 'string') detail = body.detail;
    } catch {
      // non-JSON response
    }
    // The development proxy answers 5xx when the backend is not running
    if (response.status === 502 || response.status === 504) detail = UNREACHABLE;
    throw new Error(detail);
  }
  return (await response.json()) as TokenReply;
}

/** Creates a founder or investor account and signs the person in. */
export async function registerWithNiveshaAuth(params: {
  portalRole: Exclude<LoginRole, 'admin'>;
  fullName: string;
  firmOrCompany: string;
  email: string;
  password: string;
}): Promise<LoginResult> {
  let response: Response;
  try {
    response = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: params.fullName.trim(),
        firm_or_company: params.firmOrCompany.trim() || undefined,
        email: params.email.trim().toLowerCase(),
        password: params.password,
        role: PORTAL_TO_BACKEND_ROLE[params.portalRole],
      }),
    });
  } catch {
    throw new Error(UNREACHABLE);
  }
  const result = toSession(await readAuthReply(response, 'Your account could not be created. Please try again.'));
  persistSession(result, false);
  return result;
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
      body: JSON.stringify({
        email: cleanEmail,
        password: params.password,
        remember: params.rememberSession,
      }),
    });

    const data = await readAuthReply(
      response,
      'Authentication failed. Please check your credentials.',
    );

    if (data.user.role !== expectedBackendRole) {
      // The server has already started a session for this account: end it, because it is not used here
      void fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
      throw new Error(
        `This account has role ${data.user.role}, which cannot sign in through the ${params.portalRole.toUpperCase()} portal.`,
      );
    }

    const result = toSession(data);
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
      throw new Error(UNREACHABLE);
    }
    throw err;
  }
}

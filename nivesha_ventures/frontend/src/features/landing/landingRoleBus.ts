import type { VisitorRole } from './landingContent';

const ROLE_CHANGED_EVENT = 'nivesha:landing-role-changed';
const ROLE_REQUEST_EVENT = 'nivesha:landing-role-request';

let currentRole: VisitorRole | null = null;

export function getCurrentLandingRole(): VisitorRole | null {
  return currentRole;
}

export function publishLandingRole(role: VisitorRole | null): void {
  currentRole = role;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<{ role: VisitorRole | null }>(ROLE_CHANGED_EVENT, {
        detail: { role },
      })
    );
  }
}

export function requestLandingRole(role: VisitorRole | null): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<{ role: VisitorRole | null }>(ROLE_REQUEST_EVENT, {
        detail: { role },
      })
    );
  }
}

export function subscribeLandingRoleChanged(
  listener: (role: VisitorRole | null) => void
): () => void {
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<{ role: VisitorRole | null }>).detail;
    listener(detail?.role ?? null);
  };
  window.addEventListener(ROLE_CHANGED_EVENT, handler);
  return () => window.removeEventListener(ROLE_CHANGED_EVENT, handler);
}

export function subscribeLandingRoleRequest(
  listener: (role: VisitorRole | null) => void
): () => void {
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<{ role: VisitorRole | null }>).detail;
    listener(detail?.role ?? null);
  };
  window.addEventListener(ROLE_REQUEST_EVENT, handler);
  return () => window.removeEventListener(ROLE_REQUEST_EVENT, handler);
}

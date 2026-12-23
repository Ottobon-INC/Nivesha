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

export type MobileMotionOverride = 'play' | 'reduce' | null;

export interface MobileMotionState {
  showMenuToggle: boolean;
  isStillMode: boolean;
}

const MOTION_STORAGE_KEY = 'nv_mob_motion_override';
const MOTION_STATE_EVENT = 'nivesha:mobile-motion-state';
const MOTION_TOGGLE_EVENT = 'nivesha:mobile-motion-toggle';

let currentMotionState: MobileMotionState = { showMenuToggle: false, isStillMode: false };

export function getStoredMotionOverride(): MobileMotionOverride {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(MOTION_STORAGE_KEY);
    return val === 'play' || val === 'reduce' ? val : null;
  } catch {
    return null;
  }
}

export function setStoredMotionOverride(val: MobileMotionOverride): void {
  if (typeof window === 'undefined') return;
  try {
    if (val === null) {
      window.localStorage.removeItem(MOTION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(MOTION_STORAGE_KEY, val);
    }
  } catch {
    // Storage disabled / private mode — ignore gracefully
  }
}

export function getCurrentMobileMotionState(): MobileMotionState {
  return currentMotionState;
}

export function publishMobileMotionState(state: MobileMotionState): void {
  currentMotionState = state;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<MobileMotionState>(MOTION_STATE_EVENT, { detail: state })
    );
  }
}

export function subscribeMobileMotionState(
  listener: (state: MobileMotionState) => void
): () => void {
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<MobileMotionState>).detail;
    if (detail) listener(detail);
  };
  window.addEventListener(MOTION_STATE_EVENT, handler);
  return () => window.removeEventListener(MOTION_STATE_EVENT, handler);
}

export function requestMobileMotionToggle(next: 'play' | 'reduce'): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<{ next: 'play' | 'reduce' }>(MOTION_TOGGLE_EVENT, { detail: { next } })
    );
  }
}

export function subscribeMobileMotionToggle(
  listener: (next: 'play' | 'reduce') => void
): () => void {
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<{ next: 'play' | 'reduce' }>).detail;
    if (detail?.next === 'play' || detail?.next === 'reduce') listener(detail.next);
  };
  window.addEventListener(MOTION_TOGGLE_EVENT, handler);
  return () => window.removeEventListener(MOTION_TOGGLE_EVENT, handler);
}

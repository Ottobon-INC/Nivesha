import type { VentureCard } from './types';

type IdentityFields = Pick<VentureCard, 'founder_name' | 'founder_title'> & { founder_identity_visible?: boolean };

/** The founder is shown only when the backend says so explicitly. A missing flag means hidden. */
export function isFounderVisible(venture: IdentityFields): boolean {
  return venture.founder_identity_visible === true;
}

export function getFounderDisplay(venture: IdentityFields): { visible: boolean; name: string; title: string | null } {
  return isFounderVisible(venture)
    ? { visible: true, name: venture.founder_name || 'Founder', title: venture.founder_title ?? null }
    : { visible: false, name: 'Founder', title: null };
}

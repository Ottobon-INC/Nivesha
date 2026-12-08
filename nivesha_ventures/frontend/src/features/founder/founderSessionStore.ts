/**
 * Isolated in-memory session state store for database-paused Founder development.
 * - Strictly scoped by authenticated user ID (prevents cross-account leaks).
 * - Never writes sensitive financial data or drafts to localStorage / sessionStorage.
 * - Never fabricates database persistence or authentication tokens.
 */
import type { FounderProfile, OnboardingAnalysisResult, VentureDetail } from '../../shared/types.ts';

export interface FounderBuilderIntent {
  mode: 'NEW_VENTURE' | 'EDIT_VENTURE';
  ventureId: string | null;
  initialStep: number;
  createdAtIso: string;
}

export interface FounderSessionDraftState {
  userId: string;
  isDatabaseDisconnected: boolean;
  onboardingAnswers: Record<string, any> | null;
  onboardingAnalysis: OnboardingAnalysisResult | null;
  founderProfile: Partial<FounderProfile> | null;
  venturesById: Record<string, VentureDetail>;
  activeVentureId: string | null;
  builderIntent: FounderBuilderIntent | null;
  lastUpdatedIso: string | null;
}

const sessionStoreByUser = new Map<string, FounderSessionDraftState>();
let activeAuthenticatedUserId: string | null = null;

/** Clear stale drafts on logout or account switch so no cross-account leakage occurs. */
export function syncFounderSessionAccount(userId: string | null | undefined): void {
  const nextId = userId || null;
  if (!nextId) {
    if (activeAuthenticatedUserId !== null || sessionStoreByUser.size > 0) {
      sessionStoreByUser.clear();
    }
    activeAuthenticatedUserId = null;
    return;
  }
  if (activeAuthenticatedUserId && activeAuthenticatedUserId !== nextId) {
    sessionStoreByUser.clear();
  }
  activeAuthenticatedUserId = nextId;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (evt) => {
    if (evt.key === 'nivesha_token' || evt.key === 'nivesha_user') {
      if (!evt.newValue) {
        sessionStoreByUser.clear();
        activeAuthenticatedUserId = null;
      }
    }
  });
}

function createEmptyState(userId: string): FounderSessionDraftState {
  return {
    userId,
    isDatabaseDisconnected: false,
    onboardingAnswers: null,
    onboardingAnalysis: null,
    founderProfile: null,
    venturesById: {},
    activeVentureId: null,
    builderIntent: null,
    lastUpdatedIso: null,
  };
}

export function getFounderSessionState(userId: string | null | undefined): FounderSessionDraftState | null {
  if (!userId) return null;
  const existing = sessionStoreByUser.get(userId);
  if (existing) return existing;
  const fresh = createEmptyState(userId);
  sessionStoreByUser.set(userId, fresh);
  return fresh;
}

export function saveOnboardingSessionDraft(
  userId: string,
  answers: Record<string, any>,
  analysis: OnboardingAnalysisResult | null,
  isDatabaseDisconnected: boolean
): FounderSessionDraftState {
  const state = getFounderSessionState(userId) || createEmptyState(userId);
  const next: FounderSessionDraftState = {
    ...state,
    isDatabaseDisconnected: state.isDatabaseDisconnected || isDatabaseDisconnected,
    onboardingAnswers: { ...answers },
    onboardingAnalysis: analysis,
    lastUpdatedIso: new Date().toISOString(),
  };
  sessionStoreByUser.set(userId, next);
  return next;
}

export function saveFounderProfileSessionDraft(
  userId: string,
  profile: Partial<FounderProfile>,
  isDatabaseDisconnected: boolean
): FounderSessionDraftState {
  const state = getFounderSessionState(userId) || createEmptyState(userId);
  const next: FounderSessionDraftState = {
    ...state,
    isDatabaseDisconnected: state.isDatabaseDisconnected || isDatabaseDisconnected,
    founderProfile: { ...(state.founderProfile || {}), ...profile },
    lastUpdatedIso: new Date().toISOString(),
  };
  sessionStoreByUser.set(userId, next);
  return next;
}

export function saveVentureSessionDraft(
  userId: string,
  venture: VentureDetail,
  isDatabaseDisconnected: boolean
): FounderSessionDraftState {
  const state = getFounderSessionState(userId) || createEmptyState(userId);
  const next: FounderSessionDraftState = {
    ...state,
    isDatabaseDisconnected: state.isDatabaseDisconnected || isDatabaseDisconnected,
    venturesById: {
      ...state.venturesById,
      [venture.id]: venture,
    },
    activeVentureId: venture.id,
    lastUpdatedIso: new Date().toISOString(),
  };
  sessionStoreByUser.set(userId, next);
  return next;
}

export function getActiveVentureSessionDraft(userId: string | null | undefined): VentureDetail | null {
  const state = getFounderSessionState(userId);
  if (!state || !state.activeVentureId) return null;
  return state.venturesById[state.activeVentureId] || null;
}

export function listVentureSessionDrafts(userId: string | null | undefined): VentureDetail[] {
  const state = getFounderSessionState(userId);
  if (!state) return [];
  return Object.values(state.venturesById);
}

export function setActiveVentureSelection(
  userId: string,
  ventureId: string | null
): FounderSessionDraftState {
  const state = getFounderSessionState(userId) || createEmptyState(userId);
  const next: FounderSessionDraftState = {
    ...state,
    activeVentureId: ventureId,
  };
  sessionStoreByUser.set(userId, next);
  return next;
}

export function setFounderBuilderIntent(
  userId: string,
  intent: Omit<FounderBuilderIntent, 'createdAtIso'>
): FounderSessionDraftState {
  const state = getFounderSessionState(userId) || createEmptyState(userId);
  const clampedStep = Math.min(7, Math.max(1, Number(intent.initialStep || 1)));
  const next: FounderSessionDraftState = {
    ...state,
    builderIntent: {
      mode: intent.mode,
      ventureId: intent.ventureId,
      initialStep: clampedStep,
      createdAtIso: new Date().toISOString(),
    },
    activeVentureId: intent.mode === 'EDIT_VENTURE' ? intent.ventureId : state.activeVentureId,
  };
  sessionStoreByUser.set(userId, next);
  return next;
}

export function peekFounderBuilderIntent(
  userId: string | null | undefined
): FounderBuilderIntent | null {
  const state = getFounderSessionState(userId);
  return state?.builderIntent || null;
}

export function consumeFounderBuilderIntent(
  userId: string | null | undefined
): FounderBuilderIntent | null {
  if (!userId) return null;
  const state = getFounderSessionState(userId);
  const intent = state?.builderIntent || null;
  if (state && intent) {
    sessionStoreByUser.set(userId, { ...state, builderIntent: null });
  }
  return intent;
}

export function clearFounderSessionState(userId?: string): void {
  if (userId) {
    sessionStoreByUser.delete(userId);
    if (activeAuthenticatedUserId === userId) {
      activeAuthenticatedUserId = null;
    }
  } else {
    sessionStoreByUser.clear();
    activeAuthenticatedUserId = null;
  }
}

export function isLikelyConnectionError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || '').toLowerCase();
  if (!msg) return false;
  // Never mask 401/403/422 validation or authorization errors as offline fallback!
  if (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('422') ||
    msg.includes('unauthorized') ||
    msg.includes('forbidden') ||
    msg.includes('required') ||
    msg.includes('cannot') ||
    msg.includes('invalid')
  ) {
    return false;
  }
  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('econnrefused') ||
    msg.includes('not found') ||
    msg.includes('error 5')
  );
}

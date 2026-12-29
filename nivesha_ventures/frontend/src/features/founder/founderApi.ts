/**
 * Founder-scoped API helpers preserving shared frontend/src/shared/api.ts boundaries.
 */
import { Api } from '../../shared/api';
import type { VentureDetail } from '../../shared/types';
import {
  buildOfflinePreviewProjection,
  type FounderPreviewMode,
} from './founderPreviewVisibility';

export { buildOfflinePreviewProjection, type FounderPreviewMode };

const DEFAULT_DEV_API_BASE = 'http://localhost:8000/api';

function readEnvFlag(key: string): string | undefined {
  const metaEnv =
    typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      : undefined;
  if (metaEnv && key in metaEnv) return metaEnv[key];
  const procEnv = (
    globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env;
  return procEnv?.[key];
}

export function resolveFounderApiBase(rawBase?: string): string {
  const candidate = (rawBase ?? readEnvFlag('VITE_API_BASE_URL') ?? '').trim().replace(/\/+$/, '');
  return candidate || DEFAULT_DEV_API_BASE;
}

const API_BASE = resolveFounderApiBase();

async function authorizedJsonRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = Api.getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!res.ok) {
    let errDetail = `Server error (${res.status})`;
    try {
      const errData = await res.json();
      if (errData?.detail) errDetail = String(errData.detail);
    } catch {
      // preserve HTTP status fallback
    }
    throw new Error(errDetail);
  }
  return res.json() as Promise<T>;
}

export async function fetchFounderVenturePreview(
  ventureId: string,
  mode: FounderPreviewMode
): Promise<VentureDetail> {
  const encodedId = encodeURIComponent(ventureId);
  const encodedMode = encodeURIComponent(mode);
  return authorizedJsonRequest<VentureDetail>(
    `/ventures/${encodedId}/preview?mode=${encodedMode}`
  );
}

export async function submitFounderOnboardingForVenture(
  answers: Record<string, any>,
  aiSummary?: string,
  ventureId?: string | null
): Promise<{
  status: string;
  message: string;
  founder_profile_id: string;
  venture_id: string;
  analysis: any;
}> {
  return authorizedJsonRequest('/onboarding/submit', {
    method: 'POST',
    body: JSON.stringify({
      answers,
      ai_summary: aiSummary,
      ...(ventureId ? { venture_id: ventureId } : {}),
    }),
  });
}

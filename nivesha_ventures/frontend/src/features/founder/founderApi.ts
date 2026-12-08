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

const API_BASE = 'http://localhost:8000/api';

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

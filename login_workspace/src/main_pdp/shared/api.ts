import { loadStoredSession } from '../../services/authClient';
import type { InvestorMandate, MatchCase, VentureDetail } from './types';

async function pdpFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const session = loadStoredSession();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (session?.accessToken && !session.accessToken.startsWith('demo-local-')) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }
  const res = await fetch(`/api${path}`, { ...init, headers });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { detail?: string };
      if (data?.detail) msg = data.detail;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export class Api {
  public static getVentureDetail(ventureId: string): Promise<VentureDetail> {
    return pdpFetch<VentureDetail>(`/ventures/${encodeURIComponent(ventureId)}`);
  }

  public static getMatchCases(): Promise<MatchCase[]> {
    return pdpFetch<MatchCase[]>('/matches');
  }

  public static getMyMandate(): Promise<InvestorMandate> {
    return pdpFetch<InvestorMandate>('/mandates/me');
  }

  public static createAppointment(payload: {
    venture_id: string;
    match_case_id?: string | null;
    meeting_purpose: string;
    preferred_times?: string[];
    notes?: string;
  }): Promise<unknown> {
    return pdpFetch('/appointments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
}

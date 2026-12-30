import { authorizedJson, loadStoredSession } from '../../services/session';
import type { InvestorMandate, MatchCase, VentureDetail } from './types';

function pdpFetch<T>(path: string, init?: RequestInit): Promise<T> {
  return authorizedJson<T>(`/api${path}`, loadStoredSession()?.accessToken ?? '', init);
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

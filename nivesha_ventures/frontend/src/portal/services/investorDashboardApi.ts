import type {
  AppointmentRequest,
  Connection,
  InvestorMandate,
  InvestorProfile,
  MatchCase,
  Message,
  RecommendedVentureMatch,
  VentureDetail,
} from '../types/nivesha';

export interface InvestorDashboardSnapshot {
  ventures: VentureDetail[];
  mandate: InvestorMandate | null;
  /** True only when the backend confirmed that this investor has not saved preferences yet. */
  preferencesNotSet?: boolean;
  investorProfile: InvestorProfile | null;
  matches: MatchCase[];
  recommendedMatches: RecommendedVentureMatch[];
  connections: Connection[];
  unreadMessages: Message[];
  appointments: AppointmentRequest[];
  backendReachable: boolean;
  errorMessage?: string | null;
}

async function authorizedJson<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...init?.headers,
    },
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { detail?: string };
      if (data?.detail) detail = data.detail;
    } catch {
      // ignore non-JSON error body
    }
    const err = new Error(detail) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return (await res.json()) as T;
}

async function fetchOptionalJson<T>(url: string, token: string): Promise<T | null> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    return null;
  }
  return (await res.json()) as T;
}

/** Null means the investor has not saved any preferences yet; other failures still throw. */
async function fetchMandate(token: string): Promise<InvestorMandate | null> {
  const res = await fetch('/api/mandates/me', { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not load your investment preferences (error ${res.status}).`);
  return (await res.json()) as InvestorMandate;
}

export async function fetchInvestorDashboardSnapshot(
  token: string,
  authMode: 'backend' | 'demo-local' | null,
): Promise<InvestorDashboardSnapshot> {
  if (authMode === 'demo-local' || !token || token.startsWith('demo-local-')) {
    return {
      ventures: [],
      mandate: null,
      investorProfile: null,
      matches: [],
      recommendedMatches: [],
      connections: [],
      unreadMessages: [],
      appointments: [],
      backendReachable: false,
      errorMessage:
        'Signed in using offline demo fallback because the Nivesha backend at http://localhost:8000 was unavailable. Start the backend server and sign in again to load real venture, mandate, connection, message, and meeting records.',
    };
  }

  try {
    const [
      venturesRes,
      mandateRes,
      investorProfile,
      matchesRes,
      recommendedRes,
      connectionsRes,
      unreadRes,
      appointmentsRes,
    ] = await Promise.allSettled([
      authorizedJson<VentureDetail[]>('/api/ventures', token),
      fetchMandate(token),
      fetchOptionalJson<InvestorProfile>('/api/mandates/investor-profile', token),
      authorizedJson<MatchCase[]>('/api/matches', token),
      authorizedJson<RecommendedVentureMatch[]>('/api/matches/recommended?limit=10', token),
      authorizedJson<Connection[]>('/api/connections', token),
      authorizedJson<Message[]>('/api/connections/messages/unread', token),
      authorizedJson<AppointmentRequest[]>('/api/appointments', token),
    ]);

    const firstRejected = [venturesRes, mandateRes].find((r) => r.status === 'rejected') as
      | PromiseRejectedResult
      | undefined;

    if (venturesRes.status === 'rejected' && mandateRes.status === 'rejected') {
      throw venturesRes.reason;
    }

    return {
      ventures: venturesRes.status === 'fulfilled' ? venturesRes.value : [],
      mandate: mandateRes.status === 'fulfilled' ? mandateRes.value : null,
      preferencesNotSet: mandateRes.status === 'fulfilled' && mandateRes.value === null,
      investorProfile: investorProfile.status === 'fulfilled' ? investorProfile.value : null,
      matches: matchesRes.status === 'fulfilled' ? matchesRes.value : [],
      recommendedMatches: recommendedRes.status === 'fulfilled' ? recommendedRes.value : [],
      connections: connectionsRes.status === 'fulfilled' ? connectionsRes.value : [],
      unreadMessages: unreadRes.status === 'fulfilled' ? unreadRes.value : [],
      appointments: appointmentsRes.status === 'fulfilled' ? appointmentsRes.value : [],
      backendReachable: true,
      errorMessage: firstRejected
        ? firstRejected.reason instanceof Error
          ? firstRejected.reason.message
          : 'Partial error loading investor data.'
        : null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Nivesha backend API.';
    const isNetwork = err instanceof TypeError;
    return {
      ventures: [],
      mandate: null,
      investorProfile: null,
      matches: [],
      recommendedMatches: [],
      connections: [],
      unreadMessages: [],
      appointments: [],
      backendReachable: !isNetwork,
      errorMessage: isNetwork
        ? 'Could not connect to Nivesha backend at http://localhost:8000. Start uvicorn and reload.'
        : message,
    };
  }
}

export async function updateMyInvestorMandate(
  payload: Partial<InvestorMandate> & { firm_name: string },
  token: string,
): Promise<InvestorMandate> {
  return authorizedJson<InvestorMandate>('/api/mandates/me', token, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function fetchRecommendedVentures(token: string): Promise<RecommendedVentureMatch[]> {
  return authorizedJson<RecommendedVentureMatch[]>('/api/matches/recommended?limit=10', token);
}

export async function fetchInvestorMatches(token: string): Promise<MatchCase[]> {
  return authorizedJson<MatchCase[]>('/api/matches', token);
}

export async function fetchInvestorVentures(token: string): Promise<VentureDetail[]> {
  return authorizedJson<VentureDetail[]>('/api/ventures', token);
}

export async function fetchApprovedVentureDetail(
  ventureId: string,
  token: string,
): Promise<VentureDetail> {
  return authorizedJson<VentureDetail>(`/api/ventures/${encodeURIComponent(ventureId)}`, token);
}

export async function requestVentureConnection(
  ventureId: string,
  note: string | undefined,
  token: string,
): Promise<Connection> {
  return authorizedJson<Connection>('/api/connections/request', token, {
    method: 'POST',
    body: JSON.stringify({ venture_id: ventureId, note: note?.trim() || undefined }),
  });
}

export async function submitInvestorConnectionConsent(
  connectionId: string,
  consent: boolean,
  token: string,
): Promise<Connection> {
  return authorizedJson<Connection>(
    `/api/connections/${encodeURIComponent(connectionId)}/consent`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({ consent }),
    },
  );
}

export async function fetchInvestorConnectionMessages(
  connectionId: string,
  token: string,
): Promise<Message[]> {
  return authorizedJson<Message[]>(
    `/api/connections/${encodeURIComponent(connectionId)}/messages`,
    token,
  );
}

export async function sendInvestorConnectionMessage(
  connectionId: string,
  content: string,
  token: string,
): Promise<Message> {
  return authorizedJson<Message>(
    `/api/connections/${encodeURIComponent(connectionId)}/messages`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({ content }),
    },
  );
}

export async function createInvestorAppointment(
  payload: {
    venture_id: string;
    match_case_id: string;
    meeting_purpose: string;
    sharing_scope?: string;
    preferred_times?: string[];
    notes?: string;
  },
  token: string,
): Promise<AppointmentRequest> {
  return authorizedJson<AppointmentRequest>('/api/appointments', token, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

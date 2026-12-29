import type {
  AppointmentRequest,
  Connection,
  FounderProfile,
  MatchCase,
  Message,
  VentureDetail,
} from '../types/nivesha';

export interface FounderDashboardSnapshot {
  ventures: VentureDetail[];
  founderProfile: FounderProfile | null;
  connections: Connection[];
  unreadMessages: Message[];
  appointments: AppointmentRequest[];
  matches: MatchCase[];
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
  try {
    return await authorizedJson<T>(url, token);
  } catch (err) {
    if ((err as { status?: number })?.status === 404) {
      return null;
    }
    return null;
  }
}

export async function fetchFounderDashboardSnapshot(
  token: string,
  authMode: 'backend' | 'demo-local' | null,
): Promise<FounderDashboardSnapshot> {
  if (authMode === 'demo-local' || !token || token.startsWith('demo-local-')) {
    return {
      ventures: [],
      founderProfile: null,
      connections: [],
      unreadMessages: [],
      appointments: [],
      matches: [],
      backendReachable: false,
      errorMessage:
        'Signed in using offline demo fallback because the Nivesha backend at http://localhost:8000 was unavailable. Start the backend server and sign in again to load real venture, connection, message, and meeting records.',
    };
  }

  try {
    const ventures = await authorizedJson<VentureDetail[]>('/api/ventures/me', token);

    const [founderProfile, connectionsRes, unreadRes, appointmentsRes, matchesRes] =
      await Promise.all([
        fetchOptionalJson<FounderProfile>('/api/onboarding/founder-profile', token),
        authorizedJson<Connection[]>('/api/connections', token).catch(() => []),
        authorizedJson<Message[]>('/api/connections/messages/unread', token).catch(() => []),
        authorizedJson<AppointmentRequest[]>('/api/appointments', token).catch(() => []),
        authorizedJson<MatchCase[]>('/api/matches', token).catch(() => []),
      ]);

    return {
      ventures,
      founderProfile,
      connections: connectionsRes,
      unreadMessages: unreadRes,
      appointments: appointmentsRes,
      matches: matchesRes,
      backendReachable: true,
      errorMessage: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Nivesha backend API.';
    const isNetwork = err instanceof TypeError;
    return {
      ventures: [],
      founderProfile: null,
      connections: [],
      unreadMessages: [],
      appointments: [],
      matches: [],
      backendReachable: !isNetwork,
      errorMessage: isNetwork
        ? 'Could not connect to Nivesha backend at http://localhost:8000. Start uvicorn and reload.'
        : message,
    };
  }
}

export async function fetchVenturePreview(
  ventureId: string,
  mode: 'INVESTOR_PRE_CONSENT' | 'INVESTOR_POST_CONSENT',
  token: string,
): Promise<VentureDetail> {
  return authorizedJson<VentureDetail>(
    `/api/ventures/${encodeURIComponent(ventureId)}/preview?mode=${mode}`,
    token,
  );
}

export async function submitFounderConnectionConsent(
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

export async function fetchConnectionMessages(
  connectionId: string,
  token: string,
): Promise<Message[]> {
  return authorizedJson<Message[]>(
    `/api/connections/${encodeURIComponent(connectionId)}/messages`,
    token,
  );
}

export async function sendConnectionMessage(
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

export async function fetchVentureCorrectionRequestsApi(
  ventureId: string,
  token: string,
): Promise<{
  items: import('../types/admin').CorrectionRequestRecord[];
  endpointSupported: boolean;
}> {
  try {
    const items = await authorizedJson<import('../types/admin').CorrectionRequestRecord[]>(
      `/api/ventures/${encodeURIComponent(ventureId)}/correction-requests`,
      token,
    );
    return { items, endpointSupported: true };
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 404 || status === 405 || status === 501) {
      return { items: [], endpointSupported: false };
    }
    throw err;
  }
}

export async function submitFounderCorrectionRequestApi(params: {
  ventureId: string;
  questionId: string;
  questionTitle: string;
  fieldPath: string;
  currentApprovedValue: string;
  proposedValue: string;
  reason: string;
  supportingReference?: string;
  expectedVentureVersion: number;
  token: string;
}): Promise<import('../types/admin').CorrectionRequestRecord> {
  return authorizedJson<import('../types/admin').CorrectionRequestRecord>(
    `/api/ventures/${encodeURIComponent(params.ventureId)}/correction-requests`,
    params.token,
    {
      method: 'POST',
      body: JSON.stringify({
        question_id: params.questionId,
        question_title: params.questionTitle,
        field_path: params.fieldPath,
        current_approved_value: params.currentApprovedValue,
        proposed_value: params.proposedValue,
        reason: params.reason,
        supporting_reference: params.supportingReference || null,
        expected_venture_version: params.expectedVentureVersion,
      }),
    },
  );
}

export async function resubmitFounderCorrectionRequestApi(params: {
  requestId: string;
  proposedValue: string;
  reason: string;
  founderReply: string;
  token: string;
}): Promise<import('../types/admin').CorrectionRequestRecord> {
  return authorizedJson<import('../types/admin').CorrectionRequestRecord>(
    `/api/correction-requests/${encodeURIComponent(params.requestId)}/resubmit`,
    params.token,
    {
      method: 'POST',
      body: JSON.stringify({
        proposed_value: params.proposedValue,
        reason: params.reason,
        founder_reply: params.founderReply,
      }),
    },
  );
}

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
import {
  authorizedJson,
  describeFailedParts,
  loadParts,
  OFFLINE_DEMO_MESSAGE,
  optionalJson,
} from './session';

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
  /** Parts that could not be loaded. Their lists are empty only because of that. */
  failedParts: string[];
  backendReachable: boolean;
  errorMessage?: string | null;
}

const PART_LABELS = {
  ventures: 'ventures',
  mandate: 'your investment preferences',
  investorProfile: 'your profile',
  matches: 'matches',
  recommendedMatches: 'recommended ventures',
  connections: 'your interests and conversations',
  unreadMessages: 'new messages',
  appointments: 'meetings',
};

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
      failedParts: Object.keys(PART_LABELS),
      backendReachable: false,
      errorMessage: OFFLINE_DEMO_MESSAGE,
    };
  }

  const { data, failed } = await loadParts<{
    ventures: VentureDetail[];
    mandate: InvestorMandate | null;
    investorProfile: InvestorProfile | null;
    matches: MatchCase[];
    recommendedMatches: RecommendedVentureMatch[];
    connections: Connection[];
    unreadMessages: Message[];
    appointments: AppointmentRequest[];
  }>({
    ventures: authorizedJson('/api/ventures', token),
    mandate: optionalJson('/api/mandates/me', token),
    investorProfile: optionalJson('/api/mandates/investor-profile', token),
    matches: authorizedJson('/api/matches', token),
    recommendedMatches: authorizedJson('/api/matches/recommended?limit=10', token),
    connections: authorizedJson('/api/connections', token),
    unreadMessages: authorizedJson('/api/connections/messages/unread', token),
    appointments: authorizedJson('/api/appointments', token),
  });
  const total = Object.keys(PART_LABELS).length;
  return {
    ventures: data.ventures ?? [],
    mandate: data.mandate ?? null,
    preferencesNotSet: !failed.includes('mandate') && !data.mandate,
    investorProfile: data.investorProfile ?? null,
    matches: data.matches ?? [],
    recommendedMatches: data.recommendedMatches ?? [],
    connections: data.connections ?? [],
    unreadMessages: data.unreadMessages ?? [],
    appointments: data.appointments ?? [],
    failedParts: failed,
    backendReachable: failed.length < total,
    errorMessage: describeFailedParts(failed, PART_LABELS, total),
  };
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

import type {
  AppointmentRequest,
  Connection,
  FounderProfile,
  MatchCase,
  Message,
  VentureDetail,
} from '../types/nivesha';
import {
  authorizedJson,
  describeFailedParts,
  loadParts,
  OFFLINE_DEMO_MESSAGE,
  optionalJson,
} from './session';
import { changedOnly, toPayload } from '../utils/ventureDetails';
import type { VentureDetailsDraft } from '../utils/ventureDetails';

export interface FounderDashboardSnapshot {
  ventures: VentureDetail[];
  founderProfile: FounderProfile | null;
  connections: Connection[];
  unreadMessages: Message[];
  appointments: AppointmentRequest[];
  matches: MatchCase[];
  /** Parts that could not be loaded. Their lists are empty only because of that. */
  failedParts: string[];
  backendReachable: boolean;
  errorMessage?: string | null;
}

const PART_LABELS = {
  ventures: 'your venture',
  founderProfile: 'your founder profile',
  connections: 'investor interest',
  unreadMessages: 'new messages',
  appointments: 'meetings',
  matches: 'updates',
};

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
      failedParts: Object.keys(PART_LABELS),
      backendReachable: false,
      errorMessage: OFFLINE_DEMO_MESSAGE,
    };
  }

  const { data, failed } = await loadParts<{
    ventures: VentureDetail[];
    founderProfile: FounderProfile | null;
    connections: Connection[];
    unreadMessages: Message[];
    appointments: AppointmentRequest[];
    matches: MatchCase[];
  }>({
    ventures: authorizedJson('/api/ventures/me', token),
    founderProfile: optionalJson('/api/onboarding/founder-profile', token),
    connections: authorizedJson('/api/connections', token),
    unreadMessages: authorizedJson('/api/connections/messages/unread', token),
    appointments: authorizedJson('/api/appointments', token),
    matches: authorizedJson('/api/matches', token),
  });
  const total = Object.keys(PART_LABELS).length;
  return {
    ventures: data.ventures ?? [],
    founderProfile: data.founderProfile ?? null,
    connections: data.connections ?? [],
    unreadMessages: data.unreadMessages ?? [],
    appointments: data.appointments ?? [],
    matches: data.matches ?? [],
    failedParts: failed,
    backendReachable: failed.length < total,
    errorMessage: describeFailedParts(failed, PART_LABELS, total),
  };
}

/** Creates the founder's venture, or saves what they changed. The server keeps it hidden from investors until it is published. */
export async function saveVentureDetails(
  draft: VentureDetailsDraft,
  venture: VentureDetail | null,
  token: string,
): Promise<VentureDetail> {
  if (!venture) {
    return authorizedJson<VentureDetail>('/api/ventures', token, {
      method: 'POST',
      body: JSON.stringify(toPayload(draft, null)),
    });
  }
  const changes = changedOnly(draft, venture);
  if (Object.keys(changes).length === 0) return venture;
  return authorizedJson<VentureDetail>(`/api/ventures/${encodeURIComponent(venture.id)}`, token, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  });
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

import type {
  AdminActivityEvent,
  AdminCopilotMessage,
  DiscoveryMeetingRecord,
  DueDiligenceItem,
  ExtractedFieldDraft,
  FounderEnquiry,
  InvestorEnquiry,
  VentureSourceMaterial,
} from '../types/admin';
import type { MeetingTemplate, VentureTemplateSession } from '../types/templates';
import { DEFAULT_MEETING_TEMPLATES } from '../data/meetingTemplates';
import type {
  AppointmentRequest,
  Connection,
  InvestorMandate,
  MatchCase,
  VentureDetail,
} from '../types/nivesha';

export interface AdminDashboardSnapshot {
  ventures: VentureDetail[];
  matches: MatchCase[];
  connections: Connection[];
  appointments: AppointmentRequest[];
  mandates: InvestorMandate[];
  backendReachable: boolean;
  errorMessage?: string | null;
}

const KEYS = {
  founderEnquiries: 'nv_admin_founder_enquiries_v1',
  investorEnquiries: 'nv_admin_investor_enquiries_v1',
  discoveryMeetings: 'nv_admin_discovery_meetings_v1',
  sourcesPrefix: 'nv_admin_sources_',
  draftsPrefix: 'nv_admin_drafts_',
  diligencePrefix: 'nv_admin_diligence_',
  activityPrefix: 'nv_admin_activity_',
  copilotPrefix: 'nv_admin_copilot_',
  templates: 'nv_admin_meeting_templates_v1',
  templateSessionsPrefix: 'nv_admin_tpl_sessions_',
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota failures
  }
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
      // ignore non-JSON body
    }
    const err = new Error(detail) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as T;
}

export async function fetchAdminDashboardSnapshot(token: string): Promise<AdminDashboardSnapshot> {
  try {
    const [venturesRes, matchesRes, connectionsRes, apptsRes, mandatesRes] =
      await Promise.allSettled([
        authorizedJson<VentureDetail[]>('/api/ventures', token),
        authorizedJson<MatchCase[]>('/api/matches', token),
        authorizedJson<Connection[]>('/api/connections', token),
        authorizedJson<AppointmentRequest[]>('/api/appointments', token),
        authorizedJson<InvestorMandate[]>('/api/mandates', token),
      ]);

    if (venturesRes.status === 'rejected' && matchesRes.status === 'rejected') {
      throw venturesRes.reason;
    }

    return {
      ventures: venturesRes.status === 'fulfilled' ? venturesRes.value : [],
      matches: matchesRes.status === 'fulfilled' ? matchesRes.value : [],
      connections: connectionsRes.status === 'fulfilled' ? connectionsRes.value : [],
      appointments: apptsRes.status === 'fulfilled' ? apptsRes.value : [],
      mandates: mandatesRes.status === 'fulfilled' ? mandatesRes.value : [],
      backendReachable: true,
      errorMessage: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to reach Nivesha backend API.';
    return {
      ventures: [],
      matches: [],
      connections: [],
      appointments: [],
      mandates: [],
      backendReachable: !(err instanceof TypeError),
      errorMessage: msg,
    };
  }
}

export async function fetchAdminVentureDetail(
  ventureId: string,
  token: string,
): Promise<VentureDetail> {
  return authorizedJson<VentureDetail>(`/api/ventures/${encodeURIComponent(ventureId)}`, token);
}

export async function fetchAdminVenturePreview(
  ventureId: string,
  mode: 'FOUNDER_FULL' | 'INVESTOR_PRE_CONSENT' | 'INVESTOR_POST_CONSENT',
  token: string,
): Promise<VentureDetail> {
  return authorizedJson<VentureDetail>(
    `/api/ventures/${encodeURIComponent(ventureId)}/preview?mode=${encodeURIComponent(mode)}`,
    token,
  );
}

export async function patchAdminVenture(
  ventureId: string,
  payload: Record<string, unknown>,
  token: string,
): Promise<VentureDetail> {
  return authorizedJson<VentureDetail>(`/api/ventures/${encodeURIComponent(ventureId)}`, token, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function reviewAdminMatchCase(
  matchCaseId: string,
  stage: string,
  token: string,
): Promise<MatchCase> {
  return authorizedJson<MatchCase>(
    `/api/matches/${encodeURIComponent(matchCaseId)}/review?stage=${encodeURIComponent(stage)}`,
    token,
    { method: 'PATCH' },
  );
}

export async function runAdminMatchCase(
  ventureId: string,
  mandateId: string,
  token: string,
): Promise<MatchCase> {
  return authorizedJson<MatchCase>('/api/matches/run', token, {
    method: 'POST',
    body: JSON.stringify({ venture_id: ventureId, mandate_id: mandateId }),
  });
}

export async function reviewAdminConnection(
  connectionId: string,
  approved: boolean,
  token: string,
): Promise<Connection> {
  return authorizedJson<Connection>(
    `/api/connections/${encodeURIComponent(connectionId)}/review`,
    token,
    { method: 'POST', body: JSON.stringify({ approved }) },
  );
}

export async function updateAdminAppointmentStatus(
  appointmentId: string,
  status: string,
  token: string,
): Promise<AppointmentRequest> {
  return authorizedJson<AppointmentRequest>(
    `/api/appointments/${encodeURIComponent(appointmentId)}/status?status=${encodeURIComponent(status)}`,
    token,
    { method: 'PATCH' },
  );
}

export async function askAdminCopilotApi(params: {
  message: string;
  ventureId?: string | null;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  token: string;
}): Promise<{
  reply: string;
  grounding_labels: string[];
  uncertainty_notes: string[];
}> {
  return authorizedJson('/api/ai/chat', params.token, {
    method: 'POST',
    body: JSON.stringify({
      message: params.message,
      venture_id: params.ventureId || null,
      context: 'REVIEWER',
      perspective: 'AUTO',
      history: params.history.slice(-6),
    }),
  });
}

// ─── Proposed Backend Contracts (Real HTTP calls — zero fake persistence) ─────
export async function extractCopilotV2Api(params: {
  ventureId: string;
  templateId: string;
  templateVersion: number;
  sourceName: string;
  rawText: string;
  token: string;
}): Promise<unknown> {
  return authorizedJson('/api/admin/copilot/extract', params.token, {
    method: 'POST',
    body: JSON.stringify({
      venture_id: params.ventureId,
      template_id: params.templateId,
      template_version: params.templateVersion,
      source_name: params.sourceName,
      raw_text: params.rawText,
    }),
  });
}

export async function fetchAdminCorrectionRequestsApi(
  token: string,
): Promise<import('../types/admin').CorrectionRequestRecord[]> {
  return authorizedJson('/api/admin/correction-requests', token);
}

export async function decideAdminCorrectionRequestApi(params: {
  requestId: string;
  action: import('../types/admin').CorrectionRequestDecisionAction;
  finalValue?: string;
  adminNote: string;
  expectedVentureVersion: number;
  token: string;
}): Promise<import('../types/admin').CorrectionRequestRecord> {
  return authorizedJson(
    `/api/admin/correction-requests/${encodeURIComponent(params.requestId)}/decision`,
    params.token,
    {
      method: 'POST',
      body: JSON.stringify({
        action: params.action,
        final_value: params.finalValue,
        admin_note: params.adminNote,
        expected_venture_version: params.expectedVentureVersion,
      }),
    },
  );
}

// ─── Scoped Local Workspace Stores (Pending Missing Backend Endpoints) ────────
export const adminWorkspaceStore = {
  loadFounderEnquiries(): FounderEnquiry[] {
    return safeReadJson<FounderEnquiry[]>(KEYS.founderEnquiries, []);
  },
  saveFounderEnquiries(items: FounderEnquiry[]): void {
    safeWriteJson(KEYS.founderEnquiries, items);
  },
  loadInvestorEnquiries(): InvestorEnquiry[] {
    return safeReadJson<InvestorEnquiry[]>(KEYS.investorEnquiries, []);
  },
  saveInvestorEnquiries(items: InvestorEnquiry[]): void {
    safeWriteJson(KEYS.investorEnquiries, items);
  },
  loadDiscoveryMeetings(): DiscoveryMeetingRecord[] {
    return safeReadJson<DiscoveryMeetingRecord[]>(KEYS.discoveryMeetings, []);
  },
  saveDiscoveryMeetings(items: DiscoveryMeetingRecord[]): void {
    safeWriteJson(KEYS.discoveryMeetings, items);
  },
  loadSources(ventureId: string): VentureSourceMaterial[] {
    return safeReadJson<VentureSourceMaterial[]>(`${KEYS.sourcesPrefix}${ventureId}`, []);
  },
  saveSources(ventureId: string, items: VentureSourceMaterial[]): void {
    safeWriteJson(`${KEYS.sourcesPrefix}${ventureId}`, items);
  },
  loadDrafts(ventureId: string): ExtractedFieldDraft[] {
    return safeReadJson<ExtractedFieldDraft[]>(`${KEYS.draftsPrefix}${ventureId}`, []);
  },
  saveDrafts(ventureId: string, items: ExtractedFieldDraft[]): void {
    safeWriteJson(`${KEYS.draftsPrefix}${ventureId}`, items);
  },
  loadDiligenceOverrides(ventureId: string): Record<string, Partial<DueDiligenceItem>> {
    return safeReadJson<Record<string, Partial<DueDiligenceItem>>>(
      `${KEYS.diligencePrefix}${ventureId}`,
      {},
    );
  },
  saveDiligenceOverrides(
    ventureId: string,
    overrides: Record<string, Partial<DueDiligenceItem>>,
  ): void {
    safeWriteJson(`${KEYS.diligencePrefix}${ventureId}`, overrides);
  },
  loadActivity(ventureId: string): AdminActivityEvent[] {
    return safeReadJson<AdminActivityEvent[]>(`${KEYS.activityPrefix}${ventureId}`, []);
  },
  appendActivity(ventureId: string, event: AdminActivityEvent): AdminActivityEvent[] {
    const prev = safeReadJson<AdminActivityEvent[]>(`${KEYS.activityPrefix}${ventureId}`, []);
    const next = [event, ...prev];
    safeWriteJson(`${KEYS.activityPrefix}${ventureId}`, next);
    return next;
  },
  loadCopilotMessages(adminId: string, contextKey: string): AdminCopilotMessage[] {
    return safeReadJson<AdminCopilotMessage[]>(
      `${KEYS.copilotPrefix}${adminId}_${contextKey}`,
      [],
    );
  },
  saveCopilotMessages(
    adminId: string,
    contextKey: string,
    messages: AdminCopilotMessage[],
  ): void {
    safeWriteJson(`${KEYS.copilotPrefix}${adminId}_${contextKey}`, messages.slice(-40));
  },
  loadTemplates(): MeetingTemplate[] {
    const saved = safeReadJson<MeetingTemplate[] | null>(KEYS.templates, null);
    if (
      saved &&
      saved.length === 4 &&
      !saved.some((t) => t.id === 'TPL-V2-RE' || t.id === 'TPL-V2-GEN') &&
      saved.some((t) => t.id === 'TPL-V2-FILM-40' && t.questions?.length === 40) &&
      saved.some((t) => t.id === 'TPL-V2-CONST' && t.questions?.length === 40) &&
      saved.every(
        (t) =>
          t.version >= 2 &&
          (t.id === 'TPL-V2-CONST' || t.id === 'TPL-V2-FILM-40'
            ? t.questions?.length === 40
            : t.questions?.length === 9),
      )
    ) {
      return saved;
    }
    return DEFAULT_MEETING_TEMPLATES;
  },
  saveTemplates(templates: MeetingTemplate[]): void {
    safeWriteJson(KEYS.templates, templates);
  },
  loadVentureTemplateSessions(ventureId: string): VentureTemplateSession[] {
    return safeReadJson<VentureTemplateSession[]>(
      `${KEYS.templateSessionsPrefix}${ventureId}`,
      [],
    );
  },
  saveVentureTemplateSessions(
    ventureId: string,
    sessions: VentureTemplateSession[],
  ): void {
    safeWriteJson(`${KEYS.templateSessionsPrefix}${ventureId}`, sessions);
  },
};

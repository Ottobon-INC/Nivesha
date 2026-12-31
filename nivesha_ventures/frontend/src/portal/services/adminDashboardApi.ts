import type {
  AccountSummary,
  AdminActivityEvent,
  AdminCopilotMessage,
  DiscoveryMeetingRecord,
  DueDiligenceItem,
  EnquiryRow,
  ExtractedFieldDraft,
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
import { fromFounderForm, fromInvestorForm } from '../utils/enquiries';
import type { NewEnquiry, NewFounderEnquiry, NewInvestorEnquiry } from '../utils/enquiries';
import { authorizedJson, describeFailedParts, loadParts } from './session';

export interface AdminDashboardSnapshot {
  ventures: VentureDetail[];
  matches: MatchCase[];
  connections: Connection[];
  appointments: AppointmentRequest[];
  mandates: InvestorMandate[];
  accounts: AccountSummary[];
  enquiries: EnquiryRow[];
  /** Parts that could not be loaded. Their lists are empty only because of that. */
  failedParts: string[];
  backendReachable: boolean;
  errorMessage?: string | null;
}

const KEYS = {
  oldEnquiries: 'nv_admin_enquiries_to_move_v1',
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

const PART_LABELS = {
  ventures: 'ventures',
  matches: 'matches',
  connections: 'connections',
  appointments: 'meetings',
  mandates: 'investor preferences',
  accounts: 'accounts',
  enquiries: 'enquiries',
};

export async function fetchAdminDashboardSnapshot(token: string): Promise<AdminDashboardSnapshot> {
  const { data, failed } = await loadParts<{
    ventures: VentureDetail[];
    matches: MatchCase[];
    connections: Connection[];
    appointments: AppointmentRequest[];
    mandates: InvestorMandate[];
    accounts: AccountSummary[];
    enquiries: EnquiryRow[];
  }>({
    ventures: authorizedJson('/api/ventures', token),
    matches: authorizedJson('/api/matches', token),
    connections: authorizedJson('/api/connections', token),
    appointments: authorizedJson('/api/appointments', token),
    mandates: authorizedJson('/api/mandates', token),
    accounts: authorizedJson('/api/accounts', token),
    enquiries: authorizedJson('/api/admin/enquiries', token),
  });
  const total = Object.keys(PART_LABELS).length;
  return {
    ventures: data.ventures ?? [],
    matches: data.matches ?? [],
    connections: data.connections ?? [],
    appointments: data.appointments ?? [],
    mandates: data.mandates ?? [],
    accounts: data.accounts ?? [],
    enquiries: data.enquiries ?? [],
    failedParts: failed,
    backendReachable: failed.length < total,
    errorMessage: describeFailedParts(failed, PART_LABELS, total),
  };
}

export const addEnquiry = (enquiry: NewEnquiry, token: string) =>
  authorizedJson<EnquiryRow>('/api/admin/enquiries', token, { method: 'POST', body: JSON.stringify(enquiry) });

export type EnquiryChange = Partial<Pick<EnquiryRow, 'status' | 'internalNotes' | 'ventureId' | 'investorId'>>;

export const updateEnquiry = (id: string, change: EnquiryChange, token: string) =>
  authorizedJson<EnquiryRow>(`/api/admin/enquiries/${encodeURIComponent(id)}`, token, {
    method: 'PATCH',
    body: JSON.stringify(change),
  });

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

/** Everything an admin reads before publishing. */
const READ_BEFORE_PUBLISHING = [
  'company_name', 'tag_line', 'business_context', 'sector', 'location', 'stage', 'capital_target', 'ticket_min',
  'ticket_max', 'capital_structures', 'proposed_arrangement', 'arrangement_details', 'operating_track_record',
  'growth_plan', 'continuity_plan', 'custom_answers', 'due_diligence_findings', 'missing_information', 'venture_story',
  'verification_status', 'version',
];

/**
 * Saves only if the fields still hold what this admin was looking at. If another admin or the founder changed them
 * in the meantime, the server refuses and nothing is overwritten. Publishing checks the whole venture.
 */
export async function patchAdminVenture(
  seen: VentureDetail,
  payload: Record<string, unknown>,
  token: string,
): Promise<VentureDetail> {
  const fields = 'verification_status' in payload ? READ_BEFORE_PUBLISHING : Object.keys(payload);
  const values = seen as unknown as Record<string, unknown>;
  const based_on = Object.fromEntries(fields.filter((f) => f in values).map((f) => [f, values[f]]));
  return authorizedJson<VentureDetail>(`/api/ventures/${encodeURIComponent(seen.id)}`, token, {
    method: 'PATCH',
    body: JSON.stringify({ ...payload, based_on }),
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
  correctedFields: string[];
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
        corrected_fields: params.correctedFields,
        admin_note: params.adminNote,
        expected_venture_version: params.expectedVentureVersion,
      }),
    },
  );
}

// ─── Scoped Local Workspace Stores (Pending Missing Backend Endpoints) ────────
export const adminWorkspaceStore = {
  /** Enquiries saved in this browser before there was a shared list, waiting to be moved there. */
  loadOldEnquiries(): NewEnquiry[] {
    return [
      ...safeReadJson<NewFounderEnquiry[]>(KEYS.founderEnquiries, []).map(fromFounderForm),
      ...safeReadJson<NewInvestorEnquiry[]>(KEYS.investorEnquiries, []).map(fromInvestorForm),
      ...safeReadJson<NewEnquiry[]>(KEYS.oldEnquiries, []),
    ];
  },
  saveOldEnquiries(items: NewEnquiry[]): void {
    safeWriteJson(KEYS.oldEnquiries, items);
    safeWriteJson(KEYS.founderEnquiries, []);
    safeWriteJson(KEYS.investorEnquiries, []);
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

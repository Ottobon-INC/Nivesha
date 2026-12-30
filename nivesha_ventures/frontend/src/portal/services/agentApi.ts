// Minimal client for the Admin-only agent server (login_workspace/server). Reuses the existing bearer token.
// Base URL: VITE_AGENT_API_BASE if set (e.g. http://127.0.0.1:8787/agent-api), otherwise same-origin /agent-api
// (requires a dev proxy). Anything other than a JSON response from the agent server is treated as "unavailable" —
// never as a stored or assumed permission state. No localStorage is used.
import { portalFetch, PortalRequestError } from './session';
import type {
  PermissionEvidence,
  PermissionHistoryEvent,
  PermissionsResponse,
  RecordPermissionInput,
} from '../data/founderPermissions';
import type { DraftRow, ExtractionRequest, FiState, InternalFactRow, Readiness, SourceSummary, UploadResult } from '../data/agentSources';

const AGENT_API_BASE: string = (import.meta.env.VITE_AGENT_API_BASE as string | undefined)?.replace(/\/$/, '') || '/agent-api';

export class AgentApiError extends Error {
  readonly status: number;
  /** True when the agent server could not be reached or did not answer as the agent server. */
  readonly unavailable: boolean;
  /** Validation errors returned by the agent server (for example a model response that failed validation). */
  readonly details: string[];
  constructor(message: string, status: number, unavailable: boolean, details: string[] = []) {
    super(message);
    this.status = status;
    this.unavailable = unavailable;
    this.details = details;
  }
}

async function agentJson<T>(path: string, token: string, body?: unknown, binary?: Blob): Promise<T> {
  const isRead = body === undefined && !binary;
  let res: Response;
  try {
    res = await portalFetch(
      `${AGENT_API_BASE}${path}`,
      token,
      {
        method: isRead ? 'GET' : 'POST',
        headers: binary
          ? { 'Content-Type': 'application/octet-stream' }
          : body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: binary ?? (body === undefined ? undefined : JSON.stringify(body)),
        cache: 'no-store',
      },
      // Only reads are sent again after a renewal, until the agent server confirms that repeating a save is safe
      { resend: isRead, endOnRepeated401: false },
    );
  } catch (err) {
    if (err instanceof PortalRequestError) throw new AgentApiError(err.message, err.status, err.status === 503);
    throw new AgentApiError('The agent service is unavailable.', 0, true);
  }
  const isJson = (res.headers.get('content-type') ?? '').startsWith('application/json');
  if (!isJson) throw new AgentApiError('The agent service is unavailable.', res.status, true);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new AgentApiError('The agent service returned an unreadable response.', res.status, true);
  }
  if (!res.ok) {
    const msg = (data as { error?: unknown })?.error;
    const errors = (data as { errors?: unknown })?.errors;
    throw new AgentApiError(
      typeof msg === 'string' ? msg : `Request failed (${res.status})`, res.status, res.status === 503,
      Array.isArray(errors) ? errors.filter((e): e is string => typeof e === 'string').slice(0, 50) : [],
    );
  }
  return data as T;
}

const v = (ventureId: string) => `/ventures/${encodeURIComponent(ventureId)}`;

export const fetchPermissions = (ventureId: string, token: string) => agentJson<PermissionsResponse>(`${v(ventureId)}/permissions`, token);
export const fetchPermissionHistory = (ventureId: string, token: string, type?: string) =>
  agentJson<PermissionHistoryEvent[]>(`${v(ventureId)}/permissions/history${type ? `?type=${encodeURIComponent(type)}` : ''}`, token);
export const recordPermission = (ventureId: string, token: string, input: RecordPermissionInput) =>
  agentJson<PermissionHistoryEvent>(`${v(ventureId)}/permissions`, token, input);
export const withdrawPermission = (ventureId: string, token: string, eventId: string, input: Partial<RecordPermissionInput>) =>
  agentJson<PermissionHistoryEvent>(`${v(ventureId)}/permissions/events/${encodeURIComponent(eventId)}/withdraw`, token, input);
export const fetchPermissionEvidence = (ventureId: string, token: string, eventId: string) =>
  agentJson<PermissionEvidence>(`${v(ventureId)}/permissions/events/${encodeURIComponent(eventId)}/evidence`, token);

/** SHA-256 of a file computed in the browser, so a document-specific permission can be recorded before upload. */
export async function sha256OfFile(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---- Founder Intelligence (Phase 2A): documents, extraction and draft review. Admin-only. ----
export const fetchReadiness = (ventureId: string, token: string) => agentJson<Readiness>(`${v(ventureId)}/founder-intelligence/readiness`, token);
export const fetchAgentSources = (ventureId: string, token: string) => agentJson<SourceSummary[]>(`${v(ventureId)}/sources`, token);
export const fetchDrafts = (ventureId: string, token: string) => agentJson<{ drafts: DraftRow[]; internalFacts: InternalFactRow[] }>(`${v(ventureId)}/drafts`, token);
export const fetchFounderIntelligence = (ventureId: string, token: string) => agentJson<FiState>(`${v(ventureId)}/founder-intelligence`, token);
export const runExtraction = (ventureId: string, token: string, body: ExtractionRequest) =>
  agentJson<{ persisted: boolean; templateKey: string | null; saved?: { staged: unknown[]; unchanged: string[]; internalFacts: string[]; conflicts: number; researchTasks: number } }>(
    `${v(ventureId)}/founder-intelligence/run`, token, body);
export const decideDraft = (ventureId: string, token: string, draftId: string, decision: 'approve' | 'reject') =>
  agentJson<{ ok: true }>(`${v(ventureId)}/drafts/${encodeURIComponent(draftId)}/${decision}`, token, {});

export interface UploadMeta {
  kind: string;
  confidentialityLevel: string;
  transcriptOrigin?: 'RECORDING' | 'MANUAL_NOTES';
  meetingId?: string;
  recordedAt?: string;
}
/** Uploads the raw file bytes (large-file endpoint). Permission is checked by the server before the file is read. */
export function uploadAgentDocument(ventureId: string, token: string, file: File, meta: UploadMeta) {
  const q = new URLSearchParams({ fileName: file.name.slice(0, 200), kind: meta.kind, confidentialityLevel: meta.confidentialityLevel });
  if (meta.transcriptOrigin) q.set('transcriptOrigin', meta.transcriptOrigin);
  if (meta.meetingId) q.set('meetingId', meta.meetingId);
  if (meta.recordedAt) q.set('recordedAt', meta.recordedAt);
  return agentJson<UploadResult>(`${v(ventureId)}/documents/upload?${q.toString()}`, token, undefined, file);
}

// ---- Founder Intelligence: clarifications, report, extensions and research (Admin), and founder clarifications. ----
export type ClarificationRow = Record<string, string | number | null>;
export interface ReportItem { label: string; value: string; evidenceClass: string; refs: string[] }
export interface IntelligenceReport { version: string; runId: string | null; generatedAt: string; provider: { name: string | null; model: string | null; developmentMock: boolean }; sections: Array<{ number: number; title: string; note?: string; items: ReportItem[] }> }
export const fetchClarifications = (ventureId: string, token: string) =>
  agentJson<{ ready: boolean; items: ClarificationRow[]; revisions: ClarificationRow[] }>(`${v(ventureId)}/clarifications`, token);
export const clarificationsFromPlan = (ventureId: string, token: string) => agentJson<{ created: number; skippedDuplicates: string[] }>(`${v(ventureId)}/clarifications/from-plan`, token, {});
export const clarificationAction = (ventureId: string, token: string, id: string, action: string, note?: string) =>
  agentJson<ClarificationRow>(`${v(ventureId)}/clarifications/${encodeURIComponent(id)}/${action}`, token, note ? { note } : {});
export const proposeFromClarification = (ventureId: string, token: string, id: string, canonicalPath: string, displayValue: string) =>
  agentJson<{ staged: unknown[] }>(`${v(ventureId)}/clarifications/${encodeURIComponent(id)}/propose-update`, token, { canonicalPath, displayValue });
export const fetchIntelligenceReport = (ventureId: string, token: string) => agentJson<IntelligenceReport>(`${v(ventureId)}/founder-intelligence/report`, token);
export const fetchExtensions = (ventureId: string, token: string) =>
  agentJson<{ runId: string | null; records: Array<Record<string, unknown>>; gaps: Array<Record<string, unknown>>; note: string }>(`${v(ventureId)}/extensions`, token);
export const fetchResearch = (ventureId: string, token: string) =>
  agentJson<{ externalResearchEnabled: boolean; note: string; tasks: Array<Record<string, unknown>>; permission: { allowed: boolean; state: string } }>(`${v(ventureId)}/research`, token);

export interface FounderClarification { id: string; question: string; status: 'Pending' | 'Submitted' | 'Closed'; lifecycleStatus: string; releasedAt: string | null; response: string | null; respondedAt: string | null }
export const fetchFounderClarifications = (token: string) =>
  agentJson<{ ventures: Array<{ id: string; name: string | null; clarifications: FounderClarification[] }> }>(`/founder/clarifications`, token);
export const fetchFounderApprovedProfile = (token: string) =>
  agentJson<{ ventures: Array<{ id: string; name: string | null; approved: Array<{ field: string; value: string; period: string | null; approvedAt: string | null }> }> }>(`/founder/profile`, token);
export const respondToClarification = (token: string, id: string, response: string) =>
  agentJson<{ ok: true }>(`/founder/clarifications/${encodeURIComponent(id)}/respond`, token, { response });

// Founder permissions: shared identifiers and display helpers for the agent server, the Admin UI and tests.
// Six independent permissions. A decision about one never authorizes another. Permissions are recorded only by an
// authenticated Admin from evidence provided by the founder or an authorized representative; they are never inferred
// from uploads, conversations, venture records, AI output, investor-connection consent or Admin approval.

export const PERMISSION_TYPES = [
  'MEETING_RECORDING',
  'DOCUMENT_PROCESSING',
  'INDEPENDENT_VERIFICATION',
  'EXTERNAL_RESEARCH',
  'INVESTOR_DISCLOSURE',
  'SUMMARY_APPROVAL',
] as const;
export type PermissionType = (typeof PERMISSION_TYPES)[number];

export const PERMISSION_LABELS: Record<PermissionType, string> = {
  MEETING_RECORDING: 'Meeting recording',
  DOCUMENT_PROCESSING: 'Document processing',
  INDEPENDENT_VERIFICATION: 'Independent verification',
  EXTERNAL_RESEARCH: 'External research',
  INVESTOR_DISCLOSURE: 'Investor disclosure',
  SUMMARY_APPROVAL: 'Business summary approval',
};

/** Statuses an Admin can record. EXPIRED is derived from the expiry; NOT_REQUESTED is the default. */
export const PERMISSION_EVENT_STATUSES = ['REQUESTED', 'GRANTED', 'DECLINED', 'WITHDRAWN'] as const;
export type PermissionEventStatus = (typeof PERMISSION_EVENT_STATUSES)[number];

export const EFFECTIVE_STATES = ['NOT_REQUESTED', 'REQUESTED', 'GRANTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED'] as const;
export type EffectiveState = (typeof EFFECTIVE_STATES)[number];

export const STATE_LABELS: Record<EffectiveState | 'UNAVAILABLE', string> = {
  NOT_REQUESTED: 'Not requested',
  REQUESTED: 'Requested',
  GRANTED: 'Granted',
  DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn',
  EXPIRED: 'Expired',
  UNAVAILABLE: 'Unavailable',
};

export const SCOPE_TYPES = ['VENTURE', 'DOCUMENT', 'MEETING', 'SUMMARY_VERSION'] as const;
export type ScopeType = (typeof SCOPE_TYPES)[number];

export const SCOPE_LABELS: Record<ScopeType, string> = {
  VENTURE: 'Whole venture',
  DOCUMENT: 'Specific document',
  MEETING: 'Specific meeting',
  SUMMARY_VERSION: 'Specific summary version',
};

/** Scopes each permission may be recorded for. Recording is per meeting; summary approval is per version. */
export const ALLOWED_SCOPES: Record<PermissionType, readonly ScopeType[]> = {
  MEETING_RECORDING: ['MEETING'],
  DOCUMENT_PROCESSING: ['VENTURE', 'DOCUMENT'],
  INDEPENDENT_VERIFICATION: ['VENTURE'],
  EXTERNAL_RESEARCH: ['VENTURE'],
  INVESTOR_DISCLOSURE: ['VENTURE'],
  SUMMARY_APPROVAL: ['SUMMARY_VERSION'],
};

export const SUBJECT_TYPES = ['FOUNDER', 'AUTHORIZED_REPRESENTATIVE'] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];
export const SUBJECT_LABELS: Record<SubjectType, string> = { FOUNDER: 'Founder', AUTHORIZED_REPRESENTATIVE: 'Authorized representative' };

export const EVIDENCE_TYPES = ['SIGNED_FORM', 'EMAIL_CONFIRMATION', 'WRITTEN_COMMUNICATION', 'EXISTING_CONSENT_RECORD', 'RECORDED_STATEMENT'] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];
export const EVIDENCE_LABELS: Record<EvidenceType, string> = {
  SIGNED_FORM: 'Signed permission form',
  EMAIL_CONFIRMATION: 'Documented email confirmation',
  WRITTEN_COMMUNICATION: 'Authorized written communication',
  EXISTING_CONSENT_RECORD: 'Existing Admin-recorded consent record',
  RECORDED_STATEMENT: 'Explicit statement in an authorized recording or transcript',
};

/** Meeting transcripts must declare whether they come from a recording or from manually written notes. */
export const TRANSCRIPT_ORIGINS = ['RECORDING', 'MANUAL_NOTES'] as const;
export type TranscriptOrigin = (typeof TRANSCRIPT_ORIGINS)[number];

// ---- API shapes (evidence references are never included in list/history responses) ----
export interface PermissionScopeState {
  scopeType: ScopeType;
  resourceRef: string;
  state: EffectiveState;
  eventId: string;
  effectiveAt: string;
  expiresAt: string | null;
  recordedAt: string;
  purpose: string | null;
  subjectType: SubjectType;
  subjectName: string;
}
export interface PermissionTypeState {
  type: PermissionType;
  scopes: PermissionScopeState[];
}
export interface PermissionsResponse {
  ventureId: string;
  asOf: string;
  permissions: PermissionTypeState[];
}
export interface PermissionHistoryEvent {
  id: string;
  permissionType: PermissionType;
  scopeType: ScopeType;
  resourceRef: string;
  status: PermissionEventStatus;
  subjectType: SubjectType;
  subjectName: string;
  subjectRole: string;
  authorityBasis: string;
  purpose: string | null;
  evidenceType: EvidenceType | null;
  hasEvidence: boolean;
  effectiveAt: string;
  expiresAt: string | null;
  withdrawnAt: string | null;
  previousEventId: string | null;
  notes: string | null;
  recordedBy: string;
  recordedAt: string;
}
export interface PermissionEvidence {
  eventId: string;
  evidenceType: EvidenceType | null;
  evidenceRef: string | null;
  authorityEvidenceRef: string | null;
  subjectType: SubjectType;
  subjectName: string;
  subjectRole: string;
  authorityBasis: string;
}
export interface RecordPermissionInput {
  permissionType: PermissionType;
  status: PermissionEventStatus;
  scopeType: ScopeType;
  resourceRef?: string;
  subjectType: SubjectType;
  subjectName: string;
  subjectRole: string;
  authorityBasis: string;
  authorityEvidenceRef?: string;
  purpose?: string;
  evidenceType?: EvidenceType;
  evidenceRef?: string;
  effectiveAt?: string;
  expiresAt?: string;
  notes?: string;
  expectedPreviousEventId?: string;
}

// ---- Admin panel display ----
export interface PanelRow {
  type: PermissionType;
  label: string;
  /** Overall status shown for the permission. UNAVAILABLE when the permission service cannot be reached. */
  status: EffectiveState | 'UNAVAILABLE';
  scopes: PermissionScopeState[];
  latest: PermissionScopeState | null;
}

/**
 * Builds the six panel rows. When the service is unavailable every row is UNAVAILABLE (never a stored or assumed
 * state). With data, a type with no events is NOT_REQUESTED; otherwise the most recently recorded scope is shown.
 */
export function panelRows(result: { ok: true; data: PermissionsResponse } | { ok: false }): PanelRow[] {
  return PERMISSION_TYPES.map((type) => {
    if (!result.ok) return { type, label: PERMISSION_LABELS[type], status: 'UNAVAILABLE', scopes: [], latest: null };
    const scopes = result.data.permissions.find((p) => p.type === type)?.scopes ?? [];
    const latest = scopes.reduce<PermissionScopeState | null>((a, s) => (!a || s.recordedAt > a.recordedAt ? s : a), null);
    return { type, label: PERMISSION_LABELS[type], status: latest ? latest.state : 'NOT_REQUESTED', scopes, latest };
  });
}

export const NO_EVIDENCE_TEXT = 'No evidence recorded';
/** History-list indicator only: says whether evidence exists, never what it is. */
export function evidenceAvailability(e: { hasEvidence: boolean }): 'Evidence recorded' | typeof NO_EVIDENCE_TEXT {
  return e.hasEvidence ? 'Evidence recorded' : NO_EVIDENCE_TEXT;
}

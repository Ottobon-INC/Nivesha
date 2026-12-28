// Founder permissions (Admin-only, append-only). Six independent permission types; effective state is resolved per
// venture, permission type, scope and resource from the most recent event only, so a later decline, withdrawal or
// expiry can never be undone by an older grant. Nothing here infers permission from other records.
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  ALLOWED_SCOPES,
  EVIDENCE_TYPES,
  PERMISSION_EVENT_STATUSES,
  PERMISSION_LABELS,
  PERMISSION_TYPES,
  SCOPE_TYPES,
  SUBJECT_TYPES,
  TRANSCRIPT_ORIGINS,
} from '../src/portal/data/founderPermissions.ts';
import type {
  EffectiveState,
  EvidenceType,
  PermissionEventStatus,
  PermissionEvidence,
  PermissionHistoryEvent,
  PermissionScopeState,
  PermissionsResponse,
  PermissionType,
  ScopeType,
  SubjectType,
  TranscriptOrigin,
} from '../src/portal/data/founderPermissions.ts';

const list = (xs: readonly string[]) => xs.map((x) => `'${x}'`).join(',');

export const PERMISSION_SCHEMA = `
CREATE TABLE IF NOT EXISTS founder_permission_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  venture_id TEXT NOT NULL,
  permission_type TEXT NOT NULL CHECK (permission_type IN (${list(PERMISSION_TYPES)})),
  scope_type TEXT NOT NULL CHECK (scope_type IN (${list(SCOPE_TYPES)})),
  resource_ref TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (${list(PERMISSION_EVENT_STATUSES)})),
  subject_type TEXT NOT NULL CHECK (subject_type IN (${list(SUBJECT_TYPES)})),
  subject_name TEXT NOT NULL,
  subject_role TEXT NOT NULL,
  authority_basis TEXT NOT NULL,
  authority_evidence_ref TEXT,
  purpose TEXT,
  evidence_type TEXT CHECK (evidence_type IS NULL OR evidence_type IN (${list(EVIDENCE_TYPES)})),
  evidence_ref TEXT,
  effective_at TEXT NOT NULL,
  expires_at TEXT,
  withdrawn_at TEXT,
  previous_event_id TEXT REFERENCES founder_permission_events(id),
  notes TEXT,
  recorded_by TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  CHECK ((scope_type = 'VENTURE' AND resource_ref = '') OR (scope_type <> 'VENTURE' AND resource_ref <> '')),
  CHECK (status <> 'GRANTED' OR (purpose IS NOT NULL AND evidence_type IS NOT NULL AND evidence_ref IS NOT NULL)),
  CHECK (subject_type <> 'AUTHORIZED_REPRESENTATIVE' OR authority_evidence_ref IS NOT NULL),
  CHECK (status <> 'WITHDRAWN' OR withdrawn_at IS NOT NULL),
  CHECK (expires_at IS NULL OR status = 'GRANTED'),
  CHECK (NOT (permission_type = 'MEETING_RECORDING' AND status = 'GRANTED' AND evidence_type = 'RECORDED_STATEMENT'))
);
CREATE INDEX IF NOT EXISTS fpe_scope ON founder_permission_events (venture_id, permission_type, scope_type, resource_ref, seq);
CREATE TRIGGER IF NOT EXISTS fpe_no_update BEFORE UPDATE ON founder_permission_events
  BEGIN SELECT RAISE(ABORT, 'permission history is append-only'); END;
CREATE TRIGGER IF NOT EXISTS fpe_no_delete BEFORE DELETE ON founder_permission_events
  BEGIN SELECT RAISE(ABORT, 'permission history is append-only'); END;
CREATE TRIGGER IF NOT EXISTS fpe_previous_same_scope BEFORE INSERT ON founder_permission_events
  WHEN NEW.previous_event_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM founder_permission_events p WHERE p.id = NEW.previous_event_id AND p.venture_id = NEW.venture_id
      AND p.permission_type = NEW.permission_type AND p.scope_type = NEW.scope_type AND p.resource_ref = NEW.resource_ref)
  BEGIN SELECT RAISE(ABORT, 'previous event must belong to the same venture, permission and scope'); END;
CREATE TABLE IF NOT EXISTS source_permission_basis (
  source_id TEXT PRIMARY KEY REFERENCES sources(id),
  venture_id TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('DOCUMENT', ${list(TRANSCRIPT_ORIGINS)})),
  meeting_id TEXT,
  recorded_at TEXT,
  processing_event_id TEXT NOT NULL REFERENCES founder_permission_events(id),
  recording_event_id TEXT REFERENCES founder_permission_events(id),
  checked_by TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  CHECK (origin <> 'RECORDING' OR (meeting_id IS NOT NULL AND recorded_at IS NOT NULL AND recording_event_id IS NOT NULL))
);
CREATE TRIGGER IF NOT EXISTS spb_no_update BEFORE UPDATE ON source_permission_basis
  BEGIN SELECT RAISE(ABORT, 'source permission basis is append-only'); END;
CREATE TRIGGER IF NOT EXISTS spb_no_delete BEFORE DELETE ON source_permission_basis
  BEGIN SELECT RAISE(ABORT, 'source permission basis is append-only'); END;
`;

export class PermissionError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface EventRow {
  seq: number;
  id: string;
  venture_id: string;
  permission_type: PermissionType;
  scope_type: ScopeType;
  resource_ref: string;
  status: PermissionEventStatus;
  subject_type: SubjectType;
  subject_name: string;
  subject_role: string;
  authority_basis: string;
  authority_evidence_ref: string | null;
  purpose: string | null;
  evidence_type: EvidenceType | null;
  evidence_ref: string | null;
  effective_at: string;
  expires_at: string | null;
  withdrawn_at: string | null;
  previous_event_id: string | null;
  notes: string | null;
  recorded_by: string;
  recorded_at: string;
}

export interface NormalizedPermissionInput {
  permissionType: PermissionType;
  status: PermissionEventStatus;
  scopeType: ScopeType;
  resourceRef: string;
  subjectType: SubjectType;
  subjectName: string;
  subjectRole: string;
  authorityBasis: string;
  authorityEvidenceRef: string | null;
  purpose: string | null;
  evidenceType: EvidenceType | null;
  evidenceRef: string | null;
  effectiveAt: string;
  expiresAt: string | null;
  notes: string | null;
  expectedPreviousEventId: string | null;
}

export interface PermissionCheck {
  allowed: boolean;
  state: EffectiveState;
  eventId: string | null;
  reason: string;
}

const RESOURCE_PATTERNS: Record<Exclude<ScopeType, 'VENTURE'>, RegExp> = {
  DOCUMENT: /^[0-9a-f]{64}$/,
  MEETING: /^[A-Za-z0-9][A-Za-z0-9 _.:/-]{0,119}$/,
  SUMMARY_VERSION: /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,59}$/,
};
/** A job title alone is not authority (directors, MDs, employees and presenters are not presumed authorized). */
const TITLE_ONLY = /^(the\s+)?(managing\s+director|director|md|ceo|cfo|coo|cto|chairman|chairperson|partner|employee|manager|presenter|founder'?s?\s+(assistant|associate)|consultant|accountant|advisor|adviser)\.?$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const text = (v: unknown, field: string, min: number, max: number, required: boolean): string | null => {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
    if (required) throw new PermissionError(400, `${field} is required`);
    return null;
  }
  if (typeof v !== 'string') throw new PermissionError(400, `${field} must be text`);
  const t = v.trim();
  if (t.length < min || t.length > max) throw new PermissionError(400, `${field} must be ${min}–${max} characters`);
  return t;
};
const oneOf = <T extends string>(v: unknown, field: string, allowed: readonly T[]): T => {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) throw new PermissionError(400, `${field} must be one of ${allowed.join(', ')}`);
  return v as T;
};
const isoTime = (v: unknown, field: string): string | null => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw new PermissionError(400, `${field} must be an ISO date-time`);
  const ms = Date.parse(v);
  if (!Number.isFinite(ms)) throw new PermissionError(400, `${field} must be an ISO date-time`);
  return new Date(ms).toISOString();
};

/** Validates an Admin's permission record. Throws PermissionError(400) with a specific reason. */
export function validatePermissionInput(raw: Record<string, unknown>, nowIso: string): NormalizedPermissionInput {
  const permissionType = oneOf(raw.permissionType, 'permissionType', PERMISSION_TYPES);
  const status = oneOf(raw.status, 'status', PERMISSION_EVENT_STATUSES);
  const scopeType = oneOf(raw.scopeType, 'scopeType', SCOPE_TYPES);
  if (!ALLOWED_SCOPES[permissionType].includes(scopeType)) {
    throw new PermissionError(400, `${PERMISSION_LABELS[permissionType]} can only be recorded for: ${ALLOWED_SCOPES[permissionType].join(', ')}`);
  }
  let resourceRef = '';
  if (scopeType === 'VENTURE') {
    if (typeof raw.resourceRef === 'string' && raw.resourceRef.trim()) throw new PermissionError(400, 'resourceRef must be empty for whole-venture scope');
  } else {
    resourceRef = typeof raw.resourceRef === 'string' ? raw.resourceRef.trim() : '';
    if (!RESOURCE_PATTERNS[scopeType].test(resourceRef)) {
      throw new PermissionError(400, scopeType === 'DOCUMENT' ? 'resourceRef must be the document SHA-256 (64 hex characters)' : `resourceRef is not a valid ${scopeType.toLowerCase().replace('_', ' ')} reference`);
    }
  }

  const subjectType = oneOf(raw.subjectType, 'subjectType', SUBJECT_TYPES);
  const subjectName = text(raw.subjectName, 'subjectName', 2, 120, true)!;
  const subjectRole = text(raw.subjectRole, 'subjectRole', 2, 120, true)!;
  const authorityBasis = text(raw.authorityBasis, 'authorityBasis', 3, 300, true)!;
  const authorityEvidenceRef = text(raw.authorityEvidenceRef, 'authorityEvidenceRef', 3, 500, subjectType === 'AUTHORIZED_REPRESENTATIVE');
  if (subjectType === 'AUTHORIZED_REPRESENTATIVE' && TITLE_ONLY.test(authorityBasis)) {
    throw new PermissionError(400, 'a role or title alone is not authority; state the basis (for example a board resolution or power of attorney) and its evidence');
  }

  const purpose = text(raw.purpose, 'purpose', 3, 500, status === 'GRANTED');
  const evidenceType = raw.evidenceType === undefined || raw.evidenceType === null || raw.evidenceType === '' ? null : oneOf(raw.evidenceType, 'evidenceType', EVIDENCE_TYPES);
  const evidenceRef = text(raw.evidenceRef, 'evidenceRef', 3, 500, false);
  const notes = text(raw.notes, 'notes', 1, 1000, false);
  if (status === 'GRANTED') {
    if (!evidenceType || !evidenceRef) throw new PermissionError(400, 'a grant requires the evidence type and an evidence reference provided by the founder or representative');
    if (permissionType === 'MEETING_RECORDING' && evidenceType === 'RECORDED_STATEMENT') {
      throw new PermissionError(400, 'recording permission must exist before recording; a recording cannot authorize itself');
    }
  }
  if ((status === 'DECLINED' || status === 'WITHDRAWN') && !evidenceRef && !notes) {
    throw new PermissionError(400, 'record how the decision was communicated (evidence reference or notes)');
  }
  if (evidenceRef && !evidenceType) throw new PermissionError(400, 'evidenceType is required with an evidence reference');

  const nowMs = Date.parse(nowIso);
  const effectiveAt = isoTime(raw.effectiveAt, 'effectiveAt') ?? nowIso;
  if (Date.parse(effectiveAt) > nowMs + 60_000) throw new PermissionError(400, 'effectiveAt cannot be in the future');
  if (Date.parse(effectiveAt) < Date.parse('2000-01-01T00:00:00Z')) throw new PermissionError(400, 'effectiveAt is out of range');
  const expiresAt = isoTime(raw.expiresAt, 'expiresAt');
  if (expiresAt) {
    if (status !== 'GRANTED') throw new PermissionError(400, 'only a grant can carry an expiry');
    if (Date.parse(expiresAt) <= Math.max(nowMs, Date.parse(effectiveAt))) throw new PermissionError(400, 'expiresAt must be in the future and after effectiveAt');
  }
  const prev = raw.expectedPreviousEventId;
  const expectedPreviousEventId = prev === undefined || prev === null || prev === '' ? null : typeof prev === 'string' && UUID.test(prev) ? prev : (() => { throw new PermissionError(400, 'expectedPreviousEventId must be an event id'); })();

  return {
    permissionType, status, scopeType, resourceRef, subjectType, subjectName, subjectRole, authorityBasis, authorityEvidenceRef,
    purpose, evidenceType, evidenceRef, effectiveAt, expiresAt, notes, expectedPreviousEventId,
  };
}

export class PermissionStore {
  private readonly db: DatabaseSync;
  private readonly clock: () => string;

  constructor(db: DatabaseSync, clock: () => string = () => new Date().toISOString()) {
    this.db = db;
    this.clock = clock;
  }

  private latest(ventureId: string, type: PermissionType, scopeType: ScopeType, resourceRef: string): EventRow | undefined {
    return this.db
      .prepare('SELECT * FROM founder_permission_events WHERE venture_id = ? AND permission_type = ? AND scope_type = ? AND resource_ref = ? ORDER BY seq DESC LIMIT 1')
      .get(ventureId, type, scopeType, resourceRef) as EventRow | undefined;
  }

  private stateOf(row: EventRow | undefined, atIso: string): EffectiveState {
    if (!row) return 'NOT_REQUESTED';
    if (row.status === 'GRANTED' && row.expires_at && row.expires_at <= atIso) return 'EXPIRED';
    return row.status;
  }

  private audit(ventureId: string, actor: string, action: string, entityId: string, detail: unknown): void {
    this.db.prepare('INSERT INTO audit_log VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(), ventureId, actor, action, 'founder_permission', entityId, JSON.stringify(detail), this.clock());
  }

  /** Records one permission event provided by the founder or an authorized representative. */
  record(ventureId: string, raw: Record<string, unknown>, actor: string): PermissionHistoryEvent {
    const nowIso = this.clock();
    const input = validatePermissionInput(raw, nowIso);
    const current = this.latest(ventureId, input.permissionType, input.scopeType, input.resourceRef);
    if (input.expectedPreviousEventId !== null && input.expectedPreviousEventId !== (current?.id ?? null)) {
      throw new PermissionError(409, 'permission history changed since it was loaded; reload and try again');
    }
    if (input.status === 'WITHDRAWN' && this.stateOf(current, nowIso) !== 'GRANTED') {
      throw new PermissionError(409, 'only a currently granted permission can be withdrawn');
    }
    if (input.evidenceType === 'EXISTING_CONSENT_RECORD') {
      const ok = input.evidenceRef && UUID.test(input.evidenceRef)
        && this.db.prepare("SELECT 1 FROM consent_events WHERE id = ? AND venture_id = ? AND origin = 'admin_recorded'").get(input.evidenceRef, ventureId);
      if (!ok) throw new PermissionError(400, 'evidenceRef must identify an Admin-recorded consent record of this venture');
    }
    const id = randomUUID();
    this.db
      .prepare(`INSERT INTO founder_permission_events (id, venture_id, permission_type, scope_type, resource_ref, status, subject_type, subject_name,
                subject_role, authority_basis, authority_evidence_ref, purpose, evidence_type, evidence_ref, effective_at, expires_at, withdrawn_at,
                previous_event_id, notes, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, ventureId, input.permissionType, input.scopeType, input.resourceRef, input.status, input.subjectType, input.subjectName,
        input.subjectRole, input.authorityBasis, input.authorityEvidenceRef, input.purpose, input.evidenceType, input.evidenceRef,
        input.effectiveAt, input.expiresAt, input.status === 'WITHDRAWN' ? input.effectiveAt : null, current?.id ?? null, input.notes, actor, nowIso);
    this.audit(ventureId, actor, 'permission.record', id, { type: input.permissionType, status: input.status, scope: input.scopeType });
    return toHistory(this.db.prepare('SELECT * FROM founder_permission_events WHERE id = ?').get(id) as unknown as EventRow);
  }

  /**
   * Withdraws a currently granted permission. The event must be the latest for its scope. The person withdrawing
   * defaults to the subject of the grant; a different person must be supplied with their own authority details.
   */
  withdraw(ventureId: string, eventId: string, raw: Record<string, unknown>, actor: string): PermissionHistoryEvent {
    const g = this.db.prepare('SELECT * FROM founder_permission_events WHERE id = ? AND venture_id = ?').get(eventId, ventureId) as unknown as EventRow | undefined;
    if (!g) throw new PermissionError(404, 'permission event not found for this venture');
    const subjectGiven = typeof raw.subjectName === 'string' && raw.subjectName.trim() !== '';
    return this.record(ventureId, {
      ...(subjectGiven ? {} : {
        subjectType: g.subject_type, subjectName: g.subject_name, subjectRole: g.subject_role,
        authorityBasis: g.authority_basis, authorityEvidenceRef: g.authority_evidence_ref,
      }),
      ...raw,
      permissionType: g.permission_type, scopeType: g.scope_type, resourceRef: g.resource_ref,
      status: 'WITHDRAWN', expiresAt: undefined, purpose: raw.purpose ?? g.purpose, expectedPreviousEventId: eventId,
    }, actor);
  }

  /**
   * Reusable prerequisite check for a future, manually triggered "Do Due Diligence" action. Not wired to any
   * endpoint or executor in Phase 1. All listed permissions must be currently granted; none implies another.
   */
  dueDiligencePrerequisites(ventureId: string, approvedSummaryVersion: string | null): { ready: boolean; missing: Array<{ type: PermissionType; reason: string }> } {
    const missing: Array<{ type: PermissionType; reason: string }> = [];
    const needs: Array<[PermissionType, string | undefined]> = [
      ['SUMMARY_APPROVAL', approvedSummaryVersion ?? undefined],
      ['INDEPENDENT_VERIFICATION', undefined],
      ['EXTERNAL_RESEARCH', undefined],
    ];
    for (const [type, ref] of needs) {
      const c = this.check(ventureId, type, ref);
      if (!c.allowed) missing.push({ type, reason: approvedSummaryVersion || type !== 'SUMMARY_APPROVAL' ? c.reason : 'no approved summary version' });
    }
    return { ready: missing.length === 0, missing };
  }

  /** Current effective state of every recorded scope, grouped by the six types (types with no events have no scopes). */
  effective(ventureId: string): PermissionsResponse {
    const asOf = this.clock();
    const rows = this.db
      .prepare(`SELECT e.* FROM founder_permission_events e JOIN (
                  SELECT permission_type, scope_type, resource_ref, MAX(seq) AS seq FROM founder_permission_events WHERE venture_id = ?
                  GROUP BY permission_type, scope_type, resource_ref) m ON m.seq = e.seq ORDER BY e.seq`)
      .all(ventureId) as unknown as EventRow[];
    return {
      ventureId,
      asOf,
      permissions: PERMISSION_TYPES.map((type) => ({
        type,
        scopes: rows.filter((r) => r.permission_type === type).map((r): PermissionScopeState => ({
          scopeType: r.scope_type, resourceRef: r.resource_ref, state: this.stateOf(r, asOf), eventId: r.id, effectiveAt: r.effective_at,
          expiresAt: r.expires_at, recordedAt: r.recorded_at, purpose: r.purpose, subjectType: r.subject_type, subjectName: r.subject_name,
        })),
      })),
    };
  }

  history(ventureId: string, type?: PermissionType): PermissionHistoryEvent[] {
    const rows = (type
      ? this.db.prepare('SELECT * FROM founder_permission_events WHERE venture_id = ? AND permission_type = ? ORDER BY seq').all(ventureId, type)
      : this.db.prepare('SELECT * FROM founder_permission_events WHERE venture_id = ? ORDER BY seq').all(ventureId)) as unknown as EventRow[];
    return rows.map(toHistory);
  }

  /** Evidence references for one event of this venture (audited). */
  evidence(ventureId: string, eventId: string, actor: string): PermissionEvidence {
    const r = this.db.prepare('SELECT * FROM founder_permission_events WHERE id = ? AND venture_id = ?').get(eventId, ventureId) as unknown as EventRow | undefined;
    if (!r) throw new PermissionError(404, 'permission event not found for this venture');
    this.audit(ventureId, actor, 'permission.evidence.view', eventId, {});
    return {
      eventId: r.id, evidenceType: r.evidence_type, evidenceRef: r.evidence_ref, authorityEvidenceRef: r.authority_evidence_ref,
      subjectType: r.subject_type, subjectName: r.subject_name, subjectRole: r.subject_role, authorityBasis: r.authority_basis,
    };
  }

  /**
   * Reusable check. Considers the whole-venture scope (where the type allows it) and the specific resource scope.
   * A specific decline/withdrawal/expiry always denies. A whole-venture denial denies unless a specific grant was
   * recorded after it. Otherwise any current grant allows. No events means Not Requested (denied).
   */
  check(ventureId: string, type: PermissionType, resourceRef?: string): PermissionCheck {
    const at = this.clock();
    const allowed = ALLOWED_SCOPES[type];
    const specificScope = allowed.find((s) => s !== 'VENTURE');
    const ventureRow = allowed.includes('VENTURE') ? this.latest(ventureId, type, 'VENTURE', '') : undefined;
    const specificRow = specificScope && resourceRef ? this.latest(ventureId, type, specificScope, resourceRef) : undefined;
    if (!allowed.includes('VENTURE') && !resourceRef) {
      return { allowed: false, state: 'NOT_REQUESTED', eventId: null, reason: `${PERMISSION_LABELS[type]} must be checked for a specific ${specificScope?.toLowerCase().replace('_', ' ')}` };
    }
    const vs = this.stateOf(ventureRow, at);
    const ss = this.stateOf(specificRow, at);
    const denying = (s: EffectiveState) => s === 'DECLINED' || s === 'WITHDRAWN' || s === 'EXPIRED';
    const deny = (state: EffectiveState, row: EventRow | undefined, why: string): PermissionCheck => ({ allowed: false, state, eventId: row?.id ?? null, reason: `${PERMISSION_LABELS[type]} permission ${why}` });
    if (specificRow && denying(ss)) return deny(ss, specificRow, `is ${ss.toLowerCase()} for this ${specificScope?.toLowerCase().replace('_', ' ')}`);
    if (ventureRow && denying(vs) && !(specificRow && ss === 'GRANTED' && specificRow.seq > ventureRow.seq)) return deny(vs, ventureRow, `is ${vs.toLowerCase()} for this venture`);
    if (specificRow && ss === 'GRANTED') return { allowed: true, state: 'GRANTED', eventId: specificRow.id, reason: 'granted for this resource' };
    if (ventureRow && vs === 'GRANTED') return { allowed: true, state: 'GRANTED', eventId: ventureRow.id, reason: 'granted for this venture' };
    const state: EffectiveState = specificRow ? ss : ventureRow ? vs : 'NOT_REQUESTED';
    return deny(state, specificRow ?? ventureRow, state === 'REQUESTED' ? 'has been requested but not granted' : 'has not been granted');
  }

  require(ventureId: string, type: PermissionType, resourceRef?: string): PermissionCheck {
    const c = this.check(ventureId, type, resourceRef);
    if (!c.allowed) throw new PermissionError(403, c.reason);
    return c;
  }

  /** Recording permission must be granted, currently valid, and effective no later than the recording time. */
  requireRecording(ventureId: string, meetingId: string, recordedAtIso: string): PermissionCheck {
    const c = this.require(ventureId, 'MEETING_RECORDING', meetingId);
    const row = this.db.prepare('SELECT * FROM founder_permission_events WHERE id = ?').get(c.eventId) as unknown as EventRow;
    if (row.effective_at > recordedAtIso) throw new PermissionError(403, 'Meeting recording permission was not in effect when the recording was made');
    if (row.expires_at && row.expires_at <= recordedAtIso) throw new PermissionError(403, 'Meeting recording permission had expired when the recording was made');
    return c;
  }

  /**
   * Checks the permissions needed to store and process a source before it is stored or parsed. Meeting transcripts
   * must state their origin; recordings additionally need recording permission for that meeting.
   */
  authorizeSource(ventureId: string, sha256: string, transcript: { required: boolean; origin?: unknown; meetingId?: unknown; recordedAt?: unknown }): SourceBasis {
    let origin: SourceBasis['origin'] = 'DOCUMENT';
    let meetingId: string | null = null;
    let recordedAt: string | null = null;
    let recordingEventId: string | null = null;
    if (transcript.required) {
      origin = oneOf(transcript.origin, 'transcriptOrigin', TRANSCRIPT_ORIGINS) as TranscriptOrigin;
      if (origin === 'RECORDING') {
        meetingId = typeof transcript.meetingId === 'string' ? transcript.meetingId.trim() : '';
        if (!RESOURCE_PATTERNS.MEETING.test(meetingId)) throw new PermissionError(400, 'meetingId is required for a transcript of a recording');
        recordedAt = isoTime(transcript.recordedAt, 'recordedAt');
        if (!recordedAt) throw new PermissionError(400, 'recordedAt is required for a transcript of a recording');
        recordingEventId = this.requireRecording(ventureId, meetingId, recordedAt).eventId;
      }
    }
    const processing = this.require(ventureId, 'DOCUMENT_PROCESSING', sha256);
    return { origin, meetingId, recordedAt, processingEventId: processing.eventId!, recordingEventId };
  }

  saveSourceBasis(ventureId: string, sourceId: string, basis: SourceBasis, actor: string): void {
    this.db.prepare('INSERT INTO source_permission_basis VALUES (?,?,?,?,?,?,?,?,?)')
      .run(sourceId, ventureId, basis.origin, basis.meetingId, basis.recordedAt, basis.processingEventId, basis.recordingEventId, actor, this.clock());
  }

  /** Re-checks a stored source at processing time; sources without a recorded basis are refused (fail closed). */
  requireSourceProcessing(ventureId: string, source: { id: string; fileName: string }): void {
    const b = this.db.prepare(`SELECT b.origin, b.meeting_id, b.recorded_at, s.sha256 FROM source_permission_basis b JOIN sources s ON s.id = b.source_id
                               WHERE b.source_id = ? AND b.venture_id = ? AND s.venture_id = ?`).get(source.id, ventureId, ventureId) as
      | { origin: string; meeting_id: string | null; recorded_at: string | null; sha256: string }
      | undefined;
    if (!b) throw new PermissionError(403, `source "${source.fileName}" has no recorded processing permission basis`);
    this.require(ventureId, 'DOCUMENT_PROCESSING', b.sha256);
    if (b.origin === 'RECORDING') this.requireRecording(ventureId, b.meeting_id!, b.recorded_at!);
  }
}

export interface SourceBasis {
  origin: 'DOCUMENT' | TranscriptOrigin;
  meetingId: string | null;
  recordedAt: string | null;
  processingEventId: string;
  recordingEventId: string | null;
}

function toHistory(r: EventRow): PermissionHistoryEvent {
  return {
    id: r.id, permissionType: r.permission_type, scopeType: r.scope_type, resourceRef: r.resource_ref, status: r.status,
    subjectType: r.subject_type, subjectName: r.subject_name, subjectRole: r.subject_role, authorityBasis: r.authority_basis,
    purpose: r.purpose, evidenceType: r.evidence_type, hasEvidence: Boolean(r.evidence_ref || r.authority_evidence_ref),
    effectiveAt: r.effective_at, expiresAt: r.expires_at, withdrawnAt: r.withdrawn_at, previousEventId: r.previous_event_id,
    notes: r.notes, recordedBy: r.recorded_by, recordedAt: r.recorded_at,
  };
}

export const isPermissionType = (v: unknown): v is PermissionType => typeof v === 'string' && (PERMISSION_TYPES as readonly string[]).includes(v);

// Founder Intelligence clarification tracking: an additive, versioned, opt-in migration plus the lifecycle store.
//
// The shared backend has no equivalent storage (checked: no clarification or information-request model), so this is
// the single source of truth for FI clarifications. The migration only CREATEs new tables; it never alters or reads
// existing tables, and it is applied only when explicitly requested (never implicitly to an existing database).
// Founders see only released questions and their own responses: internal Admin notes are never returned to them.
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const CLARIFICATION_MIGRATION = {
  version: 'fi-clarifications-v1',
  up: `
CREATE TABLE IF NOT EXISTS fi_schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fi_clarifications (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, run_id TEXT, template_key TEXT, question_id TEXT, data_point_index INTEGER,
  field_path TEXT, dedupe_key TEXT NOT NULL, question_text TEXT NOT NULL, reason TEXT NOT NULL, admin_note TEXT,
  evidence_refs_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL CHECK (status IN ('Draft','Pending Admin approval','Approved for founder','Awaiting founder response','Founder responded','Under Admin review','Resolved','Rejected','Withdrawn')),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, approved_by TEXT, approved_at TEXT, released_by TEXT, released_at TEXT,
  founder_response TEXT, response_source_id TEXT, responded_by TEXT, responded_at TEXT,
  resolution_note TEXT, resolved_by TEXT, resolved_at TEXT, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS fi_clarifications_open_dedupe ON fi_clarifications (venture_id, dedupe_key)
  WHERE status NOT IN ('Resolved','Rejected','Withdrawn');
CREATE TABLE IF NOT EXISTS fi_clarification_revisions (
  id TEXT PRIMARY KEY, clarification_id TEXT NOT NULL REFERENCES fi_clarifications(id), venture_id TEXT NOT NULL,
  from_status TEXT, to_status TEXT NOT NULL, actor TEXT NOT NULL, actor_role TEXT NOT NULL, at TEXT NOT NULL, snapshot_json TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS fi_clarification_revisions_no_update BEFORE UPDATE ON fi_clarification_revisions
BEGIN SELECT RAISE(ABORT, 'clarification revisions are append-only'); END;
CREATE TRIGGER IF NOT EXISTS fi_clarification_revisions_no_delete BEFORE DELETE ON fi_clarification_revisions
BEGIN SELECT RAISE(ABORT, 'clarification revisions are append-only'); END;
`,
  down: `
DROP TRIGGER IF EXISTS fi_clarification_revisions_no_update;
DROP TRIGGER IF EXISTS fi_clarification_revisions_no_delete;
DROP TABLE IF EXISTS fi_clarification_revisions;
DROP INDEX IF EXISTS fi_clarifications_open_dedupe;
DROP TABLE IF EXISTS fi_clarifications;
DELETE FROM fi_schema_migrations WHERE version = 'fi-clarifications-v1';
`,
};

export function migrationApplied(db: DatabaseSync): boolean {
  const t = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='fi_schema_migrations'").get();
  return !!t && !!db.prepare('SELECT 1 FROM fi_schema_migrations WHERE version = ?').get(CLARIFICATION_MIGRATION.version);
}
export function applyClarificationMigration(db: DatabaseSync, at = new Date().toISOString()): void {
  db.exec('BEGIN');
  try {
    db.exec(CLARIFICATION_MIGRATION.up);
    db.prepare('INSERT OR IGNORE INTO fi_schema_migrations VALUES (?,?)').run(CLARIFICATION_MIGRATION.version, at);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
export function rollbackClarificationMigration(db: DatabaseSync): void {
  db.exec('BEGIN');
  try {
    db.exec(CLARIFICATION_MIGRATION.down);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const CLARIFICATION_STATUSES = [
  'Draft', 'Pending Admin approval', 'Approved for founder', 'Awaiting founder response', 'Founder responded', 'Under Admin review', 'Resolved', 'Rejected', 'Withdrawn',
] as const;
export type ClarificationStatus = (typeof CLARIFICATION_STATUSES)[number];
export type ClarificationAction = 'submit' | 'approve' | 'return' | 'release' | 'review' | 'resolve' | 'follow_up' | 'reject' | 'withdraw';

/** Admin transitions. Founders can only respond (Awaiting founder response -> Founder responded). */
const TRANSITIONS: Record<ClarificationAction, { from: ClarificationStatus[]; to: ClarificationStatus }> = {
  submit: { from: ['Draft'], to: 'Pending Admin approval' },
  approve: { from: ['Pending Admin approval'], to: 'Approved for founder' },
  return: { from: ['Pending Admin approval'], to: 'Draft' },
  release: { from: ['Approved for founder'], to: 'Awaiting founder response' },
  review: { from: ['Founder responded'], to: 'Under Admin review' },
  resolve: { from: ['Under Admin review'], to: 'Resolved' },
  follow_up: { from: ['Under Admin review'], to: 'Awaiting founder response' },
  reject: { from: ['Draft', 'Pending Admin approval', 'Under Admin review'], to: 'Rejected' },
  withdraw: { from: ['Draft', 'Pending Admin approval', 'Approved for founder', 'Awaiting founder response'], to: 'Withdrawn' },
};
export const isClarificationAction = (a: string): a is ClarificationAction => a in TRANSITIONS;

export class ClarificationError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface NewClarification {
  runId?: string | null;
  templateKey?: string | null;
  questionId?: string | null;
  dataPointIndex?: number | null;
  fieldPath?: string | null;
  questionText: string;
  reason: string;
  adminNote?: string | null;
  evidenceRefs?: Array<{ sourceId: string; location: string }>;
}
type Row = Record<string, unknown>;

/** Founder-safe projection: no internal notes, evidence references, run IDs or reviewer identities. */
export function founderView(r: Row) {
  return {
    id: r.id, question: r.question_text, status: r.status === 'Awaiting founder response' ? 'Pending' : r.status === 'Resolved' || r.status === 'Rejected' || r.status === 'Withdrawn' ? 'Closed' : 'Submitted',
    lifecycleStatus: r.status, releasedAt: r.released_at, response: r.founder_response, respondedAt: r.responded_at,
  };
}

export class ClarificationStore {
  private readonly db: DatabaseSync;
  private readonly clock: () => string;
  constructor(db: DatabaseSync, clock: () => string = () => new Date().toISOString()) {
    this.db = db;
    this.clock = clock;
  }

  get ready(): boolean {
    return migrationApplied(this.db);
  }
  private requireReady(): void {
    if (!this.ready) throw new ClarificationError(503, `clarification tracking requires migration ${CLARIFICATION_MIGRATION.version}; it has not been applied to this database`);
  }
  private revision(id: string, ventureId: string, from: string | null, to: string, actor: string, role: 'ADMIN' | 'FOUNDER'): void {
    const snap = this.db.prepare('SELECT * FROM fi_clarifications WHERE id = ?').get(id);
    this.db.prepare('INSERT INTO fi_clarification_revisions VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(), id, ventureId, from, to, actor, role, this.clock(), JSON.stringify(snap));
  }
  private get(ventureId: string, id: string): Row {
    const r = this.db.prepare('SELECT * FROM fi_clarifications WHERE id = ? AND venture_id = ?').get(id, ventureId) as Row | undefined;
    if (!r) throw new ClarificationError(404, 'clarification not found for this venture');
    return r;
  }

  /** Creates a Draft. A duplicate open request (same venture and field/data point, or same question text) is refused. */
  create(ventureId: string, input: NewClarification, actor: string): Row {
    this.requireReady();
    const question = String(input.questionText ?? '').trim().slice(0, 2000);
    const reason = String(input.reason ?? '').trim().slice(0, 2000);
    if (!question || !reason) throw new ClarificationError(400, 'question and reason are required');
    const dedupeKey = input.questionId ? `dp:${input.templateKey ?? ''}:${input.questionId}:${input.dataPointIndex ?? ''}` : `q:${question.toLowerCase().replace(/\s+/g, ' ')}`;
    const open = this.db.prepare("SELECT id FROM fi_clarifications WHERE venture_id = ? AND dedupe_key = ? AND status NOT IN ('Resolved','Rejected','Withdrawn')").get(ventureId, dedupeKey) as Row | undefined;
    if (open) throw new ClarificationError(409, `an open clarification already exists for this item (${String(open.id)})`);
    const id = randomUUID();
    const at = this.clock();
    this.db.prepare(`INSERT INTO fi_clarifications (id, venture_id, run_id, template_key, question_id, data_point_index, field_path, dedupe_key, question_text, reason, admin_note,
      evidence_refs_json, status, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, ventureId, input.runId ?? null, input.templateKey ?? null, input.questionId ?? null, input.dataPointIndex ?? null, input.fieldPath ?? null, dedupeKey,
      question, reason, input.adminNote ? String(input.adminNote).slice(0, 2000) : null, JSON.stringify((input.evidenceRefs ?? []).slice(0, 20)), 'Draft', actor, at, at,
    );
    this.revision(id, ventureId, null, 'Draft', actor, 'ADMIN');
    return this.get(ventureId, id);
  }

  /** Admin lifecycle action. Approval and release are Admin-only by construction (founders never reach this method). */
  transition(ventureId: string, id: string, action: ClarificationAction, actor: string, note?: string): Row {
    this.requireReady();
    const r = this.get(ventureId, id);
    const t = TRANSITIONS[action];
    if (!t.from.includes(r.status as ClarificationStatus)) throw new ClarificationError(409, `cannot ${action} a clarification in status "${String(r.status)}"`);
    const at = this.clock();
    const sets: Record<string, unknown> = { status: t.to, updated_at: at };
    if (action === 'approve') Object.assign(sets, { approved_by: actor, approved_at: at });
    if (action === 'release') Object.assign(sets, { released_by: actor, released_at: at });
    if (action === 'resolve' || action === 'reject' || action === 'withdraw') Object.assign(sets, { resolved_by: actor, resolved_at: at, resolution_note: note ? String(note).slice(0, 2000) : null });
    const keys = Object.keys(sets);
    this.db.prepare(`UPDATE fi_clarifications SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...(keys.map((k) => sets[k]) as Array<string | null>), id);
    this.revision(id, ventureId, String(r.status), t.to, actor, 'ADMIN');
    return this.get(ventureId, id);
  }

  /** Founder response: only to a released request of the founder's own (server-derived) venture. Stored as a proposal. */
  respond(ventureId: string, id: string, response: string, founderId: string, responseSourceId: string | null = null): Row {
    this.requireReady();
    const r = this.get(ventureId, id);
    if (r.status !== 'Awaiting founder response') throw new ClarificationError(409, 'this question is not awaiting a response');
    const text = String(response ?? '').trim();
    if (!text || text.length > 5000) throw new ClarificationError(400, 'a response of 1 to 5000 characters is required');
    const at = this.clock();
    this.db.prepare("UPDATE fi_clarifications SET status = 'Founder responded', founder_response = ?, response_source_id = ?, responded_by = ?, responded_at = ?, updated_at = ? WHERE id = ?")
      .run(text, responseSourceId, founderId, at, at, id);
    this.revision(id, ventureId, String(r.status), 'Founder responded', founderId, 'FOUNDER');
    return this.get(ventureId, id);
  }

  list(ventureId: string): Row[] {
    this.requireReady();
    return this.db.prepare('SELECT * FROM fi_clarifications WHERE venture_id = ? ORDER BY created_at').all(ventureId) as Row[];
  }
  /** Founder listing: released requests only (never drafts or Admin-only items), founder-safe projection. */
  listForFounder(ventureId: string) {
    this.requireReady();
    return (this.db.prepare('SELECT * FROM fi_clarifications WHERE venture_id = ? AND released_at IS NOT NULL ORDER BY released_at').all(ventureId) as Row[]).map(founderView);
  }
  revisions(ventureId: string, id?: string): Row[] {
    this.requireReady();
    return (id
      ? this.db.prepare('SELECT * FROM fi_clarification_revisions WHERE venture_id = ? AND clarification_id = ? ORDER BY at, rowid').all(ventureId, id)
      : this.db.prepare('SELECT * FROM fi_clarification_revisions WHERE venture_id = ? ORDER BY at, rowid').all(ventureId)) as Row[];
  }
}

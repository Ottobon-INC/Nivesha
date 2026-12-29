// Isolated development store for agent sources, drafts, evidence and history (node:sqlite, no dependencies).
// Append-only for decisions: approved drafts are immutable (enforced by triggers); a new value for an approved
// field becomes a separate "Proposed Change" that supersedes nothing until an Admin approves it.
import { createHash, randomUUID } from 'node:crypto';
import { applyClarificationMigration, ClarificationStore } from './clarificationStore.ts';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AcceptedClaim, ConfidentialityLevel, SourceKind, ValidatedAgentOutput } from './contracts/agentContracts.ts';
import { SOURCE_KINDS, toKnownLevel } from './contracts/agentContracts.ts';
import type { FiSource, ValidatedFounderIntelligence } from './contracts/founderIntelligence.ts';
import { factEvidenceRecords } from './contracts/founderIntelligence.ts';
import type { IngestedDocument } from './ingest/types.ts';
import type { LlmAttachment } from './providers/types.ts';
import { PERMISSION_SCHEMA, PermissionStore } from './permissions.ts';
import type { SourceBasis } from './permissions.ts';

const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, kind TEXT NOT NULL, confidentiality_level TEXT NOT NULL,
  file_name TEXT NOT NULL, sha256 TEXT NOT NULL, text TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE (venture_id, sha256)
);
CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, agent TEXT NOT NULL, template_key TEXT, mode TEXT NOT NULL,
  provider TEXT, model TEXT, status TEXT NOT NULL, error_code TEXT, rejected_json TEXT, completeness_json TEXT,
  summary_json TEXT, latency_ms INTEGER, created_by TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, run_id TEXT REFERENCES agent_runs(id),
  template_key TEXT NOT NULL, question_id TEXT NOT NULL, data_point_index INTEGER, canonical_path TEXT NOT NULL,
  metric TEXT, period TEXT, period_nature TEXT NOT NULL, display_value TEXT NOT NULL, typed_value_json TEXT NOT NULL,
  value_key TEXT NOT NULL, classification TEXT NOT NULL, coverage TEXT NOT NULL, confidentiality_level TEXT NOT NULL,
  review_status TEXT NOT NULL CHECK (review_status IN ('Draft','Proposed Change','Approved','Rejected')),
  conflict_reason TEXT, supersedes_draft_id TEXT REFERENCES drafts(id),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT
);
CREATE INDEX IF NOT EXISTS drafts_field ON drafts (venture_id, canonical_path, period, metric);
CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, draft_id TEXT REFERENCES drafts(id),
  internal_fact_id TEXT REFERENCES internal_facts(id), source_id TEXT NOT NULL REFERENCES sources(id),
  quote TEXT NOT NULL, location TEXT NOT NULL, evidence_check_json TEXT NOT NULL,
  CHECK ((draft_id IS NULL) <> (internal_fact_id IS NULL))
);
CREATE TABLE IF NOT EXISTS internal_facts (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, run_id TEXT REFERENCES agent_runs(id), payload_json TEXT NOT NULL,
  retain_reason TEXT NOT NULL, confidentiality_level TEXT NOT NULL CHECK (confidentiality_level = 'INTERNAL_ADMIN'),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
  entity TEXT NOT NULL, entity_id TEXT NOT NULL, detail_json TEXT, at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS approved_drafts_immutable BEFORE UPDATE ON drafts
  WHEN OLD.review_status IN ('Approved','Rejected')
  BEGIN SELECT RAISE(ABORT, 'decided drafts are immutable'); END;
CREATE TRIGGER IF NOT EXISTS approved_drafts_undeletable BEFORE DELETE ON drafts
  WHEN OLD.review_status = 'Approved'
  BEGIN SELECT RAISE(ABORT, 'approved drafts cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS evidence_same_venture BEFORE INSERT ON evidence
  WHEN (SELECT venture_id FROM sources WHERE id = NEW.source_id) IS NOT NEW.venture_id
    OR (NEW.draft_id IS NOT NULL AND (SELECT venture_id FROM drafts WHERE id = NEW.draft_id) IS NOT NEW.venture_id)
    OR (NEW.internal_fact_id IS NOT NULL AND (SELECT venture_id FROM internal_facts WHERE id = NEW.internal_fact_id) IS NOT NEW.venture_id)
  BEGIN SELECT RAISE(ABORT, 'evidence must belong to the same venture as its source and draft'); END;
CREATE TRIGGER IF NOT EXISTS audit_append_only BEFORE UPDATE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
`;

// Phase 2: Founder Intelligence records. All Admin-only; append-only where history matters.
const FI_SCHEMA = `
CREATE TABLE IF NOT EXISTS source_assets (
  source_id TEXT PRIMARY KEY REFERENCES sources(id), venture_id TEXT NOT NULL, format TEXT NOT NULL,
  units_json TEXT NOT NULL, warnings_json TEXT NOT NULL, attachments_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS fi_outputs (
  run_id TEXT PRIMARY KEY REFERENCES agent_runs(id), venture_id TEXT NOT NULL, template_key TEXT, coverage TEXT NOT NULL,
  payload_json TEXT NOT NULL, confidentiality_level TEXT NOT NULL CHECK (confidentiality_level = 'INTERNAL_ADMIN'), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conflicts (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, run_id TEXT NOT NULL REFERENCES agent_runs(id), issue_type TEXT NOT NULL, issue TEXT NOT NULL,
  fact_ids_json TEXT NOT NULL, resolution_needed TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','resolved','dismissed')), resolution_note TEXT, resolved_by TEXT, resolved_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS research_tasks (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, run_id TEXT NOT NULL REFERENCES agent_runs(id),
  subject_type TEXT NOT NULL CHECK (subject_type IN ('person','venture')), subject TEXT NOT NULL, category TEXT NOT NULL,
  priority TEXT NOT NULL, origin TEXT NOT NULL, payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status = 'pending'), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS consent_events (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, run_id TEXT REFERENCES agent_runs(id), state TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('agent_derived','admin_recorded')), basis_json TEXT NOT NULL, recorded_by TEXT NOT NULL, at TEXT NOT NULL,
  CHECK ((origin = 'admin_recorded' AND state IN ('granted','declined','withdrawn'))
      OR (origin = 'agent_derived' AND state IN ('not_assessed','not_stated','declared_willing_unconfirmed','declined_by_founder','unclear')))
);
CREATE TABLE IF NOT EXISTS corrections (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, target_type TEXT NOT NULL CHECK (target_type IN ('draft','internal_fact','fi_fact')),
  target_id TEXT NOT NULL, corrected_value TEXT NOT NULL, reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status = 'Pending Review'), created_by TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS fi_outputs_immutable BEFORE UPDATE ON fi_outputs BEGIN SELECT RAISE(ABORT, 'agent outputs are immutable'); END;
CREATE TRIGGER IF NOT EXISTS consent_append_only BEFORE UPDATE ON consent_events BEGIN SELECT RAISE(ABORT, 'consent history is append-only'); END;
CREATE TRIGGER IF NOT EXISTS consent_undeletable BEFORE DELETE ON consent_events BEGIN SELECT RAISE(ABORT, 'consent history is append-only'); END;
CREATE TRIGGER IF NOT EXISTS corrections_append_only BEFORE UPDATE ON corrections BEGIN SELECT RAISE(ABORT, 'corrections are append-only'); END;
CREATE TRIGGER IF NOT EXISTS conflicts_decided_immutable BEFORE UPDATE ON conflicts WHEN OLD.status <> 'open'
  BEGIN SELECT RAISE(ABORT, 'decided conflicts are immutable'); END;
CREATE TRIGGER IF NOT EXISTS research_same_venture BEFORE INSERT ON research_tasks
  WHEN (SELECT venture_id FROM agent_runs WHERE id = NEW.run_id) IS NOT NEW.venture_id
  BEGIN SELECT RAISE(ABORT, 'research task must belong to the run venture'); END;
`;

export class StoreError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface SourceRecord {
  id: string;
  ventureId: string;
  kind: SourceKind;
  confidentialityLevel: ConfidentialityLevel;
  fileName: string;
  sha256: string;
  text: string;
}

export interface SourceInput { ventureId: string; kind: string; confidentialityLevel: string; fileName: string; text: string; contentSha256?: string }

export interface SourceSummary {
  id: string;
  kind: string;
  confidentialityLevel: ConfidentialityLevel;
  fileName: string;
  sha256: string;
  createdAt: string;
  /** Ingested format (pdf, pptx, transcript, image); null for pasted text sources. */
  format: string | null;
  unitLabel: 'page' | 'slide' | null;
  unitCount: number;
  statusCounts: Record<string, number>;
  unreadableUnits: number[];
  visualReviewUnits: number[];
  warnings: string[];
  visualAttachments: number;
  /** Permission basis recorded at upload: DOCUMENT, RECORDING or MANUAL_NOTES (null for sources stored before Phase 1). */
  origin: string | null;
}

export interface StageSummary {
  runId: string;
  staged: Array<{ draftId: string; status: 'Draft' | 'Proposed Change' }>;
  unchanged: string[];
  internalFacts: string[];
  /** Claims identical (value and evidence) to an Admin-rejected draft: not restored; the rejection stands. */
  suppressedRejected: string[];
  /** Claims repeating a rejected value with new evidence: staged as new drafts that cite the earlier rejection. */
  reproposed: Array<{ draftId: string; rejectedDraftId: string }>;
}

/** A validated output; templateKey is null only for runs with no matching template (then claims are empty). */
export type StageableOutput = Omit<ValidatedAgentOutput, 'templateKey'> & { templateKey: string | null };

export interface FiSaveSummary extends StageSummary {
  conflicts: number;
  researchTasks: number;
  consentState: string;
}

export type StoredFiSource = FiSource & { attachments: LlmAttachment[]; format: string | null; warnings: string[] };

export const ADMIN_CONSENT_STATES = ['granted', 'declined', 'withdrawn'] as const;

const now = () => new Date().toISOString();

function claimValueKey(c: AcceptedClaim): string {
  const t = c.typedValue;
  if (t.kind === 'money') return `money:${t.amountInr}`;
  return `${t.kind}:${JSON.stringify('value' in t ? t.value : t.items)}`;
}

export class AgentStore {
  readonly db: DatabaseSync;
  /** Founder permissions (append-only history, effective-state resolution, reusable checks). */
  readonly permissions: PermissionStore;
  /** FI clarification tracking (available only after the opt-in migration). */
  readonly clarifications: ClarificationStore;

  constructor(path: string, clock?: () => string, opts: { applyMigrations?: boolean } = {}) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
    this.db.exec(FI_SCHEMA);
    this.db.exec(PERMISSION_SCHEMA);
    this.permissions = new PermissionStore(this.db, clock);
    if (opts.applyMigrations) applyClarificationMigration(this.db);
    this.clarifications = new ClarificationStore(this.db, clock);
  }

  close(): void {
    this.db.close();
  }

  private audit(ventureId: string, actor: string, action: string, entity: string, entityId: string, detail?: unknown): void {
    this.db
      .prepare('INSERT INTO audit_log VALUES (?,?,?,?,?,?,?,?)')
      .run(randomUUID(), ventureId, actor, action, entity, entityId, detail === undefined ? null : JSON.stringify(detail), now());
  }

  /**
   * Adds a source. `contentSha256` is the SHA-256 of the original uploaded file bytes (documents); pasted text
   * sources hash their text. Duplicates are exact-content matches within the same venture only.
   */
  addSource(input: SourceInput, actor: string, basis?: SourceBasis): SourceRecord {
    if (!basis) return this.insertSource(input, actor);
    return this.tx(() => {
      const rec = this.insertSource(input, actor);
      this.permissions.saveSourceBasis(rec.ventureId, rec.id, basis, actor);
      return rec;
    });
  }

  /** SHA-256 the store will use for a source (file bytes for documents; text for pasted sources). */
  static sourceSha256(input: { text: string; contentSha256?: string }): string {
    return input.contentSha256 && /^[0-9a-f]{64}$/.test(input.contentSha256) ? input.contentSha256 : createHash('sha256').update(input.text).digest('hex');
  }

  private insertSource(input: SourceInput, actor: string): SourceRecord {
    if (!(SOURCE_KINDS as readonly string[]).includes(input.kind)) throw new StoreError(400, `kind must be one of ${SOURCE_KINDS.join(', ')}`);
    if (!input.text.trim()) throw new StoreError(400, 'source text is empty');
    const sha256 = AgentStore.sourceSha256(input);
    const existing = this.db.prepare('SELECT id FROM sources WHERE venture_id = ? AND sha256 = ?').get(input.ventureId, sha256) as
      | { id: string }
      | undefined;
    if (existing) throw new StoreError(409, `identical source already stored (${existing.id})`);
    const rec: SourceRecord = {
      id: randomUUID(),
      ventureId: input.ventureId,
      kind: input.kind as SourceKind,
      // Fail closed: unknown levels become INTERNAL_ADMIN.
      confidentialityLevel: toKnownLevel(input.confidentialityLevel),
      fileName: input.fileName.slice(0, 200) || 'untitled',
      sha256,
      text: input.text,
    };
    this.db
      .prepare('INSERT INTO sources VALUES (?,?,?,?,?,?,?,?,?)')
      .run(rec.id, rec.ventureId, rec.kind, rec.confidentialityLevel, rec.fileName, sha256, rec.text, actor, now());
    this.audit(rec.ventureId, actor, 'source.add', 'source', rec.id, { fileName: rec.fileName, kind: rec.kind });
    return rec;
  }

  listSources(ventureId: string): SourceRecord[] {
    return (this.db.prepare('SELECT * FROM sources WHERE venture_id = ? ORDER BY created_at').all(ventureId) as Record<string, string>[]).map((r) => ({
      id: r.id,
      ventureId: r.venture_id,
      kind: r.kind as SourceKind,
      confidentialityLevel: toKnownLevel(r.confidentiality_level),
      fileName: r.file_name,
      sha256: r.sha256,
      text: r.text,
    }));
  }

  /**
   * Source metadata for the Admin document list: never the text or visual attachments, only counts and statuses.
   * Units: per page/slide processing status; attachments are counted in SQL so large images are not loaded.
   */
  listSourceSummaries(ventureId: string): SourceSummary[] {
    const rows = this.db
      .prepare(`SELECT s.id, s.kind, s.confidentiality_level, s.file_name, s.sha256, s.created_at, a.format, a.units_json, a.warnings_json,
                       CASE WHEN a.attachments_json IS NULL THEN 0 ELSE json_array_length(a.attachments_json) END AS visual_attachments, b.origin
                FROM sources s LEFT JOIN source_assets a ON a.source_id = s.id LEFT JOIN source_permission_basis b ON b.source_id = s.id
                WHERE s.venture_id = ? ORDER BY s.created_at`)
      .all(ventureId) as Array<Record<string, string | number | null>>;
    return rows.map((r) => {
      const units = r.units_json ? (JSON.parse(String(r.units_json)) as Array<{ label: string; n: number; status: string }>) : [];
      const statusCounts: Record<string, number> = {};
      for (const u of units) statusCounts[u.status] = (statusCounts[u.status] ?? 0) + 1;
      return {
        id: String(r.id), kind: String(r.kind), confidentialityLevel: toKnownLevel(String(r.confidentiality_level)), fileName: String(r.file_name),
        sha256: String(r.sha256), createdAt: String(r.created_at), format: r.format === null ? null : String(r.format),
        unitLabel: (units[0]?.label as 'page' | 'slide' | undefined) ?? null, unitCount: units.length, statusCounts,
        unreadableUnits: units.filter((u) => u.status === 'unreadable').map((u) => u.n),
        visualReviewUnits: units.filter((u) => u.status === 'visual_only' || u.status === 'text_and_visual').map((u) => u.n),
        warnings: r.warnings_json ? (JSON.parse(String(r.warnings_json)) as string[]) : [], visualAttachments: Number(r.visual_attachments ?? 0),
        origin: r.origin === null ? null : String(r.origin),
      };
    });
  }

  /** Persists a validated output. Approved values are never overwritten; differing values become Proposed Changes. */
  stageValidatedOutput(
    output: StageableOutput,
    meta: { actor: string; provider?: string; model?: string; latencyMs?: number; rejected?: unknown },
    /** Extra writes executed inside the same transaction (rolled back together). */
    extra?: (runId: string) => void,
  ): StageSummary {
    if (output.mode !== 'production') throw new StoreError(409, 'review_only output cannot be staged');
    const runId = randomUUID();
    const summary: StageSummary = { runId, staged: [], unchanged: [], internalFacts: [], suppressedRejected: [], reproposed: [] };
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare('INSERT INTO agent_runs VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(runId, output.ventureId, output.agent, output.templateKey, output.mode, meta.provider ?? null, meta.model ?? null, 'completed', null,
          JSON.stringify(meta.rejected ?? []), JSON.stringify(output.completeness), JSON.stringify(output.summary), meta.latencyMs ?? null, meta.actor, now());

      for (const c of output.claims) {
        const key = claimValueKey(c);
        const approved = this.db
          .prepare(`SELECT id, value_key, display_value FROM drafts WHERE venture_id = ? AND canonical_path = ? AND IFNULL(period,'') = ?
                    AND IFNULL(metric,'') = ? AND review_status = 'Approved' ORDER BY decided_at DESC LIMIT 1`)
          .get(output.ventureId, c.canonicalPath, c.period ?? '', c.metric ?? '') as { id: string; value_key: string; display_value: string } | undefined;
        if (approved && approved.value_key === key) {
          summary.unchanged.push(approved.id);
          continue;
        }
        // Rejection memory: an Admin-rejected value is never silently restored. The same value with the same evidence is
        // suppressed; with new evidence it becomes a new reviewable draft that cites the earlier rejection.
        const rejected = approved ? undefined : this.db
          .prepare(`SELECT id, decided_by, decided_at FROM drafts WHERE venture_id = ? AND canonical_path = ? AND IFNULL(period,'') = ?
                    AND IFNULL(metric,'') = ? AND value_key = ? AND review_status = 'Rejected' ORDER BY decided_at DESC LIMIT 1`)
          .get(output.ventureId, c.canonicalPath, c.period ?? '', c.metric ?? '', key) as { id: string; decided_by: string | null; decided_at: string | null } | undefined;
        if (rejected && this.db.prepare('SELECT 1 FROM evidence WHERE draft_id = ? AND source_id = ? AND quote = ?').get(rejected.id, c.evidence.sourceId, c.evidence.quote)) {
          summary.suppressedRejected.push(rejected.id);
          continue;
        }
        const status = approved ? 'Proposed Change' : 'Draft';
        const id = randomUUID();
        if (rejected) summary.reproposed.push({ draftId: id, rejectedDraftId: rejected.id });
        this.db
          .prepare('INSERT INTO drafts VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(id, output.ventureId, runId, output.templateKey, c.questionId, c.dataPointIndex, c.canonicalPath, c.metric, c.period, c.periodNature,
            c.displayValue, JSON.stringify(c.typedValue), key, c.classification, c.coverage, c.confidentialityLevel, status,
            approved ? `Differs from approved value "${approved.display_value}"; approved answer preserved`
              : rejected ? `Previously rejected by ${rejected.decided_by ?? 'an Admin'} on ${rejected.decided_at ?? 'an earlier date'} (draft ${rejected.id}); proposed again only because new evidence is cited` : null,
            approved?.id ?? null, meta.actor, now(), null, null);
        this.db
          .prepare('INSERT INTO evidence VALUES (?,?,?,?,?,?,?,?)')
          .run(randomUUID(), output.ventureId, id, null, c.evidence.sourceId, c.evidence.quote, c.evidence.location, JSON.stringify(c.evidenceCheck));
        summary.staged.push({ draftId: id, status });
      }

      for (const f of output.internalDrafts) {
        const id = randomUUID();
        this.db
          .prepare('INSERT INTO internal_facts VALUES (?,?,?,?,?,?,?)')
          .run(id, output.ventureId, runId, JSON.stringify(f), f.retainReason, 'INTERNAL_ADMIN', now());
        this.db
          .prepare('INSERT INTO evidence VALUES (?,?,?,?,?,?,?,?)')
          .run(randomUUID(), output.ventureId, null, id, f.evidence.sourceId, f.evidence.quote, f.evidence.location, JSON.stringify(f.evidenceCheck));
        summary.internalFacts.push(id);
      }
      this.audit(output.ventureId, meta.actor, 'run.stage', 'agent_run', runId, {
        staged: summary.staged.length,
        unchanged: summary.unchanged.length,
        internal: summary.internalFacts.length,
        rejectedNotRestored: summary.suppressedRejected,
        reproposedAfterRejection: summary.reproposed,
      });
      extra?.(runId);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return summary;
  }

  listDrafts(ventureId: string): Array<Record<string, unknown>> {
    return this.db
      .prepare(`SELECT d.*, e.source_id, e.quote, e.location, e.evidence_check_json FROM drafts d
                LEFT JOIN evidence e ON e.draft_id = d.id WHERE d.venture_id = ? ORDER BY d.created_at`)
      .all(ventureId) as Array<Record<string, unknown>>;
  }

  listInternalFacts(ventureId: string): Array<Record<string, unknown>> {
    return this.db.prepare('SELECT * FROM internal_facts WHERE venture_id = ? ORDER BY created_at').all(ventureId) as Array<Record<string, unknown>>;
  }

  decideDraft(ventureId: string, draftId: string, decision: 'Approved' | 'Rejected', actor: string): void {
    const row = this.db.prepare('SELECT review_status FROM drafts WHERE id = ? AND venture_id = ?').get(draftId, ventureId) as
      | { review_status: string }
      | undefined;
    if (!row) throw new StoreError(404, 'draft not found for this venture');
    if (row.review_status !== 'Draft' && row.review_status !== 'Proposed Change') {
      throw new StoreError(409, `draft is already ${row.review_status}`);
    }
    this.db
      .prepare('UPDATE drafts SET review_status = ?, decided_by = ?, decided_at = ? WHERE id = ? AND venture_id = ?')
      .run(decision, actor, now(), draftId, ventureId);
    this.audit(ventureId, actor, decision === 'Approved' ? 'draft.approve' : 'draft.reject', 'draft', draftId);
  }

  // ---------- Phase 2: Founder Intelligence ----------

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** Stores an ingested document (text with page/slide markers) plus its units and visual attachments. */
  addIngestedSource(input: { ventureId: string; kind: string; confidentialityLevel: string; fileName: string }, doc: IngestedDocument, actor: string, basis?: SourceBasis): SourceRecord {
    return this.tx(() => {
      const rec = this.insertSource({ ...input, text: doc.text, contentSha256: doc.sha256 }, actor);
      if (basis) this.permissions.saveSourceBasis(rec.ventureId, rec.id, basis, actor);
      this.db
        .prepare('INSERT INTO source_assets VALUES (?,?,?,?,?,?)')
        .run(rec.id, rec.ventureId, doc.format, JSON.stringify(doc.units), JSON.stringify(doc.warnings), JSON.stringify(doc.attachments));
      return rec;
    });
  }

  listFiSources(ventureId: string, ids?: string[]): StoredFiSource[] {
    const all = this.listSources(ventureId);
    const chosen = ids?.length ? all.filter((s) => ids.includes(s.id)) : all;
    if (ids?.length && chosen.length !== new Set(ids).size) throw new StoreError(404, 'one or more sources not found for this venture');
    return chosen.map((s) => {
      const a = this.db.prepare('SELECT * FROM source_assets WHERE source_id = ? AND venture_id = ?').get(s.id, ventureId) as Record<string, string> | undefined;
      const attachments = a ? (JSON.parse(a.attachments_json) as LlmAttachment[]) : [];
      return {
        ...s,
        units: a ? JSON.parse(a.units_json) : [],
        warnings: a ? JSON.parse(a.warnings_json) : [],
        format: a?.format ?? null,
        attachments,
        hasVisualAttachment: attachments.length > 0,
      };
    });
  }

  /** Persists a production FI run: field claims (approved answers protected), FI record, conflicts, research tasks, consent. */
  saveFounderIntelligence(
    fi: ValidatedFounderIntelligence,
    claimsOutput: ValidatedAgentOutput | null,
    meta: { actor: string; provider?: string; model?: string; latencyMs?: number; rejected?: unknown },
  ): FiSaveSummary {
    if (!fi.run.persistable || !fi.run.ventureId) throw new StoreError(409, `run cannot be saved: ${fi.run.blockers.join('; ') || 'no trusted venture'}`);
    if (claimsOutput && (claimsOutput.ventureId !== fi.run.ventureId || claimsOutput.mode !== 'production')) {
      throw new StoreError(409, 'claims output does not match this production run');
    }
    const ventureId = fi.run.ventureId;
    const output: StageableOutput = claimsOutput ?? {
      agent: 'founder_intelligence', ventureId, templateKey: null, mode: 'production', claims: [], internalDrafts: [], completeness: [], summary: [],
    };
    let counts = { conflicts: 0, researchTasks: 0 };
    const summary = this.stageValidatedOutput(output, meta, (runId) => {
      const at = now();
      this.db.prepare('INSERT INTO fi_outputs VALUES (?,?,?,?,?,?,?)').run(runId, ventureId, fi.run.templateKey, fi.run.coverage, JSON.stringify(fi), 'INTERNAL_ADMIN', at);
      for (const c of fi.conflicts) {
        this.db.prepare('INSERT INTO conflicts VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(randomUUID(), ventureId, runId, c.issueType, c.issue, JSON.stringify(c.factIds), c.resolutionNeeded, 'open', null, null, null, at);
      }
      for (const t of fi.research) {
        this.db.prepare('INSERT INTO research_tasks VALUES (?,?,?,?,?,?,?,?,?,?,?)')
          .run(randomUUID(), ventureId, runId, t.subjectType, t.subject, t.category, t.priority, t.origin, JSON.stringify(t), 'pending', at);
      }
      this.db.prepare('INSERT INTO consent_events VALUES (?,?,?,?,?,?,?,?)')
        .run(randomUUID(), ventureId, runId, fi.consent.state, 'agent_derived', JSON.stringify(fi.consent), meta.actor, at);
      this.audit(ventureId, meta.actor, 'fi.save', 'agent_run', runId, { conflicts: fi.conflicts.length, research: fi.research.length, consent: fi.consent.state, coverage: fi.run.coverage });
      counts = { conflicts: fi.conflicts.length, researchTasks: fi.research.length };
    });
    return { ...summary, ...counts, consentState: fi.consent.state };
  }

  getFounderIntelligence(ventureId: string): Record<string, unknown> {
    const latest = this.db.prepare('SELECT run_id, template_key, coverage, payload_json, created_at FROM fi_outputs WHERE venture_id = ? ORDER BY created_at DESC LIMIT 1').get(ventureId) as
      | Record<string, string>
      | undefined;
    const rows = (sql: string) => this.db.prepare(sql).all(ventureId) as Array<Record<string, unknown>>;
    return {
      evidenceRecords: latest ? factEvidenceRecords(JSON.parse(latest.payload_json), latest.run_id) : [],
      latest: latest ? { runId: latest.run_id, templateKey: latest.template_key, coverage: latest.coverage, createdAt: latest.created_at, output: JSON.parse(latest.payload_json) } : null,
      conflicts: rows('SELECT * FROM conflicts WHERE venture_id = ? ORDER BY created_at'),
      research: rows('SELECT id, run_id, subject_type, subject, category, priority, origin, status, payload_json FROM research_tasks WHERE venture_id = ? ORDER BY created_at'),
      consentHistory: rows('SELECT * FROM consent_events WHERE venture_id = ? ORDER BY at'),
      corrections: rows('SELECT * FROM corrections WHERE venture_id = ? ORDER BY created_at'),
    };
  }

  resolveConflict(ventureId: string, conflictId: string, status: 'resolved' | 'dismissed', note: string, actor: string): void {
    if (!note.trim()) throw new StoreError(400, 'a resolution note is required');
    const row = this.db.prepare('SELECT status FROM conflicts WHERE id = ? AND venture_id = ?').get(conflictId, ventureId) as { status: string } | undefined;
    if (!row) throw new StoreError(404, 'conflict not found for this venture');
    if (row.status !== 'open') throw new StoreError(409, `conflict is already ${row.status}`);
    this.db.prepare('UPDATE conflicts SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = ? WHERE id = ? AND venture_id = ?')
      .run(status, note.slice(0, 1000), actor, now(), conflictId, ventureId);
    this.audit(ventureId, actor, `conflict.${status}`, 'conflict', conflictId);
  }

  /** Only an Admin can record consent (granted/declined/withdrawn). Agent output can never grant consent. */
  recordConsent(ventureId: string, state: string, note: string, actor: string): string {
    if (!(ADMIN_CONSENT_STATES as readonly string[]).includes(state)) throw new StoreError(400, `state must be one of ${ADMIN_CONSENT_STATES.join(', ')}`);
    if (!note.trim()) throw new StoreError(400, 'a note describing the consent evidence is required');
    const id = randomUUID();
    this.db.prepare('INSERT INTO consent_events VALUES (?,?,?,?,?,?,?,?)').run(id, ventureId, null, state, 'admin_recorded', JSON.stringify({ note: note.slice(0, 1000) }), actor, now());
    this.audit(ventureId, actor, 'consent.record', 'consent', id, { state });
    return id;
  }

  /** Admin correction proposals. They never modify the target; approved drafts stay untouched. */
  addCorrection(ventureId: string, input: { targetType: string; targetId: string; correctedValue: string; reason: string }, actor: string): string {
    const { targetType, targetId } = input;
    const value = input.correctedValue.trim();
    const reason = input.reason.trim();
    if (!value || !reason) throw new StoreError(400, 'correctedValue and reason are required');
    let exists = false;
    if (targetType === 'draft') exists = Boolean(this.db.prepare('SELECT 1 FROM drafts WHERE id = ? AND venture_id = ?').get(targetId, ventureId));
    else if (targetType === 'internal_fact') exists = Boolean(this.db.prepare('SELECT 1 FROM internal_facts WHERE id = ? AND venture_id = ?').get(targetId, ventureId));
    else if (targetType === 'fi_fact') {
      const [runId, factId] = targetId.split(':');
      const row = this.db.prepare('SELECT payload_json FROM fi_outputs WHERE run_id = ? AND venture_id = ?').get(runId ?? '', ventureId) as { payload_json: string } | undefined;
      exists = Boolean(row && (JSON.parse(row.payload_json) as ValidatedFounderIntelligence).facts.some((f) => f.id === factId));
    } else throw new StoreError(400, 'targetType must be draft, internal_fact or fi_fact');
    if (!exists) throw new StoreError(404, 'correction target not found for this venture');
    const id = randomUUID();
    this.db.prepare('INSERT INTO corrections VALUES (?,?,?,?,?,?,?,?,?)').run(id, ventureId, targetType, targetId, value.slice(0, 2000), reason.slice(0, 1000), 'Pending Review', actor, now());
    this.audit(ventureId, actor, 'correction.add', targetType, targetId, { correctionId: id });
    return id;
  }

  /** Pilot runs are never persisted as drafts; only an audit entry records that a pilot ran. */
  recordPilotRun(ventureId: string, actor: string, detail: Record<string, unknown>): void {
    this.audit(ventureId, actor, 'fi.pilot', 'pilot_run', randomUUID(), detail);
  }

  history(ventureId: string): Array<Record<string, unknown>> {
    return this.db.prepare('SELECT * FROM audit_log WHERE venture_id = ? ORDER BY at').all(ventureId) as Array<Record<string, unknown>>;
  }
}

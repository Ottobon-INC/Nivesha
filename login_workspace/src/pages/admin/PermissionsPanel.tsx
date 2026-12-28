// Founder Permissions (Admin Venture workspace only). Reads and records permissions through the agent server;
// nothing is stored in the browser, and no status is shown unless the server returned it.
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ALLOWED_SCOPES,
  EVIDENCE_LABELS,
  EVIDENCE_TYPES,
  PERMISSION_LABELS,
  SCOPE_LABELS,
  STATE_LABELS,
  SUBJECT_LABELS,
  SUBJECT_TYPES,
  NO_EVIDENCE_TEXT,
  evidenceAvailability,
  panelRows,
} from '../../data/founderPermissions';
import type {
  EvidenceType,
  PanelRow,
  PermissionEventStatus,
  PermissionEvidence,
  PermissionHistoryEvent,
  PermissionsResponse,
  PermissionType,
  RecordPermissionInput,
  ScopeType,
  SubjectType,
} from '../../data/founderPermissions';
import { AgentApiError, fetchPermissionEvidence, fetchPermissionHistory, fetchPermissions, recordPermission, sha256OfFile, withdrawPermission } from '../../services/agentApi';
import type { BadgeTone } from '../../utils/formatters';
import { BadgePill } from '../dashboard/DashboardShared';

interface Props {
  ventureId: string;
  token: string;
  onRecorded?: (summary: string) => void;
}

type Load = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; data: PermissionsResponse } | { kind: 'unavailable'; message: string } | { kind: 'error'; message: string };
type Detail =
  | { kind: 'record'; type: PermissionType }
  | { kind: 'withdraw'; row: PanelRow }
  | { kind: 'history'; type: PermissionType; events: PermissionHistoryEvent[] | null; error?: string }
  | { kind: 'evidence'; type: PermissionType; row: PanelRow; evidence: PermissionEvidence | null; error?: string };
type EventEvidence = { eventId: string; evidence: PermissionEvidence | null; error?: string };

const TONE: Record<PanelRow['status'], BadgeTone> = {
  GRANTED: 'verified', REQUESTED: 'partial', DECLINED: 'risk', WITHDRAWN: 'risk', EXPIRED: 'risk', NOT_REQUESTED: 'neutral', UNAVAILABLE: 'locked',
};
const DECISIONS: Array<{ value: PermissionEventStatus; label: string }> = [
  { value: 'REQUESTED', label: 'Requested (asked, no answer yet)' },
  { value: 'GRANTED', label: 'Granted by the founder / representative' },
  { value: 'DECLINED', label: 'Declined by the founder / representative' },
];
const CARD = { padding: 12, border: '1px solid rgba(127,127,127,0.25)', borderRadius: 8, background: 'var(--surface, #fff)' } as const;
const FORM = { ...CARD, display: 'grid', gap: 12 } as const;
const FIELD = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 } as const;
const ROW2 = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 } as const;
const linkStyle = (disabled: boolean) => (disabled ? { opacity: 0.45, cursor: 'not-allowed' } : undefined);
const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const toIso = (local: string) => (local ? new Date(local).toISOString() : undefined);
const scopeText = (s: { scopeType: ScopeType; resourceRef: string }) =>
  s.scopeType === 'VENTURE' ? SCOPE_LABELS.VENTURE : `${SCOPE_LABELS[s.scopeType]}: ${s.scopeType === 'DOCUMENT' ? `${s.resourceRef.slice(0, 12)}…` : s.resourceRef}`;
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Request failed');

export function PermissionsPanel({ ventureId, token, onRecorded }: Props) {
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ kind: 'idle' });
  const [detail, setDetail] = useState<Detail | null>(null);
  /** Evidence opened for one specific history event (fetched by that event's id). */
  const [eventEvidence, setEventEvidence] = useState<EventEvidence | null>(null);

  const refresh = useCallback(async () => {
    setLoad({ kind: 'loading' });
    try {
      setLoad({ kind: 'ready', data: await fetchPermissions(ventureId, token) });
    } catch (e) {
      setLoad(e instanceof AgentApiError && e.unavailable ? { kind: 'unavailable', message: e.message } : { kind: 'error', message: errText(e) });
    }
  }, [ventureId, token]);

  useEffect(() => {
    setDetail(null);
    setLoad({ kind: 'idle' });
  }, [ventureId]);
  useEffect(() => {
    if (open && load.kind === 'idle') void refresh();
  }, [open, load.kind, refresh]);

  const detailRef = useRef<HTMLDivElement>(null);
  const detailKey = detail ? `${detail.kind}:${detail.kind === 'withdraw' ? detail.row.type : detail.type}` : '';
  useEffect(() => {
    if (!detailKey || !detailRef.current) return;
    detailRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    detailRef.current.querySelector<HTMLElement>('select, input, textarea')?.focus({ preventScroll: true });
  }, [detailKey]);

  const rows = panelRows(load.kind === 'ready' ? { ok: true, data: load.data } : { ok: false });
  const ready = load.kind === 'ready';

  const showHistory = async (type: PermissionType) => {
    setEventEvidence(null);
    setDetail({ kind: 'history', type, events: null });
    try {
      setDetail({ kind: 'history', type, events: await fetchPermissionHistory(ventureId, token, type) });
    } catch (e) {
      setDetail({ kind: 'history', type, events: [], error: errText(e) });
    }
  };
  const showEvidence = async (row: PanelRow) => {
    if (!row.latest) return;
    setDetail({ kind: 'evidence', type: row.type, row, evidence: null });
    try {
      setDetail({ kind: 'evidence', type: row.type, row, evidence: await fetchPermissionEvidence(ventureId, token, row.latest.eventId) });
    } catch (e) {
      setDetail({ kind: 'evidence', type: row.type, row, evidence: null, error: errText(e) });
    }
  };
  const toggleEventEvidence = async (eventId: string) => {
    if (eventEvidence?.eventId === eventId) return setEventEvidence(null);
    setEventEvidence({ eventId, evidence: null });
    try {
      const evidence = await fetchPermissionEvidence(ventureId, token, eventId);
      setEventEvidence((cur) => (cur?.eventId === eventId ? { eventId, evidence } : cur));
    } catch (e) {
      setEventEvidence((cur) => (cur?.eventId === eventId ? { eventId, evidence: null, error: errText(e) } : cur));
    }
  };
  const done = async (summary: string) => {
    setDetail(null);
    onRecorded?.(summary);
    await refresh();
  };

  return (
    <section className="nv-surface">
      <div className="nv-surface-head">
        <div>
          <h3 className="nv-section-title" style={{ margin: 0 }}>Founder Permissions</h3>
          <span className="nv-muted">
            Six separate permissions, recorded only from evidence given by the founder or an authorized representative. One permission never implies another.
          </span>
        </div>
        <div className="nv-inline-actions">
          {open && <button type="button" className="nv-btn-secondary" onClick={() => void refresh()} disabled={load.kind === 'loading'}>Refresh</button>}
          <button type="button" className="nv-btn-secondary" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Hide' : 'View Permissions'}</button>
        </div>
      </div>

      {open && (
        <div className="nv-stack" style={{ gap: 12 }}>
          {load.kind === 'loading' && <p className="nv-muted" role="status">Loading permissions…</p>}
          {load.kind === 'unavailable' && (
            <p className="nv-muted" role="alert">
              Permissions service unavailable — current permission states cannot be shown and nothing can be recorded. Statuses below are not known.
            </p>
          )}
          {load.kind === 'error' && <p className="nv-muted" role="alert">Could not load permissions: {load.message}</p>}
          {ready && load.data.permissions.every((p) => p.scopes.length === 0) && (
            <p className="nv-muted">No permissions have been recorded for this venture yet. Every permission is Not requested.</p>
          )}

          <table className="nv-table">
            <thead>
              <tr>
                <th>Permission</th>
                <th>Status</th>
                <th>Scope</th>
                <th>Recorded</th>
                <th>Expiry</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <Fragment key={row.type}>
                <tr>
                  <td>{row.label}</td>
                  <td>
                    <BadgePill label={STATE_LABELS[row.status]} tone={TONE[row.status]} />
                    {row.scopes.length > 1 && <span className="nv-muted"> +{row.scopes.length - 1} other scope{row.scopes.length > 2 ? 's' : ''}</span>}
                  </td>
                  <td>{row.latest ? scopeText(row.latest) : '—'}</td>
                  <td>{fmt(row.latest?.recordedAt)}</td>
                  <td>{row.latest?.expiresAt ? fmt(row.latest.expiresAt) : '—'}</td>
                  <td>
                    <div className="nv-inline-actions">
                      <button type="button" className="nv-link-btn" style={linkStyle(!ready)} title={ready ? undefined : 'Available once permissions have loaded'} disabled={!ready} onClick={() => setDetail({ kind: 'record', type: row.type })}>Record Permission</button>
                      <button type="button" className="nv-link-btn" style={linkStyle(!ready || !row.latest)} title={!ready ? 'Available once permissions have loaded' : row.latest ? undefined : 'Nothing recorded yet'} disabled={!ready || !row.latest} onClick={() => void showEvidence(row)}>View Evidence</button>
                      <button type="button" className="nv-link-btn" style={linkStyle(!ready)} title={ready ? undefined : 'Available once permissions have loaded'} disabled={!ready} onClick={() => void showHistory(row.type)}>View History</button>
                      {row.status === 'GRANTED' && (
                        <button type="button" className="nv-link-btn" onClick={() => setDetail({ kind: 'withdraw', row })}>Withdraw</button>
                      )}
                    </div>
                  </td>
                </tr>
                {detail && (detail.kind === 'withdraw' ? detail.row.type : detail.type) === row.type && (
                  <tr>
                    <td colSpan={6} style={{ background: 'var(--bg-ivory, #faf7f2)' }}>
                      <div ref={detailRef}>{renderDetail()}</div>
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );

  function renderDetail() {
    if (!detail) return null;
    return (
      <>
          {detail?.kind === 'record' && ready && (
            <RecordForm
              type={detail.type}
              data={load.data}
              onCancel={() => setDetail(null)}
              onSubmit={async (input) => {
                const ev = await recordPermission(ventureId, token, input);
                await done(`Permission recorded: ${PERMISSION_LABELS[ev.permissionType]} — ${STATE_LABELS[ev.status]} (${scopeText(ev)})`);
              }}
            />
          )}
          {detail?.kind === 'withdraw' && detail.row.latest && (
            <WithdrawForm
              row={detail.row}
              onCancel={() => setDetail(null)}
              onSubmit={async (input) => {
                const ev = await withdrawPermission(ventureId, token, detail.row.latest!.eventId, input);
                await done(`Permission withdrawn: ${PERMISSION_LABELS[ev.permissionType]} (${scopeText(ev)})`);
              }}
            />
          )}
          {detail?.kind === 'history' && (
            <div style={CARD}>
              <div className="nv-surface-head">
                <strong>History — {PERMISSION_LABELS[detail.type]}</strong>
                <button type="button" className="nv-link-btn" onClick={() => setDetail(null)}>Close</button>
              </div>
              {detail.events === null && <p className="nv-muted" role="status">Loading history…</p>}
              {detail.error && <p className="nv-muted" role="alert">Could not load history: {detail.error}</p>}
              {detail.events?.length === 0 && !detail.error && <p className="nv-muted">No events recorded. Status: Not requested.</p>}
              {detail.events && detail.events.length > 0 && (
                <table className="nv-table">
                  <thead>
                    <tr><th>Recorded</th><th>Decision</th><th>Scope</th><th>Given by</th><th>Effective</th><th>Expiry</th><th>Notes</th><th>Evidence</th></tr>
                  </thead>
                  <tbody>
                    {[...detail.events].reverse().map((e) => (
                      <Fragment key={e.id}>
                      <tr>
                        <td>{fmt(e.recordedAt)}<br /><span className="nv-muted">by {e.recordedBy}</span></td>
                        <td>{STATE_LABELS[e.status]}</td>
                        <td>{scopeText(e)}</td>
                        <td>{e.subjectName} ({e.subjectRole})<br /><span className="nv-muted">{SUBJECT_LABELS[e.subjectType]}</span></td>
                        <td>{fmt(e.effectiveAt)}</td>
                        <td>{e.expiresAt ? fmt(e.expiresAt) : '—'}</td>
                        <td>{e.notes ?? '—'}</td>
                        <td>
                          <span className="nv-muted">{evidenceAvailability(e)}</span>
                          {e.hasEvidence && (
                            <>
                              <br />
                              <button type="button" className="nv-link-btn" aria-expanded={eventEvidence?.eventId === e.id} onClick={() => void toggleEventEvidence(e.id)}>
                                {eventEvidence?.eventId === e.id ? 'Hide Evidence' : 'View Evidence'}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                      {eventEvidence?.eventId === e.id && (
                        <tr>
                          <td colSpan={8}>
                            {!eventEvidence.evidence && !eventEvidence.error && <p className="nv-muted" role="status">Loading evidence…</p>}
                            {eventEvidence.error && <p className="nv-muted" role="alert">Could not load evidence: {eventEvidence.error}</p>}
                            {eventEvidence.evidence && (
                              <EvidenceDetails type={e.permissionType} status={STATE_LABELS[e.status]} scope={scopeText(e)} recordedAt={e.recordedAt} evidence={eventEvidence.evidence} />
                            )}
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
          {detail?.kind === 'evidence' && (
            <div style={CARD}>
              <div className="nv-surface-head">
                <strong>Evidence — {PERMISSION_LABELS[detail.type]} (latest event)</strong>
                <button type="button" className="nv-link-btn" onClick={() => setDetail(null)}>Close</button>
              </div>
              {!detail.evidence && !detail.error && <p className="nv-muted" role="status">Loading evidence…</p>}
              {detail.error && <p className="nv-muted" role="alert">Could not load evidence: {detail.error}</p>}
              {detail.evidence && detail.row.latest && (
                <EvidenceDetails type={detail.type} status={STATE_LABELS[detail.row.latest.state]} scope={scopeText(detail.row.latest)} recordedAt={detail.row.latest.recordedAt} evidence={detail.evidence} />
              )}
            </div>
          )}
      </>
    );
  }
}

/** Evidence of one specific event. Shown only after an explicit, audited request for that event. */
function EvidenceDetails({ type, status, scope, recordedAt, evidence }: { type: PermissionType; status: string; scope: string; recordedAt: string; evidence: PermissionEvidence }) {
  const none = !evidence.evidenceRef && !evidence.authorityEvidenceRef;
  return (
    <dl className="nv-stack" style={{ gap: 4, margin: 0, ...CARD }}>
      {none && <div role="note"><strong>{NO_EVIDENCE_TEXT}</strong> for this event.</div>}
      <div><strong>Permission:</strong> {PERMISSION_LABELS[type]}</div>
      <div><strong>Decision:</strong> {status}</div>
      <div><strong>Scope:</strong> {scope}</div>
      <div><strong>Recorded:</strong> {fmt(recordedAt)}</div>
      <div><strong>Given by:</strong> {evidence.subjectName} — {evidence.subjectRole} ({SUBJECT_LABELS[evidence.subjectType]})</div>
      <div><strong>Basis of authority:</strong> {evidence.authorityBasis}</div>
      <div><strong>Evidence type:</strong> {evidence.evidenceType ? EVIDENCE_LABELS[evidence.evidenceType] : NO_EVIDENCE_TEXT}</div>
      <div><strong>Evidence reference:</strong> {evidence.evidenceRef ?? NO_EVIDENCE_TEXT}</div>
      {(evidence.subjectType === 'AUTHORIZED_REPRESENTATIVE' || evidence.authorityEvidenceRef) && (
        <div><strong>Representative authority evidence:</strong> {evidence.authorityEvidenceRef ?? NO_EVIDENCE_TEXT}</div>
      )}
    </dl>
  );
}

function useSubmit<T>(onSubmit: (v: T) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (v: T) => {
    setBusy(true);
    setError(null);
    try {
      await onSubmit(v);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

function SubjectFields({ value, onChange }: { value: SubjectState; onChange: (v: SubjectState) => void }) {
  const set = (k: keyof SubjectState) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value });
  return (
    <>
      <div className="nv-field-row-2" style={ROW2}>
        <label className="nv-field" style={FIELD}>
          <span>Given by *</span>
          <select className="field-input" value={value.subjectType} onChange={set('subjectType')} required>
            <option value="">Select…</option>
            {SUBJECT_TYPES.map((s) => <option key={s} value={s}>{SUBJECT_LABELS[s]}</option>)}
          </select>
        </label>
        <label className="nv-field" style={FIELD}>
          <span>Full name *</span>
          <input className="field-input" value={value.subjectName} onChange={set('subjectName')} required maxLength={120} />
        </label>
      </div>
      <div className="nv-field-row-2" style={ROW2}>
        <label className="nv-field" style={FIELD}>
          <span>Role / designation *</span>
          <input className="field-input" value={value.subjectRole} onChange={set('subjectRole')} required maxLength={120} />
        </label>
        <label className="nv-field" style={FIELD}>
          <span>Basis of authority *</span>
          <input className="field-input" value={value.authorityBasis} onChange={set('authorityBasis')} required maxLength={300}
            placeholder={value.subjectType === 'AUTHORIZED_REPRESENTATIVE' ? 'e.g. Board resolution dated …, power of attorney …' : 'e.g. Founder of the venture'} />
        </label>
      </div>
      {value.subjectType === 'AUTHORIZED_REPRESENTATIVE' && (
        <label className="nv-field" style={FIELD}>
          <span>Authority evidence reference * (a job title alone is not authority)</span>
          <input className="field-input" value={value.authorityEvidenceRef} onChange={set('authorityEvidenceRef')} required maxLength={500} placeholder="Where the authorization document is filed" />
        </label>
      )}
    </>
  );
}

interface SubjectState { subjectType: SubjectType | ''; subjectName: string; subjectRole: string; authorityBasis: string; authorityEvidenceRef: string }
const EMPTY_SUBJECT: SubjectState = { subjectType: '', subjectName: '', subjectRole: '', authorityBasis: '', authorityEvidenceRef: '' };

function EvidenceFields({ evidenceType, evidenceRef, onType, onRef, required, excludeRecorded }: {
  evidenceType: EvidenceType | ''; evidenceRef: string; onType: (v: EvidenceType | '') => void; onRef: (v: string) => void; required: boolean; excludeRecorded: boolean;
}) {
  return (
    <div className="nv-field-row-2" style={ROW2}>
      <label className="nv-field" style={FIELD}>
        <span>Evidence type{required ? ' *' : ''}</span>
        <select className="field-input" value={evidenceType} onChange={(e) => onType(e.target.value as EvidenceType | '')} required={required}>
          <option value="">Select…</option>
          {EVIDENCE_TYPES.filter((t) => !(excludeRecorded && t === 'RECORDED_STATEMENT')).map((t) => <option key={t} value={t}>{EVIDENCE_LABELS[t]}</option>)}
        </select>
      </label>
      <label className="nv-field" style={FIELD}>
        <span>Evidence reference{required ? ' *' : ''}</span>
        <input className="field-input" value={evidenceRef} onChange={(e) => onRef(e.target.value)} required={required} maxLength={500}
          placeholder={evidenceType === 'EXISTING_CONSENT_RECORD' ? 'Consent record ID' : 'Form number, email date and sender, file location…'} />
      </label>
    </div>
  );
}

function RecordForm({ type, data, onCancel, onSubmit }: { type: PermissionType; data: PermissionsResponse; onCancel: () => void; onSubmit: (v: RecordPermissionInput) => Promise<void> }) {
  const scopes = ALLOWED_SCOPES[type];
  const [subject, setSubject] = useState<SubjectState>(EMPTY_SUBJECT);
  const [status, setStatus] = useState<PermissionEventStatus | ''>('');
  const [scopeType, setScopeType] = useState<ScopeType | ''>(scopes.length === 1 ? scopes[0] : '');
  const [resourceRef, setResourceRef] = useState('');
  const [hashing, setHashing] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [evidenceType, setEvidenceType] = useState<EvidenceType | ''>('');
  const [evidenceRef, setEvidenceRef] = useState('');
  const [effectiveAt, setEffectiveAt] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [notes, setNotes] = useState('');
  const { busy, error, setError, run } = useSubmit(onSubmit);
  const granting = status === 'GRANTED';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!status || !scopeType || !subject.subjectType) return setError('Select who gave the decision, the decision and the scope.');
    const ref = scopeType === 'VENTURE' ? '' : resourceRef.trim();
    const current = data.permissions.find((p) => p.type === type)?.scopes.find((s) => s.scopeType === scopeType && s.resourceRef === ref);
    void run({
      permissionType: type, status, scopeType, resourceRef: ref || undefined,
      subjectType: subject.subjectType, subjectName: subject.subjectName, subjectRole: subject.subjectRole, authorityBasis: subject.authorityBasis,
      authorityEvidenceRef: subject.authorityEvidenceRef || undefined, purpose: purpose || undefined,
      evidenceType: evidenceType || undefined, evidenceRef: evidenceRef || undefined,
      effectiveAt: toIso(effectiveAt), expiresAt: granting ? toIso(expiresAt) : undefined, notes: notes || undefined,
      expectedPreviousEventId: current?.eventId,
    });
  };

  return (
    <form className="nv-form-grid" style={FORM} onSubmit={submit}>
      <div className="nv-surface-head">
        <strong>Record Permission — {PERMISSION_LABELS[type]}</strong>
        <button type="button" className="nv-link-btn" onClick={onCancel}>Cancel</button>
      </div>
      <p className="nv-muted" style={{ margin: 0 }}>
        Record only a decision the founder or an authorized representative actually communicated. Do not record a grant without evidence.
        {type === 'MEETING_RECORDING' && ' Recording permission must be obtained before the meeting is recorded.'}
      </p>
      <SubjectFields value={subject} onChange={setSubject} />
      <div className="nv-field-row-2" style={ROW2}>
        <label className="nv-field" style={FIELD}>
          <span>Decision *</span>
          <select className="field-input" value={status} onChange={(e) => setStatus(e.target.value as PermissionEventStatus | '')} required>
            <option value="">Select…</option>
            {DECISIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
        </label>
        <label className="nv-field" style={FIELD}>
          <span>Scope *</span>
          <select className="field-input" value={scopeType} onChange={(e) => { setScopeType(e.target.value as ScopeType | ''); setResourceRef(''); }} required>
            {scopes.length > 1 && <option value="">Select…</option>}
            {scopes.map((s) => <option key={s} value={s}>{SCOPE_LABELS[s]}</option>)}
          </select>
        </label>
      </div>
      {scopeType === 'DOCUMENT' && (
        <div className="nv-field-row-2" style={ROW2}>
          <label className="nv-field" style={FIELD}>
            <span>Identify the document (fingerprint computed in this browser; the file is not uploaded)</span>
            <input type="file" className="field-input" disabled={hashing} onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setHashing(true);
              try { setResourceRef(await sha256OfFile(f)); } catch { setError('Could not read the file to compute its fingerprint.'); } finally { setHashing(false); }
            }} />
          </label>
          <label className="nv-field" style={FIELD}>
            <span>Document SHA-256 *</span>
            <input className="field-input" value={resourceRef} onChange={(e) => setResourceRef(e.target.value.trim().toLowerCase())} required pattern="[0-9a-f]{64}" />
          </label>
        </div>
      )}
      {(scopeType === 'MEETING' || scopeType === 'SUMMARY_VERSION') && (
        <label className="nv-field" style={FIELD}>
          <span>{scopeType === 'MEETING' ? 'Meeting reference * (e.g. MTG-2026-12-23)' : 'Summary version * (e.g. v3)'}</span>
          <input className="field-input" value={resourceRef} onChange={(e) => setResourceRef(e.target.value)} required maxLength={120} />
        </label>
      )}
      <label className="nv-field" style={FIELD}>
        <span>Authorized purpose{granting ? ' *' : ''}</span>
        <input className="field-input" value={purpose} onChange={(e) => setPurpose(e.target.value)} required={granting} maxLength={500} />
      </label>
      <EvidenceFields evidenceType={evidenceType} evidenceRef={evidenceRef} onType={setEvidenceType} onRef={setEvidenceRef} required={granting} excludeRecorded={type === 'MEETING_RECORDING'} />
      <div className="nv-field-row-2" style={ROW2}>
        <label className="nv-field" style={FIELD}>
          <span>Effective from (blank = now)</span>
          <input type="datetime-local" className="field-input" value={effectiveAt} onChange={(e) => setEffectiveAt(e.target.value)} />
        </label>
        <label className="nv-field" style={FIELD}>
          <span>Expiry (grants only, optional)</span>
          <input type="datetime-local" className="field-input" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} disabled={!granting} />
        </label>
      </div>
      <label className="nv-field" style={FIELD}>
        <span>Notes{status === 'DECLINED' ? ' (or evidence reference) *' : ''}</span>
        <textarea rows={2} className="field-input" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
      </label>
      {error && <p className="nv-muted" role="alert">Not recorded: {error}</p>}
      <div className="nv-inline-actions">
        <button type="submit" className="nv-btn-primary" disabled={busy || hashing}>{busy ? 'Saving…' : 'Save Permission Record'}</button>
        <button type="button" className="nv-btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

function WithdrawForm({ row, onCancel, onSubmit }: { row: PanelRow; onCancel: () => void; onSubmit: (v: Partial<RecordPermissionInput>) => Promise<void> }) {
  const [sameSubject, setSameSubject] = useState<'' | 'same' | 'other'>('');
  const [subject, setSubject] = useState<SubjectState>(EMPTY_SUBJECT);
  const [evidenceType, setEvidenceType] = useState<EvidenceType | ''>('');
  const [evidenceRef, setEvidenceRef] = useState('');
  const [effectiveAt, setEffectiveAt] = useState('');
  const [notes, setNotes] = useState('');
  const { busy, error, setError, run } = useSubmit(onSubmit);
  const latest = row.latest!;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!sameSubject) return setError('Select who communicated the withdrawal.');
    if (!notes.trim() && !evidenceRef.trim()) return setError('Record how the withdrawal was communicated (notes or evidence reference).');
    void run({
      ...(sameSubject === 'other' ? {
        subjectType: subject.subjectType || undefined, subjectName: subject.subjectName, subjectRole: subject.subjectRole,
        authorityBasis: subject.authorityBasis, authorityEvidenceRef: subject.authorityEvidenceRef || undefined,
      } as Partial<RecordPermissionInput> : {}),
      evidenceType: evidenceType || undefined, evidenceRef: evidenceRef || undefined, effectiveAt: toIso(effectiveAt), notes: notes || undefined,
    });
  };

  return (
    <form className="nv-form-grid" style={FORM} onSubmit={submit}>
      <div className="nv-surface-head">
        <strong>Withdraw — {row.label} ({scopeText(latest)})</strong>
        <button type="button" className="nv-link-btn" onClick={onCancel}>Cancel</button>
      </div>
      <p className="nv-muted" style={{ margin: 0 }}>Withdrawal is recorded as a new event; the original grant stays in the history and is never revived.</p>
      <label className="nv-field" style={FIELD}>
        <span>Withdrawal communicated by *</span>
        <select className="field-input" value={sameSubject} onChange={(e) => setSameSubject(e.target.value as '' | 'same' | 'other')} required>
          <option value="">Select…</option>
          <option value="same">{latest.subjectName} (gave the grant)</option>
          <option value="other">Someone else</option>
        </select>
      </label>
      {sameSubject === 'other' && <SubjectFields value={subject} onChange={setSubject} />}
      <EvidenceFields evidenceType={evidenceType} evidenceRef={evidenceRef} onType={setEvidenceType} onRef={setEvidenceRef} required={false} excludeRecorded={false} />
      <label className="nv-field" style={FIELD}>
        <span>Withdrawn on (blank = now)</span>
        <input type="datetime-local" className="field-input" value={effectiveAt} onChange={(e) => setEffectiveAt(e.target.value)} />
      </label>
      <label className="nv-field" style={FIELD}>
        <span>Notes</span>
        <textarea rows={2} className="field-input" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
      </label>
      {error && <p className="nv-muted" role="alert">Not recorded: {error}</p>}
      <div className="nv-inline-actions">
        <button type="submit" className="nv-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save Withdrawal'}</button>
        <button type="button" className="nv-btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

// Founder Intelligence (agent server) in the Admin Venture workspace: document ingestion, extraction and draft
// review. Admin-only. Everything shown comes from the agent server; nothing is stored in the browser, nothing is
// published, and approving a draft here never changes the venture record or investor-facing content.
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { VentureDetail } from '../../types/nivesha';
import {
  ACCEPTED_UPLOAD,
  CONFIDENTIALITY_LABELS,
  CONFIDENTIALITY_LEVELS,
  FORMAT_LABELS,
  SOURCE_KIND_LABELS,
  SOURCE_KINDS,
  UNIT_STATUS_LABELS,
  buildExtractionRequest,
  extractionBlocker,
  sourceProcessingStatus,
} from '../../data/agentSources';
import type { DraftRow, FiState, InternalFactRow, Readiness, SourceKind, SourceSummary } from '../../data/agentSources';
import { OTHER_FIELDS_TITLE, buildExtractionReview } from '../../data/extractionReview';
import type { ReviewRow } from '../../data/extractionReview';
import {
  AgentApiError,
  decideDraft,
  fetchAgentSources,
  fetchDrafts,
  fetchFounderIntelligence,
  fetchReadiness,
  runExtraction,
  uploadAgentDocument,
} from '../../services/agentApi';
import type { BadgeTone } from '../../utils/formatters';
import { BadgePill } from '../dashboard/DashboardShared';

interface Props {
  venture: VentureDetail;
  token: string;
}

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; readiness: Readiness; sources: SourceSummary[]; drafts: DraftRow[]; internalFacts: InternalFactRow[]; fi: FiState }
  | { kind: 'unavailable'; message: string }
  | { kind: 'error'; message: string };
type UploadLog = { name: string; state: 'uploading' | 'uploaded' | 'failed'; message: string };
type RunState = { kind: 'idle' } | { kind: 'running'; startedAt: number } | { kind: 'done'; message: string } | { kind: 'failed'; message: string; details: string[] };

const CARD = { padding: 12, border: '1px solid rgba(127,127,127,0.25)', borderRadius: 8, background: 'var(--surface, #fff)' } as const;
const FIELD = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 } as const;
const ROW2 = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 } as const;
const STATUS_TONE: Record<string, BadgeTone> = { Draft: 'partial', 'Proposed Change': 'risk', Approved: 'verified', Rejected: 'neutral' };
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Request failed');
const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const mb = (n: number) => `${Math.round(n / (1024 * 1024))} MB`;

export function FounderIntelligencePanel({ venture, token }: Props) {
  const ventureId = venture.id;
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [uploads, setUploads] = useState<UploadLog[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [pageSpecs, setPageSpecs] = useState<Record<string, string>>({});
  const [run, setRun] = useState<RunState>({ kind: 'idle' });
  const [now, setNow] = useState(Date.now());
  const [deciding, setDeciding] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [readiness, sources, d, fi] = await Promise.all([
        fetchReadiness(ventureId, token), fetchAgentSources(ventureId, token), fetchDrafts(ventureId, token), fetchFounderIntelligence(ventureId, token),
      ]);
      setLoad({ kind: 'ready', readiness, sources, drafts: d.drafts, internalFacts: d.internalFacts, fi });
      setSelected((cur) => cur.filter((id) => sources.some((s) => s.id === id)));
    } catch (e) {
      setLoad(e instanceof AgentApiError && e.unavailable ? { kind: 'unavailable', message: e.message } : { kind: 'error', message: errText(e) });
    }
  }, [ventureId, token]);

  useEffect(() => {
    setLoad({ kind: 'loading' });
    setUploads([]);
    setSelected([]);
    setPageSpecs({});
    setRun({ kind: 'idle' });
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (run.kind !== 'running') return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [run.kind]);

  const ready = load.kind === 'ready' ? load : null;
  const review = useMemo(
    () => (ready ? buildExtractionReview({ venture, drafts: ready.drafts, internalFacts: ready.internalFacts, fi: ready.fi, sources: ready.sources }) : null),
    [ready, venture],
  );
  const blocker = extractionBlocker(ready?.readiness ?? null, ready?.sources.length ?? 0);

  const extract = async () => {
    if (!ready) return;
    const req = buildExtractionRequest(ready.sources, selected, pageSpecs);
    if (!req.ok) return setRun({ kind: 'failed', message: req.error, details: [] });
    setRun({ kind: 'running', startedAt: Date.now() });
    try {
      const r = await runExtraction(ventureId, token, req.body);
      setRun({
        kind: 'done',
        message: r.persisted && r.saved
          ? `Extraction saved for review: ${r.saved.staged.length} field draft(s), ${r.saved.internalFacts.length} additional fact(s), ${r.saved.unchanged.length} unchanged approved value(s), ${r.saved.conflicts} conflict(s).`
          : 'Extraction completed but was not saved (it did not meet the conditions for a reviewable record). See the blockers in the latest run.',
      });
      await refresh();
    } catch (e) {
      setRun({ kind: 'failed', message: errText(e), details: e instanceof AgentApiError ? e.details : [] });
    }
  };

  const decide = async (draftId: string, decision: 'approve' | 'reject') => {
    setDeciding(draftId);
    setDecisionError(null);
    try {
      await decideDraft(ventureId, token, draftId, decision);
      await refresh();
    } catch (e) {
      setDecisionError(errText(e));
    } finally {
      setDeciding(null);
    }
  };

  return (
    <section className="nv-surface">
      <div className="nv-surface-head">
        <div>
          <h3 className="nv-section-title" style={{ margin: 0 }}>Founder Intelligence — Documents &amp; Extraction (Admin only)</h3>
          <span className="nv-muted">
            Documents are processed only with recorded founder permission. Extracted information stays as Admin-only drafts; nothing is published or written to the venture record.
          </span>
        </div>
        <div className="nv-inline-actions">
          <button type="button" className="nv-btn-secondary" onClick={() => void refresh()} disabled={load.kind === 'loading'}>Refresh</button>
        </div>
      </div>

      {load.kind === 'loading' && <p className="nv-muted" role="status">Loading Founder Intelligence…</p>}
      {load.kind === 'unavailable' && <p className="nv-muted" role="alert">Founder Intelligence service unavailable — documents cannot be uploaded or extracted right now. ({load.message})</p>}
      {load.kind === 'error' && <p className="nv-muted" role="alert">Could not load Founder Intelligence: {load.message}</p>}

      {ready && (
        <div className="nv-stack" style={{ gap: 14 }}>
          <StatusStrip r={ready.readiness} />
          <UploadForm
            readiness={ready.readiness}
            onUpload={async (file, meta) => {
              setUploads((u) => [{ name: file.name, state: 'uploading', message: 'Uploading…' }, ...u.filter((x) => x.name !== file.name)]);
              try {
                const r = await uploadAgentDocument(ventureId, token, file, meta);
                const pages = Object.entries(r.pageStatus).map(([k, n]) => `${n} ${UNIT_STATUS_LABELS[k] ?? k}`).join(', ');
                setUploads((u) => u.map((x) => (x.name === file.name ? { ...x, state: 'uploaded', message: `Stored as ${FORMAT_LABELS[r.format] ?? r.format}${pages ? ` — ${pages}` : ''}${r.warnings.length ? ` — ${r.warnings.length} warning(s)` : ''}` } : x)));
                await refresh();
              } catch (e) {
                const msg = errText(e);
                const hint = /permission/i.test(msg) ? ' Record the founder permission in Venture Information → Founder Permissions first.' : '';
                setUploads((u) => u.map((x) => (x.name === file.name ? { ...x, state: 'failed', message: `${msg}${hint}` } : x)));
              }
            }}
          />
          {uploads.length > 0 && (
            <ul className="nv-stack" style={{ gap: 4, margin: 0, paddingLeft: 18 }} aria-label="Uploads this session">
              {uploads.map((u) => (
                <li key={u.name}>
                  <strong>{u.name}</strong> — <BadgePill label={u.state === 'uploading' ? 'Uploading' : u.state === 'uploaded' ? 'Uploaded' : 'Failed'} tone={u.state === 'failed' ? 'risk' : u.state === 'uploaded' ? 'verified' : 'partial'} /> {u.message}
                </li>
              ))}
            </ul>
          )}

          <SourcesTable sources={ready.sources} fi={ready.fi} selected={selected} setSelected={setSelected} pageSpecs={pageSpecs} setPageSpecs={setPageSpecs} />

          <div style={CARD}>
            <div className="nv-surface-head">
              <strong>Extract Information</strong>
              <button type="button" className="nv-btn-primary" disabled={Boolean(blocker) || run.kind === 'running' || selected.length === 0} onClick={() => void extract()} title={blocker ?? (selected.length ? undefined : 'Select at least one source')}>
                {run.kind === 'running' ? 'Extracting…' : 'Extract Information'}
              </button>
            </div>
            <p className="nv-muted" style={{ margin: 0 }}>
              Template: {ready.readiness.productionTemplate
                ? `${ready.readiness.productionTemplate.key} (${ready.readiness.productionTemplate.questionCount} questions)`
                : `No compatible active extraction template for "${ready.readiness.sector ?? 'unknown sector'}" — extracted facts would be kept only as Additional Information, with no field drafts.`}
              {ready.readiness.stagedTemplate && ` A staged template (${ready.readiness.stagedTemplate.key}) exists but is not active and is not used.`}
            </p>
            {blocker && <p className="nv-muted" role="note" style={{ margin: '6px 0 0' }}><strong>Unavailable:</strong> {blocker}</p>}
            {!blocker && selected.length === 0 && <p className="nv-muted" style={{ margin: '6px 0 0' }}>Select the source documents to include in the table above.</p>}
            {run.kind === 'running' && <p role="status" style={{ margin: '6px 0 0' }}>Extraction in progress… {Math.max(0, Math.round((now - run.startedAt) / 1000))}s</p>}
            {run.kind === 'done' && <p role="status" style={{ margin: '6px 0 0' }}>{run.message}</p>}
            {run.kind === 'failed' && (
              <div role="alert" style={{ marginTop: 6 }}>
                <p style={{ margin: 0 }}>Extraction not completed: {run.message}</p>
                {run.details.length > 0 && <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{run.details.map((d) => <li key={d} className="nv-muted">{d}</li>)}</ul>}
              </div>
            )}
          </div>

          {review && (
            <div className="nv-stack" style={{ gap: 12 }}>
              <div className="nv-surface-head" style={{ marginBottom: 0 }}>
                <strong>Extraction Review (Admin only)</strong>
                <span className="nv-muted">
                  {review.counts.drafts} draft(s): {review.counts.pending} awaiting review, {review.counts.approved} approved, {review.counts.rejected} rejected.
                  {ready.fi.latest && ` Latest extraction ${fmt(ready.fi.latest.createdAt)} (${ready.fi.latest.coverage}).`}
                </span>
              </div>
              <p className="nv-muted" style={{ margin: 0 }}>
                Approving a draft records the Admin decision in the agent store only. It does not change the venture record, the public profile or investor-facing content.
              </p>
              {decisionError && <p role="alert" className="nv-muted">Decision not recorded: {decisionError}</p>}
              {review.counts.drafts === 0 && <p className="nv-muted">No extracted field drafts yet.</p>}
              {review.sections.map((sec) => (
                <div key={sec.title} style={CARD}>
                  <strong>{sec.title === OTHER_FIELDS_TITLE ? `${sec.title} (not in the ${venture.sector ?? ''} profile layout)` : sec.title}</strong>
                  {sec.historical.length > 0 && <DraftTable caption="Historical and current figures" rows={sec.historical} deciding={deciding} onDecide={decide} />}
                  {sec.projected.length > 0 && <DraftTable caption="Projected figures and proposed terms" rows={sec.projected} deciding={deciding} onDecide={decide} />}
                </div>
              ))}

              <div style={CARD}>
                <strong>Missing Information ({review.missing.length})</strong>
                {!ready.fi.latest && <p className="nv-muted" style={{ margin: '6px 0 0' }}>Available after the first saved extraction.</p>}
                {ready.fi.latest && review.missing.length === 0 && <p className="nv-muted" style={{ margin: '6px 0 0' }}>No missing or partial data points were reported.</p>}
                {review.missing.length > 0 && (
                  <table className="nv-table" style={{ marginTop: 6 }}>
                    <thead><tr><th>Q</th><th>Data point</th><th>Status</th><th>Gap</th></tr></thead>
                    <tbody>
                      {review.missing.map((m) => (
                        <tr key={`${m.questionNumber}-${m.point}`}>
                          <td title={m.question}>{m.questionNumber}</td>
                          <td>{m.point}</td>
                          <td><BadgePill label={m.status === 'missing' ? 'Missing' : 'Partial'} tone={m.status === 'missing' ? 'risk' : 'partial'} /></td>
                          <td>{m.gap ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {review.followUps.length > 0 && (
                  <>
                    <p style={{ margin: '8px 0 2px' }}><strong>Suggested Admin follow-ups</strong></p>
                    <ul style={{ margin: 0, paddingLeft: 18 }}>{review.followUps.map((f) => <li key={f}>{f}</li>)}</ul>
                  </>
                )}
              </div>

              <div style={CARD}>
                <strong>Conflicting Information ({review.conflicts.length})</strong>
                {review.conflicts.length === 0 ? (
                  <p className="nv-muted" style={{ margin: '6px 0 0' }}>No conflicts recorded.</p>
                ) : (
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {review.conflicts.map((c, i) => (
                      <li key={i}><strong>{c.title}</strong> ({c.origin === 'agent_conflict' ? 'between sources' : 'differs from an approved value'}, {c.status}): {c.detail}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div style={CARD}>
                <strong>Additional Information ({review.additional.length})</strong>
                <p className="nv-muted" style={{ margin: '2px 0 0' }}>Source-supported facts that do not map to a single questionnaire field. Admin only; never written to venture fields.</p>
                {review.additional.length > 0 && (
                  <table className="nv-table" style={{ marginTop: 6 }}>
                    <thead><tr><th>Fact</th><th>Value</th><th>Period</th><th>Source</th><th>Excerpt</th><th>Why retained</th></tr></thead>
                    <tbody>
                      {review.additional.map((a, i) => (
                        <tr key={i}>
                          <td>{a.label}</td>
                          <td>{a.value}{a.classification && <><br /><span className="nv-muted">{a.classification}</span></>}</td>
                          <td>{a.period ?? '—'}{a.periodNature && <><br /><span className="nv-muted">{a.periodNature}</span></>}</td>
                          <td>{a.sourceName}{a.location && <><br /><span className="nv-muted">{a.location}</span></>}</td>
                          <td>{a.excerpt ? `“${a.excerpt}”` : '—'}</td>
                          <td>{a.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {ready.fi.research.length > 0 && (
                <p className="nv-muted" style={{ margin: 0 }}>
                  {ready.fi.research.length} research item(s) were noted for future due diligence and remain inactive. No research is run; due diligence requires an approved venture version, the applicable founder permissions and an explicit Admin action.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function StatusStrip({ r }: { r: Readiness }) {
  return (
    <div className="nv-inline-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
      <BadgePill label={r.ai.liveCallsEnabled ? 'Live AI enabled' : 'Live AI disabled'} tone={r.ai.liveCallsEnabled ? 'verified' : 'locked'} />
      <BadgePill label={r.productionTemplate ? `Template ${r.productionTemplate.key}` : 'No active template'} tone={r.productionTemplate ? 'verified' : 'partial'} />
      <BadgePill
        label={r.ventureDocumentProcessing.allowed ? 'Document processing permitted (venture)' : 'No venture-wide document processing permission'}
        tone={r.ventureDocumentProcessing.allowed ? 'verified' : 'neutral'}
      />
      <span className="nv-muted">Upload limit {mb(r.limits.maxUploadBytes)}</span>
    </div>
  );
}

function UploadForm({ readiness, onUpload }: { readiness: Readiness; onUpload: (file: File, meta: { kind: string; confidentialityLevel: string; transcriptOrigin?: 'RECORDING' | 'MANUAL_NOTES'; meetingId?: string; recordedAt?: string }) => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<SourceKind | ''>('');
  const [level, setLevel] = useState('');
  const [origin, setOrigin] = useState<'' | 'RECORDING' | 'MANUAL_NOTES'>('');
  const [meetingId, setMeetingId] = useState('');
  const [recordedAt, setRecordedAt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const captions = Boolean(file && /\.(vtt|srt)$/i.test(file.name));
  const needsOrigin = kind === 'meeting_transcript' || captions;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!file || !kind || !level) return setError('Choose a file, its document type and its confidentiality level.');
    if (file.size > readiness.limits.maxUploadBytes) return setError(`File is larger than the ${mb(readiness.limits.maxUploadBytes)} upload limit.`);
    if (needsOrigin && !origin) return setError('State whether this transcript comes from a recording or from manually written notes.');
    if (captions && origin === 'MANUAL_NOTES') return setError('Timed captions (.vtt/.srt) come from a recording.');
    if (origin === 'RECORDING' && (!meetingId.trim() || !recordedAt)) return setError('A recorded transcript needs the meeting reference and the recording date.');
    setBusy(true);
    try {
      await onUpload(file, {
        kind, confidentialityLevel: level,
        ...(needsOrigin && origin ? { transcriptOrigin: origin } : {}),
        ...(origin === 'RECORDING' ? { meetingId: meetingId.trim(), recordedAt: new Date(recordedAt).toISOString() } : {}),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form style={{ ...CARD, display: 'grid', gap: 10 }} onSubmit={(e) => void submit(e)}>
      <strong>Upload a source document</strong>
      <span className="nv-muted">PDF pitch decks, PowerPoint (.pptx), PNG/JPEG images, transcripts (.txt, .vtt, .srt) and text documents. Permission evidence files do not belong here.</span>
      <div style={ROW2}>
        <label style={FIELD}>
          <span>File *</span>
          <input type="file" className="field-input" accept={ACCEPTED_UPLOAD} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <label style={FIELD}>
          <span>Document type *</span>
          <select className="field-input" value={kind} onChange={(e) => setKind(e.target.value as SourceKind | '')}>
            <option value="">Select…</option>
            {SOURCE_KINDS.map((k) => <option key={k} value={k}>{SOURCE_KIND_LABELS[k]}</option>)}
          </select>
        </label>
        <label style={FIELD}>
          <span>Confidentiality *</span>
          <select className="field-input" value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">Select…</option>
            {CONFIDENTIALITY_LEVELS.map((l) => <option key={l} value={l}>{CONFIDENTIALITY_LABELS[l]}</option>)}
          </select>
        </label>
      </div>
      {needsOrigin && (
        <div style={ROW2}>
          <label style={FIELD}>
            <span>Transcript origin *</span>
            <select className="field-input" value={origin} onChange={(e) => setOrigin(e.target.value as '' | 'RECORDING' | 'MANUAL_NOTES')}>
              <option value="">Select…</option>
              <option value="RECORDING">From a recording (needs recording permission)</option>
              {!captions && <option value="MANUAL_NOTES">Manually written notes (never recorded)</option>}
            </select>
          </label>
          {origin === 'RECORDING' && (
            <>
              <label style={FIELD}>
                <span>Meeting reference *</span>
                <input className="field-input" value={meetingId} onChange={(e) => setMeetingId(e.target.value)} maxLength={120} placeholder="As recorded in Founder Permissions" />
              </label>
              <label style={FIELD}>
                <span>Recorded on *</span>
                <input type="datetime-local" className="field-input" value={recordedAt} onChange={(e) => setRecordedAt(e.target.value)} />
              </label>
            </>
          )}
        </div>
      )}
      {error && <p role="alert" className="nv-muted" style={{ margin: 0 }}>{error}</p>}
      <div><button type="submit" className="nv-btn-primary" disabled={busy}>{busy ? 'Uploading…' : 'Upload Document'}</button></div>
    </form>
  );
}

function SourcesTable({ sources, fi, selected, setSelected, pageSpecs, setPageSpecs }: {
  sources: SourceSummary[]; fi: FiState; selected: string[]; setSelected: (f: (cur: string[]) => string[]) => void;
  pageSpecs: Record<string, string>; setPageSpecs: (f: (cur: Record<string, string>) => Record<string, string>) => void;
}) {
  if (sources.length === 0) return <p className="nv-muted" style={{ margin: 0 }}>No source documents stored for this venture on the agent server yet.</p>;
  return (
    <table className="nv-table">
      <thead>
        <tr><th>Use</th><th>Document</th><th>Type</th><th>Pages / slides</th><th>Visual evidence</th><th>Processing</th><th>Pages to extract</th></tr>
      </thead>
      <tbody>
        {sources.map((s) => {
          const checked = selected.includes(s.id);
          const statuses = Object.entries(s.statusCounts).map(([k, n]) => `${n} ${UNIT_STATUS_LABELS[k] ?? k}`).join(', ');
          return (
            <tr key={s.id}>
              <td><input type="checkbox" aria-label={`Include ${s.fileName}`} checked={checked} onChange={() => setSelected((cur) => (checked ? cur.filter((x) => x !== s.id) : [...cur, s.id]))} /></td>
              <td>
                {s.fileName}
                <br /><span className="nv-muted">Uploaded {fmt(s.createdAt)} · {CONFIDENTIALITY_LABELS[s.confidentialityLevel]}{s.origin === 'RECORDING' ? ' · From recording' : s.origin === 'MANUAL_NOTES' ? ' · Manual notes' : ''}</span>
              </td>
              <td>{SOURCE_KIND_LABELS[s.kind as SourceKind] ?? s.kind}<br /><span className="nv-muted">{s.format ? FORMAT_LABELS[s.format] ?? s.format : 'Pasted text'}</span></td>
              <td>
                {s.unitCount ? `${s.unitCount} ${s.unitLabel === 'slide' ? 'slide' : 'page'}${s.unitCount > 1 ? 's' : ''}` : '—'}
                {statuses && <><br /><span className="nv-muted">{statuses}</span></>}
                {s.unreadableUnits.length > 0 && <><br /><span style={{ color: 'var(--risk, #b42318)' }}>Unreadable: {s.unreadableUnits.join(', ')}</span></>}
              </td>
              <td>
                {s.visualAttachments > 0 ? `Available (${s.visualAttachments})` : s.visualReviewUnits.length ? 'Needed — not available' : 'None'}
                {s.visualReviewUnits.length > 0 && <><br /><span className="nv-muted">Visual review: {s.visualReviewUnits.join(', ')}</span></>}
              </td>
              <td>
                {sourceProcessingStatus(s, fi)}
                {s.warnings.length > 0 && (
                  <details><summary className="nv-muted">{s.warnings.length} warning(s)</summary><ul style={{ margin: 0, paddingLeft: 16 }}>{s.warnings.map((w) => <li key={w}>{w}</li>)}</ul></details>
                )}
              </td>
              <td>
                {s.unitCount > 0 ? (
                  <input className="field-input" style={{ maxWidth: 110 }} placeholder="All" aria-label={`Pages of ${s.fileName}`} disabled={!checked}
                    value={pageSpecs[s.id] ?? ''} onChange={(e) => setPageSpecs((cur) => ({ ...cur, [s.id]: e.target.value }))} />
                ) : '—'}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function DraftTable({ caption, rows, deciding, onDecide }: { caption: string; rows: ReviewRow[]; deciding: string | null; onDecide: (id: string, d: 'approve' | 'reject') => void }) {
  return (
    <>
      <p style={{ margin: '8px 0 4px' }} className="nv-muted">{caption}</p>
      <table className="nv-table">
        <thead>
          <tr><th>Field</th><th>Extracted value</th><th>Current / approved value</th><th>Source</th><th>Excerpt</th><th>Classification</th><th>Status</th><th>Review</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Fragment key={r.draftId}>
              <tr>
                <td>{r.fieldName}{r.question && <><br /><span className="nv-muted" title={r.question}>{r.question.slice(0, 80)}{r.question.length > 80 ? '…' : ''}</span></>}</td>
                <td>{r.extractedValue}{r.period && <><br /><span className="nv-muted">{r.period} · {r.periodNature}</span></>}{r.coverage === 'partial' && <><br /><span className="nv-muted">Partial</span></>}</td>
                <td>
                  <span className="nv-muted">Record:</span> {r.recordValue ?? 'Not provided'}
                  {r.approvedValue !== null && <><br /><span className="nv-muted">Approved draft:</span> {r.approvedValue}</>}
                </td>
                <td>{r.sourceName}{r.location && <><br /><span className="nv-muted">{r.location}</span></>}</td>
                <td>{r.excerpt ? `“${r.excerpt}”` : '—'}</td>
                <td>{r.classification}</td>
                <td><BadgePill label={r.reviewStatus} tone={STATUS_TONE[r.reviewStatus] ?? 'neutral'} /></td>
                <td>
                  {(r.reviewStatus === 'Draft' || r.reviewStatus === 'Proposed Change') ? (
                    <div className="nv-inline-actions">
                      <button type="button" className="nv-link-btn" disabled={deciding !== null} onClick={() => onDecide(r.draftId, 'approve')}>Approve draft</button>
                      <button type="button" className="nv-link-btn" disabled={deciding !== null} onClick={() => onDecide(r.draftId, 'reject')}>Reject</button>
                    </div>
                  ) : '—'}
                </td>
              </tr>
              {r.conflict && (
                <tr><td colSpan={8} className="nv-muted">⚠ {r.conflict}</td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </>
  );
}

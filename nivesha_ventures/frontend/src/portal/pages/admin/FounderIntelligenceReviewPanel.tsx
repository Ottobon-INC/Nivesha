// Founder Intelligence review (Admin only): founder clarification lifecycle, Stage 5 verification results, the
// intelligence report, Admin-only extension information and research readiness. All data comes from the agent server;
// nothing is stored in the browser and nothing is published or sent to founders without an explicit Admin action.
import { useCallback, useEffect, useState } from 'react';
import type { VentureDetail } from '../../types/nivesha';
import {
  AgentApiError,
  clarificationAction,
  clarificationsFromPlan,
  fetchClarifications,
  fetchExtensions,
  fetchFounderIntelligence,
  fetchIntelligenceReport,
  fetchResearch,
  proposeFromClarification,
} from '../../services/agentApi';
import type { ClarificationRow, IntelligenceReport } from '../../services/agentApi';

interface Props {
  venture: VentureDetail;
  token: string;
}

const NEXT_ACTIONS: Record<string, Array<[string, string]>> = {
  Draft: [['submit', 'Submit for approval'], ['withdraw', 'Withdraw']],
  'Pending Admin approval': [['approve', 'Approve'], ['return', 'Return to draft'], ['reject', 'Reject']],
  'Approved for founder': [['release', 'Release to founder'], ['withdraw', 'Withdraw']],
  'Awaiting founder response': [['withdraw', 'Withdraw']],
  'Founder responded': [['review', 'Start review']],
  'Under Admin review': [['resolve', 'Resolve'], ['follow-up', 'Ask follow-up'], ['reject', 'Reject']],
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <strong>{label}:</strong> {value}
    </div>
  );
}

export function FounderIntelligenceReviewPanel({ venture, token }: Props) {
  const ventureId = venture.id;
  const [clar, setClar] = useState<{ ready: boolean; items: ClarificationRow[]; revisions: ClarificationRow[] } | null>(null);
  const [report, setReport] = useState<IntelligenceReport | null>(null);
  const [ext, setExt] = useState<{ records: Array<Record<string, unknown>>; gaps: Array<Record<string, unknown>>; note: string } | null>(null);
  const [research, setResearch] = useState<{ externalResearchEnabled: boolean; note: string; tasks: Array<Record<string, unknown>> } | null>(null);
  const [verifications, setVerifications] = useState<Array<Record<string, unknown>>>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<Record<string, { path: string; value: string }>>({});

  const load = useCallback(async () => {
    try {
      const [c, e, r, fi] = await Promise.all([fetchClarifications(ventureId, token), fetchExtensions(ventureId, token), fetchResearch(ventureId, token), fetchFounderIntelligence(ventureId, token)]);
      setClar(c);
      setExt(e);
      setResearch(r);
      const out = (fi as unknown as { latest?: { output?: { verifications?: Array<Record<string, unknown>> } } | null }).latest?.output;
      setVerifications(out?.verifications ?? []);
    } catch (err) {
      setMessage(err instanceof AgentApiError ? err.message : 'Unable to load Founder Intelligence review data.');
    }
  }, [ventureId, token]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      setMessage(ok);
      await load();
    } catch (err) {
      setMessage(err instanceof AgentApiError ? err.message : 'The action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="nv-surface" aria-label="Founder Intelligence review">
      <div className="nv-surface-head">
        <h3 className="nv-section-title" style={{ margin: 0 }}>Founder Intelligence — Review, Clarifications &amp; Report (Admin only)</h3>
      </div>
      {message && <p className="nv-muted" role="status">{message}</p>}

      <div className="nv-stack">
        <h4>Independent verification (Stage 5)</h4>
        {verifications.length === 0 ? <p className="nv-muted">No proposed fields have been verified yet.</p> : (
          <table className="nv-table">
            <thead><tr><th>Field</th><th>Verdict</th><th>Checks needing review</th></tr></thead>
            <tbody>
              {verifications.map((v, i) => {
                const checks = (v.checks ?? {}) as Record<string, { outcome: string; reason: string | null }>;
                const open = Object.entries(checks).filter(([, c]) => c.outcome === 'fail' || c.outcome === 'unable_to_verify');
                return (
                  <tr key={i}>
                    <td>{String(v.canonicalPath)}</td>
                    <td>{v.verdict === 'verified_against_source' ? 'Verified against source text' : 'Requires review'}</td>
                    <td>{open.length ? open.map(([k, c]) => `${k}: ${c.reason}`).join('; ') : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="nv-muted">Verified against the uploaded source text only. This is not independent third-party verification.</p>
      </div>

      <div className="nv-stack">
        <h4>Founder clarification requests</h4>
        {clar && !clar.ready ? (
          <p className="nv-muted">Clarification tracking is not enabled on this agent database (migration not applied).</p>
        ) : (
          <>
            <div className="nv-inline-actions">
              <button type="button" className="nv-btn-secondary" disabled={busy} onClick={() => act(async () => {
                const r = await clarificationsFromPlan(ventureId, token);
                setMessage(`${r.created} drafts created; ${r.skippedDuplicates.length} duplicates skipped.`);
              }, 'Clarification drafts generated from the latest extraction.')}>
                Generate clarification drafts
              </button>
            </div>
            {(clar?.items ?? []).length === 0 ? <p className="nv-muted">No clarification requests yet.</p> : (
              <table className="nv-table">
                <thead><tr><th>Question</th><th>Reason</th><th>Status</th><th>Founder response</th><th>Actions</th></tr></thead>
                <tbody>
                  {(clar?.items ?? []).map((c) => {
                    const id = String(c.id);
                    const p = proposal[id] ?? { path: String(c.field_path ?? ''), value: '' };
                    return (
                      <tr key={id}>
                        <td>{String(c.question_text)}</td>
                        <td>{String(c.reason)}</td>
                        <td>{String(c.status)}</td>
                        <td>{c.founder_response ? String(c.founder_response) : '—'}</td>
                        <td>
                          <div className="nv-inline-actions">
                            {(NEXT_ACTIONS[String(c.status)] ?? []).map(([a, label]) => (
                              <button key={a} type="button" className="nv-link-btn" disabled={busy} onClick={() => act(() => clarificationAction(ventureId, token, id, a), `${label}: done.`)}>{label}</button>
                            ))}
                          </div>
                          {(c.status === 'Under Admin review' || c.status === 'Resolved') && c.founder_response && (
                            <div className="nv-inline-actions">
                              <input className="field-input" placeholder="canonical field (e.g. capital_target)" value={p.path} onChange={(e) => setProposal({ ...proposal, [id]: { ...p, path: e.target.value } })} />
                              <input className="field-input" placeholder="value as written (e.g. ₹15 crore)" value={p.value} onChange={(e) => setProposal({ ...proposal, [id]: { ...p, value: e.target.value } })} />
                              <button type="button" className="nv-link-btn" disabled={busy || !p.path || !p.value} onClick={() => act(() => proposeFromClarification(ventureId, token, id, p.path, p.value), 'A reviewable draft was created from the founder response.')}>Propose profile update</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {(clar?.revisions ?? []).length > 0 && (
              <details>
                <summary>Revision history ({clar!.revisions.length})</summary>
                <ul>{clar!.revisions.map((r) => <li key={String(r.id)}>{String(r.at)} — {String(r.from_status ?? 'created')} → {String(r.to_status)} ({String(r.actor_role)})</li>)}</ul>
              </details>
            )}
          </>
        )}
      </div>

      <div className="nv-stack">
        <h4>Founder Intelligence report</h4>
        <div className="nv-inline-actions">
          <button type="button" className="nv-btn-primary" disabled={busy} onClick={() => act(async () => setReport(await fetchIntelligenceReport(ventureId, token)), 'Report generated from the stored record.')}>Generate report</button>
        </div>
        {report && (
          <div className="nv-stack">
            <p className="nv-muted">
              {report.version} · run {report.runId ?? 'none'} · {report.generatedAt}
              {report.provider.developmentMock ? ' · DEVELOPMENT MOCK PROVIDER — not AI extraction' : ''}
            </p>
            {report.sections.map((s) => (
              <details key={s.number} open={s.number <= 4}>
                <summary>{s.number}. {s.title} ({s.items.length})</summary>
                {s.note && <p className="nv-muted">{s.note}</p>}
                {s.items.map((it, i) => (
                  <div key={i}>
                    <Row label={it.label} value={it.value} />
                    <span className="nv-muted">[{it.evidenceClass.replace(/_/g, ' ')}]{it.refs.length ? ` · ${it.refs.slice(0, 3).join(' · ')}` : ''}</span>
                  </div>
                ))}
              </details>
            ))}
          </div>
        )}
      </div>

      <div className="nv-stack">
        <h4>Extension information (no approved backend field)</h4>
        <p className="nv-muted">{ext?.note ?? ''}</p>
        {(ext?.records ?? []).length === 0 ? <p className="nv-muted">No extension information in the latest run.</p> : (
          <table className="nv-table">
            <thead><tr><th>Data point</th><th>Original value</th><th>Evidence</th><th>Status</th></tr></thead>
            <tbody>
              {(ext?.records ?? []).map((r, i) => (
                <tr key={i}>
                  <td>{String(r.questionId)} #{String(r.dataPointIndex)} — {String(r.dataPoint)}</td>
                  <td>{String(r.originalValue)}</td>
                  <td>{((r.evidence as Array<{ sourceId: string; location: string }>) ?? []).map((e) => `${e.location}`).join(', ')}</td>
                  <td>{String(r.reviewStatus)} · {String((r.verification as { evidenceValidation?: string })?.evidenceValidation ?? '')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="nv-stack">
        <h4>Authorised research readiness</h4>
        <p className="nv-muted">{research?.note}</p>
        <Row label="External research" value={research?.externalResearchEnabled ? 'Enabled' : 'Disabled until authorised'} />
        {(research?.tasks ?? []).map((t) => (
          <Row key={String(t.id)} label={`${String(t.category)} (${String(t.priority)}) — ${String(t.status)}`} value={String(t.subject)} />
        ))}
      </div>
    </section>
  );
}

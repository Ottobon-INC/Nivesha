// Founder-facing clarification requests. Only questions an Admin has approved and released are shown; the venture is
// derived by the server from the founder's own login. Responses are reviewable proposals: they never change approved
// business information directly. Nothing is stored in the browser.
import { useCallback, useEffect, useState } from 'react';
import { AgentApiError, fetchFounderApprovedProfile, fetchFounderClarifications, respondToClarification } from '../../services/agentApi';
import type { FounderClarification } from '../../services/agentApi';

export function FounderClarificationsSection({ token }: { token: string }) {
  const [ventures, setVentures] = useState<Array<{ id: string; name: string | null; clarifications: FounderClarification[] }> | null>(null);
  const [approved, setApproved] = useState<Array<{ field: string; value: string; period: string | null }>>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [c, p] = await Promise.all([fetchFounderClarifications(token), fetchFounderApprovedProfile(token)]);
      setVentures(c.ventures);
      setApproved(p.ventures.flatMap((v) => v.approved));
    } catch (err) {
      // A failure must never look like "no questions"
      setFailed(true);
      setMessage(err instanceof Error && !(err instanceof AgentApiError && err.unavailable) ? err.message : null);
    }
  }, [token]);
  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (id: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await respondToClarification(token, id, drafts[id] ?? '');
      setMessage('Thank you. Your response was submitted for review.');
      setDrafts({ ...drafts, [id]: '' });
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Your response could not be submitted.');
    } finally {
      setBusy(false);
    }
  };

  const all = (ventures ?? []).flatMap((v) => v.clarifications);
  const pending = all.filter((c) => c.status === 'Pending');
  const others = all.filter((c) => c.status !== 'Pending');
  return (
    <section className="nv-surface" aria-label="Clarification requests">
      <div className="nv-surface-head">
        <h3 className="nv-section-title" style={{ margin: 0 }}>Questions from our team</h3>
      </div>
      {message && <p className="nv-muted" role="status">{message}</p>}
      {failed ? (
        <div className="nv-inline-actions" role="alert">
          <span className="nv-muted">We could not load the questions from our team right now.</span>
          <button type="button" className="nv-btn-secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : ventures === null ? <p className="nv-muted">Loading…</p> : (
        <div className="nv-stack">
          <h4>Waiting for you ({pending.length})</h4>
          {pending.length === 0 && <p className="nv-muted">There are no questions waiting for you.</p>}
          {pending.map((c) => (
            <div key={c.id} className="nv-stack">
              <div><strong>Question:</strong> {c.question}</div>
              <textarea className="field-input" rows={3} maxLength={5000} aria-label="Your response" value={drafts[c.id] ?? ''} onChange={(e) => setDrafts({ ...drafts, [c.id]: e.target.value })} />
              <div className="nv-inline-actions">
                <button type="button" className="nv-btn-primary" disabled={busy || !(drafts[c.id] ?? '').trim()} onClick={() => submit(c.id)}>Send answer</button>
              </div>
            </div>
          ))}
          <h4>Previous responses ({others.length})</h4>
          {others.map((c) => (
            <div key={c.id}>
              <div><strong>Question:</strong> {c.question}</div>
              <div><strong>Your response:</strong> {c.response ?? '—'}</div>
              <div><strong>Status:</strong> {c.status === 'Closed' ? 'Resolved' : 'Under review'}{c.respondedAt ? ` (submitted ${new Date(c.respondedAt).toLocaleString()})` : ''}</div>
            </div>
          ))}
          <h4>Your approved business information</h4>
          {approved.length === 0 ? <p className="nv-muted">No information has been approved yet.</p> : approved.map((a, i) => (
            <div key={i}><strong>{a.field}:</strong> {a.value}{a.period ? ` (${a.period})` : ''}</div>
          ))}
        </div>
      )}
    </section>
  );
}

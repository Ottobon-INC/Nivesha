import { useMemo, useState } from 'react';
import {
  reviewAdminConnection,
  reviewAdminMatchCase,
  runAdminMatchCase,
} from '../../services/adminDashboardApi';
import type {
  Connection,
  InvestorMandate,
  MatchCase,
  MatchOutcome,
  ReviewStage,
  VentureDetail,
} from '../../types/nivesha';
import { BadgePill, EmptyPanel } from '../dashboard/DashboardShared';

interface ConnectionsApprovalsSectionProps {
  connections: Connection[];
  matches: MatchCase[];
  ventures: VentureDetail[];
  mandates: InvestorMandate[];
  token: string;
  onConnectionUpdated: (updated: Connection) => void;
  onMatchUpdated: (updated: MatchCase) => void;
}

type QueueTab = 'pending' | 'connections' | 'matches';

function formatOutcomeMeta(outcome: MatchOutcome): {
  label: string;
  tone: 'verified' | 'partial' | 'risk';
} {
  if (outcome === 'POTENTIALLY_SUITABLE') return { label: 'Suitable', tone: 'verified' };
  if (outcome === 'NEEDS_MORE_INFORMATION') return { label: 'Needs Info', tone: 'partial' };
  return { label: 'Unsuitable', tone: 'risk' };
}

function formatStageMeta(stage: ReviewStage): {
  label: string;
  tone: 'verified' | 'partial' | 'risk' | 'locked';
} {
  if (stage === 'APPROVED_FOR_FACILITATION') return { label: 'Approved', tone: 'verified' };
  if (stage === 'AWAITING_REVIEW') return { label: 'Awaiting Review', tone: 'partial' };
  if (stage === 'APPOINTMENT_REQUESTED') return { label: 'Meeting Requested', tone: 'partial' };
  if (stage === 'APPOINTMENT_SCHEDULED') return { label: 'Meeting Scheduled', tone: 'verified' };
  if (stage === 'CLOSED') return { label: 'Closed', tone: 'risk' };
  return { label: 'Draft', tone: 'locked' };
}

export function ConnectionsApprovalsSection({
  connections,
  matches,
  ventures,
  mandates,
  token,
  onConnectionUpdated,
  onMatchUpdated,
}: ConnectionsApprovalsSectionProps) {
  const [activeQueue, setActiveQueue] = useState<QueueTab>('pending');
  const [search, setSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<string>('ALL');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [runVentureId, setRunVentureId] = useState(ventures[0]?.id || '');
  const [runMandateId, setRunMandateId] = useState(mandates[0]?.id || '');

  const mandateById = useMemo(
    () => new Map(mandates.map((m) => [m.id, m])),
    [mandates],
  );
  const ventureById = useMemo(
    () => new Map(ventures.map((v) => [v.id, v])),
    [ventures],
  );

  const pendingConnections = useMemo(
    () => connections.filter((c) => c.status !== 'DECLINED' && !c.reviewer_approved),
    [connections],
  );

  const pendingMatchReviews = useMemo(
    () =>
      matches.filter(
        (m) => m.review_stage === 'AWAITING_REVIEW' || m.review_stage === 'DRAFT',
      ),
    [matches],
  );

  const orderedConnections = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...connections]
      .filter((c) => {
        if (activeQueue === 'pending' && (c.status === 'DECLINED' || c.reviewer_approved)) {
          return false;
        }
        if (q) {
          const hay = `${c.investor_name} ${c.investor_firm || ''} ${c.company_name}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aPending = a.status !== 'DECLINED' && !a.reviewer_approved ? 0 : 1;
        const bPending = b.status !== 'DECLINED' && !b.reviewer_approved ? 0 : 1;
        return aPending - bPending;
      });
  }, [connections, activeQueue, search]);

  const orderedMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const stageRank: Record<ReviewStage, number> = {
      AWAITING_REVIEW: 0,
      DRAFT: 1,
      APPOINTMENT_REQUESTED: 2,
      APPROVED_FOR_FACILITATION: 3,
      APPOINTMENT_SCHEDULED: 4,
      CLOSED: 5,
    };

    return [...matches]
      .filter((m) => {
        if (
          activeQueue === 'pending' &&
          m.review_stage !== 'AWAITING_REVIEW' &&
          m.review_stage !== 'DRAFT'
        ) {
          return false;
        }
        if (outcomeFilter !== 'ALL' && m.outcome !== outcomeFilter) return false;
        if (q) {
          const mandate = mandateById.get(m.mandate_id);
          const hay = `${m.venture_name || ''} ${m.investor_name || ''} ${mandate?.firm_name || ''} ${m.mandate_id}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const sr = (stageRank[a.review_stage] ?? 9) - (stageRank[b.review_stage] ?? 9);
        if (sr !== 0) return sr;
        const aSuit = a.outcome === 'POTENTIALLY_SUITABLE' ? 0 : 1;
        const bSuit = b.outcome === 'POTENTIALLY_SUITABLE' ? 0 : 1;
        return aSuit - bSuit;
      });
  }, [matches, activeQueue, outcomeFilter, search, mandateById]);

  const handleConnectionReview = async (connId: string, approved: boolean) => {
    setBusyId(connId);
    setFeedback(null);
    setError(null);
    try {
      const updated = await reviewAdminConnection(connId, approved, token);
      onConnectionUpdated(updated);
      setFeedback(
        `Connection ${updated.investor_name} ↔ ${updated.company_name}: ${
          approved ? 'Approved for direct messaging' : 'Declined'
        }.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to review connection.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMatchStage = async (matchId: string, nextStage: ReviewStage) => {
    setBusyId(matchId);
    setFeedback(null);
    setError(null);
    try {
      const updated = await reviewAdminMatchCase(matchId, nextStage, token);
      onMatchUpdated(updated);
      setFeedback(
        `Updated ${updated.venture_name || updated.venture_id} match stage to ${formatStageMeta(updated.review_stage).label}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update match review stage.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReRunSingleMatch = async (ventureId: string, mandateId: string, rowId: string) => {
    setBusyId(rowId);
    setFeedback(null);
    setError(null);
    try {
      const mc = await runAdminMatchCase(ventureId, mandateId, token);
      onMatchUpdated(mc);
      setFeedback(
        `Re-evaluated ${mc.venture_name || ventureId}: ${formatOutcomeMeta(mc.outcome).label} (${formatStageMeta(mc.review_stage).label}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to re-evaluate match.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRunMatch = async () => {
    if (!runVentureId || !runMandateId) return;
    setBusyId('run-match');
    setFeedback(null);
    setError(null);
    try {
      const mc = await runAdminMatchCase(runVentureId, runMandateId, token);
      onMatchUpdated(mc);
      setFeedback(
        `Evaluated match for ${mc.venture_name || runVentureId}: ${formatOutcomeMeta(mc.outcome).label} (${formatStageMeta(mc.review_stage).label}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run matching.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="nv-stack">
      {/* Operational Filter Header */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <div>
            <h2 className="nv-section-title" style={{ margin: 0 }}>
              Connections &amp; Match Facilitation
            </h2>
            <span className="nv-muted">
              Review mutual-consent introductions and approve suitable investor-venture matches in sequence.
            </span>
          </div>
          <div className="nv-inline-actions">
            <BadgePill label={`${pendingConnections.length} Pending Connections`} tone={pendingConnections.length > 0 ? 'partial' : 'verified'} />
            <BadgePill label={`${pendingMatchReviews.length} Matches To Review`} tone={pendingMatchReviews.length > 0 ? 'partial' : 'verified'} />
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginTop: 12,
          }}
        >
          <div className="nv-mode-switch" role="tablist" aria-label="Approval queue view">
            <button
              type="button"
              role="tab"
              aria-selected={activeQueue === 'pending'}
              className={`nv-mode-btn ${activeQueue === 'pending' ? 'is-active' : ''}`}
              onClick={() => setActiveQueue('pending')}
            >
              Needs Action ({pendingConnections.length + pendingMatchReviews.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeQueue === 'connections'}
              className={`nv-mode-btn ${activeQueue === 'connections' ? 'is-active' : ''}`}
              onClick={() => setActiveQueue('connections')}
            >
              All Connections ({connections.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeQueue === 'matches'}
              className={`nv-mode-btn ${activeQueue === 'matches' ? 'is-active' : ''}`}
              onClick={() => setActiveQueue('matches')}
            >
              All Matches ({matches.length})
            </button>
          </div>

          <div className="nv-inline-actions" style={{ flexWrap: 'wrap' }}>
            <input
              type="search"
              className="field-input"
              style={{ width: 220 }}
              placeholder="Search venture or firm..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search connections and matches"
            />
            <select
              className="field-input"
              style={{ width: 170 }}
              value={outcomeFilter}
              onChange={(e) => setOutcomeFilter(e.target.value)}
              aria-label="Filter matches by outcome"
            >
              <option value="ALL">All Outcomes</option>
              <option value="POTENTIALLY_SUITABLE">Suitable</option>
              <option value="NEEDS_MORE_INFORMATION">Needs Info</option>
              <option value="UNSUITABLE">Unsuitable</option>
            </select>
          </div>
        </div>
      </section>

      {feedback && <div className="status-banner status-banner--success">{feedback}</div>}
      {error && <div className="status-banner status-banner--error">{error}</div>}

      {/* 1. Connection Introductions Queue */}
      {activeQueue !== 'matches' && (
        <section className="nv-surface">
          <div className="nv-surface-head">
            <div>
              <h3 className="nv-section-title" style={{ margin: 0 }}>
                1. Investor–Founder Connection Requests ({orderedConnections.length})
              </h3>
              <span className="nv-muted">
                Requires Investor Consent + Founder Consent + Reviewer Approval before messaging unlocks.
              </span>
            </div>
          </div>

          {orderedConnections.length === 0 ? (
            <EmptyPanel
              title={activeQueue === 'pending' ? 'No pending connection approvals' : 'No connection requests'}
              message="Mutual-consent requests awaiting Reviewer decision will appear here."
            />
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="nv-table">
                <thead>
                  <tr>
                    <th>Investor &amp; Firm</th>
                    <th>Venture</th>
                    <th>Consent Checklist</th>
                    <th>Status</th>
                    <th>Reviewer Action</th>
                  </tr>
                </thead>
                <tbody>
                  {orderedConnections.map((c) => {
                    const needsDecision = c.status !== 'DECLINED' && !c.reviewer_approved;
                    return (
                      <tr key={c.id}>
                        <td>
                          <strong>{c.investor_name}</strong>
                          <div className="nv-muted" style={{ fontSize: 12 }}>
                            {c.investor_firm || 'Registered Investor'}
                          </div>
                        </td>
                        <td><strong>{c.company_name}</strong></td>
                        <td>
                          <div className="nv-inline-actions" style={{ flexWrap: 'wrap', gap: 4 }}>
                            <BadgePill label={c.investor_consent ? 'Investor ✓' : 'Investor Pending'} tone={c.investor_consent ? 'verified' : 'partial'} />
                            <BadgePill label={c.founder_consent ? 'Founder ✓' : 'Founder Pending'} tone={c.founder_consent ? 'verified' : 'partial'} />
                            <BadgePill label={c.reviewer_approved ? 'Reviewer ✓' : 'Reviewer Pending'} tone={c.reviewer_approved ? 'verified' : 'partial'} />
                          </div>
                        </td>
                        <td>
                          <BadgePill
                            label={c.status === 'CONNECTED' ? 'Connected' : c.status === 'DECLINED' ? 'Declined' : 'Requested'}
                            tone={c.status === 'CONNECTED' ? 'verified' : c.status === 'DECLINED' ? 'risk' : 'partial'}
                          />
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {needsDecision ? (
                            <div className="nv-inline-actions">
                              <button
                                type="button"
                                className="nv-btn-primary"
                                disabled={busyId === c.id}
                                onClick={() => void handleConnectionReview(c.id, true)}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="nv-btn-secondary"
                                disabled={busyId === c.id}
                                onClick={() => void handleConnectionReview(c.id, false)}
                              >
                                Decline
                              </button>
                            </div>
                          ) : (
                            <span className="nv-muted" style={{ fontSize: 12 }}>
                              {c.reviewer_approved ? 'Approved' : 'Closed'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* 2. MatchCase Evaluation & Facilitation Queue */}
      {activeQueue !== 'connections' && (
        <section className="nv-surface">
          <div className="nv-surface-head">
            <div>
              <h3 className="nv-section-title" style={{ margin: 0 }}>
                2. Match Evaluation &amp; Facilitation Queue ({orderedMatches.length})
              </h3>
              <span className="nv-muted">
                Workflow order: Draft &rarr; Awaiting Review &rarr; Approved for Facilitation (Suitable &amp; non-stale matches only).
              </span>
            </div>
          </div>

          {/* Clean Horizontal Evaluate New Match Bar */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(200px, 1fr) minmax(220px, 1fr) auto',
              gap: 10,
              alignItems: 'end',
              background: '#faf8f5',
              padding: 12,
              borderRadius: 8,
              border: '1px solid var(--border-stone)',
              marginBottom: 14,
            }}
          >
            <label className="nv-field">
              <span>Venture</span>
              <select
                className="field-input"
                value={runVentureId}
                onChange={(e) => setRunVentureId(e.target.value)}
                aria-label="Select venture to run match"
              >
                {ventures.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.company_name} (v{v.version})
                  </option>
                ))}
              </select>
            </label>
            <label className="nv-field">
              <span>Investor Mandate / Firm</span>
              <select
                className="field-input"
                value={runMandateId}
                onChange={(e) => setRunMandateId(e.target.value)}
                aria-label="Select investor mandate to run match"
              >
                {mandates.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.firm_name} · {m.target_sectors.slice(0, 2).join(', ') || 'All Sectors'} (v{m.version})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="nv-btn-primary"
              disabled={busyId === 'run-match' || !runVentureId || !runMandateId}
              onClick={() => void handleRunMatch()}
            >
              {busyId === 'run-match' ? 'Evaluating...' : 'Evaluate Match'}
            </button>
          </div>

          {orderedMatches.length === 0 ? (
            <EmptyPanel
              title="No match cases in this view"
              message="Switch to All Matches or run a new match assessment above."
            />
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="nv-table">
                <thead>
                  <tr>
                    <th>Venture</th>
                    <th>Investor &amp; Firm</th>
                    <th>Match Outcome</th>
                    <th>Stage</th>
                    <th>Workflow Action</th>
                  </tr>
                </thead>
                <tbody>
                  {orderedMatches.map((m) => {
                    const mandate = mandateById.get(m.mandate_id);
                    const venture = ventureById.get(m.venture_id);
                    const isStale =
                      (venture != null && venture.version > m.venture_version) ||
                      (mandate != null && mandate.version > m.mandate_version);
                    const outcomeMeta = formatOutcomeMeta(m.outcome);
                    const stageMeta = formatStageMeta(m.review_stage);
                    const noteLine =
                      (m.mandatory_mismatches && m.mandatory_mismatches[0]) ||
                      (m.trade_offs && m.trade_offs[0]) ||
                      (m.compatibility_reasons && m.compatibility_reasons[0]) ||
                      null;

                    return (
                      <tr key={m.id}>
                        <td>
                          <strong>{m.venture_name || venture?.company_name || m.venture_id}</strong>
                          <div className="nv-muted" style={{ fontSize: 11.5 }}>
                            Match v{m.venture_version}
                            {isStale ? ' · Stale (venture/mandate updated)' : ''}
                          </div>
                        </td>
                        <td>
                          <strong>{mandate?.firm_name || m.investor_name || 'Registered Mandate'}</strong>
                          {m.investor_name && mandate?.firm_name && (
                            <div className="nv-muted" style={{ fontSize: 11.5 }}>
                              {m.investor_name}
                            </div>
                          )}
                        </td>
                        <td>
                          <BadgePill label={outcomeMeta.label} tone={outcomeMeta.tone} />
                          {noteLine && (
                            <div className="nv-muted" style={{ fontSize: 11.5, marginTop: 3, maxWidth: 260 }}>
                              {noteLine}
                            </div>
                          )}
                        </td>
                        <td>
                          <BadgePill label={stageMeta.label} tone={stageMeta.tone} />
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div className="nv-inline-actions" style={{ flexWrap: 'wrap' }}>
                            {m.review_stage === 'DRAFT' && (
                              <button
                                type="button"
                                className="nv-btn-primary"
                                disabled={busyId === m.id}
                                onClick={() => void handleMatchStage(m.id, 'AWAITING_REVIEW')}
                              >
                                Send to Review
                              </button>
                            )}

                            {m.review_stage === 'AWAITING_REVIEW' &&
                              m.outcome === 'POTENTIALLY_SUITABLE' &&
                              !isStale && (
                                <button
                                  type="button"
                                  className="nv-btn-primary"
                                  disabled={busyId === m.id}
                                  onClick={() => void handleMatchStage(m.id, 'APPROVED_FOR_FACILITATION')}
                                >
                                  Approve Facilitation
                                </button>
                              )}

                            {(isStale ||
                              (m.review_stage === 'AWAITING_REVIEW' &&
                                m.outcome !== 'POTENTIALLY_SUITABLE')) && (
                              <button
                                type="button"
                                className="nv-btn-secondary"
                                disabled={busyId === m.id}
                                onClick={() => void handleReRunSingleMatch(m.venture_id, m.mandate_id, m.id)}
                              >
                                Re-run Match
                              </button>
                            )}

                            {(m.review_stage === 'APPROVED_FOR_FACILITATION' ||
                              m.review_stage === 'APPOINTMENT_REQUESTED' ||
                              m.review_stage === 'APPOINTMENT_SCHEDULED') && (
                              <button
                                type="button"
                                className="nv-btn-secondary"
                                disabled={busyId === m.id}
                                onClick={() => void handleMatchStage(m.id, 'AWAITING_REVIEW')}
                              >
                                Hold for Review
                              </button>
                            )}

                            {m.review_stage !== 'CLOSED' ? (
                              <button
                                type="button"
                                className="nv-link-btn"
                                disabled={busyId === m.id}
                                onClick={() => void handleMatchStage(m.id, 'CLOSED')}
                              >
                                Close
                              </button>
                            ) : (
                              <span className="nv-muted" style={{ fontSize: 12 }}>Closed</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

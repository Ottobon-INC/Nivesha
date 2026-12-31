import { useEffect, useMemo, useState } from 'react';
import { PortalVenturePage } from '../../components/PortalVenturePage';
import {
  decideAdminCorrectionRequestApi,
  fetchAdminCorrectionRequestsApi,
  fetchAdminVentureDetail,
  fetchAdminVenturePreview,
  patchAdminVenture,
} from '../../services/adminDashboardApi';
import type {
  CorrectionRequestDecisionAction,
  CorrectionRequestRecord,
  ExtractedFieldDraft,
} from '../../types/admin';
import type { VentureDetail, VerificationStatus } from '../../types/nivesha';
import {
  formatDateTime,
  formatINR,
  getPublicationBadge,
  plainStatus,
} from '../../utils/formatters';
import { fieldLabel } from '../../utils/fieldVisibilityPolicy';
import { BadgePill, EmptyPanel } from '../dashboard/DashboardShared';

interface ReviewPublishSectionProps {
  ventures: VentureDetail[];
  initialVentureId?: string | null;
  draftsByVenture: Record<string, ExtractedFieldDraft[]>;
  token: string;
  adminName: string;
  onVentureUpdated: (updated: VentureDetail) => void;
  onRecordAudit: (ventureId: string, summary: string) => void;
  onOpenVenture: (ventureId: string) => void;
}

type PreviewMode = 'FOUNDER_FULL' | 'INVESTOR_PRE_CONSENT' | 'INVESTOR_POST_CONSENT';

export function ReviewPublishSection({
  ventures,
  initialVentureId,
  draftsByVenture,
  token,
  adminName,
  onVentureUpdated,
  onRecordAudit,
  onOpenVenture,
}: ReviewPublishSectionProps) {
  const [selectedId, setSelectedId] = useState<string>(
    initialVentureId || ventures[0]?.id || '',
  );
  const [previewMode, setPreviewMode] = useState<PreviewMode>('INVESTOR_PRE_CONSENT');
  const [previewDetail, setPreviewDetail] = useState<VentureDetail | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [showFullPdpPreview, setShowFullPdpPreview] = useState(false);

  const [correctionTagline, setCorrectionTagline] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [targetStatus, setTargetStatus] = useState<VerificationStatus>('PARTIALLY_VERIFIED');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Founder Correction Requests Management Queue
  const [crError, setCrError] = useState<string | null>(null);
  const [correctionRequests, setCorrectionRequests] = useState<CorrectionRequestRecord[]>([]);
  const [correctionsSupported, setCorrectionsSupported] = useState(true);
  const [crStatusFilter, setCrStatusFilter] = useState<string>('ALL');
  const [crVentureFilter, setCrVentureFilter] = useState<string>('ALL');
  const [selectedCrId, setSelectedCrId] = useState<string | null>(null);
  /** The changes the admin ticked as the answer to the open request. */
  const [crTicked, setCrTicked] = useState<string[]>([]);
  const [crAdminNote, setCrAdminNote] = useState('');
  const [crSubmitting, setCrSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchAdminCorrectionRequestsApi(token)
      .then((rows) => {
        if (!cancelled) {
          setCorrectionRequests(rows);
          setCorrectionsSupported(true);
          if (rows[0]) {
            setSelectedCrId(rows[0].id);
          }
        }
      })
      .catch((err) => {
        const status = (err as { status?: number })?.status;
        if (!cancelled && (status === 404 || status === 405 || status === 501)) {
          setCorrectionsSupported(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const filteredCorrectionRequests = useMemo(() => {
    return correctionRequests.filter((r) => {
      if (crStatusFilter !== 'ALL' && r.status !== crStatusFilter) return false;
      if (crVentureFilter !== 'ALL' && r.ventureId !== crVentureFilter) return false;
      return true;
    });
  }, [correctionRequests, crStatusFilter, crVentureFilter]);

  const activeCorrectionReq =
    filteredCorrectionRequests.find((r) => r.id === selectedCrId) ||
    filteredCorrectionRequests[0] ||
    null;

  const isClosed = activeCorrectionReq?.status === 'APPROVED_AND_APPLIED' || activeCorrectionReq?.status === 'REJECTED';

  const handleCorrectionDecision = async (action: CorrectionRequestDecisionAction) => {
    if (!activeCorrectionReq || crSubmitting) return;
    setCrError(null);
    if ((action === 'REJECT' || action === 'REQUEST_CLARIFICATION') && !crAdminNote.trim()) {
      setCrError(action === 'REJECT' ? 'Write the reason first. The founder will read it.' : 'Write your question first.');
      return;
    }
    const targetV = ventures.find((v) => v.id === activeCorrectionReq.ventureId);
    setCrSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const updatedReq = await decideAdminCorrectionRequestApi({
        requestId: activeCorrectionReq.id,
        action,
        correctedFields: action === 'APPROVE_AND_APPLY' ? crTicked : [],
        adminNote: crAdminNote.trim(),
        expectedVentureVersion: targetV?.version ?? activeCorrectionReq.ventureVersionAtSubmit,
        token,
      });
      setCorrectionRequests((prev) =>
        prev.map((r) => (r.id === updatedReq.id ? updatedReq : r)),
      );
      onRecordAudit(
        activeCorrectionReq.ventureId,
        `Correction request ${updatedReq.id} -> ${action}${crAdminNote.trim() ? `: ${crAdminNote.trim()}` : ''}`,
      );
      setCrAdminNote('');
      setCrTicked([]);
      if (updatedReq.status === 'APPROVED_AND_APPLIED') {
        // The server took the venture back to "being checked", so show that here too
        onVentureUpdated(await fetchAdminVentureDetail(updatedReq.ventureId, token));
      }
    } catch (err) {
      setCrError(err instanceof Error ? err.message : 'This was not saved. Please try again.');
    } finally {
      setCrSubmitting(false);
    }
  };

  useEffect(() => {
    if (initialVentureId) setSelectedId(initialVentureId);
  }, [initialVentureId]);

  const selectedVenture = ventures.find((v) => v.id === selectedId) || ventures[0] || null;
  const activeId = selectedVenture?.id || '';
  const pendingDrafts = draftsByVenture[activeId] || [];

  useEffect(() => {
    if (!selectedVenture) return;
    setCorrectionTagline(selectedVenture.tag_line || '');
    setTargetStatus(selectedVenture.verification_status);
  }, [selectedVenture?.id]);

  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    setLoadingPreview(true);
    fetchAdminVenturePreview(activeId, previewMode, token)
      .then((data) => {
        if (!cancelled) {
          setPreviewDetail(data);
          setLoadingPreview(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewDetail(null);
          setLoadingPreview(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, previewMode, token, selectedVenture?.version, selectedVenture?.verification_status]);

  const handlePublishDecision = async (nextStatus: VerificationStatus) => {
    if (!selectedVenture || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        verification_status: nextStatus,
      };
      if (correctionTagline.trim() && correctionTagline.trim() !== selectedVenture.tag_line) {
        payload.tag_line = correctionTagline.trim();
      }
      const updated = await patchAdminVenture(selectedVenture, payload, token);
      onVentureUpdated(updated);
      onRecordAudit(
        selectedVenture.id,
        `Reviewer ${adminName} updated publication status to ${nextStatus}${correctionReason ? ` (${correctionReason})` : ''}`,
      );
      setFeedback(`Updated ${updated.company_name} -> ${nextStatus} (v${updated.version}).`);
      setCorrectionReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update publication status.');
    } finally {
      setSubmitting(false);
    }
  };

  if (ventures.length === 0) {
    return (
      <section className="nv-surface">
        <EmptyPanel title="No ventures in review queue" message="Authorized ventures will appear here." />
      </section>
    );
  }

  return (
    <div className="nv-stack">
      <section className="nv-surface">
        <div className="nv-surface-head">
          <div>
            <h2 className="nv-section-title" style={{ margin: 0 }}>Review &amp; Publication Queue</h2>
            <span className="nv-muted">
              Check the venture, note why you changed something, and see how each person will see it.
            </span>
          </div>
          <select
            className="field-input"
            style={{ maxWidth: 320 }}
            value={activeId}
            onChange={(e) => setSelectedId(e.target.value)}
            aria-label="Select venture to review and publish"
          >
            {ventures.map((v) => (
              <option key={v.id} value={v.id}>
                {v.company_name} ({getPublicationBadge(v.verification_status).label})
              </option>
            ))}
          </select>
        </div>

        <table className="nv-table">
          <thead>
            <tr>
              <th>Venture</th>
              <th>Capital Req.</th>
              <th>Staged Drafts</th>
              <th>Missing Info</th>
              <th>Status</th>
              <th>Select</th>
            </tr>
          </thead>
          <tbody>
            {ventures.map((v) => {
              const badge = getPublicationBadge(v.verification_status);
              const draftCount = (draftsByVenture[v.id] || []).length;
              return (
                <tr key={v.id}>
                  <td><strong>{v.company_name}</strong></td>
                  <td>{formatINR(v.capital_target)}</td>
                  <td>{draftCount}</td>
                  <td>{(v.missing_information || []).length}</td>
                  <td><BadgePill label={badge.label} tone={badge.tone} /></td>
                  <td>
                    <button
                      type="button"
                      className="nv-link-btn"
                      onClick={() => setSelectedId(v.id)}
                    >
                      {v.id === activeId ? 'Selected' : 'Review'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {selectedVenture && (
        <section className="nv-surface">
          <h3 className="nv-section-title">
            Decision &amp; Corrections · {selectedVenture.company_name}
          </h3>
          {feedback && <div className="status-banner status-banner--success" style={{ marginBottom: 10 }}>{feedback}</div>}
          {error && <div className="status-banner status-banner--error" style={{ marginBottom: 10 }}>{error}</div>}

          {pendingDrafts.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <strong style={{ fontSize: 13 }}>Proposed Draft vs. Published Comparison ({pendingDrafts.length})</strong>
              <table className="nv-table" style={{ marginTop: 6 }}>
                <thead>
                  <tr>
                    <th>Field</th>
                    <th>Currently Published</th>
                    <th>Proposed Copilot Draft</th>
                    <th>Source &amp; Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingDrafts.map((d) => (
                    <tr key={d.id}>
                      <td><strong>{d.fieldLabel}</strong></td>
                      <td>{d.publishedValue}</td>
                      <td>{d.extractedValue}</td>
                      <td>{d.sourceReference} · {d.reviewStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="nv-form-grid">
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>Published Summary / Tag Line (Editable Correction)</span>
                <input
                  className="field-input"
                  value={correctionTagline}
                  onChange={(e) => setCorrectionTagline(e.target.value)}
                />
              </label>
              <label className="nv-field">
                <span>Target Publication Status</span>
                <select
                  className="field-input"
                  value={targetStatus}
                  onChange={(e) => setTargetStatus(e.target.value as VerificationStatus)}
                >
                  <option value="DRAFT">Draft (private)</option>
                  <option value="UNDER_REVIEW">Under review (hidden from investors)</option>
                  <option value="PARTIALLY_VERIFIED">Published · partly checked</option>
                  <option value="VERIFIED">Published · fully checked</option>
                </select>
              </label>
            </div>
            <label className="nv-field">
              <span>Reviewer Decision / Correction Reason (Logged to Audit History)</span>
              <input
                className="field-input"
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="e.g. Verified GST filings and updated summary phrasing"
              />
            </label>
            <div className="nv-inline-actions" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="nv-btn-primary"
                disabled={submitting}
                onClick={() => void handlePublishDecision(targetStatus)}
              >
                {submitting ? 'Publishing...' : 'Apply Decision & Publish'}
              </button>
              <button
                type="button"
                className="nv-btn-secondary"
                disabled={submitting}
                onClick={() => void handlePublishDecision('UNDER_REVIEW')}
              >
                Request Clarification (Hold at Under Review)
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Founder Data Correction Requests Queue */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <div>
            <h3 className="nv-section-title" style={{ margin: 0 }}>
              Founder Correction Requests ({filteredCorrectionRequests.length})
            </h3>
            <span className="nv-muted">
              Compare what is approved now with what the founder asks to change.
            </span>
          </div>
          {!correctionsSupported && (
            <BadgePill label="Not available yet" tone="neutral" />
          )}
        </div>

        <div className="nv-compact-filter-row" style={{ marginTop: 10, marginBottom: 12 }}>
          <select
            className="field-input"
            value={crStatusFilter}
            onChange={(e) => setCrStatusFilter(e.target.value)}
            aria-label="Filter correction requests by status"
          >
            <option value="ALL">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="UNDER_REVIEW">Under Review</option>
            <option value="CLARIFICATION_REQUIRED">Clarification Required</option>
            <option value="APPROVED_AND_APPLIED">Approved &amp; Applied</option>
            <option value="REJECTED">Rejected</option>
          </select>
          <select
            className="field-input"
            value={crVentureFilter}
            onChange={(e) => setCrVentureFilter(e.target.value)}
            aria-label="Filter correction requests by venture"
          >
            <option value="ALL">All Ventures</option>
            {ventures.map((v) => (
              <option key={v.id} value={v.id}>{v.company_name}</option>
            ))}
          </select>
        </div>

        {filteredCorrectionRequests.length === 0 ? (
          <EmptyPanel
            title={
              correctionsSupported
                ? 'No change requests'
                : 'Founders cannot send change requests yet'
            }
            message={
              correctionsSupported
                ? 'Requests from founders will appear here for you to decide.'
                : 'Requests will appear here once this is switched on. Until then, change the details in the venture itself.'
            }
          />
        ) : (
          <div className="nv-stack" style={{ gap: 12 }}>
            <table className="nv-table">
              <thead>
                <tr>
                  <th>Venture</th>
                  <th>Question</th>
                  <th>Founder</th>
                  <th>Submitted</th>
                  <th>Status</th>
                  <th>Select</th>
                </tr>
              </thead>
              <tbody>
                {filteredCorrectionRequests.map((req) => (
                  <tr key={req.id}>
                    <td>
                      <strong>{req.ventureName}</strong>
                      <div className="nv-muted" style={{ fontSize: 11 }}>{req.industry}</div>
                    </td>
                    <td>{req.questionTitle}</td>
                    <td>{req.founderName}</td>
                    <td>{formatDateTime(req.createdAt)}</td>
                    <td>
                      <BadgePill
                        label={plainStatus(req.status)}
                        tone={
                          req.status === 'APPROVED_AND_APPLIED'
                            ? 'verified'
                            : req.status === 'REJECTED' || req.status === 'CLARIFICATION_REQUIRED'
                            ? 'risk'
                            : 'partial'
                        }
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="nv-link-btn"
                        onClick={() => {
                          setSelectedCrId(req.id);
                          setCrTicked([]);
                          setCrAdminNote('');
                          setCrError(null);
                        }}
                      >
                        {req.id === activeCorrectionReq?.id ? 'Selected' : 'Open'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {activeCorrectionReq && (
              <div style={{ border: '1px solid var(--border-stone)', borderRadius: 8, padding: 14, background: '#faf8f5' }}>
                <div className="nv-surface-head">
                  <strong>
                    {activeCorrectionReq.ventureName}: {activeCorrectionReq.questionTitle}
                  </strong>
                </div>
                <div className="nv-field-row-2" style={{ marginTop: 10 }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>When the founder asked, it said</strong>
                    <p style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{activeCorrectionReq.currentApprovedValue || 'Nothing was filled in.'}</p>
                  </div>
                  <div>
                    <strong style={{ fontSize: 13 }}>The founder wants</strong>
                    <p style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{activeCorrectionReq.proposedValue}</p>
                    <span className="nv-muted">
                      Reason: {activeCorrectionReq.reason}
                      {activeCorrectionReq.supportingReference ? ` Proof: ${activeCorrectionReq.supportingReference}` : ''}
                      {activeCorrectionReq.founderReply ? ` Reply: ${activeCorrectionReq.founderReply}` : ''}
                    </span>
                  </div>
                </div>

                {isClosed ? (
                  <p className="nv-muted" style={{ marginTop: 12 }}>
                    {plainStatus(activeCorrectionReq.status)}.
                    {activeCorrectionReq.adminNote ? ` Note: ${activeCorrectionReq.adminNote}` : ''}
                  </p>
                ) : (
                  <>
                    <p style={{ margin: '14px 0 0', fontSize: 14 }}>
                      <strong>To accept:</strong> first open the venture and make the change yourself. Then come back,
                      tick the change and close this request. From your first change, no investor can see the venture until you check it and publish it again.
                      Investors who are already connected stay connected.
                    </p>
                    {activeCorrectionReq.changedFields.length > 0 && (
                      <fieldset className="nv-changed-fields">
                        <legend>Tick the change that answers this request</legend>
                        {activeCorrectionReq.changedFields.map((change) => (
                          <label key={change.field}>
                            <input
                              type="checkbox"
                              checked={crTicked.includes(change.field)}
                              onChange={(e) =>
                                setCrTicked((prev) =>
                                  e.target.checked ? [...prev, change.field] : prev.filter((f) => f !== change.field),
                                )
                              }
                            />
                            <span>
                              <strong>{fieldLabel(change.field)}</strong>
                              {!change.asked && <em> The founder asked about a different field. Explain it in the note.</em>}
                              <span className="nv-changed-before">Before: {change.before || 'Nothing was filled in.'}</span>
                              <span>Now: {change.now || 'Empty'}</span>
                            </span>
                          </label>
                        ))}
                      </fieldset>
                    )}
                    <label className="nv-field" style={{ marginTop: 10 }}>
                      <span>Your note or question for the founder</span>
                      <input className="field-input" value={crAdminNote} onChange={(e) => setCrAdminNote(e.target.value)} />
                    </label>
                    {crError && (
                      <div className="status-banner status-banner--error" role="alert" style={{ marginTop: 10 }}>
                        {crError}
                      </div>
                    )}
                    <div className="nv-inline-actions" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                      <button type="button" className="nv-btn-secondary" onClick={() => onOpenVenture(activeCorrectionReq.ventureId)}>
                        1. Open the venture
                      </button>
                      <button
                        type="button"
                        className="nv-btn-primary"
                        disabled={crSubmitting}
                        onClick={() => void handleCorrectionDecision('APPROVE_AND_APPLY')}
                      >
                        2. I changed it, close the request
                      </button>
                      <button
                        type="button"
                        className="nv-btn-secondary"
                        disabled={crSubmitting}
                        onClick={() => void handleCorrectionDecision('REQUEST_CLARIFICATION')}
                      >
                        Ask the founder
                      </button>
                      <button
                        type="button"
                        className="nv-btn-secondary"
                        disabled={crSubmitting}
                        onClick={() => void handleCorrectionDecision('REJECT')}
                      >
                        Say no
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* What each person sees */}
      {selectedVenture && (
        <section className="nv-surface">
          <div className="nv-surface-head">
            <div>
              <h3 className="nv-section-title" style={{ margin: 0 }}>
                Venture Page Preview
              </h3>
              <span className="nv-muted">
                What each person sees on the venture page
              </span>
            </div>
            <div className="nv-mode-switch" role="group" aria-label="Publication preview mode">
              <button
                type="button"
                className={`nv-mode-btn ${previewMode === 'FOUNDER_FULL' ? 'is-active' : ''}`}
                onClick={() => setPreviewMode('FOUNDER_FULL')}
              >
                Founder View
              </button>
              <button
                type="button"
                className={`nv-mode-btn ${previewMode === 'INVESTOR_PRE_CONSENT' ? 'is-active' : ''}`}
                onClick={() => setPreviewMode('INVESTOR_PRE_CONSENT')}
              >
                Investor, before approval
              </button>
              <button
                type="button"
                className={`nv-mode-btn ${previewMode === 'INVESTOR_POST_CONSENT' ? 'is-active' : ''}`}
                onClick={() => setPreviewMode('INVESTOR_POST_CONSENT')}
              >
                Investor, after approval
              </button>
              <button
                type="button"
                className="nv-btn-primary"
                style={{ marginLeft: 8 }}
                onClick={() => setShowFullPdpPreview((v) => !v)}
              >
                {showFullPdpPreview ? 'Close Preview' : 'Open Preview'}
              </button>
            </div>
          </div>

          {loadingPreview || !previewDetail ? (
            <p className="nv-muted">Loading the preview...</p>
          ) : showFullPdpPreview ? (
            <PortalVenturePage
              venture={previewDetail}
              viewer={null}
              previewAudience={previewMode}
              backLabel="Close Preview"
              onBack={() => setShowFullPdpPreview(false)}
            />
          ) : (
            <p className="nv-muted">
              Choose a view above, then open the preview to see the venture page exactly as that person sees it.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

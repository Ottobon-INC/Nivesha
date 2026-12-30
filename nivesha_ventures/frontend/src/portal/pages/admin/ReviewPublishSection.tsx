import { useEffect, useMemo, useState } from 'react';
import { SharedApprovedVentureView } from '../../components/SharedApprovedVentureView';
import { MainVenturePdpWrapper } from '../../main_pdp/MainVenturePdpWrapper';
import {
  decideAdminCorrectionRequestApi,
  fetchAdminCorrectionRequestsApi,
  fetchAdminVenturePreview,
  patchAdminVenture,
} from '../../services/adminDashboardApi';
import type {
  CorrectionRequestDecisionAction,
  CorrectionRequestRecord,
  ExtractedFieldDraft,
} from '../../types/admin';
import type { VentureDetail, VerificationStatus } from '../../types/nivesha';
import { formatDateTime, formatINR, getPublicationBadge } from '../../utils/formatters';
import { BadgePill, EmptyPanel } from '../dashboard/DashboardShared';

interface ReviewPublishSectionProps {
  ventures: VentureDetail[];
  initialVentureId?: string | null;
  draftsByVenture: Record<string, ExtractedFieldDraft[]>;
  token: string;
  adminName: string;
  onVentureUpdated: (updated: VentureDetail) => void;
  onRecordAudit: (ventureId: string, summary: string) => void;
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
}: ReviewPublishSectionProps) {
  const [selectedId, setSelectedId] = useState<string>(
    initialVentureId || ventures[0]?.id || '',
  );
  const [previewMode, setPreviewMode] = useState<PreviewMode>('INVESTOR_PRE_CONSENT');
  const [previewDetail, setPreviewDetail] = useState<VentureDetail | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [showFullPdpPreview, setShowFullPdpPreview] = useState(false);

  const [correctionTagline, setCorrectionTagline] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [targetStatus, setTargetStatus] = useState<VerificationStatus>('PARTIALLY_VERIFIED');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Founder Correction Requests Management Queue
  const [correctionRequests, setCorrectionRequests] = useState<CorrectionRequestRecord[]>([]);
  const [correctionsSupported, setCorrectionsSupported] = useState(true);
  const [correctionsFailed, setCorrectionsFailed] = useState(false);
  const [crStatusFilter, setCrStatusFilter] = useState<string>('ALL');
  const [crVentureFilter, setCrVentureFilter] = useState<string>('ALL');
  const [crIndustryFilter, setCrIndustryFilter] = useState<string>('ALL');
  const [selectedCrId, setSelectedCrId] = useState<string | null>(null);
  const [crEditedValue, setCrEditedValue] = useState('');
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
            setCrEditedValue(rows[0].proposedValue);
          }
        }
      })
      .catch((err) => {
        const status = (err as { status?: number })?.status;
        if (!cancelled && (status === 404 || status === 405 || status === 501)) {
          setCorrectionsSupported(false);
        } else if (!cancelled) {
          setCorrectionsFailed(true);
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
      if (crIndustryFilter !== 'ALL' && r.industry !== crIndustryFilter) return false;
      return true;
    });
  }, [correctionRequests, crStatusFilter, crVentureFilter, crIndustryFilter]);

  const activeCorrectionReq =
    filteredCorrectionRequests.find((r) => r.id === selectedCrId) ||
    filteredCorrectionRequests[0] ||
    null;

  const handleCorrectionDecision = async (action: CorrectionRequestDecisionAction) => {
    if (!activeCorrectionReq || crSubmitting) return;
    if (action === 'REJECT' && !crAdminNote.trim()) {
      setError('A rejection reason / Admin note is required when rejecting a correction request.');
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
        finalValue:
          action === 'EDIT_AND_APPLY' ? crEditedValue.trim() : activeCorrectionReq.proposedValue,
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
      setFeedback(`Updated correction request ${updatedReq.id} (${updatedReq.status}).`);
      setCrAdminNote('');
    } catch (err) {
      setError(
        err instanceof Error
          ? `Correction decision failed: ${err.message}`
          : 'Correction decision failed.',
      );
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
    setPreviewFailed(false);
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
          setPreviewFailed(true);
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
      const updated = await patchAdminVenture(selectedVenture.id, payload, token);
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
              Compare proposed drafts against canonical records, record corrections with reasons, and preview all 3 visibility modes.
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
                {v.company_name} ({v.verification_status})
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
                  <option value="DRAFT">DRAFT (Private)</option>
                  <option value="UNDER_REVIEW">UNDER_REVIEW</option>
                  <option value="PARTIALLY_VERIFIED">PARTIALLY_VERIFIED (Published · Partly Checked)</option>
                  <option value="VERIFIED">VERIFIED (Published · Diligence Verified)</option>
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
              Side-by-side comparison of Current Approved Information vs Founder Requested Updates. Approvals bump venture version atomically.
            </span>
          </div>
          {!correctionsSupported && (
            <BadgePill label="Backend Endpoint Required" tone="risk" />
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
          <select
            className="field-input"
            value={crIndustryFilter}
            onChange={(e) => setCrIndustryFilter(e.target.value)}
            aria-label="Filter correction requests by industry"
          >
            <option value="ALL">All Industries</option>
            <option value="Film Production">Film Production</option>
            <option value="Manufacturing">Manufacturing</option>
            <option value="Real Estate">Real Estate</option>
            <option value="Technology Startups">Technology Startups</option>
            <option value="General Enterprise">General Enterprise</option>
          </select>
        </div>

        {correctionsFailed ? (
          <p className="nv-muted" role="alert">These requests could not be loaded. Please refresh the page.</p>
        ) : filteredCorrectionRequests.length === 0 ? (
          <EmptyPanel
            title={
              correctionsSupported
                ? 'No matching founder correction requests'
                : 'Backend /api/admin/correction-requests Endpoint Pending'
            }
            message={
              correctionsSupported
                ? 'Founder requests submitted from Read-Only My Venture pages will appear here for Admin decision.'
                : 'GET /api/admin/correction-requests returned 404. See the proposed backend integration patch to enable server persistence & notification alerts.'
            }
          />
        ) : (
          <div className="nv-stack" style={{ gap: 12 }}>
            <table className="nv-table">
              <thead>
                <tr>
                  <th>ID &amp; Venture</th>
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
                      <div className="nv-muted" style={{ fontSize: 11 }}>{req.id} · {req.industry}</div>
                    </td>
                    <td>{req.questionTitle} ({req.questionId})</td>
                    <td>{req.founderName}</td>
                    <td>{formatDateTime(req.createdAt)}</td>
                    <td>
                      <BadgePill
                        label={req.status}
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
                          setCrEditedValue(req.proposedValue);
                          setCrAdminNote('');
                        }}
                      >
                        {req.id === activeCorrectionReq?.id ? 'Selected' : 'Inspect'}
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
                    Inspecting {activeCorrectionReq.id} &middot; {activeCorrectionReq.questionTitle}
                  </strong>
                  <span className="nv-muted" style={{ fontSize: 12 }}>
                    Submitted at venture v{activeCorrectionReq.ventureVersionAtSubmit} · Reason: {activeCorrectionReq.reason}
                  </span>
                </div>
                <div className="nv-field-row-2" style={{ marginTop: 10 }}>
                  <div>
                    <strong style={{ fontSize: 12 }}>Current Approved Information</strong>
                    <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, background: '#fff', padding: 10, borderRadius: 6, marginTop: 4 }}>
                      {activeCorrectionReq.currentApprovedValue}
                    </pre>
                  </div>
                  <div>
                    <strong style={{ fontSize: 12 }}>Founder Requested Information (Editable Final Value)</strong>
                    <textarea
                      rows={4}
                      className="field-input"
                      style={{ marginTop: 4 }}
                      value={crEditedValue}
                      onChange={(e) => setCrEditedValue(e.target.value)}
                    />
                  </div>
                </div>
                <label className="nv-field" style={{ marginTop: 10 }}>
                  <span>Admin Reviewer Note / Rejection Reason</span>
                  <input
                    className="field-input"
                    value={crAdminNote}
                    onChange={(e) => setCrAdminNote(e.target.value)}
                    placeholder="Record approval verification note, clarification question, or rejection reason..."
                  />
                </label>
                <div className="nv-inline-actions" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="nv-btn-primary"
                    disabled={crSubmitting}
                    onClick={() => void handleCorrectionDecision('APPROVE_AND_APPLY')}
                  >
                    Approve &amp; Apply
                  </button>
                  <button
                    type="button"
                    className="nv-btn-secondary"
                    disabled={crSubmitting}
                    onClick={() => void handleCorrectionDecision('EDIT_AND_APPLY')}
                  >
                    Edit Proposed Value &amp; Apply
                  </button>
                  <button
                    type="button"
                    className="nv-btn-secondary"
                    disabled={crSubmitting}
                    onClick={() => void handleCorrectionDecision('REQUEST_CLARIFICATION')}
                  >
                    Request Clarification
                  </button>
                  <button
                    type="button"
                    className="nv-btn-secondary"
                    disabled={crSubmitting}
                    onClick={() => void handleCorrectionDecision('REJECT')}
                  >
                    Reject with Reason
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Three Canonical Backend Publication Previews */}
      {selectedVenture && (
        <section className="nv-surface">
          <div className="nv-surface-head">
            <div>
              <h3 className="nv-section-title" style={{ margin: 0 }}>
                Canonical Publication Previews
              </h3>
              <span className="nv-muted">
                Rendered directly from backend <code>/api/ventures/{selectedVenture.id}/preview</code>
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
                Investor Pre-Consent
              </button>
              <button
                type="button"
                className={`nv-mode-btn ${previewMode === 'INVESTOR_POST_CONSENT' ? 'is-active' : ''}`}
                onClick={() => setPreviewMode('INVESTOR_POST_CONSENT')}
              >
                Investor Post-Consent
              </button>
              <button
                type="button"
                className="nv-btn-primary"
                style={{ marginLeft: 8 }}
                onClick={() => setShowFullPdpPreview((v) => !v)}
              >
                {showFullPdpPreview ? 'Show Commercial Tabs' : 'Preview Venture PDP'}
              </button>
            </div>
          </div>

          {previewFailed ? (
            <p className="nv-muted" role="alert">The preview could not be loaded. Please try again.</p>
          ) : loadingPreview || !previewDetail ? (
            <p className="nv-muted">Loading canonical preview...</p>
          ) : showFullPdpPreview ? (
            <MainVenturePdpWrapper
              venture={previewDetail}
              currentUser={null}
              isIdentityAuthorized={previewMode !== 'INVESTOR_PRE_CONSENT'}
              onBack={() => setShowFullPdpPreview(false)}
            />
          ) : (
            <SharedApprovedVentureView
              venture={previewDetail}
              isAuthorized={previewMode !== 'INVESTOR_PRE_CONSENT'}
              isPreviewMode={true}
            />
          )}
        </section>
      )}
    </div>
  );
}

import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  fetchVentureCorrectionRequestsApi,
  resubmitFounderCorrectionRequestApi,
  submitFounderCorrectionRequestApi,
} from '../../services/founderDashboardApi';
import type { CorrectionRequestRecord } from '../../types/admin';
import type { FounderProfile, User, VentureDetail } from '../../types/nivesha';
import {
  formatDateTime,
  formatINR,
  formatMoneyField,
  getPublicationBadge,
  humanizeArrangement,
} from '../../utils/formatters';
import { buildCanonicalV2QuestionAnswers } from '../../utils/v2TemplateQa';
import {
  detectVentureCategory,
  extractArrangementTermsRows,
  extractCapitalAlreadyInvested,
  extractFounderExpertise,
  extractGrowthProjectionRows,
  extractHistoricalPerformanceRows,
  extractIndustrySpecificRows,
  extractSupportingDocuments,
  extractTargetCustomers,
  formatFounderExperience,
  resolveStoryText,
} from '../../utils/ventureMapping';
import { BadgePill, EmptyPanel, KeyValueRows } from './DashboardShared';

interface MyVentureSectionProps {
  venture: VentureDetail;
  founderProfile: FounderProfile | null;
  currentUser: User | null;
  token: string;
  initialCorrectionContext?: string | null;
}

export function MyVentureSection({
  venture,
  founderProfile,
  currentUser,
  token,
  initialCorrectionContext,
}: MyVentureSectionProps) {
  const v2QaRecords = useMemo(
    () => buildCanonicalV2QuestionAnswers(venture, founderProfile, currentUser),
    [venture, founderProfile, currentUser],
  );

  const [correctionOpen, setCorrectionOpen] = useState(Boolean(initialCorrectionContext));
  const [selectedQuestionId, setSelectedQuestionId] = useState<string>(
    v2QaRecords[4]?.questionId || 'Q5-COMMON',
  );
  const [proposedValue, setProposedValue] = useState(
    initialCorrectionContext ? `Update regarding "${initialCorrectionContext}": ` : '',
  );
  const [reasonForChange, setReasonForChange] = useState('');
  const [supportingReference, setSupportingReference] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [correctionMessage, setCorrectionMessage] = useState<string | null>(null);
  const [correctionError, setCorrectionError] = useState<string | null>(null);

  const [correctionRequests, setCorrectionRequests] = useState<CorrectionRequestRecord[]>([]);
  const [backendSupportsCorrections, setBackendSupportsCorrections] = useState<boolean>(true);
  const [resubmittingId, setResubmittingId] = useState<string | null>(null);
  const [clarificationReply, setClarificationReply] = useState('');
  const [clarificationProposed, setClarificationProposed] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchVentureCorrectionRequestsApi(venture.id, token)
      .then((res) => {
        if (!cancelled) {
          setCorrectionRequests(res.items);
          setBackendSupportsCorrections(res.endpointSupported);
        }
      })
      .catch(() => {
        if (!cancelled) setBackendSupportsCorrections(false);
      });
    return () => {
      cancelled = true;
    };
  }, [venture.id, token]);

  useEffect(() => {
    if (initialCorrectionContext) {
      setCorrectionOpen(true);
      setSelectedQuestionId(v2QaRecords[4]?.questionId || 'Q5-COMMON');
      setProposedValue(`Regarding "${initialCorrectionContext}": `);
      setCorrectionMessage(null);
      setCorrectionError(null);
    }
  }, [initialCorrectionContext, v2QaRecords]);

  const activeQuestionForRequest =
    v2QaRecords.find((q) => q.questionId === selectedQuestionId) || v2QaRecords[0];

  const openRequestModalForQuestion = (questionId: string) => {
    setSelectedQuestionId(questionId);
    setCorrectionOpen(true);
    setProposedValue('');
    setReasonForChange('');
    setSupportingReference('');
    setCorrectionMessage(null);
    setCorrectionError(null);
  };

  const handleCorrectionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!proposedValue.trim() || !reasonForChange.trim() || !activeQuestionForRequest || submittingRequest) {
      return;
    }
    setSubmittingRequest(true);
    setCorrectionMessage(null);
    setCorrectionError(null);

    try {
      const created = await submitFounderCorrectionRequestApi({
        ventureId: venture.id,
        questionId: activeQuestionForRequest.questionId,
        questionTitle: activeQuestionForRequest.questionTitle,
        fieldPath: activeQuestionForRequest.canonicalFieldPaths[0] || 'venture_story',
        currentApprovedValue: activeQuestionForRequest.approvedAnswer,
        proposedValue: proposedValue.trim(),
        reason: reasonForChange.trim(),
        supportingReference: supportingReference.trim() || undefined,
        expectedVentureVersion: venture.version,
        token,
      });
      setCorrectionRequests((prev) => [created, ...prev]);
      setCorrectionMessage(
        `Correction request ${created.id} submitted for Admin review. Approved venture data remains unchanged until Admin approves & applies.`,
      );
      setProposedValue('');
      setReasonForChange('');
      setSupportingReference('');
      setCorrectionOpen(false);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 404 || status === 405 || status === 501) {
        setBackendSupportsCorrections(false);
        setCorrectionError(
          `Backend endpoint unavailable (${status}): POST /api/ventures/${venture.id}/correction-requests is required in nivesha_ventures/backend before server persistence can succeed. Approved venture data remains unchanged and your draft inputs are retained above.`,
        );
      } else {
        setCorrectionError(
          err instanceof Error
            ? `Failed to submit correction request: ${err.message}`
            : 'Failed to submit correction request.',
        );
      }
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleResubmitClarification = async (req: CorrectionRequestRecord) => {
    if (!clarificationReply.trim()) return;
    setCorrectionError(null);
    try {
      const updated = await resubmitFounderCorrectionRequestApi({
        requestId: req.id,
        proposedValue: clarificationProposed.trim() || req.proposedValue,
        reason: req.reason,
        founderReply: clarificationReply.trim(),
        token,
      });
      setCorrectionRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setResubmittingId(null);
      setClarificationReply('');
      setClarificationProposed('');
      setCorrectionMessage(`Resubmitted clarification for request ${updated.id}.`);
    } catch (err) {
      setCorrectionError(
        err instanceof Error ? err.message : 'Unable to resubmit clarification.',
      );
    }
  };

  const category = detectVentureCategory(venture);
  const pubBadge = getPublicationBadge(venture.verification_status);
  const expertise = extractFounderExpertise(founderProfile, currentUser);
  const industryRows = extractIndustrySpecificRows(venture);
  const documents = extractSupportingDocuments(venture);

  const governance = venture.continuity_plan?.founder_governance || {};
  const teamMembers = Array.isArray(governance.management_team?.members)
    ? governance.management_team.members
    : [];
  const ops = venture.operating_track_record || {};
  const annualFinancials = Array.isArray(ops.annual_financials) ? ops.annual_financials : [];
  const historicalFinancials = annualFinancials.filter(
    (p: { period_type?: string }) => p.period_type !== 'PROJECTION',
  );
  const projectedFinancials = annualFinancials.filter(
    (p: { period_type?: string }) => p.period_type === 'PROJECTION',
  );
  const arr = venture.arrangement_details || {};
  const allocations = Array.isArray(arr.capital_and_valuation?.capital_allocation_items)
    ? arr.capital_and_valuation.capital_allocation_items
    : [];
  const marketModel = venture.growth_plan?.market_model || {};
  const productLines = Array.isArray(marketModel.revenue_breakdown)
    ? marketModel.revenue_breakdown
    : Array.isArray(ops.product_lines)
    ? ops.product_lines
    : [];
  const advantages: string[] = Array.isArray(marketModel.competitive_advantages)
    ? marketModel.competitive_advantages
    : [];
  const competitors: Array<{ name: string; positioning: string }> = Array.isArray(
    marketModel.major_competitors,
  )
    ? marketModel.major_competitors
    : [];
  const riskRegister: Array<{
    category: string;
    description: string;
    mitigation: string;
    severity: string;
  }> = Array.isArray(venture.venture_story?.governance_risk_exit?.risk_register)
    ? venture.venture_story.governance_risk_exit.risk_register
    : [];
  const growthProjectionRows = extractGrowthProjectionRows(venture);
  const historicalRows = extractHistoricalPerformanceRows(venture);
  const arrangementTermRows = extractArrangementTermsRows(venture);

  return (
    <div className="nv-stack">
      <div className="nv-surface nv-surface-head">
        <div className="nv-inline-actions">
          <h2 className="nv-section-title" style={{ margin: 0 }}>{venture.company_name}</h2>
          <BadgePill label={pubBadge.label} tone={pubBadge.tone} />
          <BadgePill label="Read-Only Approved Record" tone="locked" />
        </div>
        <button
          type="button"
          className="nv-btn-secondary"
          onClick={() => {
            setCorrectionOpen((v) => !v);
            setCorrectionMessage(null);
            setCorrectionError(null);
          }}
        >
          {correctionOpen ? 'Close Request Form' : 'Request Change'}
        </button>
      </div>

      {correctionMessage && (
        <div className="status-banner status-banner--success">{correctionMessage}</div>
      )}
      {correctionError && (
        <div className="status-banner status-banner--error">{correctionError}</div>
      )}

      {correctionOpen && activeQuestionForRequest && (
        <section className="nv-surface">
          <div className="nv-surface-head">
            <div>
              <h3 className="nv-section-title" style={{ margin: 0 }}>
                Request Information Change (Admin Approval Required)
              </h3>
              <span className="nv-muted">
                Submitting a request never alters approved venture data until Nivesha Admin reviews and applies it.
              </span>
            </div>
          </div>

          <form onSubmit={handleCorrectionSubmit} className="nv-form-grid" style={{ marginTop: 12 }}>
            <label className="nv-field">
              <span>Template Question / Field</span>
              <select
                className="field-input"
                value={selectedQuestionId}
                onChange={(e) => setSelectedQuestionId(e.target.value)}
              >
                {v2QaRecords.map((qa) => (
                  <option key={qa.questionId} value={qa.questionId}>
                    Q{qa.questionNumber}. {qa.questionTitle} ({qa.questionId})
                  </option>
                ))}
              </select>
            </label>

            <label className="nv-field">
              <span>Current Approved Information (Read-Only)</span>
              <textarea
                rows={3}
                className="field-input"
                value={activeQuestionForRequest.approvedAnswer}
                readOnly
                style={{ background: '#f5f4f0', color: 'var(--ink-muted)' }}
              />
            </label>

            <label className="nv-field">
              <span>Proposed Updated Information</span>
              <textarea
                rows={3}
                className="field-input"
                value={proposedValue}
                onChange={(e) => setProposedValue(e.target.value)}
                placeholder="Provide exact corrected figures, dates, terms, or clarified details..."
                required
              />
            </label>

            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>Reason for Change</span>
                <input
                  className="field-input"
                  value={reasonForChange}
                  onChange={(e) => setReasonForChange(e.target.value)}
                  placeholder="e.g. Updated Q3 audited figures or revised unit capacity"
                  required
                />
              </label>
              <label className="nv-field">
                <span>Optional Supporting Document / Note</span>
                <input
                  className="field-input"
                  value={supportingReference}
                  onChange={(e) => setSupportingReference(e.target.value)}
                  placeholder="e.g. Audited_FY26_PL.pdf or PO_Ref_102"
                />
              </label>
            </div>

            <div className="nv-inline-actions">
              <button type="submit" className="nv-btn-primary" disabled={submittingRequest}>
                {submittingRequest ? 'Submitting...' : 'Submit Correction Request'}
              </button>
              <button
                type="button"
                className="nv-btn-secondary"
                onClick={() => setCorrectionOpen(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Authoritative Approved 9-Question Meeting Summary (Strictly Read-Only) */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <div>
            <h3 className="nv-section-title" style={{ margin: 0 }}>
              My Venture Information &mdash; Approved Meeting Summary ({v2QaRecords.length} Questions)
            </h3>
            <span className="nv-muted">
              Prepared by Nivesha Admin from your discovery meeting &amp; documents. Click Request Change beside any item to propose an update.
            </span>
          </div>
          <BadgePill label={`${category} V2`} tone="verified" />
        </div>

        <div className="nv-stack" style={{ gap: 10, marginTop: 12 }}>
          {v2QaRecords.map((qa) => (
            <article
              key={qa.questionId}
              style={{
                border: '1px solid var(--border-stone)',
                borderRadius: 8,
                padding: '12px 14px',
                background: '#fff',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 13 }}>
                      Q{qa.questionNumber}. {qa.questionTitle}
                    </strong>
                    <BadgePill
                      label={qa.questionScope === 'INDUSTRY_SPECIFIC' ? 'Industry' : 'Common'}
                      tone={qa.questionScope === 'INDUSTRY_SPECIFIC' ? 'verified' : 'partial'}
                    />
                  </div>
                  <div className="nv-muted" style={{ fontSize: 12, marginTop: 2 }}>
                    {qa.questionText}
                  </div>
                </div>
                <button
                  type="button"
                  className="nv-link-btn"
                  onClick={() => openRequestModalForQuestion(qa.questionId)}
                >
                  Request Change
                </button>
              </div>
              <div
                style={{
                  whiteSpace: 'pre-wrap',
                  fontSize: 13,
                  background: '#faf8f5',
                  padding: '8px 10px',
                  borderRadius: 6,
                  marginTop: 8,
                }}
              >
                {qa.approvedAnswer}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Correction Request History & Clarification Replies */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <div>
            <h3 className="nv-section-title" style={{ margin: 0 }}>
              Correction Requests History ({correctionRequests.length})
            </h3>
            <span className="nv-muted">
              Track review status, respond to Admin clarifications, or inspect rejection reasons.
            </span>
          </div>
          {!backendSupportsCorrections && (
            <BadgePill label="Backend Endpoint Pending" tone="risk" />
          )}
        </div>

        {correctionRequests.length === 0 ? (
          <div style={{ marginTop: 8 }}>
            <EmptyPanel
              title={
                backendSupportsCorrections
                  ? 'No correction requests submitted yet'
                  : 'Correction Request Persistence Requires Backend Integration'
              }
              message={
                backendSupportsCorrections
                  ? 'Use Request Change on any of the 9 sections above if something needs updating.'
                  : `GET /api/ventures/${venture.id}/correction-requests returned 404. Use the Request Change form to verify contract integration cleanly.`
              }
            />
          </div>
        ) : (
          <div className="nv-stack" style={{ gap: 10, marginTop: 10 }}>
            {correctionRequests.map((req) => (
              <div
                key={req.id}
                style={{
                  border: '1px solid var(--border-stone)',
                  borderRadius: 8,
                  padding: 12,
                  background: '#faf8f5',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong>
                    {req.questionTitle} ({req.questionId}) · #{req.id}
                  </strong>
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
                </div>
                <div className="nv-muted" style={{ fontSize: 12, marginTop: 4 }}>
                  Submitted {formatDateTime(req.createdAt)} · Reason: {req.reason}
                </div>
                <div style={{ fontSize: 12, marginTop: 6 }}>
                  <strong>Proposed Value:</strong> {req.proposedValue}
                </div>
                {req.adminNote && (
                  <div style={{ fontSize: 12, marginTop: 4, color: req.status === 'REJECTED' ? '#b91c1c' : 'var(--ink-navy)' }}>
                    <strong>Admin Note / Decision Reason:</strong> {req.adminNote}
                  </div>
                )}

                {req.status === 'CLARIFICATION_REQUIRED' && (
                  <div style={{ marginTop: 8 }}>
                    {resubmittingId === req.id ? (
                      <div className="nv-form-grid">
                        <input
                          className="field-input"
                          value={clarificationProposed}
                          onChange={(e) => setClarificationProposed(e.target.value)}
                          placeholder="Updated proposed value (optional)..."
                        />
                        <textarea
                          rows={2}
                          className="field-input"
                          value={clarificationReply}
                          onChange={(e) => setClarificationReply(e.target.value)}
                          placeholder="Provide clarification for Admin..."
                        />
                        <div className="nv-inline-actions">
                          <button
                            type="button"
                            className="nv-btn-primary"
                            onClick={() => void handleResubmitClarification(req)}
                          >
                            Resubmit Clarification
                          </button>
                          <button
                            type="button"
                            className="nv-btn-secondary"
                            onClick={() => setResubmittingId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="nv-btn-secondary"
                        onClick={() => {
                          setResubmittingId(req.id);
                          setClarificationProposed(req.proposedValue);
                          setClarificationReply('');
                        }}
                      >
                        Reply to Clarification &amp; Resubmit
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 1. Founder & Venture (Q1 + Q2) */}
      <section className="nv-surface">
        <h3 className="nv-section-title">1. Founder & Venture</h3>
        <KeyValueRows
          rows={[
            { label: 'Founder', value: venture.founder_name || currentUser?.full_name || 'Not yet provided' },
            { label: 'Background', value: founderProfile?.bio || currentUser?.bio || venture.founder_title || 'Not yet provided' },
            {
              label: 'Industry Experience',
              value: formatFounderExperience(
                founderProfile?.experience_years,
                governance.industry_experience_years,
              ),
            },
            { label: 'Relevant Expertise', value: expertise.length > 0 ? expertise.join(', ') : 'Not yet provided' },
            ...(teamMembers.length > 0
              ? [
                  {
                    label: 'Team',
                    value: teamMembers.map((m: { name: string; role: string }) => `${m.name} (${m.role})`).join(', '),
                  },
                ]
              : []),
            { label: 'Venture Name', value: venture.company_name },
            { label: 'Category', value: `${category} · ${venture.sector}` },
            ...(venture.location ? [{ label: 'Location', value: venture.location }] : []),
            { label: 'Venture Summary', value: venture.tag_line || resolveStoryText(venture, 'venture_overview') || venture.business_context },
          ]}
        />
      </section>

      {/* 2. Business Model & Opportunity (Q3 + Q4 + Q6) */}
      <section className="nv-surface">
        <h3 className="nv-section-title">2. Business Model & Opportunity</h3>
        <KeyValueRows
          rows={[
            {
              label: 'Market Opportunity',
              value: resolveStoryText(venture, 'opportunity') || venture.diligence_brief?.market_customers?.description || 'Not yet provided',
            },
            { label: 'Offering / Solution', value: venture.business_context || 'Not yet provided' },
            {
              label: 'Revenue Model',
              value: venture.diligence_brief?.business_model?.description || 'Not yet provided',
            },
            {
              label: 'Target Customers',
              value: extractTargetCustomers(venture),
            },
            {
              label: 'Competitive Strengths',
              value: resolveStoryText(venture, 'execution_capability') || 'Not yet provided',
            },
          ]}
        />
        {(productLines.length > 0 || advantages.length > 0 || competitors.length > 0) && (
          <ul className="nv-bullet-list nv-list-spaced">
            {productLines.map((pl: { name: string; annual_revenue_inr?: number | null }, idx: number) => (
              <li key={`pl-${idx}`}>
                Revenue stream: <strong>{pl.name}</strong>
                {pl.annual_revenue_inr ? ` (${formatINR(pl.annual_revenue_inr)})` : ''}
              </li>
            ))}
            {advantages.map((adv, idx) => (
              <li key={`adv-${idx}`}>Advantage: {adv}</li>
            ))}
            {competitors.map((c, idx) => (
              <li key={`comp-${idx}`}>Competitor ({c.name}): {c.positioning}</li>
            ))}
          </ul>
        )}
      </section>

      {/* 3. Current Performance (Q5 + Q7) */}
      <section className="nv-surface">
        <h3 className="nv-section-title">3. Current Performance</h3>
        <KeyValueRows
          rows={[
            { label: 'Business Stage', value: venture.stage || 'Not yet provided' },
            { label: 'Existing Operations', value: resolveStoryText(venture, 'current_position') || ops.operating_history_summary || 'Not yet provided' },
            { label: 'Capital Invested', value: extractCapitalAlreadyInvested(venture) },
            ...historicalRows,
            ...industryRows,
          ]}
        />
        {venture.traction_metrics && venture.traction_metrics.length > 0 && (
          <ul className="nv-bullet-list nv-list-spaced">
            {venture.traction_metrics.map((tm, i) => (
              <li key={i}>
                <strong>{tm.label}:</strong> {tm.value}
                {tm.period ? ` (${tm.period})` : ''}
              </li>
            ))}
          </ul>
        )}
        {historicalFinancials.length > 0 && (
          <table className="nv-table nv-table-spaced">
            <thead>
              <tr>
                <th>Historical Period</th>
                <th>Revenue</th>
                <th>EBITDA</th>
                <th>Net Profit</th>
              </tr>
            </thead>
            <tbody>
              {historicalFinancials.map((row: any, i: number) => (
                <tr key={i}>
                  <td>{row.period}</td>
                  <td>{formatMoneyField(row.revenue_inr)}</td>
                  <td>{formatMoneyField(row.ebitda_inr)}</td>
                  <td>{formatMoneyField(row.net_profit_inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* 4. Investment Requirement (Q8 + Q9) */}
      <section className="nv-surface">
        <h3 className="nv-section-title">4. Investment Requirement</h3>
        <KeyValueRows
          rows={[
            { label: 'Required Capital', value: formatINR(venture.capital_target) },
            {
              label: 'Investor Ticket Range',
              value:
                venture.ticket_min != null || venture.ticket_max != null
                  ? `${venture.ticket_min != null ? formatINR(venture.ticket_min) : 'Flexible'} – ${venture.ticket_max != null ? formatINR(venture.ticket_max) : 'Flexible'}`
                  : 'Pending clarification',
            },
            {
              label: 'Purpose & Use of Funds',
              value: resolveStoryText(venture, 'use_of_capital') || resolveStoryText(venture, 'capital_requirement') || 'Not yet provided',
            },
            { label: 'Proposed Arrangement', value: humanizeArrangement(venture.proposed_arrangement) },
            {
              label: 'Proposed Terms (Non-Binding)',
              value: resolveStoryText(venture, 'investment_proposal') || 'Pending final agreement',
            },
            ...arrangementTermRows,
          ]}
        />
        {allocations.length > 0 && (
          <ul className="nv-bullet-list nv-list-spaced">
            {allocations.map((a: { item: string; amount_inr: number | null }, idx: number) => (
              <li key={idx}>
                {a.item}: <strong>{formatINR(a.amount_inr)}</strong>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 5. Growth & Risks (Q10 + Q11) */}
      <section className="nv-surface">
        <h3 className="nv-section-title">5. Growth & Risks</h3>
        <KeyValueRows
          rows={[
            ...growthProjectionRows,
            {
              label: 'Key Risks & Challenges',
              value: resolveStoryText(venture, 'risks_and_dependencies') || 'Not yet provided',
            },
          ]}
        />
        {projectedFinancials.length > 0 && (
          <table className="nv-table nv-table-spaced">
            <thead>
              <tr>
                <th>Projected Period (Indicative Only)</th>
                <th>Projected Revenue</th>
                <th>Projected EBITDA</th>
              </tr>
            </thead>
            <tbody>
              {projectedFinancials.map((row: any, i: number) => (
                <tr key={i}>
                  <td>{row.period}</td>
                  <td>{formatMoneyField(row.revenue_inr)}</td>
                  <td>{formatMoneyField(row.ebitda_inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {riskRegister.length > 0 && (
          <ul className="nv-bullet-list nv-list-spaced">
            {riskRegister.map((r, i) => (
              <li key={`rr-${i}`}>
                <strong>{r.category} ({r.severity}):</strong> {r.description}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 6. Supporting Documents (Q12) */}
      <section className="nv-surface">
        <h3 className="nv-section-title">6. Supporting Documents</h3>
        {documents.length === 0 ? (
          <p className="nv-muted">No supporting documents catalogued yet.</p>
        ) : (
          <table className="nv-table">
            <thead>
              <tr>
                <th>Document / Evidence</th>
                <th>Type</th>
                <th>Period</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {documents.map((doc, i) => (
                <tr key={i}>
                  <td>{doc.name}</td>
                  <td>{doc.docType}</td>
                  <td>{doc.dateLabel}</td>
                  <td>{doc.status}</td>
                  <td>
                    {doc.url ? (
                      <a href={doc.url} target="_blank" rel="noreferrer" className="nv-link-btn">
                        Open
                      </a>
                    ) : (
                      <span className="nv-muted">Review desk record</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

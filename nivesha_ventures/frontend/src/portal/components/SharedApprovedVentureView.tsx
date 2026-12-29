import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { BadgePill, EmptyPanel, KeyValueRows } from '../pages/dashboard/DashboardShared';
import {
  connectionStatusMeta,
  isAuthorizedInvestorConnection,
} from '../pages/investor/InvestorShared';
import type { Connection, VentureDetail } from '../types/nivesha';
import {
  CALCULATED_METRIC_LABELS,
  formatCalculatedMetric,
  formatINR,
  formatMoneyField,
  getPublicationBadge,
  humanizeArrangement,
} from '../utils/formatters';
import {
  extractArrangementTermsRows,
  extractCapitalAlreadyInvested,
  extractGrowthProjectionRows,
  extractHistoricalPerformanceRows,
  extractIndustrySpecificRows,
  extractSupportingDocuments,
  extractTargetCustomers,
  resolveStoryText,
} from '../utils/ventureMapping';
import { sanitizeVentureForInvestorView } from '../utils/fieldVisibilityPolicy';

export type ApprovedVentureTab =
  | 'overview'
  | 'business-model'
  | 'financials'
  | 'investment'
  | 'growth-risks'
  | 'documents';

const VENTURE_TABS: Array<{ key: ApprovedVentureTab; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'business-model', label: 'Business Model' },
  { key: 'financials', label: 'Financials' },
  { key: 'investment', label: 'Investment Requirement' },
  { key: 'growth-risks', label: 'Growth & Risks' },
  { key: 'documents', label: 'Documents' },
];

interface SharedApprovedVentureViewProps {
  venture: VentureDetail;
  isAuthorized: boolean;
  isPreviewMode: boolean;
  backLabel?: string;
  onBack?: () => void;
  onOpenPdp?: () => void;
  previewHeaderSlot?: ReactNode;
  connection?: Connection | null;
  onExpressInterest?: (note: string) => Promise<void>;
  onOpenConversation?: (connectionId: string) => void;
}

export function SharedApprovedVentureView({
  venture,
  isAuthorized,
  isPreviewMode,
  backLabel,
  onBack,
  onOpenPdp,
  previewHeaderSlot,
  connection,
  onExpressInterest,
  onOpenConversation,
}: SharedApprovedVentureViewProps) {
  const [activeTab, setActiveTab] = useState<ApprovedVentureTab>('overview');
  const [interestOpen, setInterestOpen] = useState(false);
  const [interestNote, setInterestNote] = useState('');
  const [submittingInterest, setSubmittingInterest] = useState(false);
  const [interestError, setInterestError] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab('overview');
    setInterestOpen(false);
    setInterestNote('');
    setInterestError(null);
  }, [venture.id]);

  const pubBadge = getPublicationBadge(venture.verification_status);
  const safeVenture = sanitizeVentureForInvestorView(venture, isAuthorized);
  const connBadge = connection ? connectionStatusMeta(connection) : null;
  const connAuthorized = connection ? isAuthorizedInvestorConnection(connection) : false;

  const ops = safeVenture.operating_track_record || {};
  const annualFinancials = Array.isArray(ops.annual_financials) ? ops.annual_financials : [];
  const historicalFinancials = annualFinancials.filter(
    (p: { period_type?: string }) => p.period_type !== 'PROJECTION',
  );
  const projectedFinancials = annualFinancials.filter(
    (p: { period_type?: string }) => p.period_type === 'PROJECTION',
  );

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

  const arr = venture.arrangement_details || {};
  const allocations = Array.isArray(arr.capital_and_valuation?.capital_allocation_items)
    ? arr.capital_and_valuation.capital_allocation_items
    : [];

  const historicalRows = extractHistoricalPerformanceRows(venture);
  const industryRows = extractIndustrySpecificRows(venture);
  const arrangementTermRows = extractArrangementTermsRows(venture);
  const growthProjectionRows = extractGrowthProjectionRows(venture);
  const metricsMap = venture.calculated_metrics?.metrics || {};
  const rawDocuments = extractSupportingDocuments(venture);
  const documents = rawDocuments.filter((d) => d.docType !== 'Diligence Record');
  const claims = Array.isArray(venture.custom_answers?.founder_evidence?.claims)
    ? venture.custom_answers.founder_evidence.claims
    : [];
  const findings = Object.entries(venture.due_diligence_findings || {});
  const missingItems = Array.isArray(venture.missing_information)
    ? venture.missing_information
    : [];
  const riskRegister: Array<{
    category: string;
    description: string;
    severity: string;
  }> = Array.isArray(venture.venture_story?.governance_risk_exit?.risk_register)
    ? venture.venture_story.governance_risk_exit.risk_register
    : [];

  const handleInterestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPreviewMode || !onExpressInterest || submittingInterest) return;
    setSubmittingInterest(true);
    setInterestError(null);
    try {
      await onExpressInterest(interestNote);
      setInterestOpen(false);
      setInterestNote('');
    } catch (err) {
      setInterestError(err instanceof Error ? err.message : 'Could not express interest.');
    } finally {
      setSubmittingInterest(false);
    }
  };

  return (
    <div className="nv-stack">
      {previewHeaderSlot}

      {/* Shared Venture Header & 6 Canonical Tabs */}
      <div className="nv-surface">
        <div className="nv-surface-head">
          <div>
            {onBack && backLabel && (
              <button
                type="button"
                className="nv-link-btn"
                onClick={onBack}
                style={{ marginBottom: 6, display: 'inline-block' }}
              >
                ← {backLabel}
              </button>
            )}
            <div className="nv-inline-actions">
              <h2 className="nv-section-title" style={{ margin: 0 }}>
                {venture.company_name}
              </h2>
              <BadgePill label={pubBadge.label} tone={pubBadge.tone} />
              <BadgePill
                label={isAuthorized ? 'Post-Consent View' : 'Pre-Consent View'}
                tone={isAuthorized ? 'verified' : 'locked'}
              />
            </div>
            <p className="nv-muted">
              {venture.sector} · {venture.stage}
              {venture.location ? ` · ${venture.location}` : ''}
            </p>
          </div>

          <div className="nv-inline-actions">
            {!isPreviewMode && onOpenPdp && (
              <button
                type="button"
                className="nv-btn-secondary"
                onClick={onOpenPdp}
              >
                Venture PDP
              </button>
            )}
            {isPreviewMode ? (
              <button type="button" className="nv-btn-primary" disabled>
                Express Interest (Preview Disabled)
              </button>
            ) : (
              <>
                {connBadge && <BadgePill label={connBadge.label} tone={connBadge.tone} />}
                {connAuthorized && connection && onOpenConversation && (
                  <button
                    type="button"
                    className="nv-btn-primary"
                    onClick={() => onOpenConversation(connection.id)}
                  >
                    Open Conversation
                  </button>
                )}
                {!connection && onExpressInterest && (
                  <button
                    type="button"
                    className="nv-btn-primary"
                    onClick={() => {
                      setInterestOpen((v) => !v);
                      setInterestError(null);
                    }}
                  >
                    {interestOpen ? 'Cancel' : 'Express Interest'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {!isPreviewMode && interestOpen && !connection && onExpressInterest && (
          <form
            onSubmit={handleInterestSubmit}
            className="nv-correction-form"
            style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #f0ebe2' }}
          >
            <label className="field-label" htmlFor="shared-interest-note">
              Introductory Note (Optional)
            </label>
            <div className="nv-chat-composer">
              <input
                id="shared-interest-note"
                type="text"
                className="field-input"
                value={interestNote}
                onChange={(e) => setInterestNote(e.target.value)}
                placeholder="Share your investment interest or specific questions..."
              />
              <button
                type="submit"
                className="nv-btn-primary"
                disabled={submittingInterest}
              >
                {submittingInterest ? 'Sending...' : 'Confirm Interest'}
              </button>
            </div>
            {interestError && (
              <div className="status-banner status-banner--error">{interestError}</div>
            )}
          </form>
        )}

        <nav className="nv-detail-tabs" aria-label="Venture profile sections">
          {VENTURE_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`nv-detail-tab ${activeTab === t.key ? 'is-active' : ''}`}
              aria-current={activeTab === t.key ? 'page' : undefined}
              onClick={() => setActiveTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Active Section Content — identical across Founder Investor Preview & Investor View */}
      <section className="nv-surface">
        {activeTab === 'overview' && (
          <KeyValueRows
            rows={[
              {
                label: 'Summary',
                value:
                  venture.tag_line ||
                  resolveStoryText(venture, 'venture_overview') ||
                  venture.business_context,
              },
              {
                label: 'Offering',
                value: venture.business_context || 'Not yet provided',
              },
              {
                label: 'Market Opportunity',
                value:
                  resolveStoryText(venture, 'opportunity') ||
                  venture.diligence_brief?.market_customers?.description ||
                  'Not yet provided',
              },
              { label: 'Industry', value: venture.sector },
              { label: 'Stage', value: venture.stage },
              ...(venture.location ? [{ label: 'Location', value: venture.location }] : []),
              {
                label: 'Founder Identity',
                value: isAuthorized
                  ? venture.founder_name || 'Not yet provided'
                  : 'Disclosed after mutual consent and reviewer approval',
              },
              {
                label: 'Current Operations',
                value:
                  resolveStoryText(venture, 'current_position') ||
                  ops.operating_history_summary ||
                  'Not yet provided',
              },
            ]}
          />
        )}

        {activeTab === 'business-model' && (
          <>
            <KeyValueRows
              rows={[
                {
                  label: 'Revenue Model',
                  value: venture.diligence_brief?.business_model?.description || 'Not yet provided',
                },
                { label: 'Target Customers', value: extractTargetCustomers(venture) },
                {
                  label: 'Competitive Strengths',
                  value: resolveStoryText(venture, 'execution_capability') || 'Not yet provided',
                },
              ]}
            />
            {(productLines.length > 0 || advantages.length > 0 || competitors.length > 0) && (
              <ul className="nv-bullet-list nv-list-spaced">
                {productLines.map(
                  (pl: { name: string; annual_revenue_inr?: number | null }, idx: number) => (
                    <li key={`pl-${idx}`}>
                      Revenue stream: <strong>{pl.name}</strong>
                      {pl.annual_revenue_inr ? ` (${formatINR(pl.annual_revenue_inr)})` : ''}
                    </li>
                  ),
                )}
                {advantages.map((adv, idx) => (
                  <li key={`adv-${idx}`}>Advantage: {adv}</li>
                ))}
                {competitors.map((c, idx) => (
                  <li key={`comp-${idx}`}>
                    Competitor ({c.name}): {c.positioning}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {activeTab === 'financials' && (
          <>
            <KeyValueRows
              rows={[
                { label: 'Capital Already Invested', value: extractCapitalAlreadyInvested(venture) },
                ...historicalRows,
                ...industryRows,
              ]}
            />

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

            <div className="nv-table-spaced">
              <div className="nv-surface-head" style={{ marginBottom: 8 }}>
                <span className="nv-subhead" style={{ margin: 0 }}>
                  Calculated Metrics (Backend Redacted)
                </span>
                <span className="nv-muted">
                  {isAuthorized ? 'Post-Consent View' : 'Pre-Consent View'}
                </span>
              </div>
              <table className="nv-table">
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th>Value</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {CALCULATED_METRIC_LABELS.map((item) => {
                    const disp = formatCalculatedMetric(metricsMap[item.key]);
                    return (
                      <tr key={item.key}>
                        <td>{item.code} · {item.label}</td>
                        <td><strong>{disp.valueText}</strong></td>
                        <td>{disp.statusLabel}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {activeTab === 'investment' && (
          <>
            <KeyValueRows
              rows={[
                { label: 'Required Capital', value: formatINR(venture.capital_target) },
                {
                  label: 'Ticket Range',
                  value:
                    venture.ticket_min != null || venture.ticket_max != null
                      ? `${venture.ticket_min != null ? formatINR(venture.ticket_min) : 'Flexible'} – ${venture.ticket_max != null ? formatINR(venture.ticket_max) : 'Flexible'}`
                      : 'Not yet provided',
                },
                {
                  label: 'Use of Capital',
                  value:
                    resolveStoryText(venture, 'use_of_capital') ||
                    resolveStoryText(venture, 'capital_requirement') ||
                    'Not yet provided',
                },
                {
                  label: 'Proposed Arrangement',
                  value: humanizeArrangement(venture.proposed_arrangement),
                },
                {
                  label: 'Proposed Terms (Non-Binding)',
                  value: resolveStoryText(venture, 'investment_proposal') || 'Pending agreement',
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
          </>
        )}

        {activeTab === 'growth-risks' && (
          <>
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

            {(riskRegister.length > 0 || missingItems.length > 0) && (
              <ul className="nv-bullet-list nv-list-spaced">
                {riskRegister.map((r, i) => (
                  <li key={`rr-${i}`}>
                    <strong>{r.category} ({r.severity}):</strong> {r.description}
                  </li>
                ))}
                {missingItems.map((item, i) => (
                  <li key={`mi-${i}`}>
                    <strong>Pending Clarification:</strong> {item}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {activeTab === 'documents' && (
          <>
            {documents.length === 0 && findings.length === 0 && claims.length === 0 ? (
              <EmptyPanel
                title="No documents available"
                message="Approved diligence records and shared documents will appear here."
              />
            ) : (
              <>
                {documents.length > 0 && (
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
                            {doc.url && !isPreviewMode ? (
                              <a
                                href={doc.url}
                                target="_blank"
                                rel="noreferrer"
                                className="nv-link-btn"
                              >
                                Open
                              </a>
                            ) : (
                              <span className="nv-muted">
                                {doc.url
                                  ? 'Link disabled in preview'
                                  : isAuthorized
                                  ? 'On record'
                                  : 'Restricted pre-consent'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {(findings.length > 0 || claims.length > 0) && (
                  <div className="nv-table-spaced">
                    <span className="nv-subhead" style={{ display: 'block', marginBottom: 8 }}>
                      Permitted Diligence Findings & Evidence Notes
                    </span>
                    <ul className="nv-flat-list">
                      {findings.map(([key, rawVal]) => {
                        const val = rawVal as {
                          status?: string;
                          finding?: string;
                          details?: string;
                        };
                        return (
                          <li key={key} className="nv-flat-row">
                            <div>
                              <div className="nv-row-primary">{humanizeArrangement(key)}</div>
                              <p className="nv-muted">
                                {val?.finding || val?.details || 'Published by Nivesha.'}
                              </p>
                            </div>
                            <span className="nv-muted">{val?.status || 'REVIEWED'}</span>
                          </li>
                        );
                      })}
                      {claims.map(
                        (
                          claim: {
                            claim_id?: string;
                            label?: string;
                            redacted?: boolean;
                            note?: string;
                            submission_status?: string;
                          },
                          idx: number,
                        ) => (
                          <li key={claim.claim_id || idx} className="nv-flat-row">
                            <div>
                              <div className="nv-row-primary">
                                {claim.label || `Evidence ${idx + 1}`}
                              </div>
                              <p className="nv-muted">
                                {claim.redacted
                                  ? 'Hidden until mutual consent & reviewer approval.'
                                  : claim.note || 'Submitted.'}
                              </p>
                            </div>
                            <span className="nv-muted">
                              {claim.redacted
                                ? 'Redacted'
                                : claim.submission_status || 'Submitted'}
                            </span>
                          </li>
                        ),
                      )}
                    </ul>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}

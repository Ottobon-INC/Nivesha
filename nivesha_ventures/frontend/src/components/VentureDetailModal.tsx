import React, { useState } from 'react';
import { VentureDetail } from '../shared/types';
import { formatINR } from '../shared/formatters';
import { Api } from '../shared/api';
import {
  CALCULATED_METRIC_CATALOG,
  extractFounderSubmittedClaims,
  formatCalculatedMetricDisplay,
  getFounderClaimBadge,
  getReviewerFindingBadge,
  getVentureVerificationBadge,
  resolveStorySectionText,
} from '../shared/ventureDisplayHelpers';
import { getFounderDisplay, isFounderVisible } from '../shared/founderIdentity';

interface VentureDetailModalProps {
  venture: VentureDetail | null;
  isOpen: boolean;
  onClose: () => void;
  onRequestConnection: (ventureId: string, note?: string) => void;
  onOpenChat?: (connectionId: string) => void;
}

export const VentureDetailModal: React.FC<VentureDetailModalProps> = ({
  venture,
  isOpen,
  onClose,
  onRequestConnection,
  onOpenChat,
}) => {
  const [note, setNote] = useState('');
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [activeTab, setActiveTab] = useState<'DOSSIER' | 'FINDINGS' | 'GALLERY'>('DOSSIER');
  const [selectedImgIndex, setSelectedImgIndex] = useState(0);
  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);

  React.useEffect(() => {
    if (venture) {
      const urls =
        venture.gallery_urls && venture.gallery_urls.length > 0
          ? venture.gallery_urls
          : venture.hero_image_url
          ? [venture.hero_image_url]
          : [];
      setGalleryUrls(urls);
      setSelectedImgIndex(0);
    }
  }, [venture]);

  if (!isOpen || !venture) return null;

  const story = (venture.venture_story || {}) as Record<string, any>;
  const arrDetails = venture.arrangement_details || {};
  const findings = venture.due_diligence_findings || {};
  const founderClaims = extractFounderSubmittedClaims(venture);
  const calcMetricsMap = venture.calculated_metrics?.metrics || null;
  const verificationBadge = getVentureVerificationBadge(venture.verification_status);
  const currentUser = Api.getCurrentUser();
  const isFounderUser = currentUser?.role === 'FOUNDER';
  const isOwnVenture = Boolean(currentUser && venture.founder_id === currentUser.id);

  const customSections: Array<{ num?: string; title: string; content: string; source?: string }> =
    (story.custom_sections as any[]) ||
    ((arrDetails as any)?.custom_sections as any[]) ||
    [];

  // The 10 standardized presentation sections + any custom sections added by founder
  const tenSections = [
    { num: '01', title: 'Venture Overview', content: resolveStorySectionText(story, 'venture_overview', venture.business_context), source: 'FOUNDER INPUTS' },
    { num: '02', title: 'Current Position', content: resolveStorySectionText(story, 'current_position', 'Active operating enterprise with recorded baseline.'), source: 'OPERATING RECORDS' },
    { num: '03', title: 'Opportunity', content: resolveStorySectionText(story, 'opportunity', venture.tag_line), source: 'MARKET CONTEXT' },
    { num: '04', title: 'Capital Requirement', content: resolveStorySectionText(story, 'capital_requirement', `Total capital sought: ${formatINR(venture.capital_target)}.`), source: 'BUDGET SCHEDULE' },
    { num: '05', title: 'Use of Capital', content: resolveStorySectionText(story, 'use_of_capital', arrDetails.itemized_budget || 'Itemized capital deployment against line items.'), source: 'DEPLOYMENT PLAN' },
    { num: '06', title: 'Investment Proposal', content: resolveStorySectionText(story, 'investment_proposal', `Proposed arrangement: ${venture.proposed_arrangement || 'Direct facilitation'}.`), source: 'PROPOSED TERMS' },
    { num: '07', title: 'Execution Capability', content: resolveStorySectionText(story, 'execution_capability', 'Management and partner delivery credentials.'), source: 'TEAM & PARTNERS' },
    { num: '08', title: 'Risks & Dependencies', content: resolveStorySectionText(story, 'risks_and_dependencies', 'Subject to statutory approvals, supply chain milestones, and delivery timelines.'), source: 'DISCLOSURES' },
    { num: '09', title: 'Investor Participation', content: resolveStorySectionText(story, 'investor_participation', 'Financial reporting, payout waterfall, and governance rights.'), source: 'GOVERNANCE' },
    { num: '10', title: 'Evidence & Next Steps', content: resolveStorySectionText(story, 'evidence_and_next_steps', 'Documentation submitted for platform review clearance.'), source: 'REVIEW AUDIT' },
    ...customSections.map((cs, i) => ({
      num: cs.num || String(11 + i).padStart(2, '0'),
      title: cs.title,
      content: cs.content,
      source: cs.source || 'FOUNDER CUSTOM SECTION',
    })),
  ];

  const handleSendRequest = () => {
    onRequestConnection(venture.id, note);
    setShowNoteInput(false);
    setNote('');
  };

  const activeModalImage =
    galleryUrls[selectedImgIndex] ||
    venture.hero_image_url ||
    'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1200&q=80';

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(29, 29, 31, 0.48)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1100,
        padding: '24px',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '880px',
          maxHeight: '92vh',
          backgroundColor: '#ffffff',
          border: '1px solid rgba(0, 0, 0, 0.08)',
          borderRadius: '24px',
          boxShadow: '0 30px 70px -15px rgba(0, 0, 0, 0.28)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxSizing: 'border-box',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Top Bar */}
        <div
          style={{
            padding: '16px 24px',
            borderBottom: '1px solid rgba(0, 0, 0, 0.06)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: '#fbfbfd',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span className="eyebrow" style={{ fontSize: '11px' }}>
              Standardized 10-Section Dossier & Evidence
            </span>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 600,
                padding: '2px 8px',
                backgroundColor: verificationBadge.bg,
                color: verificationBadge.color,
                border: `1px solid ${verificationBadge.border}`,
                borderRadius: '4px',
              }}
            >
              {verificationBadge.pillText}
            </span>
          </div>

          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '20px',
              color: '#4c5262',
              cursor: 'pointer',
              lineHeight: 1,
              padding: '4px',
            }}
          >
            ✕
          </button>
        </div>

        {/* Scrollable Content */}
        <div style={{ padding: '24px 28px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Visual Showcase Banner */}
          {galleryUrls.length > 0 && (
            <div style={{ borderRadius: '8px', overflow: 'hidden', border: '1px solid #e6decb' }}>
              <div style={{ position: 'relative', width: '100%', height: '220px', backgroundColor: '#0f172a' }}>
                <img
                  src={activeModalImage}
                  alt={venture.company_name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  onError={(e) => {
                    (e.target as HTMLImageElement).src =
                      'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1200&q=80';
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'linear-gradient(to top, rgba(12, 24, 38, 0.75) 0%, transparent 60%)',
                  }}
                />
                <div style={{ position: 'absolute', bottom: '12px', left: '16px', right: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <div style={{ color: '#fff', fontSize: '13px', fontWeight: 600 }}>
                    Photo {selectedImgIndex + 1} of {galleryUrls.length}
                  </div>
                  <button
                    onClick={() => setActiveTab('GALLERY')}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '4px',
                      backgroundColor: 'rgba(255, 255, 255, 0.92)',
                      border: 'none',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      color: '#0f172a',
                      cursor: 'pointer',
                    }}
                  >
                    View All {galleryUrls.length} Images ↗
                  </button>
                </div>
              </div>

              {/* Thumbnails row */}
              {galleryUrls.length > 1 && (
                <div style={{ display: 'flex', gap: '8px', padding: '8px 12px', backgroundColor: '#fbfbfd', overflowX: 'auto', alignItems: 'center' }}>
                  {galleryUrls.map((url, idx) => (
                    <button
                      key={idx}
                      onClick={() => setSelectedImgIndex(idx)}
                      style={{
                        width: '54px',
                        height: '36px',
                        borderRadius: '3px',
                        padding: 0,
                        overflow: 'hidden',
                        border: selectedImgIndex === idx ? '2px solid #0066cc' : '1px solid rgba(0, 0, 0, 0.1)',
                        cursor: 'pointer',
                        opacity: selectedImgIndex === idx ? 1 : 0.65,
                        flexShrink: 0,
                      }}
                    >
                      <img src={url} alt={`Thumb ${idx}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Header Info */}
          <div>
            <h2
              style={{
                margin: '0 0 4px 0',
                fontFamily: "var(--font-sans)",
                fontSize: '30px',
                fontWeight: 400,
                color: '#0f172a',
              }}
            >
              {venture.company_name}
            </h2>
            <div style={{ fontSize: '13.5px', color: '#0066cc', fontWeight: 600, marginBottom: '10px' }}>
              {getFounderDisplay(venture).name} {getFounderDisplay(venture).title ? `· ${getFounderDisplay(venture).title}` : ''}
              {isFounderVisible(venture) ? '' : '· name shared after approval'} · {venture.location}
            </div>
            <p style={{ margin: 0, fontSize: '14.5px', lineHeight: 1.6, color: '#4c5262' }}>
              {venture.tag_line}
            </p>
          </div>

          {/* Key Parameters Cards */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '12px',
              backgroundColor: '#f5f5f7',
              border: '1px solid rgba(0, 0, 0, 0.1)',
              padding: '14px 18px',
            }}
          >
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#0066cc' }}>Sector</div>
              <div style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a', marginTop: '4px' }}>{venture.sector}</div>
            </div>
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#0066cc' }}>Arrangement</div>
              <div style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a', marginTop: '4px' }}>
                {(venture.proposed_arrangement || 'Direct').replace(/_/g, ' ')}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#0066cc' }}>Capital Target</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>{formatINR(venture.capital_target)}</div>
            </div>
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#0066cc' }}>Ticket Range</div>
              <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#0f172a', marginTop: '4px' }}>
                {formatINR(venture.ticket_min)} – {formatINR(venture.ticket_max)}
              </div>
            </div>
          </div>

          {/* Backend Authoritative Calculated Metrics (CALC-01 .. CALC-14) */}
          {calcMetricsMap && (
            <div style={{ backgroundColor: '#fff', border: '1px solid #0066cc', padding: '14px 18px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#0066cc', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '10px' }}>
                Backend-Authoritative Financial Metrics (CALC-01 – CALC-14)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '8px' }}>
                {CALCULATED_METRIC_CATALOG.map((item) => {
                  const disp = formatCalculatedMetricDisplay(calcMetricsMap[item.key]);
                  return (
                    <div key={item.key} style={{ backgroundColor: '#f8fafc', border: '1px solid rgba(0, 0, 0, 0.07)', padding: '8px 10px' }}>
                      <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b' }}>{item.code} · {item.label}</div>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>{disp.valueText}</div>
                      <div style={{ fontSize: '10px', color: '#475569', marginTop: '2px' }}>{disp.statusLabel}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Platform Derived Calculations Banner (if available) */}
          {(arrDetails.calculated_budget_contribution || arrDetails.collateral_coverage_ratio || arrDetails.calculated_margin_impact) && (
            <div style={{ backgroundColor: '#fff', border: '1px solid #0066cc', padding: '14px 18px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#0066cc', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '6px' }}>
                🧮 Platform Calculated Metrics & Epistemic Separation
              </div>
              <div style={{ fontSize: '13px', color: '#0f172a', lineHeight: 1.5 }}>
                {arrDetails.calculated_budget_contribution && (
                  <div style={{ marginBottom: '4px' }}>
                    <strong>Budget Ratio:</strong> {arrDetails.calculated_budget_contribution}. <em>{arrDetails.calculation_note}</em>
                  </div>
                )}
                {arrDetails.collateral_coverage_ratio && (
                  <div style={{ marginBottom: '4px' }}>
                    <strong>Collateral Cover:</strong> {arrDetails.collateral_coverage_ratio} ({formatINR(arrDetails.collateral_valuation)} residential property).
                  </div>
                )}
                {arrDetails.calculated_margin_impact && (
                  <div>
                    <strong>Margin Analysis:</strong> {arrDetails.calculated_margin_impact}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Subtabs for View: 10-Section Dossier vs Evidence Checklist vs Media */}
          <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid rgba(0, 0, 0, 0.1)', paddingBottom: '8px', flexWrap: 'wrap' }}>
            <button
              onClick={() => setActiveTab('DOSSIER')}
              style={{
                padding: '6px 14px',
                border: 'none',
                background: activeTab === 'DOSSIER' ? '#0f172a' : 'transparent',
                color: activeTab === 'DOSSIER' ? '#fff' : '#4c5262',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              10-Section Unified Presentation
            </button>
            <button
              onClick={() => setActiveTab('FINDINGS')}
              style={{
                padding: '6px 14px',
                border: 'none',
                background: activeTab === 'FINDINGS' ? '#0f172a' : 'transparent',
                color: activeTab === 'FINDINGS' ? '#fff' : '#4c5262',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Evidence & Verification Checks
            </button>
            <button
              onClick={() => setActiveTab('GALLERY')}
              style={{
                padding: '6px 14px',
                border: 'none',
                background: activeTab === 'GALLERY' ? '#0f172a' : 'transparent',
                color: activeTab === 'GALLERY' ? '#fff' : '#4c5262',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>📷</span> Media & Visual Proof ({galleryUrls.length})
            </button>
          </div>

          {/* TAB 1: 10 SECTIONS DOSSIER */}
          {activeTab === 'DOSSIER' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {tenSections.map((sec) => (
                <div
                  key={sec.num}
                  style={{
                    padding: '14px 18px',
                    backgroundColor: '#fbfbfd',
                    border: '1px solid rgba(0, 0, 0, 0.08)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: '#0066cc', fontFamily: 'monospace' }}>{sec.num}</span>
                      <span style={{ fontSize: '13.5px', fontWeight: 600, color: '#0f172a' }}>{sec.title}</span>
                    </div>
                    <span style={{ fontSize: '10px', color: '#0066cc', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em', backgroundColor: '#fff', padding: '1px 6px', border: '1px solid rgba(0, 0, 0, 0.1)' }}>
                      {sec.source}
                    </span>
                  </div>
                  <div style={{ fontSize: '13.5px', color: '#0f172a', lineHeight: 1.55 }}>
                    {sec.content}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 2: REVIEWER FINDINGS vs FOUNDER-SUBMITTED EVIDENCE CLAIMS */}
          {activeTab === 'FINDINGS' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '8px' }}>
                  Platform Reviewer Due Diligence Findings
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {[
                    { key: 'operational_reality', label: '1. Operational Reality' },
                    { key: 'track_record', label: '2. Track Record' },
                    { key: 'market_viability', label: '3. Market Viability' },
                    { key: 'offered_security', label: '4. Offered Security' },
                    { key: 'business_continuity', label: '5. Business Continuity' },
                    { key: 'investor_compatibility', label: '6. Investor Compatibility' },
                  ].map((cat) => {
                    const badge = getReviewerFindingBadge(findings[cat.key]);
                    return (
                      <div
                        key={cat.key}
                        style={{
                          padding: '10px 14px',
                          backgroundColor: badge.tone === 'verified' ? '#f0fdf4' : badge.tone === 'partial' ? '#fffbeb' : '#fff',
                          border: '1px solid rgba(0, 0, 0, 0.1)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '10px',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{cat.label}</div>
                          <div style={{ fontSize: '12px', color: '#4c5262', marginTop: '2px' }}>
                            {badge.text}
                          </div>
                        </div>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 700,
                            padding: '3px 8px',
                            backgroundColor: badge.bg,
                            color: badge.color,
                            border: `1px solid ${badge.border}`,
                            borderRadius: '4px',
                            flexShrink: 0,
                          }}
                        >
                          {badge.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '8px' }}>
                  Founder-Submitted Evidence Claims (Founder-reported)
                </div>
                {founderClaims.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {founderClaims.map((claim) => {
                      const claimBadge = getFounderClaimBadge(claim);
                      return (
                        <div
                          key={claim.id}
                          style={{
                            padding: '10px 14px',
                            backgroundColor: '#f8fafc',
                            border: '1px solid rgba(0, 0, 0, 0.1)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '10px',
                          }}
                        >
                          <div>
                            <div style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{claim.label}</div>
                            <div style={{ fontSize: '12px', color: '#4c5262', marginTop: '2px' }}>
                              {claim.redacted
                                ? 'Disclosed only after mutual consent and reviewer approval.'
                                : claim.note || claim.source || 'Founder-reported documentary submission'}
                            </div>
                          </div>
                          <span
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 700,
                              padding: '3px 8px',
                              backgroundColor: claimBadge.bg,
                              color: claimBadge.color,
                              border: `1px solid ${claimBadge.border}`,
                              borderRadius: '4px',
                              flexShrink: 0,
                            }}
                          >
                            {claimBadge.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ padding: '14px', textAlign: 'center', color: '#64748b', fontSize: '12.5px', border: '1px dashed rgba(0,0,0,0.12)' }}>
                    No founder-submitted evidence claims recorded yet.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: MEDIA & VISUAL PROOF */}
          {activeTab === 'GALLERY' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div style={{ fontSize: '13.5px', color: '#4c5262' }}>
                Submitted photographic imagery of facilities, assets, and business context:
              </div>

              {/* Photos Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
                {galleryUrls.map((imgUrl, idx) => (
                  <div
                    key={idx}
                    style={{
                      borderRadius: '8px',
                      overflow: 'hidden',
                      border: '1px solid rgba(0, 0, 0, 0.08)',
                      backgroundColor: '#fbfbfd',
                    }}
                  >
                    <div style={{ height: '170px', overflow: 'hidden', backgroundColor: '#0f172a' }}>
                      <img
                        src={imgUrl}
                        alt={`Venture media ${idx + 1}`}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        onError={(e) => {
                          (e.target as HTMLImageElement).src =
                            'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1200&q=80';
                        }}
                      />
                    </div>
                    <div style={{ padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '12px', fontWeight: 600, color: '#0f172a' }}>
                        Image {idx + 1}
                      </span>
                      <a
                        href={imgUrl}
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontSize: '11px', color: '#0066cc', textDecoration: 'none', fontWeight: 600 }}
                      >
                        Open Full ↗
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer Actions */}
        <div
          style={{
            padding: '16px 24px',
            borderTop: '1px solid rgba(0, 0, 0, 0.08)',
            backgroundColor: '#fbfbfd',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '12px', color: '#0066cc' }}>
            Nivesha Ventures · Capital Facilitation Platform
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            {venture.connection_status === 'CONNECTED' ? (
              <button
                onClick={() => {
                  onClose();
                  if (onOpenChat && venture.connection_id) onOpenChat(venture.connection_id);
                }}
                style={{
                  padding: '10px 20px',
                  backgroundColor: '#0f172a',
                  color: '#f5f5f7',
                  border: 'none',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>💬</span> Open Direct Chat
              </button>
            ) : isFounderUser ? (
              <span
                style={{
                  padding: '8px 14px',
                  backgroundColor: '#f5efe5',
                  border: '1px solid #d6c9b2',
                  color: '#7a5c2e',
                  fontSize: '12.5px',
                  fontWeight: 600,
                }}
              >
                {isOwnVenture ? 'Your Venture Preview' : 'Switch to an Investor account to message founders'}
              </span>
            ) : showNoteInput ? (
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input
                  type="text"
                  placeholder={`Write direct message to ${isFounderVisible(venture) ? venture.founder_name : 'the founder'}...`}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  style={{
                    padding: '8px 12px',
                    fontSize: '13px',
                    border: '1px solid #8a8070',
                    width: '320px',
                  }}
                />
                <button
                  onClick={handleSendRequest}
                  style={{
                    padding: '9px 16px',
                    backgroundColor: '#0f172a',
                    color: '#f5f5f7',
                    border: 'none',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <span>💬</span>
                  <span>Send & Chat →</span>
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowNoteInput(true)}
                style={{
                  padding: '10px 22px',
                  backgroundColor: '#0f172a',
                  color: '#f5f5f7',
                  border: 'none',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 2px 8px rgba(12, 24, 38, 0.2)',
                }}
              >
                <span>💬</span>
                <span>Direct Message Founder</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

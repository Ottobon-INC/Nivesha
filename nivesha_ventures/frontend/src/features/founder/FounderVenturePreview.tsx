import React, { useEffect, useState } from 'react';
import { User, VentureDetail } from '../../shared/types';
import { VenturePDPView } from '../venture/VenturePDPView';
import {
  buildOfflinePreviewProjection,
  fetchFounderVenturePreview,
  FounderPreviewMode,
} from './founderApi';
import { isLikelyConnectionError } from './founderSessionStore';

export type PreviewSectionEditTarget =
  | { kind: 'BUILDER'; step: number; label: string; isMaterial: boolean }
  | {
      kind: 'DASHBOARD_TAB';
      tab: 'SECTIONS' | 'PROFILE' | 'EVIDENCE' | 'FOUNDER_PROFILE';
      label: string;
      isMaterial: boolean;
    };

interface FounderVenturePreviewProps {
  venture: VentureDetail;
  currentUser: User;
  dbDisconnected: boolean;
  hasActiveApprovalsOrConnections: boolean;
  onBackToDashboard: () => void;
  onEditSection: (target: PreviewSectionEditTarget) => void;
}

const SECTION_EDIT_LINKS: PreviewSectionEditTarget[] = [
  { kind: 'BUILDER', step: 1, label: '01 Venture Overview', isMaterial: true },
  { kind: 'DASHBOARD_TAB', tab: 'FOUNDER_PROFILE', label: '02 Founder Profile', isMaterial: false },
  { kind: 'BUILDER', step: 2, label: '03 Market & Performance (P&L)', isMaterial: true },
  { kind: 'DASHBOARD_TAB', tab: 'PROFILE', label: '04 Financials & Balance Sheet', isMaterial: true },
  { kind: 'BUILDER', step: 5, label: '05 Capital & Allocation', isMaterial: true },
  { kind: 'BUILDER', step: 3, label: '06 Arrangement & Exit Terms', isMaterial: true },
  { kind: 'BUILDER', step: 4, label: '07 Growth Scenarios', isMaterial: true },
  { kind: 'BUILDER', step: 2, label: '08 Execution & Team', isMaterial: true },
  { kind: 'BUILDER', step: 6, label: '09 Risks & Continuity', isMaterial: true },
  { kind: 'DASHBOARD_TAB', tab: 'EVIDENCE', label: '10 Evidence & Submissions', isMaterial: true },
];

export const FounderVenturePreview: React.FC<FounderVenturePreviewProps> = ({
  venture,
  currentUser,
  dbDisconnected,
  hasActiveApprovalsOrConnections,
  onBackToDashboard,
  onEditSection,
}) => {
  const [previewMode, setPreviewMode] = useState<FounderPreviewMode>('INVESTOR_PRE_CONSENT');
  const [projectedVenture, setProjectedVenture] = useState<VentureDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const [isOfflineMirror, setIsOfflineMirror] = useState<boolean>(false);
  const [controlsOpen, setControlsOpen] = useState<boolean>(false);
  const [pendingSectionTarget, setPendingSectionTarget] = useState<PreviewSectionEditTarget | null>(
    null
  );

  useEffect(() => {
    let cancelled = false;
    const loadProjection = async () => {
      if (venture.id.startsWith('session-') || dbDisconnected) {
        if (!cancelled) {
          setProjectedVenture(buildOfflinePreviewProjection(venture, previewMode));
          setIsOfflineMirror(true);
          setLoading(false);
        }
        return;
      }
      setLoading(true);
      try {
        const remote = await fetchFounderVenturePreview(venture.id, previewMode);
        if (!cancelled) {
          setProjectedVenture(remote);
          setIsOfflineMirror(false);
          setLoading(false);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          if (isLikelyConnectionError(err)) {
            setProjectedVenture(buildOfflinePreviewProjection(venture, previewMode));
            setIsOfflineMirror(true);
            setPreviewNotice(
              'Backend unreachable — showing local in-memory preview mirror (unsaved session view).'
            );
          } else {
            setProjectedVenture(null);
            setPreviewNotice(
              `Unable to load preview projection: ${(err as Error)?.message || 'Server error'}`
            );
          }
          setLoading(false);
        }
      }
    };
    loadProjection();
    return () => {
      cancelled = true;
    };
  }, [venture, previewMode, dbDisconnected]);

  const handleTriggerEdit = (target: PreviewSectionEditTarget) => {
    if (target.isMaterial && hasActiveApprovalsOrConnections) {
      setPendingSectionTarget(target);
      return;
    }
    onEditSection(target);
  };

  const modeDescription =
    previewMode === 'INVESTOR_PRE_CONSENT'
      ? 'Investor View — Before Consent: Shows Level A discovery & authorized summary only. POST_CONSENT financials, PII (CIN/GSTIN), scenarios, cap table, and litigation details are redacted by the backend.'
      : previewMode === 'INVESTOR_POST_CONSENT'
        ? 'Founder Preview Simulation — After Approval: Simulates Level B disclosures unlocked when an Investor has mutual consent + non-stale Reviewer approval. RESTRICTED_REVIEWER items and internal reviewer notes remain hidden. No live connection or consent is created.'
        : 'Founder Full View: Displays all Founder-authorized venture intelligence while distinguishing Level A investor-visible vs Level B post-consent fields. Private Reviewer working notes and unrelated Investor records are excluded.';

  const activeModeShortLabel =
    previewMode === 'INVESTOR_PRE_CONSENT'
      ? 'Investor: Before Consent'
      : previewMode === 'INVESTOR_POST_CONSENT'
        ? 'Investor: After Approval'
        : 'Founder Full View';

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#f8fafc' }}>
      {/* Clean Minimal Preview Top Strip: Back Arrow + Compact Corner Controls Toggle */}
      <div
        style={{
          position: 'relative',
          zIndex: 950,
          backgroundColor: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          padding: '8px 20px',
        }}
      >
        <div
          style={{
            maxWidth: '1240px',
            margin: '0 auto',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <button
              type="button"
              onClick={onBackToDashboard}
              aria-label="Back to Dashboard"
              title="Back to Dashboard"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '36px',
                height: '36px',
                backgroundColor: '#f8fafc',
                color: '#0f172a',
                border: '1px solid #cbd5e1',
                borderRadius: '9999px',
                fontSize: '18px',
                lineHeight: 1,
                fontWeight: 700,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              &#8592;
            </button>
            {venture.verification_status === 'DRAFT' && (
              <span
                style={{
                  backgroundColor: '#fef3c7',
                  color: '#92400e',
                  border: '1px solid #fde68a',
                  padding: '2px 8px',
                  borderRadius: '9999px',
                  fontSize: '11px',
                  fontWeight: 600,
                }}
              >
                Draft Preview
              </span>
            )}
            {(isOfflineMirror || venture.id.startsWith('session-')) && (
              <span
                style={{
                  backgroundColor: '#fff7ed',
                  color: '#9a3412',
                  border: '1px solid #fed7aa',
                  padding: '2px 8px',
                  borderRadius: '9999px',
                  fontSize: '11px',
                  fontWeight: 600,
                }}
              >
                Unsaved Session Preview
              </span>
            )}
          </div>

          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setControlsOpen((prev) => !prev)}
              aria-expanded={controlsOpen}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                backgroundColor: controlsOpen ? '#0f172a' : '#f8fafc',
                color: controlsOpen ? '#ffffff' : '#0f172a',
                border: '1px solid #cbd5e1',
                borderRadius: '9999px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <span>{activeModeShortLabel}</span>
              <span aria-hidden="true" style={{ fontSize: '10px' }}>
                {controlsOpen ? '▲' : '▼'}
              </span>
            </button>

            {controlsOpen && (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 8px)',
                  width: 'min(520px, calc(100vw - 32px))',
                  backgroundColor: '#ffffff',
                  color: '#0f172a',
                  border: '1px solid #cbd5e1',
                  borderRadius: '12px',
                  padding: '16px',
                  boxShadow: '0 18px 40px rgba(15, 23, 42, 0.14)',
                  zIndex: 960,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f172a' }}>
                    Preview Mode · {venture.company_name}
                  </div>
                  <span
                    style={{
                      backgroundColor:
                        venture.verification_status === 'DRAFT' ? '#fef3c7' : '#eff6ff',
                      color: venture.verification_status === 'DRAFT' ? '#92400e' : '#1d4ed8',
                      border: '1px solid #dbeafe',
                      padding: '2px 8px',
                      borderRadius: '9999px',
                      fontSize: '11px',
                      fontWeight: 600,
                    }}
                  >
                    {venture.verification_status}
                  </span>
                </div>

                {/* 3 Preview Mode Switcher */}
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'INVESTOR_PRE_CONSENT', label: 'Investor View — Before Consent' },
                      {
                        id: 'INVESTOR_POST_CONSENT',
                        label: 'Investor View — After Approval (Simulation)',
                      },
                      { id: 'FOUNDER_FULL', label: 'Founder Full View' },
                    ] as const
                  ).map((m) => {
                    const active = previewMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPreviewMode(m.id)}
                        style={{
                          padding: '6px 11px',
                          borderRadius: '6px',
                          border: active ? '1px solid #2563eb' : '1px solid #cbd5e1',
                          backgroundColor: active ? '#eff6ff' : '#ffffff',
                          color: active ? '#1d4ed8' : '#334155',
                          fontSize: '12px',
                          fontWeight: active ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>

                <div style={{ fontSize: '12px', color: '#475569', lineHeight: 1.45 }}>
                  {modeDescription}
                </div>

                {previewMode === 'FOUNDER_FULL' && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      fontSize: '11.5px',
                      backgroundColor: '#f8fafc',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    <span style={{ color: '#0f172a', fontWeight: 700 }}>Visibility Legend</span>
                    <span style={{ color: '#166534' }}>
                      Level A (Pre-Consent): Overview, Stage, Sector, Capital Target, Revenue/EBITDA, High-level Risks
                    </span>
                    <span style={{ color: '#92400e' }}>
                      Level B (Post-Consent + Reviewer Approval): P&amp;L Costs/Cash Flow, Balance Sheet, Ownership %, Scenarios, Cap Table, CIN/GSTIN, Litigation Details
                    </span>
                    <span style={{ color: '#991b1b' }}>
                      Level C/D Protected: Private Reviewer Notes &amp; System Secrets Excluded
                    </span>
                  </div>
                )}

                {/* Section-Wise Edit Actions */}
                <div
                  style={{
                    borderTop: '1px solid #e2e8f0',
                    paddingTop: '10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                    Edit Details by Section
                  </span>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {SECTION_EDIT_LINKS.map((sec) => (
                      <button
                        key={sec.label}
                        type="button"
                        onClick={() => {
                          setControlsOpen(false);
                          handleTriggerEdit(sec);
                        }}
                        style={{
                          padding: '4px 9px',
                          fontSize: '11.5px',
                          backgroundColor: '#f8fafc',
                          color: '#1e293b',
                          border: '1px solid #cbd5e1',
                          borderRadius: '6px',
                          cursor: 'pointer',
                        }}
                      >
                        {sec.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {pendingSectionTarget && (
        <div
          style={{
            maxWidth: '1240px',
            margin: '16px auto 0',
            padding: '14px 18px',
            backgroundColor: '#fffbeb',
            border: '1px solid #f59e0b',
            borderRadius: '8px',
            color: '#92400e',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '13px', lineHeight: 1.5 }}>
            <strong>Material Edit Warning:</strong> Editing{' '}
            <strong>{pendingSectionTarget.label}</strong> may modify verified or investor-matched
            data. Saving material changes increments your venture version, recomputes Investor
            matches, and requires renewed Reviewer verification and facilitation approval.
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setPendingSectionTarget(null)}
              style={{
                padding: '6px 12px',
                backgroundColor: '#ffffff',
                border: '1px solid #d97706',
                color: '#92400e',
                borderRadius: '5px',
                fontSize: '12.5px',
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                const chosen = pendingSectionTarget;
                setPendingSectionTarget(null);
                onEditSection(chosen);
              }}
              style={{
                padding: '6px 14px',
                backgroundColor: '#b45309',
                border: 'none',
                color: '#ffffff',
                borderRadius: '5px',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Continue to Editor &rarr;
            </button>
          </div>
        </div>
      )}

      {previewNotice && (
        <div
          style={{
            maxWidth: '1240px',
            margin: '14px auto 0',
            padding: '10px 16px',
            backgroundColor: '#fef3c7',
            border: '1px solid #fcd34d',
            borderRadius: '6px',
            color: '#92400e',
            fontSize: '12.5px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <span>{previewNotice}</span>
          <button
            type="button"
            onClick={() => setPreviewNotice(null)}
            style={{
              border: 'none',
              background: 'transparent',
              color: '#92400e',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div style={{ padding: '80px 20px', textAlign: 'center', color: '#475569', fontSize: '14px' }}>
          Loading {previewMode.replace(/_/g, ' ').toLowerCase()} preview...
        </div>
      ) : projectedVenture ? (
        <VenturePDPView
          venture={projectedVenture}
          ventureId={projectedVenture.id}
          currentUser={currentUser}
          isPreviewMode={true}
          isPreviewSimulation={previewMode === 'INVESTOR_POST_CONSENT'}
          previewAudience={previewMode}
          onBack={onBackToDashboard}
          onRequestConnection={() =>
            setPreviewNotice(
              'Preview simulation only: Investors submit introduction requests from Investor Discovery; no connection was created.'
            )
          }
          onOpenChat={() =>
            setPreviewNotice(
              'Preview simulation only: Direct chat opens after real Investor consent, Founder consent, and Reviewer approval.'
            )
          }
          onOpenLogin={() =>
            setPreviewNotice('Already viewing as authenticated Founder in read-only preview.')
          }
        />
      ) : (
        <div style={{ maxWidth: '720px', margin: '60px auto', padding: '24px', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', textAlign: 'center' }}>
          <h3 style={{ margin: '0 0 8px', color: '#0f172a' }}>Preview Unavailable</h3>
          <p style={{ color: '#475569', fontSize: '13.5px', marginBottom: '16px' }}>
            {previewNotice || 'Could not load backend preview projection for this venture.'}
          </p>
          <button
            type="button"
            onClick={onBackToDashboard}
            style={{ padding: '8px 16px', backgroundColor: '#0f172a', color: '#ffffff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
          >
            Return to Dashboard
          </button>
        </div>
      )}
    </div>
  );
};

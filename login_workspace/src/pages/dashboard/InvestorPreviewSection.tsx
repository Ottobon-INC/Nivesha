import { useEffect, useState } from 'react';
import { SharedApprovedVentureView } from '../../components/SharedApprovedVentureView';
import { fetchVenturePreview } from '../../services/founderDashboardApi';
import type { VentureDetail } from '../../types/nivesha';
import { BadgePill, EmptyPanel } from './DashboardShared';

interface InvestorPreviewSectionProps {
  venture: VentureDetail;
  token: string;
}

type PreviewMode = 'INVESTOR_PRE_CONSENT' | 'INVESTOR_POST_CONSENT';

export function InvestorPreviewSection({ venture, token }: InvestorPreviewSectionProps) {
  const [mode, setMode] = useState<PreviewMode>('INVESTOR_PRE_CONSENT');
  const [preview, setPreview] = useState<VentureDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchVenturePreview(venture.id, mode, token)
      .then((data) => {
        if (!cancelled) {
          setPreview(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load investor preview.');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [venture.id, mode, token]);

  if (loading) {
    return (
      <div className="nv-surface">
        <p className="nv-muted">Loading canonical investor view...</p>
      </div>
    );
  }

  if (error || !preview) {
    return (
      <div className="nv-surface">
        <EmptyPanel
          title="Investor Preview Unavailable"
          message={error || 'Could not load investor preview from the backend.'}
        />
      </div>
    );
  }

  const headerControls = (
    <div className="nv-surface nv-surface-head">
      <div className="nv-inline-actions">
        <h2 className="nv-section-title" style={{ margin: 0 }}>Investor Preview</h2>
        <BadgePill label="Read-Only · No Real Actions Triggered" tone="locked" />
      </div>
      <div className="nv-mode-switch" role="group" aria-label="Investor consent preview mode">
        <button
          type="button"
          className={`nv-mode-btn ${mode === 'INVESTOR_PRE_CONSENT' ? 'is-active' : ''}`}
          onClick={() => setMode('INVESTOR_PRE_CONSENT')}
        >
          Pre-Consent
        </button>
        <button
          type="button"
          className={`nv-mode-btn ${mode === 'INVESTOR_POST_CONSENT' ? 'is-active' : ''}`}
          onClick={() => setMode('INVESTOR_POST_CONSENT')}
        >
          Post-Consent
        </button>
      </div>
    </div>
  );

  return (
    <SharedApprovedVentureView
      venture={preview}
      isAuthorized={mode === 'INVESTOR_POST_CONSENT'}
      isPreviewMode={true}
      previewHeaderSlot={headerControls}
    />
  );
}

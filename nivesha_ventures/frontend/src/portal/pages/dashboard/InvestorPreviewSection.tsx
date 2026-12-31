import { useEffect, useState } from 'react';
import { PortalVenturePage } from '../../components/PortalVenturePage';
import { fetchVenturePreview } from '../../services/founderDashboardApi';
import type { VentureDetail } from '../../types/nivesha';
import { BadgePill, EmptyPanel } from './DashboardShared';

interface InvestorPreviewSectionProps {
  venture: VentureDetail;
  token: string;
  onBack: () => void;
}

type PreviewMode = 'INVESTOR_PRE_CONSENT' | 'INVESTOR_POST_CONSENT';

export function InvestorPreviewSection({ venture, token, onBack }: InvestorPreviewSectionProps) {
  const [mode, setMode] = useState<PreviewMode>('INVESTOR_PRE_CONSENT');
  const [preview, setPreview] = useState<VentureDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPreview(null);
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
  }, [venture.id, mode, token, attempt]);

  if (loading) {
    return (
      <div className="nv-surface">
        <p className="nv-muted">Loading investor view...</p>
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
        <button type="button" className="nv-btn-primary" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </div>
    );
  }

  const headerControls = (
    <div className="nv-surface nv-surface-head">
      <div className="nv-inline-actions">
        <h2 className="nv-section-title" style={{ margin: 0 }}>Investor Preview</h2>
        <BadgePill label="Read only" tone="locked" />
      </div>
      <div className="nv-mode-switch" role="group" aria-label="Investor consent preview mode">
        <button
          type="button"
          className={`nv-mode-btn ${mode === 'INVESTOR_PRE_CONSENT' ? 'is-active' : ''}`}
          onClick={() => setMode('INVESTOR_PRE_CONSENT')}
        >
          Before approval
        </button>
        <button
          type="button"
          className={`nv-mode-btn ${mode === 'INVESTOR_POST_CONSENT' ? 'is-active' : ''}`}
          onClick={() => setMode('INVESTOR_POST_CONSENT')}
        >
          After approval
        </button>
      </div>
    </div>
  );

  return (
    <PortalVenturePage
      venture={preview}
      viewer={null}
      previewAudience={mode}
      backLabel="Back to Overview"
      onBack={onBack}
      header={headerControls}
    />
  );
}

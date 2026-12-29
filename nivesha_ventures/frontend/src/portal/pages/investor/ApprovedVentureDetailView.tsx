import { useEffect, useState } from 'react';
import { SharedApprovedVentureView } from '../../components/SharedApprovedVentureView';
import {
  fetchApprovedVentureDetail,
  requestVentureConnection,
} from '../../services/investorDashboardApi';
import type { Connection, VentureDetail } from '../../types/nivesha';
import { EmptyPanel } from '../dashboard/DashboardShared';
import { isAuthorizedInvestorConnection } from './InvestorShared';

interface ApprovedVentureDetailViewProps {
  ventureId: string;
  initialSummary?: VentureDetail | null;
  connection?: Connection | null;
  token: string;
  backLabel: string;
  onBack: () => void;
  onOpenPdp?: () => void;
  onConnectionCreated: (conn: Connection) => void;
  onOpenConversation: (connectionId: string) => void;
}

export function ApprovedVentureDetailView({
  ventureId,
  initialSummary: _initialSummary,
  connection,
  token,
  backLabel,
  onBack,
  onOpenPdp,
  onConnectionCreated,
  onOpenConversation,
}: ApprovedVentureDetailViewProps) {
  const [detail, setDetail] = useState<VentureDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setLoading(true);
    setError(null);
    fetchApprovedVentureDetail(ventureId, token)
      .then((data) => {
        if (!cancelled) {
          setDetail(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load venture details.');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    ventureId,
    token,
    connection?.status,
    connection?.investor_consent,
    connection?.founder_consent,
    connection?.reviewer_approved,
  ]);

  if (loading && !detail) {
    return (
      <div className="nv-surface">
        <p className="nv-muted">Loading venture profile...</p>
      </div>
    );
  }

  if (error && !detail) {
    return (
      <div className="nv-surface">
        <EmptyPanel
          title="Venture Details Unavailable"
          message={error}
          action={
            <button type="button" className="nv-btn-secondary" onClick={onBack}>
              {backLabel}
            </button>
          }
        />
      </div>
    );
  }

  if (!detail) return null;

  const isAuthorized = connection ? isAuthorizedInvestorConnection(connection) : false;

  const handleExpressInterest = async (note: string) => {
    const created = await requestVentureConnection(ventureId, note, token);
    onConnectionCreated(created);
  };

  return (
    <SharedApprovedVentureView
      venture={detail}
      isAuthorized={isAuthorized}
      isPreviewMode={false}
      backLabel={backLabel}
      onBack={onBack}
      onOpenPdp={onOpenPdp}
      connection={connection}
      onExpressInterest={handleExpressInterest}
      onOpenConversation={onOpenConversation}
    />
  );
}

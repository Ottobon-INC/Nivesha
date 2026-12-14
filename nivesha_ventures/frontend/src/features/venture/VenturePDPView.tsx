import React, { useState, useEffect } from 'react';
import { VentureDetail, User, UserRole, MatchCase, InvestorMandate } from '../../shared/types';
import { Api } from '../../shared/api';
import './VenturePDPView.css';
import { UniversalVenturePDP, type PreviewAudience } from './universal/components/UniversalVenturePDP';

interface VenturePDPViewProps {
  venture: VentureDetail | null;
  ventureId?: string | null;
  currentUser: User | null;
  onBack: () => void;
  onRequestConnection: (ventureId: string, note?: string) => void;
  onOpenChat?: (connectionId: string) => void;
  onOpenLogin: (role?: UserRole, isRegister?: boolean) => void;
  isPreviewMode?: boolean;
  isPreviewSimulation?: boolean;
  previewAudience?: PreviewAudience;
}

export const VenturePDPView: React.FC<VenturePDPViewProps> = ({
  venture: initialVenture,
  ventureId,
  currentUser,
  onBack,
  onRequestConnection,
  onOpenChat,
  onOpenLogin,
  isPreviewMode,
  isPreviewSimulation,
  previewAudience,
}) => {
  const [fetchedState, setFetchedState] = useState<{ id: string; venture: VentureDetail | null } | null>(null);
  const [matchState, setMatchState] = useState<{
    key: string;
    matchCase: MatchCase | null;
    mandate: InvestorMandate | null;
  } | null>(null);

  // Appointment workflow with genuine API status/error reporting
  const [appointmentModalOpen, setAppointmentModalOpen] = useState(false);
  const [appointmentTopic, setAppointmentTopic] = useState('Discuss deal structure, terms, and safeguards');
  const [appointmentDate, setAppointmentDate] = useState('');
  const [appointmentSubmitting, setAppointmentSubmitting] = useState(false);
  const [appointmentSent, setAppointmentSent] = useState(false);
  const [appointmentError, setAppointmentError] = useState<string | null>(null);

  useEffect(() => {
    if (initialVenture || !ventureId) return;
    let cancelled = false;
    Api.getVentureDetail(ventureId)
      .then((data) => {
        if (!cancelled) setFetchedState({ id: ventureId, venture: data });
      })
      .catch((err) => {
        console.error('Error fetching venture detail for PDP:', err);
        if (!cancelled) setFetchedState({ id: ventureId, venture: null });
      });
    return () => {
      cancelled = true;
    };
  }, [initialVenture, ventureId]);

  const venture = initialVenture ?? (ventureId && fetchedState?.id === ventureId ? fetchedState.venture : null);
  const loading = !initialVenture && Boolean(ventureId) && fetchedState?.id !== ventureId;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [venture?.id]);

  const matchKey =
    venture && !isPreviewMode && currentUser?.role === 'INVESTOR'
      ? `${venture.id}:${currentUser.id}`
      : null;

  // Load actual MatchCase + InvestorMandate for signed-in investors (skipped in preview mode)
  useEffect(() => {
    if (!venture || !matchKey) return;

    let cancelled = false;
    Promise.allSettled([Api.getMatchCases(), Api.getMyMandate()]).then(([mcRes, mRes]) => {
      if (cancelled) return;
      const found =
        mcRes.status === 'fulfilled'
          ? mcRes.value.find((mc) => mc.venture_id === venture.id) || null
          : null;
      const fetchedMandate = mRes.status === 'fulfilled' ? mRes.value : null;
      setMatchState({ key: matchKey, matchCase: found, mandate: fetchedMandate });
    });

    return () => {
      cancelled = true;
    };
  }, [venture, matchKey]);

  const matchCase = matchKey && matchState?.key === matchKey ? matchState.matchCase : null;
  const mandate = matchKey && matchState?.key === matchKey ? matchState.mandate : null;
  const loadingMatch = matchKey !== null && matchState?.key !== matchKey;

  if (loading) {
    return (
      <div style={{ padding: '100px 24px', textAlign: 'center', backgroundColor: 'var(--bg-primary)', minHeight: '80vh' }}>
        <h2 style={{ fontSize: '22px', color: 'var(--text-main)', marginBottom: '8px' }}>Loading opportunity details...</h2>
        <p style={{ color: 'var(--text-subtle)', fontSize: '14px' }}>Fetching submitted records and deal terms.</p>
      </div>
    );
  }

  if (!venture) {
    return (
      <div style={{ padding: '100px 24px', textAlign: 'center', backgroundColor: 'var(--bg-primary)', minHeight: '80vh' }}>
        <h2 style={{ fontSize: '22px', color: 'var(--text-main)', marginBottom: '8px' }}>Venture Not Found</h2>
        <p style={{ color: 'var(--text-subtle)', fontSize: '14px', marginBottom: '24px' }}>
          This opportunity is unavailable or has finished its funding window.
        </p>
        <button type="button" onClick={onBack} className="nv-pdp-back-btn">
          ← Back to Opportunities
        </button>
      </div>
    );
  }

  const handleOpenAppointmentWithTopic = (topic: string) => {
    if (isPreviewMode) return;
    setAppointmentError(null);
    setAppointmentSent(false);
    setAppointmentTopic(topic);
    setAppointmentModalOpen(true);
  };

  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPreviewMode) return;
    if (!currentUser) {
      onOpenLogin('INVESTOR', false);
      return;
    }
    setAppointmentSubmitting(true);
    setAppointmentError(null);
    try {
      await Api.createAppointment({
        venture_id: venture.id,
        match_case_id: matchCase?.id || undefined,
        meeting_purpose: appointmentTopic,
        preferred_times: [appointmentDate || new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10)],
      });
      setAppointmentSent(true);
      setAppointmentSubmitting(false);
      setTimeout(() => {
        setAppointmentModalOpen(false);
        setAppointmentSent(false);
      }, 2000);
    } catch (err: any) {
      setAppointmentSubmitting(false);
      setAppointmentSent(false);
      setAppointmentError(err?.message || 'Unable to submit appointment request. Please check your connection or sign in again.');
    }
  };

  return (
    <>
      <UniversalVenturePDP
        venture={venture}
        currentUser={currentUser}
        matchCase={matchCase}
        mandate={mandate}
        loadingMatch={loadingMatch}
        onBack={onBack}
        onRequestConnection={onRequestConnection}
        onOpenChat={onOpenChat}
        onOpenLogin={onOpenLogin}
        onOpenAppointmentModal={handleOpenAppointmentWithTopic}
        isPreviewMode={isPreviewMode}
        isPreviewSimulation={isPreviewSimulation}
        previewAudience={previewAudience}
      />

      {/* APPOINTMENT MODAL */}
      {appointmentModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1200,
            padding: '20px',
          }}
          onClick={() => setAppointmentModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pdp-appointment-title"
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '20px',
              maxWidth: '460px',
              width: '100%',
              padding: '26px',
              border: '1px solid rgba(15, 23, 42, 0.1)',
              boxShadow: 'var(--shadow-xl)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 id="pdp-appointment-title" style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>Book 15-Min Call</h3>
              <button type="button" onClick={() => setAppointmentModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer', color: 'var(--text-subtle)' }}>
                ✕
              </button>
            </div>
            {appointmentSent ? (
              <div style={{ padding: '24px 0', textAlign: 'center' }}>
                <div style={{ fontSize: '36px', color: 'var(--accent-green)', marginBottom: '8px' }}>✓</div>
                <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--accent-green)' }}>Call Request Confirmed!</div>
              </div>
            ) : (
              <form onSubmit={handleBookAppointment}>
                {appointmentError && (
                  <div role="alert" style={{ padding: '9px 12px', marginBottom: '12px', borderRadius: '10px', backgroundColor: '#fef2f2', border: '1px solid rgba(220,38,38,0.25)', fontSize: '12.5px', color: '#991b1b' }}>
                    {appointmentError}
                  </div>
                )}
                <div style={{ marginBottom: '12px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-main)', marginBottom: '5px' }}>What would you like to discuss?</label>
                  <input
                    type="text"
                    value={appointmentTopic}
                    onChange={(e) => setAppointmentTopic(e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', fontSize: '13.5px', border: '1px solid rgba(15, 23, 42, 0.14)', backgroundColor: 'var(--bg-primary)', borderRadius: '10px' }}
                  />
                </div>
                <div style={{ marginBottom: '18px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-main)', marginBottom: '5px' }}>Preferred Date</label>
                  <input
                    type="date"
                    value={appointmentDate}
                    onChange={(e) => setAppointmentDate(e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', fontSize: '13.5px', border: '1px solid rgba(15, 23, 42, 0.14)', backgroundColor: 'var(--bg-primary)', borderRadius: '10px' }}
                  />
                </div>
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                  <button type="button" onClick={() => setAppointmentModalOpen(false)} className="nv-pdp-secondary-btn" style={{ width: 'auto' }}>Cancel</button>
                  <button type="submit" disabled={appointmentSubmitting} className="nv-pdp-blue-btn" style={{ width: 'auto' }}>
                    {appointmentSubmitting ? 'Sending...' : 'Send Call Request'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
};

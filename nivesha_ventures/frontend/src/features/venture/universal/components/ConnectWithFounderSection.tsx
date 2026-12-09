import React, { useMemo, useState } from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { User } from '../../../../shared/types';
import type {
  ConnectWithFounderData,
  MyMoneySimulationOutput,
  UniversalSectionEnvelope,
} from '../universalTypes';
import { SectionHeader } from './SectionPrimitives';

interface ConnectWithFounderSectionProps {
  section: UniversalSectionEnvelope<ConnectWithFounderData>;
  myMoney: MyMoneySimulationOutput;
  ventureId: string;
  companyName: string;
  founderName: string;
  currentUser: User | null;
  selectedUnits: number;
  selectedAmountINR: number | null;
  selectedCapital: number | null;
  missingInformation: string[];
  diligenceQuestions?: string[];
  onSelectUnits: (units: number) => void;
  onSelectAmountINR: (amountINR: number) => void;
  onRequestConnection: (ventureId: string, note?: string) => void;
  onOpenChat?: (connectionId: string) => void;
  onOpenLogin: () => void;
  onOpenAppointmentModal: (suggestedTopic: string) => void;
  isPreviewMode?: boolean;
}

export const ConnectWithFounderSection: React.FC<ConnectWithFounderSectionProps> = ({
  section,
  myMoney,
  ventureId,
  companyName,
  founderName,
  currentUser,
  selectedUnits,
  selectedAmountINR,
  selectedCapital,
  missingInformation,
  diligenceQuestions = [],
  onSelectUnits,
  onSelectAmountINR,
  onRequestConnection,
  onOpenChat,
  onOpenLogin,
  onOpenAppointmentModal,
  isPreviewMode = false,
}) => {
  const [questionIdx, setQuestionIdx] = useState(0);
  const [manualNote, setManualNote] = useState('');
  const [editedManually, setEditedManually] = useState(false);

  const { data, status, provenance } = section;
  const { bounds } = myMoney;

  const promptItems = useMemo(() => {
    if (data.clarificationItems.length > 0) {
      return data.clarificationItems.map((qa, idx) => ({
        id: qa.id || `qa-${idx}`,
        short: qa.category ? qa.category.replace(/_/g, ' ') : `Question ${idx + 1}`,
        sub: qa.status === 'ANSWERED' ? 'Answered by founder' : 'Open diligence question',
        question: qa.question,
        founderResponse: qa.founder_response ?? null,
        status: qa.status || 'PENDING_FOUNDER',
      }));
    }
    if (diligenceQuestions.length > 0) {
      return diligenceQuestions.map((q, idx) => ({
        id: `ddq-${idx}`,
        short: `Diligence Q${idx + 1}`,
        sub: 'Platform diligence prompt',
        question: q,
        founderResponse: null,
        status: 'PENDING_FOUNDER',
      }));
    }
    const basePrompts = [
      {
        id: 'p-terms',
        short: 'Payout & Terms',
        sub: 'Confirm waterfall & schedule',
        question: 'Can you share the definitive payout priority and contractual terms before commitment?',
        founderResponse: null,
        status: 'PENDING_FOUNDER',
      },
      {
        id: 'p-safeguards',
        short: 'Safeguards & Escrow',
        sub: 'Collection & monitoring controls',
        question: `What escrow, collateral, or reporting safeguards apply${missingInformation[0] ? ` (including ${missingInformation[0]})` : ''}?`,
        founderResponse: null,
        status: 'PENDING_FOUNDER',
      },
    ];
    return basePrompts;
  }, [data.clarificationItems, diligenceQuestions, missingInformation]);

  const ticketPresets = useMemo(() => {
    if (bounds.unitPriceINR && bounds.totalUnits) {
      return [1, 2, 4, 8]
        .filter((u) => u <= bounds.totalUnits!)
        .map((u) => ({
          key: `u-${u}`,
          label: formatINR(u * bounds.unitPriceINR!),
          active: selectedUnits === u,
          onSelect: () => {
            onSelectUnits(u);
            onSelectAmountINR(u * bounds.unitPriceINR!);
            setEditedManually(false);
          },
        }));
    }
    if (bounds.minINR && bounds.maxINR && bounds.maxINR > bounds.minINR) {
      const mid = Math.round((bounds.minINR + bounds.maxINR) / 2);
      return [bounds.minINR, mid, bounds.maxINR].map((amt, i) => ({
        key: `amt-${i}`,
        label: formatINR(amt),
        active: selectedAmountINR === amt,
        onSelect: () => {
          onSelectAmountINR(amt);
          setEditedManually(false);
        },
      }));
    }
    return [];
  }, [bounds.unitPriceINR, bounds.totalUnits, bounds.minINR, bounds.maxINR, selectedUnits, selectedAmountINR, onSelectUnits, onSelectAmountINR]);

  const activeCapLabel = selectedCapital
    ? formatINR(selectedCapital)
    : bounds.capitalTargetINR
      ? formatINR(bounds.capitalTargetINR)
      : 'this venture';

  const activePrompt = promptItems[questionIdx] || promptItems[0];
  const defaultNote = `Hi ${founderName}, I am evaluating a potential ${activeCapLabel} participation in ${companyName}. Could you clarify: ${activePrompt?.question || ''}`;
  const effectiveNote = editedManually ? manualNote : defaultNote;

  return (
    <section id="sec-act" className="nv-story-band nv-band-mist">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Connect with Founder & Clarifications"
          title={`Clarify Open Terms With ${founderName}`}
          subtitle={
            selectedCapital
              ? `Your enquiry includes your selected exploration amount (${activeCapLabel}). Sending a question does not commit funds.`
              : 'Review open clarifications or send an enquiry directly to the founder without committing funds.'
          }
          status={status}
          provenance={provenance}
        />

        <div className="nv-action-split">
          <div>
            <div className="nv-concern-grid" role="group" aria-label="Select priority question">
              {promptItems.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={questionIdx === idx}
                  onClick={() => {
                    setQuestionIdx(idx);
                    setEditedManually(false);
                  }}
                  className={`nv-z4-concern-chip ${questionIdx === idx ? 'active' : ''}`}
                >
                  <strong>{item.short}</strong>
                  <span>{item.sub}</span>
                </button>
              ))}
            </div>

            {activePrompt && (
              <div className="nv-z4-selected-q" style={{ marginTop: '10px' }}>
                <span>Focused Question:</span> {activePrompt.question}
              </div>
            )}

            {data.clarificationItems.length > 0 && (
              <div className="nv-univ-qa-list">
                {data.clarificationItems.map((qa) => (
                  <div key={qa.id} className="nv-univ-qa-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '13px', color: 'var(--text-main)' }}>{qa.question}</strong>
                      <span className={`nv-status-pill ${qa.status === 'ANSWERED' ? 'verified' : 'partial'}`}>
                        {qa.status || 'PENDING'}
                      </span>
                    </div>
                    {qa.founder_response && (
                      <p style={{ margin: '6px 0 0 0', fontSize: '12.5px', color: 'var(--text-muted)' }}>
                        <strong>Founder Response:</strong> {qa.founder_response}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div id="nv-univ-enquiry-panel" className="nv-composer-card" style={{ background: '#ffffff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
              <strong style={{ fontSize: '14.5px', color: 'var(--text-main)' }}>
                Direct Enquiry to {founderName}
              </strong>
              <span style={{ fontSize: '11.5px', color: 'var(--text-subtle)' }}>
                {isPreviewMode ? 'Disabled in Preview Mode' : 'No funds committed'}
              </span>
            </div>

            {ticketPresets.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
                {ticketPresets.map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={preset.onSelect}
                    className={`nv-film-choice-chip ${preset.active ? 'active' : ''}`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            <textarea
              rows={4}
              value={effectiveNote}
              disabled={isPreviewMode}
              onChange={(e) => {
                setManualNote(e.target.value);
                setEditedManually(true);
              }}
              aria-label={`Clarification message to ${founderName}`}
              className="nv-composer-textarea"
            />

            <div className="nv-z4-cta-row">
              <button
                type="button"
                disabled={isPreviewMode}
                onClick={() => {
                  if (isPreviewMode) return;
                  if (!currentUser) {
                    onOpenLogin();
                    return;
                  }
                  onRequestConnection(ventureId, effectiveNote);
                }}
                className="nv-pdp-blue-btn"
              >
                <span>
                  {data.canMessageDirectly
                    ? 'Send Question & Open Chat →'
                    : 'Send Clarification Question →'}
                </span>
              </button>

              {data.canMessageDirectly && onOpenChat && data.connectionId ? (
                <button
                  type="button"
                  disabled={isPreviewMode}
                  onClick={() => {
                    if (isPreviewMode) return;
                    onOpenChat(data.connectionId!);
                  }}
                  className="nv-pdp-secondary-btn"
                  style={{ width: 'auto' }}
                >
                  <span>Open Direct Chat</span>
                </button>
              ) : null}

              <button
                type="button"
                disabled={isPreviewMode}
                onClick={() => {
                  if (isPreviewMode) return;
                  onOpenAppointmentModal(
                    `Review ${activeCapLabel} participation: ${activePrompt?.short || 'terms & safeguards'}`
                  );
                }}
                className="nv-pdp-secondary-btn"
                style={{ width: 'auto' }}
              >
                <span>Book 15-Min Call</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

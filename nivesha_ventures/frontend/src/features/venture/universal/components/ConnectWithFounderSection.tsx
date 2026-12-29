import React, { useMemo, useState } from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { User } from '../../../../shared/types';
import type {
  ConnectWithFounderData,
  MyMoneySimulationOutput,
  UniversalSectionEnvelope,
} from '../universalTypes';
import { getSelectableParticipationOptions, runPreviewSafeAction } from '../universalSelection';
import { SectionHeader } from './SectionPrimitives';

interface ConnectWithFounderSectionProps {
  section: UniversalSectionEnvelope<ConnectWithFounderData>;
  myMoney: MyMoneySimulationOutput;
  ventureId: string;
  companyName: string;
  founderName: string;
  currentUser: User | null;
  selectedUnits: number | null;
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

  const participationOptions = useMemo(
    () => getSelectableParticipationOptions(bounds, myMoney.calculationEnabled),
    [bounds, myMoney.calculationEnabled]
  );

  const ticketPresets = useMemo(
    () =>
      participationOptions.map((opt) => ({
        key: opt.key,
        label: opt.label,
        active:
          opt.kind === 'UNIT'
            ? selectedUnits === opt.units
            : selectedCapital === opt.amountINR,
        onSelect: () => {
          if (opt.kind === 'UNIT' && opt.units !== null) {
            onSelectUnits(opt.units);
          } else {
            onSelectAmountINR(opt.amountINR);
          }
          setEditedManually(false);
        },
      })),
    [participationOptions, selectedUnits, selectedCapital, onSelectUnits, onSelectAmountINR]
  );

  const activeSelectionLabel =
    myMoney.calculationEnabled && selectedCapital !== null ? formatINR(selectedCapital) : null;

  const activePrompt = promptItems[questionIdx] || promptItems[0];
  const greeting = founderName === 'the Founder' ? 'Hello' : `Hi ${founderName}`;
  const defaultNote = activeSelectionLabel
    ? `${greeting}, I am evaluating a potential ${activeSelectionLabel} participation in ${companyName}. Could you clarify: ${activePrompt?.question || ''}`
    : `${greeting}, I'm exploring ${companyName} and would like to clarify: ${activePrompt?.question || ''}`;
  const effectiveNote = editedManually ? manualNote : defaultNote;

  return (
    <section id="sec-act" className="nv-story-band nv-band-mist">
      <div className="nv-univ-wrap">
        <SectionHeader
          kicker="Connect with Founder & Clarifications"
          title={`Clarify Open Terms With ${founderName}`}
          subtitle={
            activeSelectionLabel
              ? `Your enquiry includes your selected exploration amount (${activeSelectionLabel}). Sending a question does not commit funds.`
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
                  runPreviewSafeAction(isPreviewMode, () => {
                    if (!currentUser) {
                      onOpenLogin();
                      return;
                    }
                    onRequestConnection(ventureId, effectiveNote);
                  });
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
                    runPreviewSafeAction(isPreviewMode, () => {
                      onOpenChat(data.connectionId!);
                    });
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
                  runPreviewSafeAction(isPreviewMode, () => {
                    onOpenAppointmentModal(
                      activeSelectionLabel
                        ? `Review ${activeSelectionLabel} participation: ${activePrompt?.short || 'terms & safeguards'}`
                        : `Discuss ${companyName}: ${activePrompt?.short || 'terms & safeguards'}`
                    );
                  });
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

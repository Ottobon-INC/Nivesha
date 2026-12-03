import React from 'react';
import { formatINR } from '../../../shared/formatters';
import { ApplicabilityStatus, ConfidentialityLevel } from '../founderIntelligence';

interface FounderMoneyInputProps {
  label: string;
  value: number | string | null;
  status: ApplicabilityStatus;
  naReason?: string | null;
  onChangeValue: (nextValue: number | null) => void;
  onChangeStatus: (nextStatus: ApplicabilityStatus) => void;
  onChangeNaReason?: (reason: string) => void;
  allowNotApplicable?: boolean;
  allowNegative?: boolean;
  whyInvestorsAsk?: string;
  confidentiality?: ConfidentialityLevel;
  placeholder?: string;
}

const CONFIDENTIALITY_LABELS: Record<ConfidentialityLevel, string> = {
  PUBLIC_SUMMARY: 'Public Summary',
  AUTHORIZED_INVESTOR: 'Authorized Investors Only',
  POST_CONSENT: 'Locked Until Mutual Consent',
  RESTRICTED_REVIEWER: 'Nivesha Reviewer Only',
};

/**
 * Founder-friendly INR input preserving genuine null/NOT_AVAILABLE vs 0 vs NOT_APPLICABLE.
 */
export const FounderMoneyInput: React.FC<FounderMoneyInputProps> = ({
  label,
  value,
  status,
  naReason,
  onChangeValue,
  onChangeStatus,
  onChangeNaReason,
  allowNotApplicable = false,
  allowNegative = false,
  whyInvestorsAsk,
  confidentiality = 'AUTHORIZED_INVESTOR',
  placeholder = 'Enter INR amount (leaves blank if unavailable)',
}) => {
  const numericVal =
    value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value))
      ? Number(value)
      : null;
  const formattedPreview =
    status === 'PROVIDED' && numericVal !== null
      ? formatINR(numericVal)
      : status === 'NOT_AVAILABLE'
      ? 'Marked: Record Not Available Yet'
      : status === 'NOT_APPLICABLE'
      ? 'Marked: Not Applicable (with reason)'
      : 'Unfilled';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <label style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{label}</label>
        <span
          style={{
            fontSize: '11px',
            padding: '2px 8px',
            borderRadius: '4px',
            backgroundColor: confidentiality === 'POST_CONSENT' ? '#fef3c7' : '#f1f5f9',
            color: confidentiality === 'POST_CONSENT' ? '#92400e' : '#475569',
            fontWeight: 600,
          }}
        >
          {CONFIDENTIALITY_LABELS[confidentiality]}
        </span>
      </div>

      {whyInvestorsAsk && (
        <div style={{ fontSize: '12px', color: '#4c5262', lineHeight: 1.4 }}>{whyInvestorsAsk}</div>
      )}

      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          type="number"
          min={allowNegative ? undefined : 0}
          disabled={status !== 'PROVIDED'}
          value={status === 'PROVIDED' && numericVal !== null ? String(numericVal) : ''}
          placeholder={placeholder}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === '') {
              onChangeValue(null);
              return;
            }
            const parsed = Number(raw);
            if (!Number.isNaN(parsed)) {
              onChangeValue(parsed);
            }
          }}
          style={{
            flex: 1,
            minWidth: '180px',
            padding: '9px 12px',
            border: '1px solid #8a8070',
            backgroundColor: status === 'PROVIDED' ? '#ffffff' : '#f8fafc',
            fontSize: '13.5px',
          }}
        />

        <div style={{ display: 'flex', gap: '4px' }}>
          <button
            type="button"
            onClick={() => onChangeStatus('PROVIDED')}
            style={{
              padding: '6px 10px',
              fontSize: '11px',
              fontWeight: 600,
              border: '1px solid #cbd5e1',
              backgroundColor: status === 'PROVIDED' ? '#0f172a' : '#ffffff',
              color: status === 'PROVIDED' ? '#ffffff' : '#475569',
              cursor: 'pointer',
            }}
          >
            Enter ₹
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeValue(null);
              onChangeStatus('NOT_AVAILABLE');
            }}
            style={{
              padding: '6px 10px',
              fontSize: '11px',
              fontWeight: 600,
              border: '1px solid #cbd5e1',
              backgroundColor: status === 'NOT_AVAILABLE' ? '#b45309' : '#ffffff',
              color: status === 'NOT_AVAILABLE' ? '#ffffff' : '#475569',
              cursor: 'pointer',
            }}
          >
            Unavailable
          </button>
          {allowNotApplicable && (
            <button
              type="button"
              onClick={() => {
                onChangeValue(null);
                onChangeStatus('NOT_APPLICABLE');
              }}
              style={{
                padding: '6px 10px',
                fontSize: '11px',
                fontWeight: 600,
                border: '1px solid #cbd5e1',
                backgroundColor: status === 'NOT_APPLICABLE' ? '#475569' : '#ffffff',
                color: status === 'NOT_APPLICABLE' ? '#ffffff' : '#475569',
                cursor: 'pointer',
              }}
            >
              N/A
            </button>
          )}
        </div>
      </div>

      {status === 'NOT_APPLICABLE' && onChangeNaReason && (
        <input
          type="text"
          value={naReason || ''}
          onChange={(e) => onChangeNaReason(e.target.value)}
          placeholder="Explain why this does not apply (minimum 10 characters)..."
          style={{
            padding: '8px 10px',
            border: '1px solid #cbd5e1',
            backgroundColor: '#f8fafc',
            fontSize: '12.5px',
          }}
        />
      )}

      <div style={{ fontSize: '11.5px', color: '#0066cc' }}>{formattedPreview}</div>
    </div>
  );
};

import { FormEvent, Fragment, useState } from 'react';
import { createInvestorAppointment } from '../../services/investorDashboardApi';
import type { AppointmentRequest, Connection, MatchCase, VentureDetail } from '../../types/nivesha';
import { formatDateShort } from '../../utils/formatters';
import { BadgePill, EmptyPanel, KeyValueRows } from '../dashboard/DashboardShared';
import { deduplicateMatchCasesByVenture, isAuthorizedInvestorConnection } from './InvestorShared';

interface InvestorMeetingsSectionProps {
  appointments: AppointmentRequest[];
  matches: MatchCase[];
  ventures: VentureDetail[];
  connections?: Connection[];
  token: string;
  focusedMeetingId?: string | null;
  onClearFocus?: () => void;
  onViewVenture: (ventureId: string) => void;
  onAppointmentCreated: (created: AppointmentRequest, matchCaseId: string) => void;
}

export function InvestorMeetingsSection({
  appointments,
  matches,
  ventures,
  connections = [],
  token,
  focusedMeetingId,
  onClearFocus,
  onViewVenture,
  onAppointmentCreated,
}: InvestorMeetingsSectionProps) {
  const [requestOpen, setRequestOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(focusedMeetingId || null);

  const openVentureIds = new Set(
    appointments.filter((a) => a.status === 'REQUESTED').map((a) => a.venture_id),
  );
  const { byVentureId } = deduplicateMatchCasesByVenture(matches);
  const eligibleMatches = Array.from(byVentureId.values()).filter((m) => {
    if (m.outcome !== 'POTENTIALLY_SUITABLE') return false;
    if (m.review_stage !== 'APPROVED_FOR_FACILITATION') return false;
    if (openVentureIds.has(m.venture_id)) return false;
    const venture = ventures.find((v) => v.id === m.venture_id);
    if (venture && m.venture_version !== venture.version) return false;
    return true;
  });

  const [selectedMatchId, setSelectedMatchId] = useState(eligibleMatches[0]?.id || '');
  const [purpose, setPurpose] = useState('Diligence & Alignment Discussion');
  const [preferredSlot, setPreferredSlot] = useState('Thursday 3:00 PM IST');
  const [sharingScope, setSharingScope] = useState('Financial terms and diligence walkthrough');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const visibleAppointments = focusedMeetingId
    ? appointments.filter((a) => a.id === focusedMeetingId)
    : appointments;

  const handleRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const match = eligibleMatches.find(
      (m) => m.id === (selectedMatchId || eligibleMatches[0]?.id),
    );
    if (!match || !purpose.trim() || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const created = await createInvestorAppointment(
        {
          venture_id: match.venture_id,
          match_case_id: match.id,
          meeting_purpose: purpose.trim(),
          sharing_scope: sharingScope.trim() || undefined,
          preferred_times: preferredSlot.trim()
            ? preferredSlot
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            : undefined,
          notes: notes.trim() || undefined,
        },
        token,
      );
      onAppointmentCreated(created, match.id);
      setExpandedId(created.id);
      setRequestOpen(false);
      setNotes('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to request meeting.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="nv-stack">
      <section className="nv-surface">
        <div className="nv-surface-head">
          <div className="nv-inline-actions">
            {focusedMeetingId && onClearFocus && (
              <button type="button" className="nv-link-btn" onClick={onClearFocus}>
                Show all ({appointments.length})
              </button>
            )}
          </div>
          <button
            type="button"
            className="nv-btn-primary"
            onClick={() => {
              setSelectedMatchId((prev) => prev || eligibleMatches[0]?.id || '');
              setRequestOpen((v) => !v);
              setErrorMsg(null);
            }}
          >
            {requestOpen ? 'Cancel' : 'Request Meeting'}
          </button>
        </div>

        {requestOpen && (
          <div className="nv-meeting-block" style={{ marginBottom: 16 }}>
            {eligibleMatches.length === 0 ? (
              <p className="nv-muted">
                No matched ventures currently hold facilitation approval for new scheduling.
              </p>
            ) : (
              <form onSubmit={handleRequestSubmit} className="nv-pref-form">
                <div className="nv-pref-grid">
                  <div className="field-group">
                    <label className="field-label" htmlFor="mtg-match">Venture</label>
                    <select
                      id="mtg-match"
                      className="field-input"
                      value={selectedMatchId || eligibleMatches[0]?.id}
                      onChange={(e) => setSelectedMatchId(e.target.value)}
                    >
                      {eligibleMatches.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.venture_name || m.venture_id}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="mtg-slot">
                      Proposed Dates & Times (comma-separated)
                    </label>
                    <input
                      id="mtg-slot"
                      type="text"
                      className="field-input"
                      value={preferredSlot}
                      onChange={(e) => setPreferredSlot(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="mtg-purpose">Meeting Purpose</label>
                    <input
                      id="mtg-purpose"
                      type="text"
                      className="field-input"
                      value={purpose}
                      onChange={(e) => setPurpose(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="mtg-scope">Sharing Scope</label>
                    <input
                      id="mtg-scope"
                      type="text"
                      className="field-input"
                      value={sharingScope}
                      onChange={(e) => setSharingScope(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="mtg-notes">Notes (Optional)</label>
                  <input
                    id="mtg-notes"
                    type="text"
                    className="field-input"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
                {errorMsg && <div className="status-banner status-banner--error">{errorMsg}</div>}
                <button
                  type="submit"
                  className="nv-btn-primary"
                  disabled={submitting}
                  style={{ alignSelf: 'flex-start' }}
                >
                  {submitting ? 'Submitting...' : 'Submit Request'}
                </button>
              </form>
            )}
          </div>
        )}

        {visibleAppointments.length === 0 ? (
          <EmptyPanel
            title="No meetings scheduled"
            message="Pending and confirmed introduction discussions appear here."
          />
        ) : (
          <table className="nv-table">
            <thead>
              <tr>
                <th>Venture</th>
                <th>Founder</th>
                <th>Date & Time</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visibleAppointments.map((appt) => {
                const tone =
                  appt.status === 'CONFIRMED_SIMULATED'
                    ? 'verified'
                    : appt.status === 'DECLINED'
                    ? 'risk'
                    : 'partial';
                const statusLabel =
                  appt.status === 'CONFIRMED_SIMULATED'
                    ? 'Upcoming'
                    : appt.status === 'DECLINED'
                    ? 'Cancelled'
                    : 'Pending Confirmation';
                const isExpanded = expandedId === appt.id;
                const connForVenture = connections.find((c) => c.venture_id === appt.venture_id);
                const participantLabel =
                  connForVenture && isAuthorizedInvestorConnection(connForVenture)
                    ? appt.founder_name || 'Founder'
                    : 'Disclosed post-consent';

                return (
                  <Fragment key={appt.id}>
                    <tr>
                      <td>
                        <strong>{appt.venture_name || appt.venture_id}</strong>
                      </td>
                      <td>{participantLabel}</td>
                      <td>
                        {appt.preferred_times?.length
                          ? appt.preferred_times.join(', ')
                          : formatDateShort(appt.created_at)}
                      </td>
                      <td><BadgePill label={statusLabel} tone={tone} /></td>
                      <td>
                        <div className="nv-inline-actions">
                          <button
                            type="button"
                            className="nv-link-btn"
                            onClick={() => setExpandedId(isExpanded ? null : appt.id)}
                          >
                            {isExpanded ? 'Hide Details' : 'Details'}
                          </button>
                          <button
                            type="button"
                            className="nv-link-btn"
                            onClick={() => onViewVenture(appt.venture_id)}
                          >
                            View Venture
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan={5} style={{ background: '#faf8f5' }}>
                          <KeyValueRows
                            rows={[
                              {
                                label: 'Associated Venture',
                                value: appt.venture_name || appt.venture_id,
                              },
                              {
                                label: 'Other Participant',
                                value: participantLabel,
                              },
                              { label: 'Meeting Purpose', value: appt.meeting_purpose },
                              {
                                label: 'Proposed Meeting Times',
                                value: appt.preferred_times?.length
                                  ? appt.preferred_times.join(', ')
                                  : 'Pending',
                              },
                              {
                                label: 'Confirmed Meeting Time',
                                value:
                                  appt.status === 'CONFIRMED_SIMULATED'
                                    ? appt.preferred_times?.[0] ||
                                      'Confirmed by Nivesha Review Desk'
                                    : appt.status === 'DECLINED'
                                    ? 'Not scheduled (Declined)'
                                    : 'Pending reviewer confirmation',
                              },
                              { label: 'Sharing Scope', value: appt.sharing_scope },
                              ...(appt.notes ? [{ label: 'Notes', value: appt.notes }] : []),
                            ]}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

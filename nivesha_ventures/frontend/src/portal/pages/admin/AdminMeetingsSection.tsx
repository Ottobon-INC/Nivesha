import { FormEvent, useState } from 'react';
import { updateAdminAppointmentStatus } from '../../services/adminDashboardApi';
import type { DiscoveryMeetingRecord } from '../../types/admin';
import type { AppointmentRequest, VentureDetail } from '../../types/nivesha';
import { BadgePill, EmptyPanel } from '../dashboard/DashboardShared';
import { plainStatus } from '../../utils/formatters';

interface AdminMeetingsSectionProps {
  discoveryMeetings: DiscoveryMeetingRecord[];
  appointments: AppointmentRequest[];
  ventures: VentureDetail[];
  token: string;
  onSaveDiscoveryMeetings: (next: DiscoveryMeetingRecord[]) => void;
  onAppointmentUpdated: (updated: AppointmentRequest) => void;
  onAttachTranscriptToVenture: (ventureId: string, transcriptText: string, meetingTitle: string) => void;
}

export function AdminMeetingsSection({
  discoveryMeetings,
  appointments,
  ventures,
  token,
  onSaveDiscoveryMeetings,
  onAppointmentUpdated,
  onAttachTranscriptToVenture,
}: AdminMeetingsSectionProps) {
  const [adding, setAdding] = useState(false);
  const [meetingKind, setMeetingKind] = useState<'DISCOVERY' | 'FOLLOW_UP'>('DISCOVERY');
  const [ventureId, setVentureId] = useState(ventures[0]?.id || '');
  const [purpose, setPurpose] = useState('Initial Founder Discovery Call');
  const [scheduledAt, setScheduledAt] = useState('Tomorrow 11:00 AM IST');
  const [meetingLink, setMeetingLink] = useState('');
  const [notes, setNotes] = useState('');

  const [transcriptTargetId, setTranscriptTargetId] = useState<string | null>(null);
  const [transcriptInput, setTranscriptInput] = useState('');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCreateDiscovery = (ev: FormEvent) => {
    ev.preventDefault();
    const v = ventures.find((item) => item.id === ventureId);
    const rec: DiscoveryMeetingRecord = {
      id: `dm-${Date.now()}`,
      meetingKind,
      ventureId: v?.id || null,
      ventureName: v?.company_name || 'Prospective Venture',
      founderName: v?.founder_name || 'Founder',
      participants: `Nivesha Team, ${v?.founder_name || 'Founder'}`,
      purpose: purpose.trim(),
      scheduledAt: scheduledAt.trim(),
      status: 'Scheduled',
      notes: notes.trim(),
      meetingLink: meetingLink.trim() || undefined,
    };
    onSaveDiscoveryMeetings([rec, ...discoveryMeetings]);
    setAdding(false);
    setNotes('');
  };

  const handleAttachTranscript = (m: DiscoveryMeetingRecord) => {
    if (!m.ventureId || !transcriptInput.trim()) return;
    onAttachTranscriptToVenture(m.ventureId, transcriptInput.trim(), `${m.ventureName} ${m.meetingKind} Transcript`);
    onSaveDiscoveryMeetings(
      discoveryMeetings.map((item) =>
        item.id === m.id ? { ...item, status: 'Completed', notes: `${item.notes ? item.notes + ' | ' : ''}Transcript attached to Copilot` } : item,
      ),
    );
    setTranscriptTargetId(null);
    setTranscriptInput('');
  };

  const handleAppointmentStatus = async (apptId: string, status: string) => {
    setBusyId(apptId);
    setFeedback(null);
    setError(null);
    try {
      const updated = await updateAdminAppointmentStatus(apptId, status, token);
      onAppointmentUpdated(updated);
      setFeedback(`Meeting updated: ${plainStatus(updated.status).toLowerCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update appointment status.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="nv-stack">
      {feedback && <div className="status-banner status-banner--success">{feedback}</div>}
      {error && <div className="status-banner status-banner--error">{error}</div>}

      {/* Founder Discovery & Follow-Up Meetings (Separate from Investor Facilitation) */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <div>
            <h2 className="nv-section-title" style={{ margin: 0 }}>
              Founder Discovery &amp; Follow-Up Meetings ({discoveryMeetings.length})
            </h2>
            <span className="nv-muted">
              Separate from Investor Facilitation · Attach meeting transcripts directly to a venture for Copilot extraction
            </span>
          </div>
          <button type="button" className="nv-btn-primary" onClick={() => setAdding((v) => !v)}>
            {adding ? 'Cancel' : '+ Schedule Discovery Meeting'}
          </button>
        </div>

        {adding && (
          <form className="nv-form-grid" style={{ marginBottom: 16 }} onSubmit={handleCreateDiscovery}>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>Meeting Type</span>
                <select
                  className="field-input"
                  value={meetingKind}
                  onChange={(e) => setMeetingKind(e.target.value as 'DISCOVERY' | 'FOLLOW_UP')}
                >
                  <option value="DISCOVERY">Founder Discovery Meeting</option>
                  <option value="FOLLOW_UP">Follow-Up Clarification</option>
                </select>
              </label>
              <label className="nv-field">
                <span>Associated Venture</span>
                <select
                  className="field-input"
                  value={ventureId}
                  onChange={(e) => setVentureId(e.target.value)}
                >
                  {ventures.map((v) => (
                    <option key={v.id} value={v.id}>{v.company_name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>Purpose</span>
                <input className="field-input" value={purpose} onChange={(e) => setPurpose(e.target.value)} required />
              </label>
              <label className="nv-field">
                <span>Date &amp; Time</span>
                <input className="field-input" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} required />
              </label>
            </div>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>Meeting Link (Optional)</span>
                <input className="field-input" value={meetingLink} onChange={(e) => setMeetingLink(e.target.value)} placeholder="https://meet.google.com/..." />
              </label>
              <label className="nv-field">
                <span>Notes</span>
                <input className="field-input" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
            </div>
            <div>
              <button type="submit" className="nv-btn-primary">Save Discovery Meeting</button>
            </div>
          </form>
        )}

        {discoveryMeetings.length === 0 ? (
          <EmptyPanel
            title="No discovery meetings scheduled"
            message="Schedule discovery calls from here or from Founder Enquiries."
          />
        ) : (
          <table className="nv-table">
            <thead>
              <tr>
                <th>Participants &amp; Venture</th>
                <th>Purpose</th>
                <th>Date &amp; Time</th>
                <th>Status</th>
                <th>Transcript / Actions</th>
              </tr>
            </thead>
            <tbody>
              {discoveryMeetings.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.ventureName}</strong>
                    <div className="nv-muted">{m.participants}</div>
                  </td>
                  <td>
                    {m.purpose}
                    {m.meetingLink && <div className="nv-muted">{m.meetingLink}</div>}
                  </td>
                  <td>{m.scheduledAt}</td>
                  <td><BadgePill label={m.status} tone={m.status === 'Completed' ? 'verified' : 'partial'} /></td>
                  <td>
                    <div className="nv-inline-actions" style={{ flexWrap: 'wrap' }}>
                      {m.ventureId && (
                        <button
                          type="button"
                          className="nv-link-btn"
                          onClick={() => setTranscriptTargetId(transcriptTargetId === m.id ? null : m.id)}
                        >
                          Attach Transcript
                        </button>
                      )}
                      {m.status === 'Scheduled' && (
                        <button
                          type="button"
                          className="nv-link-btn"
                          onClick={() =>
                            onSaveDiscoveryMeetings(
                              discoveryMeetings.map((item) =>
                                item.id === m.id ? { ...item, status: 'Completed' } : item,
                              ),
                            )
                          }
                        >
                          Mark Completed
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {transcriptTargetId && (() => {
          const target = discoveryMeetings.find((m) => m.id === transcriptTargetId);
          if (!target) return null;
          return (
            <div className="nv-surface" style={{ marginTop: 12, background: '#faf8f5' }}>
              <strong>Attach Transcript &rarr; {target.ventureName}</strong>
              <textarea
                rows={3}
                className="field-input"
                style={{ marginTop: 8 }}
                value={transcriptInput}
                onChange={(e) => setTranscriptInput(e.target.value)}
                placeholder="Paste discovery transcript to send to Venture Documents & Copilot Extraction..."
              />
              <div className="nv-inline-actions" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="nv-btn-primary"
                  onClick={() => handleAttachTranscript(target)}
                >
                  Attach &amp; Extract via Copilot
                </button>
                <button type="button" className="nv-btn-secondary" onClick={() => setTranscriptTargetId(null)}>
                  Cancel
                </button>
              </div>
            </div>
          );
        })()}
      </section>

      {/* Founder-Investor Facilitation Appointments (Live Backend) */}
      <section className="nv-surface">
        <h2 className="nv-section-title">
          Founder–Investor Facilitation Appointments ({appointments.length})
        </h2>
        {appointments.length === 0 ? (
          <EmptyPanel
            title="No facilitation appointments"
            message="Investor meeting requests will appear here for Reviewer confirmation."
          />
        ) : (
          <table className="nv-table">
            <thead>
              <tr>
                <th>Venture</th>
                <th>Participants</th>
                <th>Purpose</th>
                <th>Proposed Times</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {appointments.map((a) => (
                <tr key={a.id}>
                  <td><strong>{a.venture_name || a.venture_id}</strong></td>
                  <td>{a.investor_name} ↔ {a.founder_name}</td>
                  <td>{a.meeting_purpose}</td>
                  <td>{(a.preferred_times || []).join(', ') || 'Pending'}</td>
                  <td>
                    <BadgePill
                      label={
                        a.status === 'CONFIRMED_SIMULATED'
                          ? 'Confirmed'
                          : a.status === 'REQUESTED'
                          ? 'Requested'
                          : a.status === 'DECLINED'
                          ? 'Declined'
                          : a.status
                      }
                      tone={a.status === 'CONFIRMED_SIMULATED' ? 'verified' : a.status === 'DECLINED' ? 'risk' : 'partial'}
                    />
                  </td>
                  <td>
                    {a.status === 'REQUESTED' ? (
                      <div className="nv-inline-actions">
                        <button
                          type="button"
                          className="nv-btn-primary"
                          disabled={busyId === a.id}
                          onClick={() => void handleAppointmentStatus(a.id, 'CONFIRMED_SIMULATED')}
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          className="nv-btn-secondary"
                          disabled={busyId === a.id}
                          onClick={() => void handleAppointmentStatus(a.id, 'DECLINED')}
                        >
                          Decline
                        </button>
                      </div>
                    ) : (
                      <span className="nv-muted">Updated</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

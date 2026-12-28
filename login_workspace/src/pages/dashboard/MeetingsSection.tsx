import { useState } from 'react';
import type { AppointmentRequest } from '../../types/nivesha';
import { formatDateTime } from '../../utils/formatters';
import { BadgePill, EmptyPanel, KeyValueRows } from './DashboardShared';

interface MeetingsSectionProps {
  appointments: AppointmentRequest[];
  focusedMeetingId?: string | null;
  onClearFocus?: () => void;
}

type MeetingFilter = 'ALL' | 'PENDING' | 'UPCOMING' | 'COMPLETED' | 'CANCELLED';

export function MeetingsSection({
  appointments,
  focusedMeetingId,
  onClearFocus,
}: MeetingsSectionProps) {
  const [filter, setFilter] = useState<MeetingFilter>('ALL');

  const baseList = focusedMeetingId
    ? appointments.filter((a) => a.id === focusedMeetingId)
    : appointments;

  const pending = baseList.filter((a) => a.status === 'REQUESTED');
  const upcoming = baseList.filter((a) => a.status === 'CONFIRMED_SIMULATED');
  const cancelled = baseList.filter((a) => a.status === 'DECLINED');
  const completed: AppointmentRequest[] = [];

  const filtered =
    filter === 'PENDING'
      ? pending
      : filter === 'UPCOMING'
      ? upcoming
      : filter === 'COMPLETED'
      ? completed
      : filter === 'CANCELLED'
      ? cancelled
      : baseList;

  return (
    <div className="nv-stack">
      <section className="nv-surface">
        <div className="nv-surface-head">
          <div className="nv-inline-actions">
            <h2 className="nv-section-title" style={{ margin: 0 }}>Meetings</h2>
            {focusedMeetingId && onClearFocus && (
              <button type="button" className="nv-link-btn" onClick={onClearFocus}>
                Show all ({appointments.length})
              </button>
            )}
          </div>
          {!focusedMeetingId && (
            <div className="nv-mode-switch">
              {(
                [
                  ['ALL', `All (${appointments.length})`],
                  ['PENDING', `Pending (${pending.length})`],
                  ['UPCOMING', `Upcoming (${upcoming.length})`],
                  ['COMPLETED', `Completed (${completed.length})`],
                  ['CANCELLED', `Cancelled (${cancelled.length})`],
                ] as Array<[MeetingFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`nv-mode-btn ${filter === key ? 'is-active' : ''}`}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {filtered.length === 0 ? (
          <EmptyPanel
            title={filter === 'COMPLETED' ? 'No completed meetings' : 'No meetings scheduled'}
            message={
              filter === 'COMPLETED'
                ? 'Backend appointment records currently track REQUESTED, CONFIRMED_SIMULATED, and DECLINED states.'
                : 'Meetings coordinated by the Nivesha Review Desk will appear here.'
            }
          />
        ) : (
          <div className="nv-meeting-list">
            {filtered.map((appt) => {
              const tone =
                appt.status === 'CONFIRMED_SIMULATED'
                  ? 'verified'
                  : appt.status === 'DECLINED'
                  ? 'risk'
                  : 'partial';
              const label =
                appt.status === 'CONFIRMED_SIMULATED'
                  ? 'Upcoming'
                  : appt.status === 'DECLINED'
                  ? 'Cancelled'
                  : 'Pending Confirmation';

              return (
                <div key={appt.id} className="nv-meeting-block">
                  <div className="nv-surface-head" style={{ marginBottom: 8 }}>
                    <div>
                      <div className="nv-row-primary">
                        {appt.investor_name || 'Investor'}
                        {appt.investor_firm ? ` · ${appt.investor_firm}` : ''}
                      </div>
                      <span className="nv-muted">
                        {appt.venture_name || appt.venture_id} · {formatDateTime(appt.created_at)}
                      </span>
                    </div>
                    <BadgePill label={label} tone={tone} />
                  </div>
                  <KeyValueRows
                    rows={[
                      { label: 'Associated Venture', value: appt.venture_name || appt.venture_id },
                      {
                        label: 'Other Participant',
                        value: `${appt.investor_name || 'Investor'}${appt.investor_firm ? ` · ${appt.investor_firm}` : ''}`,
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
                            ? appt.preferred_times?.[0] || 'Confirmed by Nivesha Review Desk'
                            : appt.status === 'DECLINED'
                            ? 'Not scheduled (Declined)'
                            : 'Pending reviewer confirmation',
                      },
                      { label: 'Sharing Scope', value: appt.sharing_scope },
                      ...(appt.notes ? [{ label: 'Notes', value: appt.notes }] : []),
                    ]}
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

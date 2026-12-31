import { FormEvent, useState } from 'react';
import type { EnquiryChange } from '../../services/adminDashboardApi';
import type { EnquiryRow, FounderEnquiry, FounderEnquiryStatus } from '../../types/admin';
import { FOUNDER_STATUS_OPTIONS, founderStatusCode, fromFounderForm } from '../../utils/enquiries';
import type { NewEnquiry } from '../../utils/enquiries';
import { formatDateShort } from '../../utils/formatters';
import { BadgePill, EmptyPanel, KeyValueRows } from '../dashboard/DashboardShared';

interface FounderEnquiriesSectionProps {
  enquiries: FounderEnquiry[];
  /** Both save on the server and throw if it did not work. */
  onAdd: (enquiry: NewEnquiry) => Promise<EnquiryRow>;
  onChange: (id: string, change: EnquiryChange) => Promise<void>;
  onScheduleDiscovery: (enquiry: FounderEnquiry) => void;
  onOpenVenture: (ventureId: string) => void;
  onStageVentureDraft: (enquiry: FounderEnquiry) => void;
}

export function FounderEnquiriesSection({
  enquiries,
  onAdd,
  onChange,
  onScheduleDiscovery,
  onOpenVenture,
  onStageVentureDraft,
}: FounderEnquiriesSectionProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addingNew, setAddingNew] = useState(false);
  const [founderName, setFounderName] = useState('');
  const [ventureName, setVentureName] = useState('');
  const [category, setCategory] = useState('Manufacturing / Industrial');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [location, setLocation] = useState('');
  const [briefSummary, setBriefSummary] = useState('');

  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [internalNotesInput, setInternalNotesInput] = useState('');

  const selected = enquiries.find((e) => e.id === selectedId) || null;

  /** Runs one save. The form keeps its text if the server did not accept it. */
  const save = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await work();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'This was not saved. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateEnquiry = (ev: FormEvent) => {
    ev.preventDefault();
    if (!founderName.trim() || !ventureName.trim() || !email.trim()) return;
    void save(async () => {
      const row = await onAdd(
        fromFounderForm({
          founderName: founderName.trim(),
          ventureName: ventureName.trim(),
          category: category.trim(),
          phone: phone.trim(),
          email: email.trim(),
          location: location.trim(),
          briefSummary: briefSummary.trim(),
        }),
      );
      setFounderName('');
      setVentureName('');
      setPhone('');
      setEmail('');
      setLocation('');
      setBriefSummary('');
      setAddingNew(false);
      setInternalNotesInput('');
      setSelectedId(row.id);
    });
  };

  return (
    <div className="nv-stack">
      <section className="nv-surface">
        <div className="nv-surface-head">
          <div>
            <h2 className="nv-section-title" style={{ margin: 0 }}>Founder Enquiries</h2>
            <span className="nv-muted">
              Founders who contacted us. The whole review team sees this list.
            </span>
          </div>
          <button
            type="button"
            className="nv-btn-primary"
            onClick={() => setAddingNew((v) => !v)}
          >
            {addingNew ? 'Cancel' : '+ Record Founder Enquiry'}
          </button>
        </div>

        {failure && (
          <div className="status-banner status-banner--error" role="alert" style={{ marginBottom: 12 }}>
            {failure}
          </div>
        )}

        {addingNew && (
          <form className="nv-form-grid" style={{ marginBottom: 16 }} onSubmit={handleCreateEnquiry}>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>Founder Name *</span>
                <input
                  className="field-input"
                  value={founderName}
                  onChange={(e) => setFounderName(e.target.value)}
                  required
                />
              </label>
              <label className="nv-field">
                <span>Venture Name *</span>
                <input
                  className="field-input"
                  value={ventureName}
                  onChange={(e) => setVentureName(e.target.value)}
                  required
                />
              </label>
            </div>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>Category</span>
                <input
                  className="field-input"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                />
              </label>
              <label className="nv-field">
                <span>Location</span>
                <input
                  className="field-input"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
              </label>
            </div>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>Email *</span>
                <input
                  type="email"
                  className="field-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </label>
              <label className="nv-field">
                <span>Phone</span>
                <input
                  className="field-input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </label>
            </div>
            <label className="nv-field">
              <span>Initial Interest Summary</span>
              <textarea
                rows={2}
                className="field-input"
                value={briefSummary}
                onChange={(e) => setBriefSummary(e.target.value)}
              />
            </label>
            <div>
              <button type="submit" className="nv-btn-primary" disabled={busy}>
                {busy ? 'Saving...' : 'Save Enquiry'}
              </button>
            </div>
          </form>
        )}

        {enquiries.length === 0 ? (
          <EmptyPanel
            title="No founder enquiries recorded yet"
            message="Add a founder who contacted you."
          />
        ) : (
          <table className="nv-table">
            <thead>
              <tr>
                <th>Founder</th>
                <th>Venture</th>
                <th>Category</th>
                <th>Contact</th>
                <th>Received Date</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {enquiries.map((e) => (
                <tr key={e.id}>
                  <td><strong>{e.founderName}</strong></td>
                  <td>{e.ventureName || 'Not given'}</td>
                  <td>{e.category || 'Not given'}</td>
                  <td>{[e.phone, e.email].filter(Boolean).join(' · ')}</td>
                  <td>{formatDateShort(e.receivedDate)}</td>
                  <td>
                    <BadgePill
                      label={e.status}
                      tone={
                        e.status === 'Venture Created'
                          ? 'verified'
                          : e.status === 'New'
                          ? 'locked'
                          : 'partial'
                      }
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="nv-link-btn"
                      onClick={() => {
                        setSelectedId(e.id);
                        setInternalNotesInput(e.internalNotes || '');
                      }}
                    >
                      View Enquiry
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {selected && (
        <section className="nv-surface">
          <div className="nv-surface-head">
            <h3 className="nv-section-title" style={{ margin: 0 }}>
              {selected.founderName}
              {selected.ventureName && ` (${selected.ventureName})`}
            </h3>
            <button type="button" className="nv-link-btn" onClick={() => setSelectedId(null)}>
              Close
            </button>
          </div>

          <KeyValueRows
            rows={[
              { label: 'Founder', value: selected.founderName },
              { label: 'Venture', value: selected.ventureName || 'Not given' },
              { label: 'Category', value: selected.category || 'Not given' },
              { label: 'Location', value: selected.location || 'Not given' },
              { label: 'Contact', value: [selected.phone, selected.email].filter(Boolean).join(' · ') },
              { label: 'Summary', value: selected.briefSummary || 'No summary provided' },
            ]}
          />

          <div className="nv-form-grid" style={{ marginTop: 14 }}>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>Status</span>
                <select
                  className="field-input"
                  value={selected.status}
                  onChange={(ev) =>
                    void save(() => onChange(selected.id, { status: founderStatusCode(ev.target.value as FounderEnquiryStatus) }))
                  }
                >
                  {FOUNDER_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="nv-field">
              <span>Notes for our team</span>
              <textarea
                rows={2}
                className="field-input"
                value={internalNotesInput}
                onChange={(ev) => setInternalNotesInput(ev.target.value)}
              />
            </label>
            <div className="nv-inline-actions" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="nv-btn-secondary"
                onClick={() =>
                  void save(() => onChange(selected.id, { internalNotes: internalNotesInput }))
                }
              >
                {busy ? 'Saving...' : 'Save notes'}
              </button>
              <button
                type="button"
                className="nv-btn-secondary"
                onClick={() => onScheduleDiscovery(selected)}
              >
                Schedule Discovery Meeting
              </button>
              {selected.associatedVentureId ? (
                <button
                  type="button"
                  className="nv-btn-primary"
                  onClick={() => onOpenVenture(selected.associatedVentureId!)}
                >
                  Open Associated Venture
                </button>
              ) : (
                <button
                  type="button"
                  className="nv-btn-primary"
                  onClick={() => onStageVentureDraft(selected)}
                >
                  Create Venture Workspace
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

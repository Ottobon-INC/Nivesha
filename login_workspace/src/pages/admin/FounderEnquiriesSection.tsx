import { FormEvent, useState } from 'react';
import type { FounderEnquiry, FounderEnquiryStatus } from '../../types/admin';
import type { VentureDetail } from '../../types/nivesha';
import { formatDateShort } from '../../utils/formatters';
import { BadgePill, EmptyPanel, KeyValueRows } from '../dashboard/DashboardShared';

interface FounderEnquiriesSectionProps {
  enquiries: FounderEnquiry[];
  ventures: VentureDetail[];
  onSaveEnquiries: (next: FounderEnquiry[]) => void;
  onScheduleDiscovery: (enquiry: FounderEnquiry) => void;
  onOpenVenture: (ventureId: string) => void;
  onStageVentureDraft: (enquiry: FounderEnquiry) => void;
}

const STATUS_OPTIONS: FounderEnquiryStatus[] = [
  'New',
  'Contacted',
  'Meeting Scheduled',
  'Information Collected',
  'Venture Created',
];

export function FounderEnquiriesSection({
  enquiries,
  ventures,
  onSaveEnquiries,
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

  const [contactOutcomeInput, setContactOutcomeInput] = useState('');
  const [internalNotesInput, setInternalNotesInput] = useState('');

  const selected = enquiries.find((e) => e.id === selectedId) || null;

  const handleCreateEnquiry = (ev: FormEvent) => {
    ev.preventDefault();
    if (!founderName.trim() || !ventureName.trim() || !email.trim()) return;
    const item: FounderEnquiry = {
      id: `fenq-${Date.now()}`,
      founderName: founderName.trim(),
      ventureName: ventureName.trim(),
      category: category.trim(),
      phone: phone.trim(),
      email: email.trim(),
      location: location.trim() || 'India',
      briefSummary: briefSummary.trim(),
      receivedDate: new Date().toISOString(),
      status: 'New',
      associatedVentureId:
        ventures.find((v) => v.company_name.toLowerCase() === ventureName.trim().toLowerCase())?.id ||
        null,
    };
    onSaveEnquiries([item, ...enquiries]);
    setFounderName('');
    setVentureName('');
    setPhone('');
    setEmail('');
    setLocation('');
    setBriefSummary('');
    setAddingNew(false);
    setSelectedId(item.id);
  };

  const updateEnquiry = (id: string, patch: Partial<FounderEnquiry>) => {
    onSaveEnquiries(enquiries.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

  return (
    <div className="nv-stack">
      <section className="nv-surface">
        <div className="nv-surface-head">
          <div>
            <h2 className="nv-section-title" style={{ margin: 0 }}>Founder Enquiries</h2>
            <span className="nv-muted">
              Basic founder interest form submissions · Local workspace store pending{' '}
              <code>/api/admin/enquiries</code> backend persistence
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
              <button type="submit" className="nv-btn-primary">
                Save Enquiry
              </button>
            </div>
          </form>
        )}

        {enquiries.length === 0 ? (
          <EmptyPanel
            title="No founder enquiries recorded yet"
            message="Submit or record a basic founder interest enquiry to begin outreach and discovery."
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
                  <td>{e.ventureName}</td>
                  <td>{e.category}</td>
                  <td>{e.phone ? `${e.phone} · ${e.email}` : e.email}</td>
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
                        setContactOutcomeInput(e.contactOutcome || '');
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
              Enquiry Detail · {selected.founderName} ({selected.ventureName})
            </h3>
            <button type="button" className="nv-link-btn" onClick={() => setSelectedId(null)}>
              Close
            </button>
          </div>

          <KeyValueRows
            rows={[
              { label: 'Founder', value: selected.founderName },
              { label: 'Venture', value: selected.ventureName },
              { label: 'Category', value: selected.category },
              { label: 'Location', value: selected.location },
              { label: 'Contact', value: `${selected.phone || '—'} · ${selected.email}` },
              { label: 'Summary', value: selected.briefSummary || 'No summary provided' },
            ]}
          />

          <div className="nv-form-grid" style={{ marginTop: 14 }}>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>Operational Status</span>
                <select
                  className="field-input"
                  value={selected.status}
                  onChange={(ev) =>
                    updateEnquiry(selected.id, {
                      status: ev.target.value as FounderEnquiryStatus,
                    })
                  }
                >
                  {STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </label>
              <label className="nv-field">
                <span>Record Contact Outcome</span>
                <input
                  className="field-input"
                  value={contactOutcomeInput}
                  onChange={(ev) => setContactOutcomeInput(ev.target.value)}
                  placeholder="e.g. Spoke on call, discovery scheduled"
                />
              </label>
            </div>
            <label className="nv-field">
              <span>Internal Admin Notes</span>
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
                  updateEnquiry(selected.id, {
                    contactOutcome: contactOutcomeInput,
                    internalNotes: internalNotesInput,
                    status: selected.status === 'New' ? 'Contacted' : selected.status,
                  })
                }
              >
                Save Outcome &amp; Notes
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

import { FormEvent, useState } from 'react';
import type { InvestorEnquiry } from '../../types/admin';
import type { InvestorMandate } from '../../types/nivesha';
import { formatDateShort, formatINR, humanizeArrangement } from '../../utils/formatters';
import { BadgePill, EmptyPanel, KeyValueRows } from '../dashboard/DashboardShared';

interface InvestorEnquiriesSectionProps {
  enquiries: InvestorEnquiry[];
  mandates: InvestorMandate[];
  onSaveEnquiries: (next: InvestorEnquiry[]) => void;
}

export function InvestorEnquiriesSection({
  enquiries,
  mandates,
  onSaveEnquiries,
}: InvestorEnquiriesSectionProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addingNew, setAddingNew] = useState(false);

  // Seven mandatory fields + optional requirements + consent
  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [background, setBackground] = useState('');
  const [preferredIndustries, setPreferredIndustries] = useState('');
  const [rangeMin, setRangeMin] = useState('');
  const [rangeMax, setRangeMax] = useState('');
  const [preferredArrangement, setPreferredArrangement] = useState('');
  const [optionalRequirements, setOptionalRequirements] = useState('');
  const [contactConsent, setContactConsent] = useState(true);

  const selected = enquiries.find((e) => e.id === selectedId) || null;

  const handleSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!fullName.trim() || !mobileNumber.trim() || !email.trim() || !background.trim()) return;
    const item: InvestorEnquiry = {
      id: `ienq-${Date.now()}`,
      fullName: fullName.trim(),
      mobileNumber: mobileNumber.trim(),
      email: email.trim(),
      background: background.trim(),
      preferredIndustries: preferredIndustries
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      investmentRangeMin: rangeMin ? Number(rangeMin) : null,
      investmentRangeMax: rangeMax ? Number(rangeMax) : null,
      preferredArrangement: preferredArrangement.trim(),
      optionalRequirements: optionalRequirements.trim() || undefined,
      contactConsent,
      enquiryDate: new Date().toISOString(),
      status: 'New',
      linkedMandateId:
        mandates.find((m) => m.investor_id.toLowerCase().includes(fullName.toLowerCase()))?.id ||
        null,
    };
    onSaveEnquiries([item, ...enquiries]);
    setFullName('');
    setMobileNumber('');
    setEmail('');
    setBackground('');
    setPreferredIndustries('');
    setRangeMin('');
    setRangeMax('');
    setPreferredArrangement('');
    setOptionalRequirements('');
    setAddingNew(false);
    setSelectedId(item.id);
  };

  const handleAssignMandate = (enquiryId: string, mandateId: string) => {
    onSaveEnquiries(
      enquiries.map((e) =>
        e.id === enquiryId
          ? {
              ...e,
              linkedMandateId: mandateId || null,
              status: mandateId ? 'Profile Configured' : e.status,
            }
          : e,
      ),
    );
  };

  return (
    <div className="nv-stack">
      <section className="nv-surface">
        <div className="nv-surface-head">
          <div>
            <h2 className="nv-section-title" style={{ margin: 0 }}>Investor Enquiries</h2>
            <span className="nv-muted">
              7 mandatory intake questions + optional criteria · Local workspace store pending{' '}
              <code>/api/admin/enquiries</code> backend persistence
            </span>
          </div>
          <button
            type="button"
            className="nv-btn-primary"
            onClick={() => setAddingNew((v) => !v)}
          >
            {addingNew ? 'Cancel' : '+ Record Investor Enquiry'}
          </button>
        </div>

        {addingNew && (
          <form className="nv-form-grid" style={{ marginBottom: 16 }} onSubmit={handleSubmit}>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>1. Full Name *</span>
                <input className="field-input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
              </label>
              <label className="nv-field">
                <span>2. Mobile Number *</span>
                <input className="field-input" value={mobileNumber} onChange={(e) => setMobileNumber(e.target.value)} required />
              </label>
            </div>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>3. Email Address *</span>
                <input type="email" className="field-input" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <label className="nv-field">
                <span>4. Professional or Business Background *</span>
                <input className="field-input" value={background} onChange={(e) => setBackground(e.target.value)} required />
              </label>
            </div>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>5. Preferred Industries (comma-separated) *</span>
                <input
                  className="field-input"
                  value={preferredIndustries}
                  onChange={(e) => setPreferredIndustries(e.target.value)}
                  placeholder="Manufacturing / Industrial, Healthcare / Hospital"
                  required
                />
              </label>
              <label className="nv-field">
                <span>7. Preferred Investment Arrangement *</span>
                <input
                  className="field-input"
                  value={preferredArrangement}
                  onChange={(e) => setPreferredArrangement(e.target.value)}
                  placeholder="SECURED_COLLATERAL_DEBT or Growth Equity"
                  required
                />
              </label>
            </div>
            <div className="nv-field-row-2">
              <label className="nv-field">
                <span>6a. Minimum Investment (INR) *</span>
                <input
                  type="number"
                  className="field-input"
                  value={rangeMin}
                  onChange={(e) => setRangeMin(e.target.value)}
                  required
                />
              </label>
              <label className="nv-field">
                <span>6b. Maximum Investment (INR) *</span>
                <input
                  type="number"
                  className="field-input"
                  value={rangeMax}
                  onChange={(e) => setRangeMax(e.target.value)}
                  required
                />
              </label>
            </div>
            <label className="nv-field">
              <span>Optional Investment Requirements</span>
              <textarea
                rows={2}
                className="field-input"
                value={optionalRequirements}
                onChange={(e) => setOptionalRequirements(e.target.value)}
              />
            </label>
            <label className="nv-inline-actions" style={{ fontSize: 13 }}>
              <input
                type="checkbox"
                checked={contactConsent}
                onChange={(e) => setContactConsent(e.target.checked)}
              />
              <span>Investor provided explicit contact consent</span>
            </label>
            <div>
              <button type="submit" className="nv-btn-primary">
                Save Investor Enquiry
              </button>
            </div>
          </form>
        )}

        {enquiries.length === 0 ? (
          <EmptyPanel
            title="No investor enquiries recorded yet"
            message="Record incoming investor interest form submissions or review existing backend Investor Mandates below."
          />
        ) : (
          <table className="nv-table">
            <thead>
              <tr>
                <th>Investor</th>
                <th>Preferred Industries</th>
                <th>Investment Range</th>
                <th>Arrangement</th>
                <th>Enquiry Date</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {enquiries.map((e) => (
                <tr key={e.id}>
                  <td><strong>{e.fullName}</strong></td>
                  <td>{e.preferredIndustries.join(', ') || 'Not specified'}</td>
                  <td>
                    {e.investmentRangeMin || e.investmentRangeMax
                      ? `${e.investmentRangeMin ? formatINR(e.investmentRangeMin) : '—'} – ${e.investmentRangeMax ? formatINR(e.investmentRangeMax) : '—'}`
                      : 'Not specified'}
                  </td>
                  <td>{e.preferredArrangement || 'Not specified'}</td>
                  <td>{formatDateShort(e.enquiryDate)}</td>
                  <td><BadgePill label={e.status} tone={e.status === 'Profile Configured' ? 'verified' : 'partial'} /></td>
                  <td>
                    <button type="button" className="nv-link-btn" onClick={() => setSelectedId(e.id)}>
                      Configure Mandate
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
              Configure Investor Profile &amp; Mandate · {selected.fullName}
            </h3>
            <button type="button" className="nv-link-btn" onClick={() => setSelectedId(null)}>
              Close
            </button>
          </div>
          <KeyValueRows
            rows={[
              { label: '1. Full Name', value: selected.fullName },
              { label: '2. Mobile Number', value: selected.mobileNumber },
              { label: '3. Email Address', value: selected.email },
              { label: '4. Background', value: selected.background },
              { label: '5. Preferred Industries', value: selected.preferredIndustries.join(', ') },
              {
                label: '6. Investment Range',
                value: `${selected.investmentRangeMin ? formatINR(selected.investmentRangeMin) : 'Not provided'} – ${selected.investmentRangeMax ? formatINR(selected.investmentRangeMax) : 'Not provided'}`,
              },
              { label: '7. Preferred Arrangement', value: selected.preferredArrangement },
              { label: 'Optional Requirements', value: selected.optionalRequirements || 'None specified' },
              { label: 'Contact Consent', value: selected.contactConsent ? 'Granted' : 'Not granted' },
            ]}
          />
          <div className="nv-form-grid" style={{ marginTop: 12 }}>
            <label className="nv-field">
              <span>Link / Map to Backend Investor Mandate (no preferences invented)</span>
              <select
                className="field-input"
                value={selected.linkedMandateId || ''}
                onChange={(ev) => handleAssignMandate(selected.id, ev.target.value)}
              >
                <option value="">Not linked yet</option>
                {mandates.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.firm_name} ({m.target_sectors.join(', ')})
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
      )}

      {/* Existing Backend Investor Mandates */}
      <section className="nv-surface">
        <div className="nv-surface-head">
          <h3 className="nv-section-title" style={{ margin: 0 }}>
            Configured Backend Investor Mandates ({mandates.length})
          </h3>
        </div>
        {mandates.length === 0 ? (
          <EmptyPanel title="No mandates loaded" message="Sign in via backend auth to load Investor Mandates." />
        ) : (
          <table className="nv-table">
            <thead>
              <tr>
                <th>Firm</th>
                <th>Preferred Industries</th>
                <th>Ticket Range</th>
                <th>Accepted Arrangements</th>
                <th>Mandate Version</th>
              </tr>
            </thead>
            <tbody>
              {mandates.map((m) => (
                <tr key={m.id}>
                  <td><strong>{m.firm_name}</strong></td>
                  <td>{m.target_sectors.join(', ') || 'Any'}</td>
                  <td>{formatINR(m.ticket_min)} – {formatINR(m.ticket_max)}</td>
                  <td>{m.accepted_arrangements.map(humanizeArrangement).join(', ')}</td>
                  <td>v{m.version ?? 1}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

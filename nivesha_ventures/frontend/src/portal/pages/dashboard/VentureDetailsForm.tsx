import { FormEvent, ReactNode, useState } from 'react';
import { saveVentureDetails } from '../../services/founderDashboardApi';
import type { VentureDetail } from '../../types/nivesha';
import { formatINR } from '../../utils/formatters';
import {
  ARRANGEMENTS,
  checkDraft,
  draftFromVenture,
  DraftErrors,
  INDUSTRIES,
  OTHER,
  STAGES,
  VentureDetailsDraft,
} from '../../utils/ventureDetails';

interface VentureDetailsFormProps {
  /** The venture being changed, or null for a new one. */
  venture: VentureDetail | null;
  companyName?: string;
  token: string;
  onSaved: (venture: VentureDetail) => void;
  onCancel?: () => void;
}

type Key = keyof VentureDetailsDraft;

export function VentureDetailsForm({ venture: latest, companyName, token, onSaved, onCancel }: VentureDetailsFormProps) {
  // The venture as it was when the form was opened. If the page reloads it meanwhile, that must not look like the founder's change
  const [venture] = useState(latest);
  const [draft, setDraft] = useState<VentureDetailsDraft>(() => draftFromVenture(venture, companyName));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const change = (key: Key, value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const found = checkDraft(draft);
    setErrors(found);
    setFailure(null);
    const first = (Object.keys(found) as Key[])[0];
    if (first) {
      document.getElementById(`venture-${first}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      onSaved(await saveVentureDetails(draft, venture, token));
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Your details were not saved. Please try again.');
      setSaving(false);
    }
  };

  const attributes = (key: Key) => ({
    id: `venture-${key}`,
    className: 'field-input',
    value: draft[key],
    'aria-invalid': Boolean(errors[key]),
    'aria-describedby': errors[key] ? `venture-${key}-error` : undefined,
    onChange: (e: { target: { value: string } }) => change(key, e.target.value),
  });

  const field = (key: Key, label: string, control: ReactNode, hint?: string) => (
    <div className="field-group">
      <label className="field-label" htmlFor={`venture-${key}`}>{label}</label>
      {control}
      {errors[key] ? (
        <span id={`venture-${key}-error`} className="nv-field-error">{errors[key]}</span>
      ) : (
        hint && <span className="nv-muted-sm">{hint}</span>
      )}
    </div>
  );

  const choices = (key: Key, options: Array<{ value: string; label: string }>) => (
    <select {...attributes(key)}>
      <option value="">Choose one</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
      {/* A value set by our team stays selectable */}
      {draft[key] && !options.some((o) => o.value === draft[key]) && <option value={draft[key]}>{draft[key].replace(/_/g, ' ')}</option>}
    </select>
  );

  const money = (key: Key) => <input {...attributes(key)} type="number" min="0" step="any" inputMode="numeric" />;
  const inWords = (key: Key) => (Number(draft[key]) > 0 ? formatINR(Number(draft[key])) : undefined);

  return (
    <section className="nv-surface">
      <h2 className="nv-section-title" style={{ margin: 0 }}>
        {venture ? 'Edit your venture details' : 'Tell us about your venture'}
      </h2>
      <p className="nv-muted" style={{ margin: '4px 0 18px' }}>
        A few basics are enough to start. Investors cannot see this until our team has checked it and published it.
      </p>

      <form className="nv-venture-form" onSubmit={submit} noValidate>
        {field('companyName', 'Name of your venture', <input {...attributes('companyName')} maxLength={120} />)}
        {field('tagLine', 'Your venture in one line', <input {...attributes('tagLine')} maxLength={160} placeholder="e.g. Handloom unit adding ten looms" />)}
        {field('about', 'What does the business do?', <textarea {...attributes('about')} rows={4} maxLength={2000} />, 'What you make or sell, who buys it, and what you have done so far.')}
        <div className="nv-pref-grid">
          {field('industry', 'Industry', choices('industry', [...INDUSTRIES, { value: OTHER, label: 'Other' }]))}
          {draft.industry === OTHER
            ? field('otherIndustry', 'Which industry?', <input {...attributes('otherIndustry')} maxLength={80} />)
            : field('location', 'City or town', <input {...attributes('location')} maxLength={120} />)}
          {draft.industry === OTHER && field('location', 'City or town', <input {...attributes('location')} maxLength={120} />)}
          {field('stage', 'Where is the business today?', choices('stage', STAGES))}
        </div>
        {field('amount', 'How much money do you need? (₹)', money('amount'), inWords('amount') ?? 'At least ₹10 lakh.')}
        {field('useOfMoney', 'What will you use it for? (optional)', <textarea {...attributes('useOfMoney')} rows={3} maxLength={1000} />)}
        {field('arrangement', 'What would you offer investors?', choices('arrangement', ARRANGEMENTS))}
        <div className="nv-pref-grid">
          {field('perInvestorMin', 'Smallest amount from one investor (₹, optional)', money('perInvestorMin'), inWords('perInvestorMin'))}
          {field('perInvestorMax', 'Largest amount from one investor (₹, optional)', money('perInvestorMax'), inWords('perInvestorMax'))}
        </div>

        {failure && <div className="status-banner status-banner--error" role="alert">{failure}</div>}
        <div className="nv-inline-actions">
          <button type="submit" className="nv-btn-primary" disabled={saving}>
            {saving ? 'Saving...' : venture ? 'Save changes' : 'Send to our team'}
          </button>
          {onCancel && (
            <button type="button" className="nv-btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
          )}
        </div>
      </form>
    </section>
  );
}

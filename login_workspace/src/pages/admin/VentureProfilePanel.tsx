import { useMemo, useState } from 'react';
import type { VentureDetail } from '../../types/nivesha';
import type { ProfileField } from '../../data/templateProfiles';
import { getApplicableArrangementGroup } from '../../data/meetingTemplates';
import {
  ARRANGEMENT_CODES,
  bindingFor,
  buildFieldPatch,
  displayValue,
  editValue,
  isEditable,
  profileForVenture,
} from '../../data/ventureProfiles';
import type { StorageBinding } from '../../data/ventureProfiles';
import { humanizeArrangement } from '../../utils/formatters';
import { BadgePill } from '../dashboard/DashboardShared';
import './templateProfile.css';

interface Props {
  venture: VentureDetail;
  /** Persists a PATCH payload through the existing Admin venture update flow. Resolves on success. */
  onSave: (payload: Record<string, unknown>, changedLabels: string[], sectionTitle: string) => Promise<void>;
  saving: boolean;
}

interface Row {
  field: ProfileField;
  binding: StorageBinding | null;
  value: string | null;
}

const NOT_PROVIDED = 'Not provided';
const isApproved = (status?: string | null) => status === 'VERIFIED' || status === 'PARTIALLY_VERIFIED';

/** Industry-specific structured venture profile (Label: Value) bound to the venture's stored canonical fields. */
export function VentureProfilePanel({ venture, onSave, saving }: Props) {
  const { profile, industry } = useMemo(() => profileForVenture(venture), [venture]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(['s1']));
  const [editing, setEditing] = useState<string | null>(null);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [confirmApproved, setConfirmApproved] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const sections = useMemo(() => {
    const applicable = new Set(getApplicableArrangementGroup(venture));
    const toRows = (fields: ProfileField[]): Row[] =>
      fields.map((field) => {
        const binding = bindingFor(field);
        return { field, binding, value: binding ? displayValue(venture, binding) : null };
      });
    return [
      ...profile.sections.map((s) => ({ id: `s${s.number}`, number: String(s.number), title: s.title, rows: toRows(s.fields) })),
      ...profile.conditional
        .filter((g) => applicable.has(g.arrangement as never))
        .map((g) => ({ id: `c_${g.arrangement}`, number: '+', title: `${g.title} (proposed arrangement)`, rows: toRows(g.fields) })),
    ];
  }, [venture, profile]);

  const totals = sections.reduce(
    (acc, s) => ({ fields: acc.fields + s.rows.length, provided: acc.provided + s.rows.filter((r) => r.value).length }),
    { fields: 0, provided: 0 },
  );

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const startEdit = (id: string, rows: Row[]) => {
    const init: Record<string, string> = {};
    rows.forEach((r) => {
      if (isEditable(r.binding)) init[r.binding.path] = editValue(venture, r.binding);
    });
    setInputs(init);
    setEditing(id);
    setConfirmApproved(false);
    setFormError(null);
    setOpen((prev) => new Set(prev).add(id));
  };

  const save = async (title: string, rows: Row[]) => {
    const bindings = rows.map((r) => r.binding).filter(isEditable);
    const { payload, errors, changed } = buildFieldPatch(venture, inputs, bindings);
    if (errors.length) {
      setFormError(errors.join(' · '));
      return;
    }
    if (!changed.length) {
      setEditing(null);
      return;
    }
    if (isApproved(venture.verification_status) && !confirmApproved) {
      setFormError('This venture has approved (verified) information. Confirm the correction below before saving.');
      return;
    }
    const labels = rows.filter((r) => r.binding && changed.includes(r.binding.path)).map((r) => r.field.label);
    try {
      await onSave(payload, [...new Set(labels)], title);
      setEditing(null);
      setFormError(null);
    } catch {
      // The workspace reports the error; inputs are kept so nothing typed is lost.
    }
  };

  return (
    <div className="tp-root">
      <div className="nv-surface-head" style={{ alignItems: 'flex-start' }}>
        <div>
          <h3 className="nv-section-title" style={{ margin: 0 }}>Venture Information — {industry}</h3>
          <p className="tp-summary">
            {totals.provided} of {totals.fields} fields recorded. Values come from this venture's stored record;
            “{NOT_PROVIDED}” means nothing is recorded yet and “—” means the field has no confirmed storage location.
          </p>
        </div>
        <div className="nv-inline-actions">
          <BadgePill label={`Status: ${String(venture.verification_status || 'Unverified').replace(/_/g, ' ')}`} tone={isApproved(venture.verification_status) ? 'verified' : 'partial'} />
          <BadgePill label={`Venture v${venture.version ?? '—'}`} tone="neutral" />
        </div>
      </div>

      <div className="tp-sections">
        {sections.map((s) => {
          const isOpen = open.has(s.id);
          const isEditing = editing === s.id;
          const provided = s.rows.filter((r) => r.value).length;
          const editableCount = s.rows.filter((r) => isEditable(r.binding)).length;
          return (
            <section key={s.id} className="tp-card">
              <div className="tp-card-head">
                <button type="button" className="tp-toggle" aria-expanded={isOpen} onClick={() => toggle(s.id)}>
                  <span className="tp-num">{s.number}</span>
                  <span className="tp-title">{s.title}</span>
                  <span className="tp-count">{provided} of {s.rows.length} recorded</span>
                  <span className="tp-chevron" aria-hidden="true" />
                </button>
                {editableCount > 0 && !isEditing && (
                  <button type="button" className="tp-edit" onClick={() => startEdit(s.id, s.rows)} disabled={saving || editing !== null}>
                    Edit Fields
                  </button>
                )}
              </div>
              {isOpen && (
                <div className="tp-body">
                  <dl className="tp-fields">
                    {s.rows.map((r) => {
                      const canEdit = isEditing && isEditable(r.binding);
                      return (
                        <div className="tp-field" key={r.field.key}>
                          <dt>{r.field.label}</dt>
                          <dd>
                            {canEdit && r.binding ? (
                              <FieldInput
                                binding={r.binding}
                                label={r.field.label}
                                value={inputs[r.binding.path] ?? ''}
                                onChange={(v) => setInputs((prev) => ({ ...prev, [r.binding!.path]: v }))}
                              />
                            ) : r.value ? (
                              <span style={{ whiteSpace: 'pre-wrap' }}>{r.value}</span>
                            ) : r.binding ? (
                              <span className="tp-empty" title={isEditing && r.binding.readOnly ? r.binding.readOnly : undefined}>{NOT_PROVIDED}</span>
                            ) : (
                              <span className="tp-empty" title="No confirmed storage field for this item yet">—</span>
                            )}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                  {isEditing && (
                    <div className="tp-revise">
                      <p className="tp-note" style={{ marginTop: 0 }}>
                        Only fields with a confirmed storage location are editable. Leaving a detail field empty clears it;
                        core record fields (location, stage, capital target, tickets) are never cleared here. Narrative
                        answers and source records are preserved.
                      </p>
                      {isApproved(venture.verification_status) && (
                        <label className="tp-note" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <input type="checkbox" checked={confirmApproved} onChange={(e) => setConfirmApproved(e.target.checked)} />
                          I confirm this is an authorized correction to approved venture information.
                        </label>
                      )}
                      {formError && <div className="status-banner status-banner--error" role="alert">{formError}</div>}
                      <div className="nv-inline-actions">
                        <button type="button" className="nv-btn-primary" disabled={saving} onClick={() => void save(s.title, s.rows)}>
                          {saving ? 'Saving…' : 'Save Fields'}
                        </button>
                        <button type="button" className="nv-btn-secondary" disabled={saving} onClick={() => { setEditing(null); setFormError(null); }}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function FieldInput({ binding, label, value, onChange }: { binding: StorageBinding; label: string; value: string; onChange: (v: string) => void }) {
  if (binding.kind === 'enum') {
    return (
      <select className="field-input" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {!value && <option value="">Select…</option>}
        {value && !(ARRANGEMENT_CODES as readonly string[]).includes(value) && <option value={value}>{value}</option>}
        {ARRANGEMENT_CODES.map((c) => (
          <option key={c} value={c}>{humanizeArrangement(c)}</option>
        ))}
      </select>
    );
  }
  if (binding.kind === 'money' || binding.kind === 'integer' || binding.kind === 'percent') {
    return (
      <input
        className="field-input"
        aria-label={label}
        inputMode="decimal"
        placeholder={binding.kind === 'money' ? 'Amount in INR' : binding.kind === 'percent' ? '0–100' : 'Whole number'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return (
    <textarea
      className="field-input"
      aria-label={label}
      rows={value.length > 80 ? 3 : 1}
      placeholder={binding.kind === 'semicolonList' ? 'Separate items with ;' : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

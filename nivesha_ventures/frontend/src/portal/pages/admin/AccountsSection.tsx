import { useState } from 'react';
import type { AccountSummary } from '../../types/admin';
import type { InvestorMandate } from '../../types/nivesha';
import { formatDateShort, formatINR, getPublicationBadge } from '../../utils/formatters';
import { BadgePill, EmptyPanel } from '../dashboard/DashboardShared';

interface AccountsSectionProps {
  accounts: AccountSummary[];
  mandates: InvestorMandate[];
  onOpenVenture: (ventureId: string) => void;
}

const FILTERS = [
  { key: 'ALL', label: 'All' },
  { key: 'FOUNDER', label: 'Founders' },
  { key: 'INVESTOR', label: 'Investors' },
] as const;

function investorSummary(mandate?: InvestorMandate): string {
  if (!mandate) return 'Preferences saved';
  const { ticket_min: min, ticket_max: max } = mandate;
  const amount = min && max ? `${formatINR(min)} to ${formatINR(max)}` : min ? `From ${formatINR(min)}` : max ? `Up to ${formatINR(max)}` : null;
  return [amount, mandate.target_sectors.join(', ')].filter(Boolean).join(' · ') || 'Preferences saved';
}

/** Everyone who created an account, newest first. */
export function AccountsSection({ accounts, mandates, onOpenVenture }: AccountsSectionProps) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('ALL');
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const rows = accounts.filter(
    (a) =>
      (filter === 'ALL' || a.role === filter) &&
      (!term || [a.full_name, a.email, a.firm_or_company].some((text) => text?.toLowerCase().includes(term))),
  );

  return (
    <section className="nv-surface">
      <div className="nv-surface-head">
        <div>
          <h2 className="nv-section-title" style={{ margin: 0 }}>Accounts ({accounts.length})</h2>
          <span className="nv-muted">Founders and investors who signed up, newest first.</span>
        </div>
      </div>

      <div className="nv-accounts-tools">
        <div className="nv-chip-group" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`nv-chip ${filter === f.key ? 'is-selected' : ''}`}
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
            >
              {f.label} ({f.key === 'ALL' ? accounts.length : accounts.filter((a) => a.role === f.key).length})
            </button>
          ))}
        </div>
        <input
          className="field-input"
          type="search"
          aria-label="Search accounts"
          placeholder="Search by name, email or company"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {rows.length === 0 ? (
        <EmptyPanel
          title={accounts.length === 0 ? 'No accounts yet' : 'Nobody matches'}
          message={accounts.length === 0 ? 'People appear here as soon as they sign up.' : 'Try another name, or show all accounts.'}
        />
      ) : (
        <ul className="nv-flat-list">
          {rows.map((a) => (
            <li key={a.id} className="nv-flat-row nv-account-row">
              <div>
                <div className="nv-row-primary">
                  {a.full_name} <BadgePill label={a.role === 'FOUNDER' ? 'Founder' : 'Investor'} tone="neutral" />
                </div>
                <div className="nv-muted">
                  {[a.email, a.firm_or_company, `Joined ${formatDateShort(a.created_at)}`].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="nv-account-state">
                {a.role === 'INVESTOR' &&
                  (a.preferences_saved ? (
                    <span>{investorSummary(mandates.find((m) => m.investor_id === a.id))}</span>
                  ) : (
                    <span className="nv-muted">Has not saved preferences yet</span>
                  ))}
                {a.role === 'FOUNDER' && a.ventures.length === 0 && (
                  <span className="nv-muted">Has not sent venture details yet</span>
                )}
                {a.ventures.map((v) => {
                  const badge = getPublicationBadge(v.verification_status);
                  return (
                    <div key={v.id} className="nv-inline-actions">
                      <button type="button" className="nv-link-btn" onClick={() => onOpenVenture(v.id)}>{v.company_name}</button>
                      <BadgePill label={badge.label} tone={badge.tone} />
                    </div>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

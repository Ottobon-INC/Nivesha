import { useMemo, useState } from 'react';
import type { DueDiligenceItem } from '../../types/admin';
import type { VentureDetail } from '../../types/nivesha';
import {
  buildVentureDiligenceChecklist,
  computeDiligenceProgress,
} from '../../utils/adminDiligenceTemplates';
import { formatDateShort, formatINR, getPublicationBadge } from '../../utils/formatters';
import { detectVentureCategory } from '../../utils/ventureMapping';
import { BadgePill, EmptyPanel } from '../dashboard/DashboardShared';

interface AdminVenturesSectionProps {
  ventures: VentureDetail[];
  diligenceOverridesByVenture: Record<string, Record<string, Partial<DueDiligenceItem>>>;
  onOpenVenture: (ventureId: string) => void;
}

export function AdminVenturesSection({
  ventures,
  diligenceOverridesByVenture,
  onOpenVenture,
}: AdminVenturesSectionProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [pubFilter, setPubFilter] = useState('ALL');
  const [diligenceFilter, setDiligenceFilter] = useState('ALL');

  const enriched = useMemo(
    () =>
      ventures.map((v) => {
        const category = detectVentureCategory(v);
        const items = buildVentureDiligenceChecklist(v, diligenceOverridesByVenture[v.id] || {});
        const progress = computeDiligenceProgress(v, items);
        return { venture: v, category, progress };
      }),
    [ventures, diligenceOverridesByVenture],
  );

  const categories = useMemo(
    () => Array.from(new Set(enriched.map((e) => e.category))),
    [enriched],
  );
  const pubStatuses = useMemo(
    () => Array.from(new Set(ventures.map((v) => v.verification_status))),
    [ventures],
  );
  const diligenceStatuses = useMemo(
    () => Array.from(new Set(enriched.map((e) => e.progress.overallStatus))),
    [enriched],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched.filter(({ venture, category, progress }) => {
      if (categoryFilter !== 'ALL' && category !== categoryFilter) return false;
      if (pubFilter !== 'ALL' && venture.verification_status !== pubFilter) return false;
      if (diligenceFilter !== 'ALL' && progress.overallStatus !== diligenceFilter) return false;
      if (q) {
        const hay = `${venture.company_name} ${venture.founder_name} ${venture.sector}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enriched, search, categoryFilter, pubFilter, diligenceFilter]);

  return (
    <div className="nv-stack">
      <section className="nv-surface nv-compact-filter-wrap">
        <div className="nv-compact-filter-row">
          <input
            type="search"
            className="field-input"
            placeholder="Search venture or founder..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search ventures by name or founder"
          />
          <select
            className="field-input"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="ALL">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            className="field-input"
            value={pubFilter}
            onChange={(e) => setPubFilter(e.target.value)}
            aria-label="Filter by publication status"
          >
            <option value="ALL">All Publication Statuses</option>
            {pubStatuses.map((s) => (
              <option key={s} value={s}>{getPublicationBadge(s).label}</option>
            ))}
          </select>
          <select
            className="field-input"
            value={diligenceFilter}
            onChange={(e) => setDiligenceFilter(e.target.value)}
            aria-label="Filter by due diligence status"
          >
            <option value="ALL">All Diligence Statuses</option>
            {diligenceStatuses.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      </section>

      <section className="nv-surface">
        <div className="nv-surface-head">
          <h2 className="nv-section-title" style={{ margin: 0 }}>
            Central Venture Repository ({filtered.length} of {ventures.length})
          </h2>
        </div>

        {filtered.length === 0 ? (
          <EmptyPanel
            title="No ventures match filters"
            message="Adjust search or filters to view authorized ventures."
          />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="nv-table">
              <thead>
                <tr>
                  <th>Venture</th>
                  <th>Capital</th>
                  <th>Stage</th>
                  <th>Due Diligence</th>
                  <th>Publication</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(({ venture, category, progress }) => {
                  const pub = getPublicationBadge(venture.verification_status);
                  return (
                    <tr key={venture.id}>
                      <td>
                        <strong>{venture.company_name}</strong>
                        <div className="nv-muted" style={{ fontSize: 11.5 }}>
                          {category} · {venture.founder_name}
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                        {formatINR(venture.capital_target)}
                      </td>
                      <td style={{ fontSize: 12.5 }}>{venture.stage}</td>
                      <td>
                        <BadgePill
                          label={`${progress.overallStatus} (${progress.reviewedCount}/${progress.applicableCount})`}
                          tone={progress.overallStatus === 'Review Completed' ? 'verified' : 'partial'}
                        />
                      </td>
                      <td>
                        <BadgePill label={pub.label} tone={pub.tone} />
                        <div className="nv-muted" style={{ fontSize: 11, marginTop: 2 }}>
                          {formatDateShort(venture.created_at)}
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="nv-btn-primary"
                          onClick={() => onOpenVenture(venture.id)}
                        >
                          View Venture
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

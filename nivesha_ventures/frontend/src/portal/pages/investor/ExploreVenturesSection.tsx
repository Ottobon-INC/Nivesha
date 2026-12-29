import { useEffect, useMemo, useState } from 'react';
import { MainVenturePdpWrapper } from '../../main_pdp/MainVenturePdpWrapper';
import {
  fetchApprovedVentureDetail,
  requestVentureConnection,
} from '../../services/investorDashboardApi';
import type {
  Connection,
  MatchCase,
  RecommendedVentureMatch,
  User,
  VentureDetail,
} from '../../types/nivesha';
import { formatINR, humanizeArrangement } from '../../utils/formatters';
import { EmptyPanel } from '../dashboard/DashboardShared';
import { ApprovedVentureDetailView } from './ApprovedVentureDetailView';
import {
  isAuthorizedInvestorConnection,
  selectAuthoritativeRecommendedVentures,
} from './InvestorShared';

interface ExploreVenturesSectionProps {
  ventures: VentureDetail[];
  matches: MatchCase[];
  recommendedMatches: RecommendedVentureMatch[];
  preferencesNotSet: boolean;
  connections: Connection[];
  currentUser: User | null;
  token: string;
  focusedVentureId?: string | null;
  onSelectVenture: (ventureId: string | null) => void;
  onConnectionCreated: (conn: Connection) => void;
  onOpenConversation: (connectionId: string) => void;
}

type FocusedViewMode = 'pdp' | 'data';

export function ExploreVenturesSection({
  ventures,
  matches,
  recommendedMatches,
  preferencesNotSet,
  connections,
  currentUser,
  token,
  focusedVentureId,
  onSelectVenture,
  onConnectionCreated,
  onOpenConversation,
}: ExploreVenturesSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [stageFilter, setStageFilter] = useState('ALL');
  const [arrangementFilter, setArrangementFilter] = useState('ALL');
  const [scopeFilter, setScopeFilter] = useState<'ALL' | 'RECOMMENDED'>('ALL');
  const [viewMode, setViewMode] = useState<FocusedViewMode>('pdp');

  const [pdpVenture, setPdpVenture] = useState<VentureDetail | null>(null);
  const [pdpLoading, setPdpLoading] = useState(false);
  const [pdpNotice, setPdpNotice] = useState<string | null>(null);
  const [pdpError, setPdpError] = useState<string | null>(null);

  const recommendedList = useMemo(
    () => selectAuthoritativeRecommendedVentures(ventures, recommendedMatches, matches),
    [ventures, recommendedMatches, matches],
  );
  const recommendedIdSet = useMemo(
    () => new Set(recommendedList.map((r) => r.venture.id)),
    [recommendedList],
  );
  const recommendedOrderMap = useMemo(
    () => new Map(recommendedList.map((r, idx) => [r.venture.id, idx])),
    [recommendedList],
  );

  const sectors = useMemo(
    () => Array.from(new Set(ventures.map((v) => v.sector).filter(Boolean))),
    [ventures],
  );
  const stages = useMemo(
    () => Array.from(new Set(ventures.map((v) => v.stage).filter(Boolean))),
    [ventures],
  );
  const arrangements = useMemo(
    () => Array.from(new Set(ventures.map((v) => v.proposed_arrangement).filter(Boolean))),
    [ventures],
  );

  const focusedConnection = focusedVentureId
    ? connections.find((c) => c.venture_id === focusedVentureId) || null
    : null;
  const isFocusedIdentityAuthorized = Boolean(
    focusedConnection && isAuthorizedInvestorConnection(focusedConnection),
  );

  // Fetch fresh approved VentureDetail whenever opening Venture PDP or when consent triad changes
  useEffect(() => {
    if (!focusedVentureId) {
      setPdpVenture(null);
      setPdpLoading(false);
      setPdpError(null);
      return;
    }
    if (viewMode !== 'pdp') {
      return;
    }
    let cancelled = false;
    // Clear prior detail state before refetching so revoked post-consent fields cannot persist in memory
    setPdpVenture(null);
    setPdpLoading(true);
    setPdpNotice(null);
    setPdpError(null);
    fetchApprovedVentureDetail(focusedVentureId, token)
      .then((full) => {
        if (!cancelled) {
          setPdpVenture(full);
          setPdpLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPdpError(err instanceof Error ? err.message : 'Unable to load venture PDP.');
          setPdpLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    focusedVentureId,
    viewMode,
    token,
    focusedConnection?.status,
    focusedConnection?.investor_consent,
    focusedConnection?.founder_consent,
    focusedConnection?.reviewer_approved,
  ]);

  const filteredVentures = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base =
      scopeFilter === 'RECOMMENDED'
        ? recommendedList.map((r) => r.venture)
        : ventures;

    return base
      .filter((v) => {
        if (sectorFilter !== 'ALL' && v.sector !== sectorFilter) return false;
        if (stageFilter !== 'ALL' && v.stage !== stageFilter) return false;
        if (arrangementFilter !== 'ALL' && v.proposed_arrangement !== arrangementFilter) {
          return false;
        }
        if (q) {
          const hay = `${v.company_name} ${v.sector} ${v.location} ${v.stage} ${v.tag_line}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const idxA = recommendedOrderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const idxB = recommendedOrderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        return idxA - idxB;
      });
  }, [
    ventures,
    recommendedList,
    recommendedOrderMap,
    searchQuery,
    sectorFilter,
    stageFilter,
    arrangementFilter,
    scopeFilter,
  ]);

  const openVentureInMode = (ventureId: string, mode: FocusedViewMode) => {
    setViewMode(mode);
    setPdpNotice(null);
    setPdpError(null);
    onSelectVenture(ventureId);
  };

  const handlePdpRequestConnection = async (ventureId: string, note?: string) => {
    setPdpNotice(null);
    setPdpError(null);
    try {
      const created = await requestVentureConnection(ventureId, note, token);
      onConnectionCreated(created);
      const updatedDetail = await fetchApprovedVentureDetail(ventureId, token);
      setPdpVenture(updatedDetail);
      setPdpNotice(
        'Interest submitted. Pending founder consent and Nivesha review approval.',
      );
    } catch (err) {
      setPdpError(err instanceof Error ? err.message : 'Unable to express interest.');
    }
  };

  if (focusedVentureId) {
    if (viewMode === 'data') {
      const summary = ventures.find((v) => v.id === focusedVentureId) || null;
      return (
        <div className="nv-workspace-content">
          <ApprovedVentureDetailView
            ventureId={focusedVentureId}
            initialSummary={summary}
            connection={focusedConnection}
            token={token}
            backLabel="Back to Explore Ventures"
            onBack={() => onSelectVenture(null)}
            onOpenPdp={() => setViewMode('pdp')}
            onConnectionCreated={onConnectionCreated}
            onOpenConversation={onOpenConversation}
          />
        </div>
      );
    }

    const activeDetail = pdpVenture;
    const ventureHeaderTitle =
      activeDetail?.company_name ||
      ventures.find((v) => v.id === focusedVentureId)?.company_name ||
      'Venture Showcase';

    return (
      <div className="nv-stack" style={{ padding: '16px 24px 36px' }}>
        <div className="nv-surface nv-surface-head" style={{ padding: '12px 18px', maxWidth: 1120, margin: '0 auto', width: '100%' }}>
          <div className="nv-inline-actions">
            <button
              type="button"
              className="nv-btn-secondary"
              onClick={() => onSelectVenture(null)}
            >
              ← Back to Explore Ventures
            </button>
            <span className="nv-row-primary">
              {ventureHeaderTitle}
            </span>
          </div>
          <button
            type="button"
            className="nv-btn-primary"
            onClick={() => setViewMode('data')}
          >
            Venture Data
          </button>
        </div>

        {pdpNotice && <div className="status-banner status-banner--success">{pdpNotice}</div>}
        {pdpError && <div className="status-banner status-banner--error">{pdpError}</div>}

        {activeDetail ? (
          <MainVenturePdpWrapper
            venture={activeDetail}
            currentUser={currentUser}
            isIdentityAuthorized={isFocusedIdentityAuthorized}
            onBack={() => onSelectVenture(null)}
            onOpenChat={onOpenConversation}
            onRequestConnection={handlePdpRequestConnection}
          />
        ) : pdpLoading ? (
          <div className="nv-surface">
            <p className="nv-muted">Loading venture PDP...</p>
          </div>
        ) : (
          <div className="nv-surface">
            <EmptyPanel
              title="Venture PDP Unavailable"
              message="Could not load the selected venture showcase."
              action={
                <button
                  type="button"
                  className="nv-btn-secondary"
                  onClick={() => onSelectVenture(null)}
                >
                  Back to Explore Ventures
                </button>
              }
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="nv-stack">
      {/* Compact single-row search & filters */}
      <div className="nv-surface nv-compact-filter-wrap">
        <div className="nv-compact-filter-row">
          <input
            type="search"
            className="field-input"
            placeholder="Search ventures..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search ventures"
          />
          <select
            className="field-input"
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            aria-label="Filter by industry"
          >
            <option value="ALL">All Industries</option>
            {sectors.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select
            className="field-input"
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            aria-label="Filter by stage"
          >
            <option value="ALL">All Stages</option>
            {stages.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select
            className="field-input"
            value={arrangementFilter}
            onChange={(e) => setArrangementFilter(e.target.value)}
            aria-label="Filter by arrangement"
          >
            <option value="ALL">All Arrangements</option>
            {arrangements.map((a) => (
              <option key={a} value={a}>{humanizeArrangement(a)}</option>
            ))}
          </select>
          <select
            className="field-input"
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value as 'ALL' | 'RECOMMENDED')}
            aria-label="Switch between All Ventures and Recommended Ventures"
          >
            <option value="ALL">All Ventures ({ventures.length})</option>
            <option value="RECOMMENDED">
              Recommended Ventures ({recommendedIdSet.size})
            </option>
          </select>
        </div>
      </div>

      {/* Three-Column Card Grid */}
      {filteredVentures.length === 0 ? (
        <div className="nv-surface">
          <EmptyPanel
            title={
              scopeFilter === 'RECOMMENDED'
                ? preferencesNotSet
                  ? 'Set your preferences first'
                  : 'No recommended ventures match current mandate'
                : 'No ventures match your filters'
            }
            message={
              scopeFilter === 'RECOMMENDED'
                ? preferencesNotSet
                  ? 'Recommended ventures appear after you save your Investment Preferences. You can still browse All Ventures.'
                  : 'Update your Investment Preferences or switch to All Ventures to browse every published opportunity.'
                : 'Adjust search or filter criteria to view approved opportunities.'
            }
            action={
              <button
                type="button"
                className="nv-btn-secondary"
                onClick={() => {
                  setSearchQuery('');
                  setSectorFilter('ALL');
                  setStageFilter('ALL');
                  setArrangementFilter('ALL');
                  setScopeFilter('ALL');
                }}
              >
                Show All Ventures
              </button>
            }
          />
        </div>
      ) : (
        <div className="nv-venture-grid">
          {filteredVentures.map((v) => (
            <article key={v.id} className="nv-venture-card">
              {v.hero_image_url && (
                <img
                  src={v.hero_image_url}
                  alt={v.company_name}
                  className="nv-venture-card-img"
                  loading="lazy"
                />
              )}
              <div className="nv-venture-card-body">
                <div>
                  <span className="nv-venture-card-sector">{v.sector}</span>
                  <h2 className="nv-venture-card-title">{v.company_name}</h2>
                  <p className="nv-venture-card-desc">
                    {v.tag_line || v.business_context}
                  </p>
                </div>

                <div className="nv-venture-card-foot">
                  <div className="nv-venture-card-meta">
                    <div>
                      <span className="nv-muted-sm">Capital Requirement</span>
                      <strong>{formatINR(v.capital_target)}</strong>
                    </div>
                    <div>
                      <span className="nv-muted-sm">Arrangement</span>
                      <strong>{humanizeArrangement(v.proposed_arrangement)}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="nv-btn-primary nv-venture-card-btn"
                    onClick={() => openVentureInMode(v.id, 'pdp')}
                  >
                    View Venture
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

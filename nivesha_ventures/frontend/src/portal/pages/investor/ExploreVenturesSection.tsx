import { useEffect, useMemo, useState } from 'react';
import { PortalVenturePage } from '../../components/PortalVenturePage';
import type { PortalVentureNotice } from '../../components/PortalVenturePage';
import {
  fetchApprovedVentureDetail,
  requestVentureConnection,
  sendInvestorConnectionMessage,
} from '../../services/investorDashboardApi';
import { PortalRequestError } from '../../services/session';
import type {
  Connection,
  InvestorMandate,
  MatchCase,
  RecommendedVentureMatch,
  User,
  VentureDetail,
} from '../../types/nivesha';
import { formatINR, humanizeArrangement } from '../../utils/formatters';
import { EmptyPanel } from '../dashboard/DashboardShared';
import {
  isAuthorizedInvestorConnection,
  selectAuthoritativeRecommendedVentures,
} from './InvestorShared';

interface ExploreVenturesSectionProps {
  ventures: VentureDetail[];
  matches: MatchCase[];
  recommendedMatches: RecommendedVentureMatch[];
  mandate: InvestorMandate | null;
  preferencesNotSet: boolean;
  connections: Connection[];
  currentUser: User | null;
  token: string;
  focusedVentureId?: string | null;
  onSelectVenture: (ventureId: string | null) => void;
  onConnectionCreated: (conn: Connection) => void;
  /** The server no longer lets this investor open the venture: forget everything loaded about it. */
  onAccessRefused: (ventureId: string) => void;
  onOpenConversation: (connectionId: string) => void;
  onOpenMeetings: () => void;
}

export function ExploreVenturesSection({
  ventures,
  matches,
  recommendedMatches,
  mandate,
  preferencesNotSet,
  connections,
  currentUser,
  token,
  focusedVentureId,
  onSelectVenture,
  onConnectionCreated,
  onAccessRefused,
  onOpenConversation,
  onOpenMeetings,
}: ExploreVenturesSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [stageFilter, setStageFilter] = useState('ALL');
  const [arrangementFilter, setArrangementFilter] = useState('ALL');
  const [scopeFilter, setScopeFilter] = useState<'ALL' | 'RECOMMENDED'>('ALL');

  const [pdpVenture, setPdpVenture] = useState<VentureDetail | null>(null);
  const [pdpLoading, setPdpLoading] = useState(false);
  const [pdpNotice, setPdpNotice] = useState<PortalVentureNotice | null>(null);
  const [pdpError, setPdpError] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);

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
  const focusedMatch = matches.find((m) => m.venture_id === focusedVentureId) || null;

  // Fetch fresh approved VentureDetail whenever opening Venture PDP or when consent triad changes
  useEffect(() => {
    if (!focusedVentureId) {
      setPdpVenture(null);
      setPdpLoading(false);
      setPdpError(null);
      return;
    }
    let cancelled = false;
    // Clear prior detail state before refetching so revoked post-consent fields cannot persist in memory
    // (a page without founder details stays on screen while it refreshes)
    setPdpVenture((prev) =>
      prev?.id === focusedVentureId && !prev.founder_identity_visible ? prev : null,
    );
    setPdpLoading(true);
    setPdpError(null);
    setRefused(false);
    fetchApprovedVentureDetail(focusedVentureId, token)
      .then((full) => {
        if (!cancelled) {
          setPdpVenture(full);
          setPdpLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const noAccess = err instanceof PortalRequestError && [401, 403, 404, 410].includes(err.status);
          if (noAccess) {
            setPdpVenture(null);
            setPdpNotice(null);
            onAccessRefused(focusedVentureId);
          }
          setRefused(noAccess);
          setPdpError(err instanceof PortalRequestError ? err.message : 'Please check your internet connection and try again.');
          setPdpLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    focusedVentureId,
    token,
    focusedConnection?.status,
    focusedConnection?.investor_consent,
    focusedConnection?.founder_consent,
    focusedConnection?.reviewer_approved,
    attempt,
    onAccessRefused,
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

  const openVenture = (ventureId: string) => {
    setPdpNotice(null);
    setPdpError(null);
    onSelectVenture(ventureId);
  };

  const askFounder = async (note: string) => {
    if (!focusedVentureId || sending) return;
    setPdpNotice(null);
    setSending(true);
    try {
      if (focusedConnection && isAuthorizedInvestorConnection(focusedConnection)) {
        await sendInvestorConnectionMessage(focusedConnection.id, note, token);
        onOpenConversation(focusedConnection.id);
      } else if (focusedConnection && focusedConnection.status !== 'DECLINED') {
        setPdpNotice({
          tone: 'success',
          text: 'You have already asked to connect. You can send questions here once the founder and our team approve.',
        });
      } else {
        onConnectionCreated(await requestVentureConnection(focusedVentureId, note, token));
        setPdpNotice({
          tone: 'success',
          text: 'Your question was sent with a request to connect. The founder and our team will review it.',
        });
      }
    } catch (err) {
      setPdpNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Your question could not be sent.' });
    } finally {
      setSending(false);
    }
  };

  const requestMeeting = () => {
    if (focusedMatch?.review_stage === 'APPROVED_FOR_FACILITATION') onOpenMeetings();
    else {
      setPdpNotice({
        tone: 'success',
        text: 'Meetings open after our team has reviewed your match with this venture. You can send a question now.',
      });
    }
  };

  if (focusedVentureId) {
    if (pdpVenture) {
      return (
        <PortalVenturePage
          venture={pdpVenture}
          viewer={currentUser}
          matchCase={focusedMatch}
          mandate={mandate}
          backLabel="Back to Explore Ventures"
          onBack={() => onSelectVenture(null)}
          onAskFounder={(note) => void askFounder(note)}
          onOpenChat={onOpenConversation}
          onRequestMeeting={requestMeeting}
          notice={pdpNotice}
          onDismissNotice={() => setPdpNotice(null)}
          header={
            pdpError && (
              <div className="status-banner status-banner--error" role="alert">
                <span>This page could not be refreshed, so it may be out of date.</span>{' '}
                <button type="button" className="nv-btn-secondary" onClick={() => setAttempt((n) => n + 1)}>
                  Try again
                </button>
              </div>
            )
          }
        />
      );
    }
    return (
      <div className="nv-workspace-content">
        <div className="nv-surface">
          {pdpLoading ? (
            <p className="nv-muted">Loading venture...</p>
          ) : (
            <EmptyPanel
              title="This venture could not be opened"
              message={pdpError || 'Please try again.'}
              action={
                <div className="nv-inline-actions">
                  {!refused && (
                    <button type="button" className="nv-btn-primary" onClick={() => setAttempt((n) => n + 1)}>
                      Try again
                    </button>
                  )}
                  <button type="button" className="nv-btn-secondary" onClick={() => onSelectVenture(null)}>
                    Back to Explore Ventures
                  </button>
                </div>
              }
            />
          )}
        </div>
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
                    onClick={() => openVenture(v.id)}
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

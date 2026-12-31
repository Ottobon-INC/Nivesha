import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addEnquiry,
  AdminDashboardSnapshot,
  adminWorkspaceStore,
  EnquiryChange,
  fetchAdminDashboardSnapshot,
  updateEnquiry,
} from '../services/adminDashboardApi';
import type {
  AdminActivityEvent,
  AdminCopilotMessage,
  AdminNavKey,
  DiscoveryMeetingRecord,
  DueDiligenceItem,
  EnquiryRow,
  ExtractedFieldDraft,
  ExtractionSessionRecord,
  FounderEnquiry,
  VentureSourceMaterial,
} from '../types/admin';
import type {
  AppointmentRequest,
  Connection,
  MatchCase,
  User,
  VentureDetail,
} from '../types/nivesha';
import {
  detectTranscriptVentureMismatch,
  extractStructuredDraftFromSource,
} from '../utils/adminCopilotEngine';
import { toFounderEnquiry, toInvestorEnquiry } from '../utils/enquiries';
import type { NewEnquiry } from '../utils/enquiries';
import { detectVentureCategory } from '../utils/ventureMapping';
import { BadgePill, EmptyPanel, LoadFailedPanel } from './dashboard/DashboardShared';
import { AdminCopilotPanel } from './admin/AdminCopilotPanel';
import { AdminMeetingsSection } from './admin/AdminMeetingsSection';
import { AccountsSection } from './admin/AccountsSection';
import { AdminOverviewSection } from './admin/AdminOverviewSection';
import { AdminVenturesSection } from './admin/AdminVenturesSection';
import { AdminVentureWorkspace } from './admin/AdminVentureWorkspace';
import { ConnectionsApprovalsSection } from './admin/ConnectionsApprovalsSection';
import { FounderEnquiriesSection } from './admin/FounderEnquiriesSection';
import { InvestorEnquiriesSection } from './admin/InvestorEnquiriesSection';
import { ReviewPublishSection } from './admin/ReviewPublishSection';
import { TemplatesSection } from './admin/TemplatesSection';
import type { MeetingTemplate, VentureTemplateSession } from '../types/templates';

interface AdminDashboardPageProps {
  adminUser: User | null;
  accessToken: string | null;
  authMode?: 'backend' | 'demo-local' | null;
  onSignOut: () => void;
}

const SIDEBAR_ITEMS: Array<{ key: AdminNavKey; label: string; subtitle: string }> = [
  { key: 'overview', label: 'Overview', subtitle: 'What needs your attention' },
  { key: 'accounts', label: 'Accounts', subtitle: 'Founders and investors who signed up' },
  { key: 'founder-enquiries', label: 'Founder Enquiries', subtitle: 'New founders who contacted you' },
  { key: 'investor-enquiries', label: 'Investor Enquiries', subtitle: 'New investors who contacted you' },
  { key: 'templates', label: 'Templates', subtitle: 'Questions to ask in the first meeting' },
  { key: 'ventures', label: 'Ventures', subtitle: 'Information, questions and checks' },
  { key: 'review-publish', label: 'Review & Publish', subtitle: 'Check a venture and show it to investors' },
  { key: 'connections', label: 'Connections & Approvals', subtitle: 'Matches and introductions' },
  { key: 'meetings', label: 'Meetings', subtitle: 'First meetings and investor meetings' },
];

/** What each section cannot be shown without. */
const SECTION_NEEDS: Record<string, string[] | undefined> = {
  overview: ['ventures', 'matches', 'connections', 'appointments'],
  accounts: ['accounts'],
  'founder-enquiries': ['enquiries', 'ventures'],
  'investor-enquiries': ['enquiries', 'mandates'],
  ventures: ['ventures'],
  templates: ['ventures'],
  'review-publish': ['ventures'],
  connections: ['connections', 'matches'],
  meetings: ['appointments'],
};

export function AdminDashboardPage({
  adminUser,
  accessToken,
  authMode,
  onSignOut,
}: AdminDashboardPageProps) {
  const [activeNav, setActiveNav] = useState<AdminNavKey>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [selectedVentureId, setSelectedVentureId] = useState<string | null>(null);
  const [reviewVentureId, setReviewVentureId] = useState<string | null>(null);

  // Persistent Right-Side Copilot UI state
  const [copilotCollapsed, setCopilotCollapsed] = useState(false);
  const [copilotMobileOpen, setCopilotMobileOpen] = useState(false);
  const [queuedPrompt, setQueuedPrompt] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<AdminDashboardSnapshot>({
    ventures: [],
    matches: [],
    connections: [],
    appointments: [],
    mandates: [],
    accounts: [],
    enquiries: [],
    failedParts: [],
    backendReachable: true,
    errorMessage: null,
  });

  // Scoped local workspace state for missing backend persistence layers
  // Enquiries saved in this browser before there was a shared list
  const [oldEnquiries, setOldEnquiries] = useState(() => adminWorkspaceStore.loadOldEnquiries());
  const [moving, setMoving] = useState(false);
  const [discoveryMeetings, setDiscoveryMeetings] = useState<DiscoveryMeetingRecord[]>(() =>
    adminWorkspaceStore.loadDiscoveryMeetings(),
  );

  const [sourcesByVenture, setSourcesByVenture] = useState<
    Record<string, VentureSourceMaterial[]>
  >({});
  const [draftsByVenture, setDraftsByVenture] = useState<Record<string, ExtractedFieldDraft[]>>({});
  const [diligenceOverridesByVenture, setDiligenceOverridesByVenture] = useState<
    Record<string, Record<string, Partial<DueDiligenceItem>>>
  >({});
  const [activityByVenture, setActivityByVenture] = useState<
    Record<string, AdminActivityEvent[]>
  >({});
  const [copilotMessagesByContext, setCopilotMessagesByContext] = useState<
    Record<string, AdminCopilotMessage[]>
  >({});
  const [templates, setTemplates] = useState<MeetingTemplate[]>(() =>
    adminWorkspaceStore.loadTemplates(),
  );
  const [templateSessionsByVenture, setTemplateSessionsByVenture] = useState<
    Record<string, VentureTemplateSession[]>
  >({});
  const [extractionSessionsByVenture, setExtractionSessionsByVenture] = useState<
    Record<string, ExtractionSessionRecord[]>
  >({});

  const loadSnapshot = useCallback(async () => {
    if (!accessToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const data = await fetchAdminDashboardSnapshot(accessToken);
    setSnapshot(data);

    // Hydrate persisted per-venture workspace records
    const srcMap: Record<string, VentureSourceMaterial[]> = {};
    const draftMap: Record<string, ExtractedFieldDraft[]> = {};
    const ddMap: Record<string, Record<string, Partial<DueDiligenceItem>>> = {};
    const actMap: Record<string, AdminActivityEvent[]> = {};
    const sessMap: Record<string, VentureTemplateSession[]> = {};
    for (const v of data.ventures) {
      srcMap[v.id] = adminWorkspaceStore.loadSources(v.id);
      draftMap[v.id] = adminWorkspaceStore.loadDrafts(v.id);
      ddMap[v.id] = adminWorkspaceStore.loadDiligenceOverrides(v.id);
      actMap[v.id] = adminWorkspaceStore.loadActivity(v.id);
      sessMap[v.id] = adminWorkspaceStore.loadVentureTemplateSessions(v.id);
    }
    setSourcesByVenture(srcMap);
    setDraftsByVenture(draftMap);
    setDiligenceOverridesByVenture(ddMap);
    setActivityByVenture(actMap);
    setTemplateSessionsByVenture(sessMap);
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const founderEnquiries = useMemo(
    () => snapshot.enquiries.filter((e) => e.role === 'FOUNDER').map(toFounderEnquiry),
    [snapshot.enquiries],
  );
  const investorEnquiries = useMemo(
    () => snapshot.enquiries.filter((e) => e.role === 'INVESTOR').map(toInvestorEnquiry),
    [snapshot.enquiries],
  );
  const adminId = adminUser?.id || 'admin';
  const copilotContextKey = selectedVentureId || '_global';

  useEffect(() => {
    if (!adminUser) return;
    setCopilotMessagesByContext((prev) => {
      if (prev[copilotContextKey]) return prev;
      return {
        ...prev,
        [copilotContextKey]: adminWorkspaceStore.loadCopilotMessages(adminId, copilotContextKey),
      };
    });
  }, [adminUser, adminId, copilotContextKey]);

  if (!adminUser || !accessToken) {
    return (
      <div className="dashboard-shell">
        <div className="nv-surface">
          <EmptyPanel
            title="Admin / Reviewer sign-in required"
            message="Please sign in through the Admin Portal to access Nivesha operational workflows."
            action={
              <button type="button" className="nv-btn-primary" onClick={onSignOut}>
                Go to Admin Login
              </button>
            }
          />
        </div>
      </div>
    );
  }

  const selectedVenture = selectedVentureId
    ? snapshot.ventures.find((v) => v.id === selectedVentureId) || null
    : null;

  const handleNavigate = (nav: AdminNavKey) => {
    if (nav !== 'ventures') {
      setSelectedVentureId(null);
    }
    setActiveNav(nav);
    setMobileNavOpen(false);
  };

  const handleOpenVenture = (ventureId: string) => {
    setSelectedVentureId(ventureId);
    setActiveNav('ventures');
    setMobileNavOpen(false);
  };

  const handleVentureUpdated = (updated: VentureDetail) => {
    setSnapshot((prev) => ({
      ...prev,
      ventures: prev.ventures.map((v) => (v.id === updated.id ? updated : v)),
    }));
  };

  const handleAddEnquiry = async (enquiry: NewEnquiry): Promise<EnquiryRow> => {
    const row = await addEnquiry(enquiry, accessToken);
    setSnapshot((prev) => ({ ...prev, enquiries: [row, ...prev.enquiries] }));
    return row;
  };

  const handleChangeEnquiry = async (id: string, change: EnquiryChange) => {
    const row = await updateEnquiry(id, change, accessToken);
    setSnapshot((prev) => ({ ...prev, enquiries: prev.enquiries.map((e) => (e.id === id ? row : e)) }));
  };

  /** One at a time, and each is removed from this browser only after the server has it. */
  const handleMoveOldEnquiries = async () => {
    setMoving(true);
    let left = oldEnquiries;
    try {
      while (left.length > 0) {
        await handleAddEnquiry(left[0]);
        left = left.slice(1);
        adminWorkspaceStore.saveOldEnquiries(left);
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Some enquiries were not moved. Please try again.');
    }
    setOldEnquiries(left);
    setMoving(false);
  };

  const handleSaveDiscoveryMeetings = (next: DiscoveryMeetingRecord[]) => {
    setDiscoveryMeetings(next);
    adminWorkspaceStore.saveDiscoveryMeetings(next);
  };

  const handleScheduleDiscoveryFromEnquiry = (enq: FounderEnquiry) => {
    const meeting: DiscoveryMeetingRecord = {
      id: `dm-${Date.now()}`,
      meetingKind: 'DISCOVERY',
      ventureId: enq.associatedVentureId || null,
      ventureName: enq.ventureName,
      founderName: enq.founderName,
      participants: `Nivesha Team, ${enq.founderName}`,
      purpose: `Initial Discovery Call (${enq.category})`,
      scheduledAt: 'Pending slot confirmation',
      status: 'Scheduled',
      notes: enq.briefSummary || '',
    };
    handleSaveDiscoveryMeetings([meeting, ...discoveryMeetings]);
    handleChangeEnquiry(enq.id, { status: 'MEETING_PLANNED' }).catch(() =>
      window.alert('The meeting is saved, but the enquiry still has its old status. Please change it by hand.'),
    );
    setActiveNav('meetings');
  };

  const handleStageVentureDraftFromEnquiry = (enq: FounderEnquiry) => {
    const matched = snapshot.ventures.find(
      (v) => v.company_name.toLowerCase() === enq.ventureName.toLowerCase(),
    );
    if (matched) {
      handleChangeEnquiry(enq.id, { ventureId: matched.id, status: 'CONVERTED' }).catch(() =>
        window.alert('The venture is open, but it was not linked to the enquiry. Please try again.'),
      );
      handleOpenVenture(matched.id);
      return;
    }
    window.alert(
      `This venture does not exist yet, and only its founder can create it.\nAsk ${enq.founderName} (${enq.email || enq.phone}) to join as a founder and add the venture.`,
    );
  };

  const handleAttachTranscriptToVenture = (
    ventureId: string,
    transcriptText: string,
    meetingTitle: string,
  ) => {
    const target = snapshot.ventures.find((v) => v.id === ventureId);
    if (!target) return;
    const prevSources = sourcesByVenture[ventureId] || [];
    const src: VentureSourceMaterial = {
      id: `src-tx-${Date.now()}`,
      ventureId,
      fileName: `${meetingTitle.replace(/\s+/g, '_')}.txt`,
      fileType: 'TRANSCRIPT',
      uploadDate: new Date().toISOString(),
      uploadedBy: adminUser.full_name,
      processingStatus: 'Extracted',
      confidentialityLevel: 'INTERNAL_ADMIN',
      version: 1,
      rawText: transcriptText,
    };
    const nextSources = [src, ...prevSources];
    adminWorkspaceStore.saveSources(ventureId, nextSources);
    setSourcesByVenture((prev) => ({ ...prev, [ventureId]: nextSources }));

    const extracted = extractStructuredDraftFromSource(src, target);
    const nextDrafts = [...extracted, ...(draftsByVenture[ventureId] || [])];
    adminWorkspaceStore.saveDrafts(ventureId, nextDrafts);
    setDraftsByVenture((prev) => ({ ...prev, [ventureId]: nextDrafts }));

    handleOpenVenture(ventureId);
  };

  const runV2CopilotExtraction = ({
    ventureId,
    template,
    transcriptName,
    transcriptText,
  }: {
    ventureId: string;
    template: MeetingTemplate;
    transcriptName: string;
    transcriptText: string;
  }): ExtractionSessionRecord | null => {
    const target = snapshot.ventures.find((v) => v.id === ventureId);
    if (!target) return null;
    const prevDrafts = draftsByVenture[ventureId] || [];
    const mismatch = detectTranscriptVentureMismatch(
      transcriptText,
      target,
      snapshot.ventures,
    );
    const src: VentureSourceMaterial = {
      id: `src-tpl-${Date.now()}`,
      ventureId,
      fileName: transcriptName,
      fileType: 'TRANSCRIPT',
      uploadDate: new Date().toISOString(),
      uploadedBy: adminUser.full_name,
      processingStatus: 'Extracted',
      confidentialityLevel: 'INTERNAL_ADMIN',
      version: 1,
      rawText: transcriptText,
      templateId: template.id,
      templateVersion: template.version,
    };
    const nextSources = [src, ...(sourcesByVenture[ventureId] || [])];
    adminWorkspaceStore.saveSources(ventureId, nextSources);
    setSourcesByVenture((p) => ({ ...p, [ventureId]: nextSources }));

    const extracted = extractStructuredDraftFromSource(
      src,
      target,
      template,
      prevDrafts,
      snapshot.ventures,
    );
    const nextDrafts = [...extracted, ...prevDrafts];
    adminWorkspaceStore.saveDrafts(ventureId, nextDrafts);
    setDraftsByVenture((p) => ({ ...p, [ventureId]: nextDrafts }));

    const preservedApprovedCount = prevDrafts.filter(
      (d) => d.reviewStatus === 'Approved',
    ).length;
    const sessionRecord: ExtractionSessionRecord = {
      id: `ext-sess-${Date.now()}`,
      ventureId,
      ventureName: target.company_name,
      industry: detectVentureCategory(target),
      templateId: template.id,
      templateVersion: template.version,
      sourceId: src.id,
      sourceName: src.fileName,
      extractedAt: new Date().toISOString(),
      extractedFieldCount: extracted.length,
      mismatchWarning: mismatch.warning,
      preservedApprovedCount,
    };
    setExtractionSessionsByVenture((p) => ({
      ...p,
      [ventureId]: [sessionRecord, ...(p[ventureId] || [])],
    }));

    const nextAct = adminWorkspaceStore.appendActivity(ventureId, {
      id: `act-${Date.now()}`,
      ventureId,
      timestamp: new Date().toISOString(),
      actor: adminUser.full_name,
      actorRole: 'COPILOT',
      eventType: 'COPILOT_EXTRACTION',
      summary: `Extracted ${extracted.length} field(s) using ${template.id} v${template.version}`,
    });
    setActivityByVenture((p) => ({ ...p, [ventureId]: nextAct }));
    return sessionRecord;
  };

  const handleSaveCopilotMessages = (next: AdminCopilotMessage[]) => {
    adminWorkspaceStore.saveCopilotMessages(adminId, copilotContextKey, next);
    setCopilotMessagesByContext((prev) => ({ ...prev, [copilotContextKey]: next }));
  };

  const activeTitle =
    selectedVenture && activeNav === 'ventures'
      ? selectedVenture.company_name
      : SIDEBAR_ITEMS.find((s) => s.key === activeNav)?.label || 'Admin Operations';

  return (
    <div className="nv-admin-shell">
      {mobileNavOpen && (
        <div
          className="nv-sidebar-backdrop is-open"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar (7 exact items) */}
      <aside
        className={`nv-sidebar nv-inv-sidebar ${mobileNavOpen ? 'is-open' : ''}`}
        aria-label="Admin dashboard navigation"
      >
        <div className="nv-sidebar-brand">
          <span className="nv-brand-name">Nivesha Admin</span>
        </div>

        <nav className="nv-nav-list">
          {SIDEBAR_ITEMS.map((item) => {
            const isActive = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`nv-nav-item ${isActive ? 'is-active' : ''}`}
                onClick={() => handleNavigate(item.key)}
              >
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="nv-sidebar-foot">
          <div className="nv-sidebar-user">{adminUser.full_name}</div>
          <div className="nv-muted" style={{ fontSize: 11, marginBottom: 8 }}>
            Reviewer / Admin Desk
          </div>
          <button
            type="button"
            className="nv-btn-secondary"
            style={{ width: '100%', fontSize: 12, padding: '6px 10px' }}
            onClick={onSignOut}
          >
            Sign Out
          </button>
        </div>
      </aside>

      {/* Center Workspace */}
      <div className="nv-admin-main">
        <header className="nv-topbar nv-inv-topbar">
          <div className="nv-topbar-left">
            <button
              type="button"
              className="nv-menu-toggle"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle navigation menu"
            >
              Menu
            </button>
            <div>
              <h1 className="nv-topbar-title">{activeTitle}</h1>
              <div className="nv-muted" style={{ fontSize: 11.5 }}>
                {SIDEBAR_ITEMS.find((s) => s.key === activeNav)?.subtitle || 'Venture Operations Workspace'}
              </div>
            </div>
          </div>

          <div className="nv-topbar-right">
            <button
              type="button"
              className="nv-btn-secondary nv-mobile-copilot-btn"
              onClick={() => setCopilotMobileOpen(true)}
            >
              Copilot
            </button>
            <button
              type="button"
              className="nv-btn-secondary"
              onClick={() => void loadSnapshot()}
              disabled={loading}
            >
              Refresh
            </button>

            <div className="nv-account-wrap">
              <button
                type="button"
                className="nv-account-btn"
                aria-expanded={accountMenuOpen}
                onClick={() => setAccountMenuOpen((o) => !o)}
              >
                <span className="nv-avatar-circle">{adminUser.full_name.charAt(0).toUpperCase()}</span>
                <span className="nv-account-name">{adminUser.full_name}</span>
              </button>

              {accountMenuOpen && (
                <div className="nv-account-menu" role="menu">
                  <div className="nv-account-menu-head">
                    <strong>{adminUser.full_name}</strong>
                    <span>{adminUser.email}</span>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className="nv-account-menu-item"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setProfileModalOpen(true);
                    }}
                  >
                    Admin Profile
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="nv-account-menu-item nv-account-menu-item--danger"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onSignOut();
                    }}
                  >
                    Sign Out
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              className="nv-btn-secondary"
              onClick={onSignOut}
            >
              Sign Out
            </button>
          </div>
        </header>

        <main className="nv-admin-workspace">
          {snapshot.errorMessage && (
            <div className="status-banner status-banner--error">{snapshot.errorMessage}</div>
          )}

          {loading ? (
            <div className="nv-surface">
              <p className="nv-muted">Loading Nivesha Admin Operations...</p>
            </div>
          ) : (SECTION_NEEDS[activeNav] ?? []).some((part) => snapshot.failedParts.includes(part)) ? (
            <LoadFailedPanel onRetry={() => void loadSnapshot()} />
          ) : (
            <>
              {activeNav === 'overview' && (
                <AdminOverviewSection
                  ventures={snapshot.ventures}
                  matches={snapshot.matches}
                  connections={snapshot.connections}
                  appointments={snapshot.appointments}
                  accounts={snapshot.failedParts.includes('accounts') ? null : snapshot.accounts}
                  enquiriesFailed={snapshot.failedParts.includes('enquiries')}
                  founderEnquiries={founderEnquiries}
                  investorEnquiries={investorEnquiries}
                  discoveryMeetings={discoveryMeetings}
                  onNavigate={handleNavigate}
                  onOpenVenture={handleOpenVenture}
                />
              )}

              {activeNav === 'accounts' && (
                <AccountsSection
                  accounts={snapshot.accounts}
                  mandates={snapshot.mandates}
                  onOpenVenture={handleOpenVenture}
                />
              )}

              {(activeNav === 'founder-enquiries' || activeNav === 'investor-enquiries') && oldEnquiries.length > 0 && (
                <div className="status-banner status-banner--info" style={{ marginBottom: 16 }}>
                  {oldEnquiries.length === 1 ? '1 enquiry is' : `${oldEnquiries.length} enquiries are`} still saved only in
                  this browser.{' '}
                  <button type="button" className="nv-link-btn" disabled={moving} onClick={() => void handleMoveOldEnquiries()}>
                    {moving ? 'Moving...' : 'Move to the shared list'}
                  </button>
                </div>
              )}

              {activeNav === 'founder-enquiries' && (
                <FounderEnquiriesSection
                  enquiries={founderEnquiries}
                  onAdd={handleAddEnquiry}
                  onChange={handleChangeEnquiry}
                  onScheduleDiscovery={handleScheduleDiscoveryFromEnquiry}
                  onOpenVenture={handleOpenVenture}
                  onStageVentureDraft={handleStageVentureDraftFromEnquiry}
                />
              )}

              {activeNav === 'investor-enquiries' && (
                <InvestorEnquiriesSection
                  enquiries={investorEnquiries}
                  mandates={snapshot.mandates}
                  onAdd={handleAddEnquiry}
                  onChange={handleChangeEnquiry}
                />
              )}

              {activeNav === 'ventures' &&
                (selectedVenture ? (
                  <AdminVentureWorkspace
                    ventureSummary={selectedVenture}
                    token={accessToken}
                    adminName={adminUser.full_name}
                    adminUser={adminUser}
                    matches={snapshot.matches}
                    connections={snapshot.connections}
                    appointments={snapshot.appointments}
                    sources={sourcesByVenture[selectedVenture.id] || []}
                    drafts={draftsByVenture[selectedVenture.id] || []}
                    diligenceOverrides={diligenceOverridesByVenture[selectedVenture.id] || {}}
                    workspaceActivity={activityByVenture[selectedVenture.id] || []}
                    onBack={() => setSelectedVentureId(null)}
                    onVentureUpdated={handleVentureUpdated}
                    onSaveSources={(next) => {
                      adminWorkspaceStore.saveSources(selectedVenture.id, next);
                      setSourcesByVenture((prev) => ({ ...prev, [selectedVenture.id]: next }));
                    }}
                    onSaveDrafts={(next) => {
                      adminWorkspaceStore.saveDrafts(selectedVenture.id, next);
                      setDraftsByVenture((prev) => ({ ...prev, [selectedVenture.id]: next }));
                    }}
                    onSaveDiligenceOverrides={(next) => {
                      adminWorkspaceStore.saveDiligenceOverrides(selectedVenture.id, next);
                      setDiligenceOverridesByVenture((prev) => ({
                        ...prev,
                        [selectedVenture.id]: next,
                      }));
                    }}
                    onAppendActivity={(ev) => {
                      const next = adminWorkspaceStore.appendActivity(selectedVenture.id, {
                        ...ev,
                        id: `act-${Date.now()}`,
                        ventureId: selectedVenture.id,
                        timestamp: new Date().toISOString(),
                      });
                      setActivityByVenture((prev) => ({ ...prev, [selectedVenture.id]: next }));
                    }}
                    onOpenReviewQueue={(vid) => {
                      setReviewVentureId(vid);
                      setSelectedVentureId(null);
                      setActiveNav('review-publish');
                    }}
                    onAskCopilot={(prompt) => {
                      setCopilotCollapsed(false);
                      setQueuedPrompt(prompt);
                    }}
                  />
                ) : (
                  <AdminVenturesSection
                    ventures={snapshot.ventures}
                    diligenceOverridesByVenture={diligenceOverridesByVenture}
                    onOpenVenture={handleOpenVenture}
                  />
                ))}

              {activeNav === 'templates' && (
                <TemplatesSection
                  templates={templates}
                  ventures={snapshot.ventures}
                  draftsByVenture={draftsByVenture}
                  sessionsByVenture={templateSessionsByVenture}
                  onSaveTemplates={(next) => {
                    setTemplates(next);
                    adminWorkspaceStore.saveTemplates(next);
                  }}
                  onStartMeetingSession={(vid, tpl, coverage) => {
                    const prev = templateSessionsByVenture[vid] || [];
                    const sess: VentureTemplateSession = {
                      id: `tpl-sess-${Date.now()}`,
                      ventureId: vid,
                      templateId: tpl.id,
                      templateVersion: tpl.version,
                      templateName: tpl.name,
                      meetingStage: tpl.meetingStage,
                      startedAt: new Date().toISOString(),
                      questionStates: coverage,
                    };
                    const next = [sess, ...prev];
                    adminWorkspaceStore.saveVentureTemplateSessions(vid, next);
                    setTemplateSessionsByVenture((p) => ({ ...p, [vid]: next }));
                  }}
                  onExtractTranscriptWithTemplate={(params) => {
                    runV2CopilotExtraction(params);
                    handleOpenVenture(params.ventureId);
                  }}
                />
              )}

              {activeNav === 'review-publish' && (
                <ReviewPublishSection
                  ventures={snapshot.ventures}
                  initialVentureId={reviewVentureId}
                  draftsByVenture={draftsByVenture}
                  token={accessToken}
                  adminName={adminUser.full_name}
                  onVentureUpdated={handleVentureUpdated}
                  onOpenVenture={handleOpenVenture}
                  onRecordAudit={(vid, summary) => {
                    const next = adminWorkspaceStore.appendActivity(vid, {
                      id: `act-${Date.now()}`,
                      ventureId: vid,
                      timestamp: new Date().toISOString(),
                      actor: adminUser.full_name,
                      actorRole: 'REVIEWER',
                      eventType: 'PUBLISHED',
                      summary,
                    });
                    setActivityByVenture((prev) => ({ ...prev, [vid]: next }));
                  }}
                />
              )}

              {activeNav === 'connections' && (
                <ConnectionsApprovalsSection
                  connections={snapshot.connections}
                  matches={snapshot.matches}
                  ventures={snapshot.ventures}
                  mandates={snapshot.mandates}
                  token={accessToken}
                  onConnectionUpdated={(updated: Connection) => {
                    setSnapshot((prev) => ({
                      ...prev,
                      connections: prev.connections.map((c) =>
                        c.id === updated.id ? updated : c,
                      ),
                    }));
                  }}
                  onMatchUpdated={(updated: MatchCase) => {
                    setSnapshot((prev) => {
                      const exists = prev.matches.some((m) => m.id === updated.id);
                      return {
                        ...prev,
                        matches: exists
                          ? prev.matches.map((m) => (m.id === updated.id ? updated : m))
                          : [updated, ...prev.matches],
                      };
                    });
                  }}
                />
              )}

              {activeNav === 'meetings' && (
                <AdminMeetingsSection
                  discoveryMeetings={discoveryMeetings}
                  appointments={snapshot.appointments}
                  ventures={snapshot.ventures}
                  token={accessToken}
                  onSaveDiscoveryMeetings={handleSaveDiscoveryMeetings}
                  onAppointmentUpdated={(updated: AppointmentRequest) => {
                    setSnapshot((prev) => ({
                      ...prev,
                      appointments: prev.appointments.map((a) =>
                        a.id === updated.id ? updated : a,
                      ),
                    }));
                  }}
                  onAttachTranscriptToVenture={handleAttachTranscriptToVenture}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Persistent Right-Side Admin Copilot */}
      <AdminCopilotPanel
        token={accessToken}
        selectedVenture={selectedVenture}
        allVentures={snapshot.ventures}
        sources={selectedVenture ? sourcesByVenture[selectedVenture.id] || [] : []}
        drafts={selectedVenture ? draftsByVenture[selectedVenture.id] || [] : []}
        messages={copilotMessagesByContext[copilotContextKey] || []}
        templates={templates}
        extractionSessions={
          selectedVenture
            ? extractionSessionsByVenture[selectedVenture.id] || []
            : Object.values(extractionSessionsByVenture).flat()
        }
        collapsed={copilotCollapsed}
        mobileOpen={copilotMobileOpen}
        queuedPrompt={queuedPrompt}
        onClearQueuedPrompt={() => setQueuedPrompt(null)}
        onToggleCollapse={() => setCopilotCollapsed((c) => !c)}
        onCloseMobile={() => setCopilotMobileOpen(false)}
        onSaveMessages={handleSaveCopilotMessages}
        onSelectVenture={handleOpenVenture}
        onExtractWithTemplate={runV2CopilotExtraction}
      />

      {profileModalOpen && (
        <div className="nv-modal-backdrop" onClick={() => setProfileModalOpen(false)}>
          <div className="nv-modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="nv-surface-head">
              <h2 className="nv-section-title" style={{ margin: 0 }}>Admin Profile</h2>
              <button type="button" className="nv-btn-secondary" onClick={() => setProfileModalOpen(false)}>
                Close
              </button>
            </div>
            <p className="nv-muted">
              {adminUser.full_name} · {adminUser.email} · Admin
            </p>
            {authMode !== 'backend' && <BadgePill label="Offline demo" tone="partial" />}
          </div>
        </div>
      )}
    </div>
  );
}

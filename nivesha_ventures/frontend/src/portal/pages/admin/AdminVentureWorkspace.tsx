import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import {
  fetchAdminVentureDetail,
  patchAdminVenture,
} from '../../services/adminDashboardApi';
import type {
  AdminActivityEvent,
  DiligenceItemStatus,
  DiligenceVisibility,
  DueDiligenceItem,
  ExtractedFieldDraft,
  InfoClassification,
  SourceConfidentialityLevel,
  SourceMaterialType,
  VentureSourceMaterial,
  VentureWorkspaceTab,
} from '../../types/admin';
import type {
  AppointmentRequest,
  Connection,
  MatchCase,
  User,
  VentureDetail,
} from '../../types/nivesha';
import { MainVenturePdpWrapper } from '../../main_pdp/MainVenturePdpWrapper';
import { VentureProfilePanel } from './VentureProfilePanel';
import { PermissionsPanel } from './PermissionsPanel';
import { FounderIntelligencePanel } from './FounderIntelligencePanel';
import { FounderIntelligenceReviewPanel } from './FounderIntelligenceReviewPanel';
import { selectV2TemplateForVenture } from '../../data/meetingTemplates';
import {
  extractStructuredDraftFromSource,
  detectTranscriptVentureMismatch,
} from '../../utils/adminCopilotEngine';
import {
  buildCanonicalV2QuestionAnswers,
  buildVenturePatchFromQuestionEdit,
} from '../../utils/v2TemplateQa';
import {
  buildVentureDiligenceChecklist,
  computeDiligenceProgress,
} from '../../utils/adminDiligenceTemplates';
import { formatDateShort, formatINR, getPublicationBadge, humanizeArrangement } from '../../utils/formatters';
import {
  detectVentureCategory,
  extractArrangementTermsRows,
  extractCapitalAlreadyInvested,
  extractGrowthProjectionRows,
  extractHistoricalPerformanceRows,
  resolveStoryText,
} from '../../utils/ventureMapping';
import { BadgePill, EmptyPanel, KeyValueRows } from '../dashboard/DashboardShared';

interface AdminVentureWorkspaceProps {
  ventureSummary: VentureDetail;
  token: string;
  adminName: string;
  adminUser?: User | null;
  matches: MatchCase[];
  connections: Connection[];
  appointments: AppointmentRequest[];
  sources: VentureSourceMaterial[];
  drafts: ExtractedFieldDraft[];
  diligenceOverrides: Record<string, Partial<DueDiligenceItem>>;
  workspaceActivity: AdminActivityEvent[];
  onBack: () => void;
  onVentureUpdated: (updated: VentureDetail) => void;
  onSaveSources: (next: VentureSourceMaterial[]) => void;
  onSaveDrafts: (next: ExtractedFieldDraft[]) => void;
  onSaveDiligenceOverrides: (next: Record<string, Partial<DueDiligenceItem>>) => void;
  onAppendActivity: (event: Omit<AdminActivityEvent, 'id' | 'ventureId' | 'timestamp'>) => void;
  onOpenReviewQueue: (ventureId: string) => void;
  onAskCopilot: (prompt: string) => void;
}

const TABS: Array<{ key: VentureWorkspaceTab; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'information', label: 'Venture Information' },
  { key: 'documents', label: 'Documents & Sources' },
  { key: 'diligence', label: 'Due Diligence' },
  { key: 'investment', label: 'Investment Details' },
  { key: 'engagement', label: 'Investor Engagement' },
  { key: 'activity', label: 'Activity History' },
];

export function AdminVentureWorkspace({
  ventureSummary,
  token,
  adminName,
  adminUser,
  matches,
  connections,
  appointments,
  sources,
  drafts,
  diligenceOverrides,
  workspaceActivity,
  onBack,
  onVentureUpdated,
  onSaveSources,
  onSaveDrafts,
  onSaveDiligenceOverrides,
  onAppendActivity,
  onOpenReviewQueue,
  onAskCopilot,
}: AdminVentureWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<VentureWorkspaceTab>('overview');
  const [venture, setVenture] = useState<VentureDetail>(ventureSummary);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [savingMsg, setSavingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Documents upload state
  const [docName, setDocName] = useState('');
  const [docType, setDocType] = useState<SourceMaterialType>('TRANSCRIPT');
  const [docConf, setDocConf] = useState<SourceConfidentialityLevel>('INTERNAL_ADMIN');
  const [docText, setDocText] = useState('');
  const [viewingSourceId, setViewingSourceId] = useState<string | null>(null);

  // Due diligence editor state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemFindingInput, setItemFindingInput] = useState('');
  const [itemStatusInput, setItemStatusInput] = useState<DiligenceItemStatus>('Under Review');
  const [itemMissingInput, setItemMissingInput] = useState('');
  const [itemRiskInput, setItemRiskInput] = useState('');
  const [itemVisInput, setItemVisInput] = useState<DiligenceVisibility>('Post-Consent');
  const [itemNaReason, setItemNaReason] = useState('');

  // V2 9-Question Founder Meeting Q&A accordion & edit state
  const [expandedQuestionId, setExpandedQuestionId] = useState<string | null>('Q1-COMMON');
  const [editingQuestionNum, setEditingQuestionNum] = useState<number | null>(null);
  const [editAnswerText, setEditAnswerText] = useState('');
  const [editCapitalTargetInput, setEditCapitalTargetInput] = useState('');
  const [editArrangementInput, setEditArrangementInput] = useState('');
  const [savingQa, setSavingQa] = useState(false);
  const [savingFields, setSavingFields] = useState(false);
  const [showSourceHistory, setShowSourceHistory] = useState(false);
  const [showingPdp, setShowingPdp] = useState(false);

  useEffect(() => {
    setShowingPdp(false);
    let cancelled = false;
    setLoadingDetail(true);
    setVenture(ventureSummary);
    fetchAdminVentureDetail(ventureSummary.id, token)
      .then((full) => {
        if (!cancelled) {
          setVenture(full);
          setLoadingDetail(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ventureSummary.id, token]);

  const category = detectVentureCategory(venture);
  const pubBadge = getPublicationBadge(venture.verification_status);
  const diligenceItems = useMemo(
    () => buildVentureDiligenceChecklist(venture, diligenceOverrides),
    [venture, diligenceOverrides],
  );
  const diligenceProgress = useMemo(
    () => computeDiligenceProgress(venture, diligenceItems),
    [venture, diligenceItems],
  );

  const ventureMatches = matches.filter((m) => m.venture_id === venture.id);
  const ventureConns = connections.filter((c) => c.venture_id === venture.id);
  const ventureAppts = appointments.filter((a) => a.venture_id === venture.id);

  const activeTemplate = useMemo(() => selectV2TemplateForVenture(venture), [venture]);
  const v2QaRecords = useMemo(() => buildCanonicalV2QuestionAnswers(venture), [venture]);
  const docMismatch = useMemo(
    () => (docText.trim() ? detectTranscriptVentureMismatch(docText, venture) : { mismatch: false, warning: null }),
    [docText, venture],
  );

  const handleFilePicked = (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setDocName(file.name);
    const ext = file.name.split('.').pop()?.toUpperCase() || '';
    if (ext === 'PDF') setDocType('PDF');
    else if (ext === 'DOCX' || ext === 'DOC') setDocType('DOCX');
    else if (ext === 'PPT' || ext === 'PPTX') setDocType('PPTX');
    else if (ext === 'TXT' || ext === 'CSV' || ext === 'MD') setDocType('TXT');
    else if (ext === 'MP3' || ext === 'WAV' || ext === 'M4A') setDocType('AUDIO');

    if (['TXT', 'MD', 'CSV', 'JSON'].includes(ext)) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setDocText(reader.result);
        }
      };
      reader.readAsText(file);
    } else {
      setDocText(
        `[Binary ${ext || 'Document'} metadata registered: ${file.name} (${Math.round(file.size / 1024)} KB). Paste extracted text or await backend /api/admin/ventures/${venture.id}/documents binary parser.]`,
      );
    }
  };

  const handleAddSource = (extractNow: boolean) => {
    if (!docName.trim() && !docText.trim()) return;
    const fileName = docName.trim() || `Discovery_Note_${sources.length + 1}.txt`;
    const sameNamePrev = sources.filter((s) => s.fileName === fileName);
    const newSource: VentureSourceMaterial = {
      id: `src-${Date.now()}`,
      ventureId: venture.id,
      fileName,
      fileType: docType,
      uploadDate: new Date().toISOString(),
      uploadedBy: adminName,
      processingStatus: extractNow ? 'Extracted' : 'Uploaded',
      confidentialityLevel: docConf,
      version: sameNamePrev.length + 1,
      rawText: docText.trim(),
    };
    const nextSources = [newSource, ...sources];
    onSaveSources(nextSources);
    onAppendActivity({
      actor: adminName,
      actorRole: 'REVIEWER',
      eventType: 'SOURCE_UPLOADED',
      summary: `Uploaded ${newSource.fileName} (v${newSource.version}, ${newSource.confidentialityLevel})`,
    });

    if (extractNow) {
      const extracted = extractStructuredDraftFromSource(newSource, venture, activeTemplate, drafts);
      onSaveDrafts([...extracted, ...drafts]);
      onAppendActivity({
        actor: 'Admin Copilot',
        actorRole: 'COPILOT',
        eventType: 'COPILOT_EXTRACTION',
        summary: `Extracted ${extracted.length} V2 structured draft field(s) from ${newSource.fileName}`,
      });
      setSavingMsg(
        `Uploaded ${newSource.fileName} and staged ${extracted.length} V2 draft field(s) in Venture Information (canonical DB unchanged until Admin saves).`,
      );
      setActiveTab('information');
    } else {
      setSavingMsg(`Saved source ${newSource.fileName} (v${newSource.version}).`);
    }

    setDocName('');
    setDocText('');
  };

  const handleExtractFromExistingSource = (src: VentureSourceMaterial) => {
    const extracted = extractStructuredDraftFromSource(src, venture, activeTemplate, drafts);
    onSaveSources(
      sources.map((s) => (s.id === src.id ? { ...s, processingStatus: 'Extracted' } : s)),
    );
    onSaveDrafts([...extracted, ...drafts]);
    onAppendActivity({
      actor: 'Admin Copilot',
      actorRole: 'COPILOT',
      eventType: 'COPILOT_EXTRACTION',
      summary: `Extracted ${extracted.length} V2 draft field(s) from ${src.fileName} (v${src.version})`,
    });
    setSavingMsg(`Staged ${extracted.length} extracted field(s) from ${src.fileName}.`);
    setActiveTab('information');
  };

  // Structured profile fields: persisted through the same backend PATCH as the Q&A editor. The record is re-read
  // first so a save never overwrites changes made elsewhere since this view loaded.
  const handleSaveProfileFields = async (payload: Record<string, unknown>, changedLabels: string[], sectionTitle: string) => {
    setSavingFields(true);
    setSavingMsg(null);
    setErrorMsg(null);
    try {
      const latest = await fetchAdminVentureDetail(venture.id, token);
      if (latest.id !== venture.id || latest.version !== venture.version) {
        setVenture(latest);
        onVentureUpdated(latest);
        throw new Error(`the venture was updated elsewhere (now v${latest.version}). The latest record has been loaded; please re-apply your edit.`);
      }
      const updated = await patchAdminVenture(venture.id, payload, token);
      setVenture(updated);
      onVentureUpdated(updated);
      onAppendActivity({
        actor: adminName,
        actorRole: 'REVIEWER',
        eventType: 'ADMIN_CORRECTION',
        summary: `Updated ${sectionTitle}: ${changedLabels.join(', ')} (v${updated.version}).`,
      });
      setSavingMsg(`Saved ${changedLabels.length} field(s) in ${sectionTitle} to the backend database (Venture v${updated.version}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? `Backend save failed (edits retained): ${err.message}` : 'Backend save failed; edits retained.');
      throw err;
    } finally {
      setSavingFields(false);
    }
  };

  const handleSaveQaQuestion = async (questionNum: number) => {
    if (!editAnswerText.trim() || savingQa) return;
    setSavingQa(true);
    setSavingMsg(null);
    setErrorMsg(null);
    try {
      const parsedCapital = Number(editCapitalTargetInput);
      const payload = buildVenturePatchFromQuestionEdit({
        venture,
        questionNumber: questionNum,
        editedAnswer: editAnswerText,
        structuredPatch:
          questionNum === 4
            ? {
                capitalTarget:
                  editCapitalTargetInput.trim() && Number.isFinite(parsedCapital) && parsedCapital > 0
                    ? parsedCapital
                    : undefined,
                proposedArrangement: editArrangementInput.trim() || undefined,
              }
            : undefined,
      });
      const updated = await patchAdminVenture(venture.id, payload, token);
      setVenture(updated);
      onVentureUpdated(updated);
      onAppendActivity({
        actor: adminName,
        actorRole: 'REVIEWER',
        eventType: 'ADMIN_CORRECTION',
        summary: `Saved Q${questionNum} answer & canonical fields to backend (v${updated.version}).`,
      });
      setSavingMsg(`Saved Q${questionNum} to backend database (Venture v${updated.version}).`);
      setEditingQuestionNum(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Backend save failed (draft retained): ${err.message}`
          : 'Backend save failed; unsaved changes retained.',
      );
    } finally {
      setSavingQa(false);
    }
  };

  const handleSaveDiligenceItem = async (item: DueDiligenceItem) => {
    setSavingMsg(null);
    setErrorMsg(null);
    const nextOverrides: Record<string, Partial<DueDiligenceItem>> = {
      ...diligenceOverrides,
      [item.id]: {
        reviewerFinding: itemFindingInput,
        verificationStatus: itemStatusInput,
        missingInformation: itemMissingInput,
        riskOrDiscrepancy: itemRiskInput,
        investorVisibility: itemVisInput,
        notApplicableReason: itemStatusInput === 'Not Applicable' ? itemNaReason : undefined,
        reviewer: adminName,
        lastReviewedDate: new Date().toISOString().slice(0, 10),
      },
    };
    onSaveDiligenceOverrides(nextOverrides);

    // Sync pillar finding to real backend PATCH /api/ventures/{id}
    const mappedBackendStatus =
      itemStatusInput === 'Verified'
        ? 'VERIFIED'
        : itemStatusInput === 'Discrepancy Identified'
        ? 'OPEN_QUESTION'
        : 'PARTIALLY_VERIFIED';

    const nextFindings = {
      ...venture.due_diligence_findings,
      [item.pillarKey]: {
        status: mappedBackendStatus,
        note: itemFindingInput || item.requirement,
        updated_by: adminName,
      },
    };

    try {
      const updated = await patchAdminVenture(
        venture.id,
        { due_diligence_findings: nextFindings },
        token,
      );
      setVenture(updated);
      onVentureUpdated(updated);
      onAppendActivity({
        actor: adminName,
        actorRole: 'REVIEWER',
        eventType: 'DILIGENCE_FINDING',
        summary: `Updated "${item.requirement}" -> ${itemStatusInput} (synced to backend pillar ${item.pillarKey})`,
      });
      setSavingMsg(`Saved diligence finding for "${item.requirement}" to backend.`);
      setEditingItemId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save diligence finding.');
    }
  };

  const handleDraftAction = (
    draftId: string,
    reviewStatus: ExtractedFieldDraft['reviewStatus'],
    classification?: InfoClassification,
    editedVal?: string,
  ) => {
    const next = drafts.map((d) =>
      d.id === draftId
        ? {
            ...d,
            reviewStatus,
            classification: classification || d.classification,
            extractedValue: editedVal !== undefined ? editedVal : d.extractedValue,
            updatedAt: new Date().toISOString(),
          }
        : d,
    );
    onSaveDrafts(next);
    onAppendActivity({
      actor: adminName,
      actorRole: 'REVIEWER',
      eventType: 'ADMIN_CORRECTION',
      summary: `Marked draft field (${reviewStatus})`,
    });
  };

  // Synthesize real backend timestamps + workspace events for Activity History
  const combinedActivity = useMemo(() => {
    const backendEvents: AdminActivityEvent[] = [
      {
        id: `sys-created-${venture.id}`,
        ventureId: venture.id,
        timestamp: venture.created_at,
        actor: venture.founder_name,
        actorRole: 'FOUNDER',
        eventType: 'VENTURE_CREATED',
        summary: `Venture record created (${venture.company_name}, status ${venture.verification_status})`,
      },
      ...ventureMatches.map((m) => ({
        id: `sys-mc-${m.id}`,
        ventureId: venture.id,
        timestamp: m.created_at,
        actor: 'Matching Engine / Reviewer',
        actorRole: 'SYSTEM' as const,
        eventType: 'ENGAGEMENT_CHANGE' as const,
        summary: `Match ${m.mandate_id}: ${m.outcome} · stage ${m.review_stage}`,
      })),
      ...ventureConns.map((c) => ({
        id: `sys-conn-${c.id}`,
        ventureId: venture.id,
        timestamp: c.connected_at || c.created_at,
        actor: c.investor_name,
        actorRole: 'INVESTOR' as const,
        eventType: 'ENGAGEMENT_CHANGE' as const,
        summary: `Connection ${c.status} (Investor consent: ${c.investor_consent}, Founder consent: ${c.founder_consent}, Reviewer: ${c.reviewer_approved})`,
      })),
      ...ventureAppts.map((a) => ({
        id: `sys-appt-${a.id}`,
        ventureId: venture.id,
        timestamp: a.created_at,
        actor: a.investor_name || 'Investor',
        actorRole: 'INVESTOR' as const,
        eventType: 'MEETING_UPDATE' as const,
        summary: `Appointment ${a.status}: ${a.meeting_purpose}`,
      })),
    ];

    return [...workspaceActivity, ...backendEvents].sort((a, b) =>
      b.timestamp.localeCompare(a.timestamp),
    );
  }, [workspaceActivity, venture, ventureMatches, ventureConns, ventureAppts]);

  if (showingPdp) {
    return (
      <div className="nv-stack">
        <div className="nv-surface nv-surface-head">
          <div className="nv-inline-actions">
            <button
              type="button"
              className="nv-btn-secondary"
              onClick={() => setShowingPdp(false)}
            >
              ← Back to Venture Workspace
            </button>
            <div>
              <strong style={{ fontSize: 14 }}>PDP Preview · {venture.company_name}</strong>
              <div className="nv-muted" style={{ fontSize: 12 }}>
                Live rendered Venture PDP view from canonical record (v{venture.version ?? 1})
              </div>
            </div>
          </div>
          <BadgePill label={pubBadge.label} tone={pubBadge.tone} />
        </div>
        <MainVenturePdpWrapper
          venture={venture}
          currentUser={adminUser || null}
          isIdentityAuthorized={true}
          onBack={() => setShowingPdp(false)}
        />
      </div>
    );
  }

  return (
    <div className="nv-stack">
      <div className="nv-surface nv-surface-head">
        <div className="nv-inline-actions">
          <button type="button" className="nv-btn-secondary" onClick={onBack}>
            ← Back to Ventures
          </button>
          <div>
            <h2 className="nv-section-title" style={{ margin: 0 }}>{venture.company_name}</h2>
            <span className="nv-muted">
              {category} · {venture.founder_name} · v{venture.version ?? 1}
              {loadingDetail ? ' · Syncing detail...' : ''}
            </span>
          </div>
        </div>
        <div className="nv-inline-actions">
          <BadgePill label={pubBadge.label} tone={pubBadge.tone} />
          <BadgePill
            label={`Diligence: ${diligenceProgress.reviewedCount}/${diligenceProgress.applicableCount}`}
            tone={diligenceProgress.overallStatus === 'Review Completed' ? 'verified' : 'partial'}
          />
          <button
            type="button"
            className="nv-btn-primary"
            onClick={() => setShowingPdp(true)}
          >
            Preview Venture
          </button>
        </div>
      </div>

      {savingMsg && <div className="status-banner status-banner--success">{savingMsg}</div>}
      {errorMsg && <div className="status-banner status-banner--error">{errorMsg}</div>}

      <div className="nv-subtabs" role="tablist" aria-label="Venture workspace tabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={activeTab === t.key}
            className={`nv-subtab-btn ${activeTab === t.key ? 'is-active' : ''}`}
            onClick={() => setActiveTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <section className="nv-surface">
          <div className="nv-surface-head">
            <h3 className="nv-section-title" style={{ margin: 0 }}>Venture Overview</h3>
            <div className="nv-inline-actions" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="nv-btn-secondary" onClick={() => setActiveTab('documents')}>
                Upload Materials
              </button>
              <button
                type="button"
                className="nv-btn-secondary"
                onClick={() => onAskCopilot(`Summarize missing information and key terms for ${venture.company_name}.`)}
              >
                Extract / Ask Copilot
              </button>
              <button type="button" className="nv-btn-secondary" onClick={() => setActiveTab('diligence')}>
                Open Due Diligence
              </button>
              <button type="button" className="nv-btn-secondary" onClick={() => onOpenReviewQueue(venture.id)}>
                Review &amp; Publish
              </button>
              <button type="button" className="nv-btn-primary" onClick={() => setShowingPdp(true)}>
                Preview Venture
              </button>
            </div>
          </div>

          <KeyValueRows
            rows={[
              { label: 'Venture Name', value: venture.company_name },
              { label: 'Founder', value: `${venture.founder_name} (${venture.founder_title || 'Founder'})` },
              { label: 'Category', value: `${category} (${venture.sector})` },
              { label: 'Business Description', value: venture.tag_line || venture.business_context },
              { label: 'Location', value: venture.location },
              { label: 'Current Business Stage', value: venture.stage },
              { label: 'Funding Requirement', value: formatINR(venture.capital_target) },
              { label: 'Proposed Arrangement', value: humanizeArrangement(venture.proposed_arrangement) },
              { label: 'Due Diligence Status', value: `${diligenceProgress.overallStatus} (${diligenceProgress.reviewedCount}/${diligenceProgress.applicableCount} items verified)` },
              { label: 'Publication Status', value: `${pubBadge.label} (${venture.verification_status})` },
              { label: 'Last Updated', value: formatDateShort(venture.created_at) },
            ]}
          />
        </section>
      )}

      {/* TAB 2: VENTURE INFORMATION (Copilot Drafts + V2 9-Question Founder Meeting Q&A) */}
      {activeTab === 'information' && (
        <div className="nv-stack">
          <section className="nv-surface">
            <div className="nv-surface-head">
              <div>
                <h3 className="nv-section-title" style={{ margin: 0 }}>
                  Copilot-Extracted Draft Fields ({drafts.length})
                </h3>
                <span className="nv-muted">
                  Extracted drafts retain source quotes, period/unit metadata, and prior approved values until Admin saves to canonical DB.
                </span>
              </div>
              <button type="button" className="nv-btn-secondary" onClick={() => setActiveTab('documents')}>
                + Upload Source to Extract
              </button>
            </div>

            {drafts.length === 0 ? (
              <EmptyPanel
                title="No staged Copilot draft fields yet"
                message="Upload a meeting transcript or use Admin Copilot (Extract Meeting) to stage V2 Q1–Q9 drafts."
              />
            ) : (
              <table className="nv-table">
                <thead>
                  <tr>
                    <th>Question &amp; Field</th>
                    <th>Extracted vs. Previous Value</th>
                    <th>Source Grounding</th>
                    <th>Period / Type</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {drafts.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <strong>{d.questionId || `Area ${d.discoveryArea}`}</strong>
                        <div className="nv-muted">
                          {d.fieldLabel} ({d.templateId || activeTemplate.id} v{d.templateVersion || 2})
                        </div>
                      </td>
                      <td>
                        <div><strong>{d.extractedValue}</strong></div>
                        {(d.conflictDetected || d.previousApprovedValue) && (
                          <div style={{ color: d.conflictDetected ? '#9a3412' : 'var(--ink-muted)', fontSize: 12 }}>
                            Previous approved: {d.previousApprovedValue || d.publishedValue}
                          </div>
                        )}
                        {d.ventureMismatchDetected && (
                          <div style={{ color: '#b91c1c', fontSize: 11 }}>Mismatch warning flagged</div>
                        )}
                      </td>
                      <td>
                        <div>{d.sourceReference}{d.pageOrTimestamp ? ` · ${d.pageOrTimestamp}` : ''}</div>
                        <div className="nv-muted" style={{ fontSize: 11 }}>“{d.sourceQuote}”</div>
                      </td>
                      <td style={{ fontSize: 12 }}>
                        <div>{d.financialPeriod || 'Current'}</div>
                        <div className="nv-muted">{d.historicalOrProjected || 'Not Applicable'}</div>
                      </td>
                      <td>
                        <BadgePill label={d.classification} tone={d.classification === 'Conflicting' ? 'risk' : 'partial'} />
                        <div style={{ marginTop: 4 }}>
                          <BadgePill label={d.reviewStatus} tone={d.reviewStatus === 'Approved' ? 'verified' : 'locked'} />
                        </div>
                      </td>
                      <td>
                        <div className="nv-inline-actions">
                          <button
                            type="button"
                            className="nv-link-btn"
                            onClick={() => handleDraftAction(d.id, 'Approved')}
                          >
                            Approve Draft
                          </button>
                          <button
                            type="button"
                            className="nv-link-btn"
                            onClick={() => handleDraftAction(d.id, 'Clarification Requested')}
                          >
                            Clarify
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Structured, industry-specific venture information (Label: Value) from the stored record */}
          <section className="nv-surface">
            <VentureProfilePanel venture={venture} onSave={handleSaveProfileFields} saving={savingFields} />
          </section>

          {/* Founder permissions (Admin-only; recorded and resolved by the agent server, never stored in the browser) */}
          <PermissionsPanel ventureId={venture.id} token={token} />

          {/* Source history: founder meeting narrative answers (original question records, kept for traceability) */}
          <section className="nv-surface">
            <div className="nv-surface-head">
              <div>
                <h3 className="nv-section-title" style={{ margin: 0 }}>Source History &mdash; Founder Meeting Answers</h3>
                <span className="nv-muted">
                  Narrative answers recorded against the original questions ({activeTemplate.id} v{activeTemplate.version}). Shown for reference and traceability.
                </span>
              </div>
              <button type="button" className="nv-btn-secondary" aria-expanded={showSourceHistory} onClick={() => setShowSourceHistory((v) => !v)}>
                {showSourceHistory ? 'Hide Details' : `View Details (${v2QaRecords.length})`}
              </button>
            </div>

            {showSourceHistory && (
            <div className="nv-stack" style={{ gap: 10, marginTop: 12 }}>
              {v2QaRecords.map((qa) => {
                const isExpanded = expandedQuestionId === qa.questionId;
                const isEditing = editingQuestionNum === qa.questionNumber;
                const stagedForQ = drafts.filter((d) => d.questionId === qa.questionId);
                return (
                  <article
                    key={qa.questionId}
                    style={{
                      border: '1px solid var(--border-stone)',
                      borderRadius: 10,
                      background: '#fff',
                      overflow: 'hidden',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedQuestionId(isExpanded ? null : qa.questionId)
                      }
                      style={{
                        width: '100%',
                        padding: '12px 14px',
                        background: isExpanded ? '#faf8f5' : '#fff',
                        border: 'none',
                        textAlign: 'left',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 13 }}>
                            Q{qa.questionNumber}. {qa.questionTitle}
                          </strong>
                          <BadgePill
                            label={qa.questionScope === 'INDUSTRY_SPECIFIC' ? 'Industry' : 'Common'}
                            tone={qa.questionScope === 'INDUSTRY_SPECIFIC' ? 'verified' : 'partial'}
                          />
                          {stagedForQ.length > 0 && (
                            <BadgePill label={`${stagedForQ.length} Copilot draft`} tone="risk" />
                          )}
                        </div>
                        {!isExpanded && (
                          <div className="nv-muted" style={{ fontSize: 12, marginTop: 4 }}>
                            {qa.approvedAnswer.split('\n')[0].slice(0, 140)}
                          </div>
                        )}
                      </div>
                      <span className="nv-muted" style={{ fontSize: 12 }}>
                        {isExpanded ? 'Hide' : 'Expand'}
                      </span>
                    </button>

                    {isExpanded && (
                      <div style={{ padding: '12px 14px', borderTop: '1px solid var(--border-stone)' }}>
                        <p className="nv-muted" style={{ fontSize: 12, margin: '0 0 8px' }}>
                          Prompt: {qa.questionText}
                        </p>
                        <div className="nv-inline-actions" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
                          <BadgePill label={qa.verificationStatus} tone={qa.verificationStatus === 'Independently Verified' ? 'verified' : 'partial'} />
                          <BadgePill label={qa.confidentialityLevel} tone="locked" />
                        </div>

                        {isEditing ? (
                          <div className="nv-form-grid" style={{ marginBottom: 12 }}>
                            <label className="nv-field">
                              <span>Approved Answer Summary (Reconciles to Canonical Record)</span>
                              <textarea
                                rows={4}
                                className="field-input"
                                value={editAnswerText}
                                onChange={(e) => setEditAnswerText(e.target.value)}
                              />
                            </label>
                            {qa.questionNumber === 4 && (
                              <div className="nv-field-row-2">
                                <label className="nv-field">
                                  <span>Capital Target (INR)</span>
                                  <input
                                    type="number"
                                    className="field-input"
                                    value={editCapitalTargetInput}
                                    onChange={(e) => setEditCapitalTargetInput(e.target.value)}
                                  />
                                </label>
                                <label className="nv-field">
                                  <span>Proposed Arrangement</span>
                                  <input
                                    className="field-input"
                                    value={editArrangementInput}
                                    onChange={(e) => setEditArrangementInput(e.target.value)}
                                  />
                                </label>
                              </div>
                            )}
                            <div className="nv-inline-actions">
                              <button
                                type="button"
                                className="nv-btn-primary"
                                disabled={savingQa}
                                onClick={() => void handleSaveQaQuestion(qa.questionNumber)}
                              >
                                {savingQa ? 'Saving to Backend...' : 'Save to Canonical DB'}
                              </button>
                              <button
                                type="button"
                                className="nv-btn-secondary"
                                disabled={savingQa}
                                onClick={() => setEditingQuestionNum(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div
                              style={{
                                whiteSpace: 'pre-wrap',
                                fontSize: 13,
                                background: '#faf8f5',
                                padding: 10,
                                borderRadius: 6,
                                marginBottom: 10,
                              }}
                            >
                              {qa.approvedAnswer}
                            </div>

                            {qa.structuredFields.length > 0 && (
                              <KeyValueRows
                                rows={qa.structuredFields.map((sf) => ({
                                  label: `${sf.label}${sf.historicalOrProjected && sf.historicalOrProjected !== 'Not Applicable' ? ` (${sf.historicalOrProjected})` : ''}`,
                                  value: sf.value,
                                }))}
                              />
                            )}

                            <div className="nv-inline-actions" style={{ marginTop: 10 }}>
                              <button
                                type="button"
                                className="nv-btn-secondary"
                                onClick={() => {
                                  setEditingQuestionNum(qa.questionNumber);
                                  setEditAnswerText(qa.approvedAnswer);
                                  setEditCapitalTargetInput(String(venture.capital_target || ''));
                                  setEditArrangementInput(venture.proposed_arrangement || '');
                                }}
                              >
                                Edit Answer
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: DOCUMENTS & SOURCES */}
      {activeTab === 'documents' && (
        <div className="nv-stack">
          {/* Founder Intelligence via the agent server (Admin-only; permission-enforced; drafts never published) */}
          <FounderIntelligencePanel venture={venture} token={token} />
          <FounderIntelligenceReviewPanel venture={venture} token={token} />

          <section className="nv-surface">
            <div className="nv-surface-head">
              <div>
                <h3 className="nv-section-title" style={{ margin: 0 }}>
                  Upload Discovery Materials &amp; Evidence
                </h3>
                <span className="nv-muted">
                  Uploaded documents remain internal/private and NEVER become investor-visible automatically.
                </span>
              </div>
            </div>

            <div className="nv-form-grid">
              <div className="nv-field-row-2">
                <label className="nv-field">
                  <span>Attach File (TXT, PDF, DOCX, PPTX, Audio)</span>
                  <input type="file" className="field-input" onChange={handleFilePicked} />
                </label>
                <label className="nv-field">
                  <span>Document / Source Name</span>
                  <input
                    className="field-input"
                    value={docName}
                    onChange={(e) => setDocName(e.target.value)}
                    placeholder="e.g. Discovery_Transcript_Dec17.txt"
                  />
                </label>
              </div>
              <div className="nv-field-row-2">
                <label className="nv-field">
                  <span>Source Type</span>
                  <select
                    className="field-input"
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as SourceMaterialType)}
                  >
                    <option value="TRANSCRIPT">Meeting Transcript</option>
                    <option value="PASTE_TEXT">Pasted Text</option>
                    <option value="TXT">TXT Document</option>
                    <option value="DOCX">DOCX Document</option>
                    <option value="PDF">PDF Document</option>
                    <option value="PPTX">PPT / PPTX Presentation</option>
                    <option value="AUDIO">Audio Recording</option>
                    <option value="SUPPORTING_DOC">Supporting Financial / Diligence Evidence</option>
                  </select>
                </label>
                <label className="nv-field">
                  <span>Confidentiality Level</span>
                  <select
                    className="field-input"
                    value={docConf}
                    onChange={(e) => setDocConf(e.target.value as SourceConfidentialityLevel)}
                  >
                    <option value="INTERNAL_ADMIN">Internal Admin / Reviewer Only</option>
                    <option value="FOUNDER_PRIVATE">Founder Private</option>
                    <option value="INVESTOR_POST_CONSENT">Investor Post-Consent Only</option>
                  </select>
                </label>
              </div>
              <label className="nv-field">
                <span>Transcript / Document Text (for immediate Copilot extraction)</span>
                <textarea
                  rows={4}
                  className="field-input"
                  value={docText}
                  onChange={(e) => setDocText(e.target.value)}
                  placeholder="Paste discovery transcript or document text (e.g. Capital target: ₹25 Lakhs, Monthly revenue: ₹4.5 Lakhs, Risks: ...)"
                />
              </label>
              {docMismatch.mismatch && (
                <div className="status-banner status-banner--error">
                  <strong>Venture Mismatch Warning:</strong> {docMismatch.warning}
                </div>
              )}
              <div className="nv-inline-actions">
                <button
                  type="button"
                  className="nv-btn-primary"
                  onClick={() => handleAddSource(true)}
                >
                  Upload &amp; Extract with Copilot
                </button>
                <button
                  type="button"
                  className="nv-btn-secondary"
                  onClick={() => handleAddSource(false)}
                >
                  Upload Only
                </button>
              </div>
            </div>
          </section>

          <section className="nv-surface">
            <h3 className="nv-section-title">Venture Source Materials ({sources.length})</h3>
            {sources.length === 0 ? (
              <EmptyPanel
                title="No uploaded sources yet"
                message="Upload transcripts, presentations, or supporting financial evidence above."
              />
            ) : (
              <table className="nv-table">
                <thead>
                  <tr>
                    <th>Source ID</th>
                    <th>File Name</th>
                    <th>Type</th>
                    <th>Version</th>
                    <th>Confidentiality</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sources.map((s) => (
                    <tr key={s.id}>
                      <td><code>{s.id}</code></td>
                      <td>
                        <strong>{s.fileName}</strong>
                        <div className="nv-muted">Uploaded by {s.uploadedBy} · {formatDateShort(s.uploadDate)}</div>
                      </td>
                      <td>{s.fileType}</td>
                      <td>v{s.version}</td>
                      <td><BadgePill label={s.confidentialityLevel} tone="locked" /></td>
                      <td><BadgePill label={s.processingStatus} tone={s.processingStatus === 'Extracted' ? 'verified' : 'partial'} /></td>
                      <td>
                        <div className="nv-inline-actions">
                          <button
                            type="button"
                            className="nv-link-btn"
                            onClick={() => setViewingSourceId(viewingSourceId === s.id ? null : s.id)}
                          >
                            {viewingSourceId === s.id ? 'Hide' : 'View'}
                          </button>
                          <button
                            type="button"
                            className="nv-link-btn"
                            onClick={() => handleExtractFromExistingSource(s)}
                          >
                            Extract
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {viewingSourceId && (
              <div className="nv-surface" style={{ marginTop: 12, background: '#faf8f5' }}>
                <strong>Source Content Preview</strong>
                <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, marginTop: 8 }}>
                  {sources.find((s) => s.id === viewingSourceId)?.rawText || 'Empty source'}
                </pre>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: DUE DILIGENCE (Common + Category + Arrangement) */}
      {activeTab === 'diligence' && (
        <section className="nv-surface">
          <div className="nv-surface-head">
            <div>
              <h3 className="nv-section-title" style={{ margin: 0 }}>
                Venture-Specific Due Diligence ({category} · {humanizeArrangement(venture.proposed_arrangement)})
              </h3>
              <span className="nv-muted">
                Progress: {diligenceProgress.reviewedCount} of {diligenceProgress.applicableCount} applicable items verified · Status: {diligenceProgress.overallStatus} (No artificial safety score)
              </span>
            </div>
            <button
              type="button"
              className="nv-btn-secondary"
              onClick={() =>
                onAskCopilot(
                  `What information is still required for ${venture.company_name}? Summarize unresolved diligence items.`,
                )
              }
            >
              Ask Copilot Missing Items
            </button>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className="nv-table">
              <thead>
                <tr>
                  <th>Requirement &amp; Group</th>
                  <th>Founder Declaration</th>
                  <th>Supporting Evidence</th>
                  <th>Reviewer Finding</th>
                  <th>Status &amp; Visibility</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {diligenceItems.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.requirement}</strong>
                      <div className="nv-muted">{item.group}</div>
                      {item.missingInformation && (
                        <div style={{ color: '#9a3412', fontSize: 11 }}>
                          Missing: {item.missingInformation}
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: 12 }}>{item.founderClaim}</td>
                    <td style={{ fontSize: 12 }}>{item.supportingEvidence}</td>
                    <td style={{ fontSize: 12 }}>{item.reviewerFinding}</td>
                    <td>
                      <BadgePill
                        label={item.verificationStatus}
                        tone={
                          item.verificationStatus === 'Verified'
                            ? 'verified'
                            : item.verificationStatus === 'Discrepancy Identified'
                            ? 'risk'
                            : 'partial'
                        }
                      />
                      <div className="nv-muted" style={{ fontSize: 11, marginTop: 4 }}>
                        {item.investorVisibility}
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="nv-link-btn"
                        onClick={() => {
                          setEditingItemId(item.id);
                          setItemFindingInput(item.reviewerFinding);
                          setItemStatusInput(item.verificationStatus);
                          setItemMissingInput(item.missingInformation);
                          setItemRiskInput(item.riskOrDiscrepancy);
                          setItemVisInput(item.investorVisibility);
                          setItemNaReason(item.notApplicableReason || '');
                        }}
                      >
                        Record Finding
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {editingItemId && (() => {
            const target = diligenceItems.find((i) => i.id === editingItemId);
            if (!target) return null;
            return (
              <div className="nv-surface" style={{ marginTop: 14, background: '#faf8f5' }}>
                <div className="nv-surface-head">
                  <strong>Update Due Diligence Finding · {target.requirement}</strong>
                  <button type="button" className="nv-link-btn" onClick={() => setEditingItemId(null)}>
                    Cancel
                  </button>
                </div>
                <div className="nv-form-grid">
                  <div className="nv-field-row-2">
                    <label className="nv-field">
                      <span>Verification Status (Authorized Reviewer Only)</span>
                      <select
                        className="field-input"
                        value={itemStatusInput}
                        onChange={(e) => setItemStatusInput(e.target.value as DiligenceItemStatus)}
                      >
                        <option value="Not Started">Not Started</option>
                        <option value="Pending Evidence">Pending Evidence</option>
                        <option value="Under Review">Under Review</option>
                        <option value="Verified">Verified</option>
                        <option value="Discrepancy Identified">Discrepancy Identified</option>
                        <option value="Not Applicable">Not Applicable</option>
                      </select>
                    </label>
                    <label className="nv-field">
                      <span>Investor Visibility Permission</span>
                      <select
                        className="field-input"
                        value={itemVisInput}
                        onChange={(e) => setItemVisInput(e.target.value as DiligenceVisibility)}
                      >
                        <option value="Pre-Consent">Pre-Consent</option>
                        <option value="Post-Consent">Post-Consent</option>
                        <option value="Internal Only">Internal Only</option>
                      </select>
                    </label>
                  </div>
                  {itemStatusInput === 'Not Applicable' && (
                    <label className="nv-field">
                      <span>Reason Not Applicable *</span>
                      <input
                        className="field-input"
                        value={itemNaReason}
                        onChange={(e) => setItemNaReason(e.target.value)}
                      />
                    </label>
                  )}
                  <label className="nv-field">
                    <span>Reviewer Finding</span>
                    <textarea
                      rows={2}
                      className="field-input"
                      value={itemFindingInput}
                      onChange={(e) => setItemFindingInput(e.target.value)}
                    />
                  </label>
                  <div className="nv-field-row-2">
                    <label className="nv-field">
                      <span>Missing Information</span>
                      <input
                        className="field-input"
                        value={itemMissingInput}
                        onChange={(e) => setItemMissingInput(e.target.value)}
                      />
                    </label>
                    <label className="nv-field">
                      <span>Identified Risk / Discrepancy</span>
                      <input
                        className="field-input"
                        value={itemRiskInput}
                        onChange={(e) => setItemRiskInput(e.target.value)}
                      />
                    </label>
                  </div>
                  <div>
                    <button
                      type="button"
                      className="nv-btn-primary"
                      onClick={() => handleSaveDiligenceItem(target)}
                    >
                      Save Finding to Venture Record
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {/* TAB 5: INVESTMENT DETAILS (Canonical mapping reuse) */}
      {activeTab === 'investment' && (
        <section className="nv-surface">
          <h3 className="nv-section-title">Investment &amp; Financial Summary (Canonical Data)</h3>
          <KeyValueRows
            rows={[
              { label: 'Funding Requirement', value: formatINR(venture.capital_target) },
              {
                label: 'Ticket Range',
                value:
                  venture.ticket_min || venture.ticket_max
                    ? `${venture.ticket_min ? formatINR(venture.ticket_min) : 'Flexible'} – ${venture.ticket_max ? formatINR(venture.ticket_max) : 'Flexible'}`
                    : 'Pending clarification',
              },
              { label: 'Existing Capital Invested', value: extractCapitalAlreadyInvested(venture) },
              { label: 'Use of Funds', value: resolveStoryText(venture, 'use_of_capital') || resolveStoryText(venture, 'capital_requirement') || 'Not yet provided' },
              { label: 'Proposed Arrangement', value: humanizeArrangement(venture.proposed_arrangement) },
              { label: 'Proposed Terms', value: resolveStoryText(venture, 'investment_proposal') || 'Pending final agreement' },
              ...extractArrangementTermsRows(venture),
              { label: 'Relevant Risks', value: resolveStoryText(venture, 'risks_and_dependencies') || 'Not yet provided' },
            ]}
          />
          <h4 className="nv-section-title" style={{ marginTop: 18 }}>Historical Financial Position</h4>
          <KeyValueRows rows={extractHistoricalPerformanceRows(venture)} />
          <h4 className="nv-section-title" style={{ marginTop: 18 }}>Growth Projections (Non-Guaranteed)</h4>
          <KeyValueRows rows={extractGrowthProjectionRows(venture)} />
        </section>
      )}

      {/* TAB 6: INVESTOR ENGAGEMENT */}
      {activeTab === 'engagement' && (
        <div className="nv-stack">
          <section className="nv-surface">
            <h3 className="nv-section-title">Investor Matches ({ventureMatches.length})</h3>
            {ventureMatches.length === 0 ? (
              <EmptyPanel title="No match cases" message="Run matching in Connections & Approvals." />
            ) : (
              <table className="nv-table">
                <thead>
                  <tr>
                    <th>Investor / Firm</th>
                    <th>Outcome</th>
                    <th>Review Stage</th>
                    <th>Version</th>
                  </tr>
                </thead>
                <tbody>
                  {ventureMatches.map((m) => (
                    <tr key={m.id}>
                      <td><strong>{m.mandate_id}</strong></td>
                      <td>{m.outcome}</td>
                      <td><BadgePill label={m.review_stage} tone="partial" /></td>
                      <td>v{m.venture_version} / m{m.mandate_version}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="nv-surface">
            <h3 className="nv-section-title">Connections &amp; Approvals ({ventureConns.length})</h3>
            {ventureConns.length === 0 ? (
              <EmptyPanel title="No connections yet" message="No investors have expressed interest yet." />
            ) : (
              <table className="nv-table">
                <thead>
                  <tr>
                    <th>Investor</th>
                    <th>Status</th>
                    <th>Consent Triad</th>
                  </tr>
                </thead>
                <tbody>
                  {ventureConns.map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.investor_name}</strong> ({c.investor_firm || 'Investor'})</td>
                      <td><BadgePill label={c.status} tone={c.status === 'CONNECTED' ? 'verified' : 'partial'} /></td>
                      <td>
                        Investor: {c.investor_consent ? 'Yes' : 'No'} · Founder:{' '}
                        {c.founder_consent ? 'Yes' : 'No'} · Reviewer:{' '}
                        {c.reviewer_approved ? 'Approved' : 'Pending'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="nv-surface">
            <h3 className="nv-section-title">Scheduled Facilitation Meetings ({ventureAppts.length})</h3>
            {ventureAppts.length === 0 ? (
              <EmptyPanel title="No facilitation meetings" message="No meeting requests exist for this venture." />
            ) : (
              <table className="nv-table">
                <thead>
                  <tr>
                    <th>Investor</th>
                    <th>Purpose</th>
                    <th>Proposed Times</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {ventureAppts.map((a) => (
                    <tr key={a.id}>
                      <td><strong>{a.investor_name}</strong></td>
                      <td>{a.meeting_purpose}</td>
                      <td>{(a.preferred_times || []).join(', ') || 'Pending'}</td>
                      <td><BadgePill label={a.status} tone={a.status === 'CONFIRMED_SIMULATED' ? 'verified' : 'partial'} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}

      {/* TAB 7: ACTIVITY HISTORY */}
      {activeTab === 'activity' && (
        <section className="nv-surface">
          <h3 className="nv-section-title">Venture Activity &amp; Audit History ({combinedActivity.length})</h3>
          {combinedActivity.length === 0 ? (
            <EmptyPanel title="No activity logged" message="Actions on this venture will appear chronologically." />
          ) : (
            <ul className="nv-flat-list">
              {combinedActivity.map((ev) => (
                <li key={ev.id} className="nv-flat-row">
                  <div>
                    <div className="nv-inline-actions">
                      <span className="nv-row-primary">{ev.summary}</span>
                      <BadgePill label={ev.eventType} tone="locked" />
                    </div>
                    <span className="nv-muted">
                      {ev.actor} ({ev.actorRole}) · {formatDateShort(ev.timestamp)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

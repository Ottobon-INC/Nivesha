import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import {
  GENERAL_ENTERPRISE_V2_TEMPLATE,
  selectV2TemplateForVenture,
} from '../../data/meetingTemplates';
import { askAdminCopilotApi, extractCopilotV2Api } from '../../services/adminDashboardApi';
import type {
  AdminCopilotMessage,
  ExtractedFieldDraft,
  ExtractionSessionRecord,
  VentureSourceMaterial,
} from '../../types/admin';
import type { VentureDetail } from '../../types/nivesha';
import type { MeetingTemplate } from '../../types/templates';
import {
  answerAdminCopilotDeterministic,
  detectTranscriptVentureMismatch,
} from '../../utils/adminCopilotEngine';
import { detectVentureCategory } from '../../utils/ventureMapping';
import { BadgePill } from '../dashboard/DashboardShared';

interface AdminCopilotPanelProps {
  token: string;
  selectedVenture: VentureDetail | null;
  allVentures: VentureDetail[];
  sources: VentureSourceMaterial[];
  drafts: ExtractedFieldDraft[];
  messages: AdminCopilotMessage[];
  templates?: MeetingTemplate[];
  extractionSessions?: ExtractionSessionRecord[];
  collapsed: boolean;
  mobileOpen: boolean;
  queuedPrompt: string | null;
  onClearQueuedPrompt: () => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSaveMessages: (next: AdminCopilotMessage[]) => void;
  onSelectVenture?: (ventureId: string) => void;
  onExtractWithTemplate?: (params: {
    ventureId: string;
    template: MeetingTemplate;
    transcriptName: string;
    transcriptText: string;
  }) => ExtractionSessionRecord | null;
}

const SUGGESTED_PROMPTS_GLOBAL = [
  'Which ventures have pending due diligence?',
  "What is Garuda's production budget?",
  'What is the repayment structure of Apex Precision Engineering?',
  "What information is missing from StrideCraft's profile?",
];

export function AdminCopilotPanel({
  token,
  selectedVenture,
  allVentures,
  sources,
  drafts,
  messages,
  templates = [],
  extractionSessions = [],
  collapsed,
  mobileOpen,
  queuedPrompt,
  onClearQueuedPrompt,
  onToggleCollapse,
  onCloseMobile,
  onSaveMessages,
  onSelectVenture,
  onExtractWithTemplate,
}: AdminCopilotPanelProps) {
  const [panelTab, setPanelTab] = useState<'qa' | 'extract'>('qa');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  // Extraction mode state
  const [extractVentureId, setExtractVentureId] = useState<string>(
    selectedVenture?.id || allVentures[0]?.id || '',
  );
  const [selectedTplId, setSelectedTplId] = useState<string>('');
  const [materialName, setMaterialName] = useState('');
  const [materialText, setMaterialText] = useState('');
  const [extractStatus, setExtractStatus] = useState<string | null>(null);
  const [backendExtractNotice, setBackendExtractNotice] = useState<string | null>(null);

  useEffect(() => {
    if (selectedVenture?.id) {
      setExtractVentureId(selectedVenture.id);
    } else if (!extractVentureId && allVentures[0]?.id) {
      setExtractVentureId(allVentures[0].id);
    }
  }, [selectedVenture?.id, allVentures]);

  const targetVenture =
    allVentures.find((v) => v.id === extractVentureId) || selectedVenture || allVentures[0] || null;
  const targetCategory = targetVenture ? detectVentureCategory(targetVenture) : 'Film Production';
  const recommendedTemplate = selectV2TemplateForVenture(targetVenture);

  const availableTemplates = useMemo(() => {
    const base = templates.length > 0 ? [...templates] : [recommendedTemplate];
    if (!base.some((t) => t.id === GENERAL_ENTERPRISE_V2_TEMPLATE.id)) {
      base.push(GENERAL_ENTERPRISE_V2_TEMPLATE);
    }
    return base;
  }, [templates, recommendedTemplate]);

  useEffect(() => {
    setSelectedTplId(recommendedTemplate.id);
  }, [recommendedTemplate.id]);

  const activeTemplate =
    availableTemplates.find((t) => t.id === selectedTplId) || recommendedTemplate;

  const templateIndustryMismatch =
    Boolean(targetVenture) &&
    activeTemplate.applicableIndustry !== targetCategory &&
    !(targetCategory === 'General Enterprise' && activeTemplate.id === 'TPL-V2-GEN');

  const contentMismatch = useMemo(() => {
    if (!targetVenture || !materialText.trim()) return { mismatch: false, warning: null };
    return detectTranscriptVentureMismatch(materialText, targetVenture, allVentures);
  }, [targetVenture, materialText, allVentures]);

  const handleUploadFile = (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setMaterialName(file.name);
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (['txt', 'md', 'csv', 'json'].includes(ext)) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') setMaterialText(reader.result);
      };
      reader.readAsText(file);
    } else {
      setMaterialText(
        `Uploaded file: ${file.name} (${Math.round(file.size / 1024)} KB). Paste text transcript below or apply /api/admin/copilot/extract for binary parsing.`,
      );
    }
  };

  const handleRunExtraction = async () => {
    if (!targetVenture || !materialText.trim()) return;
    setExtractStatus(null);
    setBackendExtractNotice(null);

    // Attempt live backend /api/admin/copilot/extract cleanly without faking server persistence
    try {
      await extractCopilotV2Api({
        ventureId: targetVenture.id,
        templateId: activeTemplate.id,
        templateVersion: activeTemplate.version,
        sourceName: materialName.trim() || `${targetVenture.company_name}_Meeting_V2.txt`,
        rawText: materialText.trim(),
        token,
      });
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 404 || status === 405 || status === 501) {
        setBackendExtractNotice(
          'Backend /api/admin/copilot/extract endpoint not yet deployed (404): staged deterministic V2 Q1–Q9 drafts locally for Admin review & PATCH /api/ventures/{id} saving.',
        );
      }
    }

    if (onExtractWithTemplate) {
      const session = onExtractWithTemplate({
        ventureId: targetVenture.id,
        template: activeTemplate,
        transcriptName:
          materialName.trim() ||
          `${targetVenture.company_name.replace(/\s+/g, '_')}_V2_Transcript.txt`,
        transcriptText: materialText.trim(),
      });
      if (session) {
        setExtractStatus(
          `Staged ${session.extractedFieldCount} field(s) across V2 Questions (${activeTemplate.id} v${activeTemplate.version}) for ${targetVenture.company_name}. Review in Venture Information before saving to DB.`,
        );
      }
    }
    setMaterialName('');
    setMaterialText('');
  };

  const sendQuestion = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    const userMsg: AdminCopilotMessage = {
      id: `cm-u-${Date.now()}`,
      role: 'admin',
      content: trimmed,
      timestamp: new Date().toISOString(),
      ventureId: selectedVenture?.id ?? null,
    };
    const nextHistory = [...messages, userMsg];
    onSaveMessages(nextHistory);
    setInput('');
    setSending(true);

    const deterministic = answerAdminCopilotDeterministic({
      question: trimmed,
      selectedVenture,
      allVentures,
      sources,
      drafts,
    });

    let finalReply = deterministic.content;
    let groundingLabels = deterministic.groundingLabels || [];

    // Only query /api/ai/chat when deterministic lookup did not match a specific venture/field query
    const needsFallbackAi =
      groundingLabels.includes('ADMIN_SCOPE_PROMPT') ||
      groundingLabels.includes('SOURCE_RETRIEVAL');
    if (needsFallbackAi) {
      try {
        const apiRes = await askAdminCopilotApi({
          message: trimmed,
          ventureId: selectedVenture?.id || deterministic.ventureId || null,
          history: nextHistory.slice(-6).map((m) => ({
            role: m.role === 'admin' ? 'user' : 'assistant',
            content: m.content,
          })),
          token,
        });
        if (apiRes?.reply && !/quick dual-view/i.test(apiRes.reply)) {
          const cleanAi = apiRes.reply.replace(/\*\*/g, '').trim();
          finalReply = cleanAi.slice(0, 420);
          groundingLabels = Array.from(
            new Set([...groundingLabels, ...(apiRes.grounding_labels || [])]),
          );
        }
      } catch {
        // Deterministic retrieval remains authoritative
      }
    }

    const botMsg: AdminCopilotMessage = {
      id: `cm-a-${Date.now()}`,
      role: 'copilot',
      content: finalReply,
      timestamp: new Date().toISOString(),
      ventureId: selectedVenture?.id ?? null,
      citations: deterministic.citations,
      missingInfoFlags: deterministic.missingInfoFlags,
      groundingLabels,
    };
    onSaveMessages([...nextHistory, botMsg]);
    setSending(false);
  };

  useEffect(() => {
    if (queuedPrompt) {
      setPanelTab('qa');
      void sendQuestion(queuedPrompt);
      onClearQueuedPrompt();
    }
  }, [queuedPrompt]);

  const handleSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    void sendQuestion(input);
  };

  if (collapsed && !mobileOpen) {
    return (
      <aside className="nv-copilot-panel is-collapsed" aria-label="Admin Copilot Collapsed">
        <button
          type="button"
          className="nv-btn-secondary"
          onClick={onToggleCollapse}
          title="Expand Admin Copilot"
          aria-label="Expand Admin Copilot"
          style={{ padding: '6px 10px' }}
        >
          AI
        </button>
      </aside>
    );
  }

  return (
    <>
      {mobileOpen && (
        <div
          className="nv-copilot-backdrop is-open"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        className={`nv-copilot-panel ${mobileOpen ? 'is-mobile-open' : ''}`}
        aria-label="Persistent Admin Copilot"
      >
        <div className="nv-copilot-head">
          <div>
            <strong style={{ fontSize: 14 }}>Admin Copilot (V2)</strong>
            <div className="nv-muted" style={{ fontSize: 11 }}>
              9-Question Extraction · Diligence Q&amp;A
            </div>
          </div>
          <div className="nv-inline-actions">
            <button
              type="button"
              className="nv-link-btn"
              onClick={mobileOpen ? onCloseMobile : onToggleCollapse}
            >
              {mobileOpen ? 'Close' : 'Collapse'}
            </button>
          </div>
        </div>

        {/* Always-visible Venture + Industry + V2 Template Context */}
        <div className="nv-copilot-context" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
            <span>
              Venture:{' '}
              <strong>
                {targetVenture ? targetVenture.company_name : 'Select Venture'}
              </strong>
            </span>
            <span>{sources.length} src · {drafts.length} draft</span>
          </div>
          <div className="nv-muted" style={{ fontSize: 11 }}>
            ID: <code>{targetVenture?.id || '—'}</code> · {targetCategory} · {activeTemplate.id} (v{activeTemplate.version})
          </div>
        </div>

        <div className="nv-mode-switch" style={{ margin: '8px 12px 0' }} role="tablist" aria-label="Copilot mode">
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === 'qa'}
            className={`nv-mode-btn ${panelTab === 'qa' ? 'is-active' : ''}`}
            onClick={() => setPanelTab('qa')}
          >
            Copilot Q&amp;A
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === 'extract'}
            className={`nv-mode-btn ${panelTab === 'extract' ? 'is-active' : ''}`}
            onClick={() => setPanelTab('extract')}
          >
            Extract Meeting
          </button>
        </div>

        {panelTab === 'extract' ? (
          <div style={{ padding: 12, overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label className="nv-field">
              <span>Canonical Venture (by ID)</span>
              <select
                className="field-input"
                value={targetVenture?.id || ''}
                onChange={(e) => {
                  setExtractVentureId(e.target.value);
                  if (onSelectVenture) onSelectVenture(e.target.value);
                }}
              >
                {allVentures.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.company_name} ({detectVentureCategory(v)})
                  </option>
                ))}
              </select>
            </label>

            <label className="nv-field">
              <span>Version 2 Template ({activeTemplate.questions.length} Questions)</span>
              <select
                className="field-input"
                value={activeTemplate.id}
                onChange={(e) => setSelectedTplId(e.target.value)}
              >
                {availableTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.applicableIndustry} — v{t.version} ({t.questions.length} Qs)
                  </option>
                ))}
              </select>
            </label>

            {templateIndustryMismatch && (
              <div className="status-banner status-banner--error" style={{ fontSize: 12 }}>
                Template industry ({activeTemplate.applicableIndustry}) does not match venture category ({targetCategory}). Switch to {recommendedTemplate.id} to avoid mis-mapping Q6–Q9.
              </div>
            )}

            <label className="nv-field">
              <span>Upload Transcript / File (TXT, PDF, DOCX, PPTX, Audio)</span>
              <input type="file" className="field-input" onChange={handleUploadFile} />
            </label>

            <label className="nv-field">
              <span>Source Name</span>
              <input
                className="field-input"
                value={materialName}
                onChange={(e) => setMaterialName(e.target.value)}
                placeholder="e.g. Mentor_Discovery_Meeting_Transcript.txt"
              />
            </label>

            <label className="nv-field">
              <span>Meeting Transcript / Document Notes</span>
              <textarea
                rows={4}
                className="field-input"
                value={materialText}
                onChange={(e) => setMaterialText(e.target.value)}
                placeholder="Paste transcript (handles out-of-order answers across Q1–Q9)..."
              />
            </label>

            {contentMismatch.mismatch && (
              <div className="status-banner status-banner--error" style={{ fontSize: 12 }}>
                <strong>Venture Mismatch Warning:</strong> {contentMismatch.warning}
              </div>
            )}

            <button
              type="button"
              className="nv-btn-primary"
              disabled={!targetVenture || !materialText.trim() || !onExtractWithTemplate}
              onClick={() => void handleRunExtraction()}
            >
              Extract Answers (Q1–Q9)
            </button>

            {backendExtractNotice && (
              <div className="status-banner status-banner--warning" style={{ fontSize: 12 }}>
                {backendExtractNotice}
              </div>
            )}
            {extractStatus && (
              <div className="status-banner status-banner--success" style={{ fontSize: 12 }}>
                {extractStatus}
              </div>
            )}

            {extractionSessions.length > 0 && (
              <div style={{ borderTop: '1px solid var(--border-stone)', paddingTop: 8 }}>
                <strong style={{ fontSize: 12 }}>Previous Extraction Sessions ({extractionSessions.length})</strong>
                <div className="nv-stack" style={{ gap: 6, marginTop: 6 }}>
                  {extractionSessions.slice(0, 4).map((sess) => (
                    <div
                      key={sess.id}
                      style={{
                        background: '#faf8f5',
                        border: '1px solid var(--border-stone)',
                        borderRadius: 6,
                        padding: 8,
                        fontSize: 11,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                        <strong>{sess.sourceName}</strong>
                        <BadgePill label={`${sess.extractedFieldCount} fields`} tone="partial" />
                      </div>
                      <div className="nv-muted">
                        {sess.templateId} v{sess.templateVersion} · Preserved {sess.preservedApprovedCount} approved
                      </div>
                      {sess.mismatchWarning && (
                        <div style={{ color: '#9a3412', marginTop: 2 }}>{sess.mismatchWarning}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="nv-copilot-messages">
              {messages.length === 0 ? (
                <div className="nv-copilot-bubble is-copilot">
                  <strong>Admin Copilot Ready</strong>
                  <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--ink-muted)' }}>
                    Ask about budgets, repayment structures, missing documents, evidence claims, or pending diligence across{' '}
                    {selectedVenture ? selectedVenture.company_name : `all ${allVentures.length} ventures`}.
                    Copilot outputs never auto-verify or publish without Reviewer approval.
                  </p>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`nv-copilot-bubble ${m.role === 'admin' ? 'is-admin' : 'is-copilot'}`}
                  >
                    <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>
                    {m.citations && m.citations.length > 0 && (
                      <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--border-stone)', fontSize: 11 }}>
                        <strong>Sources:</strong>
                        {m.citations.map((c, idx) => (
                          <div key={idx} className="nv-muted">
                            • {c.sourceLabel}: {c.excerpt}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="nv-copilot-prompts">
              {SUGGESTED_PROMPTS_GLOBAL.slice(0, 3).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="nv-copilot-chip"
                  onClick={() => void sendQuestion(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>

            <form className="nv-copilot-composer" onSubmit={handleSubmit}>
              <textarea
                rows={2}
                className="field-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  selectedVenture
                    ? `Ask about ${selectedVenture.company_name}...`
                    : 'Ask across all ventures or missing diligence...'
                }
              />
              <button
                type="submit"
                className="nv-btn-primary"
                disabled={sending || !input.trim()}
              >
                {sending ? 'Retrieving...' : 'Ask Copilot'}
              </button>
            </form>
          </>
        )}
      </aside>
    </>
  );
}

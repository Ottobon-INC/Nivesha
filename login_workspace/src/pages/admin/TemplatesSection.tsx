import { useMemo, useState } from 'react';
import type { ExtractedFieldDraft } from '../../types/admin';
import type { VentureDetail } from '../../types/nivesha';
import type {
  MeetingTemplate,
  QuestionCoverageStatus,
  VentureTemplateSession,
} from '../../types/templates';
import { exportMeetingGuideMarkdown } from '../../utils/adminCopilotEngine';
import {
  AUTHORIZATIONS,
  AUTHORIZATION_RULE,
  COMMON_CAPTURE,
  CONVERSATION_GUIDES,
  exportConversationGuideMarkdown,
  exportInterviewerGuideMarkdown,
  followUpCondition,
} from '../../data/conversationGuides';
import type { ConversationPrompt } from '../../data/conversationGuides';
import './templateProfile.css';

interface TemplatesSectionProps {
  templates: MeetingTemplate[];
  ventures?: VentureDetail[];
  draftsByVenture?: Record<string, ExtractedFieldDraft[]>;
  sessionsByVenture?: Record<string, VentureTemplateSession[]>;
  onSaveTemplates: (next: MeetingTemplate[]) => void;
  onStartMeetingSession?: (
    ventureId: string,
    template: MeetingTemplate,
    coverage: Record<string, QuestionCoverageStatus>,
  ) => void;
  onExtractTranscriptWithTemplate?: (params: {
    ventureId: string;
    template: MeetingTemplate;
    transcriptName: string;
    transcriptText: string;
  }) => void;
}

const INDUSTRY_NAMES: Record<string, string> = {
  'TPL-V2-FILM-40': 'Film Production',
  'TPL-V2-MFG': 'Manufacturing',
  'TPL-V2-CONST': 'Construction & Building Development',
  'TPL-V2-TECH': 'Technology Startups',
};

function downloadText(text: string, fileName: string) {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

const fileSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

export function TemplatesSection({ templates, onSaveTemplates }: TemplatesSectionProps) {
  // Only industries with a conversation guide are shown (Real Estate / General stay hidden, Manufacturing-40 staged).
  const guided = useMemo(() => templates.filter((t) => CONVERSATION_GUIDES[t.id]), [templates]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [editingPrompt, setEditingPrompt] = useState<number | null>(null);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editWording, setEditWording] = useState('');
  // Optional detail panels, closed by default: `${promptIndex}:followups|evidence|checklist` and guide-level keys.
  const [openPanels, setOpenPanels] = useState<Set<string>>(() => new Set());
  const togglePanel = (key: string) =>
    setOpenPanels((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const selected = guided.find((t) => t.id === selectedId) || null;
  const guide = selected ? CONVERSATION_GUIDES[selected.id] : null;
  const industryOf = (t: MeetingTemplate) => INDUSTRY_NAMES[t.id] || t.applicableIndustry;

  const openGuide = (id: string) => {
    setSelectedId(id);
    setEditingPrompt(null);
    setEditingQuestionId(null);
    setOpenPanels(new Set());
    setFeedback(null);
  };

  const exportGuide = (t: MeetingTemplate) => {
    const g = CONVERSATION_GUIDES[t.id];
    downloadText(exportConversationGuideMarkdown(industryOf(t), g, t.suggestedDuration), `${fileSlug(industryOf(t))}_conversation_guide.md`);
    setFeedback(`Exported the ${industryOf(t)} conversation guide.`);
  };

  const exportInterviewer = (t: MeetingTemplate) => {
    const g = CONVERSATION_GUIDES[t.id];
    downloadText(exportInterviewerGuideMarkdown(industryOf(t), g, t.suggestedDuration), `${fileSlug(industryOf(t))}_interviewer_guide.md`);
    setFeedback(`Exported the detailed ${industryOf(t)} interviewer guide (internal).`);
  };

  const panelToggle = (key: string, label: string) => (
    <button type="button" className="cg-toggle" aria-expanded={openPanels.has(key)} onClick={() => togglePanel(key)}>
      <span className="tp-chevron" aria-hidden="true" />
      {label}
    </button>
  );

  /** Original authorized workflow: revise an underlying assessment question (creates a new template version). */
  const handleSaveQuestionWording = (questionId: string) => {
    if (!selected || !editWording.trim()) return;
    const nextVersion = selected.version + 1;
    const nextTemplates = templates.map((t) =>
      t.id === selected.id
        ? {
            ...t,
            version: nextVersion,
            questions: t.questions.map((q) =>
              q.questionId === questionId
                ? { ...q, questionText: editWording.trim(), templateVersion: nextVersion }
                : { ...q, templateVersion: nextVersion },
            ),
          }
        : t,
    );
    onSaveTemplates(nextTemplates);
    setEditingQuestionId(null);
    setFeedback(`Saved revised assessment question for ${industryOf(selected)} (template v${nextVersion}).`);
  };

  const exportQuestionnaire = () => {
    if (!selected) return;
    downloadText(exportMeetingGuideMarkdown(selected, null, {}), `${selected.id}_v${selected.version}_guide.md`);
    setFeedback(`Exported the detailed ${industryOf(selected)} assessment questionnaire.`);
  };

  const linkedQuestions = (p: ConversationPrompt) => {
    if (!selected) return null;
    const qs = p.sourceQuestionIds.map((id) => selected.questions.find((q) => q.questionId === id)).filter(Boolean);
    return (
      <div className="tp-revise cg-noprint">
        <div className="nv-inline-actions" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
          <strong style={{ fontSize: 13 }}>Linked assessment questions (internal)</strong>
          <button type="button" className="nv-link-btn" onClick={() => { setEditingPrompt(null); setEditingQuestionId(null); }}>
            Done
          </button>
        </div>
        <p className="tp-note">
          This conversation prompt helps cover the detailed assessment questions below. Revising a question creates a
          new template version; its data points and field mappings are unchanged.
        </p>
        {qs.map((q) => {
          if (!q) return null;
          const isEditing = editingQuestionId === q.questionId;
          return (
            <div key={q.questionId} className="tp-revise-item">
              <strong>{q.questionTitle || 'Question'}</strong>
              {isEditing ? (
                <div className="nv-stack" style={{ gap: 6 }}>
                  <textarea
                    rows={3}
                    className="field-input"
                    value={editWording}
                    onChange={(e) => setEditWording(e.target.value)}
                    aria-label={`Revised wording for ${q.questionTitle || 'question'}`}
                  />
                  <div className="nv-inline-actions">
                    <button type="button" className="nv-btn-primary" onClick={() => handleSaveQuestionWording(q.questionId)}>
                      Save
                    </button>
                    <button type="button" className="nv-link-btn" onClick={() => setEditingQuestionId(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <span>{q.questionText}</span>
              )}
              {!isEditing && (
                <button
                  type="button"
                  className="nv-link-btn"
                  onClick={() => {
                    setEditingQuestionId(q.questionId);
                    setEditWording(q.questionText);
                  }}
                >
                  Revise
                </button>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="nv-stack tp-root">
      <section className="nv-surface cg-noprint">
        <div className="nv-surface-head">
          <div>
            <h2 className="nv-section-title" style={{ margin: 0 }}>Founder Conversation Guides</h2>
            <span className="nv-muted">Industry-specific, story-led guides for the first founder meeting.</span>
          </div>
        </div>

        <div className="nv-venture-grid">
          {guided.map((tpl) => {
            const isSelected = tpl.id === selected?.id;
            return (
              <article
                key={tpl.id}
                className="nv-venture-card"
                style={{ borderColor: isSelected ? 'var(--ink-navy)' : undefined, padding: 16, gap: 10 }}
              >
                <h3 className="nv-venture-card-title" style={{ fontSize: 16, margin: 0 }}>{industryOf(tpl)}</h3>
                <div className="nv-muted" style={{ fontSize: 12 }}>
                  8 Conversation Questions · {tpl.suggestedDuration}
                </div>
                <div className="nv-inline-actions" style={{ marginTop: 'auto', paddingTop: 6 }}>
                  <button
                    type="button"
                    className={isSelected ? 'nv-btn-primary' : 'nv-btn-secondary'}
                    aria-pressed={isSelected}
                    onClick={() => openGuide(tpl.id)}
                  >
                    View Template
                  </button>
                  <button type="button" className="nv-link-btn" onClick={() => exportGuide(tpl)}>
                    Export Guide
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {feedback && <div className="status-banner status-banner--success cg-noprint">{feedback}</div>}

      {selected && guide && (
        <section className="nv-surface cg-print">
          <div className="nv-surface-head" style={{ alignItems: 'flex-start' }}>
            <div>
              <h2 className="nv-section-title" style={{ margin: 0 }}>{guide.title}</h2>
              <div className="tp-summary">{industryOf(selected)} · 8 conversation questions · {selected.suggestedDuration}</div>
            </div>
            <div className="tp-toolbar cg-noprint">
              <button type="button" className="nv-btn-secondary" onClick={() => window.print()}>Print</button>
              <button type="button" className="nv-btn-secondary" onClick={() => exportGuide(selected)}>Export Guide</button>
              <button type="button" className="nv-btn-secondary" onClick={() => exportInterviewer(selected)}>Export Interviewer Guide</button>
            </div>
          </div>

          <div className="cg-blanks">
            <div><span>Founder / venture:</span><span className="cg-line" /></div>
            <div><span>Date / location:</span><span className="cg-line" /></div>
          </div>

          <div className="cg-instructions">
            <p>{guide.introduction}</p>
            <ul>
              {guide.principles.map((p) => <li key={p}>{p}</li>)}
            </ul>
            <p className="cg-before"><strong>Before the conversation:</strong> {AUTHORIZATIONS[0].timing}</p>
          </div>

          <div className="cg-table" role="table" aria-label={`${guide.title} prompts`}>
            <div className="cg-row cg-head" role="row">
              <div role="columnheader">Conversation Prompt</div>
              <div role="columnheader">Internal Capture Checklist — not read aloud</div>
            </div>
            {guide.prompts.map((p, i) => (
              <div key={p.topic} className="cg-item">
                <div className="cg-row" role="row">
                  <div role="cell" className="cg-prompt">
                    <div className="cg-topic">
                      <span className="tp-num">{i + 1}</span>
                      <strong>{p.topic}</strong>
                      <button
                        type="button"
                        className="tp-edit cg-noprint"
                        style={{ marginLeft: 'auto' }}
                        aria-label={`Edit linked assessment questions for ${p.topic}`}
                        onClick={() => { setEditingPrompt(editingPrompt === i ? null : i); setEditingQuestionId(null); }}
                      >
                        Edit
                      </button>
                    </div>
                    <p className="cg-quote">“{p.prompt}”</p>
                  </div>
                  <div role="cell" className="cg-capture">
                    <span className="cg-mobile-label">Internal capture checklist</span>
                    <p>{p.capture}</p>
                  </div>
                </div>
                <div className="cg-details cg-noprint">
                  {panelToggle(`${i}:followups`, `Suggested Follow-ups (${p.followUps.length})`)}
                  {panelToggle(`${i}:evidence`, 'Supporting Evidence')}
                  {panelToggle(`${i}:checklist`, 'Detailed Capture Checklist')}
                </div>
                {openPanels.has(`${i}:followups`) && (
                  <div className="cg-panel">
                    <p className="tp-note">Optional. Use only when the founder’s account leaves a gap; skip anything already answered.</p>
                    <ul className="cg-followups">
                      {p.followUps.map((f) => (
                        <li key={f.question}>
                          <span className={`cg-priority cg-priority--${f.priority}`}>{f.priority === 'essential' ? 'Essential' : 'Supplementary'}</span>
                          <span className="cg-fu-q">“{f.question}”</span>
                          <span className="cg-fu-meta">
                            Clarifies: {f.clarifies}. {followUpCondition(f)}
                            {f.unmapped && <em> Unmapped topic — no existing data point.</em>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {openPanels.has(`${i}:evidence`) && (
                  <div className="cg-panel">
                    <ul className="cg-list">{p.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
                  </div>
                )}
                {openPanels.has(`${i}:checklist`) && (
                  <div className="cg-panel">
                    <ul className="cg-list">{p.checklist.map((c) => <li key={c}>{c}</li>)}</ul>
                  </div>
                )}
                {editingPrompt === i && linkedQuestions(p)}
              </div>
            ))}
          </div>

          <div className="tp-subhead" style={{ marginTop: 18 }}>Closing the conversation</div>
          <p className="tp-note">{guide.closing}</p>
          <div className="tp-subhead">After the meeting</div>
          <p className="tp-note">{guide.afterMeeting}</p>

          <div className="cg-details cg-noprint" style={{ paddingLeft: 0 }}>
            {panelToggle('g:permissions', 'Founder Permissions (recorded separately)')}
            {panelToggle('g:common', 'Information to Capture in Every Industry')}
            {panelToggle('g:later', 'For Later Due Diligence')}
          </div>
          {openPanels.has('g:permissions') && (
            <div className="cg-panel" style={{ marginLeft: 0 }}>
              <ul className="cg-list">
                {AUTHORIZATIONS.map((a) => <li key={a.key}><strong>{a.label}.</strong> {a.timing}</li>)}
              </ul>
              <p className="tp-note" style={{ marginBottom: 0 }}>{AUTHORIZATION_RULE}</p>
            </div>
          )}
          {openPanels.has('g:common') && (
            <div className="cg-panel" style={{ marginLeft: 0 }}>
              <ul className="cg-list">{COMMON_CAPTURE.map((c) => <li key={c}>{c}</li>)}</ul>
            </div>
          )}
          {openPanels.has('g:later') && (
            <div className="cg-panel" style={{ marginLeft: 0 }}>
              <p className="tp-note">Sensitive or specialist checks. Not part of the founder conversation; they start only after Admin approval and an explicit “Do Due Diligence” action.</p>
              <ul className="cg-list">{guide.laterVerification.map((v) => <li key={v.item}>{v.item} — {v.specialist}</li>)}</ul>
            </div>
          )}
          <p className="tp-note cg-footer">Proposed guide for mentor review. Apply only relevant topics.</p>

          <div className="nv-inline-actions cg-noprint" style={{ marginTop: 8 }}>
            <button type="button" className="nv-link-btn" onClick={exportQuestionnaire}>
              Export detailed assessment questionnaire (internal)
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

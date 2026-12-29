import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  OnboardingQuestion,
  OnboardingOption,
  InvestorAnalysisResult,
  InvestorMandate,
  User,
} from '../../shared/types';
import { Api } from '../../shared/api';
import { formatINR } from '../../shared/formatters';
import { answersFromMandate, checkAmounts, clearedAnswers, describeAnswer, isAnswered, plainCode, readAmount } from './investorAnswers';

const formatAnalyzeError = (err: unknown, fallback: string): string => {
  const status = (err as { status?: number } | null)?.status;
  if (status === 429) return 'Too many requests. Please wait a minute and try again.';
  if (status === 413) return 'Your answers are too long. Please shorten them.';
  return (err instanceof Error && err.message) || fallback;
};

/** The requests this form makes. The dashboard passes its own, so its sign-in and session renewal are used. */
export interface QuestionnaireApi {
  getQuestions: () => Promise<OnboardingQuestion[]>;
  getProfile: () => Promise<{ raw_discovery_answers?: Record<string, any> | null }>;
  getPreferences: () => Promise<InvestorMandate>;
  analyze: (answers: Record<string, any>, note: string) => Promise<InvestorAnalysisResult>;
  submit: (answers: Record<string, any>, confirmed: Record<string, any>, summary: string) => Promise<unknown>;
}

const siteApi: QuestionnaireApi = {
  getQuestions: () => Api.getOnboardingQuestions(true, 'investor_discovery'),
  getProfile: () => Api.getInvestorProfile(),
  getPreferences: () => Api.getMyMandate(),
  analyze: (answers, note) => Api.analyzeInvestorOnboarding(answers, note),
  submit: (answers, confirmed, summary) => Api.submitInvestorOnboarding(answers, confirmed, summary),
};

interface InvestorOnboardingProps {
  currentUser: User | null;
  onComplete: () => void;
  onCancel: () => void;
  onOpenLogin: () => void;
  api?: QuestionnaireApi;
  backLabel?: string;
}

const normalizeOption = (opt: OnboardingOption | string): OnboardingOption => {
  if (typeof opt === 'string') return { value: opt, label: opt };
  return opt;
};

const withOtherOption = (opts: OnboardingOption[]): OnboardingOption[] => {
  if (opts.some((o) => o.value.toLowerCase() === 'other')) return opts;
  return [...opts, { value: 'Other', label: 'Other', hint: 'Specify your own preference' }];
};

/** Adds answers saved in the investor's own words or on another page, so they can be seen and changed here. */
const withOwnAnswers = (opts: OnboardingOption[], answer: unknown): OnboardingOption[] => {
  const given = (Array.isArray(answer) ? answer : [answer]).filter((v): v is string => typeof v === 'string' && v !== '' && v !== 'Other');
  return [...opts, ...given.filter((v) => !opts.some((o) => o.value === v)).map((v) => ({ value: v, label: plainCode(v) }))];
};

export const InvestorOnboarding: React.FC<InvestorOnboardingProps> = ({
  currentUser,
  onComplete,
  onCancel,
  onOpenLogin,
  api = siteApi,
  backLabel = 'Back to ventures',
}) => {
  const [questions, setQuestions] = useState<OnboardingQuestion[]>([]);
  // Starts empty: an answer appears here only when the investor gives one
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [locationsText, setLocationsText] = useState('');
  const [naturalNote, setNaturalNote] = useState('');
  const [extractingNote, setExtractingNote] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [analysis, setAnalysis] = useState<InvestorAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const otherInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const qList = await api.getQuestions();
        setQuestions(qList);

        if (currentUser?.role === 'INVESTOR') {
          let earlier: Record<string, any> = {};
          try {
            const profile = await api.getProfile();
            if (profile?.raw_discovery_answers) {
              earlier = { ...profile.raw_discovery_answers };
            }
          } catch {
            // Nothing answered here before
          }
          try {
            // Preferences saved on the Preferences page are newer than the answers given here
            earlier = { ...earlier, ...answersFromMandate(await api.getPreferences()) };
          } catch {
            // No preferences saved yet
          }
          setAnswers((prev) => ({ ...earlier, ...prev }));
          setLocationsText(Array.isArray(earlier.locations) ? earlier.locations.join(', ') : '');
        }
      } catch (err: any) {
        setError(err.message || 'The questions could not be loaded. Please try again.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [currentUser, api]);

  const totalQuestions = questions.length;
  const isReviewStep = totalQuestions > 0 && currentStep >= totalQuestions;
  const activeQuestion = !isReviewStep ? questions[currentStep] : null;

  const resolveAnswers = useCallback(
    (raw: Record<string, any>): Record<string, any> => {
      const resolved: Record<string, any> = { ...raw };
      questions.forEach((q) => {
        const key = q.question_key;
        const otherText = String(raw[`${key}_other`] || '').trim();
        if (Array.isArray(raw[key])) {
          resolved[key] = raw[key].map((item: string) =>
            item === 'Other' && otherText ? otherText : item
          );
        } else if (raw[key] === 'Other' && otherText) {
          resolved[key] = otherText;
        }
      });
      return resolved;
    },
    [questions]
  );

  const handleExtractNaturalNote = async () => {
    if (!naturalNote.trim()) return;
    try {
      setExtractingNote(true);
      const res = await api.analyze(resolveAnswers(answers), naturalNote);
      const prop = res.proposed_mandate || {};
      setAnswers((prev) => ({
        ...prev,
        ...(prop.ticket_min ? { ticket_min: prop.ticket_min } : {}),
        ...(prop.ticket_max ? { ticket_max: prop.ticket_max } : {}),
        ...(prop.target_sectors?.length ? { target_sectors: prop.target_sectors } : {}),
        ...(prop.target_stages?.length ? { target_stages: prop.target_stages } : {}),
        ...(prop.desired_involvement ? { desired_involvement: prop.desired_involvement } : {}),
      }));
      setAnalysis(res);
    } catch (err: unknown) {
      setError(formatAnalyzeError(err, 'Could not parse your description'));
    } finally {
      setExtractingNote(false);
    }
  };

  const runAnalysisAndReview = useCallback(
    async (latest: Record<string, any>) => {
      try {
        setAnalyzing(true);
        setError(null);
        const resolved = resolveAnswers(latest);
        const res = await api.analyze(resolved, naturalNote);
        setAnalysis(res);
        setCurrentStep(totalQuestions);
      } catch (err: unknown) {
        setError(formatAnalyzeError(err, 'Your answers could not be prepared. Please try again.'));
      } finally {
        setAnalyzing(false);
      }
    },
    [api, naturalNote, resolveAnswers, totalQuestions]
  );

  const goNext = useCallback(
    (override?: Record<string, any>) => {
      const latest = override || answers;
      const problem = questions[currentStep]?.ui_control_type === 'numeric_presets' ? checkAmounts(latest) : null;
      setError(problem);
      if (problem) return;
      if (currentStep + 1 < totalQuestions) {
        setCurrentStep((s) => s + 1);
      } else {
        runAnalysisAndReview(latest);
      }
    },
    [answers, currentStep, questions, runAnalysisAndReview, totalQuestions]
  );

  const handleSingleSelect = (key: string, value: string, autoAdvance = true) => {
    setError(null);
    const updated = { ...answers, [key]: value };
    setAnswers(updated);
    if (value === 'Other') {
      setTimeout(() => otherInputRef.current?.focus(), 60);
      return;
    }
    if (autoAdvance) {
      setTimeout(() => goNext(updated), 140);
    }
  };

  const handleMultiToggle = (key: string, value: string) => {
    const current: string[] = Array.isArray(answers[key]) ? answers[key] : [];
    const willSelect = !current.includes(value);
    const next = willSelect ? [...current, value] : current.filter((i) => i !== value);
    setAnswers((prev) => ({ ...prev, [key]: next }));
    if (value === 'Other' && willSelect) {
      setTimeout(() => otherInputRef.current?.focus(), 60);
    }
  };

  const clearAnswer = (key: string) => {
    setError(null);
    setAnswers((prev) => {
      // Kept as an empty answer, so saving also removes what was stored before
      const next = { ...prev, [key]: Array.isArray(prev[key]) ? [] : '' };
      delete next[`${key}_other`];
      if (key === 'ticket_range') {
        next.ticket_min = null;
        next.ticket_max = null;
      }
      if (key === 'risk_tolerance_level') next.risk_clarifications = {};
      return next;
    });
  };

  const toggleMandatory = (field: 'mandatory_sectors' | 'mandatory_arrangements', value: string) => {
    const current: string[] = Array.isArray(answers[field]) ? answers[field] : [];
    const next = current.includes(value) ? current.filter((i) => i !== value) : [...current, value];
    setAnswers((prev) => ({ ...prev, [field]: next }));
  };

  const handleConfirmMandate = async () => {
    if (!currentUser || (api === siteApi && !Api.getToken())) {
      onOpenLogin();
      return;
    }
    if (!analysis) return;
    try {
      setSubmitting(true);
      setError(null);
      const resolved = resolveAnswers(answers);
      const proposed = analysis.proposed_mandate;
      const confirmedMandate = {
        ...clearedAnswers(answers),
        ...proposed,
        mandatory_sectors: (answers.mandatory_sectors || []).filter((x: string) => proposed.target_sectors?.includes(x)),
        mandatory_arrangements: (answers.mandatory_arrangements || []).filter((x: string) => proposed.accepted_arrangements?.includes(x)),
      };
      await api.submit(resolved, confirmedMandate, analysis.investor_summary);
      onComplete();
    } catch (err: any) {
      setError(err.message || 'Your answers could not be saved. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!currentUser) {
    return (
      <div style={{ maxWidth: '640px', margin: '80px auto', textAlign: 'center', padding: '0 20px' }}>
        <div className="eyebrow" style={{ marginBottom: '8px' }}>YOUR PREFERENCES</div>
        <h2 style={{ fontSize: '30px', color: 'var(--bg-dark)', marginBottom: '12px' }}>
          Tell us what you are looking for
        </h2>
        <p style={{ fontSize: '15px', color: 'var(--text-muted)', marginBottom: '26px', lineHeight: 1.6 }}>
          Sign in as an investor to answer a few questions about what you want to invest in.
        </p>
        <button
          onClick={onOpenLogin}
          style={{ padding: '12px 26px', borderRadius: '8px', background: 'var(--bg-dark)', color: '#fff', fontWeight: 600, border: 'none', cursor: 'pointer' }}
        >
          Sign In as Investor
        </button>
      </div>
    );
  }

  if (loading || analyzing) {
    return (
      <div style={{ minHeight: '65vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--bg-dark)', marginBottom: '6px' }}>
          {analyzing ? 'Preparing your summary...' : 'Loading the questions...'}
        </div>
      </div>
    );
  }

  const progressPct = isReviewStep
    ? 100
    : totalQuestions > 0
      ? Math.round(((currentStep + 1) / totalQuestions) * 100)
      : 0;

  const activeOptions = activeQuestion
    ? withOtherOption(withOwnAnswers((activeQuestion.options || []).map(normalizeOption), answers[activeQuestion.question_key]))
    : [];

  const activeKey = activeQuestion?.question_key ?? '';
  const activeAnswered = activeQuestion ? isAnswered(answers, activeKey) : false;
  const isLastQuestion = currentStep === totalQuestions - 1;
  const lastExtras = isLastQuestion && (isAnswered(answers, 'locations') || isAnswered(answers, 'expected_evidence'));

  const nextButtons = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', marginTop: '20px' }}>
      <button
        type="button"
        onClick={() => goNext()}
        style={
          activeAnswered || lastExtras
            ? { padding: '12px 24px', borderRadius: '8px', background: 'var(--bg-dark)', color: '#fff', fontWeight: 600, border: '1px solid var(--bg-dark)', cursor: 'pointer' }
            : { padding: '12px 24px', borderRadius: '8px', background: '#fff', color: 'var(--bg-dark)', fontWeight: 600, border: '1px solid #cbd5e1', cursor: 'pointer' }
        }
      >
        {activeAnswered || lastExtras ? (isLastQuestion ? 'Check my answers →' : 'Continue →') : 'Skip this question →'}
      </button>
      {activeAnswered && (
        <button
          type="button"
          onClick={() => clearAnswer(activeKey)}
          style={{ padding: 0, background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '13px', textDecoration: 'underline', cursor: 'pointer' }}
        >
          Clear answer
        </button>
      )}
    </div>
  );

  const answeredCount =
    questions.filter((q) => isAnswered(answers, q.question_key)).length + (isAnswered(answers, 'locations') ? 1 : 0);

  return (
    <div style={{ minHeight: 'calc(100vh - 80px)', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '32px 20px 64px', maxWidth: '800px', margin: '0 auto' }}>
      {/* Progress Bar */}
      <div style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <button
            type="button"
            onClick={() => (currentStep > 0 ? setCurrentStep((s) => s - 1) : onCancel())}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '13.5px', cursor: 'pointer', padding: 0 }}
          >
            &larr; {currentStep > 0 ? 'Previous question' : backLabel}
          </button>
          <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--bg-dark)', letterSpacing: '0.04em' }}>
            {isReviewStep ? 'CHECK YOUR ANSWERS' : `QUESTION ${currentStep + 1} OF ${totalQuestions}`}
          </span>
        </div>
        <div style={{ height: '6px', background: '#e5e7eb', borderRadius: '999px', overflow: 'hidden' }}>
          <div style={{ width: `${progressPct}%`, height: '100%', background: 'var(--accent-gold)', transition: 'width 0.25s ease' }} />
        </div>
      </div>

      {/* Optional AI Natural-Language Quick-Fill on Step 1 */}
      {currentStep === 0 && !isReviewStep && (
        <div style={{ background: '#fffdf9', border: '1px solid #d6c9b2', borderRadius: '12px', padding: '18px 20px', marginBottom: '20px' }}>
          <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--bg-dark)', marginBottom: '6px' }}>
            Optional: describe what you are looking for in your own words
          </div>
          <p style={{ margin: '0 0 10px', fontSize: '13px', color: 'var(--text-muted)' }}>
            We fill in only what you say. You check everything at the end, and you can skip any question.
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <input
              type="text"
              aria-label="Describe what you are looking for"
              value={naturalNote}
              onChange={(e) => setNaturalNote(e.target.value)}
              placeholder='e.g., "I have ₹1 crore available for profitable manufacturing companies, periodic updates, no daily ops."'
              style={{ flex: '1 1 320px', padding: '10px 12px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '13.5px' }}
            />
            <button
              type="button"
              disabled={extractingNote || !naturalNote.trim()}
              onClick={handleExtractNaturalNote}
              style={{ padding: '10px 16px', background: '#7a5c2e', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
            >
              {extractingNote ? 'Reading...' : 'Fill from my words'}
            </button>
          </div>
          {analysis?.follow_up_questions && analysis.follow_up_questions.length > 0 && (
            <div style={{ marginTop: '10px', fontSize: '12.5px', color: '#92400e', background: '#fffbeb', padding: '8px 12px', borderRadius: '6px' }}>
              <strong>One more thing:</strong> {analysis.follow_up_questions[0]}
            </div>
          )}
        </div>
      )}

      {error && (
        <div style={{ padding: '12px 16px', background: '#fef2f2', border: '1px solid #fecaca', color: 'var(--accent-red)', borderRadius: '8px', marginBottom: '18px', fontSize: '13.5px' }}>
          {error}
        </div>
      )}

      {/* Question Card */}
      {activeQuestion && (
        <div style={{ background: '#ffffff', border: '1px solid var(--border-light)', borderRadius: '16px', padding: '34px', boxShadow: 'var(--shadow-md)' }}>
          <div className="eyebrow" style={{ marginBottom: '8px' }}>
            {activeQuestion.section.replace(/_/g, ' ')}
          </div>
          <h1 style={{ fontSize: '26px', color: 'var(--bg-dark)', marginBottom: '10px', lineHeight: 1.25 }}>
            {activeQuestion.label}
          </h1>
          {activeQuestion.description && (
            <p style={{ fontSize: '14px', color: 'var(--text-muted)', marginBottom: '24px' }}>
              {activeQuestion.description}
            </p>
          )}

          {/* Single-Select / AB Binary */}
          {(activeQuestion.ui_control_type === 'tap_cards' || activeQuestion.ui_control_type === 'ab_binary') && (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                {activeOptions.map((opt) => {
                  const selected = answers[activeQuestion.question_key] === opt.value;
                  const skipAuto = opt.value === 'Other' || activeQuestion.question_key === 'risk_tolerance_level';
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleSingleSelect(activeQuestion.question_key, opt.value, !skipAuto)}
                      style={{
                        textAlign: 'left',
                        padding: '16px 18px',
                        borderRadius: '12px',
                        border: selected ? '2px solid var(--bg-dark)' : '1px solid var(--border-light)',
                        background: selected ? '#f8fafc' : '#ffffff',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--bg-dark)' }}>{opt.label}</div>
                      {opt.hint && <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '4px' }}>{opt.hint}</div>}
                    </button>
                  );
                })}
              </div>

              {answers[activeQuestion.question_key] === 'Other' && (
                <div style={{ marginTop: '18px', padding: '14px', background: '#f8fafc', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <input
                    ref={otherInputRef}
                    type="text"
                    value={answers[`${activeQuestion.question_key}_other`] || ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [`${activeQuestion.question_key}_other`]: e.target.value }))}
                    placeholder="Type your custom preference..."
                    style={{ width: '100%', padding: '11px 13px', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '12px', boxSizing: 'border-box' }}
                  />
                  {nextButtons}
                </div>
              )}

              {answers[activeQuestion.question_key] !== 'Other' && activeQuestion.question_key !== 'risk_tolerance_level' && nextButtons}

              {/* Contextual Risk Clarifications (Q12) */}
              {activeQuestion.question_key === 'risk_tolerance_level' && answers.risk_tolerance_level && (
                <div style={{ marginTop: '20px', padding: '16px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--bg-dark)', marginBottom: '10px' }}>
                    Tick any of these you could accept:
                  </div>
                  {[
                    { key: 'illiquidity_3yr', label: 'Funds committed for 3+ years without early exit' },
                    { key: 'irregular_returns', label: 'Irregular or milestone-based returns instead of monthly payouts' },
                    { key: 'partial_loss', label: 'Losing part or all of a single private investment' },
                  ].map((item) => {
                    const checked = Boolean(answers.risk_clarifications?.[item.key]);
                    return (
                      <label key={item.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', marginBottom: '8px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setAnswers((prev) => ({
                              ...prev,
                              risk_clarifications: {
                                ...(prev.risk_clarifications || {}),
                                [item.key]: e.target.checked,
                              },
                            }))
                          }
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {activeQuestion.question_key === 'risk_tolerance_level' && answers.risk_tolerance_level !== 'Other' && nextButtons}
            </div>
          )}

          {/* Multi-Select */}
          {activeQuestion.ui_control_type === 'multi_tap_cards' && (
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '20px' }}>
                {activeOptions.map((opt) => {
                  const current: string[] = Array.isArray(answers[activeQuestion.question_key])
                    ? answers[activeQuestion.question_key]
                    : [];
                  const selected = current.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleMultiToggle(activeQuestion.question_key, opt.value)}
                      style={{
                        padding: '12px 16px',
                        borderRadius: '10px',
                        border: selected ? '2px solid var(--bg-dark)' : '1px solid var(--border-light)',
                        background: selected ? 'var(--bg-dark)' : '#ffffff',
                        color: selected ? '#ffffff' : 'var(--bg-dark)',
                        fontWeight: 600,
                        fontSize: '13.5px',
                        cursor: 'pointer',
                      }}
                    >
                      {selected ? '✓ ' : ''}{opt.label}
                    </button>
                  );
                })}
              </div>

              {Array.isArray(answers[activeQuestion.question_key]) &&
                answers[activeQuestion.question_key].includes('Other') && (
                  <div style={{ marginBottom: '18px' }}>
                    <input
                      ref={otherInputRef}
                      type="text"
                      value={answers[`${activeQuestion.question_key}_other`] || ''}
                      onChange={(e) => setAnswers((prev) => ({ ...prev, [`${activeQuestion.question_key}_other`]: e.target.value }))}
                      placeholder="Specify other option..."
                      style={{ width: '100%', padding: '11px 13px', borderRadius: '8px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }}
                    />
                  </div>
                )}

              {/* Locations & Expected Evidence on Final Step (Q15) */}
              {currentStep === totalQuestions - 1 && (
                <div style={{ marginBottom: '20px', padding: '16px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--bg-dark)', marginBottom: '8px' }}>
                    Where, and what would you want to see? (optional)
                  </div>
                  <input
                    type="text"
                    aria-label="Preferred locations"
                    value={locationsText}
                    onChange={(e) => {
                      setLocationsText(e.target.value);
                      const locations = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
                      setAnswers((prev) => ({ ...prev, locations }));
                    }}
                    placeholder="e.g., India, Bengaluru, Hyderabad"
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '12px', boxSizing: 'border-box' }}
                  />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {['Financial records', 'Customer traction', 'Asset information', 'Legal documentation'].map((ev) => {
                      const active = (answers.expected_evidence || []).includes(ev);
                      return (
                        <button
                          key={ev}
                          type="button"
                          onClick={() => handleMultiToggle('expected_evidence', ev)}
                          style={{
                            padding: '7px 12px',
                            borderRadius: '8px',
                            border: active ? '2px solid var(--bg-dark)' : '1px solid #cbd5e1',
                            background: active ? 'var(--bg-dark)' : '#fff',
                            color: active ? '#fff' : 'var(--bg-dark)',
                            fontSize: '12.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {active ? '✓ ' : ''}{ev}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {nextButtons}
            </div>
          )}

          {/* Ticket Range (Q11) */}
          {activeQuestion.ui_control_type === 'numeric_presets' && (
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '18px' }}>
                {(activeQuestion.options || []).map(normalizeOption).map((opt) => {
                  const [mn, mx] = opt.value.split('-').map(Number);
                  const selected = readAmount(answers.ticket_min) === mn && readAmount(answers.ticket_max) === mx;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setError(null);
                        setAnswers((prev) => ({ ...prev, ticket_min: mn, ticket_max: mx }));
                      }}
                      style={{
                        padding: '10px 18px',
                        borderRadius: '999px',
                        border: selected ? '1px solid var(--bg-dark)' : '1px solid var(--border-light)',
                        background: selected ? 'var(--bg-dark)' : '#f8fafc',
                        color: selected ? '#fff' : 'var(--bg-dark)',
                        fontWeight: 700,
                        fontSize: '13.5px',
                        cursor: 'pointer',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '20px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '6px' }}>
                    Smallest amount (₹)
                  </label>
                  <input
                    type="number"
                    min={100000}
                    step={100000}
                    aria-label="Smallest amount"
                    placeholder="Not set"
                    value={answers.ticket_min ?? ''}
                    onChange={(e) => {
                      const typed = e.target.value;
                      setAnswers((prev) => ({ ...prev, ticket_min: typed === '' ? null : Number(typed) }));
                    }}
                    style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 700, boxSizing: 'border-box' }}
                  />
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>{readAmount(answers.ticket_min) !== null ? formatINR(Number(answers.ticket_min)) : ''}</div>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '6px' }}>
                    Largest amount (₹)
                  </label>
                  <input
                    type="number"
                    min={100000}
                    step={100000}
                    aria-label="Largest amount"
                    placeholder="Not set"
                    value={answers.ticket_max ?? ''}
                    onChange={(e) => {
                      const typed = e.target.value;
                      setAnswers((prev) => ({ ...prev, ticket_max: typed === '' ? null : Number(typed) }));
                    }}
                    style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 700, boxSizing: 'border-box' }}
                  />
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>{readAmount(answers.ticket_max) !== null ? formatINR(Number(answers.ticket_max)) : ''}</div>
                </div>
              </div>
              {nextButtons}
            </div>
          )}
        </div>
      )}

      {/* Last step: check the answers */}
      {isReviewStep && analysis && (
        <div style={{ background: '#ffffff', border: '1px solid var(--border-light)', borderRadius: '16px', padding: '34px', boxShadow: 'var(--shadow-md)' }}>
          <div className="eyebrow" style={{ marginBottom: '6px' }}>LAST STEP</div>
          <h1 style={{ fontSize: '26px', color: 'var(--bg-dark)', marginBottom: '8px' }}>Check your answers</h1>
          <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 18px' }}>
            We save only what you answered. Skipped questions stay blank, and we never guess them for you.
          </p>

          <div style={{ border: '1px solid var(--border-light)', borderRadius: '10px', marginBottom: '20px', overflow: 'hidden' }}>
            {[
              ...questions.map((q, idx) => ({ key: q.question_key, label: q.label, step: idx })),
              { key: 'locations', label: 'Which places interest you?', step: totalQuestions - 1 },
              { key: 'expected_evidence', label: 'What would you want to see?', step: totalQuestions - 1 },
            ].map((row, idx) => {
              const text = describeAnswer(answers, row.key, questions.find((q) => q.question_key === row.key)?.options ?? []);
              return (
                <div
                  key={row.key}
                  style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', padding: '11px 16px', borderTop: idx ? '1px solid var(--border-light)' : 'none', fontSize: '13.5px' }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ color: 'var(--text-muted)' }}>{row.label}</div>
                    <div style={{ marginTop: '2px', fontWeight: text ? 600 : 400, color: text ? 'var(--bg-dark)' : 'var(--text-muted)' }}>
                      {text ?? 'Skipped'}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`${text ? 'Change' : 'Answer'}: ${row.label}`}
                    onClick={() => setCurrentStep(row.step)}
                    style={{ background: 'none', border: 'none', color: 'var(--accent-blue, #0066cc)', fontWeight: 600, fontSize: '13px', cursor: 'pointer', padding: '2px 0' }}
                  >
                    {text ? 'Change' : 'Answer'}
                  </button>
                </div>
              );
            })}
          </div>

          {analysis.detected_conflicts.length > 0 && (
            <div style={{ padding: '14px 18px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', marginBottom: '16px' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#991b1b', marginBottom: '6px' }}>
                These answers may not fit together
              </div>
              {analysis.detected_conflicts.map((c, i) => (
                <p key={i} style={{ fontSize: '13px', color: '#7f1d1d', margin: '4px 0' }}>• {c}</p>
              ))}
            </div>
          )}

          {analysis.terminology_notes.length > 0 && (
            <div style={{ padding: '14px 18px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', marginBottom: '16px' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e40af', marginBottom: '6px' }}>
                What these words mean
              </div>
              {analysis.terminology_notes.map((n, i) => (
                <p key={i} style={{ fontSize: '13px', color: '#1e3a8a', margin: '4px 0' }}>• {n}</p>
              ))}
            </div>
          )}

          {/* Must-have or flexible */}
          {((analysis.proposed_mandate.target_sectors || []).length > 0 || (analysis.proposed_mandate.accepted_arrangements || []).length > 0) && (
          <div style={{ marginBottom: '20px', padding: '16px', background: '#fffdf9', border: '1px solid #d6c9b2', borderRadius: '10px' }}>
            <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--bg-dark)', marginBottom: '8px' }}>
              Tap any that are a must for you. Ventures without them will not be suggested.
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
              {(analysis.proposed_mandate.target_sectors || []).map((sec) => {
                const isMand = (answers.mandatory_sectors || []).includes(sec);
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => toggleMandatory('mandatory_sectors', sec)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: isMand ? '2px solid #991b1b' : '1px solid #cbd5e1',
                      background: isMand ? '#fef2f2' : '#fff',
                      color: isMand ? '#991b1b' : 'var(--bg-dark)',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {isMand ? 'Must have: ' : 'Flexible: '}{sec}
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {(analysis.proposed_mandate.accepted_arrangements || []).map((arr) => {
                const isMand = (answers.mandatory_arrangements || []).includes(arr);
                return (
                  <button
                    key={arr}
                    type="button"
                    onClick={() => toggleMandatory('mandatory_arrangements', arr)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: isMand ? '2px solid #991b1b' : '1px solid #cbd5e1',
                      background: isMand ? '#fef2f2' : '#fff',
                      color: isMand ? '#991b1b' : 'var(--bg-dark)',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {isMand ? 'Must have: ' : 'Flexible: '}{describeAnswer({ a: arr }, 'a', questions.find((q) => q.question_key === 'accepted_arrangements')?.options ?? [])}
                  </button>
                );
              })}
            </div>
          </div>
          )}

          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '20px' }}>
            {analysis.suitability_disclaimer}
          </div>

          <button
            type="button"
            disabled={submitting || answeredCount === 0}
            onClick={handleConfirmMandate}
            style={{ width: '100%', padding: '14px 24px', borderRadius: '10px', background: 'var(--bg-dark)', color: '#fff', fontWeight: 700, fontSize: '15px', border: 'none', cursor: 'pointer', opacity: answeredCount === 0 ? 0.55 : 1 }}
          >
            {submitting ? 'Saving...' : answeredCount === 0 ? 'Answer at least one question first' : 'Save and see ventures →'}
          </button>
        </div>
      )}
    </div>
  );
};

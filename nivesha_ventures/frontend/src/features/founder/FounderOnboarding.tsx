import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  OnboardingQuestion,
  OnboardingOption,
  OnboardingAnalysisResult,
  User,
} from '../../shared/types';
import { Api } from '../../shared/api';
import { formatINR } from '../../shared/formatters';
import {
  CANONICAL_ONBOARDING_QUESTIONS,
  analyzeOnboardingClient,
  deriveExperienceRangeBucket,
  normalizeCanonicalArrangement,
  CanonicalArrangement,
} from './founderIntelligence';
import {
  getFounderSessionState,
  saveOnboardingSessionDraft,
  saveFounderProfileSessionDraft,
  isLikelyConnectionError,
  syncFounderSessionAccount,
} from './founderSessionStore';

export interface OnboardingCompletionPayload {
  answers: Record<string, any>;
  analysis: OnboardingAnalysisResult;
  databaseDisconnected?: boolean;
}

interface FounderOnboardingProps {
  currentUser: User | null;
  onComplete: (payload: OnboardingCompletionPayload) => void;
  onCancel: () => void;
  onOpenLogin: () => void;
}

const normalizeOption = (opt: OnboardingOption | string): OnboardingOption => {
  if (typeof opt === 'string') {
    return { value: opt, label: opt };
  }
  return opt;
};

const withOtherOption = (opts: OnboardingOption[]): OnboardingOption[] => {
  const hasOther = opts.some((o) => o.value.toLowerCase() === 'other');
  if (hasOther) return opts;
  return [...opts, { value: 'Other', label: 'Other', hint: 'Type your own answer' }];
};

const ARRANGEMENT_Q10_CONFIG: Record<
  CanonicalArrangement,
  {
    title: string;
    subtitle: string;
    primaryField: string;
    primaryLabel: string;
    options: OnboardingOption[];
    showReturnRate?: boolean;
    returnLabel?: string;
    returnMin?: number;
    returnMax?: number;
    showDilutionStance?: boolean;
  }
> = {
  DEBT: {
    title: 'What security backing & target interest rate can your cash flows support?',
    subtitle: 'Debt structures pair tangible or cash-flow security with a predictable repayment rate.',
    primaryField: 'collateral_type',
    primaryLabel: 'Collateral / Security Backing',
    options: [
      { value: 'Clean-Title Land', label: 'Clean-Title Land', hint: 'Freehold plot or residential/commercial deed' },
      { value: 'Factory/Assets', label: 'Factory / Assets', hint: 'Machinery, equipment, or receivables' },
      { value: 'Unsecured', label: 'Cash-Flow / Personal Guarantee', hint: 'No hard asset lien; backed by operating cash flows' },
    ],
    showReturnRate: true,
    returnLabel: 'Target Annual Interest / Coupon Offered (% p.a., optional)',
    returnMin: 8,
    returnMax: 24,
  },
  EQUITY: {
    title: 'What ownership dilution & valuation stance fits this round?',
    subtitle: 'Growth Equity aligns long-term partners without fixed monthly debt repayments.',
    primaryField: 'equity_dilution_willingness',
    primaryLabel: 'Ownership Dilution Stance',
    options: [
      { value: 'Minority 5-15%', label: 'Minority Stake (5%–15%)', hint: 'Balanced minority dilution for expansion' },
      { value: 'Growth 15-25%', label: 'Strategic Minority (15%–25%)', hint: 'Larger growth cheque with active board alignment' },
      { value: 'Open to dilution', label: 'Open to Valuation Discussion', hint: 'Establish pre-money valuation cleanly in Step 3' },
    ],
    showDilutionStance: false,
  },
  REVENUE_SHARE: {
    title: 'What collection-linked payout expectation fits your unit economics?',
    subtitle: 'Revenue share scales repayments dynamically with gross or net collections until a cap.',
    primaryField: 'collateral_type',
    primaryLabel: 'Revenue-Share Payout Structure',
    options: [
      { value: 'Monthly Royalty (1.4x Cap)', label: 'Royalty Until 1.4x Cap', hint: 'Lower total cost matched to steady collections' },
      { value: 'Quarterly Royalty (1.6x Cap)', label: 'Royalty Until 1.6x Cap', hint: 'Slower amortization with moderate return cap' },
      { value: 'Escalating Gross Receipts Split', label: 'Variable Collection Split', hint: 'Set exact % share & cap inside Step 3' },
    ],
    showReturnRate: true,
    returnLabel: 'Indicative Annualized IRR Target for Royalty Cap (% p.a., optional)',
    returnMin: 10,
    returnMax: 26,
  },
  PARTIAL_BUYOUT: {
    title: 'What stake transition & handover structure are you planning?',
    subtitle: 'Partial buyout transfers an outgoing partner or promoter stake while preserving continuity.',
    primaryField: 'equity_dilution_willingness',
    primaryLabel: 'Buyout & Transition Scope',
    options: [
      { value: '10-25% Partner Exit', label: '10%–25% Partner Exit', hint: 'Silent investor/family co-owner exit with promoter stay' },
      { value: '25-50% Joint Transition', label: '25%–50% Strategic Buyout', hint: 'Shared leadership transition paired with growth capital' },
      { value: 'Staged Tranche Buyout', label: 'Milestone-Staged Buyout', hint: 'Tranched secondary transfer aligned with handover' },
    ],
  },
  HYBRID: {
    title: 'How should downside protection and upside participation be blended?',
    subtitle: 'Hybrid deals pair modest fixed security/yield with equity or revenue participation.',
    primaryField: 'collateral_type',
    primaryLabel: 'Blended Security / Buffer',
    options: [
      { value: 'Factory/Assets', label: 'Partial Asset Security + Equity', hint: 'Hard asset downside floor with minority kicker' },
      { value: 'Cash-Flow Waterfall + Conversion', label: 'Cash-Flow Waterfall + Convertible', hint: 'Yield tranche that converts or steps down on milestones' },
      { value: 'Unsecured', label: 'Unsecured Blended Note', hint: 'Higher yield / warrant structure without property lien' },
    ],
    showReturnRate: true,
    returnLabel: 'Base Debt/Coupon Yield Component (% p.a., optional)',
    returnMin: 8,
    returnMax: 22,
    showDilutionStance: true,
  },
  NEED_GUIDANCE: {
    title: 'What is your top structuring priority while choosing an arrangement?',
    subtitle: 'We will compare Debt, Equity, and Revenue Share trade-offs once your Step 3 numbers are in.',
    primaryField: 'equity_dilution_willingness',
    primaryLabel: 'Primary Structuring Priority',
    options: [
      { value: 'Minimize Fixed Monthly Burden', label: 'Keep Fixed Repayments Low', hint: 'Protect early/seasonal cash flows from fixed EMI stress' },
      { value: 'Minimize Ownership Dilution', label: 'Preserve Promoter Equity', hint: 'Prefer non-dilutive debt or capped revenue share' },
      { value: 'Optimize Lowest Cost of Capital', label: 'Optimize Cost & Partner Fit', hint: 'Evaluate all structures strictly by NPV / XIRR impact' },
    ],
  },
};

function mergeWithCanonicalQuestions(serverQuestions: OnboardingQuestion[]): OnboardingQuestion[] {
  const canonicalByKey = new Map(CANONICAL_ONBOARDING_QUESTIONS.map((q) => [q.question_key, q]));
  if (!serverQuestions || serverQuestions.length === 0) {
    return CANONICAL_ONBOARDING_QUESTIONS as OnboardingQuestion[];
  }
  const merged = serverQuestions.map((sq) => {
    const canonical = canonicalByKey.get(sq.question_key);
    if (!canonical) return sq;
    return {
      ...sq,
      ui_control_type: canonical.ui_control_type,
      label: canonical.label,
      description: canonical.description,
      question_type: canonical.question_type,
      options: canonical.options,
      placeholder: canonical.placeholder,
    };
  });
  return merged.sort((a, b) => a.order - b.order);
}

export const FounderOnboarding: React.FC<FounderOnboardingProps> = ({
  currentUser,
  onComplete,
  onCancel,
  onOpenLogin,
}) => {
  const [questions, setQuestions] = useState<OnboardingQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [analysis, setAnalysis] = useState<OnboardingAnalysisResult | null>(null);
  const [showFloorModal, setShowFloorModal] = useState(false);
  const [dbDisconnected, setDbDisconnected] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const otherInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      syncFounderSessionAccount(currentUser?.id);
      setLoading(true);
      setError(null);
      const sessionDraft = currentUser ? getFounderSessionState(currentUser.id) : null;
      let loadedQuestions: OnboardingQuestion[] = CANONICAL_ONBOARDING_QUESTIONS as OnboardingQuestion[];
      let disconnected = Boolean(sessionDraft?.isDatabaseDisconnected);

      try {
        const qList = await Api.getOnboardingQuestions(true);
        loadedQuestions = mergeWithCanonicalQuestions(qList);
      } catch (err: any) {
        if (isLikelyConnectionError(err)) {
          disconnected = true;
        } else {
          setError(err?.message || 'Unable to load remote discovery questions; using canonical offline set.');
        }
      }
      setQuestions(loadedQuestions);

      let mergedAnswers: Record<string, any> = {
        ...(sessionDraft?.onboardingAnswers || {}),
      };

      if (currentUser?.role === 'FOUNDER') {
        if (currentUser.firm_or_company && !mergedAnswers.company_name) {
          mergedAnswers.company_name = currentUser.firm_or_company;
        }
        if (Api.getToken()) {
          try {
            const profile = await Api.getFounderProfile();
            if (profile?.raw_discovery_answers && Object.keys(mergedAnswers).length === 0) {
              mergedAnswers = { ...profile.raw_discovery_answers, ...mergedAnswers };
            }
          } catch (err: any) {
            if (isLikelyConnectionError(err)) {
              disconnected = true;
            }
          }
        }
      }

      if (mergedAnswers.proposed_arrangement) {
        mergedAnswers.proposed_arrangement = normalizeCanonicalArrangement(
          String(mergedAnswers.proposed_arrangement)
        );
      }

      setAnswers(mergedAnswers);
      setDbDisconnected(disconnected);
      if (disconnected) {
        setStatusNotice(
          'Session Draft Mode (Database Disconnected): Your onboarding inputs remain strictly in session memory until PostgreSQL/Supabase is connected.'
        );
      }
      setLoading(false);
    };
    fetchData();
  }, [currentUser]);

  const totalQuestions = questions.length;
  const isReviewStep = totalQuestions > 0 && currentStep >= totalQuestions;
  const activeQuestion = !isReviewStep ? questions[currentStep] : null;
  const chosenArrangement: CanonicalArrangement = normalizeCanonicalArrangement(
    answers.proposed_arrangement
  );
  const q10Config = ARRANGEMENT_Q10_CONFIG[chosenArrangement];

  const resolveAnswersForSubmission = useCallback(
    (raw: Record<string, any>): Record<string, any> => {
      const resolved: Record<string, any> = { ...raw };
      questions.forEach((q) => {
        const key = q.question_key;
        const otherText = String(raw[`${key}_other`] || '').trim();
        if (key === 'collateral_and_return') {
          if (raw.collateral_type === 'Other' && raw.collateral_type_other) {
            resolved.collateral_type = String(raw.collateral_type_other).trim();
          }
          if (raw.equity_dilution_willingness === 'Other' && raw.equity_dilution_willingness_other) {
            resolved.equity_dilution_willingness = String(raw.equity_dilution_willingness_other).trim();
          }
        } else if (Array.isArray(raw[key])) {
          resolved[key] = raw[key].map((item: string) =>
            item === 'Other' && otherText ? otherText : item
          );
        } else if (raw[key] === 'Other' && otherText) {
          resolved[key] = otherText;
        }
      });

      if (resolved.proposed_arrangement) {
        resolved.proposed_arrangement = normalizeCanonicalArrangement(
          String(resolved.proposed_arrangement)
        );
      }
      if (resolved.experience_years !== undefined && resolved.experience_years !== null && String(resolved.experience_years).trim() !== '') {
        const parsedYears = Number(resolved.experience_years);
        if (Number.isFinite(parsedYears) && parsedYears >= 0) {
          resolved.experience_years = Math.floor(parsedYears);
          resolved.experience_bucket = deriveExperienceRangeBucket(Math.floor(parsedYears));
        }
      }
      return resolved;
    },
    [questions]
  );

  const validateQuestionStep = useCallback(
    (q: OnboardingQuestion | null, raw: Record<string, any>): string | null => {
      if (!q) return null;
      const key = q.question_key;
      const val = raw[key];

      if (key === 'experience_years') {
        if (val === undefined || val === null || String(val).trim() === '') {
          return 'Please enter your exact years of domain experience (enter 0 if starting fresh).';
        }
        const n = Number(val);
        if (!Number.isFinite(n) || n < 0 || n > 75) {
          return 'Exact years of experience must be a valid number between 0 and 75.';
        }
        return null;
      }

      if (key === 'capital_target') {
        const n = Number(val);
        if (!Number.isFinite(n) || n <= 0) {
          return 'Please select or enter an explicit capital target greater than ₹0.';
        }
        if (raw.capital_target_mode === 'Other' && !String(raw.capital_target_other || '').trim()) {
          return 'Please add your tranche or custom capital note.';
        }
        return null;
      }

      if (q.ui_control_type === 'multi_tap_cards') {
        const list = Array.isArray(val) ? val : [];
        if (list.length === 0) {
          return 'Select at least one option to continue.';
        }
        if (list.includes('Other') && !String(raw[`${key}_other`] || '').trim()) {
          return 'Please specify your custom "Other" entry.';
        }
        return null;
      }

      if (key === 'collateral_and_return') {
        const primaryVal = raw[q10Config.primaryField];
        if (!primaryVal || !String(primaryVal).trim()) {
          return `Please select your ${q10Config.primaryLabel.toLowerCase()} stance to continue.`;
        }
        if (primaryVal === 'Other' && !String(raw[`${q10Config.primaryField}_other`] || '').trim()) {
          return 'Please describe your custom structure preference.';
        }
        return null;
      }

      if (!val || !String(val).trim()) {
        return 'Please select an answer to proceed.';
      }
      if (val === 'Other' && !String(raw[`${key}_other`] || '').trim()) {
        return 'Please specify your custom answer.';
      }
      return null;
    },
    [q10Config]
  );

  const runAnalysisAndGoToReview = useCallback(
    async (latestAnswers: Record<string, any>) => {
      setAnalyzing(true);
      setError(null);
      setValidationError(null);
      const resolved = resolveAnswersForSubmission(latestAnswers);

      let result: OnboardingAnalysisResult;
      let disconnectedNow = dbDisconnected;

      try {
        if (!dbDisconnected && Api.getToken()) {
          const remote = await Api.analyzeOnboardingAnswers(resolved);
          const localBaseline = analyzeOnboardingClient(resolved);
          result = {
            ...remote,
            prefilled_story_blocks: {
              ...localBaseline.prefilled_story_blocks,
              ...remote.prefilled_story_blocks,
              proposed_arrangement: resolved.proposed_arrangement || localBaseline.prefilled_story_blocks.proposed_arrangement,
            },
          };
        } else {
          result = analyzeOnboardingClient(resolved);
        }
      } catch (err: any) {
        if (isLikelyConnectionError(err)) {
          disconnectedNow = true;
          setDbDisconnected(true);
          result = analyzeOnboardingClient(resolved);
        } else {
          result = analyzeOnboardingClient(resolved);
          setStatusNotice(
            `Offline synthesis used (${err?.message || 'remote analyzer unavailable'}). Answers are preserved in session memory.`
          );
        }
      }

      if (currentUser) {
        saveOnboardingSessionDraft(currentUser.id, resolved, result, disconnectedNow);
      }
      setAnalysis(result);
      setCurrentStep(totalQuestions);
      setAnalyzing(false);
    },
    [currentUser, dbDisconnected, resolveAnswersForSubmission, totalQuestions]
  );

  const goNext = useCallback(
    (overrideAnswers?: Record<string, any>) => {
      const latest = overrideAnswers || answers;
      const errMsg = validateQuestionStep(activeQuestion, latest);
      if (errMsg) {
        setValidationError(errMsg);
        return;
      }
      setValidationError(null);

      if (activeQuestion?.question_key === 'capital_target') {
        const amt = Number(latest.capital_target || 0);
        if (amt > 0 && amt < 1000000 && !showFloorModal) {
          setShowFloorModal(true);
          return;
        }
      }
      setShowFloorModal(false);

      if (currentUser) {
        saveOnboardingSessionDraft(currentUser.id, latest, analysis, dbDisconnected);
      }

      if (currentStep + 1 < totalQuestions) {
        setCurrentStep((s) => s + 1);
      } else {
        runAnalysisAndGoToReview(latest);
      }
    },
    [
      activeQuestion,
      analysis,
      answers,
      currentStep,
      currentUser,
      dbDisconnected,
      runAnalysisAndGoToReview,
      showFloorModal,
      totalQuestions,
      validateQuestionStep,
    ]
  );

  const handleSingleSelect = useCallback(
    (key: string, value: string, autoAdvance = true) => {
      const updated = { ...answers, [key]: value };
      setAnswers(updated);
      setValidationError(null);
      if (value === 'Other') {
        setTimeout(() => otherInputRef.current?.focus(), 60);
        return;
      }
      if (autoAdvance) {
        setTimeout(() => goNext(updated), 140);
      }
    },
    [answers, goNext]
  );

  const handleMultiToggle = useCallback(
    (key: string, value: string) => {
      setValidationError(null);
      const current: string[] = Array.isArray(answers[key]) ? answers[key] : [];
      const willSelect = !current.includes(value);
      const next = willSelect ? [...current, value] : current.filter((item) => item !== value);
      setAnswers((prev) => ({ ...prev, [key]: next }));
      if (value === 'Other' && willSelect) {
        setTimeout(() => otherInputRef.current?.focus(), 60);
      }
    },
    [answers]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeQuestion || isReviewStep || showFloorModal) return;
      const targetTag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (targetTag === 'input' || targetTag === 'textarea') {
        if (e.key === 'Enter') {
          e.preventDefault();
          goNext();
        }
        return;
      }

      const opts = withOtherOption((activeQuestion.options || []).map(normalizeOption));
      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= opts.length) {
        const chosen = opts[num - 1];
        if (
          activeQuestion.ui_control_type === 'tap_cards' ||
          activeQuestion.ui_control_type === 'ab_binary'
        ) {
          handleSingleSelect(activeQuestion.question_key, chosen.value, chosen.value !== 'Other');
        } else if (activeQuestion.ui_control_type === 'multi_tap_cards') {
          handleMultiToggle(activeQuestion.question_key, chosen.value);
        } else if (activeQuestion.ui_control_type === 'numeric_presets') {
          if (chosen.value === 'Other') {
            setAnswers((prev) => ({
              ...prev,
              [`${activeQuestion.question_key}_mode`]: 'Other',
            }));
            setTimeout(() => otherInputRef.current?.focus(), 60);
          } else {
            setAnswers((prev) => ({
              ...prev,
              [`${activeQuestion.question_key}_mode`]: undefined,
              [activeQuestion.question_key]: Number(chosen.value),
            }));
            setValidationError(null);
          }
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeQuestion, goNext, handleMultiToggle, handleSingleSelect, isReviewStep, showFloorModal]);

  const handleConfirmAndContinue = async () => {
    if (!currentUser) {
      onOpenLogin();
      return;
    }
    if (!analysis) return;

    const resolved = resolveAnswersForSubmission(answers);
    const derivedExpBucket =
      resolved.experience_years !== undefined && resolved.experience_years !== null
        ? deriveExperienceRangeBucket(Number(resolved.experience_years))
        : null;

    saveOnboardingSessionDraft(currentUser.id, resolved, analysis, dbDisconnected);
    saveFounderProfileSessionDraft(
      currentUser.id,
      {
        id: `session-fp-${currentUser.id}`,
        founder_id: currentUser.id,
        full_name: currentUser.full_name,
        email: currentUser.email,
        title: currentUser.title || null,
        firm_or_company: currentUser.firm_or_company || null,
        bio: currentUser.bio || null,
        role_archetype: resolved.role_archetype || null,
        experience_years:
          resolved.experience_years !== undefined ? String(resolved.experience_years) : null,
        core_expertise: Array.isArray(resolved.core_expertise) ? resolved.core_expertise : [],
        continuity_backup_plan: resolved.continuity_backup_plan || null,
        past_resilience_verified: derivedExpBucket === '3-5 yrs' || derivedExpBucket === '6-10 yrs' || derivedExpBucket === '10+ yrs',
        three_year_goal: resolved.three_year_goal || null,
        biggest_bottleneck: resolved.biggest_bottleneck || null,
        investor_involvement_pref: resolved.investor_involvement_pref || null,
        update_cadence: resolved.update_cadence || null,
        ai_summary: analysis.founder_summary,
        raw_discovery_answers: resolved,
      },
      dbDisconnected
    );

    if (!Api.getToken()) {
      setDbDisconnected(true);
      saveOnboardingSessionDraft(currentUser.id, resolved, analysis, true);
      onComplete({
        answers: resolved,
        analysis,
        databaseDisconnected: true,
      });
      return;
    }

    try {
      setSubmitting(true);
      setError(null);
      const res = await Api.submitOnboardingAnswers(resolved, analysis.founder_summary);
      onComplete({
        answers: resolved,
        analysis: res.analysis || analysis,
        databaseDisconnected: false,
      });
    } catch (err: any) {
      if (isLikelyConnectionError(err)) {
        setDbDisconnected(true);
        saveOnboardingSessionDraft(currentUser.id, resolved, analysis, true);
        setStatusNotice(
          'Database is disconnected — answers saved only in current session memory. Continuing to Story Builder.'
        );
        onComplete({
          answers: resolved,
          analysis,
          databaseDisconnected: true,
        });
      } else {
        const msg = err?.message || 'Failed to save onboarding discovery';
        if (msg.toLowerCase().includes('authentication') || msg.toLowerCase().includes('sign in')) {
          onOpenLogin();
        }
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!currentUser) {
    return (
      <div style={{ maxWidth: '640px', margin: '80px auto', textAlign: 'center', padding: '0 20px' }}>
        <div className="eyebrow" style={{ marginBottom: '8px' }}>FOUNDER DISCOVERY</div>
        <h2 style={{ fontSize: '32px', color: 'var(--bg-dark)', marginBottom: '12px' }}>
          Structured Founder Onboarding
        </h2>
        <p style={{ fontSize: '15px', color: 'var(--text-muted)', marginBottom: '28px', lineHeight: 1.6 }}>
          Sign in as a Founder to complete the 12-question discovery flow. Your registration name and
          company are reused automatically, with zero duplicate forms.
        </p>
        <button
          onClick={onOpenLogin}
          style={{
            padding: '13px 28px',
            borderRadius: '8px',
            background: 'var(--bg-dark)',
            color: '#ffffff',
            fontWeight: 600,
            fontSize: '15px',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          Sign In as Founder to Continue
        </button>
      </div>
    );
  }

  if (loading || analyzing) {
    return (
      <div style={{ minHeight: '65vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--bg-dark)', marginBottom: '6px' }}>
          {analyzing ? 'Synthesizing your structured founder profile...' : 'Loading 12-Step Founder Discovery...'}
        </div>
        <div style={{ fontSize: '13px' }}>Preparing canonical inputs, ₹10L baseline check &amp; continuity insights</div>
      </div>
    );
  }

  const progressPct = isReviewStep
    ? 100
    : totalQuestions > 0
      ? Math.round(((currentStep + 1) / totalQuestions) * 100)
      : 0;

  const activeOptions = activeQuestion
    ? withOtherOption((activeQuestion.options || []).map(normalizeOption))
    : [];

  return (
    <div style={{ minHeight: 'calc(100vh - 80px)', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '32px 20px 64px', maxWidth: '800px', margin: '0 auto' }}>
      {/* Reused Registration Identity Pill */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
          padding: '10px 14px',
          background: '#f8fafc',
          border: '1px solid var(--border-light)',
          borderRadius: '10px',
          marginBottom: '18px',
          fontSize: '12.5px',
          color: 'var(--text-muted)',
        }}
      >
        <div>
          Account: <strong style={{ color: 'var(--bg-dark)' }}>{currentUser.full_name}</strong>
          {currentUser.firm_or_company ? ` · ${currentUser.firm_or_company}` : ''}
        </div>
        <span
          style={{
            padding: '2px 9px',
            borderRadius: '999px',
            fontWeight: 700,
            fontSize: '11px',
            background: dbDisconnected ? '#fffbeb' : '#f1f5f9',
            color: dbDisconnected ? '#92400e' : '#334155',
            border: `1px solid ${dbDisconnected ? '#fcd34d' : '#cbd5e1'}`,
          }}
        >
          {dbDisconnected ? 'Session Draft Mode (DB Disconnected)' : 'Canonical Reused Identity'}
        </span>
      </div>

      {/* Top Progress Bar & Back Navigation */}
      <div style={{ marginBottom: '22px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <button
            type="button"
            onClick={() => {
              setValidationError(null);
              if (currentStep > 0) {
                setShowFloorModal(false);
                setCurrentStep((s) => s - 1);
              } else {
                onCancel();
              }
            }}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '13.5px', cursor: 'pointer', padding: 0 }}
          >
            &larr; {currentStep > 0 ? 'Previous Question' : 'Back to Dashboard'}
          </button>
          <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--bg-dark)', letterSpacing: '0.04em' }}>
            {isReviewStep ? 'STEP 13 OF 13 · PROFILE SYNTHESIS' : `STEP ${currentStep + 1} OF ${totalQuestions}`}
          </span>
        </div>
        <div style={{ height: '6px', background: '#e5e7eb', borderRadius: '999px', overflow: 'hidden' }}>
          <div style={{ width: `${progressPct}%`, height: '100%', background: 'var(--accent-gold)', transition: 'width 0.25s ease' }} />
        </div>
      </div>

      {statusNotice && (
        <div style={{ padding: '10px 14px', background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e', borderRadius: '8px', marginBottom: '16px', fontSize: '12.5px' }}>
          {statusNotice}
        </div>
      )}

      {error && (
        <div style={{ padding: '12px 16px', background: '#fef2f2', border: '1px solid #fecaca', color: 'var(--accent-red)', borderRadius: '8px', marginBottom: '16px', fontSize: '13.5px' }}>
          {error}
        </div>
      )}

      {/* Non-blocking ₹10 Lakh Floor Notice */}
      {showFloorModal && (
        <div style={{ padding: '24px', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '12px', marginBottom: '24px' }}>
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#92400e', marginBottom: '8px' }}>
            ₹10 Lakh Platform Baseline Notice
          </div>
          <p style={{ fontSize: '14px', color: '#78350f', lineHeight: 1.55, marginBottom: '16px' }}>
            You entered {formatINR(Number(answers.capital_target || 0))}. Nivesha Ventures specializes in
            high-ticket opportunities starting at <strong>₹10,00,000 (₹10 Lakhs)</strong>. Would you like to
            adjust your expansion scope to ₹10L+ or continue with this amount?
          </p>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                const updated = { ...answers, capital_target: 1000000 };
                setAnswers(updated);
                setShowFloorModal(false);
                goNext(updated);
              }}
              style={{ padding: '10px 18px', borderRadius: '6px', background: 'var(--bg-dark)', color: '#fff', fontWeight: 600, fontSize: '13.5px', border: 'none', cursor: 'pointer' }}
            >
              Adjust Scope to ₹10 Lakhs &amp; Continue
            </button>
            <button
              type="button"
              onClick={() => {
                setShowFloorModal(false);
                if (currentStep + 1 < totalQuestions) setCurrentStep((s) => s + 1);
                else runAnalysisAndGoToReview(answers);
              }}
              style={{ padding: '10px 18px', borderRadius: '6px', background: '#ffffff', color: '#92400e', border: '1px solid #f59e0b', fontWeight: 600, fontSize: '13.5px', cursor: 'pointer' }}
            >
              Keep Entered Amount &amp; Continue
            </button>
          </div>
        </div>
      )}

      {/* Active Question Card (Steps 1-12) */}
      {activeQuestion && (
        <div style={{ background: '#ffffff', border: '1px solid var(--border-light)', borderRadius: '16px', padding: '34px', boxShadow: 'var(--shadow-md)' }}>
          <div className="eyebrow" style={{ marginBottom: '8px' }}>
            {activeQuestion.category.replace(/_/g, ' ').toUpperCase()}
            {activeQuestion.question_key === 'update_cadence' ? ' · MIS REPORTING ONLY (NOT CASH PAYOUTS)' : ''}
          </div>
          <h1 style={{ fontSize: '26px', color: 'var(--bg-dark)', marginBottom: '10px', lineHeight: 1.25 }}>
            {activeQuestion.question_key === 'collateral_and_return' ? q10Config.title : activeQuestion.label}
          </h1>
          <p style={{ fontSize: '14.5px', color: 'var(--text-muted)', marginBottom: '26px', lineHeight: 1.55 }}>
            {activeQuestion.question_key === 'collateral_and_return' ? q10Config.subtitle : activeQuestion.description}
          </p>

          {/* 1. Tap Cards & Binary A/B */}
          {(activeQuestion.ui_control_type === 'tap_cards' || activeQuestion.ui_control_type === 'ab_binary') && (
            <div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns:
                    activeQuestion.ui_control_type === 'ab_binary'
                      ? 'repeat(auto-fit, minmax(260px, 1fr))'
                      : 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: '14px',
                }}
              >
                {activeOptions.map((opt, idx) => {
                  const selected = answers[activeQuestion.question_key] === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleSingleSelect(activeQuestion.question_key, opt.value, opt.value !== 'Other')}
                      style={{
                        textAlign: 'left',
                        padding: '18px 20px',
                        borderRadius: '12px',
                        border: selected ? '2px solid var(--bg-dark)' : '1px solid var(--border-light)',
                        background: selected ? '#f8fafc' : '#ffffff',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '15.5px', fontWeight: 600, color: 'var(--bg-dark)' }}>{opt.label}</span>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', background: '#f1f5f9', padding: '2px 7px', borderRadius: '4px' }}>
                          {idx + 1}
                        </span>
                      </div>
                      {opt.hint && <span style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.4 }}>{opt.hint}</span>}
                    </button>
                  );
                })}
              </div>

              {answers[activeQuestion.question_key] === 'Other' && (
                <div style={{ marginTop: '20px', padding: '16px', background: '#f8fafc', borderRadius: '12px', border: '1px solid var(--border-light)' }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--bg-dark)', marginBottom: '8px' }}>
                    Please specify your answer:
                  </label>
                  <input
                    ref={otherInputRef}
                    type="text"
                    value={answers[`${activeQuestion.question_key}_other`] || ''}
                    onChange={(e) => {
                      setValidationError(null);
                      setAnswers((prev) => ({
                        ...prev,
                        [`${activeQuestion.question_key}_other`]: e.target.value,
                      }));
                    }}
                    placeholder="Type your custom answer here..."
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      fontSize: '14.5px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      marginBottom: '14px',
                      boxSizing: 'border-box',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => goNext()}
                    style={{ padding: '11px 24px', borderRadius: '8px', background: 'var(--bg-dark)', color: '#fff', fontWeight: 600, fontSize: '14px', border: 'none', cursor: 'pointer' }}
                  >
                    Continue &rarr;
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 2. Multi-Select Tap Cards */}
          {activeQuestion.ui_control_type === 'multi_tap_cards' && (
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
                {activeOptions.map((opt, idx) => {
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
                        padding: '13px 18px',
                        borderRadius: '10px',
                        border: selected ? '2px solid var(--bg-dark)' : '1px solid var(--border-light)',
                        background: selected ? 'var(--bg-dark)' : '#ffffff',
                        color: selected ? '#ffffff' : 'var(--bg-dark)',
                        fontWeight: 600,
                        fontSize: '14px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <span>{selected ? '✓' : `${idx + 1}.`}</span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {Array.isArray(answers[activeQuestion.question_key]) &&
                answers[activeQuestion.question_key].includes('Other') && (
                  <div style={{ marginBottom: '20px', padding: '16px', background: '#f8fafc', borderRadius: '12px', border: '1px solid var(--border-light)' }}>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--bg-dark)', marginBottom: '8px' }}>
                      Specify your other capability / use of funds:
                    </label>
                    <input
                      ref={otherInputRef}
                      type="text"
                      value={answers[`${activeQuestion.question_key}_other`] || ''}
                      onChange={(e) => {
                        setValidationError(null);
                        setAnswers((prev) => ({
                          ...prev,
                          [`${activeQuestion.question_key}_other`]: e.target.value,
                        }));
                      }}
                      placeholder="Type your custom answer here..."
                      style={{
                        width: '100%',
                        padding: '12px 14px',
                        fontSize: '14.5px',
                        borderRadius: '8px',
                        border: '1px solid #cbd5e1',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                )}

              <button
                type="button"
                onClick={() => goNext()}
                style={{ padding: '12px 26px', borderRadius: '8px', background: 'var(--bg-dark)', color: '#fff', fontWeight: 600, fontSize: '14.5px', border: 'none', cursor: 'pointer' }}
              >
                Continue &rarr;
              </button>
            </div>
          )}

          {/* 3. Numeric Presets + Exact Entry (supports both Q2 Experience Years & Q7 Capital Target with ZERO defaults) */}
          {activeQuestion.ui_control_type === 'numeric_presets' && (() => {
            const key = activeQuestion.question_key;
            const isExperience = key === 'experience_years';
            const rawVal = answers[key];
            const numericVal =
              rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== '' && Number.isFinite(Number(rawVal))
                ? Number(rawVal)
                : '';
            const derivedBucket =
              isExperience && numericVal !== ''
                ? deriveExperienceRangeBucket(Number(numericVal))
                : null;
            const modeKey = `${key}_mode`;

            return (
              <div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '20px' }}>
                  {activeOptions
                    .filter((opt) => (isExperience ? opt.value !== 'Other' : true))
                    .map((opt) => {
                      const isOther = opt.value === 'Other';
                      const optNum = Number(opt.value);
                      const selected = isOther
                        ? answers[modeKey] === 'Other'
                        : answers[modeKey] !== 'Other' && numericVal !== '' && Number(numericVal) === optNum;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setValidationError(null);
                            if (isOther) {
                              setAnswers((prev) => ({ ...prev, [modeKey]: 'Other' }));
                              setTimeout(() => otherInputRef.current?.focus(), 60);
                            } else {
                              setAnswers((prev) => ({ ...prev, [modeKey]: undefined, [key]: optNum }));
                            }
                          }}
                          style={{
                            padding: '11px 18px',
                            borderRadius: '999px',
                            border: selected ? '2px solid var(--bg-dark)' : '1px solid var(--border-light)',
                            background: selected ? 'var(--bg-dark)' : '#f8fafc',
                            color: selected ? '#ffffff' : 'var(--bg-dark)',
                            fontWeight: 700,
                            fontSize: '14px',
                            cursor: 'pointer',
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                </div>

                {!isExperience && answers[modeKey] === 'Other' && (
                  <div style={{ marginBottom: '18px', padding: '14px 16px', background: '#f8fafc', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--bg-dark)', marginBottom: '8px' }}>
                      Custom Capital Note / Tranche Details:
                    </label>
                    <input
                      ref={otherInputRef}
                      type="text"
                      value={answers.capital_target_other || ''}
                      onChange={(e) => {
                        setValidationError(null);
                        setAnswers((prev) => ({ ...prev, capital_target_other: e.target.value }));
                      }}
                      placeholder="e.g., ₹75L in 2 tranches (₹40L upfront + ₹35L milestone)"
                      style={{ width: '100%', padding: '11px 14px', fontSize: '14px', borderRadius: '8px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }}
                    />
                  </div>
                )}

                <div style={{ marginBottom: '24px' }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '8px' }}>
                    {isExperience ? 'Exact Years of Experience (Integer)' : 'Exact Capital Amount (INR)'}
                  </label>
                  <input
                    type="number"
                    min={isExperience ? 0 : 100000}
                    max={isExperience ? 75 : undefined}
                    step={isExperience ? 1 : 50000}
                    value={numericVal}
                    placeholder={activeQuestion.placeholder || (isExperience ? 'Enter exact integer years (e.g. 6)' : 'Enter exact INR amount')}
                    onChange={(e) => {
                      setValidationError(null);
                      const v = e.target.value;
                      setAnswers((prev) => ({
                        ...prev,
                        [key]: v === '' ? undefined : Number(v),
                      }));
                    }}
                    style={{ width: '100%', padding: '14px 16px', fontSize: '18px', fontWeight: 700, borderRadius: '10px', border: '1px solid var(--border-light)', boxSizing: 'border-box' }}
                  />
                  <div style={{ marginTop: '8px', fontSize: '13px', color: 'var(--text-muted)' }}>
                    {isExperience ? (
                      derivedBucket ? (
                        <span>Derived experience bracket: <strong style={{ color: 'var(--bg-dark)' }}>{derivedBucket}</strong></span>
                      ) : (
                        <span>Enter exact years — never estimated from midpoint ranges.</span>
                      )
                    ) : numericVal !== '' ? (
                      <span>Formatted: <strong style={{ color: 'var(--bg-dark)' }}>{formatINR(Number(numericVal))}</strong></span>
                    ) : (
                      <span>No pre-filled capital amount — enter your authentic capital need.</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => goNext()}
                  style={{ padding: '12px 26px', borderRadius: '8px', background: 'var(--bg-dark)', color: '#fff', fontWeight: 600, fontSize: '14.5px', border: 'none', cursor: 'pointer' }}
                >
                  Continue &rarr;
                </button>
              </div>
            );
          })()}

          {/* 4. Arrangement-Adaptive Q10 (Zero pre-filled 14% / Clean-Title Land) */}
          {activeQuestion.ui_control_type === 'conditional_collateral_slider' && (() => {
            const adaptiveOpts = withOtherOption(q10Config.options);
            const selectedPrimary = answers[q10Config.primaryField];
            const rawRate = answers.offered_return_rate;
            const hasRate =
              rawRate !== undefined && rawRate !== null && String(rawRate).trim() !== '' && Number.isFinite(Number(rawRate));

            return (
              <div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--bg-dark)', marginBottom: '10px' }}>
                  {q10Config.primaryLabel} ({chosenArrangement.replace(/_/g, ' ')})
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: '12px', marginBottom: '20px' }}>
                  {adaptiveOpts.map((opt) => {
                    const selected = selectedPrimary === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setValidationError(null);
                          setAnswers((prev) => ({ ...prev, [q10Config.primaryField]: opt.value }));
                          if (opt.value === 'Other') {
                            setTimeout(() => otherInputRef.current?.focus(), 60);
                          }
                        }}
                        style={{
                          textAlign: 'left',
                          padding: '15px',
                          borderRadius: '10px',
                          border: selected ? '2px solid var(--bg-dark)' : '1px solid var(--border-light)',
                          background: selected ? '#f8fafc' : '#ffffff',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--bg-dark)', marginBottom: '4px' }}>{opt.label}</div>
                        {opt.hint && <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{opt.hint}</div>}
                      </button>
                    );
                  })}
                </div>

                {selectedPrimary === 'Other' && (
                  <div style={{ marginBottom: '20px', padding: '16px', background: '#f8fafc', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--bg-dark)', marginBottom: '8px' }}>
                      Describe your preferred {q10Config.primaryLabel.toLowerCase()}:
                    </label>
                    <input
                      ref={otherInputRef}
                      type="text"
                      value={answers[`${q10Config.primaryField}_other`] || ''}
                      onChange={(e) => {
                        setValidationError(null);
                        setAnswers((prev) => ({
                          ...prev,
                          [`${q10Config.primaryField}_other`]: e.target.value,
                        }));
                      }}
                      placeholder="Specify custom security, royalty terms, or dilution preference..."
                      style={{ width: '100%', padding: '12px 14px', fontSize: '14px', borderRadius: '8px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }}
                    />
                  </div>
                )}

                {q10Config.showDilutionStance && (
                  <div style={{ marginBottom: '22px' }}>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--bg-dark)', marginBottom: '8px' }}>
                      Equity Kicker / Conversion Stance (Optional)
                    </div>
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      {['Open to Minority Kicker', 'Warrant / Milestone Conversion', 'Zero Permanent Dilution'].map((stance) => {
                        const active = answers.equity_dilution_willingness === stance;
                        return (
                          <button
                            key={stance}
                            type="button"
                            onClick={() => setAnswers((prev) => ({ ...prev, equity_dilution_willingness: stance }))}
                            style={{
                              padding: '9px 15px',
                              borderRadius: '8px',
                              border: active ? '2px solid var(--bg-dark)' : '1px solid var(--border-light)',
                              background: active ? 'var(--bg-dark)' : '#fff',
                              color: active ? '#fff' : 'var(--bg-dark)',
                              fontSize: '13px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            {stance}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {q10Config.showReturnRate && (
                  <div style={{ marginBottom: '26px', padding: '18px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '10px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--bg-dark)' }}>
                        {q10Config.returnLabel}
                      </span>
                      <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--bg-dark)' }}>
                        {hasRate ? `${rawRate}% p.a.` : 'Not set yet'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                      {[10, 12, 14, 16, 18].map((pct) => {
                        const active = hasRate && Number(rawRate) === pct;
                        return (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setAnswers((prev) => ({ ...prev, offered_return_rate: pct }))}
                            style={{
                              padding: '6px 12px',
                              borderRadius: '999px',
                              border: active ? '2px solid var(--bg-dark)' : '1px solid #cbd5e1',
                              background: active ? 'var(--bg-dark)' : '#ffffff',
                              color: active ? '#ffffff' : 'var(--bg-dark)',
                              fontSize: '12.5px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            {pct}%
                          </button>
                        );
                      })}
                      {hasRate && (
                        <button
                          type="button"
                          onClick={() => setAnswers((prev) => ({ ...prev, offered_return_rate: undefined }))}
                          style={{
                            padding: '6px 12px',
                            borderRadius: '999px',
                            border: '1px solid #e2e8f0',
                            background: '#ffffff',
                            color: 'var(--text-muted)',
                            fontSize: '12px',
                            cursor: 'pointer',
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      min={q10Config.returnMin || 6}
                      max={q10Config.returnMax || 36}
                      step={0.5}
                      value={hasRate ? Number(rawRate) : ''}
                      placeholder="Leave blank if to be structured in Step 3"
                      onChange={(e) => {
                        const v = e.target.value;
                        setAnswers((prev) => ({
                          ...prev,
                          offered_return_rate: v === '' ? undefined : Number(v),
                        }));
                      }}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14px', boxSizing: 'border-box' }}
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => goNext()}
                  style={{ padding: '12px 26px', borderRadius: '8px', background: 'var(--bg-dark)', color: '#fff', fontWeight: 600, fontSize: '14.5px', border: 'none', cursor: 'pointer' }}
                >
                  Continue &rarr;
                </button>
              </div>
            );
          })()}

          {validationError && (
            <div style={{ marginTop: '16px', padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', color: '#991b1b', fontSize: '13px', fontWeight: 500 }}>
              {validationError}
            </div>
          )}

          <div style={{ marginTop: '20px', fontSize: '12px', color: 'var(--text-muted)' }}>
            Tip: Use number keys <strong>1–{activeOptions.length}</strong> for quick selection, or press <strong>Enter</strong> to advance.
          </div>
        </div>
      )}

      {/* Step 13: Structured Founder Profile Synthesis */}
      {isReviewStep && analysis && (
        <div style={{ background: '#ffffff', border: '1px solid var(--border-light)', borderRadius: '16px', padding: '34px', boxShadow: 'var(--shadow-md)' }}>
          <div className="eyebrow" style={{ marginBottom: '6px' }}>STRUCTURED PROFILE SYNTHESIS · STEP 13</div>
          <h1 style={{ fontSize: '26px', color: 'var(--bg-dark)', marginBottom: '14px' }}>
            Review Your Founder Discovery Answers
          </h1>

          <div style={{ padding: '18px 20px', background: '#f8fafc', borderRadius: '10px', borderLeft: '4px solid var(--accent-gold)', fontSize: '14.5px', lineHeight: 1.6, color: 'var(--bg-dark)', marginBottom: '22px' }}>
            {analysis.founder_summary}
          </div>

          {analysis.value_discovery_tips.length > 0 && (
            <div style={{ padding: '16px 18px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', marginBottom: '16px' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e40af', marginBottom: '6px' }}>
                Structuring &amp; Value-Protection Notes
              </div>
              {analysis.value_discovery_tips.map((tip, i) => (
                <p key={i} style={{ fontSize: '13.5px', color: '#1e3a8a', margin: '4px 0', lineHeight: 1.5 }}>
                  {tip}
                </p>
              ))}
            </div>
          )}

          {analysis.detected_conflicts.length > 0 && (
            <div style={{ padding: '16px 18px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', marginBottom: '16px' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#991b1b', marginBottom: '6px' }}>
                Risk &amp; Trade-Off Checks
              </div>
              {analysis.detected_conflicts.map((conflict, i) => (
                <p key={i} style={{ fontSize: '13.5px', color: '#7f1d1d', margin: '4px 0', lineHeight: 1.5 }}>
                  • {conflict}
                </p>
              ))}
            </div>
          )}

          {analysis.reality_check_chips.length > 0 && (
            <div style={{ marginBottom: '22px' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--bg-dark)', marginBottom: '8px' }}>
                Budget Items to Account For in Your Story Builder
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {analysis.reality_check_chips.map((chip, i) => (
                  <span key={i} style={{ padding: '7px 12px', borderRadius: '999px', background: '#fef3c7', color: '#92400e', fontSize: '12.5px', fontWeight: 600 }}>
                    {chip}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px', marginBottom: '20px' }}>
            <div style={{ padding: '12px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12.5px' }}>
              <div style={{ fontWeight: 700, color: 'var(--bg-dark)', marginBottom: '4px' }}>Authoritative Storage: Founder Profile</div>
              <div style={{ color: 'var(--text-muted)' }}>
                Role, Exact Experience ({answers.experience_years ?? '—'} yrs), Capabilities, Continuity Plan, 3-Year Goal, Bottleneck, Investor Style &amp; MIS Cadence.
              </div>
            </div>
            <div style={{ padding: '12px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12.5px' }}>
              <div style={{ fontWeight: 700, color: 'var(--bg-dark)', marginBottom: '4px' }}>Pre-Filled into Story Builder</div>
              <div style={{ color: 'var(--text-muted)' }}>
                Capital Target, Capital Uses, Proposed Arrangement &amp; Arrangement Terms — shared cleanly without duplicate questions.
              </div>
            </div>
          </div>

          {/* Tap-to-Edit Pills */}
          <div style={{ marginBottom: '28px' }}>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '10px' }}>
              Tap any pill to jump back and edit:
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {questions.map((q, idx) => {
                const resolved = resolveAnswersForSubmission(answers);
                let displayVal: any = resolved[q.question_key];
                if (q.question_key === 'experience_years') {
                  displayVal =
                    resolved.experience_years !== undefined
                      ? `${resolved.experience_years} yrs (${resolved.experience_bucket || 'exact'})`
                      : 'Not set';
                } else if (q.question_key === 'capital_target') {
                  displayVal = resolved.capital_target
                    ? resolved.capital_target_other
                      ? `${formatINR(Number(resolved.capital_target))} (${resolved.capital_target_other})`
                      : formatINR(Number(resolved.capital_target))
                    : 'Not set';
                } else if (q.question_key === 'collateral_and_return') {
                  const primary = resolved[q10Config.primaryField];
                  const rateText =
                    resolved.offered_return_rate !== undefined && resolved.offered_return_rate !== null
                      ? ` · ${resolved.offered_return_rate}%`
                      : '';
                  displayVal = primary ? `${primary}${rateText}` : 'Not set';
                } else if (Array.isArray(displayVal)) {
                  displayVal = displayVal.join(', ');
                }
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentStep(idx)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: '#ffffff',
                      fontSize: '12.5px',
                      color: 'var(--bg-dark)',
                      cursor: 'pointer',
                    }}
                  >
                    <strong>{idx + 1}.</strong> {String(displayVal || 'Not set')}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleConfirmAndContinue}
            style={{
              width: '100%',
              padding: '14px 24px',
              borderRadius: '10px',
              background: 'var(--bg-dark)',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '15px',
              border: 'none',
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
          >
            {submitting
              ? 'Saving Discovery...'
              : dbDisconnected
                ? 'Save Session Draft & Continue to 7-Step Story Builder →'
                : 'Confirm & Continue to 7-Step Story Builder →'}
          </button>
        </div>
      )}
    </div>
  );
};

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  OnboardingQuestion,
  OnboardingOption,
  OnboardingAnalysisResult,
  User,
} from '../../shared/types';
import { Api } from '../../shared/api';
import { formatINR } from '../../shared/formatters';
import './founderDesignSystem.css';
import {
  FounderButton,
  FounderCard,
  FounderNoticeBanner,
  FounderStatusBadge,
} from './components/FounderUI';
import {
  CANONICAL_ONBOARDING_QUESTIONS,
  analyzeOnboardingClient,
  deriveExperienceRangeBucket,
  normalizeCanonicalArrangement,
  CanonicalArrangement,
} from './founderIntelligence';
import { submitFounderOnboardingForVenture } from './founderApi';
import {
  consumeFounderBuilderIntent,
  getFounderSessionState,
  saveOnboardingSessionDraft,
  saveFounderProfileSessionDraft,
  isLikelyConnectionError,
  setActiveVentureSelection,
  setFounderBuilderIntent,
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
          resolved.experience_years !== undefined && resolved.experience_years !== null
            ? String(resolved.experience_years)
            : null,
        core_expertise: Array.isArray(resolved.core_expertise) ? resolved.core_expertise : [],
        continuity_backup_plan: resolved.continuity_backup_plan || null,
        past_resilience_verified: false,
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
      const intent = consumeFounderBuilderIntent(currentUser.id);
      const targetVentureId = intent?.mode === 'EDIT_VENTURE' ? intent.ventureId : null;
      const submitAnswers =
        intent?.mode === 'NEW_VENTURE'
          ? { ...resolved, create_new_venture: true }
          : resolved;
      const res = await submitFounderOnboardingForVenture(
        submitAnswers,
        analysis.founder_summary,
        targetVentureId
      );
      if (res.venture_id) {
        setActiveVentureSelection(currentUser.id, res.venture_id);
        setFounderBuilderIntent(currentUser.id, {
          mode: 'EDIT_VENTURE',
          ventureId: res.venture_id,
          initialStep: 1,
        });
      }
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
      <div className="nv-fnd-workspace" style={{ maxWidth: '700px', paddingTop: '56px' }}>
        <FounderCard
          title="Founder Discovery Onboarding"
          subtitle="Sign in as a Founder to answer 12 quick questions. Your registration details are reused automatically."
        >
          <div style={{ marginTop: '8px' }}>
            <FounderButton variant="primary" onClick={onOpenLogin}>
              Sign In as Founder to Continue
            </FounderButton>
          </div>
        </FounderCard>
      </div>
    );
  }

  if (loading || analyzing) {
    return (
      <div className="nv-fnd-workspace" style={{ maxWidth: '700px', paddingTop: '64px' }}>
        <FounderCard>
          <div style={{ textAlign: 'center', padding: '24px 8px' }}>
            <div style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', marginBottom: '6px' }}>
              {analyzing ? 'Preparing your onboarding summary...' : 'Loading Founder Onboarding...'}
            </div>
            <div style={{ fontSize: '13px', color: '#475569' }}>
              {analyzing
                ? 'Organizing your answers for the 7-step Story Builder.'
                : 'Loading canonical questions and reusing existing profile inputs.'}
            </div>
          </div>
        </FounderCard>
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

  const categoryLabels: Record<string, string> = {
    background: 'Founder Background',
    experience: 'Execution & Continuity',
    vision: 'Business Goals',
    funding_intent: 'Capital & Structure',
    expectations: 'Working Style & Reporting',
  };

  const activeCategoryLabel = activeQuestion
    ? categoryLabels[activeQuestion.category] || 'Founder Discovery'
    : 'Review & Confirm';

  return (
    <div className="nv-fnd-workspace" style={{ maxWidth: '820px' }}>
      {/* Reused Registration Identity Bar */}
      <FounderCard compact style={{ marginBottom: '14px', background: '#f8fafc' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            fontSize: '12.5px',
            color: '#475569',
          }}
        >
          <div>
            Account: <strong style={{ color: '#0f172a' }}>{currentUser.full_name}</strong>
            {currentUser.firm_or_company ? ` · ${currentUser.firm_or_company}` : ''}
          </div>
          <FounderStatusBadge tone={dbDisconnected ? 'amber' : 'blue'}>
            {dbDisconnected ? 'Session Draft Mode (Offline)' : 'Profile Details Reused'}
          </FounderStatusBadge>
        </div>
      </FounderCard>

      {/* Top Navigation & Progress */}
      <div style={{ marginBottom: '18px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            marginBottom: '10px',
            flexWrap: 'wrap',
          }}
        >
          <FounderButton
            variant="subtle"
            size="sm"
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
          >
            &larr; {currentStep > 0 ? 'Previous Question' : 'Back to Dashboard'}
          </FounderButton>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f172a' }}>
              {isReviewStep
                ? 'Final Review (Step 13 of 13)'
                : `Question ${currentStep + 1} of ${totalQuestions}`}
            </span>
            <span style={{ fontSize: '12px', color: '#64748b' }}>({progressPct}%)</span>
          </div>
        </div>
        <div
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          style={{ height: '6px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}
        >
          <div
            style={{
              width: `${progressPct}%`,
              height: '100%',
              background: '#1d4ed8',
              transition: 'width 220ms ease',
            }}
          />
        </div>
        {totalQuestions > 0 && (
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '10px' }}>
            {questions.map((q, idx) => {
              const isCurrent = !isReviewStep && idx === currentStep;
              const hasValue =
                q.question_key === 'collateral_and_return'
                  ? Boolean(answers.collateral_type || answers.equity_dilution_willingness)
                  : answers[q.question_key] !== undefined &&
                    answers[q.question_key] !== '' &&
                    (!Array.isArray(answers[q.question_key]) || answers[q.question_key].length > 0);
              return (
                <button
                  key={q.id}
                  type="button"
                  title={`Jump to Question ${idx + 1}: ${q.label}`}
                  onClick={() => {
                    setValidationError(null);
                    setShowFloorModal(false);
                    setCurrentStep(idx);
                  }}
                  style={{
                    minWidth: '28px',
                    height: '24px',
                    padding: '0 7px',
                    borderRadius: '999px',
                    border: isCurrent
                      ? '1px solid #1d4ed8'
                      : hasValue
                        ? '1px solid #bfdbfe'
                        : '1px solid #e2e8f0',
                    background: isCurrent ? '#1d4ed8' : hasValue ? '#eff6ff' : '#ffffff',
                    color: isCurrent ? '#ffffff' : hasValue ? '#1e40af' : '#64748b',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {statusNotice && (
        <div style={{ marginBottom: '14px' }}>
          <FounderNoticeBanner tone="warning">{statusNotice}</FounderNoticeBanner>
        </div>
      )}

      {error && (
        <div style={{ marginBottom: '14px' }}>
          <FounderNoticeBanner tone="danger">{error}</FounderNoticeBanner>
        </div>
      )}

      {/* Non-blocking ₹10 Lakh Floor Notice */}
      {showFloorModal && (
        <div style={{ marginBottom: '18px' }}>
          <FounderCard title="₹10 Lakh Platform Baseline Notice" style={{ borderColor: '#fde68a', background: '#fffbeb' }}>
            <p style={{ fontSize: '13.5px', color: '#78350f', lineHeight: 1.55, margin: '0 0 14px' }}>
              You entered <strong>{formatINR(Number(answers.capital_target || 0))}</strong>. Nivesha Ventures
              typically focuses on opportunities starting at <strong>₹10,00,000 (₹10 Lakhs)</strong>. You can adjust
              to ₹10 Lakhs or continue with your entered amount.
            </p>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <FounderButton
                variant="primary"
                type="button"
                onClick={() => {
                  const updated = { ...answers, capital_target: 1000000 };
                  setAnswers(updated);
                  setShowFloorModal(false);
                  goNext(updated);
                }}
              >
                Adjust Scope to ₹10 Lakhs &amp; Continue
              </FounderButton>
              <FounderButton
                variant="secondary"
                type="button"
                onClick={() => {
                  setShowFloorModal(false);
                  if (currentStep + 1 < totalQuestions) setCurrentStep((s) => s + 1);
                  else runAnalysisAndGoToReview(answers);
                }}
              >
                Keep Entered Amount &amp; Continue
              </FounderButton>
            </div>
          </FounderCard>
        </div>
      )}

      {/* Active Question Card (Questions 1–12) */}
      {activeQuestion && (
        <FounderCard style={{ padding: '26px 28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
            <FounderStatusBadge tone="blue">{activeCategoryLabel}</FounderStatusBadge>
            {activeQuestion.question_key === 'update_cadence' && (
              <FounderStatusBadge tone="neutral">Reporting schedule only (separate from investor payouts)</FounderStatusBadge>
            )}
          </div>
          <h1 style={{ fontSize: '23px', fontWeight: 700, color: '#0f172a', margin: '0 0 8px', lineHeight: 1.25 }}>
            {activeQuestion.question_key === 'collateral_and_return' ? q10Config.title : activeQuestion.label}
          </h1>
          <p style={{ fontSize: '13.5px', color: '#475569', margin: '0 0 22px', lineHeight: 1.55 }}>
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
                      ? 'repeat(auto-fit, minmax(240px, 1fr))'
                      : 'repeat(auto-fit, minmax(215px, 1fr))',
                  gap: '10px',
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
                        padding: '14px 16px',
                        borderRadius: '9px',
                        border: selected ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                        background: selected ? '#eff6ff' : '#ffffff',
                        cursor: 'pointer',
                        transition: 'border-color 140ms ease, background-color 140ms ease',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '14.5px', fontWeight: 700, color: selected ? '#1e3a8a' : '#0f172a' }}>
                          {opt.label}
                        </span>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            color: selected ? '#1d4ed8' : '#64748b',
                            background: selected ? '#dbeafe' : '#f1f5f9',
                            padding: '2px 7px',
                            borderRadius: '4px',
                          }}
                        >
                          {idx + 1}
                        </span>
                      </div>
                      {opt.hint && <span style={{ fontSize: '12.5px', color: '#475569', lineHeight: 1.4 }}>{opt.hint}</span>}
                    </button>
                  );
                })}
              </div>

              {answers[activeQuestion.question_key] === 'Other' && (
                <div style={{ marginTop: '16px', padding: '14px', background: '#f8fafc', borderRadius: '9px', border: '1px solid #e2e8f0' }}>
                  <label className="nv-fnd-label" htmlFor="onboarding-other-input">
                    Please specify your answer
                  </label>
                  <input
                    id="onboarding-other-input"
                    ref={otherInputRef}
                    type="text"
                    className="nv-fnd-input"
                    value={answers[`${activeQuestion.question_key}_other`] || ''}
                    onChange={(e) => {
                      setValidationError(null);
                      setAnswers((prev) => ({
                        ...prev,
                        [`${activeQuestion.question_key}_other`]: e.target.value,
                      }));
                    }}
                    placeholder="Type your custom answer here..."
                    style={{ marginBottom: '12px' }}
                  />
                  <FounderButton variant="primary" type="button" onClick={() => goNext()}>
                    Continue &rarr;
                  </FounderButton>
                </div>
              )}
            </div>
          )}

          {/* 2. Multi-Select Tap Cards */}
          {activeQuestion.ui_control_type === 'multi_tap_cards' && (
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '18px' }}>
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
                        padding: '10px 15px',
                        borderRadius: '8px',
                        border: selected ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                        background: selected ? '#0f172a' : '#ffffff',
                        color: selected ? '#ffffff' : '#0f172a',
                        fontWeight: 600,
                        fontSize: '13.5px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '7px',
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
                  <div style={{ marginBottom: '16px', padding: '14px', background: '#f8fafc', borderRadius: '9px', border: '1px solid #e2e8f0' }}>
                    <label className="nv-fnd-label" htmlFor="onboarding-multi-other">
                      Specify your other choice
                    </label>
                    <input
                      id="onboarding-multi-other"
                      ref={otherInputRef}
                      type="text"
                      className="nv-fnd-input"
                      value={answers[`${activeQuestion.question_key}_other`] || ''}
                      onChange={(e) => {
                        setValidationError(null);
                        setAnswers((prev) => ({
                          ...prev,
                          [`${activeQuestion.question_key}_other`]: e.target.value,
                        }));
                      }}
                      placeholder="Type your custom answer here..."
                    />
                  </div>
                )}

              <FounderButton variant="primary" type="button" onClick={() => goNext()}>
                Continue &rarr;
              </FounderButton>
            </div>
          )}

          {/* 3. Numeric Presets + Exact Entry (Q2 Experience Years & Q7 Capital Target) */}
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
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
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
                            padding: '9px 15px',
                            borderRadius: '999px',
                            border: selected ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                            background: selected ? '#0f172a' : '#f8fafc',
                            color: selected ? '#ffffff' : '#0f172a',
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

                {!isExperience && answers[modeKey] === 'Other' && (
                  <div style={{ marginBottom: '16px', padding: '14px', background: '#f8fafc', borderRadius: '9px', border: '1px solid #e2e8f0' }}>
                    <label className="nv-fnd-label" htmlFor="onboarding-capital-note">
                      Custom Capital Note / Tranche Details
                    </label>
                    <input
                      id="onboarding-capital-note"
                      ref={otherInputRef}
                      type="text"
                      className="nv-fnd-input"
                      value={answers.capital_target_other || ''}
                      onChange={(e) => {
                        setValidationError(null);
                        setAnswers((prev) => ({ ...prev, capital_target_other: e.target.value }));
                      }}
                      placeholder="e.g., ₹75L in 2 tranches (₹40L upfront + ₹35L milestone)"
                    />
                  </div>
                )}

                <div style={{ marginBottom: '20px' }}>
                  <label className="nv-fnd-label" htmlFor="onboarding-numeric-input">
                    {isExperience ? 'Exact Years of Experience (enter 0 if starting fresh)' : 'Exact Capital Amount (INR)'}
                  </label>
                  <input
                    id="onboarding-numeric-input"
                    type="number"
                    className="nv-fnd-input"
                    min={isExperience ? 0 : 100000}
                    max={isExperience ? 75 : undefined}
                    step={isExperience ? 1 : 50000}
                    value={numericVal}
                    placeholder={activeQuestion.placeholder || (isExperience ? 'e.g. 6' : 'Enter exact INR amount')}
                    onChange={(e) => {
                      setValidationError(null);
                      const v = e.target.value;
                      setAnswers((prev) => ({
                        ...prev,
                        [key]: v === '' ? undefined : Number(v),
                      }));
                    }}
                    style={{ fontSize: '17px', fontWeight: 700, padding: '12px 14px' }}
                  />
                  <div style={{ marginTop: '7px', fontSize: '12.5px', color: '#475569' }}>
                    {isExperience ? (
                      derivedBucket ? (
                        <span>
                          Experience bracket (self-reported): <strong style={{ color: '#0f172a' }}>{derivedBucket}</strong>
                        </span>
                      ) : (
                        <span>Enter your actual years in this field; zero (0) is completely valid.</span>
                      )
                    ) : numericVal !== '' ? (
                      <span>
                        Formatted: <strong style={{ color: '#0f172a' }}>{formatINR(Number(numericVal))}</strong>
                      </span>
                    ) : (
                      <span>Enter your exact funding target in INR.</span>
                    )}
                  </div>
                </div>
                <FounderButton variant="primary" type="button" onClick={() => goNext()}>
                  Continue &rarr;
                </FounderButton>
              </div>
            );
          })()}

          {/* 4. Arrangement-Adaptive Q10 */}
          {activeQuestion.ui_control_type === 'conditional_collateral_slider' && (() => {
            const adaptiveOpts = withOtherOption(q10Config.options);
            const selectedPrimary = answers[q10Config.primaryField];
            const rawRate = answers.offered_return_rate;
            const hasRate =
              rawRate !== undefined && rawRate !== null && String(rawRate).trim() !== '' && Number.isFinite(Number(rawRate));

            return (
              <div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f172a', marginBottom: '10px' }}>
                  {q10Config.primaryLabel} ({chosenArrangement.replace(/_/g, ' ')})
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: '10px', marginBottom: '18px' }}>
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
                          padding: '13px 15px',
                          borderRadius: '9px',
                          border: selected ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                          background: selected ? '#eff6ff' : '#ffffff',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: '13.5px', color: selected ? '#1e3a8a' : '#0f172a', marginBottom: '3px' }}>
                          {opt.label}
                        </div>
                        {opt.hint && <div style={{ fontSize: '12px', color: '#475569', lineHeight: 1.4 }}>{opt.hint}</div>}
                      </button>
                    );
                  })}
                </div>

                {selectedPrimary === 'Other' && (
                  <div style={{ marginBottom: '16px', padding: '14px', background: '#f8fafc', borderRadius: '9px', border: '1px solid #e2e8f0' }}>
                    <label className="nv-fnd-label" htmlFor="onboarding-q10-other">
                      Describe your preferred {q10Config.primaryLabel.toLowerCase()}
                    </label>
                    <input
                      id="onboarding-q10-other"
                      ref={otherInputRef}
                      type="text"
                      className="nv-fnd-input"
                      value={answers[`${q10Config.primaryField}_other`] || ''}
                      onChange={(e) => {
                        setValidationError(null);
                        setAnswers((prev) => ({
                          ...prev,
                          [`${q10Config.primaryField}_other`]: e.target.value,
                        }));
                      }}
                      placeholder="Specify custom security, royalty terms, or dilution preference..."
                    />
                  </div>
                )}

                {q10Config.showDilutionStance && (
                  <div style={{ marginBottom: '18px' }}>
                    <div className="nv-fnd-label">Equity Kicker / Conversion Stance (Optional)</div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {['Open to Minority Kicker', 'Warrant / Milestone Conversion', 'Zero Permanent Dilution'].map((stance) => {
                        const active = answers.equity_dilution_willingness === stance;
                        return (
                          <button
                            key={stance}
                            type="button"
                            onClick={() => setAnswers((prev) => ({ ...prev, equity_dilution_willingness: stance }))}
                            style={{
                              padding: '8px 13px',
                              borderRadius: '7px',
                              border: active ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                              background: active ? '#0f172a' : '#ffffff',
                              color: active ? '#ffffff' : '#0f172a',
                              fontSize: '12.5px',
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
                  <div style={{ marginBottom: '20px', padding: '14px 16px', background: '#f8fafc', borderRadius: '9px', border: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px', flexWrap: 'wrap' }}>
                      <label className="nv-fnd-label" htmlFor="onboarding-return-rate" style={{ margin: 0 }}>
                        {q10Config.returnLabel}
                      </label>
                      <span style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
                        {hasRate ? `${rawRate}% p.a.` : 'Optional'}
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
                              padding: '5px 11px',
                              borderRadius: '999px',
                              border: active ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                              background: active ? '#0f172a' : '#ffffff',
                              color: active ? '#ffffff' : '#0f172a',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            {pct}%
                          </button>
                        );
                      })}
                      {hasRate && (
                        <FounderButton
                          variant="subtle"
                          size="sm"
                          type="button"
                          onClick={() => setAnswers((prev) => ({ ...prev, offered_return_rate: undefined }))}
                        >
                          Clear
                        </FounderButton>
                      )}
                    </div>
                    <input
                      id="onboarding-return-rate"
                      type="number"
                      className="nv-fnd-input"
                      min={q10Config.returnMin || 6}
                      max={q10Config.returnMax || 36}
                      step={0.5}
                      value={hasRate ? Number(rawRate) : ''}
                      placeholder="Leave blank if to be finalized in Story Builder Step 3"
                      onChange={(e) => {
                        const v = e.target.value;
                        setAnswers((prev) => ({
                          ...prev,
                          offered_return_rate: v === '' ? undefined : Number(v),
                        }));
                      }}
                    />
                  </div>
                )}

                <FounderButton variant="primary" type="button" onClick={() => goNext()}>
                  Continue &rarr;
                </FounderButton>
              </div>
            );
          })()}

          {validationError && (
            <div style={{ marginTop: '14px' }}>
              <FounderNoticeBanner tone="danger">{validationError}</FounderNoticeBanner>
            </div>
          )}

          <div style={{ marginTop: '16px', fontSize: '12px', color: '#64748b' }}>
            Tip: Press keys <strong>1–{activeOptions.length}</strong> for quick selection, or <strong>Enter</strong> to continue.
          </div>
        </FounderCard>
      )}

      {/* Step 13: Compact Review & Submit */}
      {isReviewStep && analysis && (
        <FounderCard
          title="Review Your Onboarding Answers"
          subtitle="Check your responses before moving to the 7-step Venture Story Builder. Tap any answer chip to edit."
          style={{ padding: '26px 28px' }}
        >
          <div style={{ marginBottom: '16px' }}>
            <FounderNoticeBanner tone="info" title="Summary Preview">
              {analysis.founder_summary}
            </FounderNoticeBanner>
          </div>

          {analysis.value_discovery_tips.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <FounderNoticeBanner tone="info" title="Structuring Notes">
                {analysis.value_discovery_tips.map((tip, i) => (
                  <div key={i} style={{ marginTop: i > 0 ? '4px' : 0 }}>
                    {tip}
                  </div>
                ))}
              </FounderNoticeBanner>
            </div>
          )}

          {analysis.detected_conflicts.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <FounderNoticeBanner tone="warning" title="Points to Address in Story Builder">
                {analysis.detected_conflicts.map((conflict, i) => (
                  <div key={i} style={{ marginTop: i > 0 ? '4px' : 0 }}>
                    • {conflict}
                  </div>
                ))}
              </FounderNoticeBanner>
            </div>
          )}

          {analysis.reality_check_chips.length > 0 && (
            <div style={{ marginBottom: '18px' }}>
              <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f172a', marginBottom: '8px' }}>
                Budget Reminders for Step 5
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {analysis.reality_check_chips.map((chip, i) => (
                  <FounderStatusBadge key={i} tone="amber">
                    {chip}
                  </FounderStatusBadge>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px', marginBottom: '18px' }}>
            <div style={{ padding: '12px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12.5px' }}>
              <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '4px' }}>Saved to Founder Profile (Self-Reported)</div>
              <div style={{ color: '#475569' }}>
                Role, Exact Experience ({answers.experience_years ?? 'Not set'} yrs), Capabilities, Continuity Backup, 3-Year Goal, Bottleneck, Investor Style &amp; Reporting Cadence. Independent checks remain Reviewer-controlled.
              </div>
            </div>
            <div style={{ padding: '12px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12.5px' }}>
              <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '4px' }}>Pre-Filled into Story Builder</div>
              <div style={{ color: '#475569' }}>
                Capital Target, Use of Funds, Proposed Arrangement &amp; Terms carry directly into your venture setup without repeating questions.
              </div>
            </div>
          </div>

          {/* Compact Tap-to-Edit Answer Chips */}
          <div style={{ marginBottom: '22px' }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', marginBottom: '8px' }}>
              Tap any answer to edit:
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {questions.map((q, idx) => {
                const resolved = resolveAnswersForSubmission(answers);
                let displayVal: any = resolved[q.question_key];
                if (q.question_key === 'experience_years') {
                  displayVal =
                    resolved.experience_years !== undefined && resolved.experience_years !== null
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
                      padding: '6px 11px',
                      borderRadius: '7px',
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      fontSize: '12px',
                      color: '#0f172a',
                      cursor: 'pointer',
                    }}
                  >
                    <strong>Q{idx + 1}:</strong> {String(displayVal || 'Not set')}
                  </button>
                );
              })}
            </div>
          </div>

          <FounderButton
            variant="primary"
            type="button"
            disabled={submitting}
            onClick={handleConfirmAndContinue}
            style={{ width: '100%', minHeight: '42px', fontSize: '14px' }}
          >
            {submitting
              ? 'Saving Discovery...'
              : dbDisconnected
                ? 'Save Session Draft & Continue to Story Builder →'
                : 'Confirm & Continue to 7-Step Story Builder →'}
          </FounderButton>
        </FounderCard>
      )}
    </div>
  );
};

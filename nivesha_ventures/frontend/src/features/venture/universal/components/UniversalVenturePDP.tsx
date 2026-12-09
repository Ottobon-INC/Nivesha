import React, { useEffect, useMemo, useState } from 'react';
import type { InvestorMandate, MatchCase, User, UserRole, VentureDetail } from '../../../../shared/types';
import { buildUniversalVentureModel } from '../universalVentureModel';
import { BusinessPerformanceSection } from './BusinessPerformanceSection';
import { BusinessReadinessSection } from './BusinessReadinessSection';
import { CapitalCompositionSection } from './CapitalCompositionSection';
import { ConnectWithFounderSection } from './ConnectWithFounderSection';
import { FollowYourMoneySection } from './FollowYourMoneySection';
import { FounderAndTeamSection } from './FounderAndTeamSection';
import { InvestorCompatibilitySection } from './InvestorCompatibilitySection';
import { InvestorRightsAndExitSection } from './InvestorRightsAndExitSection';
import { MarketAndGrowthSection } from './MarketAndGrowthSection';
import { MyMoneySection } from './MyMoneySection';
import { ReturnsAndDownsideSection } from './ReturnsAndDownsideSection';
import { RevenueEcosystemSection } from './RevenueEcosystemSection';
import { TrustEvidenceRisksSection } from './TrustEvidenceRisksSection';
import { UniversalChapterNavigation } from './UniversalChapterNavigation';
import { UniversalWalkthrough } from './UniversalWalkthrough';
import { UseOfFundsSection } from './UseOfFundsSection';
import { VentureOverviewSection } from './VentureOverviewSection';
import '../../VenturePDPView.css';
import '../../film/FilmVenturePDP.css';
import './UniversalVenturePDP.css';

export type PreviewAudience = 'INVESTOR_PRE_CONSENT' | 'INVESTOR_POST_CONSENT' | 'FOUNDER_FULL';

export interface UniversalVenturePDPProps {
  venture: VentureDetail;
  currentUser: User | null;
  matchCase?: MatchCase | null;
  mandate?: InvestorMandate | null;
  loadingMatch?: boolean;
  onBack: () => void;
  onRequestConnection: (ventureId: string, note?: string) => void;
  onOpenChat?: (connectionId: string) => void;
  onOpenLogin: (role?: UserRole, isRegister?: boolean) => void;
  onOpenAppointmentModal: (suggestedTopic: string) => void;
  isPreviewMode?: boolean;
  isPreviewSimulation?: boolean;
  previewAudience?: PreviewAudience;
}

const PREVIEW_AUDIENCE_LABELS: Record<PreviewAudience, string> = {
  INVESTOR_PRE_CONSENT: 'Pre-Consent Investor View',
  INVESTOR_POST_CONSENT: 'Post-Consent Investor View',
  FOUNDER_FULL: 'Founder Full View',
};

export const UniversalVenturePDP: React.FC<UniversalVenturePDPProps> = ({
  venture,
  currentUser,
  matchCase = null,
  mandate = null,
  loadingMatch = false,
  onBack,
  onRequestConnection,
  onOpenChat,
  onOpenLogin,
  onOpenAppointmentModal,
  isPreviewMode = false,
  isPreviewSimulation = false,
  previewAudience = 'INVESTOR_PRE_CONSENT',
}) => {
  const [selectedUnits, setSelectedUnits] = useState<number>(1);
  const [selectedAmountINR, setSelectedAmountINR] = useState<number | null>(null);
  const [walkthroughOpen, setWalkthroughOpen] = useState<boolean>(false);
  const [copiedShare, setCopiedShare] = useState<boolean>(false);

  useEffect(() => {
    setSelectedUnits(1);
    setSelectedAmountINR(null);
    setWalkthroughOpen(false);
  }, [venture.id]);

  const model = useMemo(
    () =>
      buildUniversalVentureModel(venture, {
        matchCase,
        mandate,
        selectedUnits,
        selectedAmountINR,
      }),
    [venture, matchCase, mandate, selectedUnits, selectedAmountINR]
  );

  const myMoney = model.sections.interactiveMyMoney.data;
  const syncedCapital = useMemo(() => {
    if (myMoney.bounds.selectedINR !== null) return myMoney.bounds.selectedINR;
    if (selectedAmountINR !== null) return selectedAmountINR;
    if (myMoney.bounds.unitPriceINR && selectedUnits >= 1) {
      return selectedUnits * myMoney.bounds.unitPriceINR;
    }
    return null;
  }, [myMoney.bounds.selectedINR, myMoney.bounds.unitPriceINR, selectedAmountINR, selectedUnits]);

  const arrDetails = (venture.arrangement_details || {}) as Record<string, any>;
  const declaredTotalBudgetINR =
    typeof arrDetails.total_budget === 'number'
      ? arrDetails.total_budget
      : typeof arrDetails.total_project_budget === 'number'
        ? arrDetails.total_project_budget
        : null;

  const legacyBenchmarkMultiplier = !model.sections.ventureOverview.data.isCanonicalV2
    ? (venture.operating_track_record?.declared_box_office_multipliers as string | undefined) ?? null
    : null;
  const legacyPastProjects = !model.sections.ventureOverview.data.isCanonicalV2
    ? (venture.operating_track_record?.past_projects as string | undefined) ?? null
    : null;
  const legacyRisksText = !model.sections.ventureOverview.data.isCanonicalV2
    ? (venture.venture_story?.risks_and_dependencies as string | undefined) ?? null
    : null;

  const handleCopyShare = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 3000);
    }
  };

  const jumpToMyMoney = () => {
    const el = document.getElementById('sec-ticket');
    if (el) {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
  };

  const s = model.sections;

  return (
    <div className="nv-univ-page">
      {isPreviewMode && (
        <div className="nv-univ-preview-banner" role="status">
          <span className="nv-univ-preview-badge">
            {isPreviewSimulation ? 'Simulated Preview' : 'Preview Mode'} · {PREVIEW_AUDIENCE_LABELS[previewAudience]}
          </span>
          <span>
            Interactive investor actions (enquiry, direct chat, call booking) are disabled in preview mode and do not trigger API mutations or consent changes.
          </span>
        </div>
      )}

      <UniversalChapterNavigation
        selectedCapital={syncedCapital}
        copiedShare={copiedShare}
        walkthroughOpen={walkthroughOpen}
        onBack={onBack}
        onCopyShare={handleCopyShare}
        onToggleWalkthrough={() => setWalkthroughOpen((w) => !w)}
      />

      <UniversalWalkthrough
        model={model}
        selectedCapital={syncedCapital}
        isOpen={walkthroughOpen}
        onClose={() => setWalkthroughOpen(false)}
      />

      <main>
        {/* Chapter 1 · Overview (Sections 1–4) */}
        <VentureOverviewSection
          section={s.ventureOverview}
          capitalSection={s.capitalComposition}
          myMoneySection={s.interactiveMyMoney}
          founderName={venture.founder_name}
          founderTitle={venture.founder_title}
          declaredTotalBudgetINR={declaredTotalBudgetINR}
          onOpenWalkthrough={() => setWalkthroughOpen(true)}
          onJumpToMyMoney={jumpToMyMoney}
        />

        <InvestorCompatibilitySection
          section={s.investorCompatibility}
          mandate={mandate}
          loadingMatch={loadingMatch}
        />

        <BusinessPerformanceSection section={s.businessPerformance} />

        <MarketAndGrowthSection
          section={s.marketAndGrowth}
          legacyBenchmarkMultiplier={legacyBenchmarkMultiplier}
        />

        {/* Chapter 2 · My Money (Sections 5–8) */}
        <CapitalCompositionSection
          section={s.capitalComposition}
          declaredTotalBudgetINR={declaredTotalBudgetINR}
        />

        <UseOfFundsSection
          section={s.useOfFunds}
          capitalTargetDisplay={s.capitalComposition.data.externalCapitalTarget.display}
          gallery={s.ventureOverview.data.gallery}
        />

        <MyMoneySection
          section={s.interactiveMyMoney}
          selectedUnits={selectedUnits}
          selectedAmountINR={selectedAmountINR}
          onSelectUnits={(u) => {
            setSelectedUnits(u);
            if (myMoney.bounds.unitPriceINR) {
              setSelectedAmountINR(u * myMoney.bounds.unitPriceINR);
            }
          }}
          onSelectAmountINR={setSelectedAmountINR}
        />

        <FollowYourMoneySection
          section={s.followYourMoney}
          selectedCapital={syncedCapital}
          capitalTargetDisplay={s.capitalComposition.data.externalCapitalTarget.display}
        />

        {/* Chapter 3 · Returns (Sections 9–10) */}
        <RevenueEcosystemSection
          section={s.revenueEcosystem}
          companyName={venture.company_name}
          stage={venture.stage}
          gallery={s.ventureOverview.data.gallery}
        />

        <ReturnsAndDownsideSection
          section={s.returnsAndDownside}
          selectedCapital={syncedCapital}
          capitalTargetDisplay={s.capitalComposition.data.externalCapitalTarget.display}
          legacyBenchmarkMultiplier={legacyBenchmarkMultiplier}
        />

        {/* Chapter 4 · Trust (Sections 11–14) */}
        <FounderAndTeamSection
          section={s.founderAndTeam}
          companyName={venture.company_name}
          legacyPastProjects={legacyPastProjects}
        />

        <BusinessReadinessSection
          section={s.businessReadiness}
          gallery={s.ventureOverview.data.gallery}
        />

        <InvestorRightsAndExitSection section={s.investorRightsAndExit} />

        <TrustEvidenceRisksSection
          section={s.trustEvidenceAndRisks}
          calculatedMetrics={venture.calculated_metrics?.metrics}
          legacyRisksText={legacyRisksText}
        />

        {/* Chapter 5 · Connect (Section 15) */}
        <ConnectWithFounderSection
          section={s.connectWithFounder}
          myMoney={myMoney}
          ventureId={venture.id}
          companyName={venture.company_name}
          founderName={venture.founder_name}
          currentUser={currentUser}
          selectedUnits={selectedUnits}
          selectedAmountINR={selectedAmountINR}
          selectedCapital={syncedCapital}
          missingInformation={s.trustEvidenceAndRisks.data.missingInformation}
          diligenceQuestions={venture.diligence_brief?.questions_for_founder}
          onSelectUnits={setSelectedUnits}
          onSelectAmountINR={setSelectedAmountINR}
          onRequestConnection={onRequestConnection}
          onOpenChat={onOpenChat}
          onOpenLogin={() => onOpenLogin('INVESTOR', false)}
          onOpenAppointmentModal={onOpenAppointmentModal}
          isPreviewMode={isPreviewMode}
        />
      </main>
    </div>
  );
};

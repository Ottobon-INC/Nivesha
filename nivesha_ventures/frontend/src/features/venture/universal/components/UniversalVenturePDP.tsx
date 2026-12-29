import React, { useMemo, useState } from 'react';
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
import { SharedDocumentsSection } from './SharedDocumentsSection';
import { ReturnsAndDownsideSection } from './ReturnsAndDownsideSection';
import { RevenueEcosystemSection } from './RevenueEcosystemSection';
import { TrustEvidenceRisksSection } from './TrustEvidenceRisksSection';
import { UniversalChapterNavigation } from './UniversalChapterNavigation';
import { UniversalWalkthrough } from './UniversalWalkthrough';
import { UseOfFundsSection } from './UseOfFundsSection';
import { VentureOverviewSection } from './VentureOverviewSection';
import '../../VenturePDPView.css';
import './UniversalVenturePDP.css';
import { getFounderDisplay, isFounderVisible } from '../../../../shared/founderIdentity';

export type PreviewAudience = 'INVESTOR_PRE_CONSENT' | 'INVESTOR_POST_CONSENT' | 'FOUNDER_FULL';

export interface UniversalVenturePDPProps {
  venture: VentureDetail;
  currentUser: User | null;
  matchCase?: MatchCase | null;
  mandate?: InvestorMandate | null;
  loadingMatch?: boolean;
  backLabel?: string;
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

export const UniversalVenturePDP: React.FC<UniversalVenturePDPProps> = (props) => (
  <UniversalVenturePDPInner key={props.venture.id} {...props} />
);

const UniversalVenturePDPInner: React.FC<UniversalVenturePDPProps> = ({
  venture: suppliedVenture,
  currentUser,
  matchCase = null,
  mandate = null,
  loadingMatch = false,
  backLabel,
  onBack,
  onRequestConnection,
  onOpenChat,
  onOpenLogin,
  onOpenAppointmentModal,
  isPreviewMode = false,
  isPreviewSimulation = false,
  previewAudience = 'INVESTOR_PRE_CONSENT',
}) => {
  const [selectedUnits, setSelectedUnits] = useState<number | null>(null);
  const [selectedAmountINR, setSelectedAmountINR] = useState<number | null>(null);
  const [walkthroughOpen, setWalkthroughOpen] = useState<boolean>(false);
  const [copiedShare, setCopiedShare] = useState<boolean>(false);
  const [brokenPhotos, setBrokenPhotos] = useState<string[]>([]);

  // A photo that cannot be loaded is left out everywhere, instead of showing a broken picture
  const venture = useMemo<VentureDetail>(() => {
    if (brokenPhotos.length === 0) return suppliedVenture;
    const usable = (url?: string | null) => (url && brokenPhotos.includes(url) ? null : url);
    return {
      ...suppliedVenture,
      hero_image_url: usable(suppliedVenture.hero_image_url),
      gallery_urls: suppliedVenture.gallery_urls?.filter((url) => usable(url)),
    };
  }, [suppliedVenture, brokenPhotos]);

  const handleLoadError = (event: React.SyntheticEvent) => {
    const url = event.target instanceof HTMLImageElement ? event.target.getAttribute('src') : null;
    if (url) setBrokenPhotos((prev) => (prev.includes(url) ? prev : [...prev, url]));
  };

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

  // Single source of truth: every UI consumer reads only model-validated effective selection.
  const myMoney = model.sections.interactiveMyMoney.data;
  const syncedCapital = myMoney.calculationEnabled ? myMoney.bounds.selectedINR : null;
  const syncedUnits = myMoney.calculationEnabled ? myMoney.bounds.selectedUnits : null;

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

  const handleCopyShare = () => {
    if (isPreviewMode) return;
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
    <div className="nv-univ-page" onErrorCapture={handleLoadError}>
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
        calculationEnabled={myMoney.calculationEnabled}
        copiedShare={copiedShare}
        walkthroughOpen={walkthroughOpen}
        isPreviewMode={isPreviewMode}
        backLabel={backLabel}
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
          founderName={getFounderDisplay(venture).name}
          founderTitle={getFounderDisplay(venture).title}
          founderIdentityWithheld={!isFounderVisible(venture)}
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
          selectedUnits={syncedUnits}
          selectedAmountINR={syncedCapital}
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
          calculationEnabled={myMoney.calculationEnabled}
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
          calculationEnabled={myMoney.calculationEnabled}
          legacyBenchmarkMultiplier={legacyBenchmarkMultiplier}
        />

        {/* Chapter 4 · Trust (Sections 11–14) */}
        <FounderAndTeamSection
          section={s.founderAndTeam}
          companyName={venture.company_name}
        />

        <BusinessReadinessSection
          section={s.businessReadiness}
          gallery={s.ventureOverview.data.gallery}
        />

        <InvestorRightsAndExitSection section={s.investorRightsAndExit} />

        <TrustEvidenceRisksSection
          section={s.trustEvidenceAndRisks}
          calculatedMetrics={venture.calculated_metrics?.metrics}
        />

        <SharedDocumentsSection
          pitchDeckUrl={venture.pitch_deck_url}
          videoUrl={venture.video_url}
          isPreviewMode={isPreviewMode}
        />

        {/* Chapter 5 · Connect (Section 15) */}
        <ConnectWithFounderSection
          section={s.connectWithFounder}
          myMoney={myMoney}
          ventureId={venture.id}
          companyName={venture.company_name}
          founderName={isFounderVisible(venture) ? venture.founder_name : 'the Founder'}
          currentUser={currentUser}
          selectedUnits={syncedUnits}
          selectedCapital={syncedCapital}
          missingInformation={s.trustEvidenceAndRisks.data.missingInformation}
          diligenceQuestions={venture.diligence_brief?.questions_for_founder}
          onSelectUnits={(u) => {
            setSelectedUnits(u);
            if (myMoney.bounds.unitPriceINR) {
              setSelectedAmountINR(u * myMoney.bounds.unitPriceINR);
            }
          }}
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

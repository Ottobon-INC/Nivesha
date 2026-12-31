import React, { useMemo, useState } from 'react';
import type { InvestorMandate, MatchCase, User, UserRole, VentureDetail } from '../../../../shared/types';
import { hasReadiness, hasReturns, listStillToCome, listUpfrontWarnings } from '../pageOutline';
import type { LegacySnapshotBlock, UniversalSectionEnvelope } from '../universalTypes';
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
import { RisksSection } from './RisksSection';
import { RevenueEcosystemSection } from './RevenueEcosystemSection';
import { TrustEvidenceRisksSection } from './TrustEvidenceRisksSection';
import { UniversalChapterNavigation } from './UniversalChapterNavigation';
import { UniversalWalkthrough } from './UniversalWalkthrough';
import { UseOfFundsSection } from './UseOfFundsSection';
import { StoryHero } from '../story/StoryHero';
import { MoneyBackChapter, StoryChapters } from '../story/StorySections';
import { isStockPhoto, readStoryFacts } from '../story/storyFacts';
import { scrollToSection } from './universalDisplayUtils';
import '../../VenturePDPView.css';
import './UniversalVenturePDP.css';
import '../story/story.css';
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
  INVESTOR_PRE_CONSENT: 'Investor, before approval',
  INVESTOR_POST_CONSENT: 'Investor, after approval',
  FOUNDER_FULL: 'Founder view',
};

/** The same section without one line of the founder's summary. */
function withoutItem<T extends { legacySnapshot?: LegacySnapshotBlock | null }>(
  section: UniversalSectionEnvelope<T>,
  label: string,
  isToldAbove: boolean
): UniversalSectionEnvelope<T> {
  const block = section.data.legacySnapshot;
  if (!isToldAbove || !block?.items.some((it) => it.label.startsWith(label))) return section;
  const items = block.items.filter((it) => !it.label.startsWith(label));
  return { ...section, data: { ...section.data, legacySnapshot: items.length > 0 ? { ...block, items } : null } };
}

interface MoreDetailsProps {
  title: string;
  show: boolean;
  children: React.ReactNode;
}

/** Longer detail, folded until the reader asks for it. */
const MoreDetails: React.FC<MoreDetailsProps> = ({ title, show, children }) =>
  show ? (
    <details className="nv-more">
      <summary>
        <span className="nv-more-title">{title}</span>
        <span className="nv-more-action">Show details</span>
      </summary>
      {children}
    </details>
  ) : null;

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

  // Left out everywhere: a photo that cannot be loaded, and a stock photo, which does not show this business
  const venture = useMemo<VentureDetail>(() => {
    const usable = (url?: string | null) => (url && (brokenPhotos.includes(url) || isStockPhoto(url)) ? null : url);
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

  const facts = useMemo(() => readStoryFacts(venture), [venture]);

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

  const s = model.sections;
  // Told once, in the story at the top, and not again further down
  const story = venture.venture_story;
  const performance = withoutItem(s.businessPerformance, 'Current Position', typeof story?.current_position === 'string');
  const showPerformance =
    performance.status !== 'missing' &&
    (performance === s.businessPerformance || Boolean(performance.data.legacySnapshot) || performance.data.periods.length > 0);
  const showReturns = hasReturns(s.returnsAndDownside);
  const showReturnDetails =
    showReturns || s.followYourMoney.status !== 'missing' || s.investorRightsAndExit.status !== 'missing';
  const showUseOfFunds =
    s.useOfFunds.status !== 'missing' ||
    s.useOfFunds.data.partialFundingStrategy.redacted ||
    s.useOfFunds.data.deploymentMilestones.redacted;

  return (
    <div className="nv-univ-page nvs-page" onErrorCapture={handleLoadError}>
      {isPreviewMode && (
        <div className="nv-univ-preview-banner" role="status">
          <span className="nv-univ-preview-badge">
            {isPreviewSimulation ? 'Simulated Preview' : 'Preview Mode'} · {PREVIEW_AUDIENCE_LABELS[previewAudience]}
          </span>
          <span>
            You are looking at a preview. Asking, chatting and booking are switched off.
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
        <div id="part-overview">
          <StoryHero
            model={model}
            scene={facts.scene}
            chosenUnits={syncedUnits}
            founderName={getFounderDisplay(venture).name}
            founderTitle={getFounderDisplay(venture).title}
            founderIdentityWithheld={!isFounderVisible(venture)}
            declaredTotalBudgetINR={declaredTotalBudgetINR}
            onSeeChecks={() => scrollToSection('part-checks')}
          />
          <StoryChapters venture={venture} progress={facts.progress} photos={s.ventureOverview.data.gallery} />
          <InvestorCompatibilitySection
            section={s.investorCompatibility}
            mandate={mandate}
            loadingMatch={loadingMatch}
            isPreview={isPreviewMode}
            listedElsewhere={s.trustEvidenceAndRisks.data.missingInformation}
          />
        </div>

        <div id="part-return">
          {showUseOfFunds && (
            <UseOfFundsSection
              section={s.useOfFunds}
              writtenPlan={facts.spending}
              capitalTargetINR={venture.capital_target}
              capitalTargetDisplay={s.capitalComposition.data.externalCapitalTarget.display}
            />
          )}
          {(facts.moneyBack || typeof venture.venture_story?.investment_proposal === 'string') && s.interactiveMyMoney.status !== 'restricted' && (
            <MoneyBackChapter
              money={facts.moneyBack}
              offer={typeof venture.venture_story?.investment_proposal === 'string' ? venture.venture_story.investment_proposal : ''}
              conflict={s.followYourMoney.data.repaymentConflictNote}
            />
          )}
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
          <MoreDetails title="Payouts, your rights and how you exit" show={showReturnDetails}>
            {s.followYourMoney.status !== 'missing' && (
              <FollowYourMoneySection section={s.followYourMoney} />
            )}
            {showReturns && (
              <ReturnsAndDownsideSection
                section={s.returnsAndDownside}
                selectedCapital={syncedCapital}
                calculationEnabled={myMoney.calculationEnabled}
              />
            )}
            {s.investorRightsAndExit.status !== 'missing' && (
              <InvestorRightsAndExitSection section={s.investorRightsAndExit} />
            )}
          </MoreDetails>
        </div>

        <div id="part-risks">
          <RisksSection
            section={s.trustEvidenceAndRisks}
            warnings={listUpfrontWarnings(s)}
            stillToCome={listStillToCome(s)}
            security={facts.security}
          />
        </div>

        <div id="part-checks">
          <TrustEvidenceRisksSection section={s.trustEvidenceAndRisks} />
          <SharedDocumentsSection
            pitchDeckUrl={venture.pitch_deck_url}
            videoUrl={venture.video_url}
            isPreviewMode={isPreviewMode}
          />
          <MoreDetails title="Permits and steps so far" show={hasReadiness(s.businessReadiness)}>
            <BusinessReadinessSection section={s.businessReadiness} />
          </MoreDetails>
        </div>

        <div id="part-numbers">
          {showPerformance && (
            <BusinessPerformanceSection section={performance} />
          )}
          <MoreDetails title="Funding round, market and income" show>
            <CapitalCompositionSection
              section={s.capitalComposition}
              declaredTotalBudgetINR={declaredTotalBudgetINR}
            />
            {s.marketAndGrowth.status !== 'missing' && (
              <MarketAndGrowthSection
                section={s.marketAndGrowth}
                legacyBenchmarkMultiplier={legacyBenchmarkMultiplier}
              />
            )}
            {s.revenueEcosystem.status !== 'missing' && (
              <RevenueEcosystemSection
                section={s.revenueEcosystem}
                companyName={venture.company_name}
                stage={venture.stage}
                gallery={s.ventureOverview.data.gallery}
              />
            )}
          </MoreDetails>
        </div>

        <div id="part-team">
          <FounderAndTeamSection
            section={s.founderAndTeam}
            companyName={venture.company_name}
          />
        </div>

        <div id="part-ask">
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
        </div>
      </main>
    </div>
  );
};

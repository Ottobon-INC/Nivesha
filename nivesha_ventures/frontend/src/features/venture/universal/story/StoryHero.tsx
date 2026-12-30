import React from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { MyMoneySimulationOutput, UniversalVentureViewModel } from '../universalTypes';
import type { Scene } from './storyFacts';
import { StoryText } from './StoryText';
import { VentureScene } from './VentureScene';

interface StoryHeroProps {
  model: UniversalVentureViewModel;
  scene: Scene | null;
  chosenUnits: number | null;
  founderName: string;
  founderTitle?: string | null;
  founderIdentityWithheld: boolean;
  declaredTotalBudgetINR: number | null;
  onSeeChecks: () => void;
}

/** "Vayuputra Productions - 'Garuda'" is a studio and the name of its film. */
const splitName = (raw: string): { title: string; by: string | null } => {
  const m = raw.match(/^(.+?)\s+[-—–:]\s+(['"]?)(.+?)\2$/);
  return m ? { title: m[3].trim(), by: m[1].trim() } : { title: raw.trim(), by: null };
};

const howToJoin = ({ minINR, maxINR, unitPriceINR }: MyMoneySimulationOutput['bounds']): string | null => {
  if (unitPriceINR) return `One unit costs ${formatINR(unitPriceINR)}.`;
  if (minINR && maxINR && minINR < maxINR) return `One investor can put in ${formatINR(minINR)} to ${formatINR(maxINR)}.`;
  return minINR ? `One investor can put in ${formatINR(minINR)} or more.` : null;
};

export const StoryHero: React.FC<StoryHeroProps> = ({
  model,
  scene,
  chosenUnits,
  founderName,
  founderTitle,
  founderIdentityWithheld,
  declaredTotalBudgetINR,
  onSeeChecks,
}) => {
  const { data } = model.sections.ventureOverview;
  const { title, by } = splitName(data.companyName);
  const checks = model.sections.trustEvidenceAndRisks.data.diligenceFindings;
  const done = checks.filter((c) => c.badge.status === 'VERIFIED').length;
  const target = model.sections.capitalComposition.data.externalCapitalTarget;
  const lead = data.businessContext || data.tagLine;
  const join = howToJoin(model.sections.interactiveMyMoney.data.bounds);

  return (
    <header id="sec-overview" className="nvs-hero">
      <div className="nvs-wrap">
        <div className="nvs-hero-top">
          <div>
            <h1>{title}</h1>
            {by && <p className="nvs-by">by {by}</p>}
          </div>
          <div className="nvs-hero-facts">
            <p className="nvs-ask">
              Raising <b className="nvs-money">{target.display}</b>
              {declaredTotalBudgetINR ? ` of a ${formatINR(declaredTotalBudgetINR)} budget` : ''}.
            </p>
            {join && <p>{join}</p>}
            <p>
              {[data.sector, data.location].filter(Boolean).join(', ')}. {data.stage}.
            </p>
            <p>
              Led by {founderIdentityWithheld ? 'a founder whose name is shared once your connection is approved' : founderName}
              {founderTitle ? `, ${founderTitle}` : ''}.
            </p>
            <p>
              {checks.length > 0 ? `Our team has finished ${done} of ${checks.length} checks. ` : 'Our team has not finished any checks yet. '}
              <button type="button" className="nvs-link" onClick={onSeeChecks}>
                See the checks
              </button>
            </p>
          </div>
        </div>
        {lead && <StoryText text={lead} className="nvs-lead" />}
        {scene && <VentureScene scene={scene} chosenUnits={chosenUnits} />}
      </div>
    </header>
  );
};

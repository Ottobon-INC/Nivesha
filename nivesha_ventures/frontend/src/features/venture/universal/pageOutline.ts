import { isUsefulMetric } from './components/universalDisplayUtils';
import type { UniversalVentureViewModel } from './universalTypes';

type Sections = UniversalVentureViewModel['sections'];

/** Permits or steps exist: a general note alone is not worth a part of its own. */
export const hasReadiness = ({ status, data }: Sections['businessReadiness']): boolean =>
  status === 'restricted' ||
  data.readinessItems.length > 0 ||
  data.pendingRegulatoryApprovals.length > 0 ||
  Boolean(data.legacySnapshot);

/** Shown only when the founder or our calculations say something about returns. */
export const hasReturns = ({ status, data }: Sections['returnsAndDownside']): boolean =>
  status === 'restricted' ||
  data.downsideRedacted ||
  Boolean(data.returnAssumptions || data.downsideAssumptions || data.payoutFrequency) ||
  data.expectedPaymentSources.length > 0 ||
  Object.values(data.calculatedReturnMetrics).some(isUsefulMetric);

/** Parts with nothing in them yet: one short line each, instead of a row of empty boxes. */
export function listStillToCome(s: Sections): string[] {
  const team = s.founderAndTeam.data;
  const items: Array<[boolean, string]> = [
    [s.interactiveMyMoney.status !== 'restricted' && !s.interactiveMyMoney.data.calculationEnabled, 'Confirmed terms, so you can try an amount'],
    [!hasReturns(s.returnsAndDownside), 'Best and worst case outcomes'],
    [s.followYourMoney.status === 'missing', 'Who gets paid first, and when'],
    [s.investorRightsAndExit.status === 'missing', 'Your rights and how you can exit'],
    [s.businessPerformance.status === 'missing', 'Past results'],
    [s.capitalComposition.data.totalSecuredDeclared.disclosureState === 'missing', 'How much money has been received and promised'],
    [s.useOfFunds.status === 'missing' || s.useOfFunds.data.estimatedFromLegacy, 'A detailed plan for spending the money'],
    [s.marketAndGrowth.status === 'missing', 'Market and growth plans'],
    [s.revenueEcosystem.status === 'missing', 'Where the income comes from'],
    [s.founderAndTeam.status !== 'restricted' && team.executionHistory.length === 0 && !team.noPriorHistoryReason && !team.legacySnapshot, "The founder's past work"],
    [!hasReadiness(s.businessReadiness), 'Permits and steps completed'],
  ];
  return items.filter(([isMissing]) => isMissing).map(([, text]) => text);
}

/** Warnings from the folded parts of the page, repeated next to the risks so nobody has to open anything to see them. */
export function listUpfrontWarnings(s: Sections): string[] {
  const money = s.followYourMoney.data;
  const returns = s.returnsAndDownside.data;
  const extra = money.additionalCapitalObligations;
  return [
    money.repaymentConflictNote,
    s.interactiveMyMoney.data.mismatchFlag,
    returns.downsideRedacted ? null : returns.downsideAssumptions,
    extra.hasObligations && !extra.redacted ? 'You could be asked to put in more money later.' : null,
  ].filter((text): text is string => Boolean(text));
}

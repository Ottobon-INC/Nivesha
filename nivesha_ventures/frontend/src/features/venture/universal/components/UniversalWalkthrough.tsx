import React, { useEffect, useMemo, useState } from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { SectionStatus, UniversalVentureViewModel } from '../universalTypes';
import { isFounderVisible } from '../../../../shared/founderIdentity';
import { receivedAndPromised, SPLIT_NOT_KNOWN } from './universalDisplayUtils';

interface UniversalWalkthroughProps {
  model: UniversalVentureViewModel;
  selectedCapital: number | null;
  isOpen: boolean;
  onClose: () => void;
}

interface WalkthroughScene {
  tag: string;
  title: string;
  copy: string;
  metrics: Array<[string, string]>;
}

const SCENE_MS = 5000;

const isSectionUsable = (status: SectionStatus): boolean =>
  status !== 'missing' && status !== 'restricted' && status !== 'not_applicable';

export const UniversalWalkthrough: React.FC<UniversalWalkthroughProps> = (props) => {
  if (!props.isOpen) return null;
  return <UniversalWalkthroughDrawer key={props.model.venture.id} {...props} />;
};

const UniversalWalkthroughDrawer: React.FC<UniversalWalkthroughProps> = ({
  model,
  selectedCapital,
  onClose,
}) => {
  const prefersReduced =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const [elapsedMs, setElapsedMs] = useState(0);
  const [playing, setPlaying] = useState(!prefersReduced);
  const [showStaticSummary, setShowStaticSummary] = useState(prefersReduced);

  const scenes = useMemo<WalkthroughScene[]>(() => {
    const s = model.sections;
    const rawScenes: Array<Omit<WalkthroughScene, 'tag'> & { label: string }> = [];

    // 1. Overview (always grounded in S1)
    if (isSectionUsable(s.ventureOverview.status)) {
      const ov = s.ventureOverview.data;
      rawScenes.push({
        label: 'OPPORTUNITY',
        title: ov.companyName,
        copy: ov.businessContext || ov.tagLine || model.venture.tag_line,
        metrics: [
          [ov.stage || 'Undisclosed', 'Stage'],
          [ov.verificationBadge.label, 'Our checks'],
        ],
      });
    }

    // 2. Capital & Participation (S5 / S7 — only real model values & honest disabled reason)
    if (isSectionUsable(s.capitalComposition.status) || isSectionUsable(s.interactiveMyMoney.status)) {
      const cap = s.capitalComposition.data;
      const mm = s.interactiveMyMoney.data;
      const metrics: Array<[string, string]> = [
        [cap.externalCapitalTarget.display, 'Raising now'],
      ];
      if (mm.calculationEnabled) {
        metrics.push([
          selectedCapital ? formatINR(selectedCapital) : mm.bounds.minINR ? formatINR(mm.bounds.minINR) : 'Declared',
          'Your amount',
        ]);
      } else {
        metrics.push(['Still to come from the founder', 'Terms']);
      }
      if (mm.ipRightsText) {
        metrics.push([mm.ipRightsText, 'IP Rights']);
      }
      rawScenes.push({
        label: 'MONEY NEEDED',
        title: `Raising ${cap.externalCapitalTarget.display}`,
        copy:
          receivedAndPromised(cap)
            ? `${receivedAndPromised(cap)} Still needed: ${cap.remainingFundingGap.display}.`
            : cap.totalSecuredDeclared.value !== null
              ? `The founder says ${cap.totalSecuredDeclared.display} is secured. ${SPLIT_NOT_KNOWN}`
            : mm.calculationEnabled
              ? `You can try amounts from ${mm.bounds.minINR ? formatINR(mm.bounds.minINR) : 'the minimum'}.`
              : 'The founder still has to confirm the detailed terms.',
        metrics,
      });
    }

    // 3. Use of Funds (S6)
    if (isSectionUsable(s.useOfFunds.status) && s.useOfFunds.data.allocationItems.length > 0) {
      const uof = s.useOfFunds.data;
      rawScenes.push({
        label: 'USE OF MONEY',
        title: 'Where the money goes',
        copy: uof.allocationItems.map((it) => `${it.item} (${it.amountDisplay})`).join(' · '),
        metrics: uof.allocationItems.slice(0, 2).map((it) => [it.amountDisplay, it.item]),
      });
    }

    // 4. Revenue Ecosystem (S9)
    if (
      isSectionUsable(s.revenueEcosystem.status) &&
      (s.revenueEcosystem.data.plannedChannels.length > 0 || s.revenueEcosystem.data.revenueBreakdown.length > 0)
    ) {
      const re = s.revenueEcosystem.data;
      const summary =
        re.plannedChannels.length > 0
          ? re.plannedChannels.map((c) => `${c.title} (${c.statusLabel})`).join(' · ')
          : re.revenueBreakdown.map((r) => r.name).join(' · ');
      rawScenes.push({
        label: 'INCOME',
        title: 'Where the income comes from',
        copy: summary,
        metrics: re.plannedChannels.slice(0, 2).map((c) => [c.statusLabel, c.title]),
      });
    }

    // 5. Follow Your Money & Risks (S8 / S14)
    if (isSectionUsable(s.followYourMoney.status) || isSectionUsable(s.trustEvidenceAndRisks.status)) {
      const fym = s.followYourMoney.data;
      const tr = s.trustEvidenceAndRisks.data;
      const riskCopy =
        fym.repaymentConflictNote ||
        fym.waterfallRecoveryOrder ||
        tr.riskRegister[0]?.description ||
        tr.missingInformation[0] ||
        'Read the risks and what is still missing before you decide.';
      rawScenes.push({
        label: 'RISKS',
        title: fym.repaymentConflictNote ? 'Payout order needs clearing up' : 'Risks and what is missing',
        copy: riskCopy,
        metrics: [
          [`${tr.missingInformation.length} item(s)`, 'Still missing'],
          [`${tr.diligenceFindings.length} check(s)`, 'Our checks'],
        ],
      });
    }

    // 6. Connect (S15)
    if (isSectionUsable(s.connectWithFounder.status)) {
      const conn = s.connectWithFounder.data;
      rawScenes.push({
        label: 'NEXT STEP',
        title:
          isFounderVisible(model.venture)
            ? `Ask ${model.venture.founder_name}`
            : 'Ask the founder',
        copy:
          conn.clarificationItems[0]?.question ||
          'Asking a question does not commit you to anything.',
        metrics: [
          [
            s.interactiveMyMoney.data.calculationEnabled && selectedCapital
              ? formatINR(selectedCapital)
              : 'No amount chosen',
            'Your amount',
          ],
          [conn.canMessageDirectly ? 'Chat is open' : 'Send a question', 'Next'],
        ],
      });
    }

    const total = rawScenes.length;
    return rawScenes.map((sc, idx) => ({
      tag: `${String(idx + 1).padStart(2, '0')}/${String(total).padStart(2, '0')} · ${sc.label}`,
      title: sc.title,
      copy: sc.copy,
      metrics: sc.metrics,
    }));
  }, [model, selectedCapital]);

  const totalMs = Math.max(1, scenes.length) * SCENE_MS;
  const totalSec = scenes.length * 5;

  useEffect(() => {
    if (!playing || scenes.length === 0) return;
    let rafId = 0;
    let last = performance.now();

    const step = (now: number) => {
      const delta = Math.max(0, now - last);
      last = now;
      setElapsedMs((prev) => {
        const next = prev + delta;
        if (next >= totalMs) {
          setPlaying(false);
          return totalMs - 10;
        }
        return next;
      });
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playing, totalMs, scenes.length]);

  if (scenes.length === 0) return null;

  const sceneIdx = Math.min(scenes.length - 1, Math.floor(Math.max(0, elapsedMs) / SCENE_MS));
  const scene = scenes[sceneIdx];
  const sec = Math.floor(Math.max(0, elapsedMs) / 1000);

  return (
    <section className="nv-wt-drawer" aria-label="30-second venture walkthrough">
      <div className="nv-univ-wrap">
        <div
          className="nv-wt-bar"
          style={{ gridTemplateColumns: `repeat(${scenes.length}, 1fr)` }}
          role="tablist"
          aria-label="Walkthrough scenes"
        >
          {scenes.map((sc, i) => {
            const pct =
              i < sceneIdx ? 100 : i > sceneIdx ? 0 : Math.min(100, ((elapsedMs - i * SCENE_MS) / SCENE_MS) * 100);
            return (
              <button
                key={sc.tag}
                type="button"
                role="tab"
                aria-selected={sceneIdx === i}
                aria-label={`Jump to ${sc.tag}`}
                className="nv-wt-seg"
                onClick={() => {
                  setShowStaticSummary(false);
                  setElapsedMs(i * SCENE_MS);
                }}
              >
                <span className="nv-wt-seg-fill" style={{ width: `${pct}%` }} />
              </button>
            );
          })}
        </div>

        <div className="nv-wt-stage">
          <div>
            <span className="nv-wt-kicker">{scene.tag}</span>
            <h3 className="nv-wt-title">{scene.title}</h3>
            <p className="nv-wt-copy">{scene.copy}</p>
            <div className="nv-wt-metrics">
              {scene.metrics.map(([val, lbl]) => (
                <div key={lbl} className="nv-wt-metric-pill">
                  <strong>{val}</strong>
                  <span>{lbl}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="nv-wt-controls">
            <span className="nv-wt-timer">
              Scene {sceneIdx + 1} / {scenes.length} · 0:{String(sec).padStart(2, '0')} / 0:{String(totalSec).padStart(2, '0')}
            </span>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="nv-wt-btn primary"
                onClick={() => {
                  if (elapsedMs >= totalMs - 40) setElapsedMs(0);
                  setShowStaticSummary(false);
                  setPlaying((p) => !p);
                }}
              >
                {playing ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                className="nv-wt-btn"
                onClick={() => {
                  setShowStaticSummary(false);
                  setElapsedMs(0);
                  setPlaying(true);
                }}
              >
                ↻ Replay
              </button>
              <button
                type="button"
                className="nv-wt-btn"
                onClick={() => {
                  setPlaying(false);
                  setShowStaticSummary((s) => !s);
                }}
              >
                {showStaticSummary ? 'Hide Summary' : 'Skip to Summary'}
              </button>
              <button type="button" className="nv-wt-btn" onClick={onClose}>
                Close ✕
              </button>
            </div>
          </div>
        </div>

        {showStaticSummary && (
          <div className="nv-wt-static-grid">
            {scenes.map((sc) => (
              <div key={sc.tag} className="nv-wt-static-cell">
                <strong>{sc.tag.split('·')[1]?.trim() || sc.tag}</strong>
                <span>{sc.copy}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

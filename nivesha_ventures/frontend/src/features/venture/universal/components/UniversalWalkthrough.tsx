import React, { useEffect, useMemo, useState } from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { SectionStatus, UniversalVentureViewModel } from '../universalTypes';
import { isFounderVisible } from '../../../../shared/founderIdentity';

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
          [ov.stage || 'Undisclosed', 'Current Stage'],
          [ov.verificationBadge.label, 'Verification Status'],
        ],
      });
    }

    // 2. Capital & Participation (S5 / S7 — only real model values & honest disabled reason)
    if (isSectionUsable(s.capitalComposition.status) || isSectionUsable(s.interactiveMyMoney.status)) {
      const cap = s.capitalComposition.data;
      const mm = s.interactiveMyMoney.data;
      const metrics: Array<[string, string]> = [
        [cap.externalCapitalTarget.display, 'External Target'],
      ];
      if (mm.calculationEnabled) {
        metrics.push([
          selectedCapital ? formatINR(selectedCapital) : mm.bounds.minINR ? formatINR(mm.bounds.minINR) : 'Declared',
          'Selected Participation',
        ]);
      } else {
        metrics.push([mm.disabledReason || 'Pending terms', 'Simulation Status']);
      }
      if (mm.ipRightsText) {
        metrics.push([mm.ipRightsText, 'IP Rights']);
      }
      rawScenes.push({
        label: 'CAPITAL & TERMS',
        title: `Target: ${cap.externalCapitalTarget.display}`,
        copy:
          cap.totalSecuredDeclared.disclosureState === 'complete'
            ? `Secured capital declared: ${cap.totalSecuredDeclared.display}. Remaining funding gap: ${cap.remainingFundingGap.display}.`
            : mm.calculationEnabled
              ? `Interactive simulation active from ${mm.bounds.minINR ? formatINR(mm.bounds.minINR) : 'minimum ticket'}.`
              : `${mm.disabledReason || 'Simulation pending founder confirmation'}. Secured capital: ${cap.totalSecuredDeclared.display}.`,
        metrics,
      });
    }

    // 3. Use of Funds (S6)
    if (isSectionUsable(s.useOfFunds.status) && s.useOfFunds.data.allocationItems.length > 0) {
      const uof = s.useOfFunds.data;
      rawScenes.push({
        label: 'USE OF FUNDS',
        title: `Capital Allocation (${uof.allocationItems.length} items)`,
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
      const count = re.plannedChannels.length + re.revenueBreakdown.length;
      const summary =
        re.plannedChannels.length > 0
          ? re.plannedChannels.map((c) => `${c.title} (${c.statusLabel})`).join(' · ')
          : re.revenueBreakdown.map((r) => r.name).join(' · ');
      rawScenes.push({
        label: 'REVENUE ECOSYSTEM',
        title: `${count} Revenue Stream${count === 1 ? '' : 's'} Disclosed`,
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
        'Review material risks and missing documentation before proceeding.';
      rawScenes.push({
        label: 'PAYOUT & RISKS',
        title: fym.repaymentConflictNote ? 'Payout Priority Clarification Required' : 'Payout Rules & Material Risks',
        copy: riskCopy,
        metrics: [
          [`${tr.missingInformation.length} item(s)`, 'Missing Disclosures'],
          [`${tr.diligenceFindings.length} check(s)`, 'Reviewer Findings'],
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
            ? `Connect with ${model.venture.founder_name}`
            : 'Connect with the founder',
        copy:
          conn.clarificationItems[0]?.question ||
          'Review open diligence questions or send a clarification enquiry without committing funds.',
        metrics: [
          [
            s.interactiveMyMoney.data.calculationEnabled && selectedCapital
              ? formatINR(selectedCapital)
              : 'General enquiry, no amount',
            'Enquiry Ticket',
          ],
          [conn.canMessageDirectly ? 'Direct Chat Ready' : 'Request Introduction', 'Action'],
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

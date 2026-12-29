import React, { useEffect, useState } from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { UniversalChapterKey } from '../universalTypes';
import { getShareButtonState, runPreviewSafeAction } from '../universalSelection';

interface UniversalChapterNavItem {
  id: UniversalChapterKey;
  label: string;
  targetId: string;
  sectionIds: string[];
}

const UNIVERSAL_CHAPTERS: UniversalChapterNavItem[] = [
  {
    id: 'OVERVIEW',
    label: 'Overview',
    targetId: 'sec-overview',
    sectionIds: ['sec-overview', 'sec-fit', 'sec-performance', 'sec-market'],
  },
  {
    id: 'MY_MONEY',
    label: 'My Money',
    targetId: 'sec-funding',
    sectionIds: ['sec-funding', 'sec-spend', 'sec-ticket', 'sec-money'],
  },
  {
    id: 'RETURNS',
    label: 'Returns',
    targetId: 'sec-revenue',
    sectionIds: ['sec-revenue', 'sec-recovery'],
  },
  {
    id: 'TRUST',
    label: 'Trust',
    targetId: 'sec-team',
    sectionIds: ['sec-team', 'sec-readiness', 'sec-rights', 'sec-evidence'],
  },
  {
    id: 'CONNECT',
    label: 'Connect',
    targetId: 'sec-act',
    sectionIds: ['sec-act'],
  },
];

interface UniversalChapterNavigationProps {
  selectedCapital: number | null;
  calculationEnabled?: boolean;
  copiedShare: boolean;
  walkthroughOpen: boolean;
  isPreviewMode?: boolean;
  backLabel?: string;
  onBack: () => void;
  onCopyShare: () => void;
  onToggleWalkthrough: () => void;
}

export const UniversalChapterNavigation: React.FC<UniversalChapterNavigationProps> = ({
  selectedCapital,
  calculationEnabled = false,
  copiedShare,
  walkthroughOpen,
  isPreviewMode = false,
  backLabel = 'Back to Opportunities',
  onBack,
  onCopyShare,
  onToggleWalkthrough,
}) => {
  const [activeChapter, setActiveChapter] = useState<UniversalChapterKey>('OVERVIEW');

  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return;

    const sectionToChapter = new Map<string, UniversalChapterKey>();
    UNIVERSAL_CHAPTERS.forEach((c) => c.sectionIds.forEach((sid) => sectionToChapter.set(sid, c.id)));

    const visibleRatios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          visibleRatios.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0);
        });
        let bestId = '';
        let bestScore = 0;
        visibleRatios.forEach((ratio, id) => {
          if (ratio > bestScore) {
            bestScore = ratio;
            bestId = id;
          }
        });
        const chap = bestId ? sectionToChapter.get(bestId) : undefined;
        if (chap) setActiveChapter(chap);
      },
      { rootMargin: '-25% 0px -55% 0px', threshold: [0.05, 0.25, 0.5] }
    );

    sectionToChapter.forEach((_, sid) => {
      const el = document.getElementById(sid);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  const jumpTo = (targetId: string, chapId: UniversalChapterKey) => {
    setActiveChapter(chapId);
    const el = document.getElementById(targetId);
    if (el) {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
  };

  return (
    <div className="nv-pdp-top-bar" role="navigation" aria-label="Venture Chapters">
      <div className="nv-pdp-top-bar-inner">
        <button type="button" onClick={onBack} className="nv-pdp-back-btn">
          <span>←</span>
          <span className="nv-back-label">{backLabel}</span>
        </button>

        <div className="nv-film-chapters" role="tablist" aria-label="Venture chapters">
          {UNIVERSAL_CHAPTERS.map((chap) => (
            <button
              key={chap.id}
              type="button"
              role="tab"
              aria-selected={activeChapter === chap.id}
              onClick={() => jumpTo(chap.targetId, chap.id)}
              className={`nv-chap-pill ${activeChapter === chap.id ? 'active' : ''}`}
            >
              {chap.label}
            </button>
          ))}
        </div>

        <div className="nv-topbar-actions">
          {calculationEnabled && selectedCapital !== null && (
            <button
              type="button"
              onClick={() => jumpTo('sec-ticket', 'MY_MONEY')}
              className="nv-synced-ticket-pill"
              title="Jump to My Money section"
            >
              Selected: {formatINR(selectedCapital)}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleWalkthrough}
            className={`nv-pdp-action-btn nv-wt-toggle ${walkthroughOpen ? 'active' : ''}`}
            aria-expanded={walkthroughOpen}
          >
            <span>{walkthroughOpen ? '✕ Close Brief' : '▶ 30s Brief'}</span>
          </button>
          <button
            type="button"
            disabled={getShareButtonState(isPreviewMode, copiedShare).disabled}
            onClick={() => {
              runPreviewSafeAction(isPreviewMode, onCopyShare);
            }}
            className="nv-pdp-action-btn nv-hide-xs"
            title={isPreviewMode ? 'Sharing disabled in preview' : 'Copy share link'}
          >
            <span>{getShareButtonState(isPreviewMode, copiedShare).label}</span>
          </button>
          <button type="button" onClick={() => window.print()} className="nv-pdp-action-btn nv-hide-xs">
            <span>Print</span>
          </button>
        </div>
      </div>
    </div>
  );
};

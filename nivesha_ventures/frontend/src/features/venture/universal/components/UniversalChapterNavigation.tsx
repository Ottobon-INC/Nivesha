import React, { useEffect, useRef, useState } from 'react';
import { formatINR } from '../../../../shared/formatters';
import { getShareButtonState, runPreviewSafeAction } from '../universalSelection';
import { scrollToSection } from './universalDisplayUtils';

/** The parts of the page, in reading order. */
const PAGE_PARTS = [
  { id: 'part-overview', label: 'Overview' },
  { id: 'part-return', label: 'What you get' },
  { id: 'part-risks', label: 'Risks' },
  { id: 'part-checks', label: 'Checks' },
  { id: 'part-numbers', label: 'Numbers' },
  { id: 'part-team', label: 'Team' },
  { id: 'part-ask', label: 'Ask' },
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
  const rowRef = useRef<HTMLDivElement>(null);
  // The button just pressed. It keeps the highlight at the bottom, where two parts can be on screen together.
  const chosenRef = useRef<string | null>(null);
  const [activePart, setActivePart] = useState(PAGE_PARTS[0].id);

  // The highlighted button is the part crossing a line one third of the way down the screen
  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((entry) => entry.isIntersecting && setActivePart(entry.target.id)),
      { rootMargin: '-33% 0px -66% 0px' }
    );
    PAGE_PARTS.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    // The last part can be too short to reach that line, so the bottom of the page counts as the last part
    const onScroll = () => {
      const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atEnd) setActivePart(chosenRef.current ?? PAGE_PARTS[PAGE_PARTS.length - 1].id);
    };
    const forget = () => {
      chosenRef.current = null;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('wheel', forget, { passive: true });
    window.addEventListener('touchmove', forget, { passive: true });
    window.addEventListener('keydown', forget);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', forget);
      window.removeEventListener('touchmove', forget);
      window.removeEventListener('keydown', forget);
    };
  }, []);

  // On a phone the buttons scroll sideways: keep the highlighted one in view
  useEffect(() => {
    const row = rowRef.current;
    const pill = row?.querySelector<HTMLElement>('.nv-chap-pill.active');
    if (!row || !pill || row.scrollWidth <= row.clientWidth) return;
    const offset = pill.getBoundingClientRect().left - row.getBoundingClientRect().left;
    row.scrollTo({ left: row.scrollLeft + offset - (row.clientWidth - pill.offsetWidth) / 2 });
  }, [activePart]);

  const handlePrint = () => {
    document.querySelectorAll<HTMLDetailsElement>('.nv-univ-page details').forEach((d) => {
      d.open = true;
    });
    window.print();
  };

  return (
    <div className="nv-pdp-top-bar" role="navigation" aria-label="Venture Chapters">
      <div className="nv-pdp-top-bar-inner">
        <button type="button" onClick={onBack} className="nv-pdp-back-btn">
          <span>←</span>
          <span className="nv-back-label">{backLabel}</span>
        </button>

        <div ref={rowRef} className="nv-film-chapters" role="tablist" aria-label="Venture chapters">
          {PAGE_PARTS.map((part) => (
            <button
              key={part.id}
              type="button"
              role="tab"
              aria-selected={activePart === part.id}
              onClick={() => {
                chosenRef.current = part.id;
                setActivePart(part.id);
                scrollToSection(part.id);
              }}
              className={`nv-chap-pill ${activePart === part.id ? 'active' : ''}`}
            >
              {part.label}
            </button>
          ))}
        </div>

        <div className="nv-topbar-actions">
          {calculationEnabled && selectedCapital !== null && (
            <button
              type="button"
              onClick={() => scrollToSection('sec-ticket')}
              className="nv-synced-ticket-pill"
              title="Go to your amount"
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
          <button type="button" onClick={handlePrint} className="nv-pdp-action-btn nv-hide-xs">
            <span>Print</span>
          </button>
        </div>
      </div>
    </div>
  );
};

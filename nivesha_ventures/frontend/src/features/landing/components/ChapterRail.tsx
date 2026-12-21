import React from 'react';
import './ChapterRail.css';

export type ChapterId =
  | 'entrance'
  | 'conversation'
  | 'how-it-works'
  | 'industries'
  | 'confidentiality'
  | 'your-page';

export interface ChapterItem {
  id: ChapterId;
  num: string;
  label: string;
}

const LANDING_CHAPTERS: readonly ChapterItem[] = [
  { id: 'entrance', num: '01', label: 'Entrance' },
  { id: 'conversation', num: '02', label: 'Conversation' },
  { id: 'how-it-works', num: '03', label: 'How it works' },
  { id: 'industries', num: '04', label: 'Industries' },
  { id: 'confidentiality', num: '05', label: 'Confidentiality' },
  { id: 'your-page', num: '06', label: 'Your page' },
] as const;

export interface ChapterRailProps {
  activeChapter: ChapterId;
  isHidden: boolean;
  isDimmed: boolean;
  onSelectChapter: (chapterId: ChapterId) => void;
}

export const ChapterRail: React.FC<ChapterRailProps> = ({
  activeChapter,
  isHidden,
  isDimmed,
  onSelectChapter,
}) => {
  if (isHidden) return null;

  return (
    <nav
      aria-label="Story chapters"
      className={`nv-chapter-rail ${isDimmed ? 'is-dimmed' : ''}`.trim()}
    >
      <ol className="nv-chapter-rail-list">
        {LANDING_CHAPTERS.map((chapter) => {
          const isActive = activeChapter === chapter.id;
          return (
            <li key={chapter.id} className="nv-chapter-rail-item">
              <button
                type="button"
                aria-label={`${chapter.num} ${chapter.label}`}
                aria-current={isActive ? 'step' : undefined}
                className={`nv-chapter-rail-btn ${isActive ? 'is-active' : ''}`}
                onClick={() => onSelectChapter(chapter.id)}
              >
                <span className="nv-chapter-rail-pill" aria-hidden="true">
                  <span className="nv-chapter-pill-num">{chapter.num}</span>
                  <span>{chapter.label}</span>
                </span>
                <span className="nv-chapter-rail-dot" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

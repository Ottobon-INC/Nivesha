import React, { useId, useState } from 'react';
import { explainWords } from './plainWords';

// Amounts and counts, but not the number in a name such as "Phase 1", "Tier-3", "FY24" or "24x7"
const FIGURES = /(₹\s?\d+(?:[.,]\d+)*(?:\s?(?:Crores?|Cr|Lakhs?|L)\b)?\+?|(?<![\w.-]|Phase )\d+(?:[.,]\d+)*(?:\/\d)?\+?%?(?![\dx]))/g;

const withFigures = (text: string) =>
  text.split(FIGURES).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));

/** The founder's own words: figures stand out, and a hard word opens its meaning when tapped. */
export const StoryText: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const id = useId();
  const [open, setOpen] = useState<string | null>(null);
  const parts = explainWords(text);
  const meaning = parts.find((p) => p.text === open)?.meaning;
  return (
    <div className={className}>
      <p>
        {parts.map((part, i) =>
          part.meaning ? (
            <button
              key={i}
              type="button"
              className="nvs-word"
              aria-expanded={open === part.text}
              aria-controls={id}
              onClick={() => setOpen((o) => (o === part.text ? null : part.text))}
            >
              {part.text}
            </button>
          ) : (
            <React.Fragment key={i}>{withFigures(part.text)}</React.Fragment>
          )
        )}
      </p>
      <div id={id} className="nvs-meaning" role="status">
        {meaning && (
          <p>
            <b>{open}</b>: {meaning}
          </p>
        )}
      </div>
    </div>
  );
};

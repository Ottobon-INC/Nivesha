import React from 'react';

interface SharedDocumentsSectionProps {
  pitchDeckUrl?: string | null;
  videoUrl?: string | null;
  isPreviewMode?: boolean;
}

const isWebLink = (url?: string | null): url is string => Boolean(url && /^https?:\/\//i.test(url));

/** The backend sends these links only once the connection is approved, so before that nothing is shown. */
export const SharedDocumentsSection: React.FC<SharedDocumentsSectionProps> = ({
  pitchDeckUrl,
  videoUrl,
  isPreviewMode = false,
}) => {
  const links = [
    { label: 'Pitch deck', url: pitchDeckUrl },
    { label: 'Founder video', url: videoUrl },
  ].filter((item) => isWebLink(item.url));
  if (links.length === 0) return null;

  return (
    <section id="sec-documents" className="nv-story-band">
      <div className="nv-univ-wrap">
        <div className="nv-univ-section-head">
          <h2 className="nv-story-h2">Documents</h2>
          <p className="nv-story-sub">Shared by the founder</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '12px' }}>
          {links.map((item) =>
            isPreviewMode ? (
              <span key={item.label} className="nv-pdp-secondary-btn" style={{ width: 'auto', cursor: 'default' }}>
                {item.label} (opens for connected investors)
              </span>
            ) : (
              <a
                key={item.label}
                href={item.url as string}
                target="_blank"
                rel="noreferrer"
                className="nv-pdp-secondary-btn"
                style={{ width: 'auto', textDecoration: 'none' }}
              >
                Open {item.label.toLowerCase()}
              </a>
            ),
          )}
        </div>
      </div>
    </section>
  );
};

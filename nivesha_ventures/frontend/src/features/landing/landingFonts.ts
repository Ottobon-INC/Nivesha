import '@fontsource/newsreader/400.css';
import '@fontsource/newsreader/400-italic.css';
import '@fontsource/newsreader/500.css';
import '@fontsource/newsreader/500-italic.css';
import '@fontsource/newsreader/600.css';
import '@fontsource-variable/geist/wght.css';
import newsreaderRegularWoff2 from '@fontsource/newsreader/files/newsreader-latin-500-normal.woff2?url';
import newsreaderItalicWoff2 from '@fontsource/newsreader/files/newsreader-latin-500-italic.woff2?url';

let preloaded = false;

export function ensureLandingFontsPreloaded(): void {
  if (preloaded || typeof document === 'undefined') return;
  preloaded = true;

  for (const href of [newsreaderRegularWoff2, newsreaderItalicWoff2]) {
    if (!href) continue;
    const existing = document.head.querySelector(`link[rel="preload"][href="${href}"]`);
    if (existing) continue;
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'font';
    link.type = 'font/woff2';
    link.crossOrigin = 'anonymous';
    link.href = href;
    document.head.appendChild(link);
  }
}

ensureLandingFontsPreloaded();

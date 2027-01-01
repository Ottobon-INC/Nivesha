import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { UniversalVenturePDP } from '../../features/venture/universal/components/UniversalVenturePDP';
import type { PreviewAudience } from '../../features/venture/universal/components/UniversalVenturePDP';
import type {
  InvestorMandate as PageMandate,
  MatchCase as PageMatchCase,
  User as PageUser,
  VentureDetail as PageVenture,
} from '../../shared/types';
import type { InvestorMandate, MatchCase, User, VentureDetail } from '../types/nivesha';

export interface PortalVentureNotice {
  tone: 'success' | 'error';
  text: string;
}

interface PortalVenturePageProps {
  venture: VentureDetail;
  viewer: User | null;
  /** Set for founders and admins: shows that audience's view with every investor action switched off. */
  previewAudience?: PreviewAudience;
  matchCase?: MatchCase | null;
  mandate?: InvestorMandate | null;
  backLabel: string;
  onBack: () => void;
  onAskFounder?: (note: string) => void;
  onOpenChat?: (connectionId: string) => void;
  onRequestMeeting?: () => void;
  notice?: PortalVentureNotice | null;
  onDismissNotice?: () => void;
  /** Shown above the page, for example the before/after approval switch. */
  header?: ReactNode;
}

const nothing = () => undefined;

/** The one venture page, as used by the investor, founder and admin dashboards. */
export function PortalVenturePage({
  venture,
  viewer,
  previewAudience,
  matchCase = null,
  mandate = null,
  backLabel,
  onBack,
  onAskFounder,
  onOpenChat,
  onRequestMeeting,
  notice,
  onDismissNotice,
  header,
}: PortalVenturePageProps) {
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [venture.id]);

  return (
    <div className="nv-portal-venture">
      {header}
      <UniversalVenturePDP
        // The dashboards keep a shorter description of the same backend reply
        venture={venture as unknown as PageVenture}
        currentUser={viewer as PageUser | null}
        matchCase={matchCase as unknown as PageMatchCase | null}
        mandate={mandate as unknown as PageMandate | null}
        backLabel={backLabel}
        onBack={onBack}
        onRequestConnection={(_id, note) => onAskFounder?.(note ?? '')}
        onOpenChat={onOpenChat}
        onOpenLogin={nothing}
        onOpenAppointmentModal={onRequestMeeting ?? nothing}
        isPreviewMode={Boolean(previewAudience)}
        previewAudience={previewAudience}
      />
      {notice && (
        <div className={`nv-venture-notice nv-venture-notice--${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
          <span>{notice.text}</span>
          <button type="button" onClick={onDismissNotice} aria-label="Dismiss message">
            ✕
          </button>
        </div>
      )}
    </div>
  );
}

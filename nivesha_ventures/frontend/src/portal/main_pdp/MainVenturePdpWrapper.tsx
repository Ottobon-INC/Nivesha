import './mainPdpTokens.css';
import { VenturePDPView } from './features/venture/VenturePDPView';
import type { User as DashboardUser, VentureDetail as DashboardVenture } from '../types/nivesha';
import type { User as MainUser, VentureDetail as MainVentureDetail } from './shared/types';

interface MainVenturePdpWrapperProps {
  venture: DashboardVenture;
  currentUser: DashboardUser | null;
  isIdentityAuthorized?: boolean;
  onBack: () => void;
  onOpenChat?: (connectionId: string) => void;
  onRequestConnection?: (ventureId: string, note?: string) => void;
}

export function MainVenturePdpWrapper({
  venture,
  currentUser,
  isIdentityAuthorized = false,
  onBack,
  onOpenChat,
  onRequestConnection,
}: MainVenturePdpWrapperProps) {
  return (
    <div className="nv-main-pdp-scope">
      <VenturePDPView
        venture={venture as unknown as MainVentureDetail}
        ventureId={venture.id}
        currentUser={currentUser as unknown as MainUser | null}
        isIdentityAuthorized={isIdentityAuthorized}
        onBack={onBack}
        onRequestConnection={onRequestConnection || (() => {})}
        onOpenChat={onOpenChat}
        onOpenLogin={() => {}}
      />
    </div>
  );
}

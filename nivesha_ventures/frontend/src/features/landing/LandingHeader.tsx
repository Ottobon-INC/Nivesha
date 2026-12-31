import React, { useEffect, useRef, useState } from 'react';
import type { User, UserRole } from '../../shared/types';
import './landingFonts';
import type { VisitorRole } from './landingContent';
import {
  getCurrentLandingRole,
  getCurrentMobileMotionState,
  requestLandingRole,
  requestMobileMotionToggle,
  subscribeLandingRoleChanged,
  subscribeMobileMotionState,
  type MobileMotionState,
} from './landingRoleBus';
import { loadStoredSession } from '../../portal/services/session';
import './LandingHeader.css';

export interface LandingHeaderProps {
  currentUser: User | null;
  activeTab: string;
  onNavigate: (tab: string) => void;
  onOpenLogin: (role?: UserRole, isRegister?: boolean) => void;
  onUserChanged: (user: User | null) => void;
  unreadCount?: number;
}

const NAV_SECTIONS = [
  { label: 'How it works', targetId: 'how-it-works' },
  { label: 'Industries', targetId: 'industries' },
  { label: 'Request a conversation', targetId: 'request-conversation' },
] as const;

export const LandingHeader: React.FC<LandingHeaderProps> = ({
  onNavigate,
  onOpenLogin,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // Someone who signed in and came back to this page goes on to their dashboard, not to a sign-in form
  const [signedInRole] = useState<UserRole | null>(() =>
    typeof window !== 'undefined' ? (loadStoredSession()?.user.role ?? null) : null
  );
  const [isScrolled, setIsScrolled] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.scrollY > 80 : false
  );
  const [selectedRole, setSelectedRole] = useState<VisitorRole | null>(() =>
    getCurrentLandingRole()
  );
  const [motionState, setMotionState] = useState<MobileMotionState>(() =>
    getCurrentMobileMotionState()
  );

  const brandBtnRef = useRef<HTMLButtonElement>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileDrawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const updateScrolled = () => {
      const next = window.scrollY > 80;
      setIsScrolled((prev) => (prev === next ? prev : next));
    };
    updateScrolled();
    window.addEventListener('scroll', updateScrolled, { passive: true });
    return () => window.removeEventListener('scroll', updateScrolled);
  }, []);

  useEffect(() => {
    return subscribeLandingRoleChanged((nextRole) => {
      setSelectedRole(nextRole);
    });
  }, []);

  useEffect(() => {
    return subscribeMobileMotionState((next) => {
      setMotionState(next);
    });
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        mobileMenuOpen &&
        mobileDrawerRef.current &&
        !mobileDrawerRef.current.contains(target) &&
        !mobileMenuTriggerRef.current?.contains(target)
      ) {
        setMobileMenuOpen(false);
      }
    };
    if (mobileMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
        mobileMenuTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  const scrollToLandingSection = (targetId: string) => {
    setMobileMenuOpen(false);
    const jumpEvent = new CustomEvent('nivesha:landing-jump', {
      detail: { targetId },
      cancelable: true,
    });
    if (!window.dispatchEvent(jumpEvent)) {
      return;
    }
    const el = document.getElementById(targetId);
    if (el) {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
  };

  const scrollToTop = () => {
    setMobileMenuOpen(false);
    onNavigate('LANDING');
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };

  const handleHeaderRoleSelect = (role: VisitorRole | null) => {
    if (role === null) {
      brandBtnRef.current?.focus({ preventScroll: true });
    }
    requestLandingRole(role);
  };

  const renderRoleSegmented = (compact = false) => (
    <div className={`nv-header-role-wrap ${compact ? 'is-compact' : ''}`}>
      <div
        className={`nv-header-role-switch ${selectedRole === 'INVESTOR' ? 'is-investor' : ''}`}
        role="group"
        aria-label="Perspective"
      >
        <span className="nv-header-role-thumb" aria-hidden="true" />
        <button
          type="button"
          aria-pressed={selectedRole === 'FOUNDER'}
          className={`nv-header-role-opt nv-landing-focus ${selectedRole === 'FOUNDER' ? 'is-active' : ''}`}
          onClick={() => handleHeaderRoleSelect('FOUNDER')}
        >
          Founder
        </button>
        <button
          type="button"
          aria-pressed={selectedRole === 'INVESTOR'}
          className={`nv-header-role-opt nv-landing-focus ${selectedRole === 'INVESTOR' ? 'is-active' : ''}`}
          onClick={() => handleHeaderRoleSelect('INVESTOR')}
        >
          Investor
        </button>
      </div>
    </div>
  );

  return (
    <nav
      className={`nv-navbar nv-landing-nav ${isScrolled ? 'is-scrolled' : ''} ${mobileMenuOpen ? 'is-menu-open' : ''}`.trim()}
      role="navigation"
      aria-label="Main Navigation"
    >
      <div className="nv-landing-nav-inner">
        <div className="nv-landing-nav-left">
          <button
            ref={brandBtnRef}
            type="button"
            onClick={scrollToTop}
            className="nv-landing-brand nv-landing-focus"
          >
            <span className="nv-landing-brand-name">Ottobon Ventures</span>
          </button>
        </div>

        <div className="nv-landing-nav-actions">
          {selectedRole && renderRoleSegmented(false)}

          {NAV_SECTIONS.map((navItem) => (
            <button
              key={navItem.targetId}
              type="button"
              onClick={() => scrollToLandingSection(navItem.targetId)}
              className="nv-landing-nav-link nv-landing-focus"
            >
              {navItem.label}
            </button>
          ))}

          {signedInRole ? (
            <button
              type="button"
              onClick={() => onOpenLogin(signedInRole, false)}
              className="nv-landing-focus nv-landing-join-btn nv-btn-secondary-rise"
            >
              <span className="nv-btn-rise-label">My dashboard</span>
              <span className="nv-btn-rise-arrow" aria-hidden="true">
                &rarr;
              </span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenLogin(selectedRole ?? 'INVESTOR', false)}
                className="nv-landing-focus nv-landing-signin-btn"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => onOpenLogin(selectedRole ?? 'FOUNDER', true)}
                className="nv-landing-focus nv-landing-join-btn nv-btn-secondary-rise"
              >
                <span className="nv-btn-rise-label">Join</span>
                <span className="nv-btn-rise-arrow" aria-hidden="true">
                  &rarr;
                </span>
              </button>
            </>
          )}
        </div>

        <button
          ref={mobileMenuTriggerRef}
          type="button"
          aria-expanded={mobileMenuOpen}
          aria-controls="nv-landing-mobile-menu"
          className="nv-landing-mobile-trigger nv-landing-focus"
          onClick={() => setMobileMenuOpen((v) => !v)}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {mobileMenuOpen ? (
              <path d="M18 6 6 18M6 6l12 12" />
            ) : (
              <path d="M3 6h18M3 12h18M3 18h18" />
            )}
          </svg>
          <span>Menu</span>
        </button>
      </div>

      {selectedRole && (
        <div className="nv-landing-mobile-role-strip" role="region" aria-label="Selected perspective">
          {renderRoleSegmented(true)}
        </div>
      )}

      {mobileMenuOpen && (
        <div
          id="nv-landing-mobile-menu"
          ref={mobileDrawerRef}
          className="nv-landing-mobile-drawer"
        >
          <div className="nv-landing-drawer-perspective">
            <span className="nv-landing-drawer-label">Perspective</span>
            <div className="nv-landing-drawer-role-row">
              <div
                className={`nv-header-role-switch ${selectedRole === 'INVESTOR' ? 'is-investor' : ''}`}
                role="group"
                aria-label="Choose perspective"
              >
                {selectedRole && <span className="nv-header-role-thumb" aria-hidden="true" />}
                <button
                  type="button"
                  aria-pressed={selectedRole === 'FOUNDER'}
                  className={`nv-header-role-opt nv-landing-focus ${selectedRole === 'FOUNDER' ? 'is-active' : ''}`}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    requestLandingRole('FOUNDER');
                  }}
                >
                  Founder
                </button>
                <button
                  type="button"
                  aria-pressed={selectedRole === 'INVESTOR'}
                  className={`nv-header-role-opt nv-landing-focus ${selectedRole === 'INVESTOR' ? 'is-active' : ''}`}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    requestLandingRole('INVESTOR');
                  }}
                >
                  Investor
                </button>
              </div>
              {selectedRole && (
                <button
                  type="button"
                  className="nv-header-neutral-link nv-landing-focus"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleHeaderRoleSelect(null);
                  }}
                >
                  Neutral
                </button>
              )}
            </div>
          </div>

          <div className="nv-landing-drawer-links">
            {NAV_SECTIONS.map((navItem) => (
              <button
                key={navItem.targetId}
                type="button"
                onClick={() => scrollToLandingSection(navItem.targetId)}
                className="nv-landing-drawer-link nv-landing-focus"
              >
                {navItem.label}
              </button>
            ))}
            {motionState.showMenuToggle && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  requestMobileMotionToggle(motionState.isStillMode ? 'play' : 'reduce');
                }}
                className="nv-landing-drawer-link nv-landing-focus"
              >
                {motionState.isStillMode ? 'Play the film' : 'Reduce motion'}
              </button>
            )}
          </div>
          <div className="nv-landing-drawer-actions">
            {signedInRole ? (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenLogin(signedInRole, false);
                }}
                className="nv-landing-focus nv-landing-drawer-join"
              >
                My dashboard &rarr;
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenLogin(selectedRole ?? 'INVESTOR', false);
                  }}
                  className="nv-landing-focus nv-landing-drawer-signin"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenLogin(selectedRole ?? 'FOUNDER', true);
                  }}
                  className="nv-landing-focus nv-landing-drawer-join"
                >
                  Join &rarr;
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </nav>
  );
};

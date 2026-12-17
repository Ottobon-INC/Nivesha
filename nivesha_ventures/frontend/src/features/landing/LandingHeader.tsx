import React, { useEffect, useRef, useState } from 'react';
import type { User, UserRole } from '../../shared/types';
import { Api } from '../../shared/api';
import { DEMO_ACCOUNTS, type DemoAccount } from '../../shared/demoAccounts';
import './LandingHeader.css';

export interface LandingHeaderProps {
  currentUser: User | null;
  activeTab: string;
  onNavigate: (tab: string) => void;
  onOpenLogin: (role?: UserRole, isRegister?: boolean) => void;
  onUserChanged: (user: User | null) => void;
  unreadCount?: number;
}

const LANDING_SECTIONS = [
  { label: 'How it works', targetId: 'how-it-works' },
  { label: 'Industries', targetId: 'industries' },
  { label: 'Request a conversation', targetId: 'request-conversation' },
] as const;

export const LandingHeader: React.FC<LandingHeaderProps> = ({
  onNavigate,
  onOpenLogin,
  onUserChanged,
}) => {
  const [quickSwitchOpen, setQuickSwitchOpen] = useState(false);
  const [switchingEmail, setSwitchingEmail] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const quickSwitchBtnRef = useRef<HTMLButtonElement>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileDrawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setQuickSwitchOpen(false);
      }
      if (
        mobileMenuOpen &&
        mobileDrawerRef.current &&
        !mobileDrawerRef.current.contains(target) &&
        !mobileMenuTriggerRef.current?.contains(target)
      ) {
        setMobileMenuOpen(false);
      }
    };
    if (quickSwitchOpen || mobileMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [quickSwitchOpen, mobileMenuOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (quickSwitchOpen) {
          setQuickSwitchOpen(false);
          quickSwitchBtnRef.current?.focus();
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
          mobileMenuTriggerRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [quickSwitchOpen, mobileMenuOpen]);

  const handleQuickSwitch = async (acc: DemoAccount) => {
    try {
      setSwitchingEmail(acc.email);
      const res = await Api.login(acc.email, 'password123');
      onUserChanged(res.user);
      onNavigate(acc.tab);
      setQuickSwitchOpen(false);
      setMobileMenuOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to switch demo account';
      alert(`Quick switch failed: ${msg}`);
    } finally {
      setSwitchingEmail(null);
    }
  };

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

  return (
    <nav className="nv-navbar nv-landing-nav" role="navigation" aria-label="Main Navigation">
      <div className="nv-landing-nav-inner">
        <button type="button" onClick={scrollToTop} className="nv-landing-brand nv-nav-focus">
          <div className="nv-landing-brand-mark" aria-hidden="true">
            N
          </div>
          <div>
            <div className="nv-landing-brand-name">Nivesha Ventures</div>
            <div className="nv-navbar-tagline">Capital Facilitation &amp; Due Diligence</div>
          </div>
        </button>

        <div className="nv-landing-nav-center">
          <button type="button" onClick={scrollToTop} className="nv-nav-link nv-nav-focus active">
            Home
          </button>
          {LANDING_SECTIONS.map((navItem) => (
            <button
              key={navItem.targetId}
              type="button"
              onClick={() => scrollToLandingSection(navItem.targetId)}
              className="nv-nav-link nv-nav-focus"
            >
              {navItem.label}
            </button>
          ))}
        </div>

        <div className="nv-landing-nav-actions">
          <div ref={dropdownRef} style={{ position: 'relative' }}>
            <button
              ref={quickSwitchBtnRef}
              type="button"
              onClick={() => setQuickSwitchOpen(!quickSwitchOpen)}
              className="nv-nav-focus nv-landing-demo-btn"
              title="1-Click Demo Persona Switcher"
            >
              <span>Demo Accounts</span>
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                style={{
                  transform: quickSwitchOpen ? 'rotate(180deg)' : 'none',
                  transition: 'transform 0.18s ease',
                }}
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>

            {quickSwitchOpen && (
              <div className="nv-landing-demo-popover">
                <div className="nv-landing-demo-hdr">
                  <div className="nv-landing-demo-title">Switch Demo Account</div>
                  <div className="nv-landing-demo-sub">
                    Instant login to demonstrate any persona without re-typing credentials
                  </div>
                </div>
                <div style={{ padding: '6px 0' }}>
                  {DEMO_ACCOUNTS.map((acc) => {
                    const isSwitching = switchingEmail === acc.email;
                    const badgeClass =
                      acc.role === 'INVESTOR'
                        ? 'is-investor'
                        : acc.role === 'REVIEWER'
                          ? 'is-reviewer'
                          : 'is-founder';
                    return (
                      <button
                        key={acc.email}
                        type="button"
                        onClick={() => handleQuickSwitch(acc)}
                        disabled={isSwitching}
                        className="nv-landing-demo-item"
                      >
                        <span style={{ fontSize: '16px', lineHeight: 1 }}>{acc.icon}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '6px',
                            }}
                          >
                            <span className="nv-landing-demo-name">{acc.name}</span>
                            <span className={`nv-landing-demo-badge ${badgeClass}`}>
                              {acc.badge}
                            </span>
                          </div>
                          <div className="nv-landing-demo-subtitle">{acc.subtitle}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenLogin('INVESTOR', false)}
            className="nv-nav-focus nv-landing-signin-btn"
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => onOpenLogin('FOUNDER', true)}
            className="nv-btn-dark nv-nav-focus nv-landing-join-btn"
          >
            Join Platform
          </button>
        </div>

        <button
          ref={mobileMenuTriggerRef}
          type="button"
          aria-expanded={mobileMenuOpen}
          aria-controls="nv-landing-mobile-menu"
          className="nv-landing-mobile-trigger nv-nav-focus"
          onClick={() => setMobileMenuOpen((v) => !v)}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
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

      {mobileMenuOpen && (
        <div
          id="nv-landing-mobile-menu"
          ref={mobileDrawerRef}
          className="nv-landing-mobile-drawer"
        >
          <div className="nv-landing-drawer-links">
            <button
              type="button"
              onClick={scrollToTop}
              className="nv-nav-link nv-nav-focus active nv-landing-drawer-link"
            >
              Home
            </button>
            {LANDING_SECTIONS.map((navItem) => (
              <button
                key={navItem.targetId}
                type="button"
                onClick={() => scrollToLandingSection(navItem.targetId)}
                className="nv-nav-link nv-nav-focus nv-landing-drawer-link"
              >
                {navItem.label}
              </button>
            ))}
          </div>
          <div className="nv-landing-drawer-actions">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenLogin('INVESTOR', false);
              }}
              className="nv-nav-focus nv-landing-drawer-signin"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenLogin('FOUNDER', true);
              }}
              className="nv-btn-dark nv-nav-focus nv-landing-drawer-join"
            >
              Join Platform
            </button>
          </div>
        </div>
      )}
    </nav>
  );
};

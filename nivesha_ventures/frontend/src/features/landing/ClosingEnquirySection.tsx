import React, { useId, useRef, useState } from 'react';
import {
  buildEnquiryPayload,
  submitRequest,
  validateContactRequest,
  type ContactDraft,
  type ContactValidationErrors,
} from './contactRequest';
import { computeFittedBookFrame } from './frameSequenceUtils';
import { EditorialHeading } from './components/MotionText';
import {
  CAPITAL_RANGE_OPTIONS,
  INVESTOR_INDUSTRY_OPTIONS,
  LANDING_CONTACT_COPY,
  LANDING_DISCLOSURE_COPY,
  PRIVACY_NOTICE,
  PRIVACY_POLICY_URL,
  TIMELINE_OPTIONS,
  type VisitorRole,
} from './landingContent';

export interface ClosingEnquirySectionProps {
  selectedRole: VisitorRole | null;
  onChangeRole: (role: VisitorRole) => void;
  draft: ContactDraft;
  onChangeDraft: (patch: Partial<ContactDraft>) => void;
  variant: 'book-overlay' | 'book-editorial';
  stageDims: { w: number; h: number };
  baseUrl: string;
  isInteractive?: boolean;
  isSettled?: boolean;
  reducedMotion?: boolean;
  hideBookBanner?: boolean;
  headingRef?: React.RefObject<HTMLHeadingElement | null>;
  founderRoleRef?: React.RefObject<HTMLButtonElement | null>;
  investorRoleRef?: React.RefObject<HTMLButtonElement | null>;
}

export const ClosingEnquirySection: React.FC<ClosingEnquirySectionProps> = ({
  selectedRole,
  onChangeRole,
  draft,
  onChangeDraft,
  variant,
  stageDims,
  baseUrl,
  isInteractive = true,
  isSettled = true,
  reducedMotion = false,
  hideBookBanner = false,
  headingRef,
  founderRoleRef,
  investorRoleRef,
}) => {
  const [errors, setErrors] = useState<ContactValidationErrors>({});
  const [submitState, setSubmitState] = useState<
    | { kind: 'idle' }
    | { kind: 'sending' }
    | { kind: 'sent'; message: string }
    | { kind: 'unavailable'; message: string }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' });

  const localFounderRoleRef = useRef<HTMLButtonElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const contactInputRef = useRef<HTMLInputElement | null>(null);
  const founderDescRef = useRef<HTMLTextAreaElement | null>(null);
  const founderCapitalRef = useRef<HTMLSelectElement | null>(null);
  const founderTimelineRef = useRef<HTMLSelectElement | null>(null);
  const firstIndustryCheckboxRef = useRef<HTMLInputElement | null>(null);
  const investorPrefsRef = useRef<HTMLTextAreaElement | null>(null);

  const nameId = useId();
  const contactId = useId();
  const founderDescId = useId();
  const founderCapitalId = useId();
  const founderTimelineId = useId();
  const investorIndustriesLegendId = useId();
  const investorPrefsId = useId();
  const honeypotId = useId();

  const roleErrorId = useId();
  const nameErrorId = useId();
  const contactErrorId = useId();
  const founderDescErrorId = useId();
  const founderCapitalErrorId = useId();
  const founderCapitalHelperId = useId();
  const founderTimelineErrorId = useId();
  const investorIndustriesErrorId = useId();
  const investorPrefsErrorId = useId();
  const helperId = useId();

  const roleCopy =
    selectedRole === 'FOUNDER'
      ? LANDING_CONTACT_COPY.founder
      : selectedRole === 'INVESTOR'
        ? LANDING_CONTACT_COPY.investor
        : LANDING_CONTACT_COPY.neutral;

  const tabVal = isInteractive ? undefined : -1;

  const setFounderBtnRef = (node: HTMLButtonElement | null) => {
    localFounderRoleRef.current = node;
    if (founderRoleRef) {
      founderRoleRef.current = node;
    }
  };

  const focusFirstInvalid = (validation: ContactValidationErrors) => {
    const focusEl = (el: HTMLElement | null) => {
      if (!el) return;
      window.requestAnimationFrame(() => el.focus({ preventScroll: false }));
    };
    if (validation.role) {
      focusEl(localFounderRoleRef.current);
    } else if (validation.name) {
      focusEl(nameInputRef.current);
    } else if (validation.contact) {
      focusEl(contactInputRef.current);
    } else if (validation.founderDescription) {
      focusEl(founderDescRef.current);
    } else if (validation.founderCapitalRange) {
      focusEl(founderCapitalRef.current);
    } else if (validation.founderTimeline) {
      focusEl(founderTimelineRef.current);
    } else if (validation.investorIndustries) {
      focusEl(firstIndustryCheckboxRef.current);
    } else if (validation.investorPreferences) {
      focusEl(investorPrefsRef.current);
    }
  };

  const handleRoleSwitch = (nextRole: VisitorRole) => {
    onChangeRole(nextRole);
    setErrors({});
    if (submitState.kind !== 'idle' && submitState.kind !== 'sending') {
      setSubmitState({ kind: 'idle' });
    }
  };

  const handleToggleIndustry = (industry: string) => {
    const exists = draft.investorIndustries.includes(industry);
    const nextIndustries = exists
      ? draft.investorIndustries.filter((item) => item !== industry)
      : [...draft.investorIndustries, industry];
    onChangeDraft({ investorIndustries: nextIndustries });
    if (errors.investorIndustries && nextIndustries.length > 0) {
      setErrors((prev) => ({ ...prev, investorIndustries: undefined }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitState.kind === 'sending') return;

    // Honeypot check: silently drop automated submissions without feedback or network call
    if (draft.website.trim().length > 0) {
      return;
    }

    const validation = validateContactRequest(selectedRole, draft);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      focusFirstInvalid(validation);
      return;
    }

    setErrors({});
    setSubmitState({ kind: 'sending' });

    try {
      const payload = buildEnquiryPayload(selectedRole!, draft);
      const res = await submitRequest(payload);
      if (res.ok) {
        setSubmitState({ kind: 'sent', message: LANDING_CONTACT_COPY.shared.success });
      } else if (res.reason === 'unavailable') {
        setSubmitState({
          kind: 'unavailable',
          message: LANDING_CONTACT_COPY.shared.unavailable,
        });
      } else {
        setSubmitState({
          kind: 'error',
          message: LANDING_CONTACT_COPY.shared.error,
        });
      }
    } catch {
      setSubmitState({
        kind: 'error',
        message: LANDING_CONTACT_COPY.shared.error,
      });
    }
  };

  const leftPageContent = (
    <div className="nv-book-left-inner">
      <span className="nv-book-eyebrow">{roleCopy.label}</span>
      <EditorialHeading
        as="h2"
        id={
          variant === 'book-overlay'
            ? 'request-conversation-heading'
            : 'request-conversation-editorial-heading'
        }
        headingRef={headingRef}
        tabIndex={-1}
        className="nv-book-heading"
        text={roleCopy.heading}
        isVisible={Boolean(isInteractive)}
        isSettled={isSettled}
        reducedMotion={reducedMotion}
        blurInOnEnter={false}
        flipOnChange={true}
        typingOnEntry={variant === 'book-overlay'}
      />
      <p className="nv-book-body">{roleCopy.body}</p>
      <div className="nv-book-rule" aria-hidden="true" />
      <p className="nv-book-service-line">{LANDING_DISCLOSURE_COPY.serviceStatement}</p>
    </div>
  );

  const rightPageForm = (
    <form className="nv-book-form" noValidate onSubmit={handleSubmit}>
      {/* Visually hidden honeypot field */}
      <div className="nv-book-hp" aria-hidden="true">
        <label htmlFor={honeypotId}>Website</label>
        <input
          id={honeypotId}
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={draft.website}
          onChange={(e) => onChangeDraft({ website: e.target.value })}
        />
      </div>

      <div className="nv-book-field-group">
        <span className="nv-book-label" id={`${nameId}-role-label`}>
          {LANDING_CONTACT_COPY.shared.roleLabel}
        </span>
        <div
          className="nv-book-role-toggle"
          role="radiogroup"
          aria-labelledby={`${nameId}-role-label`}
          aria-invalid={Boolean(errors.role)}
          aria-describedby={errors.role ? roleErrorId : undefined}
        >
          <button
            ref={setFounderBtnRef}
            type="button"
            role="radio"
            aria-checked={selectedRole === 'FOUNDER'}
            tabIndex={tabVal}
            className={`nv-book-role-opt ${selectedRole === 'FOUNDER' ? 'is-selected' : ''}`}
            onClick={() => handleRoleSwitch('FOUNDER')}
          >
            {LANDING_CONTACT_COPY.shared.founderOption}
          </button>
          <button
            ref={investorRoleRef}
            type="button"
            role="radio"
            aria-checked={selectedRole === 'INVESTOR'}
            tabIndex={tabVal}
            className={`nv-book-role-opt ${selectedRole === 'INVESTOR' ? 'is-selected' : ''}`}
            onClick={() => handleRoleSwitch('INVESTOR')}
          >
            {LANDING_CONTACT_COPY.shared.investorOption}
          </button>
        </div>
        {errors.role && (
          <p id={roleErrorId} className="nv-book-error" role="alert">
            {errors.role}
          </p>
        )}
      </div>

      <div className="nv-book-field-group">
        <label className="nv-book-label" htmlFor={nameId}>
          {LANDING_CONTACT_COPY.shared.nameLabel}
        </label>
        <input
          ref={nameInputRef}
          id={nameId}
          name="name"
          type="text"
          autoComplete="name"
          required
          tabIndex={tabVal}
          value={draft.name}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? nameErrorId : undefined}
          className={`nv-book-input ${errors.name ? 'has-error' : ''}`}
          onChange={(e) => {
            onChangeDraft({ name: e.target.value });
            if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
          }}
        />
        {errors.name && (
          <p id={nameErrorId} className="nv-book-error" role="alert">
            {errors.name}
          </p>
        )}
      </div>

      <div className="nv-book-field-group">
        <label className="nv-book-label" htmlFor={contactId}>
          {LANDING_CONTACT_COPY.shared.contactLabel}
        </label>
        <input
          ref={contactInputRef}
          id={contactId}
          name="contact"
          type="text"
          inputMode="email"
          autoComplete="email"
          required
          tabIndex={tabVal}
          value={draft.contact}
          aria-invalid={Boolean(errors.contact)}
          aria-describedby={errors.contact ? contactErrorId : undefined}
          className={`nv-book-input ${errors.contact ? 'has-error' : ''}`}
          onChange={(e) => {
            onChangeDraft({ contact: e.target.value });
            if (errors.contact) setErrors((prev) => ({ ...prev, contact: undefined }));
          }}
        />
        {errors.contact && (
          <p id={contactErrorId} className="nv-book-error" role="alert">
            {errors.contact}
          </p>
        )}
      </div>

      {selectedRole === 'FOUNDER' && (
        <>
          <div className="nv-book-field-group">
            <label className="nv-book-label" htmlFor={founderDescId}>
              {LANDING_CONTACT_COPY.shared.founderDescriptionLabel}
            </label>
            <textarea
              ref={founderDescRef}
              id={founderDescId}
              name="founderDescription"
              rows={2}
              maxLength={500}
              required
              tabIndex={tabVal}
              value={draft.founderDescription}
              aria-invalid={Boolean(errors.founderDescription)}
              aria-describedby={
                errors.founderDescription ? `${founderDescErrorId} ${helperId}` : helperId
              }
              className={`nv-book-textarea ${errors.founderDescription ? 'has-error' : ''}`}
              onChange={(e) => {
                onChangeDraft({ founderDescription: e.target.value });
                if (errors.founderDescription) {
                  setErrors((prev) => ({ ...prev, founderDescription: undefined }));
                }
              }}
            />
            {errors.founderDescription && (
              <p id={founderDescErrorId} className="nv-book-error" role="alert">
                {errors.founderDescription}
              </p>
            )}
          </div>

          <div className="nv-book-select-row">
            <div className="nv-book-field-group">
              <label className="nv-book-label" htmlFor={founderCapitalId}>
                {LANDING_CONTACT_COPY.shared.founderCapitalLabel}
              </label>
              <select
                ref={founderCapitalRef}
                id={founderCapitalId}
                name="founderCapitalRange"
                required
                tabIndex={tabVal}
                value={draft.founderCapitalRange}
                aria-invalid={Boolean(errors.founderCapitalRange)}
                aria-describedby={
                  errors.founderCapitalRange
                    ? `${founderCapitalErrorId} ${founderCapitalHelperId}`
                    : founderCapitalHelperId
                }
                className={`nv-book-select ${errors.founderCapitalRange ? 'has-error' : ''}`}
                onChange={(e) => {
                  onChangeDraft({ founderCapitalRange: e.target.value });
                  if (errors.founderCapitalRange) {
                    setErrors((prev) => ({ ...prev, founderCapitalRange: undefined }));
                  }
                }}
              >
                <option value="">{LANDING_CONTACT_COPY.shared.founderCapitalPlaceholder}</option>
                {CAPITAL_RANGE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              <p id={founderCapitalHelperId} className="nv-book-helper">
                {LANDING_CONTACT_COPY.shared.founderCapitalHelper}
              </p>
              {errors.founderCapitalRange && (
                <p id={founderCapitalErrorId} className="nv-book-error" role="alert">
                  {errors.founderCapitalRange}
                </p>
              )}
            </div>

            <div className="nv-book-field-group">
              <label className="nv-book-label" htmlFor={founderTimelineId}>
                {LANDING_CONTACT_COPY.shared.founderTimelineLabel}
              </label>
              <select
                ref={founderTimelineRef}
                id={founderTimelineId}
                name="founderTimeline"
                required
                tabIndex={tabVal}
                value={draft.founderTimeline}
                aria-invalid={Boolean(errors.founderTimeline)}
                aria-describedby={errors.founderTimeline ? founderTimelineErrorId : undefined}
                className={`nv-book-select ${errors.founderTimeline ? 'has-error' : ''}`}
                onChange={(e) => {
                  onChangeDraft({ founderTimeline: e.target.value });
                  if (errors.founderTimeline) {
                    setErrors((prev) => ({ ...prev, founderTimeline: undefined }));
                  }
                }}
              >
                <option value="">{LANDING_CONTACT_COPY.shared.founderTimelinePlaceholder}</option>
                {TIMELINE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              {errors.founderTimeline && (
                <p id={founderTimelineErrorId} className="nv-book-error" role="alert">
                  {errors.founderTimeline}
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {selectedRole === 'INVESTOR' && (
        <>
          <fieldset
            className="nv-book-fieldset"
            aria-labelledby={investorIndustriesLegendId}
            aria-invalid={Boolean(errors.investorIndustries)}
            aria-describedby={errors.investorIndustries ? investorIndustriesErrorId : undefined}
          >
            <legend id={investorIndustriesLegendId} className="nv-book-label">
              {LANDING_CONTACT_COPY.shared.investorIndustriesLabel}
            </legend>
            <div className="nv-book-checkbox-grid">
              {INVESTOR_INDUSTRY_OPTIONS.map((industry, idx) => {
                const checked = draft.investorIndustries.includes(industry);
                return (
                  <label
                    key={industry}
                    className={`nv-book-checkbox-label ${checked ? 'is-checked' : ''}`}
                  >
                    <input
                      ref={idx === 0 ? firstIndustryCheckboxRef : undefined}
                      type="checkbox"
                      name="investorIndustries"
                      value={industry}
                      checked={checked}
                      tabIndex={tabVal}
                      className="nv-book-checkbox"
                      onChange={() => handleToggleIndustry(industry)}
                    />
                    <span>{industry}</span>
                  </label>
                );
              })}
            </div>
            {errors.investorIndustries && (
              <p id={investorIndustriesErrorId} className="nv-book-error" role="alert">
                {errors.investorIndustries}
              </p>
            )}
          </fieldset>

          <div className="nv-book-field-group">
            <label className="nv-book-label" htmlFor={investorPrefsId}>
              {LANDING_CONTACT_COPY.shared.investorPreferencesLabel}
            </label>
            <textarea
              ref={investorPrefsRef}
              id={investorPrefsId}
              name="investorPreferences"
              rows={2}
              maxLength={500}
              tabIndex={tabVal}
              value={draft.investorPreferences}
              aria-invalid={Boolean(errors.investorPreferences)}
              aria-describedby={
                errors.investorPreferences ? `${investorPrefsErrorId} ${helperId}` : helperId
              }
              className={`nv-book-textarea ${errors.investorPreferences ? 'has-error' : ''}`}
              onChange={(e) => {
                onChangeDraft({ investorPreferences: e.target.value });
                if (errors.investorPreferences) {
                  setErrors((prev) => ({ ...prev, investorPreferences: undefined }));
                }
              }}
            />
            {errors.investorPreferences && (
              <p id={investorPrefsErrorId} className="nv-book-error" role="alert">
                {errors.investorPreferences}
              </p>
            )}
          </div>
        </>
      )}

      <p id={helperId} className="nv-book-helper">
        {LANDING_CONTACT_COPY.shared.helperText}
      </p>

      {submitState.kind === 'unavailable' && (
        <div className="nv-book-status is-unavailable" role="status">
          <p>{submitState.message}</p>
        </div>
      )}

      {submitState.kind === 'error' && (
        <div className="nv-book-status is-error" role="alert">
          <p>{submitState.message}</p>
          <button type="submit" tabIndex={tabVal} className="nv-book-retry-btn">
            {LANDING_CONTACT_COPY.shared.retry}
          </button>
        </div>
      )}

      {submitState.kind === 'sent' && (
        <div className="nv-book-status is-sent" role="status">
          <p>{submitState.message}</p>
        </div>
      )}

      <div className="nv-book-submit-row">
        <button
          type="submit"
          tabIndex={tabVal}
          disabled={submitState.kind === 'sending'}
          className="nv-book-submit-btn nv-btn-primary-dark nv-btn-shine-hover"
        >
          <span className="nv-btn-label">
            {submitState.kind === 'sending'
              ? LANDING_CONTACT_COPY.shared.sending
              : roleCopy.submitLabel}
          </span>
        </button>
        <p className="nv-book-notice">
          {PRIVACY_NOTICE}
          {PRIVACY_POLICY_URL && (
            <>
              {' '}
              <a
                href={PRIVACY_POLICY_URL}
                tabIndex={tabVal}
                className="nv-book-privacy-link"
              >
                {LANDING_CONTACT_COPY.shared.privacyPolicyLabel}
              </a>
            </>
          )}
        </p>
      </div>
    </form>
  );

  if (variant === 'book-overlay') {
    const fitted = computeFittedBookFrame(stageDims.w, stageDims.h);
    return (
      <div className="nv-book-stage-frame">
        <div
          className="nv-book-spread-fitted"
          style={{
            left: `${Math.round(fitted.leftPx)}px`,
            top: `${Math.round(fitted.topPx)}px`,
            width: `${Math.round(fitted.widthPx)}px`,
            height: `${Math.round(fitted.heightPx)}px`,
          }}
        >
          <div className="nv-book-page nv-book-page-left">{leftPageContent}</div>
          <div className="nv-book-page nv-book-page-right">{rightPageForm}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="nv-book-editorial-shell">
      {!hideBookBanner && (
        <div className="nv-book-editorial-media">
          <img
            src={`${baseUrl}/scene-closing/Final-Page.webp`}
            alt="Open ivory book resting on a walnut table ready for a conversation request"
            className="nv-book-editorial-img"
            loading="lazy"
            decoding="async"
          />
        </div>
      )}
      <div className="nv-book-editorial-sheet">
        <div className="nv-book-editorial-grid">
          <div className="nv-book-editorial-col">{leftPageContent}</div>
          <div className="nv-book-editorial-col nv-book-editorial-form-col">{rightPageForm}</div>
        </div>
      </div>
    </div>
  );
};

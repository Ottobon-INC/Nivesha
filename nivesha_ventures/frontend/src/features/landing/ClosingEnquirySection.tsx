import React, { useId, useState } from 'react';
import {
  submitRequest,
  validateContactRequest,
  type ContactDraft,
  type ContactValidationErrors,
} from './contactRequest';
import { computeFittedBookFrame } from './frameSequenceUtils';
import { EditorialHeading } from './components/MotionText';
import {
  LANDING_CONTACT_COPY,
  LANDING_DISCLOSURE_COPY,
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

  const nameId = useId();
  const contactId = useId();
  const messageId = useId();
  const roleErrorId = useId();
  const nameErrorId = useId();
  const contactErrorId = useId();
  const helperId = useId();

  const roleCopy =
    selectedRole === 'FOUNDER'
      ? LANDING_CONTACT_COPY.founder
      : selectedRole === 'INVESTOR'
        ? LANDING_CONTACT_COPY.investor
        : LANDING_CONTACT_COPY.neutral;

  const eyebrowLabel =
    selectedRole === 'FOUNDER'
      ? 'For Founders'
      : selectedRole === 'INVESTOR'
        ? 'For Investors'
        : 'Ottobon Ventures';

  const tabVal = isInteractive ? undefined : -1;

  const handleRoleSwitch = (nextRole: VisitorRole) => {
    onChangeRole(nextRole);
    setErrors((prev) => ({ ...prev, role: undefined }));
    if (submitState.kind !== 'idle' && submitState.kind !== 'sending') {
      setSubmitState({ kind: 'idle' });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitState.kind === 'sending') return;

    const validation = validateContactRequest(selectedRole, draft);
    if (validation.role || validation.name || validation.contact) {
      setErrors(validation);
      return;
    }

    setErrors({});
    setSubmitState({ kind: 'sending' });

    try {
      const res = await submitRequest(selectedRole!, draft);
      if (res.status === 'sent') {
        setSubmitState({ kind: 'sent', message: res.message });
      } else if (res.status === 'unavailable') {
        setSubmitState({ kind: 'unavailable', message: res.message });
      } else {
        setSubmitState({
          kind: 'error',
          message: res.message || LANDING_CONTACT_COPY.shared.unconfirmed,
        });
      }
    } catch {
      setSubmitState({
        kind: 'error',
        message: LANDING_CONTACT_COPY.shared.unconfirmed,
      });
    }
  };

  const leftPageContent = (
    <div className="nv-book-left-inner">
      <span className="nv-book-eyebrow">{eyebrowLabel}</span>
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
      <p className="nv-book-trust-line">{LANDING_DISCLOSURE_COPY.trustStatement}</p>
      <p className="nv-book-service-line">{LANDING_DISCLOSURE_COPY.serviceStatement}</p>
    </div>
  );

  const rightPageForm = (
    <form className="nv-book-form" noValidate onSubmit={handleSubmit}>
      <div className="nv-book-field-group">
        <span className="nv-book-label" id={`${nameId}-role-label`}>
          {LANDING_CONTACT_COPY.shared.roleLabel}
        </span>
        <div
          className="nv-book-role-toggle"
          role="radiogroup"
          aria-labelledby={`${nameId}-role-label`}
          aria-describedby={errors.role ? roleErrorId : undefined}
        >
          <button
            ref={founderRoleRef}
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
          id={nameId}
          name="name"
          type="text"
          autoComplete="name"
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
          id={contactId}
          name="contact"
          type="text"
          inputMode="email"
          autoComplete="email"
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

      <div className="nv-book-field-group">
        <label className="nv-book-label" htmlFor={messageId}>
          {roleCopy.messageLabel}
        </label>
        <textarea
          id={messageId}
          name="message"
          rows={2}
          tabIndex={tabVal}
          value={draft.message}
          placeholder={roleCopy.messagePlaceholder}
          aria-describedby={helperId}
          className="nv-book-textarea"
          onChange={(e) => onChangeDraft({ message: e.target.value })}
        />
        <p id={helperId} className="nv-book-helper">
          {LANDING_CONTACT_COPY.shared.helperText}
        </p>
      </div>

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
        <p className="nv-book-notice">{LANDING_CONTACT_COPY.shared.contactNotice}</p>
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

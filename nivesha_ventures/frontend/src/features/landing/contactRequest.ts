import { LANDING_CONTACT_COPY, type VisitorRole } from './landingContent';

export interface ContactDraft {
  name: string;
  contact: string;
  message: string;
}

export interface ContactValidationErrors {
  role?: string;
  name?: string;
  contact?: string;
}

export interface ContactSubmissionResult {
  status: 'sent' | 'unavailable' | 'error';
  message: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_ALLOWED_PATTERN = /^[+\d()\s-]{7,20}$/;

export function isValidEmailOrPhone(raw: string): boolean {
  const value = raw.trim();
  if (!value) return false;
  if (value.includes('@')) {
    return EMAIL_PATTERN.test(value);
  }
  if (!PHONE_ALLOWED_PATTERN.test(value)) return false;
  const digitCount = value.replace(/\D/g, '').length;
  return digitCount >= 7 && digitCount <= 15;
}

export function validateContactRequest(
  role: VisitorRole | null,
  draft: ContactDraft
): ContactValidationErrors {
  const errors: ContactValidationErrors = {};
  if (!role) {
    errors.role = LANDING_CONTACT_COPY.shared.missingRole;
  }
  if (!draft.name.trim()) {
    errors.name = LANDING_CONTACT_COPY.shared.missingName;
  }
  if (!isValidEmailOrPhone(draft.contact)) {
    errors.contact = LANDING_CONTACT_COPY.shared.invalidContact;
  }
  return errors;
}

/**
 * Clean frontend integration boundary for landing-page conversation requests.
 * There is no approved public enquiry API endpoint in backend/ or shared/api.ts yet.
 */
export async function submitRequest(
  _role: VisitorRole,
  _draft: ContactDraft
): Promise<ContactSubmissionResult> {
  return {
    status: 'unavailable',
    message: LANDING_CONTACT_COPY.shared.endpointUnavailable,
  };
}

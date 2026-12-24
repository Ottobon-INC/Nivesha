import { LANDING_CONTACT_COPY, type VisitorRole } from './landingContent';

export const ENQUIRY_ENDPOINT: string | null = null;

export interface EnquiryPayload {
  role: 'FOUNDER' | 'INVESTOR';
  name: string;
  contact: string;
  contactType: 'email' | 'phone';
  founder?: {
    description: string;
    capitalRange: string;
    timeline: string;
  };
  investor?: {
    industries: string[];
    preferences?: string;
  };
  source: 'landing';
  clientSubmittedAt: string;
}

export interface ContactDraft {
  name: string;
  contact: string;
  founderDescription: string;
  founderCapitalRange: string;
  founderTimeline: string;
  investorIndustries: string[];
  investorPreferences: string;
  website: string;
}

export const EMPTY_CONTACT_DRAFT: ContactDraft = {
  name: '',
  contact: '',
  founderDescription: '',
  founderCapitalRange: '',
  founderTimeline: '',
  investorIndustries: [],
  investorPreferences: '',
  website: '',
};

export interface ContactValidationErrors {
  role?: string;
  name?: string;
  contact?: string;
  founderDescription?: string;
  founderCapitalRange?: string;
  founderTimeline?: string;
  investorIndustries?: string;
  investorPreferences?: string;
}

export type SubmitEnquiryResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'unavailable' | 'error' };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_ALLOWED_PATTERN = /^[+\d()\s-]{7,20}$/;

export function getContactType(raw: string): 'email' | 'phone' | null {
  const value = raw.trim();
  if (!value) return null;
  if (value.includes('@')) {
    return EMAIL_PATTERN.test(value) ? 'email' : null;
  }
  if (!PHONE_ALLOWED_PATTERN.test(value)) return null;
  const digitCount = value.replace(/\D/g, '').length;
  return digitCount >= 7 && digitCount <= 15 ? 'phone' : null;
}

export function isValidEmailOrPhone(raw: string): boolean {
  return getContactType(raw) !== null;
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

  if (role === 'FOUNDER') {
    const desc = draft.founderDescription.trim();
    if (desc.length < 10) {
      errors.founderDescription = LANDING_CONTACT_COPY.shared.invalidDescription;
    } else if (desc.length > 500) {
      errors.founderDescription = LANDING_CONTACT_COPY.shared.descriptionTooLong;
    }
    if (!draft.founderCapitalRange) {
      errors.founderCapitalRange = LANDING_CONTACT_COPY.shared.missingCapitalRange;
    }
    if (!draft.founderTimeline) {
      errors.founderTimeline = LANDING_CONTACT_COPY.shared.missingTimeline;
    }
  } else if (role === 'INVESTOR') {
    if (draft.investorIndustries.length === 0) {
      errors.investorIndustries = LANDING_CONTACT_COPY.shared.missingIndustries;
    }
    if (draft.investorPreferences.trim().length > 500) {
      errors.investorPreferences = LANDING_CONTACT_COPY.shared.preferencesTooLong;
    }
  }

  return errors;
}

export function buildEnquiryPayload(
  role: VisitorRole,
  draft: ContactDraft
): EnquiryPayload {
  const contactType = getContactType(draft.contact) ?? 'email';
  const payload: EnquiryPayload = {
    role,
    name: draft.name.trim(),
    contact: draft.contact.trim(),
    contactType,
    source: 'landing',
    clientSubmittedAt: new Date().toISOString(),
  };

  if (role === 'FOUNDER') {
    payload.founder = {
      description: draft.founderDescription.trim(),
      capitalRange: draft.founderCapitalRange,
      timeline: draft.founderTimeline,
    };
  } else {
    const prefs = draft.investorPreferences.trim();
    payload.investor = {
      industries: [...draft.investorIndustries],
      ...(prefs ? { preferences: prefs } : {}),
    };
  }

  return payload;
}

/**
 * Clean frontend submission boundary for landing-page enquiries.
 * Performs no network request while ENQUIRY_ENDPOINT is null.
 */
export async function submitRequest(
  payload: EnquiryPayload
): Promise<SubmitEnquiryResult> {
  if (ENQUIRY_ENDPOINT === null) {
    return { ok: false, reason: 'unavailable' };
  }

  try {
    const response = await fetch(ENQUIRY_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (response.status !== 200 && response.status !== 201) {
      return { ok: false, reason: 'error' };
    }
    const body: unknown = await response.json();
    if (
      body !== null &&
      typeof body === 'object' &&
      'id' in body &&
      (typeof (body as { id: unknown }).id === 'string' ||
        typeof (body as { id: unknown }).id === 'number') &&
      String((body as { id: string | number }).id).trim().length > 0
    ) {
      return { ok: true, id: String((body as { id: string | number }).id).trim() };
    }
    return { ok: false, reason: 'error' };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

import type { EnquiryRow, FounderEnquiry, FounderEnquiryStatus, InvestorEnquiry, InvestorEnquiryStatus } from '../types/admin';

/** The server keeps founder and investor enquiries in one list. These functions turn a row into what each screen shows. */

const FOUNDER_STATUS = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  MEETING_PLANNED: 'Meeting Scheduled',
  CONVERTED: 'Venture Created',
  CLOSED: 'Closed',
} as const satisfies Record<EnquiryRow['status'], FounderEnquiryStatus>;
const INVESTOR_STATUS: Record<EnquiryRow['status'], InvestorEnquiryStatus> = {
  ...FOUNDER_STATUS,
  CONVERTED: 'Profile Configured',
};
export const FOUNDER_STATUS_OPTIONS = Object.values(FOUNDER_STATUS);

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const amount = (value: unknown) => (typeof value === 'number' ? value : null);

export const toFounderEnquiry = (row: EnquiryRow): FounderEnquiry => ({
  id: row.id,
  founderName: row.name,
  ventureName: text(row.details.ventureName),
  category: text(row.details.category),
  phone: row.phone ?? '',
  email: row.email ?? '',
  location: text(row.details.location),
  // The landing page form asks for the amount and the timing; our team's own form does not
  briefSummary: [
    text(row.details.description),
    text(row.details.capitalRange) && `Needs ${text(row.details.capitalRange)}.`,
    text(row.details.timeline) && `When: ${text(row.details.timeline)}.`,
  ]
    .filter(Boolean)
    .join(' '),
  receivedDate: row.createdAt,
  status: FOUNDER_STATUS[row.status],
  internalNotes: row.internalNotes ?? '',
  associatedVentureId: row.ventureId,
});

export const toInvestorEnquiry = (row: EnquiryRow): InvestorEnquiry => ({
  id: row.id,
  fullName: row.name,
  mobileNumber: row.phone ?? '',
  email: row.email ?? '',
  background: text(row.details.background),
  preferredIndustries: Array.isArray(row.details.industries) ? row.details.industries.map(String) : [],
  investmentRangeMin: amount(row.details.rangeMin),
  investmentRangeMax: amount(row.details.rangeMax),
  preferredArrangement: text(row.details.arrangement),
  optionalRequirements: text(row.details.preferences) || undefined,
  contactConsent: row.consentAt !== null,
  enquiryDate: row.createdAt,
  status: INVESTOR_STATUS[row.status],
  linkedInvestorId: row.investorId,
  internalNotes: row.internalNotes ?? '',
});

export const founderStatusCode = (label: FounderEnquiryStatus) =>
  (Object.keys(FOUNDER_STATUS) as Array<EnquiryRow['status']>).find((code) => FOUNDER_STATUS[code] === label)!;

export type NewEnquiry = Pick<EnquiryRow, 'role' | 'name' | 'details'> & {
  email?: string;
  phone?: string;
  consentText?: string;
  internalNotes?: string;
};

export type NewFounderEnquiry = Omit<FounderEnquiry, 'id' | 'receivedDate' | 'status' | 'associatedVentureId'>;
export type NewInvestorEnquiry = Omit<InvestorEnquiry, 'id' | 'enquiryDate' | 'status' | 'linkedInvestorId'>;

export const fromFounderForm = (e: NewFounderEnquiry): NewEnquiry => ({
  role: 'FOUNDER',
  name: e.founderName,
  email: e.email || undefined,
  phone: e.phone || undefined,
  details: { ventureName: e.ventureName, category: e.category, location: e.location, description: e.briefSummary },
  internalNotes: e.internalNotes || undefined,
});

export const fromInvestorForm = (e: NewInvestorEnquiry): NewEnquiry => ({
  role: 'INVESTOR',
  name: e.fullName,
  email: e.email || undefined,
  phone: e.mobileNumber || undefined,
  details: {
    background: e.background,
    industries: e.preferredIndustries,
    rangeMin: e.investmentRangeMin,
    rangeMax: e.investmentRangeMax,
    arrangement: e.preferredArrangement,
    preferences: e.optionalRequirements,
  },
  consentText: e.contactConsent ? 'Told our team that we may contact them (recorded by the admin).' : undefined,
  internalNotes: e.internalNotes || undefined,
});

export type AdminNavKey =
  | 'overview'
  | 'accounts'
  | 'founder-enquiries'
  | 'investor-enquiries'
  | 'ventures'
  | 'templates'
  | 'review-publish'
  | 'connections'
  | 'meetings';

/** One founder or investor account. */
export interface AccountSummary {
  id: string;
  full_name: string;
  email: string;
  role: 'FOUNDER' | 'INVESTOR';
  firm_or_company?: string | null;
  created_at: string;
  ventures: Array<{ id: string; company_name: string; verification_status: string }>;
  preferences_saved: boolean;
}

export type VentureWorkspaceTab =
  | 'overview'
  | 'information'
  | 'documents'
  | 'diligence'
  | 'investment'
  | 'engagement'
  | 'activity';

/** One enquiry as the server keeps it. */
export interface EnquiryRow {
  id: string;
  role: 'FOUNDER' | 'INVESTOR';
  source: 'LANDING' | 'ADMIN';
  name: string;
  email: string | null;
  phone: string | null;
  details: Record<string, unknown>;
  consentAt: string | null;
  status: 'NEW' | 'CONTACTED' | 'MEETING_PLANNED' | 'CONVERTED' | 'CLOSED';
  internalNotes: string | null;
  ventureId: string | null;
  investorId: string | null;
  createdAt: string;
}

export type FounderEnquiryStatus =
  | 'New'
  | 'Contacted'
  | 'Meeting Scheduled'
  | 'Venture Created'
  | 'Closed';

export interface FounderEnquiry {
  id: string;
  founderName: string;
  ventureName: string;
  category: string;
  phone: string;
  email: string;
  location: string;
  briefSummary: string;
  receivedDate: string;
  status: FounderEnquiryStatus;
  internalNotes?: string;
  associatedVentureId?: string | null;
}

export type InvestorEnquiryStatus = 'New' | 'Contacted' | 'Meeting Scheduled' | 'Profile Configured' | 'Closed';

export interface InvestorEnquiry {
  id: string;
  fullName: string;
  mobileNumber: string;
  email: string;
  background: string;
  preferredIndustries: string[];
  investmentRangeMin: number | null;
  investmentRangeMax: number | null;
  preferredArrangement: string;
  optionalRequirements?: string;
  contactConsent: boolean;
  enquiryDate: string;
  status: InvestorEnquiryStatus;
  linkedInvestorId?: string | null;
  internalNotes?: string;
}

export type SourceMaterialType =
  | 'PASTE_TEXT'
  | 'TRANSCRIPT'
  | 'TXT'
  | 'DOCX'
  | 'PDF'
  | 'PPTX'
  | 'AUDIO'
  | 'SUPPORTING_DOC';

export type SourceConfidentialityLevel =
  | 'INTERNAL_ADMIN'
  | 'FOUNDER_PRIVATE'
  | 'INVESTOR_POST_CONSENT'
  | 'INVESTOR_PRE_CONSENT';

export interface VentureSourceMaterial {
  id: string;
  ventureId: string;
  fileName: string;
  fileType: SourceMaterialType;
  uploadDate: string;
  uploadedBy: string;
  processingStatus: 'Uploaded' | 'Extracted' | 'Failed' | 'Parsed Locally';
  confidentialityLevel: SourceConfidentialityLevel;
  version: number;
  rawText: string;
  sizeBytes?: number;
  templateId?: string;
  templateVersion?: number;
}

export type InfoClassification =
  | 'Founder Declared'
  | 'Evidence Supported'
  | 'Independently Verified'
  | 'Projection'
  | 'Missing'
  | 'Conflicting';

export type DraftFieldReviewStatus =
  | 'Draft'
  | 'Proposed Change'
  | 'Approved'
  | 'Clarification Requested'
  | 'Rejected';

export interface ExtractedFieldDraft {
  id: string;
  ventureId: string;
  discoveryArea: number;
  discoveryLabel: string;
  fieldKey: string;
  fieldLabel: string;
  canonicalPath: string;
  extractedValue: string;
  publishedValue: string;
  humanAnswerSummary?: string;
  sourceId: string;
  sourceReference: string;
  sourceQuote: string;
  pageOrTimestamp?: string;
  financialPeriod?: string;
  currency?: string;
  unit?: string;
  historicalOrProjected?: 'Historical' | 'Projected' | 'Proposed Terms' | 'Not Applicable';
  verificationStatus?: 'Founder Declared' | 'Evidence Supported' | 'Independently Verified' | 'Under Review';
  confidentialityLevel?: SourceConfidentialityLevel;
  classification: InfoClassification;
  reviewStatus: DraftFieldReviewStatus;
  conflictDetected?: boolean;
  conflictReason?: string;
  reviewerReason?: string;
  updatedAt: string;
  templateId?: string;
  templateVersion?: number;
  questionId?: string;
  previousApprovedValue?: string;
  ventureMismatchDetected?: boolean;
}

export interface TemplateQuestionAnswerRecord {
  questionId: string;
  questionNumber: number;
  questionScope: 'COMMON' | 'INDUSTRY_SPECIFIC';
  questionTitle: string;
  questionText: string;
  templateId: string;
  templateVersion: number;
  approvedAnswer: string;
  previousApprovedValue?: string;
  canonicalFieldPaths: string[];
  structuredFields: Array<{
    path: string;
    label: string;
    value: string;
    financialPeriod?: string;
    historicalOrProjected?: 'Historical' | 'Projected' | 'Proposed Terms' | 'Not Applicable';
  }>;
  verificationStatus:
    | 'Founder Declared'
    | 'Evidence Supported'
    | 'Independently Verified'
    | 'Pending Verification';
  confidentialityLevel:
    | 'INVESTOR_PRE_CONSENT'
    | 'INVESTOR_POST_CONSENT'
    | 'FOUNDER_PRIVATE'
    | 'INTERNAL_ADMIN';
  sourceCitations: Array<{
    sourceId: string;
    sourceReference: string;
    quote: string;
    pageOrTimestamp?: string;
  }>;
  coverageStatus: 'Answered' | 'Partially Answered' | 'Missing' | 'Needs Clarification' | 'Pending Review';
  lastUpdatedAt?: string;
}

export interface ExtractionSessionRecord {
  id: string;
  ventureId: string;
  ventureName: string;
  industry: string;
  templateId: string;
  templateVersion: number;
  sourceId: string;
  sourceName: string;
  extractedAt: string;
  extractedFieldCount: number;
  mismatchWarning?: string | null;
  preservedApprovedCount: number;
}

export type CorrectionRequestStatus =
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'CLARIFICATION_REQUIRED'
  | 'APPROVED_AND_APPLIED'
  | 'REJECTED';

export type CorrectionRequestDecisionAction =
  | 'APPROVE_AND_APPLY'
  | 'REQUEST_CLARIFICATION'
  | 'REJECT';

export interface CorrectionRequestRecord {
  id: string;
  ventureId: string;
  ventureName: string;
  industry: string;
  ventureVersionAtSubmit: number;
  founderId: string;
  founderName: string;
  questionId: string;
  questionTitle: string;
  fieldPath: string;
  currentApprovedValue: string;
  proposedValue: string;
  reason: string;
  founderReply?: string;
  supportingReference?: string;
  status: CorrectionRequestStatus;
  adminNote?: string;
  appliedFinalValue?: string;
  appliedInVersion?: number;
  /** What our team changed in the venture since the founder asked. Empty for the founder. */
  changedFields: Array<{ field: string; before: string; now: string; asked: boolean }>;
  createdAt: string;
  updatedAt: string;
}

export type DiligenceItemStatus =
  | 'Not Started'
  | 'Pending Evidence'
  | 'Under Review'
  | 'Verified'
  | 'Discrepancy Identified'
  | 'Not Applicable';

export type OverallDiligenceStatus =
  | 'Not Started'
  | 'In Progress'
  | 'Awaiting Clarification'
  | 'Ready for Reviewer Decision'
  | 'Review Completed'
  | 'On Hold';

export type DiligenceVisibility = 'Pre-Consent' | 'Post-Consent' | 'Internal Only';

export interface DueDiligenceItem {
  id: string;
  requirement: string;
  group:
    | 'Common'
    | 'Film Production'
    | 'Manufacturing'
    | 'Real Estate'
    | 'Technology Startup'
    | 'Logistics'
    | 'Healthcare'
    | 'Hospitality'
    | 'General Enterprise'
    | 'Arrangement';
  pillarKey: string;
  founderClaim: string;
  supportingEvidence: string;
  reviewerFinding: string;
  verificationStatus: DiligenceItemStatus;
  notApplicableReason?: string;
  missingInformation: string;
  riskOrDiscrepancy: string;
  reviewer: string;
  lastReviewedDate: string;
  investorVisibility: DiligenceVisibility;
}

export interface DiscoveryMeetingRecord {
  id: string;
  meetingKind: 'DISCOVERY' | 'FOLLOW_UP';
  ventureId?: string | null;
  ventureName: string;
  founderName: string;
  participants: string;
  purpose: string;
  scheduledAt: string;
  status: 'Scheduled' | 'Completed' | 'Cancelled';
  notes: string;
  meetingLink?: string;
  attachedSourceId?: string | null;
}

export interface AdminActivityEvent {
  id: string;
  ventureId: string;
  timestamp: string;
  actor: string;
  actorRole: 'REVIEWER' | 'FOUNDER' | 'INVESTOR' | 'COPILOT' | 'SYSTEM';
  eventType:
    | 'VENTURE_CREATED'
    | 'SOURCE_UPLOADED'
    | 'COPILOT_EXTRACTION'
    | 'PROPOSED_CHANGE'
    | 'ADMIN_CORRECTION'
    | 'DILIGENCE_FINDING'
    | 'REVIEW_DECISION'
    | 'PUBLISHED'
    | 'ENGAGEMENT_CHANGE'
    | 'MEETING_UPDATE';
  summary: string;
}

export interface CopilotCitation {
  sourceLabel: string;
  excerpt: string;
}

export interface AdminCopilotMessage {
  id: string;
  role: 'admin' | 'copilot';
  content: string;
  timestamp: string;
  ventureId?: string | null;
  citations?: CopilotCitation[];
  missingInfoFlags?: string[];
  groundingLabels?: string[];
  extractedDraftCount?: number;
}

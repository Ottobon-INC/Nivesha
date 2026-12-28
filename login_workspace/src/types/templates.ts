export type TemplateMeetingStage =
  | 'Comprehensive Meeting (V2)'
  | 'Full 40-Question Assessment'
  | 'First Meeting'
  | 'Second Meeting';

export type TemplateIndustry =
  | 'Film Production'
  | 'Manufacturing'
  | 'Real Estate'
  | 'Technology Startups'
  | 'Construction & Building Development'
  | 'General Enterprise';

export type TemplateVisibility =
  | 'INTERNAL_ADMIN'
  | 'FOUNDER_PRIVATE'
  | 'INVESTOR_PRE_CONSENT'
  | 'INVESTOR_POST_CONSENT';

export type QuestionCoverageStatus =
  | 'Answered'
  | 'Partially Answered'
  | 'Not Answered'
  | 'Needs Clarification'
  | 'Not Applicable';

export type ConditionalArrangementGroup =
  | 'ALL'
  | 'EQUITY'
  | 'DEBT'
  | 'SECURED_DEBT'
  | 'PROFIT_REV_SHARE'
  | 'BUYOUT_PROJECT';

export interface TemplateQuestion {
  templateId: string;
  templateVersion: number;
  questionId: string;
  questionNumber?: number;
  questionScope?: 'COMMON' | 'INDUSTRY_SPECIFIC';
  sectionLabel?: string;
  questionTitle?: string;
  questionText: string;
  expectedDataPoints: string[];
  canonicalFieldPaths: string[];
  applicableIndustry: string;
  applicableArrangement: ConditionalArrangementGroup;
  suggestedEvidence: string[];
  defaultVisibility: TemplateVisibility;
  isConditional?: boolean;
  enabled?: boolean;
}

export interface ResearchReference {
  title: string;
  organization: string;
  url: string;
  applicabilityNote: string;
}

export interface MeetingTemplate {
  id: string;
  version: number;
  name: string;
  applicableIndustry: TemplateIndustry | string;
  meetingStage: TemplateMeetingStage;
  suggestedDuration: string;
  description: string;
  guardrails: string[];
  researchReferences: ResearchReference[];
  supportingDocuments: string[];
  questions: TemplateQuestion[];
  conditionalQuestions?: TemplateQuestion[];
}

export interface VentureTemplateSession {
  id: string;
  ventureId: string;
  templateId: string;
  templateVersion: number;
  templateName: string;
  meetingStage: TemplateMeetingStage;
  startedAt: string;
  questionStates: Record<string, QuestionCoverageStatus>;
  transcriptSourceId?: string | null;
}

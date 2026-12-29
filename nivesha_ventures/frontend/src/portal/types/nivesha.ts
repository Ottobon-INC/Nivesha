export type UserRole = 'INVESTOR' | 'FOUNDER' | 'REVIEWER';

export type VerificationStatus =
  | 'VERIFIED'
  | 'PARTIALLY_VERIFIED'
  | 'UNDER_REVIEW'
  | 'DRAFT';

export type ConnectionStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'CONNECTED'
  | 'DECLINED';

export type AppointmentStatus =
  | 'REQUESTED'
  | 'CONFIRMED_SIMULATED'
  | 'DECLINED';

export type MatchOutcome =
  | 'POTENTIALLY_SUITABLE'
  | 'UNSUITABLE'
  | 'NEEDS_MORE_INFORMATION';

export type ReviewStage =
  | 'DRAFT'
  | 'AWAITING_REVIEW'
  | 'APPROVED_FOR_FACILITATION'
  | 'APPOINTMENT_REQUESTED'
  | 'APPOINTMENT_SCHEDULED'
  | 'CLOSED';

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  firm_or_company?: string | null;
  title?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  created_at: string;
}

export interface FounderProfile {
  id: string;
  founder_id: string;
  full_name?: string | null;
  email?: string | null;
  title?: string | null;
  firm_or_company?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  role_archetype?: string | null;
  experience_years?: string | null;
  core_expertise: string[];
  continuity_backup_plan?: string | null;
  past_resilience_verified: boolean;
  three_year_goal?: string | null;
  biggest_bottleneck?: string | null;
  investor_involvement_pref?: string | null;
  update_cadence?: string | null;
  ai_summary?: string | null;
  raw_discovery_answers: Record<string, unknown>;
}

export interface MoneyINRField {
  status?: string;
  value?: number | string | null;
  na_reason?: string | null;
  confidentiality?: string;
}

export interface TractionMetric {
  label: string;
  value: string;
  period?: string | null;
  status: string;
}

export interface CalculatedMetricItem {
  status: string;
  value: string | null;
  unit: string;
  formula_version?: string;
  measurement_period?: string;
  assumptions?: string[];
  source_inputs?: string[];
  confidentiality?: string;
}

export interface CalculatedMetricsEnvelope {
  schema_version?: string;
  generated_at?: string;
  metrics: Record<string, CalculatedMetricItem>;
}

export interface VentureDetail {
  id: string;
  /** Null until the viewer may know who the founder is. */
  founder_id: string | null;
  founder_name: string;
  founder_title?: string | null;
  /** False when the backend withheld the founder's name (connection not approved yet). */
  founder_identity_visible?: boolean;
  company_name: string;
  tag_line: string;
  business_context: string;
  sector: string;
  location: string;
  stage: string;
  capital_target: number;
  ticket_min?: number | null;
  ticket_max?: number | null;
  currency: string;
  capital_structures: string[];
  verification_status: VerificationStatus;
  traction_metrics: TractionMetric[];
  created_at: string;
  connection_status?: ConnectionStatus | null;
  connection_id?: string | null;
  hero_image_url?: string | null;
  gallery_urls?: string[];
  proposed_arrangement: string;
  arrangement_details: Record<string, any>;
  operating_track_record: Record<string, any>;
  growth_plan: Record<string, any>;
  continuity_plan: Record<string, any>;
  due_diligence_findings: Record<string, any>;
  missing_information: string[];
  venture_story: Record<string, any>;
  pitch_deck_url?: string | null;
  video_url?: string | null;
  diligence_brief: Record<string, any>;
  custom_answers: Record<string, any>;
  calculated_metrics?: CalculatedMetricsEnvelope;
  version: number;
}

export interface Connection {
  id: string;
  venture_id: string;
  company_name: string;
  investor_id: string;
  investor_name: string;
  investor_firm?: string | null;
  status: ConnectionStatus;
  requested_by: UserRole;
  investor_consent: boolean;
  founder_consent: boolean;
  reviewer_approved: boolean;
  request_note?: string | null;
  created_at: string;
  connected_at?: string | null;
}

export interface Message {
  id: string;
  connection_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: UserRole;
  recipient_id: string;
  content: string;
  is_read: boolean;
  timestamp: string;
}

export interface AppointmentRequest {
  id: string;
  match_case_id?: string | null;
  venture_id: string;
  venture_name?: string | null;
  investor_id: string;
  investor_name?: string | null;
  investor_firm?: string | null;
  founder_id: string | null;
  founder_name?: string | null;
  requested_by: UserRole;
  meeting_purpose: string;
  sharing_scope: string;
  preferred_times: string[];
  status: AppointmentStatus;
  notes?: string | null;
  created_at: string;
}

export interface MatchCase {
  id: string;
  venture_id: string;
  mandate_id: string;
  venture_name?: string | null;
  investor_name?: string | null;
  venture_version: number;
  mandate_version: number;
  outcome: MatchOutcome;
  compatibility_reasons: string[];
  mandatory_mismatches: string[];
  trade_offs: string[];
  missing_information: string[];
  rule_results: Array<{
    rule: string;
    dimension: string;
    result: string;
    reason: string;
    is_mandatory?: boolean;
  }>;
  review_stage: ReviewStage;
  created_at: string;
  updated_at: string;
}

export interface InvestorMandate {
  id: string;
  investor_id: string;
  firm_name: string;
  target_sectors: string[];
  target_stages: string[];
  locations: string[];
  ticket_min?: number | null;
  ticket_max?: number | null;
  currency: string;
  acceptable_structures: string[];
  thesis_summary?: string | null;
  preferences?: Record<string, unknown>;
  accepted_arrangements: string[];
  time_horizon: string;
  desired_involvement: string;
  willing_to_follow_up: string;
  mandatory_sectors: string[];
  mandatory_arrangements: string[];
  flexible_preferences?: Record<string, unknown>;
  version: number;
}

export interface InvestorProfile {
  id: string;
  investor_id: string;
  full_name?: string | null;
  email?: string | null;
  title?: string | null;
  firm_or_company?: string | null;
  bio?: string | null;
  investor_type?: string | null;
  investing_capacity_type?: string | null;
  experience_level?: string | null;
  risk_tolerance_level?: string | null;
  onboarding_completed?: boolean;
  ai_summary?: string | null;
}

export interface RecommendedVentureMatch {
  venture_id: string;
  company_name: string;
  sector: string;
  location: string;
  capital_target: number;
  proposed_arrangement: string;
  hero_image_url?: string | null;
  match_score: number;
  outcome: MatchOutcome;
  recommendation_reasons: string[];
}

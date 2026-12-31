-- ====================================================================
-- NIVESHA VENTURES: CREATE ALL TABLES (Supabase / PostgreSQL)
-- Generated directly from backend/app/models/models.py, so it matches
-- exactly what the FastAPI backend expects.
--
-- How to run: Supabase Dashboard -> SQL Editor -> New query -> paste all -> Run.
-- Run ONCE on an empty database. It runs as one transaction: if any
-- statement fails, nothing is created and you can fix and re-run.
--
-- Creates: 6 status types, 10 tables, 16 indexes, then locks the
-- tables away from Supabase's public REST API (row level security).
-- No demo data is inserted here; the backend seeds it on first start.
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- PART 1: status types, tables and indexes
-- --------------------------------------------------------------------

CREATE TYPE userrole AS ENUM ('INVESTOR', 'FOUNDER', 'REVIEWER');

CREATE TYPE verificationstatus AS ENUM ('VERIFIED', 'PARTIALLY_VERIFIED', 'UNDER_REVIEW', 'DRAFT');

CREATE TYPE matchoutcome AS ENUM ('POTENTIALLY_SUITABLE', 'UNSUITABLE', 'NEEDS_MORE_INFORMATION');

CREATE TYPE reviewstage AS ENUM ('DRAFT', 'AWAITING_REVIEW', 'APPROVED_FOR_FACILITATION', 'APPOINTMENT_REQUESTED', 'APPOINTMENT_SCHEDULED', 'CLOSED');

CREATE TYPE appointmentstatus AS ENUM ('REQUESTED', 'CONFIRMED_SIMULATED', 'DECLINED');

CREATE TYPE connectionstatus AS ENUM ('REQUESTED', 'APPROVED', 'CONNECTED', 'DECLINED');

CREATE TABLE users (
	id VARCHAR(36) NOT NULL, 
	email VARCHAR(128) NOT NULL, 
	password_hash VARCHAR(256) NOT NULL, 
	full_name VARCHAR(128) NOT NULL, 
	role userrole NOT NULL, 
	firm_or_company VARCHAR(128), 
	title VARCHAR(128), 
	bio TEXT, 
	avatar_url VARCHAR(256), 
	created_at TIMESTAMP WITHOUT TIME ZONE, 
	PRIMARY KEY (id)
);

CREATE UNIQUE INDEX ix_users_email ON users (email);

CREATE TABLE onboarding_questions (
	id VARCHAR(36) NOT NULL, 
	section VARCHAR(64) NOT NULL, 
	stage VARCHAR(32) NOT NULL, 
	category VARCHAR(32) NOT NULL, 
	ui_control_type VARCHAR(32) NOT NULL, 
	is_v1_essential BOOLEAN NOT NULL, 
	question_key VARCHAR(64) NOT NULL, 
	label VARCHAR(256) NOT NULL, 
	description TEXT, 
	question_type VARCHAR(32) NOT NULL, 
	options JSON, 
	placeholder VARCHAR(128), 
	is_mandatory BOOLEAN NOT NULL, 
	"order" INTEGER NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (question_key)
);

CREATE TABLE ventures (
	id VARCHAR(36) NOT NULL, 
	founder_id VARCHAR(36) NOT NULL, 
	company_name VARCHAR(128) NOT NULL, 
	tag_line VARCHAR(256) NOT NULL, 
	business_context TEXT NOT NULL, 
	sector VARCHAR(64) NOT NULL, 
	location VARCHAR(64) NOT NULL, 
	stage VARCHAR(64) NOT NULL, 
	capital_target FLOAT NOT NULL, 
	ticket_min FLOAT, 
	ticket_max FLOAT, 
	currency VARCHAR(8) NOT NULL, 
	capital_structures JSON NOT NULL, 
	pitch_deck_url VARCHAR(256), 
	video_url VARCHAR(256), 
	hero_image_url VARCHAR(512), 
	gallery_urls JSON NOT NULL, 
	verification_status verificationstatus NOT NULL, 
	traction_metrics JSON NOT NULL, 
	diligence_brief JSON NOT NULL, 
	custom_answers JSON NOT NULL, 
	proposed_arrangement VARCHAR(64) NOT NULL, 
	arrangement_details JSON NOT NULL, 
	operating_track_record JSON NOT NULL, 
	growth_plan JSON NOT NULL, 
	continuity_plan JSON NOT NULL, 
	due_diligence_findings JSON NOT NULL, 
	missing_information JSON NOT NULL, 
	venture_story JSON NOT NULL, 
	version INTEGER NOT NULL, 
	created_at TIMESTAMP WITHOUT TIME ZONE, 
	updated_at TIMESTAMP WITHOUT TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(founder_id) REFERENCES users (id)
);

CREATE INDEX ix_ventures_founder_id ON ventures (founder_id);

CREATE TABLE investor_mandates (
	id VARCHAR(36) NOT NULL, 
	investor_id VARCHAR(36) NOT NULL, 
	firm_name VARCHAR(128) NOT NULL, 
	target_sectors JSON NOT NULL, 
	target_stages JSON NOT NULL, 
	locations JSON NOT NULL, 
	ticket_min FLOAT, 
	ticket_max FLOAT, 
	currency VARCHAR(8) NOT NULL, 
	acceptable_structures JSON NOT NULL, 
	thesis_summary TEXT, 
	preferences JSON NOT NULL, 
	accepted_arrangements JSON NOT NULL, 
	time_horizon VARCHAR(64) NOT NULL, 
	desired_involvement VARCHAR(64) NOT NULL, 
	willing_to_follow_up VARCHAR(64) NOT NULL, 
	mandatory_sectors JSON NOT NULL, 
	mandatory_arrangements JSON NOT NULL, 
	flexible_preferences JSON NOT NULL, 
	version INTEGER NOT NULL, 
	created_at TIMESTAMP WITHOUT TIME ZONE, 
	updated_at TIMESTAMP WITHOUT TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(investor_id) REFERENCES users (id)
);

CREATE UNIQUE INDEX ix_investor_mandates_investor_id ON investor_mandates (investor_id);

CREATE TABLE founder_profiles (
	id VARCHAR(36) NOT NULL, 
	founder_id VARCHAR(36) NOT NULL, 
	role_archetype VARCHAR(64), 
	experience_years VARCHAR(32), 
	core_expertise JSON NOT NULL, 
	continuity_backup_plan VARCHAR(64), 
	past_resilience_verified BOOLEAN NOT NULL, 
	three_year_goal VARCHAR(64), 
	biggest_bottleneck VARCHAR(64), 
	investor_involvement_pref VARCHAR(64), 
	update_cadence VARCHAR(64), 
	ai_summary TEXT, 
	raw_discovery_answers JSON NOT NULL, 
	created_at TIMESTAMP WITHOUT TIME ZONE, 
	updated_at TIMESTAMP WITHOUT TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(founder_id) REFERENCES users (id)
);

CREATE UNIQUE INDEX ix_founder_profiles_founder_id ON founder_profiles (founder_id);

CREATE TABLE investor_profiles (
	id VARCHAR(36) NOT NULL, 
	investor_id VARCHAR(36) NOT NULL, 
	investor_type VARCHAR(64), 
	investing_capacity_type VARCHAR(32), 
	professional_background JSON NOT NULL, 
	past_private_investments BOOLEAN, 
	experience_level VARCHAR(32), 
	prior_structures_used JSON NOT NULL, 
	evaluation_priorities JSON NOT NULL, 
	primary_objective VARCHAR(64), 
	risk_tolerance_level VARCHAR(64), 
	risk_clarifications JSON NOT NULL, 
	expected_evidence JSON NOT NULL, 
	onboarding_completed BOOLEAN NOT NULL, 
	ai_summary TEXT, 
	raw_discovery_answers JSON NOT NULL, 
	created_at TIMESTAMP WITHOUT TIME ZONE, 
	updated_at TIMESTAMP WITHOUT TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(investor_id) REFERENCES users (id)
);

CREATE UNIQUE INDEX ix_investor_profiles_investor_id ON investor_profiles (investor_id);

CREATE TABLE match_cases (
	id VARCHAR(36) NOT NULL, 
	venture_id VARCHAR(36) NOT NULL, 
	mandate_id VARCHAR(36) NOT NULL, 
	venture_version INTEGER NOT NULL, 
	mandate_version INTEGER NOT NULL, 
	outcome matchoutcome NOT NULL, 
	compatibility_reasons JSON NOT NULL, 
	mandatory_mismatches JSON NOT NULL, 
	trade_offs JSON NOT NULL, 
	missing_information JSON NOT NULL, 
	rule_results JSON NOT NULL, 
	review_stage reviewstage NOT NULL, 
	created_at TIMESTAMP WITHOUT TIME ZONE, 
	updated_at TIMESTAMP WITHOUT TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(venture_id) REFERENCES ventures (id), 
	FOREIGN KEY(mandate_id) REFERENCES investor_mandates (id)
);

CREATE INDEX ix_match_cases_venture_id ON match_cases (venture_id);

CREATE INDEX ix_match_cases_mandate_id ON match_cases (mandate_id);

CREATE TABLE connections (
	id VARCHAR(36) NOT NULL, 
	venture_id VARCHAR(36) NOT NULL, 
	investor_id VARCHAR(36) NOT NULL, 
	status connectionstatus NOT NULL, 
	requested_by userrole NOT NULL, 
	investor_consent BOOLEAN NOT NULL, 
	founder_consent BOOLEAN NOT NULL, 
	reviewer_approved BOOLEAN NOT NULL, 
	request_note TEXT, 
	created_at TIMESTAMP WITHOUT TIME ZONE, 
	connected_at TIMESTAMP WITHOUT TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(venture_id) REFERENCES ventures (id), 
	FOREIGN KEY(investor_id) REFERENCES users (id)
);

CREATE INDEX ix_connections_investor_id ON connections (investor_id);

CREATE INDEX ix_connections_venture_id ON connections (venture_id);

CREATE TABLE appointment_requests (
	id VARCHAR(36) NOT NULL, 
	match_case_id VARCHAR(36), 
	venture_id VARCHAR(36) NOT NULL, 
	investor_id VARCHAR(36) NOT NULL, 
	founder_id VARCHAR(36) NOT NULL, 
	requested_by userrole NOT NULL, 
	meeting_purpose VARCHAR(256) NOT NULL, 
	sharing_scope VARCHAR(256) NOT NULL, 
	preferred_times JSON NOT NULL, 
	status appointmentstatus NOT NULL, 
	notes TEXT, 
	created_at TIMESTAMP WITHOUT TIME ZONE, 
	updated_at TIMESTAMP WITHOUT TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(match_case_id) REFERENCES match_cases (id), 
	FOREIGN KEY(venture_id) REFERENCES ventures (id), 
	FOREIGN KEY(investor_id) REFERENCES users (id), 
	FOREIGN KEY(founder_id) REFERENCES users (id)
);

CREATE INDEX ix_appointment_requests_venture_id ON appointment_requests (venture_id);

CREATE INDEX ix_appointment_requests_founder_id ON appointment_requests (founder_id);

CREATE INDEX ix_appointment_requests_match_case_id ON appointment_requests (match_case_id);

CREATE INDEX ix_appointment_requests_investor_id ON appointment_requests (investor_id);

CREATE TABLE messages (
	id VARCHAR(36) NOT NULL, 
	connection_id VARCHAR(36) NOT NULL, 
	sender_id VARCHAR(36) NOT NULL, 
	recipient_id VARCHAR(36) NOT NULL, 
	content TEXT NOT NULL, 
	is_read BOOLEAN NOT NULL, 
	timestamp TIMESTAMP WITHOUT TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(connection_id) REFERENCES connections (id), 
	FOREIGN KEY(sender_id) REFERENCES users (id), 
	FOREIGN KEY(recipient_id) REFERENCES users (id)
);

CREATE INDEX ix_messages_connection_id ON messages (connection_id);

CREATE INDEX ix_messages_recipient_id ON messages (recipient_id);

CREATE INDEX ix_messages_sender_id ON messages (sender_id);

CREATE TABLE correction_requests (
	id VARCHAR(36) NOT NULL, 
	venture_id VARCHAR(36) NOT NULL, 
	founder_id VARCHAR(36) NOT NULL, 
	question_id VARCHAR(128) NOT NULL, 
	question_title VARCHAR(256) NOT NULL, 
	field_path VARCHAR(256) NOT NULL, 
	current_value TEXT, 
	proposed_value TEXT NOT NULL, 
	reason TEXT NOT NULL, 
	supporting_reference VARCHAR(512), 
	status VARCHAR(32) NOT NULL, 
	admin_note TEXT, 
	founder_reply TEXT, 
	decided_by VARCHAR(36), 
	decided_at TIMESTAMP WITHOUT TIME ZONE, 
	venture_version_at_submit INTEGER NOT NULL, 
	applied_value TEXT, 
	applied_in_version INTEGER, 
	history JSON NOT NULL, 
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(venture_id) REFERENCES ventures (id), 
	FOREIGN KEY(founder_id) REFERENCES users (id), 
	FOREIGN KEY(decided_by) REFERENCES users (id)
);

CREATE INDEX ix_correction_requests_founder_id ON correction_requests (founder_id);

CREATE INDEX ix_correction_requests_venture_id ON correction_requests (venture_id);

CREATE UNIQUE INDEX uq_correction_requests_open ON correction_requests (venture_id, question_id) WHERE status IN ('PENDING', 'UNDER_REVIEW', 'CLARIFICATION_REQUIRED');

CREATE TABLE enquiries (
	id VARCHAR(36) NOT NULL, 
	role VARCHAR(16) NOT NULL, 
	source VARCHAR(16) NOT NULL, 
	name VARCHAR(128) NOT NULL, 
	email VARCHAR(256), 
	phone VARCHAR(32), 
	details JSON NOT NULL, 
	consent_at TIMESTAMP WITHOUT TIME ZONE, 
	consent_text TEXT, 
	status VARCHAR(32) NOT NULL, 
	internal_notes TEXT, 
	handled_by VARCHAR(36), 
	venture_id VARCHAR(36), 
	investor_id VARCHAR(36), 
	history JSON NOT NULL, 
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(handled_by) REFERENCES users (id), 
	FOREIGN KEY(venture_id) REFERENCES ventures (id), 
	FOREIGN KEY(investor_id) REFERENCES users (id)
);

CREATE INDEX ix_enquiries_email ON enquiries (email);

CREATE INDEX ix_enquiries_phone ON enquiries (phone);

CREATE INDEX ix_enquiries_role ON enquiries (role);

-- --------------------------------------------------------------------
-- PART 2: lock tables away from Supabase's public REST API
-- Without this, anyone with the publishable (anon) key could read
-- users, password hashes and messages directly. The backend connects
-- as the table owner (postgres), so it is not affected.
-- --------------------------------------------------------------------

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users','ventures','investor_mandates','match_cases','appointment_requests',
    'connections','messages','founder_profiles','investor_profiles','onboarding_questions',
    'correction_requests','enquiries'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t);
    END IF;
  END LOOP;
END $$;

COMMIT;

-- --------------------------------------------------------------------
-- PART 3: check the result. Expect 12 rows, every rls_enabled = true.
-- --------------------------------------------------------------------
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
ORDER BY 1;

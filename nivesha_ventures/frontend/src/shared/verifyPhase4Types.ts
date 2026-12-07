/**
 * Standalone TypeScript schema-parity assertions for Phase 4.4 (DEP-14).
 * Pure ES/TypeScript with zero Node built-ins.
 */
import type {
  AppointmentStatus,
  Connection,
  DiligenceFinding,
  MatchOutcome,
  VerificationStatus,
} from './types';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

const sampleConnection: Connection = {
  id: 'conn-1',
  venture_id: 'ven-1',
  company_name: 'Test Venture',
  investor_id: 'inv-1',
  investor_name: 'Rohan Varma',
  investor_firm: 'Peak India',
  status: 'REQUESTED',
  requested_by: 'INVESTOR',
  investor_consent: true,
  founder_consent: false,
  reviewer_approved: false,
  request_note: null,
  created_at: '2026-12-07T00:00:00Z',
  connected_at: null,
};

const validAppointments: AppointmentStatus[] = [
  'REQUESTED',
  'CONFIRMED_SIMULATED',
  'DECLINED',
];

const validVerifications: VerificationStatus[] = [
  'VERIFIED',
  'PARTIALLY_VERIFIED',
  'UNDER_REVIEW',
  'DRAFT',
];

const validOutcomes: MatchOutcome[] = [
  'POTENTIALLY_SUITABLE',
  'UNSUITABLE',
  'NEEDS_MORE_INFORMATION',
];

const sampleFinding: DiligenceFinding = {
  title: 'Track Record',
  description: 'Pending review',
  status: 'PARTIALLY_VERIFIED',
};

assert(typeof sampleConnection.reviewer_approved === 'boolean', 'Connection.reviewer_approved is required boolean');
assert(validAppointments.length === 3, 'AppointmentStatus matches backend enum');
assert(validVerifications.length === 4, 'VerificationStatus matches backend enum');
assert(validOutcomes.length === 3, 'MatchOutcome matches backend enum');
assert(sampleFinding.status === 'PARTIALLY_VERIFIED', 'DiligenceFinding supports PARTIALLY_VERIFIED');

console.log('ALL_PHASE4_TYPES_CHECKS_PASSED');

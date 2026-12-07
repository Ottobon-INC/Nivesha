/**
 * Standalone Phase 1 verification script (Node 24+ native TS or transpiled ESM).
 * Pure ES/TypeScript with zero Node built-ins so `tsc -b`, `oxlint`, and `vite build` stay clean.
 */
import { Api, ApiError } from './api';
import {
  getFounderClaimBadge,
  getReviewerFindingBadge,
  getVentureVerificationBadge,
} from './ventureDisplayHelpers';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function runTests() {
  // 1. Trust badge helpers
  const verifiedBadge = getVentureVerificationBadge('VERIFIED');
  assert(verifiedBadge.status === 'VERIFIED', 'VERIFIED status preserved');
  assert(verifiedBadge.pillText === '✓ Checked by Nivesha', 'VERIFIED pill text');
  assert(verifiedBadge.tone === 'verified', 'VERIFIED tone');

  const partialBadge = getVentureVerificationBadge('PARTIALLY_VERIFIED');
  assert(partialBadge.pillText === 'Partly checked by Nivesha', 'PARTIALLY_VERIFIED pill text');
  assert(partialBadge.tone === 'partial', 'PARTIALLY_VERIFIED tone');

  const underReviewBadge = getVentureVerificationBadge('UNDER_REVIEW');
  assert(underReviewBadge.status === 'UNDER_REVIEW', 'UNDER_REVIEW status');
  assert(underReviewBadge.pillText === 'Under review', 'UNDER_REVIEW neutral label');
  assert(underReviewBadge.tone === 'neutral', 'UNDER_REVIEW neutral tone');

  const missingStatusBadge = getVentureVerificationBadge(undefined);
  assert(missingStatusBadge.status === 'UNDER_REVIEW', 'missing status defaults to UNDER_REVIEW');
  assert(!missingStatusBadge.label.toLowerCase().includes('checked'), 'missing status never claims checked');

  const missingFinding = getReviewerFindingBadge(undefined);
  assert(missingFinding.status === 'REVIEW_PENDING', 'missing DD finding defaults to REVIEW_PENDING');
  assert(missingFinding.label === 'Not yet reviewed', 'missing DD finding label');
  assert(missingFinding.text === 'Not yet reviewed by Nivesha', 'missing DD finding text');
  assert(missingFinding.tone === 'neutral', 'missing DD finding neutral tone');

  const checkedSourceFinding = getReviewerFindingBadge({ status: 'CHECKED_AGAINST_SOURCE', finding: 'GST verified.' });
  assert(checkedSourceFinding.status === 'VERIFIED', 'CHECKED_AGAINST_SOURCE normalizes to VERIFIED');
  assert(checkedSourceFinding.label === 'Checked by Nivesha', 'CHECKED_AGAINST_SOURCE label');

  const founderClaim = getFounderClaimBadge({ redacted: false, submissionStatus: 'SUBMITTED' });
  assert(founderClaim.label === 'Founder-reported', 'unverified founder claim labeled Founder-reported');
  assert(founderClaim.tone === 'neutral', 'founder claim neutral tone');

  const gatedClaim = getFounderClaimBadge({ redacted: true, submissionStatus: 'REDACTED_PRE_CONSENT' });
  assert(gatedClaim.label === 'Post-consent gated', 'redacted founder claim gated label');

  // 2. api.ts error separation + offline demo gating + logout reset
  const memoryStorage = createMemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: memoryStorage,
    configurable: true,
    writable: true,
  });

  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const originalOfflineFlag = procEnv?.VITE_ENABLE_OFFLINE_DEMO;
  const originalFetch = globalThis.fetch;

  try {
    // 2a. HTTP 401 on login throws ApiError with backend detail and writes no token
    if (procEnv) procEnv.VITE_ENABLE_OFFLINE_DEMO = 'true';
    globalThis.fetch = async () => makeJsonResponse(401, { detail: 'Incorrect email or password' });

    let loginErr: unknown = null;
    try {
      await Api.login('rohan@example.com', 'wrong-pass');
    } catch (err) {
      loginErr = err;
    }
    assert(loginErr instanceof ApiError, '401 throws ApiError even when offline demo is enabled');
    assert((loginErr as ApiError).status === 401, 'ApiError preserves 401 status');
    assert((loginErr as ApiError).message === 'Incorrect email or password', 'ApiError preserves detail');
    assert(localStorage.getItem('nv_token') === null, '401 leaves nv_token empty');

    // 2b. HTTP 500 on /ventures throws ApiError and does NOT return SEED_VENTURES
    globalThis.fetch = async () => makeJsonResponse(500, { detail: 'Database temporarily unavailable' });
    let venturesErr: unknown = null;
    try {
      await Api.getVentures();
    } catch (err) {
      venturesErr = err;
    }
    assert(venturesErr instanceof ApiError, '500 throws ApiError');
    assert((venturesErr as ApiError).status === 500, 'ApiError preserves 500 status');
    assert((venturesErr as ApiError).message === 'Database temporarily unavailable', '500 preserves backend detail');

    // 2c. Genuine TypeError fails when offline demo flag is OFF (default)
    if (procEnv) procEnv.VITE_ENABLE_OFFLINE_DEMO = 'false';
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    let networkErrWhenOff: unknown = null;
    try {
      await Api.getVentures();
    } catch (err) {
      networkErrWhenOff = err;
    }
    assert(networkErrWhenOff instanceof TypeError, 'network failure throws when VITE_ENABLE_OFFLINE_DEMO != true');

    // 2d. Genuine TypeError uses offline fallback for /ventures when VITE_ENABLE_OFFLINE_DEMO === 'true'
    if (procEnv) procEnv.VITE_ENABLE_OFFLINE_DEMO = 'true';
    const offlineVentures = await Api.getVentures();
    assert(Array.isArray(offlineVentures) && offlineVentures.length > 0, 'offline demo ventures work when enabled');

    // 2e. Fake appointment fallback is completely removed even when offline demo === 'true'
    let appointmentErr: unknown = null;
    try {
      await Api.createAppointment({
        venture_id: 'venture-1',
        meeting_purpose: 'Diligence Q&A',
      });
    } catch (err) {
      appointmentErr = err;
    }
    assert(appointmentErr instanceof Error, 'appointments never return simulated fallback');

    // 2f. Logout clears nv_token, nv_user, and nv_mandate
    Api.setToken('real-jwt-token');
    Api.setCurrentUser({
      id: 'user-1',
      email: 'rohan@nivesha.in',
      full_name: 'Rohan',
      role: 'INVESTOR',
      created_at: '2026-01-01T00:00:00Z',
    });
    localStorage.setItem('nv_mandate', JSON.stringify({ sector_preferences: ['Film'] }));
    Api.logout();
    assert(Api.getToken() === null, 'logout clears in-memory token');
    assert(Api.getCurrentUser() === null, 'logout clears in-memory user');
    assert(localStorage.getItem('nv_token') === null, 'logout removes nv_token');
    assert(localStorage.getItem('nv_user') === null, 'logout removes nv_user');
    assert(localStorage.getItem('nv_mandate') === null, 'logout removes nv_mandate');

    console.log('ALL_PHASE1_CHECKS_PASSED');
  } finally {
    globalThis.fetch = originalFetch;
    if (procEnv) {
      if (originalOfflineFlag === undefined) {
        delete procEnv.VITE_ENABLE_OFFLINE_DEMO;
      } else {
        procEnv.VITE_ENABLE_OFFLINE_DEMO = originalOfflineFlag;
      }
    }
  }
}

runTests().catch((err) => {
  console.error(err);
  throw err;
});

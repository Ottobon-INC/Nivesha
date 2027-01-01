import { FormEvent, useEffect, useState } from 'react';
import { updateMyInvestorMandate } from '../../services/investorDashboardApi';
import type { InvestorMandate } from '../../types/nivesha';
import { formatINR } from '../../utils/formatters';
import { EmptyPanel } from '../dashboard/DashboardShared';

interface InvestmentPreferencesSectionProps {
  mandate: InvestorMandate | null;
  /** True when the backend confirmed that nothing has been saved yet. */
  preferencesNotSet: boolean;
  /** Used as the firm name when the investor saves preferences for the first time. */
  defaultFirmName: string;
  token: string;
  onMandateUpdated: (updated: InvestorMandate) => Promise<void> | void;
  onOpenQuestions: () => void;
}

const BACKEND_SECTORS = [
  'Film / Entertainment',
  'Manufacturing / Consumer Brand',
  'Manufacturing / Industrial',
  'Logistics / Rural Delivery',
  'Healthcare / Hospital',
  'Real Estate / Land Development',
  'Food & Beverage / Hospitality',
  'Technology / SaaS',
  'Artificial Intelligence',
  'FinTech',
];

const BACKEND_STAGES = [
  'Pre-Revenue / Idea',
  'Early-stage',
  'Operating Business',
  'Operating & Scaling (Plant Active)',
  'Operating Pilot (Expanding to 5 Towns)',
  'Established Hospital (8 Years Operation)',
  'Development Phase (DTCP Layout Approved)',
  'Operating & Cash-Flow Positive (4 Years)',
  'Pre-Production / Casting Locked',
  'Growing / Expansion',
  'Established',
];

const BACKEND_ARRANGEMENTS: Array<{ code: string; label: string }> = [
  { code: 'EQUITY', label: 'Standard Equity' },
  { code: 'EARLY_STAGE_EQUITY', label: 'Early-Stage Equity' },
  { code: 'GROWTH_EQUITY_WITH_REV_SHARE', label: 'Growth Equity / Rev-Share' },
  { code: 'FRACTIONAL_EQUITY_UNITS', label: 'Fractional Equity Units' },
  { code: 'PARTIAL_EQUITY_BUYOUT', label: 'Partial Equity Buyout' },
  { code: 'LOAN', label: 'Debt / Term Loan' },
  { code: 'SECURED_COLLATERAL_DEBT', label: 'Secured Collateral Debt' },
  { code: 'REVENUE_SHARE', label: 'Revenue Sharing' },
  { code: 'PROJECT_DEVELOPMENT_FINANCING', label: 'Project Development Financing' },
];

function toggleItem(list: string[], item: string): string[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

function toggleCodeCaseInsensitive(list: string[], code: string): string[] {
  const upper = code.toUpperCase();
  const exists = list.some((x) => x.toUpperCase() === upper);
  return exists ? list.filter((x) => x.toUpperCase() !== upper) : [...list, upper];
}

function formatArrangementLabel(code: string): string {
  const hit = BACKEND_ARRANGEMENTS.find((a) => a.code === code.toUpperCase());
  return hit ? hit.label : code;
}

export function InvestmentPreferencesSection({
  mandate,
  preferencesNotSet,
  defaultFirmName,
  token,
  onMandateUpdated,
  onOpenQuestions,
}: InvestmentPreferencesSectionProps) {
  const [targetSectors, setTargetSectors] = useState<string[]>(mandate?.target_sectors || []);
  const [mandatorySectors, setMandatorySectors] = useState<string[]>(
    mandate?.mandatory_sectors || [],
  );
  const [targetStages, setTargetStages] = useState<string[]>(mandate?.target_stages || []);
  const [acceptedArrangements, setAcceptedArrangements] = useState<string[]>(
    mandate?.accepted_arrangements?.length
      ? mandate.accepted_arrangements
      : mandate?.acceptable_structures || [],
  );
  const [mandatoryArrangements, setMandatoryArrangements] = useState<string[]>(
    mandate?.mandatory_arrangements || [],
  );
  const [ticketMinInput, setTicketMinInput] = useState(
    mandate?.ticket_min != null ? String(mandate.ticket_min) : '',
  );
  const [ticketMaxInput, setTicketMaxInput] = useState(
    mandate?.ticket_max != null ? String(mandate.ticket_max) : '',
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!mandate) return;
    setTargetSectors(mandate.target_sectors || []);
    setMandatorySectors(mandate.mandatory_sectors || []);
    setTargetStages(mandate.target_stages || []);
    setAcceptedArrangements(
      mandate.accepted_arrangements?.length
        ? mandate.accepted_arrangements
        : mandate.acceptable_structures || [],
    );
    setMandatoryArrangements(mandate.mandatory_arrangements || []);
    setTicketMinInput(mandate.ticket_min != null ? String(mandate.ticket_min) : '');
    setTicketMaxInput(mandate.ticket_max != null ? String(mandate.ticket_max) : '');
  }, [mandate]);

  if (!mandate && !preferencesNotSet) {
    return (
      <div className="nv-surface">
        <EmptyPanel
          title="Investment Preferences Unavailable"
          message="Connect to the Nivesha backend to load and update your mandate."
        />
      </div>
    );
  }

  const parsedMin = ticketMinInput.trim() ? Number(ticketMinInput) : null;
  const parsedMax = ticketMaxInput.trim() ? Number(ticketMaxInput) : null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedMsg(null);

    if (parsedMin != null && (!Number.isFinite(parsedMin) || parsedMin <= 0)) {
      setErrorMsg('Minimum investment amount must be positive.');
      return;
    }
    if (parsedMax != null && (!Number.isFinite(parsedMax) || parsedMax <= 0)) {
      setErrorMsg('Maximum investment amount must be positive.');
      return;
    }
    if (parsedMin != null && parsedMax != null && parsedMin > parsedMax) {
      setErrorMsg('Minimum investment cannot exceed maximum investment.');
      return;
    }

    if (!mandate && targetSectors.length === 0 && parsedMin == null && parsedMax == null) {
      setErrorMsg('Choose at least one industry or an investment amount first.');
      return;
    }

    setSaving(true);
    try {
      const updated = await updateMyInvestorMandate(
        {
          // On the first save only the answers on this page are sent; nothing else is assumed
          ...(mandate
            ? {
                firm_name: mandate.firm_name,
                locations: mandate.locations,
                currency: mandate.currency,
                time_horizon: mandate.time_horizon,
                desired_involvement: mandate.desired_involvement,
                willing_to_follow_up: mandate.willing_to_follow_up,
                thesis_summary: mandate.thesis_summary ?? null,
                preferences: mandate.preferences,
                flexible_preferences: mandate.flexible_preferences,
              }
            : { firm_name: defaultFirmName }),
          target_sectors: targetSectors,
          mandatory_sectors: mandatorySectors,
          target_stages: targetStages,
          ticket_min: parsedMin,
          ticket_max: parsedMax,
          accepted_arrangements: acceptedArrangements,
          acceptable_structures: acceptedArrangements,
          mandatory_arrangements: mandatoryArrangements,
        },
        token,
      );
      await onMandateUpdated(updated);
      setSavedMsg(`Preferences saved (Mandate v${updated.version}). Relevant ventures updated.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setSaving(false);
    }
  };

  const sectorOptions = Array.from(
    new Set([...BACKEND_SECTORS, ...targetSectors, ...mandatorySectors]),
  );
  const stageOptions = Array.from(new Set([...BACKEND_STAGES, ...targetStages]));
  const knownCodes = new Set(BACKEND_ARRANGEMENTS.map((a) => a.code));
  const extraArrangementCodes = Array.from(
    new Set([...acceptedArrangements, ...mandatoryArrangements]),
  ).filter((c) => !knownCodes.has(c.toUpperCase()));
  const arrangementOptions = [
    ...BACKEND_ARRANGEMENTS,
    ...extraArrangementCodes.map((c) => ({ code: c, label: c })),
  ];

  const mandatorySectorCandidates = Array.from(
    new Set([...mandatorySectors, ...targetSectors]),
  );
  const mandatoryArrangementCandidates = Array.from(
    new Set([
      ...mandatoryArrangements.map((c) => c.toUpperCase()),
      ...acceptedArrangements.map((c) => c.toUpperCase()),
    ]),
  );

  return (
    <section className="nv-surface">
      <form onSubmit={handleSave} className="nv-pref-form">
        <div className="nv-pref-questions">
          <div>
            <span className="nv-subhead">
              {mandate ? 'Prefer to be guided?' : 'You have not set your preferences yet'}
            </span>
            <span className="nv-muted-sm">
              {mandate
                ? 'Go through the questions one by one. Your saved answers are already filled in.'
                : 'Answer a few questions, or choose below yourself. Recommended ventures appear after you save.'}
            </span>
          </div>
          <button type="button" className={mandate ? 'nv-btn-secondary' : 'nv-btn-primary'} onClick={onOpenQuestions}>
            {mandate ? 'Open the questions' : 'Answer the questions'}
          </button>
        </div>
        {/* Preferred Industries + Mandatory Sector Constraints */}
        <div className="nv-pref-field">
          <span className="nv-subhead">Preferred Industries</span>
          <div className="nv-chip-group">
            {sectorOptions.map((sector) => (
              <button
                key={sector}
                type="button"
                className={`nv-chip ${targetSectors.includes(sector) ? 'is-selected' : ''}`}
                onClick={() => setTargetSectors((prev) => toggleItem(prev, sector))}
              >
                {sector}
              </button>
            ))}
          </div>
          {mandatorySectorCandidates.length > 0 && (
            <div className="nv-mandatory-row">
              <span className="nv-muted-sm">
                Mandatory industries (strict — excludes others):
              </span>
              <div className="nv-chip-group">
                {mandatorySectorCandidates.map((sector) => {
                  const isMand = mandatorySectors.includes(sector);
                  return (
                    <button
                      key={`mand-sec-${sector}`}
                      type="button"
                      className={`nv-chip nv-chip--mandatory ${isMand ? 'is-selected' : ''}`}
                      onClick={() =>
                        setMandatorySectors((prev) => toggleItem(prev, sector))
                      }
                    >
                      {sector}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Investment Range */}
        <div className="nv-pref-block">
          <span className="nv-subhead">Investment Range (INR)</span>
          <div className="nv-pref-grid">
            <div className="field-group">
              <label className="field-label" htmlFor="pref-min">
                Minimum
                {parsedMin != null && Number.isFinite(parsedMin)
                  ? ` (${formatINR(parsedMin)})`
                  : ''}
              </label>
              <input
                id="pref-min"
                className="field-input"
                type="number"
                min="0"
                step="100000"
                value={ticketMinInput}
                onChange={(e) => setTicketMinInput(e.target.value)}
                placeholder="e.g. 500000"
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="pref-max">
                Maximum
                {parsedMax != null && Number.isFinite(parsedMax)
                  ? ` (${formatINR(parsedMax)})`
                  : ''}
              </label>
              <input
                id="pref-max"
                className="field-input"
                type="number"
                min="0"
                step="100000"
                value={ticketMaxInput}
                onChange={(e) => setTicketMaxInput(e.target.value)}
                placeholder="e.g. 50000000"
              />
            </div>
          </div>
        </div>

        {/* Investment Arrangement + Mandatory Arrangement Constraints */}
        <div className="nv-pref-block">
          <span className="nv-subhead">Investment Arrangement</span>
          <div className="nv-chip-group">
            {arrangementOptions.map((arr) => {
              const selected = acceptedArrangements.some(
                (a) => a.toUpperCase() === arr.code.toUpperCase(),
              );
              return (
                <button
                  key={arr.code}
                  type="button"
                  className={`nv-chip ${selected ? 'is-selected' : ''}`}
                  onClick={() =>
                    setAcceptedArrangements((prev) =>
                      toggleCodeCaseInsensitive(prev, arr.code),
                    )
                  }
                >
                  {arr.label}
                </button>
              );
            })}
          </div>
          {mandatoryArrangementCandidates.length > 0 && (
            <div className="nv-mandatory-row">
              <span className="nv-muted-sm">
                Mandatory arrangements (strict — excludes others):
              </span>
              <div className="nv-chip-group">
                {mandatoryArrangementCandidates.map((code) => {
                  const isMand = mandatoryArrangements.some(
                    (m) => m.toUpperCase() === code.toUpperCase(),
                  );
                  return (
                    <button
                      key={`mand-arr-${code}`}
                      type="button"
                      className={`nv-chip nv-chip--mandatory ${isMand ? 'is-selected' : ''}`}
                      onClick={() =>
                        setMandatoryArrangements((prev) =>
                          toggleCodeCaseInsensitive(prev, code),
                        )
                      }
                    >
                      {formatArrangementLabel(code)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Preferred Business Stage */}
        <div className="nv-pref-block">
          <span className="nv-subhead">Preferred Business Stage</span>
          <div className="nv-chip-group">
            {stageOptions.map((stage) => (
              <button
                key={stage}
                type="button"
                className={`nv-chip ${targetStages.includes(stage) ? 'is-selected' : ''}`}
                onClick={() => setTargetStages((prev) => toggleItem(prev, stage))}
              >
                {stage}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && <div className="status-banner status-banner--error">{errorMsg}</div>}
        {savedMsg && <div className="status-banner status-banner--success">{savedMsg}</div>}

        <div className="nv-inline-actions">
          <button type="submit" className="nv-btn-primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </form>
    </section>
  );
}

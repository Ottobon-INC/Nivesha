import React from 'react';
import { formatINR } from '../../../shared/formatters';
import {
  AnnualFinancialRow,
  CalculatedMetricItem,
  CapitalAllocationItem,
  MoneyINRField,
} from '../founderIntelligence';
import { FounderCard, FounderStatusBadge } from './FounderUI';

interface FounderFinancialVisualsProps {
  capitalTarget: number | null;
  capitalSecured: MoneyINRField;
  contingencyAllocation: MoneyINRField;
  allocationItems: CapitalAllocationItem[];
  remainingCapital: { status: string; value: number | string | null } | null;
  annualFinancials: AnnualFinancialRow[];
  baseIncRev: number | null;
  optIncRev: number | null;
  downIncRev: number | null;
  metricsDisplay: Record<string, CalculatedMetricItem>;
}

const formatCompactINR = (val: number): string => {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)}K`;
  return formatINR(val);
};

const RATIO_CARD_CONFIG: Array<{
  key: string;
  label: string;
  helper: string;
}> = [
  { key: 'ebitda_margin_pct', label: 'EBITDA Margin', helper: 'Operating cash profitability' },
  { key: 'net_profit_margin_pct', label: 'Net Profit Margin', helper: 'Bottom-line conversion' },
  { key: 'current_ratio', label: 'Current Ratio', helper: 'Short-term liquidity cover' },
  { key: 'debt_to_equity_ratio', label: 'Debt to Equity', helper: 'Balance-sheet leverage' },
  { key: 'dscr', label: 'Debt Service Coverage', helper: 'Operating cash vs debt service' },
  { key: 'roi_pct', label: 'Projected ROI', helper: 'Projected return vs outlay' },
];

export const FounderFinancialVisuals: React.FC<FounderFinancialVisualsProps> = ({
  capitalTarget,
  capitalSecured,
  contingencyAllocation,
  allocationItems,
  remainingCapital,
  annualFinancials,
  baseIncRev,
  optIncRev,
  downIncRev,
  metricsDisplay,
}) => {
  // 1. Genuine Historical Financial Periods (only PROVIDED rows)
  const chartPeriods = annualFinancials
    .map((row) => ({
      period: row.period || 'Period',
      periodType: row.period_type,
      revenue:
        row.revenue_inr.status === 'PROVIDED' && row.revenue_inr.value !== null
          ? Number(row.revenue_inr.value)
          : null,
      ebitda:
        row.ebitda_inr.status === 'PROVIDED' && row.ebitda_inr.value !== null
          ? Number(row.ebitda_inr.value)
          : null,
      netProfit:
        row.net_profit_inr.status === 'PROVIDED' && row.net_profit_inr.value !== null
          ? Number(row.net_profit_inr.value)
          : null,
    }))
    .filter((p) => p.revenue !== null || p.ebitda !== null || p.netProfit !== null);

  const omittedPeriodCount = annualFinancials.length - chartPeriods.length;

  const allSeriesValues = chartPeriods.flatMap((p) =>
    [p.revenue, p.ebitda, p.netProfit].filter((v): v is number => v !== null && Number.isFinite(v))
  );
  const maxPosVal = Math.max(0, ...allSeriesValues);
  const minNegVal = Math.min(0, ...allSeriesValues);
  const totalSpan = maxPosVal - minNegVal || 1;
  const chartHeight = 150;
  const zeroY = Math.round((maxPosVal / totalSpan) * chartHeight);

  // 2. Funding Progress
  const targetNum = capitalTarget !== null && capitalTarget > 0 ? Number(capitalTarget) : null;
  const securedNum =
    capitalSecured.status === 'PROVIDED' && capitalSecured.value !== null
      ? Math.max(0, Number(capitalSecured.value))
      : null;
  const securedPct =
    targetNum && securedNum !== null ? Math.min(100, Math.round((securedNum / targetNum) * 1000) / 10) : null;

  // 3. Capital Allocation Breakdown
  const allocEntries = allocationItems
    .map((item) => ({
      label: item.category?.trim() || 'Allocation Item',
      amount:
        item.amount_inr !== null && Number.isFinite(Number(item.amount_inr))
          ? Math.max(0, Number(item.amount_inr))
          : null,
    }))
    .filter((entry): entry is { label: string; amount: number } => entry.amount !== null && entry.amount > 0);

  if (contingencyAllocation.status === 'PROVIDED' && contingencyAllocation.value !== null && Number(contingencyAllocation.value) > 0) {
    allocEntries.push({
      label: 'Contingency Reserve',
      amount: Number(contingencyAllocation.value),
    });
  }

  const totalAllocated = allocEntries.reduce((sum, e) => sum + e.amount, 0);
  const allocDenom = targetNum && targetNum > totalAllocated ? targetNum : totalAllocated || 1;

  // 4. Growth Scenario Comparison
  const scenarioBars = [
    { key: 'downside', label: 'Downside Case', value: downIncRev, color: '#b45309' },
    { key: 'base', label: 'Base Case', value: baseIncRev, color: '#1d4ed8' },
    { key: 'optimistic', label: 'Optimistic Case', value: optIncRev, color: '#15803d' },
  ].filter((s): s is { key: string; label: string; value: number; color: string } => s.value !== null && Number.isFinite(s.value));
  const maxScenarioAbs = Math.max(1, ...scenarioBars.map((s) => Math.abs(s.value)));

  // 5. Key Ratio Strip
  const ratioEntries = RATIO_CARD_CONFIG.filter((cfg) => Boolean(metricsDisplay[cfg.key]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Top 2-col: Historical Trend + Funding Progress */}
      <div className="nv-fnd-two-col">
        <FounderCard
          compact
          title="Revenue & Profitability Overview"
          subtitle="Built strictly from periods with disclosed figures."
          actions={
            chartPeriods.length > 0 ? (
              <FounderStatusBadge tone="blue">{chartPeriods.length} period(s)</FounderStatusBadge>
            ) : (
              <FounderStatusBadge tone="neutral">Awaiting inputs</FounderStatusBadge>
            )
          }
        >
          {chartPeriods.length === 0 ? (
            <div style={{ padding: '18px 14px', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1', fontSize: '13px', color: '#475569' }}>
              Enter at least one financial period with Revenue, EBITDA, or Net Profit to render your historical performance chart.
            </div>
          ) : (
            <div>
              <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', fontSize: '11.5px', color: '#334155', marginBottom: '10px' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#0f172a', display: 'inline-block' }} />
                  Revenue
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#1d4ed8', display: 'inline-block' }} />
                  EBITDA
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#15803d', display: 'inline-block' }} />
                  Net Profit (Red if loss)
                </span>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <svg
                  viewBox={`0 0 ${Math.max(320, chartPeriods.length * 110)} ${chartHeight + 48}`}
                  style={{ width: '100%', minWidth: `${Math.min(480, chartPeriods.length * 105)}px`, height: '205px', display: 'block' }}
                  role="img"
                  aria-label="Historical revenue, EBITDA, and net profit chart"
                >
                  {/* Baseline */}
                  <line
                    x1={8}
                    y1={zeroY + 18}
                    x2={Math.max(320, chartPeriods.length * 110) - 8}
                    y2={zeroY + 18}
                    stroke="#cbd5e1"
                    strokeWidth={1}
                  />
                  {chartPeriods.map((p, idx) => {
                    const groupX = idx * 108 + 20;
                    const bars = [
                      { label: 'Rev', val: p.revenue, fill: '#0f172a' },
                      { label: 'EBITDA', val: p.ebitda, fill: p.ebitda !== null && p.ebitda < 0 ? '#b91c1c' : '#1d4ed8' },
                      { label: 'PAT', val: p.netProfit, fill: p.netProfit !== null && p.netProfit < 0 ? '#b91c1c' : '#15803d' },
                    ];
                    return (
                      <g key={`${p.period}-${idx}`}>
                        {bars.map((b, bIdx) => {
                          if (b.val === null) return null;
                          const rawH = Math.round((Math.abs(b.val) / totalSpan) * chartHeight);
                          const h = Math.max(3, rawH);
                          const x = groupX + bIdx * 24;
                          const y = b.val >= 0 ? zeroY + 18 - h : zeroY + 18;
                          return (
                            <g key={b.label}>
                              <rect x={x} y={y} width={18} height={h} rx={3} fill={b.fill} />
                              <title>{`${p.period} ${b.label}: ${formatINR(b.val)}`}</title>
                            </g>
                          );
                        })}
                        <text x={groupX + 32} y={chartHeight + 36} textAnchor="middle" fontSize="11" fontWeight="600" fill="#334155">
                          {p.period}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '6px' }}>
                {chartPeriods.map((p, idx) => (
                  <div key={idx} style={{ fontSize: '11.5px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '5px 8px', color: '#334155' }}>
                    <strong>{p.period}:</strong>{' '}
                    {p.revenue !== null ? `Rev ${formatCompactINR(p.revenue)}` : 'Rev —'} ·{' '}
                    {p.ebitda !== null ? `EBITDA ${formatCompactINR(p.ebitda)}` : 'EBITDA —'} ·{' '}
                    {p.netProfit !== null ? `Profit ${formatCompactINR(p.netProfit)}` : 'Profit —'}
                  </div>
                ))}
              </div>
              {omittedPeriodCount > 0 && (
                <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '8px' }}>
                  {omittedPeriodCount} period(s) omitted because figures are marked unavailable or pending.
                </div>
              )}
            </div>
          )}
        </FounderCard>

        <FounderCard
          compact
          title="Capital Raise Progress & Scenarios"
          subtitle="Tracks secured commitments against your target raise and revenue scenarios."
          actions={
            securedPct !== null ? (
              <FounderStatusBadge tone={securedPct >= 100 ? 'green' : 'blue'}>{securedPct}% secured</FounderStatusBadge>
            ) : (
              <FounderStatusBadge tone="neutral">Inputs needed</FounderStatusBadge>
            )
          }
        >
          {/* Funding Progress */}
          <div style={{ marginBottom: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', marginBottom: '6px', color: '#334155' }}>
              <span>
                Secured:{' '}
                <strong>{securedNum !== null ? formatINR(securedNum) : capitalSecured.status.replace(/_/g, ' ')}</strong>
              </span>
              <span>
                Target: <strong>{targetNum ? formatINR(targetNum) : 'Not set'}</strong>
              </span>
            </div>
            <div className="nv-fnd-bar-track">
              <div
                className="nv-fnd-bar-fill"
                style={{
                  width: `${securedPct ?? 0}%`,
                  background: securedPct && securedPct >= 100 ? '#15803d' : '#1d4ed8',
                }}
              />
            </div>
            <div style={{ fontSize: '12px', color: '#475569', marginTop: '6px' }}>
              {remainingCapital?.status === 'COMPUTED' && remainingCapital.value !== null
                ? `Remaining capital needed: ${formatINR(Number(remainingCapital.value))}`
                : 'Enter both Total Capital Target and Capital Already Secured to calculate remaining gap.'}
            </div>
          </div>

          {/* Growth Scenarios */}
          <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f172a', marginBottom: '8px' }}>
              Projected Incremental Revenue Scenarios
            </div>
            {scenarioBars.length === 0 ? (
              <div style={{ fontSize: '12.5px', color: '#64748b' }}>
                Add Base, Optimistic, and Downside incremental revenue figures to compare growth scenarios.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {scenarioBars.map((s) => {
                  const pct = Math.max(4, Math.min(100, Math.round((Math.abs(s.value) / maxScenarioAbs) * 100)));
                  return (
                    <div key={s.key}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '3px', color: '#334155' }}>
                        <span>{s.label}</span>
                        <strong>{formatINR(s.value)}</strong>
                      </div>
                      <div className="nv-fnd-bar-track">
                        <div
                          className="nv-fnd-bar-fill"
                          style={{ width: `${pct}%`, background: s.value < 0 ? '#b91c1c' : s.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </FounderCard>
      </div>

      {/* Bottom 2-col: Allocation Breakdown + Key Financial Ratios */}
      <div className="nv-fnd-two-col">
        <FounderCard
          compact
          title="Use of Funds Allocation"
          subtitle="Structured line items and contingency reserve against your target raise."
          actions={
            totalAllocated > 0 ? (
              <FounderStatusBadge tone="green">{formatCompactINR(totalAllocated)} allocated</FounderStatusBadge>
            ) : (
              <FounderStatusBadge tone="neutral">No breakdown yet</FounderStatusBadge>
            )
          }
        >
          {allocEntries.length === 0 ? (
            <div style={{ fontSize: '12.5px', color: '#475569' }}>
              Add structured allocation buckets in Story Builder (Step 5) or enter a Contingency Allocation above to visualize capital deployment.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
              {allocEntries.map((item, idx) => {
                const share = Math.round((item.amount / allocDenom) * 1000) / 10;
                return (
                  <div key={`${item.label}-${idx}`}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#334155', marginBottom: '3px' }}>
                      <span>{item.label}</span>
                      <strong>
                        {formatINR(item.amount)} ({share}%)
                      </strong>
                    </div>
                    <div className="nv-fnd-bar-track">
                      <div className="nv-fnd-bar-fill" style={{ width: `${Math.min(100, Math.max(3, share))}%`, background: '#0f172a' }} />
                    </div>
                  </div>
                );
              })}
              {targetNum && totalAllocated !== targetNum && (
                <div style={{ fontSize: '11.5px', color: totalAllocated > targetNum ? '#b91c1c' : '#b45309', marginTop: '4px' }}>
                  {totalAllocated > targetNum
                    ? `Allocated total exceeds Target Raise by ${formatINR(totalAllocated - targetNum)}.`
                    : `Unallocated gap vs Target Raise: ${formatINR(targetNum - totalAllocated)}.`}
                </div>
              )}
            </div>
          )}
        </FounderCard>

        {ratioEntries.length > 0 && (
          <FounderCard
            compact
            title="Key Financial Health & Coverage Snapshot"
            subtitle="Read-only ratios derived directly from your verified or draft inputs."
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '10px' }}>
              {ratioEntries.map((cfg) => {
                const m = metricsDisplay[cfg.key];
                const isComputed = m.status === 'COMPUTED' && m.value !== null;
                const valText = isComputed
                  ? m.unit === 'PERCENT'
                    ? `${m.value}%`
                    : m.unit === 'INR'
                      ? formatINR(Number(m.value))
                      : `${m.value}x`
                  : m.status === 'NOT_APPLICABLE'
                    ? 'Not applicable'
                    : 'Needs inputs';
                return (
                  <div
                    key={cfg.key}
                    style={{
                      padding: '10px 12px',
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px', marginBottom: '4px' }}>
                      <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#0f172a' }}>{cfg.label}</span>
                      <FounderStatusBadge tone={m.calculation_source === 'BACKEND_VERIFIED' ? 'green' : 'blue'}>
                        {m.calculation_source === 'BACKEND_VERIFIED' ? 'Verified' : 'Preview'}
                      </FounderStatusBadge>
                    </div>
                    <div style={{ fontSize: '17px', fontWeight: 700, color: isComputed ? '#0f172a' : '#64748b' }}>
                      {valText}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{cfg.helper}</div>
                  </div>
                );
              })}
            </div>
          </FounderCard>
        )}
      </div>
    </div>
  );
};

import React, { useRef } from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { VentureDetail } from '../../../../shared/types';
import type { GalleryMediaItem, UseOfFundsData } from '../universalTypes';
import type { MoneyBack, Security, StoryFacts } from './storyFacts';
import { StoryText } from './StoryText';
import { useSmall } from './VentureScene';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const words = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** One part of the story: the question on the left, the answer on the right. */
export const Chapter: React.FC<{ id?: string; title: string; children: React.ReactNode }> = ({ id, title, children }) => (
  <section id={id} className="nvs-chapter">
    <div className="nvs-wrap nvs-columns">
      <h2>{title}</h2>
      <div className="nvs-body">{children}</div>
    </div>
  </section>
);

export const StoryChapters: React.FC<{ venture: VentureDetail; progress: StoryFacts['progress']; photos: GalleryMediaItem[] }> = ({
  venture,
  progress,
  photos,
}) => {
  const now = words(venture.venture_story?.current_position);
  const why = words(venture.venture_story?.opportunity);
  if (!now && !why && photos.length === 0) return null;
  return (
    <div id="sec-story">
      {now && (
        <Chapter title="Where it stands today">
          <StoryText text={now} className="nvs-prose" />
          {progress && (
            <figure className="nvs-figure">
              <div className="nvs-progress" aria-hidden="true">
                {range(20).map((i) => (
                  <i key={i} style={{ '--part': Math.max(0, Math.min(1, progress.pct / 5 - i)) } as React.CSSProperties} />
                ))}
              </div>
              <figcaption>
                <strong>
                  {progress.pct}% {progress.label}
                </strong>
              </figcaption>
            </figure>
          )}
        </Chapter>
      )}
      {why && (
        <Chapter title="Why now">
          <StoryText text={why} className="nvs-prose" />
          <p className="nvs-note">This is the founder's view of the market. Our team has not checked it.</p>
        </Chapter>
      )}
      {photos.length > 0 && (
        <figure className="nvs-figure nvs-wrap nvs-photos">
          <div>
            {photos.slice(0, 3).map((p) => (
              <img key={p.url} src={p.url} alt={p.caption ?? ''} loading="lazy" />
            ))}
          </div>
          <figcaption>
            <p>Pictures sent with this venture. Our team has not confirmed that they show this business.</p>
          </figcaption>
        </figure>
      )}
    </div>
  );
};

/** Every part of the amount at its true size next to the others. */
export const SpendPicture: React.FC<{ items: Array<UseOfFundsData['allocationItems'][number] & { size: number }> }> = ({ items }) => {
  const total = items.reduce((sum, it) => sum + it.size, 0);
  return (
    <div className="nvs-spend" role="list">
      {items.map((it) => (
        <div key={it.item} role="listitem" style={{ flexGrow: it.size, '--share': it.size / total } as React.CSSProperties}>
          <span className="nvs-spend-block" aria-hidden="true" />
          <strong>{it.amountDisplay}</strong>
          <span>
            {it.item.replace(/^100% fund deployment into /i, '').replace(/^./, (c) => c.toUpperCase())}
            {it.timingMonth ? `, ${it.timingMonth}` : ''}
          </span>
        </div>
      ))}
    </div>
  );
};

const STEP_WORDS: Array<[RegExp, string]> = [
  [/^P&A costs$/i, 'Cinema release and advertising costs'],
  [/^investor principal recoupment/i, 'Investors get back what they put in'],
  [/^talent backend pool$/i, 'Actors and crew who were promised a share'],
  [/^equity profit split$/i, 'What is left is profit, and it is shared'],
];
const plainStep = (text: string) => STEP_WORDS.find(([pattern]) => pattern.test(text))?.[1] ?? text;

const LoanCalendar: React.FC<{ loan: Extract<MoneyBack, { kind: 'loan' }> }> = ({ loan: { principal, months, plan } }) => {
  const ref = useRef<HTMLElement>(null);
  const small = useSmall(ref);
  const W = small ? 400 : 860;
  const w = W / months;
  const H = !plan ? 70 : plan.type === 'EMI' ? 110 : small ? 210 : 300;
  const most = plan ? plan.monthly + plan.atEnd : 1;
  return (
    <figure ref={ref} className="nvs-figure">
      <svg viewBox={`0 0 ${W} ${H + 30}`} aria-hidden="true">
        <pattern id="nvs-stripes" width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width={3} height={8} className="nvs-investor" />
        </pattern>
        <line x1={0} x2={W} y1={H} y2={H} className="nvs-base" />
        {range(months).map((i) => {
          const last = i === months - 1;
          const monthly = plan ? Math.max(3, (plan.monthly / most) * H) : H;
          return (
            <g key={i}>
              {plan && plan.atEnd > 0 && last && <rect x={i * w + 2} y={0} width={w - 4} height={H - monthly - 3} className="nvs-investor" />}
              <rect x={i * w + 2} y={H - monthly} width={w - 4} height={monthly} className={plan ? 'nvs-investor' : 'nvs-hatch'} />
              {(i === 0 || (i + 1) % (months > 48 ? 12 : 6) === 0) && (
                <text x={i * w + w / 2} y={H + 21} textAnchor={i === 0 ? 'start' : last ? 'end' : 'middle'} dx={i === 0 ? -w / 2 : last ? w / 2 : 0} fontSize={14} className="nvs-room">
                  {i === 0 ? 'Month 1' : i + 1}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <figcaption>
        {plan ? (
          <>
            <strong>
              {plan.type === 'EMI'
                ? `${formatINR(plan.monthly)} each month for ${months} months`
                : `${formatINR(plan.monthly)} each month, then ${formatINR(principal)} in month ${months}`}
            </strong>
            <p>
              Calculated from the founder's terms, for the whole loan. If every payment is made, {formatINR(principal)} lent brings back{' '}
              {formatINR(plan.total)} before tax.{' '}
              {plan.type === 'EMI' ? 'Each payment is part interest and part of the loan itself.' : 'Most of it comes only at the very end.'}
            </p>
          </>
        ) : (
          <>
            <strong>{months} months, payments not confirmed yet</strong>
            <p>The striped bars show that the founder has not confirmed how much is paid each month.</p>
          </>
        )}
      </figcaption>
    </figure>
  );
};

const ShareSquares: React.FC<{ share: Extract<MoneyBack, { kind: 'share' }> }> = ({ share }) => (
  <figure className="nvs-figure">
    <div className="nvs-hundred" aria-hidden="true">
      {range(100).map((i) => (
        <i
          key={i}
          style={
            {
              '--sure': Math.max(0, Math.min(1, share.from - i)),
              '--maybe': Math.max(0, Math.min(1, share.to - i)),
            } as React.CSSProperties
          }
        />
      ))}
    </div>
    <figcaption>
      <strong>
        {share.from === share.to ? `${share.from}%` : `${share.from}% to ${share.to}%`} of the company
      </strong>
      <p>
        One square is 1%. This is the share offered for the full amount. If you put in part of it, you get part of the share.
        {share.from !== share.to ? ' The striped part is not agreed yet.' : ''}
      </p>
    </figcaption>
  </figure>
);

const howItWorks = (money: MoneyBack): string => {
  switch (money.kind) {
    case 'loan':
      if (!money.plan) return `This is a loan at ${money.ratePct}% a year, to be repaid within ${money.months} months.`;
      return money.plan.type === 'EMI'
        ? `This is a loan at ${money.ratePct}% a year. The business pays the same amount every month (EMI), and after ${money.months} months the loan is fully repaid.`
        : `This is a loan at ${money.ratePct}% a year. You lend the money, the business pays you interest every month, and it returns the full amount after ${money.months} months.`;
    case 'order':
      return 'You are paid from what the film earns. Money is paid out in this order, and each step must be covered before the next one gets anything.';
    case 'share':
      return 'You would own part of the company. You earn when it pays out profit, or if you later sell your share for more than you paid. There is no fixed date for getting your money back.';
  }
};

export const MoneyBackChapter: React.FC<{ money: MoneyBack | null; offer: string; conflict?: string | null }> = ({ money, offer, conflict }) => (
  <Chapter id="sec-money-back" title="How your money could come back">
    <p className="nvs-prose">{money ? howItWorks(money) : 'The founder has described the offer, but the exact terms are not confirmed yet. We draw them once they are.'}</p>
    {money?.kind === 'loan' && <LoanCalendar loan={money} />}
    {money?.kind === 'share' && <ShareSquares share={money} />}
    {money?.kind === 'order' && (
      <ol className="nvs-order">
        {money.steps.map((step) => (
          <li key={step.text} className={step.isInvestor ? 'is-investor' : undefined}>
            <span>{plainStep(step.text)}</span>
          </li>
        ))}
      </ol>
    )}
    {conflict && <p className="nvs-warning">{conflict}</p>}
    {offer && (
      <div className="nvs-quote">
        <h3>In the founder's words</h3>
        <StoryText text={offer} />
      </div>
    )}
  </Chapter>
);

/** What stands behind the investor's money, at the same scale as the money itself. */
export const SecurityPicture: React.FC<{ security: Security }> = ({ security: { value, asked, what } }) => {
  if (!value || !asked) {
    return (
      <div className="nvs-prose">
        <StoryText text={what} />
        <p className="nvs-note">This is what the founder offers as security. Its value is not confirmed, so we do not compare it with the amount asked for.</p>
      </div>
    );
  }
  const most = Math.max(value, asked);
  const times = value / asked;
  return (
    <figure className="nvs-figure nvs-security">
      <div>
        <span style={{ width: `${(asked / most) * 100}%` }} className="nvs-bar-investor" />
        <strong>{formatINR(asked)} asked from investors</strong>
      </div>
      <div>
        <span style={{ width: `${(value / most) * 100}%` }} className="nvs-bar-security" />
        <strong>{formatINR(value)} security, at the founder's value</strong>
      </div>
      <figcaption>
        <StoryText text={what} />
        <p>
          {times >= 1
            ? `If it sold for this value, it would cover the full amount ${times.toFixed(1).replace(/\.0$/, '')} times. A real sale takes time and can bring in less.`
            : `If it sold for this value, it would cover ${Math.round(times * 100)}% of the full amount. The rest would not be covered.`}
        </p>
      </figcaption>
    </figure>
  );
};

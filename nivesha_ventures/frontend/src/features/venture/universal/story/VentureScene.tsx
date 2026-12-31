import React, { useEffect, useRef, useState } from 'react';
import { formatINR } from '../../../../shared/formatters';
import type { Scene } from './storyFacts';

type Tone = 'investor' | 'ink' | 'mid' | 'open' | 'unsure';

interface Group {
  key: string;
  tone: Tone;
  text: string;
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** What the picture shows, in words. Read out by screen readers and printed under the drawing. */
export function describeScene(scene: Scene): { title: string; groups: Group[]; note?: string } {
  switch (scene.kind) {
    case 'plots': {
      const rest = scene.total - scene.sold - scene.pledged;
      return {
        title: `All ${scene.total} plots`,
        groups: [
          { key: 'sold', tone: 'ink' as const, text: `${scene.sold} already sold` },
          { key: 'pledged', tone: 'investor' as const, text: `${scene.pledged} set aside as security for investors` },
          { key: 'rest', tone: 'open' as const, text: `${rest} others` },
        ].filter((g) => !g.text.startsWith('0 ')),
        note: 'The plot counts are real. Their positions are not the site plan.',
      };
    }
    case 'units':
      return {
        title: `${scene.total} units, ${formatINR(scene.unitPrice)} each`,
        groups: [{ key: 'units', tone: 'investor', text: 'One frame is one unit you can buy' }],
      };
    case 'output':
      return {
        title: `${scene.perMonth.toLocaleString('en-IN')} pairs a month`,
        groups: [{ key: 'pairs', tone: 'ink', text: `One shoe is ${scene.each.toLocaleString('en-IN')} pairs` }],
        note: 'This is how many the plant can make in a month, as the founder states it. It is not the number sold.',
      };
    case 'home':
      return {
        title: `The loan next to the home that secures it`,
        groups: [
          { key: 'loan', tone: 'investor', text: `${formatINR(scene.loan)} loan` },
          { key: 'home', tone: 'open', text: `${formatINR(scene.value)} home, at the value the founder gave` },
        ],
        note: 'The floor plan is only a sketch. The shaded part is to scale.',
      };
    case 'orders':
      return {
        title: `${scene.perDay} orders on one day, from ${scene.hubs} small storerooms`,
        groups: [
          { key: 'orders', tone: 'ink', text: 'One dot is one order' },
          { key: 'hubs', tone: 'open', text: 'Storeroom' },
        ],
        note: 'The number of dots is real. Their positions are not a map.',
      };
    case 'beds':
      return { title: `All ${scene.beds} hospital beds`, groups: [{ key: 'beds', tone: 'ink', text: 'One mark is one bed' }] };
    case 'seats':
      return {
        title: `The new place, with ${scene.seats} seats`,
        groups: [{ key: 'seats', tone: 'unsure', text: 'Not built yet' }],
        note: 'The number of seats is real. The room layout is only a sketch.',
      };
    case 'pieces':
      return {
        title: `${formatINR(scene.target)} in pieces of ${formatINR(scene.piece)}`,
        groups: [
          { key: 'one', tone: 'investor', text: 'The smallest amount from one investor' },
          { key: 'rest', tone: 'open', text: 'The rest of the amount needed' },
        ],
      };
  }
}

const Plots: React.FC<{ scene: Extract<Scene, { kind: 'plots' }>; small: boolean }> = ({ scene, small }) => {
  const perRow = small ? 12 : 36;
  const W = small ? 400 : 1200;
  const w = W / (perRow + (small ? 1 : 3));
  const h = small ? 40 : 58;
  const road = small ? 24 : 34;
  const rows = Math.ceil(scene.total / perRow);
  const top = (row: number) => row * h + Math.ceil(row / 2) * road;
  const H = top(rows - 1) + h + (rows % 2 === 0 ? 0 : road);
  const lane = small ? perRow + 1 : 12;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {range(Math.ceil((rows + 1) / 2)).map((i) => {
        const y = i === 0 ? null : top(i * 2 - 1) - road / 2;
        return y === null ? null : <line key={i} x1={0} x2={W} y1={y} y2={y} className="nvs-road" />;
      })}
      {range(scene.total).map((i) => {
        const row = Math.floor(i / perRow);
        const col = i % perRow;
        const x = col * w + Math.floor(col / lane) * w + 2;
        const group = i < scene.sold ? 'sold' : i < scene.sold + scene.pledged ? 'pledged' : 'rest';
        const tone = group === 'sold' ? 'ink' : group === 'pledged' ? 'investor' : 'open';
        return <rect key={i} x={x} y={top(row) + 2} width={w - 4} height={h - 4} data-g={group} className={`nvs-${tone}`} />;
      })}
    </svg>
  );
};

const Units: React.FC<{ scene: Extract<Scene, { kind: 'units' }>; small: boolean; chosen: number }> = ({ scene, small, chosen }) => {
  const perRow = small ? 6 : 12;
  const W = small ? 400 : 1200;
  const w = W / perRow;
  const frame = w * 0.62;
  const edge = small ? 12 : 20;
  const strip = frame + edge * 2;
  const gap = small ? 12 : 22;
  const rows = Math.ceil(scene.total / perRow);
  return (
    <svg viewBox={`0 0 ${W} ${rows * strip + (rows - 1) * gap}`} aria-hidden="true">
      {range(rows).map((r) => {
        const inRow = Math.min(perRow, scene.total - r * perRow);
        const y = r * (strip + gap);
        const holes = inRow * 4;
        return (
          <g key={r}>
            <rect x={0} y={y} width={inRow * w} height={strip} className="nvs-ink" />
            {range(holes).map((i) =>
              [y + edge * 0.28, y + strip - edge * 0.72].map((hy) => (
                <rect key={`${i}-${hy}`} x={(i + 0.28) * (w / 4)} y={hy} width={(w / 4) * 0.44} height={edge * 0.44} rx={1.5} className="nvs-hole" />
              ))
            )}
            {range(inRow).map((i) => {
              const n = r * perRow + i;
              return <rect key={n} x={i * w + 3} y={y + edge} width={w - 6} height={frame} data-g="units" className={n < chosen ? 'nvs-investor' : 'nvs-frame'} />;
            })}
          </g>
        );
      })}
    </svg>
  );
};

const SHOE = 'M1 21 C0 15 2 9 4 5 C6 7 9 7 12 5 L15 2 L20 1 C23 6 28 10 35 13 C42 15 51 15 56 18 C59 20 60 22 60 24 L60 26 C60 28 58 29 56 29 L4 29 C2 29 0 27 1 24 Z';

const Output: React.FC<{ scene: Extract<Scene, { kind: 'output' }>; small: boolean }> = ({ scene, small }) => {
  const total = Math.round(scene.perMonth / scene.each);
  const perRow = small ? 14 : 35;
  const W = small ? 400 : 1200;
  const w = W / perRow;
  const h = w * 0.78;
  const size = (w * 0.82) / 60;
  return (
    <svg viewBox={`0 0 ${W} ${Math.ceil(total / perRow) * h}`} aria-hidden="true">
      {range(total).map((i) => (
        <path key={i} d={SHOE} data-g="pairs" className="nvs-ink" transform={`translate(${((i % perRow) * w).toFixed(1)} ${(Math.floor(i / perRow) * h).toFixed(1)}) scale(${size.toFixed(3)})`} />
      ))}
    </svg>
  );
};

const Home: React.FC<{ scene: Extract<Scene, { kind: 'home' }>; small: boolean }> = ({ scene, small }) => {
  const share = scene.loan / scene.value;
  const W = small ? 400 : 1200;
  const H = small ? 250 : 430;
  const label = small ? 13 : 19;
  const px = (n: number) => (n / 100) * W;
  const py = (n: number) => (n / 100) * H;
  const rooms: Array<[number, number, string]> = [
    [13, 24, 'Bedroom'], [37, 24, 'Bedroom'], [62, 24, 'Kitchen'], [86, 24, 'Bedroom'], [25, 78, 'Hall'], [66, 78, 'Dining'], [90, 78, 'Balcony'],
  ];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <rect x={3} y={3} width={W - 6} height={H - 6} data-g="home" className="nvs-floor" />
      <rect x={3} y={3} width={(W - 6) * share} height={H - 6} data-g="loan" className="nvs-investor" />
      <g className="nvs-wall">
        <rect x={3} y={3} width={W - 6} height={H - 6} />
        <path d={`M${px(25)} 3 V${py(50)} M${px(50)} 3 V${py(34)} M${px(74)} 3 V${py(50)} M3 ${py(50)} H${px(17)} M${px(23)} ${py(50)} H${px(42)} M${px(68)} ${py(50)} H${px(77)} M${px(83)} ${py(50)} H${W - 3} M${px(82)} ${py(100) - 3} V${py(84)} M${px(82)} ${py(66)} V${py(50)}`} />
        <path d={`M${px(17)} ${py(50)} A${px(6)} ${px(6)} 0 0 1 ${px(23)} ${py(50) + px(6)} V${py(50)} M${px(77)} ${py(50)} A${px(6)} ${px(6)} 0 0 1 ${px(83)} ${py(50) + px(6)} V${py(50)}`} className="nvs-door" />
      </g>
      {rooms.map(([x, y, name], i) => (
        <text key={i} x={px(x)} y={py(y)} fontSize={label} textAnchor="middle" className="nvs-room">
          {name}
        </text>
      ))}
    </svg>
  );
};

const Orders: React.FC<{ scene: Extract<Scene, { kind: 'orders' }>; small: boolean }> = ({ scene, small }) => {
  const W = small ? 400 : 1200;
  const perLine = small ? Math.min(2, scene.hubs) : scene.hubs;
  const cell = W / perLine;
  const R = Math.min(cell / 2 - 8, small ? 92 : 190);
  const lines = Math.ceil(scene.hubs / perLine);
  const dot = small ? 2.6 : 4.4;
  const mapH = lines * (R * 2 + 12);
  return (
    <svg viewBox={`0 0 ${W} ${mapH}`} aria-hidden="true">
      {range(scene.hubs).map((hub) => {
        const line = Math.floor(hub / perLine);
        const inLine = Math.min(perLine, scene.hubs - line * perLine);
        const cx = W / 2 + (hub % perLine - (inLine - 1) / 2) * cell;
        const cy = line * (R * 2 + 12) + R + 6;
        const n = Math.floor(scene.perDay / scene.hubs) + (hub < scene.perDay % scene.hubs ? 1 : 0);
        return (
          <g key={hub}>
            <circle cx={cx} cy={cy} r={R} className="nvs-reach" />
            {range(n).map((i) => {
              const r = (small ? 13 : 24) + (R - (small ? 18 : 34)) * Math.sqrt((i + 0.5) / n);
              const a = i * 2.39996 + hub;
              return <circle key={i} cx={+(cx + r * Math.cos(a)).toFixed(1)} cy={+(cy + r * Math.sin(a)).toFixed(1)} r={dot} data-g="orders" className="nvs-ink" />;
            })}
            <rect x={cx - (small ? 7 : 12)} y={cy - (small ? 7 : 12)} width={small ? 14 : 24} height={small ? 14 : 24} data-g="hubs" className="nvs-open" />
          </g>
        );
      })}
    </svg>
  );
};

const Beds: React.FC<{ scene: Extract<Scene, { kind: 'beds' }>; small: boolean }> = ({ scene, small }) => {
  const perRow = small ? 12 : 30;
  const W = small ? 400 : 1200;
  const w = W / perRow;
  const h = small ? 46 : 78;
  const rows = Math.ceil(scene.beds / perRow);
  const aisle = small ? 14 : 26;
  const top = (r: number) => r * h + Math.floor(r / 2) * aisle;
  return (
    <svg viewBox={`0 0 ${W} ${top(rows - 1) + h}`} aria-hidden="true">
      {range(scene.beds).map((i) => {
        const r = Math.floor(i / perRow);
        const x = (i % perRow) * w + w * 0.14;
        const y = top(r) + 3;
        const headUp = r % 2 === 0;
        const bh = h - 8;
        return (
          <g key={i} data-g="beds" className="nvs-ink">
            <rect x={x} y={y} width={w * 0.72} height={bh} rx={3} />
            <rect x={x + w * 0.12} y={headUp ? y + 4 : y + bh - bh * 0.2 - 4} width={w * 0.48} height={bh * 0.2} rx={2} className="nvs-pillow" />
          </g>
        );
      })}
    </svg>
  );
};

const Seats: React.FC<{ scene: Extract<Scene, { kind: 'seats' }>; small: boolean }> = ({ scene, small }) => {
  // Mostly tables for four, some for two; the seats always add up to the founder's number
  const fours = Math.floor((scene.seats * 0.8) / 4);
  const left = scene.seats - fours * 4;
  const tables = [...range(fours).map(() => 4), ...range(Math.floor(left / 2)).map(() => 2), ...(left % 2 ? [1] : [])];
  const W = small ? 400 : 1200;
  const perRow = small ? 5 : 11;
  const cell = (W - 40) / perRow;
  const size = small ? 28 : 44;
  const rowH = small ? 74 : 124;
  const rows = Math.ceil(tables.length / perRow);
  const H = rows * rowH + 40;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <rect x={3} y={3} width={W - 6} height={H - 6} className="nvs-planned" />
      {tables.map((n, i) => {
        const cx = 20 + ((i % perRow) + 0.5) * cell;
        const cy = 20 + (Math.floor(i / perRow) + 0.5) * rowH;
        const c = size * 0.2;
        const d = size * 0.78;
        const chairs = [[-d, 0], [d, 0], [0, -d], [0, d]].slice(0, n);
        return (
          <g key={i} data-g="seats">
            <rect x={cx - size / 2} y={cy - size / 2} width={size} height={size} rx={n === 4 ? 4 : size / 2} className="nvs-planned" />
            {chairs.map(([dx, dy], k) => (
              <circle key={k} cx={cx + dx} cy={cy + dy} r={c} className="nvs-chair" />
            ))}
          </g>
        );
      })}
    </svg>
  );
};

const Pieces: React.FC<{ scene: Extract<Scene, { kind: 'pieces' }>; small: boolean }> = ({ scene, small }) => {
  const W = small ? 400 : 1200;
  const n = scene.target / scene.piece;
  const perRow = Math.min(Math.ceil(n), small ? 5 : 10);
  const w = W / perRow;
  const h = small ? 60 : 96;
  const rows = Math.ceil(n / perRow);
  return (
    <svg viewBox={`0 0 ${W} ${rows * h}`} aria-hidden="true">
      {range(Math.ceil(n)).map((i) => {
        const part = Math.min(1, n - i);
        return (
          <rect key={i} x={(i % perRow) * w + 3} y={Math.floor(i / perRow) * h + 3} width={(w - 6) * part} height={h - 6} data-g={i === 0 ? 'one' : 'rest'} className={i === 0 ? 'nvs-investor' : 'nvs-open'} />
        );
      })}
    </svg>
  );
};

/** True when the drawing has little room, so it is drawn with fewer marks per row instead of being shrunk. */
export function useSmall(ref: React.RefObject<HTMLElement | null>, limit = 640): boolean {
  const [small, setSmall] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => setSmall(el.clientWidth > 0 && el.clientWidth < limit);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, limit]);
  return small;
}

/** The venture, drawn from its own numbers. */
export const VentureScene: React.FC<{ scene: Scene; chosenUnits?: number | null }> = ({ scene, chosenUnits = null }) => {
  const ref = useRef<HTMLElement>(null);
  const small = useSmall(ref);
  const [focus, setFocus] = useState<string | null>(null);
  const [ownUnits, setUnits] = useState(1);
  const units = chosenUnits ?? ownUnits;
  const { title, groups, note } = describeScene(scene);

  return (
    <figure ref={ref} className="nvs-figure nvs-scene" data-focus={focus ?? undefined}>
      {/* Pointing at a line of the key makes everything else in the drawing step back */}
      {focus && <style>{`.nvs-scene [data-g]:not([data-g="${focus}"]) { opacity: .16; }`}</style>}
      <div className="nvs-drawing">
        {scene.kind === 'plots' && <Plots scene={scene} small={small} />}
        {scene.kind === 'units' && <Units scene={scene} small={small} chosen={units} />}
        {scene.kind === 'output' && <Output scene={scene} small={small} />}
        {scene.kind === 'home' && <Home scene={scene} small={small} />}
        {scene.kind === 'orders' && <Orders scene={scene} small={small} />}
        {scene.kind === 'beds' && <Beds scene={scene} small={small} />}
        {scene.kind === 'seats' && <Seats scene={scene} small={small} />}
        {scene.kind === 'pieces' && <Pieces scene={scene} small={small} />}
      </div>
      <figcaption>
        <strong>{title}</strong>
        <ul className="nvs-key">
          {groups.map((g) => (
            <li key={g.key}>
              {groups.length > 1 ? (
                <button
                  type="button"
                  aria-pressed={focus === g.key}
                  onClick={() => setFocus((f) => (f === g.key ? null : g.key))}
                >
                  <i className={`nvs-swatch nvs-swatch-${g.tone}`} aria-hidden="true" />
                  {g.text}
                </button>
              ) : (
                <span>
                  <i className={`nvs-swatch nvs-swatch-${g.tone}`} aria-hidden="true" />
                  {g.text}
                </span>
              )}
            </li>
          ))}
        </ul>
        {scene.kind === 'units' && chosenUnits === null && (
          <div className="nvs-units">
            <button type="button" onClick={() => setUnits((u) => Math.max(1, u - 1))} disabled={units <= 1} aria-label="One unit less">
              −
            </button>
            <output aria-live="polite">
              {units} {units === 1 ? 'unit' : 'units'} would be {formatINR(units * scene.unitPrice)}
            </output>
            <button type="button" onClick={() => setUnits((u) => Math.min(scene.mostPerInvestor, u + 1))} disabled={units >= scene.mostPerInvestor} aria-label="One unit more">
              +
            </button>
          </div>
        )}
        {note && <p>{note}</p>}
      </figcaption>
    </figure>
  );
};

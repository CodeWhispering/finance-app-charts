import { useRef, useState, type MouseEvent } from 'react';
import { axisMoney, money } from '../format';
import { niceTicks } from './scale';

export type LinePoint = { key: string; label: string; value: number; projected?: boolean };

/**
 * Linha de valores em reais: trecho realizado sólido e projeção tracejada, linha do zero quando há
 * negativos e, opcionalmente, uma linha de referência (o alvo da meta). Régua e dica ao passar o mouse.
 */
export function MoneyLine({ points, title, height = 230, reference, marker, tickEvery }: { points: LinePoint[]; title: string; height?: number; reference?: { value: number; label: string }; marker?: { key: string; label: string }; tickEvery?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const W = 720;
  const H = height;
  const pad = { l: 66, r: 14, t: 16, b: 26 };
  const values = points.map((p) => p.value).concat(reference ? [reference.value] : []);
  const { ticks, min, max } = niceTicks(Math.min(...values), Math.max(...values));
  const x = (i: number) => pad.l + (points.length <= 1 ? (W - pad.l - pad.r) / 2 : (i / (points.length - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min || 1)) * (H - pad.t - pad.b);
  const seg = (idx: number[]) => idx.map((i, k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(points[i].value).toFixed(1)}`).join('');
  const real = points.map((p, i) => (!p.projected ? i : -1)).filter((i) => i >= 0);
  const lastReal = real.at(-1) ?? -1;
  const proj = points.map((p, i) => (p.projected ? i : -1)).filter((i) => i >= 0);
  const projPath = proj.length ? seg(lastReal >= 0 ? [lastReal, ...proj] : proj) : '';
  const base = y(Math.max(min, Math.min(max, 0)));
  const area = real.length > 1 ? `${seg(real)}L${x(lastReal)},${base}L${x(real[0])},${base}Z` : '';
  const every = tickEvery ?? Math.max(1, Math.ceil(points.length / 7));
  const onMove = (e: MouseEvent) => {
    const box = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  };
  const h = hover !== null ? points[hover] : null;
  const m = marker ? points.findIndex((p) => p.key === marker.key) : -1;
  return (
    <figure className="chart">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. ${points.map((p) => `${p.label}: ${money(p.value)}${p.projected ? ' (previsto)' : ''}`).join('; ')}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className={t === 0 && min < 0 ? 'zero' : 'grid'} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="axis">
              {axisMoney(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) =>
          i % every === 0 || (i === points.length - 1 && (points.length - 1) % every >= every / 2) ? (
            <text key={p.key} x={x(i)} y={H - 6} textAnchor={i === points.length - 1 && points.length > 1 ? 'end' : i === 0 && points.length > 1 ? 'start' : 'middle'} className="axis">
              {p.label}
            </text>
          ) : null,
        )}
        {reference && (
          <g>
            <line x1={pad.l} x2={W - pad.r} y1={y(reference.value)} y2={y(reference.value)} className="ref" />
            <text x={W - pad.r} y={y(reference.value) - 6} textAnchor="end" className="ref-label">
              {reference.label}
            </text>
          </g>
        )}
        {area && <path d={area} className="area" />}
        {real.length > 1 && <path d={seg(real)} className="line" />}
        {real.length === 1 && <circle cx={x(real[0])} cy={y(points[real[0]].value)} r={4} className="dot" />}
        {projPath && <path d={projPath} className="line line--proj" />}
        {m >= 0 && (
          <g className="marker">
            <circle cx={x(m)} cy={y(points[m].value)} r={5} />
            <text x={x(m)} y={y(points[m].value) + (points[m].value < (min + max) / 2 ? -12 : 20)} textAnchor={m > points.length * 0.8 ? 'end' : m < points.length * 0.2 ? 'start' : 'middle'}>
              {marker!.label}
            </text>
          </g>
        )}
        {h && hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} className="cross" />
            <circle cx={x(hover)} cy={y(h.value)} r={4.5} className="dot" />
          </g>
        )}
      </svg>
      {h && hover !== null && (
        <div className="tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <strong>{h.label}</strong> {money(h.value)}
          {h.projected && <span className="tip__muted"> · previsto</span>}
        </div>
      )}
      {(proj.length > 0 || reference) && (
        <figcaption className="legend">
          <span>
            <i className="key" /> realizado
          </span>
          {proj.length > 0 && (
            <span>
              <i className="key key--proj" /> previsto
            </span>
          )}
          {reference && (
            <span>
              <i className="key key--ref" /> {reference.label}
            </span>
          )}
        </figcaption>
      )}
    </figure>
  );
}

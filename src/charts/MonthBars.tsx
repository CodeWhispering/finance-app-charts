import { useState } from 'react';
import type { MonthTotals } from '../api';
import { axisMoney, money, monthShort } from '../format';
import { niceTicks } from './scale';

/** Receitas × despesas por mês: barras agrupadas (azul e laranja, paleta validada para daltonismo). */
export function MonthBars({ months, selected, onSelect }: { months: MonthTotals[]; selected?: string; onSelect?: (m: string) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 240;
  const pad = { l: 66, r: 10, t: 12, b: 28 };
  const { ticks, max } = niceTicks(0, Math.max(...months.flatMap((m) => [m.incomeCents, m.expenseCents])));
  const slot = (W - pad.l - pad.r) / months.length;
  const bw = Math.min(18, (slot - 10) / 2);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const bar = (x: number, v: number, cls: string) => {
    const top = y(v);
    const h = Math.max(0, H - pad.b - top);
    const r = Math.min(4, h, bw / 2);
    // canto arredondado só em cima, base reta no eixo
    return <path className={cls} d={`M${x},${H - pad.b}V${top + r}Q${x},${top} ${x + r},${top}H${x + bw - r}Q${x + bw},${top} ${x + bw},${top + r}V${H - pad.b}Z`} />;
  };
  const h = hover !== null ? months[hover] : null;
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Receitas e despesas por mês. ${months.map((m) => `${monthShort(m.month)}: receitas ${money(m.incomeCents)}, despesas ${money(m.expenseCents)}`).join('; ')}`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="axis">
              {axisMoney(t)}
            </text>
          </g>
        ))}
        {months.map((m, i) => {
          const cx = pad.l + slot * i + slot / 2;
          return (
            <g key={m.month} className={`mb${selected === m.month ? ' mb--sel' : ''}`} onMouseEnter={() => setHover(i)} onClick={() => onSelect?.(m.month)} style={{ cursor: onSelect ? 'pointer' : undefined }}>
              <rect x={pad.l + slot * i} y={pad.t} width={slot} height={H - pad.t - pad.b} className="hit" />
              {bar(cx - bw - 1, m.incomeCents, 'bar bar--in')}
              {bar(cx + 1, m.expenseCents, 'bar bar--out')}
              <text x={cx} y={H - 8} textAnchor="middle" className={`axis${selected === m.month ? ' axis--sel' : ''}`}>
                {monthShort(m.month)}
              </text>
            </g>
          );
        })}
      </svg>
      {h && hover !== null && (
        <div className="tip" style={{ left: `${((pad.l + slot * hover + slot / 2) / W) * 100}%` }}>
          <strong>{monthShort(h.month)}</strong> entrou {money(h.incomeCents)} · saiu {money(h.expenseCents)} · <span className={h.netCents >= 0 ? '' : 'tip__neg'}>sobrou {money(h.netCents)}</span>
        </div>
      )}
      <figcaption className="legend">
        <span>
          <i className="sw sw--in" /> receitas
        </span>
        <span>
          <i className="sw sw--out" /> despesas
        </span>
        {onSelect && <span className="muted">clique num mês para abrir</span>}
      </figcaption>
    </figure>
  );
}

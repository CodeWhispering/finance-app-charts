import type { ReactNode } from 'react';
import { change, money, pct } from '../format';

/** Número do mês com a variação contra o mês anterior. `goodWhenUp` diz se subir é bom (receita) ou ruim (despesa). */
export function Kpi({ label, cents, previous, goodWhenUp = true, note }: { label: string; cents: number; previous?: number; goodWhenUp?: boolean; note?: ReactNode }) {
  const c = previous === undefined ? null : change(cents, previous);
  const good = c === null ? null : goodWhenUp ? c >= 0 : c <= 0;
  return (
    <div className="kpi">
      <span className="kpi__label">{label}</span>
      <span className={`kpi__value${cents < 0 ? ' neg' : ''}`}>{money(cents)}</span>
      {c !== null ? (
        <span className={`kpi__delta ${good ? 'good' : 'bad'}`}>
          <span aria-hidden="true">{c >= 0 ? '▲' : '▼'}</span> {pct(c)} <span className="muted">vs. mês anterior</span>
        </span>
      ) : (
        note && <span className="kpi__delta muted">{note}</span>
      )}
    </div>
  );
}

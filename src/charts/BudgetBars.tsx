import type { BudgetLine } from '../api';
import { money } from '../format';

const STATUS: Record<string, { icon: string; text: string }> = {
  estourou: { icon: '▲', text: 'passou do limite' },
  perto: { icon: '●', text: 'perto do limite' },
  'ritmo alto': { icon: '↗', text: 'no ritmo de passar' },
  ok: { icon: '✓', text: 'dentro' },
};

/**
 * Gasto por categoria × orçamento: barra do gasto, traço do limite e situação com ícone e texto
 * (nunca só a cor). Sem orçamento, a barra é relativa ao maior gasto.
 */
export function BudgetBars({ lines, current }: { lines: BudgetLine[]; current: boolean }) {
  const max = Math.max(1, ...lines.map((l) => Math.max(l.spentCents, l.budgetCents)));
  if (!lines.length) return <p className="muted">Nenhuma despesa neste mês.</p>;
  return (
    <ul className="budget">
      {lines.map((l) => {
        const s = l.status ? STATUS[l.status] : null;
        return (
          <li key={l.key} className={`budget__row${l.status ? ` is-${l.status.replace(' ', '-')}` : ''}`}>
            <div className="budget__head">
              <span className="budget__name">{l.label}</span>
              <span className="budget__val">
                {money(l.spentCents)}
                {l.budgetCents > 0 && <span className="muted"> de {money(l.budgetCents)}</span>}
              </span>
            </div>
            <div className="budget__track" aria-hidden="true">
              <span className="budget__fill" style={{ width: `${(Math.min(l.spentCents, max) / max) * 100}%` }} />
              {l.budgetCents > 0 && <span className="budget__limit" style={{ left: `${(l.budgetCents / max) * 100}%` }} />}
            </div>
            {s && (
              <span className="budget__status">
                <span aria-hidden="true">{s.icon}</span> {s.text}
                {current && l.status === 'ritmo alto' && <> (deve fechar em {money(l.paceCents)})</>}
                {l.status === 'estourou' && <> em {money(l.spentCents - l.budgetCents)}</>}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

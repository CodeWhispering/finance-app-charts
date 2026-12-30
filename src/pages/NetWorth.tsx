import { useState } from 'react';
import { api, type NetWorth as NW } from '../api';
import { MoneyLine } from '../charts/MoneyLine';
import { change, money, monthShort, pct } from '../format';
import { useLoad } from '../hooks';

const KIND: Record<string, string> = { corrente: 'Conta corrente', poupanca: 'Poupança', carteira: 'Dinheiro', investimento: 'Investimentos', cartao: 'Cartão de crédito' };

export function NetWorth() {
  const [months, setMonths] = useState(12);
  const { data } = useLoad(() => api<NW>(`/patrimonio?meses=${months}`), [months]);
  const [table, setTable] = useState(false);
  if (!data) return <p className="muted">Carregando…</p>;
  const pts = data.points;
  const first = pts[0];
  const last = pts.at(-1)!;
  const c = change(last.netCents, first.netCents);
  const balance = (p: (typeof pts)[number], id: number) => p.byAccount.find((b) => b.id === id)?.balanceCents ?? 0;
  return (
    <>
      <div className="page-head">
        <h1>Patrimônio</h1>
        <div className="seg" role="group" aria-label="Período">
          {[6, 12, 24].map((n) => (
            <button key={n} aria-pressed={months === n} onClick={() => setMonths(n)}>
              {n} meses
            </button>
          ))}
        </div>
      </div>
      <div className="kpis kpis--3">
        <div className="kpi">
          <span className="kpi__label">Patrimônio hoje</span>
          <span className={`kpi__value${last.netCents < 0 ? ' neg' : ''}`}>{money(last.netCents)}</span>
          {c !== null && (
            <span className={`kpi__delta ${c >= 0 ? 'good' : 'bad'}`}>
              <span aria-hidden="true">{c >= 0 ? '▲' : '▼'}</span> {pct(c)} <span className="muted">em {months} meses ({money(last.netCents - first.netCents)})</span>
            </span>
          )}
        </div>
        <div className="kpi">
          <span className="kpi__label">O que você tem</span>
          <span className="kpi__value">{money(last.assetsCents)}</span>
          <span className="kpi__delta muted">contas, dinheiro e investimentos</span>
        </div>
        <div className="kpi">
          <span className="kpi__label">O que você deve</span>
          <span className="kpi__value">{money(last.debtsCents)}</span>
          <span className="kpi__delta muted">cartões, com as parcelas futuras</span>
        </div>
      </div>
      <section className="panel">
        <div className="panel__head">
          <h2>Patrimônio no fim de cada mês</h2>
          <button className="btn btn--ghost btn--sm" aria-expanded={table} onClick={() => setTable((t) => !t)}>
            {table ? 'Ver gráfico' : 'Ver tabela'}
          </button>
        </div>
        {!table ? (
          <MoneyLine title="Patrimônio no fim de cada mês" points={pts.map((p) => ({ key: p.month, label: monthShort(p.month), value: p.netCents }))} height={260} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Mês</th>
                  <th scope="col" className="num">
                    Tem
                  </th>
                  <th scope="col" className="num">
                    Deve
                  </th>
                  <th scope="col" className="num">
                    Patrimônio
                  </th>
                </tr>
              </thead>
              <tbody>
                {pts.map((p) => (
                  <tr key={p.month}>
                    <td>{monthShort(p.month)}</td>
                    <td className="num">{money(p.assetsCents)}</td>
                    <td className="num">{money(p.debtsCents)}</td>
                    <td className="num">
                      <strong>{money(p.netCents)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">No cartão, a compra parcelada conta inteira como dívida desde o dia da compra. Pagar a fatura não muda o patrimônio: o dinheiro sai da conta e a dívida diminui do mesmo tanto.</p>
      </section>
      <section className="panel">
        <h2>Por conta</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Conta</th>
                <th scope="col" className="num">
                  {monthShort(first.month)}
                </th>
                <th scope="col" className="num">
                  Hoje
                </th>
                <th scope="col" className="num">
                  Variação
                </th>
              </tr>
            </thead>
            <tbody>
              {data.accounts.map((a) => {
                const before = balance(first, a.id);
                const now = balance(last, a.id);
                return (
                  <tr key={a.id}>
                    <td>
                      {a.name} <span className="muted small">{KIND[a.kind]}</span>
                    </td>
                    <td className="num">{money(before)}</td>
                    <td className="num">{money(now)}</td>
                    <td className={`num ${now - before >= 0 ? 'pos' : 'neg'}`}>{money(now - before)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

import { api, type Summary, type Upcoming } from '../api';
import { BudgetBars } from '../charts/BudgetBars';
import { MoneyLine } from '../charts/MoneyLine';
import { MonthBars } from '../charts/MonthBars';
import { Kpi } from '../components/Kpi';
import { addMonths, dateBR, dayMonth, money, monthLabel } from '../format';
import { useLoad } from '../hooks';

export function MonthNav({ month, setMonth, today }: { month: string; setMonth: (m: string) => void; today: string }) {
  const cur = today.slice(0, 7);
  return (
    <div className="month-nav">
      <button className="icon-btn" aria-label="Mês anterior" onClick={() => setMonth(addMonths(month, -1))}>
        ‹
      </button>
      <span className="month-nav__label" aria-live="polite">
        {monthLabel(month)}
      </span>
      <button className="icon-btn" aria-label="Próximo mês" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= cur}>
        ›
      </button>
      {month !== cur && (
        <button className="btn btn--ghost btn--sm" onClick={() => setMonth(cur)}>
          Hoje
        </button>
      )}
    </div>
  );
}

export function Overview({ month, setMonth, today, onToast }: { month: string; setMonth: (m: string) => void; today: string; onToast: (m: string) => void }) {
  const { data, error, reload } = useLoad(() => api<Summary>(`/resumo?mes=${month}`), [month]);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Carregando…</p>;
  const cf = data.cashflow;
  const t = data.totals;
  const empty = !data.accounts.length;
  const launch = async (u: Upcoming) => {
    try {
      await api(`/fixas/${u.id}/lancar`, { method: 'POST', body: { mes: month } });
      onToast(`Lançado: ${u.description}.`);
      reload();
    } catch (e) {
      onToast((e as Error).message);
    }
  };
  return (
    <>
      <div className="page-head">
        <h1>Visão geral</h1>
        <MonthNav month={month} setMonth={setMonth} today={today} />
      </div>
      {empty && (
        <section className="panel empty">
          <h2>Comece pelas suas contas</h2>
          <p>Cadastre a conta corrente, a poupança e o cartão de crédito (com o dia de fechamento e de vencimento). Depois lance os gastos ou importe o extrato OFX ou CSV do banco.</p>
          <a className="btn" href="#/contas">
            Cadastrar contas
          </a>
        </section>
      )}
      <div className="kpis">
        <Kpi label="Receitas" cents={t.incomeCents} previous={data.previous.incomeCents} />
        <Kpi label="Despesas" cents={t.expenseCents} previous={data.previous.expenseCents} goodWhenUp={false} />
        <Kpi label="Sobrou" cents={t.netCents} note={data.savingsRate !== null ? `${Math.round(data.savingsRate * 100)}% do que entrou` : 'sem receitas no mês'} />
        {cf.current ? <Kpi label="Previsto no fim do mês" cents={cf.endCents} note={`hoje: ${money(cf.todayCents ?? 0)} nas contas`} /> : <Kpi label="Saldo no fim do mês" cents={cf.endCents} note="corrente, poupança e dinheiro" />}
      </div>

      <div className="two two--wide">
        <section className="panel">
          <div className="panel__head">
            <h2>Saldo das contas no mês</h2>
            <span className="muted small">corrente, poupança e dinheiro</span>
          </div>
          <MoneyLine
            title="Saldo das contas por dia"
            points={cf.days.map((d) => ({ key: d.date, label: dayMonth(d.date), value: d.balanceCents, projected: d.projected }))}
            marker={cf.current && cf.lowest.balanceCents < cf.endCents ? { key: cf.lowest.date, label: `menor: ${money(cf.lowest.balanceCents)}` } : undefined}
          />
          {cf.current && cf.lowest.balanceCents < 0 && (
            <p className="alert" role="alert">
              <span aria-hidden="true">▲</span> O saldo fica negativo em {dateBR(cf.lowest.date)} se tudo for pago como previsto.
            </p>
          )}
        </section>
        <section className="panel">
          <h2>{cf.current ? 'Ainda este mês' : 'Contas do mês'}</h2>
          {!cf.current ? (
            <p className="muted">A previsão é feita só para o mês atual.</p>
          ) : !cf.upcoming.length ? (
            <p className="muted">Nada pendente: todas as contas fixas foram lançadas e não há fatura em aberto vencendo no mês.</p>
          ) : (
            <ul className="upcoming">
              {cf.upcoming.map((u) => (
                <li key={`${u.kind}-${u.id}-${u.ref ?? ''}`} className={u.late ? 'is-late' : ''}>
                  <span className="upcoming__date">{dayMonth(u.date)}</span>
                  <span className="upcoming__desc">
                    {u.description}
                    <span className="muted small">{u.kind === 'fatura' ? ` · fatura ${u.status}` : ' · conta fixa'}{u.late ? ' · atrasada' : ''}</span>
                  </span>
                  <span className={`upcoming__val ${u.amountCents < 0 ? 'neg' : 'pos'}`}>{money(u.amountCents)}</span>
                  {u.kind === 'fixa' ? (
                    <button className="btn btn--ghost btn--sm" onClick={() => launch(u)}>
                      Lançar
                    </button>
                  ) : (
                    <a className="btn btn--ghost btn--sm" href={`#/contas/${u.id}`}>
                      Ver fatura
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="two">
        <section className="panel">
          <div className="panel__head">
            <h2>Gastos por categoria</h2>
            <a href="#/planejamento" className="small">
              Ajustar orçamento
            </a>
          </div>
          <BudgetBars lines={data.budget} current={cf.current} />
        </section>
        <section className="panel">
          <h2>Receitas e despesas</h2>
          <MonthBars months={data.months} selected={month} onSelect={setMonth} />
          <p className="muted small">Transferências entre suas contas e pagamentos de fatura não contam como despesa: a compra no cartão já contou no dia em que foi feita.</p>
        </section>
      </div>
    </>
  );
}

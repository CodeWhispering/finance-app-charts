import { useState } from 'react';
import { api, type Account, type Category, type Tx } from '../api';
import { TxForm } from '../components/TxForm';
import { dateBR, money } from '../format';
import { useLoad } from '../hooks';
import { MonthNav } from './Overview';

export function Transactions({ month, setMonth, today, onToast, initialAccount = '' }: { month: string; setMonth: (m: string) => void; today: string; onToast: (m: string) => void; initialAccount?: string }) {
  const [conta, setConta] = useState(initialAccount);
  const [categoria, setCategoria] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Tx | null>(null);
  const refs = useLoad(() => Promise.all([api<Account[]>('/contas?arquivadas=1'), api<Category[]>('/categorias')]), []);
  const list = useLoad(() => api<Tx[]>(`/lancamentos?mes=${month}&conta=${conta}&categoria=${categoria}&q=${encodeURIComponent(q)}`), [month, conta, categoria, q]);
  if (!refs.data) return <p className="muted">Carregando…</p>;
  const [accounts, categories] = refs.data;
  // sem filtro de conta, a transferência aparece uma vez (pela conta de onde saiu)
  const all = list.data ?? [];
  const rows = conta ? all : all.filter((t) => !(t.kind === 'transferencia' && t.amountCents > 0 && all.some((o) => o.id === t.transferId)));
  const isTransfer = (t: Tx) => t.kind === 'transferencia';
  const inSum = rows.filter((t) => t.kind === 'receita').reduce((a, t) => a + t.amountCents, 0);
  const outSum = rows.filter((t) => t.kind === 'despesa').reduce((a, t) => a - t.amountCents, 0);
  const byDate = new Map<string, Tx[]>();
  for (const t of rows) byDate.set(t.date, [...(byDate.get(t.date) ?? []), t]);
  const remove = async (t: Tx) => {
    const all = t.groupId && window.confirm(`“${t.description}” é parcela ${t.installment}/${t.installments}. OK exclui a compra inteira; Cancelar pergunta se quer excluir só esta parcela.`);
    if (!all && !window.confirm(t.groupId ? 'Excluir só esta parcela?' : isTransfer(t) ? 'Excluir a transferência (as duas contas)?' : `Excluir “${t.description}”?`)) return;
    await api(`/lancamentos/${t.id}${all ? '?parcelas=todas' : ''}`, { method: 'DELETE' });
    onToast('Lançamento excluído.');
    list.reload();
  };
  const done = (msg: string) => {
    onToast(msg);
    setEditing(null);
    list.reload();
  };
  return (
    <>
      <div className="page-head">
        <h1>Lançamentos</h1>
        <MonthNav month={month} setMonth={setMonth} today={today} />
      </div>
      <TxForm key={editing?.id ?? 'novo'} accounts={accounts} categories={categories} today={today} editing={editing} onDone={done} onCancel={editing ? () => setEditing(null) : undefined} />
      <section className="panel">
        <div className="filters">
          <select value={conta} onChange={(e) => setConta(e.target.value)} aria-label="Filtrar por conta">
            <option value="">Todas as contas</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)} aria-label="Filtrar por categoria">
            <option value="">Todas as categorias</option>
            {categories.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" aria-label="Buscar lançamentos" />
          <span className="grow" />
          <span className="small">
            entrou <strong className="pos">{money(inSum)}</strong> · saiu <strong className="neg">{money(outSum)}</strong>
          </span>
        </div>
        {!rows.length ? (
          <p className="muted">Nenhum lançamento {q || conta || categoria ? 'com esses filtros' : 'neste mês'}.</p>
        ) : (
          [...byDate].map(([date, txs]) => (
            <div key={date} className="day">
              <h3 className="day__head">{dateBR(date)}</h3>
              <ul className="txs">
                {txs.map((t) => (
                  <li key={t.id} className="tx">
                    <div className="tx__main">
                      <span className="tx__desc">
                        {t.description}
                        {t.installments && (
                          <span className="tag">
                            {t.installment}/{t.installments}
                          </span>
                        )}
                        {t.recurringId && <span className="tag">fixa</span>}
                      </span>
                      <span className="muted small">
                        {isTransfer(t) ? (t.amountCents < 0 ? `${t.accountName} → ${t.otherAccountName}` : `${t.otherAccountName} → ${t.accountName}`) : `${t.categoryLabel} · ${t.accountName}`}
                        {t.statement && !isTransfer(t) && ` · fatura ${t.statement.slice(5)}/${t.statement.slice(2, 4)}`}
                      </span>
                    </div>
                    <span className={`tx__val ${isTransfer(t) ? 'muted' : t.amountCents < 0 ? 'neg' : 'pos'}`}>{money(t.amountCents)}</span>
                    <div className="tx__actions">
                      <button className="link-btn" onClick={() => (setEditing(t), window.scrollTo?.({ top: 0, behavior: 'smooth' }))} aria-label={`Editar ${t.description}`}>
                        Editar
                      </button>
                      <button className="link-btn danger" onClick={() => remove(t)} aria-label={`Excluir ${t.description}`}>
                        Excluir
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </>
  );
}

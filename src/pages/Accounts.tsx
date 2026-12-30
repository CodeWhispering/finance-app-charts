import { useState, type FormEvent } from 'react';
import { api, type Account, type Category } from '../api';
import { Field } from '../components/Field';
import { ImportDialog } from '../components/ImportDialog';
import { dayMonth, money } from '../format';
import { useLoad, useSubmit } from '../hooks';

const GROUPS: [string, (a: Account) => boolean][] = [
  ['Disponível', (a) => ['corrente', 'poupanca', 'carteira'].includes(a.kind)],
  ['Investimentos', (a) => a.kind === 'investimento'],
  ['Cartões de crédito', (a) => a.kind === 'cartao'],
];

export function LimitBar({ a }: { a: Account }) {
  const used = a.committedCents ?? 0;
  const limit = a.limitCents ?? 1;
  return (
    <div className="limit">
      <div className="limit__track" role="img" aria-label={`Limite usado: ${money(used)} de ${money(limit)}`}>
        <span style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
      </div>
      <span className="small">
        usado {money(used)} · <strong>disponível {money(a.availableCents ?? 0)}</strong> de {money(limit)}
      </span>
    </div>
  );
}

function AccountForm({ today, onDone }: { today: string; onDone: (m: string) => void }) {
  const [v, setV] = useState({ nome: '', tipo: 'corrente', saldoInicial: '', inicio: today, limite: '', fechamento: '', vencimento: '' });
  const { errors, busy, run } = useSubmit();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const isCard = v.tipo === 'cartao';
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = isCard ? { nome: v.nome, tipo: v.tipo, inicio: v.inicio, limite: v.limite, fechamento: v.fechamento, vencimento: v.vencimento, saldoInicial: v.saldoInicial ? `-${v.saldoInicial}` : undefined } : { nome: v.nome, tipo: v.tipo, inicio: v.inicio, saldoInicial: v.saldoInicial || '0' };
    if (await run(() => api('/contas', { method: 'POST', body }))) {
      onDone(`Conta “${v.nome}” criada.`);
      setV({ ...v, nome: '', saldoInicial: '', limite: '', fechamento: '', vencimento: '' });
    }
  };
  return (
    <form className="panel form" onSubmit={submit} noValidate>
      <h2>Nova conta</h2>
      <div className="grid">
        <Field label="Nome" error={errors.nome}>
          {(p) => <input {...p} value={v.nome} onChange={set('nome')} placeholder="ex.: Conta do banco" />}
        </Field>
        <Field label="Tipo" error={errors.tipo}>
          {(p) => (
            <select {...p} value={v.tipo} onChange={set('tipo')}>
              <option value="corrente">Conta corrente</option>
              <option value="poupanca">Poupança</option>
              <option value="carteira">Dinheiro</option>
              <option value="investimento">Investimentos</option>
              <option value="cartao">Cartão de crédito</option>
            </select>
          )}
        </Field>
        <Field label={isCard ? 'Fatura em aberto hoje (R$)' : 'Saldo em'} error={errors.saldoInicial} hint={isCard ? 'o que já deve, se houver' : undefined}>
          {(p) => <input {...p} inputMode="decimal" value={v.saldoInicial} onChange={set('saldoInicial')} placeholder="0,00" />}
        </Field>
        <Field label="A partir de" error={errors.inicio}>
          {(p) => <input {...p} type="date" value={v.inicio} onChange={set('inicio')} />}
        </Field>
        {isCard && (
          <>
            <Field label="Limite (R$)" error={errors.limite}>
              {(p) => <input {...p} inputMode="decimal" value={v.limite} onChange={set('limite')} />}
            </Field>
            <Field label="Dia do fechamento" error={errors.fechamento} hint="compras desse dia em diante vão para a próxima fatura">
              {(p) => <input {...p} type="number" min={1} max={31} value={v.fechamento} onChange={set('fechamento')} />}
            </Field>
            <Field label="Dia do vencimento" error={errors.vencimento}>
              {(p) => <input {...p} type="number" min={1} max={31} value={v.vencimento} onChange={set('vencimento')} />}
            </Field>
          </>
        )}
      </div>
      <button className="btn" disabled={busy}>
        Criar conta
      </button>
    </form>
  );
}

export function Accounts({ today, onToast }: { today: string; onToast: (m: string) => void }) {
  const { data, reload } = useLoad(() => Promise.all([api<Account[]>('/contas?arquivadas=1'), api<Category[]>('/categorias')]), []);
  const [importing, setImporting] = useState<Account | null>(null);
  if (!data) return <p className="muted">Carregando…</p>;
  const [accounts, categories] = data;
  const open = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);
  const toggle = async (a: Account) => {
    await api(`/contas/${a.id}`, { method: 'PATCH', body: { arquivada: !a.archived } });
    onToast(a.archived ? 'Conta reativada.' : 'Conta arquivada: some das listas, mas o histórico continua.');
    reload();
  };
  return (
    <>
      <div className="page-head">
        <h1>Contas e cartões</h1>
      </div>
      {importing && (
        <ImportDialog
          account={importing}
          categories={categories}
          onClose={() => setImporting(null)}
          onDone={(m) => {
            onToast(m);
            setImporting(null);
            reload();
          }}
        />
      )}
      {GROUPS.map(([title, test]) => {
        const list = open.filter(test);
        if (!list.length) return null;
        const total = list.reduce((s, a) => s + a.balanceCents, 0);
        return (
          <section key={title} className="group">
            <div className="group__head">
              <h2>{title}</h2>
              <span className={`group__total ${total < 0 ? 'neg' : ''}`}>{money(total)}</span>
            </div>
            <div className="accounts">
              {list.map((a) => (
                <article key={a.id} className={`account account--${a.kind}`}>
                  <header>
                    <h3>{a.kind === 'cartao' ? <a href={`#/contas/${a.id}`}>{a.name}</a> : a.name}</h3>
                    <span className="muted small">{a.kindLabel}</span>
                  </header>
                  {a.kind === 'cartao' ? (
                    <>
                      <p className="account__bal">
                        <span className="muted small">fatura de {a.currentStatement!.ref.slice(5)}/{a.currentStatement!.ref.slice(2, 4)} ({a.currentStatement!.status}) · vence {dayMonth(a.currentStatement!.due)}</span>
                        <strong>{money(a.currentStatement!.totalCents)}</strong>
                      </p>
                      <LimitBar a={a} />
                    </>
                  ) : (
                    <p className="account__bal">
                      <strong className={a.balanceCents < 0 ? 'neg' : ''}>{money(a.balanceCents)}</strong>
                    </p>
                  )}
                  <footer>
                    {a.kind === 'cartao' && (
                      <a className="btn btn--ghost btn--sm" href={`#/contas/${a.id}`}>
                        Faturas
                      </a>
                    )}
                    <button className="btn btn--ghost btn--sm" onClick={() => setImporting(a)}>
                      Importar extrato
                    </button>
                    <a className="btn btn--ghost btn--sm" href={`#/lancamentos?conta=${a.id}`}>
                      Lançamentos
                    </a>
                    <button className="link-btn" onClick={() => toggle(a)}>
                      Arquivar
                    </button>
                  </footer>
                </article>
              ))}
            </div>
          </section>
        );
      })}
      <AccountForm
        today={today}
        onDone={(m) => {
          onToast(m);
          reload();
        }}
      />
      {archived.length > 0 && (
        <details className="panel">
          <summary>Arquivadas ({archived.length})</summary>
          <ul className="plain">
            {archived.map((a) => (
              <li key={a.id}>
                {a.name} · {money(a.balanceCents)}{' '}
                <button className="link-btn" onClick={() => toggle(a)}>
                  Reativar
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

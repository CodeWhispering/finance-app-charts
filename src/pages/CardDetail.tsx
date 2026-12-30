import { useEffect, useState, type FormEvent } from 'react';
import { api, type Account, type Statement, type Tx } from '../api';
import { Field } from '../components/Field';
import { dateBR, dayMonth, money, MONTHS, toInput } from '../format';
import { useLoad, useSubmit } from '../hooks';
import { LimitBar } from './Accounts';

type Detail = Statement & { account: Account; items: Tx[] };
const refLabel = (ref: string) => `${MONTHS[Number(ref.slice(5)) - 1]} ${ref.slice(0, 4)}`;

function PayForm({ card, s, accounts, today, onDone }: { card: Account; s: Detail; accounts: Account[]; today: string; onDone: (m: string) => void }) {
  const payers = accounts.filter((a) => a.kind !== 'cartao' && !a.archived);
  const [v, setV] = useState({ de: String(payers[0]?.id ?? ''), valor: toInput(s.remainingCents), data: today });
  const { errors, busy, run } = useSubmit();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => api(`/contas/${card.id}/faturas/${s.ref}/pagar`, { method: 'POST', body: v }))) onDone('Pagamento registrado.');
  };
  return (
    <form className="pay" onSubmit={submit} noValidate>
      <Field label="Pagar com" error={errors.de}>
        {(p) => (
          <select {...p} value={v.de} onChange={(e) => setV({ ...v, de: e.target.value })}>
            {payers.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({money(a.balanceCents)})
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Valor (R$)" error={errors.valor}>
        {(p) => <input {...p} inputMode="decimal" value={v.valor} onChange={(e) => setV({ ...v, valor: e.target.value })} />}
      </Field>
      <Field label="Data" error={errors.data}>
        {(p) => <input {...p} type="date" value={v.data} onChange={(e) => setV({ ...v, data: e.target.value })} />}
      </Field>
      <button className="btn" disabled={busy}>
        Pagar fatura
      </button>
    </form>
  );
}

export function CardDetail({ id, today, onToast }: { id: string; today: string; onToast: (m: string) => void }) {
  const base = useLoad(() => Promise.all([api<Account>(`/contas/${id}`), api<Statement[]>(`/contas/${id}/faturas`), api<Account[]>('/contas')]), [id]);
  const [ref, setRef] = useState<string | null>(null);
  useEffect(() => {
    if (base.data && !ref) setRef(base.data[0].currentStatement?.ref ?? base.data[1][0]?.ref ?? null);
  }, [base.data, ref]);
  const detail = useLoad(() => (ref ? api<Detail>(`/contas/${id}/faturas/${ref}`) : Promise.resolve(null)), [id, ref]);
  if (base.error) return <p className="error">{base.error}</p>;
  if (!base.data) return <p className="muted">Carregando…</p>;
  const [card, statements, accounts] = base.data;
  const s = detail.data;
  // as 6 faturas anteriores à atual e as futuras (parcelas), em ordem do calendário
  const current = card.currentStatement?.ref ?? '';
  const chrono = [...statements].reverse();
  const past = chrono.filter((st) => st.ref < current).slice(-6);
  const shown = [...past, ...chrono.filter((st) => st.ref >= current)];
  return (
    <>
      <a href="#/contas" className="back">
        ← Contas
      </a>
      <div className="page-head">
        <div>
          <h1>{card.name}</h1>
          <p className="muted">
            fecha dia {card.closingDay} · vence dia {card.dueDay}
          </p>
        </div>
      </div>
      <section className="panel">
        <LimitBar a={card} />
        <p className="muted small">Compras parceladas ocupam o limite inteiro desde o dia da compra e liberam a cada fatura paga.</p>
      </section>
      <div className="tabs" role="tablist" aria-label="Faturas">
        {shown.map((st) => (
          <button key={st.ref} ref={st.ref === ref ? (el) => el?.scrollIntoView?.({ block: 'nearest', inline: 'center' }) : undefined} role="tab" aria-selected={st.ref === ref} className={`tab is-${st.status.replace(/ /g, '-')}`} onClick={() => setRef(st.ref)}>
            <span>{refLabel(st.ref)}</span>
            <span className="small">{money(st.totalCents)}</span>
            <span className="tab__status">{st.status}</span>
          </button>
        ))}
      </div>
      {s && (
        <section className="panel" role="tabpanel" aria-label={`Fatura de ${refLabel(s.ref)}`}>
          <div className="statement">
            <div>
              <span className="muted small">Total</span>
              <strong className="big">{money(s.totalCents)}</strong>
            </div>
            <div>
              <span className="muted small">Compras de</span>
              <span>
                {dayMonth(s.from)} a {dayMonth(s.to)}
              </span>
            </div>
            <div>
              <span className="muted small">Fecha · vence</span>
              <span>
                {dateBR(s.closing)} · <strong>{dateBR(s.due)}</strong>
              </span>
            </div>
            <div>
              <span className="muted small">Situação</span>
              <span className={`status status--${s.status.replace(/ /g, '-')}`}>
                {s.status}
                {s.paidCents > 0 && s.remainingCents > 0 && ` (falta ${money(s.remainingCents)})`}
              </span>
            </div>
          </div>
          {s.remainingCents > 0 && s.status !== 'aberta' && (
            <PayForm
              key={s.ref}
              card={card}
              s={s}
              accounts={accounts}
              today={today}
              onDone={(m) => {
                onToast(m);
                base.reload();
                detail.reload();
              }}
            />
          )}
          {s.status === 'aberta' && s.remainingCents > 0 && <p className="muted small">A fatura ainda está aberta: novas compras até {dateBR(s.to)} entram nela. O pagamento fica disponível depois do fechamento.</p>}
          <ul className="txs">
            {s.items.map((t) => (
              <li key={t.id} className="tx">
                <span className="tx__date">{dayMonth(t.purchaseDate ?? t.date)}</span>
                <div className="tx__main">
                  <span className="tx__desc">
                    {t.description}
                    {t.installments && (
                      <span className="tag">
                        {t.installment}/{t.installments}
                      </span>
                    )}
                  </span>
                  <span className="muted small">{t.kind === 'transferencia' ? 'pagamento' : t.categoryLabel}</span>
                </div>
                <span className={`tx__val ${t.kind === 'transferencia' ? 'pos' : t.amountCents < 0 ? 'neg' : 'pos'}`}>{money(t.amountCents)}</span>
              </li>
            ))}
            {!s.items.length && <li className="muted">Nenhuma compra nesta fatura.</li>}
          </ul>
        </section>
      )}
    </>
  );
}

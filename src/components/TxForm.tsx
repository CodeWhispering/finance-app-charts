import { useState, type FormEvent } from 'react';
import { api, type Account, type Category, type Tx } from '../api';
import { money, toInput } from '../format';
import { useSubmit } from '../hooks';
import { Field } from './Field';

type Kind = 'despesa' | 'receita' | 'transferencia';
const KINDS: [Kind, string][] = [
  ['despesa', 'Despesa'],
  ['receita', 'Receita'],
  ['transferencia', 'Transferência'],
];

/** Novo lançamento ou edição. No cartão, a despesa pode ser parcelada (cada parcela cai numa fatura). */
export function TxForm({ accounts, categories, today, editing, onDone, onCancel }: { accounts: Account[]; categories: Category[]; today: string; editing?: Tx | null; onDone: (msg: string) => void; onCancel?: () => void }) {
  const active = accounts.filter((a) => !a.archived);
  const [kind, setKind] = useState<Kind>(editing?.kind ?? 'despesa');
  const [v, setV] = useState({
    valor: editing ? toInput(editing.amountCents) : '',
    conta: String(editing?.accountId ?? active[0]?.id ?? ''),
    destino: '',
    categoria: editing?.category ?? '',
    data: editing?.date ?? today,
    descricao: editing?.description ?? '',
    parcelas: '1',
    observacao: editing?.note ?? '',
    todasParcelas: true,
  });
  const { errors, busy, run } = useSubmit();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const account = accounts.find((a) => String(a.id) === v.conta);
  const isCard = account?.kind === 'cartao';
  const cats = categories.filter((c) => c.kind === (kind === 'receita' ? 'receita' : 'despesa'));
  const n = Number(v.parcelas) || 1;
  const valueCents = Math.round(Number(v.valor.replace(/\./g, '').replace(',', '.')) * 100) || 0;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = editing
      ? await run(() =>
          api(`/lancamentos/${editing.id}`, {
            method: 'PATCH',
            body: { descricao: v.descricao, observacao: v.observacao, ...(kind !== 'transferencia' ? { categoria: v.categoria } : {}), ...(editing.groupId ? { todasParcelas: v.todasParcelas } : { valor: v.valor, data: v.data }) },
          }),
        )
      : await run(() => api('/lancamentos', { method: 'POST', body: { tipo: kind, valor: v.valor, conta: v.conta, destino: v.destino || undefined, categoria: v.categoria || undefined, data: v.data, descricao: v.descricao, parcelas: isCard && kind === 'despesa' ? v.parcelas : undefined, observacao: v.observacao } }));
    if (!ok) return;
    onDone(editing ? 'Lançamento atualizado.' : n > 1 && isCard ? `Compra lançada em ${n} parcelas.` : 'Lançamento salvo.');
    if (!editing) setV({ ...v, valor: '', descricao: '', parcelas: '1', observacao: '' });
  };
  return (
    <form className="panel form" onSubmit={submit} noValidate>
      <div className="panel__head">
        <h2>{editing ? 'Editar lançamento' : 'Novo lançamento'}</h2>
        {onCancel && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
      {errors.geral && <p className="error">{errors.geral}</p>}
      {!editing && (
        <div className="seg" role="radiogroup" aria-label="Tipo">
          {KINDS.map(([k, label]) => (
            <button type="button" role="radio" aria-checked={kind === k} key={k} onClick={() => (setKind(k), setV({ ...v, categoria: '' }))}>
              {label}
            </button>
          ))}
        </div>
      )}
      {editing?.groupId && <p className="hint">Parcela {editing.installment} de {editing.installments}. Valor e data seguem a compra; para mudar, exclua a compra e lance de novo.</p>}
      <div className="grid">
        <Field label="Valor (R$)" error={errors.valor}>
          {(p) => <input {...p} inputMode="decimal" value={v.valor} onChange={set('valor')} placeholder="0,00" disabled={Boolean(editing?.groupId)} />}
        </Field>
        {!editing && (
          <Field label={kind === 'transferencia' ? 'Sai de' : 'Conta'} error={errors.conta}>
            {(p) => (
              <select {...p} value={v.conta} onChange={set('conta')}>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {kind === 'transferencia' && !editing && (
          <Field label="Vai para" error={errors.destino}>
            {(p) => (
              <select {...p} value={v.destino} onChange={set('destino')}>
                <option value="">Escolha…</option>
                {active
                  .filter((a) => String(a.id) !== v.conta)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            )}
          </Field>
        )}
        {kind !== 'transferencia' && (
          <Field label="Categoria" error={errors.categoria}>
            {(p) => (
              <select {...p} value={v.categoria} onChange={set('categoria')}>
                <option value="">Escolha…</option>
                {cats.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label={isCard && n > 1 ? 'Data da compra' : 'Data'} error={errors.data}>
          {(p) => <input {...p} type="date" value={v.data} onChange={set('data')} disabled={Boolean(editing?.groupId)} />}
        </Field>
        {isCard && kind === 'despesa' && !editing && (
          <Field label="Parcelas" error={errors.parcelas} hint={n > 1 && valueCents ? `${n}× de ${money(Math.floor(valueCents / n))}` : undefined}>
            {(p) => (
              <select {...p} value={v.parcelas} onChange={set('parcelas')}>
                {Array.from({ length: 24 }, (_, i) => i + 1).map((i) => (
                  <option key={i} value={i}>
                    {i === 1 ? 'À vista' : `${i}×`}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
      </div>
      <Field label="Descrição" error={errors.descricao}>
        {(p) => <input {...p} value={v.descricao} onChange={set('descricao')} placeholder={kind === 'transferencia' ? 'opcional' : 'ex.: Supermercado'} maxLength={140} />}
      </Field>
      {editing?.groupId && (
        <label className="check">
          <input type="checkbox" checked={v.todasParcelas} onChange={(e) => setV({ ...v, todasParcelas: e.target.checked })} /> aplicar descrição e categoria a todas as parcelas
        </label>
      )}
      <button className="btn" disabled={busy || !active.length}>
        {busy ? 'Salvando…' : editing ? 'Salvar' : 'Lançar'}
      </button>
    </form>
  );
}

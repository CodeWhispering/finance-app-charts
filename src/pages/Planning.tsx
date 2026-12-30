import { useState, type FormEvent } from 'react';
import { api, type Account, type Category, type Recurring } from '../api';
import { Field } from '../components/Field';
import { money, toInput } from '../format';
import { useLoad, useSubmit } from '../hooks';

type Rule = { id: number; match: string; category: string };

function BudgetRow({ c, onSaved }: { c: Category; onSaved: (m: string) => void }) {
  const [value, setValue] = useState(c.budgetCents ? toInput(c.budgetCents) : '');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (value === (c.budgetCents ? toInput(c.budgetCents) : '')) return;
    try {
      await api(`/categorias/${c.key}`, { method: 'PATCH', body: { orcamento: value || null } });
      setError(null);
      onSaved(value ? `Orçamento de ${c.label}: R$ ${value} por mês.` : `${c.label} sem orçamento.`);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <li className="brow">
      <label htmlFor={`orc-${c.key}`}>{c.label}</label>
      <input id={`orc-${c.key}`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), save())} placeholder="sem limite" aria-invalid={error ? true : undefined} />
      {error && <span className="error">{error}</span>}
    </li>
  );
}

function RecurringForm({ accounts, categories, onDone }: { accounts: Account[]; categories: Category[]; onDone: (m: string) => void }) {
  const [v, setV] = useState({ descricao: '', tipo: 'despesa', valor: '', conta: String(accounts[0]?.id ?? ''), categoria: '', dia: '' });
  const { errors, busy, run } = useSubmit();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => api('/fixas', { method: 'POST', body: v }))) {
      onDone(`Conta fixa “${v.descricao}” criada.`);
      setV({ ...v, descricao: '', valor: '', dia: '' });
    }
  };
  return (
    <form className="form" onSubmit={submit} noValidate>
      <div className="grid">
        <Field label="Descrição" error={errors.descricao}>
          {(p) => <input {...p} value={v.descricao} onChange={set('descricao')} placeholder="ex.: Aluguel" />}
        </Field>
        <Field label="Tipo" error={errors.tipo}>
          {(p) => (
            <select {...p} value={v.tipo} onChange={(e) => setV({ ...v, tipo: e.target.value, categoria: '' })}>
              <option value="despesa">Despesa</option>
              <option value="receita">Receita</option>
            </select>
          )}
        </Field>
        <Field label="Valor (R$)" error={errors.valor} hint="se variar, ajuste ao lançar">
          {(p) => <input {...p} inputMode="decimal" value={v.valor} onChange={set('valor')} />}
        </Field>
        <Field label="Dia" error={errors.dia}>
          {(p) => <input {...p} type="number" min={1} max={31} value={v.dia} onChange={set('dia')} />}
        </Field>
        <Field label="Conta" error={errors.conta}>
          {(p) => (
            <select {...p} value={v.conta} onChange={set('conta')}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Categoria" error={errors.categoria}>
          {(p) => (
            <select {...p} value={v.categoria} onChange={set('categoria')}>
              <option value="">Escolha…</option>
              {categories
                .filter((c) => c.kind === v.tipo)
                .map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
            </select>
          )}
        </Field>
      </div>
      <button className="btn" disabled={busy}>
        Adicionar conta fixa
      </button>
    </form>
  );
}

export function Planning({ onToast }: { onToast: (m: string) => void }) {
  const { data, reload } = useLoad(() => Promise.all([api<Category[]>('/categorias'), api<Recurring[]>('/fixas'), api<Account[]>('/contas'), api<Rule[]>('/regras')]), []);
  const [rule, setRule] = useState({ contem: '', categoria: '' });
  const ruleForm = useSubmit();
  if (!data) return <p className="muted">Carregando…</p>;
  const [categories, recurring, accounts, rules] = data;
  const expense = categories.filter((c) => c.kind === 'despesa');
  const totalBudget = expense.reduce((s, c) => s + c.budgetCents, 0);
  const fixedOut = recurring.filter((r) => r.active && r.amountCents < 0).reduce((s, r) => s - r.amountCents, 0);
  const fixedIn = recurring.filter((r) => r.active && r.amountCents > 0).reduce((s, r) => s + r.amountCents, 0);
  const done = (m: string) => {
    onToast(m);
    reload();
  };
  const toggle = async (r: Recurring) => {
    await api(`/fixas/${r.id}`, { method: 'PATCH', body: { ativa: !r.active } });
    done(r.active ? 'Conta fixa pausada.' : 'Conta fixa reativada.');
  };
  const removeRec = async (r: Recurring) => {
    if (!window.confirm(`Excluir a conta fixa “${r.description}”? Os lançamentos já feitos continuam.`)) return;
    await api(`/fixas/${r.id}`, { method: 'DELETE' });
    done('Conta fixa excluída.');
  };
  const addRule = async (e: FormEvent) => {
    e.preventDefault();
    if (await ruleForm.run(() => api('/regras', { method: 'POST', body: rule }))) {
      setRule({ contem: '', categoria: '' });
      done('Regra criada: vale para as próximas importações.');
    }
  };
  const label = (key: string) => categories.find((c) => c.key === key)?.label ?? key;
  return (
    <>
      <div className="page-head">
        <h1>Planejamento</h1>
      </div>
      <div className="two">
        <section className="panel">
          <div className="panel__head">
            <h2>Orçamento mensal por categoria</h2>
            <span className="small">
              total <strong>{money(totalBudget)}</strong>
            </span>
          </div>
          <p className="muted small">Salva ao sair do campo. Deixe vazio para não ter limite. O aviso aparece a partir de 80% e quando o ritmo do mês indica que vai passar.</p>
          <ul className="budget-edit">
            {expense.map((c) => (
              <BudgetRow key={c.key} c={c} onSaved={done} />
            ))}
          </ul>
        </section>
        <section className="panel">
          <div className="panel__head">
            <h2>Contas fixas</h2>
            <span className="small">
              entram {money(fixedIn)} · saem {money(fixedOut)} por mês
            </span>
          </div>
          <p className="muted small">Entram na previsão do mês até você lançar. Na visão geral, o botão “Lançar” cria o lançamento com o valor do mês.</p>
          <ul className="plain rec">
            {recurring.map((r) => (
              <li key={r.id} className={r.active ? '' : 'is-off'}>
                <span className="rec__day">dia {r.day}</span>
                <span className="rec__desc">
                  {r.description}
                  <span className="muted small">
                    {' '}
                    · {r.categoryLabel} · {r.accountName}
                    {!r.active && ' · pausada'}
                  </span>
                </span>
                <span className={r.amountCents < 0 ? 'neg' : 'pos'}>{money(r.amountCents)}</span>
                <button className="link-btn" onClick={() => toggle(r)}>
                  {r.active ? 'Pausar' : 'Reativar'}
                </button>
                <button className="link-btn danger" onClick={() => removeRec(r)} aria-label={`Excluir ${r.description}`}>
                  Excluir
                </button>
              </li>
            ))}
            {!recurring.length && <li className="muted">Nenhuma conta fixa ainda.</li>}
          </ul>
          {accounts.length > 0 && <RecurringForm accounts={accounts} categories={categories} onDone={done} />}
        </section>
      </div>
      <section className="panel">
        <h2>Regras de categoria na importação</h2>
        <p className="muted small">Se a descrição do extrato contém o texto, o lançamento vai para a categoria. Suas regras vêm antes das prontas (aluguel, energia, supermercado, farmácia…).</p>
        <ul className="plain">
          {rules.map((r) => (
            <li key={r.id}>
              contém <code>{r.match}</code> → {label(r.category)}{' '}
              <button
                className="link-btn danger"
                onClick={async () => {
                  await api(`/regras/${r.id}`, { method: 'DELETE' });
                  done('Regra excluída.');
                }}
              >
                Excluir
              </button>
            </li>
          ))}
        </ul>
        <form className="form inline" onSubmit={addRule} noValidate>
          <Field label="Se a descrição contém" error={ruleForm.errors.contem}>
            {(p) => <input {...p} value={rule.contem} onChange={(e) => setRule({ ...rule, contem: e.target.value })} placeholder="ex.: padaria são joão" />}
          </Field>
          <Field label="Categoria" error={ruleForm.errors.categoria}>
            {(p) => (
              <select {...p} value={rule.categoria} onChange={(e) => setRule({ ...rule, categoria: e.target.value })}>
                <option value="">Escolha…</option>
                {categories.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <button className="btn" disabled={ruleForm.busy}>
            Criar regra
          </button>
        </form>
      </section>
    </>
  );
}

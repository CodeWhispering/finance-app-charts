import { useState, type FormEvent } from 'react';
import { api, type Goal } from '../api';
import { MoneyLine } from '../charts/MoneyLine';
import { Field } from '../components/Field';
import { dateBR, money, monthLabel, monthShort } from '../format';
import { useLoad, useSubmit } from '../hooks';

const STATUS: Record<string, { icon: string; text: string }> = {
  concluida: { icon: '✓', text: 'concluída' },
  'no ritmo': { icon: '✓', text: 'no ritmo do prazo' },
  atrasada: { icon: '▲', text: 'no ritmo atual, passa do prazo' },
  parada: { icon: '●', text: 'sem aportes nos últimos 3 meses' },
  'prazo vencido': { icon: '▲', text: 'o prazo passou' },
  'em andamento': { icon: '→', text: 'sem prazo' },
};

function GoalCard({ g, today, onChange }: { g: Goal; today: string; onChange: (m: string) => void }) {
  const [v, setV] = useState({ valor: '', data: today, retirada: false });
  const { errors, busy, run } = useSubmit();
  const s = STATUS[g.status] ?? { icon: '', text: g.status };
  const pctDone = Math.min(100, (g.savedCents / g.targetCents) * 100);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => api(`/metas/${g.id}/aportes`, { method: 'POST', body: v }))) {
      onChange(v.retirada ? 'Retirada registrada.' : 'Aporte registrado.');
      setV({ ...v, valor: '' });
    }
  };
  const remove = async () => {
    if (!window.confirm(`Excluir a meta “${g.name}” e os aportes dela?`)) return;
    await api(`/metas/${g.id}`, { method: 'DELETE' });
    onChange('Meta excluída.');
  };
  const points = [...g.series.map((p) => ({ key: p.month, label: monthShort(p.month), value: p.savedCents })), ...g.projection.slice(0, 36).map((p) => ({ key: p.month, label: monthShort(p.month), value: p.savedCents, projected: true }))];
  return (
    <article className="panel goal" aria-labelledby={`meta-${g.id}`}>
      <header className="goal__head">
        <div>
          <h2 id={`meta-${g.id}`}>{g.name}</h2>
          <p className="muted small">
            {money(g.savedCents)} de {money(g.targetCents)}
            {g.deadline && ` · prazo ${dateBR(g.deadline)}`}
          </p>
        </div>
        <span className={`gstatus is-${g.status.replace(/ /g, '-')}`}>
          <span aria-hidden="true">{s.icon}</span> {s.text}
        </span>
      </header>
      <div className="progress" role="progressbar" aria-label={`Progresso de ${g.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pctDone)}>
        <span style={{ width: `${pctDone}%` }} />
        <em>{Math.round(pctDone)}%</em>
      </div>
      {g.leftCents > 0 && (
        <dl className="facts">
          <div>
            <dt>Ritmo (média de 3 meses)</dt>
            <dd>{g.paceCents > 0 ? `${money(g.paceCents)}/mês` : '—'}</dd>
          </div>
          <div>
            <dt>Chega lá em</dt>
            <dd>{g.projectedDate ? monthLabel(g.projectedDate.slice(0, 7)) : 'sem previsão'}</dd>
          </div>
          {g.neededPerMonthCents !== null && (
            <div>
              <dt>Para cumprir o prazo</dt>
              <dd>{money(g.neededPerMonthCents)}/mês</dd>
            </div>
          )}
        </dl>
      )}
      {points.length > 1 && <MoneyLine title={`Evolução de ${g.name}`} points={points} height={190} reference={{ value: g.targetCents, label: `Alvo ${money(g.targetCents)}` }} />}
      <form className="form inline" onSubmit={submit} noValidate>
        <Field label={v.retirada ? 'Retirar (R$)' : 'Guardar (R$)'} error={errors.valor}>
          {(p) => <input {...p} inputMode="decimal" value={v.valor} onChange={(e) => setV({ ...v, valor: e.target.value })} />}
        </Field>
        <Field label="Data" error={errors.data}>
          {(p) => <input {...p} type="date" value={v.data} max={today} onChange={(e) => setV({ ...v, data: e.target.value })} />}
        </Field>
        <label className="check">
          <input type="checkbox" checked={v.retirada} onChange={(e) => setV({ ...v, retirada: e.target.checked })} /> é retirada
        </label>
        <button className="btn" disabled={busy}>
          {v.retirada ? 'Retirar' : 'Guardar'}
        </button>
        <span className="grow" />
        <button type="button" className="link-btn danger" onClick={remove}>
          Excluir meta
        </button>
      </form>
    </article>
  );
}

export function Goals({ today, onToast }: { today: string; onToast: (m: string) => void }) {
  const { data, reload } = useLoad(() => api<Goal[]>('/metas'), []);
  const [v, setV] = useState({ nome: '', alvo: '', prazo: '' });
  const { errors, busy, run } = useSubmit();
  if (!data) return <p className="muted">Carregando…</p>;
  const done = (m: string) => {
    onToast(m);
    reload();
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => api('/metas', { method: 'POST', body: v }))) {
      done(`Meta “${v.nome}” criada.`);
      setV({ nome: '', alvo: '', prazo: '' });
    }
  };
  return (
    <>
      <div className="page-head">
        <h1>Metas</h1>
      </div>
      <p className="muted lead">Cada meta é um “envelope”: você registra quanto guardou para ela. A previsão usa a média dos aportes dos últimos 3 meses, e não um número que você chuta.</p>
      {data.map((g) => (
        <GoalCard key={g.id} g={g} today={today} onChange={done} />
      ))}
      <form className="panel form" onSubmit={submit} noValidate>
        <h2>Nova meta</h2>
        <div className="grid">
          <Field label="Nome" error={errors.nome}>
            {(p) => <input {...p} value={v.nome} onChange={(e) => setV({ ...v, nome: e.target.value })} placeholder="ex.: Reserva de emergência" />}
          </Field>
          <Field label="Quanto (R$)" error={errors.alvo}>
            {(p) => <input {...p} inputMode="decimal" value={v.alvo} onChange={(e) => setV({ ...v, alvo: e.target.value })} />}
          </Field>
          <Field label="Até quando" error={errors.prazo} hint="opcional">
            {(p) => <input {...p} type="date" value={v.prazo} onChange={(e) => setV({ ...v, prazo: e.target.value })} />}
          </Field>
        </div>
        <button className="btn" disabled={busy}>
          Criar meta
        </button>
      </form>
    </>
  );
}

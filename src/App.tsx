import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, getKey, setKey, type Config } from './api';
import { Accounts } from './pages/Accounts';
import { CardDetail } from './pages/CardDetail';
import { Goals } from './pages/Goals';
import { NetWorth } from './pages/NetWorth';
import { Overview } from './pages/Overview';
import { Planning } from './pages/Planning';
import { Transactions } from './pages/Transactions';

const NAV = [
  ['inicio', 'Visão geral'],
  ['lancamentos', 'Lançamentos'],
  ['contas', 'Contas e cartões'],
  ['planejamento', 'Planejamento'],
  ['metas', 'Metas'],
  ['patrimonio', 'Patrimônio'],
] as const;

function useHash() {
  const read = () => window.location.hash.replace(/^#\/?/, '') || 'inicio';
  const [h, setH] = useState(read);
  useEffect(() => {
    const on = () => {
      setH(read());
      window.scrollTo?.(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return h;
}

export function App() {
  const route = useHash();
  const [config, setConfig] = useState<Config | null>(null);
  const [month, setMonth] = useState('');
  const [needKey, setNeedKey] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [path, query = ''] = route.split('?');
  const [page, id] = path.split('/');

  const boot = () =>
    api<Config>('/config').then(
      (c) => {
        setConfig(c);
        setMonth((m) => m || c.today.slice(0, 7));
        setNeedKey(false);
        setBootError(null);
      },
      (e: ApiError) => {
        setBootError(e.message);
        if (e.status === 401) setNeedKey(true);
      },
    );
  useEffect(() => {
    boot();
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  if (needKey) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      setKey(keyInput.trim());
      boot();
    };
    return (
      <form className="keybox" onSubmit={submit}>
        <label>
          Chave de acesso
          <input type="password" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} autoFocus />
        </label>
        {bootError && getKey() && <p className="error">{bootError}</p>}
        <button className="btn">Entrar</button>
      </form>
    );
  }
  if (!config) return bootError ? <p className="error pad">{bootError}</p> : <p className="muted pad">Carregando…</p>;
  const today = config.today;
  const common = { today, onToast: setToast };
  let content;
  if (page === 'lancamentos') content = <Transactions {...common} month={month} setMonth={setMonth} initialAccount={new URLSearchParams(query).get('conta') ?? ''} />;
  else if (page === 'contas' && id) content = <CardDetail {...common} id={id} />;
  else if (page === 'contas') content = <Accounts {...common} />;
  else if (page === 'planejamento') content = <Planning onToast={setToast} />;
  else if (page === 'metas') content = <Goals {...common} />;
  else if (page === 'patrimonio') content = <NetWorth />;
  else content = <Overview {...common} month={month} setMonth={setMonth} />;
  return (
    <div className="layout">
      <aside className="side">
        <p className="brand">
          <span className="brand__mark" aria-hidden="true" />
          finanças
        </p>
        <nav aria-label="Seções">
          {NAV.map(([key, label]) => (
            <a key={key} href={`#/${key}`} aria-current={page === key || (key === 'inicio' && !NAV.some(([k]) => k === page)) ? 'page' : undefined}>
              {label}
            </a>
          ))}
        </nav>
      </aside>
      <main className="main" key={route}>
        {config.demo && <p className="demo">Dados de demonstração: as contas, os gastos e as metas desta tela foram inventados pelo script de demonstração. As regras de fatura, parcelas e projeção são as reais.</p>}
        {content}
      </main>
      {toast && (
        <p className="toast" role="status">
          {toast}
        </p>
      )}
    </div>
  );
}

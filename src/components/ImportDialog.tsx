import { useState } from 'react';
import { upload, type Account, type Category, type ImportPreview } from '../api';
import { dateBR, money } from '../format';

/** Importar extrato: prévia com o que já existe marcado, categoria sugerida (e ajustável) e só então grava. */
export function ImportDialog({ account, categories, onDone, onClose }: { account: Account; categories: Category[]; onDone: (msg: string) => void; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [cats, setCats] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choose = async (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setError(null);
    setPreview(null);
    setBusy(true);
    try {
      const p = await upload<ImportPreview>(`/contas/${account.id}/extrato/previa`, f);
      setPreview(p);
      setCats(Object.fromEntries(p.items.map((x, i) => [i, x.category])));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const toAdd = preview?.items.filter((x) => !x.duplicate && !x.beforeOpening).length ?? 0;
  const commit = async () => {
    if (!file || !preview) return;
    setBusy(true);
    try {
      const changed = Object.fromEntries(Object.entries(cats).filter(([i, c]) => preview.items[Number(i)].category !== c));
      const r = await upload<{ added: number; skipped: number }>(`/contas/${account.id}/extrato?categorias=${encodeURIComponent(JSON.stringify(changed))}`, file);
      onDone(`${r.added} lançamento(s) importado(s)${r.skipped ? `, ${r.skipped} ignorado(s)` : ''}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel import" aria-label={`Importar extrato em ${account.name}`}>
      <div className="panel__head">
        <h2>Importar extrato · {account.name}</h2>
        <button className="btn btn--ghost btn--sm" onClick={onClose}>
          Fechar
        </button>
      </div>
      <p className="muted small">OFX (o “salvar extrato” do internet banking) ou CSV. Acentos em Windows-1252 são lidos certo, e o que já foi importado antes é reconhecido.</p>
      <label className="file">
        <input type="file" accept=".ofx,.csv,.txt" onChange={(e) => choose(e.target.files?.[0])} aria-label="Arquivo do extrato" />
      </label>
      {busy && <p className="muted">Lendo…</p>}
      {error && <p className="error">{error}</p>}
      {preview && (
        <>
          {preview.errors.length > 0 && (
            <details>
              <summary>{preview.errors.length} linha(s) ignorada(s)</summary>
              <ul className="small">
                {preview.errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col">Descrição</th>
                  <th scope="col" className="num">
                    Valor
                  </th>
                  <th scope="col">Categoria</th>
                </tr>
              </thead>
              <tbody>
                {preview.items.map((x, i) => (
                  <tr key={i} className={x.duplicate || x.beforeOpening ? 'is-skip' : ''}>
                    <td>{dateBR(x.date)}</td>
                    <td>
                      {x.description}
                      {x.duplicate && <span className="tag">já existe</span>}
                      {x.beforeOpening && <span className="tag">antes da abertura da conta</span>}
                    </td>
                    <td className={`num ${x.amountCents < 0 ? 'neg' : 'pos'}`}>{money(x.amountCents)}</td>
                    <td>
                      {!x.duplicate && !x.beforeOpening && (
                        <select aria-label={`Categoria de ${x.description}`} value={cats[i]} onChange={(e) => setCats({ ...cats, [i]: e.target.value })}>
                          {categories
                            .filter((c) => c.kind === (x.amountCents >= 0 ? 'receita' : 'despesa'))
                            .map((c) => (
                              <option key={c.key} value={c.key}>
                                {c.label}
                              </option>
                            ))}
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="btn" onClick={commit} disabled={busy || !toAdd}>
            {toAdd ? `Importar ${toAdd} lançamento(s)` : 'Nada novo para importar'}
          </button>
        </>
      )}
    </section>
  );
}

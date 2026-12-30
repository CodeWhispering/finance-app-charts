import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFinanceServer } from '../server/app.js';
import { createFinance } from '../server/finance.js';

process.emitWarning = () => {};
const KEY = 'chave-de-teste-' + 'y'.repeat(12);
let server, base;
const call = (path, { method = 'GET', body, key = KEY, raw, type } = {}) =>
  fetch(base + '/api' + path, {
    method,
    headers: { ...(key ? { 'X-Api-Key': key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(type ? { 'Content-Type': type } : {}) },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => null) }));

beforeAll(async () => {
  const finance = createFinance(':memory:', { now: () => Date.parse('2026-12-17T15:00:00Z') });
  server = createFinanceServer({ finance, apiKey: KEY, rateLimit: { limit: 10_000, windowMs: 60_000 } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((r) => server.close(r)));

describe('API', () => {
  it('exige a chave e informa hoje no fuso configurado', async () => {
    expect((await call('/contas', { key: '' })).status).toBe(401);
    expect((await call('/contas', { key: 'errada' })).status).toBe(401);
    expect((await call('/config')).data).toEqual({ demo: false, today: '2026-12-17', keyRequired: true });
  });

  it('erros por campo em 422, 404 e 415', async () => {
    const r = await call('/contas', { method: 'POST', body: { tipo: 'cartao' } });
    expect(r.status).toBe(422);
    expect(Object.keys(r.data.error.details).sort()).toEqual(['fechamento', 'limite', 'nome', 'vencimento']);
    expect((await call('/contas/999')).status).toBe(404);
    expect((await call('/lancamentos', { method: 'POST', raw: 'x', type: 'text/plain' })).status).toBe(415);
    expect((await call('/resumo?mes=2026-13')).status).toBe(422);
  });

  it('fluxo: conta, cartão, compra parcelada, fatura e resumo', async () => {
    const conta = (await call('/contas', { method: 'POST', body: { nome: 'Conta', tipo: 'corrente', saldoInicial: '2.000,00', inicio: '2026-11-01' } })).data;
    const cartao = (await call('/contas', { method: 'POST', body: { nome: 'Cartão', tipo: 'cartao', limite: '3000', fechamento: 3, vencimento: 10, inicio: '2026-11-01' } })).data;
    const t = await call('/lancamentos', { method: 'POST', body: { tipo: 'despesa', conta: cartao.id, valor: '900', parcelas: 3, categoria: 'compras', descricao: 'Bicicleta', data: '2026-11-15' } });
    expect(t.status).toBe(201);
    const faturas = (await call(`/contas/${cartao.id}/faturas`)).data;
    expect(faturas.filter((s) => s.totalCents === 30000).map((s) => s.ref)).toEqual(['2027-02', '2027-01', '2026-12']);
    const dez = (await call(`/contas/${cartao.id}/faturas/2026-12`)).data;
    expect(dez).toMatchObject({ status: 'vencida', items: [expect.objectContaining({ installment: 1, installments: 3 })] });
    expect((await call(`/contas/${cartao.id}/faturas/2026-12/pagar`, { method: 'POST', body: { de: conta.id } })).data.status).toBe('paga');
    const resumo = (await call('/resumo?mes=2026-12')).data;
    expect(resumo.totals.expenseCents).toBe(30000);
    expect(resumo.accounts.find((a) => a.id === conta.id).balanceCents).toBe(170000);
    expect(resumo.months).toHaveLength(12);
    expect((await call('/lancamentos?mes=2026-11&q=bici')).data).toHaveLength(1);
    expect((await call(`/lancamentos/${t.data.id}?parcelas=todas`, { method: 'DELETE' })).status).toBe(200);
    // a fatura já paga vira crédito no cartão
    expect((await call(`/contas/${cartao.id}`)).data.committedCents).toBe(-30000);
  });

  it('importação: prévia e gravação com o arquivo cru (octet-stream)', async () => {
    const conta = (await call('/contas', { method: 'POST', body: { nome: 'Extrato', tipo: 'corrente', inicio: '2026-11-01' } })).data;
    const csv = 'Data;Histórico;Valor\n02/12/2026;SUPERMERCADO BOM;-120,00\n05/12/2026;SALARIO;3.500,00\n';
    const p = await call(`/contas/${conta.id}/extrato/previa`, { method: 'POST', raw: csv, type: 'application/octet-stream' });
    expect(p.data.items.map((x) => x.category)).toEqual(['mercado', 'salario']);
    const r = await call(`/contas/${conta.id}/extrato?categorias=${encodeURIComponent('{"0":"compras"}')}`, { method: 'POST', raw: csv, type: 'application/octet-stream' });
    expect(r.data).toMatchObject({ added: 2, skipped: 0 });
    expect((await call(`/lancamentos?conta=${conta.id}&categoria=compras`)).data).toHaveLength(1);
    expect((await call(`/contas/${conta.id}/extrato`, { method: 'POST', raw: '', type: 'application/octet-stream' })).status).toBe(422);
  });
});

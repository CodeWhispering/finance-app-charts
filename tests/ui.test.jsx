// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { spawnTestServer } from './helpers/spawn-server.js';

const nodeFetch = globalThis.fetch;
let server;
beforeAll(async () => {
  server = await spawnTestServer(path.resolve(__dirname, 'helpers/test-server.mjs'));
  globalThis.fetch = (url, opts) => nodeFetch(server.base + url, opts);
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);
afterAll(async () => {
  globalThis.fetch = nodeFetch;
  await server?.stop();
});
const goTo = (hash) =>
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
const field = (label) => screen.getByLabelText(label);

describe('interface (React)', () => {
  it('pede a chave e mostra o convite para cadastrar contas', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(await screen.findByLabelText('Chave de acesso'), 'chave-da-interface-1');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('heading', { name: 'Comece pelas suas contas' })).toBeTruthy();
    expect(screen.queryByText(/Dados de demonstração/)).toBeNull();
  });

  it('cria conta e cartão, com erro por campo no cartão', async () => {
    const user = userEvent.setup();
    await goTo('#/contas');
    render(<App />);
    await screen.findByRole('heading', { name: 'Nova conta' });
    await user.type(field('Nome'), 'Conta do banco');
    await user.type(field('Saldo em'), '2.500,00');
    await user.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(await screen.findByText('Conta “Conta do banco” criada.')).toBeTruthy();

    await user.type(field('Nome'), 'Cartão');
    await user.selectOptions(field('Tipo'), 'cartao');
    await user.type(field('Limite (R$)'), '4000');
    await user.type(field('Dia do fechamento'), '3');
    await user.type(field('Dia do vencimento'), '3');
    await user.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(await screen.findByText('O vencimento não pode ser no dia do fechamento.')).toBeTruthy();
    expect(field('Dia do vencimento').getAttribute('aria-invalid')).toBe('true');
    await user.clear(field('Dia do vencimento'));
    await user.type(field('Dia do vencimento'), '10');
    await user.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(await screen.findByRole('link', { name: 'Cartão' })).toBeTruthy();
    expect(screen.getByText(/disponível R\$\s4\.000,00/)).toBeTruthy();
  });

  it('lança compra parcelada no cartão e mostra as parcelas', async () => {
    const user = userEvent.setup();
    await goTo('#/lancamentos');
    render(<App />);
    await screen.findByRole('heading', { name: 'Novo lançamento' });
    await user.selectOptions(field('Conta'), 'Cartão');
    await user.type(field('Valor (R$)'), '1200');
    await user.selectOptions(field('Categoria'), 'compras');
    await user.selectOptions(field(/^Parcelas/), '4');
    expect(screen.getByText(/4× de R\$\s300,00/)).toBeTruthy();
    await user.type(field('Descrição'), 'Cadeira');
    await user.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(await screen.findByText('Compra lançada em 4 parcelas.')).toBeTruthy();
    expect(await screen.findByText('1/4')).toBeTruthy();

    // sem categoria: erro no campo
    await user.selectOptions(field('Categoria'), '');
    await user.type(field('Valor (R$)'), '10');
    await user.type(field('Descrição'), 'Sem categoria');
    await user.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(await screen.findByText('Escolha a categoria.')).toBeTruthy();
  });

  it('transferência aparece uma vez na lista e não conta como despesa', async () => {
    const user = userEvent.setup();
    await goTo('#/lancamentos');
    render(<App />);
    await screen.findByRole('heading', { name: 'Novo lançamento' });
    await user.click(screen.getByRole('radio', { name: 'Transferência' }));
    await user.selectOptions(field('Sai de'), 'Conta do banco');
    await user.selectOptions(field('Vai para'), 'Cartão');
    await user.type(field('Valor (R$)'), '50');
    await user.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(await screen.findByText('Conta do banco → Cartão')).toBeTruthy();
    expect(screen.getAllByText(/Conta do banco → Cartão|Cartão → Conta do banco/)).toHaveLength(1);
    expect(screen.getByText(/saiu/).querySelector('.neg').textContent).toMatch(/300,00/);
  });

  it('meta: cria, guarda dinheiro e mostra o progresso', async () => {
    const user = userEvent.setup();
    await goTo('#/metas');
    render(<App />);
    await screen.findByRole('heading', { name: 'Nova meta' });
    await user.type(field('Nome'), 'Viagem');
    await user.type(field('Quanto (R$)'), '1000');
    await user.click(screen.getByRole('button', { name: 'Criar meta' }));
    const card = (await screen.findByRole('heading', { name: 'Viagem' })).closest('article');
    await user.type(within(card).getByLabelText('Guardar (R$)'), '250');
    await user.click(within(card).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(within(card).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25'));
    await user.click(within(card).getByLabelText('é retirada'));
    await user.type(within(card).getByLabelText('Retirar (R$)'), '999');
    await user.click(within(card).getByRole('button', { name: 'Retirar' }));
    expect(await within(card).findByText('A retirada é maior que o valor guardado.')).toBeTruthy();
  });

  it('visão geral mostra o mês com o gasto por categoria', async () => {
    await goTo('#/inicio');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Gastos por categoria' })).toBeTruthy();
    const despesas = screen.getByText('Despesas').parentElement;
    expect(within(despesas).getByText(/R\$\s300,00/)).toBeTruthy();
  });
});

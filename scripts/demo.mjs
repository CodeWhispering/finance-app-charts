/**
 * Demonstração: banco em memória com 13 meses de uma vida financeira INVENTADA, criada pelas
 * mesmas funções que a interface usa (as regras de fatura, parcelas e projeção são as reais).
 * A tela mostra uma faixa avisando que são dados de demonstração.
 *
 *   npm run build && npm run demo            # http://127.0.0.1:3063
 *   node scripts/demo.mjs --porta 4000 --vazio
 */
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

process.emitWarning = () => {};
const { createFinance } = await import('../server/finance.js');
const { createFinanceServer } = await import('../server/app.js');
const { addMonths, dayIn, monthOf } = await import('../server/calendar.js');

const args = process.argv.slice(2);
const port = Number(args[args.indexOf('--porta') + 1]) || 3063;
const empty = args.includes('--vazio');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const f = createFinance(':memory:');

// sorteio com semente fixa: a mesma demonstração toda vez
let seed = 20261217;
const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const between = (a, b) => Math.round((a + r() * (b - a)) * 100) / 100;
const pick = (xs) => xs[Math.floor(r() * xs.length)];

if (!empty) {
  const today = f.today();
  const thisMonth = monthOf(today);
  const first = addMonths(thisMonth, -12);
  const start = `${addMonths(first, -1)}-25`;
  const conta = f.createAccount({ nome: 'Conta corrente', tipo: 'corrente', saldoInicial: '3200', inicio: start }).id;
  const reserva = f.createAccount({ nome: 'Poupança', tipo: 'poupanca', saldoInicial: '8000', inicio: start }).id;
  const carteira = f.createAccount({ nome: 'Dinheiro', tipo: 'carteira', saldoInicial: '150', inicio: start }).id;
  const invest = f.createAccount({ nome: 'Tesouro e CDB', tipo: 'investimento', saldoInicial: '12000', inicio: start }).id;
  const cartao = f.createAccount({ nome: 'Cartão de crédito', tipo: 'cartao', limite: '9000', fechamento: 3, vencimento: 10, inicio: start }).id;

  for (const [k, v] of Object.entries({ mercado: 1400, alimentacao: 650, transporte: 380, lazer: 350, compras: 500, assinaturas: 120, saude: 300, contas: 450 })) f.updateCategory(k, { orcamento: v });
  f.createRule({ contem: 'padaria do bairro', categoria: 'mercado' });

  const fixed = [
    { descricao: 'Salário', tipo: 'receita', valor: 6800, conta, categoria: 'salario', dia: 5 },
    { descricao: 'Aluguel', tipo: 'despesa', valor: 1900, conta, categoria: 'moradia', dia: 8 },
    { descricao: 'Condomínio', tipo: 'despesa', valor: 480, conta, categoria: 'moradia', dia: 10 },
    { descricao: 'Conta de luz', tipo: 'despesa', valor: 210, conta, categoria: 'contas', dia: 15, varia: [160, 280] },
    { descricao: 'Internet', tipo: 'despesa', valor: 119.9, conta, categoria: 'contas', dia: 20 },
    { descricao: 'Streaming de vídeo', tipo: 'despesa', valor: 55.9, conta: cartao, categoria: 'assinaturas', dia: 12 },
    { descricao: 'Academia', tipo: 'despesa', valor: 119, conta: cartao, categoria: 'saude', dia: 2 },
  ].map((x) => ({ ...x, id: f.createRecurring(x).id }));
  f.db.prepare('UPDATE recurring SET since = ?').run(first);

  for (let m = first; m <= thisMonth; m = addMonths(m, 1)) {
    const until = m === thisMonth ? today : dayIn(m, 31);
    const on = (day) => dayIn(m, day);
    const ok = (date) => date <= until;
    for (const x of fixed) if (ok(on(x.dia))) f.launchRecurring(x.id, { mes: m, valor: x.varia ? between(...x.varia) : x.valor });
    const card = (day, descricao, categoria, valor, parcelas) => ok(on(day)) && f.createTx({ tipo: 'despesa', conta: cartao, data: on(day), descricao, categoria, valor, parcelas });
    // mercado, restaurantes e transporte
    for (const d of [3, 10, 17, 25]) card(d + Math.floor(r() * 3), pick(['Supermercado Central', 'Atacado Bom Preço', 'Hortifruti da esquina']), 'mercado', between(180, 420));
    for (let i = 0; i < 7; i++) card(1 + Math.floor(r() * 28), pick(['Restaurante por quilo', 'Delivery de pizza', 'Lanchonete', 'Café da praça']), 'alimentacao', between(28, 115));
    for (let i = 0; i < 9; i++) card(1 + Math.floor(r() * 28), pick(['Corrida por aplicativo', 'Posto de combustível']), 'transporte', between(14, 60));
    if (r() < 0.7) card(5 + Math.floor(r() * 20), pick(['Cinema', 'Show', 'Livraria']), 'lazer', between(40, 180));
    if (r() < 0.5) card(5 + Math.floor(r() * 20), pick(['Loja de roupas', 'Loja de casa', 'Eletrônicos']), 'compras', between(80, 380));
    if (r() < 0.4) card(5 + Math.floor(r() * 20), 'Farmácia', 'saude', between(25, 140));
    if (ok(on(6))) f.createTx({ tipo: 'despesa', conta: carteira, data: on(6), descricao: 'Padaria do bairro', categoria: 'mercado', valor: between(30, 70) });
    if (ok(on(12)) && r() < 0.6) f.createTx({ tipo: 'receita', conta, data: on(12), descricao: 'Projeto freelance', categoria: 'freelance', valor: between(600, 1800) });
    if (ok(on(28))) f.createTx({ tipo: 'receita', conta: invest, data: on(28), descricao: 'Rendimento', categoria: 'rendimentos', valor: between(95, 140) + monthsSince(first, m) * 8 });
    if (ok(on(6))) f.createTx({ tipo: 'transferencia', conta, destino: invest, data: on(6), valor: 700, descricao: 'Aporte mensal' });
    if (ok(on(6))) f.createTx({ tipo: 'transferencia', conta, destino: carteira, data: on(6), valor: 60, descricao: 'Saque' });
    // compras parceladas
    if (m === addMonths(thisMonth, -5)) card(14, 'Notebook', 'compras', 4800, 10);
    if (m === addMonths(thisMonth, -2)) card(20, 'Passagens aéreas', 'lazer', 1860, 6);
  }
  // faturas vencidas pagas no vencimento, pela conta corrente
  for (const s of f.statements(cartao)) if (s.due < today && s.remainingCents > 0) f.payStatement(cartao, s.ref, { de: conta, data: s.due });

  // as metas guardam dinheiro na poupança: cada aporte é também uma transferência da conta corrente
  const save = (goal, valor, data, observacao) => {
    f.contribute(goal, { valor, data, observacao: observacao ?? '' });
    if (!observacao) f.createTx({ tipo: 'transferencia', conta, destino: reserva, data, valor, descricao: 'Guardar para as metas' });
  };
  const g1 = f.createGoal({ nome: 'Reserva de emergência', alvo: '30000', prazo: dayIn(addMonths(thisMonth, 14), 28) }).id;
  save(g1, '8000', `${first}-02`, 'Saldo que já estava na poupança');
  for (let i = 9; i >= 0; i--) if (dayIn(addMonths(thisMonth, -i), 7) <= today) save(g1, String(1100 + (i % 3) * 100), dayIn(addMonths(thisMonth, -i), 7));
  const g2 = f.createGoal({ nome: 'Viagem de férias', alvo: '9000', prazo: dayIn(addMonths(thisMonth, 7), 15) }).id;
  for (let i = 5; i >= 0; i--) if (dayIn(addMonths(thisMonth, -i), 9) <= today) save(g2, '550', dayIn(addMonths(thisMonth, -i), 9));
  const g3 = f.createGoal({ nome: 'Curso de inglês', alvo: '2400' }).id;
  for (let i = 6; i >= 1; i--) f.contribute(g3, { valor: '400', data: dayIn(addMonths(thisMonth, -i - 3), 11) });
}
function monthsSince(a, b) {
  return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5)) - Number(a.slice(5));
}

const dist = resolve(root, 'dist');
const server = createFinanceServer({ finance: f, demo: !empty, staticDir: existsSync(dist) ? dist : null });
server.listen(port, '127.0.0.1', () => {
  console.log(`Demonstração em http://127.0.0.1:${port}${empty ? ' (vazia)' : ' (dados inventados)'}`);
  process.send?.({ ready: true, port });
});
const stop = () => server.close(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

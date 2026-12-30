import { beforeEach, describe, expect, it } from 'vitest';
import { createFinance } from '../server/finance.js';

process.emitWarning = () => {};
let clock;
let f;
const at = (date) => (clock = Date.parse(`${date}T15:00:00Z`)); // meio-dia em São Paulo
const fail = (fn) => {
  try {
    fn();
  } catch (e) {
    return { status: e.status, details: e.details ?? {}, message: e.message };
  }
  throw new Error('deveria ter falhado');
};

let conta, poupanca, cartao;
beforeEach(() => {
  at('2026-12-17');
  f = createFinance(':memory:', { now: () => clock });
  conta = f.createAccount({ nome: 'Conta', tipo: 'corrente', saldoInicial: '1000', inicio: '2026-10-01' }).id;
  poupanca = f.createAccount({ nome: 'Poupança', tipo: 'poupanca', saldoInicial: '0', inicio: '2026-10-01' }).id;
  cartao = f.createAccount({ nome: 'Cartão', tipo: 'cartao', limite: '5000', fechamento: 3, vencimento: 10, inicio: '2026-10-01' }).id;
});

describe('contas', () => {
  it('valida o cartão e não deixa excluir conta com histórico', () => {
    expect(fail(() => f.createAccount({ nome: '', tipo: 'cartao', fechamento: 40, vencimento: 3 })).details).toMatchObject({ nome: expect.any(String), fechamento: expect.any(String), limite: expect.any(String) });
    expect(fail(() => f.createAccount({ nome: 'X', tipo: 'cartao', limite: '100', fechamento: 5, vencimento: 5 })).details).toHaveProperty('vencimento');
    f.createTx({ tipo: 'despesa', conta, valor: '10', categoria: 'mercado', descricao: 'Pão' });
    expect(fail(() => f.removeAccount(conta)).status).toBe(409);
    expect(f.updateAccount(conta, { arquivada: true }).archived).toBe(true);
    expect(f.listAccounts().map((a) => a.id)).not.toContain(conta);
  });

  it('lançamento antes da abertura da conta é recusado', () => {
    expect(fail(() => f.createTx({ tipo: 'despesa', conta, valor: '1', categoria: 'mercado', descricao: 'x', data: '2026-09-30' })).details).toHaveProperty('data');
  });
});

describe('lançamentos', () => {
  it('valida tipo, categoria do tipo certo e parcelas só no cartão', () => {
    expect(fail(() => f.createTx({ tipo: 'despesa', conta, valor: '10', categoria: 'salario', descricao: 'x' })).details.categoria).toMatch(/receita/);
    expect(fail(() => f.createTx({ tipo: 'despesa', conta, valor: '10', categoria: 'mercado', descricao: 'x', parcelas: 3 })).details.parcelas).toMatch(/cartão/);
    expect(fail(() => f.createTx({ tipo: 'despesa', conta, valor: '-10', categoria: 'mercado', descricao: 'x' })).details.valor).toMatch(/positivo/);
    expect(fail(() => f.createTx({ tipo: 'despesa', conta, valor: 'abc', categoria: 'mercado', descricao: 'x' })).details.valor).toBe('Valor inválido.');
  });

  it('compra parcelada: N lançamentos que somam o total, um em cada fatura', () => {
    const t = f.createTx({ tipo: 'despesa', conta: cartao, valor: '1000,00', parcelas: 3, categoria: 'compras', descricao: 'Celular', data: '2026-12-05' });
    const parts = f.listTx({ account: cartao }).filter((x) => x.groupId === t.groupId).sort((a, b) => a.installment - b.installment);
    expect(parts.map((p) => p.amountCents)).toEqual([-33334, -33333, -33333]);
    expect(parts.map((p) => p.statement)).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(parts.map((p) => p.date)).toEqual(['2026-12-05', '2027-01-05', '2027-02-05']);
    expect(parts.every((p) => p.purchaseDate === '2026-12-05')).toBe(true);
    // o limite fica comprometido pelo total; a despesa do mês conta só a parcela do mês
    const card = f.getAccount(cartao);
    expect(card.committedCents).toBe(100000);
    expect(card.availableCents).toBe(400000);
    expect(f.summary('2026-12').totals.expenseCents).toBe(33334);
    // excluir: uma parcela ou a compra inteira
    f.removeTx(parts[2].id);
    expect(f.getAccount(cartao).committedCents).toBe(66667);
    f.removeTx(parts[0].id, { group: true });
    expect(f.getAccount(cartao).committedCents).toBe(0);
  });

  it('transferência: duas pontas ligadas, não é receita nem despesa, e sai inteira ao excluir', () => {
    const t = f.createTx({ tipo: 'transferencia', conta, destino: poupanca, valor: '300' });
    expect(f.getAccount(conta).balanceCents).toBe(70000);
    expect(f.getAccount(poupanca).balanceCents).toBe(30000);
    expect(f.summary('2026-12').totals).toMatchObject({ incomeCents: 0, expenseCents: 0 });
    f.updateTx(t.id, { valor: '250' });
    expect(f.getAccount(poupanca).balanceCents).toBe(25000);
    f.removeTx(t.transferId);
    expect(f.getAccount(conta).balanceCents).toBe(100000);
    expect(f.listTx()).toHaveLength(0);
  });

  it('editar a data de uma compra no cartão muda a fatura', () => {
    const t = f.createTx({ tipo: 'despesa', conta: cartao, valor: '50', categoria: 'mercado', descricao: 'Feira', data: '2026-12-02' });
    expect(t.statement).toBe('2026-12');
    expect(f.updateTx(t.id, { data: '2026-12-03' }).statement).toBe('2027-01');
  });
});

describe('fatura', () => {
  it('aberta → fechada → vencida → paga, e o pagamento é transferência', () => {
    at('2026-11-20');
    f.createTx({ tipo: 'despesa', conta: cartao, valor: '200', categoria: 'mercado', descricao: 'Mercado', data: '2026-11-20' });
    expect(f.statements(cartao).find((s) => s.ref === '2026-12').status).toBe('aberta');
    at('2026-12-05');
    expect(f.statement(cartao, '2026-12')).toMatchObject({ status: 'fechada', totalCents: 20000, closing: '2026-12-03', due: '2026-12-10' });
    at('2026-12-11');
    expect(f.statement(cartao, '2026-12').status).toBe('vencida');
    f.payStatement(cartao, '2026-12', { de: conta, valor: '50' });
    expect(f.statement(cartao, '2026-12')).toMatchObject({ status: 'paga em parte', remainingCents: 15000 });
    const s = f.payStatement(cartao, '2026-12', { de: conta });
    expect(s).toMatchObject({ status: 'paga', remainingCents: 0 });
    expect(f.getAccount(conta).balanceCents).toBe(80000);
    expect(f.getAccount(cartao).balanceCents).toBe(0);
    // o pagamento não é despesa: a compra já contou em novembro
    expect(f.summary('2026-12').totals.expenseCents).toBe(0);
    expect(f.summary('2026-11').totals.expenseCents).toBe(20000);
    expect(fail(() => f.payStatement(cartao, '2026-12', { de: cartao })).details).toHaveProperty('de');
  });
});

describe('orçamento, contas fixas e previsão do mês', () => {
  it('situação do orçamento: perto, passou e ritmo alto', () => {
    f.updateCategory('mercado', { orcamento: '1000' });
    f.updateCategory('lazer', { orcamento: '100' });
    f.updateCategory('transporte', { orcamento: '300' });
    f.createTx({ tipo: 'despesa', conta, valor: '850', categoria: 'mercado', descricao: 'Mercado', data: '2026-12-10' });
    f.createTx({ tipo: 'despesa', conta, valor: '150', categoria: 'lazer', descricao: 'Show', data: '2026-12-10' });
    f.createTx({ tipo: 'despesa', conta, valor: '200', categoria: 'transporte', descricao: 'Combustível', data: '2026-12-10' });
    const b = Object.fromEntries(f.budget('2026-12').map((x) => [x.key, x]));
    expect(b.mercado.status).toBe('perto');
    expect(b.lazer.status).toBe('estourou');
    expect(b.transporte.status).toBe('ritmo alto'); // 200 em 17 dias → ~365 no mês
    expect(fail(() => f.updateCategory('salario', { orcamento: '10' })).details).toHaveProperty('orcamento');
  });

  it('conta fixa pendente entra na previsão; atrasada entra hoje; lançar tira da lista', () => {
    const aluguel = f.createRecurring({ descricao: 'Aluguel', tipo: 'despesa', valor: '600', conta, categoria: 'moradia', dia: 10 }).id;
    f.createRecurring({ descricao: 'Salário', tipo: 'receita', valor: '2000', conta, categoria: 'salario', dia: 20 });
    const cf = f.cashflow('2026-12');
    expect(cf.todayCents).toBe(100000);
    expect(cf.upcoming.map((u) => [u.description, u.late])).toEqual([
      ['Aluguel', true],
      ['Salário', false],
    ]);
    expect(cf.days.find((d) => d.date === '2026-12-18').balanceCents).toBe(40000); // aluguel atrasado já descontado
    expect(cf.days.find((d) => d.date === '2026-12-20').balanceCents).toBe(240000);
    expect(cf.endCents).toBe(240000);
    expect(cf.lowest).toEqual({ date: '2026-12-18', balanceCents: 40000 });
    f.launchRecurring(aluguel, { valor: '610' });
    expect(fail(() => f.launchRecurring(aluguel)).status).toBe(409);
    const after = f.cashflow('2026-12');
    expect(after.todayCents).toBe(39000);
    expect(after.upcoming).toHaveLength(1);
  });

  it('fatura que vence no mês entra na previsão do saldo', () => {
    at('2026-12-01');
    f.createTx({ tipo: 'despesa', conta: cartao, valor: '300', categoria: 'mercado', descricao: 'Mercado', data: '2026-11-25' });
    const cf = f.cashflow('2026-12');
    expect(cf.upcoming).toEqual([expect.objectContaining({ kind: 'fatura', ref: '2026-12', date: '2026-12-10', amountCents: -30000 })]);
    expect(cf.days.find((d) => d.date === '2026-12-10').balanceCents).toBe(70000);
  });
});

describe('metas', () => {
  it('ritmo dos últimos 3 meses define a previsão e a situação', () => {
    const g = f.createGoal({ nome: 'Viagem', alvo: '6000', prazo: '2027-06-30' }).id;
    for (const d of ['2026-10-05', '2026-11-05', '2026-12-05']) f.contribute(g, { valor: '500', data: d });
    let goal = f.getGoal(g);
    expect(goal).toMatchObject({ savedCents: 150000, paceCents: 50000, projectedDate: '2027-09-30', status: 'atrasada' });
    expect(goal.neededPerMonthCents).toBe(64286); // 4.500 em 7 meses (dezembro a junho)
    f.contribute(g, { valor: '2000', data: '2026-12-15' });
    goal = f.getGoal(g);
    expect(goal.status).toBe('no ritmo');
    expect(goal.projection.at(-1).savedCents).toBe(600000);
    expect(fail(() => f.contribute(g, { valor: '99999', retirada: true })).details.valor).toMatch(/maior/);
    expect(fail(() => f.contribute(g, { valor: '10', data: '2026-12-25' })).details.data).toMatch(/futura/);
    expect(fail(() => f.createGoal({ nome: 'X', alvo: '10', prazo: '2026-01-01' })).details).toHaveProperty('prazo');
  });

  it('sem aportes recentes a meta fica parada; ao bater o alvo, concluída', () => {
    const g = f.createGoal({ nome: 'Curso', alvo: '100' }).id;
    f.contribute(g, { valor: '40', data: '2026-06-01' });
    expect(f.getGoal(g).status).toBe('parada');
    f.contribute(g, { valor: '60' });
    expect(f.getGoal(g).status).toBe('concluida');
  });
});

describe('patrimônio', () => {
  it('soma o que tem e desconta o que deve, com a compra parcelada inteira desde o dia da compra', () => {
    f.createTx({ tipo: 'despesa', conta: cartao, valor: '1200', parcelas: 12, categoria: 'compras', descricao: 'Geladeira', data: '2026-11-10' });
    const nw = f.netWorth(3);
    expect(nw.points.map((p) => p.month)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(nw.points[0]).toMatchObject({ assetsCents: 100000, debtsCents: 0, netCents: 100000 });
    expect(nw.points[1]).toMatchObject({ debtsCents: 120000, netCents: -20000 });
  });
});

describe('importação de extrato', () => {
  const ofx = (memo) =>
    Buffer.concat([
      Buffer.from('OFXHEADER:100\nDATA:OFXSGML\nCHARSET:1252\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL<BANKACCTFROM><BANKID>1<ACCTID>123</BANKACCTFROM><BANKTRANLIST>'),
      Buffer.from(`<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261210<TRNAMT>-45.90<FITID>A1<MEMO>${memo}</STMTTRN>`, 'latin1'),
      Buffer.from('<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261205<TRNAMT>3000.00<FITID>A2<MEMO>SALARIO EMPRESA</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>'),
    ]);

  it('OFX em Windows-1252: acentos certos, categoria sugerida e nada duplicado na segunda vez', () => {
    f.createRule({ contem: 'padaria são joão', categoria: 'mercado' });
    const p = f.parseStatementFile(conta, ofx('PADARIA SÃO JOÃO'));
    expect(p.items.map((x) => [x.description, x.category, x.duplicate])).toEqual([
      ['PADARIA SÃO JOÃO', 'mercado', false],
      ['SALARIO EMPRESA', 'salario', false],
    ]);
    expect(f.importStatement(conta, ofx('PADARIA SÃO JOÃO'), { categories: { 1: 'freelance' } })).toMatchObject({ added: 2, skipped: 0 });
    expect(f.listTx({ q: 'SALARIO' })[0].category).toBe('freelance');
    expect(f.importStatement(conta, ofx('PADARIA SÃO JOÃO'))).toMatchObject({ added: 0, skipped: 2 });
  });

  it('CSV: duas compras iguais no mesmo dia são legítimas; o que já existe não entra de novo', () => {
    const csv = 'Data;Descrição;Valor\n10/12/2026;Café;-8,50\n10/12/2026;Café;-8,50\n11/12/2026;Farmácia;-32,00\n';
    f.createTx({ tipo: 'despesa', conta, valor: '8,50', categoria: 'alimentacao', descricao: 'Café', data: '2026-12-10' });
    const p = f.parseStatementFile(conta, Buffer.from(csv));
    expect(p.items.map((x) => x.duplicate)).toEqual([true, false, false]);
    expect(f.importStatement(conta, Buffer.from(csv)).added).toBe(2);
    expect(fail(() => f.parseStatementFile(conta, Buffer.from('qualquer coisa'))).status).toBe(422);
  });
});

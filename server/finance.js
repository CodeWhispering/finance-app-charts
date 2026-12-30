/**
 * Regras e banco do app: contas, cartão com fatura e parcelas, lançamentos, transferências,
 * orçamento por categoria, contas fixas, metas e patrimônio. Todo valor em centavos inteiros.
 */
import { openDatabase, transaction } from './db.js';
import { HttpError } from './http.js';
import { addDays, addMonths, dayIn, daysInMonth, isDate, isMonth, lastDay, monthOf, monthsBetween, shiftMonths, splitInstallments, statementDates, statementFor, todayIn } from './calendar.js';
import { CATEGORIES, categorize, normalizeText } from './import/categories.js';
import { importCSV } from './import/csv.js';
import { parseMoney } from './import/money.js';
import { decodeOFX, parseOFX } from './import/ofx.js';

const MIGRATIONS = [
  `CREATE TABLE accounts (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('corrente','poupanca','carteira','investimento','cartao')),
     opening_cents INTEGER NOT NULL DEFAULT 0,
     opening_date TEXT NOT NULL,
     closing_day INTEGER,
     due_day INTEGER,
     limit_cents INTEGER,
     archived INTEGER NOT NULL DEFAULT 0,
     position INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE categories (
     key TEXT PRIMARY KEY,
     label TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('receita','despesa')),
     budget_cents INTEGER NOT NULL DEFAULT 0,
     builtin INTEGER NOT NULL DEFAULT 0,
     position INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE recurring (
     id INTEGER PRIMARY KEY,
     description TEXT NOT NULL,
     amount_cents INTEGER NOT NULL,
     account_id INTEGER NOT NULL REFERENCES accounts(id),
     category TEXT NOT NULL REFERENCES categories(key),
     day INTEGER NOT NULL,
     active INTEGER NOT NULL DEFAULT 1,
     since TEXT NOT NULL
   );
   CREATE TABLE transactions (
     id INTEGER PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id),
     date TEXT NOT NULL,
     purchase_date TEXT,
     statement TEXT,
     description TEXT NOT NULL,
     amount_cents INTEGER NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('receita','despesa','transferencia')),
     category TEXT REFERENCES categories(key),
     transfer_id INTEGER,
     group_id INTEGER,
     installment INTEGER,
     installments INTEGER,
     recurring_id INTEGER REFERENCES recurring(id) ON DELETE SET NULL,
     fitid TEXT,
     note TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL
   );
   CREATE INDEX tx_account_date ON transactions (account_id, date);
   CREATE INDEX tx_date ON transactions (date);
   CREATE INDEX tx_statement ON transactions (account_id, statement);
   CREATE TABLE rules (id INTEGER PRIMARY KEY, match TEXT NOT NULL, category TEXT NOT NULL REFERENCES categories(key) ON DELETE CASCADE);
   CREATE TABLE goals (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     target_cents INTEGER NOT NULL,
     deadline TEXT,
     created_at TEXT NOT NULL
   );
   CREATE TABLE contributions (
     id INTEGER PRIMARY KEY,
     goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
     date TEXT NOT NULL,
     amount_cents INTEGER NOT NULL,
     note TEXT NOT NULL DEFAULT ''
   );`,
];

export const ACCOUNT_KINDS = { corrente: 'Conta corrente', poupanca: 'Poupança', carteira: 'Dinheiro', investimento: 'Investimentos', cartao: 'Cartão de crédito' };
/** Contas cujo saldo está disponível para pagar as contas do mês. */
const LIQUID = ['corrente', 'poupanca', 'carteira'];
const MAX_CENTS = 100_000_000_00; // R$ 100 milhões
const NEAR = 0.8;

const invalid = (details, message = 'Confira os campos destacados.') => new HttpError(422, 'validation_failed', message, details);
const notFound = (what) => new HttpError(404, 'not_found', `${what} não encontrado.`);
const conflict = (message) => new HttpError(409, 'conflict', message);

/** Valor digitado (centavos, número em reais ou texto "1.234,56") → centavos positivos. */
function money(value, field, d, { allowZero = false, required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) d[field] = 'Informe o valor.';
    return null;
  }
  const cents = typeof value === 'number' ? Math.round(value * 100) : parseMoney(String(value));
  if (cents === null || !Number.isFinite(cents)) d[field] = 'Valor inválido.';
  else if (cents < 0) d[field] = 'Use um valor positivo; o tipo define se entra ou sai.';
  else if (!allowZero && cents === 0) d[field] = 'O valor precisa ser maior que zero.';
  else if (cents > MAX_CENTS) d[field] = 'Valor alto demais.';
  else return cents;
  return null;
}
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const dayNumber = (v, field, d) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 31) {
    d[field] = 'Dia entre 1 e 31.';
    return null;
  }
  return n;
};

export function createFinance(file, { now = () => Date.now(), timeZone = 'America/Sao_Paulo' } = {}) {
  const db = openDatabase(file, MIGRATIONS);
  if (!db.prepare('SELECT 1 FROM categories LIMIT 1').get()) {
    const ins = db.prepare('INSERT INTO categories (key, label, kind, builtin, position) VALUES (?, ?, ?, 1, ?)');
    CATEGORIES.forEach((c, i) => ins.run(c.key, c.label, c.kind === 'income' ? 'receita' : 'despesa', i));
  }
  const today = () => todayIn(timeZone, now());
  const q = (sql) => db.prepare(sql);

  // ------------------------------------------------------------------ contas
  const rawAccount = (id) => {
    const a = q('SELECT * FROM accounts WHERE id = ?').get(Number(id));
    if (!a) throw notFound('Conta');
    return a;
  };
  const card = (a) => ({ closingDay: a.closing_day, dueDay: a.due_day });

  /** Saldo até a data. No cartão, a compra parcelada pesa inteira desde o dia da compra (é dívida). */
  function balanceAt(a, date) {
    if (a.opening_date > date) return 0;
    const col = a.kind === 'cartao' ? 'COALESCE(purchase_date, date)' : 'date';
    return a.opening_cents + q(`SELECT COALESCE(SUM(amount_cents), 0) AS s FROM transactions WHERE account_id = ? AND ${col} <= ?`).get(a.id, date).s;
  }

  function shapeAccount(a) {
    const t = today();
    const out = { id: a.id, name: a.name, kind: a.kind, kindLabel: ACCOUNT_KINDS[a.kind], openingCents: a.opening_cents, openingDate: a.opening_date, archived: Boolean(a.archived), balanceCents: balanceAt(a, t) };
    if (a.kind === 'cartao') {
      const committed = a.opening_cents + q('SELECT COALESCE(SUM(amount_cents), 0) AS s FROM transactions WHERE account_id = ?').get(a.id).s;
      const current = statementFor(t, card(a));
      Object.assign(out, { closingDay: a.closing_day, dueDay: a.due_day, limitCents: a.limit_cents, availableCents: a.limit_cents + committed, committedCents: 0 - committed, currentStatement: statementSummary(a, current) });
    }
    return out;
  }

  function parseAccount(input, current = null) {
    const d = {};
    const name = text(input.nome ?? current?.name, 60);
    if (!name) d.nome = 'Dê um nome à conta.';
    const kind = current ? current.kind : input.tipo;
    if (!current && !ACCOUNT_KINDS[kind]) d.tipo = 'Escolha o tipo da conta.';
    let opening = current?.opening_cents ?? 0;
    if (input.saldoInicial !== undefined) {
      const raw = String(input.saldoInicial).trim();
      const neg = raw.startsWith('-') || raw.startsWith('−');
      const v = money(neg ? raw.slice(1) : input.saldoInicial, 'saldoInicial', d, { allowZero: true, required: false });
      if (v !== null) opening = neg ? -v : v;
    }
    const openingDate = input.inicio ?? current?.opening_date ?? today();
    if (!isDate(openingDate)) d.inicio = 'Data inválida.';
    let closingDay = null, dueDay = null, limit = null;
    if (kind === 'cartao') {
      closingDay = dayNumber(input.fechamento ?? current?.closing_day, 'fechamento', d);
      dueDay = dayNumber(input.vencimento ?? current?.due_day, 'vencimento', d);
      limit = input.limite !== undefined ? money(input.limite, 'limite', d) : (current?.limit_cents ?? money(undefined, 'limite', d));
      if (closingDay && dueDay && closingDay === dueDay) d.vencimento = 'O vencimento não pode ser no dia do fechamento.';
      if (kind === 'cartao' && opening > 0) d.saldoInicial = 'No cartão, o saldo inicial é a dívida (negativo) ou zero.';
    }
    if (Object.keys(d).length) throw invalid(d);
    return { name, kind, opening, openingDate, closingDay, dueDay, limit };
  }

  const listAccounts = ({ archived = false } = {}) => q(`SELECT * FROM accounts ${archived ? '' : 'WHERE archived = 0'} ORDER BY position, id`).all().map(shapeAccount);
  function createAccount(input) {
    const v = parseAccount(input);
    const pos = q('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM accounts').get().p;
    const id = q('INSERT INTO accounts (name, kind, opening_cents, opening_date, closing_day, due_day, limit_cents, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(v.name, v.kind, v.opening, v.openingDate, v.closingDay, v.dueDay, v.limit, pos).lastInsertRowid;
    return shapeAccount(rawAccount(id));
  }
  function updateAccount(id, input) {
    const a = rawAccount(id);
    const v = parseAccount(input, a);
    const archived = input.arquivada === undefined ? a.archived : input.arquivada ? 1 : 0;
    if (a.kind === 'cartao' && (v.closingDay !== a.closing_day || v.dueDay !== a.due_day)) {
      // só as compras ainda não fechadas mudam de fatura; as faturas antigas ficam como foram
      const t = today();
      transaction(db, () => {
        q('UPDATE accounts SET closing_day = ?, due_day = ? WHERE id = ?').run(v.closingDay, v.dueDay, a.id);
        for (const tx of q("SELECT id, date, installment FROM transactions WHERE account_id = ? AND kind <> 'transferencia' AND date >= ? AND (installment IS NULL OR installment = 1)").all(a.id, t)) {
          q('UPDATE transactions SET statement = ? WHERE id = ?').run(statementFor(tx.date, { closingDay: v.closingDay, dueDay: v.dueDay }), tx.id);
        }
      });
    }
    q('UPDATE accounts SET name = ?, opening_cents = ?, opening_date = ?, closing_day = ?, due_day = ?, limit_cents = ?, archived = ? WHERE id = ?').run(v.name, v.opening, v.openingDate, v.closingDay, v.dueDay, v.limit, archived, a.id);
    return shapeAccount(rawAccount(a.id));
  }
  function removeAccount(id) {
    const a = rawAccount(id);
    if (q('SELECT 1 FROM transactions WHERE account_id = ? LIMIT 1').get(a.id) || q('SELECT 1 FROM recurring WHERE account_id = ? LIMIT 1').get(a.id)) {
      throw conflict('Esta conta tem lançamentos ou contas fixas. Arquive em vez de excluir, para não perder o histórico.');
    }
    q('DELETE FROM accounts WHERE id = ?').run(a.id);
    return { ok: true };
  }

  // ------------------------------------------------------------------ faturas do cartão
  function statementSummary(a, ref) {
    const dates = statementDates(ref, card(a));
    const r = q("SELECT COALESCE(SUM(CASE WHEN kind <> 'transferencia' THEN amount_cents END), 0) AS charges, COALESCE(SUM(CASE WHEN kind = 'transferencia' THEN amount_cents END), 0) AS paid, COUNT(CASE WHEN kind <> 'transferencia' THEN 1 END) AS n FROM transactions WHERE account_id = ? AND statement = ?").get(a.id, ref);
    const total = -r.charges;
    const paid = r.paid;
    const t = today();
    let status;
    if (t < dates.closing) status = 'aberta';
    else if (total > 0 && paid >= total) status = 'paga';
    else if (total <= 0) status = 'sem valor';
    else if (t > dates.due) status = paid > 0 ? 'paga em parte' : 'vencida';
    else status = paid > 0 ? 'paga em parte' : 'fechada';
    return { ref, ...dates, totalCents: total, paidCents: paid, remainingCents: Math.max(0, total - paid), count: r.n, status };
  }
  function statements(accountId) {
    const a = rawAccount(accountId);
    if (a.kind !== 'cartao') throw invalid({ conta: 'Só cartão de crédito tem fatura.' }, 'Só cartão de crédito tem fatura.');
    const current = statementFor(today(), card(a));
    const refs = new Set(q('SELECT DISTINCT statement FROM transactions WHERE account_id = ? AND statement IS NOT NULL').all(a.id).map((r) => r.statement));
    for (let i = -2; i <= 1; i++) refs.add(addMonths(current, i));
    return [...refs].sort().reverse().map((ref) => statementSummary(a, ref));
  }
  function statement(accountId, ref) {
    const a = rawAccount(accountId);
    if (a.kind !== 'cartao' || !isMonth(ref)) throw notFound('Fatura');
    return { account: shapeAccount(a), ...statementSummary(a, ref), items: q('SELECT * FROM transactions WHERE account_id = ? AND statement = ? ORDER BY COALESCE(purchase_date, date), id').all(a.id, ref).map(shapeTx) };
  }
  /** Pagar a fatura: transferência da conta escolhida para o cartão, ligada à fatura. */
  function payStatement(accountId, ref, input) {
    const a = rawAccount(accountId);
    const s = statement(accountId, ref);
    const d = {};
    const from = q('SELECT * FROM accounts WHERE id = ?').get(Number(input.de));
    if (!from || from.kind === 'cartao') d.de = 'Escolha a conta que paga a fatura.';
    const amount = input.valor === undefined ? s.remainingCents : money(input.valor, 'valor', d);
    if (amount === 0) d.valor = 'Esta fatura não tem valor a pagar.';
    const date = input.data ?? today();
    if (!isDate(date)) d.data = 'Data inválida.';
    if (Object.keys(d).length) throw invalid(d);
    const label = `Pagamento da fatura ${ref.slice(5)}/${ref.slice(0, 4)} — ${a.name}`;
    transfer({ from: from.id, to: a.id, amount, date, description: label, statement: ref });
    return statement(accountId, ref);
  }

  // ------------------------------------------------------------------ categorias e regras
  const categories = () => q('SELECT key, label, kind, budget_cents AS budgetCents, builtin FROM categories ORDER BY kind DESC, position, label').all().map((c) => ({ ...c, builtin: Boolean(c.builtin) }));
  const category = (key) => q('SELECT * FROM categories WHERE key = ?').get(String(key ?? ''));
  function createCategory(input) {
    const d = {};
    const label = text(input.nome, 40);
    if (!label) d.nome = 'Dê um nome à categoria.';
    if (!['receita', 'despesa'].includes(input.tipo)) d.tipo = 'Escolha receita ou despesa.';
    const key = normalizeText(label).replace(/ /g, '-');
    if (label && (!key || category(key))) d.nome = 'Já existe uma categoria com esse nome.';
    if (Object.keys(d).length) throw invalid(d);
    const pos = q('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM categories').get().p;
    q('INSERT INTO categories (key, label, kind, position) VALUES (?, ?, ?, ?)').run(key, label, input.tipo, pos);
    return categories().find((c) => c.key === key);
  }
  function updateCategory(key, input) {
    const c = category(key);
    if (!c) throw notFound('Categoria');
    const d = {};
    const label = input.nome !== undefined ? text(input.nome, 40) : c.label;
    if (!label) d.nome = 'Dê um nome à categoria.';
    let budget = c.budget_cents;
    if (input.orcamento !== undefined) {
      if (c.kind !== 'despesa') d.orcamento = 'Orçamento é só para despesas.';
      else budget = input.orcamento === null || input.orcamento === '' ? 0 : (money(input.orcamento, 'orcamento', d, { allowZero: true }) ?? 0);
    }
    if (Object.keys(d).length) throw invalid(d);
    q('UPDATE categories SET label = ?, budget_cents = ? WHERE key = ?').run(label, budget, c.key);
    return categories().find((x) => x.key === c.key);
  }
  const rules = () => q('SELECT id, match, category FROM rules ORDER BY id').all();
  function createRule(input) {
    const d = {};
    const match = normalizeText(input.contem);
    if (match.length < 2) d.contem = 'Use pelo menos 2 letras ou números.';
    if (!category(input.categoria)) d.categoria = 'Escolha uma categoria.';
    if (Object.keys(d).length) throw invalid(d);
    const id = q('INSERT INTO rules (match, category) VALUES (?, ?)').run(match, input.categoria).lastInsertRowid;
    return { id: Number(id), match, category: input.categoria };
  }
  const removeRule = (id) => (q('DELETE FROM rules WHERE id = ?').run(Number(id)), { ok: true });
  /** Regra do usuário primeiro, depois as prontas; o tipo da categoria precisa bater com o sinal do valor. */
  function suggestCategory(description, amount) {
    const userRules = rules().map((r) => ({ match: r.match, category: r.category }));
    const text_ = ` ${normalizeText(description)} `;
    const kind = amount >= 0 ? 'receita' : 'despesa';
    for (const r of userRules) {
      const c = category(r.category);
      if (c && c.kind === kind && text_.includes(` ${r.match}`)) return c.key;
    }
    const builtin = categorize(description, amount, []);
    return category(builtin) ? builtin : amount >= 0 ? 'outras-receitas' : 'outros';
  }

  // ------------------------------------------------------------------ lançamentos
  function shapeTx(t) {
    return {
      id: t.id,
      accountId: t.account_id,
      date: t.date,
      purchaseDate: t.purchase_date,
      statement: t.statement,
      description: t.description,
      amountCents: t.amount_cents,
      kind: t.kind,
      category: t.category,
      transferId: t.transfer_id,
      groupId: t.group_id,
      installment: t.installment,
      installments: t.installments,
      recurringId: t.recurring_id,
      note: t.note,
    };
  }
  const rawTx = (id) => {
    const t = q('SELECT * FROM transactions WHERE id = ?').get(Number(id));
    if (!t) throw notFound('Lançamento');
    return t;
  };
  const insertTx = q('INSERT INTO transactions (account_id, date, purchase_date, statement, description, amount_cents, kind, category, transfer_id, group_id, installment, installments, recurring_id, fitid, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const addTx = (t) =>
    Number(insertTx.run(t.accountId, t.date, t.purchaseDate ?? null, t.statement ?? null, t.description, t.amount, t.kind, t.category ?? null, t.transferId ?? null, t.groupId ?? null, t.installment ?? null, t.installments ?? null, t.recurringId ?? null, t.fitid ?? null, t.note ?? '', now()).lastInsertRowid);

  function transfer({ from, to, amount, date, description, statement: ref = null, note = '' }) {
    return transaction(db, () => {
      const a = addTx({ accountId: from, date, description, amount: -amount, kind: 'transferencia', note });
      const b = addTx({ accountId: to, date, description, amount, kind: 'transferencia', statement: ref, note });
      q('UPDATE transactions SET transfer_id = ? WHERE id = ?').run(b, a);
      q('UPDATE transactions SET transfer_id = ? WHERE id = ?').run(a, b);
      return a;
    });
  }

  /**
   * Novo lançamento: { tipo: receita|despesa|transferencia, conta, valor, data, descricao, categoria?, parcelas?, destino? }.
   * Compra parcelada no cartão vira N lançamentos, um em cada fatura, que somam exatamente o total.
   */
  function createTx(input) {
    const d = {};
    const kind = input.tipo;
    if (!['receita', 'despesa', 'transferencia'].includes(kind)) d.tipo = 'Escolha receita, despesa ou transferência.';
    const acc = q('SELECT * FROM accounts WHERE id = ?').get(Number(input.conta));
    if (!acc) d.conta = 'Escolha a conta.';
    else if (acc.archived) d.conta = 'Esta conta está arquivada.';
    const amount = money(input.valor, 'valor', d);
    const date = input.data ?? today();
    if (!isDate(date)) d.data = 'Data inválida.';
    else if (acc && date < acc.opening_date) d.data = `A conta começa em ${acc.opening_date.split('-').reverse().join('/')}.`;
    const description = text(input.descricao, 140);
    const note = text(input.observacao, 500);
    const installments = input.parcelas === undefined || input.parcelas === '' ? 1 : Number(input.parcelas);
    if (!Number.isInteger(installments) || installments < 1 || installments > 48) d.parcelas = 'De 1 a 48 parcelas.';
    if (kind === 'transferencia') {
      const to = q('SELECT * FROM accounts WHERE id = ?').get(Number(input.destino));
      if (!to) d.destino = 'Escolha a conta de destino.';
      else if (acc && to.id === acc.id) d.destino = 'Escolha uma conta diferente da de origem.';
      if (installments > 1) d.parcelas = 'Transferência não tem parcelas.';
      if (Object.keys(d).length) throw invalid(d);
      const label = description || `Transferência para ${to.name}`;
      const ref = to.kind === 'cartao' && input.fatura && isMonth(input.fatura) ? input.fatura : to.kind === 'cartao' ? statementFor(date, card(to)) : null;
      return listTx({ ids: [transfer({ from: acc.id, to: to.id, amount, date, description: label, statement: ref, note })] })[0];
    }
    const cat = category(input.categoria);
    if (kind && kind !== 'transferencia') {
      if (!cat) d.categoria = 'Escolha a categoria.';
      else if (cat.kind !== kind) d.categoria = `Essa categoria é de ${cat.kind}.`;
    }
    if (!description) d.descricao = 'Descreva o lançamento.';
    if (installments > 1 && acc?.kind !== 'cartao') d.parcelas = 'Parcelas só no cartão de crédito.';
    if (installments > 1 && kind === 'receita') d.parcelas = 'Receita não tem parcelas.';
    if (Object.keys(d).length) throw invalid(d);
    const signed = kind === 'despesa' ? -amount : amount;
    const isCard = acc.kind === 'cartao';
    const first = isCard ? statementFor(date, card(acc)) : null;
    const ids = transaction(db, () => {
      if (installments === 1) return [addTx({ accountId: acc.id, date, statement: first, description, amount: signed, kind, category: cat.key, note, recurringId: input.recorrente ?? null })];
      const parts = splitInstallments(signed, installments);
      const ids = parts.map((part, i) => addTx({ accountId: acc.id, date: shiftMonths(date, i), purchaseDate: date, statement: addMonths(first, i), description, amount: part, kind, category: cat.key, installment: i + 1, installments, note }));
      q(`UPDATE transactions SET group_id = ? WHERE id IN (${ids.join(',')})`).run(ids[0]);
      return ids;
    });
    return listTx({ ids })[0];
  }

  function updateTx(id, input) {
    const t = rawTx(id);
    const d = {};
    const description = input.descricao !== undefined ? text(input.descricao, 140) : t.description;
    if (!description) d.descricao = 'Descreva o lançamento.';
    const note = input.observacao !== undefined ? text(input.observacao, 500) : t.note;
    let date = t.date;
    if (input.data !== undefined) {
      if (!isDate(input.data)) d.data = 'Data inválida.';
      else if (t.group_id) d.data = 'Em compra parcelada, a data das parcelas segue a da compra. Exclua e lance de novo para mudar.';
      else date = input.data;
    }
    let amount = Math.abs(t.amount_cents);
    if (input.valor !== undefined) {
      if (t.group_id) d.valor = 'Em compra parcelada, exclua e lance de novo para mudar o valor.';
      else amount = money(input.valor, 'valor', d) ?? amount;
    }
    let cat = t.category;
    if (input.categoria !== undefined && t.kind !== 'transferencia') {
      const c = category(input.categoria);
      if (!c) d.categoria = 'Escolha a categoria.';
      else if (c.kind !== t.kind) d.categoria = `Essa categoria é de ${c.kind}.`;
      else cat = c.key;
    }
    if (Object.keys(d).length) throw invalid(d);
    transaction(db, () => {
      if (t.kind === 'transferencia') {
        for (const leg of [t, rawTx(t.transfer_id)]) q('UPDATE transactions SET description = ?, note = ?, date = ?, amount_cents = ? WHERE id = ?').run(description, note, date, Math.sign(leg.amount_cents) * amount, leg.id);
        return;
      }
      const acc = rawAccount(t.account_id);
      const signed = t.kind === 'despesa' ? -amount : amount;
      const ref = acc.kind === 'cartao' && !t.group_id ? statementFor(date, card(acc)) : t.statement;
      q('UPDATE transactions SET description = ?, note = ?, date = ?, amount_cents = ?, category = ?, statement = ? WHERE id = ?').run(description, note, date, signed, cat, ref, t.id);
      // categoria e descrição valem para a compra parcelada inteira
      if (t.group_id && input.todasParcelas) q('UPDATE transactions SET description = ?, category = ? WHERE group_id = ?').run(description, cat, t.group_id);
    });
    return listTx({ ids: [t.id] })[0];
  }

  /** Exclui; transferência leva as duas pontas, e `grupo` exclui todas as parcelas da compra. */
  function removeTx(id, { group = false } = {}) {
    const t = rawTx(id);
    transaction(db, () => {
      if (t.kind === 'transferencia') q('DELETE FROM transactions WHERE id IN (?, ?)').run(t.id, t.transfer_id);
      else if (group && t.group_id) q('DELETE FROM transactions WHERE group_id = ?').run(t.group_id);
      else q('DELETE FROM transactions WHERE id = ?').run(t.id);
    });
    return { ok: true };
  }

  function listTx({ month, account, category: cat, q: search, ids, limit = 500 } = {}) {
    const where = [];
    const args = [];
    if (ids) where.push(`t.id IN (${ids.map(Number).join(',') || 0})`);
    if (month) {
      where.push('t.date BETWEEN ? AND ?');
      args.push(`${month}-01`, lastDay(month));
    }
    if (account) {
      where.push('t.account_id = ?');
      args.push(Number(account));
    }
    if (cat) {
      where.push('t.category = ?');
      args.push(cat);
    }
    if (search) {
      where.push("(t.description LIKE ? ESCAPE '\\' OR c.label LIKE ? ESCAPE '\\')");
      const like = `%${String(search).replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      args.push(like, like);
    }
    const rows = q(`SELECT t.*, a.name AS account_name, a.kind AS account_kind, c.label AS category_label, o.account_id AS other_account FROM transactions t JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.key = t.category LEFT JOIN transactions o ON o.id = t.transfer_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.date DESC, t.id DESC LIMIT ${Math.min(2000, Number(limit) || 500)}`).all(...args);
    const names = new Map(q('SELECT id, name FROM accounts').all().map((a) => [a.id, a.name]));
    return rows.map((r) => ({ ...shapeTx(r), accountName: r.account_name, accountKind: r.account_kind, categoryLabel: r.category_label, otherAccountId: r.other_account, otherAccountName: r.other_account ? names.get(r.other_account) : null }));
  }

  // ------------------------------------------------------------------ contas fixas (recorrentes)
  function parseRecurring(input, cur = null) {
    const d = {};
    const description = text(input.descricao ?? cur?.description, 140);
    if (!description) d.descricao = 'Descreva a conta fixa.';
    const kind = input.tipo ?? (cur ? (cur.amount_cents < 0 ? 'despesa' : 'receita') : undefined);
    if (!['receita', 'despesa'].includes(kind)) d.tipo = 'Escolha receita ou despesa.';
    const amount = input.valor !== undefined ? money(input.valor, 'valor', d) : cur ? Math.abs(cur.amount_cents) : money(undefined, 'valor', d);
    const acc = q('SELECT * FROM accounts WHERE id = ?').get(Number(input.conta ?? cur?.account_id));
    if (!acc) d.conta = 'Escolha a conta.';
    const cat = category(input.categoria ?? cur?.category);
    if (!cat) d.categoria = 'Escolha a categoria.';
    else if (kind && cat.kind !== kind) d.categoria = `Essa categoria é de ${cat.kind}.`;
    const day = dayNumber(input.dia ?? cur?.day, 'dia', d);
    if (Object.keys(d).length) throw invalid(d);
    return { description, amount: kind === 'despesa' ? -amount : amount, account: acc.id, category: cat.key, day, active: input.ativa === undefined ? (cur?.active ?? 1) : input.ativa ? 1 : 0 };
  }
  const listRecurring = () => q('SELECT r.*, a.name AS account_name, c.label AS category_label FROM recurring r JOIN accounts a ON a.id = r.account_id JOIN categories c ON c.key = r.category ORDER BY r.day, r.id').all().map((r) => ({ id: r.id, description: r.description, amountCents: r.amount_cents, accountId: r.account_id, accountName: r.account_name, category: r.category, categoryLabel: r.category_label, day: r.day, active: Boolean(r.active), since: r.since }));
  function createRecurring(input) {
    const v = parseRecurring(input);
    const id = q('INSERT INTO recurring (description, amount_cents, account_id, category, day, active, since) VALUES (?, ?, ?, ?, ?, ?, ?)').run(v.description, v.amount, v.account, v.category, v.day, v.active, monthOf(today())).lastInsertRowid;
    return listRecurring().find((r) => r.id === Number(id));
  }
  function updateRecurring(id, input) {
    const cur = q('SELECT * FROM recurring WHERE id = ?').get(Number(id));
    if (!cur) throw notFound('Conta fixa');
    const v = parseRecurring(input, cur);
    q('UPDATE recurring SET description = ?, amount_cents = ?, account_id = ?, category = ?, day = ?, active = ? WHERE id = ?').run(v.description, v.amount, v.account, v.category, v.day, v.active, cur.id);
    return listRecurring().find((r) => r.id === cur.id);
  }
  const removeRecurring = (id) => (q('DELETE FROM recurring WHERE id = ?').run(Number(id)), { ok: true });
  /** Contas fixas do mês que ainda não viraram lançamento. */
  function pendingRecurring(month) {
    return q('SELECT r.* FROM recurring r WHERE r.active = 1 AND r.since <= ? AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.recurring_id = r.id AND t.date BETWEEN ? AND ?) ORDER BY r.day').all(month, `${month}-01`, lastDay(month)).map((r) => ({ id: r.id, description: r.description, amountCents: r.amount_cents, accountId: r.account_id, category: r.category, date: dayIn(month, r.day), late: dayIn(month, r.day) < today() }));
  }
  /** Lança a conta fixa no mês (com o valor do mês, se mudou: a conta de luz nunca vem igual). */
  function launchRecurring(id, { mes, valor, data } = {}) {
    const r = q('SELECT * FROM recurring WHERE id = ?').get(Number(id));
    if (!r) throw notFound('Conta fixa');
    const month = mes ?? monthOf(today());
    if (!isMonth(month)) throw invalid({ mes: 'Mês inválido.' });
    if (q('SELECT 1 FROM transactions WHERE recurring_id = ? AND date BETWEEN ? AND ?').get(r.id, `${month}-01`, lastDay(month))) throw conflict('Esta conta fixa já foi lançada neste mês.');
    return createTx({ tipo: r.amount_cents < 0 ? 'despesa' : 'receita', conta: r.account_id, valor: valor ?? Math.abs(r.amount_cents), data: data ?? dayIn(month, r.day), descricao: r.description, categoria: r.category, recorrente: r.id });
  }

  // ------------------------------------------------------------------ metas
  function shapeGoal(g) {
    const t = today();
    const saved = q('SELECT COALESCE(SUM(amount_cents), 0) AS s FROM contributions WHERE goal_id = ?').get(g.id).s;
    // ritmo: aportes dos últimos 3 meses, por mês
    const recent = q('SELECT COALESCE(SUM(amount_cents), 0) AS s FROM contributions WHERE goal_id = ? AND date > ?').get(g.id, addDays(t, -90)).s;
    const pace = Math.round(recent / 3);
    const left = Math.max(0, g.target_cents - saved);
    const thisMonth = monthOf(t);
    let projected = null;
    if (left === 0) projected = t;
    else if (pace > 0) projected = lastDay(addMonths(thisMonth, Math.ceil(left / pace)));
    let neededPerMonth = null;
    if (g.deadline && left > 0) neededPerMonth = Math.ceil(left / Math.max(1, monthsBetween(thisMonth, monthOf(g.deadline)) + (g.deadline.slice(8) >= t.slice(8) ? 1 : 0)));
    let status;
    if (left === 0) status = 'concluida';
    else if (g.deadline && g.deadline < t) status = 'prazo vencido';
    else if (pace <= 0) status = 'parada';
    else if (!g.deadline) status = 'em andamento';
    else status = projected <= lastDay(monthOf(g.deadline)) ? 'no ritmo' : 'atrasada';
    // saldo acumulado por mês desde o primeiro aporte e a projeção até o alvo
    const first = q('SELECT MIN(date) AS d FROM contributions WHERE goal_id = ?').get(g.id).d;
    const series = [];
    if (first) {
      let acc = 0;
      const byMonth = new Map(q("SELECT substr(date, 1, 7) AS m, SUM(amount_cents) AS s FROM contributions WHERE goal_id = ? GROUP BY m").all(g.id).map((r) => [r.m, r.s]));
      for (let m = monthOf(first); m <= thisMonth; m = addMonths(m, 1)) {
        acc += byMonth.get(m) ?? 0;
        series.push({ month: m, savedCents: acc });
      }
    }
    const projection = [];
    if (left > 0 && pace > 0) {
      for (let i = 1, v = saved; v < g.target_cents && i <= 120; i++) {
        v = Math.min(g.target_cents, v + pace);
        projection.push({ month: addMonths(thisMonth, i), savedCents: v });
      }
    }
    const contributions = q('SELECT id, date, amount_cents AS amountCents, note FROM contributions WHERE goal_id = ? ORDER BY date DESC, id DESC LIMIT 50').all(g.id);
    return { id: g.id, name: g.name, targetCents: g.target_cents, deadline: g.deadline, savedCents: saved, leftCents: left, paceCents: pace, projectedDate: projected, neededPerMonthCents: neededPerMonth, status, series, projection, contributions };
  }
  function parseGoal(input, cur = null) {
    const d = {};
    const name = text(input.nome ?? cur?.name, 60);
    if (!name) d.nome = 'Dê um nome à meta.';
    const target = input.alvo !== undefined ? money(input.alvo, 'alvo', d) : (cur?.target_cents ?? money(undefined, 'alvo', d));
    let deadline = cur?.deadline ?? null;
    if (input.prazo !== undefined) {
      if (input.prazo === null || input.prazo === '') deadline = null;
      else if (!isDate(input.prazo)) d.prazo = 'Data inválida.';
      else if (input.prazo <= today()) d.prazo = 'O prazo precisa ser no futuro.';
      else deadline = input.prazo;
    }
    if (Object.keys(d).length) throw invalid(d);
    return { name, target, deadline };
  }
  const goalRow = (id) => {
    const g = q('SELECT * FROM goals WHERE id = ?').get(Number(id));
    if (!g) throw notFound('Meta');
    return g;
  };
  const listGoals = () => q('SELECT * FROM goals ORDER BY created_at, id').all().map(shapeGoal);
  function createGoal(input) {
    const v = parseGoal(input);
    const id = q('INSERT INTO goals (name, target_cents, deadline, created_at) VALUES (?, ?, ?, ?)').run(v.name, v.target, v.deadline, today()).lastInsertRowid;
    return shapeGoal(goalRow(id));
  }
  function updateGoal(id, input) {
    const g = goalRow(id);
    const v = parseGoal(input, g);
    q('UPDATE goals SET name = ?, target_cents = ?, deadline = ? WHERE id = ?').run(v.name, v.target, v.deadline, g.id);
    return shapeGoal(goalRow(g.id));
  }
  const removeGoal = (id) => (goalRow(id), q('DELETE FROM goals WHERE id = ?').run(Number(id)), { ok: true });
  /** Aporte (ou retirada, com `retirada: true`). A meta não fica negativa. */
  function contribute(id, input) {
    const g = goalRow(id);
    const d = {};
    const amount = money(input.valor, 'valor', d);
    const date = input.data ?? today();
    if (!isDate(date)) d.data = 'Data inválida.';
    else if (date > today()) d.data = 'Aporte com data futura não conta: registre quando fizer.';
    const signed = input.retirada ? -amount : amount;
    if (amount && input.retirada && shapeGoal(g).savedCents + signed < 0) d.valor = 'A retirada é maior que o valor guardado.';
    if (Object.keys(d).length) throw invalid(d);
    q('INSERT INTO contributions (goal_id, date, amount_cents, note) VALUES (?, ?, ?, ?)').run(g.id, date, signed, text(input.observacao, 140));
    return shapeGoal(g);
  }
  const removeContribution = (goalId, id) => (q('DELETE FROM contributions WHERE id = ? AND goal_id = ?').run(Number(id), Number(goalId)), shapeGoal(goalRow(goalId)));

  // ------------------------------------------------------------------ relatórios
  function monthTotals(month) {
    const r = q("SELECT COALESCE(SUM(CASE WHEN kind = 'receita' THEN amount_cents END), 0) AS income, COALESCE(-SUM(CASE WHEN kind = 'despesa' THEN amount_cents END), 0) AS expense FROM transactions WHERE date BETWEEN ? AND ?").get(`${month}-01`, lastDay(month));
    return { month, incomeCents: r.income, expenseCents: r.expense, netCents: r.income - r.expense };
  }
  const months = (n = 12, end = monthOf(today())) => Array.from({ length: n }, (_, i) => monthTotals(addMonths(end, i - n + 1)));

  function budget(month) {
    const t = today();
    const spent = new Map(q("SELECT category, -SUM(amount_cents) AS s FROM transactions WHERE kind = 'despesa' AND date BETWEEN ? AND ? GROUP BY category").all(`${month}-01`, lastDay(month)).map((r) => [r.category, r.s]));
    const isCurrent = month === monthOf(t);
    const elapsed = isCurrent ? Number(t.slice(8)) / daysInMonth(month) : 1;
    return q("SELECT key, label, budget_cents FROM categories WHERE kind = 'despesa' ORDER BY position, label").all()
      .map((c) => {
        const s = spent.get(c.key) ?? 0;
        const ratio = c.budget_cents ? s / c.budget_cents : null;
        const pace = isCurrent && elapsed > 0 ? Math.round(s / elapsed) : s;
        let status = null;
        if (c.budget_cents) status = ratio > 1 ? 'estourou' : ratio >= NEAR ? 'perto' : isCurrent && pace > c.budget_cents ? 'ritmo alto' : 'ok';
        return { key: c.key, label: c.label, budgetCents: c.budget_cents, spentCents: s, ratio, paceCents: pace, status };
      })
      .filter((c) => c.budgetCents || c.spentCents)
      .sort((a, b) => b.spentCents - a.spentCents);
  }

  /** Saldo das contas do dia a dia (corrente, poupança e dinheiro) em cada dia do mês, com a projeção até o fim. */
  function cashflow(month) {
    const t = today();
    const liquid = q(`SELECT * FROM accounts WHERE kind IN (${LIQUID.map((k) => `'${k}'`).join(',')})`).all();
    const ids = liquid.map((a) => a.id);
    const start = addDays(`${month}-01`, -1);
    let bal = liquid.reduce((s, a) => s + balanceAt(a, start), 0);
    const perDay = new Map(ids.length ? q(`SELECT date, SUM(amount_cents) AS s FROM transactions WHERE account_id IN (${ids.join(',')}) AND date BETWEEN ? AND ? GROUP BY date`).all(`${month}-01`, lastDay(month)).map((r) => [r.date, r.s]) : []);
    // contas que abrem no meio do mês entram com o saldo inicial no dia da abertura
    for (const a of liquid) if (a.opening_date >= `${month}-01` && a.opening_date <= lastDay(month)) perDay.set(a.opening_date, (perDay.get(a.opening_date) ?? 0) + a.opening_cents);
    const isCurrent = month === monthOf(t);
    const future = new Map();
    const upcoming = [];
    if (isCurrent) {
      for (const r of pendingRecurring(month)) {
        if (!ids.includes(r.accountId)) continue;
        const when = r.date < t ? t : r.date;
        future.set(when, (future.get(when) ?? 0) + r.amountCents);
        upcoming.push({ kind: 'fixa', id: r.id, date: r.date, description: r.description, amountCents: r.amountCents, late: r.late });
      }
      for (const c of q("SELECT * FROM accounts WHERE kind = 'cartao' AND archived = 0").all()) {
        for (const ref of [addMonths(month, -1), month]) {
          const s = statementSummary(c, ref);
          if (s.remainingCents > 0 && s.due >= `${month}-01` && s.due <= lastDay(month)) {
            const when = s.due < t ? t : s.due;
            future.set(when, (future.get(when) ?? 0) - s.remainingCents);
            upcoming.push({ kind: 'fatura', id: c.id, ref, date: s.due, description: `Fatura ${c.name}`, amountCents: -s.remainingCents, late: s.due < t, status: s.status });
          }
        }
      }
    }
    const days = [];
    // o que venceu e não foi lançado (atrasado) entra no primeiro dia da projeção, e não some
    let carry = isCurrent ? (future.get(t) ?? 0) : 0;
    for (let i = 1; i <= daysInMonth(month); i++) {
      const date = dayIn(month, i);
      if (!isCurrent || date <= t) {
        bal += perDay.get(date) ?? 0;
        days.push({ date, balanceCents: bal, projected: false });
      } else {
        bal += (perDay.get(date) ?? 0) + (future.get(date) ?? 0) + carry;
        carry = 0;
        days.push({ date, balanceCents: bal, projected: true });
      }
    }
    if (carry) days.at(-1).balanceCents += carry; // hoje é o último dia do mês
    const projected = isCurrent ? days.find((x) => x.date === t).balanceCents : null;
    const end = days.at(-1).balanceCents;
    const lowest = days.filter((x) => !isCurrent || x.date >= t).reduce((m, x) => (x.balanceCents < m.balanceCents ? x : m), days.at(-1));
    return { month, current: isCurrent, todayCents: isCurrent ? projected : null, endCents: end, lowest: { date: lowest.date, balanceCents: lowest.balanceCents }, days, upcoming: upcoming.sort((a, b) => a.date.localeCompare(b.date)) };
  }

  /** Patrimônio no fim de cada mês (hoje, no mês corrente): o que tem menos o que deve. */
  function netWorth(n = 12) {
    const t = today();
    const accounts = q('SELECT * FROM accounts ORDER BY position, id').all();
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const month = addMonths(monthOf(t), -i);
      const date = i === 0 ? t : lastDay(month);
      let assets = 0;
      let debts = 0;
      const byAccount = accounts.map((a) => {
        const b = balanceAt(a, date);
        if (b >= 0) assets += b;
        else debts -= b;
        return { id: a.id, balanceCents: b };
      });
      out.push({ month, date, assetsCents: assets, debtsCents: debts, netCents: assets - debts, byAccount });
    }
    return { accounts: accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, archived: Boolean(a.archived) })), points: out };
  }

  function summary(month = monthOf(today())) {
    if (!isMonth(month)) throw invalid({ mes: 'Mês inválido.' }, 'Mês inválido.');
    const cur = monthTotals(month);
    const prev = monthTotals(addMonths(month, -1));
    const byCategory = q("SELECT t.category AS key, c.label, -SUM(t.amount_cents) AS s FROM transactions t JOIN categories c ON c.key = t.category WHERE t.kind = 'despesa' AND t.date BETWEEN ? AND ? GROUP BY t.category ORDER BY s DESC").all(`${month}-01`, lastDay(month)).map((r) => ({ key: r.key, label: r.label, spentCents: r.s }));
    return { month, today: today(), totals: cur, previous: prev, savingsRate: cur.incomeCents ? cur.netCents / cur.incomeCents : null, byCategory, budget: budget(month), cashflow: cashflow(month), accounts: listAccounts(), months: months(12, month) };
  }

  // ------------------------------------------------------------------ importação de extrato
  function decodeText(buf) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, '');
    } catch {
      return new TextDecoder('windows-1252').decode(buf);
    }
  }
  /** Lê OFX ou CSV e marca o que já existe na conta (pelo FITID ou por data + valor + descrição). */
  function parseStatementFile(accountId, buf) {
    const acc = rawAccount(accountId);
    const bytes = new Uint8Array(buf);
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 600));
    let parsed;
    try {
      parsed = /OFXHEADER|<OFX>/i.test(head) ? parseOFX(decodeOFX(bytes)) : importCSV(decodeText(bytes));
    } catch (e) {
      throw invalid({ arquivo: e.message }, e.message);
    }
    if (!parsed.transactions.length) throw invalid({ arquivo: 'Nenhum lançamento encontrado no arquivo.' }, 'Nenhum lançamento encontrado no arquivo.');
    const existing = q('SELECT fitid, date, amount_cents, description FROM transactions WHERE account_id = ?').all(acc.id);
    const fitids = new Set(existing.map((e) => e.fitid).filter(Boolean));
    const keyOf = (date, amount, desc) => `${date}|${amount}|${normalizeText(desc)}`;
    const counts = new Map();
    for (const e of existing) counts.set(keyOf(e.date, e.amount_cents, e.description), (counts.get(keyOf(e.date, e.amount_cents, e.description)) ?? 0) + 1);
    const seen = new Map();
    const items = parsed.transactions.map((t) => {
      const k = keyOf(t.date, t.amountCents, t.description);
      seen.set(k, (seen.get(k) ?? 0) + 1);
      // duas compras iguais no mesmo dia são legítimas: só é repetida a N-ésima que já existe N vezes
      const duplicate = (t.fitid && fitids.has(t.fitid)) || seen.get(k) <= (counts.get(k) ?? 0);
      return { date: t.date, description: t.description, amountCents: t.amountCents, fitid: t.fitid || null, category: suggestCategory(t.description, t.amountCents), duplicate, beforeOpening: t.date < acc.opening_date };
    });
    return { account: shapeAccount(acc), items, errors: parsed.errors ?? [], balance: parsed.balance ?? null };
  }
  function importStatement(accountId, buf, { categories: overrides = {} } = {}) {
    const p = parseStatementFile(accountId, buf);
    const acc = rawAccount(accountId);
    let added = 0;
    transaction(db, () => {
      p.items.forEach((t, i) => {
        if (t.duplicate || t.beforeOpening) return;
        const cat = category(overrides[i]) ?? category(t.category);
        const kind = t.amountCents >= 0 ? 'receita' : 'despesa';
        addTx({ accountId: acc.id, date: t.date, statement: acc.kind === 'cartao' ? statementFor(t.date, card(acc)) : null, description: t.description, amount: t.amountCents, kind, category: cat && cat.kind === kind ? cat.key : kind === 'receita' ? 'outras-receitas' : 'outros', fitid: t.fitid });
        added++;
      });
    });
    return { added, skipped: p.items.length - added, errors: p.errors };
  }

  return {
    db,
    today,
    listAccounts,
    getAccount: (id) => shapeAccount(rawAccount(id)),
    createAccount,
    updateAccount,
    removeAccount,
    statements,
    statement,
    payStatement,
    categories,
    createCategory,
    updateCategory,
    rules,
    createRule,
    removeRule,
    suggestCategory,
    listTx,
    getTx: (id) => (rawTx(id), listTx({ ids: [id] })[0]),
    createTx,
    updateTx,
    removeTx,
    listRecurring,
    createRecurring,
    updateRecurring,
    removeRecurring,
    pendingRecurring,
    launchRecurring,
    listGoals,
    getGoal: (id) => shapeGoal(goalRow(id)),
    createGoal,
    updateGoal,
    removeGoal,
    contribute,
    removeContribution,
    months,
    budget,
    cashflow,
    netWorth,
    summary,
    parseStatementFile,
    importStatement,
    close: () => db.close(),
  };
}

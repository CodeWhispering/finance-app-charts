// Datas 'AAAA-MM-DD' e meses 'AAAA-MM' como texto: sem fuso, sem horário de verão, comparáveis com < e >.

const pad = (n) => String(n).padStart(2, '0');

export const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s ?? ''));
export function isDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
export const monthOf = (date) => date.slice(0, 7);

export function addMonths(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
/** Dia do mês limitado ao último dia: dia 31 em fevereiro vira 28 (ou 29). */
export const dayIn = (month, day) => `${month}-${pad(Math.min(day, daysInMonth(month)))}`;
export function addDays(date, delta) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
export const lastDay = (month) => dayIn(month, 31);
export const monthsBetween = (a, b) => {
  const [y1, m1] = a.split('-').map(Number);
  const [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
};

/** Data de hoje no fuso informado (o servidor pode estar em UTC). */
export function todayIn(timeZone, ms = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
}

/**
 * Mesma data N meses depois, sem "escorregar": 31/01 + 1 mês = 28/02 (ou 29), e +2 meses = 31/03.
 */
export const shiftMonths = (date, n) => dayIn(addMonths(monthOf(date), n), Number(date.slice(8, 10)));

/** Divide um valor em N parcelas que somam exatamente o total; os centavos que sobram vão para as primeiras. */
export function splitInstallments(totalCents, n) {
  const sign = totalCents < 0 ? -1 : 1;
  const abs = Math.abs(totalCents);
  const base = Math.floor(abs / n);
  const rest = abs - base * n;
  return Array.from({ length: n }, (_, i) => sign * (base + (i < rest ? 1 : 0)));
}

/**
 * Cartão de crédito: em que fatura cai uma compra.
 *
 * A fatura fecha no dia `closingDay`; compras no dia do fechamento ou depois já vão para a próxima.
 * O nome da fatura é o mês do vencimento ("fatura de março" vence em março). Se o vencimento é num dia
 * menor ou igual ao fechamento, ele cai no mês seguinte ao do fechamento.
 */
export function statementFor(date, { closingDay, dueDay }) {
  const month = monthOf(date);
  const closesIn = date < dayIn(month, closingDay) ? month : addMonths(month, 1);
  return addMonths(closesIn, dueDay > closingDay ? 0 : 1);
}

/** Período, fechamento e vencimento de uma fatura (pelo mês do vencimento). */
export function statementDates(ref, { closingDay, dueDay }) {
  const closesIn = addMonths(ref, dueDay > closingDay ? 0 : -1);
  const closing = dayIn(closesIn, closingDay);
  return { from: dayIn(addMonths(closesIn, -1), closingDay), to: addDays(closing, -1), closing, due: dayIn(ref, dueDay) };
}

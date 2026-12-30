const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const compact = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

export const money = (cents: number) => brl.format(cents / 100).replace(/^-/, '−');
export const signed = (cents: number) => (cents > 0 ? `+ ${money(cents)}` : cents < 0 ? `− ${money(-cents)}` : money(0));
/** Eixo: "R$ 12 mil", "R$ 850", "−R$ 2 mil". */
export function axisMoney(cents: number) {
  const v = Math.abs(cents) / 100;
  const s = cents < 0 ? '−' : '';
  if (v >= 1_000_000) return `${s}R$ ${compact.format(v / 1_000_000)} mi`;
  if (v >= 1000) return `${s}R$ ${compact.format(v / 1000)} mil`;
  return `${s}R$ ${Math.round(v)}`;
}
export const pct = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n)}%`;
export const change = (now: number, before: number) => (before ? ((now - before) / Math.abs(before)) * 100 : null);

export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} de ${m.slice(0, 4)}`;
export const monthShort = (m: string) => `${MONTHS[Number(m.slice(5)) - 1].slice(0, 3)}/${m.slice(2, 4)}`;
export const dateBR = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const dayMonth = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
export function addMonths(month: string, delta: number) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
/** Centavos → texto do campo ("1234,56"). */
export const toInput = (cents: number) => (Math.abs(cents) / 100).toFixed(2).replace('.', ',');

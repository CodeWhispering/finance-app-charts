export class ApiError extends Error {
  status: number;
  details: Record<string, string> | null;
  constructor(status: number, message: string, details: Record<string, string> | null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const KEY = 'financas:chave';
export const getKey = () => {
  try {
    return sessionStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
};
export const setKey = (k: string) => {
  try {
    sessionStorage.setItem(KEY, k);
  } catch {
    /* sem armazenamento: pede de novo */
  }
};

export async function request(path: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  const key = getKey();
  if (key) headers['X-Api-Key'] = key;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'Sem conexão com o servidor.', null);
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error?.message ?? `Erro ${res.status}`, data?.error?.details ?? null);
  }
  return res;
}
export const api = async <T,>(path: string, opts?: { method?: string; body?: unknown }): Promise<T> => (await request(path, opts)).json() as Promise<T>;

export async function upload<T>(path: string, file: Blob): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
  const key = getKey();
  if (key) headers['X-Api-Key'] = key;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: 'POST', headers, body: file });
  } catch {
    throw new ApiError(0, 'Sem conexão com o servidor.', null);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.message ?? `Erro ${res.status}`, data?.error?.details ?? null);
  return data as T;
}

export type Kind = 'corrente' | 'poupanca' | 'carteira' | 'investimento' | 'cartao';
export type Statement = { ref: string; from: string; to: string; closing: string; due: string; totalCents: number; paidCents: number; remainingCents: number; count: number; status: string };
export type Account = {
  id: number;
  name: string;
  kind: Kind;
  kindLabel: string;
  openingCents: number;
  openingDate: string;
  archived: boolean;
  balanceCents: number;
  closingDay?: number;
  dueDay?: number;
  limitCents?: number;
  availableCents?: number;
  committedCents?: number;
  currentStatement?: Statement;
};
export type Category = { key: string; label: string; kind: 'receita' | 'despesa'; budgetCents: number; builtin: boolean };
export type Tx = {
  id: number;
  accountId: number;
  accountName: string;
  accountKind: Kind;
  date: string;
  purchaseDate: string | null;
  statement: string | null;
  description: string;
  amountCents: number;
  kind: 'receita' | 'despesa' | 'transferencia';
  category: string | null;
  categoryLabel: string | null;
  transferId: number | null;
  otherAccountName: string | null;
  groupId: number | null;
  installment: number | null;
  installments: number | null;
  recurringId: number | null;
  note: string;
};
export type MonthTotals = { month: string; incomeCents: number; expenseCents: number; netCents: number };
export type BudgetLine = { key: string; label: string; budgetCents: number; spentCents: number; ratio: number | null; paceCents: number; status: 'ok' | 'perto' | 'estourou' | 'ritmo alto' | null };
export type Upcoming = { kind: 'fixa' | 'fatura'; id: number; ref?: string; date: string; description: string; amountCents: number; late: boolean; status?: string };
export type Cashflow = { month: string; current: boolean; todayCents: number | null; endCents: number; lowest: { date: string; balanceCents: number }; days: { date: string; balanceCents: number; projected: boolean }[]; upcoming: Upcoming[] };
export type Summary = { month: string; today: string; totals: MonthTotals; previous: MonthTotals; savingsRate: number | null; byCategory: { key: string; label: string; spentCents: number }[]; budget: BudgetLine[]; cashflow: Cashflow; accounts: Account[]; months: MonthTotals[] };
export type Recurring = { id: number; description: string; amountCents: number; accountId: number; accountName: string; category: string; categoryLabel: string; day: number; active: boolean };
export type Goal = {
  id: number;
  name: string;
  targetCents: number;
  deadline: string | null;
  savedCents: number;
  leftCents: number;
  paceCents: number;
  projectedDate: string | null;
  neededPerMonthCents: number | null;
  status: string;
  series: { month: string; savedCents: number }[];
  projection: { month: string; savedCents: number }[];
  contributions: { id: number; date: string; amountCents: number; note: string }[];
};
export type NetWorth = { accounts: { id: number; name: string; kind: Kind; archived: boolean }[]; points: { month: string; date: string; assetsCents: number; debtsCents: number; netCents: number; byAccount: { id: number; balanceCents: number }[] }[] };
export type Config = { demo: boolean; today: string; keyRequired: boolean };
export type ImportPreview = { account: Account; items: { date: string; description: string; amountCents: number; category: string; duplicate: boolean; beforeOpening: boolean }[]; errors: string[] };

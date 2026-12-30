import { describe, expect, it } from 'vitest';
import { addMonths, dayIn, isDate, shiftMonths, splitInstallments, statementDates, statementFor, todayIn } from '../server/calendar.js';

describe('calendário', () => {
  it('datas e meses', () => {
    expect(isDate('2028-02-29')).toBe(true);
    expect(isDate('2026-02-29')).toBe(false);
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(dayIn('2026-02', 31)).toBe('2026-02-28');
  });

  it('mês a mês sem escorregar: 31/01 → 28/02 → 31/03', () => {
    expect(shiftMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(shiftMonths('2026-01-31', 2)).toBe('2026-03-31');
  });

  it('parcelas somam exatamente o total; os centavos que sobram vão para as primeiras', () => {
    expect(splitInstallments(100000, 3)).toEqual([33334, 33333, 33333]);
    expect(splitInstallments(-1000, 3)).toEqual([-334, -333, -333]);
    expect(splitInstallments(479999, 10).reduce((a, b) => a + b, 0)).toBe(479999);
  });

  it('“hoje” é o dia no fuso do usuário, não em UTC', () => {
    expect(todayIn('America/Sao_Paulo', Date.UTC(2026, 11, 18, 2, 0))).toBe('2026-12-17');
  });
});

describe('fatura do cartão', () => {
  const card = { closingDay: 3, dueDay: 10 };
  it('compra no dia do fechamento já vai para a próxima fatura', () => {
    expect(statementFor('2026-12-02', card)).toBe('2026-12');
    expect(statementFor('2026-12-03', card)).toBe('2027-01');
    expect(statementFor('2026-12-31', card)).toBe('2027-01');
  });
  it('vencimento antes do fechamento cai no mês seguinte', () => {
    const c = { closingDay: 25, dueDay: 5 };
    expect(statementFor('2026-12-24', c)).toBe('2027-01');
    expect(statementFor('2026-12-25', c)).toBe('2027-02');
    expect(statementDates('2027-01', c)).toEqual({ from: '2026-11-25', to: '2026-12-24', closing: '2026-12-25', due: '2027-01-05' });
  });
  it('fechamento no dia 31 respeita meses curtos', () => {
    const c = { closingDay: 31, dueDay: 8 };
    expect(statementFor('2027-02-27', c)).toBe('2027-03');
    expect(statementFor('2027-02-28', c)).toBe('2027-04');
    expect(statementDates('2027-03', c)).toMatchObject({ from: '2027-01-31', to: '2027-02-27', closing: '2027-02-28' });
  });
});

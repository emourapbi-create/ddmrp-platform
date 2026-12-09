import { describe, expect, it } from 'vitest';
import { nipsByItem, qualifiedDemand, stockByItem } from '../src/engine';

describe('posição', () => {
  it('estoque ignora linhas sem depósito', () => {
    const s = stockByItem([
      { material: 'A', deposito: null, livre: 463, qualidade: 0 },
      { material: 'A', deposito: '1011', livre: 775.5, qualidade: 0 },
      { material: 'A', deposito: '2001', livre: 57.32, qualidade: 1 },
    ]);
    expect(s.get('A')).toBeCloseTo(833.82, 6);
  });
  it('NIPs somadas por item', () => {
    expect(nipsByItem([{ material: 'A', qtd: 2 }, { material: 'A', qtd: 3 }]).get('A')).toBe(5);
  });
  it('demanda qualificada = atraso + hoje', () => {
    const m = new Map([['2026-12-01', 2], ['2026-12-09', 5], ['2026-12-10', 7]]);
    expect(qualifiedDemand(m, new Date('2026-12-09T00:00:00Z'))).toBe(7);
  });
});

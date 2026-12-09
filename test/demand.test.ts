import { describe, expect, it } from 'vitest';
import { aduFromDemand, dailyDemand, explosionFactors, horizonDays, pastDue } from '../src/engine';

const d = (s: string) => new Date(s + 'T00:00:00Z');

describe('demanda por carteira + explosão', () => {
  const bom = [
    { pai: 'PA', nivel: 1, componente: 'SUB', qtd: 2 },
    { pai: 'PA', nivel: 2, componente: 'MP', qtd: 0.5 },
    { pai: 'PB', nivel: 1, componente: 'MP', qtd: 1 },
  ];
  const orders = [
    { material: 'PA', data: d('2026-12-09'), qtd: 10 },
    { material: 'PB', data: d('2026-12-10'), qtd: 4 },
    { material: 'PA', data: d('2026-11-30'), qtd: 2 },
  ];
  const dem = dailyDemand(orders, explosionFactors(bom));

  it('explode usando a quantidade já acumulada', () => {
    expect(dem.get('SUB')!.get('2026-12-09')).toBe(20);
    expect(dem.get('MP')!.get('2026-12-09')).toBe(5);
    expect(dem.get('MP')!.get('2026-12-10')).toBe(4);
  });
  it('horizonte pula dias bloqueados', () => {
    const h = horizonDays(d('2026-12-19'), 3, new Set(['2026-12-21', '2026-12-22']));
    expect(h).toEqual(['2026-12-19', '2026-12-20', '2026-12-23']);
    expect(horizonDays(d('2026-12-19'), 2, new Set(), 'UTIL')).toEqual(['2026-12-21', '2026-12-22']);
  });
  it('ADU de 30 dias e atraso', () => {
    const h = horizonDays(d('2026-12-09'), 30, new Set());
    const r = aduFromDemand(dem.get('MP'), h);
    expect(r.total).toBe(9);
    expect(r.adu).toBeCloseTo(0.3, 9);
    expect(pastDue(dem.get('MP'), d('2026-12-09'))).toBe(1);
  });
});

import { dafVigente, resolveDemandParams, tipoDiaPadrao } from '../src/engine';
describe('parâmetros de demanda por item', () => {
  it('padrão: MP corrido, demais úteis, 30 dias', () => {
    expect(tipoDiaPadrao('MATERIA-PRIMA')).toBe('CORRIDO');
    expect(tipoDiaPadrao('MP')).toBe('CORRIDO');
    expect(tipoDiaPadrao('MANUFATURADO')).toBe('UTIL');
    const p = resolveDemandParams('X', 'PRODUTO-PRONTO', d('2026-12-09'), new Map(), []);
    expect(p).toEqual({ material: 'X', diasDemanda: 30, tipoDia: 'UTIL', daf: 1 });
  });
  it('cadastro do item e DAF vigente prevalecem', () => {
    const daf = [{ material: 'X', inicio: d('2026-12-01'), fim: d('2026-12-31'), fator: 1.2 }];
    expect(dafVigente(daf, 'X', d('2027-01-02'))).toBe(1);
    const p = resolveDemandParams('X', 'MATERIA-PRIMA', d('2026-12-09'), new Map([['X', { diasDemanda: 60 }]]), daf);
    expect(p).toEqual({ material: 'X', diasDemanda: 60, tipoDia: 'CORRIDO', daf: 1.2 });
  });
});

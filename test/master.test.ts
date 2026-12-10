import { describe, expect, it } from 'vitest';
import { applyItemParams, resolveProfile, validaPerfil, type GroupProfile, type PlannerProfile } from '../src/engine';
import { planejadorCol } from '../src/pipeline/loaders';

const g: GroupProfile = { unidade: 'Agrícola', tipoMaterial: 'MATERIA-PRIMA', varLimInf: 0.75, varLimSup: 1.5, varL: 0.1, varM: 0.2, varH: 0.4, dltLimInf: 40, dltLimSup: 75, dltS: 0.25, dltM: 0.15, dltL: 0.1 };
const base = new Map([['Agrícola|MATERIA-PRIMA', g], ['Outros|MANUFATURADO', { ...g, unidade: 'Outros', tipoMaterial: 'MANUFATURADO', dltS: 0.9 }]]);
const planners = new Map<string, PlannerProfile>([['A01|MATERIA-PRIMA', { planejador: 'A01', tipoMaterial: 'MATERIA-PRIMA', dltS: 0.5, varH: 0.6 }]]);

describe('perfil de buffer em camadas', () => {
  it('usa unidade × tipo quando não há planejador nem item', () => {
    expect(resolveProfile('Agrícola', 'MATERIA-PRIMA', 'B02', base, planners)).toEqual({ perfil: g, origem: 'unidade' });
  });
  it('o planejador sobrepõe só os campos que preencheu', () => {
    const r = resolveProfile('Agrícola', 'MATERIA-PRIMA', 'A01', base, planners)!;
    expect(r.origem).toBe('planejador');
    expect(r.perfil).toMatchObject({ dltS: 0.5, varH: 0.6, dltM: 0.15, varL: 0.1 });
  });
  it('o item sobrepõe o planejador', () => {
    const r = resolveProfile('Agrícola', 'MATERIA-PRIMA', 'A01', base, planners, { dltS: 0.33, dltLimInf: 30 })!;
    expect(r.origem).toBe('item');
    expect(r.perfil).toMatchObject({ dltS: 0.33, dltLimInf: 30, varH: 0.6, dltM: 0.15 });
  });
  it('cai no perfil Outros da unidade e devolve null sem perfil', () => {
    expect(resolveProfile('Rodoviário', 'MANUFATURADO', '', base, planners)!.perfil.dltS).toBe(0.9);
    expect(resolveProfile('Rodoviário', 'CONSUMIVEL', '', base, planners)).toBeNull();
  });
  it('valida as faixas', () => {
    expect(validaPerfil({ dltLimInf: 80, dltLimSup: 40 })).toMatch(/DLT/);
    expect(validaPerfil({ varL: -1 })).toMatch(/inválido/);
    expect(validaPerfil({ dltS: 0.3 })).toBe('');
  });
});

describe('parâmetros do item', () => {
  it('troca só o que foi alterado', () => {
    expect(applyItemParams({ moq: 10, ltFab: 5, tipoDia: 'UTIL' }, { moq: 50, tipoDia: 'CORRIDO' })).toEqual({ moq: 50, ltFab: 5, tipoDia: 'CORRIDO' });
    expect(applyItemParams({ moq: 10 }, { moq: NaN })).toEqual({ moq: 10 });
  });
  it('acha a coluna do planejador MRP no cadastro', () => {
    expect(planejadorCol({ Material: 1, 'Planejador MRP': 'A01' })).toBe('Planejador MRP');
    expect(planejadorCol({ Material: 1, PlnjMRP: 'A01' })).toBe('PlnjMRP');
    expect(planejadorCol({ Material: 1, GMRP: '0040', PlMRP: '505' })).toBe('PlMRP'); // layout real do cadastro (09/12/2026)
    expect(planejadorCol({ Material: 1 })).toBeUndefined();
  });
});

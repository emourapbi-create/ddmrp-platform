import { describe, expect, it } from 'vitest';
import { applyItemParams, completaMatriz, resolveProfile, sameProfile, validaPerfil, type GroupProfile, type MatrixProfile } from '../src/engine';
import { planejadorCol } from '../src/pipeline/loaders';

const g: GroupProfile = { unidade: 'Agrícola', tipoMaterial: 'MATERIA-PRIMA', varLimInf: 0.75, varLimSup: 1.5, varL: 0.1, varM: 0.2, varH: 0.4, dltLimInf: 40, dltLimSup: 75, dltS: 0.25, dltM: 0.15, dltL: 0.1 };
const outros: GroupProfile = { ...g, unidade: 'Outros', tipoMaterial: 'MANUFATURADO', dltS: 0.9 };
const base = new Map([['Agrícola|MATERIA-PRIMA', g], ['Outros|MANUFATURADO', outros]]);
const m505: MatrixProfile = { ...g, planejador: '505', dltS: 0.5, varH: 0.6 };
const matriz = new Map([['Agrícola|MATERIA-PRIMA|505', m505]]);

describe('perfil de buffer pela matriz', () => {
  it('usa a linha do planejador na matriz', () => {
    const r = resolveProfile('Agrícola', 'MATERIA-PRIMA', '505', base, matriz)!;
    expect(r.origem).toBe('planejador');
    expect(r.perfil).toMatchObject({ dltS: 0.5, varH: 0.6, dltM: 0.15 });
  });
  it('sem linha na matriz, usa o padrão da unidade e depois o de Outros', () => {
    expect(resolveProfile('Agrícola', 'MATERIA-PRIMA', '550', base, matriz)).toMatchObject({ perfil: { dltS: 0.25 }, origem: 'unidade' });
    expect(resolveProfile('Rodoviário', 'MANUFATURADO', '', base, matriz)!.perfil.dltS).toBe(0.9);
    expect(resolveProfile('Rodoviário', 'CONSUMIVEL', '', base, matriz)).toBeNull();
  });
  it('o item sobrepõe a matriz campo a campo', () => {
    const r = resolveProfile('Agrícola', 'MATERIA-PRIMA', '505', base, matriz, { dltS: 0.33 })!;
    expect(r.origem).toBe('item');
    expect(r.perfil).toMatchObject({ dltS: 0.33, varH: 0.6 });
  });
  it('completa a matriz com o padrão da unidade só nas combinações que faltam', () => {
    const novas = completaMatriz([m505], [g, outros], [
      { unidade: 'Agrícola', tipoMaterial: 'MATERIA-PRIMA', planejador: '505' },
      { unidade: 'Agrícola', tipoMaterial: 'MATERIA-PRIMA', planejador: '550' },
      { unidade: 'Agrícola', tipoMaterial: 'MATERIA-PRIMA', planejador: '550' },
      { unidade: 'Tanques', tipoMaterial: 'MANUFATURADO', planejador: '075' },
      { unidade: 'Tanques', tipoMaterial: 'CONSUMIVEL', planejador: '075' },
    ]);
    expect(novas.map((n) => `${n.unidade}|${n.planejador}|${n.dltS}`)).toEqual(['Agrícola|550|0.25', 'Tanques|075|0.9']);
    expect(sameProfile(novas[0], g)).toBe(true);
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

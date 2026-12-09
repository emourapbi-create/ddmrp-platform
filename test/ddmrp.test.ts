import { describe, expect, it } from 'vitest';
import { calcBuffer, type GroupProfile, type ItemInput } from '../src/engine';

// Item real de 09/12/2026 (Aco Red 6, Agrícola, matéria-prima), valores do modelo atual.
const grupo: GroupProfile = {
  unidade: 'Agrícola', tipoMaterial: 'MATERIA-PRIMA', varLimInf: 0.75, varLimSup: 1.5,
  varL: 0.1, varM: 0.2, varH: 0.4, dltLimInf: 40, dltLimSup: 75, dltS: 0.25, dltM: 0.15, dltL: 0.1,
};
const item: ItemInput = {
  material: '000000000000110019', unidade: 'Agrícola', tipoMaterial: 'MATERIA-PRIMA',
  ltFab: 0, ltNest: 0, ltTerc: 0, cicloDdmrp: 0, tem: 2, pep: 10, ltPmp: 0,
  moq: 50, loteMultiplo: 50, cicloDesejado: 10,
  mediaCarteira: 0.7589333333333332, mediaConsumo: 0, desvCarteira: 1.876998317808908, desvConsumo: 0,
  daf: 1, estoque: 13.003, ordensAbertas: 0, demandaQualificada: 0,
};

describe('calcBuffer', () => {
  it('reproduz o modelo atual', () => {
    const b = calcBuffer(item, grupo);
    expect(b.dlt).toBe(12);
    expect(b.hml).toBe('H');
    expect(b.lms).toBe('S');
    expect(b.y).toBeCloseTo(9.1072, 6);
    expect(b.tor).toBeCloseTo(3.18752, 6);
    expect(b.toy).toBeCloseTo(12.29472, 6);
    expect(b.tog).toBeCloseTo(62.29472, 6);
    expect(b.prioridade).toBeCloseTo(0.2087335812730196, 9);
    expect(b.nipSugerida).toBe(0);
    expect(b.zona).toBe('VERDE');
  });
  it('pede TOG − FL quando FL cai no amarelo', () => {
    const b = calcBuffer({ ...item, estoque: 10 }, grupo);
    expect(b.nipSugerida).toBe(Math.round(b.tog - 10));
  });
  it('sem demanda não há zona verde nem sugestão', () => {
    const b = calcBuffer({ ...item, mediaCarteira: 0, desvCarteira: 0 }, grupo);
    expect(b.g).toBe(0);
    expect(b.nipSugerida).toBe(0);
  });
});

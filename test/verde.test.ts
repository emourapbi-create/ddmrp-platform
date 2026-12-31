import { describe, expect, it } from 'vitest';
import type { AppRow } from '../src/app/model';
import { calcBuffer } from '../src/engine/ddmrp';
import { comSim, editDeSim, lerNumero, totVerde, verde } from '../src/app/verde';

// ADU 5, DLT 10, fator LT 0,5, fator var. 0,5: amarelo 50, vermelho 37,5, verde por lead time 25.
const row = (o: Partial<AppRow> & { g?: number } = {}): AppRow => {
  const { g = 25, ...x } = o;
  return { m: 'M1', d: '', u: 'Agrícola', t: 'MANUFATURADO', fam: '', umb: 'PC', dlt: 10, adu: 5, daf: 1, hml: 'M', lms: 'M', tor: 37.5, toy: 87.5, tog: 87.5 + g,
    est: 0, ab: 0, fl: 60, pr: 0, z: 'AMARELO', sug: 0, de: '', moq: 0, lm: 0, cd: 0, dd: 30, td: 'UTIL', dm: [], err: '', pl: '', po: 'unidade', alt: [], lt: [],
    pf: [5, 20, 0.7, 0.5, 0.3, 0.3, 0.7, 0.3, 0.5, 0.7], tx: 0, pu: 2, op: null, opd: null, oc: null, ...x };
};

describe('composição do verde', () => {
  it('identifica o critério que define o verde e a variação sobre o TOG ideal', () => {
    expect(verde(row())).toMatchObject({ origem: 'lt', dif: 0, ideal: 112.5 });
    expect(verde(row({ g: 100, moq: 100, cd: 10 }))).toMatchObject({ origem: 'lote', lote: 100, ciclo: 50, lt: 25, ideal: 112.5, dif: 75 });
    expect(verde(row({ g: 50, moq: 10, cd: 10 }))).toMatchObject({ origem: 'ciclo', dif: 25 });
    expect(verde(row({ tor: 0, toy: 0, tog: 0 }))).toBeNull();
    expect(verde(row({ err: 'sem perfil' }))).toBeNull();
  });
  it('a simulação dá o mesmo TOG e disparo que o motor com os parâmetros novos', () => {
    const r = row({ g: 100, moq: 100, cd: 8 });
    const perfil: any = { dltLimInf: 5, dltLimSup: 20, dltS: 0.7, dltM: 0.5, dltL: 0.3, varLimInf: 0.3, varLimSup: 0.7, varL: 0.3, varM: 0.5, varH: 0.7 };
    for (const [moq, cd] of [[30, 8], [100, 40], [0, 0], [60, 2]]) {
      const e = calcBuffer({ material: 'M1', ltFab: 10, ltNest: 0, ltTerc: 0, cicloDdmrp: 0, tem: 0, pep: 0, ltPmp: 0, mediaCarteira: 5, mediaConsumo: 0, desvCarteira: 0, desvConsumo: 0,
        daf: 1, taxaVar: 0.5, moq, cicloDesejado: cd, estoque: 60, ordensAbertas: 0, demandaQualificada: 0 } as any, perfil);
      const v = verde(r, { moq, cd })!;
      expect(v.sim!.tog).toBeCloseTo(e.tog, 6); expect(v.sim!.disparo).toBe(e.nipSugerida);
    }
  });
  it('soma a custo, com a simulação aparecendo só no total simulado', () => {
    const rows = [row({ m: 'A', g: 100, moq: 100 }), row({ m: 'B', g: 50, cd: 10 }), row({ m: 'C' }), row({ m: 'D', tog: 0 })];
    const t = totVerde(rows, new Map([['A', { moq: 40 }]]));
    expect(t).toMatchObject({ n: 3, semBuffer: 1, nDif: 2, nSim: 1, tog: 875, ideal: 675, dif: 200, simTog: 755, simDif: 80 });
    expect(t.porOrigem).toEqual({ lote: { n: 1, dif: 150 }, ciclo: { n: 1, dif: 50 }, lt: { n: 1, dif: 0 } });
  });
  it('tira o item da simulação ao voltar ao valor da rodada e preserva a ficha ao gravar', () => {
    const r = row({ moq: 100 });
    const s = comSim(new Map(), r, 'moq', 40);
    expect(s.get('M1')).toEqual({ moq: 40 });
    expect(comSim(s, r, 'moq', 100).size).toBe(0);
    expect(comSim(s, r, 'moq', NaN).size).toBe(0);
    expect(editDeSim('M1', { cd: 3 }, { m: 'M1', ltFab: 7, moq: 9, by: 'x', at: 'y' }, 'eu', 'agora')).toEqual({ m: 'M1', ltFab: 7, moq: 9, cicloDesejado: 3, by: 'eu', at: 'agora' });
  });
  it('lê números em pt-BR', () => {
    expect([lerNumero('1.500'), lerNumero('1.500,5'), lerNumero('1.5'), lerNumero('0')]).toEqual([1500, 1500.5, 1.5, 0]);
    expect(lerNumero('-3')).toBeNaN(); expect(lerNumero('abc')).toBeNaN(); expect(lerNumero('')).toBeNaN();
  });
});

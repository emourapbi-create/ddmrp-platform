import { describe, expect, it } from 'vitest';
import { ajustaLote, alertaEstoque, cargaAprovadas, chunkRows, docId, kpis, validaDecisao, type AppRow, type Decision } from '../src/app/model';

const row = (o: Partial<AppRow>): AppRow => ({
  m: 'M1', d: 'Item', u: 'Agrícola', t: 'MATERIA-PRIMA', fam: '', umb: 'KG', dlt: 10, adu: 5, daf: 1, hml: 'M', lms: 'S',
  tor: 50, toy: 100, tog: 150, est: 60, ab: 0, fl: 60, pr: 0.4, z: 'AMARELO', sug: 90, de: '2026-12-20',
  moq: 0, lm: 0, cd: 0, dd: 30, td: 'CORRIDO', dm: [], err: '', pl: '', po: 'unidade', alt: [], lt: [], pf: [], tx: 0, pu: 0, op: null, opd: null, oc: null, ...o,
});
const dec = (o: Partial<Decision>): Decision => ({ m: 'M1', st: 'aprovada', q: 90, de: '2026-12-20', sug: 90, mot: '', by: 'u1', at: '', ...o });

describe('carga SAP só com aprovadas', () => {
  it('usa a quantidade e a data decididas e ignora pendentes e recusadas', () => {
    const rows = [row({ m: 'A' }), row({ m: 'B' }), row({ m: 'C' }), row({ m: 'D' })];
    const d = new Map([['A', dec({ m: 'A' })], ['B', dec({ m: 'B', st: 'ajustada', q: 100, de: '2026-12-22' })], ['C', dec({ m: 'C', st: 'recusada', q: 0 })]]);
    const { txt, linhas } = cargaAprovadas(rows, d);
    expect(linhas).toBe(2);
    expect(txt).toBe('MATERIAL\tTIPO\tDATA\tQUANTITY\tUOM\r\nA\t1\t20.12.2026\t90\tKG\r\nB\t1\t22.12.2026\t100\tKG\r\n');
  });
});

describe('decisões', () => {
  it('exige motivo para recusa e ajuste e data não anterior à rodada', () => {
    expect(validaDecisao('recusada', 0, '', '', '2026-12-10')).toMatch(/motivo/);
    expect(validaDecisao('ajustada', 10, '2026-12-12', '', '2026-12-10')).toMatch(/motivo/);
    expect(validaDecisao('aprovada', 10, '2026-12-09', '', '2026-12-10')).toMatch(/anterior/);
    expect(validaDecisao('aprovada', 0, '2026-12-12', '', '2026-12-10')).toMatch(/maior que zero/);
    expect(validaDecisao('aprovada', 10, '2026-12-12', '', '2026-12-10')).toBe('');
  });
  it('arredonda ao lote mínimo e múltiplo', () => {
    expect(ajustaLote(37, 50, 25)).toBe(50);
    expect(ajustaLote(77, 50, 25)).toBe(100);
    expect(ajustaLote(77, 0, 0)).toBe(77);
  });
});

describe('alertas de execução', () => {
  it('classifica o estoque físico contra o vermelho', () => {
    expect(alertaEstoque(row({ est: 0 }))).toBe('SEM ESTOQUE');
    expect(alertaEstoque(row({ est: 20 }))).toBe('CRITICO');
    expect(alertaEstoque(row({ est: 50 }))).toBe('ABAIXO DO VERMELHO');
    expect(alertaEstoque(row({ est: 51 }))).toBeNull();
    expect(alertaEstoque(row({ tor: 0, est: 0 }))).toBeNull();
  });
});

describe('gravação', () => {
  it('divide a rodada em blocos abaixo do limite e conta as zonas', () => {
    const rows = Array.from({ length: 3000 }, (_, i) => row({ m: String(i).padStart(18, '0'), z: i % 2 ? 'VERMELHO' : 'VERDE', sug: i % 2 ? 10 : 0 }));
    const ch = chunkRows(rows, 100_000);
    expect(ch.flat().length).toBe(3000);
    for (const c of ch) expect(JSON.stringify(c).length).toBeLessThan(100_000);
    expect(kpis(rows)).toMatchObject({ VERMELHO: 1500, VERDE: 1500, ordens: 1500, qtdOrdens: 15000 });
    expect(docId('ABC/1 2')).toBe('ABC_1_2');
  });
});

import { agrupaValor, diasDe, valorItem } from '../src/app/model';
describe('análise em valor', () => {
  it('valoriza as camadas item a item e calcula os dias pela ADU em valor do grupo', () => {
    // TOR 50, TOY 100, TOG 150, ADU 5/dia, custo 2 → vermelho 100, amarelo 100, verde 100, ADU 10/dia
    const v = valorItem(row({ pu: 2, est: 60, sug: 90 }));
    expect(v).toMatchObject({ r: 100, y: 100, g: 100, tog: 300, adu: 10, est: 120, alvo: 150, ordens: 180, nOrdens: 1, semCusto: 0 });
    expect(diasDe(v.tog, v.adu)).toBe(30);
    const g = agrupaValor([
      row({ m: 'A', pu: 2, u: 'Construção' }),
      row({ m: 'B', pu: 10, adu: 1, tor: 5, toy: 10, tog: 20, u: 'Construção' }),
      row({ m: 'C', pu: 0, u: 'Agrícola' }),
    ], (r) => [r.u]);
    const c = g.get('Construção')!;
    expect(c.tog).toBe(300 + 200);
    expect(c.adu).toBe(10 + 10);
    expect(diasDe(c.tog, c.adu)).toBe(25); // não é a média dos dias dos itens (30 e 20), é valor ÷ consumo em valor
    expect(g.get('Agrícola')).toMatchObject({ n: 1, semCusto: 1, tog: 0 });
    expect(diasDe(0, 0)).toBeNull();
  });
});

import { atrasoDisparo } from '../src/app/model';
describe('atraso do disparo', () => {
  const base = { tor: 100, toy: 300, tog: 400, adu: 10, pu: 2 } as any; // verde 100, amarelo 200
  it('disparo igual ao verde não tem atraso', () => {
    expect(atrasoDisparo({ ...base, sug: 100 }).excedente).toBe(0);
    expect(atrasoDisparo({ ...base, sug: 0 }).nivel).toBe('');
  });
  it('% do amarelo = (disparo − verde) ÷ amarelo, valorizado pelo custo', () => {
    const a = atrasoDisparo({ ...base, sug: 200 });
    expect(a.excedente).toBe(100); expect(a.pctAmarelo).toBe(0.5); expect(a.valor).toBe(200); expect(a.dias).toBe(10); expect(a.nivel).toBe('alerta');
    expect(atrasoDisparo({ ...base, sug: 350 }).nivel).toBe('critico');
  });
});

import { aderencia, indiceAderencia } from '../src/app/model';
describe('aderência', () => {
  const r = { ab: 100, sug: 50, pu: 2, op: 0, opd: 0, oc: 0 } as any;
  it('sem relatórios de ordens', () => expect(aderencia({ ...r, op: null, oc: null }).st).toBe('sem'));
  it('abrir ordem quando há menos ordens que NIP + disparo', () => {
    const a = aderencia({ ...r, op: 60, oc: 30 }); expect(a.st).toBe('abrir'); expect(a.dif).toBe(-60); expect(a.valor).toBe(120);
  });
  it('ok quando iguais', () => expect(aderencia({ ...r, op: 150, oc: 0 }).st).toBe('ok'));
  it('potencial de corte quando há ordens a mais', () => {
    const a = aderencia({ ...r, op: 120, oc: 80 }); expect(a.st).toBe('corte'); expect(a.dif).toBe(50); expect(a.valor).toBe(100);
  });
});

describe('índice de aderência', () => {
  it('1 − Σ|dif|×custo / Σ planejado×custo', () => {
    const a = aderencia({ ab: 100, sug: 0, pu: 1, op: 80, opd: 0, oc: 0 } as any);   // desvio 20 de 100 (R$1)
    const b = aderencia({ ab: 100, sug: 0, pu: 3, op: 100, opd: 0, oc: 0 } as any);  // ok, 100 × R$3
    expect(a.desvio).toBeCloseTo(0.2);
    const i = indiceAderencia([a, b]);
    expect(i.valor).toBeCloseTo(1 - 20 / 400); expect(i.qtd).toBeCloseTo(1 - 20 / 200);
  });
});

import { bandaExec, execucao, faixaEstoque, seAtual, statusExec } from '../src/app/model';
describe('execução: banda de estoque', () => {
  // R = 100, G = 200 → crítico 50, mínimo 100, máximo 300, médio 200
  const r = (est: number) => row({ tor: 100, toy: 300, tog: 500, est, adu: 10, pu: 2 });
  it('monta a banda a partir das camadas do planejamento', () => {
    expect(bandaExec({ tor: 100, toy: 300, tog: 500 })).toEqual({ crit: 50, min: 100, max: 300, tog: 300, medio: 200 });
  });
  it('classifica o estoque', () => {
    expect([0, 40, 80, 150, 250, 300, 301].map((e) => execucao(r(e)).st)).toEqual(['ruptura', 'critico', 'alertaInf', 'ok', 'ok', 'ok', 'excesso']);
    expect(statusExec(r(150))).toBe(3); expect(statusExec(r(301))).toBe(5);
  });
  it('exemplo da tese: 120 a 220 peças, média 170', () => {
    expect(bandaExec({ tor: 120, toy: 300, tog: 400 })).toMatchObject({ min: 120, max: 220, medio: 170 });
  });
  it('faixa em valor usa o verde inteiro', () => {
    const v = (est: number) => valorItem(r(est));
    expect([199, 200, 600, 602].map((x) => faixaEstoque(v(x / 2)))).toEqual(['abaixo', 'ok', 'ok', 'acima']);
  });
  it('histórico antigo: alerta superior passa a contar como OK', () => {
    expect(seAtual([1, 2, 3, 4, 5, 6, 7])).toEqual([1, 2, 3, 9, 0, 6, 7]);
  });
  it('% sobre o novo TOG e diferença para o médio em valor', () => {
    const e = execucao(r(260));
    expect(e.pct).toBeCloseTo(260 / 300);
    expect(e.dif).toBe(60); expect(e.valor).toBe(120); expect(e.dias).toBe(6);
  });
});

import { indAdd, indPct, indZero } from '../src/app/model';
describe('resumo: índices centrais', () => {
  it('conta OTOG, críticos e excesso sobre os itens com buffer', () => {
    const o = indZero();
    indAdd(o, row({ tor: 100, toy: 300, tog: 500, fl: 600, est: 600, pu: 1 }));   // OTOG e excesso (est > 300)
    indAdd(o, row({ tor: 100, toy: 300, tog: 500, fl: 400, est: 20, pu: 1 }));    // crítico
    indAdd(o, row({ tor: 0, toy: 0, tog: 0 }));                                   // sem buffer
    const p = indPct(o);
    expect(o.n).toBe(3); expect(o.buf).toBe(2);
    expect(p.otog).toBe(0.5); expect(p.crit).toBe(0.5); expect(p.exc).toBe(0.5);
    expect(o.otogV).toBe(100); expect(o.critV).toBe(80); expect(o.excV).toBe(300);
  });
});

import { diasCobertura, validaDecisao as vd } from '../src/app/model';
describe('disparo acima de 180 dias', () => {
  it('pede motivo para aprovar', () => {
    expect(diasCobertura(1900, 10)).toBe(190);
    expect(vd('aprovada', 1900, '2026-12-20', '', '2026-12-10', 10)).toMatch(/180/);
    expect(vd('aprovada', 1900, '2026-12-20', 'lote do fornecedor', '2026-12-10', 10)).toBe('');
    expect(vd('aprovada', 1000, '2026-12-20', '', '2026-12-10', 10)).toBe('');
  });
});

import { limiteDias } from '../src/app/model';
describe('limite de cobertura por categoria', () => {
  it('unidade × desacoplamento › desacoplamento › unidade › padrão › 180', () => {
    const l = [{ u: '', t: '', dias: 120 }, { u: '', t: 'MP', dias: 90 }, { u: 'Agr', t: 'MP', dias: 60 }, { u: 'Agr', t: '', dias: 100 }];
    expect(limiteDias(l, 'Agr', 'MP')).toBe(60);
    expect(limiteDias(l, 'Aut', 'MP')).toBe(90);
    expect(limiteDias(l, 'Agr', 'PA')).toBe(100);
    expect(limiteDias(l, 'Aut', 'PA')).toBe(120);
    expect(limiteDias([], 'Aut', 'PA')).toBe(180);
  });
});

import { dafSituacao } from '../src/app/model';
describe('cadastro de DAF', () => {
  it('vigência inclusiva nas duas pontas', () => {
    const x = { m: '1', f: 1.15, ini: '2026-08-12', fim: '2026-12-31' };
    expect(dafSituacao(x, '2026-08-12')).toBe('vigente');
    expect(dafSituacao(x, '2026-12-31')).toBe('vigente');
    expect(dafSituacao(x, '2026-08-11')).toBe('futuro');
    expect(dafSituacao(x, '2027-01-01')).toBe('vencido');
  });
});

import { bufferComDaf } from '../src/app/model';
describe('impacto do DAF', () => {
  // ADU 100 com DAF 1,15 → 115; DLT 10; fator LT M 0,5; fator var 0,4; MOQ 50; ciclo 5.
  const base: any = { daf: 1.15, adu: 115, lms: 'M', pf: [0, 0, 0.7, 0.5, 0.3], moq: 50, cd: 5, fl: 900 };
  const y = 115 * 10, r1 = y * 0.5, R = r1 + r1 * 0.4, G = Math.max(50, 115 * 5, r1);
  base.tor = R; base.toy = R + y; base.tog = R + y + G;
  it('com o próprio DAF devolve o buffer da rodada', () => {
    const b = bufferComDaf(base, 1.15);
    expect(b.tog).toBeCloseTo(base.tog); expect(b.medio).toBeCloseTo(R + G / 2);
  });
  it('sem DAF divide o ADU e as camadas proporcionais', () => {
    const b = bufferComDaf(base, 1);
    expect(b.adu).toBeCloseTo(100); expect(b.tor).toBeCloseTo(R / 1.15); expect(b.G).toBeCloseTo(Math.max(50, 500, (1000 * 0.5)));
  });
});

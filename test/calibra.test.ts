import { describe, expect, it } from 'vitest';
import { NIVEIS, atendimento, avaliar, calibrar, cortesDlt, necessidadeDiaria, necessidadeEstimada, noNivel, type FactorProfile } from '../src/engine';
import { LIM_META, aplicaProposta, aplicavel, calibraGrupos, lerPct, metaDe, mudancaVar, necessidade, juntaTransicao, ordenaCal, quantil, resumoCal, somaTransicao, transicaoItem, verifica } from '../src/app/calibra';
import type { AppRow } from '../src/app/model';
import { cvComposto, variabilidadeConsumo } from '../src/pipeline/bigsheet';
import { computeBase, demandaCorrida, packBase, prepareBase, unpackBase } from '../src/pipeline/run';

const pf: FactorProfile = { dltLimInf: 5, dltLimSup: 20, dltS: 0.7, dltM: 0.5, dltL: 0.3, varLimInf: 0.3, varLimSup: 0.7, varL: 0.3, varM: 0.5, varH: 0.7 };
const cfg = { base: [{ unidade: 'A', tipoMaterial: 'MANUFATURADO', ...pf }], matriz: [], calib: [] } as any;
const meta = { nivel: 0.9, itens: 0.8, escopo: 'tudo' as const };
/** Necessidade em 90, 95, 98 e 99%; abaixo de 90%, a mesma de 90%. */
const np4 = (a: number, b: number, c: number, d: number) => [a, a, a, a, a, a, b, c, d];
const row = (m: string, o: Partial<AppRow> = {}): AppRow => ({ m, d: '', u: 'A', t: 'MANUFATURADO', pl: '505', po: 'unidade', adu: 10, daf: 1, dlt: 10, td: 'CORRIDO', tor: 65, toy: 165, tog: 265,
  moq: 0, cd: 5, pu: 2, tx: 0.2, vo: 'c', cm: [10, 2], err: '', np: np4(0.4, 0.5, 0.6, 0.7), nd: 60, ...o }) as AppRow;
const grupo = (o: Partial<AppRow>, n = 12) => Array.from({ length: n }, (_, i) => row(`M${i}`, o));

describe('necessidade de vermelho pelo consumo', () => {
  const liso = Array(180).fill(10), pico = liso.map((_, i) => (i % 45 === 40 ? 450 : 0));
  it('cresce com o nível e com a irregularidade, e cada nível é alcançado na repetição', () => {
    const a = necessidadeDiaria(liso, 10, 50), b = necessidadeDiaria(pico, 10, 50);
    expect(b[6]).toBeGreaterThan(a[6]);
    for (const k of [a, b]) for (let i = 1; i < k.length; i++) expect(k[i]).toBeGreaterThanOrEqual(k[i - 1]);
    NIVEIS.forEach((p, i) => expect(atendimento(pico, 10, b[i] * 100, 100, 50)).toBeGreaterThanOrEqual(p));
  });
  it('a estimativa também cresce com o desvio', () => {
    const e = (desvio: number) => necessidadeEstimada({ media: 10, desvio, dlt: 10, verde: 50 })[1];
    expect(e(20)).toBeGreaterThan(e(5));
  });
});

describe('calibração por planejador', () => {
  it('protege de menos: propõe faixas do método que chegam à meta', () => {
    const [g] = calibraGrupos(grupo({ np: np4(1.2, 1.3, 1.4, 1.5), tx: 1.5 }), cfg, meta);
    expect(g.sit).toBe('baixo'); expect(g.av.prot).toBe(0); expect(g.ap!.prot).toBe(1); expect(aplicavel(g)).toBe(true);
    expect(g.prop!.varH).toBeLessThanOrEqual(1); expect(g.prop!.dltS).toBeLessThanOrEqual(1);
  });
  it('estoque além do necessário: propõe menos estoque sem perder a meta', () => {
    const [g] = calibraGrupos(grupo({ np: np4(0.1, 0.1, 0.1, 0.1), tx: 1.5 }), cfg, meta);
    expect(g.sit).toBe('alto'); expect(g.ap!.medio).toBeLessThan(g.av.medio); expect(g.ap!.prot).toBeGreaterThanOrEqual(0.8);
  });
  it('depois de aplicada, a proposta fica adequada e os outros planejadores não mudam', () => {
    const rows = [...grupo({ np: np4(1.2, 1.3, 1.4, 1.5), tx: 1.5 }), ...grupo({ pl: '506' }).map((r) => ({ ...r, m: 'X' + r.m }))];
    const outro = { unidade: 'A', tipoMaterial: 'MANUFATURADO', planejador: '506', ...pf };
    const gs = calibraGrupos(rows, { ...cfg, matriz: [outro] }, meta);
    const matriz = aplicaProposta([outro], gs.filter((g) => g.pl === '505'));
    expect(matriz).toHaveLength(2); expect(matriz[0]).toEqual(outro);
    expect(calibraGrupos(rows, { ...cfg, matriz }, meta).find((g) => g.pl === '505')!.sit).toBe('ok');
  });
  it('meta impossível vira revisão item a item ou proposta que não atinge; sem histórico, poucos dados', () => {
    const [g] = calibraGrupos(grupo({ np: np4(8, 8, 8, 8) }), cfg, meta);
    expect(g.atinge).toBe(false); expect(g.sit).toBe('item');
    expect(calibraGrupos(grupo({ np: undefined, nd: 2 }), cfg, meta)[0].sit).toBe('sem');
  });
  it('item com faixas próprias fica fora; planejador com poucos itens usa a unidade', () => {
    const rows = [...grupo({}), row('P', { po: 'item' }), row('Q', { pl: '507' })];
    const gs = calibraGrupos(rows, cfg, meta);
    expect(gs.flatMap((g) => g.rows)).toHaveLength(13); expect(gs.find((g) => g.pl === '507')!.escala).toBe('unidade');
    expect(resumoCal(gs).grupos).toBe(2);
  });
  it('a proposta é a de menor estoque entre as que atingem a meta, também frente ao perfil atual', () => {
    const it0 = Array.from({ length: 30 }, (_, i) => ({ y: 100, g0: 20, dlt: 2 + i, cv: 0.1 + i / 15, k: 0.3 + i / 60 }));
    const p = calibrar(it0, pf, 0.7, 'tudo')!, a = avaliar(it0, p.perfil), at = avaliar(it0, pf);
    expect(p.atinge).toBe(true); expect(a.prot).toBeGreaterThanOrEqual(0.7); if (at.prot >= 0.7) expect(a.medio).toBeLessThanOrEqual(at.medio * 1.001);
  });
});

describe('meta informada', () => {
  it('padrão é 80% do consumo em 80% dos itens; a meta salva vale no lugar dele', () => {
    expect(metaDe({ calib: [] })).toEqual({ nivel: 0.8, itens: 0.8, escopo: 'tudo' });
    expect(metaDe({ calib: [{ nivel: 0.875, itens: 0.7, escopo: 'var' }] }).nivel).toBe(0.875);
  });
  it('lê o percentual digitado e recusa o que sai dos limites', () => {
    expect([lerPct('80', LIM_META.nivel), lerPct('82,5%', LIM_META.nivel), lerPct('100', LIM_META.itens)]).toEqual([0.8, 0.825, 1]);
    for (const x of ['', 'abc', '0,8', '100', '-80']) expect(lerPct(x, LIM_META.nivel)).toBeNaN();
  });
  it('nível fora da grade fica entre os vizinhos e cresce com a meta', () => {
    const ks = necessidadeEstimada({ media: 10, desvio: 20, dlt: 10, verde: 50 }), exato = necessidadeEstimada({ media: 10, desvio: 20, dlt: 10, verde: 50 }, [0.875])[0];
    expect(noNivel(ks, 0.9)).toBe(ks[5]); expect(noNivel(ks, 0.875)).toBeGreaterThan(ks[4]); expect(noNivel(ks, 0.875)).toBeLessThan(ks[5]);
    expect(Math.abs(noNivel(ks, 0.875) - exato)).toBeLessThan(0.02);
    expect(necessidade(row('A', { np: undefined, nd: undefined }), 0.825)!.k).toBeLessThan(necessidade(row('A', { np: undefined, nd: undefined }), 0.95)!.k);
  });
});

describe('custo por planejador', () => {
  it('soma o estoque físico a custo e ordena pela diferença da proposta, com quem não tem proposta no fim', () => {
    const g = (pl: string, o: Partial<AppRow>) => grupo({ pl, est: 10, ...o }).map((r) => ({ ...r, m: pl + r.m }));
    const gs = calibraGrupos([...g('OK', { np: undefined, nd: 2 }), ...g('MENOS', { np: np4(0.1, 0.1, 0.1, 0.1), tx: 1.5 }), ...g('MAIS', { np: np4(1.5, 1.5, 1.5, 1.5), tx: 1.5 })], cfg, meta);
    expect(gs.map((x) => x.fisico)).toEqual([240, 240, 240]);
    expect(ordenaCal(gs, 'dif', -1).map((x) => x.pl)).toEqual(['MAIS', 'MENOS', 'OK']);
    expect(ordenaCal(gs, 'dif', 1).map((x) => x.pl)).toEqual(['MENOS', 'MAIS', 'OK']);
  });
});

describe('faixas legíveis e seguras', () => {
  const faixas = (ds: number[], [a, b]: [number, number]) => [ds.filter((d) => d <= a).length, ds.filter((d) => d > a && d <= b).length, ds.filter((d) => d > b).length];
  it('com três DLTs ou mais, toda combinação testada põe itens nas três faixas, com ao menos 5% em cada se der', () => {
    for (const ds of [[...Array(200).fill(5), ...Array(30).fill(6), ...Array(40).fill(8), 11], Array.from({ length: 90 }, (_, i) => 1 + i / 2), [5, 5, 6, 12]]) {
      const ps = cortesDlt(ds, [3, 7]); expect(ps.length).toBeGreaterThan(0);
      for (const p of ps) expect(Math.min(...faixas(ds, p))).toBeGreaterThanOrEqual(Math.ceil(0.05 * ds.length));
    }
    for (const p of cortesDlt([...Array(98).fill(5), 7, 12])) expect(Math.min(...faixas([...Array(98).fill(5), 7, 12], p))).toBe(1);
  });
  it('com DLTs iguais ou próximos não força três faixas, mas nunca pula do curto para o longo', () => {
    for (const ds of [[5, 5], [5, 5, 9], [101, 101, 102, 121]]) {
      const ps = cortesDlt(ds, [40, 75]); expect(ps.length).toBeGreaterThan(0);
      for (const p of ps) { const [c, m, l] = faixas(ds, p); expect(m > 0 || !c || !l).toBe(true); }
    }
    expect(cortesDlt([101, 101, 102, 121]).some((p) => faixas([101, 101, 102, 121], p)[2] === 4)).toBe(true);
  });
  it('grupo com um só DLT não gera faixa em zero, e classe vazia fica com o fator atual dentro do intervalo do método', () => {
    const its = Array.from({ length: 20 }, (_, i) => ({ y: 100, g0: 20, dlt: 72, cv: 1 + i / 10, k: 0.3 }));
    const p = calibrar(its, { ...pf, dltS: 0.3, varL: 0.1 }, 0.8, 'tudo')!.perfil;
    expect(p.dltLimInf).toBeGreaterThan(0); expect(p.dltLimSup).toBeGreaterThan(p.dltLimInf); expect(p.dltLimSup).toBeLessThan(72);
    expect(p.dltL).toBe(0.2); expect(p.dltS).toBe(0.65); expect(p.dltM).toBe(0.5);
  });
});

describe('verificação a cada carga', () => {
  it('conta quem mudou de classe só pelo consumo real', () => {
    const antes = [row('A'), row('B', { tx: 1 }), row('C', { vo: 'd' }), row('D')], agora = [row('A', { tx: 0.9 }), row('B', { tx: 0.5 }), row('C', { tx: 2 }), row('D')];
    expect(mudancaVar(agora, new Map(antes.map((r) => [r.m, r])), () => pf)).toEqual({ comparados: 3, subiram: 1, desceram: 1 });
    expect(verifica(agora, cfg, { ref: '2026-12-16', rows: antes }).mud!.subiram).toBe(1);
  });
  it('rodada antiga, sem necessidade guardada, usa a estimativa', () => {
    const r = row('A', { np: undefined, nd: undefined });
    expect(necessidade(r, 0.9)!.fonte).toBe('estimado'); expect(necessidade(row('A'), 0.9)).toEqual({ k: 0.4, fonte: 'diario' });
  });
  it('a base guarda o consumo diário e o cálculo tira dele a necessidade; base antiga segue sem ela', () => {
    const hoje = new Date('2026-12-17T00:00:00Z'), dia = (n: number) => new Date(+hoje - n * 86_400_000).toISOString().slice(0, 10);
    const cons = new Map([['M', new Map(Array.from({ length: 60 }, (_, i) => [dia(2 * i + 1), i % 13 > 1 ? 5 : 150] as [string, number]))]]);
    const cad: any = { material: 'M', descricao: 'x', unidade: 'A', familia: '', tmat: 'ZHAL', tipSupr: 'E', umb: 'PC', tem: 0, pep: 0, moq: 0, loteMultiplo: 0, planejador: '505', status: '03', validade: '' };
    const aj: any = { calcular: 'DDMRP', material: 'M', tipoMaterial: 'MANUFATURADO', ltFab: 10, ltNest: 0, ltTerc: 0, cicloDdmrp: 0, ltPmp: 0, cicloDesejado: 5, diasDemanda: 30, tipoDia: 'CORRIDO' };
    const b = prepareBase({ hoje, cadastro: [cad], ajustes: [aj], estrutura: [], carteira: [{ material: 'M', data: new Date('2026-12-20T00:00:00Z'), qtd: 300 }] as any, estoque: [], kanban: new Map() as any, nips: [], consumo: cons, consumoDesde: dia(120) });
    expect(b.janela).toBe(120); expect(b.itens[0].cd).toHaveLength(60); expect(b.itens[0].cons!.cv).toBeGreaterThan(0);
    const v = unpackBase(b.hoje, JSON.parse(JSON.stringify(packBase(b))));
    expect({ janela: v.janela, cd: v.itens[0].cd, cons: v.itens[0].cons }).toEqual({ janela: 120, cd: b.itens[0].cd, cons: b.itens[0].cons });
    const par: any = { ajustes: [aj], grupos: [], daf: new Map(), bloqueados: new Set(), master: { base: ['MATERIA-PRIMA', 'MANUFATURADO', 'TERCERIZADO', 'PRODUTO-PRONTO', 'CONSUMIVEL'].map((tipoMaterial) => ({ unidade: 'A', tipoMaterial, ...pf })), matriz: [], itens: new Map() } };
    const n = computeBase(v, par)[0].necessidade!;
    expect(n).toMatchObject({ dias: 60, estimado: false }); expect(n.k!.at(-1)).toBeGreaterThan(0);
    const antiga = unpackBase(b.hoje, packBase(b).map((r) => r.slice(0, 21)));
    expect(antiga.janela).toBeUndefined(); expect(computeBase(antiga, par)[0].necessidade).toBeUndefined();
  });
});

describe('transição: primeira rodada com a proposta', () => {
  // ADU 10, DLT 10: amarelo 100. Hoje: curto 0,5 × (1 + 0,3) = vermelho 65, topo do amarelo 165, verde 50, topo do verde 215.
  const maior = { ...pf, dltM: 0.6, varL: 0.5 }, menor = { ...pf, dltM: 0.45, varL: 0.2 }; // topo do amarelo 190 e 154
  it('com o estoque e as NIPs iguais, camada maior faz o item disparar até o novo topo do verde', () => {
    const x = transicaoItem(row('M', { fl: 180 }), pf, maior);
    expect([x.toy0, x.toy1, x.d0, x.d1, x.cai]).toEqual([165, 190, 0, 70, false]);
    const s = somaTransicao([x]);
    expect([s.d0, s.d1, s.mais, s.menos, s.entram, s.saem, s.dias1.length]).toEqual([0, 140, 140, 0, 1, 0, 0]);
  });
  it('camada menor para de disparar até o consumo real levar o fluxo ao topo do amarelo', () => {
    const x = transicaoItem(row('M', { fl: 160, cm: [2, 1] }), pf, menor);
    expect(x.d0).toBe(55); expect(x.d1).toBe(0); expect(x.cai).toBe(true);
    expect(x.dias0).toBe(0); expect(x.dias1).toBeCloseTo(3); expect(x.fonte).toBe('real');
    const s = somaTransicao([x]);
    expect([s.saem, s.caem, s.dias1.length, s.menos]).toEqual([1, 1, 1, 110]);
  });
  it('sem consumo real usa a ADU em dias corridos, e quem já está no amarelo não espera', () => {
    const x = transicaoItem(row('M', { fl: 204, cm: null, vo: 'd', td: 'UTIL' }), pf, menor);
    expect(x.fonte).toBe('adu'); expect(x.dias1).toBeCloseTo(50 / (10 * 5 / 7));
    expect(transicaoItem(row('M', { fl: 100 }), pf, menor).dias1).toBe(0);
  });
  it('planejador sem proposta a aplicar não muda a rodada; a soma junta os planejadores', () => {
    const gs = calibraGrupos([...grupo({ np: undefined, nd: 2, fl: 100 }), ...grupo({ pl: '506', fl: 170, np: np4(1.5, 1.5, 1.5, 1.5), tx: 1.5 }).map((r) => ({ ...r, m: 'X' + r.m }))], cfg, meta);
    const [a, b] = ['505', '506'].map((p) => gs.find((g) => g.pl === p)!.tr), t = juntaTransicao([a, b]);
    expect(a.d1).toBe(a.d0); expect(a.d0).toBeGreaterThan(0); expect(t.d1).toBe(a.d1 + b.d1); expect(t.n1).toBe(a.n1 + b.n1);
    expect(quantil([1, 2, 3, 4], 0.5)).toBe(2); expect(quantil([1, 2, 3, 4], 0.9)).toBe(4); expect(quantil([], 0.5)).toBe(null);
  });
});

describe('variabilidade com pouco histórico (Eduardo, 02/01/2027)', () => {
  const hoje = new Date('2026-12-17T00:00:00Z'), dia = (n: number) => new Date(+hoje - n * 86_400_000).toISOString().slice(0, 10);
  const tipos = ['MATERIA-PRIMA', 'MANUFATURADO', 'TERCERIZADO', 'PRODUTO-PRONTO', 'CONSUMIVEL'];
  const roda = (diasCons: number, o: { matriz?: any[]; dem?: any[]; corta?: boolean } = {}) => {
    const cons = new Map([['M', new Map(Array.from({ length: diasCons }, (_, i) => [dia(3 * i + 1), 10 + i] as [string, number]))]]);
    const cad: any = { material: 'M', descricao: 'x', unidade: 'A', familia: '', tmat: 'ZHAL', tipSupr: 'E', umb: 'PC', tem: 0, pep: 0, moq: 0, loteMultiplo: 0, planejador: '505', status: '03', validade: '' };
    const aj: any = { calcular: 'DDMRP', material: 'M', tipoMaterial: 'MANUFATURADO', ltFab: 10, ltNest: 0, ltTerc: 0, cicloDdmrp: 0, ltPmp: 0, cicloDesejado: 5, diasDemanda: 10, tipoDia: 'UTIL' };
    const b = prepareBase({ hoje, cadastro: [cad], ajustes: [aj], estrutura: [], carteira: o.dem ?? [{ material: 'M', data: new Date('2026-12-18T00:00:00Z'), qtd: 20 }, { material: 'M', data: new Date('2026-12-22T00:00:00Z'), qtd: 30 }] as any, estoque: [], kanban: new Map() as any, nips: [], consumo: cons, consumoDesde: dia(120) });
    const v = unpackBase(b.hoje, JSON.parse(JSON.stringify(packBase(b))).map((r: any[]) => (o.corta ? [...r.slice(0, 19), r[19].slice(0, 3), r[20]] : r)));
    return computeBase(v, { ajustes: [aj], grupos: [], daf: new Map(), bloqueados: new Set(['2026-12-25']), master: { base: tipos.map((tipoMaterial) => ({ unidade: 'A', tipoMaterial, ...pf })), matriz: o.matriz ?? [], itens: new Map() } } as any)[0];
  };
  const linha = (planejador: string, amostras: number) => ({ unidade: 'A', tipoMaterial: 'MANUFATURADO', planejador, ...pf, amostras });
  it('a conta pelas somas é igual ao CV da série inteira, consumo e demanda juntos', () => {
    const c = Array.from({ length: 90 }, (_, i) => (i % 9 ? 0 : 12 + i)), d = [0, 5, 0, 30, 8], m = new Map(c.map((q, i) => [`d${i}`, q]));
    const todos = [...c, ...d], md = todos.reduce((a, b) => a + b) / 95, dp = Math.sqrt(todos.reduce((a, x) => a + (x - md) ** 2, 0) / 95);
    expect(cvComposto(variabilidadeConsumo(m, c.map((_, i) => `d${i}`)), d)).toBeCloseTo(dp / md, 9);
    expect(cvComposto({ media: 0, desvio: 0, n: 90 }, [0])).toBeNull();
  });
  it('compõe com menos de 27 dias de consumo em 90; com 27 usa só o consumo', () => {
    const a = roda(26), b = roda(27);
    expect(a.varOrigem).toBe('composta'); expect(a.consumo!.dias).toBe(26); expect(a.taxaVariabilidade).not.toBeCloseTo(a.consumo!.desvio / a.consumo!.media, 6);
    expect(b.varOrigem).toBe('consumo'); expect(b.taxaVariabilidade).toBeCloseTo(b.consumo!.desvio / b.consumo!.media, 9);
  });
  it('o mínimo é do planejador na unidade e no desacoplamento, e o de outro planejador não interfere', () => {
    expect(roda(20, { matriz: [linha('505', 0.2)] }).varOrigem).toBe('consumo');
    expect(roda(20, { matriz: [linha('506', 0.2)] }).varOrigem).toBe('composta');
    expect(roda(30, { matriz: [linha('505', 0.5)] }).varOrigem).toBe('composta');
  });
  it('sem consumo usa a carteira, sem demanda usa o consumo, e base antiga sem contagem de dias não compõe', () => {
    expect(roda(0).varOrigem).toBe('carteira'); expect(roda(10, { dem: [] }).varOrigem).toBe('consumo');
    expect(roda(10, { corta: true }).varOrigem).toBe('consumo');
  });
  it('a demanda entra em dias corridos: fim de semana zero, dia bloqueado fora e só a demanda do horizonte', () => {
    const dem = new Map([['2026-12-18', 20], ['2026-12-19', 99], ['2026-12-22', 30]]);
    expect(demandaCorrida(hoje, ['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-24'], dem, new Set(['2026-12-23']))).toEqual([20, 0, 0, 0, 30, 0]);
  });
  it('aplicar a proposta da calibração mantém o mínimo do planejador', () => {
    const matriz = [{ unidade: 'A', tipoMaterial: 'MANUFATURADO', planejador: '505', ...pf, amostras: 0.4 }];
    const gs = calibraGrupos(grupo({ np: np4(1.2, 1.3, 1.4, 1.5), tx: 1.5 }), { ...cfg, matriz }, meta);
    expect(aplicaProposta(matriz, gs)[0].amostras).toBe(0.4); expect(aplicaProposta([], gs)[0].amostras).toBe(0.4);
  });
});

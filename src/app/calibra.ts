/**
 * Calibração dos parâmetros por planejador: junta os itens da rodada por unidade × ponto de desacoplamento × planejador,
 * compara o cadastro atual com a proposta de menor estoque que alcança a meta de proteção e diz se os parâmetros servem.
 */
import {
  MIN_DIAS_CONSUMO, avaliar, calibrar, classeVar, ltfDe, matrixKey, necessidadeEstimada, noNivel, razaoVermelho, resolveProfile,
  type Avaliacao, type Escopo, type FactorProfile, type GroupProfile, type ItemCal, type MatrixProfile,
} from '../engine';
import { cvClasse, type AppRow, type Config, type MetaCal } from './model';
import { lerNumero } from './verde';

/** Padrão (Eduardo, 01/01/2027): 80% do consumo atendido direto do estoque em 80% dos itens, mexendo em lead time e variabilidade. */
export const META_PADRAO: MetaCal = { nivel: 0.8, itens: 0.8, escopo: 'tudo' };
/** Percentuais aceitos na meta informada. */
export const LIM_META = { nivel: [0.5, 0.99], itens: [0.1, 1] } as const;
/** Lê um percentual digitado (80, 82,5, 80%) e devolve a fração, ou NaN se não for número ou sair dos limites. */
export function lerPct(s: string, [min, max]: readonly [number, number]): number {
  const n = lerNumero(s.replace('%', '')) / 100;
  return n >= min - 1e-9 && n <= max + 1e-9 ? Math.round(n * 1000) / 1000 : NaN;
}
export const metaDe = (c: Pick<Config, 'calib'>): MetaCal => c.calib?.[0] ?? META_PADRAO;
/** Itens com histórico para calibrar o planejador sozinho; com menos, usa os itens da unidade × ponto (ou do ponto). */
export const MIN_ITENS = 10;
/** Folga de estoque médio (5%) e de proteção (2 pontos) antes de dizer que o parâmetro está inadequado. */
const FOLGA_EST = 1.05, FOLGA_PROT = 0.02;
/** CV de um item com o mínimo de dias de consumo, todos iguais, em 90 dias: acima disso o histórico é curto (rodadas sem o consumo diário). */
const CV_MAX_EST = Math.sqrt(90 / MIN_DIAS_CONSUMO - 1);

/** Necessidade do item (vermelho ÷ amarelo) no nível da meta; null = sem histórico suficiente. */
export function necessidade(r: AppRow, nivel: number): { k: number; fonte: 'diario' | 'estimado' } | null {
  if (r.err || !(r.toy > r.tor)) return null;
  if (r.np) return { k: noNivel(r.np, nivel), fonte: r.ne ? 'estimado' : 'diario' };
  if (r.nd != null) return null; // há consumo diário, mas com poucos dias de consumo
  if (r.vo !== 'c' || !r.cm || !(r.cm[0] > 0) || r.tx > CV_MAX_EST) return null;
  const c = r.td === 'UTIL' ? 7 / 5 : 1;
  return { k: necessidadeEstimada({ media: r.cm[0], desvio: r.cm[1], dlt: r.dlt * c, verde: Math.max(r.moq, r.cm[0] * c * r.cd) }, [nivel])[0], fonte: 'estimado' };
}

export type SitCal = 'baixo' | 'alto' | 'item' | 'ok' | 'sem';
export interface GrupoCal {
  key: string; u: string; t: string; pl: string; rows: AppRow[];
  atual: GroupProfile; av: Avaliacao;
  prop: FactorProfile | null; ap: Avaliacao | null; atinge: boolean;
  /** De onde vieram os itens da calibração: do planejador, da unidade × ponto ou só do ponto. */
  escala: 'planejador' | 'unidade' | 'ponto';
  sit: SitCal;
  /** Parcela dos itens na classe de variabilidade mais cheia, com os parâmetros atuais. */
  concentra: number;
  /** ADU da rodada (sem DAF) ÷ consumo médio real, em valor; null sem consumo. */
  aduCons: number | null;
  estimados: number;
  /** Estoque físico da rodada, a custo. */
  fisico: number;
  /** Primeira rodada com a proposta, com o estoque e as NIPs de hoje; sem proposta a aplicar, igual a hoje. */
  tr: Transicao;
}

/** Camadas do item com um perfil: topo do amarelo, topo do verde e o que ele dispara com o fluxo líquido da rodada. */
function camadas(r: AppRow, p: FactorProfile) {
  const y = r.toy - r.tor, toy = y + razaoVermelho(r.dlt, cvClasse(r), p) * y;
  const tog = toy + Math.max(r.moq, r.adu * r.cd, y * ltfDe(r.dlt, p));
  return { toy, tog, disparo: r.fl <= toy ? Math.round(tog - r.fl) : 0 };
}
/** Consumo por dia corrido: o real do consumo.xlsx; sem ele, a ADU da carteira. */
export function consumoDia(r: AppRow): { q: number; fonte: 'real' | 'adu' } {
  if (r.cm && r.cm[0] > 0) return { q: r.cm[0], fonte: 'real' };
  return { q: r.adu * (r.td === 'UTIL' ? 5 / 7 : 1), fonte: 'adu' };
}
export interface TransItem {
  r: AppRow; toy0: number; toy1: number;
  /** Disparo (quantidade) com os parâmetros de hoje e com a proposta. */
  d0: number; d1: number;
  /** O topo do amarelo desce. */
  cai: boolean;
  /** Dias corridos até o fluxo encostar no topo do amarelo, com hoje e com a proposta; 0 = já está nele ou abaixo. */
  dias0: number; dias1: number; fonte: 'real' | 'adu';
}
/** Momento zero: estoque e NIPs abertas iguais, só as camadas mudam. */
export function transicaoItem(r: AppRow, atual: FactorProfile, prop: FactorProfile): TransItem {
  const a = camadas(r, atual), b = camadas(r, prop), c = consumoDia(r);
  const dias = (toy: number) => (r.fl <= toy ? 0 : c.q > 0 ? (r.fl - toy) / c.q : Infinity);
  return { r, toy0: a.toy, toy1: b.toy, d0: a.disparo, d1: b.disparo, cai: b.toy < a.toy - 1e-9, dias0: dias(a.toy), dias1: dias(b.toy), fonte: c.fonte };
}
export interface Transicao {
  /** Disparo da primeira rodada, em R$: hoje, com a proposta, e quanto sobe e desce item a item. */
  d0: number; d1: number; mais: number; menos: number;
  /** Itens que disparam hoje, com a proposta, que passam a disparar e que deixam de disparar. */
  n0: number; n1: number; entram: number; saem: number;
  /** Itens cujo topo do amarelo desce. */
  caem: number;
  /** Dias até encostar no amarelo dos itens que descem e ficam acima dele, em ordem crescente: hoje e com a proposta. */
  dias0: number[]; dias1: number[]; semReal: number;
}
export function somaTransicao(l: TransItem[]): Transicao {
  const o: Transicao = { d0: 0, d1: 0, mais: 0, menos: 0, n0: 0, n1: 0, entram: 0, saem: 0, caem: 0, dias0: [], dias1: [], semReal: 0 };
  for (const x of l) {
    const p = x.r.pu > 0 ? x.r.pu : 0, d = (x.d1 - x.d0) * p;
    o.d0 += x.d0 * p; o.d1 += x.d1 * p; if (d > 0) o.mais += d; else o.menos -= d;
    if (x.d0 > 0) o.n0++; if (x.d1 > 0) o.n1++;
    if (x.d1 > 0 && !(x.d0 > 0)) o.entram++; if (x.d0 > 0 && !(x.d1 > 0)) o.saem++;
    if (x.cai) { o.caem++; if (x.dias1 > 0) { o.dias0.push(x.dias0); o.dias1.push(x.dias1); if (x.fonte === 'adu') o.semReal++; } }
  }
  const c = (a: number, b: number) => a - b; o.dias0.sort(c); o.dias1.sort(c);
  return o;
}
/** Junta a transição de vários planejadores. */
export function juntaTransicao(l: Transicao[]): Transicao {
  const o = somaTransicao([]), c = (a: number, b: number) => a - b;
  for (const t of l) {
    for (const k of ['d0', 'd1', 'mais', 'menos', 'n0', 'n1', 'entram', 'saem', 'caem', 'semReal'] as const) o[k] += t[k];
    o.dias0 = o.dias0.concat(t.dias0); o.dias1 = o.dias1.concat(t.dias1);
  }
  o.dias0.sort(c); o.dias1.sort(c);
  return o;
}
/** Valor que cobre a parcela p de uma lista já ordenada; null = lista vazia. */
export const quantil = (l: number[], p: number): number | null => (l.length ? l[Math.max(0, Math.ceil(p * l.length) - 1)] : null);
/** Itens do planejador na primeira rodada, com a proposta. */
export const transicaoDe = (g: GrupoCal): TransItem[] => g.rows.map((r) => transicaoItem(r, g.atual, aplicavel(g) ? g.prop! : g.atual));

const itemCal = (r: AppRow, nivel: number): ItemCal => {
  const p = r.pu > 0 ? r.pu : 0;
  return { y: (r.toy - r.tor) * p, g0: Math.max(r.moq, r.adu * r.cd) * p, dlt: r.dlt, cv: cvClasse(r), k: necessidade(r, nivel)?.k ?? null };
};

function situacao(av: Avaliacao, ap: Avaliacao | null, atinge: boolean, meta: number): SitCal {
  if (!ap || !av.medidos) return 'sem';
  if (av.prot + 1e-9 < meta) return !atinge && av.prot + FOLGA_PROT >= ap.prot ? 'item' : 'baixo';
  // Sem reais (itens sem custo) não há como falar em estoque a mais. A proposta só reduz se mantiver a meta.
  return atinge && ap.medio > 0 && av.medio > ap.medio * FOLGA_EST ? 'alto' : 'ok';
}

/** Calibra todos os grupos da rodada contra o cadastro atual de perfis. */
export function calibraGrupos(rows: AppRow[], cfg: Pick<Config, 'base' | 'matriz'>, meta: MetaCal): GrupoCal[] {
  const base = new Map(cfg.base.map((b) => [`${b.unidade}|${b.tipoMaterial}`, b]));
  const matriz = new Map(cfg.matriz.map((m) => [matrixKey(m.unidade, m.tipoMaterial, m.planejador), m]));
  const g = new Map<string, AppRow[]>(), ut = new Map<string, ItemCal[]>(), pt = new Map<string, ItemCal[]>();
  const cal = new Map<string, ItemCal>();
  const add = <T,>(m: Map<string, T[]>, k: string, x: T) => { const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); };
  for (const r of rows) {
    // Item com faixas próprias não segue o perfil do planejador.
    if (r.err || !(r.toy > r.tor) || r.po === 'item') continue;
    const i = itemCal(r, meta.nivel); cal.set(r.m, i);
    add(g, matrixKey(r.u, r.t, r.pl), r); add(ut, `${r.u}|${r.t}`, i); add(pt, r.t, i);
  }
  const med = (l: ItemCal[]) => l.reduce((n, i) => n + (i.k != null ? 1 : 0), 0);
  const out: GrupoCal[] = [];
  for (const [key, rs] of g) {
    const { u, t, pl } = rs[0];
    const atual = resolveProfile(u, t, pl, base, matriz)?.perfil;
    if (!atual) continue;
    const itens = rs.map((r) => cal.get(r.m)!);
    const [escala, fonte] = med(itens) >= MIN_ITENS ? ['planejador', itens] as const : med(ut.get(`${u}|${t}`)!) >= MIN_ITENS ? ['unidade', ut.get(`${u}|${t}`)!] as const : ['ponto', pt.get(t)!] as const;
    const p = med(itens) ? calibrar(fonte, atual, meta.itens, meta.escopo, itens.map((i) => i.dlt)) : null;
    const av = avaliar(itens, atual), ap = p && avaliar(itens, p.perfil);
    const atinge = !!ap && ap.prot + 1e-9 >= meta.itens;
    let adu = 0, cons = 0;
    for (const r of rs) if (r.cm && r.cm[0] > 0 && r.pu > 0) { adu += r.adu / (r.daf || 1) * r.pu; cons += r.cm[0] * (r.td === 'UTIL' ? 7 / 5 : 1) * r.pu; }
    const sit = situacao(av, ap, atinge, meta.itens);
    const novo: GrupoCal = {
      key, u, t, pl, rows: rs, atual, av, prop: p ? { ...p.perfil, amostras: atual.amostras } : null, ap, atinge, escala, sit,
      concentra: Math.max(av.cl.L, av.cl.M, av.cl.H) / rs.length, aduCons: cons > 0 ? adu / cons : null,
      estimados: rs.filter((r) => necessidade(r, meta.nivel)?.fonte === 'estimado').length,
      fisico: rs.reduce((a, r) => a + r.est * (r.pu > 0 ? r.pu : 0), 0),
      tr: somaTransicao([]),
    };
    novo.tr = somaTransicao(transicaoDe(novo));
    out.push(novo);
  }
  return out;
}

export interface ResumoCal { grupos: number; baixo: number; alto: number; item: number; ok: number; sem: number }
export const resumoCal = (l: GrupoCal[]): ResumoCal => {
  const o: ResumoCal = { grupos: l.length, baixo: 0, alto: 0, item: 0, ok: 0, sem: 0 };
  for (const x of l) o[x.sit]++;
  return o;
};

const FC: Array<Exclude<keyof FactorProfile, 'amostras'>> = ['dltLimInf', 'dltLimSup', 'dltS', 'dltM', 'dltL', 'varLimInf', 'varLimSup', 'varL', 'varM', 'varH'];
/** Matriz de perfis com a proposta aplicada aos planejadores escolhidos; os outros não mudam. */
export function aplicaProposta(matriz: MatrixProfile[], gs: GrupoCal[]): MatrixProfile[] {
  const novo = new Map(gs.filter((x) => x.prop).map((x) => [x.key, { unidade: x.u, tipoMaterial: x.t, planejador: x.pl, ...(x.atual.amostras != null ? { amostras: x.atual.amostras } : {}), ...Object.fromEntries(FC.map((f) => [f, x.prop![f]])) } as MatrixProfile]));
  const out = matriz.map((m) => { const k = matrixKey(m.unidade, m.tipoMaterial, m.planejador), n = novo.get(k); novo.delete(k); return n ? { ...m, ...n } : m; });
  return [...out, ...novo.values()];
}

/** Um item do grupo: necessidade, classe e vermelho (quantidade) com o parâmetro atual e com o proposto. */
export function itemDoGrupo(r: AppRow, g: GrupoCal, nivel: number) {
  const n = necessidade(r, nivel), y = r.toy - r.tor;
  const f = (p: FactorProfile) => razaoVermelho(r.dlt, cvClasse(r), p);
  const a = f(g.atual), p = g.prop ? f(g.prop) : null;
  return { r, k: n?.k ?? null, fonte: n?.fonte ?? null, y, ra: a * y, rp: p == null ? null : p * y, rn: n ? n.k * y : null,
    ca: classeVar(cvClasse(r), g.atual), cp: g.prop ? classeVar(cvClasse(r), g.prop) : null, okA: n ? a + 1e-9 >= n.k : null, okP: n && p != null ? p + 1e-9 >= n.k : null };
}
export type { Escopo };

/** Só há o que aplicar quando o parâmetro protege de menos ou guarda estoque demais. */
export const aplicavel = (g: GrupoCal) => !!g.prop && (g.sit === 'baixo' || g.sit === 'alto');

/** Quanto a proposta muda o estoque médio projetado, em R$; null = sem proposta a aplicar. */
export const difProposta = (g: GrupoCal) => (aplicavel(g) ? g.ap!.medio - g.av.medio : null);
/** Quanto a proposta dispara a mais (ou a menos) na primeira rodada, em R$; null = sem proposta a aplicar. */
export const difDisparo = (g: GrupoCal) => (aplicavel(g) ? g.tr.d1 - g.tr.d0 : null);
export type OrdemCal = 'dif' | 'disp' | 'fisico' | 'medio' | 'prot' | 'pl';
/** Ordena os planejadores; quem não tem proposta fica no fim quando a ordem é pela diferença. */
export function ordenaCal(l: GrupoCal[], k: OrdemCal, d: number): GrupoCal[] {
  const v = (g: GrupoCal) => (k === 'dif' ? difProposta(g) : k === 'disp' ? difDisparo(g) : k === 'fisico' ? g.fisico : k === 'medio' ? g.av.medio : k === 'prot' ? (g.av.medidos ? g.av.prot : null) : g.pl);
  return [...l].sort((a, b) => {
    const x = v(a), y = v(b);
    if (x == null || y == null) return x == null && y == null ? b.av.medio - a.av.medio : x == null ? 1 : -1;
    return (typeof x === 'number' ? x - (y as number) : x.localeCompare(String(y))) * d || b.av.medio - a.av.medio;
  });
}

export interface MudancaVar { comparados: number; subiram: number; desceram: number }
/** Itens que trocaram de classe de variabilidade desde a rodada anterior, com as faixas atuais. Só compara quando as duas rodadas calcularam pelo consumo. */
export function mudancaVar(rows: AppRow[], antes: Map<string, AppRow>, p: (r: AppRow) => FactorProfile | undefined): MudancaVar {
  const o: MudancaVar = { comparados: 0, subiram: 0, desceram: 0 }, ord = { L: 0, M: 1, H: 2 };
  for (const r of rows) {
    const a = antes.get(r.m), f = p(r);
    if (!a || !f || r.vo !== 'c' || a.vo !== 'c') continue;
    o.comparados++;
    const d = ord[classeVar(r.tx, f)] - ord[classeVar(a.tx, f)];
    if (d > 0) o.subiram++; else if (d < 0) o.desceram++;
  }
  return o;
}
/** Verificação guardada a cada carga ou recálculo. */
export interface VerificaCal extends ResumoCal { meta: MetaCal; ref?: string; mud?: MudancaVar }
export function verifica(rows: AppRow[], cfg: Pick<Config, 'base' | 'matriz' | 'calib'>, antes?: { ref: string; rows: AppRow[] } | null): VerificaCal {
  const meta = metaDe(cfg), gs = calibraGrupos(rows, cfg, meta);
  const out: VerificaCal = { ...resumoCal(gs), meta };
  if (antes?.rows.length) {
    const pf = new Map(gs.flatMap((g) => g.rows.map((r) => [r.m, g.atual] as const)));
    out.ref = antes.ref; out.mud = mudancaVar(rows, new Map(antes.rows.map((r) => [r.m, r])), (r) => pf.get(r.m));
  }
  return out;
}

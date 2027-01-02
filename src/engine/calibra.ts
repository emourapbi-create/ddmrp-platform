/**
 * Calibração dos parâmetros do buffer (Eduardo, 31/12/2026): encontra as faixas e os fatores que protegem o fluxo
 * com o menor estoque, por unidade × ponto de desacoplamento × planejador, e verifica a cada carga se os atuais servem.
 *
 * 1. Por item: quanto vermelho o consumo real exige, em múltiplos do amarelo (vermelho ÷ amarelo), para atender um
 *    percentual do consumo direto do estoque. Com o consumo diário, sai da repetição do dia a dia do buffer; sem ele,
 *    de uma estimativa pela média e pelo desvio.
 * 2. Por grupo: entre combinações de faixas e fatores dentro dos intervalos recomendados pelo método, a de menor
 *    estoque médio (vermelho + verde/2) que protege a parcela pedida dos itens.
 */
import type { FactorProfile } from './master';

/** Níveis de atendimento com necessidade guardada por item: parcela do consumo atendida direto do estoque. Entre eles, interpola. */
export const NIVEIS: readonly number[] = [0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 0.98, 0.99];
/** Maior vermelho ÷ amarelo testado; acima disso o item não se resolve com faixa de buffer. */
export const K_MAX = 8;
/** Mínimo de dias com consumo para o histórico valer. */
export const MIN_DIAS_CONSUMO = 5;
/** Intervalos recomendados (Orlicky, 3ª ed., Ptak e Smith, 2011, fig. 24-12 e 24-13). */
export const LTF_S = [0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1], LTF_M = [0.45, 0.5, 0.55, 0.6], LTF_L = [0.2, 0.25, 0.3, 0.35, 0.4];
export const VF_L = [0.2, 0.3, 0.4], VF_M = [0.45, 0.5, 0.6], VF_H = [0.6, 0.7, 0.8, 0.9, 1];

/** Consumo de um item para achar a necessidade: DLT em dias corridos; verde = maior entre lote mínimo e ciclo × ADU. */
export interface Consumo { media: number; desvio: number; dlt: number; verde: number }

/** Parcela do consumo atendida direto do estoque ao repetir o consumo diário com vermelho R, amarelo Y e verde G. */
export function atendimento(vals: number[], dlt: number, R: number, Y: number, G: number): number {
  const lt = Math.max(1, Math.round(dlt)), toy = R + Y, tog = toy + G;
  const cheg = new Float64Array(vals.length + lt + 1);
  // Parte do ponto médio: estoque = vermelho + verde/2 e o amarelo já pedido, chegando por igual ao longo do prazo.
  let est = R + G / 2, ped = Y, tot = 0, ok = 0;
  for (let d = 0; d < Math.min(lt, vals.length); d++) cheg[d] += Y / lt;
  for (let d = 0; d < vals.length; d++) {
    est += cheg[d]; ped -= cheg[d];
    const q = vals[d];
    if (q > 0) { tot += q; ok += Math.min(q, Math.max(0, est)); est -= q; }
    const fl = est + ped;
    if (fl <= toy && tog > fl) { cheg[d + lt] += tog - fl; ped += tog - fl; }
  }
  return tot > 0 ? ok / tot : 1;
}

/** Menor vermelho ÷ amarelo que alcança cada nível, repetindo o consumo diário. */
export function necessidadeDiaria(vals: number[], dlt: number, verde: number): number[] {
  const media = vals.reduce((a, b) => a + b, 0) / (vals.length || 1), Y = media * dlt;
  if (!(Y > 0)) return NIVEIS.map(() => 0);
  let piso = 0;
  return NIVEIS.map((p) => {
    if (atendimento(vals, dlt, piso * Y, Y, verde) >= p) return piso;
    let lo = piso, hi = K_MAX;
    if (atendimento(vals, dlt, hi * Y, Y, verde) < p) return (piso = K_MAX);
    for (let i = 0; i < 11; i++) { const x = (lo + hi) / 2; if (atendimento(vals, dlt, x * Y, Y, verde) >= p) hi = x; else lo = x; }
    return (piso = hi);
  });
}

const phi = (x: number) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
function Phi(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const p = phi(x) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}
/** Estimativa só com média e desvio diários (consumo diário não guardado): falta esperada por ciclo na curva normal. */
export function necessidadeEstimada(c: Consumo, niveis: readonly number[] = NIVEIS): number[] {
  const Y = c.media * c.dlt, sL = c.desvio * Math.sqrt(c.dlt);
  if (!(Y > 0)) return niveis.map(() => 0);
  // O fluxo passa do topo do amarelo aos saltos: em média, quanto ele já caiu quando a ordem sai.
  const salto = (c.desvio ** 2 + c.media ** 2) / (2 * c.media), Q = c.verde + salto;
  return niveis.map((p) => {
    if (!(sL > 0)) return Math.min(K_MAX, salto / Y);
    const alvo = (1 - p) * Q / sL;
    let lo = -8, hi = 8;
    for (let i = 0; i < 40; i++) { const z = (lo + hi) / 2; if (phi(z) - z * (1 - Phi(z)) > alvo) lo = z; else hi = z; }
    return Math.min(K_MAX, Math.max(0, (salto + lo * sL) / Y));
  });
}

/** Necessidade num nível qualquer, entre os níveis guardados: linha reta entre os vizinhos, que erra para mais quando a curva sobe cada vez mais rápido. */
export function noNivel(ks: readonly number[], nivel: number): number {
  const p = Math.min(NIVEIS[NIVEIS.length - 1], Math.max(NIVEIS[0], nivel));
  const j = NIVEIS.findIndex((n) => n >= p - 1e-9);
  if (j === 0 || Math.abs(NIVEIS[j] - p) < 1e-9) return ks[j];
  return ks[j - 1] + (ks[j] - ks[j - 1]) * (p - NIVEIS[j - 1]) / (NIVEIS[j] - NIVEIS[j - 1]);
}

/** Item para calibrar, em R$: amarelo, verde sem o critério de lead time, DLT, taxa de variabilidade (NaN = fator neutro, sempre na faixa média) e necessidade (null = sem histórico). */
export interface ItemCal { y: number; g0: number; dlt: number; cv: number; k: number | null }
export interface Avaliacao { itens: number; medidos: number; protegidos: number; prot: number; vermelho: number; medio: number; tog: number; cl: { L: number; M: number; H: number } }

export const classeVar = (cv: number, p: FactorProfile): 'L' | 'M' | 'H' => (cv < p.varLimInf ? 'L' : cv > p.varLimSup ? 'H' : 'M');
export const ltfDe = (dlt: number, p: FactorProfile) => (dlt <= p.dltLimInf ? p.dltS : dlt > p.dltLimSup ? p.dltL : p.dltM);
export const vfDe = (cv: number, p: FactorProfile) => { const c = classeVar(cv, p); return c === 'L' ? p.varL : c === 'H' ? p.varH : p.varM; };
/** Vermelho ÷ amarelo que o perfil dá ao item. */
export const razaoVermelho = (dlt: number, cv: number, p: FactorProfile) => ltfDe(dlt, p) * (1 + vfDe(cv, p));
const EPS = 1e-9;

export function avaliar(itens: ItemCal[], p: FactorProfile): Avaliacao {
  const a: Avaliacao = { itens: itens.length, medidos: 0, protegidos: 0, prot: 0, vermelho: 0, medio: 0, tog: 0, cl: { L: 0, M: 0, H: 0 } };
  for (const i of itens) {
    const f = razaoVermelho(i.dlt, i.cv, p), r = i.y * f, g = Math.max(i.g0, i.y * ltfDe(i.dlt, p));
    a.vermelho += r; a.medio += r + g / 2; a.tog += r + i.y + g; a.cl[classeVar(i.cv, p)]++;
    if (i.k != null) { a.medidos++; if (f + EPS >= i.k) a.protegidos++; }
  }
  a.prot = a.medidos ? a.protegidos / a.medidos : 0;
  return a;
}

const quantil = (s: number[], q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
const pares = (vs: number[]) => { const u = [...new Set(vs)].sort((a, b) => a - b); return u.flatMap((a, i) => u.slice(i).map((b) => [a, b] as [number, number])); };

const limita = (v: number, g: number[]) => Math.min(g[g.length - 1], Math.max(g[0], v));
/**
 * Classe sem nenhum item não pesa na busca, e sairia com o menor fator: um item novo nela ficaria desprotegido.
 * Nela fica o fator atual, trazido para dentro do intervalo do método. A faixa média vazia se abre até o primeiro item longo.
 */
function completa(p: FactorProfile, itens: ItemCal[], atual: FactorProfile, escopo: Escopo): FactorProfile {
  const o = { ...p }, tem = (f: (i: ItemCal) => boolean) => itens.some(f);
  if (escopo === 'tudo') {
    if (!tem((i) => i.dlt <= p.dltLimInf)) o.dltS = limita(atual.dltS, LTF_S);
    if (!tem((i) => i.dlt > p.dltLimSup)) o.dltL = limita(atual.dltL, LTF_L);
    if (!tem((i) => i.dlt > p.dltLimInf && i.dlt <= p.dltLimSup)) {
      o.dltM = limita(atual.dltM, LTF_M);
      const longos = itens.filter((i) => i.dlt > p.dltLimSup).map((i) => i.dlt);
      if (longos.length) o.dltLimSup = Math.max(p.dltLimSup, Math.ceil(Math.min(...longos)) - 1);
    }
  }
  const cl = new Set(itens.map((i) => classeVar(i.cv, p)));
  if (!cl.has('L')) o.varL = limita(atual.varL, VF_L);
  if (!cl.has('M')) o.varM = limita(atual.varM, VF_M);
  if (!cl.has('H')) o.varH = limita(atual.varH, VF_H);
  return o;
}

/** Parcela mínima dos itens em cada faixa de lead time da proposta, quando os DLTs permitem. */
export const MIN_FAIXA = 0.05;
/** Dá para três faixas quando há três DLTs diferentes e o maior é ao menos o dobro do menor. */
export const tresFaixas = (dlts: number[]) => new Set(dlts).size >= 3 && Math.max(...dlts) >= 2 * Math.min(...dlts);
/**
 * Pares de cortes de DLT para testar (Eduardo, 01/01/2027): a proposta sempre tem curto, médio e longo com itens, com
 * ao menos 5% dos itens em cada faixa, ou um item, se os DLTs não deixarem.
 * Com DLTs iguais ou próximos (ex.: 101, 102 e 121 dias), separar em três chamaria de curto um prazo longo e dobraria
 * o vermelho sem razão. Aí a busca usa uma, duas ou três faixas, sem pular do curto para o longo.
 */
export function cortesDlt(dlts: number[], extra?: [number, number]): Array<[number, number]> {
  const s = [...dlts].sort((a, b) => a - b), v = [...new Set(s)], n = s.length;
  const max = Math.ceil(v[v.length - 1]), antes = Math.ceil(v[0]) - 1, meio = Math.floor(antes / 2) || antes;
  const entre = v.slice(0, -1).map((x, i) => (Math.ceil(x) < v[i + 1] ? Math.ceil(x) : x));
  // Poucos DLTs: todos os cortes. Muitos: os que separam parcelas dos itens, mais o primeiro e o último.
  const cs = entre.length <= 6 ? entre : [...new Set([entre[0], ...[0.2, 0.35, 0.5, 0.65, 0.8].map((q) => entre[Math.min(entre.length - 1, v.indexOf(quantil(s, q)))]), entre[entre.length - 1]])].sort((a, b) => a - b);
  const todos = cs.flatMap((a, i) => cs.slice(i + 1).map((b) => [a, b] as [number, number]));
  if (extra) todos.push(extra);
  const conta = ([a, b]: [number, number]) => { const c = s.filter((x) => x <= a).length, l = s.filter((x) => x > b).length; return [c, n - c - l, l]; };
  if (!tresFaixas(dlts)) {
    todos.push([max, max + 1], ...cs.map((c) => [c, max] as [number, number]));
    if (antes >= 1) todos.push([antes, max], [meio, antes], ...cs.map((c) => [antes, c] as [number, number]));
    return todos.filter((p) => { const [c, m, l] = conta(p); return m > 0 || !c || !l; });
  }
  const bons = todos.filter((p) => Math.min(...conta(p)) >= Math.ceil(MIN_FAIXA * n));
  return bons.length ? bons : todos.filter((p) => Math.min(...conta(p)) >= 1);
}

export type Escopo = 'var' | 'tudo';
export interface Proposta { perfil: FactorProfile; atinge: boolean }

/**
 * Faixas e fatores com o menor estoque médio que protegem a parcela `meta` dos itens com histórico.
 * Se nenhuma combinação chega à meta, devolve a de maior proteção (e, entre as próximas dela, a de menor estoque).
 * escopo 'var' mexe só na variabilidade; 'tudo' também nas faixas e fatores de lead time.
 */
export function calibrar(itens: ItemCal[], atual: FactorProfile, meta: number, escopo: Escopo, dltsDoGrupo: number[] = []): Proposta | null {
  const med = itens.filter((i) => i.k != null);
  if (!med.length) return null;
  const cvs = (med.some((i) => i.cv >= 0) ? med.map((i) => i.cv).filter((x) => x >= 0) : [0]).sort((a, b) => a - b);
  const vPares = pares([0.2, 0.35, 0.5, 0.65, 0.8].map((q) => Math.round(quantil(cvs, q) * 20) / 20)).filter(([a, b]) => b > a);
  vPares.push([atual.varLimInf, atual.varLimSup]);
  // As três faixas valem para os itens do próprio planejador; se os DLTs dele não permitem três, para os itens que o calibram.
  const base = tresFaixas(dltsDoGrupo) ? dltsDoGrupo : itens.map((i) => i.dlt);
  const dPares: Array<[number, number]> = escopo === 'var' ? [[atual.dltLimInf, atual.dltLimSup]] : cortesDlt(base, [atual.dltLimInf, atual.dltLimSup]);
  const LT = escopo === 'var' ? [[atual.dltS], [atual.dltM], [atual.dltL]] : [LTF_S, LTF_M, LTF_L];
  const VF = [VF_L, VF_M, VF_H];
  type Cand = { p: FactorProfile; custo: number; n: number };
  let ok: Cand | null = null, melhor: Cand[] = [], nMax = -1;
  const alvo = Math.ceil(meta * med.length - EPS), folga = Math.max(1, Math.round(0.01 * med.length));
  for (const [d0, d1] of dPares) {
    const lc = itens.map((i) => (i.dlt <= d0 ? 0 : i.dlt > d1 ? 2 : 1));
    for (const [v0, v1] of vPares) {
      // Soma por classe de lead time × fator × classe de variabilidade × fator: as combinações saem só de somas.
      const custo = LT.map((ls) => ls.map(() => VF.map((vs) => vs.map(() => 0)))), prot = LT.map((ls) => ls.map(() => VF.map((vs) => vs.map(() => 0))));
      itens.forEach((it, ix) => {
        const l = lc[ix], c = it.cv < v0 ? 0 : it.cv > v1 ? 2 : 1;
        for (let a = 0; a < LT[l].length; a++) {
          const ltf = LT[l][a], g = Math.max(it.g0, it.y * ltf) / 2;
          for (let b = 0; b < VF[c].length; b++) {
            const f = ltf * (1 + VF[c][b]);
            custo[l][a][c][b] += it.y * f + g;
            if (it.k != null && f + EPS >= it.k) prot[l][a][c][b]++;
          }
        }
      });
      for (let x = 0; x < VF_L.length; x++) for (let y = 0; y < VF_M.length; y++) for (let z = 0; z < VF_H.length; z++) {
        const s = LT.map((ls, l) => ls.map((_, a) => [custo[l][a][0][x] + custo[l][a][1][y] + custo[l][a][2][z], prot[l][a][0][x] + prot[l][a][1][y] + prot[l][a][2][z]]));
        for (let i = 0; i < LT[0].length; i++) for (let j = 0; j < LT[1].length; j++) for (let k = 0; k < LT[2].length; k++) {
          const cu = s[0][i][0] + s[1][j][0] + s[2][k][0], n = s[0][i][1] + s[1][j][1] + s[2][k][1];
          const serve = n >= alvo;
          if (serve ? ok && cu >= ok.custo - EPS : ok || n < nMax - folga) continue;
          const cand: Cand = { custo: cu, n, p: { dltLimInf: d0, dltLimSup: d1, dltS: LT[0][i], dltM: LT[1][j], dltL: LT[2][k], varLimInf: v0, varLimSup: v1, varL: VF_L[x], varM: VF_M[y], varH: VF_H[z] } };
          if (serve) { ok = cand; continue; }
          if (n > nMax) { nMax = n; melhor = melhor.filter((m) => m.n >= nMax - folga); }
          const dom = melhor.findIndex((m) => m.n === n);
          if (dom < 0) melhor.push(cand); else if (cu < melhor[dom].custo) melhor[dom] = cand;
        }
      }
    }
  }
  if (ok) return { perfil: completa(ok.p, itens, atual, escopo), atinge: true };
  melhor.sort((a, b) => a.custo - b.custo);
  return melhor.length ? { perfil: completa(melhor[0].p, itens, atual, escopo), atinge: false } : null;
}

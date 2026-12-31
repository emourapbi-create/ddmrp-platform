/**
 * Composição do verde: o que define a zona verde de cada item (lote mínimo, ciclo desejado ou lead time) e
 * quanto do TOG em uso existe só por causa do lote ou do ciclo.
 * TOG ideal = vermelho + amarelo + verde pelo lead time (ADU × DLT × fator de lead time), sem lote e sem ciclo.
 * Puro: sem DOM e sem banco.
 */
import type { AppRow, ItemEdit } from './model';

export type Origem = 'lote' | 'ciclo' | 'lt';
/** Lote mínimo e ciclo desejado em teste para um item; ausente = o valor da rodada. */
export interface Sim { moq?: number; cd?: number }

/** Verde por critério, TOG em uso, ideal e com os parâmetros em teste. Quantidades na UMB do item. */
export interface Verde {
  lote: number; ciclo: number; lt: number;
  origem: Origem; g: number; tog: number; ideal: number;
  /** TOG em uso − TOG ideal (nunca negativo) e o mesmo em % do ideal. */
  dif: number; pct: number;
  sim: { origem: Origem; g: number; tog: number; dif: number; disparo: number } | null;
}

/** Folga de comparação: a rodada guarda as camadas com 2 casas. */
const tol = (x: number) => 0.02 + Math.abs(x) * 1e-4;
const origemDe = (g: number, lote: number, ciclo: number, lt: number): Origem =>
  g <= lt + tol(lt) ? 'lt' : Math.abs(g - lote) <= Math.abs(g - ciclo) ? 'lote' : 'ciclo';

/** null = item sem buffer (erro no cálculo, sem demanda ou TOG zero). */
export function verde(r: AppRow, s?: Sim): Verde | null {
  if (r.err || !(r.tog > 0) || !(r.toy > r.tor)) return null;
  const y = r.toy - r.tor;
  // O ADU da rodada tem 2 casas; o amarelo (ADU × DLT) dá mais precisão para itens de consumo baixo.
  const adu = r.dlt >= 1 ? y / r.dlt : r.adu;
  const fator = (r.lms === 'S' ? r.pf[2] : r.lms === 'L' ? r.pf[4] : r.pf[3]) ?? 0;
  const g = r.tog - r.toy, lote = r.moq || 0, ciclo = adu * (r.cd || 0), ltc = y * fator;
  const origem = origemDe(g, lote, ciclo, ltc);
  const lt = origem === 'lt' ? g : ltc;
  const ideal = r.toy + lt, dif = Math.max(0, r.tog - ideal);
  let sim: Verde['sim'] = null;
  if (s && (s.moq != null || s.cd != null)) {
    const l2 = s.moq ?? lote, c2 = s.cd != null ? adu * s.cd : ciclo;
    const g2 = Math.max(l2, c2, lt), tog = r.toy + g2;
    sim = { origem: origemDe(g2, l2, c2, lt), g: g2, tog, dif: Math.max(0, tog - ideal), disparo: r.fl <= r.toy ? Math.max(0, Math.round(tog - r.fl)) : 0 };
  }
  return { lote, ciclo, lt, origem, g, tog: r.tog, ideal, dif, pct: ideal > 0 ? dif / ideal : 0, sim };
}

/** Totais a custo standard de um conjunto. Itens sem custo ou sem buffer só entram nas contagens. */
export interface TotVerde {
  n: number; semBuffer: number; semCusto: number; cons: number;
  tog: number; ideal: number; dif: number; nDif: number;
  porOrigem: Record<Origem, { n: number; dif: number }>;
  /** Com os valores em teste: TOG total, quanto sobra acima do ideal e itens em teste. */
  simTog: number; simDif: number; nSim: number; disparo: number; simDisparo: number;
}
export function totVerde(rows: AppRow[], sims?: Map<string, Sim>): TotVerde {
  const t: TotVerde = {
    n: 0, semBuffer: 0, semCusto: 0, cons: 0, tog: 0, ideal: 0, dif: 0, nDif: 0,
    porOrigem: { lote: { n: 0, dif: 0 }, ciclo: { n: 0, dif: 0 }, lt: { n: 0, dif: 0 } },
    simTog: 0, simDif: 0, nSim: 0, disparo: 0, simDisparo: 0,
  };
  for (const r of rows) {
    const v = verde(r, sims?.get(r.m));
    if (!v) { t.semBuffer++; continue; }
    const p = r.pu > 0 ? r.pu : 0;
    t.n++; if (!p) t.semCusto++;
    t.cons += r.adu * p; t.tog += v.tog * p; t.ideal += v.ideal * p; t.dif += v.dif * p;
    if (v.dif > 0) t.nDif++;
    t.porOrigem[v.origem].n++; t.porOrigem[v.origem].dif += v.dif * p;
    const disp = r.sug * p;
    t.disparo += disp;
    if (v.sim) { t.nSim++; t.simTog += v.sim.tog * p; t.simDif += v.sim.dif * p; t.simDisparo += v.sim.disparo * p; }
    else { t.simTog += v.tog * p; t.simDif += v.dif * p; t.simDisparo += disp; }
  }
  return t;
}

/** Número digitado em pt-BR: vírgula decimal e ponto de milhar ("1.500" = 1500; "1.5" = 1,5). NaN se inválido ou negativo. */
export function lerNumero(s: string): number {
  const x = s.trim(); if (!x) return NaN;
  const n = Number(x.includes(',') ? x.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(x) ? x.replace(/\./g, '') : x);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

/** Aplica um campo em teste; voltar ao valor da rodada tira o campo, e sem campos o item sai do teste. */
export function comSim(sims: Map<string, Sim>, r: AppRow, k: keyof Sim, v: number): Map<string, Sim> {
  const out = new Map(sims); const s: Sim = { ...out.get(r.m) };
  if (Number.isNaN(v) || Math.abs(v - (r[k] || 0)) < 1e-9) delete s[k]; else s[k] = v;
  if (s.moq == null && s.cd == null) out.delete(r.m); else out.set(r.m, s);
  return out;
}

/** Cadastro do item com os valores em teste, preservando o que já estava alterado na ficha. */
export function editDeSim(m: string, s: Sim, cur: ItemEdit | undefined, by: string, at: string): ItemEdit {
  return { ...(cur ?? {}), ...(s.moq != null ? { moq: s.moq } : {}), ...(s.cd != null ? { cicloDesejado: s.cd } : {}), m, by, at };
}

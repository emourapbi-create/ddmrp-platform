/**
 * Processo de planejamento e pendências da carga.
 *
 * Processo (um por data de referência): a carga do dia gera a BASE (dados dos relatórios, sem parâmetros), guardada no banco.
 * Sobre a mesma base o PCP recalcula com os parâmetros atuais (cadastros, perfis, DAF, ADU fixa, ficha dos itens) quantas vezes
 * quiser e salva VERSÕES (parâmetros usados + resultado compacto), que podem ser comparadas. A versão FINAL vira a rodada publicada
 * para os planejadores.
 *
 * Pendências: cada carga grava o log de inconsistências; cada linha vira uma pendência por item e tipo, que o planejador acompanha
 * (aberta, em andamento, resolvida). Some da carga = resolvida automaticamente; volta = reaberta.
 */
import type { AppRow, AjusteCad, Config, ItemEdit, Zona } from './model';
import type { VerificaCal } from './calibra';
import type { Inconsistencia } from '../pipeline/regras';

export interface VerKpi {
  itens: number; tog: number; medio: number; est: number; adu: number;
  disparos: number; qDisparo: number; vDisparo: number;
  z: Record<Zona, number>; hml: Record<'L' | 'M' | 'H', number>;
}
export interface VerMeta { n: number; nome: string; at: string; by: string; kpi: VerKpi; obs?: string }
export interface ProcMeta {
  id: string; hoje: string; at: string; by: string;
  /** Itens na base e blocos da base / do retrato do cadastro de parâmetros. */
  n: number; chunks: number; ajChunks: number;
  estado: 'aberto' | 'final'; final?: number; finalAt?: string; finalBy?: string;
  versoes: VerMeta[];
  /** Resumo do log de inconsistências da carga, por tipo. */
  log?: Record<string, number>;
  /** Verificação dos parâmetros por planejador na versão mais recente. */
  calib?: VerificaCal;
}
/** Parâmetros de uma versão: cadastros e fichas dos itens como estavam, e o que mudou no cadastro de parâmetros em relação ao retrato do processo. */
export interface VerParams {
  cfg: Omit<Config, 'grupos' | 'limites' | 'calib'>;
  itens: ItemEdit[];
  ajMud: AjusteCad[]; ajRem: string[];
}

const zz = (): Record<Zona, number> => ({ VERMELHO: 0, AMARELO: 0, VERDE: 0, EXCESSO: 0 });
export function verKpi(rows: AppRow[]): VerKpi {
  const k: VerKpi = { itens: 0, tog: 0, medio: 0, est: 0, adu: 0, disparos: 0, qDisparo: 0, vDisparo: 0, z: zz(), hml: { L: 0, M: 0, H: 0 } };
  for (const r of rows) {
    if (r.err) continue;
    k.itens++;
    const p = r.pu > 0 ? r.pu : 0;
    k.tog += r.tog * p; k.medio += (r.tor + (r.tog - r.toy) / 2) * p; k.est += r.est * p; k.adu += r.adu * p;
    if (r.sug > 0) { k.disparos++; k.qDisparo += r.sug; k.vDisparo += r.sug * p; }
    if (r.z) k.z[r.z]++;
    if (r.hml === 'L' || r.hml === 'M' || r.hml === 'H') k.hml[r.hml]++;
  }
  return k;
}

/** Resultado compacto por item: [m, tor, toy, tog, disparo, zona (0-3), adu, hml, custo, dlt, fl]. */
export type Res = [string, number, number, number, number, number, number, string, number, number, number];
const ZI: Zona[] = ['VERMELHO', 'AMARELO', 'VERDE', 'EXCESSO'];
export const toRes = (rows: AppRow[]): Res[] => rows.filter((r) => !r.err).map((r) => [r.m, r.tor, r.toy, r.tog, r.sug, r.z ? ZI.indexOf(r.z) : -1, r.adu, r.hml, r.pu, r.dlt, r.fl]);
export const zonaRes = (x: Res): Zona | '' => ZI[x[5]] ?? '';

/** Parâmetros atuais de uma versão, contra o retrato do cadastro de parâmetros tirado na carga do processo. */
export function verParams(cfg: Config, itens: ItemEdit[], ajAtual: AjusteCad[], ajRetrato: AjusteCad[]): VerParams {
  const old = new Map(ajRetrato.map((a) => [a.m, JSON.stringify(a)]));
  const now = new Set(ajAtual.map((a) => a.m));
  return {
    cfg: { base: cfg.base, matriz: cfg.matriz, daf: cfg.daf, calendario: cfg.calendario, adufixa: cfg.adufixa ?? [] },
    itens,
    ajMud: ajAtual.filter((a) => old.get(a.m) !== JSON.stringify(a)),
    ajRem: ajRetrato.filter((a) => !now.has(a.m)).map((a) => a.m),
  };
}
/** Cadastro de parâmetros de uma versão: retrato do processo com as mudanças da versão. */
export function ajDaVersao(retrato: AjusteCad[], p: VerParams): AjusteCad[] {
  const rem = new Set(p.ajRem), mud = new Map(p.ajMud.map((a) => [a.m, a]));
  const out = retrato.filter((a) => !rem.has(a.m)).map((a) => mud.get(a.m) ?? a);
  const tem = new Set(out.map((a) => a.m));
  for (const a of p.ajMud) if (!tem.has(a.m)) out.push(a);
  return out;
}

/** O que mudou nos parâmetros entre duas versões, em linhas legíveis. */
export function difParams(a: VerParams, b: VerParams): string[] {
  const out: string[] = [];
  const cmp = (nome: string, x: unknown, y: unknown) => { if (JSON.stringify(x) !== JSON.stringify(y)) out.push(nome); };
  cmp('Perfis de buffer por unidade', a.cfg.base, b.cfg.base);
  cmp('Perfis por unidade × desacoplamento × planejador', a.cfg.matriz, b.cfg.matriz);
  cmp('DAF', a.cfg.daf, b.cfg.daf);
  cmp('ADU fixa', a.cfg.adufixa, b.cfg.adufixa);
  cmp('Calendário', a.cfg.calendario, b.cfg.calendario);
  const ia = new Map(a.itens.map(({ by: _b, at: _t, ...x }) => [x.m, JSON.stringify(x)])), ib = new Map(b.itens.map(({ by: _b, at: _t, ...x }) => [x.m, JSON.stringify(x)]));
  const fichas = [...new Set([...ia.keys(), ...ib.keys()])].filter((m) => ia.get(m) !== ib.get(m)).length;
  if (fichas) out.push(`Ficha de ${fichas} ${fichas === 1 ? 'item' : 'itens'}`);
  const pa = new Map(a.ajMud.map((x) => [x.m, JSON.stringify(x)])), pb = new Map(b.ajMud.map((x) => [x.m, JSON.stringify(x)]));
  const params = new Set([...[...new Set([...pa.keys(), ...pb.keys()])].filter((m) => pa.get(m) !== pb.get(m)), ...a.ajRem.filter((m) => !b.ajRem.includes(m)), ...b.ajRem.filter((m) => !a.ajRem.includes(m))]).size;
  if (params) out.push(`Parâmetros de ${params} ${params === 1 ? 'item' : 'itens'} no cadastro`);
  return out;
}

/* ---------------- pendências ---------------- */

export type PendSit = 'aberta' | 'andamento' | 'resolvida';
export interface Pend {
  id: string; tipo: string; m: string; det?: string; u?: string; pl?: string;
  /** Primeira e última carga em que apareceu (AAAA-MM-DD) e quantas cargas. */
  first: string; last: string; vezes: number;
  st: PendSit;
  /** Resolvida porque não apareceu mais na carga (auto) ou reaberta porque voltou. */
  auto?: boolean; reab?: boolean;
  obs?: string; by?: string; at?: string;
}
export const pendId = (tipo: string, m: string) => `${tipo}__${m.replace(/[^A-Za-z0-9_\-.~:@+]/g, '_') || '_'}`;

/**
 * Junta o log de uma carga às pendências existentes. Devolve só as que mudaram.
 * Nova = aberta; já existente = atualiza última carga (e reabre se estava resolvida);
 * aberta/em andamento que não veio nesta carga = resolvida automaticamente.
 */
export function mergePend(atuais: Pend[], log: Array<Inconsistencia & { u?: string; pl?: string }>, dia: string, by: string): Pend[] {
  const cur = new Map(atuais.map((p) => [p.id, p]));
  const vistos = new Set<string>();
  const out: Pend[] = [];
  const at = new Date().toISOString();
  for (const x of log) {
    const id = pendId(x.tipo, x.material);
    if (vistos.has(id)) continue;
    vistos.add(id);
    const o = cur.get(id);
    const base = { ...(x.detalhe ? { det: x.detalhe } : {}), ...(x.u ? { u: x.u } : {}), ...(x.pl ? { pl: x.pl } : {}) };
    if (!o) { out.push({ id, tipo: x.tipo, m: x.material, ...base, first: dia, last: dia, vezes: 1, st: 'aberta' }); continue; }
    if (o.last === dia && o.st !== 'resolvida') continue;
    const reabre = o.st === 'resolvida';
    const { auto: _a, ...resto } = o;
    out.push({ ...resto, ...base, last: dia, vezes: (o.vezes ?? 1) + (o.last === dia ? 0 : 1), ...(reabre ? { st: 'aberta' as const, reab: true, at, by } : {}) });
  }
  for (const o of atuais) {
    if (vistos.has(o.id) || o.st === 'resolvida' || o.last >= dia) continue;
    out.push({ ...o, st: 'resolvida', auto: true, at, by, obs: o.obs ? o.obs : `Não apareceu na carga de ${dia.slice(8, 10)}/${dia.slice(5, 7)}.` });
  }
  return out;
}

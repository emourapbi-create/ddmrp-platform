/**
 * Base histórica item a item, para os gráficos do Dashboard de análises.
 * Cada rodada publicada guarda uma versão compacta das linhas (hist/{dia}/itens/{n}); se faltar, é reconstruída da rodada.
 */
import type { AppRow } from './model';

/** [material, unidade, desacoplamento, planejador, TOR, TOY, TOG, estoque, NIPs, custo, ADU, disparo, erro 0/1] */
export type HistRow = [string, string, string, string, number, number, number, number, number, number, number, number, number];
export const HR = { m: 0, u: 1, t: 2, pl: 3, tor: 4, toy: 5, tog: 6, est: 7, ab: 8, pu: 9, adu: 10, sug: 11, err: 12 } as const;

const r3 = (x: number) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : 0);
export const toHist = (r: AppRow): HistRow => [r.m, r.u, r.t, r.pl, r3(r.tor), r3(r.toy), r3(r.tog), r3(r.est), r3(r.ab), r3(r.pu), r3(r.adu), r3(r.sug), r.err ? 1 : 0];

export interface Dia { id: string; rows: HistRow[] }
export type Passa = (x: { u: string; t: string; pl: string }) => boolean;

/** Camadas do buffer e posição (estoque + NIPs) em valor, por dia, dos itens com buffer que passam no filtro. */
export interface PontoBuffer { id: string; tor: number; toy: number; tog: number; pos: number; est: number; nip: number; n: number; semCusto: number }
export function serieBuffer(dias: Dia[], passa: Passa): PontoBuffer[] {
  return dias.map(({ id, rows }) => {
    const p: PontoBuffer = { id, tor: 0, toy: 0, tog: 0, pos: 0, est: 0, nip: 0, n: 0, semCusto: 0 };
    for (const x of rows) {
      if (x[HR.err] || !(x[HR.tog] > 0) || !passa({ u: x[HR.u], t: x[HR.t], pl: x[HR.pl] })) continue;
      p.n++;
      const c = x[HR.pu] > 0 ? x[HR.pu] : 0;
      if (!c) { p.semCusto++; continue; }
      p.tor += x[HR.tor] * c; p.toy += x[HR.toy] * c; p.tog += x[HR.tog] * c;
      p.est += Math.max(0, x[HR.est]) * c; p.nip += x[HR.ab] * c;
    }
    p.pos = p.est + p.nip;
    return p;
  });
}

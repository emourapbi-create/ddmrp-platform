/**
 * Base histórica item a item, para os gráficos do Dashboard de análises.
 * Cada rodada publicada guarda uma versão compacta das linhas (hist/{dia}/itens/{n}); se faltar, é reconstruída da rodada.
 */
import type { AppRow } from './model';

/** [material, unidade, desacoplamento, planejador, TOR, TOY, TOG, estoque, NIPs, custo, ADU, disparo, erro 0/1, saldo OPs, saldo OCs] (−1 = sem relatório de ordens) */
export type HistRow = [string, string, string, string, number, number, number, number, number, number, number, number, number, number, number];
export const HR = { m: 0, u: 1, t: 2, pl: 3, tor: 4, toy: 5, tog: 6, est: 7, ab: 8, pu: 9, adu: 10, sug: 11, err: 12, op: 13, oc: 14 } as const;
/** Versão do formato guardado; mudou = reconstrói da rodada. */
export const HIST_V = 2;

const r3 = (x: number) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : 0);
export const toHist = (r: AppRow): HistRow => [r.m, r.u, r.t, r.pl, r3(r.tor), r3(r.toy), r3(r.tog), r3(r.est), r3(r.ab), r3(r.pu), r3(r.adu), r3(r.sug), r.err ? 1 : 0, r.op == null ? -1 : r3(r.op), r.oc == null ? -1 : r3(r.oc)];

export interface Dia { id: string; rows: HistRow[] }
export type Passa = (x: { u: string; t: string; pl: string }) => boolean;

/**
 * Camadas do buffer em valor por dia, contra uma posição: estoque + NIPs (planejamento) ou estoque + ordens abertas OP + OC (aderência).
 * Só itens com buffer no filtro; sem custo ficam fora dos valores. Na aderência, itens sem relatório de ordens no dia ficam fora da posição e do buffer.
 */
export interface PontoBuffer { id: string; tor: number; toy: number; tog: number; pos: number | null; est: number; comp: number; n: number; semCusto: number; semOrdens: number }
export function serieBuffer(dias: Dia[], passa: Passa, contra: 'nip' | 'ordens' = 'nip'): PontoBuffer[] {
  return dias.map(({ id, rows }) => {
    const p: PontoBuffer = { id, tor: 0, toy: 0, tog: 0, pos: 0, est: 0, comp: 0, n: 0, semCusto: 0, semOrdens: 0 };
    let comOrd = 0;
    for (const x of rows) {
      if (x[HR.err] || !(x[HR.tog] > 0) || !passa({ u: x[HR.u], t: x[HR.t], pl: x[HR.pl] })) continue;
      p.n++;
      const c = x[HR.pu] > 0 ? x[HR.pu] : 0;
      if (!c) { p.semCusto++; continue; }
      let comp = x[HR.ab];
      if (contra === 'ordens') {
        const op = x[HR.op] ?? -1, oc = x[HR.oc] ?? -1;
        if (op < 0 || oc < 0) { p.semOrdens++; continue; }
        comp = op + oc; comOrd++;
      }
      p.tor += x[HR.tor] * c; p.toy += x[HR.toy] * c; p.tog += x[HR.tog] * c;
      p.est += Math.max(0, x[HR.est]) * c; p.comp += comp * c;
    }
    p.pos = contra === 'ordens' && !comOrd ? null : p.est + p.comp;
    return p;
  });
}

/** Zona em que a posição toca o buffer: acima do TOG conta como excesso. */
export const zonaPos = (p: PontoBuffer): 'VERMELHO' | 'AMARELO' | 'VERDE' | 'EXCESSO' | '' =>
  p.pos == null || !(p.tog > 0) ? '' : p.pos > p.tog ? 'EXCESSO' : p.pos > p.toy ? 'VERDE' : p.pos > p.tor ? 'AMARELO' : 'VERMELHO';

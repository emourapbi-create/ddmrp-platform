/**
 * Posição do item para o fluxo líquido (regra do piloto, Eduardo 09/12/2026):
 *  - Estoque = Utilização livre + Controle de qualidade, só linhas com depósito
 *    (linhas sem depósito no relatório são totais do centro e duplicariam o saldo).
 *  - Ordens abertas = apenas NIPs (Qtd.plan. do relatório nips). OPs e OCs ficam fora por ora.
 *  - Demanda qualificada = carteira (própria + explodida) em atraso + do dia. Sem picos e sem reservas.
 */
import { pastDue } from './demand';

export interface StockRow { material: string; deposito: string | null; livre: number; qualidade: number }
export interface NipRow { material: string; qtd: number }

export function stockByItem(rows: StockRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    if (!r.deposito) continue;
    out.set(r.material, (out.get(r.material) ?? 0) + r.livre + r.qualidade);
  }
  return out;
}

export function nipsByItem(rows: NipRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.material, (out.get(r.material) ?? 0) + r.qtd);
  return out;
}

export function qualifiedDemand(byDay: Map<string, number> | undefined, hoje: Date): number {
  const k = hoje.toISOString().slice(0, 10);
  return pastDue(byDay, hoje) + (byDay?.get(k) ?? 0);
}

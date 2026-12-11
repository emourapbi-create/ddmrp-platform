/**
 * Posição do item para o fluxo líquido (regra do piloto, Eduardo 09/12/2026):
 *  - Estoque = Utilização livre + Controle de qualidade, só linhas com depósito
 *    (linhas sem depósito no relatório são totais do centro e duplicariam o saldo).
 *    Desse total sai a quantidade em kanban do Lift (kanban lift.xlsx), sem ficar negativo.
 *  - Ordens abertas = apenas NIPs (Qtd.plan. do relatório nips). OPs e OCs ficam fora por ora.
 *  - Fluxo líquido = estoque + NIPs. A carteira (do dia ou em atraso) não é descontada: no piloto ela
 *    serve só de referência para o ADU (Eduardo, 09/12/2026).
 */

export interface StockRow { material: string; deposito: string | null; livre: number; qualidade: number }
/** NIP aberta: material, quantidade e, quando o relatório traz, número e data de entrega (AAAA-MM-DD). */
export interface NipRow { material: string; qtd: number; nip?: string; data?: string }

/** O relatório kanban lift traz códigos numéricos sem os zeros à esquerda do SAP (18 dígitos). */
export function normalizeMaterial(code: string): string {
  const c = code.trim();
  return /^\d+$/.test(c) ? c.padStart(18, '0') : c;
}

export function stockByItem(rows: StockRow[], kanban: Map<string, number> = new Map()): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    if (!r.deposito) continue;
    out.set(r.material, (out.get(r.material) ?? 0) + r.livre + r.qualidade);
  }
  for (const [mat, q] of kanban) {
    const m = normalizeMaterial(mat);
    if (out.has(m)) out.set(m, Math.max((out.get(m) ?? 0) - q, 0));
  }
  return out;
}

export function nipsByItem(rows: NipRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.material, (out.get(r.material) ?? 0) + r.qtd);
  return out;
}

export function netFlow(estoque: number, nips: number): number {
  return estoque + nips;
}

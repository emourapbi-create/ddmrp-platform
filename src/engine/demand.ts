/**
 * Demanda e ADU a partir da carteira de clientes + explosão da estrutura (BOM).
 * Regra do piloto (Eduardo, 09/12/2026): ADU = demanda dos próximos 30 dias / 30,
 * sem reservas, sem picos e sem itens PMP.
 */

/** Linha do relatório estrutura.xlsx (BOM multinível já achatado pelo SAP). */
export interface BomRow {
  pai: string;        // Material (produto de topo)
  nivel: number;      // Nível
  componente: string; // Componente
  qtd: number;        // Quantidade Unitária (já acumulada por unidade do topo)
}

/** Linha da carteira (demanda.xlsx). */
export interface OrderLine {
  material: string;
  data: Date;         // Data de remessa
  qtd: number;        // Quantidade pendente
}

export type TipoDia = 'CORRIDO' | 'UTIL';

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Consolida a estrutura em fatores por (topo → componente).
 * Validado em 09/12/2026: a Quantidade Unitária do SAP já vem acumulada por unidade do topo,
 * então não se multiplica pelo caminho; só se soma quando o componente aparece mais de uma vez.
 */
export function explosionFactors(bom: BomRow[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const r of bom) {
    let m = out.get(r.pai);
    if (!m) out.set(r.pai, (m = new Map()));
    m.set(r.componente, (m.get(r.componente) ?? 0) + r.qtd);
  }
  return out;
}

/** Demanda diária por item: carteira própria + demanda dependente explodida (mesma data). */
export function dailyDemand(orders: OrderLine[], factors: Map<string, Map<string, number>>) {
  const dem = new Map<string, Map<string, number>>(); // material → dia → qtd
  const add = (mat: string, day: string, q: number) => {
    let m = dem.get(mat);
    if (!m) dem.set(mat, (m = new Map()));
    m.set(day, (m.get(day) ?? 0) + q);
  };
  for (const o of orders) {
    if (!(o.qtd > 0)) continue;
    const day = dayKey(o.data);
    add(o.material, day, o.qtd);
    const comps = factors.get(o.material);
    if (comps) for (const [c, f] of comps) add(c, day, o.qtd * f);
  }
  return dem;
}

/** Próximos `n` dias a partir de `inicio`, pulando dias bloqueados (e fins de semana se UTIL). */
export function horizonDays(inicio: Date, n: number, bloqueados: Set<string>, tipo: TipoDia = 'CORRIDO'): string[] {
  const days: string[] = [];
  const d = new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth(), inicio.getUTCDate()));
  for (let guard = 0; days.length < n && guard < 3660; guard++) {
    const k = dayKey(d);
    const wd = d.getUTCDay();
    if (!bloqueados.has(k) && !(tipo === 'UTIL' && (wd === 0 || wd === 6))) days.push(k);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

export interface AduResult { adu: number; desvio: number; total: number; dias: number }

/** ADU e desvio (populacional) da demanda diária no horizonte. */
export function aduFromDemand(byDay: Map<string, number> | undefined, horizonte: string[]): AduResult {
  const vals = horizonte.map((k) => byDay?.get(k) ?? 0);
  const total = vals.reduce((a, b) => a + b, 0);
  const n = horizonte.length || 1;
  const adu = total / n;
  const desvio = Math.sqrt(vals.reduce((a, v) => a + (v - adu) ** 2, 0) / n);
  return { adu, desvio, total, dias: horizonte.length };
}

/** Demanda em atraso: carteira (própria + explodida) com data anterior ao início. */
export function pastDue(byDay: Map<string, number> | undefined, inicio: Date): number {
  if (!byDay) return 0;
  const k0 = dayKey(inicio);
  let s = 0;
  for (const [k, q] of byDay) if (k < k0) s += q;
  return s;
}

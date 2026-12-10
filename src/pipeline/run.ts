/**
 * Execução completa do DDMRP do piloto a partir das entradas já lidas.
 */
import {
  aduFromDemand, buildItemMaster, calcBuffer, dailyDemand, explosionFactors, horizonDays,
  nipsByItem, resolveDemandParams, stockByItem,
  type AjusteRow, type BomRow, type BufferResult, type CadastroRow, type DafRow, type GroupProfile,
  type ItemMaster, type NipRow, type OrderLine, type StockRow,
} from '../engine';

export interface PilotInputs {
  hoje: Date;
  cadastro: CadastroRow[]; ajustes: AjusteRow[]; grupos: GroupProfile[]; daf: DafRow[]; bloqueados: Set<string>;
  estrutura: BomRow[]; carteira: OrderLine[]; estoque: StockRow[]; kanban: Map<string, number>; nips: NipRow[];
  /** Opcional: ADU fixado por item (ex.: para conferência com outro modelo). */
  aduOverride?: Map<string, { adu: number; desvio: number }>;
}

export interface PilotRow extends BufferResult {
  item: ItemMaster;
  estoque: number; nips: number; daf: number; diasDemanda: number; tipoDia: string;
  /** Data de entrega da NIP: DLT-ésimo dia do horizonte do item (pula bloqueados; úteis se UTIL). */
  dataEntrega: string;
  /** Demanda diária (carteira + explosão) nos dias do horizonte do ADU, só dias com demanda. */
  serie: Array<[string, number]>;
  erro?: string;
}

export function runPilot(inp: PilotInputs): PilotRow[] {
  const itens = buildItemMaster(inp.cadastro, inp.ajustes);
  const grupos = new Map(inp.grupos.map((g) => [`${g.unidade}|${g.tipoMaterial}`, g]));
  const dem = dailyDemand(inp.carteira, explosionFactors(inp.estrutura));
  const est = stockByItem(inp.estoque, inp.kanban);
  const nips = nipsByItem(inp.nips);
  const cadastroParams = new Map(inp.ajustes.map((a) => [a.material, { diasDemanda: a.diasDemanda, tipoDia: a.tipoDia }]));
  const horizontes = new Map<string, string[]>();

  const out: PilotRow[] = [];
  for (const it of itens) {
    const p = resolveDemandParams(it.material, it.tipoMaterial, inp.hoje, cadastroParams, inp.daf);
    const hk = `${p.diasDemanda}|${p.tipoDia}`;
    if (!horizontes.has(hk)) horizontes.set(hk, horizonDays(inp.hoje, p.diasDemanda, inp.bloqueados, p.tipoDia));
    const byDay = dem.get(it.material);
    const serie: Array<[string, number]> = byDay ? horizontes.get(hk)!.flatMap((k) => (byDay.get(k) ? [[k, byDay.get(k)!] as [string, number]] : [])) : [];
    const a = inp.aduOverride?.get(it.material)
      ?? (p.diasDemanda > 0 ? (({ adu, desvio }) => ({ adu, desvio }))(aduFromDemand(dem.get(it.material), horizontes.get(hk)!)) : { adu: 0, desvio: 0 });
    const e = est.get(it.material) ?? 0, n = nips.get(it.material) ?? 0;
    const dltDias = it.ltFab + it.ltNest + it.ltTerc + it.cicloDdmrp + it.tem + it.pep + it.ltPmp;
    const ek = `${dltDias}|${p.tipoDia}|e`;
    if (!horizontes.has(ek)) horizontes.set(ek, horizonDays(inp.hoje, Math.max(1, Math.floor(dltDias)), inp.bloqueados, p.tipoDia));
    const dataEntrega = horizontes.get(ek)!.at(-1)!;
    const g = grupos.get(`${it.unidade}|${it.tipoMaterial}`) ?? grupos.get(`Outros|${it.tipoMaterial}`);
    const base = { item: it, estoque: e, nips: n, daf: p.daf, diasDemanda: p.diasDemanda, tipoDia: p.tipoDia, dataEntrega, serie };
    if (!g) { out.push({ ...base, erro: `Sem perfil de grupo para ${it.unidade} / ${it.tipoMaterial}` } as PilotRow); continue; }
    const b = calcBuffer({
      material: it.material, unidade: it.unidade, tipoMaterial: it.tipoMaterial,
      ltFab: it.ltFab, ltNest: it.ltNest, ltTerc: it.ltTerc, cicloDdmrp: it.cicloDdmrp, tem: it.tem, pep: it.pep, ltPmp: it.ltPmp,
      moq: it.moq, loteMultiplo: it.loteMultiplo, cicloDesejado: it.cicloDesejado,
      mediaCarteira: a.adu, mediaConsumo: 0, desvCarteira: a.desvio, desvConsumo: 0, daf: p.daf,
      estoque: e, ordensAbertas: n, demandaQualificada: 0,
    }, g);
    out.push({ ...b, ...base });
  }
  return out;
}

/** Arquivo de carga para o SAP no layout atual (MATERIAL, TIPO, DATA, QUANTITY, UOM), separado por tabulação. */
export function cargaTxt(rows: PilotRow[]): string {
  const fmt = (k: string) => `${k.slice(8, 10)}.${k.slice(5, 7)}.${k.slice(0, 4)}`;
  const lines = ['MATERIAL\tTIPO\tDATA\tQUANTITY\tUOM'];
  for (const r of rows) if (!r.erro && r.nipSugerida > 0) lines.push([r.material, '1', fmt(r.dataEntrega), r.nipSugerida, r.item.umb].join('\t'));
  return lines.join('\r\n') + '\r\n';
}

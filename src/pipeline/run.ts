/**
 * Execução completa do DDMRP do piloto a partir das entradas já lidas.
 */
import {
  aduFromDemand, buildItemMaster, calcBuffer, dailyDemand, explosionFactors, horizonDays,
  nipsByItem, resolveDemandParams, stockByItem, applyItemParams, resolveProfile,
  type MasterData, type MatrixProfile, type ProfileSource, matrixKey,
  type AjusteRow, type BomRow, type BufferResult, type CadastroRow, type DafRow, type GroupProfile,
  type ItemMaster, type NipRow, type OrderLine, type StockRow,
} from '../engine';
import type { OrdensAbertas } from './loaders';
import { variabilidadeConsumo } from './bigsheet';
import { dedupCadastro, statusOk, tercPorEstrutura } from './regras';

export interface PilotInputs {
  hoje: Date;
  cadastro: CadastroRow[]; ajustes: AjusteRow[]; grupos: GroupProfile[]; daf: DafRow[]; bloqueados: Set<string>;
  estrutura: BomRow[]; carteira: OrderLine[]; estoque: StockRow[]; kanban: Map<string, number>; nips: NipRow[];
  /** Opcional: ADU fixado por item (ex.: para conferência com outro modelo). */
  aduOverride?: Map<string, { adu: number; desvio: number }>;
  /** Custo unitário por material (custo.XLSX), para as análises em valor. */
  custo?: Map<string, number>;
  /** Ordens abertas no SAP (OPs e OCs); ausente = relatórios não informados. */
  ordens?: Map<string, OrdensAbertas>;
  /** Cadastro da plataforma: perfis base, por planejador e parâmetros alterados por item. */
  master?: MasterData;
  /** Consumo real diário por material (consumo.xlsx, saída = positivo): base da variabilidade (CV de 90 dias corridos). */
  consumo?: Map<string, Map<string, number>>;
  /** Janela da variabilidade pelo consumo, em dias corridos até a véspera da data de referência (padrão 90). */
  diasConsumo?: number;
  /** ADU fixa vigente por material (cadastro Ajustes de ADU): substitui o ADU calculado; o DAF continua valendo. */
  aduFixa?: Map<string, number>;
  /** Lista de terceirizados (tercerizados.xlsx): marca o item cujo filho imediato na estrutura está na lista. */
  terceirizados?: Set<string>;
}

export interface PilotRow extends BufferResult {
  item: ItemMaster;
  estoque: number; nips: number; daf: number; diasDemanda: number; tipoDia: string;
  /** Data de entrega da NIP: DLT-ésimo dia do horizonte do item (pula bloqueados; úteis se UTIL). */
  dataEntrega: string;
  /** Demanda diária (carteira + explosão) nos dias do horizonte do ADU, só dias com demanda. */
  serie: Array<[string, number]>;
  /** De qual camada veio o perfil de buffer do item. */
  perfilOrigem?: ProfileSource;
  /** Perfil de buffer efetivo usado no cálculo. */
  perfil?: import('../engine').GroupProfile;
  /** Campos do item alterados no cadastro da plataforma. */
  alterados: string[];
  /** Custo unitário (por UMB); 0 se o item não tem custo. */
  preco: number;
  /** Saldo de OPs/OCs abertas; null quando os relatórios de ordens não foram informados. */
  ordens: OrdensAbertas | null;
  /** NIPs abertas do item, com número e data de entrega. */
  nipsLista: Array<{ n: string; d: string; q: number }>;
  /** Quantidade com data de entrega antes da data de referência (NIPs, OPs, OCs); OP/OC null sem relatórios de ordens. */
  atrasos: { nip: number; op: number | null; oc: number | null };
  /** De onde veio a taxa de variabilidade: consumo real (CV de 90 dias) ou carteira (sem consumo no período / sem arquivo). */
  varOrigem: 'consumo' | 'carteira';
  /** ADU calculado pela carteira (sem DAF) e ADU fixa usada no lugar dele (null se não houver). */
  aduCalc: number; aduFixa: number | null;
  /** Terceirizado pela estrutura (filho imediato na lista); null sem lista. */
  terc: boolean | null;
  /** Média e desvio diários do consumo real na janela (null sem arquivo de consumo). */
  consumo: { media: number; desvio: number } | null;
  erro?: string;
}

export function runPilot(inp: PilotInputs): PilotRow[] {
  // V3: cadastro sem duplicados (maior validade) e só materiais com status válido.
  const cadastro = dedupCadastro(inp.cadastro).rows.filter((c) => statusOk(c.status));
  const itens = buildItemMaster(cadastro, inp.ajustes);
  const tercSet = inp.terceirizados ? tercPorEstrutura(inp.estrutura, inp.terceirizados) : null;
  const baseList = inp.master?.base?.length ? inp.master.base : inp.grupos;
  const grupos = new Map(baseList.map((g) => [`${g.unidade}|${g.tipoMaterial}`, g]));
  const planners = new Map<string, MatrixProfile>((inp.master?.matriz ?? []).map((p) => [matrixKey(p.unidade, p.tipoMaterial, p.planejador), p]));
  const dem = dailyDemand(inp.carteira, explosionFactors(inp.estrutura));
  const est = stockByItem(inp.estoque, inp.kanban);
  const nips = nipsByItem(inp.nips);
  const nipsLista = new Map<string, NipRow[]>();
  for (const x of inp.nips) if (x.qtd) (nipsLista.get(x.material) ?? nipsLista.set(x.material, []).get(x.material)!).push(x);
  const hojeK = inp.hoje.toISOString().slice(0, 10);
  const atrasada = (d?: string) => !!d && d < hojeK;
  const cadastroParams = new Map(inp.ajustes.map((a) => [a.material, { diasDemanda: a.diasDemanda, tipoDia: a.tipoDia }]));
  const horizontes = new Map<string, string[]>();
  // O horizonte do ADU começa no dia seguinte à data de referência: a carteira do próprio dia não entra (igual ao modelo de referência).
  const inicioAdu = new Date(inp.hoje.getTime() + 86_400_000);
  // Variabilidade pelo consumo real: últimos N dias corridos antes da data de referência (V3, BR-ITEM-027/030).
  const nCons = inp.diasConsumo ?? 90;
  const diasCons = Array.from({ length: nCons }, (_, k) => new Date(inp.hoje.getTime() - (nCons - k) * 86_400_000).toISOString().slice(0, 10));

  const out: PilotRow[] = [];
  for (const it0 of itens) {
    const ip = inp.master?.itens?.get(it0.material);
    const it = applyItemParams(it0, ip);
    const alterados = ip ? Object.keys(ip).filter((k) => k !== 'perfil' || Object.keys(ip.perfil ?? {}).length) : [];
    const p0 = resolveDemandParams(it.material, it.tipoMaterial, inp.hoje, cadastroParams, inp.daf);
    const p = applyItemParams(p0, ip && { diasDemanda: ip.diasDemanda, tipoDia: ip.tipoDia, daf: ip.daf });
    const hk = `${p.diasDemanda}|${p.tipoDia}`;
    if (!horizontes.has(hk)) horizontes.set(hk, horizonDays(inicioAdu, p.diasDemanda, inp.bloqueados, p.tipoDia));
    const byDay = dem.get(it.material);
    const serie: Array<[string, number]> = byDay ? horizontes.get(hk)!.flatMap((k) => (byDay.get(k) ? [[k, byDay.get(k)!] as [string, number]] : [])) : [];
    const a0 = inp.aduOverride?.get(it.material)
      ?? (p.diasDemanda > 0 ? (({ adu, desvio }) => ({ adu, desvio }))(aduFromDemand(dem.get(it.material), horizontes.get(hk)!)) : { adu: 0, desvio: 0 });
    const fixa = inp.aduFixa?.get(it.material);
    const a = fixa != null ? { adu: fixa, desvio: a0.desvio } : a0;
    const e = est.get(it.material) ?? 0, n = nips.get(it.material) ?? 0;
    const dltDias = it.ltFab + it.ltNest + it.ltTerc + it.cicloDdmrp + it.tem + it.pep + it.ltPmp;
    const ek = `${dltDias}|${p.tipoDia}|e`;
    if (!horizontes.has(ek)) horizontes.set(ek, horizonDays(inp.hoje, Math.max(1, Math.floor(dltDias)), inp.bloqueados, p.tipoDia));
    const dataEntrega = horizontes.get(ek)!.at(-1)!;
    const rp = resolveProfile(it.unidade, it.tipoMaterial, it.planejador ?? '', grupos, planners, ip?.perfil);
    const g = rp?.perfil;
    const base = { item: it, estoque: e, nips: n, daf: p.daf, diasDemanda: p.diasDemanda, tipoDia: p.tipoDia, dataEntrega, serie, perfilOrigem: rp?.origem, perfil: g, alterados, preco: inp.custo?.get(it.material) ?? 0,
      ordens: inp.ordens ? (inp.ordens.get(it.material) ?? { op: 0, opDD: 0, oc: 0, lista: [] }) : null,
      nipsLista: (nipsLista.get(it.material) ?? []).map((x) => ({ n: x.nip ?? '', d: x.data ?? '', q: x.qtd })),
      atrasos: { nip: 0, op: null as number | null, oc: null as number | null },
      varOrigem: 'carteira' as 'consumo' | 'carteira', aduCalc: a0.adu, aduFixa: fixa ?? null, terc: tercSet ? tercSet.has(it.material) : null, consumo: null as { media: number; desvio: number } | null };
    const ol = base.ordens?.lista ?? [];
    base.atrasos = {
      nip: base.nipsLista.reduce((s, x) => s + (atrasada(x.d) ? x.q : 0), 0),
      op: base.ordens ? ol.reduce((s, x) => s + (x.k === 'OP' && atrasada(x.d) ? x.q : 0), 0) : null,
      oc: base.ordens ? ol.reduce((s, x) => s + (x.k === 'OC' && atrasada(x.d) ? x.q : 0), 0) : null,
    };
    const vc = inp.consumo ? variabilidadeConsumo(inp.consumo.get(it.material), diasCons) : null;
    const varOrigem: 'consumo' | 'carteira' = vc && vc.cv != null ? 'consumo' : 'carteira';
    base.varOrigem = varOrigem; base.consumo = vc && { media: vc.media, desvio: vc.desvio };
    if (!(dltDias > 0)) { out.push({ ...base, erro: 'DLT zero: item sem lead time (fica fora do cálculo)' } as PilotRow); continue; }
    if (!g) { out.push({ ...base, erro: `Sem perfil de grupo para ${it.unidade} / ${it.tipoMaterial}` } as PilotRow); continue; }
    const b = calcBuffer({
      material: it.material, unidade: it.unidade, tipoMaterial: it.tipoMaterial,
      ltFab: it.ltFab, ltNest: it.ltNest, ltTerc: it.ltTerc, cicloDdmrp: it.cicloDdmrp, tem: it.tem, pep: it.pep, ltPmp: it.ltPmp,
      moq: it.moq, loteMultiplo: it.loteMultiplo, cicloDesejado: it.cicloDesejado,
      mediaCarteira: a.adu, mediaConsumo: 0, desvCarteira: a.desvio, desvConsumo: 0, daf: p.daf, taxaVar: varOrigem === 'consumo' ? vc!.cv! : fixa != null ? (a0.adu > 0 ? a0.desvio / a0.adu : 0) : undefined,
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

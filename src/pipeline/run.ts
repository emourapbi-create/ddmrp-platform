/**
 * Execução completa do DDMRP do piloto a partir das entradas já lidas.
 */
import {
  aduFromDemand, buildItemMaster, calcBuffer, dailyDemand, explosionFactors, horizonDays,
  nipsByItem, resolveDemandParams, stockByItem, applyItemParams, resolveProfile, AMOSTRAS_PADRAO,
  MIN_DIAS_CONSUMO, necessidadeDiaria, necessidadeEstimada,
  type MasterData, type MatrixProfile, type ProfileSource, matrixKey,
  type AjusteRow, type BomRow, type BufferResult, type CadastroRow, type DafRow, type GroupProfile,
  type ItemMaster, type NipRow, type OrderLine, type StockRow,
} from '../engine';
import type { OrdensAbertas } from './loaders';
import { cvComposto, variabilidadeConsumo } from './bigsheet';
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
  /** Primeiro dia com dados no consumo.xlsx: a repetição do consumo não olha antes dele. */
  consumoDesde?: string;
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
  /** De onde veio a taxa de variabilidade: consumo real (CV de 90 dias), consumo composto com a demanda (poucos dias de consumo) ou carteira (sem consumo no período / sem arquivo). */
  varOrigem: 'consumo' | 'composta' | 'carteira';
  /** ADU calculado pela carteira (sem DAF) e ADU fixa usada no lugar dele (null se não houver). */
  aduCalc: number; aduFixa: number | null;
  /** Terceirizado pela estrutura (filho imediato na lista); null sem lista. */
  terc: boolean | null;
  /** Média e desvio diários do consumo real na janela (null sem arquivo de consumo). */
  consumo: { media: number; desvio: number; dias?: number } | null;
  /** Vermelho ÷ amarelo exigido pelo consumo real em cada nível (k null = poucos dias de consumo); ausente sem consumo diário. */
  necessidade?: { k: number[] | null; dias: number; estimado: boolean };
  erro?: string;
}

/**
 * Base do processo de planejamento: tudo o que vem dos relatórios do dia e não depende de parâmetros
 * (demanda diária explodida, estoque, NIPs, ordens, consumo, terceirizados). Fica guardada para recalcular
 * as versões do planejamento com outros parâmetros, sempre sobre os mesmos dados importados.
 */
export interface BaseItem {
  c: CadastroRow;
  /** Demanda diária (carteira + explosão) a partir do dia seguinte à data de referência: [dia AAAA-MM-DD, qtd], só dias com demanda. */
  dem: Array<[string, number]>;
  est: number; nips: number;
  nl: Array<{ n: string; d: string; q: number }>;
  ord: OrdensAbertas | null;
  /** dias = dias com consumo na janela de n dias; ausente nas bases gravadas sem o consumo diário. */
  cons: { media: number; desvio: number; cv: number | null; dias?: number; n?: number } | null;
  terc: boolean | null;
  /** Consumo real diário na janela da calibração: [dia da janela, qtd], só dias com consumo; ausente sem arquivo. */
  cd?: Array<[number, number]>;
}
export interface PilotBase { hoje: string; itens: BaseItem[]; /** Tamanho da janela da calibração, em dias corridos até a véspera. */ janela?: number }

/** Dias de demanda guardados na base (corridos, a partir do dia seguinte): cobre horizontes de ADU de até ~140 dias úteis. */
export const DIAS_BASE = 200;
/** Janela do consumo diário guardado para calibrar os parâmetros (corridos, até a véspera). */
export const DIAS_CALIBRA = 180;

export function prepareBase(inp: Pick<PilotInputs, 'hoje' | 'cadastro' | 'ajustes' | 'estrutura' | 'carteira' | 'estoque' | 'kanban' | 'nips' | 'ordens' | 'consumo' | 'consumoDesde' | 'diasConsumo' | 'terceirizados'>): PilotBase {
  // V3: cadastro sem duplicados (maior validade) e só materiais com status válido.
  const cadastro = dedupCadastro(inp.cadastro).rows.filter((c) => statusOk(c.status));
  const noAjuste = new Set(inp.ajustes.map((a) => a.material));
  const tercSet = inp.terceirizados ? tercPorEstrutura(inp.estrutura, inp.terceirizados) : null;
  const dem = dailyDemand(inp.carteira, explosionFactors(inp.estrutura));
  const est = stockByItem(inp.estoque, inp.kanban);
  const nips = nipsByItem(inp.nips);
  const nipsLista = new Map<string, NipRow[]>();
  for (const x of inp.nips) if (x.qtd) (nipsLista.get(x.material) ?? nipsLista.set(x.material, []).get(x.material)!).push(x);
  const hojeK = inp.hoje.toISOString().slice(0, 10);
  const d0 = new Date(inp.hoje.getTime() + 86_400_000).toISOString().slice(0, 10);
  const d1 = new Date(inp.hoje.getTime() + DIAS_BASE * 86_400_000).toISOString().slice(0, 10);
  const nCons = inp.diasConsumo ?? 90;
  const diasCons = Array.from({ length: nCons }, (_, k) => new Date(inp.hoje.getTime() - (nCons - k) * 86_400_000).toISOString().slice(0, 10));
  // Janela da calibração: até 180 dias, sem passar do começo do arquivo de consumo.
  const passo = (k: string) => Math.round((inp.hoje.getTime() - Date.parse(k + 'T00:00:00Z')) / 86_400_000);
  const janela = inp.consumo ? Math.max(1, Math.min(DIAS_CALIBRA, inp.consumoDesde ? passo(inp.consumoDesde) : nCons)) : 0;
  const itens: BaseItem[] = [];
  for (const c of cadastro) {
    if (!noAjuste.has(c.material)) continue;
    const byDay = dem.get(c.material);
    const serie: Array<[string, number]> = byDay ? [...byDay].filter(([k, q]) => k >= d0 && k <= d1 && q).sort((a, b) => a[0].localeCompare(b[0])) : [];
    const vc = inp.consumo ? variabilidadeConsumo(inp.consumo.get(c.material), diasCons) : null;
    itens.push({
      c, dem: serie, est: est.get(c.material) ?? 0, nips: nips.get(c.material) ?? 0,
      nl: (nipsLista.get(c.material) ?? []).map((x) => ({ n: x.nip ?? '', d: x.data ?? '', q: x.qtd })),
      ord: inp.ordens ? (inp.ordens.get(c.material) ?? { op: 0, opDD: 0, oc: 0, lista: [] }) : null,
      cons: vc, terc: tercSet ? tercSet.has(c.material) : null,
      ...(janela ? { cd: [...(inp.consumo!.get(c.material) ?? [])].flatMap(([k, q]) => { const i = janela - passo(k); return i >= 0 && i < janela && q > 0 ? [[i, q] as [number, number]] : []; }).sort((a, b) => a[0] - b[0]) } : {}),
    });
  }
  return { hoje: hojeK, itens, ...(janela ? { janela } : {}) };
}

export type PilotParams = Pick<PilotInputs, 'ajustes' | 'grupos' | 'daf' | 'bloqueados' | 'aduOverride' | 'custo' | 'master' | 'aduFixa'>;

export function runPilot(inp: PilotInputs): PilotRow[] {
  return computeBase(prepareBase(inp), inp);
}

/** Calcula os buffers a partir da base guardada e dos parâmetros (cadastros, perfis, DAF, ADU fixa, calendário). */
export function computeBase(base: PilotBase, inp: PilotParams): PilotRow[] {
  const hoje = new Date(base.hoje + 'T00:00:00Z');
  const itens = buildItemMaster(base.itens.map((b) => b.c), inp.ajustes);
  const bOf = new Map(base.itens.map((b) => [b.c.material, b]));
  const baseList = inp.master?.base?.length ? inp.master.base : inp.grupos;
  const grupos = new Map(baseList.map((g) => [`${g.unidade}|${g.tipoMaterial}`, g]));
  const planners = new Map<string, MatrixProfile>((inp.master?.matriz ?? []).map((p) => [matrixKey(p.unidade, p.tipoMaterial, p.planejador), p]));
  const atrasada = (d?: string) => !!d && d < base.hoje;
  const cadastroParams = new Map(inp.ajustes.map((a) => [a.material, { diasDemanda: a.diasDemanda, tipoDia: a.tipoDia }]));
  const horizontes = new Map<string, string[]>();
  // O horizonte do ADU começa no dia seguinte à data de referência: a carteira do próprio dia não entra (igual ao modelo de referência).
  const inicioAdu = new Date(hoje.getTime() + 86_400_000);

  const out: PilotRow[] = [];
  for (const it0 of itens) {
    const bi = bOf.get(it0.material)!;
    const ip = inp.master?.itens?.get(it0.material);
    const it = applyItemParams(it0, ip);
    const alterados = ip ? Object.keys(ip).filter((k) => k !== 'perfil' || Object.keys(ip.perfil ?? {}).length) : [];
    const p0 = resolveDemandParams(it.material, it.tipoMaterial, hoje, cadastroParams, inp.daf);
    const p = applyItemParams(p0, ip && { diasDemanda: ip.diasDemanda, tipoDia: ip.tipoDia, daf: ip.daf });
    const hk = `${p.diasDemanda}|${p.tipoDia}`;
    if (!horizontes.has(hk)) horizontes.set(hk, horizonDays(inicioAdu, p.diasDemanda, inp.bloqueados, p.tipoDia));
    const byDay = bi.dem.length ? new Map(bi.dem) : undefined;
    const serie: Array<[string, number]> = byDay ? horizontes.get(hk)!.flatMap((k) => (byDay.get(k) ? [[k, byDay.get(k)!] as [string, number]] : [])) : [];
    const a0 = inp.aduOverride?.get(it.material)
      ?? (p.diasDemanda > 0 ? (({ adu, desvio }) => ({ adu, desvio }))(aduFromDemand(byDay, horizontes.get(hk)!)) : { adu: 0, desvio: 0 });
    const fixa = inp.aduFixa?.get(it.material);
    const a = fixa != null ? { adu: fixa, desvio: a0.desvio } : a0;
    const e = bi.est, n = bi.nips;
    const dltDias = it.ltFab + it.ltNest + it.ltTerc + it.cicloDdmrp + it.tem + it.pep + it.ltPmp;
    const ek = `${dltDias}|${p.tipoDia}|e`;
    if (!horizontes.has(ek)) horizontes.set(ek, horizonDays(hoje, Math.max(1, Math.floor(dltDias)), inp.bloqueados, p.tipoDia));
    const dataEntrega = horizontes.get(ek)!.at(-1)!;
    const rp = resolveProfile(it.unidade, it.tipoMaterial, it.planejador ?? '', grupos, planners, ip?.perfil);
    const g = rp?.perfil;
    const vc = bi.cons;
    // Poucos dias com consumo: a variabilidade sai do consumo e da demanda do horizonte juntos. Sem demanda, não há o que compor.
    let cvItem = vc?.cv ?? null, varOrigem: 'consumo' | 'composta' | 'carteira' = cvItem != null ? 'consumo' : 'carteira';
    if (cvItem != null && vc!.dias != null && vc!.n && serie.length && vc!.dias < (g?.amostras ?? AMOSTRAS_PADRAO) * vc!.n - 1e-9) {
      cvItem = cvComposto({ media: vc!.media, desvio: vc!.desvio, n: vc!.n }, demandaCorrida(hoje, horizontes.get(hk)!, byDay!, inp.bloqueados));
      varOrigem = 'composta';
    }
    const base0 = { item: it, estoque: e, nips: n, daf: p.daf, diasDemanda: p.diasDemanda, tipoDia: p.tipoDia, dataEntrega, serie, perfilOrigem: rp?.origem, perfil: g, alterados, preco: inp.custo?.get(it.material) ?? 0,
      ordens: bi.ord, nipsLista: bi.nl,
      atrasos: {
        nip: bi.nl.reduce((s, x) => s + (atrasada(x.d) ? x.q : 0), 0),
        op: bi.ord ? bi.ord.lista.reduce((s, x) => s + (x.k === 'OP' && atrasada(x.d) ? x.q : 0), 0) : null,
        oc: bi.ord ? bi.ord.lista.reduce((s, x) => s + (x.k === 'OC' && atrasada(x.d) ? x.q : 0), 0) : null,
      },
      varOrigem, aduCalc: a0.adu, aduFixa: fixa ?? null, terc: bi.terc, consumo: vc && { media: vc.media, desvio: vc.desvio, ...(vc.dias != null ? { dias: vc.dias } : {}) } };
    if (!(dltDias > 0)) { out.push({ ...base0, erro: 'DLT zero: item sem lead time (fica fora do cálculo)' } as PilotRow); continue; }
    if (!g) { out.push({ ...base0, erro: `Sem perfil de grupo para ${it.unidade} / ${it.tipoMaterial}` } as PilotRow); continue; }
    const b = calcBuffer({
      material: it.material, unidade: it.unidade, tipoMaterial: it.tipoMaterial,
      ltFab: it.ltFab, ltNest: it.ltNest, ltTerc: it.ltTerc, cicloDdmrp: it.cicloDdmrp, tem: it.tem, pep: it.pep, ltPmp: it.ltPmp,
      moq: it.moq, loteMultiplo: it.loteMultiplo, cicloDesejado: it.cicloDesejado,
      mediaCarteira: a.adu, mediaConsumo: 0, desvCarteira: a.desvio, desvConsumo: 0, daf: p.daf, taxaVar: cvItem != null ? cvItem : fixa != null ? (a0.adu > 0 ? a0.desvio / a0.adu : 0) : undefined,
      estoque: e, ordensAbertas: n, demandaQualificada: 0,
    }, g);
    out.push({ ...b, ...base0, ...(base.janela && bi.cd ? { necessidade: necessidadeItem(bi.cd, base.janela, dltDias, p.tipoDia, it.moq, it.cicloDesejado) } : {}) });
  }
  return out;
}

/**
 * Demanda do horizonte do ADU dia a dia, em dias corridos como o consumo: fim de semana vale zero e dia bloqueado do calendário sai.
 * Só entra a demanda dos dias do horizonte, a mesma do ADU.
 */
export function demandaCorrida(hoje: Date, horizonte: string[], byDay: Map<string, number>, bloqueados: Set<string>): number[] {
  const hz = new Set(horizonte), fim = horizonte[horizonte.length - 1], out: number[] = [];
  for (let t = hoje.getTime() + 86_400_000; fim; t += 86_400_000) {
    const k = new Date(t).toISOString().slice(0, 10);
    if (k > fim) break;
    if (!bloqueados.has(k)) out.push(hz.has(k) ? Math.max(0, byDay.get(k) ?? 0) : 0);
  }
  return out;
}

/** Necessidade de vermelho do item pelo consumo diário. Com janela menor que dois prazos, a repetição diz pouco e vale a estimativa. */
function necessidadeItem(cd: Array<[number, number]>, janela: number, dlt: number, tipoDia: string, moq: number, ciclo: number): NonNullable<PilotRow['necessidade']> {
  if (cd.length < MIN_DIAS_CONSUMO) return { k: null, dias: cd.length, estimado: false };
  const vals = new Array<number>(janela).fill(0);
  for (const [i, q] of cd) vals[i] = q;
  const media = vals.reduce((a, b) => a + b, 0) / janela;
  // DLT e ciclo em dias úteis viram corridos, porque o consumo é por dia corrido.
  const c = tipoDia === 'UTIL' ? 7 / 5 : 1, d = dlt * c, verde = Math.max(moq, media * c * ciclo);
  if (janela >= 2 * d) return { k: necessidadeDiaria(vals, d, verde), dias: cd.length, estimado: false };
  const desvio = Math.sqrt(vals.reduce((a, v) => a + (v - media) ** 2, 0) / janela);
  return { k: necessidadeEstimada({ media, desvio, dlt: d, verde }), dias: cd.length, estimado: true };
}

/** Base compacta para o banco: [material, …cadastro, demanda (dia relativo, qtd …), estoque, NIPs, lista de NIPs, ordens, consumo, terceirizado, [janela, dia, qtd …] do consumo diário]. */
export function packBase(b: PilotBase): unknown[][] {
  const t0 = Date.parse(b.hoje + 'T00:00:00Z');
  return b.itens.map((x) => {
    const c = x.c;
    return [c.material, c.descricao, c.unidade, c.familia, c.tmat, c.tipSupr, c.umb, c.tem, c.pep, c.moq, c.loteMultiplo, c.planejador ?? '', c.status ?? '', c.validade ?? '',
      x.dem.flatMap(([k, q]) => [Math.round((Date.parse(k + 'T00:00:00Z') - t0) / 86_400_000), q]),
      x.est, x.nips, x.nl.flatMap((y) => [y.n, y.d, y.q]),
      x.ord ? [x.ord.op, x.ord.opDD, x.ord.oc, x.ord.lista.flatMap((o) => [o.k, o.n, o.d, o.q, o.x])] : null,
      x.cons ? [x.cons.media, x.cons.desvio, x.cons.cv, ...(x.cons.dias != null ? [x.cons.dias, x.cons.n] : [])] : null, x.terc == null ? null : x.terc ? 1 : 0,
      ...(b.janela && x.cd ? [[b.janela, ...x.cd.flatMap(([i, q]) => [i, Math.round(q * 1000) / 1000])]] : [])];
  });
}
export function unpackBase(hoje: string, rows: any[][]): PilotBase {
  const t0 = Date.parse(hoje + 'T00:00:00Z');
  const day = (i: number) => new Date(t0 + i * 86_400_000).toISOString().slice(0, 10);
  const groups = <T,>(a: any[], n: number, f: (g: any[]) => T): T[] => { const o: T[] = []; for (let i = 0; i < a.length; i += n) o.push(f(a.slice(i, i + n))); return o; };
  return {
    hoje,
    itens: rows.map((r) => ({
      c: { material: r[0], descricao: r[1], unidade: r[2], familia: r[3], tmat: r[4], tipSupr: r[5], umb: r[6], tem: r[7], pep: r[8], moq: r[9], loteMultiplo: r[10],
        ...(r[11] ? { planejador: r[11] } : { planejador: '' }), ...(r[12] ? { status: r[12] } : {}), ...(r[13] ? { validade: r[13] } : {}) },
      dem: groups(r[14] ?? [], 2, (g) => [day(g[0]), g[1]] as [string, number]),
      est: r[15], nips: r[16], nl: groups(r[17] ?? [], 3, (g) => ({ n: g[0], d: g[1], q: g[2] })),
      ord: r[18] ? { op: r[18][0], opDD: r[18][1], oc: r[18][2], lista: groups(r[18][3] ?? [], 5, (g) => ({ k: g[0], n: g[1], d: g[2], q: g[3], x: g[4] })) } : null,
      cons: r[19] ? { media: r[19][0], desvio: r[19][1], cv: r[19][2], ...(r[19][3] != null ? { dias: r[19][3], n: r[19][4] } : {}) } : null,
      terc: r[20] == null ? null : !!r[20],
      ...(r[21] ? { cd: groups(r[21].slice(1), 2, (g) => [g[0], g[1]] as [number, number]) } : {}),
    })),
    ...(rows.find((r) => r[21]) ? { janela: rows.find((r) => r[21])![21][0] } : {}),
  };
}

/** Arquivo de carga para o SAP no layout atual (MATERIAL, TIPO, DATA, QUANTITY, UOM), separado por tabulação. */
export function cargaTxt(rows: PilotRow[]): string {
  const fmt = (k: string) => `${k.slice(8, 10)}.${k.slice(5, 7)}.${k.slice(0, 4)}`;
  const lines = ['MATERIAL\tTIPO\tDATA\tQUANTITY\tUOM'];
  for (const r of rows) if (!r.erro && r.nipSugerida > 0) lines.push([r.material, '1', fmt(r.dataEntrega), r.nipSugerida, r.item.umb].join('\t'));
  return lines.join('\r\n') + '\r\n';
}

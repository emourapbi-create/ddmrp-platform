/**
 * Modelo da aplicação do planejador: linha compacta do item (como vai para o banco),
 * decisões sobre as ordens sugeridas, carga SAP só com o que foi aprovado e alertas de execução.
 * Puro: sem DOM e sem banco, para rodar em teste, no navegador e depois num servidor.
 */
import type { PilotRow } from '../pipeline/run';
import { AMOSTRAS_PADRAO } from '../engine';
import type { GroupProfile, ItemParams, MatrixProfile, ProfileSource } from '../engine';

export type Zona = 'VERMELHO' | 'AMARELO' | 'VERDE' | 'EXCESSO';

/** Linha do item numa rodada. Chaves curtas porque a rodada inteira vai para o banco em blocos. */
export interface AppRow {
  m: string; d: string; u: string; t: string; fam: string; umb: string;
  dlt: number; adu: number; daf: number; hml: string; lms: string;
  tor: number; toy: number; tog: number;
  est: number; ab: number; fl: number; pr: number; z: Zona | '';
  sug: number; de: string;
  moq: number; lm: number; cd: number; dd: number; td: string;
  /** Demanda no horizonte do ADU: [dia AAAA-MM-DD, qtd], só dias com demanda. */
  dm: Array<[string, number]>;
  err: string;
  /** Planejador MRP do SAP, origem do perfil, campos alterados no cadastro. */
  pl: string; po: ProfileSource | ''; alt: string[];
  /** Componentes do DLT: LT fab, nest, terc, ciclo DDMRP, TEM, PEP, LT PMP. */
  lt: number[];
  /** Perfil efetivo: limites e fatores de DLT (inf, sup, S, M, L) e de variabilidade (inf, sup, L, M, H), mínimo de dias com consumo (0 a 1); taxa de variabilidade. */
  pf: number[]; tx: number;
  /** Origem da taxa de variabilidade: 'c' = consumo real (CV 90 dias), 'n' = fator neutro (sem dias de consumo suficientes), 'd' = carteira (rodadas antigas, sem consumo no período). am = dias com consumo na janela de 90. cm = [média, desvio] diários do consumo. */
  vo?: 'c' | 'n' | 'd'; am?: number; cm?: [number, number] | null;
  /** Vermelho ÷ amarelo que o consumo real exige em cada nível de atendimento (NIVEIS); ne = estimado por média e desvio; nd = dias com consumo na janela. */
  np?: number[]; ne?: 1; nd?: number;
  /** ADU calculado pela carteira (sem DAF e sem ADU fixa) e ADU fixa usada na rodada (sem DAF), se houver. */
  ac?: number; fx?: number | null;
  /** Terceirizado pela estrutura: algum filho imediato está na lista de terceirizados (1); ausente = não ou sem lista. */
  tc?: 1;
  /** Custo unitário (R$ por UMB); 0 = sem custo. */
  pu: number;
  /** Saldo de OPs (total e só DDMRP) e de OCs abertas; null = relatórios de ordens não informados na carga. */
  op: number | null; opd: number | null; oc: number | null;
  /** Quantidade em atraso (entrega antes da data da rodada): NIPs, OPs e OCs; null sem relatórios de ordens. */
  na?: number; opa?: number | null; oca?: number | null;
  /** NIPs e ordens abertas do item: [N = NIP | P = OP | C = OC, número, entrega AAAA-MM-DD, quantidade, tipo/fornecedor]. */
  od?: Array<[string, string, string, number, string]>;
}

/** Taxa de variabilidade para classificar: NaN no fator neutro, que cai sempre na faixa média do perfil. */
export const cvClasse = (r: Pick<AppRow, 'vo' | 'tx'>) => (r.vo === 'n' ? NaN : r.tx);
/** Por que o item está com fator neutro, para o destaque nas telas. */
export const motivoNeutro = (r: Pick<AppRow, 'vo' | 'am'>) => (r.vo !== 'n' ? '' : `${r.am ? `Só ${r.am} ${r.am === 1 ? 'dia' : 'dias'} com consumo` : 'Nenhum consumo'} nos últimos 90 dias: a variabilidade não foi calculada e vale o fator da faixa média`);

/** Grupo de planejamento: reúne planejadores MRP do SAP e os usuários que trabalham com eles. */
export interface Grupo { id: string; nome: string; planejadores: string[]; usuarios: string[] }

/** Cadastros da plataforma guardados no banco. */
/** Limite de cobertura do disparo (dias de consumo) por unidade × ponto de desacoplamento; '' = qualquer. */
export interface LimiteDias { u: string; t: string; dias: number }
/** Cadastro de DAF: fator de ajuste de demanda por item com vigência (datas AAAA-MM-DD, inclusivas). */
export interface DafCad { m: string; f: number; ini: string; fim: string; u?: string; obs?: string }
/** Dia bloqueado do calendário (feriado, férias coletivas): não conta no horizonte do ADU nem como data de entrega. */
export interface DiaBloqueado { d: string; obs?: string }
/** ADU fixa (demanda arbitrada): substitui o ADU calculado do item enquanto vigente; o DAF continua valendo por cima. */
export interface AduFixaCad { m: string; a: number; ini: string; fim: string; u?: string; obs?: string }
/** Meta da calibração dos parâmetros: parcela do consumo atendida do estoque, parcela dos itens que a alcança e o que pode mudar. Uma linha só. */
export interface MetaCal { nivel: number; itens: number; escopo: 'var' | 'tudo' }
export interface Config { base: GroupProfile[]; matriz: MatrixProfile[]; grupos: Grupo[]; limites: LimiteDias[]; daf: DafCad[]; calendario: DiaBloqueado[]; adufixa: AduFixaCad[]; calib: MetaCal[] }
export const emptyConfig = (): Config => ({ base: [], matriz: [], grupos: [], limites: [], daf: [], calendario: [], adufixa: [], calib: [] });
/** ADU fixa vigente por material na data (com duas linhas vigentes vale a última). */
export const aduFixaVigente = (list: AduFixaCad[], dia: string) => { const m = new Map<string, number>(); for (const x of list) if (dafSituacao(x as any, dia) === 'vigente' && x.a >= 0) m.set(x.m, x.a); return m; };
/** Situação de uma linha de DAF na data: vigente, futura ou vencida. */
export const dafSituacao = (x: DafCad, dia: string): 'vigente' | 'futuro' | 'vencido' => (dia < x.ini ? 'futuro' : dia > x.fim ? 'vencido' : 'vigente');

/** Limite que vale para o item: unidade × desacoplamento › desacoplamento › unidade › padrão cadastrado › 180. */
export function limiteDias(lims: LimiteDias[] | undefined, u: string, t: string): number {
  const f = (uu: string, tt: string) => lims?.find((x) => x.u === uu && x.t === tt && x.dias > 0)?.dias;
  return f(u, t) ?? f('', t) ?? f(u, '') ?? f('', '') ?? DIAS_MAX;
}

/** Parâmetros alterados de um item, com quem alterou. */
export interface ItemEdit extends ItemParams { m: string; by: string; at: string }

/** Planejadores MRP de um usuário: união dos grupos em que ele está. */
export function planejadoresDo(user: string, grupos: Grupo[]): Set<string> {
  return new Set(grupos.filter((g) => g.usuarios.includes(user)).flatMap((g) => g.planejadores));
}

export type Status = 'aprovada' | 'ajustada' | 'recusada';

/** Decisão do planejador sobre a ordem sugerida de um item numa rodada. */
export interface Decision {
  m: string; st: Status;
  q: number; de: string;   // quantidade e data que vão para o SAP
  sug: number;             // sugestão vista no momento da decisão (para avisar se a rodada for recalculada)
  mot: string;             // motivo (obrigatório para recusa e ajuste)
  by: string; at: string;  // id de quem decidiu e quando (ISO)
}

/** Resumo de uma rodada (um dia de cálculo publicado). */
export interface RunMeta {
  id: string;              // AAAA-MM-DD
  hoje: string;
  createdAt: string; by: string;
  n: number; chunks: number;
  kpi: Record<Zona, number> & { ordens: number; qtdOrdens: number };
}

const r2 = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : 0);

export function toAppRow(r: PilotRow): AppRow {
  const it = r.item;
  return {
    m: r.material ?? it.material, d: it.descricao, u: it.unidade, t: it.tipoMaterial, fam: it.familia, umb: it.umb,
    dlt: r2(r.dlt ?? 0), adu: r2(r.aduAjustado ?? 0), daf: Math.round(r.daf * 1e4) / 1e4, hml: r.hml ?? '', lms: r.lms ?? '',
    tor: r2(r.tor ?? 0), toy: r2(r.toy ?? 0), tog: r2(r.tog ?? 0),
    est: r2(r.estoque), ab: r2(r.nips), fl: r2(r.fluxoLiquido ?? r.estoque + r.nips), pr: r2(r.prioridade ?? 0) , z: (r.zona ?? '') as Zona | '',
    sug: r.erro ? 0 : Math.max(0, r.nipSugerida ?? 0), de: r.dataEntrega,
    moq: it.moq, lm: it.loteMultiplo, cd: it.cicloDesejado, dd: r.diasDemanda, td: r.tipoDia,
    dm: (r.serie ?? []).map(([k, q]) => [k, r2(q)] as [string, number]),
    err: r.erro ?? '',
    pl: it.planejador ?? '', po: r.perfilOrigem ?? '', alt: r.alterados ?? [],
    lt: [it.ltFab, it.ltNest, it.ltTerc, it.cicloDdmrp, it.tem, it.pep, it.ltPmp].map(r2),
    pf: r.erro ? [] : pfOf(r), tx: r2(r.taxaVariabilidade ?? 0), vo: r.varOrigem === 'consumo' ? 'c' : r.varOrigem === 'neutra' ? 'n' : 'd', ...(r.consumo?.dias != null ? { am: r.consumo.dias } : {}), ac: r2(r.aduCalc ?? 0), fx: r.aduFixa ?? null, ...(r.terc ? { tc: 1 as const } : {}), cm: r.consumo ? [r2(r.consumo.media), r2(r.consumo.desvio)] : null,
    ...(r.necessidade ? { nd: r.necessidade.dias, ...(r.necessidade.k ? { np: r.necessidade.k.map((x) => Math.ceil(x * 100) / 100) } : {}), ...(r.necessidade.estimado ? { ne: 1 as const } : {}) } : {}),
    pu: r.preco ?? 0, op: r.ordens ? r2(r.ordens.op) : null, opd: r.ordens ? r2(r.ordens.opDD) : null, oc: r.ordens ? r2(r.ordens.oc) : null,
    na: r2(r.atrasos?.nip ?? 0), opa: r.atrasos?.op == null ? null : r2(r.atrasos.op), oca: r.atrasos?.oc == null ? null : r2(r.atrasos.oc),
    od: [
      ...(r.nipsLista ?? []).map((x) => ['N', x.n, x.d, r2(x.q), ''] as [string, string, string, number, string]),
      ...(r.ordens?.lista ?? []).map((x) => [x.k === 'OP' ? 'P' : 'C', x.n, x.d, r2(x.q), x.x.slice(0, 40)] as [string, string, string, number, string]),
    ].sort((a, b) => a[2].localeCompare(b[2])),
  };
}

export function kpis(rows: AppRow[]): RunMeta['kpi'] {
  const k = { VERMELHO: 0, AMARELO: 0, VERDE: 0, EXCESSO: 0, ordens: 0, qtdOrdens: 0 };
  for (const r of rows) {
    if (r.z) k[r.z]++;
    if (r.sug > 0) { k.ordens++; k.qtdOrdens += r.sug; }
  }
  return k;
}

/** Arredonda para o lote múltiplo e respeita o lote mínimo, como a quantidade que o SAP aceitaria. */
export function ajustaLote(q: number, moq: number, multiplo: number): number {
  if (!(q > 0)) return 0;
  let x = Math.max(q, moq || 0);
  if (multiplo > 0) x = Math.ceil(x / multiplo - 1e-9) * multiplo;
  return Math.round(x * 1000) / 1000;
}

/** Valida uma decisão antes de gravar. Devolve a mensagem de erro, ou '' se estiver ok. */
/** Cobertura máxima padrão de um disparo sem justificativa (Eduardo 10/12); ajustável em Cadastros (cfg/limites). */
export const DIAS_MAX = 180;
/** Dias de consumo que uma quantidade cobre (pela ADU); sem ADU = infinito. */
export const diasCobertura = (q: number, adu: number) => (q > 0 ? (adu > 0 ? q / adu : Infinity) : 0);
export const disparoLongo = (q: number, adu: number, lim = DIAS_MAX) => diasCobertura(q, adu) > lim;

export function validaDecisao(st: Status, q: number, de: string, mot: string, hoje: string, adu?: number, lim = DIAS_MAX): string {
  if (st === 'recusada') return mot.trim() ? '' : 'Diga o motivo da recusa.';
  if (adu != null && disparoLongo(q, adu, lim) && !mot.trim()) return `O disparo cobre mais de ${lim} dias de consumo: diga o motivo para aprovar.`;
  if (!(q > 0)) return 'A quantidade precisa ser maior que zero.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(de)) return 'Informe a data de entrega.';
  if (de < hoje) return 'A data de entrega não pode ser anterior à data da rodada.';
  if (st === 'ajustada' && !mot.trim()) return 'Diga o motivo do ajuste.';
  return '';
}

/** Arquivo de carga SAP (layout atual) só com as ordens aprovadas ou ajustadas. */
export function cargaAprovadas(rows: AppRow[], dec: Map<string, Decision>): { txt: string; linhas: number } {
  const fmt = (k: string) => `${k.slice(8, 10)}.${k.slice(5, 7)}.${k.slice(0, 4)}`;
  const lines = ['MATERIAL\tTIPO\tDATA\tQUANTITY\tUOM'];
  for (const r of rows) {
    const d = dec.get(r.m);
    if (!d || d.st === 'recusada' || !(d.q > 0)) continue;
    lines.push([r.m, '1', fmt(d.de), d.q, r.umb].join('\t'));
  }
  return { txt: lines.join('\r\n') + '\r\n', linhas: lines.length - 1 };
}

export type Alerta = 'SEM ESTOQUE' | 'CRITICO' | 'ABAIXO DO VERMELHO';

/** Alerta de estoque físico (execução): compara o estoque disponível com o vermelho do buffer. */
export function alertaEstoque(r: AppRow): Alerta | null {
  if (!(r.tor > 0)) return null;
  if (r.est <= 0) return 'SEM ESTOQUE';
  if (r.est <= r.tor / 2) return 'CRITICO';
  if (r.est <= r.tor) return 'ABAIXO DO VERMELHO';
  return null;
}

/** Id de documento seguro para o banco a partir do código do material. */
export const docId = (m: string) => m.replace(/[^A-Za-z0-9_\-.~:@+]/g, '_') || '_';

/** Divide a rodada em blocos que cabem num documento do banco (limite 256 KiB). */
export function chunkRows(rows: AppRow[], maxBytes = 200_000): AppRow[][] {
  const out: AppRow[][] = [];
  let cur: AppRow[] = [], size = 0;
  for (const r of rows) {
    const s = JSON.stringify(r).length + 1;
    if (cur.length && size + s > maxBytes) { out.push(cur); cur = []; size = 0; }
    cur.push(r); size += s;
  }
  if (cur.length) out.push(cur);
  return out;
}

function pfOf(r: PilotRow): number[] {
  const g = r.perfil;
  return g ? [g.dltLimInf, g.dltLimSup, g.dltS, g.dltM, g.dltL, g.varLimInf, g.varLimSup, g.varL, g.varM, g.varH, g.amostras ?? AMOSTRAS_PADRAO] : [];
}

/* ---------------- análise de impacto em valor ---------------- */

/** Somatório em valor (R$) de um conjunto de itens. Dias = valor ÷ ADU em valor do mesmo conjunto. */
export interface Valor {
  n: number; semCusto: number;
  adu: number;                 // consumo de referência, R$/dia
  r: number; y: number; g: number; tog: number;
  est: number; fl: number;
  alvo: number;                // estoque médio alvo = vermelho + verde/2
  ordens: number; nOrdens: number;
}
export const valorZero = (): Valor => ({ n: 0, semCusto: 0, adu: 0, r: 0, y: 0, g: 0, tog: 0, est: 0, fl: 0, alvo: 0, ordens: 0, nOrdens: 0 });

/** Valor do item: cada camada × custo unitário (item a item, para depois somar nos grupos). */
export function valorItem(r: AppRow): Valor {
  const p = r.pu > 0 ? r.pu : 0;
  const red = r.tor * p, yel = (r.toy - r.tor) * p, grn = (r.tog - r.toy) * p;
  return {
    n: 1, semCusto: p > 0 ? 0 : 1, adu: r.adu * p, r: red, y: yel, g: grn, tog: r.tog * p,
    est: r.est * p, fl: r.fl * p, alvo: red + grn / 2, ordens: r.sug > 0 ? r.sug * p : 0, nOrdens: r.sug > 0 ? 1 : 0,
  };
}

export function somaValor(a: Valor, b: Valor): Valor {
  const o = { ...a };
  for (const k of Object.keys(o) as Array<keyof Valor>) o[k] += b[k];
  return o;
}

/** Dias de consumo que um valor representa, pela ADU em valor do conjunto. */
export const diasDe = (valor: number, aduValor: number) => (aduValor > 0 ? valor / aduValor : null);

/** Soma os itens por chave. Um item pode cair em mais de um grupo (ex.: planejador em dois grupos de planejamento). */
export function agrupaValor(rows: AppRow[], keys: (r: AppRow) => string[]): Map<string, Valor> {
  const out = new Map<string, Valor>();
  for (const r of rows) {
    if (r.err) continue;
    const v = valorItem(r);
    for (const k of keys(r)) out.set(k, somaValor(out.get(k) ?? valorZero(), v));
  }
  return out;
}

/* ---------------- status e fotografia diária para análises ---------------- */

/** Status do buffer de planejamento (pelo fluxo líquido). */
export const ST_PLAN = ['RUPTURA', 'RISCO', 'BAIXO', 'NORMAL', 'EXCESSO', 'SEM BUFFER'] as const;
/**
 * Status do buffer de execução (pelo estoque físico). A posição 4 era o alerta superior, extinto em 31/12/2026
 * (a faixa OK vai até R + G); fica reservada porque as fotografias do histórico guardam as contagens por posição.
 */
export const ST_EXEC = ['RUPTURA', 'CRITICO', 'ALERTA INF', 'OK', '', 'EXCESSO', 'SEM BUFFER'] as const;

export function statusPlan(r: AppRow): number {
  if (r.err || !(r.tog > 0)) return 5;
  if (r.fl <= 0) return 0;
  if (r.fl <= r.tor) return 1;
  if (r.fl <= r.toy) return 2;
  if (r.fl <= r.tog) return 3;
  return 4;
}
export function statusExec(r: AppRow): number {
  if (r.err || !(r.tog > 0)) return 6;
  const b = bandaExec(r);
  if (r.est <= 0) return 0;
  if (r.est <= b.crit) return 1;
  if (r.est <= b.min) return 2;
  if (r.est <= b.max) return 3;
  return 5;
}

/**
 * Banda de estoque da execução, a partir das camadas do planejamento (R = vermelho, G = verde):
 * crítico até R/2, alerta inferior até R (estoque mínimo), faixa OK até R + G (estoque máximo), excesso acima.
 * O estoque médio esperado, R + G/2, é o centro da faixa e serve de orientação (parecer DD-v01-01).
 */
export interface BandaExec { crit: number; min: number; max: number; tog: number; medio: number }
export function bandaExec(r: { tor: number; toy: number; tog: number }): BandaExec {
  const R = Math.max(0, r.tor), G = Math.max(0, r.tog - r.toy);
  return { crit: R / 2, min: R, max: R + G, tog: R + G, medio: R + G / 2 };
}
export type StExec = 'ruptura' | 'critico' | 'alertaInf' | 'ok' | 'excesso' | 'sem';
export const ST_EXEC_KEY: StExec[] = ['ruptura', 'critico', 'alertaInf', 'ok', 'ok', 'excesso', 'sem'];
/** Execução do item: status, % do TOG de execução, diferença para o estoque médio (qtd e R$). */
export function execucao(r: AppRow) {
  const b = bandaExec(r);
  const st = ST_EXEC_KEY[statusExec(r)];
  const dif = r.est - b.medio;
  const pu = r.pu > 0 ? r.pu : 0;
  return { b, st, pct: b.tog > 0 ? r.est / b.tog : NaN, dif, valor: dif * pu, valorAbs: Math.abs(dif) * pu, dias: r.adu > 0 ? dif / r.adu : null };
}

/** Estoque atual frente à faixa de execução (R .. R + G), em valor. */
export const faixaEstoque = (v: Valor): 'abaixo' | 'ok' | 'acima' => (v.est < v.r ? 'abaixo' : v.est > v.r + v.g ? 'acima' : 'ok');

/** Agregado de um conjunto: valores e contagens de status. */
export interface Agg { v: Valor; sp: number[]; se: number[] }
export const aggZero = (): Agg => ({ v: valorZero(), sp: [0, 0, 0, 0, 0, 0], se: [0, 0, 0, 0, 0, 0, 0] });
export function somaAgg(a: Agg, b: Agg): Agg {
  return { v: somaValor(a.v, b.v), sp: a.sp.map((x, i) => x + b.sp[i]), se: a.se.map((x, i) => x + (b.se[i] ?? 0)) };
}
/** Fotografias antigas separavam o alerta superior (R + G/2 a R + G), que hoje é OK: junta para a série ficar comparável. */
export const seAtual = (se: number[]): number[] => se.map((x, i) => (i === 3 ? x + (se[4] ?? 0) : i === 4 ? 0 : x));
export function aggItem(r: AppRow): Agg {
  const a = aggZero(); a.v = valorItem(r); a.sp[statusPlan(r)]++; a.se[statusExec(r)]++; return a;
}
export function agrupa(rows: AppRow[], keys: (r: AppRow) => string[]): Map<string, Agg> {
  const out = new Map<string, Agg>();
  for (const r of rows) {
    const a = aggItem(r);
    for (const k of keys(r)) out.set(k, somaAgg(out.get(k) ?? aggZero(), a));
  }
  return out;
}

/** Fotografia de uma rodada por unidade × tipo × planejador, guardada para a visão histórica. */
export interface SnapRow { u: string; t: string; pl: string; a: Agg }
export interface Snapshot { id: string; rows: SnapRow[] }
export function snapshot(id: string, rows: AppRow[]): Snapshot {
  const m = agrupa(rows, (r) => [`${r.u}\u0001${r.t}\u0001${r.pl}`]);
  const rd = (x: number) => Math.round(x * 100) / 100;
  return {
    id,
    rows: [...m].map(([k, a]) => {
      const [u, t, pl] = k.split('\u0001');
      const v = Object.fromEntries(Object.entries(a.v).map(([kk, x]) => [kk, rd(x)])) as unknown as Valor;
      return { u, t, pl, a: { v, sp: a.sp, se: a.se } };
    }),
  };
}

/**
 * Atraso do disparo (Eduardo 10/12): o ideal é o disparo do tamanho exato do verde, protegido pelo lead time.
 * O que passa do verde (disparo − verde) é o quanto ele "come" do amarelo, que é o tempo previsto para a reposição.
 * Risco = excedente ÷ amarelo; valor = excedente × custo; dias = excedente ÷ ADU. Crítico quando consome todo o amarelo.
 */
export function atrasoDisparo(r: AppRow): { excedente: number; pctAmarelo: number; valor: number; dias: number; nivel: '' | 'alerta' | 'critico' } {
  const verde = r.tog - r.toy, amarelo = r.toy - r.tor;
  const excedente = r.sug > 0 && r.tog > 0 ? Math.max(0, r.sug - Math.max(0, verde)) : 0;
  if (!(excedente > 1e-9)) return { excedente: 0, pctAmarelo: 0, valor: 0, dias: 0, nivel: '' };
  const pctAmarelo = amarelo > 0 ? excedente / amarelo : Infinity;
  return { excedente, pctAmarelo, valor: excedente * (r.pu > 0 ? r.pu : 0), dias: r.adu > 0 ? excedente / r.adu : 0, nivel: pctAmarelo >= 1 ? 'critico' : 'alerta' };
}

/** Disparo em atraso: maior que a camada verde (invade o amarelo). */
export const disparoAtrasado = (r: AppRow) => atrasoDisparo(r).excedente > 0;

/** Disparo considerado na aderência: o decidido pelo planejador (ajustado ou recusado) ou a sugestão. */
export function disparoDecidido(r: AppRow, d?: Decision): number {
  return !d ? r.sug : d.st === 'recusada' ? 0 : d.st === 'ajustada' ? d.q : r.sug;
}

/* ---------------- aderência do planejamento ---------------- */

export type StAderencia = 'abrir' | 'ok' | 'corte' | 'sem';
/**
 * Aderência: ordens abertas (OPs + OCs) contra o planejado (NIPs abertas + disparo sugerido).
 * Ordens a menos = abrir ordem (função MRP); a mais = potencial de corte (não aderência). Quantidade e valor pelo custo.
 */
export function aderencia(r: AppRow, disparo = r.sug): { st: StAderencia; planejado: number; ordens: number; dif: number; valor: number; valorPlan: number; desvio: number } {
  if (r.op == null || r.oc == null) return { st: 'sem', planejado: 0, ordens: 0, dif: 0, valor: 0, valorPlan: 0, desvio: 0 };
  const planejado = r.ab + Math.max(0, disparo), ordens = r.op + r.oc, dif = ordens - planejado;
  const st: StAderencia = Math.abs(dif) < 1e-6 ? 'ok' : dif < 0 ? 'abrir' : 'corte';
  const pu = r.pu > 0 ? r.pu : 0;
  return { st, planejado, ordens, dif, valor: Math.abs(dif) * pu, valorPlan: planejado * pu,
    desvio: planejado > 0 ? Math.abs(dif) / planejado : Math.abs(dif) > 0 ? Infinity : 0 };
}

/**
 * Índice de aderência ao plano: 1 − Σ|diferença| / Σ planejado (NIPs abertas + disparo), ponderado pelo custo.
 * Sem custo, cai para a soma em quantidade. Não fica abaixo de 0.
 */
export function indiceAderencia(list: Array<{ valor: number; valorPlan: number; dif: number; planejado: number }>) {
  let dv = 0, pv = 0, dq = 0, pq = 0;
  for (const a of list) { dv += a.valor; pv += a.valorPlan; dq += Math.abs(a.dif); pq += a.planejado; }
  const pct = (d: number, p: number) => (p > 0 ? Math.max(0, 1 - d / p) : null);
  return { valor: pct(dv, pv), qtd: pct(dq, pq), desvioValor: dv, planejadoValor: pv };
}

/* ---------------- resumo (drill-down das análises) ---------------- */

/** Indicadores centrais de um conjunto: OTOG, disparos atrasados, críticos e excesso na execução, aderência ao plano. */
export interface Ind {
  n: number; buf: number;
  otogN: number; otogV: number;
  disp: number; dispAtr: number; dispAtrV: number; dispAmV: number;
  crit: number; critV: number; exc: number; excV: number;
  adeN: number; dv: number; pv: number; corteN: number; corteV: number;
}
export const indZero = (): Ind => ({ n: 0, buf: 0, otogN: 0, otogV: 0, disp: 0, dispAtr: 0, dispAtrV: 0, dispAmV: 0, crit: 0, critV: 0, exc: 0, excV: 0, adeN: 0, dv: 0, pv: 0, corteN: 0, corteV: 0 });
export function indAdd(o: Ind, r: AppRow, d?: Decision): Ind {
  if (r.err) return o;
  const p = r.pu > 0 ? r.pu : 0;
  o.n++;
  if (!(r.tog > 0)) return o;
  o.buf++;
  if (r.fl > r.tog) { o.otogN++; o.otogV += (r.fl - r.tog) * p; }
  if (r.sug > 0) { o.disp++; const a = atrasoDisparo(r); o.dispAmV += Math.max(0, r.toy - r.tor) * p; if (a.excedente > 0) { o.dispAtr++; o.dispAtrV += a.valor; } }
  const e = execucao(r);
  if (e.st === 'ruptura' || e.st === 'critico') { o.crit++; o.critV += Math.max(0, e.b.min - r.est) * p; }
  if (e.st === 'excesso') { o.exc++; o.excV += (r.est - e.b.tog) * p; }
  const a = aderencia(r, disparoDecidido(r, d));
  if (a.st !== 'sem') { o.adeN++; o.dv += a.valor; o.pv += a.valorPlan; if (a.st === 'corte') { o.corteN++; o.corteV += a.valor; } }
  return o;
}
export const indPct = (o: Ind) => ({
  otog: o.buf ? o.otogN / o.buf : null,
  disp: o.dispAmV > 0 ? o.dispAtrV / o.dispAmV : null,  // quanto do amarelo os disparos consomem, a custo
  crit: o.buf ? o.crit / o.buf : null,
  exc: o.buf ? o.exc / o.buf : null,
  ade: o.pv > 0 ? Math.max(0, 1 - o.dv / o.pv) : null,
});

/**
 * Buffer do item com outro DAF (k), a partir do buffer calculado com o DAF da rodada (r.daf).
 * O DAF multiplica o ADU: amarelo, vermelho e verde por ciclo/vermelho escalam com ele; o lote mínimo não.
 * Estoque médio = vermelho + verde/2 (orientação da execução). Disparo = TOG − FL se FL ≤ TOY.
 */
export function bufferComDaf(r: AppRow, k: number) {
  const d0 = r.daf > 0 ? r.daf : 1;
  const s = k / d0;
  const adu = r.adu * s;
  const R = r.tor * s, Y = (r.toy - r.tor) * s;
  const fDlt = r.lms === 'S' ? r.pf[2] : r.lms === 'L' ? r.pf[4] : r.pf[3];
  const G = adu > 0 || r.tog > r.toy ? Math.max(r.moq, adu * r.cd, Y * (fDlt ?? 0)) : 0;
  const tor = R, toy = R + Y, tog = R + Y + G;
  const disparo = tog > 0 && r.fl <= toy ? Math.max(0, Math.round(tog - r.fl)) : 0;
  return { adu, tor, toy, tog, R, Y, G, medio: R + G / 2, disparo };
}

/** Buffer do item recalculado para outro ADU ajustado (ADU × DAF), com o mesmo perfil, DLT e lotes da rodada. */
export function bufferComAdu(r: AppRow, aduAj: number) {
  const fDlt = (r.lms === 'S' ? r.pf[2] : r.lms === 'L' ? r.pf[4] : r.pf[3]) ?? 0;
  const fVar = (r.hml === 'L' ? r.pf[7] : r.hml === 'H' ? r.pf[9] : r.pf[8]) ?? 0;
  const Y = aduAj * r.dlt, R1 = Y * fDlt, R = R1 * (1 + fVar);
  const G = aduAj > 0 ? Math.max(r.moq, aduAj * r.cd, R1) : 0;
  const tor = R, toy = R + Y, tog = R + Y + G;
  const disparo = tog > 0 && r.fl <= toy ? Math.max(0, Math.round(tog - r.fl)) : 0;
  return { adu: aduAj, tor, toy, tog, R, Y, G, medio: R + G / 2, disparo };
}

/** Parâmetros manuais do item (antigo ajustes.xlsx): lead times, ciclos, horizonte do ADU, tipo de dia e se entra no cálculo. */
export interface AjusteCad {
  m: string; d?: string; calc: string;
  ltFab: number; ltNest: number; ltTerc: number; cicloDdmrp: number; ltPmp: number; cicloDes: number;
  diasDem: number; tipoDia: 'CORRIDO' | 'UTIL';
  /** Custo standard por UMB (custo.xlsx: Prç.standard ÷ por); 0 = sem custo. */
  pu?: number;
  /** Terceirizado (tercerizados.xlsx, SuE 30 = subcontratação): o código do item está na lista. */
  terc?: boolean;
}
export interface AjustesMeta { n: number; chunks: number; at: string; by: string }
/** Linha compacta para o banco: [m, d, calc, ltFab, ltNest, ltTerc, cicloDdmrp, ltPmp, cicloDes, diasDem, tipoDia (C/U), custo, terceirizado (1/0)]. */
export const ajPack = (a: AjusteCad): Array<string | number> => [a.m, a.d ?? '', a.calc, a.ltFab, a.ltNest, a.ltTerc, a.cicloDdmrp, a.ltPmp, a.cicloDes, a.diasDem, a.tipoDia === 'CORRIDO' ? 'C' : 'U', a.pu ?? 0, a.terc ? 1 : 0];
export const ajUnpack = (x: any[]): AjusteCad => ({ m: String(x[0]), ...(x[1] ? { d: String(x[1]) } : {}), calc: String(x[2]), ltFab: +x[3] || 0, ltNest: +x[4] || 0, ltTerc: +x[5] || 0,
  cicloDdmrp: +x[6] || 0, ltPmp: +x[7] || 0, cicloDes: +x[8] || 0, diasDem: +x[9] || 0, tipoDia: x[10] === 'C' ? 'CORRIDO' : 'UTIL', ...(+x[11] > 0 ? { pu: +x[11] } : {}), ...(x[12] ? { terc: true } : {}) });
/** Para o motor (AjusteRow). */
export const ajToEngine = (a: AjusteCad) => ({ material: a.m, calcular: a.calc, ltFab: a.ltFab, ltNest: a.ltNest, ltTerc: a.ltTerc, cicloDdmrp: a.cicloDdmrp,
  cicloDesejado: a.cicloDes, ltPmp: a.ltPmp, diasDemanda: a.diasDem, tipoDia: a.tipoDia });

/** Terceirizado sem lead time de terceiro: alerta do cadastro (o DLT não inclui o tempo no fornecedor). */
export const tercSemLt = (a: AjusteCad) => !!a.terc && !(a.ltTerc > 0);

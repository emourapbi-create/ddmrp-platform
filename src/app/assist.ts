/**
 * Ferramentas do assistente (chat): consultas sobre a rodada aberta que o Claude chama para responder o planejador.
 * Tudo roda na página, sobre as linhas da rodada; o Claude recebe só resultados pequenos (agregados e listas curtas).
 */
import { aderencia, atrasoDisparo, disparoDecidido, execucao, indAdd, indPct, indZero, type AppRow, type Decision } from './model';

export interface Filtros {
  busca?: string; unidade?: string[]; desacoplamento?: string[]; planejador?: string[]; familia?: string[];
  zona?: string[]; execucao?: string[]; aderencia?: string[];
  com_disparo?: boolean; com_daf?: boolean; com_adu_fixa?: boolean; terceirizado?: boolean; sem_custo?: boolean;
  nip_atrasada?: boolean; ordem_atrasada?: boolean;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r0 = (x: number) => Math.round(x);
const otog = (r: AppRow) => (r.tog > 0 && r.fl > r.tog ? r.fl - r.tog : 0);
export const zonaDe = (r: AppRow) => (r.err || !(r.tog > 0) || !r.z ? 'SEM BUFFER' : r.z);
const inL = (l: string[] | undefined, v: string) => !l?.length || l.some((x) => x.toLowerCase() === String(v).toLowerCase());

export function filtra(rows: AppRow[], f: Filtros = {}, dec?: Map<string, Decision>): AppRow[] {
  const q = (f.busca ?? '').trim().toLowerCase();
  return rows.filter((r) => {
    if (q && !r.m.toLowerCase().includes(q) && !r.d.toLowerCase().includes(q)) return false;
    if (!inL(f.unidade, r.u) || !inL(f.desacoplamento, r.t) || !inL(f.planejador, r.pl) || !inL(f.familia, r.fam)) return false;
    if (!inL(f.zona, zonaDe(r))) return false;
    if (f.execucao?.length && !inL(f.execucao, execucao(r).st)) return false;
    if (f.aderencia?.length && !inL(f.aderencia, aderencia(r, disparoDecidido(r, dec?.get(r.m))).st)) return false;
    if (f.com_disparo != null && (r.sug > 0) !== f.com_disparo) return false;
    if (f.com_daf != null && (r.daf !== 1) !== f.com_daf) return false;
    if (f.com_adu_fixa != null && (r.fx != null) !== f.com_adu_fixa) return false;
    if (f.terceirizado != null && !!r.tc !== f.terceirizado) return false;
    if (f.sem_custo != null && !(r.pu > 0) !== f.sem_custo) return false;
    if (f.nip_atrasada != null && ((r.na ?? 0) > 0) !== f.nip_atrasada) return false;
    if (f.ordem_atrasada != null && (((r.opa ?? 0) + (r.oca ?? 0)) > 0) !== f.ordem_atrasada) return false;
    return true;
  });
}

/** Linha compacta de um item, com os números que importam para a análise (valores em R$ pelo custo standard). */
export function itemCurto(r: AppRow, dec?: Decision) {
  const p = r.pu > 0 ? r.pu : 0, e = execucao(r), a = atrasoDisparo(r), q = disparoDecidido(r, dec);
  const ad = aderencia(r, q);
  return {
    material: r.m.replace(/^0+(?=\d)/, ''), descricao: r.d, unidade: r.u, desacoplamento: r.t, planejador: r.pl, zona: zonaDe(r), pct_buffer: r.tog > 0 ? r2(r.pr) : null,
    adu: r2(r.adu), daf: r.daf, adu_fixa: r.fx ?? null, dlt: r2(r.dlt), variabilidade: r.hml, tor: r0(r.tor), toy: r0(r.toy), tog: r0(r.tog),
    estoque: r0(r.est), nips_abertas: r0(r.ab), fluxo_liquido: r0(r.fl), disparo_sugerido: r0(r.sug), disparo_decidido: q, decisao: dec?.st ?? null,
    disparo_excede_verde_valor: a.excedente > 0 ? r0(a.valor) : 0,
    otog_qtd: r0(otog(r)), otog_valor: r0(otog(r) * p), falta_ate_tog_valor: r.tog > r.fl ? r0((r.tog - r.fl) * p) : 0,
    execucao: e.st, estoque_vs_medio_valor: r0(e.valor), custo_unit: r2(p),
    aderencia: ad.st, aderencia_dif_qtd: r0(ad.dif), aderencia_dif_valor: r0(ad.valor),
    nip_atrasada_qtd: r0(r.na ?? 0), op_atrasada_qtd: r0(r.opa ?? 0), oc_atrasada_qtd: r0(r.oca ?? 0),
    erro: r.err || undefined,
  };
}

export const ORDENS = ['otog_valor', 'falta_ate_tog_valor', 'disparo_valor', 'estoque_valor', 'excesso_execucao_valor', 'falta_execucao_valor',
  'disparo_excede_verde_valor', 'aderencia_dif_valor', 'pct_buffer', 'tog_valor', 'adu_valor'] as const;
export type Ordem = typeof ORDENS[number];

function chave(r: AppRow, o: Ordem, dec?: Decision): number {
  const p = r.pu > 0 ? r.pu : 0;
  switch (o) {
    case 'otog_valor': return otog(r) * p;
    case 'falta_ate_tog_valor': return Math.max(0, r.tog - r.fl) * p;
    case 'disparo_valor': return disparoDecidido(r, dec) * p;
    case 'estoque_valor': return r.est * p;
    case 'excesso_execucao_valor': return Math.max(0, execucao(r).valor);
    case 'falta_execucao_valor': return Math.max(0, -execucao(r).valor);
    case 'disparo_excede_verde_valor': return atrasoDisparo(r).excedente > 0 ? atrasoDisparo(r).valor : 0;
    case 'aderencia_dif_valor': return aderencia(r, disparoDecidido(r, dec)).valor;
    case 'pct_buffer': return r.tog > 0 ? -r.pr : -1e9; // menor % primeiro
    case 'tog_valor': return r.tog * p;
    case 'adu_valor': return r.adu * p;
  }
}

export function listar(rows: AppRow[], dec: Map<string, Decision>, a: { filtros?: Filtros; ordenar_por?: Ordem; limite?: number }) {
  const v = filtra(rows, a.filtros, dec);
  const o: Ordem = (ORDENS as readonly string[]).includes(a.ordenar_por ?? '') ? a.ordenar_por! : 'otog_valor';
  const lim = Math.min(Math.max(1, a.limite ?? 15), 40);
  const top = v.map((r) => [chave(r, o, dec.get(r.m)), r] as const).sort((x, y) => y[0] - x[0]).slice(0, lim);
  return { total_filtrado: v.length, ordenado_por: o, itens: top.map(([, r]) => itemCurto(r, dec.get(r.m))) };
}

/** Indicadores de um conjunto: contagens por zona e execução, valores a custo e os índices do Resumo. */
export function resumoDe(rows: AppRow[], dec: Map<string, Decision>) {
  const zonas: Record<string, number> = {}, exec: Record<string, number> = {};
  const v = { tog: 0, estoque: 0, nips: 0, fluxo_liquido: 0, otog: 0, falta_ate_tog: 0, disparo: 0, consumo_dia: 0, estoque_medio: 0 };
  let nDisp = 0, semCusto = 0;
  const ind = indZero();
  for (const r of rows) {
    const p = r.pu > 0 ? r.pu : 0; if (!p) semCusto++;
    zonas[zonaDe(r)] = (zonas[zonaDe(r)] ?? 0) + 1;
    const e = execucao(r); exec[e.st] = (exec[e.st] ?? 0) + 1;
    indAdd(ind, r, dec.get(r.m));
    if (r.err || !(r.tog > 0)) continue;
    v.tog += r.tog * p; v.estoque += r.est * p; v.nips += r.ab * p; v.fluxo_liquido += r.fl * p; v.consumo_dia += r.adu * p;
    v.otog += otog(r) * p; v.falta_ate_tog += Math.max(0, r.tog - r.fl) * p; v.estoque_medio += e.b.medio * p;
    const q = disparoDecidido(r, dec.get(r.m)); if (r.sug > 0) { nDisp++; v.disparo += q * p; }
  }
  const pc = indPct(ind);
  const pr = (x: number | null) => (x == null ? null : r2(x * 100));
  return {
    itens: rows.length, sem_custo: semCusto, por_zona: zonas, por_status_execucao: exec, itens_com_disparo: nDisp,
    valores_rs: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, r0(x)])),
    dias_de_consumo: v.consumo_dia > 0 ? { tog: r2(v.tog / v.consumo_dia), estoque: r2(v.estoque / v.consumo_dia), otog: r2(v.otog / v.consumo_dia), disparo: r2(v.disparo / v.consumo_dia) } : null,
    indices_pct: { otog: pr(pc.otog), disparo_no_amarelo: pr(pc.disp), criticos_execucao: pr(pc.crit), excesso_execucao: pr(pc.exc), aderencia_plano: pr(pc.ade) },
  };
}

export const DIMS = { unidade: 'u', desacoplamento: 't', planejador: 'pl', familia: 'fam', zona: 'z', variabilidade: 'hml' } as const;

export function agrupar(rows: AppRow[], dec: Map<string, Decision>, a: { por: keyof typeof DIMS; filtros?: Filtros }) {
  const v = filtra(rows, a.filtros, dec);
  const k = DIMS[a.por] ?? 'u';
  const g = new Map<string, AppRow[]>();
  for (const r of v) { const x = k === 'z' ? zonaDe(r) : String((r as any)[k] || '(vazio)'); (g.get(x) ?? g.set(x, []).get(x)!).push(r); }
  const lin = [...g].map(([nome, rs]) => {
    const s = resumoDe(rs, dec);
    return { [a.por]: nome, itens: s.itens, vermelho: s.por_zona.VERMELHO ?? 0, com_disparo: s.itens_com_disparo, ...s.valores_rs, indices_pct: s.indices_pct };
  }).sort((x: any, y: any) => y.tog - x.tog);
  return { total_filtrado: v.length, grupos: lin.slice(0, 40), grupos_omitidos: Math.max(0, lin.length - 40) };
}

export function detalhe(rows: AppRow[], dec: Map<string, Decision>, m: string) {
  const q = m.trim().replace(/^0+(?=\d)/, '');
  const r = rows.find((x) => x.m === m || x.m.replace(/^0+(?=\d)/, '') === q);
  if (!r) return { erro: `Material ${m} não está na rodada.` };
  const dm = r.dm.slice(0, 40);
  return {
    ...itemCurto(r, dec.get(r.m)), familia: r.fam, umb: r.umb, moq: r.moq, ciclo_dias: r.cd, data_entrega: r.de,
    origem_perfil: r.po, taxa_variabilidade: r2(r.tx), origem_variabilidade: r.vo === 'c' ? 'consumo 90 dias' : r.vo === 'n' ? `fator neutro, da faixa média: só ${r.am ?? 0} dias com consumo em 90` : r.vo === 'd' ? 'carteira' : null,
    adu_calculado: r.ac ?? null, terceirizado: !!r.tc, motivo_decisao: dec.get(r.m)?.mot ?? null,
    ordens_abertas: (r.od ?? []).slice(0, 25).map(([k, n, d, qq, x]) => ({ tipo: k === 'N' ? 'NIP' : k === 'P' ? 'OP' : 'OC', numero: n, entrega: d, qtd: qq, obs: x })),
    demanda_horizonte_adu: dm,
  };
}

/** Definições das ferramentas no formato do sample (o execute é ligado na tela). */
const filtrosSchema = {
  type: 'object', description: 'Filtros opcionais; listas aceitam vários valores (OU). Omitidos = todos.',
  properties: {
    busca: { type: 'string', description: 'Trecho do código ou da descrição do material' },
    unidade: { type: 'array', items: { type: 'string' } },
    desacoplamento: { type: 'array', items: { type: 'string' }, description: 'Ponto de desacoplamento (tipo do item), como aparece nos dados' },
    planejador: { type: 'array', items: { type: 'string' }, description: 'Código do planejador MRP do SAP, ex. 505' },
    familia: { type: 'array', items: { type: 'string' } },
    zona: { type: 'array', items: { type: 'string', enum: ['VERMELHO', 'AMARELO', 'VERDE', 'EXCESSO', 'SEM BUFFER'] }, description: 'Zona do planejamento (fluxo líquido no buffer)' },
    execucao: { type: 'array', items: { type: 'string', enum: ['ruptura', 'critico', 'alertaInf', 'ok', 'excesso', 'sem'] }, description: 'Status do estoque físico na banda de execução' },
    aderencia: { type: 'array', items: { type: 'string', enum: ['abrir', 'ok', 'corte', 'sem'] }, description: 'abrir = ordens abertas a menos que o planejado; corte = ordens a mais' },
    com_disparo: { type: 'boolean' }, com_daf: { type: 'boolean' }, com_adu_fixa: { type: 'boolean' }, terceirizado: { type: 'boolean' },
    sem_custo: { type: 'boolean' }, nip_atrasada: { type: 'boolean' }, ordem_atrasada: { type: 'boolean', description: 'OP ou OC com entrega antes da data da rodada' },
  },
};

export const TOOLS = [
  { name: 'resumo', description: 'Indicadores da rodada (ou de um filtro): itens por zona e por status de execução, valores em R$ (TOG, estoque, NIPs, fluxo líquido, OTOG, falta até o TOG, disparo, consumo diário, estoque médio), dias de consumo e os índices % (OTOG, disparo no amarelo, críticos, excesso, aderência).', inputSchema: { type: 'object', properties: { filtros: filtrosSchema } } },
  { name: 'listar_itens', description: 'Lista os itens que mais pesam num critério, já com os números de cada um. Use para achar oportunidades (excesso OTOG, estoque acima do médio, disparos grandes, falta, aderência).', inputSchema: { type: 'object', properties: { filtros: filtrosSchema, ordenar_por: { type: 'string', enum: [...ORDENS] }, limite: { type: 'number', description: '1 a 40, padrão 15' } } } },
  { name: 'agrupar', description: 'Soma os indicadores por unidade, desacoplamento, planejador, família, zona ou variabilidade, para comparar grupos.', inputSchema: { type: 'object', properties: { por: { type: 'string', enum: Object.keys(DIMS) }, filtros: filtrosSchema }, required: ['por'] } },
  { name: 'detalhe_item', description: 'Tudo de um material: buffer, posição, perfil, ordens abertas e demanda do horizonte do ADU.', inputSchema: { type: 'object', properties: { material: { type: 'string' } }, required: ['material'] } },
] as const;

export function executa(nome: string, input: any, rows: AppRow[], dec: Map<string, Decision>) {
  switch (nome) {
    case 'resumo': return resumoDe(filtra(rows, input?.filtros, dec), dec);
    case 'listar_itens': return listar(rows, dec, input ?? {});
    case 'agrupar': return agrupar(rows, dec, input ?? { por: 'unidade' });
    case 'detalhe_item': return detalhe(rows, dec, String(input?.material ?? ''));
    default: throw new Error(`Ferramenta desconhecida: ${nome}`);
  }
}

/** Valores distintos que ajudam o Claude a montar filtros (unidades, desacoplamentos, planejadores). */
export function dominio(rows: AppRow[]) {
  const u = (k: keyof AppRow) => [...new Set(rows.map((r) => String(r[k] ?? '')).filter(Boolean))].sort();
  return { unidades: u('u'), desacoplamentos: u('t'), planejadores: u('pl').slice(0, 80) };
}

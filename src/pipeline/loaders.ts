/**
 * Leitura dos XLSX (SAP e manuais) a partir de bytes. Funciona no Node e no navegador (artefato).
 * Cada função recebe o conteúdo do arquivo e devolve linhas tipadas para o motor.
 */
import * as XLSX from 'xlsx';
import type { AjusteRow, BomRow, CadastroRow, DafRow, GroupProfile, NipRow, OrderLine, StockRow } from '../engine';

type Row = Record<string, any>;
export function readSheet(data: ArrayBuffer | Uint8Array, sheet?: string): Row[] {
  const wb = XLSX.read(data, { cellDates: true, dense: true });
  const ws = wb.Sheets[sheet ?? wb.SheetNames[0]];
  if (!ws) throw new Error(`Aba "${sheet}" não encontrada`);
  return XLSX.utils.sheet_to_json<Row>(ws, { defval: null });
}
const num = (v: any) => (v == null || v === '' ? 0 : Number(v));
const str = (v: any) => (v == null ? '' : String(v).trim());
/** Data do Excel (lida com cellDates) como AAAA-MM-DD; vazio se não houver. */
const dk = (v: any) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v.toISOString().slice(0, 10) : '');
const date = (v: any) => (v instanceof Date ? new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())) : null);

/** Confere se as colunas esperadas existem, para falhar com mensagem clara se o layout do SAP mudar. */
function requireCols(rows: Row[], file: string, cols: string[]) {
  if (!rows.length) throw new Error(`${file}: arquivo vazio`);
  const missing = cols.filter((c) => !(c in rows[0]));
  if (missing.length) throw new Error(`${file}: colunas não encontradas: ${missing.join(', ')}`);
}

export function parseCadastro(d: ArrayBuffer | Uint8Array): CadastroRow[] {
  const rows = readSheet(d);
  requireCols(rows, 'cadastro', ['Material', 'TMat', 'TipSupr.', 'TEM', 'PEP', 'TamMínLote', 'ValArredond.', 'Denominação']);
  const plan = planejadorCol(rows[0]);
  return rows.map((r) => ({
    planejador: plan ? str(r[plan]) : '',
    material: str(r.Material), descricao: str(r['Texto breve de material']), unidade: str(r['Denominação']),
    familia: str(r['Família']), tmat: str(r.TMat), tipSupr: str(r['TipSupr.']), umb: str(r.UMB),
    tem: num(r.TEM), pep: num(r.PEP), moq: num(r['TamMínLote']), loteMultiplo: num(r['ValArredond.']),
    ...(r.SM != null && str(r.SM) !== '' ? { status: str(r.SM).padStart(2, '0') } : {}),
    ...(r['Válido até'] != null ? { validade: dk(r['Válido até']) || str(r['Válido até']).slice(0, 10) } : {}),
  }));
}

/** Coluna do planejador MRP no cadastro do SAP (o nome varia conforme o layout da transação). */
export function planejadorCol(row: Row): string | undefined {
  const keys = Object.keys(row);
  return keys.find((k) => /planejador\s*mrp|planej\.?\s*mrp|plnj\.?\s*mrp|^pl\.?\s*mrp$|^mrp\s*controller$|^dispo$/i.test(k.trim()))
    ?? keys.find((k) => /planejador/i.test(k));
}

export function parseAjustes(d: ArrayBuffer | Uint8Array): AjusteRow[] {
  const rows = readSheet(d);
  requireCols(rows, 'ajustes', ['MATERIAL', 'LT FAB', 'LT NEST', 'LT TERC', 'Ciclo DDMRP', 'CICLO DESEJ.', 'DIAS DEMANDA', 'TIPO DE DIAS', 'CALCULAR ITEM', 'LT PMP']);
  return rows.filter((r) => r.MATERIAL != null).map((r) => ({
    material: str(r.MATERIAL), calcular: str(r['CALCULAR ITEM']),
    ltFab: num(r['LT FAB']), ltNest: num(r['LT NEST']), ltTerc: num(r['LT TERC']),
    cicloDdmrp: num(r['Ciclo DDMRP']), cicloDesejado: num(r['CICLO DESEJ.']), ltPmp: num(r['LT PMP']),
    diasDemanda: num(r['DIAS DEMANDA']), tipoDia: str(r['TIPO DE DIAS']).toUpperCase() === 'CORRIDO' ? 'CORRIDO' : 'UTIL',
  }));
}

export function parseGrupos(d: ArrayBuffer | Uint8Array): GroupProfile[] {
  return readSheet(d).filter((r) => r.UNIDADE).map((r) => ({
    unidade: str(r.UNIDADE), tipoMaterial: str(r.TIPO_MATERIAL),
    varLimInf: num(r['VAR LIM INF']), varLimSup: num(r['VAR LIM SUP']), varL: num(r['VAR L']), varM: num(r['VAR M']), varH: num(r['VAR H']),
    dltLimInf: num(r['DLT LIM INF']), dltLimSup: num(r['DLT LIM SUP']), dltS: num(r['DLT S']), dltM: num(r['DLT M']), dltL: num(r['DLT L']),
  }));
}

export function parseDaf(d: ArrayBuffer | Uint8Array): DafRow[] {
  return readSheet(d).flatMap((r) => {
    const inicio = date(r['DT.INÍCIO']), fim = date(r['DT.FIM']);
    return inicio && fim ? [{ material: str(r['CÓDIGO']), inicio, fim, fator: num(r['%']), unidade: str(r.Unidade ?? ''), obs: str(r['descrição'] ?? '') }] : [];
  });
}

export function parseCalendario(d: ArrayBuffer | Uint8Array): Set<string> {
  return new Set(readSheet(d).flatMap((r) => Object.values(r)).map(date).filter((x): x is Date => !!x)
    .map((x) => x.toISOString().slice(0, 10)));
}

export function parseEstrutura(d: ArrayBuffer | Uint8Array): BomRow[] {
  const rows = readSheet(d);
  requireCols(rows, 'estrutura', ['Material', 'Nível', 'Componente', 'Quantidade Unitária']);
  return rows.map((r) => ({ pai: str(r.Material), nivel: num(r['Nível']), componente: str(r.Componente), qtd: num(r['Quantidade Unitária']) }));
}

export function parseCarteira(d: ArrayBuffer | Uint8Array): OrderLine[] {
  const rows = readSheet(d, 'Data');
  requireCols(rows, 'demanda', ['Material', 'Data de remessa', 'Quantidade pendente']);
  return rows.flatMap((r) => {
    const data = date(r['Data de remessa']);
    return data ? [{ material: str(r.Material), data, qtd: num(r['Quantidade pendente']) }] : [];
  });
}

export function parseEstoque(d: ArrayBuffer | Uint8Array): StockRow[] {
  const rows = readSheet(d);
  requireCols(rows, 'estoque', ['Material', 'Depósito', 'Utilização livre', 'Controle qualidade']);
  return rows.map((r) => ({ material: str(r.Material), deposito: str(r['Depósito']) || null, livre: num(r['Utilização livre']), qualidade: num(r['Controle qualidade']) }));
}

export function parseKanban(d: ArrayBuffer | Uint8Array): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of readSheet(d)) if (r.Material != null) m.set(str(r.Material), (m.get(str(r.Material)) ?? 0) + num(r['Qtd.Kanban']));
  return m;
}

export function parseNips(d: ArrayBuffer | Uint8Array): NipRow[] {
  const rows = readSheet(d);
  requireCols(rows, 'nips', ['Material', 'Qtd.plan.']);
  return rows.map((r) => ({ material: str(r.Material), qtd: num(r['Qtd.plan.']), nip: str(r['PlanoNeces.']), data: dk(r['Rem/FimBas']) }));
}

/**
 * Custo unitário por material (custo.XLSX do SAP). "Preço Unitário" já vem por unidade de medida básica
 * (preço médio móvel ou standard, conforme o controle de preços, dividido pela unidade de preço "por").
 * Quando o material aparece mais de uma vez, fica o maior preço (caso raro: 5 em 341 mil em 09/12/2026).
 */
export function parseCusto(d: ArrayBuffer | Uint8Array): Map<string, number> {
  // Arquivo grande (≈340 mil linhas): lê enxuto, em listas, só as colunas usadas.
  // Custo da análise = custo standard ("Prç.standard" ÷ "por", por UMB) — decisão do Eduardo (10/12).
  // Sem standard (0 ou vazio), usa o "Preço Unitário" do relatório.
  const wb = XLSX.read(d, { dense: true, cellText: false, cellNF: false, cellStyles: false, cellHTML: false });
  const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  const h = (rows[0] ?? []).map((x) => str(x));
  const im = h.indexOf('Material'), is = h.indexOf('Prç.standard'), ipor = h.indexOf('por'), ip = h.indexOf('Preço Unitário');
  if (im < 0 || (is < 0 && ip < 0)) throw new Error('custo: colunas não encontradas: Material, Prç.standard');
  const out = new Map<string, number>();
  for (let i = 1; i < rows.length; i++) {
    const m = str(rows[i][im]);
    const por = ipor >= 0 ? num(rows[i][ipor]) : 1;
    const std = is >= 0 ? num(rows[i][is]) / (por > 0 ? por : 1) : 0;
    const p = std > 0 ? std : ip >= 0 ? num(rows[i][ip]) : 0;
    if (m && Number.isFinite(p) && p > (out.get(m) ?? -1)) out.set(m, p);
  }
  return out;
}

/** Saldo em aberto de ordens por material: OPs (separando as ordens DDMRP, tipos ZDD*) e OCs. */
export interface OrdensAbertas { op: number; opDD: number; oc: number; lista: OrdemAberta[] }
/** Uma ordem em aberto: OP (número, conclusão base, tipo) ou OC (pedido/item, remessa, fornecedor). */
export interface OrdemAberta { k: 'OP' | 'OC'; n: string; d: string; q: number; x: string }

/**
 * OPs abertas (ops.XLSX): saldo = quantidade da ordem − fornecida − refugo confirmado (mínimo 0).
 * Confere com ops_saldos.xlsx do modelo de referência em 1.925 de 1.930 itens (09/12/2026).
 */
export function parseOps(d: ArrayBuffer | Uint8Array, out = new Map<string, OrdensAbertas>()): Map<string, OrdensAbertas> {
  const rows = readSheet(d);
  requireCols(rows, 'ops', ['Material', 'Tipo de ordem', 'Quantidade da ordem', 'Qtd.fornecida', 'Quantidade de refugo confirmada']);
  for (const r of rows) {
    const m = str(r.Material); if (!m) continue;
    const q = Math.max(0, num(r['Quantidade da ordem']) - num(r['Qtd.fornecida']) - num(r['Quantidade de refugo confirmada']));
    if (!q) continue;
    const o = out.get(m) ?? { op: 0, opDD: 0, oc: 0, lista: [] };
    const tipo = str(r['Tipo de ordem']);
    o.op += q; if (/^ZDD/i.test(tipo)) o.opDD += q;
    o.lista.push({ k: 'OP', n: str(r.Ordem), d: dk(r['Data de conclusão base']), q, x: tipo });
    out.set(m, o);
  }
  return out;
}

/** OCs abertas (ocs.XLSX): saldo = "Entrada/Nec." por linha de pedido. Confere 100% com ocs_saldos.xlsx (09/12/2026). */
export function parseOcs(d: ArrayBuffer | Uint8Array, out = new Map<string, OrdensAbertas>()): Map<string, OrdensAbertas> {
  const rows = readSheet(d);
  requireCols(rows, 'ocs', ['Material', 'Entrada/Nec.']);
  for (const r of rows) {
    const m = str(r.Material); const q = num(r['Entrada/Nec.']);
    if (!m || !q) continue;
    const o = out.get(m) ?? { op: 0, opDD: 0, oc: 0, lista: [] };
    o.oc += q; out.set(m, o);
    const it = str(r.Item);
    o.lista.push({ k: 'OC', n: str(r.Pedido) + (it ? `/${it}` : ''), d: dk(r['Rem/FimBas']), q, x: str(r['Nome do Fornecedor']) });
  }
  return out;
}

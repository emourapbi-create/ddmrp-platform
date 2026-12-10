/**
 * Calcula a demanda (carteira + explosão da estrutura) direto dos XLSX do SAP e:
 *  1) confere a explosão reproduzindo a janela antiga (DIAS_DEMANDA / TIPO_DIA por item);
 *  2) calcula o ADU do piloto (30 dias corridos, sem dias bloqueados) e compara com o antigo.
 * Uso: npx tsx scripts/from-sap.ts <pasta-do-dia> [AAAA-MM-DD]
 */
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { aduFromDemand, dailyDemand, explosionFactors, horizonDays, resolveDemandParams, stockByItem, nipsByItem, qualifiedDemand, type DafRow, type TipoDia } from '../src/engine';

const dir = process.argv[2];
const hoje = new Date((process.argv[3] ?? new Date().toISOString().slice(0, 10)) + 'T00:00:00Z');
const sheet = (p: string, name?: string) => {
  const wb = XLSX.read(readFileSync(join(dir, p)), { cellDates: true, dense: true });
  return XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[name ?? wb.SheetNames[0]], { defval: null });
};
const toUtc = (v: any) => (v instanceof Date ? new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())) : null);
const num = (v: any) => (v == null || v === '' ? 0 : Number(v));

const bom = sheet('0.Relatorios SAP/estrutura.xlsx').map((r) => ({
  pai: String(r.Material), nivel: num(r['Nível']), componente: String(r.Componente), qtd: num(r['Quantidade Unitária']),
}));
const orders = sheet('0.Relatorios SAP/demanda.xlsx', 'Data').flatMap((r) => {
  const data = toUtc(r['Data de remessa']);
  return data ? [{ material: String(r.Material), data, qtd: num(r['Quantidade pendente']) }] : [];
});
const bloqueados = new Set(
  sheet('5.Arquivos Manuais/calendario.xlsx').flatMap((r) => Object.values(r)).map(toUtc).filter(Boolean)
    .map((d) => (d as Date).toISOString().slice(0, 10)),
);
const dem = dailyDemand(orders, explosionFactors(bom));
console.log(`Estrutura: ${bom.length} linhas | Carteira: ${orders.length} linhas | Itens com demanda: ${dem.size} | Dias bloqueados: ${bloqueados.size}`);

// Parâmetros por item: espelho do cadastro atual (ajustes.xlsx) + DAF vigente (daf.xlsx)
const cadastro = new Map<string, { diasDemanda?: number; tipoDia?: TipoDia }>();
for (const r of sheet('5.Arquivos Manuais/ajustes.xlsx'))
  if (r.MATERIAL) cadastro.set(String(r.MATERIAL), { diasDemanda: num(r['DIAS DEMANDA']), tipoDia: r['TIPO DE DIAS'] as TipoDia });
const daf: DafRow[] = sheet('5.Arquivos Manuais/daf.xlsx').flatMap((r) => {
  const inicio = toUtc(r['DT.INÍCIO']), fim = toUtc(r['DT.FIM']);
  return inicio && fim ? [{ material: String(r['CÓDIGO']), inicio, fim, fator: num(r['%']) }] : [];
});

const params = sheet('4.Relatorios Python/parametros.xlsx');
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(b));
let okN = 0, okCompat = 0, okDaf = 0, okCfg = 0, comDemanda = 0, somaNovo = 0, somaAntigo = 0;
for (const r of params) {
  const mat = String(r.Material);
  const p = resolveDemandParams(mat, String(r.TIPO_MATERIAL), hoje, cadastro, daf);
  if (p.diasDemanda === num(r.DIAS_DEMANDA) && p.tipoDia === r.TIPO_DIA) okCfg++;
  if (close(p.daf, num(r.DAF))) okDaf++;
  const antigo = num(r.MEDIA_CARTEIRA);
  const novo = p.diasDemanda > 0 ? aduFromDemand(dem.get(mat), horizonDays(hoje, p.diasDemanda, bloqueados, p.tipoDia)).adu : 0;
  if (close(novo, antigo)) okN++;
  // Modo compatível: o modelo antigo soma N+1 dias do horizonte (incluindo fins de semana entre eles) e divide por N
  let compat = 0;
  if (p.diasDemanda > 0) {
    const h = horizonDays(hoje, p.diasDemanda + 1, bloqueados, p.tipoDia);
    const fim = h[h.length - 1];
    const all = horizonDays(hoje, 4000, bloqueados, 'CORRIDO').filter((k) => k <= fim);
    compat = aduFromDemand(dem.get(mat), all).total / p.diasDemanda;
  }
  if (close(compat, antigo)) okCompat++;
  if (antigo > 0) { comDemanda++; somaNovo += novo; somaAntigo += antigo; }
}
const pct = (a: number, b: number) => ((100 * a) / b).toFixed(1) + '%';
console.log(`Parâmetros espelhados (dias + tipo de dia): ${pct(okCfg, params.length)} | DAF vigente: ${pct(okDaf, params.length)}`);
console.log(`ADU regra limpa (N dias / N) igual ao antigo: ${pct(okN, params.length)}`);
console.log(`ADU modo compatível (N+1 dias / N) igual ao antigo: ${pct(okCompat, params.length)}`);
console.log(`ADU total limpo/antigo = ${(somaNovo / somaAntigo).toFixed(3)}`);

// Posição: estoque, NIPs e demanda qualificada
const kanban = new Map<string, number>();
for (const r of sheet('0.Relatorios SAP/kanban lift.xlsx'))
  if (r.Material != null) kanban.set(String(r.Material), (kanban.get(String(r.Material)) ?? 0) + num(r['Qtd.Kanban']));
const estoque = stockByItem(sheet('0.Relatorios SAP/estoque.XLSX').map((r) => ({
  material: String(r.Material), deposito: r['Depósito'] ? String(r['Depósito']) : null,
  livre: num(r['Utilização livre']), qualidade: num(r['Controle qualidade']),
})), kanban);
const nips = nipsByItem(sheet('0.Relatorios SAP/nips.XLSX').map((r) => ({ material: String(r.Material), qtd: num(r['Qtd.plan.']) })));
let okE = 0, okN2 = 0, okFl = 0;
for (const r of params) {
  const mat = String(r.Material);
  const e = estoque.get(mat) ?? 0, n = nips.get(mat) ?? 0;
  if (close(e, num(r.ESTOQUE))) okE++;
  if (close(n, num(r.NIPs))) okN2++;
  const fl = e + n - qualifiedDemand(dem.get(mat), hoje);
  if (close(fl, num(r.FLUXO_LIQUIDO))) okFl++;
}
console.log(`Estoque igual ao antigo: ${pct(okE, params.length)} | NIPs: ${pct(okN2, params.length)} | Fluxo líquido: ${pct(okFl, params.length)}`);

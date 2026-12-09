/**
 * Calcula a demanda (carteira + explosão da estrutura) direto dos XLSX do SAP e:
 *  1) confere a explosão reproduzindo a janela antiga (DIAS_DEMANDA / TIPO_DIA por item);
 *  2) calcula o ADU do piloto (30 dias corridos, sem dias bloqueados) e compara com o antigo.
 * Uso: npx tsx scripts/adu-from-sap.ts <pasta-do-dia> [AAAA-MM-DD]
 */
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { aduFromDemand, dailyDemand, explosionFactors, horizonDays, type TipoDia } from '../src/engine';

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

const params = sheet('4.Relatorios Python/parametros.xlsx');
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(b));
const h30 = horizonDays(hoje, 30, bloqueados, 'CORRIDO');
let antigoOk = 0, comDemanda = 0, somaNovo = 0, somaAntigo = 0, dentro10 = 0;
for (const r of params) {
  const mat = String(r.Material);
  const n = num(r.DIAS_DEMANDA), tipo = (r.TIPO_DIA as TipoDia) ?? 'CORRIDO';
  const antigo = num(r.MEDIA_CARTEIRA);
  const recalcAntigo = n > 0 ? aduFromDemand(dem.get(mat), horizonDays(hoje, n, bloqueados, tipo)).adu : 0;
  if (close(recalcAntigo, antigo)) antigoOk++;
  const novo = aduFromDemand(dem.get(mat), h30).adu;
  if (antigo > 0) { comDemanda++; somaNovo += novo; somaAntigo += antigo; if (Math.abs(novo / antigo - 1) < 0.1) dentro10++; }
}
const pct = (a: number, b: number) => ((100 * a) / b).toFixed(1) + '%';
console.log(`Janela antiga reproduzida (média de carteira): ${pct(antigoOk, params.length)} de ${params.length} itens`);
console.log(`ADU 30 dias corridos vs antigo: ${pct(dentro10, comDemanda)} dos itens com demanda ficam a ±10%; ADU total novo/antigo = ${(somaNovo / somaAntigo).toFixed(3)}`);

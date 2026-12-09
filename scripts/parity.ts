/**
 * Teste de paridade: recalcula o buffer de cada item a partir das entradas
 * gravadas em 4.Relatorios Python/parametros.xlsx e compara com as saídas do modelo atual.
 * Uso: npx tsx scripts/parity.ts <pasta-do-dia>
 */
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { calcBuffer, type GroupProfile, type ItemInput } from '../src/engine';

const dir = process.argv[2];
if (!dir) { console.error('informe a pasta do dia'); process.exit(1); }
const read = (p: string) => {
  const wb = XLSX.read(readFileSync(join(dir, p)), { cellDates: true });
  return XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[wb.SheetNames[0]], { defval: null });
};
const n = (v: any) => (v === null || v === '' || v === undefined ? 0 : Number(v));

const groups = new Map<string, GroupProfile>();
for (const r of read('5.Arquivos Manuais/parametros_de_grupo.xlsx')) {
  if (!r.UNIDADE) continue;
  groups.set(`${r.UNIDADE}|${r.TIPO_MATERIAL}`, {
    unidade: r.UNIDADE, tipoMaterial: r.TIPO_MATERIAL,
    varLimInf: n(r['VAR LIM INF']), varLimSup: n(r['VAR LIM SUP']),
    varL: n(r['VAR L']), varM: n(r['VAR M']), varH: n(r['VAR H']),
    dltLimInf: n(r['DLT LIM INF']), dltLimSup: n(r['DLT LIM SUP']),
    dltS: n(r['DLT S']), dltM: n(r['DLT M']), dltL: n(r['DLT L']),
  });
}

const rows = read('4.Relatorios Python/parametros.xlsx');
const fields: [string, string][] = [
  ['dlt', 'DLT'], ['aduAjustado', 'ADU x DAF'], ['taxaVariabilidade', 'TAXA VARIABILIDADE DA DEMANDA'],
  ['hml', 'HML'], ['fatorVar', 'FATOR VAR'], ['lms', 'LMS'], ['fatorDlt', 'FATOR DLT'],
  ['y', 'Y'], ['r1', 'R1'], ['r2', 'R2'], ['r', 'R'], ['g1', 'G1'], ['g2', 'G2'], ['g3', 'G3'], ['g', 'G'],
  ['tor', 'TOR'], ['toy', 'TOY'], ['tog', 'TOG'], ['fluxoLiquido', 'FLUXO_LIQUIDO'],
  ['prioridade', 'PRIORIDADE%'], ['nipSugerida', 'NIP_SUGERIDA'],
];
const ok: Record<string, number> = {}; const fails: Record<string, string[]> = {};
const eq = (a: any, b: any) => typeof a === 'string' ? a === b
  : Math.abs(a - n(b)) <= 1e-6 * Math.max(1, Math.abs(a));

for (const r of rows) {
  const g = groups.get(`${r['Denominação']}|${r.TIPO_MATERIAL}`);
  if (!g) { (fails.grupo ??= []).push(r.Material); continue; }
  const input: ItemInput = {
    material: String(r.Material), unidade: r['Denominação'], tipoMaterial: r.TIPO_MATERIAL,
    ltFab: n(r['LT FAB']), ltNest: n(r['LT NEST']), ltTerc: n(r['LT TERC']), cicloDdmrp: n(r['Ciclo DDMRP']),
    tem: n(r.TEM), pep: n(r.PEP), ltPmp: n(r['LT PMP']),
    moq: n(r['TamMínLote']), loteMultiplo: n(r['ValArredond.']), cicloDesejado: n(r['CICLO DESEJ.']),
    mediaCarteira: n(r.MEDIA_CARTEIRA), mediaConsumo: n(r.MEDIA_CONSUMO),
    desvCarteira: n(r.DESV_CARTEIRA), desvConsumo: n(r.DESV_CONSUMO), daf: n(r.DAF),
    estoque: n(r.ESTOQUE), ordensAbertas: n(r.NIPs), demandaQualificada: n(r.DEMANDA_HOJE_REAL),
  };
  const out = calcBuffer(input, g) as any;
  for (const [k, col] of fields) {
    if (eq(out[k], r[col])) ok[k] = (ok[k] ?? 0) + 1;
    else (fails[k] ??= []).push(`${r.Material}: calc=${out[k]} modelo=${r[col]}`);
  }
}
console.log(`Itens: ${rows.length}`);
for (const [k] of fields) {
  const o = ok[k] ?? 0;
  console.log(`${k.padEnd(18)} ${((100 * o) / rows.length).toFixed(1).padStart(5)}%  falhas=${rows.length - o}` +
    (fails[k]?.length ? `  ex: ${fails[k][0]}` : ''));
}

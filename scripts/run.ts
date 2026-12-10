/**
 * Roda o piloto DDMRP de ponta a ponta a partir da pasta do dia e compara com parametros.xlsx.
 * Uso: npx tsx scripts/run.ts <pasta-do-dia> <AAAA-MM-DD> [saida.xlsx]
 *  Imprime duas comparações: com o ADU novo e com o ADU antigo injetado (confere o resto da cadeia).
 */
import * as XLSX from 'xlsx';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as P from '../src/pipeline';

const [dir, dia, saida] = process.argv.slice(2);
const f = (p: string) => readFileSync(join(dir, p));
const t0 = Date.now();
const inp: P.PilotInputs = {
  hoje: new Date(dia + 'T00:00:00Z'),
  cadastro: P.parseCadastro(f('0.Relatorios SAP/cadastro.XLSX')),
  ajustes: P.parseAjustes(f('5.Arquivos Manuais/ajustes.xlsx')),
  grupos: P.parseGrupos(f('5.Arquivos Manuais/parametros_de_grupo.xlsx')),
  daf: P.parseDaf(f('5.Arquivos Manuais/daf.xlsx')),
  bloqueados: P.parseCalendario(f('5.Arquivos Manuais/calendario.xlsx')),
  estrutura: P.parseEstrutura(f('0.Relatorios SAP/estrutura.xlsx')),
  carteira: P.parseCarteira(f('0.Relatorios SAP/demanda.xlsx')),
  estoque: P.parseEstoque(f('0.Relatorios SAP/estoque.XLSX')),
  kanban: P.parseKanban(f('0.Relatorios SAP/kanban lift.xlsx')),
  nips: P.parseNips(f('0.Relatorios SAP/nips.XLSX')),
};
const res = P.runPilot(inp);
console.log(`Itens calculados: ${res.length} em ${((Date.now() - t0) / 1000).toFixed(1)} s | com erro: ${res.filter((r) => r.erro).length}`);

const old = new Map(P.readSheet(f('4.Relatorios Python/parametros.xlsx')).map((r) => [String(r.Material), r]));
const fields: [keyof P.PilotRow, string][] = [['dlt', 'DLT'], ['aduAjustado', 'ADU x DAF'], ['hml', 'HML'], ['lms', 'LMS'],
  ['tor', 'TOR'], ['toy', 'TOY'], ['tog', 'TOG'], ['fluxoLiquido', 'FLUXO_LIQUIDO'], ['nipSugerida', 'NIP_SUGERIDA']];
const dataOk = (rows: P.PilotRow[]) => rows.filter((r) => { const o = old.get(r.material); return o?.DATA_ENTREGA instanceof Date && r.nipSugerida > 0; })
  .map((r) => { const o = old.get(r.material)!.DATA_ENTREGA as Date; const k = new Date(Date.UTC(o.getFullYear(), o.getMonth(), o.getDate())).toISOString().slice(0, 10); return k === r.dataEntrega; });
const eq = (a: any, b: any) => (typeof a === 'string' ? a === b : Math.abs(a - Number(b ?? 0)) <= 1e-4 * Math.max(1, Math.abs(a)));
function compare(rows: P.PilotRow[], label: string) {
  const ok = new Map<string, number>(); let n = 0;
  for (const r of rows) {
    const o = old.get(r.material); if (!o || r.erro) continue; n++;
    for (const [k, c] of fields) if (eq(r[k], o[c])) ok.set(k as string, (ok.get(k as string) ?? 0) + 1);
  }
  console.log(`\n${label} (${n} itens também no modelo antigo)`);
  for (const [k] of fields) console.log(`  ${String(k).padEnd(14)} ${((100 * (ok.get(k as string) ?? 0)) / n).toFixed(1)}%`);
}
compare(res, 'Com ADU novo (N dias / N)');
const aduOld = new Map([...old].map(([m, r]) => [m, { adu: Number(r.ADU ?? 0), desvio: Number(r.DESV_ADU ?? 0) }]));
const resOld = P.runPilot({ ...inp, aduOverride: aduOld });
compare(resOld, 'Com ADU antigo injetado (confere o resto da cadeia)');
const d = dataOk(resOld); console.log(`  dataEntrega    ${((100 * d.filter(Boolean).length) / d.length).toFixed(1)}% de ${d.length} ordens`);
writeFileSync('/tmp/carga_antigo.txt', P.cargaTxt(resOld));

if (saida) {
  const rows = res.map((r) => ({
    Material: r.material, Descrição: r.item.descricao, Unidade: r.item.unidade, Tipo: r.item.tipoMaterial, UMB: r.item.umb,
    DLT: r.dlt, ADU: r.adu, DAF: r.daf, 'ADU ajustado': r.aduAjustado, HML: r.hml, LMS: r.lms,
    Vermelho: r.r, Amarelo: r.y, Verde: r.g, TOR: r.tor, TOY: r.toy, TOG: r.tog,
    Estoque: r.estoque, NIPs: r.nips, 'Fluxo líquido': r.fluxoLiquido, 'Prioridade %': r.prioridade,
    Zona: r.zona, 'NIP sugerida': r.nipSugerida, Erro: r.erro ?? '',
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'DDMRP');
  writeFileSync(saida, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  console.log(`\nResultado gravado em ${saida}`);
}

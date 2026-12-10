/**
 * Gera uma pasta do dia FICTÍCIA no layout dos relatórios do SAP e dos arquivos manuais,
 * para testar a aplicação sem dados da empresa. Uso: npx tsx scripts/make-sample.ts <pasta> [AAAA-MM-DD] [itens]
 */
import * as XLSX from 'xlsx';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'sample';
const hoje = new Date((process.argv[3] ?? '2026-12-10') + 'T12:00:00');
const N = Number(process.argv[4] ?? 400);
mkdirSync(dir, { recursive: true });
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const save = (name: string, rows: any[], sheet = 'Sheet1') => {
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows, { cellDates: true }), sheet);
  XLSX.writeFile(wb, join(dir, name));
};
const day = (n: number) => { const d = new Date(hoje); d.setDate(d.getDate() + n); return d; };
const UN = ['Agrícola', 'Automotivo', 'Construção', 'Rodoviário'];
const TM: Array<[string, string, string]> = [['ZFE1', 'E', 'PRODUTO-PRONTO'], ['ZHA1', 'E', 'MANUFATURADO'], ['ZHA1', 'F', 'TERCERIZADO'], ['ZRO1', 'F', 'MATERIA-PRIMA']];
const NOMES = ['Suporte', 'Chapa', 'Longarina', 'Travessa', 'Reforço', 'Mão francesa', 'Bobina aço', 'Barra', 'Tubo', 'Cantoneira'];

const items = Array.from({ length: N }, (_, i) => {
  const [tmat, sup, tipo] = TM[i % 4]; const u = pick(UN);
  return { mat: String(100000 + i).padStart(18, '0'), tmat, sup, tipo, u, desc: `${pick(NOMES)} ${String.fromCharCode(65 + (i % 26))}${i}`, umb: tipo === 'MATERIA-PRIMA' ? 'KG' : 'PC' };
});
save('cadastro.xlsx', items.map((it) => ({ Material: it.mat, 'Planejador MRP': 'P' + (UN.indexOf(it.u) + 1) + (it.tipo === 'MATERIA-PRIMA' ? 'M' : 'F'), 'Texto breve de material': it.desc, Denominação: it.u, Família: 'F' + (1 + (Number(it.mat) % 5)), TMat: it.tmat, 'TipSupr.': it.sup, UMB: it.umb, TEM: pick([0, 1, 2]), PEP: pick([2, 5, 10, 20]), TamMínLote: pick([0, 0, 10, 50, 100]), 'ValArredond.': pick([0, 5, 10, 25]) })));
save('custo.xlsx', items.map((it) => ({ Material: it.mat, 'Preço Unitário': Math.round((it.tipo === 'MATERIA-PRIMA' ? 2 + rnd() * 40 : 30 + rnd() * 400) * 100) / 100 })));
save('ajustes.xlsx', items.map((it, i) => ({ MATERIAL: it.mat, 'CALCULAR ITEM': i % 37 === 0 ? 'MRP' : 'DDMRP', 'LT FAB': it.tipo === 'MANUFATURADO' || it.tipo === 'PRODUTO-PRONTO' ? pick([2, 3, 5]) : 0, 'LT NEST': 0, 'LT TERC': it.tipo === 'TERCERIZADO' ? pick([7, 10, 15]) : 0, 'Ciclo DDMRP': 1, 'CICLO DESEJ.': pick([5, 10]), 'LT PMP': 0, 'DIAS DEMANDA': it.tipo === 'MATERIA-PRIMA' ? 30 : 25, 'TIPO DE DIAS': it.tipo === 'MATERIA-PRIMA' ? 'CORRIDO' : 'UTIL' })));
save('parametros_de_grupo.xlsx', [...UN, 'Outros'].flatMap((u) => TM.map(([, , t]) => ({ UNIDADE: u, TIPO_MATERIAL: t, 'VAR LIM INF': 0.75, 'VAR LIM SUP': 1.5, 'VAR L': 0.1, 'VAR M': 0.2, 'VAR H': 0.4, 'DLT LIM INF': 10, 'DLT LIM SUP': 20, 'DLT S': 0.6, 'DLT M': 0.4, 'DLT L': 0.25 }))));
save('daf.xlsx', [{ CÓDIGO: items[1].mat, 'DT.INÍCIO': day(-5), 'DT.FIM': day(40), '%': 1.2 }]);
save('calendario.xlsx', [{ Data: day(15) }, { Data: day(22) }]);
// Estrutura: cada produto pronto usa 2 matérias-primas e 1 manufaturado
const by = (t: string) => items.filter((x) => x.tipo === t);
const mps = by('MATERIA-PRIMA'), mans = by('MANUFATURADO');
save('estrutura.xlsx', by('PRODUTO-PRONTO').flatMap((p) => [
  { Material: p.mat, Nível: 1, Componente: pick(mans).mat, 'Quantidade Unitária': pick([1, 2]) },
  { Material: p.mat, Nível: 2, Componente: pick(mps).mat, 'Quantidade Unitária': Math.round(rnd() * 80) / 10 + 0.5 },
  { Material: p.mat, Nível: 2, Componente: pick(mps).mat, 'Quantidade Unitária': Math.round(rnd() * 40) / 10 + 0.2 },
]));
const cart: any[] = [];
for (const it of items) {
  if (it.tipo === 'MATERIA-PRIMA' || rnd() < 0.2) continue;
  const lines = 2 + Math.floor(rnd() * 10);
  for (let k = 0; k < lines; k++) cart.push({ Material: it.mat, 'Data de remessa': day(Math.floor(rnd() * 40) - 3), 'Quantidade pendente': 1 + Math.floor(rnd() * 40) });
}
save('demanda.xlsx', cart, 'Data');
save('estoque.xlsx', items.flatMap((it) => (rnd() < 0.1 ? [] : [{ Material: it.mat, Depósito: 'D001', 'Utilização livre': Math.floor(rnd() * (it.tipo === 'MATERIA-PRIMA' ? 4000 : 300)), 'Controle qualidade': rnd() < 0.1 ? 10 : 0 }])));
save('kanban lift.xlsx', [{ Material: String(Number(items[2].mat)), 'Qtd.Kanban': 5 }]);
save('nips.xlsx', items.flatMap((it) => (rnd() < 0.25 ? [{ Material: it.mat, 'Qtd.plan.': 10 + Math.floor(rnd() * 200), 'PlanoNeces.': `DDPMP${60000 + Math.floor(rnd() * 9999)}`, 'Rem/FimBas': day(Math.floor(rnd() * 30) - 10) }] : [])));
// Consumo real (saídas de estoque, quantidade negativa) nos últimos 100 dias, mais irregular que a carteira.
const cons: any[] = [];
for (const it of items) {
  if (rnd() < 0.1) continue;
  for (let k = 1; k <= 100; k++) if (rnd() < 0.35) cons.push({ Material: it.mat, 'Tipo de movimento': '261', 'Data de entrada': day(-k), 'Qtd.  UM registro': -(1 + Math.floor(rnd() * rnd() * 120)), 'UM registro': it.umb });
}
save('consumo.xlsx', cons, 'Data');
console.log(`Pasta fictícia em ${dir}: ${N} itens, ${cart.length} linhas de carteira.`);
// Ordens abertas no SAP (OPs para fabricados, OCs para comprados), para a aderência.
save('ops.xlsx', items.filter((it) => it.tipo !== 'MATERIA-PRIMA' && rnd() < 0.5).map((it, i) => {
  const q = pick([50, 100, 200, 400]); const f = Math.floor(q * pick([0, 0, 0.3, 0.6]));
  return { Material: it.mat, 'Tipo de ordem': pick(['ZDD1', 'ZDD1', 'ZPP2']), 'Quantidade da ordem': q, 'Qtd.fornecida': f, 'Quantidade de refugo confirmada': 0, Ordem: String(10000000000 + i), 'Data de conclusão base': day(Math.floor(rnd() * 30) - 12) };
}));
save('ocs.xlsx', items.filter((it) => it.tipo === 'MATERIA-PRIMA' && rnd() < 0.5).map((it, i) => ({ Pedido: String(4500000000 + i), Item: '10', Material: it.mat, 'Entrada/Nec.': pick([20, 50, 100, 300]), 'Rem/FimBas': day(Math.floor(rnd() * 30) - 8), 'Nome do Fornecedor': pick(['Fornecedor A', 'Fornecedor B', 'Fornecedor C']) })));

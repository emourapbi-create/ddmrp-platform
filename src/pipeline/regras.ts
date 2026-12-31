/**
 * Regras de negócio da V3 (planilha "Regras de Negócio DDMRP V3", time Bruning, 10/12/2026):
 * status do material, duplicados do cadastro, terceirizados pela estrutura e log de inconsistências.
 */
import type { BomRow, CadastroRow, OrderLine, AjusteRow } from '../engine';

/** BR-ITEM-002: status do material (SM) considerados no cálculo. */
export const STATUS_OK = ['02', '03', '06', '07', '08', '10', '23'];
export const statusOk = (s?: string) => !s || STATUS_OK.includes(s.padStart(2, '0'));

/** BR-ITEM-003: uma linha por material; com duplicados, fica a de maior validade (Válido até). */
export function dedupCadastro(rows: CadastroRow[]): { rows: CadastroRow[]; duplicados: string[] } {
  const by = new Map<string, CadastroRow>(); const dup = new Set<string>();
  for (const r of rows) {
    const o = by.get(r.material);
    if (!o) { by.set(r.material, r); continue; }
    dup.add(r.material);
    if ((r.validade ?? '') > (o.validade ?? '')) by.set(r.material, r);
  }
  return { rows: [...by.values()], duplicados: [...dup] };
}

/**
 * BR-ITEM-013 a 015: item terceirizado = algum filho imediato na estrutura está na lista de terceirizados.
 * A estrutura do SAP vem explodida a partir do topo: o pai de uma linha de nível N é o último componente de nível N−1 (ou o topo).
 */
export function tercPorEstrutura(estrutura: BomRow[], lista: Set<string>): Set<string> {
  const out = new Set<string>();
  let topo = '', pilha: string[] = [];
  for (const r of estrutura) {
    if (r.pai !== topo) { topo = r.pai; pilha = [topo]; }
    const l = Math.max(1, Math.round(r.nivel));
    const pai = pilha[l - 1] ?? topo;
    pilha[l] = r.componente; pilha.length = l + 1;
    if (lista.has(r.componente)) out.add(pai);
  }
  return out;
}

export interface Inconsistencia { tipo: string; material: string; detalhe?: string }
export const TIPOS_INC: Record<string, string> = {
  status: 'Status do material fora da lista (fica fora do cálculo)',
  semCadastro: 'DDMRP nos parâmetros sem linha no cadastro SAP (fica fora do cálculo)',
  dltZero: 'DDMRP com DLT zero (fica fora do cálculo)',
  demandaSemCadastro: 'Material com demanda que não está no cadastro SAP',
  demandaSemEstrutura: 'Material com demanda sem estrutura',
  duplicado: 'Material duplicado no cadastro SAP (ficou a linha de maior validade)',
  semPerfil: 'Item sem perfil de buffer para a unidade e o desacoplamento',
};

/** BR-ITEM-023 a 025 e afins: log do que ficou de fora ou merece conferência na carga do dia. */
export function inconsistencias(cadastro: CadastroRow[], ajustes: AjusteRow[], carteira: OrderLine[], estrutura: BomRow[], duplicados: string[]): Inconsistencia[] {
  const out: Inconsistencia[] = [];
  const cad = new Map(cadastro.map((c) => [c.material, c]));
  const topos = new Set(estrutura.map((r) => r.pai));
  for (const a of ajustes) {
    if (a.calcular.trim().toUpperCase() !== 'DDMRP') continue;
    const c = cad.get(a.material);
    if (!c) { out.push({ tipo: 'semCadastro', material: a.material }); continue; }
    if (!statusOk(c.status)) out.push({ tipo: 'status', material: a.material, detalhe: `status ${c.status}` });
    const dlt = a.ltFab + a.ltNest + a.ltTerc + a.cicloDdmrp + a.ltPmp + c.tem + c.pep;
    if (!(dlt > 0)) out.push({ tipo: 'dltZero', material: a.material });
  }
  const comDemanda = new Set(carteira.filter((o) => o.qtd > 0).map((o) => o.material));
  for (const m of comDemanda) {
    if (!cad.has(m)) out.push({ tipo: 'demandaSemCadastro', material: m });
    if (!topos.has(m)) out.push({ tipo: 'demandaSemEstrutura', material: m });
  }
  for (const m of duplicados) out.push({ tipo: 'duplicado', material: m });
  return out;
}

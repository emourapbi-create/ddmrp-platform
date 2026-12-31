/**
 * Mestre do item a partir do cadastro SAP (cadastro.XLSX) + parâmetros manuais (ajustes.xlsx).
 * Validado em 09/12/2026 contra parametros.xlsx: 100% dos campos iguais nos 4.486 itens DDMRP.
 */

export type TipoMaterial = 'PRODUTO-PRONTO' | 'MANUFATURADO' | 'TERCERIZADO' | 'CONSUMIVEL' | 'MATERIA-PRIMA' | 'OUTRO';

/** Classificação pelo tipo de material SAP (TMat) e tipo de suprimento (E = fabricado, F = comprado). */
export function classifyTipoMaterial(tmat: string, tipSupr: string): TipoMaterial {
  const t = tmat.trim().toUpperCase(), s = tipSupr.trim().toUpperCase();
  if (t.startsWith('ZFE')) return 'PRODUTO-PRONTO';
  if (t.startsWith('ZHA')) return s === 'F' ? 'TERCERIZADO' : 'MANUFATURADO';
  if (t.startsWith('ZHI')) return 'CONSUMIVEL';
  if (t.startsWith('ZRO')) return 'MATERIA-PRIMA';
  return 'OUTRO';
}

/** Linha relevante do cadastro SAP. */
export interface CadastroRow {
  material: string; descricao: string; unidade: string; familia: string;
  tmat: string; tipSupr: string; umb: string;
  tem: number; pep: number; moq: number; loteMultiplo: number;
  /** Planejador MRP do SAP (quando o relatório traz a coluna). */
  planejador?: string;
  /** Status do material no SAP (SM, 2 dígitos) e fim da validade do cadastro (AAAA-MM-DD). */
  status?: string; validade?: string;
}

/** Linha relevante do ajustes.xlsx. */
export interface AjusteRow {
  material: string; calcular: string; // DDMRP | MRP | PMP
  ltFab: number; ltNest: number; ltTerc: number; cicloDdmrp: number; cicloDesejado: number; ltPmp: number;
  diasDemanda: number; tipoDia: 'CORRIDO' | 'UTIL';
}

export interface ItemMaster extends CadastroRow, Omit<AjusteRow, 'material'> {
  tipoMaterial: TipoMaterial;
}

/** Itens do piloto: estão no cadastro e no ajustes com CALCULAR ITEM = DDMRP (PMP e MRP ficam fora). */
export function buildItemMaster(cadastro: CadastroRow[], ajustes: AjusteRow[]): ItemMaster[] {
  const cad = new Map<string, CadastroRow>();
  for (const c of cadastro) if (!cad.has(c.material)) cad.set(c.material, c); // cadastro pode repetir o item
  const out: ItemMaster[] = [];
  for (const a of ajustes) {
    if (a.calcular.trim().toUpperCase() !== 'DDMRP') continue;
    const c = cad.get(a.material);
    if (!c) continue;
    out.push({ ...c, ...a, material: c.material, tipoMaterial: classifyTipoMaterial(c.tmat, c.tipSupr) });
  }
  return out;
}

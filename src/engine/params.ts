import type { TipoDia } from './demand';

/** Parâmetros de demanda por item (base: ajustes.xlsx e daf.xlsx do modelo atual). */
export interface ItemDemandParams {
  material: string;
  diasDemanda: number; // janela do ADU, em dias do tipo abaixo
  tipoDia: TipoDia;
  daf: number;         // fator de ajuste de demanda vigente (1 = sem ajuste)
}

/** Linha de daf.xlsx: fator por item com período de vigência. */
export interface DafRow { material: string; inicio: Date; fim: Date; fator: number; unidade?: string; obs?: string }

export const DIAS_DEMANDA_PADRAO = 30;

/** Regra geral: matéria-prima em dias corridos, os demais em dias úteis. */
export function tipoDiaPadrao(tipoMaterial: string): TipoDia {
  return /MAT[EÉ]RIA|^MP$/i.test(tipoMaterial.trim()) ? 'CORRIDO' : 'UTIL';
}

/** DAF vigente na data (o último cadastrado vence se houver sobreposição). */
export function dafVigente(rows: DafRow[], material: string, data: Date): number {
  let f = 1;
  for (const r of rows) if (r.material === material && r.inicio <= data && data <= r.fim) f = r.fator;
  return f;
}

export function resolveDemandParams(
  material: string, tipoMaterial: string, data: Date,
  cadastro: Map<string, { diasDemanda?: number; tipoDia?: TipoDia }>, daf: DafRow[],
): ItemDemandParams {
  const c = cadastro.get(material);
  return {
    material,
    diasDemanda: c?.diasDemanda ?? DIAS_DEMANDA_PADRAO,
    tipoDia: c?.tipoDia ?? tipoDiaPadrao(tipoMaterial),
    daf: dafVigente(daf, material, data),
  };
}

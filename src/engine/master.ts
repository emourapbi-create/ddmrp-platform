/**
 * Cadastro mestre da plataforma (Eduardo, 10/12/2026):
 *  - Perfil de buffer (faixas de DLT e de variabilidade com seus fatores LTF e VF) em três camadas:
 *    item  ›  planejador MRP do SAP (por ponto de desacoplamento)  ›  unidade de negócio × ponto de desacoplamento.
 *    Cada campo vale da camada mais específica que o preencheu.
 *  - Parâmetros do item (DLT, lotes, janela do ADU…) com valor base do SAP/ajustes e alteração por item.
 */
import type { GroupProfile } from './types';
import type { TipoDia } from './demand';

/** Faixas e fatores de um perfil, sem a chave. */
export type FactorProfile = Omit<GroupProfile, 'unidade' | 'tipoMaterial'>;
export const PROFILE_FIELDS: Array<keyof FactorProfile> = ['dltLimInf', 'dltLimSup', 'dltS', 'dltM', 'dltL', 'varLimInf', 'varLimSup', 'varL', 'varM', 'varH'];

/** Perfil de um planejador MRP para um ponto de desacoplamento. Campos ausentes herdam da unidade × tipo. */
export interface PlannerProfile extends Partial<FactorProfile> { planejador: string; tipoMaterial: string }

/** Parâmetros do item que podem ser alterados no cadastro. Ausente = vale o valor do SAP / ajustes. */
export interface ItemParams {
  ltFab?: number; ltNest?: number; ltTerc?: number; cicloDdmrp?: number; tem?: number; pep?: number; ltPmp?: number;
  moq?: number; loteMultiplo?: number; cicloDesejado?: number;
  diasDemanda?: number; tipoDia?: TipoDia; daf?: number;
  /** Faixas próprias do item; campos ausentes herdam do planejador / unidade. */
  perfil?: Partial<FactorProfile>;
}
export const ITEM_FIELDS: Array<Exclude<keyof ItemParams, 'perfil'>> = ['ltFab', 'ltNest', 'ltTerc', 'cicloDdmrp', 'tem', 'pep', 'ltPmp', 'moq', 'loteMultiplo', 'cicloDesejado', 'diasDemanda', 'tipoDia', 'daf'];

export type ProfileSource = 'item' | 'planejador' | 'unidade';

export interface MasterData {
  /** Perfis base (unidade × tipo). Se vazio, vale o parametros_de_grupo.xlsx do dia. */
  base?: GroupProfile[];
  planejadores?: PlannerProfile[];
  itens?: Map<string, ItemParams>;
}

const has = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/**
 * Perfil efetivo do item. Devolve também de qual camada veio cada campo
 * (a origem do perfil é a camada mais específica que preencheu algum campo).
 */
export function resolveProfile(
  unidade: string, tipoMaterial: string, planejador: string,
  base: Map<string, GroupProfile>, planners: Map<string, PlannerProfile>, item?: Partial<FactorProfile>,
): { perfil: GroupProfile; origem: ProfileSource } | null {
  const b = base.get(`${unidade}|${tipoMaterial}`) ?? base.get(`Outros|${tipoMaterial}`);
  if (!b) return null;
  const p = planejador ? planners.get(`${planejador}|${tipoMaterial}`) : undefined;
  const out: GroupProfile = { ...b };
  let origem: ProfileSource = 'unidade';
  for (const f of PROFILE_FIELDS) {
    if (p && has(p[f])) { out[f] = p[f] as number; origem = 'planejador'; }
  }
  for (const f of PROFILE_FIELDS) {
    if (item && has(item[f])) { out[f] = item[f] as number; origem = 'item'; }
  }
  return { perfil: out, origem };
}

/** Confere se as faixas fazem sentido (limite inferior ≤ superior, fatores ≥ 0). '' se ok. */
export function validaPerfil(p: Partial<FactorProfile>): string {
  for (const f of PROFILE_FIELDS) if (p[f] != null && (!has(p[f]) || (p[f] as number) < 0)) return `Valor inválido em ${f}.`;
  if (has(p.dltLimInf) && has(p.dltLimSup) && p.dltLimInf! > p.dltLimSup!) return 'O limite inferior de DLT passa do superior.';
  if (has(p.varLimInf) && has(p.varLimSup) && p.varLimInf! > p.varLimSup!) return 'O limite inferior de variabilidade passa do superior.';
  return '';
}

/** Aplica os parâmetros alterados do item sobre os valores do SAP / ajustes. */
export function applyItemParams<T extends Record<string, any>>(base: T, p?: ItemParams): T {
  if (!p) return base;
  const out: Record<string, any> = { ...base };
  for (const f of ITEM_FIELDS) {
    const v = p[f];
    if (f === 'tipoDia' ? v === 'CORRIDO' || v === 'UTIL' : has(v)) out[f] = v;
  }
  return out as T;
}

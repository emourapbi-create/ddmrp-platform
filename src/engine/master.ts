/**
 * Cadastro mestre da plataforma (Eduardo, 10/12/2026):
 *  - Perfil de buffer (faixas de DLT e de variabilidade com seus fatores LTF e VF), cadastro próprio da plataforma:
 *    padrão por unidade de negócio × ponto de desacoplamento, replicado numa matriz
 *    unidade × ponto de desacoplamento × planejador MRP (cada linha com valores completos, que o planejador pode mudar).
 *    O item pode ter faixas próprias por cima. Ordem: item › matriz › padrão da unidade (› padrão "Outros").
 *  - Parâmetros do item (DLT, lotes, janela do ADU…) com valor base do SAP/ajustes e alteração por item.
 */
import type { GroupProfile } from './types';
import type { TipoDia } from './demand';

/** Faixas e fatores de um perfil, sem a chave. */
export type FactorProfile = Omit<GroupProfile, 'unidade' | 'tipoMaterial'>;
/** Padrão da parcela mínima de dias com consumo: 5% de 90 dias, ou seja, ao menos 5 dias. Abaixo, fator neutro. */
export const AMOSTRAS_PADRAO = 0.05;
export const PROFILE_FIELDS: Array<Exclude<keyof FactorProfile, 'amostras'>> = ['dltLimInf', 'dltLimSup', 'dltS', 'dltM', 'dltL', 'varLimInf', 'varLimSup', 'varL', 'varM', 'varH'];

/** Linha da matriz: perfil completo de um planejador MRP numa unidade e ponto de desacoplamento. */
export interface MatrixProfile extends GroupProfile { planejador: string }
export const matrixKey = (unidade: string, tipoMaterial: string, planejador: string) => `${unidade}|${tipoMaterial}|${planejador}`;

/** Linhas que faltam na matriz para as combinações de itens, criadas com o padrão da unidade × ponto. */
export function completaMatriz(
  matriz: MatrixProfile[], base: GroupProfile[], combos: Iterable<{ unidade: string; tipoMaterial: string; planejador: string }>,
): MatrixProfile[] {
  const have = new Set(matriz.map((m) => matrixKey(m.unidade, m.tipoMaterial, m.planejador)));
  const b = new Map(base.map((g) => [`${g.unidade}|${g.tipoMaterial}`, g]));
  const out: MatrixProfile[] = [];
  for (const c of combos) {
    const k = matrixKey(c.unidade, c.tipoMaterial, c.planejador);
    const g = b.get(`${c.unidade}|${c.tipoMaterial}`) ?? b.get(`Outros|${c.tipoMaterial}`);
    if (have.has(k) || !g) continue;
    have.add(k);
    out.push({ ...g, unidade: c.unidade, tipoMaterial: c.tipoMaterial, planejador: c.planejador });
  }
  return out;
}

/** Perfil igual nos dez campos e no mínimo de amostras? */
export const sameProfile = (a: Partial<FactorProfile>, b: Partial<FactorProfile>) => PROFILE_FIELDS.every((f) => a[f] === b[f]) && (a.amostras ?? AMOSTRAS_PADRAO) === (b.amostras ?? AMOSTRAS_PADRAO);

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
  /** Padrão por unidade × ponto de desacoplamento. */
  base?: GroupProfile[];
  /** Matriz unidade × ponto de desacoplamento × planejador. */
  matriz?: MatrixProfile[];
  itens?: Map<string, ItemParams>;
}

const has = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/**
 * Perfil efetivo do item. Devolve também de qual camada veio cada campo
 * (a origem do perfil é a camada mais específica que preencheu algum campo).
 */
export function resolveProfile(
  unidade: string, tipoMaterial: string, planejador: string,
  base: Map<string, GroupProfile>, matriz: Map<string, MatrixProfile>, item?: Partial<FactorProfile>,
): { perfil: GroupProfile; origem: ProfileSource } | null {
  const m = matriz.get(matrixKey(unidade, tipoMaterial, planejador));
  const b = m ?? base.get(`${unidade}|${tipoMaterial}`) ?? base.get(`Outros|${tipoMaterial}`);
  if (!b) return null;
  const out = { unidade, tipoMaterial } as GroupProfile;
  for (const f of PROFILE_FIELDS) out[f] = b[f];
  out.amostras = b.amostras ?? AMOSTRAS_PADRAO;
  let origem: ProfileSource = m ? 'planejador' : 'unidade';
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
  if (p.amostras != null && !(p.amostras >= 0 && p.amostras <= 1)) return 'O mínimo de dias com consumo vai de 0 a 100%.';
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

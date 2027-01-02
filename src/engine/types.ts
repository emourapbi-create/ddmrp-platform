/** Perfil de buffer por Unidade × Tipo de material (parametros_de_grupo.xlsx). */
export interface GroupProfile {
  unidade: string;
  tipoMaterial: string;
  varLimInf: number; // abaixo disto (estrito) = L
  varLimSup: number; // acima disto (estrito) = H
  varL: number; varM: number; varH: number;
  dltLimInf: number; // DLT <= isto = S
  dltLimSup: number; // DLT > isto = L
  dltS: number; dltM: number; dltL: number;
  /** Parcela mínima dos dias da janela com consumo (0 a 1) para a variabilidade sair só do consumo; abaixo, compõe com a demanda. Ausente = padrão. */
  amostras?: number;
}

/** Entradas de um item já consolidadas (mestre + ajustes manuais + demanda/posição). */
export interface ItemInput {
  material: string;
  unidade: string;
  tipoMaterial: string;
  // Lead time (dias) — componentes somados no DLT
  ltFab: number; ltNest: number; ltTerc: number; cicloDdmrp: number;
  tem: number; pep: number; ltPmp: number;
  // Lotes
  moq: number;            // TamMínLote
  loteMultiplo: number;   // ValArredond.
  cicloDesejado: number;  // CICLO DESEJ. (dias)
  // Demanda
  mediaCarteira: number; mediaConsumo: number;
  desvCarteira: number; desvConsumo: number;
  daf: number;            // fator de ajuste de demanda (1 = sem ajuste)
  /** Taxa de variabilidade já calculada (ex.: CV do consumo real de 90 dias); ausente = desvio ÷ ADU da carteira. */
  taxaVar?: number;
  // Posição
  estoque: number;
  ordensAbertas: number;  // NIPs + OPs + OCs em aberto
  demandaQualificada: number; // demanda de hoje/atraso + picos qualificados
}

export type HML = 'H' | 'M' | 'L';
export type LMS = 'L' | 'M' | 'S';

export interface BufferResult {
  material: string;
  dlt: number;
  adu: number; aduAjustado: number; desvAdu: number;
  taxaVariabilidade: number; hml: HML; fatorVar: number;
  lms: LMS; fatorDlt: number;
  y: number; r1: number; r2: number; r: number;
  g1: number; g2: number; g3: number; g: number;
  tor: number; toy: number; tog: number;
  fluxoLiquido: number;
  prioridade: number;     // FL / TOG
  nipSugerida: number;    // > 0 = ordem; < 0 = excesso sobre o TOG
  zona: 'VERMELHO' | 'AMARELO' | 'VERDE' | 'EXCESSO';
}

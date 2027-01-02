import type { BufferResult, GroupProfile, HML, ItemInput, LMS } from './types';

/** Decoupled Lead Time: soma de todos os componentes de lead time do item. */
export function calcDlt(i: ItemInput): number {
  return i.ltFab + i.ltNest + i.ltTerc + i.cicloDdmrp + i.tem + i.pep + i.ltPmp;
}

/** ADU: média de carteira + média de consumo (a janela define qual vem preenchida). */
export function calcAdu(i: ItemInput): { adu: number; desv: number } {
  return { adu: i.mediaCarteira + i.mediaConsumo, desv: i.desvCarteira + i.desvConsumo };
}

export function classifyVariability(taxa: number, adu: number, g: GroupProfile, neutra = false): { hml: HML; fator: number } {
  let hml: HML = 'M';
  if (adu > 0 && !neutra) hml = taxa < g.varLimInf ? 'L' : taxa > g.varLimSup ? 'H' : 'M';
  const fator = hml === 'L' ? g.varL : hml === 'H' ? g.varH : g.varM;
  return { hml, fator };
}

export function classifyLeadTime(dlt: number, g: GroupProfile): { lms: LMS; fator: number } {
  const lms: LMS = dlt <= g.dltLimInf ? 'S' : dlt > g.dltLimSup ? 'L' : 'M';
  const fator = lms === 'S' ? g.dltS : lms === 'L' ? g.dltL : g.dltM;
  return { lms, fator };
}

/** Cálculo completo do buffer DDMRP de um item. */
export function calcBuffer(i: ItemInput, g: GroupProfile): BufferResult {
  const dlt = calcDlt(i);
  const { adu, desv } = calcAdu(i);
  const aduAj = adu * i.daf;
  const taxa = i.taxaVar ?? (adu > 0 ? desv / adu : 0);
  const v = classifyVariability(taxa, aduAj, g, i.varNeutra);
  const l = classifyLeadTime(dlt, g);

  const y = aduAj * dlt;
  const r1 = y * l.fator;
  const r2 = r1 * v.fator;
  const r = r1 + r2;
  const g1 = i.moq;
  const g2 = aduAj * i.cicloDesejado;
  const g3 = r1;
  const gz = aduAj > 0 ? Math.max(g1, g2, g3) : 0; // sem demanda, sem verde
  const tor = r, toy = tor + y, tog = toy + gz;

  const fl = i.estoque + i.ordensAbertas - i.demandaQualificada;
  const prioridade = tog > 0 ? fl / tog : 1;
  const gap = tog - fl;
  // Sem buffer (TOG = 0) não há sugestão; acima do TOY não se pede; abaixo, pede TOG − FL.
  const nip = tog <= 0 || (fl > toy && gap > 0) ? 0 : Math.round(gap);

  const zona = fl <= tor ? 'VERMELHO' : fl <= toy ? 'AMARELO' : fl <= tog ? 'VERDE' : 'EXCESSO';
  return {
    material: i.material, dlt, adu, aduAjustado: aduAj, desvAdu: desv,
    taxaVariabilidade: taxa, hml: v.hml, fatorVar: v.fator, lms: l.lms, fatorDlt: l.fator,
    y, r1, r2, r, g1, g2, g3, g: gz, tor, toy, tog,
    fluxoLiquido: fl, prioridade, nipSugerida: nip, zona,
  };
}

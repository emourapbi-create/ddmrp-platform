import { describe, expect, it } from 'vitest';
import { buildItemMaster, classifyTipoMaterial } from '../src/engine';

describe('mestre do item', () => {
  it('classifica tipo de material', () => {
    expect(classifyTipoMaterial('ZFE1', 'E')).toBe('PRODUTO-PRONTO');
    expect(classifyTipoMaterial('ZHA1', 'E')).toBe('MANUFATURADO');
    expect(classifyTipoMaterial('ZHA2', 'X')).toBe('MANUFATURADO');
    expect(classifyTipoMaterial('ZHA1', 'F')).toBe('TERCERIZADO');
    expect(classifyTipoMaterial('ZHI1', 'F')).toBe('CONSUMIVEL');
    expect(classifyTipoMaterial('ZRO2', 'F')).toBe('MATERIA-PRIMA');
  });
  it('só entram itens DDMRP presentes no cadastro', () => {
    const cad = { descricao: '', unidade: 'Agrícola', familia: '', tmat: 'ZRO1', tipSupr: 'F', umb: 'KG', tem: 2, pep: 10, moq: 50, loteMultiplo: 50 };
    const aj = { ltFab: 0, ltNest: 0, ltTerc: 0, cicloDdmrp: 0, cicloDesejado: 10, ltPmp: 0, diasDemanda: 30, tipoDia: 'CORRIDO' as const };
    const m = buildItemMaster(
      [{ material: 'A', ...cad }, { material: 'B', ...cad }],
      [{ material: 'A', calcular: 'DDMRP', ...aj }, { material: 'B', calcular: 'PMP', ...aj }, { material: 'C', calcular: 'DDMRP', ...aj }],
    );
    expect(m.map((x) => x.material)).toEqual(['A']);
    expect(m[0].tipoMaterial).toBe('MATERIA-PRIMA');
  });
});

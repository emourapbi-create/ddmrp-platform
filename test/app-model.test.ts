import { describe, expect, it } from 'vitest';
import { ajustaLote, alertaEstoque, cargaAprovadas, chunkRows, docId, kpis, validaDecisao, type AppRow, type Decision } from '../src/app/model';

const row = (o: Partial<AppRow>): AppRow => ({
  m: 'M1', d: 'Item', u: 'Agrícola', t: 'MATERIA-PRIMA', fam: '', umb: 'KG', dlt: 10, adu: 5, daf: 1, hml: 'M', lms: 'S',
  tor: 50, toy: 100, tog: 150, est: 60, ab: 0, fl: 60, pr: 0.4, z: 'AMARELO', sug: 90, de: '2026-12-20',
  moq: 0, lm: 0, cd: 0, dd: 30, td: 'CORRIDO', dm: [], err: '', pl: '', po: 'unidade', alt: [], lt: [], pf: [], tx: 0, ...o,
});
const dec = (o: Partial<Decision>): Decision => ({ m: 'M1', st: 'aprovada', q: 90, de: '2026-12-20', sug: 90, mot: '', by: 'u1', at: '', ...o });

describe('carga SAP só com aprovadas', () => {
  it('usa a quantidade e a data decididas e ignora pendentes e recusadas', () => {
    const rows = [row({ m: 'A' }), row({ m: 'B' }), row({ m: 'C' }), row({ m: 'D' })];
    const d = new Map([['A', dec({ m: 'A' })], ['B', dec({ m: 'B', st: 'ajustada', q: 100, de: '2026-12-22' })], ['C', dec({ m: 'C', st: 'recusada', q: 0 })]]);
    const { txt, linhas } = cargaAprovadas(rows, d);
    expect(linhas).toBe(2);
    expect(txt).toBe('MATERIAL\tTIPO\tDATA\tQUANTITY\tUOM\r\nA\t1\t20.12.2026\t90\tKG\r\nB\t1\t22.12.2026\t100\tKG\r\n');
  });
});

describe('decisões', () => {
  it('exige motivo para recusa e ajuste e data não anterior à rodada', () => {
    expect(validaDecisao('recusada', 0, '', '', '2026-12-10')).toMatch(/motivo/);
    expect(validaDecisao('ajustada', 10, '2026-12-12', '', '2026-12-10')).toMatch(/motivo/);
    expect(validaDecisao('aprovada', 10, '2026-12-09', '', '2026-12-10')).toMatch(/anterior/);
    expect(validaDecisao('aprovada', 0, '2026-12-12', '', '2026-12-10')).toMatch(/maior que zero/);
    expect(validaDecisao('aprovada', 10, '2026-12-12', '', '2026-12-10')).toBe('');
  });
  it('arredonda ao lote mínimo e múltiplo', () => {
    expect(ajustaLote(37, 50, 25)).toBe(50);
    expect(ajustaLote(77, 50, 25)).toBe(100);
    expect(ajustaLote(77, 0, 0)).toBe(77);
  });
});

describe('alertas de execução', () => {
  it('classifica o estoque físico contra o vermelho', () => {
    expect(alertaEstoque(row({ est: 0 }))).toBe('SEM ESTOQUE');
    expect(alertaEstoque(row({ est: 20 }))).toBe('CRITICO');
    expect(alertaEstoque(row({ est: 50 }))).toBe('ABAIXO DO VERMELHO');
    expect(alertaEstoque(row({ est: 51 }))).toBeNull();
    expect(alertaEstoque(row({ tor: 0, est: 0 }))).toBeNull();
  });
});

describe('gravação', () => {
  it('divide a rodada em blocos abaixo do limite e conta as zonas', () => {
    const rows = Array.from({ length: 3000 }, (_, i) => row({ m: String(i).padStart(18, '0'), z: i % 2 ? 'VERMELHO' : 'VERDE', sug: i % 2 ? 10 : 0 }));
    const ch = chunkRows(rows, 100_000);
    expect(ch.flat().length).toBe(3000);
    for (const c of ch) expect(JSON.stringify(c).length).toBeLessThan(100_000);
    expect(kpis(rows)).toMatchObject({ VERMELHO: 1500, VERDE: 1500, ordens: 1500, qtdOrdens: 15000 });
    expect(docId('ABC/1 2')).toBe('ABC_1_2');
  });
});

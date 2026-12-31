import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseConsumoStream, streamSheet, variabilidadeConsumo } from '../src/pipeline/bigsheet';

const book = (rows: any[], opts: any) => {
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Data');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', ...opts }));
};
const rows = [
  { Material: 'A&B', 'Data de entrada': 46364, 'Qtd.  UM registro': -7 },
  { Material: 'A&B', 'Data de entrada': 46364, 'Qtd.  UM registro': -3 },
  { Material: '000123', 'Data de entrada': 46300, 'Qtd.  UM registro': 2 },
];

describe('leitura em fluxo de XLSX grande', () => {
  for (const [nome, opts] of [['strings compartilhadas + deflate', { bookSST: true, compression: true }], ['strings inline, sem compressão', {}]] as const) {
    it(nome, async () => {
      const got: any[] = [];
      const n = await streamSheet(book(rows, opts), (i, c) => got.push(c));
      expect(n).toBe(4);
      expect(got[0]).toEqual(['Material', 'Data de entrada', 'Qtd.  UM registro']);
      expect(got[1]).toEqual(['A&B', 46364, -7]);
      expect(got[3][0]).toBe('000123');
    });
  }
  it('consumo diário com sinal invertido e janela de datas', async () => {
    const r = await parseConsumoStream(book(rows, { bookSST: true, compression: true }), '2026-12-01', '2026-12-31');
    expect(r.porDia.get('A&B')!.get('2026-12-08')).toBe(10);
    expect(r.porDia.has('000123')).toBe(false); // fora da janela
    expect(r.primeira).toBe('2026-10-05');
  });
  it('CV do consumo com dias sem consumo valendo zero', () => {
    const v = variabilidadeConsumo(new Map([['d1', 4]]), ['d1', 'd2']);
    expect(v.media).toBe(2); expect(v.desvio).toBe(2); expect(v.cv).toBe(1);
    expect(variabilidadeConsumo(undefined, ['d1']).cv).toBeNull();
  });
});

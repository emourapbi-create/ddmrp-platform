import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseCusto } from '../src/pipeline';

const book = (rows: any[]) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'S');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
};

describe('custo', () => {
  it('usa o custo standard por UMB e cai no preço unitário sem standard', () => {
    const c = parseCusto(book([
      { Material: 'A', 'Prç.standard': 24.31, por: 1, 'Preço Unitário': 29.13 },
      { Material: 'B', 'Prç.standard': 1500, por: 1000, 'Preço Unitário': 2 },
      { Material: 'C', 'Prç.standard': 0, por: 1, 'Preço Unitário': 7.5 },
    ]));
    expect(c.get('A')).toBe(24.31);
    expect(c.get('B')).toBeCloseTo(1.5);
    expect(c.get('C')).toBe(7.5);
  });
});

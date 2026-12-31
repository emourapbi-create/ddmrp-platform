import { describe, expect, it } from 'vitest';
import { serieBuffer, type HistRow } from '../src/app/hist';

describe('série histórica do buffer', () => {
  const h = (m: string, u: string, tor: number, toy: number, tog: number, est: number, ab: number, pu: number, err = 0): HistRow => [m, u, 'MATERIA-PRIMA', '505', tor, toy, tog, est, ab, pu, 1, 0, err, 4, 1];
  it('soma camadas e estoque + NIPs a custo, só itens com buffer no filtro', () => {
    const dias = [{ id: '2026-12-16', rows: [h('1', 'A', 10, 20, 30, 15, 5, 2), h('2', 'B', 1, 2, 3, 1, 0, 10), h('3', 'A', 0, 0, 0, 99, 0, 1), h('4', 'A', 5, 5, 5, 5, 5, 0)] }];
    const [p] = serieBuffer(dias, (x) => x.u === 'A');
    expect(p).toMatchObject({ tor: 20, toy: 40, tog: 60, est: 30, comp: 10, pos: 40, n: 2, semCusto: 1 });
    const [q] = serieBuffer(dias, (x) => x.u === 'A', 'ordens');
    expect(q).toMatchObject({ tog: 60, est: 30, comp: 10, pos: 40 });
  });
});

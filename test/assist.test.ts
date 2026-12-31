import { describe, expect, it } from 'vitest';
import { executa, filtra, zonaDe } from '../src/app/assist';
import type { AppRow } from '../src/app/model';

const row = (o: Partial<AppRow>): AppRow => ({ m: '1', d: 'x', u: 'Agrícola', t: 'MATERIA-PRIMA', fam: 'F', umb: 'PC', dlt: 5, adu: 10, daf: 1, hml: 'M', lms: 'S',
  tor: 50, toy: 100, tog: 150, est: 80, ab: 0, fl: 80, pr: 80 / 150, z: 'AMARELO', sug: 70, de: '2026-12-15', moq: 0, lm: 0, cd: 0, dd: 30, td: 'U', dm: [], err: '',
  pl: '505', po: '', alt: [], lt: [], pf: [], tx: 0.5, pu: 2, op: 0, opd: 0, oc: 0, ...o });

describe('ferramentas do assistente', () => {
  const rows = [row({}), row({ m: '2', fl: 400, est: 400, z: 'EXCESSO', sug: 0, pl: '550' }), row({ m: '3', tog: 0, tor: 0, toy: 0, z: '', sug: 0 })];
  const dec = new Map();
  it('filtra por zona com sem buffer', () => {
    expect(filtra(rows, { zona: ['SEM BUFFER'] }).map((r) => r.m)).toEqual(['3']);
    expect(zonaDe(rows[1])).toBe('EXCESSO');
    expect(filtra(rows, { planejador: ['505'], com_disparo: true }).map((r) => r.m)).toEqual(['1']);
  });
  it('lista por OTOG em R$ e resume', () => {
    const l: any = executa('listar_itens', { ordenar_por: 'otog_valor', limite: 1 }, rows, dec);
    expect(l.itens[0].material).toBe('2'); expect(l.itens[0].otog_valor).toBe(500);
    const s: any = executa('resumo', {}, rows, dec);
    expect(s.por_zona).toEqual({ AMARELO: 1, EXCESSO: 1, 'SEM BUFFER': 1 });
    expect(s.valores_rs.disparo).toBe(140);
    const g: any = executa('agrupar', { por: 'planejador' }, rows, dec);
    expect(g.grupos.length).toBe(2);
    expect((executa('detalhe_item', { material: '0002' }, rows, dec) as any).material).toBe('2');
  });
});

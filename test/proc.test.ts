import { describe, expect, it } from 'vitest';
import { ajDaVersao, difParams, mergePend, verParams, type Pend } from '../src/app/proc';
import { emptyConfig, type AjusteCad } from '../src/app/model';

const aj = (m: string, ltFab = 1): AjusteCad => ({ m, calc: 'DDMRP', ltFab, ltNest: 0, ltTerc: 0, cicloDdmrp: 0, ltPmp: 0, cicloDes: 10, diasDem: 25, tipoDia: 'UTIL' });

describe('pendências da carga', () => {
  it('abre, mantém, fecha sozinha e reabre', () => {
    const d1 = mergePend([], [{ tipo: 'status', material: 'A', detalhe: 'status 04' }, { tipo: 'dltZero', material: 'B' }], '2026-12-09', 'u');
    expect(d1.map((p) => p.st)).toEqual(['aberta', 'aberta']);
    const d2 = mergePend(d1, [{ tipo: 'status', material: 'A' }], '2026-12-10', 'u');
    const a2 = d2.find((p) => p.m === 'A')!, b2 = d2.find((p) => p.m === 'B')!;
    expect(a2.vezes).toBe(2); expect(a2.last).toBe('2026-12-10');
    expect(b2.st).toBe('resolvida'); expect(b2.auto).toBe(true);
    const cur: Pend[] = [a2, b2];
    const d3 = mergePend(cur, [{ tipo: 'status', material: 'A' }, { tipo: 'dltZero', material: 'B' }], '2026-12-11', 'u');
    const b3 = d3.find((p) => p.m === 'B')!;
    expect(b3.st).toBe('aberta'); expect(b3.reab).toBe(true); expect(b3.auto).toBeUndefined();
  });
});

describe('versões do processo', () => {
  it('guarda só o que mudou no cadastro de parâmetros e reconstrói a versão', () => {
    const retrato = [aj('A'), aj('B'), aj('C')];
    const atual = [aj('A'), aj('B', 5), aj('D')];
    const p = verParams(emptyConfig(), [], atual, retrato);
    expect(p.ajMud.map((a) => a.m)).toEqual(['B', 'D']); expect(p.ajRem).toEqual(['C']);
    expect(ajDaVersao(retrato, p)).toEqual(atual);
    const p0 = verParams(emptyConfig(), [], retrato, retrato);
    expect(difParams(p0, p)).toEqual(['Parâmetros de 3 itens no cadastro']);
    expect(difParams(p0, { ...p0, cfg: { ...p0.cfg, daf: [{ m: 'A', f: 1.2, ini: '2026-01-01', fim: '2026-12-31' }] } })).toEqual(['DAF']);
  });
});

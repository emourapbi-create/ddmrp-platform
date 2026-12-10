import { useMemo, useState } from 'preact/hooks';
import { indAdd, indPct, indZero, type AppRow, type Ind } from '../model';
import type { Ctx } from './ctx';
import { joinSel, nf0 } from './parts';
import { TIPO_LABEL } from './perfis';

const brlC = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const pc = (x: number | null) => (x == null ? '·' : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(x * 100)}%`);
const ORDEM_T = ['MATERIA-PRIMA', 'TERCERIZADO', 'MANUFATURADO', 'PRODUTO-PRONTO', 'CONSUMIVEL'];
const ordT = (a: string, b: string) => ((ORDEM_T.indexOf(a) + 99) % 99) - ((ORDEM_T.indexOf(b) + 99) % 99) || a.localeCompare(b);

interface Node { key: string; label: string; level: number; u?: string; t?: string; pl?: string; ind: Ind; kids: Map<string, Node> }
const node = (key: string, label: string, level: number, o: Partial<Node> = {}): Node => ({ key, label, level, ind: indZero(), kids: new Map(), ...o });

type Met = 'otog' | 'disp' | 'crit' | 'exc' | 'ade';
const MET: Array<{ k: Met; nome: string; dica: string; cls: string; g: 'plan' | 'exec' }> = [
  { k: 'otog', nome: 'OTOG', dica: 'Itens com fluxo líquido acima do TOG ÷ itens com buffer. Valor = excesso acima do TOG × custo.', cls: 'mb-blu', g: 'plan' },
  { k: 'disp', nome: 'Disparo no amarelo', dica: 'Quanto do amarelo os disparos consomem: (disparo − verde) × custo ÷ amarelo × custo, nos itens com disparo. Valor = excedente além do verde × custo.', cls: 'mb-yel', g: 'plan' },
  { k: 'ade', nome: 'Aderência ao plano', dica: '1 − desvio ÷ planejado, a custo (planejado = NIPs abertas + disparo). Valor = potencial de corte.', cls: 'mb-grn', g: 'plan' },
  { k: 'crit', nome: 'Críticos na execução', dica: 'Itens com estoque abaixo da metade do vermelho (ou zerado) ÷ itens com buffer. Valor = falta até o estoque mínimo × custo.', cls: 'mb-red', g: 'exec' },
  { k: 'exc', nome: 'Excesso na execução', dica: 'Itens com estoque acima do TOG da execução (vermelho + verde) ÷ itens com buffer. Valor = estoque acima desse limite × custo.', cls: 'mb-blu', g: 'exec' },
];

const GN = { plan: 'Planejamento', exec: 'Execução' };

/** Resumo: total › unidade › ponto de desacoplamento › planejador, com os cinco índices que levam às abas. */
export function Resumo({ ctx, base, escopo }: { ctx: Ctx; base: AppRow[]; escopo: { u: string; t: string; pl: string } }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(['T']));
  const total = useMemo(() => {
    const T = node('T', 'Total geral', 0);
    for (const r of base) {
      const d = ctx.decisions.get(r.m);
      const u = r.u || 'sem unidade', t = r.t || 'sem tipo', pl = r.pl || 'sem planejador';
      const U = T.kids.get(u) ?? T.kids.set(u, node(`T/${u}`, u, 1, { u })).get(u)!;
      const Tp = U.kids.get(t) ?? U.kids.set(t, node(`${U.key}/${t}`, TIPO_LABEL[t] ?? t, 2, { u, t })).get(t)!;
      const P = Tp.kids.get(pl) ?? Tp.kids.set(pl, node(`${Tp.key}/${pl}`, pl, 3, { u, t, pl })).get(pl)!;
      for (const n of [T, U, Tp, P]) indAdd(n.ind, r, d);
    }
    return T;
  }, [base, ctx.decisions]);
  const semOrdens = !base.some((r) => r.op != null);

  const go = (n: Node, k: Met) => {
    const u = n.u ?? escopo.u, t = n.t ?? escopo.t, pl = n.pl ?? escopo.pl;
    if (k === 'otog') ctx.nav('planejamento', { 'p.u': u, 'p.t': t, 'p.pl': pl, 'p.z': 'EXCESSO', 'p.sit': '', 'p.sort': 'otog', 'p.dir': '-1' });
    else if (k === 'disp') ctx.nav('planejamento', { 'p.u': u, 'p.t': t, 'p.pl': pl, 'p.z': '', 'p.sit': 'atrasados', 'p.sort': 'atraso', 'p.dir': '-1' });
    else if (k === 'crit') ctx.nav('execucao', { 'e.u': u, 'e.t': t, 'e.pl': pl, 'e.st': joinSel(['ruptura', 'critico']) });
    else if (k === 'exc') ctx.nav('execucao', { 'e.u': u, 'e.t': t, 'e.pl': pl, 'e.st': 'excesso' });
    else ctx.nav('aderencia', { 'd.u': u, 'd.t': t, 'd.pl': pl, 'd.st': 'corte' });
  };
  const sub = (o: Ind, k: Met) =>
    k === 'otog' ? `${nf0.format(o.otogN)} itens · ${brlC.format(o.otogV)}`
      : k === 'disp' ? `${nf0.format(o.dispAtr)} de ${nf0.format(o.disp)} · ${brlC.format(o.dispAtrV)}`
        : k === 'crit' ? `${nf0.format(o.crit)} itens · falta ${brlC.format(o.critV)}`
          : k === 'exc' ? `${nf0.format(o.exc)} itens · ${brlC.format(o.excV)}`
            : semOrdens ? 'sem ordens na carga' : `corte ${brlC.format(o.corteV)} · ${nf0.format(o.corteN)} itens`;

  const cell = (n: Node, m: (typeof MET)[number]) => {
    const p = indPct(n.ind)[m.k];
    return (
      <td class={`n g-${m.g} ${m.k === 'crit' ? 'gsep' : ''}`}>
        <button type="button" class="mcell" title={`${m.dica} Clique para abrir os itens.`} onClick={() => go(n, m.k)} disabled={p == null}>
          <b>{pc(p)}</b><small>{sub(n.ind, m.k)}</small>
          <i class={`mb ${m.cls}`}><i style={{ width: `${Math.min(100, (p ?? 0) * 100)}%` }} /></i>
        </button>
      </td>
    );
  };

  const linhas: Node[] = [];
  const walk = (n: Node) => {
    linhas.push(n);
    if (!open.has(n.key)) return;
    const kids = [...n.kids.values()].sort((a, b) => (n.level === 1 ? ordT(a.t!, b.t!) : a.label.localeCompare(b.label)));
    kids.forEach(walk);
  };
  walk(total);
  const toggle = (k: string) => { const s = new Set(open); if (s.has(k)) s.delete(k); else s.add(k); setOpen(s); };
  const abreTudo = (nivel: number) => {
    const s = new Set<string>();
    const w = (n: Node) => { if (n.level < nivel) { s.add(n.key); n.kids.forEach(w); } };
    w(total); setOpen(s);
  };
  const T = indPct(total.ind);

  return (
    <>
      <div class="rsg">
        {(['plan', 'exec'] as const).map((g) => (
          <section class={`rsgrp g-${g}`} aria-label={GN[g]}>
            <h3>{GN[g]}</h3>
            <div class={`kpis rsk k${MET.filter((m) => m.g === g).length}`}>
              {MET.filter((m) => m.g === g).map((m) => (
                <button type="button" class={`kpi rk-${m.k}`} title={m.dica} onClick={() => go(total, m.k)} disabled={T[m.k] == null}>
                  <b>{pc(T[m.k])}</b><span>{m.nome}</span><small>{sub(total.ind, m.k)}</small>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div class="toolbar">
        <span class="note">Abra os níveis pela seta. Clique em um índice para ver os itens na aba correspondente, já filtrados.</span>
        <span class="grow" />
        <button type="button" class="sm" onClick={() => abreTudo(1)}>Unidades</button>
        <button type="button" class="sm" onClick={() => abreTudo(2)}>Desacoplamento</button>
        <button type="button" class="sm" onClick={() => abreTudo(3)}>Planejadores</button>
      </div>
      <div class="scroll"><table class="plan fixo rs">
        <colgroup><col style={{ width: '22%' }} /><col style={{ width: '6%' }} />{MET.map(() => <col style={{ width: '14.4%' }} />)}</colgroup>
        <thead>
          <tr class="grp"><th colSpan={2} /><th colSpan={3} class="g-plan">Planejamento</th><th colSpan={2} class="g-exec">Execução</th></tr>
          <tr><th>Nível</th><th class="n">Itens</th>{MET.map((m) => <th class={`n g-${m.g} ${m.k === 'crit' ? 'gsep' : ''}`} title={m.dica}>{m.nome}</th>)}</tr>
        </thead>
        <tbody>
          {linhas.map((n) => (
            <tr class={`lv lv${n.level}`}>
              <td style={{ paddingLeft: `${6 + n.level * 18}px` }}>
                {n.kids.size ? <button type="button" class="tg" aria-expanded={open.has(n.key)} onClick={() => toggle(n.key)}>{open.has(n.key) ? '▾' : '▸'} {n.label}</button> : <span class="tg0">{n.label}</span>}
                {n.level > 0 && <div class="note">{n.level === 1 ? 'unidade' : n.level === 2 ? 'desacoplamento' : 'planejador'}</div>}
              </td>
              <td class="n">{nf0.format(n.ind.n)}</td>
              {MET.map((m) => cell(n, m))}
            </tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}

import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  ST_EXEC, ST_PLAN, aggZero, agrupa, diasDe, faixaEstoque, seAtual, snapshot, somaAgg,
  type Agg, type AppRow, type Snapshot,
} from '../model';
import type { Ctx } from './ctx';
import { Detalhe } from './detalhe';
import { Resumo } from './resumo';
import { Dashboard } from './dashboard';
import { Multi, Select, fd, has, joinSel, nf, nf0, remember, remembered, sel, uniq } from './parts';
import { TIPO_LABEL } from './perfis';

const brlc = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 2 });
const brl1 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const dd = (v: number, adu: number) => { const d = diasDe(v, adu); return d == null ? '·' : `${nf0.format(Math.round(d))} d`; };
const ORDEM_T = ['MATERIA-PRIMA', 'TERCERIZADO', 'MANUFATURADO', 'PRODUTO-PRONTO', 'CONSUMIVEL'];
const ordT = (a: string, b: string) => ((ORDEM_T.indexOf(a) + 99) % 99) - ((ORDEM_T.indexOf(b) + 99) % 99) || a.localeCompare(b);

/** Cores por status, na ordem de ST_PLAN / ST_EXEC (ruptura → sem buffer); a posição 4 da execução está extinta. */
const SC_PLAN = ['s-rup', 's-red', 's-yel', 's-grn', 's-blu', 's-gry'];
const SC_EXEC = ['s-rup', 's-red', 's-yel', 's-grn', '', 's-blu', 's-gry'];
const NOME_PLAN = ['Ruptura', 'Risco', 'Baixo', 'Normal', 'Excesso', 'Sem buffer'];
const NOME_EXEC = ['Ruptura', 'Crítico', 'Alerta inferior', 'OK', '', 'Excesso', 'Sem buffer'];
void ST_PLAN; void ST_EXEC;

type Sub = 'dash' | 'resumo' | 'unidades' | 'gerencial' | 'historico' | 'detalhe';
const SUBS: Array<[Sub, string]> = [['dash', 'Dashboard'], ['resumo', 'Resumo'], ['unidades', 'Visão por níveis'], ['gerencial', 'Visão gerencial'], ['historico', 'Histórico'], ['detalhe', 'Tabela detalhada']];
type Dim = 'unidade' | 'tipo' | 'planejador' | 'grupo';
const DIMS: Array<[Dim, string]> = [['unidade', 'Unidade'], ['tipo', 'Ponto de desacoplamento'], ['planejador', 'Planejador'], ['grupo', 'Grupo de planejamento']];

/** Análise de impacto: buffers e estoque em valor e em dias, item a item, somados nos níveis. */
export function Analises({ ctx, exportar }: { ctx: Ctx; exportar: (name: string, rows: Record<string, unknown>[]) => Promise<void> }) {
  const [sub, setSub] = useState<Sub>((remembered('a.sub2') as Sub) || 'dash');
  const [t, setT] = useState(remembered('a.t'));
  const [u, setU] = useState(remembered('a.u'));
  const [pl, setPl] = useState(remembered('a.pl'));
  const [gr, setGr] = useState(remembered('a.gr'));
  const set = (k: string, f: (v: string) => void) => (v: string) => { f(v); remember('a.' + k, v); };

  const grupos = ctx.config.grupos;
  const gruposDo = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const g of grupos) for (const p of g.planejadores) m.set(p, [...(m.get(p) ?? []), g.nome]);
    return m;
  }, [grupos]);
  const grupoSel = gr ? grupos.filter((g) => has(gr, g.id)) : null;
  const plsGrupo = grupoSel && new Set(grupoSel.flatMap((g) => g.planejadores));
  const passa = (x: { u: string; t: string; pl: string }, ignoraT = false) => (ignoraT || has(t, x.t)) && has(u, x.u) && has(pl, x.pl)
    && (!plsGrupo || plsGrupo.has(x.pl));
  const base = useMemo(() => ctx.rows.filter((r) => !r.err && passa({ u: r.u, t: r.t, pl: r.pl })), [ctx.rows, t, u, pl, grupoSel]);

  const tipos = useMemo(() => [...new Set(ctx.rows.map((r) => r.t))].sort(ordT), [ctx.rows]);
  const plOpts = useMemo(() => [...new Set(ctx.rows.filter((r) => has(u, r.u) && has(t, r.t)).map((r) => r.pl).filter(Boolean))].sort().map((x) => [x, x] as [string, string]), [ctx.rows, u, t]);
  const semCusto = !ctx.rows.some((r) => r.pu > 0);

  return (
    <section class="an">
      <div class="anbar">
        <div class="chips" role="group" aria-label="Ponto de desacoplamento">
          <button type="button" class={!t ? 'on' : ''} aria-pressed={!t} onClick={() => set('t', setT)('')}>Todos</button>
          {tipos.map((x) => {
            const on = !!t && has(t, x);
            const toggle = () => { const cur = sel(t); const nx = on ? cur.filter((y) => y !== x) : [...cur, x]; set('t', setT)(!nx.length || nx.length === tipos.length ? '' : joinSel(nx)); };
            return <button type="button" class={on ? 'on' : ''} aria-pressed={on} onClick={toggle}>{TIPO_LABEL[x] ?? x}</button>;
          })}
        </div>
        <div class="filters f3">
          <Multi id="au" label="Unidade" value={u} onChange={set('u', setU)} options={uniq(ctx.rows, 'u')} all="Todas" />
          <Multi id="apl" label="Planejador" value={pl} onChange={set('pl', setPl)} options={plOpts} all="Todos" />
          <Multi id="agr" label="Grupo de planejamento" value={gr} onChange={set('gr', setGr)} options={grupos.map((g) => [g.id, g.nome])} all="Todos" />
        </div>
      </div>
      <nav class="subtabs" aria-label="Análises">
        {SUBS.map(([k, l]) => <button type="button" class={sub === k ? 'on' : ''} aria-pressed={sub === k} onClick={() => { setSub(k); remember('a.sub2', k); }}>{l}</button>)}
      </nav>
      {semCusto && <p class="warn">Esta rodada foi calculada sem o custo.xlsx, então os valores estão zerados. Inclua o arquivo na carga do dia e recalcule.</p>}
      {sub === 'dash' ? <Dashboard ctx={ctx} passa={passa} />
        : sub === 'resumo' ? <Resumo ctx={ctx} base={base} escopo={{ u, t, pl: pl || (plsGrupo ? joinSel([...plsGrupo]) : '') }} />
        : sub === 'unidades' ? <Niveis ctx={ctx} base={base} gruposDo={gruposDo} />
        : sub === 'gerencial' ? <Gerencial base={base} tipos={t ? tipos.filter((x) => has(t, x)) : tipos} />
        : sub === 'historico' ? <Historico ctx={ctx} passa={passa} />
        : <Detalhe ctx={ctx} base={base} gruposDo={gruposDo} exportar={exportar} />}
      <p class="note">Valores = quantidade × custo unitário do SAP, item a item. Dias = valor ÷ consumo diário em valor (ADU × custo) do mesmo conjunto.
        Segurança = vermelho; médio = vermelho + metade do verde; máximo = topo do verde. Banda do estoque físico: do vermelho (mínimo) até vermelho + verde (máximo), com o médio no centro.</p>
    </section>
  );
}

/* ---------------- visão por níveis (matriz) ---------------- */

function Niveis({ ctx, base, gruposDo }: { ctx: Ctx; base: AppRow[]; gruposDo: Map<string, string[]> }) {
  const [dim, setDim] = useState<Dim>((remembered('a.dim') as Dim) || 'unidade');
  const key = (r: AppRow): string[] => dim === 'tipo' ? [r.t] : dim === 'unidade' ? [r.u] : dim === 'planejador' ? [r.pl || 'sem planejador'] : (gruposDo.get(r.pl) ?? ['sem grupo']);
  const linhas = useMemo(() => [...agrupa(base, key)].sort((a, b) => b[1].v.tog - a[1].v.tog), [base, dim, gruposDo]);
  const total = useMemo(() => [...agrupa(base, () => ['t'])][0]?.[1] ?? aggZero(), [base]);
  const multi = dim === 'grupo' && [...gruposDo.values()].some((g) => g.length > 1);
  const label = (k: string) => (dim === 'tipo' ? TIPO_LABEL[k] ?? k : k);
  void ctx;
  return (
    <>
      <div class="toolbar"><Select id="adim" label="Linhas por" value={dim} onChange={(v) => { setDim(v as Dim); remember('a.dim', v); }} options={DIMS} /></div>
      <div class="scroll"><table class="mtx">
        <thead><tr>
          <th>{DIMS.find(([d]) => d === dim)![1]}</th><th class="n">SKUs</th><th>Buffer de planejamento</th><th>Buffer de execução</th>
          <th class="n">Ordens sugeridas</th><th class="n">Consumo diário</th><th class="n">Est. segurança</th><th class="n">Est. médio</th><th class="n">Est. máximo</th><th class="n">Est. atual</th>
        </tr></thead>
        <tbody>
          {linhas.length ? linhas.map(([k, a]) => <Linha label={label(k)} a={a} />) : <tr><td colSpan={10} class="empty">Nenhum item com esses filtros.</td></tr>}
        </tbody>
        {linhas.length > 1 && <tfoot><Linha label="Total" a={total} /></tfoot>}
      </table></div>
      <Legenda />
      {multi && <p class="note">Planejadores em mais de um grupo aparecem em cada um deles; a soma dos grupos pode passar do total.</p>}
    </>
  );
}

function Linha({ label, a }: { label: string; a: Agg }) {
  const v = a.v; const f = faixaEstoque(v);
  return (
    <tr>
      <th scope="row" class="desc">{label}</th>
      <td class="n big">{nf0.format(v.n)}</td>
      <td><Stack counts={a.sp} cls={SC_PLAN} names={NOME_PLAN} /></td>
      <td><Stack counts={a.se} cls={SC_EXEC} names={NOME_EXEC} /></td>
      <td class="n">{v.nOrdens ? <>{brlc.format(v.ordens)}<small>{nf0.format(v.nOrdens)} {v.nOrdens === 1 ? 'ordem' : 'ordens'}</small></> : '·'}</td>
      <td class="n">{brlc.format(v.adu)}<small>por dia</small></td>
      <td class="n">{brlc.format(v.r)}<small>{dd(v.r, v.adu)}</small></td>
      <td class="n">{brlc.format(v.alvo)}<small>{dd(v.alvo, v.adu)}</small></td>
      <td class="n">{brlc.format(v.tog)}<small>{dd(v.tog, v.adu)}</small></td>
      <td class={`n fx fx-${f}`} title={f === 'ok' ? 'Dentro da faixa ideal' : f === 'acima' ? 'Acima da faixa ideal' : 'Abaixo do estoque mínimo (TOR)'}>
        {brlc.format(v.est)}<small>{dd(v.est, v.adu)} · {f === 'ok' ? 'na faixa' : f}</small>
      </td>
    </tr>
  );
}

/** Barra 100% empilhada de contagens de SKUs por status. */
function Stack({ counts, cls, names }: { counts: number[]; cls: string[]; names: string[] }) {
  const tot = counts.reduce((a, b) => a + b, 0) || 1;
  const ordem = counts.length > 6 ? [5, 3, 2, 1, 0, 6] : [4, 3, 2, 1, 0, 5]; // excesso → ruptura, sem buffer por último
  return (
    <div class="stk" role="img" aria-label={ordem.filter((i) => counts[i]).map((i) => `${names[i]} ${counts[i]}`).join(', ')}>
      {ordem.filter((i) => counts[i]).map((i) => {
        const w = (counts[i] / tot) * 100;
        return <span class={cls[i]} style={{ width: `${w}%` }} title={`${names[i]}: ${nf0.format(counts[i])} SKUs (${nf.format(w)}%)`}>{w >= 9 ? nf0.format(counts[i]) : ''}</span>;
      })}
    </div>
  );
}

function Legenda() {
  return (
    <div class="lgd">
      <span>Planejamento (fluxo líquido):</span>{[4, 3, 2, 1, 0, 5].map((i) => <span><i class={SC_PLAN[i]} />{NOME_PLAN[i]}</span>)}
      <span class="sep">Execução (estoque físico):</span>{[5, 3, 2, 1, 0, 6].map((i) => <span><i class={SC_EXEC[i]} />{NOME_EXEC[i]}</span>)}
    </div>
  );
}

/* ---------------- visão gerencial por ponto de desacoplamento ---------------- */

function Gerencial({ base, tipos }: { base: AppRow[]; tipos: string[] }) {
  const por = useMemo(() => agrupa(base, (r) => [r.t]), [base]);
  const ts = tipos.filter((x) => por.has(x));
  if (!ts.length) return <p class="empty">Nenhum item com esses filtros.</p>;
  return (
    <div class="ger">
      {ts.map((x) => {
        const a = por.get(x)!; const v = a.v; const f = faixaEstoque(v);
        return (
          <article class="gcol">
            <h3>{TIPO_LABEL[x] ?? x} <span class="note">{nf0.format(v.n)} SKUs</span></h3>
            <div class="gt">
              <div class={`tile fx-${f}`}><span>Estoque atual</span><b>{brl1.format(v.est)}</b><em>{dd(v.est, v.adu)}</em></div>
              <div class="tile"><span>Estoque médio alvo</span><b>{brl1.format(v.alvo)}</b><em>{dd(v.alvo, v.adu)}</em></div>
              <div class="tile"><span>ADU (custo)</span><b>{brl1.format(v.adu)}</b><em>por dia</em></div>
            </div>
            <div class="gm">
              <figure class="gbuf">
                <figcaption>Buffer × estoque</figcaption>
                <BufferCol a={a} />
              </figure>
              <div class="gd">
                <figure><figcaption>Status de planejamento</figcaption><Donut counts={a.sp} cls={SC_PLAN} names={NOME_PLAN} /></figure>
                <figure><figcaption>Status de execução</figcaption><Donut counts={a.se} cls={SC_EXEC} names={NOME_EXEC} /></figure>
              </div>
            </div>
            <p class="gord">Ordens sugeridas: <b>{nf0.format(v.nOrdens)}</b> · <b>{brlc.format(v.ordens)}</b> ({dd(v.ordens, v.adu)} de consumo)</p>
          </article>
        );
      })}
    </div>
  );
}

/** Coluna com as camadas (vermelho, amarelo, verde) e, ao lado, o estoque atual, na mesma escala. */
function BufferCol({ a }: { a: Agg }) {
  const v = a.v; const H = 170; const max = Math.max(v.tog, v.est, 1);
  const h = (x: number) => (x / max) * H;
  const seg = [['s-red', v.r, 'Vermelho'], ['s-yel', v.y, 'Amarelo'], ['s-grn', v.g, 'Verde']] as const;
  let y = H;
  return (
    <svg viewBox={`0 0 190 ${H + 4}`} class="bcol" role="img" aria-label={`Vermelho ${brl.format(v.r)}, amarelo ${brl.format(v.y)}, verde ${brl.format(v.g)}, estoque ${brl.format(v.est)}`}>
      {seg.map(([c, x, n]) => { const hh = h(x); y -= hh; return <rect class={c} x={6} y={y + 1} width={56} height={Math.max(0, hh - 2)} rx={2}><title>{n}: {brl.format(x)} ({dd(x, v.adu)})</title></rect>; })}
      <rect class="s-est" x={70} y={H - h(v.est)} width={24} height={h(v.est)} rx={2}><title>Estoque: {brl.format(v.est)} ({dd(v.est, v.adu)})</title></rect>
      {seg.reduce<{ y: number; out: any[] }>((acc, [, x, n]) => {
        const hh = h(x); const yy = acc.y - hh;
        if (hh > 14) acc.out.push(<text x={100} y={yy + hh / 2 + 4} class="bl">{n} {brl1.format(x)}</text>);
        return { y: yy, out: acc.out };
      }, { y: H, out: [] }).out}
    </svg>
  );
}

function Donut({ counts, cls, names }: { counts: number[]; cls: string[]; names: string[] }) {
  const tot = counts.reduce((a, b) => a + b, 0);
  const R = 34, C = 2 * Math.PI * R; let off = 0;
  const ordem = counts.length > 6 ? [5, 3, 2, 1, 0, 6] : [4, 3, 2, 1, 0, 5];
  return (
    <div class="dn">
      <svg viewBox="0 0 90 90" role="img" aria-label={ordem.filter((i) => counts[i]).map((i) => `${names[i]} ${counts[i]}`).join(', ')}>
        <circle cx={45} cy={45} r={R} class="dbg" />
        {tot > 0 && ordem.filter((i) => counts[i]).map((i) => {
          const len = (counts[i] / tot) * C; const el = (
            <circle cx={45} cy={45} r={R} class={`dseg ${cls[i]}`} stroke-dasharray={`${Math.max(0, len - 1.5)} ${C}`} stroke-dashoffset={-off} transform="rotate(-90 45 45)">
              <title>{names[i]}: {nf0.format(counts[i])} ({nf.format((counts[i] / tot) * 100)}%)</title>
            </circle>);
          off += len; return el;
        })}
        <text x={45} y={50} class="dt">{nf0.format(tot)}</text>
      </svg>
      <ul>{ordem.filter((i) => counts[i]).map((i) => <li><i class={cls[i]} />{names[i]} <b>{nf0.format(counts[i])}</b> <span>{nf0.format((counts[i] / tot) * 100)}%</span></li>)}</ul>
    </div>
  );
}

/* ---------------- histórico (acumula a cada rodada publicada) ---------------- */

function Historico({ ctx, passa }: { ctx: Ctx; passa: (x: { u: string; t: string; pl: string }) => boolean }) {
  const [hist, setHist] = useState<Snapshot[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { ctx.store.listHist().then(setHist, (e) => setErr(e.message)); }, [ctx.store, ctx.runs]);
  const dias = useMemo(() => {
    if (!hist) return [];
    const m = new Map(hist.map((h) => [h.id, h]));
    // Rodadas publicadas antes desta versão não têm fotografia: usa a rodada aberta.
    if (ctx.runId && !m.has(ctx.runId) && ctx.rows.length) m.set(ctx.runId, snapshot(ctx.runId, ctx.rows));
    return [...m.values()].sort((a, b) => a.id.localeCompare(b.id)).map((h) => ({ id: h.id, a: h.rows.filter(passa).reduce((acc, r) => somaAgg(acc, r.a), aggZero()) }));
  }, [hist, passa, ctx.runId, ctx.rows]);
  if (err) return <p class="warn">Não foi possível ler o histórico: {err}</p>;
  if (!hist) return <p class="empty" role="status">Carregando histórico…</p>;
  return (
    <>
      <p class="note">A visão histórica acumula uma fotografia a cada rodada publicada. {dias.length < 2 ? `Hoje há ${dias.length} dia; o gráfico ganha forma conforme as próximas cargas forem publicadas.` : `${dias.length} dias publicados.`}</p>
      <div class="hgrid">
        <Colunas titulo="Faixa de estoque esperada × estoque atual (R$)" dias={dias}
          series={[['s-red', 'Crítico', (a) => a.v.r / 2], ['s-yel', 'Alerta inferior', (a) => a.v.r / 2], ['s-grn', 'Faixa esperada', (a) => a.v.g]]}
          linha={['Estoque', (a) => a.v.est]} fmt={brl1.format} />
        <Colunas titulo="Status do buffer de planejamento (SKUs)" dias={dias}
          series={[4, 3, 2, 1, 0, 5].map((i) => [SC_PLAN[i], NOME_PLAN[i], (a: Agg) => a.sp[i]] as Serie)} fmt={nf0.format} />
        <Colunas titulo="Ordens sugeridas (R$)" dias={dias} series={[['s-blu', 'Ordens sugeridas', (a) => a.v.ordens]]} fmt={brl1.format} />
        <Colunas titulo="Status do buffer de execução (SKUs)" dias={dias}
          series={[5, 3, 2, 1, 0, 6].map((i) => [SC_EXEC[i], NOME_EXEC[i], (a: Agg) => seAtual(a.se)[i]] as Serie)} fmt={nf0.format} />
      </div>
    </>
  );
}

type Serie = [string, string, (a: Agg) => number];
/** Colunas empilhadas por dia, com linha opcional (ex.: estoque) e dica ao passar o mouse. */
function Colunas({ titulo, dias, series, linha, fmt }: {
  titulo: string; dias: Array<{ id: string; a: Agg }>; series: Serie[]; linha?: [string, (a: Agg) => number]; fmt: (x: number) => string;
}) {
  const [hov, setHov] = useState(-1);
  const W = 560, H = 200, L = 80, B = 22, T = 8;
  const n = Math.max(dias.length, 1);
  const tot = (a: Agg) => series.reduce((s, [, , f]) => s + f(a), 0);
  const max = Math.max(1, ...dias.map((d) => Math.max(tot(d.a), linha ? linha[1](d.a) : 0))) * 1.08;
  const step = (W - L) / n; const bw = Math.min(42, Math.max(3, step - 2));
  const y = (x: number) => T + (H - T - B) * (1 - x / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max / 1.08);
  const xc = (i: number) => L + step * i + step / 2;
  const lab = dias.length <= 12 ? dias.map((_, i) => i) : [0, Math.floor(dias.length / 2), dias.length - 1];
  const d = hov >= 0 ? dias[hov] : null;
  return (
    <figure class="hc">
      <figcaption>{titulo}</figcaption>
      <div class="hcw">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={titulo} onMouseLeave={() => setHov(-1)}>
          {ticks.map((tk) => <g><line x1={L} x2={W} y1={y(tk)} y2={y(tk)} class="grid" /><text x={L - 6} y={y(tk) + 4} class="ax" text-anchor="end">{fmt(tk)}</text></g>)}
          {dias.map((dd2, i) => {
            let acc = 0;
            return (
              <g>
                {series.map(([c, , f]) => { const v = f(dd2.a); const y0 = y(acc), y1 = y(acc + v); acc += v; return v > 0 ? <rect class={c} x={xc(i) - bw / 2} y={y1} width={bw} height={Math.max(0, y0 - y1 - (acc - v > 0 ? 1 : 0))} rx={1.5} /> : null; })}
                <rect x={L + step * i} y={T} width={step} height={H - T - B} fill="transparent" onMouseEnter={() => setHov(i)} />
              </g>
            );
          })}
          {linha && dias.length > 1 && <polyline class="hl" points={dias.map((x, i) => `${xc(i)},${y(linha[1](x.a))}`).join(' ')} />}
          {linha && dias.map((x, i) => <circle class="hp" cx={xc(i)} cy={y(linha[1](x.a))} r={dias.length > 30 ? 2.5 : 4.5} />)}
          {hov >= 0 && <line x1={xc(hov)} x2={xc(hov)} y1={T} y2={H - B} class="cross" />}
          {lab.map((i) => dias[i] && <text x={xc(i)} y={H - 6} class="ax" text-anchor="middle">{fd(dias[i].id).slice(0, 5)}</text>)}
        </svg>
        {d && (
          <div class="tip" style={{ left: `${Math.min(70, (xc(hov) / W) * 100)}%` }}>
            <b>{fd(d.id)}</b>
            {[...series].reverse().map(([c, nm, f]) => <div><i class={c} />{nm} <span>{fmt(f(d.a))}</span></div>)}
            {linha && <div><i class="s-line" />{linha[0]} <span>{fmt(linha[1](d.a))}</span></div>}
          </div>
        )}
      </div>
      <div class="lgd">{series.map(([c, nm]) => <span><i class={c} />{nm}</span>)}{linha && <span><i class="s-line" />{linha[0]}</span>}</div>
    </figure>
  );
}

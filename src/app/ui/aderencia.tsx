import { useMemo, useState } from 'preact/hooks';
import { aderencia, disparoDecidido, indiceAderencia, type AppRow, type StAderencia } from '../model';
import type { Ctx } from './ctx';
import { Multi, Pager, cod, has, joinSel, nf0, takePreset, uniq } from './parts';
import { TIPO_LABEL } from './perfis';
import { useFilters } from './views';
import { Mais, OrdensItem } from './ordens';

const PS = 50;
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const brlC = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const cmp = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const nc = (x: number) => (Math.abs(x) >= 100_000 ? cmp.format(x) : nf0.format(x));
const pct1 = (x: number) => `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(x * 100)}%`;
const pctD = (x: number) => (Number.isFinite(x) ? pct1(x) : 'sem NIP');
const SL: Record<StAderencia, string> = { abrir: 'Abrir ordem', ok: 'Aderente', corte: 'Potencial de corte', sem: 'Sem ordens' };

type SK = 'm' | 'u' | 'pl' | 't' | 'st' | 'planejado' | 'ordens' | 'dif' | 'desvio' | 'valor';
const val = (x: { r: AppRow; a: ReturnType<typeof aderencia> }, k: SK): number | string =>
  k === 'm' || k === 'u' || k === 'pl' || k === 't' ? x.r[k] : k === 'st' ? x.a.st : k === 'dif' ? Math.abs(x.a.dif) : k === 'desvio' ? (Number.isFinite(x.a.desvio) ? x.a.desvio : 1e12) : x.a[k];

const disparo = (r: AppRow, ctx: Ctx) => disparoDecidido(r, ctx.decisions.get(r.m));

/** Aderência do planejamento: ordens abertas no SAP × NIPs abertas + disparo. */
export function Aderencia({ ctx, exportar }: { ctx: Ctx; exportar: (name: string, rows: Record<string, unknown>[]) => Promise<void> }) {
  const f = useFilters('d.', ctx);
  const [st, setSt] = useState<string>(() => takePreset('d.st') ?? joinSel(['abrir', 'corte']));
  const [page, setPage] = useState(0);
  const [msg, setMsg] = useState('');
  const [aberto, setAberto] = useState('');
  const [sortK, setSortK] = useState<SK>('valor');
  const [sortD, setSortD] = useState(-1);
  const semOrdens = !ctx.rows.some((r) => r.op != null);

  const all = useMemo(() => ctx.rows.filter((r) => !r.err && f.match(r)).map((r) => ({ r, a: aderencia(r, disparo(r, ctx)) })),
    [ctx.rows, ctx.decisions, f.q, f.u, f.t, f.pl, ctx.meus]);
  const k = useMemo(() => {
    const o = { abrir: { n: 0, v: 0 }, ok: { n: 0, v: 0 }, corte: { n: 0, v: 0 }, sem: { n: 0, v: 0 } };
    for (const { a } of all) { o[a.st].n++; o[a.st].v += a.valor; }
    return { ...o, ind: indiceAderencia(all.filter((x) => x.a.st !== 'sem').map((x) => x.a)) };
  }, [all]);
  const view = useMemo(() => all.filter(({ a }) => has(st, a.st))
    .sort((x, y) => {
      const vx = val(x, sortK), vy = val(y, sortK);
      return (typeof vx === 'number' ? vx - (vy as number) : String(vx).localeCompare(String(vy))) * sortD || y.a.valor - x.a.valor;
    }), [all, st, sortK, sortD]);
  const th = (k: SK, label: any, n = false) => (
    <th class={n ? 'n' : ''} aria-sort={sortK === k ? (sortD > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" class="thb" onClick={() => { setSortD(sortK === k ? -sortD : n ? -1 : 1); setSortK(k); setPage(0); }}>{label}{sortK === k ? (sortD > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );
  const pages = Math.max(1, Math.ceil(view.length / PS)); const pg = Math.min(page, pages - 1);
  const pick = (s: StAderencia) => { setSt(st === s ? joinSel(['abrir', 'corte']) : s); setPage(0); };

  const exp = async () => {
    setMsg('');
    const rows = view.map(({ r, a }) => ({
      Material: cod(r.m), Descrição: r.d, Unidade: r.u, Planejador: r.pl, Desacoplamento: TIPO_LABEL[r.t] ?? r.t,
      Situação: SL[a.st], 'NIPs abertas': r.ab, Disparo: disparo(r, ctx), 'Planejado (NIP + disparo)': a.planejado,
      'OPs abertas': r.op ?? '', 'OPs DDMRP': r.opd ?? '', 'OCs abertas': r.oc ?? '', 'Ordens abertas': a.ordens,
      'Diferença (ordens − planejado)': a.dif, 'Desvio %': Number.isFinite(a.desvio) ? Math.round(a.desvio * 1000) / 10 : 'sem NIP', 'Custo unitário': r.pu || '', 'Valor da diferença R$': Math.round(a.valor * 100) / 100,
    }));
    try { await exportar(`ADERENCIA_${ctx.runId.split('-').reverse().join('.')}.xlsx`, rows); setMsg('Excel salvo.'); } catch (e: any) { setMsg(e.message); }
  };

  if (semOrdens) return (
    <section class="empty">
      <p>Esta rodada foi calculada sem os relatórios de ordens abertas.</p>
      <p class="note">Inclua <b>ops.xlsx</b> e <b>ocs.xlsx</b> do SAP na carga do dia e publique de novo para ver a aderência.</p>
    </section>
  );

  const card = (s: StAderencia, cls: string, sub: string) => (
    <button type="button" class={`kpi ${cls} ${st === s ? 'sel' : ''}`} aria-pressed={st === s} onClick={() => pick(s)}>
      <b>{nf0.format(k[s].n)}</b><span>{SL[s]}{s !== 'ok' && <> · <strong>{brlC.format(k[s].v)}</strong></>}</span><small>{sub}</small>
    </button>
  );

  return (
    <section>
      <p class="lead">Compara as ordens abertas no SAP (OPs + OCs) com o planejado pelo DDMRP (NIPs abertas + disparo do dia). Ordens a menos pedem abertura de ordem; ordens a mais são potencial de corte, ou seja, não aderência ao planejamento.</p>
      <div class="kpis k4 adk">
        {card('abrir', 'ka', 'ordens a menos que o planejado')}
        {card('corte', 'kc', 'ordens a mais que o planejado')}
        {card('ok', 'ko', 'ordens iguais ao planejado')}
        <div class="kpi kidx" title={`Desvio ${brl.format(k.ind.desvioValor)} sobre ${brl.format(k.ind.planejadoValor)} planejados (NIPs abertas + disparo, a custo)`}>
          <b>{k.ind.valor == null ? '·' : pct1(k.ind.valor)}</b><span>Aderência ao plano</span>
          <small>ponderada pelo custo{k.ind.qtd != null && ` · ${pct1(k.ind.qtd)} em quantidade`} · {nf0.format(all.length)} itens</small>
        </div>
      </div>
      <div class="filters">
        <div><label class="l" for="dq">Buscar material ou descrição</label><input id="dq" type="search" value={f.q} onInput={(e) => { f.setQ((e.target as HTMLInputElement).value); setPage(0); }} /></div>
        {f.plOpts.length > 0 && <Multi id="dpl" label="Planejador" value={f.pl} onChange={(v) => { f.setPl(v); setPage(0); }} options={f.plOpts} all="Todos" />}
        <Multi id="du" label="Unidade" value={f.u} onChange={(v) => { f.setU(v); setPage(0); }} options={uniq(ctx.rows, 'u')} all="Todas" />
        <Multi id="dt" label="Desacoplamento" value={f.t} onChange={(v) => { f.setT(v); setPage(0); }} options={uniq(ctx.rows, 't').map(([v]) => [v, TIPO_LABEL[v] ?? v])} all="Todos" />
        <Multi id="ds" label="Situação" value={st} onChange={(v) => { setSt(v); setPage(0); }}
          options={[['abrir', 'Abrir ordem'], ['corte', 'Potencial de corte'], ['ok', 'Aderente']]} all="Todas" />
      </div>
      <div class="toolbar"><span class="note">Clique no título de uma coluna para ordenar. Padrão: valor da diferença (quantidade × custo), do maior para o menor.</span></div>
      <div class="scroll"><table class="plan fixo comdet">
        <colgroup>
          <col style={{ width: '18%' }} /><col style={{ width: '8%' }} /><col style={{ width: '5%' }} /><col style={{ width: '9%' }} />
          <col style={{ width: '12%' }} /><col style={{ width: '11%' }} /><col style={{ width: '11%' }} /><col style={{ width: '9%' }} /><col style={{ width: '7%' }} /><col style={{ width: '10%' }} /><col style={{ width: '40px' }} />
        </colgroup>
        <thead><tr>
          {th('m', 'Item')}{th('u', 'Unidade')}{th('pl', 'Planej.')}{th('t', 'Desacopl.')}{th('st', 'Situação')}
          {th('planejado', 'Planejado (NIP + disparo)', true)}{th('ordens', 'Ordens (OP + OC)', true)}
          {th('dif', 'Diferença', true)}{th('desvio', 'Desvio %', true)}{th('valor', 'Valor R$', true)}<th><span class="sr">Abrir</span></th>
        </tr></thead>
        <tbody>
          {view.length ? view.slice(pg * PS, pg * PS + PS).flatMap(({ r, a }) => { const on = aberto === r.m; const tr = (
            <tr class={on ? 'open' : ''}>
              <td class="it"><div class="it1"><button type="button" class="link" onClick={() => ctx.open(r.m)}>{cod(r.m)}</button></div><div class="it2" title={r.d}>{r.d}</div></td>
              <td>{r.u}</td><td>{r.pl}</td><td>{TIPO_LABEL[r.t] ?? r.t}</td>
              <td><span class={`ad ad-${a.st}`}>{SL[a.st]}</span></td>
              <td class="n"><b>{nc(a.planejado)}</b><div class="note">{nc(r.ab)} NIP</div><div class="note">+ {nc(disparo(r, ctx))} disparo</div></td>
              <td class="n"><b>{nc(a.ordens)}</b><div class="note">{nc(r.op ?? 0)} OP{r.opd ? ` (${nc(r.opd)} DD)` : ''}</div><div class="note">+ {nc(r.oc ?? 0)} OC</div></td>
              <td class="n"><b class={`ad-t-${a.st}`} title={nf0.format(a.dif)}>{a.dif > 0 ? '+' : ''}{nc(a.dif)}</b></td>
              <td class="n">{a.st === 'ok' ? '0%' : pctD(a.desvio)}</td>
              <td class="n">{a.valor ? <b title={brl.format(a.valor)}>{brlC.format(a.valor)}</b> : <span class="note">{r.pu > 0 ? '·' : 'sem custo'}</span>}</td>
              <td class="n"><Mais on={on} onClick={() => setAberto(on ? '' : r.m)} /></td>
            </tr>
          ); return on ? [tr, <tr class="det"><td colSpan={11}><OrdensItem r={r} hoje={ctx.runId} /></td></tr>] : [tr]; }) : <tr><td colSpan={11} class="empty">Nenhum item nesta situação com esses filtros.</td></tr>}
        </tbody>
      </table></div>
      <div class="pager"><Pager page={pg} pages={pages} total={view.length} setPage={setPage} /></div>
    </section>
  );
}

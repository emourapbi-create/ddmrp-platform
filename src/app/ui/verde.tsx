import { useEffect, useMemo, useState } from 'preact/hooks';
import type { AppRow } from '../model';
import { comSim, editDeSim, lerNumero, totVerde, verde, type Origem, type Sim, type Verde as V } from '../verde';
import type { Ctx } from './ctx';
import { Multi, NONE, Pager, cod, fdt, has, nf, nf0, nf3, remember, remembered, sel as selOf, uniq } from './parts';
import { TIPO_LABEL } from './perfis';
import { brl0, brlC, nc, useFilters } from './views';

const PS = 100;
export const ORIGEM: Record<Origem, string> = { lote: 'Lote mínimo', ciclo: 'Ciclo desejado', lt: 'Lead time' };
const ORIGENS: Origem[] = ['lote', 'ciclo', 'lt'];
type SK = 'm' | 'pl' | 't' | 'origem' | 'adu' | 'moq' | 'cd' | 'tog' | 'ideal' | 'dif' | 'pct' | 'sim';
const pct1 = new Intl.NumberFormat('pt-BR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const sinal = (v: number, f: (x: number) => string) => (Math.abs(v) < 0.5 ? f(0) : `${v > 0 ? '+' : '−'}${f(Math.abs(v))}`);

/** Valores em teste da rodada aberta: sobrevivem à troca de tela, mas não são gravados nem vistos por outras pessoas. */
let guardado: { run: string; sims: Map<string, Sim> } = { run: '', sims: new Map() };

/** Composição do verde: TOG em uso × TOG ideal (verde só pelo lead time), com teste de lote e ciclo por item. */
export function ComposicaoVerde({ ctx }: { ctx: Ctx }) {
  const f = useFilters('v.', ctx);
  const [o, setO0] = useState(() => remembered('v.o'));
  const setO = (v: string) => { setO0(v); remember('v.o', v); };
  const [soSim, setSoSim] = useState(false);
  const [sortK, setSortK] = useState<SK>('dif');
  const [sortD, setSortD] = useState(-1);
  const [page, setPage] = useState(0);
  const [sims, setSims0] = useState(() => (guardado.run === ctx.runId ? guardado.sims : new Map<string, Sim>()));
  const setSims = (s: Map<string, Sim>) => { guardado = { run: ctx.runId, sims: s }; setSims0(s); };
  useEffect(() => { if (guardado.run !== ctx.runId) { setSims(new Map()); setSoSim(false); } }, [ctx.runId]);
  const [conf, setConf] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const reset = () => { setPage(0); setConf(false); };

  /** Itens dos filtros da barra, antes do critério que define o verde (os botões de critério contam sobre eles). */
  const base = useMemo(() => ctx.rows.filter((r) => f.match(r) && (!soSim || sims.has(r.m))), [ctx.rows, f.q, f.u, f.t, f.pl, ctx.meus, soSim, soSim ? sims : null]);
  const tb = useMemo(() => totVerde(base), [base]);
  const linhas = useMemo(() => base.flatMap((r) => { const v = verde(r, sims.get(r.m)); return v && has(o, v.origem) ? [{ r, v }] : []; }), [base, o, sims]);
  const t = useMemo(() => totVerde(linhas.map((l) => l.r), sims), [linhas, sims]);
  const view = useMemo(() => {
    const val = ({ r, v }: { r: AppRow; v: V }): number | string => {
      const p = r.pu > 0 ? r.pu : 0;
      switch (sortK) {
        case 'm': return cod(r.m); case 'pl': return r.pl; case 't': return TIPO_LABEL[r.t] ?? r.t; case 'origem': return ORIGEM[v.origem];
        case 'adu': return r.adu; case 'moq': return r.moq; case 'cd': return r.cd; case 'pct': return v.pct;
        case 'tog': return v.tog * p; case 'ideal': return v.ideal * p; case 'dif': return v.dif * p;
        case 'sim': return v.sim ? (v.sim.tog - v.tog) * p : 0;
      }
    };
    return [...linhas].sort((a, b) => {
      const x = val(a), y = val(b);
      return (typeof x === 'number' ? x - (y as number) : x.localeCompare(String(y), 'pt-BR')) * sortD || a.r.m.localeCompare(b.r.m);
    });
  }, [linhas, sortK, sortD]);
  const pages = Math.max(1, Math.ceil(view.length / PS)), pg = Math.min(page, pages - 1);

  const dias = (v: number) => (t.cons > 0 ? `${nf.format(v / t.cons)} dias de consumo` : '');
  const ganho = t.simTog - t.tog;
  const noFiltro = linhas.filter((l) => l.v.sim);
  const gravaveis = noFiltro.filter((l) => ctx.canEditItem(l.r));
  const fora = sims.size - noFiltro.length;

  const testar = (r: AppRow, k: keyof Sim, s: string): boolean => {
    const vazio = !s.trim(); const n = lerNumero(s);
    if (!vazio && Number.isNaN(n)) { setMsg(`Valor inválido em ${cod(r.m)}: "${s}". Use um número maior ou igual a zero.`); return false; }
    setMsg(''); setConf(false); setSims(comSim(sims, r, k, vazio ? NaN : n)); return true;
  };
  const gravar = async () => {
    setBusy(true); setConf(false); setMsg('');
    const rest = new Map(sims); let n = 0;
    try {
      for (const { r } of gravaveis) {
        await ctx.saveItem(editDeSim(r.m, sims.get(r.m)!, ctx.items.get(r.m), ctx.me, new Date().toISOString()));
        rest.delete(r.m); n++;
      }
      setMsg(`${nf0.format(n)} ${n === 1 ? 'item gravado' : 'itens gravados'} no cadastro. Vale a partir do próximo recálculo ou carga; esta rodada não muda.`);
    } catch (e: any) { setMsg(`Erro ao gravar: ${e.message}. ${nf0.format(n)} de ${nf0.format(gravaveis.length)} foram gravados; os outros continuam em simulação.`); }
    finally { setSims(rest); if (!rest.size) setSoSim(false); setBusy(false); }
  };

  const ord = (k: SK) => (sortK === k ? (sortD > 0 ? 'ascending' : 'descending') : undefined);
  const bt = (k: SK, label: string, n?: boolean) => (
    <button type="button" class="thb" onClick={() => { setSortD(sortK === k ? -sortD : n && k !== 'sim' ? -1 : 1); setSortK(k); setPage(0); }}>{label}{sortK === k ? (sortD > 0 ? ' ↑' : ' ↓') : ''}</button>
  );
  const th = (k: SK, label: string, n?: boolean, title?: string) => <th class={n ? 'n' : ''} title={title} aria-sort={ord(k)}>{bt(k, label, n)}</th>;
  const kpi = (k: Origem, sub: string) => {
    const on = !!o && o !== NONE && selOf(o).length === 1 && selOf(o)[0] === k;
    return (
      <button type="button" class={`kpi ${on ? 'sel' : ''}`} aria-pressed={on} onClick={() => { setO(on ? '' : k); reset(); }}>
        <b>{nf0.format(tb.porOrigem[k].n)}</b><span>{ORIGEM[k]} define o verde</span><small>{sub}</small>
      </button>
    );
  };

  return (
    <section class="verde">
      <p class="lead">O verde é o maior de três valores: lote mínimo, ciclo desejado × ADU e lead time (ADU × DLT × fator). <b>TOG ideal</b> é o TOG com o verde dado só pelo lead time.
        A variação mostra quanto do TOG em uso existe por causa do lote ou do ciclo.</p>
      <div class="vals" role="group" aria-label="TOG em uso e TOG ideal dos itens filtrados">
        <div class="vg"><h3>TOG dos itens filtrados</h3>
          <div class="vrow">
            <div><span>Em uso</span><b title={brl0.format(t.tog)}>{brlC.format(t.tog)}</b><small>{dias(t.tog)}</small></div>
            <div class="v-g"><span>Ideal</span><b title={brl0.format(t.ideal)}>{brlC.format(t.ideal)}</b><small>{dias(t.ideal)}</small></div>
          </div>
        </div>
        <div class="vg vtot"><h3>Variação total</h3>
          <div class="vrow">
            <div class="v-x"><span>Em uso − ideal</span><b title={brl0.format(t.dif)}>{sinal(t.dif, brlC.format)}</b><small>{t.ideal > 0 ? `${pct1.format(t.dif / t.ideal)} acima do ideal` : ''}</small></div>
            <div><span>Itens com variação</span><b>{nf0.format(t.nDif)}</b><small>de {nf0.format(t.n)} com buffer</small></div>
          </div>
        </div>
        <div class={`vg ${t.nSim ? 'vsim' : ''}`}><h3>Simulação</h3>
          <div class="vrow">
            <div><span>Impacto no TOG</span><b title={brl0.format(ganho)}>{t.nSim ? sinal(ganho, brlC.format) : '·'}</b><small>{t.nSim ? `${nf0.format(t.nSim)} ${t.nSim === 1 ? 'item' : 'itens'} · TOG ${brlC.format(t.simTog)}` : 'altere lote ou ciclo na lista'}</small></div>
            <div><span>Variação restante</span><b title={brl0.format(t.simDif)}>{t.nSim ? sinal(t.simDif, brlC.format) : '·'}</b><small>{t.nSim && t.ideal > 0 ? `${pct1.format(t.simDif / t.ideal)} acima do ideal` : ''}</small></div>
          </div>
        </div>
      </div>
      <div class="kpis k4">
        <button type="button" class={`kpi ${!o ? 'sel' : ''}`} aria-pressed={!o} onClick={() => { setO(''); reset(); }}><b>{nf0.format(tb.n)}</b><span>Itens com buffer</span><small>{brlC.format(tb.dif)} de variação</small></button>
        {kpi('lote', `${brlC.format(tb.porOrigem.lote.dif)} de variação`)}
        {kpi('ciclo', `${brlC.format(tb.porOrigem.ciclo.dif)} de variação`)}
        {kpi('lt', 'já estão no ideal')}
      </div>
      <div class="filters">
        <div><label class="l" for="vq">Buscar material ou descrição</label><input id="vq" type="search" value={f.q} onInput={(e) => { f.setQ((e.target as HTMLInputElement).value); reset(); }} /></div>
        {f.plOpts.length > 0 && <Multi id="vpl" label="Planejador" value={f.pl} onChange={(v) => { f.setPl(v); reset(); }} options={f.plOpts} all="Todos" />}
        <Multi id="vu" label="Unidade" value={f.u} onChange={(v) => { f.setU(v); reset(); }} options={uniq(ctx.rows, 'u')} all="Todas" />
        <Multi id="vt" label="Desacoplamento" value={f.t} onChange={(v) => { f.setT(v); reset(); }} options={uniq(ctx.rows, 't').map(([v]) => [v, TIPO_LABEL[v] ?? v])} all="Todos" />
        <Multi id="vo" label="O que define o verde" value={o} onChange={(v) => { setO(v); reset(); }} options={ORIGENS.map((k) => [k, ORIGEM[k]])} all="Todos" />
      </div>
      {(tb.semBuffer > 0 || t.semCusto > 0) && <p class="note">
        {tb.semBuffer > 0 && `${nf0.format(tb.semBuffer)} itens sem buffer nesta rodada não aparecem aqui. `}
        {t.semCusto > 0 && `${nf0.format(t.semCusto)} sem custo ficam fora dos valores em reais.`}</p>}

      {sims.size > 0 && <div class="impok simbar">
        <span><b>{nf0.format(sims.size)}</b> {sims.size === 1 ? 'item em simulação' : 'itens em simulação'}{fora > 0 ? `, ${nf0.format(fora)} fora do filtro atual` : ''}. Só você vê; nada foi gravado.</span>
        <label class="chk"><input type="checkbox" checked={soSim} onChange={() => { setSoSim(!soSim); reset(); }} /> Ver só estes</label>
        {conf ? <>
          <span>Gravar lote e ciclo de {nf0.format(gravaveis.length)} {gravaveis.length === 1 ? 'item' : 'itens'} no cadastro, para toda a equipe? O lote no SAP não muda.</span>
          <button type="button" class="primary" disabled={busy} onClick={gravar}>Confirmar</button>
          <button type="button" onClick={() => setConf(false)}>Cancelar</button>
        </> : <>
          {gravaveis.length > 0 && <button type="button" disabled={busy} onClick={() => setConf(true)}>{busy ? 'Gravando…' : `Gravar ${nf0.format(gravaveis.length)} no cadastro`}</button>}
          <button type="button" disabled={busy} onClick={() => { setSims(new Map()); setSoSim(false); reset(); setMsg(''); }}>Descartar simulação</button>
        </>}
      </div>}
      <p class="note" role="status">{msg}</p>

      <div class="scroll"><table class="plan fixo vdt">
        <colgroup>
          <col style={{ width: '15.5%' }} /><col style={{ width: '9%' }} /><col style={{ width: '12.5%' }} /><col style={{ width: '7%' }} /><col style={{ width: '8.5%' }} /><col style={{ width: '7.5%' }} /><col style={{ width: '8.5%' }} /><col style={{ width: '8.5%' }} /><col style={{ width: '8.5%' }} /><col style={{ width: '6%' }} /><col style={{ width: '8.5%' }} />
        </colgroup>
        <thead><tr>
          {th('m', 'Item · unidade')}<th aria-sort={ord('t') ?? ord('pl')}><div>{bt('t', 'Desacopl.')}</div><div>{bt('pl', 'Planej.')}</div></th>{th('origem', 'Define o verde')}{th('adu', 'ADU', true, 'Consumo médio diário usado na rodada, já com DAF')}
          {th('moq', 'Lote mín.', true)}{th('cd', 'Ciclo (dias)', true, 'Ciclo desejado, em dias de consumo')}{th('tog', 'TOG em uso', true)}{th('ideal', 'TOG ideal', true)}
          {th('dif', 'Variação', true)}{th('pct', '%', true, 'Variação sobre o TOG ideal')}{th('sim', 'Simulado', true, 'Mudança no TOG com o lote e o ciclo em teste')}
        </tr></thead>
        <tbody>
          {view.length ? view.slice(pg * PS, pg * PS + PS).map(({ r, v }) => <Linha key={r.m} r={r} v={v} s={sims.get(r.m)} ctx={ctx} testar={testar} />)
            : <tr><td colSpan={11} class="empty">Nenhum item com esses filtros.</td></tr>}
        </tbody>
      </table></div>
      <div class="pager"><Pager page={pg} pages={pages} total={view.length} setPage={setPage} /></div>
    </section>
  );
}

function Linha({ r, v, s, ctx, testar }: { r: AppRow; v: V; s?: Sim; ctx: Ctx; testar: (r: AppRow, k: keyof Sim, s: string) => boolean }) {
  const p = r.pu > 0 ? r.pu : 0;
  const money = (q: number) => (p ? <div class="note" title={brl0.format(q * p)}>{brlC.format(q * p)}</div> : null);
  const cur = ctx.items.get(r.m);
  // Cadastro já alterado depois desta rodada: o valor novo só entra no próximo cálculo.
  const pend = [cur?.moq != null && cur.moq !== r.moq ? `lote ${nf3.format(cur.moq)}` : '', cur?.cicloDesejado != null && cur.cicloDesejado !== r.cd ? `ciclo ${nf3.format(cur.cicloDesejado)}` : ''].filter(Boolean);
  const campo = (k: keyof Sim, nome: string) => (
    <input class={`qtd ${s?.[k] != null ? 'mud' : ''}`} inputMode="decimal" aria-label={`${nome} de ${cod(r.m)}`} value={nf3.format(s?.[k] ?? r[k] ?? 0)}
      onChange={(e) => { const el = e.target as HTMLInputElement; if (!testar(r, k, el.value) || !el.value.trim()) el.value = nf3.format(el.value.trim() ? s?.[k] ?? r[k] ?? 0 : r[k] ?? 0); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
  const og = v.sim?.origem ?? v.origem;
  const crit: Array<[Origem, string, number]> = [['lote', 'Lote', s?.moq ?? v.lote], ['ciclo', 'Ciclo', s?.cd != null && r.cd > 0 ? (v.ciclo / r.cd) * s.cd : s?.cd != null ? r.adu * s.cd : v.ciclo], ['lt', 'Lead time', v.lt]];
  const dSim = v.sim ? v.sim.tog - v.tog : 0;
  return (
    <tr class={v.sim ? 'simu' : ''}>
      <td class="it">
        <div class="it1"><button type="button" class="link" onClick={() => ctx.open(r.m)}>{cod(r.m)}</button></div>
        <div class="it2" title={`${r.u} · ${r.d}`}><b class="un">{r.u}</b> · {r.d}</div>
        {pend.length > 0 && <div class="note" title={`Gravado por ${ctx.name(cur!.by)}, ${fdt(cur!.at)}`}>cadastro: {pend.join(', ')} no próximo cálculo</div>}
      </td>
      <td>{TIPO_LABEL[r.t] ?? r.t}<div class="note" title="Planejador">{r.pl}</div></td>
      <td><div class="crit">{crit.map(([k, l, q]) => <div class={k === og ? 'on' : ''} title={`${l}: ${nf.format(q)} ${r.umb}`}><span>{l}</span><b>{nc(q, q < 100 ? 1 : 0)}</b></div>)}</div></td>
      <td class="n" title={`ADU usado na rodada: ${nf3.format(r.adu)} ${r.umb} por dia`}><b>{r.adu < 1 ? nf3.format(r.adu) : nc(r.adu, 1)}</b><div class="note">{r.umb}/dia</div>{r.daf !== 1 && <div class="note">DAF {nf3.format(r.daf)}</div>}</td>
      <td class="n">{campo('moq', 'Lote mínimo')}<div class="note" title="Dias de consumo que o lote cobre">{s?.moq != null ? `era ${nc(r.moq)}` : r.adu > 0 && r.moq > 0 ? `${nf0.format(r.moq / r.adu)} dias` : ''}</div></td>
      <td class="n">{campo('cd', 'Ciclo desejado')}<div class="note">{s?.cd != null ? `era ${nf.format(r.cd)}` : ''}</div></td>
      <td class="n"><b title={nf.format(v.tog)}>{nc(v.tog)}</b>{money(v.tog)}</td>
      <td class="n"><b title={nf.format(v.ideal)}>{nc(v.ideal)}</b>{money(v.ideal)}</td>
      <td class="n">{v.dif > 0 ? <><b class="exc" title={nf.format(v.dif)}>+{nc(v.dif, v.dif < 100 ? 1 : 0)}</b>{money(v.dif)}</> : <span class="note">no ideal</span>}</td>
      <td class="n">{v.dif > 0 ? pct1.format(v.pct) : <span class="note">·</span>}</td>
      <td class="n">{v.sim ? <><b title={`TOG simulado ${nf.format(v.sim.tog)}`}>{sinal(p ? dSim * p : dSim, p ? brlC.format : nf0.format)}</b><div class="note">TOG {nc(v.sim.tog)}</div></> : <span class="note">·</span>}</td>
    </tr>
  );
}

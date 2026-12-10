import { useMemo, useState } from 'preact/hooks';
import { bandaExec, execucao, type AppRow, type StExec } from '../model';
import type { Ctx } from './ctx';
import { Multi, Pager, cod, has, nf, nf0, remember, remembered, takePreset, uniq } from './parts';
import { OrdensItem } from './ordens';
import { TIPO_LABEL } from './perfis';
import { useFilters } from './views';

const PS = 50;
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const brlC = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const cmp = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const nc = (x: number) => (Math.abs(x) >= 100_000 ? cmp.format(x) : nf0.format(x));
const pctE = (x: number) => (Number.isFinite(x) ? `${nf0.format(x * 100)}%` : '·');
const sg = (x: number) => (x > 0 ? '+' : '');

export const EL: Record<StExec, string> = {
  ruptura: 'Sem estoque', critico: 'Crítico', alertaInf: 'Alerta inferior', ok: 'OK', alertaSup: 'Alerta superior', excesso: 'Excesso', sem: 'Sem buffer',
};
const ORD: StExec[] = ['ruptura', 'critico', 'alertaInf', 'ok', 'alertaSup', 'excesso'];

type SK = 'm' | 'u' | 'pl' | 't' | 'st' | 'est' | 'medio' | 'dif' | 'valor' | 'ab';
type X = { r: AppRow; e: ReturnType<typeof execucao> };
const val = (x: X, k: SK): number | string =>
  k === 'm' || k === 'u' || k === 'pl' || k === 't' ? x.r[k]
    : k === 'st' ? ORD.indexOf(x.e.st) * 1e6 + (Number.isFinite(x.e.pct) ? x.e.pct : 0)
      : k === 'est' ? x.r.est : k === 'medio' ? x.e.b.medio : k === 'dif' ? x.e.dif : k === 'ab' ? x.r.ab : x.e.valorAbs;

type Vista = 'falta' | 'banda';
/** Execução em duas perspectivas: falta de estoque (ruptura e crítico, com o que está pendente de entrega) e banda de estoque. */
export function Execucao({ ctx }: { ctx: Ctx }) {
  const [v, setV] = useState<Vista>(() => (takePreset('e.v') as Vista) ?? ((remembered('e.v') as Vista) || 'falta'));
  const pick = (x: Vista) => { setV(x); remember('e.v', x); };
  return (
    <>
      <nav class="subtabs" aria-label="Perspectivas da execução">
        <button type="button" class={v === 'falta' ? 'on' : ''} aria-pressed={v === 'falta'} onClick={() => pick('falta')}>Falta de estoque</button>
        <button type="button" class={v === 'banda' ? 'on' : ''} aria-pressed={v === 'banda'} onClick={() => pick('banda')}>Banda de estoque</button>
      </nav>
      {v === 'falta' ? <Falta ctx={ctx} /> : <Banda ctx={ctx} />}
    </>
  );
}

/** Banda: estoque físico frente à banda esperada (mínimo = TOR, máximo = TOR + verde/2). */
function Banda({ ctx }: { ctx: Ctx }) {
  const f = useFilters('e.', ctx);
  const [st, setSt] = useState(() => takePreset('e.st') ?? '');
  const [page, setPage] = useState(0);
  const [sortK, setSortK] = useState<SK>('valor');
  const [sortD, setSortD] = useState(-1);

  const all = useMemo(() => ctx.rows.filter((r) => !r.err && r.tog > 0 && f.match(r)).map((r) => ({ r, e: execucao(r) })),
    [ctx.rows, f.q, f.u, f.t, f.pl, ctx.meus]);
  const k = useMemo(() => {
    const o = Object.fromEntries(ORD.map((s) => [s, { n: 0, v: 0 }])) as Record<StExec, { n: number; v: number }>;
    let est = 0, medio = 0, falta = 0, sobra = 0;
    for (const { r, e } of all) {
      const p = r.pu > 0 ? r.pu : 0;
      o[e.st].n++; o[e.st].v += e.valor;
      est += r.est * p; medio += e.b.medio * p;
      if (e.valor < 0) falta -= e.valor; else sobra += e.valor;
    }
    return { o, est, medio, falta, sobra };
  }, [all]);
  const view = useMemo(() => all.filter(({ e }) => has(st, e.st))
    .sort((x, y) => {
      const vx = val(x, sortK), vy = val(y, sortK);
      return (typeof vx === 'number' ? vx - (vy as number) : String(vx).localeCompare(String(vy))) * sortD || y.e.valorAbs - x.e.valorAbs;
    }), [all, st, sortK, sortD]);
  const th = (k2: SK, label: any, n = false) => (
    <th class={n ? 'n' : ''} aria-sort={sortK === k2 ? (sortD > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" class="thb" onClick={() => { setSortD(sortK === k2 ? -sortD : n ? -1 : 1); setSortK(k2); setPage(0); }}>{label}{sortK === k2 ? (sortD > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );
  const pages = Math.max(1, Math.ceil(view.length / PS)); const pg = Math.min(page, pages - 1);
  const pick = (s: StExec[]) => { const v = s.join('\u001f'); setSt(st === v ? '' : v); setPage(0); };

  const card = (ss: StExec[], cls: string, label: string) => {
    const n = ss.reduce((a, s) => a + k.o[s].n, 0), v = ss.reduce((a, s) => a + k.o[s].v, 0);
    const on = st === ss.join('\u001f');
    return (
      <button type="button" class={`kpi ${cls} ${on ? 'sel' : ''}`} aria-pressed={on} onClick={() => pick(ss)}>
        <b>{nf0.format(n)}</b><span>{label}</span>
        <small>{ss[0] === 'ok' ? 'dentro da banda' : `${v < 0 ? 'falta' : 'sobra'} ${brlC.format(Math.abs(v))} vs. médio`}{ss[0] === 'ruptura' && k.o.ruptura.n ? ` · ${nf0.format(k.o.ruptura.n)} sem estoque` : ''}</small>
      </button>
    );
  };

  return (
    <section>
      <p class="lead">O estoque físico deve navegar entre o estoque mínimo (TOR) e o máximo permitido (TOR + metade do verde). Abaixo da metade do vermelho é crítico; até o TOG é alerta; acima é excesso. A diferença compara o estoque com o estoque médio de orientação (TOR + verde/2), valorizada pelo custo.</p>
      <div class="kpis k6 exk">
        {card(['ruptura', 'critico'], 'kr', 'Crítico')}
        {card(['alertaInf'], 'ky', 'Alerta inferior')}
        {card(['ok'], 'kg', 'OK')}
        {card(['alertaSup'], 'ky2', 'Alerta superior')}
        {card(['excesso'], 'kb', 'Excesso')}
        <div class="kpi kidx" title={`Estoque ${brl.format(k.est)} · estoque médio ${brl.format(k.medio)} · abaixo do médio ${brl.format(k.falta)} · acima do médio ${brl.format(k.sobra)}`}>
          <b>{k.medio > 0 ? pctE(k.est / k.medio) : '·'}</b><span>Estoque ÷ médio</span>
          <small>{brlC.format(k.est)} de {brlC.format(k.medio)} · {sg(k.est - k.medio)}{brlC.format(k.est - k.medio)}</small>
        </div>
      </div>
      <div class="filters">
        <div><label class="l" for="eq">Buscar material ou descrição</label><input id="eq" type="search" value={f.q} onInput={(e) => { f.setQ((e.target as HTMLInputElement).value); setPage(0); }} /></div>
        {f.plOpts.length > 0 && <Multi id="epl" label="Planejador" value={f.pl} onChange={(v) => { f.setPl(v); setPage(0); }} options={f.plOpts} all="Todos" />}
        <Multi id="eu" label="Unidade" value={f.u} onChange={(v) => { f.setU(v); setPage(0); }} options={uniq(ctx.rows, 'u')} all="Todas" />
        <Multi id="et" label="Desacoplamento" value={f.t} onChange={(v) => { f.setT(v); setPage(0); }} options={uniq(ctx.rows, 't').map(([v]) => [v, TIPO_LABEL[v] ?? v])} all="Todos" />
        <Multi id="es" label="Status do estoque" value={st} onChange={(v) => { setSt(v); setPage(0); }} options={ORD.map((s) => [s, EL[s]])} all="Todos" />
      </div>
      <div class="toolbar"><span class="note">Clique no título de uma coluna para ordenar. Padrão: valor da diferença para o estoque médio, do maior para o menor.</span></div>
      <div class="scroll"><table class="plan fixo">
        <colgroup>
          <col style={{ width: '17%' }} /><col style={{ width: '7%' }} /><col style={{ width: '5%' }} /><col style={{ width: '8%' }} />
          <col style={{ width: '10%' }} /><col style={{ width: '14%' }} /><col style={{ width: '8%' }} /><col style={{ width: '7%' }} />
          <col style={{ width: '8%' }} /><col style={{ width: '9%' }} /><col style={{ width: '7%' }} />
        </colgroup>
        <thead><tr>
          {th('m', 'Item')}{th('u', 'Unidade')}{th('pl', 'Planej.')}{th('t', 'Desacopl.')}{th('st', 'Status · % do TOG')}
          <th>Banda (mín. · máx.)</th>{th('est', 'Estoque', true)}{th('medio', 'Estoque médio', true)}{th('dif', 'Diferença', true)}{th('valor', 'Valor R$', true)}{th('ab', 'NIPs abertas', true)}
        </tr></thead>
        <tbody>
          {view.length ? view.slice(pg * PS, pg * PS + PS).map(({ r, e }) => (
            <tr>
              <td class="it"><div class="it1"><button type="button" class="link" onClick={() => ctx.open(r.m)}>{cod(r.m)}</button></div><div class="it2" title={r.d}>{r.d}</div></td>
              <td>{r.u}</td><td>{r.pl}</td><td>{TIPO_LABEL[r.t] ?? r.t}</td>
              <td><span class={`cam ex-${e.st}`}><b>{pctE(e.pct)}</b>{EL[e.st]}</span></td>
              <td><BandaBar r={r} /><div class="note">{nc(e.b.min)} · {nc(e.b.max)}</div></td>
              <td class="n"><b title={nf.format(r.est)}>{nc(r.est)}</b><div class="note">{r.adu > 0 ? `${nf0.format(r.est / r.adu)} d` : '·'}</div></td>
              <td class="n" title={nf.format(e.b.medio)}>{nc(e.b.medio)}</td>
              <td class="n"><b class={e.dif < 0 ? 'ex-t-falta' : 'ex-t-sobra'} title={nf.format(e.dif)}>{sg(e.dif)}{nc(e.dif)}</b><div class="note">{e.dias != null ? `${sg(e.dias)}${nf0.format(e.dias)} d` : '·'}</div></td>
              <td class="n">{e.valorAbs ? <b class={e.dif < 0 ? 'ex-t-falta' : 'ex-t-sobra'} title={brl.format(e.valor)}>{sg(e.valor)}{brlC.format(e.valor)}</b> : <span class="note">{r.pu > 0 ? '·' : 'sem custo'}</span>}</td>
              <td class="n">{r.ab ? nc(r.ab) : <span class="note">nenhuma</span>}</td>
            </tr>
          )) : <tr><td colSpan={11} class="empty">Nenhum item neste status com esses filtros.</td></tr>}
        </tbody>
      </table></div>
      <div class="pager"><Pager page={pg} pages={pages} total={view.length} setPage={setPage} /></div>
    </section>
  );
}

/** Régua da execução: crítico, alerta inferior, banda esperada, alerta superior; a marca é o estoque físico. */
export function BandaBar({ r }: { r: AppRow }) {
  const b = bandaExec(r);
  if (!(b.tog > 0)) return <span class="note">sem buffer</span>;
  const max = Math.min(Math.max(b.tog, r.est) * 1.05, b.tog * 1.5);
  const p = (v: number) => Math.max(0, (v / max) * 100);
  return (
    <div class="bar exb" title={`Estoque ${nf.format(r.est)} · mínimo ${nf.format(b.min)} · máximo ${nf.format(b.max)} · TOG ${nf.format(b.tog)}`}>
      <i class="r" style={{ width: `${p(b.crit)}%` }} />
      <i class="y" style={{ width: `${p(b.min - b.crit)}%` }} />
      <i class="g" style={{ width: `${p(b.max - b.min)}%` }} />
      <i class="y2" style={{ width: `${p(b.tog - b.max)}%` }} />
      {r.est > b.tog && <i class="x" style={{ width: `${Math.max(0, p(Math.min(r.est, max)) - p(b.tog))}%` }} />}
      <b class={r.est > max ? 'over' : ''} style={{ left: `calc(${Math.min(100, p(Math.max(r.est, 0)))}% - 1px)` }} />
    </div>
  );
}

/* ---------------- falta de estoque ---------------- */

type FK = 'm' | 'u' | 'pl' | 'st' | 'est' | 'falta' | 'ab' | 'na' | 'op' | 'oc';
type Foco = '' | 'nip' | 'op' | 'oc';
const faltaQ = (x: X) => Math.max(0, x.e.b.min - x.r.est);
const faltaV = (x: X) => faltaQ(x) * (x.r.pu > 0 ? x.r.pu : 0);
const fval = (x: X, k: FK): number | string =>
  k === 'm' || k === 'u' || k === 'pl' ? x.r[k]
    : k === 'st' ? ORD.indexOf(x.e.st) * 1e6 + (Number.isFinite(x.e.pct) ? x.e.pct : 0)
      : k === 'est' ? x.r.est : k === 'falta' ? faltaV(x) || faltaQ(x) * 1e-6 : k === 'ab' ? x.r.ab : k === 'na' ? x.r.na ?? 0 : k === 'op' ? x.r.opa ?? 0 : x.r.oca ?? 0;

/** Itens em ruptura ou críticos, com NIPs e ordens abertas e o que está em atraso de entrega. */
function Falta({ ctx }: { ctx: Ctx }) {
  const f = useFilters('e.', ctx);
  const [foco, setFoco] = useState<Foco>('');
  const [open, setOpen] = useState('');
  const [page, setPage] = useState(0);
  const [sortK, setSortK] = useState<FK>('st');
  const [sortD, setSortD] = useState(1);
  const hoje = ctx.runId;
  const semOrdens = !ctx.rows.some((r) => r.op != null);

  const all = useMemo(() => ctx.rows.filter((r) => !r.err && r.tog > 0 && f.match(r)).map((r) => ({ r, e: execucao(r) }))
    .filter((x) => x.e.st === 'ruptura' || x.e.st === 'critico'), [ctx.rows, f.q, f.u, f.t, f.pl, ctx.meus]);
  const k = useMemo(() => {
    const o = { rup: 0, crit: 0, faltaV: 0, nipN: 0, nipQ: 0, nipAtN: 0, nipAtQ: 0, opAtN: 0, opAtQ: 0, ocAtN: 0, ocAtQ: 0, semNip: 0 };
    for (const x of all) {
      if (x.e.st === 'ruptura') o.rup++; else o.crit++;
      o.faltaV += faltaV(x);
      if (x.r.ab > 0) { o.nipN++; o.nipQ += x.r.ab; } else o.semNip++;
      if (x.r.na) { o.nipAtN++; o.nipAtQ += x.r.na; }
      if (x.r.opa) { o.opAtN++; o.opAtQ += x.r.opa; }
      if (x.r.oca) { o.ocAtN++; o.ocAtQ += x.r.oca; }
    }
    return o;
  }, [all]);
  const view = useMemo(() => all.filter(({ r }) => !foco || (foco === 'nip' ? (r.na ?? 0) > 0 : foco === 'op' ? (r.opa ?? 0) > 0 : (r.oca ?? 0) > 0))
    .sort((x, y) => {
      const vx = fval(x, sortK), vy = fval(y, sortK);
      return (typeof vx === 'number' ? vx - (vy as number) : String(vx).localeCompare(String(vy))) * sortD || faltaV(y) - faltaV(x);
    }), [all, foco, sortK, sortD]);
  const th = (k2: FK, label: any, n = false) => (
    <th class={n ? 'n' : ''} aria-sort={sortK === k2 ? (sortD > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" class="thb" onClick={() => { setSortD(sortK === k2 ? -sortD : n ? -1 : 1); setSortK(k2); setPage(0); }}>{label}{sortK === k2 ? (sortD > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );
  const pages = Math.max(1, Math.ceil(view.length / PS)); const pg = Math.min(page, pages - 1);
  const card = (fc: Foco, cls: string, n: number, label: string, sub: string, off = false) => (
    <button type="button" class={`kpi ${cls} ${foco === fc && fc ? 'sel' : ''}`} aria-pressed={foco === fc} disabled={off} onClick={() => { setFoco(foco === fc ? '' : fc); setPage(0); }}>
      <b>{nf0.format(n)}</b><span>{label}</span><small>{sub}</small>
    </button>
  );
  const atr = (q: number | null | undefined, tot: number | null) => (tot == null ? <span class="note">·</span>
    : <><b>{nc(tot)}</b>{q ? <div class="atr-t">{nc(q)} em atraso</div> : <div class="note">{tot ? 'em dia' : '·'}</div>}</>);

  return (
    <section>
      <p class="lead">Itens em ruptura ou críticos (estoque abaixo da metade do vermelho), com o que está pendente de entrega: NIPs abertas e ordens de produção e de compra, destacando o que já passou da data de entrega. Clique na linha para ver as NIPs e ordens do item.</p>
      <div class="kpis k6 exk">
        {card('', 'kr', k.rup + k.crit, 'Itens em falta', `${nf0.format(k.rup)} sem estoque · ${nf0.format(k.crit)} críticos`)}
        <div class="kpi kr"><b>{brlC.format(k.faltaV)}</b><span>Falta até o mínimo</span><small>(TOR − estoque) × custo</small></div>
        <div class="kpi ky"><b>{nf0.format(k.nipN)}</b><span>Com NIPs abertas</span><small>{nc(k.nipQ)} peças · {nf0.format(k.semNip)} sem NIP</small></div>
        {card('nip', 'kr', k.nipAtN, 'NIPs em atraso', `${nc(k.nipAtQ)} peças`)}
        {card('op', 'kr', k.opAtN, 'OPs em atraso', semOrdens ? 'sem ops.xlsx na carga' : `${nc(k.opAtQ)} peças`, semOrdens)}
        {card('oc', 'kr', k.ocAtN, 'OCs em atraso', semOrdens ? 'sem ocs.xlsx na carga' : `${nc(k.ocAtQ)} peças`, semOrdens)}
      </div>
      <div class="filters f3">
        <div><label class="l" for="fq">Buscar material ou descrição</label><input id="fq" type="search" value={f.q} onInput={(e) => { f.setQ((e.target as HTMLInputElement).value); setPage(0); }} /></div>
        {f.plOpts.length > 0 && <Multi id="fpl" label="Planejador" value={f.pl} onChange={(v) => { f.setPl(v); setPage(0); }} options={f.plOpts} all="Todos" />}
        <Multi id="fu" label="Unidade" value={f.u} onChange={(v) => { f.setU(v); setPage(0); }} options={uniq(ctx.rows, 'u')} all="Todas" />
        <Multi id="ft" label="Desacoplamento" value={f.t} onChange={(v) => { f.setT(v); setPage(0); }} options={uniq(ctx.rows, 't').map(([v]) => [v, TIPO_LABEL[v] ?? v])} all="Todos" />
      </div>
      {foco && <div class="toolbar"><span class="note">Mostrando só itens com {foco === 'nip' ? 'NIPs' : foco === 'op' ? 'OPs' : 'OCs'} em atraso.</span><button type="button" class="sm" onClick={() => setFoco('')}>Mostrar todos</button></div>}
      <div class="scroll"><table class="plan fixo falta">
        <colgroup>
          <col style={{ width: '17%' }} /><col style={{ width: '7%' }} /><col style={{ width: '5%' }} /><col style={{ width: '9%' }} />
          <col style={{ width: '9%' }} /><col style={{ width: '10%' }} /><col style={{ width: '9%' }} /><col style={{ width: '9%' }} />
          <col style={{ width: '9%' }} /><col style={{ width: '9%' }} /><col style={{ width: '4%' }} />
        </colgroup>
        <thead><tr>
          {th('m', 'Item')}{th('u', 'Unidade')}{th('pl', 'Planej.')}{th('st', 'Status · % do TOG')}{th('est', 'Estoque · mínimo', true)}{th('falta', 'Falta até o mínimo', true)}
          {th('ab', 'NIPs abertas', true)}{th('na', 'NIPs em atraso', true)}{th('op', 'OPs abertas', true)}{th('oc', 'OCs abertas', true)}<th><span class="sr">Abrir</span></th>
        </tr></thead>
        <tbody>
          {view.length ? view.slice(pg * PS, pg * PS + PS).flatMap((x) => {
            const { r, e } = x; const on = open === r.m;
            const tr = (
              <tr class={`clk ${on ? 'open' : ''}`} onClick={() => setOpen(on ? '' : r.m)}>
                <td class="it"><div class="it1"><button type="button" class="link" onClick={(ev) => { ev.stopPropagation(); ctx.open(r.m); }}>{cod(r.m)}</button></div><div class="it2" title={r.d}>{r.d}</div></td>
                <td>{r.u}</td><td>{r.pl}</td>
                <td><span class={`cam ex-${e.st}`}><b>{pctE(e.pct)}</b>{EL[e.st]}</span></td>
                <td class="n"><b title={nf.format(r.est)}>{nc(r.est)}</b><div class="note">mín. {nc(e.b.min)}</div></td>
                <td class="n"><b class="ex-t-falta">{nc(faltaQ(x))}</b><div class="note">{faltaV(x) ? brlC.format(faltaV(x)) : r.pu > 0 ? '·' : 'sem custo'}</div></td>
                <td class="n">{r.ab ? <><b>{nc(r.ab)}</b><div class="note">{nf0.format((r.od ?? []).filter((o) => o[0] === 'N').length)} NIPs</div></> : <span class="warn">nenhuma</span>}</td>
                <td class="n">{r.na ? <b class="atr-t">{nc(r.na)}</b> : <span class="note">·</span>}</td>
                <td class="n">{atr(r.opa, r.op)}</td>
                <td class="n">{atr(r.oca, r.oc)}</td>
                <td class="n"><button type="button" class="tg" aria-expanded={on} aria-label={on ? 'Fechar ordens do item' : 'Ver ordens do item'} onClick={(ev) => { ev.stopPropagation(); setOpen(on ? '' : r.m); }}>{on ? '▾' : '▸'}</button></td>
              </tr>
            );
            return on ? [tr, <tr class="det"><td colSpan={11}><OrdensItem r={r} hoje={hoje} /></td></tr>] : [tr];
          }) : <tr><td colSpan={11} class="empty">Nenhum item em falta com esses filtros.</td></tr>}
        </tbody>
      </table></div>
      <div class="pager"><Pager page={pg} pages={pages} total={view.length} setPage={setPage} /></div>
    </section>
  );
}

import { useMemo, useState } from 'preact/hooks';
import { agrupaValor, diasDe, valorZero, somaValor, valorItem, type AppRow, type Valor } from '../model';
import type { Ctx } from './ctx';
import { Select, cod, nf, nf0, remember, remembered, uniq } from './parts';
import { TIPO_LABEL } from './perfis';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const brlc = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const dias = (v: number, adu: number) => { const d = diasDe(v, adu); return d == null ? '·' : `${nf.format(d)} d`; };

type Dim = 'tipo' | 'unidade' | 'planejador' | 'grupo' | 'item';
const DIMS: Array<[Dim, string]> = [['tipo', 'Ponto de desacoplamento'], ['unidade', 'Unidade'], ['planejador', 'Planejador'], ['grupo', 'Grupo de planejamento'], ['item', 'Item']];
type Col = 'adu' | 'r' | 'y' | 'g' | 'tog' | 'est' | 'alvo' | 'ordens' | 'n';
const PS = 100;

/** Análise de impacto: camadas e ordens em valor e em dias, somando item a item, nos níveis de agregação. */
export function Analises({ ctx, exportar }: { ctx: Ctx; exportar: (name: string, rows: Record<string, unknown>[]) => Promise<void> }) {
  const [t, setT] = useState(remembered('a.t'));
  const [u, setU] = useState(remembered('a.u'));
  const [pl, setPl] = useState(remembered('a.pl'));
  const [gr, setGr] = useState(remembered('a.gr'));
  const [dim, setDim] = useState<Dim>((remembered('a.dim') as Dim) || 'tipo');
  const [sortK, setSortK] = useState<Col>('tog');
  const [sortD, setSortD] = useState(-1);
  const [page, setPage] = useState(0);
  const [msg, setMsg] = useState('');
  const set = (k: string, f: (v: string) => void) => (v: string) => { f(v); remember('a.' + k, v); setPage(0); };

  const grupos = ctx.config.grupos;
  const gruposDo = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const g of grupos) for (const p of g.planejadores) m.set(p, [...(m.get(p) ?? []), g.nome]);
    return m;
  }, [grupos]);
  const grupoSel = grupos.find((g) => g.id === gr);

  const base = useMemo(() => ctx.rows.filter((r) => !r.err && (!t || r.t === t) && (!u || r.u === u) && (!pl || r.pl === pl)
    && (!grupoSel || grupoSel.planejadores.includes(r.pl))), [ctx.rows, t, u, pl, grupoSel]);
  const total = useMemo(() => base.reduce((a, r) => somaValor(a, valorItem(r)), valorZero()), [base]);

  const linhas = useMemo(() => {
    if (dim === 'item') return base.map((r) => ({ k: r.m, label: `${cod(r.m)} · ${r.d}`, v: valorItem(r), r }));
    const key = (r: AppRow): string[] => dim === 'tipo' ? [r.t] : dim === 'unidade' ? [r.u] : dim === 'planejador' ? [r.pl || 'sem planejador']
      : (gruposDo.get(r.pl) ?? ['sem grupo']);
    return [...agrupaValor(base, key)].map(([k, v]) => ({ k, label: dim === 'tipo' ? TIPO_LABEL[k] ?? k : k, v, r: undefined as AppRow | undefined }));
  }, [base, dim, gruposDo]);
  const sorted = [...linhas].sort((a, b) => (a.v[sortK] - b.v[sortK]) * sortD || a.label.localeCompare(b.label));
  const pages = Math.max(1, Math.ceil(sorted.length / PS)); const pg = Math.min(page, pages - 1);
  const max = Math.max(1, ...linhas.map((l) => Math.max(l.v.tog, l.v.est)));
  const multi = dim === 'grupo' && [...gruposDo.values()].some((g) => g.length > 1);

  const th = (k: Col, label: string) => (
    <th class="n" aria-sort={sortK === k ? (sortD > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" class="thb" onClick={() => { setSortD(sortK === k ? -sortD : -1); setSortK(k); }}>{label}{sortK === k ? (sortD > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );
  const exp = async () => {
    setMsg('');
    const rows = sorted.map(({ label, v, r }) => ({
      [DIMS.find(([d]) => d === dim)![1]]: label, ...(r ? { Unidade: r.u, Tipo: r.t, Planejador: r.pl, 'Custo unitário': r.pu } : {}),
      Itens: v.n, 'Sem custo': v.semCusto, 'ADU R$/dia': round(v.adu),
      'Vermelho R$': round(v.r), 'Vermelho dias': rd(v.r, v.adu), 'Amarelo R$': round(v.y), 'Amarelo dias': rd(v.y, v.adu),
      'Verde R$': round(v.g), 'Verde dias': rd(v.g, v.adu), 'Camadas (TOG) R$': round(v.tog), 'Camadas dias': rd(v.tog, v.adu),
      'Estoque médio alvo R$': round(v.alvo), 'Alvo dias': rd(v.alvo, v.adu), 'Estoque atual R$': round(v.est), 'Estoque dias': rd(v.est, v.adu),
      'Ordens sugeridas': v.nOrdens, 'Ordens R$': round(v.ordens),
    }));
    try { await exportar(`ANALISE_VALOR_${ctx.runId.split('-').reverse().join('.')}.xlsx`, rows); setMsg('Excel salvo.'); } catch (e: any) { setMsg(e.message); }
  };

  const plOpts = useMemo(() => [...new Set(ctx.rows.filter((r) => (!u || r.u === u) && (!t || r.t === t)).map((r) => r.pl).filter(Boolean))].sort().map((x) => [x, x] as [string, string]), [ctx.rows, u, t]);
  const kpi = (label: string, v: number, d?: string, cls = '') => (
    <div class={`kpi ${cls}`}><b>{brlc.format(v)}</b><span>{label}{d && <> · <strong>{d}</strong></>}</span></div>
  );

  return (
    <section>
      <p class="lead">Camadas do buffer e ordens em valor (custo unitário do SAP × quantidade), item a item, somadas no nível escolhido. Os dias são o valor dividido pelo consumo diário em valor (ADU × custo) do mesmo conjunto.</p>
      <div class="filters">
        <Select id="at" label="Ponto de desacoplamento" value={t} onChange={set('t', setT)} options={uniq(ctx.rows, 't').map(([v]) => [v, TIPO_LABEL[v] ?? v])} all="Todos" />
        <Select id="au" label="Unidade" value={u} onChange={set('u', setU)} options={uniq(ctx.rows, 'u')} all="Todas" />
        <Select id="apl" label="Planejador" value={pl} onChange={set('pl', setPl)} options={plOpts} all="Todos" />
        <Select id="agr" label="Grupo de planejamento" value={gr} onChange={set('gr', setGr)} options={grupos.map((g) => [g.id, g.nome])} all="Todos" />
        <Select id="adim" label="Ver por" value={dim} onChange={(v) => { setDim(v as Dim); remember('a.dim', v); setPage(0); }} options={DIMS} />
      </div>

      <div class="kpis vk">
        {kpi('Camadas (TOG)', total.tog, dias(total.tog, total.adu))}
        {kpi('Vermelho', total.r, dias(total.r, total.adu), 'kr')}
        {kpi('Amarelo', total.y, dias(total.y, total.adu), 'ky')}
        {kpi('Verde', total.g, dias(total.g, total.adu), 'kg')}
        {kpi('Estoque médio alvo', total.alvo, dias(total.alvo, total.adu))}
        {kpi('Estoque atual', total.est, dias(total.est, total.adu))}
        {kpi(`Ordens sugeridas (${nf0.format(total.nOrdens)})`, total.ordens)}
        {kpi('Consumo (ADU) por dia', total.adu)}
      </div>
      <p class="note">{nf0.format(total.n)} itens{total.semCusto ? `, ${nf0.format(total.semCusto)} sem custo no SAP (entram com valor zero)` : ''}.
        {!ctx.rows.some((r) => r.pu > 0) && <strong> Esta rodada foi calculada sem o custo.xlsx: inclua o arquivo na carga do dia para ver os valores.</strong>}
        {multi && ' Planejadores em mais de um grupo aparecem em cada um deles; a soma dos grupos pode passar do total.'}</p>

      <div class="toolbar"><span class="grow" /><span class="note" role="status">{msg}</span><button type="button" onClick={exp}>Baixar Excel</button></div>
      <div class="scroll"><table class="vtab">
        <thead><tr>
          <th>{DIMS.find(([d]) => d === dim)![1]}</th>{th('n', 'Itens')}{th('adu', 'ADU R$/dia')}
          {th('r', 'Vermelho')}{th('y', 'Amarelo')}{th('g', 'Verde')}{th('tog', 'Camadas')}{th('alvo', 'Alvo')}{th('est', 'Estoque')}{th('ordens', 'Ordens')}
          <th>Camadas e estoque</th>
        </tr></thead>
        <tbody>
          {sorted.length ? sorted.slice(pg * PS, pg * PS + PS).map(({ k, label, v, r }) => (
            <tr>
              <td class="desc">{r ? <button type="button" class="link" onClick={() => ctx.open(r.m)}>{label}</button> : label}</td>
              <td class="n">{nf0.format(v.n)}</td>
              <td class="n">{brl.format(v.adu)}</td>
              <Cell v={v.r} adu={v.adu} /><Cell v={v.y} adu={v.adu} /><Cell v={v.g} adu={v.adu} /><Cell v={v.tog} adu={v.adu} b /><Cell v={v.alvo} adu={v.adu} /><Cell v={v.est} adu={v.adu} />
              <td class="n">{v.nOrdens ? <>{brl.format(v.ordens)}<br /><span class="note">{nf0.format(v.nOrdens)} {v.nOrdens === 1 ? "ordem" : "ordens"}</span></> : '·'}</td>
              <td><div class="vbar" title={`Vermelho ${brl.format(v.r)} · Amarelo ${brl.format(v.y)} · Verde ${brl.format(v.g)} · Estoque ${brl.format(v.est)}`}>
                <i class="r" style={{ width: `${(v.r / max) * 100}%` }} /><i class="y" style={{ width: `${(v.y / max) * 100}%` }} /><i class="g" style={{ width: `${(v.g / max) * 100}%` }} />
                <b style={{ left: `calc(${Math.min(100, (v.est / max) * 100)}% - 1px)` }} />
              </div></td>
            </tr>
          )) : <tr><td colSpan={11} class="empty">Nenhum item com esses filtros.</td></tr>}
        </tbody>
        {sorted.length > 1 && dim !== 'item' && (
          <tfoot><tr><td><b>Total</b></td><td class="n">{nf0.format(total.n)}</td><td class="n">{brl.format(total.adu)}</td>
            <Cell v={total.r} adu={total.adu} /><Cell v={total.y} adu={total.adu} /><Cell v={total.g} adu={total.adu} /><Cell v={total.tog} adu={total.adu} b /><Cell v={total.alvo} adu={total.adu} /><Cell v={total.est} adu={total.adu} />
            <td class="n">{brl.format(total.ordens)}</td><td /></tr></tfoot>
        )}
      </table></div>
      {pages > 1 && (
        <div class="pager"><div class="row">
          <button type="button" disabled={pg === 0} onClick={() => setPage(pg - 1)}>Anterior</button>
          <span class="note">{nf0.format(sorted.length)} linhas · página {pg + 1} de {pages}</span>
          <button type="button" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>Próxima</button>
        </div></div>
      )}
    </section>
  );
}

function Cell({ v, adu, b }: { v: number; adu: number; b?: boolean }) {
  return <td class="n">{b ? <b>{brl.format(v)}</b> : brl.format(v)}<br /><span class="note">{dias(v, adu)}</span></td>;
}
const round = (x: number) => Math.round(x * 100) / 100;
const rd = (v: number, adu: number) => { const d = diasDe(v, adu); return d == null ? '' : Math.round(d * 10) / 10; };
export type { Valor };

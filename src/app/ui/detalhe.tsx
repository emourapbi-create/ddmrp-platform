import { useMemo, useState } from 'preact/hooks';
import { agrupaValor, diasDe, valorZero, somaValor, valorItem, type AppRow } from '../model';
import type { Ctx } from './ctx';
import { Select, cod, nf, nf0, remember, remembered } from './parts';
import { TIPO_LABEL } from './perfis';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const brlc = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const dias = (v: number, adu: number) => { const d = diasDe(v, adu); return d == null ? '·' : `${nf.format(d)} d`; };

type Dim = 'tipo' | 'unidade' | 'planejador' | 'grupo' | 'item';
const DIMS: Array<[Dim, string]> = [['tipo', 'Ponto de desacoplamento'], ['unidade', 'Unidade'], ['planejador', 'Planejador'], ['grupo', 'Grupo de planejamento'], ['item', 'Item']];
type Col = 'adu' | 'r' | 'y' | 'g' | 'tog' | 'est' | 'alvo' | 'ordens' | 'n';
const PS = 100;

/** Tabela detalhada: camadas e ordens em valor e em dias, por nível ou item a item. */
export function Detalhe({ ctx, base, gruposDo, exportar }: { ctx: Ctx; base: AppRow[]; gruposDo: Map<string, string[]>; exportar: (name: string, rows: Record<string, unknown>[]) => Promise<void> }) {
  const [dim, setDim] = useState<Dim>((remembered('a.ddim') as Dim) || 'item');
  const [sortK, setSortK] = useState<Col>('tog');
  const [sortD, setSortD] = useState(-1);
  const [page, setPage] = useState(0);
  const [msg, setMsg] = useState('');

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

  return (
    <section>
      <div class="toolbar"><Select id="adim" label="Ver por" value={dim} onChange={(v) => { setDim(v as Dim); remember('a.ddim', v); setPage(0); }} options={DIMS} /><span class="grow" /><span class="note" role="status">{msg}</span><button type="button" onClick={exp}>Baixar Excel</button></div>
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

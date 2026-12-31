import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Pend, PendSit } from '../proc';
import { TIPOS_INC } from '../../pipeline/regras';
import type { Ctx } from './ctx';
import { Multi, NONE, Pager, cod, fd, fdt, nf0, sel as selOf } from './parts';

const SIT: Array<[PendSit, string]> = [['aberta', 'Aberta'], ['andamento', 'Em andamento'], ['resolvida', 'Resolvida']];
const SL = Object.fromEntries(SIT) as Record<PendSit, string>;
const CURTO: Record<string, string> = {
  status: 'Status fora da lista', semCadastro: 'Sem cadastro SAP', dltZero: 'DLT zero', demandaSemCadastro: 'Demanda sem cadastro',
  demandaSemEstrutura: 'Demanda sem estrutura', duplicado: 'Duplicado no cadastro', semPerfil: 'Sem perfil de buffer',
};
const PS = 100;

/** Pendências da carga: cada inconsistência do log vira uma pendência por item, que o planejador acompanha até resolver. */
export function Pendencias({ ctx }: { ctx: Ctx }) {
  const [list, setList] = useState<Pend[] | null>(null);
  const [erro, setErro] = useState('');
  const [sit, setSit] = useState('aberta' + '\u001f' + 'andamento');
  const [tipo, setTipo] = useState('');
  const [pl, setPl] = useState(ctx.meus.size ? '__meus' : '');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  useEffect(() => ctx.store.watchPend(setList, setErro), [ctx.store]);

  const plOpts: Array<[string, string]> = useMemo(() => [
    ...(ctx.meus.size ? [['__meus', 'Meus planejadores'] as [string, string]] : []),
    ['__sem', 'Sem planejador'],
    ...[...new Set((list ?? []).map((p) => p.pl ?? '').filter(Boolean))].sort().map((x) => [x, x] as [string, string]),
  ], [list, ctx.meus]);
  const plOk = (p: Pend) => !pl || (pl !== NONE && selOf(pl).some((v) => (v === '__meus' ? !ctx.meus.size || ctx.meus.has(p.pl ?? '') : v === '__sem' ? !p.pl : v === p.pl)));
  const view = useMemo(() => (list ?? []).filter((p) => {
    if (sit && (sit === NONE || !selOf(sit).includes(p.st))) return false;
    if (tipo && (tipo === NONE || !selOf(tipo).includes(p.tipo))) return false;
    if (!plOk(p)) return false;
    if (q) { const t = q.trim().toLowerCase(); if (!cod(p.m).toLowerCase().includes(t.replace(/^0+/, '')) && !(p.det ?? '').toLowerCase().includes(t) && !(p.obs ?? '').toLowerCase().includes(t)) return false; }
    return true;
  }).sort((a, b) => (a.st === b.st ? 0 : a.st === 'resolvida' ? 1 : b.st === 'resolvida' ? -1 : 0) || a.first.localeCompare(b.first) || a.m.localeCompare(b.m)), [list, sit, tipo, pl, q, ctx.meus]);
  const pages = Math.max(1, Math.ceil(view.length / PS)); const pg = Math.min(page, pages - 1);
  const cnt = useMemo(() => { const c: Record<string, number> = { aberta: 0, andamento: 0, resolvida: 0, reab: 0 }; for (const p of list ?? []) if (plOk(p)) { c[p.st]++; if (p.reab && p.st !== 'resolvida') c.reab++; } return c; }, [list, pl, ctx.meus]);
  const tipos = useMemo(() => Object.keys(TIPOS_INC).filter((k) => (list ?? []).some((p) => p.tipo === k)).map((k) => [k, CURTO[k] ?? k] as [string, string]), [list]);

  const salvar = async (p: Pend, patch: Partial<Pend>) => {
    setBusy(p.id);
    try {
      const { auto: _a, ...x } = p;
      await ctx.store.putPend([{ ...x, ...patch, ...(patch.st === 'resolvida' || patch.st === 'aberta' || patch.st === 'andamento' ? { reab: patch.st === 'resolvida' ? false : p.reab } : {}), by: ctx.me, at: new Date().toISOString() }]);
      setEdit((e) => { const n = { ...e }; delete n[p.id]; return n; });
    } catch (e: any) { setErro(e.message); } finally { setBusy(''); }
  };
  const chips = (k: string, l: string, extra?: string) => (
    <button type="button" class={`kpi ${sit === k ? 'sel' : ''}`} aria-pressed={sit === k} onClick={() => { setSit(sit === k ? '' : k); setPage(0); }}><b class={extra}>{nf0.format(k.split('\u001f').reduce((s, x) => s + (cnt[x] ?? 0), 0))}</b><span>{l}</span></button>
  );

  return (
    <section>
      <p class="note">Cada carga do dia grava o log de inconsistências. Cada linha vira uma pendência por item, com o planejador do cadastro SAP. Se o problema não aparecer na carga seguinte, a pendência fecha sozinha; se voltar, reabre.</p>
      <div class="kpis k5">
        {chips('aberta\u001fandamento', 'Pendentes')}
        {chips('aberta', 'Abertas', cnt.aberta ? 'atr-t' : '')}
        {chips('andamento', 'Em andamento')}
        {chips('resolvida', 'Resolvidas')}
        <div class="kpi"><b>{nf0.format(cnt.reab)}</b><span>Reabertas (voltaram na carga)</span></div>
      </div>
      <div class="filters">
        <div><label class="l" for="pq">Buscar material, detalhe ou observação</label><input id="pq" type="search" value={q} onInput={(e) => { setQ((e.target as HTMLInputElement).value); setPage(0); }} /></div>
        <Multi id="ppl" label="Planejador" value={pl} onChange={(v) => { setPl(v); setPage(0); }} options={plOpts} all="Todos" />
        <Multi id="pt" label="Tipo" value={tipo} onChange={(v) => { setTipo(v); setPage(0); }} options={tipos} all="Todos" />
        <Multi id="ps" label="Situação" value={sit} onChange={(v) => { setSit(v); setPage(0); }} options={SIT} all="Todas" />
      </div>
      {erro && <p class="warn">{erro}</p>}
      {list == null ? <p class="empty" role="status">Carregando pendências…</p> : <>
        <div class="scroll"><table class="pendt">
          <colgroup><col style={{ width: '17%' }} /><col style={{ width: '15%' }} /><col style={{ width: '7%' }} /><col style={{ width: '11%' }} /><col style={{ width: '9%' }} /><col style={{ width: '13%' }} /><col /><col style={{ width: '90px' }} /></colgroup>
          <thead><tr><th>Item · unidade</th><th>Tipo</th><th>Planej.</th><th>Desde · última carga</th><th>Cargas</th><th>Situação</th><th>Observação</th><th class="act"><span class="sr">Salvar</span></th></tr></thead>
          <tbody>
            {view.slice(pg * PS, pg * PS + PS).map((p) => {
              const ob = edit[p.id] ?? p.obs ?? '';
              const r = ctx.rows.find((x) => x.m === p.m);
              return <tr class={p.st === 'resolvida' ? 'done' : ''}>
                <td class="it"><div class="it1">{r ? <button type="button" class="link" onClick={() => ctx.open(p.m)}>{cod(p.m)}</button> : cod(p.m)}</div>
                  <div class="it2">{p.u && <b class="un">{p.u}</b>}{r ? ` · ${r.d}` : ''}</div></td>
                <td title={TIPOS_INC[p.tipo]}>{CURTO[p.tipo] ?? p.tipo}{p.det && <div class="note">{p.det}</div>}</td>
                <td>{p.pl || <span class="note">·</span>}</td>
                <td>{fd(p.first)}{p.last !== p.first && <div class="note">até {fd(p.last)}</div>}</td>
                <td class="n">{nf0.format(p.vezes ?? 1)}</td>
                <td>{!ctx.canDecide ? <span class={`ps-${p.st}`}>{SL[p.st]}</span> : <select aria-label={`Situação de ${cod(p.m)}`} class={`ps-${p.st}`} value={p.st} disabled={busy === p.id} onChange={(e) => salvar(p, { st: (e.target as HTMLSelectElement).value as PendSit, obs: ob })}>{SIT.map(([k, l]) => <option value={k}>{l}</option>)}</select>}
                  <div class="note">{p.auto ? 'fechou sozinha' : p.reab ? 'reaberta' : p.by ? `${ctx.name(p.by)}${p.at ? `, ${fdt(p.at)}` : ''}` : ''}</div></td>
                <td>{ctx.canDecide ? <input aria-label={`Observação de ${cod(p.m)}`} value={ob} placeholder="O que foi feito, quem resolve…" onInput={(e) => setEdit({ ...edit, [p.id]: (e.target as HTMLInputElement).value })} /> : p.obs}</td>
                <td class="act">{ctx.canDecide && edit[p.id] != null && edit[p.id] !== (p.obs ?? '') && <button type="button" class="primary sm" disabled={busy === p.id} onClick={() => salvar(p, { obs: ob.trim() })}>Salvar</button>}</td>
              </tr>;
            })}
            {!view.length && <tr><td colSpan={8} class="empty">{list.length ? 'Nenhuma pendência com esses filtros.' : 'Nenhuma pendência registrada. Elas aparecem a partir da próxima carga do dia.'}</td></tr>}
          </tbody>
        </table></div>
        <Pager page={pg} pages={pages} total={view.length} setPage={setPage} />
      </>}
    </section>
  );
}

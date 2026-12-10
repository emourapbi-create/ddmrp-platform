import { TIPO_LABEL } from './perfis';
import { useMemo, useState } from 'preact/hooks';
import { atrasoDisparo, disparoAtrasado, type AppRow } from '../model';
import type { Ctx } from './ctx';
import { Mais, OrdensItem } from './ordens';
import {
  BufferBar, Pager, cod, SL, Select, Multi, has, sel as selOf, NONE, StatusTag, ZL, ZONES, ZoneTag, fd, nf, nf0, pct, remember, remembered, situacao, uniq, initial, takePreset,
} from './parts';

const PS = 100;

export function useFilters(prefix: string, ctx: Ctx) {
  const [q, setQ] = useState('');
  const [pl, setPl0] = useState(() => initial(prefix + 'pl', ctx.meus.size ? '__meus' : ''));
  const setPl = (v: string) => { setPl0(v); remember(prefix + 'pl', v); };
  const plOk = (r: AppRow) => !pl || (pl !== NONE && selOf(pl).some((v) => (v === '__meus' ? !ctx.meus.size || ctx.meus.has(r.pl) : v === r.pl)));
  const plOpts: Array<[string, string]> = [...(ctx.meus.size ? [['__meus', 'Meus planejadores'] as [string, string]] : []),
    ...[...new Set(ctx.rows.map((r) => r.pl).filter(Boolean))].sort().map((x) => [x, x] as [string, string])];
  const [u, setU0] = useState(() => initial(prefix + 'u'));
  const [t, setT0] = useState(() => initial(prefix + 't'));
  const setU = (v: string) => { setU0(v); remember(prefix + 'u', v); };
  const setT = (v: string) => { setT0(v); remember(prefix + 't', v); };
  const match = (r: AppRow) => plOk(r) && has(u, r.u) && has(t, r.t)
    && (!q || r.m.toLowerCase().includes(q.toLowerCase()) || r.d.toLowerCase().includes(q.toLowerCase()));
  return { q, setQ, u, setU, t, setT, pl, setPl, plOpts, match };
}

/* ---------------- Planejamento ---------------- */

type Sit = 'pendente' | 'ordens' | 'atrasados' | 'decididas' | 'recusada' | 'todos';
const SITS: Array<[Sit, string]> = [['ordens', 'Só itens com disparo'], ['atrasados', 'Disparos atrasados (maiores que o verde)'], ['pendente', 'Disparos pendentes'], ['decididas', 'Disparos aprovados e ajustados'], ['recusada', 'Disparos recusados']];

export function Planejamento({ ctx }: { ctx: Ctx }) {
  const f = useFilters('p.', ctx);
  const [z, setZ] = useState(() => takePreset('p.z') ?? '');
  const [sit, setSit] = useState<string>(() => takePreset('p.sit') ?? '');
  const [sortK, setSortK] = useState<SortK>(() => (takePreset('p.sort') as SortK) ?? 'camada');
  const [sortD, setSortD] = useState(() => Number(takePreset('p.dir') ?? 1));
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState('');
  const [aberto, setAberto] = useState('');
  const [recusa, setRecusa] = useState('');
  const [mot, setMot] = useState('');

  const base = useMemo(() => ctx.rows.filter(f.match), [ctx.rows, f.q, f.u, f.t, f.pl, ctx.meus]);
  const counts = useMemo(() => {
    const c = { itens: base.length, VERMELHO: 0, AMARELO: 0, VERDE: 0, EXCESSO: 0, ordens: 0, atrasados: 0, pendente: 0, aprovada: 0, ajustada: 0, recusada: 0 } as Record<string, number>;
    for (const r of base) {
      if (r.z) c[r.z]++;
      const s = situacao(r, ctx.decisions.get(r.m));
      if (r.sug > 0) c.ordens++;
      if (disparoAtrasado(r)) c.atrasados++;
      if (s) c[s]++;
    }
    return c;
  }, [base, ctx.decisions]);

  const view = useMemo(() => {
    const v = base.filter((r) => {
      if (!has(z, r.z)) return false;
      if (!sit) return true;
      if (sit === NONE) return false;
      const s = situacao(r, ctx.decisions.get(r.m));
      return selOf(sit).some((x) => x === 'ordens' ? r.sug > 0 : x === 'atrasados' ? disparoAtrasado(r) : x === 'decididas' ? s === 'aprovada' || s === 'ajustada' : s === x);
    });
    return v.sort((a, b) => {
      if (sortK === 'camada') return (camadaOrd(a) - camadaOrd(b) || a.pr - b.pr) * sortD;
      const val = (r: AppRow) => (sortK === 'otog' ? otog(r) * (r.pu || 1) : sortK === 'atraso' ? atrasoDisparo(r).valor || atrasoDisparo(r).excedente * 1e-6 : r[sortK as keyof AppRow]);
      const x = val(a), y = val(b);
      return (typeof x === 'number' ? x - (y as number) : String(x).localeCompare(String(y))) * sortD;
    });
  }, [base, z, sit, sortK, sortD, ctx.decisions]);

  const pages = Math.max(1, Math.ceil(view.length / PS));
  const pg = Math.min(page, pages - 1);
  const slice = view.slice(pg * PS, pg * PS + PS);
  const pendSlice = slice.filter((r) => situacao(r, ctx.decisions.get(r.m)) === 'pendente');
  const reset = () => { setPage(0); setSel(new Set()); };

  const approve = async (list: AppRow[]) => {
    let n = 0;
    for (const r of list) {
      setBusy(`Aprovando ${++n} de ${list.length}…`);
      await ctx.decide({ m: r.m, st: 'aprovada', q: r.sug, de: r.de, sug: r.sug, mot: '', by: ctx.me, at: new Date().toISOString() });
    }
    setBusy(''); setSel(new Set());
  };
  const run = (f: () => Promise<void>) => f().catch((e) => setBusy('Erro: ' + e.message));

  const kpi = (k: string, label: string, onClick: () => void, on: boolean, dot?: string) => (
    <button type="button" class={`kpi ${on ? 'sel' : ''}`} onClick={onClick} aria-pressed={on}>
      <b>{nf0.format(counts[k] ?? 0)}</b><span>{dot && <span class={`dot z-${dot}`} />}{label}</span>
    </button>
  );
  const th = (k: SortK, label: string, n?: boolean) => (
    <th class={n ? 'n' : ''} aria-sort={sortK === k ? (sortD > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" class="thb" onClick={() => { setSortD(sortK === k ? -sortD : k === 'otog' || k === 'sug' || k === 'atraso' ? -1 : 1); setSortK(k); }}>{label}{sortK === k ? (sortD > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );

  return (
    <section>
      <div class="kpis">
        {kpi('itens', 'Itens', () => { setZ(''); setSit(''); reset(); }, !z && !sit)}
        {ZONES.map((zz) => kpi(zz, ZL[zz], () => { setZ(z === zz ? '' : zz); setSit(''); reset(); }, z === zz && !sit, zz))}
        {kpi('pendente', 'Pendentes', () => { setSit('pendente'); reset(); }, sit === 'pendente')}
        {kpi('atrasados', 'Disparos atrasados', () => { setSit('atrasados'); setZ(''); reset(); }, sit === 'atrasados')}
        {kpi('aprovada', 'Aprovadas', () => { setSit('decididas'); reset(); }, sit === 'decididas')}
        {kpi('ajustada', 'Ajustadas', () => { setSit('decididas'); reset(); }, false)}
        {kpi('recusada', 'Recusadas', () => { setSit('recusada'); reset(); }, sit === 'recusada')}
      </div>
      <div class="filters">
        <div><label class="l" for="pq">Buscar material ou descrição</label><input id="pq" type="search" value={f.q} onInput={(e) => { f.setQ((e.target as HTMLInputElement).value); reset(); }} /></div>
        {f.plOpts.length > 0 && <Multi id="ppl" label="Planejador" value={f.pl} onChange={(v) => { f.setPl(v); reset(); }} options={f.plOpts} all="Todos" />}
        <Multi id="pu" label="Unidade" value={f.u} onChange={(v) => { f.setU(v); reset(); }} options={uniq(ctx.rows, 'u')} all="Todas" />
        <Multi id="pt" label="Tipo" value={f.t} onChange={(v) => { f.setT(v); reset(); }} options={uniq(ctx.rows, 't')} all="Todos" />
        <Multi id="pz" label="Zona" value={z} onChange={(v) => { setZ(v); reset(); }} options={ZONES.map((x) => [x, ZL[x]])} all="Todas" />
        <Multi id="ps" label="Situação" value={sit} onChange={(v) => { setSit(v); reset(); }} options={SITS} all="Todos os itens" />
      </div>

      <div class="toolbar">
        {ctx.canDecide && (
          <button type="button" class="primary" disabled={!sel.size || !!busy} onClick={() => run(() => approve(view.filter((r) => sel.has(r.m))))}>
            Aprovar {sel.size ? nf0.format(sel.size) : ''} selecionada{sel.size === 1 ? '' : 's'}
          </button>
        )}
        <span class="note" role="status">{busy}</span>
        <span class="grow" />
      </div>
      {ctx.notice && <p class="note">{ctx.notice}</p>}

      <div class="scroll"><table class="plan fixo comdet">
        <colgroup>
          {ctx.canDecide && <col style={{ width: '34px' }} />}
          <col style={{ width: '19%' }} /><col style={{ width: '8%' }} /><col style={{ width: '5%' }} /><col style={{ width: '9%' }} />
          <col style={{ width: '10%' }} /><col style={{ width: '12%' }} /><col style={{ width: '10%' }} /><col style={{ width: '8%' }} />
          <col style={{ width: '7.5%' }} /><col style={{ width: '9%' }} /><col style={{ width: '116px' }} />
        </colgroup>
        <thead><tr>
          {ctx.canDecide && <th class="ck"><input type="checkbox" aria-label="Selecionar pendentes da página" checked={!!pendSlice.length && pendSlice.every((r) => sel.has(r.m))}
            onChange={(e) => { const on = (e.target as HTMLInputElement).checked; const s = new Set(sel); for (const r of pendSlice) on ? s.add(r.m) : s.delete(r.m); setSel(s); }} /></th>}
          {th('m', 'Item')}{th('u', 'Unidade')}{th('pl', 'Planej.')}{th('t', 'Desacopl.')}{th('camada', 'Camada · % buffer')}{th('tog', 'Buffer · TOG')}{th('fl', 'Fluxo líquido', true)}{th('sug', 'Disparo', true)}{th('atraso', 'Atraso disparo · % amarelo', true)}{th('otog', 'Excesso (OTOG)', true)}<th class="act"><span class="sr">Ação</span></th>
        </tr></thead>
        <tbody>
          {slice.length ? slice.flatMap((r) => {
            const d = ctx.decisions.get(r.m); const s = situacao(r, d); const on = aberto === r.m;
            const tr = (
              <tr class={`${s === 'pendente' ? '' : 'done'} ${on ? 'open' : ''}`}>
                {ctx.canDecide && <td class="ck">{s === 'pendente' && <input type="checkbox" aria-label={`Selecionar ${cod(r.m)}`} checked={sel.has(r.m)}
                  onChange={(e) => { const s2 = new Set(sel); (e.target as HTMLInputElement).checked ? s2.add(r.m) : s2.delete(r.m); setSel(s2); }} />}</td>}
                <td class="it">
                  <div class="it1"><button type="button" class="link" onClick={() => ctx.open(r.m)}>{cod(r.m)}</button><StatusTag s={s} />{d && d.sug !== r.sug && <span class="warn-dot" title="A sugestão mudou depois da decisão">!</span>}</div>
                  <div class="it2" title={r.d}>{r.d}</div>
                </td>
                <td>{r.u}</td><td>{r.pl}</td><td>{TIPO_LABEL[r.t] ?? r.t}</td>
                <td>{r.err ? <span class="note">{r.err}</span> : <Camada r={r} />}</td>
                <td><BufferBar r={r} />{r.tog > 0 && <><div class="note num">TOG {nc(r.tog)}</div><div class="note num">ADU {nc(r.adu, 1)}</div></>}</td>
                <td class="n">{r.tog > 0 ? <><b title={nf0.format(r.fl)}>{nc(r.fl)}</b><div class="note">{nc(r.est)} est.</div><div class="note">+ {nc(r.ab)} NIP</div></> : ''}</td>
                <td class="n">{r.sug > 0 ? <>{d && d.st === 'ajustada' ? <><s class="note">{nf0.format(r.sug)}</s> <b>{nf0.format(d.q)}</b></> : <b>{nf0.format(r.sug)}</b>}<div class="note">{fd(d && d.st !== 'recusada' ? d.de : r.de)}</div></> : <span class="note">·</span>}</td>
                <td class="n"><Atraso r={r} /></td>
                <td class="n">{otog(r) > 0 ? <><b class="exc" title={nf0.format(otog(r))}>+{nc(otog(r))}</b>{r.pu > 0 && <div class="note" title={brl0.format(otog(r) * r.pu)}>{brlC.format(otog(r) * r.pu)}</div>}{r.adu > 0 && <div class="note">{nf0.format(otog(r) / r.adu)} d</div>}</> : <span class="note">·</span>}</td>
                <td class="act">{s === 'pendente' && ctx.canDecide && <>
                  <button type="button" class="ico ok" disabled={!!busy} title="Aprovar a sugestão" aria-label={`Aprovar ${cod(r.m)}`} onClick={() => run(() => approve([r]))}>✓</button>
                  <button type="button" class="ico no" disabled={!!busy} title="Recusar (pede o motivo)" aria-label={`Recusar ${cod(r.m)}`} aria-expanded={recusa === r.m} onClick={() => { setRecusa(recusa === r.m ? '' : r.m); setMot(''); }}>✗</button>
                </>}<Mais on={on} onClick={() => setAberto(on ? '' : r.m)} /></td>
              </tr>
            );
            const cols = ctx.canDecide ? 12 : 11;
            const out = [tr];
            if (recusa === r.m) out.push(
              <tr class="det rec"><td colSpan={cols}>
                <form class="recusa" onSubmit={(e) => { e.preventDefault(); if (!mot.trim()) return; run(async () => { await ctx.decide({ m: r.m, st: 'recusada', q: 0, de: '', sug: r.sug, mot: mot.trim(), by: ctx.me, at: new Date().toISOString() }); setRecusa(''); setMot(''); }); }}>
                  <label class="l" for={`mot-${r.m}`}>Motivo da recusa de {cod(r.m)}</label>
                  <input id={`mot-${r.m}`} value={mot} onInput={(e) => setMot((e.target as HTMLInputElement).value)} placeholder="Ex.: item em descontinuação" ref={(el) => { if (el && !mot && document.activeElement !== el) el.focus(); }} />
                  <button type="submit" class="danger" disabled={!mot.trim() || !!busy}>Recusar</button>
                  <button type="button" onClick={() => setRecusa('')}>Cancelar</button>
                </form>
              </td></tr>);
            if (on) out.push(<tr class="det"><td colSpan={cols}><OrdensItem r={r} hoje={ctx.runId} /></td></tr>);
            return out;
          }) : <tr><td colSpan={12} class="empty">{sit === 'pendente' && counts.ordens ? 'Nenhuma ordem pendente com esses filtros. Bom trabalho.' : 'Nenhum item com esses filtros.'}</td></tr>}
        </tbody>
      </table></div>
      <div class="pager"><Pager page={pg} pages={pages} total={view.length} setPage={setPage} /></div>
    </section>
  );
}

type SortK = keyof AppRow | 'camada' | 'otog' | 'atraso';
const ZORD: Record<string, number> = { VERMELHO: 0, AMARELO: 1, VERDE: 2, EXCESSO: 3 };
/** Camada para priorizar: vermelho, amarelo, verde, excesso; sem buffer por último. */
const camadaOrd = (r: AppRow) => (r.err || !(r.tog > 0) ? 9 : ZORD[r.z] ?? 8);
/** Excesso sobre o topo do verde (OTOG): fluxo líquido acima do TOG. */
const otog = (r: AppRow) => (r.tog > 0 && r.fl > r.tog ? r.fl - r.tog : 0);
const cmp = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
/** Números grandes compactos (1,3 mi; 165 mil) para caber na coluna; o valor exato fica na dica. */
const nc = (x: number, dec = 0) => (Math.abs(x) >= 100_000 ? cmp.format(x) : dec ? nf.format(x) : nf0.format(x));
const brlC = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const brl0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

/** Atraso do disparo: % do amarelo que o disparo consome (o que passa do verde), em valor e dias. */
function Atraso({ r }: { r: AppRow }) {
  const a = atrasoDisparo(r);
  if (!a.excedente) return <span class="note">{r.sug > 0 ? 'no verde' : '·'}</span>;
  return (
    <span class={`atr atr-${a.nivel}`} title={`Disparo ${nf0.format(r.sug)}, verde ${nf0.format(r.tog - r.toy)}: ${nf0.format(a.excedente)} além do verde, ${Number.isFinite(a.pctAmarelo) ? pct(a.pctAmarelo) : '—'} do amarelo (${nf.format(a.dias)} dias de consumo).${a.valor ? ` Valor ${brl0.format(a.valor)}.` : ''}`}>
      <b>{Number.isFinite(a.pctAmarelo) ? pct(a.pctAmarelo) : '—'}</b><small>{a.valor ? brlC.format(a.valor) : `${nf0.format(Math.ceil(a.dias))} d`} do amarelo</small>
    </span>
  );
}

/** Camada atual e % do buffer (disponibilidade = estoque + NIPs, sobre o TOG). */
function Camada({ r }: { r: AppRow }) {
  if (!(r.tog > 0)) return <span class="note">sem buffer</span>;
  return <span class={`cam z-${r.z}`}><b>{pct(r.pr)}</b>{ZL[r.z] ?? r.z}</span>;
}

/* ---------------- Histórico ---------------- */

export function Historico({ ctx, select, remove }: { ctx: Ctx; select: (id: string) => void; remove: (id: string) => Promise<void> }) {
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState('');
  if (!ctx.runs.length) return <p class="empty">Nenhuma rodada publicada ainda.</p>;
  return (
    <section>
      <p class="lead">Cada rodada é um dia calculado e publicado. As decisões ficam guardadas com a rodada.</p>
      <div class="scroll"><table>
        <thead><tr><th>Data</th><th class="n">Itens</th><th>Distribuição do fluxo líquido</th><th class="n">Vermelho</th><th class="n">Ordens sugeridas</th><th>Publicada</th><th /></tr></thead>
        <tbody>
          {ctx.runs.map((m) => {
            const tot = ZONES.reduce((a, z) => a + (m.kpi[z] ?? 0), 0) || 1;
            return (
              <tr class={m.id === ctx.runId ? 'cur' : ''}>
                <td><b>{fd(m.hoje)}</b>{m.id === ctx.runId && <span class="note"> · aberta</span>}</td>
                <td class="n">{nf0.format(m.n)}</td>
                <td><div class="dist" title={ZONES.map((z) => `${ZL[z]} ${m.kpi[z]}`).join(' · ')}>{ZONES.map((z) => <i class={`z-${z}`} style={{ width: `${(m.kpi[z] / tot) * 100}%` }} />)}</div></td>
                <td class="n">{pct(m.kpi.VERMELHO / tot)}</td>
                <td class="n">{nf0.format(m.kpi.ordens)}</td>
                <td class="note">{ctx.name(m.by)}</td>
                <td class="row">
                  {m.id !== ctx.runId && <button type="button" class="sm" onClick={() => select(m.id)}>Abrir</button>}
                  {ctx.canPublish && (confirm === m.id
                    ? <><button type="button" class="sm danger" disabled={!!busy} onClick={() => { setBusy('Apagando…'); remove(m.id).then(() => setBusy(''), (e) => setBusy('Erro: ' + e.message)); setConfirm(''); }}>Confirmar</button>
                      <button type="button" class="sm" onClick={() => setConfirm('')}>Cancelar</button></>
                    : <button type="button" class="sm" onClick={() => setConfirm(m.id)}>Apagar</button>)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
      <p class="note" role="status">{busy}</p>
    </section>
  );
}

export { SL };

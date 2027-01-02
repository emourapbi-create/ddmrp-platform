import { TIPO_LABEL } from './perfis';
import { useMemo, useState } from 'preact/hooks';
import { atrasoDisparo, diasCobertura, disparoDecidido, motivoNeutro, type AppRow } from '../model';
import type { Ctx } from './ctx';
import { Mais, OrdensItem } from './ordens';
import {
  BufferBar, Pager, cod, SL, Multi, has, sel as selOf, NONE, ZL, ZONES, nf3, ZONAS_F, zonaF, fd, nf, nf0, pct, remember, uniq, initial, takePreset,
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

/* ---------------- Planejamento (só leitura) ---------------- */

type PSit = 'ordens' | 'otog' | 'sem' | 'neutro';
/** Marca do item com fator de variabilidade neutro. */
export const Neutro = ({ r }: { r: AppRow }) => (r.vo === 'n' && r.tog > 0 ? <span class="tneu" title={motivoNeutro(r)}>var. neutra</span> : null);
const PSITS: Array<[PSit, string]> = [['ordens', 'Só itens com disparo'], ['otog', 'Só itens com excesso (OTOG)'], ['sem', 'Itens sem disparo'], ['neutro', 'Variabilidade neutra (pouco consumo)']];
const vq = (q: number, r: AppRow) => q * (r.pu > 0 ? r.pu : 0);

/** Visão do planejamento: buffer, camadas e posição a custo, para ler o OTOG em detalhe. As decisões ficam na tela Disparos. */
export function Planejamento({ ctx }: { ctx: Ctx }) {
  const f = useFilters('p.', ctx);
  const [z, setZ] = useState(() => takePreset('p.z') ?? '');
  const [sit, setSit] = useState<string>(() => { const s = takePreset('p.sit'); return s === 'ordens' || s === 'otog' || s === 'neutro' ? s : ''; });
  const [sortK, setSortK] = useState<SortK>(() => (takePreset('p.sort') as SortK) ?? 'camada');
  const [sortD, setSortD] = useState(() => Number(takePreset('p.dir') ?? 1));
  const [page, setPage] = useState(0);
  const [aberto, setAberto] = useState('');
  const qDisp = (r: AppRow) => disparoDecidido(r, ctx.decisions.get(r.m));

  const base = useMemo(() => ctx.rows.filter(f.match), [ctx.rows, f.q, f.u, f.t, f.pl, ctx.meus]);
  const counts = useMemo(() => {
    const c = { itens: base.length, VERMELHO: 0, AMARELO: 0, VERDE: 0, EXCESSO: 0, SEM: 0 } as Record<string, number>;
    for (const r of base) c[zonaF(r)]++;
    return c;
  }, [base]);

  const view = useMemo(() => {
    const v = base.filter((r) => has(z, zonaF(r)) && (!sit || (sit !== NONE && selOf(sit).some((x) => (x === 'ordens' ? r.sug > 0 : x === 'otog' ? otog(r) > 0 : x === 'neutro' ? r.vo === 'n' && r.tog > 0 : r.sug <= 0)))));
    const val = (r: AppRow): number | string => {
      switch (sortK) {
        case 'vTor': return vq(r.tor, r); case 'vToy': return vq(r.toy, r); case 'vTog': return vq(r.tog, r);
        case 'vEst': return vq(r.est, r); case 'vNip': return vq(r.ab, r); case 'vFl': return vq(r.fl, r) + r.fl * 1e-9;
        case 'valorDisp': return vq(qDisp(r), r) + qDisp(r) * 1e-9;
        case 'otog': return otog(r) * (r.pu || 1);
        default: return r[sortK as keyof AppRow] as number | string;
      }
    };
    return v.sort((a, b) => {
      if (sortK === 'camada') return (camadaOrd(a) - camadaOrd(b) || a.pr - b.pr) * sortD;
      const x = val(a), y = val(b);
      return (typeof x === 'number' ? x - (y as number) : String(x).localeCompare(String(y))) * sortD;
    });
  }, [base, z, sit, sortK, sortD, ctx.decisions]);

  /** Totais da seleção a custo: camadas do buffer, estoque, NIPs, fluxo líquido e excesso acima do TOG. */
  const tot = useMemo(() => {
    const t = { tor: 0, toy: 0, tog: 0, est: 0, nip: 0, fl: 0, otog: 0, falta: 0, cons: 0, nOtog: 0, semCusto: 0 };
    for (const r of view) {
      if (r.err || !(r.tog > 0)) continue;
      if (!(r.pu > 0)) { t.semCusto++; continue; }
      t.tor += r.tor * r.pu; t.toy += r.toy * r.pu; t.tog += r.tog * r.pu;
      t.est += r.est * r.pu; t.nip += r.ab * r.pu; t.fl += r.fl * r.pu; t.cons += r.adu * r.pu;
      const o = otog(r); if (o > 0) { t.otog += o * r.pu; t.nOtog++; }
      if (r.fl < r.tog) t.falta += (r.tog - r.fl) * r.pu;
    }
    return t;
  }, [view]);
  const dias = (v: number) => (tot.cons > 0 ? `${nf0.format(v / tot.cons)} dias de consumo` : '');

  const pages = Math.max(1, Math.ceil(view.length / PS));
  const pg = Math.min(page, pages - 1);
  const slice = view.slice(pg * PS, pg * PS + PS);
  const reset = () => setPage(0);

  const kpi = (k: string, label: string, onClick: () => void, on: boolean, dot?: string) => (
    <button type="button" class={`kpi ${on ? 'sel' : ''}`} onClick={onClick} aria-pressed={on}>
      <b>{nf0.format(counts[k] ?? 0)}</b><span>{dot && <span class={`dot z-${dot}`} />}{label}</span>
    </button>
  );
  const th = (k: SortK, label: string, n?: boolean) => (
    <th class={n ? 'n' : ''} aria-sort={sortK === k ? (sortD > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" class="thb" onClick={() => { setSortD(sortK === k ? -sortD : k === 'camada' || k === 'm' || k === 'pl' || k === 't' ? 1 : -1); setSortK(k); }}>{label}{sortK === k ? (sortD > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );
  const box = (label: string, v: number, sub: string, cls = '') => (
    <div class={cls}><span>{label}</span><b title={brl0.format(v)}>{brlC.format(v)}</b><small>{sub}</small></div>
  );
  const flPct = tot.tog > 0 ? tot.fl / tot.tog : null;

  return (
    <section>
      <div class="kpis k6">
        {kpi('itens', 'Itens', () => { setZ(''); reset(); }, !z)}
        {ZONAS_F.map((zz) => kpi(zz, ZL[zz], () => { setZ(z === zz ? '' : zz); reset(); }, z === zz, zz))}
      </div>
      <div class="vals" role="group" aria-label="Valores da seleção a custo">
        <div class="vg">
          <h3>Buffer (meta)</h3>
          <div class="vrow">
            {box('TOR · topo do vermelho', tot.tor, dias(tot.tor), 'v-r')}
            {box('TOY · topo do amarelo', tot.toy, dias(tot.toy), 'v-y')}
            {box('TOG · topo do verde', tot.tog, dias(tot.tog), 'v-g')}
          </div>
        </div>
        <div class="vg">
          <h3>Posição</h3>
          <div class="vrow">
            {box('Estoque', tot.est, dias(tot.est))}
            {box('NIPs abertas', tot.nip, dias(tot.nip))}
            {box('Fluxo líquido', tot.fl, flPct == null ? '' : `${pct(flPct)} do TOG`)}
          </div>
        </div>
        <div class="vg">
          <h3>Contra o TOG</h3>
          <div class="vrow">
            {box('Excesso (OTOG)', tot.otog, `${nf0.format(tot.nOtog)} itens acima do TOG`, 'v-x')}
            {box('Falta até o TOG', tot.falta, 'itens abaixo do TOG')}
          </div>
        </div>
      </div>
      {tot.semCusto > 0 && <p class="note">{nf0.format(tot.semCusto)} {tot.semCusto === 1 ? 'item sem custo ficou' : 'itens sem custo ficaram'} fora dos valores.</p>}
      <div class="filters">
        <div><label class="l" for="pq">Buscar material ou descrição</label><input id="pq" type="search" value={f.q} onInput={(e) => { f.setQ((e.target as HTMLInputElement).value); reset(); }} /></div>
        {f.plOpts.length > 0 && <Multi id="ppl" label="Planejador" value={f.pl} onChange={(v) => { f.setPl(v); reset(); }} options={f.plOpts} all="Todos" />}
        <Multi id="pu" label="Unidade" value={f.u} onChange={(v) => { f.setU(v); reset(); }} options={uniq(ctx.rows, 'u')} all="Todas" />
        <Multi id="pt" label="Desacoplamento" value={f.t} onChange={(v) => { f.setT(v); reset(); }} options={uniq(ctx.rows, 't')} all="Todos" />
        <Multi id="pz" label="Zona" value={z} onChange={(v) => { setZ(v); reset(); }} options={ZONAS_F.map((x) => [x, ZL[x]])} all="Todas" />
        <Multi id="ps" label="Situação" value={sit} onChange={(v) => { setSit(v); reset(); }} options={PSITS} all="Todos os itens" />
      </div>
      {ctx.notice && <p class="note">{ctx.notice}</p>}

      <div class="scroll"><table class="plan fixo comdet">
        <colgroup>
          <col style={{ width: '15.5%' }} /><col style={{ width: '5%' }} /><col style={{ width: '8.5%' }} /><col style={{ width: '8.5%' }} />
          <col style={{ width: '9%' }} /><col style={{ width: '11%' }} /><col style={{ width: '8%' }} /><col style={{ width: '8%' }} />
          <col style={{ width: '9%' }} /><col style={{ width: '7.5%' }} /><col style={{ width: '8%' }} /><col style={{ width: '40px' }} />
        </colgroup>
        <thead><tr>
          {th('m', 'Item · unidade')}{th('pl', 'Planej.')}{th('t', 'Desacopl.')}{th('camada', 'Camada · % buffer')}{th('tog', 'Buffer · TOG')}
          {th('vTog', 'Camadas (R$)', true)}{th('vEst', 'Estoque', true)}{th('vNip', 'NIPs', true)}{th('vFl', 'Fluxo líquido', true)}{th('valorDisp', 'Disparo', true)}{th('otog', 'Excesso (OTOG)', true)}
          <th class="act"><span class="sr">Detalhe</span></th>
        </tr></thead>
        <tbody>
          {slice.length ? slice.flatMap((r) => {
            const on = aberto === r.m; const p = r.pu > 0; const q = qDisp(r); const o = otog(r);
            const money = (v: number) => (p ? <div class="note" title={brl0.format(v * r.pu)}>{brlC.format(v * r.pu)}</div> : null);
            const tr = (
              <tr class={on ? 'open' : ''}>
                <td class="it">
                  <div class="it1"><button type="button" class="link" onClick={() => ctx.open(r.m)}>{cod(r.m)}</button><Neutro r={r} /></div>
                  <div class="it2" title={`${r.u} · ${r.d}`}><b class="un">{r.u}</b> · {r.d}</div>
                </td>
                <td>{r.pl}</td><td>{TIPO_LABEL[r.t] ?? r.t}</td>
                <td>{r.err ? <span class="note">{r.err}</span> : <Camada r={r} />}</td>
                <td><BufferBar r={r} />{r.tog > 0 && <><div class="note num">TOG {nc(r.tog)}</div>{r.daf !== 1
                  ? <div class="note num aduDaf" title={`DAF ${nf3.format(r.daf)}: sem DAF seria ${nc(r.adu / (r.daf || 1), 1)}`}>ADU <b>{nc(r.adu, 1)}</b> <small>DAF {nf3.format(r.daf)}</small></div>
                  : <div class="note num">ADU {nc(r.adu, 1)}</div>}</>}</td>
                <td class="n">{r.tog > 0 ? (p ? <div class="cams">
                  <div><i class="z-VERMELHO" />TOR <b title={brl0.format(r.tor * r.pu)}>{brlC.format(r.tor * r.pu)}</b></div>
                  <div><i class="z-AMARELO" />TOY <b title={brl0.format(r.toy * r.pu)}>{brlC.format(r.toy * r.pu)}</b></div>
                  <div><i class="z-VERDE" />TOG <b title={brl0.format(r.tog * r.pu)}>{brlC.format(r.tog * r.pu)}</b></div>
                </div> : <span class="note">sem custo</span>) : ''}</td>
                <td class="n">{r.tog > 0 ? <><b title={nf0.format(r.est)}>{nc(r.est)}</b>{money(r.est)}</> : ''}</td>
                <td class="n">{r.tog > 0 ? (r.ab > 0 ? <><b title={nf0.format(r.ab)}>{nc(r.ab)}</b>{money(r.ab)}</> : <span class="note">·</span>) : ''}</td>
                <td class="n">{r.tog > 0 ? <><b title={nf0.format(r.fl)}>{nc(r.fl)}</b>{money(r.fl)}<div class="note">{pct(r.fl / r.tog)} do TOG</div></> : ''}</td>
                <td class="n">{r.sug > 0 ? <><b title={nf0.format(q)}>{nc(q)}</b>{money(q)}</> : <span class="note">·</span>}</td>
                <td class="n">{o > 0 ? <><b class="exc" title={nf0.format(o)}>+{nc(o)}</b>{money(o)}{r.adu > 0 && <div class="note">{nf0.format(o / r.adu)} d</div>}</> : <span class="note">·</span>}</td>
                <td class="act"><Mais on={on} onClick={() => setAberto(on ? '' : r.m)} /></td>
              </tr>
            );
            return on ? [tr, <tr class="det"><td colSpan={12}><OrdensItem r={r} hoje={ctx.runId} /></td></tr>] : [tr];
          }) : <tr><td colSpan={12} class="empty">Nenhum item com esses filtros.</td></tr>}
        </tbody>
      </table></div>
      <div class="pager"><Pager page={pg} pages={pages} total={view.length} setPage={setPage} /></div>
    </section>
  );
}

export type SortK = keyof AppRow | 'camada' | 'otog' | 'atraso' | 'valorDisp' | 'diasDisp' | 'vTor' | 'vToy' | 'vTog' | 'vEst' | 'vNip' | 'vFl';
const ZORD: Record<string, number> = { VERMELHO: 0, AMARELO: 1, VERDE: 2, EXCESSO: 3 };
/** Camada para priorizar: vermelho, amarelo, verde, excesso; sem buffer por último. */
export const camadaOrd = (r: AppRow) => (r.err || !(r.tog > 0) ? 9 : ZORD[r.z] ?? 8);
/** Excesso sobre o topo do verde (OTOG): fluxo líquido acima do TOG. */
export const otog = (r: AppRow) => (r.tog > 0 && r.fl > r.tog ? r.fl - r.tog : 0);
const cmp = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
/** Números grandes compactos (1,3 mi; 165 mil) para caber na coluna; o valor exato fica na dica. */
export const nc = (x: number, dec = 0) => (Math.abs(x) >= 100_000 ? cmp.format(x) : dec ? nf.format(x) : nf0.format(x));
export const brlC = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
export const brlK = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 0 });
export const brl0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

/** Dias de consumo que o disparo cobre; acima de 180 dias, alerta. */
export function Cobertura({ q, adu, lim }: { q: number; adu: number; lim: number }) {
  const d = diasCobertura(q, adu);
  if (!(q > 0)) return null;
  const longo = d > lim;
  return <div class={longo ? 'cob longo' : 'cob'} title={longo ? `Cobre ${Number.isFinite(d) ? nf0.format(d) : '∞'} dias de consumo, acima de ${lim}: aprovar pede motivo` : `Cobre ${Number.isFinite(d) ? nf0.format(d) : '∞'} dias de consumo`}>{Number.isFinite(d) ? `${nf0.format(d)} d` : 'sem ADU'}</div>;
}

/** Atraso do disparo: % do amarelo que o disparo consome (o que passa do verde), em valor e dias. */
export function Atraso({ r }: { r: AppRow }) {
  const a = atrasoDisparo(r);
  if (!a.excedente) return <span class="note">{r.sug > 0 ? 'no verde' : '·'}</span>;
  return (
    <span class={`atr atr-${a.nivel}`} title={`Disparo ${nf0.format(r.sug)}, verde ${nf0.format(r.tog - r.toy)}: ${nf0.format(a.excedente)} além do verde, ${Number.isFinite(a.pctAmarelo) ? pct(a.pctAmarelo) : '—'} do amarelo (${nf.format(a.dias)} dias de consumo).${a.valor ? ` Valor ${brl0.format(a.valor)}.` : ''}`}>
      <b>{Number.isFinite(a.pctAmarelo) ? pct(a.pctAmarelo) : '—'}</b><small>{a.valor ? brlC.format(a.valor) : `${nf0.format(Math.ceil(a.dias))} d`} do amarelo</small>
    </span>
  );
}

/** Camada atual e % do buffer (disponibilidade = estoque + NIPs, sobre o TOG). */
export function Camada({ r }: { r: AppRow }) {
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

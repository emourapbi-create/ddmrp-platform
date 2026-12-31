import { useEffect, useMemo, useState } from 'preact/hooks';
import { bufferComAdu, bufferComDaf, dafSituacao, type AduFixaCad, type AppRow, type DafCad } from '../model';
import type { Ctx } from './ctx';
import { useSaver } from './cadastros';
import { Mais } from './ordens';
import { Multi, NONE, cod, fd, has, nf0, nf3, sel as selOf, today, uniq } from './parts';
import { TIPO_LABEL } from './perfis';
import { brlC, brl0, nc, useFilters } from './views';

type SK = '' | 'm' | 'pl' | 't' | 'f' | 'ini' | 'fim' | 'sit' | 'imp' | 'obs';
const SIT_DAF: Record<string, string> = { vigente: 'Vigente', futuro: 'Futuro', vencido: 'Vencido' };
const SITS: Array<[string, string]> = [['vigente', 'Vigentes'], ['futuro', 'Futuros'], ['vencido', 'Vencidos']];
const pct1 = new Intl.NumberFormat('pt-BR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 2 });
const numBr = (v: string) => Number(v.replace(/\./g, '').replace(',', '.'));

/** Impacto do DAF de uma linha: buffer sem DAF (fator 1) contra o buffer com o fator da linha. */
const impacto = (r: AppRow, k: number) => ({ sem: bufferComDaf(r, 1), com: bufferComDaf(r, k) });

/** Ajustes de ADU: passo do planejamento com o DAF (fator sobre o ADU) e a ADU fixa (demanda arbitrada). */
export function Daf({ ctx }: { ctx: Ctx }) {
  const [sec, setSec] = useState<'daf' | 'fixa'>(() => (sessionStorage.getItem('aj.sec') === 'fixa' ? 'fixa' : 'daf'));
  const go = (k: 'daf' | 'fixa') => { setSec(k); sessionStorage.setItem('aj.sec', k); };
  return (
    <section>
      <p class="lead">Ajustes de ADU (DAF + Fixa). A ADU fixa substitui o ADU calculado do item; o DAF multiplica o ADU, calculado ou fixo.</p>
      <nav class="subtabs" aria-label="Ajustes de ADU">
        <button type="button" class={sec === 'daf' ? 'on' : ''} aria-pressed={sec === 'daf'} onClick={() => go('daf')}>DAF ({nf0.format((ctx.config.daf ?? []).length)})</button>
        <button type="button" class={sec === 'fixa' ? 'on' : ''} aria-pressed={sec === 'fixa'} onClick={() => go('fixa')}>ADU fixa ({nf0.format((ctx.config.adufixa ?? []).length)})</button>
      </nav>
      {sec === 'daf' ? <DafLista ctx={ctx} /> : <AduFixa ctx={ctx} />}
    </section>
  );
}

/** DAF: fatores de ajuste de demanda por item e período, com o impacto no buffer. */
function DafLista({ ctx }: { ctx: Ctx }) {
  const sv = useSaver(ctx);
  const f = useFilters('f.', ctx);
  const [list, setList] = useState<DafCad[]>(ctx.config.daf ?? []);
  useEffect(() => setList(ctx.config.daf ?? []), [ctx.config.daf]);
  const [sit, setSit] = useState('vigente');
  const [aberto, setAberto] = useState(-1);
  const [imp, setImp] = useState<DafCad[] | null>(null);
  const [novo, setNovo] = useState({ m: '', f: '', ini: today(), fim: '', obs: '' });
  const [sortK, setSortK] = useState<SK>('');
  const [sortD, setSortD] = useState(1);
  const dia = ctx.runId || today();
  const rowOf = useMemo(() => new Map(ctx.rows.map((r) => [r.m, r])), [ctx.rows]);
  const dirty = JSON.stringify(list) !== JSON.stringify(ctx.config.daf ?? []);
  const filtrado = !!(f.pl && f.pl !== '__meus') || !!f.u || !!f.t;

  const view = useMemo(() => {
    const v = list.map((x, i) => ({ x, i, r: rowOf.get(x.m) })).filter(({ x, r }) => {
      if (sit && (sit === NONE || !selOf(sit).includes(dafSituacao(x, dia)))) return false;
      if (r) return f.match(r);
      // Item fora da rodada: só aparece sem filtros de planejador/unidade/desacoplamento.
      return !filtrado && (!f.q || cod(x.m).includes(f.q.trim().replace(/^0+/, '')) || (x.u ?? '').toLowerCase().includes(f.q.toLowerCase()));
    });
    if (!sortK) return v;
    const val = ({ x, r }: { x: DafCad; r?: AppRow }): number | string => {
      switch (sortK) {
        case 'm': return cod(x.m); case 'pl': return r?.pl ?? ''; case 't': return r ? TIPO_LABEL[r.t] ?? r.t : '';
        case 'f': return x.f; case 'ini': return x.ini; case 'fim': return x.fim; case 'sit': return dafSituacao(x, dia);
        case 'obs': return x.obs ?? '';
        case 'imp': { if (!r || !(r.pu > 0) || r.err) return -Infinity; const i = impacto(r, x.f); return (i.com.tog - i.sem.tog) * r.pu; }
      }
      return '';
    };
    return v.sort((a, b) => { const x = val(a), y = val(b); return (typeof x === 'number' ? (x === y ? 0 : x - (y as number)) : String(x).localeCompare(String(y), 'pt-BR')) * sortD; });
  }, [list, rowOf, sit, f.q, f.u, f.t, f.pl, ctx.meus, dia, sortK, sortD]);
  const th = (k: Exclude<SK, ''>, label: string, n?: boolean) => (
    <th class={n ? 'n' : ''} aria-sort={sortK === k ? (sortD > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" class="thb" onClick={() => { setSortD(sortK === k ? -sortD : n ? -1 : 1); setSortK(k); }}>{label}{sortK === k ? (sortD > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );

  /** Totais das linhas filtradas, a custo: diferença no TOG, no estoque médio e no ADU. */
  const tot = useMemo(() => {
    const t = { n: 0, tog: 0, medio: 0, adu: 0 };
    for (const { x, r } of view) {
      if (!r || !(r.pu > 0) || r.err) continue;
      const { sem, com } = impacto(r, x.f);
      t.n++; t.tog += (com.tog - sem.tog) * r.pu; t.medio += (com.medio - sem.medio) * r.pu; t.adu += (com.adu - sem.adu) * r.pu;
    }
    return t;
  }, [view]);
  /** Referência: todos os itens da rodada no filtro em tela (planejador, unidade, desacoplamento, busca), a custo. */
  const ref = useMemo(() => {
    const t = { tog: 0, medio: 0, adu: 0 };
    for (const r of ctx.rows) {
      if (r.err || !(r.pu > 0) || !f.match(r)) continue;
      t.tog += r.tog * r.pu; t.medio += (r.tor + (r.tog - r.toy) / 2) * r.pu; t.adu += r.adu * r.pu;
    }
    return t;
  }, [ctx.rows, f.q, f.u, f.t, f.pl, ctx.meus]);
  const pc = (v: number, base: number) => (base > 0 ? `${v >= 0 ? '+' : '−'}${pct1.format(Math.abs(v) / base)}` : '·');
  const cnt = { vigente: 0, futuro: 0, vencido: 0 } as Record<string, number>;
  for (const x of list) cnt[dafSituacao(x, dia)]++;

  const upd = (i: number, p: Partial<DafCad>) => setList(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const material = (s: string) => {
    const t = s.trim(); if (!t) return '';
    const hit = ctx.rows.find((r) => r.m === t || cod(r.m) === t.replace(/^0+(?=\d)/, ''));
    return hit ? hit.m : /^\d+$/.test(t) ? t.padStart(18, '0') : t;
  };
  const fNovo = numBr(novo.f);
  const okNovo = !!novo.m.trim() && fNovo > 0 && !!novo.ini && !!novo.fim && novo.fim >= novo.ini;
  const add = () => {
    if (!okNovo) return;
    const m = material(novo.m);
    setList([...list, { m, f: fNovo, ini: novo.ini, fim: novo.fim, ...(rowOf.get(m)?.u ? { u: rowOf.get(m)!.u } : {}), ...(novo.obs.trim() ? { obs: novo.obs.trim() } : {}) }]);
    setNovo({ m: '', f: '', ini: today(), fim: '', obs: '' }); setSit('');
  };
  const ler = (file?: File | null) => { if (file) sv.run(async () => setImp(await ctx.lerDaf(file)), 'Planilha lida. Confira e confirme a substituição.'); };
  const sinal = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '');
  const money = (v: number) => `${sinal(v)}${brlC.format(Math.abs(v))}`;

  return (
    <section>
      <p class="note">O DAF multiplica o ADU do item enquanto estiver vigente (início e fim inclusos, na data da rodada). Se houver mais de uma linha vigente para o mesmo item, vale a última.
        Alterações valem a partir da próxima carga do dia. O + mostra o impacto do fator no buffer do item.</p>
      <div class="kpis k5">
        {([['vigente', 'Vigentes em ' + fd(dia)], ['futuro', 'Futuros'], ['vencido', 'Vencidos']] as const).map(([k, l]) => (
          <button type="button" class={`kpi ${sit === k ? 'sel' : ''}`} aria-pressed={sit === k} onClick={() => setSit(sit === k ? '' : k)}><b>{nf0.format(cnt[k])}</b><span>{l}</span></button>))}
        <button type="button" class={`kpi ${!sit ? 'sel' : ''}`} aria-pressed={!sit} onClick={() => setSit('')}><b>{nf0.format(list.length)}</b><span>Todas as linhas</span></button>
        <div class="kpi"><b>{nf0.format(new Set(list.map((x) => x.m)).size)}</b><span>Itens com DAF</span></div>
      </div>
      <div class="vals v3" role="group" aria-label="Impacto do DAF nas linhas filtradas">
        <div class="vg"><h3>Impacto do DAF nas linhas filtradas ({nf0.format(tot.n)} com custo na rodada)</h3>
          <div class="vrow">
            <div class="v-g"><span>No TOG (buffer)</span><b title={brl0.format(tot.tog)}>{money(tot.tog)}</b><small>com DAF − sem DAF</small></div>
            <div><span>No estoque médio</span><b title={brl0.format(tot.medio)}>{money(tot.medio)}</b><small>vermelho + verde/2</small></div>
            <div><span>No ADU (consumo diário)</span><b title={brl0.format(tot.adu)}>{money(tot.adu)}</b><small>por dia, a custo</small></div>
          </div>
          <div class="vref">
              <div><b>{pc(tot.tog, ref.tog)}</b>do TOG total do filtro ({brlC.format(ref.tog)})</div>
              <div><b>{pc(tot.medio, ref.medio)}</b>do estoque médio total do filtro ({brlC.format(ref.medio)})</div>
              <div><b>{pc(tot.adu, ref.adu)}</b>do ADU total do filtro ({brlC.format(ref.adu)}/dia)</div>
            </div>
        </div>
      </div>
      <div class="filters">
        <div><label class="l" for="fq">Buscar material ou descrição</label><input id="fq" type="search" value={f.q} onInput={(e) => f.setQ((e.target as HTMLInputElement).value)} /></div>
        {f.plOpts.length > 0 && <Multi id="fpl" label="Planejador" value={f.pl} onChange={f.setPl} options={f.plOpts} all="Todos" />}
        <Multi id="fu" label="Unidade" value={f.u} onChange={f.setU} options={uniq(ctx.rows, 'u')} all="Todas" />
        <Multi id="ft" label="Desacoplamento" value={f.t} onChange={f.setT} options={uniq(ctx.rows, 't')} all="Todos" />
        <Multi id="fs" label="Vigência" value={sit} onChange={setSit} options={SITS} all="Todas" />
      </div>
      {!sv.ro && <div class="dafimp">
        <label class="btnfile">Importar planilha de DAF<input type="file" accept=".xlsx,.xls" onChange={(e) => { ler((e.target as HTMLInputElement).files?.[0]); (e.target as HTMLInputElement).value = ''; }} /></label>
        <span class="note">Mesmo layout do daf.xlsx (CÓDIGO, DT.INÍCIO, DT.FIM, %, descrição, Unidade). Substitui o cadastro inteiro.</span>
        {imp && <div class="impok">
          <span><b>{nf0.format(imp.length)}</b> linhas lidas ({nf0.format(imp.filter((x) => dafSituacao(x, dia) === 'vigente').length)} vigentes). Substituir as {nf0.format((ctx.config.daf ?? []).length)} linhas atuais?</span>
          <button type="button" class="primary" disabled={sv.busy} onClick={() => sv.run(async () => { await ctx.saveConfig('daf', imp); setImp(null); }, 'DAF substituído pela planilha.')}>Substituir</button>
          <button type="button" onClick={() => setImp(null)}>Cancelar</button>
        </div>}
      </div>}
      {ctx.notice && <p class="note">{ctx.notice}</p>}

      <div class="scroll"><table class="daft comdet">
        <colgroup>
          <col style={{ width: '24%' }} /><col style={{ width: '6%' }} /><col style={{ width: '9%' }} /><col style={{ width: '8%' }} />
          <col style={{ width: '11%' }} /><col style={{ width: '11%' }} /><col style={{ width: '7%' }} /><col style={{ width: '10%' }} /><col />
          {!sv.ro && <col style={{ width: '40px' }} />}<col style={{ width: '40px' }} />
        </colgroup>
        <thead><tr>
          {th('m', 'Item · unidade')}{th('pl', 'Planej.')}{th('t', 'Desacopl.')}{th('f', 'DAF', true)}{th('ini', 'Início')}{th('fim', 'Fim')}{th('sit', 'Vigência')}
          {th('imp', 'Impacto TOG', true)}{th('obs', 'Observação')}
          {!sv.ro && <th class="act"><span class="sr">Remover</span></th>}<th class="act"><span class="sr">Impacto</span></th>
        </tr></thead>
        <tbody>
          {view.length ? view.flatMap(({ x, i, r }) => {
            const s = dafSituacao(x, dia); const on = aberto === i;
            const im = r && !r.err ? impacto(r, x.f) : null;
            const dTog = im && r!.pu > 0 ? (im.com.tog - im.sem.tog) * r!.pu : null;
            const tr = (
              <tr class={`${s === 'vigente' ? '' : 'done'} ${on ? 'open' : ''}`}>
                <td class="it">
                  <div class="it1">{r ? <button type="button" class="link" onClick={() => ctx.open(x.m)}>{cod(x.m)}</button> : cod(x.m)}</div>
                  <div class="it2" title={r ? `${r.u} · ${r.d}` : x.u}>{(r?.u || x.u) && <b class="un">{r?.u || x.u}</b>}{r ? ` · ${r.d}` : <span class="note"> · fora da rodada</span>}</div>
                </td>
                <td>{r?.pl ?? ''}</td><td>{r ? TIPO_LABEL[r.t] ?? r.t : ''}</td>
                <td class="n">{sv.ro ? nf3.format(x.f) : <input class="qtd" inputMode="decimal" aria-label={`DAF de ${cod(x.m)}`} value={String(x.f).replace('.', ',')}
                  onChange={(e) => { const n = numBr((e.target as HTMLInputElement).value); if (n > 0) upd(i, { f: n }); }} />}</td>
                <td>{sv.ro ? fd(x.ini) : <input type="date" aria-label="Início" value={x.ini} onChange={(e) => upd(i, { ini: (e.target as HTMLInputElement).value })} />}</td>
                <td>{sv.ro ? fd(x.fim) : <input type="date" aria-label="Fim" value={x.fim} onChange={(e) => upd(i, { fim: (e.target as HTMLInputElement).value })} />}</td>
                <td><span class={`sit-${s}`}>{SIT_DAF[s]}</span></td>
                <td class="n">{dTog != null ? <b title={brl0.format(dTog)}>{money(dTog)}</b> : <span class="note">·</span>}</td>
                <td class="obs" title={x.obs}>{x.obs}</td>
                {!sv.ro && <td class="act"><button type="button" class="ico no" title="Remover linha" aria-label={`Remover DAF de ${cod(x.m)}`} onClick={() => { setList(list.filter((_, j) => j !== i)); setAberto(-1); }}>✗</button></td>}
                <td class="act">{im && <Mais on={on} onClick={() => setAberto(on ? -1 : i)} />}</td>
              </tr>
            );
            return on && im && r ? [tr, <tr class="det"><td colSpan={sv.ro ? 10 : 11}><ImpactoDaf r={r} k={x.f} sem={im.sem} com={im.com} /></td></tr>] : [tr];
          }) : <tr><td colSpan={11} class="empty">{list.length ? 'Nenhuma linha com esses filtros.' : 'Sem DAF cadastrado. Importe a planilha ou inclua linhas abaixo.'}</td></tr>}
        </tbody>
      </table></div>
      {!sv.ro && <form class="dafnovo" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <div><label class="l" for="dn-m">Material</label><input id="dn-m" value={novo.m} onInput={(e) => setNovo({ ...novo, m: (e.target as HTMLInputElement).value })} placeholder="Ex.: 1035172" /></div>
        <div><label class="l" for="dn-f">DAF</label><input id="dn-f" inputMode="decimal" value={novo.f} onInput={(e) => setNovo({ ...novo, f: (e.target as HTMLInputElement).value })} placeholder="Ex.: 1,15" /></div>
        <div><label class="l" for="dn-i">Início</label><input id="dn-i" type="date" value={novo.ini} onInput={(e) => setNovo({ ...novo, ini: (e.target as HTMLInputElement).value })} /></div>
        <div><label class="l" for="dn-x">Fim</label><input id="dn-x" type="date" value={novo.fim} onInput={(e) => setNovo({ ...novo, fim: (e.target as HTMLInputElement).value })} /></div>
        <div><label class="l" for="dn-o">Observação</label><input id="dn-o" value={novo.obs} onInput={(e) => setNovo({ ...novo, obs: (e.target as HTMLInputElement).value })} placeholder="Ex.: solicitado por…" /></div>
        <button type="submit" disabled={!okNovo}>Incluir linha</button>
      </form>}
      <div class="row">
        {!sv.ro && <button type="button" class="primary" disabled={!dirty || sv.busy} onClick={() => sv.run(() => ctx.saveConfig('daf', list))}>Salvar DAF</button>}
        {!sv.ro && dirty && <button type="button" onClick={() => setList(ctx.config.daf ?? [])}>Descartar</button>}
        <span class="note" role="status">{sv.ro ? 'Só quem publica a carga altera o DAF.' : sv.msg}</span>
      </div>
    </section>
  );
}

type Buf = ReturnType<typeof bufferComDaf>;

/** Quadro do +: camadas, estoque médio, ADU e disparo sem DAF, com DAF e a diferença, em peças e em R$. */
function ImpactoDaf({ r, k, sem, com, rot = ['Sem DAF', 'Com DAF'], nota }: { r: AppRow; k: number; sem: Buf; com: Buf; rot?: [string, string]; nota?: string }) {
  const p = r.pu > 0 ? r.pu : 0;
  const lin: Array<[string, (b: Buf) => number, string?]> = [
    ['ADU (por dia)', (b) => b.adu], ['Vermelho (TOR)', (b) => b.tor, 'z-VERMELHO'], ['Amarelo', (b) => b.Y, 'z-AMARELO'], ['TOY', (b) => b.toy],
    ['Verde', (b) => b.G, 'z-VERDE'], ['TOG', (b) => b.tog], ['Estoque médio (vermelho + verde/2)', (b) => b.medio], ['Disparo com o fluxo atual', (b) => b.disparo],
  ];
  const q = (v: number) => nc(v, v < 100 ? 1 : 0);
  const d = (v: number, f: (n: number) => string) => (Math.abs(v) < 1e-9 ? '·' : `${v > 0 ? '+' : '−'}${f(Math.abs(v))}`);
  return (
    <div class="dafimpacto">
      <p class="note">{nota ?? `DAF ${nf3.format(k)} em ${cod(r.m)}${k !== r.daf ? ` (a rodada calculou com DAF ${nf3.format(r.daf)})` : ''}`}. Quantidades em {r.umb || 'UMB'}; valores a custo standard {p ? brl0.format(p) : '·'} por {r.umb || 'UMB'}. Fluxo líquido atual {nc(r.fl)}.</p>
      <table class="imp">
        <thead><tr><th></th><th class="n">{rot[0]}</th><th class="n">{rot[1]}</th><th class="n">Diferença</th><th class="n">{rot[0]} (R$)</th><th class="n">{rot[1]} (R$)</th><th class="n">Diferença (R$)</th></tr></thead>
        <tbody>
          {lin.map(([l, f, z]) => {
            const a = f(sem), b = f(com);
            return <tr><td>{z && <i class={`dot ${z}`} />}{l}</td><td class="n">{q(a)}</td><td class="n">{q(b)}</td><td class="n"><b>{d(b - a, q)}</b></td>
              <td class="n">{p ? brlC.format(a * p) : '·'}</td><td class="n">{p ? brlC.format(b * p) : '·'}</td><td class="n"><b>{p ? d((b - a) * p, (x) => brlC.format(x)) : '·'}</b></td></tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}

type SKF = '' | 'm' | 'pl' | 't' | 'ac' | 'a' | 'var' | 'ini' | 'fim' | 'sit' | 'imp' | 'obs';
/** ADU calculado pela carteira (sem DAF) do item na rodada. */
const aduCalc = (r: AppRow) => r.ac ?? (r.daf > 0 ? r.adu / r.daf : r.adu);
/** Impacto da ADU fixa: buffer com o ADU calculado contra o buffer com a ADU fixa, os dois com o DAF da rodada. */
const impFixa = (r: AppRow, a: number) => ({ sem: bufferComAdu(r, aduCalc(r) * (r.daf || 1)), com: bufferComAdu(r, a * (r.daf || 1)) });

/** ADU fixa: demanda arbitrada por item e período; substitui o ADU calculado pela carteira. */
function AduFixa({ ctx }: { ctx: Ctx }) {
  const sv = useSaver(ctx);
  const f = useFilters('af.', ctx);
  const [list, setList] = useState<AduFixaCad[]>(ctx.config.adufixa ?? []);
  useEffect(() => setList(ctx.config.adufixa ?? []), [ctx.config.adufixa]);
  const [sit, setSit] = useState('vigente');
  const [aberto, setAberto] = useState(-1);
  const [novo, setNovo] = useState({ m: '', a: '', ini: today(), fim: '', obs: '' });
  const [sortK, setSortK] = useState<SKF>('');
  const [sortD, setSortD] = useState(1);
  const dia = ctx.runId || today();
  const rowOf = useMemo(() => new Map(ctx.rows.map((r) => [r.m, r])), [ctx.rows]);
  const dirty = JSON.stringify(list) !== JSON.stringify(ctx.config.adufixa ?? []);
  const filtrado = !!(f.pl && f.pl !== '__meus') || !!f.u || !!f.t;
  const sitOf = (x: AduFixaCad) => dafSituacao(x as unknown as DafCad, dia);

  const view = useMemo(() => {
    const v = list.map((x, i) => ({ x, i, r: rowOf.get(x.m) })).filter(({ x, r }) => {
      if (sit && (sit === NONE || !selOf(sit).includes(sitOf(x)))) return false;
      if (r) return f.match(r);
      return !filtrado && (!f.q || cod(x.m).includes(f.q.trim().replace(/^0+/, '')) || (x.u ?? '').toLowerCase().includes(f.q.toLowerCase()));
    });
    if (!sortK) return v;
    const val = ({ x, r }: { x: AduFixaCad; r?: AppRow }): number | string => {
      switch (sortK) {
        case 'm': return cod(x.m); case 'pl': return r?.pl ?? ''; case 't': return r ? TIPO_LABEL[r.t] ?? r.t : '';
        case 'ac': return r ? aduCalc(r) : -Infinity; case 'a': return x.a;
        case 'var': return r && aduCalc(r) > 0 ? x.a / aduCalc(r) - 1 : -Infinity;
        case 'ini': return x.ini; case 'fim': return x.fim; case 'sit': return sitOf(x); case 'obs': return x.obs ?? '';
        case 'imp': { if (!r || !(r.pu > 0) || r.err) return -Infinity; const i = impFixa(r, x.a); return (i.com.tog - i.sem.tog) * r.pu; }
      }
      return '';
    };
    return v.sort((a, b) => { const x = val(a), y = val(b); return (typeof x === 'number' ? (x === y ? 0 : x - (y as number)) : String(x).localeCompare(String(y), 'pt-BR')) * sortD; });
  }, [list, rowOf, sit, f.q, f.u, f.t, f.pl, ctx.meus, dia, sortK, sortD]);
  const th = (k: Exclude<SKF, ''>, label: string, n?: boolean) => (
    <th class={n ? 'n' : ''} aria-sort={sortK === k ? (sortD > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" class="thb" onClick={() => { setSortD(sortK === k ? -sortD : n ? -1 : 1); setSortK(k); }}>{label}{sortK === k ? (sortD > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );
  const tot = useMemo(() => {
    const t = { n: 0, tog: 0, medio: 0, adu: 0 };
    for (const { x, r } of view) {
      if (!r || !(r.pu > 0) || r.err) continue;
      const { sem, com } = impFixa(r, x.a);
      t.n++; t.tog += (com.tog - sem.tog) * r.pu; t.medio += (com.medio - sem.medio) * r.pu; t.adu += (com.adu - sem.adu) * r.pu;
    }
    return t;
  }, [view]);
  const ref = useMemo(() => {
    const t = { tog: 0, medio: 0, adu: 0 };
    for (const r of ctx.rows) {
      if (r.err || !(r.pu > 0) || !f.match(r)) continue;
      t.tog += r.tog * r.pu; t.medio += (r.tor + (r.tog - r.toy) / 2) * r.pu; t.adu += r.adu * r.pu;
    }
    return t;
  }, [ctx.rows, f.q, f.u, f.t, f.pl, ctx.meus]);
  const pc = (v: number, base: number) => (base > 0 ? `${v >= 0 ? '+' : '−'}${pct1.format(Math.abs(v) / base)}` : '·');
  const cnt = { vigente: 0, futuro: 0, vencido: 0 } as Record<string, number>;
  for (const x of list) cnt[sitOf(x)]++;
  const upd = (i: number, p: Partial<AduFixaCad>) => setList(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const material = (s: string) => {
    const t = s.trim(); if (!t) return '';
    const hit = ctx.rows.find((r) => r.m === t || cod(r.m) === t.replace(/^0+(?=\d)/, ''));
    return hit ? hit.m : /^\d+$/.test(t) ? t.padStart(18, '0') : t;
  };
  const aNovo = numBr(novo.a);
  const okNovo = !!novo.m.trim() && novo.a.trim() !== '' && aNovo >= 0 && !!novo.ini && !!novo.fim && novo.fim >= novo.ini;
  const add = () => {
    if (!okNovo) return;
    const m = material(novo.m);
    setList([...list, { m, a: aNovo, ini: novo.ini, fim: novo.fim, ...(rowOf.get(m)?.u ? { u: rowOf.get(m)!.u } : {}), ...(novo.obs.trim() ? { obs: novo.obs.trim() } : {}) }]);
    setNovo({ m: '', a: '', ini: today(), fim: '', obs: '' }); setSit('');
  };
  const sinal = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '');
  const money = (v: number) => `${sinal(v)}${brlC.format(Math.abs(v))}`;
  const q = (v: number) => nc(v, v < 100 ? 2 : 0);

  return (
    <section>
      <p class="note">A ADU fixa substitui o ADU calculado pela carteira enquanto estiver vigente (início e fim inclusos, na data da rodada); o DAF do item continua valendo por cima.
        Se houver mais de uma linha vigente para o mesmo item, vale a última. Alterações valem a partir da próxima carga do dia. O + mostra o impacto no buffer do item.</p>
      <div class="kpis k5">
        {([['vigente', 'Vigentes em ' + fd(dia)], ['futuro', 'Futuras'], ['vencido', 'Vencidas']] as const).map(([k, l]) => (
          <button type="button" class={`kpi ${sit === k ? 'sel' : ''}`} aria-pressed={sit === k} onClick={() => setSit(sit === k ? '' : k)}><b>{nf0.format(cnt[k])}</b><span>{l}</span></button>))}
        <button type="button" class={`kpi ${!sit ? 'sel' : ''}`} aria-pressed={!sit} onClick={() => setSit('')}><b>{nf0.format(list.length)}</b><span>Todas as linhas</span></button>
        <div class="kpi"><b>{nf0.format(new Set(list.map((x) => x.m)).size)}</b><span>Itens com ADU fixa</span></div>
      </div>
      <div class="vals v3" role="group" aria-label="Impacto da ADU fixa nas linhas filtradas">
        <div class="vg"><h3>Impacto da ADU fixa nas linhas filtradas ({nf0.format(tot.n)} com custo na rodada)</h3>
          <div class="vrow">
            <div class="v-g"><span>No TOG (buffer)</span><b title={brl0.format(tot.tog)}>{money(tot.tog)}</b><small>ADU fixa − ADU calculado</small></div>
            <div><span>No estoque médio</span><b title={brl0.format(tot.medio)}>{money(tot.medio)}</b><small>vermelho + verde/2</small></div>
            <div><span>No ADU (consumo diário)</span><b title={brl0.format(tot.adu)}>{money(tot.adu)}</b><small>por dia, a custo</small></div>
          </div>
          <div class="vref">
            <div><b>{pc(tot.tog, ref.tog)}</b>do TOG total do filtro ({brlC.format(ref.tog)})</div>
            <div><b>{pc(tot.medio, ref.medio)}</b>do estoque médio total do filtro ({brlC.format(ref.medio)})</div>
            <div><b>{pc(tot.adu, ref.adu)}</b>do ADU total do filtro ({brlC.format(ref.adu)}/dia)</div>
          </div>
        </div>
      </div>
      <div class="filters">
        <div><label class="l" for="afq">Buscar material ou descrição</label><input id="afq" type="search" value={f.q} onInput={(e) => f.setQ((e.target as HTMLInputElement).value)} /></div>
        {f.plOpts.length > 0 && <Multi id="afpl" label="Planejador" value={f.pl} onChange={f.setPl} options={f.plOpts} all="Todos" />}
        <Multi id="afu" label="Unidade" value={f.u} onChange={f.setU} options={uniq(ctx.rows, 'u')} all="Todas" />
        <Multi id="aft" label="Desacoplamento" value={f.t} onChange={f.setT} options={uniq(ctx.rows, 't')} all="Todos" />
        <Multi id="afs" label="Vigência" value={sit} onChange={setSit} options={[['vigente', 'Vigentes'], ['futuro', 'Futuras'], ['vencido', 'Vencidas']]} all="Todas" />
      </div>
      {ctx.notice && <p class="note">{ctx.notice}</p>}

      <div class="scroll"><table class="daft comdet">
        <colgroup>
          <col style={{ width: '18%' }} /><col style={{ width: '5%' }} /><col style={{ width: '9%' }} /><col style={{ width: '7%' }} /><col style={{ width: '7%' }} /><col style={{ width: '6%' }} />
          <col style={{ width: '11%' }} /><col style={{ width: '11%' }} /><col style={{ width: '6%' }} /><col style={{ width: '8%' }} /><col />
          {!sv.ro && <col style={{ width: '40px' }} />}<col style={{ width: '40px' }} />
        </colgroup>
        <thead><tr>
          {th('m', 'Item · unidade')}{th('pl', 'Planej.')}{th('t', 'Desacopl.')}{th('ac', 'ADU calculado', true)}{th('a', 'ADU fixa', true)}{th('var', 'Var.', true)}
          {th('ini', 'Início')}{th('fim', 'Fim')}{th('sit', 'Vigência')}{th('imp', 'Impacto TOG', true)}{th('obs', 'Observação')}
          {!sv.ro && <th class="act"><span class="sr">Remover</span></th>}<th class="act"><span class="sr">Impacto</span></th>
        </tr></thead>
        <tbody>
          {view.length ? view.flatMap(({ x, i, r }) => {
            const s = sitOf(x); const on = aberto === i;
            const im = r && !r.err ? impFixa(r, x.a) : null;
            const dTog = im && r!.pu > 0 ? (im.com.tog - im.sem.tog) * r!.pu : null;
            const ac = r ? aduCalc(r) : null;
            const tr = (
              <tr class={`${s === 'vigente' ? '' : 'done'} ${on ? 'open' : ''}`}>
                <td class="it">
                  <div class="it1">{r ? <button type="button" class="link" onClick={() => ctx.open(x.m)}>{cod(x.m)}</button> : cod(x.m)}</div>
                  <div class="it2" title={r ? `${r.u} · ${r.d}` : x.u}>{(r?.u || x.u) && <b class="un">{r?.u || x.u}</b>}{r ? ` · ${r.d}` : <span class="note"> · fora da rodada</span>}</div>
                </td>
                <td>{r?.pl ?? ''}</td><td>{r ? TIPO_LABEL[r.t] ?? r.t : ''}</td>
                <td class="n">{ac != null ? q(ac) : <span class="note">·</span>}</td>
                <td class="n">{sv.ro ? q(x.a) : <input class="qtd" inputMode="decimal" aria-label={`ADU fixa de ${cod(x.m)}`} value={String(x.a).replace('.', ',')}
                  onChange={(e) => { const v = (e.target as HTMLInputElement).value; const n = numBr(v); if (v.trim() !== '' && n >= 0) upd(i, { a: n }); }} />}</td>
                <td class="n">{ac != null && ac > 0 ? `${x.a >= ac ? '+' : '−'}${pct1.format(Math.abs(x.a / ac - 1))}` : <span class="note">·</span>}</td>
                <td>{sv.ro ? fd(x.ini) : <input type="date" aria-label="Início" value={x.ini} onChange={(e) => upd(i, { ini: (e.target as HTMLInputElement).value })} />}</td>
                <td>{sv.ro ? fd(x.fim) : <input type="date" aria-label="Fim" value={x.fim} onChange={(e) => upd(i, { fim: (e.target as HTMLInputElement).value })} />}</td>
                <td><span class={`sit-${s}`}>{SIT_DAF[s].replace(/o$/, 'a')}</span></td>
                <td class="n">{dTog != null ? <b title={brl0.format(dTog)}>{money(dTog)}</b> : <span class="note">·</span>}</td>
                <td class="obs" title={x.obs}>{x.obs}</td>
                {!sv.ro && <td class="act"><button type="button" class="ico no" title="Remover linha" aria-label={`Remover ADU fixa de ${cod(x.m)}`} onClick={() => { setList(list.filter((_, j) => j !== i)); setAberto(-1); }}>✗</button></td>}
                <td class="act">{im && <Mais on={on} onClick={() => setAberto(on ? -1 : i)} />}</td>
              </tr>
            );
            return on && im && r ? [tr, <tr class="det"><td colSpan={sv.ro ? 12 : 13}><ImpactoDaf r={r} k={r.daf} sem={im.sem} com={im.com} rot={['ADU calculado', 'ADU fixa']}
              nota={`ADU fixa ${q(x.a)} contra ADU calculado ${q(aduCalc(r))} por dia em ${cod(r.m)}, os dois com DAF ${nf3.format(r.daf || 1)}${r.fx != null ? ' (a rodada já usou a ADU fixa)' : ''}`} /></td></tr>] : [tr];
          }) : <tr><td colSpan={13} class="empty">{list.length ? 'Nenhuma linha com esses filtros.' : 'Sem ADU fixa cadastrada. Inclua linhas abaixo.'}</td></tr>}
        </tbody>
      </table></div>
      {!sv.ro && <form class="dafnovo" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <div><label class="l" for="an-m">Material</label><input id="an-m" value={novo.m} onInput={(e) => setNovo({ ...novo, m: (e.target as HTMLInputElement).value })} placeholder="Ex.: 1035172" /></div>
        <div><label class="l" for="an-a">ADU fixa (por dia)</label><input id="an-a" inputMode="decimal" value={novo.a} onInput={(e) => setNovo({ ...novo, a: (e.target as HTMLInputElement).value })} placeholder="Ex.: 120" /></div>
        <div><label class="l" for="an-i">Início</label><input id="an-i" type="date" value={novo.ini} onInput={(e) => setNovo({ ...novo, ini: (e.target as HTMLInputElement).value })} /></div>
        <div><label class="l" for="an-x">Fim</label><input id="an-x" type="date" value={novo.fim} onInput={(e) => setNovo({ ...novo, fim: (e.target as HTMLInputElement).value })} /></div>
        <div><label class="l" for="an-o">Observação</label><input id="an-o" value={novo.obs} onInput={(e) => setNovo({ ...novo, obs: (e.target as HTMLInputElement).value })} placeholder="Ex.: demanda arbitrada pelo comercial" /></div>
        <button type="submit" disabled={!okNovo}>Incluir linha</button>
      </form>}
      <div class="row">
        {!sv.ro && <button type="button" class="primary" disabled={!dirty || sv.busy} onClick={() => sv.run(() => ctx.saveConfig('adufixa', list))}>Salvar ADU fixa</button>}
        {!sv.ro && dirty && <button type="button" onClick={() => setList(ctx.config.adufixa ?? [])}>Descartar</button>}
        <span class="note" role="status">{sv.ro ? 'Só quem publica a carga altera a ADU fixa.' : sv.msg}</span>
      </div>
    </section>
  );
}

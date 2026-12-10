import { useEffect, useMemo, useState } from 'preact/hooks';
import { bufferComDaf, dafSituacao, type AppRow, type DafCad } from '../model';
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

/** DAF: passo do planejamento. Fatores de ajuste de demanda por item e período, com o impacto no buffer. */
export function Daf({ ctx }: { ctx: Ctx }) {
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
function ImpactoDaf({ r, k, sem, com }: { r: AppRow; k: number; sem: Buf; com: Buf }) {
  const p = r.pu > 0 ? r.pu : 0;
  const lin: Array<[string, (b: Buf) => number, string?]> = [
    ['ADU (por dia)', (b) => b.adu], ['Vermelho (TOR)', (b) => b.tor, 'z-VERMELHO'], ['Amarelo', (b) => b.Y, 'z-AMARELO'], ['TOY', (b) => b.toy],
    ['Verde', (b) => b.G, 'z-VERDE'], ['TOG', (b) => b.tog], ['Estoque médio (vermelho + verde/2)', (b) => b.medio], ['Disparo com o fluxo atual', (b) => b.disparo],
  ];
  const q = (v: number) => nc(v, v < 100 ? 1 : 0);
  const d = (v: number, f: (n: number) => string) => (Math.abs(v) < 1e-9 ? '·' : `${v > 0 ? '+' : '−'}${f(Math.abs(v))}`);
  return (
    <div class="dafimpacto">
      <p class="note">DAF {nf3.format(k)} em {cod(r.m)}{k !== r.daf ? ` (a rodada calculou com DAF ${nf3.format(r.daf)})` : ''}. Quantidades em {r.umb || 'UMB'}; valores a custo standard {p ? brl0.format(p) : '·'} por {r.umb || 'UMB'}. Fluxo líquido atual {nc(r.fl)}.</p>
      <table class="imp">
        <thead><tr><th></th><th class="n">Sem DAF</th><th class="n">Com DAF</th><th class="n">Diferença</th><th class="n">Sem DAF (R$)</th><th class="n">Com DAF (R$)</th><th class="n">Diferença (R$)</th></tr></thead>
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

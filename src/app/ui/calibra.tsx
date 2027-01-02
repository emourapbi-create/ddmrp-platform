import { useEffect, useMemo, useState } from 'preact/hooks';
import { tresFaixas } from '../../engine';
import { LIM_META, aplicaProposta, aplicavel, calibraGrupos, difDisparo, difProposta, itemDoGrupo, juntaTransicao, lerPct, metaDe, mudancaVar, ordenaCal, quantil, resumoCal, transicaoDe, type GrupoCal, type OrdemCal, type SitCal } from '../calibra';
import type { AppRow, MetaCal } from '../model';
import type { Ctx } from './ctx';
import { Multi, NONE, cod, fd, has, joinSel, nf, nf0, pct, remember, remembered, sel as selOf, uniq } from './parts';
import { BandView, TIPO_LABEL } from './perfis';
import { brl0, brlC, nc, useFilters } from './views';

export const SIT_CAL: Record<SitCal, string> = { baixo: 'Protege de menos', alto: 'Estoque além do necessário', item: 'Rever item a item', ok: 'Adequado', sem: 'Poucos dados' };
const SITS: SitCal[] = ['baixo', 'alto', 'item', 'ok', 'sem'];
const EXPL: Record<SitCal, string> = {
  baixo: 'Menos itens protegidos do que a meta. A proposta aumenta a proteção.',
  alto: 'A meta já é alcançada, mas uma combinação com menos estoque também a alcança.',
  item: 'Nenhuma faixa dentro dos limites do método leva o grupo à meta, e os parâmetros atuais já estão perto do melhor. O caminho é tratar os itens fora da proteção: lote, lead time, DAF ou perfil próprio.',
  ok: 'Alcança a meta com estoque próximo do mínimo.',
  sem: 'Nenhum item do planejador tem histórico de consumo suficiente.',
};
const FORA = 50;
const pctN = (x: number) => nf.format(x * 100);
const sinalR = (v: number) => (Math.abs(v) < 0.5 ? 'sem mudança' : `${v > 0 ? '+' : '−'}${brlC.format(Math.abs(v))}`);
const nDias = (v: number | null) => (v == null ? '·' : !Number.isFinite(v) ? 'sem consumo' : v > 0 && v < 1 ? 'menos de 1 dia' : `${nf0.format(v)} ${Math.round(v) === 1 ? 'dia' : 'dias'}`);

/** Resultado de uma carga ou recálculo ainda não publicado, para calibrar antes de definir a versão final. */
let previa: { hoje: string; rows: AppRow[] } | null = null;
export const setPrevia = (p: typeof previa) => { previa = p; };

/** Calibração: simula o consumo real e propõe, por planejador, as faixas e os fatores de menor estoque que protegem o fluxo. */
export function Calibracao({ ctx: c0 }: { ctx: Ctx }) {
  const [usaPrev, setUsaPrev] = useState(!!previa);
  const prev = usaPrev ? previa : null;
  const ctx: Ctx = prev ? { ...c0, rows: prev.rows } : c0;
  const f = useFilters('c.', ctx);
  const padrao = metaDe(ctx.config);
  const [teste, setTeste] = useState<MetaCal | null>(null);
  const meta = teste ?? padrao;
  const [calc, setCalc] = useState(false);
  const [erroMeta, setErroMeta] = useState('');
  /** O cálculo leva um ou dois segundos: mostra o aviso antes de começar. */
  const mudaMeta = (x: Partial<MetaCal>) => { setMsg(''); setConf(false); setCalc(true); setTimeout(() => { setTeste({ ...meta, ...x }); setCalc(false); }, 30); };
  const campoMeta = (id: string, label: string, k: 'nivel' | 'itens', dica: string) => (
    <div><label class="l" for={id}>{label}</label>
      <div class="pctin"><input id={id} inputMode="decimal" title={dica} value={pctN(meta[k])}
        onChange={(e) => { const el = e.target as HTMLInputElement, n = lerPct(el.value, LIM_META[k]);
          if (Number.isNaN(n)) { setErroMeta(`Valor inválido: "${el.value}". Informe de ${pctN(LIM_META[k][0])} a ${pctN(LIM_META[k][1])}%.`); el.value = pctN(meta[k]); return; }
          setErroMeta(''); el.value = pctN(n); if (n !== meta[k]) mudaMeta({ [k]: n }); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /><span>%</span></div></div>
  );
  const [sit, setSit0] = useState(() => remembered('c.sit'));
  const setSit = (v: string) => { setSit0(v); remember('c.sit', v); };
  const [aberto, setAberto] = useState('');
  const [marc, setMarc] = useState<Set<string>>(new Set());
  const [conf, setConf] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const cache = useMemo(() => new Map<string, GrupoCal[]>(), [ctx.rows, ctx.config.base, ctx.config.matriz]);
  const calibra = (m: MetaCal) => { const k = `${m.nivel}|${m.itens}|${m.escopo}`; if (!cache.has(k)) cache.set(k, calibraGrupos(ctx.rows, ctx.config, m)); return cache.get(k)!; };
  const todos = calibra(meta);
  const base = useMemo(() => todos.filter((g) => f.match({ ...g.rows[0], m: '', d: '' })), [todos, f.u, f.t, f.pl, ctx.meus]);
  const res = useMemo(() => resumoCal(base), [base]);
  const [ord, setOrd] = useState<[OrdemCal, number]>(['dif', -1]);
  const view = useMemo(() => ordenaCal(base.filter((g) => has(sit, g.sit)), ord[0], ord[1]), [base, sit, ord]);
  const th = (k: OrdemCal, label: string, n: boolean, title?: string) => (
    <th class={n ? 'n' : ''} title={title} aria-sort={ord[0] === k ? (ord[1] > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" class="thb" onClick={() => setOrd([k, ord[0] === k ? -ord[1] : n ? -1 : 1])}>{label}{ord[0] === k ? (ord[1] > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );

  // Rodada anterior: mostra quem mudou de classe de variabilidade.
  const hojeRef = prev?.hoje ?? ctx.runs.find((r) => r.id === ctx.runId)?.hoje ?? '';
  const ant = ctx.runs.filter((r) => r.hoje < hojeRef).sort((a, b) => b.hoje.localeCompare(a.hoje))[0];
  const [antes, setAntes] = useState<Map<string, AppRow> | null>(null);
  useEffect(() => {
    setAntes(null); if (!ant) return;
    let on = true;
    ctx.store.loadRun(ant.id).then((r) => on && setAntes(new Map(r.map((x) => [x.m, x]))), () => {});
    return () => { on = false; };
  }, [ant?.id]);
  const mud = useMemo(() => new Map(antes ? base.map((g) => [g.key, mudancaVar(g.rows, antes, () => g.atual)]) : []), [antes, base]);

  const t = useMemo(() => {
    const o = { med: 0, itens: 0, p0: 0, p1: 0, e0: 0, e1: 0, fis: 0, est: 0, comp: 0, H: 0, L: 0, M: 0 };
    for (const g of view) {
      const n = aplicavel(g) ? g.ap! : g.av;
      o.itens += g.av.itens; o.med += g.av.medidos; o.p0 += g.av.protegidos; o.p1 += n.protegidos; o.e0 += g.av.medio; o.e1 += n.medio; o.est += g.estimados; o.fis += g.fisico; o.comp += g.rows.filter((r) => r.vo === 'n').length;
      o.H += g.av.cl.H; o.M += g.av.cl.M; o.L += g.av.cl.L;
    }
    return o;
  }, [view]);
  const tr = useMemo(() => juntaTransicao(view.map((g) => g.tr)), [view]);
  const tm = [...mud].filter(([k]) => view.some((g) => g.key === k)).reduce((a, [, m]) => ({ s: a.s + m.subiram, d: a.d + m.desceram }), { s: 0, d: 0 });

  const podem = view.filter(aplicavel);
  const esc = podem.filter((g) => marc.has(g.key));
  const marca = (k: string) => { const n = new Set(marc); if (n.has(k)) n.delete(k); else n.add(k); setMarc(n); setConf(false); };
  const aplicar = async () => {
    setBusy(true); setConf(false); setMsg('');
    try {
      await ctx.saveConfig('matriz', aplicaProposta(ctx.config.matriz, esc));
      setMsg(`Faixas e fatores de ${nf0.format(esc.length)} ${esc.length === 1 ? 'planejador gravados' : 'planejadores gravados'} na matriz de perfis. Valem no próximo recálculo ou carga; a rodada publicada não muda.`);
      setMarc(new Set());
    } catch (e: any) { setMsg('Erro ao gravar: ' + e.message); } finally { setBusy(false); }
  };
  const salvaMeta = async () => {
    setBusy(true);
    try { await ctx.saveConfig('calib', [meta]); setTeste(null); setMsg('Meta salva. As próximas cargas são verificadas com ela.'); }
    catch (e: any) { setMsg('Erro ao gravar: ' + e.message); } finally { setBusy(false); }
  };
  const difMeta = meta.nivel !== padrao.nivel || meta.itens !== padrao.itens || meta.escopo !== padrao.escopo;

  // Mesmos filtros de unidade, ponto e planejador, com a meta salva: quanto a meta em teste muda o estoque.
  const salvo = difMeta ? calibra(padrao).filter((g) => f.match({ ...g.rows[0], m: '', d: '' })).reduce((a, g) => a + (aplicavel(g) ? g.ap! : g.av).medio, 0) : 0;
  const emTeste = difMeta ? base.reduce((a, g) => a + (aplicavel(g) ? g.ap! : g.av).medio, 0) : 0;

  if (!ctx.config.base.length) return <p class="empty">Os perfis de buffer ainda não foram cadastrados.</p>;
  if (!ctx.rows.length) return <p class="empty">Nenhuma rodada publicada ainda. Faça a carga de dados primeiro.</p>;
  return (
    <section class="verde calib">
      <p class="lead">A tela compara o vermelho que o consumo real de cada item exige com o vermelho que as faixas e os fatores do planejador dão.
        A proposta é a combinação de <b>menor estoque médio</b> que protege a parcela de itens da meta, dentro dos limites do método.</p>
      {previa && <div class="callout"><span>{prev ? <>Você está vendo a carga de {fd(previa.hoje)} como calculada no processo, <b>ainda sem publicar</b>.</> : <>Há um cálculo de {fd(previa.hoje)} no processo, ainda sem publicar.</>}</span>
        <button type="button" class="sm" onClick={() => { setUsaPrev(!usaPrev); setMarc(new Set()); setAberto(''); }}>{prev ? 'Ver a rodada publicada' : 'Ver o cálculo do processo'}</button></div>}
      <div class="filters">
        {campoMeta('cniv', 'Consumo atendido', 'nivel', 'Parcela do consumo do item atendida direto do estoque, de 50 a 99%')}
        {campoMeta('cit', 'Itens protegidos', 'itens', 'Parcela dos itens de cada planejador que deve alcançar o consumo atendido, de 10 a 100%')}
        <div><label class="l" for="cesc">Fatores que mudam</label>
          <select id="cesc" value={meta.escopo} onChange={(e) => mudaMeta({ escopo: (e.target as HTMLSelectElement).value as MetaCal['escopo'] })}><option value="tudo">Todos os fatores</option><option value="var">Só variabilidade</option></select></div>
        {f.plOpts.length > 0 && <Multi id="cpl" label="Planejador" value={f.pl} onChange={f.setPl} options={f.plOpts} all="Todos" />}
        <Multi id="cu" label="Unidade" value={f.u} onChange={f.setU} options={uniq(ctx.rows, 'u')} all="Todas" />
        <Multi id="ct" label="Desacoplamento" value={f.t} onChange={f.setT} options={uniq(ctx.rows, 't').map(([v]) => [v, TIPO_LABEL[v] ?? v])} all="Todos" />
      </div>
      {erroMeta && <p class="warn" role="alert">{erroMeta}</p>}
      {calc ? <p class="note" role="status">Calculando com a nova meta…</p> : difMeta ? <p class="note" role="status"><b>Simulação, só nesta tela.</b> O estoque médio da proposta fica em {brlC.format(emTeste)}, contra {brlC.format(salvo)} com a meta salva ({pctN(padrao.nivel)}% do consumo em {pctN(padrao.itens)}% dos itens{padrao.escopo === 'var' ? ', só variabilidade' : ''}). {ctx.canPublish && <button type="button" class="link" disabled={busy} onClick={salvaMeta}>Salvar como meta das próximas cargas</button>} <button type="button" class="link" onClick={() => setTeste(null)}>Voltar à meta salva</button></p>
        : <p class="note">Meta: {pctN(meta.nivel)}% do consumo atendido direto do estoque em {pctN(meta.itens)}% dos itens de cada planejador. Digite outros percentuais para simular.</p>}
      <div class="vals" role="group" aria-label="Resultado dos parâmetros atuais e da proposta">
        <div class="vg"><h3>Itens protegidos</h3><div class="vrow">
          <div><span>Hoje</span><b>{t.med ? pct(t.p0 / t.med) : '·'}</b><small>{nf0.format(t.p0)} de {nf0.format(t.med)} com histórico</small></div>
          <div class="v-g"><span>Com a proposta</span><b>{t.med ? pct(t.p1 / t.med) : '·'}</b><small>{nf0.format(t.p1)} itens</small></div>
        </div></div>
        <div class="vg"><h3>Estoque a custo</h3><div class="vrow">
          <div class="v-x"><span>Físico</span><b title={brl0.format(t.fis)}>{brlC.format(t.fis)}</b><small>na data da rodada</small></div>
          <div title="Vermelho mais metade do verde, a custo"><span>Projetado hoje</span><b title={brl0.format(t.e0)}>{brlC.format(t.e0)}</b><small>{sinalR(t.e0 - t.fis)} ante o físico</small></div>
          <div class="v-g"><span>Com a proposta</span><b title={brl0.format(t.e1)}>{brlC.format(t.e1)}</b><small>{sinalR(t.e1 - t.e0)} ante hoje</small></div>
        </div></div>
        <div class="vg"><h3>Variabilidade do consumo</h3><div class="vrow">
          <div><span>Baixa · média · alta</span><b>{t.itens ? `${pct(t.L / t.itens)} · ${pct(t.M / t.itens)} · ${pct(t.H / t.itens)}` : '·'}</b><small>dos itens, nas faixas atuais{t.comp > 0 && <>; {nf0.format(t.comp)} na média por <button type="button" class="link" onClick={() => ctx.nav('planejamento', { 'p.u': f.u, 'p.t': f.t, 'p.pl': f.pl, 'p.z': '', 'p.sit': 'neutro' })}>fator neutro</button></>}</small></div>
          <div><span>Mudaram de classe</span><b>{antes ? nf0.format(tm.s + tm.d) : '·'}</b><small>{antes ? `${nf0.format(tm.s)} subiram, ${nf0.format(tm.d)} desceram desde ${fd(ant!.hoje)}` : ant ? 'lendo a rodada anterior…' : 'sem rodada anterior'}</small></div>
        </div></div>
      </div>
      <div class="vals trans" role="group" aria-label="Transição: primeira rodada com a proposta">
        <div class="vg"><h3>Primeira rodada com a proposta</h3><div class="vrow">
          <div><span>Disparo hoje</span><b title={brl0.format(tr.d0)}>{brlC.format(tr.d0)}</b><small>{nf0.format(tr.n0)} itens, parâmetros atuais</small></div>
          <div class="v-g"><span>Com a proposta</span><b title={brl0.format(tr.d1)}>{brlC.format(tr.d1)}</b><small>{nf0.format(tr.n1)} itens</small></div>
          <div title="Soma item a item do que a proposta dispara a mais e a menos"><span>Diferença</span><b title={brl0.format(tr.d1 - tr.d0)}>{sinalR(tr.d1 - tr.d0)}</b><small>{nf0.format(tr.entram)} passam a disparar, {nf0.format(tr.saem)} deixam</small></div>
        </div></div>
        <div class="vg"><h3>Onde o topo do amarelo desce</h3><div class="vrow">
          <div><span>Itens</span><b>{nf0.format(tr.caem)}</b><small>{nf0.format(tr.dias1.length)} ficam sem disparar até encostar</small></div>
          <div class="v-g" title="Mediana, em dias corridos: metade dos itens encosta no topo do amarelo até aqui"><span>Metade encosta em</span><b>{nDias(quantil(tr.dias1, 0.5))}</b><small>{tr.dias1.length ? `${nDias(quantil(tr.dias0, 0.5))} com os parâmetros atuais` : 'nenhum item à espera'}</small></div>
          <div title="Em dias corridos: 90% dos itens encostam no topo do amarelo até aqui"><span>90% encostam em</span><b>{nDias(quantil(tr.dias1, 0.9))}</b><small>{tr.dias1.length ? `${nDias(quantil(tr.dias0, 0.9))} com os parâmetros atuais` : 'nenhum item à espera'}</small></div>
        </div></div>
      </div>
      <p class="note">No momento zero, o estoque e as NIPs abertas são os mesmos; só as camadas mudam. Os dias são corridos e usam o consumo médio real de 90 dias{tr.semReal > 0 ? `; em ${nf0.format(tr.semReal)} ${tr.semReal === 1 ? 'item sem consumo no período, usam' : 'itens sem consumo no período, usam'} a ADU da carteira` : ''}. Parte do disparo a mais antecipa ordens que sairiam nos dias seguintes.</p>
      <div class="kpis k5">
        {SITS.map((k) => { const on = !!sit && sit !== NONE && selOf(sit).length === 1 && selOf(sit)[0] === k; return (
          <button type="button" class={`kpi ${on ? 'sel' : ''} cs-${k}`} aria-pressed={on} title={EXPL[k]} onClick={() => setSit(on ? '' : joinSel([k]))}><b>{nf0.format(res[k])}</b><span>{SIT_CAL[k]}</span></button>); })}
      </div>
      {t.est > 0 && <p class="note">{t.est === t.med ? 'A necessidade de todos os itens' : `A necessidade de ${nf0.format(t.est)} itens`} está <b>estimada</b> pela média e pelo desvio do consumo. A partir da próxima carga com o consumo.xlsx, a tela repete o consumo dia a dia, em até 180 dias. A estimativa tende a pedir mais vermelho do que a repetição.</p>}

      {ctx.canPublish && podem.length > 0 && <div class="impok simbar">
        <label class="chk"><input type="checkbox" checked={esc.length === podem.length} onChange={() => { setMarc(esc.length === podem.length ? new Set() : new Set(podem.map((g) => g.key))); setConf(false); }} /> Marcar as {nf0.format(podem.length)} propostas em tela</label>
        {esc.length > 0 && (conf ? <>
          <span>Trocar as faixas e os fatores de <b>{nf0.format(esc.length)}</b> {esc.length === 1 ? 'planejador' : 'planejadores'} na matriz de perfis, para toda a equipe, com a meta de {pctN(meta.nivel)}% do consumo em {pctN(meta.itens)}% dos itens? Estoque médio: {sinalR(esc.reduce((a, g) => a + g.ap!.medio - g.av.medio, 0))}. Disparo da primeira rodada: {sinalR(esc.reduce((a, g) => a + difDisparo(g)!, 0))}.</span>
          <button type="button" class="primary" disabled={busy} onClick={aplicar}>Confirmar</button>
          <button type="button" onClick={() => setConf(false)}>Cancelar</button>
        </> : <button type="button" disabled={busy} onClick={() => setConf(true)}>{busy ? 'Gravando…' : `Aplicar ${nf0.format(esc.length)} no cadastro`}</button>)}
      </div>}
      <p class="note" role="status">{msg}</p>

      <div class="scroll"><table class="plan fixo">
        <colgroup><col style={{ width: '3%' }} /><col style={{ width: '14%' }} /><col style={{ width: '6%' }} /><col style={{ width: '13%' }} /><col style={{ width: '10%' }} /><col style={{ width: '9%' }} /><col style={{ width: '14%' }} /><col style={{ width: '9%' }} /><col style={{ width: '11%' }} /><col style={{ width: '11%' }} /></colgroup>
        <thead><tr><th><span class="sr">Marcar</span></th>{th('pl', 'Planejador', false)}<th class="n" title="Itens com histórico de consumo suficiente sobre o total">Itens</th><th>Variabilidade</th>{th('prot', 'Protegidos', true, 'Itens cujo vermelho cobre o que o consumo exige: hoje e com a proposta')}{th('fisico', 'Físico', true, 'Estoque físico na data da rodada, a custo')}{th('medio', 'Médio projetado', true, 'Vermelho mais metade do verde, a custo: hoje e com a proposta')}{th('dif', 'Diferença', true, 'Médio projetado com a proposta menos o de hoje')}{th('disp', '1ª rodada', true, 'Quanto a proposta dispara a mais ou a menos na primeira rodada, a custo, e em quantos dias metade dos itens que descem encosta no topo do amarelo')}<th>Situação</th></tr></thead>
        <tbody>
          {view.map((g) => { const ap = aplicavel(g), on = aberto === g.key, m = mud.get(g.key); return <>
            <tr key={g.key}>
              <td>{ap && ctx.canPublish && <input type="checkbox" aria-label={`Marcar planejador ${g.pl}`} checked={marc.has(g.key)} onChange={() => marca(g.key)} />}</td>
              <td><button type="button" class="link" aria-expanded={on} onClick={() => setAberto(on ? '' : g.key)}><b>{on ? '−' : '+'} {g.pl || 'sem planejador'}</b></button><div class="note">{g.u} · {TIPO_LABEL[g.t] ?? g.t}</div></td>
              <td class="n">{nf0.format(g.av.medidos)}<div class="note">de {nf0.format(g.av.itens)}</div></td>
              <td><Classes g={g} />{m && m.subiram + m.desceram > 0 && <div class="note">↑ {nf0.format(m.subiram)} · ↓ {nf0.format(m.desceram)} na classe</div>}</td>
              <td class="n">{g.av.medidos ? pct(g.av.prot) : '·'}{ap && <> → <b>{pct(g.ap!.prot)}</b></>}</td>
              <td class="n" title={brl0.format(g.fisico)}>{brlC.format(g.fisico)}</td>
              <td class="n"><span title={brl0.format(g.av.medio)}>{brlC.format(g.av.medio)}</span>{ap && <> → <b title={brl0.format(g.ap!.medio)}>{brlC.format(g.ap!.medio)}</b></>}</td>
              <td class="n">{ap ? <b title={brl0.format(difProposta(g)!)}>{sinalR(difProposta(g)!)}</b> : <span class="note">·</span>}</td>
              <td class="n">{ap ? <><b title={`${brl0.format(g.tr.d0)} hoje, ${brl0.format(g.tr.d1)} com a proposta`}>{sinalR(difDisparo(g)!)}</b>{g.tr.dias1.length > 0 && <div class="note">encosta em {nDias(quantil(g.tr.dias1, 0.5))}</div>}</> : <span class="note">·</span>}</td>
              <td><span class={`csit cs-${g.sit}`}>{SIT_CAL[g.sit]}</span>{ap && !g.atinge && <div class="note">a proposta melhora, mas não chega à meta</div>}</td>
            </tr>
            {on && <tr key={g.key + 'd'}><td colSpan={10}><Detalhe g={g} meta={meta} ctx={ctx} /></td></tr>}
          </>; })}
          {!view.length && <tr><td colSpan={10} class="empty">Nenhum planejador com esses filtros.</td></tr>}
        </tbody>
      </table></div>
      <p class="note">Itens com faixas próprias na ficha ficam fora, porque não seguem o perfil do planejador. Só quem publica a carga aplica propostas; o ajuste manual continua em Governança › Cadastros.</p>
    </section>
  );
}

function Classes({ g }: { g: GrupoCal }) {
  const n = g.av.itens || 1;
  return <div class="cbar" role="img" aria-label={`Baixa ${pct(g.av.cl.L / n)}, média ${pct(g.av.cl.M / n)}, alta ${pct(g.av.cl.H / n)}`} title={`Baixa ${g.av.cl.L} · média ${g.av.cl.M} · alta ${g.av.cl.H}`}>
    <span class="l" style={{ flex: g.av.cl.L }}>{g.av.cl.L / n >= 0.18 ? pct(g.av.cl.L / n) : ''}</span><span class="m" style={{ flex: g.av.cl.M }}>{g.av.cl.M / n >= 0.18 ? pct(g.av.cl.M / n) : ''}</span><span class="h" style={{ flex: g.av.cl.H }}>{g.av.cl.H / n >= 0.18 ? pct(g.av.cl.H / n) : ''}</span>
  </div>;
}

function Detalhe({ g, meta, ctx }: { g: GrupoCal; meta: MetaCal; ctx: Ctx }) {
  const ap = aplicavel(g), tres = tresFaixas(g.rows.map((r) => r.dlt));
  const fora = useMemo(() => g.rows.map((r) => itemDoGrupo(r, g, meta.nivel)).filter((x) => (ap ? x.okP : x.okA) === false)
    .sort((a, b) => (b.rn! - (ap ? b.rp! : b.ra)) * (b.r.pu || 0) - (a.rn! - (ap ? a.rp! : a.ra)) * (a.r.pu || 0)), [g, meta.nivel]);
  const neu = useMemo(() => g.rows.filter((r) => r.vo === 'n').sort((a, b) => b.tor * (b.pu || 0) - a.tor * (a.pu || 0)), [g]);
  return (
    <div class="cdet">
      <p>{EXPL[g.sit]}</p>
      <div class="cfx"><h4>Parâmetros atuais</h4><BandView p={g.atual} /></div>
      {ap && <div class="cfx"><h4>Proposta</h4><BandView p={g.prop!} ref0={g.atual} /></div>}
      <ul class="note">
        {ap && g.escala !== 'planejador' && <li>Com menos de 10 itens com histórico, a proposta usa os itens {g.escala === 'unidade' ? 'da unidade neste ponto' : 'de todas as unidades neste ponto'}.</li>}
        {ap && meta.escopo === 'tudo' && !tres && <li>Os lead times dos itens deste planejador são iguais ou próximos demais para separar em curto, médio e longo. Por isso, a proposta pode deixar faixa sem itens.</li>}
        {g.concentra >= 0.8 && g.av.itens >= 5 && <li>As faixas atuais de variabilidade põem {pct(g.concentra)} dos itens na mesma classe, então quase não separam itens estáveis de irregulares.</li>}
        {g.aduCons != null && (g.aduCons < 0.8 || g.aduCons > 1.25) && <li>A ADU da carteira é {pct(g.aduCons)} do consumo médio real, a custo. Faixas e fatores não corrigem essa diferença; ela pede ajuste de ADU.</li>}
      </ul>
      {ap && <Transicao g={g} ctx={ctx} />}
      {neu.length > 0 && <>
        <h4>{nf0.format(neu.length)} {neu.length === 1 ? 'item está' : 'itens estão'} com fator neutro, por falta de consumo</h4>
        <table class="plan"><thead><tr><th>Item</th><th class="n">Dias com consumo em 90</th><th class="n">ADU</th><th class="n">Vermelho hoje</th><th class="n">Estoque</th></tr></thead>
          <tbody>{neu.slice(0, FORA).map((r) => <tr key={r.m}><td><button type="button" class="link" onClick={() => ctx.open(r.m)}>{cod(r.m)}</button> <span class="note">{r.d}</span></td><td class="n">{nf0.format(r.am ?? 0)}</td><td class="n">{nc(r.adu, 1)}</td><td class="n">{nc(r.tor)}</td><td class="n">{nc(r.est)}</td></tr>)}</tbody></table>
        {neu.length > FORA && <p class="note">Os {FORA} de maior vermelho em reais. Há mais {nf0.format(neu.length - FORA)}.</p>}
      </>}
      {fora.length > 0 && <>
        <h4>{nf0.format(fora.length)} {fora.length === 1 ? 'item fica' : 'itens ficam'} fora da proteção{ap ? ' mesmo com a proposta' : ''}</h4>
        <table class="plan"><thead><tr><th>Item</th><th class="n">Variabilidade (CV)</th><th class="n">DLT</th><th class="n">Vermelho hoje</th>{ap && <th class="n">Na proposta</th>}<th class="n">O consumo exige</th></tr></thead>
          <tbody>{fora.slice(0, FORA).map((x) => <tr key={x.r.m}>
            <td><button type="button" class="link" onClick={() => ctx.open(x.r.m)}>{cod(x.r.m)}</button> <span class="note">{x.r.d}</span></td>
            <td class="n">{x.r.vo === 'n' ? 'neutra' : nf.format(x.r.tx)}</td><td class="n">{nf.format(x.r.dlt)}</td><td class="n">{nc(x.ra)}</td>{ap && <td class="n">{nc(x.rp!)}</td>}<td class="n"><b>{nc(x.rn!)}</b></td>
          </tr>)}</tbody></table>
        {fora.length > FORA && <p class="note">Os {FORA} de maior falta em reais. Há mais {nf0.format(fora.length - FORA)}.</p>}
      </>}
    </div>
  );
}

const TOPO = 15;
/** Itens que mais mudam a primeira rodada e itens que mais demoram para encostar no amarelo. */
function Transicao({ g, ctx }: { g: GrupoCal; ctx: Ctx }) {
  const l = useMemo(() => transicaoDe(g), [g]);
  const v = (x: (typeof l)[number]) => (x.d1 - x.d0) * (x.r.pu || 0);
  const disp = useMemo(() => l.filter((x) => x.d1 !== x.d0).sort((a, b) => Math.abs(v(b)) - Math.abs(v(a))), [l]);
  const esp = useMemo(() => l.filter((x) => x.cai && x.dias1 > 0).sort((a, b) => (b.dias1 === a.dias1 ? 0 : b.dias1 - a.dias1)), [l]);
  const item = (r: AppRow) => <td><button type="button" class="link" onClick={() => ctx.open(r.m)}>{cod(r.m)}</button> <span class="note">{r.d}</span></td>;
  return <>
    <h4>Primeira rodada: disparo de {brlC.format(g.tr.d0)} para {brlC.format(g.tr.d1)}</h4>
    {disp.length === 0 ? <p class="note">Nenhum item muda o disparo.</p> : <>
      <table class="plan"><thead><tr><th>Item</th><th class="n">Fluxo líquido</th><th class="n">Topo do amarelo hoje</th><th class="n">Na proposta</th><th class="n">Disparo hoje</th><th class="n">Na proposta</th><th class="n">Diferença</th></tr></thead>
        <tbody>{disp.slice(0, TOPO).map((x) => <tr key={x.r.m}>{item(x.r)}<td class="n">{nc(x.r.fl)}</td><td class="n">{nc(x.toy0)}</td><td class="n">{nc(x.toy1)}</td><td class="n">{nc(x.d0)}</td><td class="n">{nc(x.d1)}</td><td class="n"><b>{sinalR(v(x))}</b></td></tr>)}</tbody></table>
      {disp.length > TOPO && <p class="note">Os {TOPO} de maior diferença em reais. Há mais {nf0.format(disp.length - TOPO)}.</p>}
    </>}
    {esp.length > 0 && <>
      <h4>{nf0.format(esp.length)} {esp.length === 1 ? 'item para' : 'itens param'} de disparar até o fluxo encostar no topo do amarelo</h4>
      <table class="plan"><thead><tr><th>Item</th><th class="n">Fluxo líquido</th><th class="n">Topo do amarelo hoje</th><th class="n">Na proposta</th><th class="n">Encosta hoje em</th><th class="n">Na proposta</th></tr></thead>
        <tbody>{esp.slice(0, TOPO).map((x) => <tr key={x.r.m}>{item(x.r)}<td class="n">{nc(x.r.fl)}</td><td class="n">{nc(x.toy0)}</td><td class="n">{nc(x.toy1)}</td><td class="n">{x.dias0 > 0 ? nDias(x.dias0) : 'já dispara'}</td><td class="n"><b>{nDias(x.dias1)}</b>{x.fonte === 'adu' && <span class="note"> pela ADU</span>}</td></tr>)}</tbody></table>
      {esp.length > TOPO && <p class="note">Os {TOPO} que mais demoram. Há mais {nf0.format(esp.length - TOPO)}.</p>}
    </>}
  </>;
}

import { useMemo, useState } from 'preact/hooks';
import { ajustaLote, atrasoDisparo, diasCobertura, disparoAtrasado, disparoDecidido, disparoLongo, type AppRow, type Decision } from '../model';
import type { Ctx } from './ctx';
import { Mais, OrdensItem } from './ordens';
import { Multi, NONE, Pager, StatusTag, cod, fd, has, nf, nf0, nf3, sel as selOf, situacao, takePreset, uniq } from './parts';
import { TIPO_LABEL } from './perfis';
import { Atraso, Camada, Cobertura, Neutro, brl0, brlC, brlK, camadaOrd, nc, useFilters } from './views';

const PS = 100;
type Sit = 'pendente' | 'atrasados' | 'longos' | 'decididas' | 'recusada';
const SITS: Array<[Sit, string]> = [['pendente', 'Pendentes'], ['atrasados', 'Atrasados (maiores que o verde)'], ['longos', 'Acima do limite de dias de consumo'], ['decididas', 'Aprovados e ajustados'], ['recusada', 'Recusados']];
type DK = 'm' | 'adu' | 'camada' | 'fl' | 'sug' | 'qtd' | 'valor' | 'dias' | 'atraso';
type Acao = 'aprovar' | 'ajustar' | 'recusar';

/** Disparos do dia: só itens com NIP sugerida. Aprovar, ajustar a quantidade ou recusar, e fechar o planejamento do dia. */
export function Disparos({ ctx }: { ctx: Ctx }) {
  const f = useFilters('x.', ctx);
  const [sit, setSit] = useState<string>(() => takePreset('x.sit') ?? '');
  const [sortK, setSortK] = useState<DK>(() => (takePreset('x.sort') as DK) ?? 'camada');
  const [sortD, setSortD] = useState(() => Number(takePreset('x.dir') ?? 1));
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState('');
  const [aberto, setAberto] = useState('');
  const [linha, setLinha] = useState<{ m: string; acao: Acao } | null>(null);
  const [mot, setMot] = useState('');
  /** Quantidades digitadas na tabela, ainda não gravadas. */
  const [edit, setEdit] = useState<Map<string, string>>(new Map());

  const dec = (r: AppRow) => ctx.decisions.get(r.m);
  const qBase = (r: AppRow, d?: Decision) => (d && d.st === 'ajustada' ? d.q : r.sug);
  const qTxt = (r: AppRow) => edit.get(r.m) ?? String(qBase(r, dec(r)));
  const qNum = (r: AppRow) => { const n = Number(qTxt(r).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
  /** Quantidade que vale agora: digitada (se houver), decidida ou sugerida. */
  const qVale = (r: AppRow) => (edit.has(r.m) ? (qNum(r) > 0 ? qNum(r) : 0) : disparoDecidido(r, dec(r)));

  const base = useMemo(() => ctx.rows.filter((r) => !r.err && r.sug > 0 && f.match(r)), [ctx.rows, f.q, f.u, f.t, f.pl, ctx.meus]);
  const counts = useMemo(() => {
    const c = { todos: base.length, pendente: 0, aprovada: 0, ajustada: 0, recusada: 0, atrasados: 0, longos: 0 } as Record<string, number>;
    for (const r of base) {
      const s = situacao(r, dec(r)); if (s) c[s]++;
      if (disparoAtrasado(r)) c.atrasados++;
      if (disparoLongo(r.sug, r.adu, ctx.limite(r))) c.longos++;
    }
    return c;
  }, [base, ctx.decisions, ctx.config.limites]);

  const val = (r: AppRow, k: DK): number | string =>
    k === 'm' ? r[k] : k === 'adu' ? (r.daf !== 1 ? 1e12 : 0) + r.adu : k === 'camada' ? camadaOrd(r) * 10 + r.pr : k === 'fl' ? r.fl : k === 'sug' ? r.sug : k === 'qtd' ? qVale(r)
      : k === 'valor' ? qVale(r) * (r.pu || 0) + qVale(r) * 1e-9 : k === 'dias' ? Math.min(diasCobertura(qVale(r), r.adu), 1e9) : (() => { const x = atrasoDisparo(r); return x.excedente > 0 ? Math.min(x.pctAmarelo, 1e6) + x.valor * 1e-12 : -1; })();
  const view = useMemo(() => base.filter((r) => {
    if (!sit) return true;
    if (sit === NONE) return false;
    const s = situacao(r, dec(r));
    return selOf(sit).some((x) => x === 'longos' ? disparoLongo(r.sug, r.adu, ctx.limite(r)) : x === 'atrasados' ? disparoAtrasado(r) : x === 'decididas' ? s === 'aprovada' || s === 'ajustada' : s === x);
  }).sort((a, b) => {
    const x = val(a, sortK), y = val(b, sortK);
    return (typeof x === 'number' ? x - (y as number) : String(x).localeCompare(String(y))) * sortD || a.pr - b.pr;
  }), [base, sit, sortK, sortD, ctx.decisions, edit]);

  const pages = Math.max(1, Math.ceil(view.length / PS));
  const pg = Math.min(page, pages - 1);
  const slice = view.slice(pg * PS, pg * PS + PS);
  const pendSlice = slice.filter((r) => situacao(r, dec(r)) === 'pendente' && !edit.has(r.m));
  const reset = () => { setPage(0); setSel(new Set()); };
  const run = (fn: () => Promise<void>) => fn().catch((e) => setBusy('Erro: ' + e.message));
  const now = () => new Date().toISOString();

  /** Aprovação em lote: só sugestões sem alteração e dentro do limite de dias. */
  const approve = async (list0: AppRow[]) => {
    const list = list0.filter((r) => !disparoLongo(r.sug, r.adu, ctx.limite(r)));
    const fora = list0.length - list.length;
    let n = 0;
    for (const r of list) {
      setBusy(`Aprovando ${++n} de ${list.length}…`);
      await ctx.decide({ m: r.m, st: 'aprovada', q: r.sug, de: r.de, sug: r.sug, mot: '', by: ctx.me, at: now() });
    }
    setBusy(fora ? `${nf0.format(fora)} ${fora === 1 ? 'item ficou' : 'itens ficaram'} de fora: disparo acima do limite de dias de consumo pede motivo (use o ✓ da linha).` : ''); setSel(new Set());
  };
  const limpa = (m: string) => { const e = new Map(edit); e.delete(m); setEdit(e); };
  /** ✓ da linha: aprova; se a quantidade mudou, vira ajuste com motivo; se passa do limite de dias, pede motivo. */
  const ok = (r: AppRow) => {
    const q = qNum(r);
    if (edit.has(r.m) && q !== r.sug) {
      if (!(q > 0)) { setBusy(`${cod(r.m)}: a quantidade precisa ser maior que zero (para não disparar, use o ✗).`); return; }
      setLinha({ m: r.m, acao: 'ajustar' }); setMot(''); return;
    }
    if (disparoLongo(r.sug, r.adu, ctx.limite(r))) { setLinha({ m: r.m, acao: 'aprovar' }); setMot(''); return; }
    run(async () => { await approve([r]); limpa(r.m); });
  };
  const grava = (r: AppRow, acao: Acao) => run(async () => {
    const d: Decision = acao === 'recusar' ? { m: r.m, st: 'recusada', q: 0, de: '', sug: r.sug, mot: mot.trim(), by: ctx.me, at: now() }
      : acao === 'ajustar' ? { m: r.m, st: 'ajustada', q: qNum(r), de: r.de, sug: r.sug, mot: mot.trim(), by: ctx.me, at: now() }
        : { m: r.m, st: 'aprovada', q: r.sug, de: r.de, sug: r.sug, mot: mot.trim(), by: ctx.me, at: now() };
    await ctx.decide(d); setLinha(null); setMot(''); limpa(r.m);
  });

  /** Material liberado no fluxo (já com as decisões e quantidades digitadas) contra o consumo diário (ADU) da seleção, a custo. */
  const custo = useMemo(() => {
    let lib = 0, n = 0;
    for (const r of view) { const q = qVale(r); if (q > 0) { n++; lib += q * (r.pu > 0 ? r.pu : 0); } }
    let cons = 0;
    for (const r of ctx.rows) if (!r.err && f.match(r)) cons += r.adu * (r.pu > 0 ? r.pu : 0);
    return { lib, cons, n, dias: cons > 0 ? lib / cons : null };
  }, [view, ctx.rows, ctx.decisions, edit, f.q, f.u, f.t, f.pl]);
  const decididos = counts.aprovada + counts.ajustada + counts.recusada;

  const th = (k: DK, label: string, n?: boolean) => (
    <th class={n ? 'n' : ''} aria-sort={sortK === k ? (sortD > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" class="thb" onClick={() => { setSortD(sortK === k ? -sortD : n ? -1 : 1); setSortK(k); }}>{label}{sortK === k ? (sortD > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );
  const kpi = (k: string, label: string, s: string, cls = '') => (
    <button type="button" class={`kpi ${cls} ${sit === s ? 'sel' : ''}`} aria-pressed={sit === s} onClick={() => { setSit(sit === s ? '' : s); reset(); }}>
      <b>{nf0.format(counts[k] ?? 0)}</b><span>{label}</span>
    </button>
  );

  return (
    <section>
      <div class="fecha">
        <div class="fbar" role="progressbar" aria-valuemin={0} aria-valuemax={counts.todos} aria-valuenow={decididos} aria-label="Disparos decididos">
          <i class="s-ap" style={{ width: `${(counts.aprovada / (counts.todos || 1)) * 100}%` }} />
          <i class="s-aj" style={{ width: `${(counts.ajustada / (counts.todos || 1)) * 100}%` }} />
          <i class="s-re" style={{ width: `${(counts.recusada / (counts.todos || 1)) * 100}%` }} />
        </div>
        <span><b>{nf0.format(decididos)}</b> de {nf0.format(counts.todos)} disparos decididos{counts.pendente ? ` · faltam ${nf0.format(counts.pendente)}` : ' · planejamento do dia fechado'}</span>
      </div>
      <div class="kpis k7">
        {kpi('todos', 'Disparos', '')}
        {kpi('pendente', 'Pendentes', 'pendente')}
        {kpi('aprovada', 'Aprovados', 'decididas', 'kg')}
        {kpi('ajustada', 'Ajustados', 'decididas', 'kb')}
        {kpi('recusada', 'Recusados', 'recusada')}
        {kpi('atrasados', 'Atrasados (além do verde)', 'atrasados', 'ky')}
        {kpi('longos', 'Acima do limite de dias', 'longos', 'kr')}
      </div>
      <div class={`custo c3 ${custo.dias != null && custo.dias > 1 ? 'acima' : ''}`} role="group" aria-label="Material liberado contra o consumo">
        <div><span>Material liberado no fluxo</span><b>{brlC.format(custo.lib)}</b><small>{nf0.format(custo.n)} disparos, com ajustes, recusas e quantidades digitadas</small></div>
        <div><span>Consumo médio diário (ADU)</span><b>{brlC.format(custo.cons)}</b><small>todos os itens da seleção, a custo</small></div>
        <div><span>Liberado ÷ consumo</span><b>{custo.dias == null ? '·' : `${nf.format(custo.dias)} dias`}</b><small>{custo.dias == null ? 'sem custo' : custo.dias > 1 ? 'liberando mais do que se consome em um dia' : 'liberando até um dia de consumo'}</small></div>
      </div>
      <div class="filters f3">
        <div><label class="l" for="xq">Buscar material ou descrição</label><input id="xq" type="search" value={f.q} onInput={(e) => { f.setQ((e.target as HTMLInputElement).value); reset(); }} /></div>
        {f.plOpts.length > 0 && <Multi id="xpl" label="Planejador" value={f.pl} onChange={(v) => { f.setPl(v); reset(); }} options={f.plOpts} all="Todos" />}
        <Multi id="xu" label="Unidade" value={f.u} onChange={(v) => { f.setU(v); reset(); }} options={uniq(ctx.rows, 'u')} all="Todas" />
        <Multi id="xt" label="Desacoplamento" value={f.t} onChange={(v) => { f.setT(v); reset(); }} options={uniq(ctx.rows, 't').map(([v]) => [v, TIPO_LABEL[v] ?? v])} all="Todos" />
        <Multi id="xs" label="Situação" value={sit} onChange={(v) => { setSit(v); reset(); }} options={SITS} all="Todos os disparos" />
      </div>
      <div class="toolbar">
        {ctx.canDecide && (
          <button type="button" class="primary" disabled={!sel.size || !!busy} onClick={() => run(() => approve(view.filter((r) => sel.has(r.m))))}>
            Aprovar {sel.size ? nf0.format(sel.size) : ''} selecionado{sel.size === 1 ? '' : 's'}
          </button>
        )}
        <span class="note" role="status">{busy || (ctx.canDecide ? 'Altere a quantidade na coluna Quantidade e confirme no ✓ (ajuste pede motivo).' : '')}</span>
      </div>
      {ctx.notice && <p class="note">{ctx.notice}</p>}

      <div class="scroll"><table class="plan fixo comdet disp">
        <colgroup>
          {ctx.canDecide && <col style={{ width: '34px' }} />}
          <col style={{ width: '18%' }} /><col style={{ width: '6.5%' }} /><col style={{ width: '8%' }} /><col style={{ width: '9%' }} />
          <col style={{ width: '8%' }} /><col style={{ width: '8%' }} /><col style={{ width: '10%' }} /><col style={{ width: '8%' }} />
          <col style={{ width: '6%' }} /><col style={{ width: '8%' }} /><col style={{ width: '116px' }} />
        </colgroup>
        <thead><tr>
          {ctx.canDecide && <th class="ck"><input type="checkbox" aria-label="Selecionar pendentes da página" checked={!!pendSlice.length && pendSlice.every((r) => sel.has(r.m))}
            onChange={(e) => { const on = (e.target as HTMLInputElement).checked; const s = new Set(sel); for (const r of pendSlice) on ? s.add(r.m) : s.delete(r.m); setSel(s); }} /></th>}
          {th('m', 'Item · unidade')}{th('adu', 'ADU · DAF', true)}<th>Desacopl.</th>{th('camada', 'Camada · % buffer')}{th('fl', 'Fluxo líquido', true)}{th('sug', 'Sugerido', true)}{th('qtd', 'Quantidade', true)}{th('valor', 'Valor', true)}{th('dias', 'Dias', true)}{th('atraso', 'Atraso · % amarelo', true)}<th class="act"><span class="sr">Ação</span></th>
        </tr></thead>
        <tbody>
          {slice.length ? slice.flatMap((r) => {
            const d = dec(r); const s = situacao(r, d); const on = aberto === r.m; const pend = s === 'pendente';
            const mudou = edit.has(r.m) && qNum(r) !== qBase(r, d);
            const lote = ajustaLote(qNum(r), r.moq, r.lm);
            const tr = (
              <tr class={`${pend ? '' : 'done'} ${on ? 'open' : ''}`}>
                {ctx.canDecide && <td class="ck">{pend && <input type="checkbox" aria-label={`Selecionar ${cod(r.m)}`} checked={sel.has(r.m)} disabled={edit.has(r.m)}
                  onChange={(e) => { const s2 = new Set(sel); (e.target as HTMLInputElement).checked ? s2.add(r.m) : s2.delete(r.m); setSel(s2); }} />}</td>}
                <td class="it">
                  <div class="it1"><button type="button" class="link" onClick={() => ctx.open(r.m)}>{cod(r.m)}</button><Neutro r={r} /><StatusTag s={s} />{d && d.sug !== r.sug && <span class="warn-dot" title="A sugestão mudou depois da decisão">!</span>}</div>
                  <div class="it2" title={`${r.u} · ${r.d}`}><b class="un">{r.u}</b> · {r.d}</div>
                </td>
                <td class="n">{r.daf !== 1 || r.fx != null ? <span class="comdaf" title={`${r.fx != null ? `ADU fixa ${nc(r.fx, 1)} (calculado seria ${nc(r.ac ?? 0, 1)})` : ''}${r.daf !== 1 ? ` · DAF ${nf3.format(r.daf)}: sem DAF seria ${nc(r.adu / (r.daf || 1), 1)}` : ''}`}><b>{nc(r.adu, 1)}</b><span class="dafv">{r.fx != null ? 'ADU fixa' : ''}{r.fx != null && r.daf !== 1 ? ' · ' : ''}{r.daf !== 1 ? `DAF ${nf3.format(r.daf)}` : ''}</span></span> : <>{nc(r.adu, 1)}<div class="note">sem DAF</div></>}</td><td>{TIPO_LABEL[r.t] ?? r.t}</td>
                <td><Camada r={r} /></td>
                <td class="n"><b title={nf0.format(r.fl)}>{nc(r.fl)}</b><div class="note">TOG {nc(r.tog)}</div></td>
                <td class="n"><b>{nf0.format(r.sug)}</b><div class="note">{fd(d && d.st !== 'recusada' ? d.de : r.de)}</div></td>
                <td class="n">{pend && ctx.canDecide ? (
                  <>
                    <input class={`qtd ${mudou ? 'mud' : ''}`} inputMode="decimal" aria-label={`Quantidade de ${cod(r.m)}`} value={qTxt(r)}
                      onInput={(e) => { const v = (e.target as HTMLInputElement).value; const m2 = new Map(edit); if (v === String(r.sug)) m2.delete(r.m); else m2.set(r.m, v); setEdit(m2); setSel((x) => { const y = new Set(x); y.delete(r.m); return y; }); }} />
                    {(r.moq > 0 || r.lm > 0) && lote > 0 && lote !== qNum(r) && <button type="button" class="link sm2" title={`Lote mínimo ${nf0.format(r.moq)} · múltiplo ${nf0.format(r.lm)}`} onClick={() => { const m2 = new Map(edit); if (lote === r.sug) m2.delete(r.m); else m2.set(r.m, String(lote)); setEdit(m2); }}>lote {nf0.format(lote)}</button>}
                  </>
                ) : d && d.st === 'ajustada' ? <><b>{nf0.format(d.q)}</b><div class="note" title={d.mot}>ajustado</div></> : d && d.st === 'recusada' ? <span class="note" title={d.mot}>recusado</span> : <b>{nf0.format(r.sug)}</b>}</td>
                <td class="n">{qVale(r) > 0 ? (r.pu > 0 ? <b title={brl0.format(qVale(r) * r.pu)}>{brlK.format(qVale(r) * r.pu)}</b> : <span class="note">sem custo</span>) : <span class="note">·</span>}</td>
                <td class="n">{qVale(r) > 0 ? <Cobertura q={qVale(r)} adu={r.adu} lim={ctx.limite(r)} /> : <span class="note">·</span>}</td>
                <td class="n"><Atraso r={r} /></td>
                <td class="act">{pend && ctx.canDecide && <>
                  <button type="button" class="ico ok" disabled={!!busy} title={mudou ? 'Confirmar o ajuste (pede motivo)' : 'Aprovar a sugestão'} aria-label={`Aprovar ${cod(r.m)}`} onClick={() => ok(r)}>✓</button>
                  <button type="button" class="ico no" disabled={!!busy} title="Recusar (pede o motivo)" aria-label={`Recusar ${cod(r.m)}`} onClick={() => { setLinha(linha?.m === r.m && linha.acao === 'recusar' ? null : { m: r.m, acao: 'recusar' }); setMot(''); }}>✗</button>
                </>}{!pend && ctx.canDecide && <button type="button" class="link sm2" disabled={!!busy} onClick={() => run(() => ctx.undecide(r.m))} title="Voltar o disparo para pendente">desfazer</button>}<Mais on={on} onClick={() => setAberto(on ? '' : r.m)} /></td>
              </tr>
            );
            const cols = ctx.canDecide ? 12 : 11;
            const out = [tr];
            if (linha?.m === r.m) {
              const a = linha.acao;
              const titulo = a === 'recusar' ? `Motivo da recusa de ${cod(r.m)}`
                : a === 'ajustar' ? `${cod(r.m)}: ajuste de ${nf0.format(r.sug)} para ${nf.format(qNum(r))} (${nf0.format(diasCobertura(qNum(r), r.adu))} dias de consumo). Motivo do ajuste`
                  : `${cod(r.m)}: o disparo cobre ${nf0.format(diasCobertura(r.sug, r.adu))} dias de consumo (acima de ${ctx.limite(r)}). Motivo para aprovar`;
              out.push(
                <tr class="det rec"><td colSpan={cols}>
                  <form class="recusa" onSubmit={(e) => { e.preventDefault(); if (mot.trim()) grava(r, a); }}>
                    <label class="l" for={`mot-${r.m}`}>{titulo}</label>
                    <input id={`mot-${r.m}`} value={mot} onInput={(e) => setMot((e.target as HTMLInputElement).value)} placeholder={a === 'recusar' ? 'Ex.: item em descontinuação' : 'Ex.: lote mínimo do fornecedor'} ref={(el) => { if (el && !mot && document.activeElement !== el) el.focus(); }} />
                    <button type="submit" class={a === 'recusar' ? 'danger' : 'primary'} disabled={!mot.trim() || !!busy}>{a === 'recusar' ? 'Recusar' : a === 'ajustar' ? 'Salvar ajuste' : 'Aprovar com motivo'}</button>
                    <button type="button" onClick={() => setLinha(null)}>Cancelar</button>
                  </form>
                </td></tr>);
            }
            if (on) out.push(<tr class="det"><td colSpan={cols}><OrdensItem r={r} hoje={ctx.runId} /></td></tr>);
            return out;
          }) : <tr><td colSpan={12} class="empty">{counts.todos && !counts.pendente ? 'Todos os disparos desta seleção já foram decididos.' : 'Nenhum disparo com esses filtros.'}</td></tr>}
        </tbody>
      </table></div>
      <div class="pager"><Pager page={pg} pages={pages} total={view.length} setPage={setPage} /></div>
    </section>
  );
}

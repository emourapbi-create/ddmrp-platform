import { useEffect, useRef, useState } from 'preact/hooks';
import { ajustaLote, validaDecisao, type AppRow, type Decision, type Status } from '../model';
import { BufferBar, cod, StatusTag, ZoneTag, fd, fdt, nf, nf0, pct, situacao } from './parts';
import type { Ctx } from './ctx';

/** Ficha do item: buffer, demanda do horizonte, parâmetros e a decisão sobre a ordem sugerida. */
export function ItemDrawer({ r, ctx, onClose }: { r: AppRow; ctx: Ctx; onClose: () => void }) {
  const d = ctx.decisions.get(r.m);
  const s = situacao(r, d);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [r.m]);

  return (
    <div class="shade" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <aside class="drawer" role="dialog" aria-modal="true" aria-label={`Item ${cod(r.m)}`} tabIndex={-1} ref={ref}>
        <header class="dh">
          <div>
            <p class="note">{r.u} · {r.t}{r.fam ? ` · ${r.fam}` : ''}</p>
            <h2>{cod(r.m)}</h2>
            <p class="desc">{r.d}</p>
          </div>
          <button type="button" class="x" onClick={onClose} aria-label="Fechar">×</button>
        </header>

        {r.err ? <p class="warn">{r.err}</p> : (
          <section>
            <div class="row sp"><span><ZoneTag z={r.z} /> <span class="note">prioridade {pct(r.pr)}</span></span><StatusTag s={s} /></div>
            <BufferBar r={r} big />
            <div class="legend note">
              <span><b class="mk fl" /> fluxo líquido {nf.format(r.fl)}</span>
              <span><b class="mk es" /> estoque físico {nf.format(r.est)}</span>
              <span>TOR {nf.format(r.tor)} · TOY {nf.format(r.toy)} · TOG {nf.format(r.tog)}</span>
            </div>
          </section>
        )}

        {r.sug > 0 && <DecisionForm r={r} d={d} ctx={ctx} />}

        <section>
          <h3>Demanda no horizonte do ADU</h3>
          <DemandChart r={r} inicio={ctx.runId} />
        </section>

        <section>
          <h3>Parâmetros e posição</h3>
          <dl class="facts">
            <div><dt>ADU ajustado</dt><dd>{nf.format(r.adu)} {r.umb}/dia</dd></div>
            <div><dt>DAF</dt><dd>{nf.format(r.daf)}</dd></div>
            <div><dt>DLT</dt><dd>{nf.format(r.dlt)} dias</dd></div>
            <div><dt>Janela do ADU</dt><dd>{r.dd} dias {r.td === 'UTIL' ? 'úteis' : 'corridos'}</dd></div>
            <div><dt>Variabilidade</dt><dd>{r.hml || '·'}</dd></div>
            <div><dt>Lead time</dt><dd>{r.lms || '·'}</dd></div>
            <div><dt>Lote mínimo</dt><dd>{nf.format(r.moq)}</dd></div>
            <div><dt>Lote múltiplo</dt><dd>{nf.format(r.lm)}</dd></div>
            <div><dt>Ciclo desejado</dt><dd>{nf.format(r.cd)} dias</dd></div>
            <div><dt>Estoque</dt><dd>{nf.format(r.est)}</dd></div>
            <div><dt>NIPs abertas</dt><dd>{nf.format(r.ab)}</dd></div>
            <div><dt>Cobertura</dt><dd>{r.adu > 0 ? `${nf.format(r.est / r.adu)} dias` : '·'}</dd></div>
          </dl>
        </section>

        <History r={r} ctx={ctx} />
      </aside>
    </div>
  );
}

function DecisionForm({ r, d, ctx }: { r: AppRow; d?: Decision; ctx: Ctx }) {
  const [q, setQ] = useState(String(d && d.st !== 'recusada' ? d.q : r.sug));
  const [de, setDe] = useState(d && d.st !== 'recusada' ? d.de : r.de);
  const [mot, setMot] = useState(d?.mot ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setQ(String(d && d.st !== 'recusada' ? d.q : r.sug)); setDe(d && d.st !== 'recusada' ? d.de : r.de); setMot(d?.mot ?? ''); setErr(''); }, [r.m, d?.at]);

  const lote = ajustaLote(Number(q.replace(',', '.')), r.moq, r.lm);
  const save = async (st: Status) => {
    const qn = st === 'aprovada' ? r.sug : Number(q.replace(',', '.'));
    const den = st === 'aprovada' ? r.de : de;
    const e = validaDecisao(st, qn, den, mot, ctx.runId);
    if (e) { setErr(e); return; }
    setBusy(true); setErr('');
    try {
      await ctx.decide({ m: r.m, st, q: st === 'recusada' ? 0 : qn, de: st === 'recusada' ? '' : den, sug: r.sug, mot: st === 'aprovada' ? '' : mot.trim(), by: ctx.me, at: new Date().toISOString() });
    } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  const undo = async () => { setBusy(true); try { await ctx.undecide(r.m); } catch (x: any) { setErr(x.message); } finally { setBusy(false); } };
  const ro = !ctx.canDecide;

  return (
    <section class="decide">
      <h3>Ordem sugerida</h3>
      <p class="big">{nf0.format(r.sug)} {r.umb} <span class="note">para {fd(r.de)}</span></p>
      {d && (
        <p class="note">
          {d.st === 'recusada' ? 'Recusada' : `${d.st === 'aprovada' ? 'Aprovada' : 'Ajustada para'} ${nf0.format(d.q)} ${r.umb} em ${fd(d.de)}`}
          {' '}por {ctx.name(d.by)}, {fdt(d.at)}{d.mot ? `. Motivo: ${d.mot}` : ''}
        </p>
      )}
      {d && d.sug !== r.sug && <p class="warn">A sugestão mudou depois da decisão (era {nf0.format(d.sug)}). Revise.</p>}
      {ro ? <p class="note">Você pode ver, mas não decidir nesta rodada.</p> : (
        <>
          <div class="frm">
            <div><label class="l" for="dq">Quantidade</label><input id="dq" inputMode="decimal" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></div>
            <div><label class="l" for="dd">Entrega</label><input id="dd" type="date" value={de} min={ctx.runId} onInput={(e) => setDe((e.target as HTMLInputElement).value)} /></div>
          </div>
          {lote > 0 && String(lote) !== q && (r.moq > 0 || r.lm > 0) && (
            <button type="button" class="link" onClick={() => setQ(String(lote))}>Arredondar ao lote: {nf.format(lote)}</button>
          )}
          <label class="l" for="dm">Motivo (para ajuste ou recusa)</label>
          <input id="dm" value={mot} maxLength={200} onInput={(e) => setMot((e.target as HTMLInputElement).value)} placeholder="Ex.: fornecedor só entrega em lotes de 500" />
          {err && <p class="warn" role="alert">{err}</p>}
          <div class="row">
            <button type="button" class="primary" disabled={busy} onClick={() => save('aprovada')}>Aprovar sugestão</button>
            <button type="button" disabled={busy} onClick={() => save('ajustada')}>Salvar ajuste</button>
            <button type="button" disabled={busy} onClick={() => save('recusada')}>Recusar</button>
            {d && <button type="button" class="link" disabled={busy} onClick={undo}>Desfazer decisão</button>}
          </div>
        </>
      )}
    </section>
  );
}

/** Dias do horizonte do ADU a partir da data da rodada (úteis pulam fim de semana; feriados do calendário não são conhecidos aqui). */
function horizonte(inicio: string, n: number, util: boolean, ate?: string): string[] {
  const out: string[] = []; const d = new Date(inicio + 'T00:00:00Z');
  for (let g = 0; g < 400 && (out.length < n || (ate && out[out.length - 1] < ate)); g++) {
    const wd = d.getUTCDay();
    if (!(util && (wd === 0 || wd === 6))) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function DemandChart({ r, inicio }: { r: AppRow; inicio: string }) {
  if (!r.dm.length) return <p class="note">Sem demanda nos próximos {r.dd} dias {r.td === 'UTIL' ? 'úteis' : 'corridos'}.</p>;
  const by = new Map(r.dm);
  const days = horizonte(inicio, r.dd, r.td === 'UTIL', r.dm[r.dm.length - 1][0]);
  const max = Math.max(...r.dm.map(([, q]) => q), r.adu) || 1;
  const total = r.dm.reduce((a, [, q]) => a + q, 0);
  return (
    <div>
      <div class="dchart" role="img" aria-label={`Demanda em ${days.length} dias, total ${nf.format(total)}`}>
        <div class="plot">
          {days.map((k) => { const q = by.get(k) ?? 0; return <i class={q ? '' : 'z'} title={`${fd(k)}: ${nf.format(q)}`} style={{ height: `${(q / max) * 100}%` }} />; })}
          {r.adu > 0 && <hr style={{ bottom: `${(r.adu / max) * 100}%` }} />}
        </div>
        <div class="xl"><span>{fd(days[0]).slice(0, 5)}</span><span>{fd(days[days.length - 1]).slice(0, 5)}</span></div>
      </div>
      <p class="note">Total {nf.format(total)} {r.umb} em {r.dd} dias {r.td === 'UTIL' ? 'úteis' : 'corridos'}; {r.dm.length} dias com demanda. Linha tracejada: ADU {nf.format(r.adu)}.</p>
    </div>
  );
}

function History({ r, ctx }: { r: AppRow; ctx: Ctx }) {
  const [h, setH] = useState<Array<{ run: string; d: Decision }> | null>(null);
  useEffect(() => {
    let on = true; setH(null);
    ctx.store.itemHistory(r.m, ctx.runs.map((x) => x.id).filter((x) => x !== ctx.runId).slice(0, 15))
      .then((x) => on && setH(x), () => on && setH([]));
    return () => { on = false; };
  }, [r.m, ctx.runId]);
  return (
    <section>
      <h3>Decisões anteriores</h3>
      {h == null ? <p class="note">Carregando…</p> : !h.length ? <p class="note">Nenhuma decisão nas rodadas anteriores.</p> : (
        <ul class="hist">
          {h.map(({ run, d }) => (
            <li><b>{fd(run)}</b> <StatusTag s={d.st} /> {d.st !== 'recusada' && `${nf0.format(d.q)} para ${fd(d.de)}`} <span class="note">{ctx.name(d.by)}{d.mot ? ` · ${d.mot}` : ''}</span></li>
          ))}
        </ul>
      )}
    </section>
  );
}

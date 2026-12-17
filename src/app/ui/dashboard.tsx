import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { serieBuffer, zonaPos, type Dia, type Passa, type PontoBuffer } from '../hist';
import type { RunMeta } from '../model';
import type { Ctx } from './ctx';
import { fd, nf0 } from './parts';

/** Quantas rodadas (dias de planejamento) os gráficos mostram. */
export const DIAS_DASH = 10;
const brlC = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const dm = (id: string) => `${id.slice(8, 10)}/${id.slice(5, 7)}`;

/** Linhas compactas já carregadas, por rodada e data de publicação (vale enquanto a aba estiver aberta). */
const cache = new Map<string, Dia>();

/** Base dos últimos dias, reconstruída das rodadas publicadas. */
function useBaseHistorica(ctx: Ctx) {
  const metas = useMemo(() => [...ctx.runs].sort((a, b) => b.id.localeCompare(a.id)).slice(0, DIAS_DASH).reverse(), [ctx.runs]);
  const [dias, setDias] = useState<Dia[]>(() => metas.map((m) => cache.get(m.id + m.createdAt)).filter(Boolean) as Dia[]);
  const [prog, setProg] = useState('');
  const [erro, setErro] = useState('');
  useEffect(() => {
    let vivo = true;
    const falta = metas.filter((m) => !cache.has(m.id + m.createdAt));
    if (!falta.length) { setDias(metas.map((m) => cache.get(m.id + m.createdAt)!)); return; }
    (async () => {
      let feitos = 0;
      const um = async (m: RunMeta) => {
        const rows = await ctx.store.loadHistDia(m, ctx.canPublish);
        cache.set(m.id + m.createdAt, { id: m.id, rows });
        feitos++; if (vivo) setProg(`Reconstruindo a base histórica: ${feitos} de ${falta.length} ${falta.length === 1 ? 'dia' : 'dias'}`);
      };
      setProg(`Reconstruindo a base histórica: 0 de ${falta.length} ${falta.length === 1 ? 'dia' : 'dias'}`);
      const fila = [...falta];
      await Promise.all(Array.from({ length: 3 }, async () => { while (fila.length) await um(fila.shift()!); }));
      if (vivo) { setDias(metas.map((m) => cache.get(m.id + m.createdAt)!).filter(Boolean)); setProg(''); }
    })().catch((e) => vivo && (setErro(e?.message ?? String(e)), setProg('')));
    return () => { vivo = false; };
  }, [metas]);
  return { dias, prog, erro };
}

export function Dashboard({ ctx, passa }: { ctx: Ctx; passa: Passa }) {
  const { dias, prog, erro } = useBaseHistorica(ctx);
  const plan = useMemo(() => serieBuffer(dias, passa, 'nip'), [dias, passa]);
  const ader = useMemo(() => serieBuffer(dias, passa, 'ordens'), [dias, passa]);
  if (!ctx.runs.length) return <p class="empty">Nenhuma rodada publicada ainda.</p>;
  return (
    <div class="dash">
      <p class="lead">Últimos {dias.length || Math.min(DIAS_DASH, ctx.runs.length)} dias de planejamento (rodadas publicadas), reconstruídos item a item. Todos os gráficos respondem aos filtros acima.</p>
      {erro && <p class="warn" role="alert">Não consegui carregar o histórico: {erro}</p>}
      {prog && !dias.length ? <p class="empty" role="status">{prog}…</p> : <>
        {prog && <p class="note" role="status">{prog}…</p>}
        <GraficoBuffer id="g1" serie={plan} titulo="Planejamento: buffer × estoque + NIPs, em valor" rotPos="Estoque + NIPs" rotComp="NIPs"
          desc="TOR, TOY e TOG somados a custo (quantidade × custo standard) dos itens com buffer no filtro. A linha preta é o estoque + NIPs abertas (fluxo líquido) dos mesmos itens; a linha colorida, na escala da direita, é esse valor em % do TOG." />
        <GraficoBuffer id="g2" serie={ader} titulo="Aderência: buffer × estoque + ordens abertas, em valor" rotPos="Estoque + ordens" rotComp="Ordens (OP + OC)"
          desc="Mesmas camadas do buffer, agora contra o estoque + ordens abertas (saldo de OPs e OCs) dos mesmos itens. Mostra se o que está em ordem no SAP acompanha o buffer planejado; a linha colorida é esse valor em % do TOG." />
      </>}
    </div>
  );
}

/* ---------------- gráfico de buffer: camadas em R$ × posição (linha preta) e % do TOG (escala da direita) ---------------- */

function ticks(max: number) {
  if (!(max > 0)) return [0];
  const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].find((k) => k * p >= raw)! * p;
  const out: number[] = []; for (let v = 0; v <= max + s * 0.01; v += s) out.push(v);
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + s);
  return out;
}
const COR: Record<string, string> = { VERMELHO: 'var(--red)', AMARELO: 'var(--yel)', VERDE: 'var(--grn)', EXCESSO: 'var(--red)', '': 'var(--mute)' };
const pctF = (x: number) => `${nf0.format(x * 100)}%`;
const desc = (p: PontoBuffer) => (p.pos != null && p.tog > 0 ? p.pos / p.tog - 1 : null);
const descF = (d: number) => { const v = Math.round(Math.abs(d) * 100); return `${v && d > 0 ? '+' : v && d < 0 ? '−' : ''}${nf0.format(v)}%`; };
const ZN: Record<string, string> = { VERMELHO: 'no vermelho', AMARELO: 'no amarelo', VERDE: 'no verde', EXCESSO: 'acima do TOG' };

function GraficoBuffer({ id, serie, titulo, desc: texto, rotPos, rotComp }: { id: string; serie: PontoBuffer[]; titulo: string; desc: string; rotPos: string; rotComp: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(900);
  const [hov, setHov] = useState<number | null>(null);
  const [tab, setTab] = useState(false);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(320, el.clientWidth)));
    ro.observe(el); setW(Math.max(320, el.clientWidth));
    return () => ro.disconnect();
  }, []);
  if (!serie.length) return <p class="empty">Sem rodadas para mostrar.</p>;
  const H = 340, ml = 64, mr = 52, mt = 22, mb = 28;
  const iw = w - ml - mr, ih = H - mt - mb;
  const yt = ticks(Math.max(...serie.map((p) => Math.max(p.tog, p.pos ?? 0))) * 1.05);
  const ymax = yt[yt.length - 1] || 1;
  const pcts = serie.map((p) => (p.pos != null && p.tog > 0 ? p.pos / p.tog : null));
  const pt = ticks(Math.max(1.2, ...pcts.map((x) => x ?? 0)) * 1.08);
  const pmax = pt[pt.length - 1] || 1;
  const n = serie.length;
  const x = (i: number) => ml + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v: number) => mt + ih - (v / ymax) * ih;
  const yp = (v: number) => mt + ih - (v / pmax) * ih;
  const area = (top: (p: PontoBuffer) => number, bot: (p: PontoBuffer) => number) => {
    if (n === 1) { const p = serie[0], hw = Math.min(60, iw / 4); return `M${x(0) - hw},${y(top(p))}H${x(0) + hw}V${y(bot(p))}H${x(0) - hw}Z`; }
    const a = serie.map((p, i) => `${x(i)},${y(top(p))}`).join('L');
    const b = serie.map((p, i) => `${x(i)},${y(bot(p))}`).reverse().join('L');
    return `M${a}L${b}Z`;
  };
  /** Linha preta, interrompida nos dias sem posição. */
  let linha = '', pen = false;
  serie.forEach((p, i) => { if (p.pos == null) { pen = false; return; } linha += `${pen ? 'L' : 'M'}${x(i)},${y(p.pos)}`; pen = true; });
  /** Linha de % em trechos: cada metade do trecho leva a cor da zona do ponto mais próximo. */
  const segs: Array<{ d: string; c: string }> = [];
  for (let i = 0; i + 1 < n; i++) {
    const a = pcts[i], b = pcts[i + 1]; if (a == null || b == null) continue;
    const mx = (x(i) + x(i + 1)) / 2, my = (yp(a) + yp(b)) / 2;
    segs.push({ d: `M${x(i)},${yp(a)}L${mx},${my}`, c: COR[zonaPos(serie[i])] }, { d: `M${mx},${my}L${x(i + 1)},${yp(b)}`, c: COR[zonaPos(serie[i + 1])] });
  }
  const ult = serie[n - 1];
  const onMove = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    let best = 0; for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    setHov(best);
  };
  const h = hov != null ? serie[hov] : null;
  const dU = desc(ult);

  return (
    <section class="gcard" aria-labelledby={id + 't'}>
      <header class="ghead">
        <div>
          <h3 id={id + 't'}>{titulo}</h3>
          <p class="note">{texto}</p>
        </div>
        <dl class="gkpi">
          <div><dt>TOG em {dm(ult.id)}</dt><dd>{brlC.format(ult.tog)}</dd></div>
          <div><dt>{rotPos}</dt><dd>{ult.pos == null ? '·' : brlC.format(ult.pos)}</dd><small>{dU == null ? 'sem dados' : `${descF(dU)} sobre o TOG`}</small></div>
        </dl>
      </header>
      <ul class="gleg" aria-label="Legenda">
        <li><i class="sw z-VERMELHO" />TOR (vermelho)</li><li><i class="sw z-AMARELO" />TOY (até o amarelo)</li><li><i class="sw z-VERDE" />TOG (até o verde)</li>
        <li><i class="ln" />{rotPos} (R$, à esquerda)</li><li><i class="lnp" />{rotPos} em % do TOG (à direita; vermelho acima do TOG, senão a cor da camada)</li>
      </ul>
      <div class="gwrap" ref={box}>
        <svg width={w} height={H} role="img" aria-label={`${titulo}, últimos ${n} dias. Em ${fd(ult.id)}: TOG ${brl.format(ult.tog)}, ${rotPos.toLowerCase()} ${ult.pos == null ? 'sem dados' : brl.format(ult.pos)}${dU == null ? '' : `, ${descF(dU)} sobre o TOG`}.`}
          onPointerMove={onMove} onPointerLeave={() => setHov(null)}>
          {yt.map((v) => <g><line class="grid" x1={ml} x2={w - mr} y1={y(v)} y2={y(v)} /><text class="ax" x={ml - 8} y={y(v) + 4} text-anchor="end">{brlC.format(v)}</text></g>)}
          {pt.map((v) => <text class="ax" x={w - mr + 8} y={yp(v) + 4}>{pctF(v)}</text>)}
          <path class="ar-g" d={area((p) => p.tog, (p) => p.toy)} />
          <path class="ar-y" d={area((p) => p.toy, (p) => p.tor)} />
          <path class="ar-r" d={area((p) => p.tor, () => 0)} />
          <line class="ref100" x1={ml} x2={w - mr} y1={yp(1)} y2={yp(1)} /><text class="ax" x={w - mr - 4} y={yp(1) - 5} text-anchor="end">100% do TOG</text>
          {hov != null && <line class="cross" x1={x(hov)} x2={x(hov)} y1={mt} y2={mt + ih} />}
          {segs.map((s) => <path class="pcth" d={s.d} />)}
          {segs.map((s) => <path class="pct" d={s.d} style={{ stroke: s.c }} />)}
          <path class="pos" d={linha} />
          {serie.map((p, i) => p.pos != null && <circle class="posd" cx={x(i)} cy={y(p.pos)} r={hov === i ? 5.5 : 4} />)}
          {serie.map((p, i) => { const q = pcts[i]; const d = desc(p); if (q == null || d == null) return null;
            const acima = yp(q) - 10 > mt + 4;
            return <g><circle class="pctd" cx={x(i)} cy={yp(q)} r={hov === i ? 6 : 4.5} style={{ fill: COR[zonaPos(p)] }} />
              <text class="plab" x={x(i)} y={acima ? yp(q) - 10 : yp(q) + 18} text-anchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{descF(d)}</text></g>; })}
          {serie.map((p, i) => (n <= 12 || i % Math.ceil(n / 12) === 0) && <text class="ax" x={x(i)} y={H - 8} text-anchor="middle">{dm(p.id)}</text>)}
        </svg>
        {h && (
          <div class="gtip" style={{ left: `${Math.min(x(hov!) + 12, w - 250)}px`, top: '12px' }} role="status">
            <b>{fd(h.id)}</b>
            <div><i class="sw z-VERDE" />TOG <span>{brl.format(h.tog)}</span></div>
            <div><i class="sw z-AMARELO" />TOY <span>{brl.format(h.toy)}</span></div>
            <div><i class="sw z-VERMELHO" />TOR <span>{brl.format(h.tor)}</span></div>
            <div><i class="ln" />{rotPos} <span>{h.pos == null ? 'sem dados' : brl.format(h.pos)}</span></div>
            {desc(h) != null && <div><i class="sw" style={{ background: COR[zonaPos(h)] }} />Descolamento <span>{descF(desc(h)!)} · {ZN[zonaPos(h)]}</span></div>}
            <div class="sub">Estoque {brlC.format(h.est)} · {rotComp} {brlC.format(h.comp)}</div>
            <div class="sub">{nf0.format(h.n)} itens com buffer{h.semOrdens ? ` · ${nf0.format(h.semOrdens)} sem relatório de ordens` : ''}</div>
          </div>
        )}
      </div>
      {ult.semCusto > 0 && <p class="note">{nf0.format(ult.semCusto)} {ult.semCusto === 1 ? 'item sem custo ficou' : 'itens sem custo ficaram'} fora dos valores no último dia.</p>}
      {serie.some((p) => p.pos == null) && <p class="note">Dias sem a linha: a carga daquele dia não trouxe os relatórios de ordens (ops.xlsx e ocs.xlsx).</p>}
      <button type="button" class="linkbtn" aria-expanded={tab} onClick={() => setTab(!tab)}>{tab ? 'Ocultar tabela' : 'Ver em tabela'}</button>
      {tab && (
        <div class="scroll"><table class="gtab">
          <thead><tr><th>Dia</th><th class="n">TOR</th><th class="n">TOY</th><th class="n">TOG</th><th class="n">Estoque</th><th class="n">{rotComp}</th><th class="n">{rotPos}</th><th class="n">% do TOG</th><th class="n">Descolamento</th><th class="n">Itens</th></tr></thead>
          <tbody>{serie.map((p) => { const d = desc(p); return <tr><td>{fd(p.id)}</td><td class="n">{brl.format(p.tor)}</td><td class="n">{brl.format(p.toy)}</td><td class="n">{brl.format(p.tog)}</td><td class="n">{brl.format(p.est)}</td><td class="n">{brl.format(p.comp)}</td><td class="n"><b>{p.pos == null ? '·' : brl.format(p.pos)}</b></td><td class="n">{d == null ? '·' : pctF(d + 1)}</td><td class="n">{d == null ? '·' : descF(d)}</td><td class="n">{nf0.format(p.n)}</td></tr>; })}</tbody>
        </table></div>
      )}
    </section>
  );
}

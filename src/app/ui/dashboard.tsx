import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { serieBuffer, type Dia, type Passa, type PontoBuffer } from '../hist';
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
  const serie = useMemo(() => serieBuffer(dias, passa), [dias, passa]);
  if (!ctx.runs.length) return <p class="empty">Nenhuma rodada publicada ainda.</p>;
  return (
    <div class="dash">
      <p class="lead">Últimos {dias.length || Math.min(DIAS_DASH, ctx.runs.length)} dias de planejamento (rodadas publicadas), reconstruídos item a item. Todos os gráficos respondem aos filtros acima.</p>
      {erro && <p class="warn" role="alert">Não consegui carregar o histórico: {erro}</p>}
      {prog && !dias.length ? <p class="empty" role="status">{prog}…</p> : <>
        {prog && <p class="note" role="status">{prog}…</p>}
        <GraficoBuffer serie={serie} />
      </>}
    </div>
  );
}

/* ---------------- gráfico 1: camadas do buffer × estoque + NIPs, em valor ---------------- */

function ticks(max: number) {
  if (!(max > 0)) return [0];
  const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].find((k) => k * p >= raw)! * p;
  const out: number[] = []; for (let v = 0; v <= max + s * 0.01; v += s) out.push(v);
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + s);
  return out;
}

function GraficoBuffer({ serie }: { serie: PontoBuffer[] }) {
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
  const H = 320, ml = 64, mr = 16, mt = 12, mb = 28;
  const iw = w - ml - mr, ih = H - mt - mb;
  const yt = ticks(Math.max(...serie.map((p) => Math.max(p.tog, p.pos))) * 1.05);
  const ymax = yt[yt.length - 1] || 1;
  const n = serie.length;
  const x = (i: number) => ml + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v: number) => mt + ih - (v / ymax) * ih;
  /** Com um só dia, a faixa vira uma coluna. */
  const area = (top: (p: PontoBuffer) => number, bot: (p: PontoBuffer) => number) => {
    if (n === 1) { const p = serie[0], hw = Math.min(60, iw / 4); return `M${x(0) - hw},${y(top(p))}H${x(0) + hw}V${y(bot(p))}H${x(0) - hw}Z`; }
    const a = serie.map((p, i) => `${x(i)},${y(top(p))}`).join('L');
    const b = serie.map((p, i) => `${x(i)},${y(bot(p))}`).reverse().join('L');
    return `M${a}L${b}Z`;
  };
  const linha = serie.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.pos)}`).join('');
  const ult = serie[n - 1];
  const pctTog = (p: PontoBuffer) => (p.tog > 0 ? `${nf0.format((p.pos / p.tog) * 100)}% do TOG` : '');
  const onMove = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    let best = 0; for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    setHov(best);
  };
  const h = hov != null ? serie[hov] : null;
  const semCusto = ult.semCusto;

  return (
    <section class="gcard" aria-labelledby="g1t">
      <header class="ghead">
        <div>
          <h3 id="g1t">Buffer planejado × estoque + NIPs, em valor</h3>
          <p class="note">TOR, TOY e TOG somados a custo (quantidade × custo standard) dos itens com buffer no filtro; a linha é o estoque + NIPs abertas (fluxo líquido) dos mesmos itens.</p>
        </div>
        <dl class="gkpi">
          <div><dt>TOG em {dm(ult.id)}</dt><dd>{brlC.format(ult.tog)}</dd></div>
          <div><dt>Estoque + NIPs</dt><dd>{brlC.format(ult.pos)}</dd><small>{pctTog(ult)}</small></div>
        </dl>
      </header>
      <ul class="gleg" aria-label="Legenda">
        <li><i class="sw z-VERMELHO" />TOR (vermelho)</li><li><i class="sw z-AMARELO" />TOY (até o amarelo)</li><li><i class="sw z-VERDE" />TOG (até o verde)</li><li><i class="ln" />Estoque + NIPs</li>
      </ul>
      <div class="gwrap" ref={box}>
        <svg width={w} height={H} role="img" aria-label={`Buffer em valor nos últimos ${n} dias. Em ${fd(ult.id)}: TOG ${brl.format(ult.tog)}, estoque mais NIPs ${brl.format(ult.pos)}.`}
          onPointerMove={onMove} onPointerLeave={() => setHov(null)}>
          {yt.map((v) => <g><line class="grid" x1={ml} x2={w - mr} y1={y(v)} y2={y(v)} /><text class="ax" x={ml - 8} y={y(v) + 4} text-anchor="end">{brlC.format(v)}</text></g>)}
          <path class="ar-g" d={area((p) => p.tog, (p) => p.toy)} />
          <path class="ar-y" d={area((p) => p.toy, (p) => p.tor)} />
          <path class="ar-r" d={area((p) => p.tor, () => 0)} />
          {hov != null && <line class="cross" x1={x(hov)} x2={x(hov)} y1={mt} y2={mt + ih} />}
          <path class="pos" d={linha} />
          {serie.map((p, i) => <circle class="posd" cx={x(i)} cy={y(p.pos)} r={hov === i ? 5.5 : 4} />)}
          {serie.map((p, i) => (n <= 12 || i % Math.ceil(n / 12) === 0) && <text class="ax" x={x(i)} y={H - 8} text-anchor="middle">{dm(p.id)}</text>)}
          <text class="lab" x={x(n - 1) + (n === 1 ? 64 : -6)} y={y(ult.pos) - 10} text-anchor="end">{brlC.format(ult.pos)}</text>
        </svg>
        {h && (
          <div class="gtip" style={{ left: `${Math.min(x(hov!) + 12, w - 230)}px`, top: '12px' }} role="status">
            <b>{fd(h.id)}</b>
            <div><i class="sw z-VERDE" />TOG <span>{brl.format(h.tog)}</span></div>
            <div><i class="sw z-AMARELO" />TOY <span>{brl.format(h.toy)}</span></div>
            <div><i class="sw z-VERMELHO" />TOR <span>{brl.format(h.tor)}</span></div>
            <div><i class="ln" />Estoque + NIPs <span>{brl.format(h.pos)}</span></div>
            <div class="sub">Estoque {brlC.format(h.est)} · NIPs {brlC.format(h.nip)} · {pctTog(h)}</div>
            <div class="sub">{nf0.format(h.n)} itens com buffer</div>
          </div>
        )}
      </div>
      {semCusto > 0 && <p class="note">{nf0.format(semCusto)} {semCusto === 1 ? 'item sem custo ficou' : 'itens sem custo ficaram'} fora dos valores no último dia.</p>}
      <button type="button" class="linkbtn" aria-expanded={tab} onClick={() => setTab(!tab)}>{tab ? 'Ocultar tabela' : 'Ver em tabela'}</button>
      {tab && (
        <div class="scroll"><table class="gtab">
          <thead><tr><th>Dia</th><th class="n">TOR</th><th class="n">TOY</th><th class="n">TOG</th><th class="n">Estoque</th><th class="n">NIPs</th><th class="n">Estoque + NIPs</th><th class="n">% do TOG</th><th class="n">Itens</th></tr></thead>
          <tbody>{serie.map((p) => <tr><td>{fd(p.id)}</td><td class="n">{brl.format(p.tor)}</td><td class="n">{brl.format(p.toy)}</td><td class="n">{brl.format(p.tog)}</td><td class="n">{brl.format(p.est)}</td><td class="n">{brl.format(p.nip)}</td><td class="n"><b>{brl.format(p.pos)}</b></td><td class="n">{p.tog > 0 ? `${nf0.format((p.pos / p.tog) * 100)}%` : '·'}</td><td class="n">{nf0.format(p.n)}</td></tr>)}</tbody>
        </table></div>
      )}
    </section>
  );
}

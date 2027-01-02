import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AjusteCad, AppRow, Config, ItemEdit } from '../model';
import { ajDaVersao, difParams, mergePend, toRes, verKpi, verParams, zonaRes, type ProcMeta, type Res, type VerKpi, type VerParams } from '../proc';
import { verifica, type VerificaCal } from '../calibra';
import type { Store } from '../store';
import { setPrevia } from './calibra';
import { NEED, OPT, Inconsist } from './carga';
import { Pager, ZL, cod, fd, fdt, nf0, today } from './parts';
import { brlC, brl0 } from './views';
import type { Inconsistencia } from '../../pipeline/regras';

export interface Motor {
  prepare: (procId: string, hoje: string, files: Record<string, File>, onStep: (s: string) => void) => Promise<{ base: unknown[][]; n: number; log: Array<Inconsistencia & { u?: string; pl?: string }> }>;
  compute: (procId: string, hoje: string, base: unknown[][] | null, p: VerParams, aj: AjusteCad[], onStep: (s: string) => void) => Promise<{ rows: AppRow[]; semPerfil: Array<Inconsistencia & { u?: string; pl?: string }> }>;
}

const TRAB = -1;
type Col = { n: number; nome: string; kpi: VerKpi; final?: boolean; by?: string; at?: string };
const LINHAS: Array<[string, (k: VerKpi) => number, 'brl' | 'n', string?]> = [
  ['Itens calculados', (k) => k.itens, 'n'],
  ['TOG (R$)', (k) => k.tog, 'brl'], ['Estoque médio, vermelho + verde/2 (R$)', (k) => k.medio, 'brl'], ['Estoque atual (R$)', (k) => k.est, 'brl'],
  ['ADU a custo (R$/dia)', (k) => k.adu, 'brl'],
  ['Disparos (itens)', (k) => k.disparos, 'n'], ['Disparos (R$)', (k) => k.vDisparo, 'brl'],
  ['Vermelho', (k) => k.z.VERMELHO, 'n', 'z-VERMELHO'], ['Amarelo', (k) => k.z.AMARELO, 'n', 'z-AMARELO'], ['Verde', (k) => k.z.VERDE, 'n', 'z-VERDE'], ['Excesso', (k) => k.z.EXCESSO, 'n', 'z-EXCESSO'],
  ['Variabilidade alta (H)', (k) => k.hml.H, 'n'], ['Variabilidade média (M)', (k) => k.hml.M, 'n'], ['Variabilidade baixa (L)', (k) => k.hml.L, 'n'],
];

/**
 * Processo de planejamento do dia: carga (base guardada), recálculo com os parâmetros atuais, versões salvas,
 * comparação entre versões e definição da versão final, que vira a rodada dos planejadores.
 */
export function Processo({ store, config, items, me, name, motor, publish, shared }: {
  store: Store; config: Config; items: Map<string, ItemEdit>; me: string; name: (id: string) => string; shared: boolean;
  motor: Motor; publish: (hoje: string, rows: AppRow[], onStep: (s: string) => void) => Promise<void>;
}) {
  const [procs, setProcs] = useState<ProcMeta[]>([]);
  const [sel, setSel] = useState('');
  const [hoje, setHoje] = useState(today());
  const [picked, setPicked] = useState<Record<string, File>>({});
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(''); const [err, setErr] = useState(false);
  const [log, setLog] = useState<Inconsistencia[] | null>(null);
  const [trab, setTrab] = useState<{ rows: AppRow[]; params: VerParams; kpi: VerKpi } | null>(null);
  const [nome, setNome] = useState('');
  const [cmp, setCmp] = useState<[number, number] | null>(null);
  const [ask, setAsk] = useState<{ text: string; go: () => void } | null>(null);
  const confirma = (text: string, go: () => void) => setAsk({ text, go });
  const base = useRef<{ id: string; base: unknown[][]; aj: AjusteCad[] } | null>(null);
  const resCache = useRef(new Map<string, { params: VerParams; res: Res[] }>());
  const say = (s: string, e = false) => { setStatus(s); setErr(e); };
  const run = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } catch (e: any) { say('Erro: ' + e.message, true); } finally { setBusy(false); } };

  const refresh = async (pick?: string) => {
    const l = await store.listProcs(); setProcs(l);
    setSel((cur) => pick ?? (l.some((p) => p.id === cur) ? cur : l[0]?.id ?? ''));
  };
  useEffect(() => { refresh().catch((e) => say('Não foi possível ler os processos: ' + e.message, true)); }, [store]);
  const proc = procs.find((p) => p.id === sel) ?? null;
  useEffect(() => { setTrab(null); setCmp(null); setLog(null); }, [sel]);

  const take = (list: Iterable<File>) => {
    const p = { ...picked };
    for (const f of list) { const n = f.name.toLowerCase(); if (n.startsWith('~$')) continue; for (const [k, label] of [...NEED, ...OPT]) if (n === label) p[k] = f; }
    setPicked(p);
  };
  const onDrop = async (e: DragEvent) => {
    e.preventDefault(); setOver(false);
    const out: File[] = [];
    const walk = async (en: any): Promise<void> => {
      if (!en) return;
      if (en.isFile) out.push(await new Promise<File>((r, j) => en.file(r, j)));
      else if (en.isDirectory) { const rd = en.createReader(); let b: any[]; do { b = await new Promise<any[]>((r, j) => rd.readEntries(r, j)); for (const c of b) await walk(c); } while (b.length); }
    };
    const its = [...(e.dataTransfer?.items ?? [])].map((i) => (i as any).webkitGetAsEntry?.());
    if (its.some(Boolean)) for (const it of its) await walk(it); else out.push(...(e.dataTransfer?.files ?? []));
    take(out);
  };
  const nOk = NEED.filter(([k]) => picked[k]).length;

  /** Parâmetros atuais (cadastros e fichas) contra o retrato do processo. */
  const paramsAtuais = async (retrato: AjusteCad[]) => {
    const aj = await store.loadAjustes();
    if (!aj.rows.length) throw new Error('Sem parâmetros dos itens cadastrados. Importe a base em Governança › Cadastros › Parâmetros dos itens.');
    return { p: verParams(config, [...items.values()], aj.rows, retrato), aj: aj.rows };
  };
  const garanteBase = async (p: ProcMeta) => {
    if (base.current?.id === p.id) return { ...base.current, nova: false };
    say('Carregando a base do processo…');
    const b = await store.loadProcBase(p.id, (d, t) => say(`Carregando a base do processo… ${d} de ${t}`));
    base.current = { id: p.id, ...b };
    return { ...base.current, nova: true };
  };
  const calcular = async (p: ProcMeta, params: VerParams, aj: AjusteCad[]) => {
    const b = await garanteBase(p);
    return motor.compute(p.id, p.hoje, b.nova ? b.base : null, params, aj, (s) => say(s + '…'));
  };
  const salvarVersao = async (p: ProcMeta, rows: AppRow[], params: VerParams, nomeV: string) => {
    const n = Math.max(0, ...(p.versoes ?? []).map((v) => v.n)) + 1;
    const res = toRes(rows);
    const m = await store.saveVersion(p.id, { n, nome: nomeV || `Versão ${n}`, at: new Date().toISOString(), by: me, kpi: verKpi(rows) }, params, res);
    resCache.current.set(`${p.id}|${n}`, { params, res });
    return m;
  };

  /** Confere a variabilidade e os parâmetros contra o consumo; compara com a última rodada publicada antes deste dia. */
  const conferir = async (hojeP: string, rows: AppRow[]): Promise<VerificaCal | undefined> => {
    try {
      say('Conferindo a variabilidade e os parâmetros…');
      const ant = (await store.listRuns()).filter((r) => r.hoje < hojeP).sort((a, b) => b.hoje.localeCompare(a.hoje))[0];
      const v = verifica(rows, config, ant ? { ref: ant.hoje, rows: await store.loadRun(ant.id) } : null);
      setPrevia({ hoje: hojeP, rows });
      return v;
    } catch { return undefined; } // a conferência não pode derrubar a carga
  };

  /** Abre o processo do dia: lê os relatórios, guarda a base e o log (pendências), calcula e salva a versão 1. */
  const abrir = () => { const existe = procs.find((p) => p.id === hoje); if (existe) confirma(`Já existe um processo de ${fd(hoje)} com ${existe.versoes.length} versões. Substituir pela nova carga?`, abrir2); else abrir2(); };
  const abrir2 = () => run(async () => {
    const t0 = performance.now();
    const aj = await store.loadAjustes();
    if (!aj.rows.length) throw new Error('Sem parâmetros dos itens cadastrados. Importe a base em Governança › Cadastros › Parâmetros dos itens.');
    const prep = await motor.prepare(hoje, hoje, picked, (s) => say(s + '…'));
    say('Guardando a base do processo…');
    const meta0: ProcMeta = { id: hoje, hoje, at: new Date().toISOString(), by: me, n: prep.n, chunks: 0, ajChunks: 0, estado: 'aberto', versoes: [] };
    const meta = await store.createProc(meta0, prep.base, aj.rows, (d, t) => say(`Guardando a base do processo… ${d} de ${t}`));
    base.current = { id: meta.id, base: prep.base, aj: aj.rows };
    const params = verParams(config, [...items.values()], aj.rows, aj.rows);
    const r = await motor.compute(meta.id, meta.hoje, null, params, aj.rows, (s) => say(s + '…'));
    const lg = [...prep.log, ...r.semPerfil];
    say('Gravando as pendências da carga…');
    const cont: Record<string, number> = {};
    for (const x of lg) cont[x.tipo] = (cont[x.tipo] ?? 0) + 1;
    const mud = mergePend(await store.listPend(), lg, hoje, me);
    await store.putPend(mud, (d, t) => say(`Gravando as pendências… ${d} de ${t}`));
    await store.updateProc(meta.id, { log: cont });
    const calib = await conferir(hoje, r.rows);
    if (calib) await store.updateProc(meta.id, { calib });
    say('Salvando a versão 1…');
    await salvarVersao({ ...meta, log: cont, ...(calib ? { calib } : {}) }, r.rows, params, 'Versão 1 · carga');
    setLog(lg);
    await refresh(meta.id);
    setTrab(null);
    say(`Processo de ${fd(hoje)} aberto: ${nf0.format(r.rows.length)} itens calculados e versão 1 salva em ${((performance.now() - t0) / 1000).toFixed(0)} s. ${mud.length} pendências novas ou atualizadas.`);
  });

  const recalcular = () => proc && run(async () => {
    const b = await garanteBase(proc);
    const { p, aj } = await paramsAtuais(b.aj);
    const r = await calcular(proc, p, aj);
    const calib = await conferir(proc.hoje, r.rows);
    if (calib) { const m = await store.updateProc(proc.id, { calib }); setProcs((l) => l.map((x) => (x.id === m.id ? m : x))); }
    setTrab({ rows: r.rows, params: p, kpi: verKpi(r.rows) });
    say(`Recalculado com os parâmetros atuais (${nf0.format(r.rows.length)} itens). Salve como versão para guardar.`);
  });
  const salvar = () => proc && trab && run(async () => {
    const m = await salvarVersao(proc, trab.rows, trab.params, nome.trim());
    setProcs(procs.map((x) => (x.id === m.id ? m : x))); setTrab(null); setNome('');
    say(`Versão ${m.versoes.at(-1)!.n} salva.`);
  });
  const loadVer = async (p: ProcMeta, n: number) => {
    const k = `${p.id}|${n}`;
    if (!resCache.current.has(k)) resCache.current.set(k, await store.loadVersion(p.id, n));
    return resCache.current.get(k)!;
  };
  /** Versão final: recalcula exatamente com os parâmetros da versão e publica como a rodada do dia. */
  const finalizar = (n: number) => { if (!proc) return; const v = proc.versoes.find((x) => x.n === n)!; confirma(`Definir "${v.nome}" como a versão final de ${fd(proc.hoje)}? Ela vira a rodada dos planejadores${proc.estado === 'final' ? ', substituindo a versão final anterior' : ''}.`, () => finalizar2(n)); };
  const finalizar2 = (n: number) => proc && run(async () => {
    const b = await garanteBase(proc);
    const ver = await loadVer(proc, n);
    const aj = ajDaVersao(b.aj, ver.params);
    const r = await calcular(proc, ver.params, aj);
    await publish(proc.hoje, r.rows, (s) => say(s)); setPrevia(null);
    const m = await store.updateProc(proc.id, { estado: 'final', final: n, finalAt: new Date().toISOString(), finalBy: me });
    setProcs(procs.map((x) => (x.id === m.id ? m : x)));
  });
  const apagar = () => proc && confirma(`Apagar o processo de ${fd(proc.hoje)} e as ${proc.versoes.length} versões? A rodada publicada (se houver) continua.`, apagar2);
  const apagar2 = () => proc && run(async () => {
    await store.deleteProc(proc.id); base.current = null; await refresh(); say('Processo apagado.');
  });

  const cols: Col[] = [
    ...(proc?.versoes ?? []).map((v) => ({ n: v.n, nome: v.nome, kpi: v.kpi, by: v.by, at: v.at, final: proc?.final === v.n })),
    ...(trab ? [{ n: TRAB, nome: 'Trabalho (não salva)', kpi: trab.kpi }] : []),
  ];
  const fmt = (v: number, t: 'brl' | 'n') => (t === 'brl' ? brlC.format(v) : nf0.format(v));
  const toggleCmp = (n: number) => {
    if (!cmp) return setCmp([n, n]);
    if (cmp[0] === n && cmp[1] === n) return setCmp(null);
    setCmp(cmp[0] === cmp[1] ? [cmp[0], n] : [cmp[1], n]);
  };
  const emCmp = (n: number) => !!cmp && (cmp[0] === n || cmp[1] === n);

  return (
    <>
      <section class="setup">
        <div class="card">
          <h3 class="step">Abrir processo de planejamento</h3>
          <label class="l" for="ph">Data de referência</label>
          <input type="date" id="ph" value={hoje} onInput={(e) => setHoje((e.target as HTMLInputElement).value)} />
          <div class={`drop ${over ? 'on' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
            <p>Arraste a pasta do dia aqui, ou</p>
            <div class="row c">
              <label class="btn">Escolher pasta<input type="file" class="hide" {...{ webkitdirectory: '' }} multiple onChange={(e) => take((e.target as HTMLInputElement).files ?? [])} /></label>
              <label class="btn">Escolher arquivos<input type="file" class="hide" multiple accept=".xlsx,.XLSX,.xlsm" onChange={(e) => take((e.target as HTMLInputElement).files ?? [])} /></label>
            </div>
          </div>
          <div class="row">
            <button type="button" class="primary" disabled={busy || nOk < NEED.length || !config.base.length} onClick={abrir}>Importar e executar</button>
          </div>
          <p class={`status ${err ? 'err' : ''}`} role="status" aria-live="polite">{status || (nOk && nOk < NEED.length ? `${nOk} de ${NEED.length} arquivos encontrados.` : nOk === NEED.length ? 'Todos os arquivos encontrados. Clique em Importar e executar.' : '')}</p>
          {log && <Inconsist log={log} />}
        </div>
        <div class="card">
          <label class="l">Arquivos da pasta do dia</label>
          <ul class="files">
            {NEED.map(([key, label]) => <li class={picked[key] ? 'ok' : 'miss'}><span class="k">{picked[key] ? '✓' : '·'}</span>{label}</li>)}
            {OPT.map(([key, label]) => <li class={picked[key] ? 'ok' : 'miss'}><span class="k">{picked[key] ? '✓' : '·'}</span>{label} <span class="note">(opcional, para a aderência)</span></li>)}
          </ul>
          <p class="note">A carga monta a base do dia (demanda, estoque, NIPs, ordens, consumo), guarda no banco e calcula a versão 1 com os cadastros atuais. Depois, ajuste parâmetros, perfis, DAF, ADU fixa ou a ficha dos itens, recalcule sobre a mesma base e salve novas versões. A versão final vira a rodada dos planejadores.</p>
          <p class="note">O log de inconsistências da carga fica salvo em Pendências, para os planejadores acompanharem.{shared ? '' : ' Sem banco compartilhado nesta visualização: tudo fica só nesta aba.'}</p>
          {!config.base.length && <p class="warn">Os perfis de buffer ainda não estão cadastrados: o cálculo não roda sem eles.</p>}
        </div>
      </section>

      {ask && <div class="impok askbar" role="alertdialog"><span>{ask.text}</span>
        <button type="button" class="primary" onClick={() => { const g = ask.go; setAsk(null); g(); }}>Confirmar</button>
        <button type="button" onClick={() => setAsk(null)}>Cancelar</button></div>}
      <section class="card proc">
        <div class="prochead">
          <h3 class="step">Processo</h3>
          <select aria-label="Processo" value={sel} onChange={(e) => setSel((e.target as HTMLSelectElement).value)}>
            {!procs.length && <option value="">nenhum</option>}
            {procs.map((p) => <option value={p.id}>{fd(p.hoje)} · {p.versoes.length} {p.versoes.length === 1 ? 'versão' : 'versões'} · {p.estado === 'final' ? `final: versão ${p.final}` : 'em elaboração'}</option>)}
          </select>
          {proc && <span class="note">Aberto por {name(proc.by)} em {fdt(proc.at)} · {nf0.format(proc.n)} itens na base{proc.estado === 'final' && proc.finalAt ? ` · final definida por ${name(proc.finalBy ?? '')} em ${fdt(proc.finalAt)}` : ''}</span>}
          {proc && <button type="button" class="ghost" disabled={busy} onClick={apagar}>Apagar processo</button>}
        </div>
        {!proc ? <p class="empty">Nenhum processo aberto. Importe a pasta do dia acima.</p> : <>
          <div class="row">
            <button type="button" disabled={busy} onClick={recalcular}>Recalcular com os parâmetros atuais</button>
            {trab && <>
              <input aria-label="Nome da versão" placeholder={`Versão ${Math.max(0, ...proc.versoes.map((v) => v.n)) + 1}`} value={nome} onInput={(e) => setNome((e.target as HTMLInputElement).value)} />
              <button type="button" class="primary" disabled={busy} onClick={salvar}>Salvar como versão</button>
              <button type="button" class="ghost" disabled={busy} onClick={() => setTrab(null)}>Descartar</button>
            </>}
          </div>
          {proc.log && <p class="note">Carga: {Object.entries(proc.log).map(([k, v]) => `${nf0.format(v)} ${k === 'status' ? 'fora por status' : k === 'semCadastro' ? 'sem cadastro SAP' : k === 'duplicado' ? 'duplicados' : k === 'demandaSemEstrutura' ? 'com demanda sem estrutura' : k === 'demandaSemCadastro' ? 'com demanda sem cadastro' : k === 'dltZero' ? 'com DLT zero' : k === 'semPerfil' ? 'sem perfil' : k}`).join(' · ')} (ver Pendências).</p>}
          {proc.calib && <Conferencia v={proc.calib} />}
          <div class="scroll"><table class="vert">
            <thead>
              <tr><th>Indicador</th>{cols.map((c) => <th class={`n ${c.final ? 'fin' : ''} ${c.n === TRAB ? 'trab' : ''} ${emCmp(c.n) ? 'cmp' : ''}`}>
                <div class="vn">{c.nome}</div>
                <div class="note">{c.final ? 'Final · ' : ''}{c.at ? `${name(c.by ?? '')}, ${fdt(c.at)}` : 'parâmetros atuais'}</div>
              </th>)}</tr>
            </thead>
            <tbody>
              {LINHAS.map(([l, f, t, z]) => {
                const v0 = cols.length ? f(cols[0].kpi) : 0;
                return <tr><td>{z && <i class={`dot ${z}`} />}{l}</td>{cols.map((c, i) => { const v = f(c.kpi), d = v - v0; return <td class="n">
                  <span title={t === 'brl' ? brl0.format(v) : undefined}>{fmt(v, t)}</span>
                  {i > 0 && Math.abs(d) > 1e-6 && <div class={`dv ${d > 0 ? 'up' : 'dn'}`}>{d > 0 ? '+' : '−'}{fmt(Math.abs(d), t)}</div>}
                </td>; })}</tr>;
              })}
              <tr class="acts"><td><span class="note">Diferenças em relação à primeira coluna.</span></td>{cols.map((c) => <td class="n">
                <label class="chk"><input type="checkbox" checked={emCmp(c.n)} onChange={() => toggleCmp(c.n)} />comparar</label>
                {c.n !== TRAB && !c.final && <button type="button" class="ghost sm" disabled={busy} onClick={() => finalizar(c.n)}>Definir como final</button>}
                {c.final && <b class="fin-t">Versão final</b>}
              </td>)}</tr>
            </tbody>
          </table></div>
          {cmp && cmp[0] !== cmp[1] && <Comparacao key={`${proc.id}|${cmp[0]}|${cmp[1]}`} proc={proc} a={cmp[0]} b={cmp[1]} trab={trab} loadVer={loadVer} />}
          {cmp && cmp[0] === cmp[1] && <p class="note">Marque outra coluna para comparar.</p>}
        </>}
      </section>
    </>
  );
}

/** Aviso da carga: planejadores com parâmetros que não servem ao consumo atual e itens que mudaram de classe. */
function Conferencia({ v }: { v: VerificaCal }) {
  const ruins = v.baixo + v.alto;
  return <div class={ruins ? 'callout' : 'note'}><span>
    <b>Parâmetros:</b> {ruins ? <>{nf0.format(ruins)} de {nf0.format(v.grupos)} combinações de planejador e ponto estão inadequadas ao consumo ({nf0.format(v.baixo)} protegem de menos, {nf0.format(v.alto)} guardam estoque além do necessário).</> : `nenhuma das ${nf0.format(v.grupos)} combinações de planejador e ponto pede troca de faixas.`}
    {v.item > 0 && ` ${nf0.format(v.item)} pedem revisão item a item.`}
    {v.mud && v.ref && ` Desde ${fd(v.ref)}, ${nf0.format(v.mud.subiram)} itens subiram e ${nf0.format(v.mud.desceram)} desceram de classe de variabilidade.`}
  </span> <a href="#calibracao">Abrir a Calibração</a></div>;
}

const PS = 100;
/** Comparação de duas versões: parâmetros que mudaram e itens com TOG, disparo ou zona diferentes. */
function Comparacao({ proc, a, b, trab, loadVer }: {
  proc: ProcMeta; a: number; b: number; trab: { rows: AppRow[]; params: VerParams } | null;
  loadVer: (p: ProcMeta, n: number) => Promise<{ params: VerParams; res: Res[] }>;
}) {
  const [d, setD] = useState<{ pa: VerParams; pb: VerParams; ra: Res[]; rb: Res[] } | null>(null);
  const [erro, setErro] = useState('');
  const [page, setPage] = useState(0);
  const [so, setSo] = useState<'tog' | 'disp' | 'zona'>('tog');
  useEffect(() => {
    const get = (n: number) => (n === TRAB ? Promise.resolve({ params: trab!.params, res: toRes(trab!.rows) }) : loadVer(proc, n));
    Promise.all([get(a), get(b)]).then(([x, y]) => setD({ pa: x.params, pb: y.params, ra: x.res, rb: y.res }), (e) => setErro(e.message));
  }, []);
  const nomeDe = (n: number) => (n === TRAB ? 'Trabalho' : proc.versoes.find((v) => v.n === n)?.nome ?? `Versão ${n}`);
  const linhas = useMemo(() => {
    if (!d) return [];
    const mb = new Map(d.rb.map((x) => [x[0], x]));
    const out: Array<{ m: string; x?: Res; y?: Res; dTog: number; dDisp: number; muda: boolean }> = [];
    const vistos = new Set<string>();
    for (const x of d.ra) {
      vistos.add(x[0]); const y = mb.get(x[0]);
      const pu = (y ?? x)[8] || x[8] || 0;
      const dTog = ((y?.[3] ?? 0) - x[3]) * pu, dDisp = ((y?.[4] ?? 0) - x[4]) * pu;
      out.push({ m: x[0], x, y, dTog, dDisp, muda: !y || Math.abs(y[3] - x[3]) > 0.005 || y[4] !== x[4] || y[5] !== x[5] });
    }
    for (const y of d.rb) if (!vistos.has(y[0])) out.push({ m: y[0], y, dTog: y[3] * (y[8] || 0), dDisp: y[4] * (y[8] || 0), muda: true });
    const f = out.filter((l) => l.muda && (so === 'tog' ? true : so === 'disp' ? (l.x?.[4] ?? 0) !== (l.y?.[4] ?? 0) : (l.x?.[5] ?? -1) !== (l.y?.[5] ?? -1)));
    return f.sort((p, q) => Math.abs(so === 'disp' ? q.dDisp : q.dTog) - Math.abs(so === 'disp' ? p.dDisp : p.dTog));
  }, [d, so]);
  if (erro) return <p class="warn">Não foi possível comparar: {erro}</p>;
  if (!d) return <p class="note" role="status">Carregando as versões…</p>;
  const mudou = difParams(d.pa, d.pb);
  const pages = Math.max(1, Math.ceil(linhas.length / PS)); const pg = Math.min(page, pages - 1);
  const zn = (r?: Res) => (r ? ZL[zonaRes(r)] ?? '·' : 'fora');
  const q = (v?: number) => (v == null ? '·' : nf0.format(v));
  const money = (v: number) => (Math.abs(v) < 0.5 ? '·' : `${v > 0 ? '+' : '−'}${brlC.format(Math.abs(v))}`);
  return (
    <div class="cmpbox">
      <h4>{nomeDe(a)} × {nomeDe(b)}</h4>
      <p class="note">{mudou.length ? <>Parâmetros que mudaram: <b>{mudou.join('; ')}</b>.</> : 'Os mesmos parâmetros nas duas versões.'}</p>
      <div class="row">
        <span class="note">Itens com diferença:</span>
        {([['tog', 'qualquer mudança'], ['disp', 'no disparo'], ['zona', 'na zona']] as const).map(([k, l]) => <button type="button" class={`chip ${so === k ? 'on' : ''}`} aria-pressed={so === k} onClick={() => { setSo(k); setPage(0); }}>{l}</button>)}
        <b>{nf0.format(linhas.length)}</b>
      </div>
      <div class="scroll"><table class="cmpt">
        <thead><tr><th>Item</th><th class="n">TOG {nomeDe(a)}</th><th class="n">TOG {nomeDe(b)}</th><th class="n">Δ TOG (R$)</th><th class="n">Disparo {nomeDe(a)}</th><th class="n">Disparo {nomeDe(b)}</th><th class="n">Δ disparo (R$)</th><th>Zona</th><th class="n">ADU</th><th class="n">DLT</th></tr></thead>
        <tbody>
          {linhas.slice(pg * PS, pg * PS + PS).map((l) => <tr>
            <td>{cod(l.m)}</td><td class="n">{q(l.x?.[3])}</td><td class="n">{q(l.y?.[3])}</td><td class="n"><b>{money(l.dTog)}</b></td>
            <td class="n">{q(l.x?.[4])}</td><td class="n">{q(l.y?.[4])}</td><td class="n">{money(l.dDisp)}</td>
            <td>{zn(l.x) === zn(l.y) ? zn(l.x) : `${zn(l.x)} → ${zn(l.y)}`}</td>
            <td class="n">{l.x?.[6] === l.y?.[6] ? q(l.x?.[6]) : `${q(l.x?.[6])} → ${q(l.y?.[6])}`}</td>
            <td class="n">{l.x?.[9] === l.y?.[9] ? q(l.x?.[9]) : `${q(l.x?.[9])} → ${q(l.y?.[9])}`}</td>
          </tr>)}
          {!linhas.length && <tr><td colSpan={10} class="empty">Nenhum item com diferença.</td></tr>}
        </tbody>
      </table></div>
      <Pager page={pg} pages={pages} total={linhas.length} setPage={setPage} />
    </div>
  );
}

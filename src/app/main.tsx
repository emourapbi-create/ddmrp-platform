import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ajToEngine, cargaAprovadas, emptyConfig, limiteDias, kpis, planejadoresDo, type AppRow, type Config, type Decision, type ItemEdit, type RunMeta } from './model';
import { DbStore, MemoryStore, type Store } from './store';
import type { Ctx } from './ui/ctx';
import { ExportaSap } from './ui/carga';
import { Cadastros } from './ui/cadastros';
import { Analises } from './ui/analises';
import { Aderencia } from './ui/aderencia';
import { ItemDrawer } from './ui/item';
import { fd, nf0 } from './ui/parts';
import { Historico, Planejamento } from './ui/views';
import { Disparos } from './ui/disparos';
import { Daf } from './ui/daf';
import { Calibracao } from './ui/calibra';
import { ComposicaoVerde } from './ui/verde';
import { Execucao } from './ui/execucao';
import { Processo, type Motor } from './ui/processo';
import { Pendencias } from './ui/pendencias';
import { Assistente } from './ui/assistente';
import { ajDaVersao } from './proc';
import { setPreset } from './ui/parts';

declare global { interface Window { claude?: { use: (n: string) => Promise<any> } } }

type Tab = 'assistente' | 'pendencias' | 'daf' | 'disparos' | 'planejamento' | 'verde' | 'calibracao' | 'execucao' | 'aderencia' | 'analises' | 'carga' | 'exportacao' | 'historico' | 'cadastros';
/** Processos (botões principais) e suas telas, na ordem do fluxo. A primeira tela listada em `inicio` abre ao clicar no processo. */
const PROC: Array<{ id: string; nome: string; inicio: Tab; telas: Array<[Tab, string]> }> = [
  { id: 'plan', nome: 'Planejamento', inicio: 'disparos', telas: [['carga', 'Processo e carga'], ['pendencias', 'Pendências'], ['daf', 'Ajustes de ADU'], ['disparos', 'Disparos'], ['planejamento', 'Planejamento'], ['verde', 'Composição do verde'], ['calibracao', 'Calibração'], ['aderencia', 'Aderência'], ['exportacao', 'Exportação de dados']] },
  { id: 'exec', nome: 'Execução', inicio: 'execucao', telas: [['execucao', 'Execução']] },
  { id: 'ana', nome: 'Análise', inicio: 'analises', telas: [['analises', 'Análise']] },
  { id: 'chat', nome: 'Assistente', inicio: 'assistente', telas: [['assistente', 'Assistente']] },
  { id: 'gov', nome: 'Governança', inicio: 'cadastros', telas: [['cadastros', 'Cadastros'], ['historico', 'Histórico']] },
];
const TABS: Array<[Tab, string]> = PROC.flatMap((p) => p.telas);
const SO_PCP = new Set<Tab>(['carga', 'exportacao']);
const tabFromHash = (): Tab => (TABS.find(([t]) => location.hash === '#' + t)?.[0] ?? 'disparos');

/* Worker do motor, criado a partir do código embutido na página. */
let worker: Worker | null = null;
function callWorker(msg: any, transfer: Transferable[] = [], onProgress?: (s: string) => void): Promise<any> {
  if (!worker) {
    const src = document.getElementById('wsrc')!.textContent!;
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  }
  const w = worker;
  return new Promise((res, rej) => {
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') onProgress?.(m.text);
      else if (m.type === 'error') rej(new Error(m.text));
      else res(m);
    };
    w.onerror = (e) => rej(new Error(e.message || 'falha no cálculo'));
    w.postMessage(msg, transfer);
  });
}

function App() {
  const [tab, setTab] = useState<Tab>(tabFromHash());
  const [store, setStore] = useState<Store | null>(null);
  const [connecting, setConnecting] = useState(true);
  const [me, setMe] = useState('local');
  const [canPublish, setCanPublish] = useState(true);
  const [canDecide, setCanDecide] = useState(true);
  const [runs, setRuns] = useState<RunMeta[]>([]);
  const [runId, setRunId] = useState('');
  const [rows, setRows] = useState<AppRow[]>([]);
  const [loading, setLoading] = useState('');
  const [rev, setRev] = useState(0);
  const [decisions, setDecisions] = useState<Map<string, Decision>>(new Map());
  const [openM, setOpenM] = useState('');
  const [notice, setNotice] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});
  const [config, setConfig] = useState<Config>(emptyConfig());
  const [items, setItems] = useState<Map<string, ItemEdit>>(new Map());
  const caps = useRef<{ user: any; dl: any }>({ user: null, dl: null });

  useEffect(() => {
    const h = () => setTab(tabFromHash());
    addEventListener('hashchange', h);
    return () => removeEventListener('hashchange', h);
  }, []);
  const go = (t: Tab) => { location.hash = t; setTab(t); };

  // Conecta ao banco do artefato; sem ele, a aplicação roda só nesta aba.
  useEffect(() => {
    const c = window.claude;
    if (!c?.use) { setStore(new MemoryStore()); setConnecting(false); return; }
    let settled = false;
    const t = setTimeout(() => { if (!settled) { setStore((s) => s ?? new MemoryStore()); setConnecting(false); } }, 15000);
    c.use('downloads').then((d) => { caps.current.dl = d; }, () => {});
    (async () => {
      const [db, user] = await Promise.all([c.use('db').catch(() => null), c.use('user').catch(() => null)]);
      settled = true; clearTimeout(t);
      caps.current.user = user;
      if (user) {
        setMe((await user.id().catch(() => null)) ?? 'local');
        setCanPublish(!!(await user.canEdit().catch(() => false)));
        setCanDecide((await user.can('data.write').catch(() => null)) !== false);
      }
      if (db) setStore((s) => (!s || !(s as any).dirty ? new DbStore(db) : s));
      else setStore((s) => s ?? new MemoryStore());
      setConnecting(false);
    })();
    return () => clearTimeout(t);
  }, []);

  const refreshRuns = async (s: Store, pick?: string) => {
    const list = await s.listRuns();
    setRuns(list);
    setRunId((cur) => pick ?? (list.some((r) => r.id === cur) ? cur : list[0]?.id ?? ''));
    return list;
  };
  useEffect(() => {
    if (!store) return;
    refreshRuns(store).catch((e) => setNotice('Não foi possível ler as rodadas: ' + e.message));
    const u1 = store.watchConfig(setConfig, (m) => setNotice('Cadastros: ' + m));
    const u2 = store.watchItems(setItems, (m) => setNotice('Itens: ' + m));
    return () => { u1(); u2(); };
  }, [store]);

  // Carrega a rodada escolhida e assina as decisões dela.
  useEffect(() => {
    if (!store || !runId) { setRows([]); setDecisions(new Map()); return; }
    let on = true;
    setLoading('Carregando rodada…');
    store.loadRun(runId, (d, t) => on && setLoading(`Carregando rodada… ${d} de ${t}`))
      .then((r) => { if (on) { setRows(r); setLoading(''); } }, (e) => on && setLoading('Erro ao carregar: ' + e.message));
    const un = store.watchDecisions(runId, (d) => on && setDecisions(d), (m) => on && setNotice(m));
    return () => { on = false; un(); };
  }, [store, runId, rev]);

  // Nomes de quem decidiu ou publicou (resolvidos a cada vez; o banco guarda só ids).
  useEffect(() => {
    const u = caps.current.user;
    const ids = [...new Set([...[...decisions.values()].map((d) => d.by), ...runs.map((r) => r.by), ...[...items.values()].map((e) => e.by), ...config.grupos.flatMap((g) => g.usuarios)])].filter((x) => x && x !== 'local' && !(x in names));
    if (!u || !ids.length) return;
    u.profiles(ids).then((ps: Record<string, { name?: string }>) => {
      setNames((n) => ({ ...n, ...Object.fromEntries(ids.map((id) => [id, ps?.[id]?.name || ''])) }));
    }, () => {});
  }, [decisions, runs, items, config]);
  const name = (id: string) => (id === me ? 'você' : names[id] || (id === 'local' ? 'você' : 'alguém da equipe'));

  const motor: Motor = {
    prepare: async (procId, hoje, files, onStep) => {
      onStep('Carregando arquivos');
      const bufs: Record<string, ArrayBuffer> = {};
      for (const [k, f] of Object.entries(files)) bufs[k] = await f.arrayBuffer();
      const aj = await store!.loadAjustes();
      const tl = await store!.loadTerc();
      const m = await callWorker({ type: 'prepare', procId, hoje, files: bufs, terc: tl.codes, ajustes: aj.rows.map(ajToEngine) }, Object.values(bufs), onStep);
      return { base: m.base, n: m.n, log: m.log };
    },
    compute: async (procId, hoje, base, p, aj, onStep) => {
      const master = { base: p.cfg.base, matriz: p.cfg.matriz, itens: p.itens.map(({ m, by: _b, at: _a, ...x }) => [m, x]) };
      const m = await callWorker({ type: 'compute', procId, hoje, base, master, daf: p.cfg.daf, adufixa: p.cfg.adufixa, calendario: p.cfg.calendario,
        ajustes: aj.map(ajToEngine), custo: aj.filter((a) => (a.pu ?? 0) > 0).map((a) => [a.m, a.pu]) }, [], onStep);
      return { rows: m.rows as AppRow[], semPerfil: m.semPerfil };
    },
  };
  void ajDaVersao;
  const publish = async (hoje: string, r: AppRow[], onStep: (s: string) => void) => {
    if (!store) return;
    const meta: RunMeta = { id: hoje, hoje, createdAt: new Date().toISOString(), by: me, n: r.length, chunks: 0, kpi: kpis(r) };
    await store.publishRun(meta, r, (d, t) => onStep(`Publicando ${d} de ${t}…`));
    (store as any).dirty = true;
    await refreshRuns(store, hoje);
    setRev((x) => x + 1);
    go('disparos');
  };
  const remove = async (id: string) => { if (store) { await store.deleteRun(id); await refreshRuns(store); } };

  const download = async (kind: 'txt' | 'xlsx') => {
    const dl = caps.current.dl;
    if (!dl) { setNotice('Downloads indisponíveis nesta visualização. Abra a aplicação no claude.ai para baixar arquivos.'); return; }
    const stamp = runId.split('-').reverse().join('.');
    let file: { filename: string; data: string | ArrayBuffer };
    if (kind === 'txt') {
      const { txt, linhas } = cargaAprovadas(rows, decisions);
      if (!linhas) { setNotice('Nenhuma ordem aprovada ou ajustada nesta rodada ainda.'); return; }
      file = { filename: `CARGA_SAP_DDMRP_${stamp}.txt`, data: txt };
    } else {
      setNotice('Gerando Excel…');
      const m = await callWorker({ type: 'xlsx', name: `DDMRP_${stamp}.xlsx`, rows, decisions: [...decisions.values()], names: Object.fromEntries([...decisions.values()].map((d) => [d.by, name(d.by)])) });
      file = { filename: m.name, data: m.data };
    }
    try { await dl.save(file); setNotice(`${file.filename} salvo.`); }
    catch (e: any) { setNotice(e?.code === 'declined' ? 'Download cancelado.' : 'Não foi possível salvar: ' + (e?.message ?? e)); }
  };

  const exportar = async (filename: string, data: Record<string, unknown>[]) => {
    const dl = caps.current.dl;
    if (!dl) { setNotice('Downloads indisponíveis nesta visualização. Abra a aplicação no claude.ai para baixar arquivos.'); return; }
    const m = await callWorker({ type: 'sheet', name: filename, rows: data, sheet: 'Análise' });
    try { await dl.save({ filename: m.name, data: m.data }); setNotice(`${m.name} salvo.`); }
    catch (e: any) { setNotice(e?.code === 'declined' ? 'Download cancelado.' : 'Não foi possível salvar: ' + (e?.message ?? e)); }
  };

  const sap = useMemo(() => {
    if (!runId || !rows.length) return null;
    const c = { aprovadas: 0, ajustadas: 0, pendentes: 0, recusadas: 0 };
    for (const r of rows) {
      if (!(r.sug > 0)) continue;
      const d = decisions.get(r.m);
      if (!d) c.pendentes++; else if (d.st === 'aprovada') c.aprovadas++; else if (d.st === 'ajustada') c.ajustadas++; else c.recusadas++;
    }
    return { run: runId, ...c, exportar: () => download('txt'), aviso: notice };
  }, [runId, rows, decisions, notice]);

  const meus = useMemo(() => planejadoresDo(me, config.grupos), [me, config.grupos]);
  const ctx: Ctx = {
    config, items, meus,
    limite: (r) => limiteDias(config.limites, r.u, r.t),
    canEditItem: (r) => canDecide && (canPublish || !config.grupos.length || meus.has(r.pl)),
    saveItem: (e) => store!.setItem(e), clearItem: (m) => store!.clearItem(m),
    saveConfig: (k, rows) => store!.saveConfig(k, rows),
    lerAjustes: async (fs, materiais, onStep) => {
      const m = await callWorker({ type: 'ajustes', ajustes: fs.ajustes ? await fs.ajustes.arrayBuffer() : undefined, custo: fs.custo ? await fs.custo.arrayBuffer() : undefined, materiais }, [], onStep);
      return { rows: m.rows, custo: m.custo };
    },
    lerTerc: async (f) => (await callWorker({ type: 'terc', file: await f.arrayBuffer() })).codes as string[],
    lerCalendario: async (f) => (await callWorker({ type: 'calendario', file: await f.arrayBuffer() })).rows,
    lerDaf: async (f) => (await callWorker({ type: 'daf', file: await f.arrayBuffer() })).rows,
    searchUsers: async (q) => {
      const u = caps.current.user;
      if (!u?.search) return [];
      const hits = await u.search(q);
      return (hits ?? []).map((h: any) => ({ id: h.id, name: h.name || '' }));
    },
    store: store!, runs, runId, rows, decisions, me, canDecide, canPublish, name, notice, download,
    decide: async (d) => { await store!.setDecision(runId, d); (store as any).dirty = true; },
    undecide: async (m) => { await store!.clearDecision(runId, m); },
    open: setOpenM,
    nav: (t, p) => { setPreset(p); go(t); window.scrollTo(0, 0); },
  };
  /** Lista de materiais para o autocompletar das buscas (script à parte no app.html). */
  (window as any).__ddmrpMats = rows;
  const openRow = useMemo(() => rows.find((r) => r.m === openM), [rows, openM]);
  const cur = runs.find((r) => r.id === runId);
  const procAtual = PROC.find((p) => p.telas.some(([t]) => t === tab)) ?? PROC[0];
  const telas = procAtual.telas.filter(([t]) => !SO_PCP.has(t) || canPublish);

  return (
    <>
      <header class="top">
        <div class="brand">
          <h1>DDMRP</h1>
          <span class="note">{connecting ? 'Conectando…' : store?.shared ? 'Equipe' : 'Só nesta aba'}</span>
        </div>
        <nav class="procs" aria-label="Processos">
          {PROC.map((p) => <button type="button" class={p === procAtual ? 'on' : ''} aria-current={p === procAtual ? 'true' : undefined} onClick={() => go(p.inicio)}>{p.nome}</button>)}
        </nav>
        <div class="runsel">
          <label class="l" for="run">Rodada</label>
          <select id="run" value={runId} onChange={(e) => setRunId((e.target as HTMLSelectElement).value)} disabled={!runs.length}>
            {!runs.length && <option value="">nenhuma</option>}
            {runs.map((r) => <option value={r.id}>{fd(r.hoje)} · {nf0.format(r.kpi.ordens)} ordens</option>)}
          </select>
        </div>
      </header>
      {telas.length > 1 && (
        <nav class="telas" aria-label={`Telas de ${procAtual.nome}`}>
          {telas.map(([t, l]) => <a href={'#' + t} class={tab === t ? 'on' : ''} aria-current={tab === t ? 'page' : undefined} onClick={(e) => { e.preventDefault(); go(t); }}>{l}</a>)}
        </nav>
      )}
      <main class="band">
        {connecting && !store ? <p class="empty">Conectando ao banco da aplicação…</p>
          : tab === 'carga' ? <Processo store={store!} config={config} items={items} me={me} name={name} motor={motor} publish={publish} shared={!!store?.shared} />
          : tab === 'exportacao' ? (sap ? <ExportaSap sap={sap} /> : <p class="empty">Nenhuma rodada publicada ainda. Faça a carga de dados primeiro.</p>)
          : tab === 'cadastros' ? <Cadastros ctx={ctx} />
          : tab === 'historico' ? <Historico ctx={ctx} select={(id) => { setRunId(id); go('planejamento'); }} remove={remove} />
          : tab === 'pendencias' ? <Pendencias ctx={ctx} />
          : tab === 'daf' && !runId ? <Daf ctx={ctx} />
          : tab === 'calibracao' && !loading ? <Calibracao ctx={ctx} />
          : !runId ? (
            <div class="empty">
              <p>Nenhuma rodada publicada ainda.</p>
              {canPublish ? <button type="button" class="primary" onClick={() => go('carga')}>Abrir o processo do dia</button> : <p class="note">Assim que o PCP publicar a carga do dia, as ordens aparecem aqui.</p>}
            </div>
          )
          : loading ? <p class="empty" role="status">{loading}</p>
          : (
            <>
              {cur && runs[0] && cur.id !== runs[0].id && <p class="warn">Você está vendo a rodada de {fd(cur.hoje)}, não a mais recente ({fd(runs[0].hoje)}).</p>}
              {tab === 'assistente' ? <Assistente ctx={ctx} /> : tab === 'execucao' ? <Execucao ctx={ctx} /> : tab === 'analises' ? <Analises ctx={ctx} exportar={exportar} /> : tab === 'aderencia' ? <Aderencia ctx={ctx} exportar={exportar} /> : tab === 'disparos' ? <Disparos ctx={ctx} /> : tab === 'daf' ? <Daf ctx={ctx} /> : tab === 'verde' ? <ComposicaoVerde ctx={ctx} /> : <Planejamento ctx={ctx} />}
            </>
          )}
      </main>
      {openRow && <ItemDrawer r={openRow} ctx={ctx} onClose={() => setOpenM('')} />}
    </>
  );
}

const root = document.getElementById('app')!;
root.textContent = '';
render(<App />, root);

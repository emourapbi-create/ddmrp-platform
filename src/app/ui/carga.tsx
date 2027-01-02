import { useState } from 'preact/hooks';
import { kpis, type AppRow, type RunMeta } from '../model';
import { ZL, ZONES, cod, fd, nf0, today } from './parts';
import { TIPOS_INC, type Inconsistencia } from '../../pipeline/regras';

export const NEED: Array<[string, string]> = [
  ['cadastro', 'cadastro.xlsx'], ['demanda', 'demanda.xlsx'], ['estrutura', 'estrutura.xlsx'], ['estoque', 'estoque.xlsx'],
  ['kanban', 'kanban lift.xlsx'], ['nips', 'nips.xlsx'], ['consumo', 'consumo.xlsx'],
];
/** Opcionais: sem eles o cálculo roda, mas as análises em valor ficam zeradas. */
export const OPT: Array<[string, string]> = [['ops', 'ops.xlsx'], ['ocs', 'ocs.xlsx']];

/** Tela de carga do dia: lê a pasta, calcula no navegador e publica para a equipe. */
export interface SapResumo { run: string; aprovadas: number; ajustadas: number; pendentes: number; recusadas: number; exportar: () => Promise<void>; aviso?: string }

export function Carga({ shared, runs, compute, publish, temPerfis, log = [] }: {
  shared: boolean; runs: RunMeta[]; temPerfis: boolean; log?: Inconsistencia[];
  compute: (hoje: string, files: Record<string, File>, onStep: (s: string) => void) => Promise<AppRow[]>;
  publish: (hoje: string, rows: AppRow[], onStep: (s: string) => void) => Promise<void>;
}) {
  const [hoje, setHoje] = useState(today());
  const [picked, setPicked] = useState<Record<string, File>>({});
  const [status, setStatus] = useState(''); const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<AppRow[] | null>(null);
  const [over, setOver] = useState(false);

  const take = (list: Iterable<File>) => {
    const p = { ...picked };
    for (const f of list) {
      const n = f.name.toLowerCase();
      if (n.startsWith('~$')) continue;
      for (const [k, label] of [...NEED, ...OPT]) if (n === label) p[k] = f;
    }
    setPicked(p); setRows(null);
  };
  const need = NEED;
  const n = need.filter(([k]) => picked[k]).length;
  const say = (s: string, e = false) => { setStatus(s); setErr(e); };

  const onDrop = async (e: DragEvent) => {
    e.preventDefault(); setOver(false);
    const out: File[] = [];
    const walk = async (en: any): Promise<void> => {
      if (!en) return;
      if (en.isFile) out.push(await new Promise<File>((r, j) => en.file(r, j)));
      else if (en.isDirectory) {
        const rd = en.createReader(); let b: any[];
        do { b = await new Promise<any[]>((r, j) => rd.readEntries(r, j)); for (const c of b) await walk(c); } while (b.length);
      }
    };
    const items = [...(e.dataTransfer?.items ?? [])].map((i) => (i as any).webkitGetAsEntry?.());
    if (items.some(Boolean)) for (const it of items) await walk(it); else out.push(...(e.dataTransfer?.files ?? []));
    take(out);
  };

  const calc = async () => {
    setBusy(true); setRows(null); const t0 = performance.now();
    try {
      const r = await compute(hoje, picked, (s) => say(s + '…'));
      setRows(r); say(`${nf0.format(r.length)} itens calculados em ${((performance.now() - t0) / 1000).toFixed(0)} s. Confira e publique.`);
    } catch (e: any) { say('Erro: ' + e.message, true); } finally { setBusy(false); }
  };
  const pub = async () => {
    if (!rows) return;
    setBusy(true);
    try { await publish(hoje, rows, (s) => say(s)); setRows(null); say(''); } catch (e: any) { say('Não foi possível publicar: ' + e.message, true); } finally { setBusy(false); }
  };
  const k = rows && kpis(rows);
  const exists = runs.some((r) => r.id === hoje);

  return (
    <>
    <section class="setup">
      <div class="card">
        <h3 class="step">Importar e confirmar a carga do dia</h3>
        <label class="l" for="ch">Data de referência</label>
        <input type="date" id="ch" value={hoje} onInput={(e) => { setHoje((e.target as HTMLInputElement).value); setRows(null); }} />
        <div class={`drop ${over ? 'on' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
          <p>Arraste a pasta do dia aqui, ou</p>
          <div class="row c">
            <label class="btn">Escolher pasta<input type="file" class="hide" {...{ webkitdirectory: '' }} multiple onChange={(e) => take((e.target as HTMLInputElement).files ?? [])} /></label>
            <label class="btn">Escolher arquivos<input type="file" class="hide" multiple accept=".xlsx,.XLSX,.xlsm" onChange={(e) => take((e.target as HTMLInputElement).files ?? [])} /></label>
          </div>
        </div>
        <div class="row">
          <button type="button" class="primary" disabled={busy || n < need.length || !temPerfis} onClick={calc}>Calcular</button>
          {rows && <button type="button" class="primary" disabled={busy} onClick={pub}>{shared ? 'Publicar para a equipe' : 'Abrir no planejamento'}</button>}
        </div>
        <p class={`status ${err ? 'err' : ''}`} role="status" aria-live="polite">
          {status || (n && n < need.length ? `${n} de ${NEED.length} arquivos encontrados.` : n === need.length ? 'Todos os arquivos encontrados. Clique em Calcular.' : '')}
        </p>
        {rows && exists && <p class="warn">Já existe uma rodada de {fd(hoje)}. Publicar substitui os números; as decisões tomadas ficam e são marcadas se a sugestão mudar.</p>}
        {k && (
          <ul class="mini">
            {ZONES.map((z) => <li><span class={`dot z-${z}`} />{ZL[z]} <b>{nf0.format(k[z])}</b></li>)}
            <li>Ordens sugeridas <b>{nf0.format(k.ordens)}</b></li>
          </ul>
        )}
        {rows && <Inconsist log={log} />}
      </div>
      <div class="card">
        <label class="l">Arquivos da pasta do dia</label>
        <ul class="files">
          {need.map(([key, label]) => <li class={picked[key] ? 'ok' : 'miss'}><span class="k">{picked[key] ? '✓' : '·'}</span>{label}</li>)}
          {OPT.map(([key, label]) => <li class={picked[key] ? 'ok' : 'miss'}><span class="k">{picked[key] ? '✓' : '·'}</span>{label} <span class="note">(opcional, {key === 'custo' ? 'para as análises em valor' : 'para a aderência'})</span></li>)}
        </ul>
        <p class="note">Os arquivos são lidos só neste navegador. {shared ? 'Ao publicar, vão para o banco da aplicação apenas os resultados por item (buffer, posição, sugestão e demanda do horizonte), não os relatórios.' : 'Sem banco compartilhado nesta visualização: o resultado fica só nesta aba.'}</p>
        <p class="note">Perfis de buffer e parâmetros alterados dos itens vêm dos Cadastros da aplicação.</p>
        {!temPerfis && <p class="warn">Os perfis de buffer ainda não estão cadastrados: o cálculo não roda sem eles.</p>}
        <p class="note">Regras do piloto: ADU pela carteira mais a explosão da estrutura, na janela e no tipo de dia de cada item. Variabilidade pelo consumo real dos últimos 90 dias (desvio ÷ média); com menos dias de consumo que o mínimo do planejador (padrão 30%), junta a demanda futura; sem consumo no período, usa só a carteira. Fluxo líquido igual a estoque (livre mais qualidade, menos kanban Lift) mais NIPs. Sem picos, sem reservas, sem itens PMP. Só materiais com status 02, 03, 06, 07, 08, 10 ou 23; cadastro duplicado fica com a linha de maior validade; terceirizado = filho imediato na lista de terceirizados.</p>
      </div>
    </section>
    </>
  );
}

/** Passo final: exporta para o SAP todas as ordens aprovadas ou ajustadas pelos planejadores na rodada. */
export function ExportaSap({ sap }: { sap: SapResumo | null }) {
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  if (!sap) return null;
  const n = sap.aprovadas + sap.ajustadas;
  const go = async () => { setBusy(true); setMsg(''); try { await sap.exportar(); } catch (e: any) { setMsg(e.message); } finally { setBusy(false); } };
  return (
    <section class="card sapcard">
      <h3 class="step">Exportar a carga para o SAP</h3>
      <p class="note">Rodada de <b>{fd(sap.run)}</b>. Vão para o arquivo todas as ordens aprovadas ou ajustadas pelos planejadores; pendentes e recusadas ficam de fora.</p>
      <ul class="mini">
        <li><span class="dot st-bg-aprovada" />Aprovadas <b>{nf0.format(sap.aprovadas)}</b></li>
        <li><span class="dot st-bg-ajustada" />Ajustadas <b>{nf0.format(sap.ajustadas)}</b></li>
        <li><span class="dot st-bg-pendente" />Pendentes <b>{nf0.format(sap.pendentes)}</b></li>
        <li><span class="dot st-bg-recusada" />Recusadas <b>{nf0.format(sap.recusadas)}</b></li>
      </ul>
      <div class="row">
        <button type="button" class="primary" disabled={busy || !n} onClick={go}>Exportar carga SAP ({nf0.format(n)} {n === 1 ? 'ordem' : 'ordens'})</button>
        <span class="note" role="status">{msg || sap.aviso || (!n ? 'Nenhuma ordem aprovada ainda nesta rodada.' : '')}</span>
      </div>
    </section>
  );
}

/** Log de inconsistências da carga (regras V3): o que ficou fora do cálculo e o que merece conferência. */
export function Inconsist({ log }: { log: Inconsistencia[] }) {
  const [open, setOpen] = useState('');
  const by = new Map<string, Inconsistencia[]>();
  for (const x of log) (by.get(x.tipo) ?? by.set(x.tipo, []).get(x.tipo)!).push(x);
  if (!log.length) return <p class="note">Nenhuma inconsistência na carga.</p>;
  return (
    <div class="incs">
      <h4>Inconsistências da carga</h4>
      <ul>
        {Object.keys(TIPOS_INC).filter((k) => by.has(k)).map((k) => {
          const l = by.get(k)!; const on = open === k;
          return <li>
            <button type="button" class="link" aria-expanded={on} onClick={() => setOpen(on ? '' : k)}><b>{nf0.format(l.length)}</b> {TIPOS_INC[k]}</button>
            {on && <p class="note incl">{l.slice(0, 300).map((x) => `${cod(x.material)}${x.detalhe ? ` (${x.detalhe})` : ''}`).join(', ')}{l.length > 300 ? ` e mais ${nf0.format(l.length - 300)}` : ''}.</p>}
          </li>;
        })}
      </ul>
    </div>
  );
}

/**
 * Armazenamento da aplicação. A interface não sabe onde os dados ficam:
 *  - DbStore: banco compartilhado do artefato (piloto na Bruning);
 *  - MemoryStore: só nesta aba (sem banco, ou para testes).
 * Depois, um ApiStore falará com o servidor próprio da plataforma sem mudar as telas.
 *
 * Layout no banco:
 *  runs/{dia}                 resumo da rodada (RunMeta), gravado por último
 *  runs/{dia}/chunks/{n}      { rows: AppRow[] }
 *  dec/{dia}/items/{material} Decision
 *  cfg/perfis | cfg/matriz | cfg/grupos | cfg/limites | cfg/daf   { rows: [...] }  cadastros (só editores gravam)
 *  itens/{material}           ItemEdit: parâmetros alterados do item (colaboradores gravam)
 *  hist/{dia}                 Snapshot: fotografia agregada da rodada (visão histórica)
 */
const CFG: Array<keyof Config> = ['base', 'matriz', 'grupos', 'limites', 'daf', 'calendario', 'adufixa'];
const cfgDoc = (k: keyof Config) => `cfg/${k === 'base' ? 'perfis' : k}`;
import { chunkRows, snapshot, docId, emptyConfig, type AppRow, type Config, type Decision, type ItemEdit, type RunMeta, type Snapshot, ajPack, ajUnpack, type AjusteCad, type AjustesMeta } from './model';

export interface Store {
  readonly shared: boolean;
  listRuns(limit?: number): Promise<RunMeta[]>;
  loadRun(id: string, onProgress?: (done: number, total: number) => void): Promise<AppRow[]>;
  publishRun(meta: RunMeta, rows: AppRow[], onProgress?: (done: number, total: number) => void): Promise<void>;
  deleteRun(id: string): Promise<void>;
  /** Assina as decisões da rodada; devolve a função para cancelar. */
  watchDecisions(runId: string, cb: (d: Map<string, Decision>) => void, err?: (msg: string) => void): () => void;
  setDecision(runId: string, d: Decision): Promise<void>;
  clearDecision(runId: string, material: string): Promise<void>;
  /** Decisões de um item nas rodadas indicadas (ficha do item). */
  itemHistory(material: string, runIds: string[]): Promise<Array<{ run: string; d: Decision }>>;
  watchConfig(cb: (c: Config) => void, err?: (msg: string) => void): () => void;
  saveConfig<K extends keyof Config>(k: K, rows: Config[K]): Promise<void>;
  watchItems(cb: (m: Map<string, ItemEdit>) => void, err?: (msg: string) => void): () => void;
  setItem(e: ItemEdit): Promise<void>;
  clearItem(material: string): Promise<void>;
  /** Fotografias diárias, da mais antiga para a mais recente. */
  listHist(): Promise<Snapshot[]>;
  /** Cadastro de parâmetros dos itens (antigo ajustes.xlsx), em blocos em cfg/aj-N; resumo em cfg/ajustes. */
  loadAjustes(): Promise<{ meta: AjustesMeta | null; rows: AjusteCad[] }>;
  saveAjustes(rows: AjusteCad[], by: string, onProgress?: (d: number, t: number) => void): Promise<void>;
  /** Lista de terceirizados (tercerizados.xlsx): códigos, em blocos (cfg/tercl + cfg/tl-N). */
  loadTerc(): Promise<{ meta: AjustesMeta | null; codes: string[] }>;
  saveTerc(codes: string[], by: string): Promise<void>;
}

/* ---------------- banco do artefato ---------------- */

type Db = any;
const msg = (e: any) => (e?.code === 'quota_exceeded' ? 'O banco está cheio: apague rodadas antigas no Histórico.'
  : e?.code === 'invalid_argument' ? 'Você não tem permissão para gravar aqui.' : e?.message ?? String(e));

async function retry<T = any>(f: () => Promise<T>): Promise<T> {
  try { return await f(); } catch (e: any) {
    if (e?.code !== 'unavailable') throw e;
    await new Promise((r) => setTimeout(r, 400 + Math.random() * 800));
    return f();
  }
}

export class DbStore implements Store {
  readonly shared = true;
  constructor(private db: Db) {}

  async listRuns(limit = 60): Promise<RunMeta[]> {
    const s = await retry<any>(() => this.db.collection('runs').orderBy('hoje', 'desc').limit(limit).get());
    return s.docs.map((d: any) => d.data() as RunMeta);
  }

  async loadRun(id: string, onProgress?: (d: number, t: number) => void): Promise<AppRow[]> {
    const meta = await retry<any>(() => this.db.doc(`runs/${id}`).get());
    if (!meta.exists) return [];
    const n = (meta.data() as RunMeta).chunks;
    let done = 0;
    const parts = await Promise.all(Array.from({ length: n }, (_, i) =>
      retry(() => this.db.doc(`runs/${id}/chunks/${i}`).get()).then((s: any) => { onProgress?.(++done, n); return (s.data()?.rows ?? []) as AppRow[]; })));
    return parts.flat();
  }

  async publishRun(meta: RunMeta, rows: AppRow[], onProgress?: (d: number, t: number) => void) {
    const chunks = chunkRows(rows);
    try {
      // Blocos primeiro; o resumo por último, para ninguém abrir uma rodada pela metade.
      for (let i = 0; i < chunks.length; i++) {
        await retry<any>(() => this.db.doc(`runs/${meta.id}/chunks/${i}`).set({ rows: chunks[i] }));
        onProgress?.(i + 1, chunks.length + 1);
      }
      const old = await this.db.doc(`runs/${meta.id}`).get();
      const oldN = old.exists ? (old.data() as RunMeta).chunks : 0;
      for (let i = chunks.length; i < oldN; i++) await retry<any>(() => this.db.doc(`runs/${meta.id}/chunks/${i}`).delete());
      await retry<any>(() => this.db.doc(`hist/${meta.id}`).set(snapshot(meta.id, rows)));
      await retry<any>(() => this.db.doc(`runs/${meta.id}`).set({ ...meta, chunks: chunks.length }));
      onProgress?.(chunks.length + 1, chunks.length + 1);
    } catch (e) { throw new Error(msg(e)); }
  }

  async deleteRun(id: string) {
    try {
      const m = await this.db.doc(`runs/${id}`).get();
      const n = m.exists ? (m.data() as RunMeta).chunks : 0;
      await retry<any>(() => this.db.doc(`runs/${id}`).delete());
      await retry<any>(() => this.db.doc(`hist/${id}`).delete()).catch(() => {});
      for (let i = 0; i < n; i++) await retry<any>(() => this.db.doc(`runs/${id}/chunks/${i}`).delete());
      const decs = await this.db.collection(`dec/${id}/items`).get();
      for (const d of decs.docs) await retry<any>(() => this.db.doc(`dec/${id}/items/${d.id}`).delete());
    } catch (e) { throw new Error(msg(e)); }
  }

  watchDecisions(runId: string, cb: (d: Map<string, Decision>) => void, err?: (m: string) => void) {
    return this.db.collection(`dec/${runId}/items`).onSnapshot(
      (s: any) => cb(new Map(s.docs.map((d: any) => { const x = d.data() as Decision; return [x.m, x]; }))),
      (e: any) => err?.(msg(e)),
    );
  }

  async setDecision(runId: string, d: Decision) {
    try { await retry<any>(() => this.db.doc(`dec/${runId}/items/${docId(d.m)}`).set({ ...d })); } catch (e) { throw new Error(msg(e)); }
  }

  async clearDecision(runId: string, material: string) {
    try { await retry<any>(() => this.db.doc(`dec/${runId}/items/${docId(material)}`).delete()); } catch (e) { throw new Error(msg(e)); }
  }

  async itemHistory(material: string, runIds: string[]) {
    const out = await Promise.all(runIds.map((run) => this.db.doc(`dec/${run}/items/${docId(material)}`).get()
      .then((s: any) => (s.exists ? [{ run, d: s.data() as Decision }] : []), () => [])));
    return out.flat();
  }

  watchConfig(cb: (c: Config) => void, err?: (m: string) => void) {
    const cur = emptyConfig();
    const uns = CFG.map((k) => this.db.doc(cfgDoc(k)).onSnapshot(
      (s: any) => { (cur as any)[k] = (s.exists ? s.data()?.rows : null) ?? []; cb({ ...cur }); },
      (e: any) => err?.(msg(e))));
    return () => uns.forEach((u: () => void) => u());
  }

  async saveConfig<K extends keyof Config>(k: K, rows: Config[K]) {
    try { await retry(() => this.db.doc(cfgDoc(k)).set({ rows })); } catch (e) { throw new Error(msg(e)); }
  }

  watchItems(cb: (m: Map<string, ItemEdit>) => void, err?: (m: string) => void) {
    return this.db.collection('itens').onSnapshot(
      (s: any) => cb(new Map(s.docs.map((d: any) => { const x = d.data() as ItemEdit; return [x.m, x]; }))),
      (e: any) => err?.(msg(e)));
  }

  async setItem(e: ItemEdit) {
    try { await retry(() => this.db.doc(`itens/${docId(e.m)}`).set(JSON.parse(JSON.stringify(e)))); } catch (x) { throw new Error(msg(x)); }
  }

  async clearItem(m: string) {
    try { await retry(() => this.db.doc(`itens/${docId(m)}`).delete()); } catch (x) { throw new Error(msg(x)); }
  }

  async loadAjustes() {
    try {
      const m = await retry<any>(() => this.db.doc('cfg/ajustes').get());
      if (!m.exists) return { meta: null, rows: [] };
      const meta = m.data() as AjustesMeta;
      const parts = await Promise.all(Array.from({ length: meta.chunks }, (_, i) => retry<any>(() => this.db.doc(`cfg/aj-${i}`).get())));
      return { meta, rows: parts.flatMap((p: any) => (p.exists ? (p.data().rows as any[][]) : []).map(ajUnpack)) };
    } catch (e) { throw new Error(msg(e)); }
  }

  async saveAjustes(rows: AjusteCad[], by: string, onProgress?: (d: number, t: number) => void) {
    const N = 800, chunks: AjusteCad[][] = [];
    for (let i = 0; i < rows.length; i += N) chunks.push(rows.slice(i, i + N));
    try {
      const old = await this.db.doc('cfg/ajustes').get();
      const oldN = old.exists ? (old.data() as AjustesMeta).chunks : 0;
      for (let i = 0; i < chunks.length; i++) {
        await retry<any>(() => this.db.doc(`cfg/aj-${i}`).set({ rows: chunks[i].map(ajPack) }));
        onProgress?.(i + 1, chunks.length + 1);
      }
      for (let i = chunks.length; i < oldN; i++) await retry<any>(() => this.db.doc(`cfg/aj-${i}`).delete());
      await retry<any>(() => this.db.doc('cfg/ajustes').set({ n: rows.length, chunks: chunks.length, at: new Date().toISOString(), by }));
      onProgress?.(chunks.length + 1, chunks.length + 1);
    } catch (e) { throw new Error(msg(e)); }
  }

  async loadTerc() {
    try {
      const m = await retry<any>(() => this.db.doc('cfg/tercl').get());
      if (!m.exists) return { meta: null, codes: [] };
      const meta = m.data() as AjustesMeta;
      const parts = await Promise.all(Array.from({ length: meta.chunks }, (_, i) => retry<any>(() => this.db.doc(`cfg/tl-${i}`).get())));
      return { meta, codes: parts.flatMap((p: any) => (p.exists ? (p.data().c as string[]) : [])) };
    } catch (e) { throw new Error(msg(e)); }
  }

  async saveTerc(codes: string[], by: string) {
    const N = 4000, chunks: string[][] = [];
    for (let i = 0; i < codes.length; i += N) chunks.push(codes.slice(i, i + N));
    try {
      const old = await this.db.doc('cfg/tercl').get();
      const oldN = old.exists ? (old.data() as AjustesMeta).chunks : 0;
      for (let i = 0; i < chunks.length; i++) await retry<any>(() => this.db.doc(`cfg/tl-${i}`).set({ c: chunks[i] }));
      for (let i = chunks.length; i < oldN; i++) await retry<any>(() => this.db.doc(`cfg/tl-${i}`).delete());
      await retry<any>(() => this.db.doc('cfg/tercl').set({ n: codes.length, chunks: chunks.length, at: new Date().toISOString(), by }));
    } catch (e) { throw new Error(msg(e)); }
  }

  async listHist() {
    const s = await retry<any>(() => this.db.collection('hist').get());
    return (s.docs.map((d: any) => d.data()) as Snapshot[]).filter((x) => x?.id).sort((a, b) => a.id.localeCompare(b.id));
  }
}

/* ---------------- só nesta aba ---------------- */


export class MemoryStore implements Store {
  readonly shared = false;
  private runs = new Map<string, { meta: RunMeta; rows: AppRow[] }>();
  private dec = new Map<string, Map<string, Decision>>();
  private subs = new Map<string, Set<(d: Map<string, Decision>) => void>>();

  async listRuns(limit = 60) {
    return [...this.runs.values()].map((r) => r.meta).sort((a, b) => b.hoje.localeCompare(a.hoje)).slice(0, limit);
  }
  async loadRun(id: string) { return this.runs.get(id)?.rows ?? []; }
  async publishRun(meta: RunMeta, rows: AppRow[]) { this.runs.set(meta.id, { meta: { ...meta, chunks: 1 }, rows }); this.hist.set(meta.id, snapshot(meta.id, rows)); }
  async deleteRun(id: string) { this.runs.delete(id); this.dec.delete(id); this.hist.delete(id); this.emit(id); }
  private hist = new Map<string, Snapshot>(((globalThis as any).__DDMRP_HIST__ ?? []).map((h: Snapshot) => [h.id, h]));
  async listHist() { return [...this.hist.values()].sort((a, b) => a.id.localeCompare(b.id)); }
  watchDecisions(runId: string, cb: (d: Map<string, Decision>) => void) {
    let s = this.subs.get(runId);
    if (!s) this.subs.set(runId, (s = new Set()));
    s.add(cb);
    queueMicrotask(() => cb(new Map(this.dec.get(runId) ?? [])));
    return () => { s!.delete(cb); };
  }
  private emit(runId: string) { for (const cb of this.subs.get(runId) ?? []) cb(new Map(this.dec.get(runId) ?? [])); }
  async setDecision(runId: string, d: Decision) {
    let m = this.dec.get(runId);
    if (!m) this.dec.set(runId, (m = new Map()));
    m.set(d.m, d); this.emit(runId);
  }
  async clearDecision(runId: string, material: string) { this.dec.get(runId)?.delete(material); this.emit(runId); }
  // Testes locais podem injetar cadastros iniciais (window.__DDMRP_SEED__); no artefato os dados vêm do banco.
  private cfg: Config = { ...emptyConfig(), ...((globalThis as any).__DDMRP_SEED__ ?? {}) };
  private cfgSubs = new Set<(c: Config) => void>();
  private items = new Map<string, ItemEdit>();
  private itemSubs = new Set<(m: Map<string, ItemEdit>) => void>();
  watchConfig(cb: (c: Config) => void) { this.cfgSubs.add(cb); queueMicrotask(() => cb({ ...this.cfg })); return () => { this.cfgSubs.delete(cb); }; }
  async saveConfig<K extends keyof Config>(k: K, rows: Config[K]) { this.cfg = { ...this.cfg, [k]: rows }; for (const cb of this.cfgSubs) cb({ ...this.cfg }); }
  watchItems(cb: (m: Map<string, ItemEdit>) => void) { this.itemSubs.add(cb); queueMicrotask(() => cb(new Map(this.items))); return () => { this.itemSubs.delete(cb); }; }
  async setItem(e: ItemEdit) { this.items.set(e.m, e); for (const cb of this.itemSubs) cb(new Map(this.items)); }
  async clearItem(m: string) { this.items.delete(m); for (const cb of this.itemSubs) cb(new Map(this.items)); }
  private aj: { meta: AjustesMeta | null; rows: AjusteCad[] } = { meta: null, rows: ((globalThis as any).__DDMRP_AJ__ ?? []) as AjusteCad[] };
  async loadAjustes() { return { meta: this.aj.rows.length ? (this.aj.meta ?? { n: this.aj.rows.length, chunks: 1, at: '', by: 'local' }) : null, rows: [...this.aj.rows] }; }
  async saveAjustes(rows: AjusteCad[], by: string) { this.aj = { meta: { n: rows.length, chunks: 1, at: new Date().toISOString(), by }, rows: [...rows] }; }
  private tl: { meta: AjustesMeta | null; codes: string[] } = { meta: null, codes: [] };
  async loadTerc() { return { meta: this.tl.meta, codes: [...this.tl.codes] }; }
  async saveTerc(codes: string[], by: string) { this.tl = { meta: { n: codes.length, chunks: 1, at: new Date().toISOString(), by }, codes: [...codes] }; }
  async itemHistory(material: string, runIds: string[]) {
    return runIds.flatMap((run) => { const d = this.dec.get(run)?.get(material); return d ? [{ run, d }] : []; });
  }
}

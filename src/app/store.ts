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
 */
import { chunkRows, docId, type AppRow, type Decision, type RunMeta } from './model';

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
      await retry<any>(() => this.db.doc(`runs/${meta.id}`).set({ ...meta, chunks: chunks.length }));
      onProgress?.(chunks.length + 1, chunks.length + 1);
    } catch (e) { throw new Error(msg(e)); }
  }

  async deleteRun(id: string) {
    try {
      const m = await this.db.doc(`runs/${id}`).get();
      const n = m.exists ? (m.data() as RunMeta).chunks : 0;
      await retry<any>(() => this.db.doc(`runs/${id}`).delete());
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
  async publishRun(meta: RunMeta, rows: AppRow[]) { this.runs.set(meta.id, { meta: { ...meta, chunks: 1 }, rows }); }
  async deleteRun(id: string) { this.runs.delete(id); this.dec.delete(id); this.emit(id); }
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
  async itemHistory(material: string, runIds: string[]) {
    return runIds.flatMap((run) => { const d = this.dec.get(run)?.get(material); return d ? [{ run, d }] : []; });
  }
}

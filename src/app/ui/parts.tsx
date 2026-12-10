import type { AppRow, Decision, Status, Zona } from '../model';

export const nf = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
export const nf0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
export const pct = (x: number) => `${nf0.format(x * 100)}%`;
export const fd = (k: string) => (k ? `${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)}` : '');
export const fdt = (iso: string) => {
  const d = new Date(iso);
  return isNaN(+d) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
/** Código para exibir: sem os zeros à esquerda do SAP (o banco e a carga guardam o código completo). */
export const cod = (m: string) => m.replace(/^0+(?=\d)/, '');
export const ZONES: Zona[] = ['VERMELHO', 'AMARELO', 'VERDE', 'EXCESSO'];
export const ZL: Record<string, string> = { VERMELHO: 'Vermelho', AMARELO: 'Amarelo', VERDE: 'Verde', EXCESSO: 'Excesso' };
export const SL: Record<Status | 'pendente', string> = { pendente: 'Pendente', aprovada: 'Aprovada', ajustada: 'Ajustada', recusada: 'Recusada' };

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function situacao(r: AppRow, d?: Decision): Status | 'pendente' | '' {
  if (d) return d.st;
  return r.sug > 0 ? 'pendente' : '';
}

export function ZoneTag({ z }: { z: string }) {
  return z ? <span class={`zone z-${z}`}>{ZL[z] ?? z}</span> : null;
}

export function StatusTag({ s }: { s: string }) {
  return s ? <span class={`st st-${s}`}>{SL[s as Status]}</span> : null;
}

/** Régua do buffer: vermelho, amarelo e verde em proporção, com a marca do fluxo líquido. */
export function BufferBar({ r, big }: { r: AppRow; big?: boolean }) {
  if (!(r.tog > 0)) return <span class="note">sem buffer</span>;
  // Escala limitada a 1,5× o TOG para a régua não sumir quando há muito excesso; a marca fica no fim com uma seta.
  const max = Math.min(Math.max(r.tog, r.fl, r.est) * 1.05, r.tog * 1.5);
  const p = (v: number) => Math.max(0, (v / max) * 100);
  return (
    <div class={big ? 'bar big' : 'bar'} title={`Fluxo líquido ${nf.format(r.fl)} · TOG ${nf.format(r.tog)}`}>
      <i class="r" style={{ width: `${p(r.tor)}%` }} />
      <i class="y" style={{ width: `${p(r.toy - r.tor)}%` }} />
      <i class="g" style={{ width: `${p(r.tog - r.toy)}%` }} />
      {r.fl > r.tog && <i class="x" style={{ width: `${Math.max(0, p(Math.min(r.fl, max)) - p(r.tog))}%` }} />}
      <b class={r.fl > max ? 'over' : ''} style={{ left: `calc(${Math.min(100, p(Math.max(r.fl, 0)))}% - 1px)` }} />
      {big && <s style={{ left: `calc(${Math.min(100, p(Math.max(r.est, 0)))}% - 1px)` }} />}
    </div>
  );
}

export function Select({ id, label, value, onChange, options, all }: {
  id: string; label: string; value: string; onChange: (v: string) => void; options: Array<[string, string]>; all?: string;
}) {
  return (
    <div>
      <label class="l" for={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange((e.target as HTMLSelectElement).value)}>
        {all != null && <option value="">{all}</option>}
        {options.map(([v, l]) => <option value={v}>{l}</option>)}
      </select>
    </div>
  );
}

export function Pager({ page, pages, total, setPage }: { page: number; pages: number; total: number; setPage: (p: number) => void }) {
  return (
    <div class="row">
      <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
      <span class="note">{nf0.format(total)} itens · página {page + 1} de {pages}</span>
      <button type="button" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Próxima</button>
    </div>
  );
}

export function uniq(rows: AppRow[], k: 'u' | 't'): Array<[string, string]> {
  return [...new Set(rows.map((r) => r[k]).filter(Boolean))].sort().map((v) => [v, v]);
}

/** Filtro lembrado só neste navegador (conveniência, não estado da equipe). */
export function remembered(key: string, fallback = ''): string {
  try { return localStorage.getItem('ddmrp.' + key) ?? fallback; } catch { return fallback; }
}
export function remember(key: string, v: string) {
  try { localStorage.setItem('ddmrp.' + key, v); } catch { /* sem armazenamento local */ }
}

import { useEffect, useRef, useState } from 'preact/hooks';
import type { AppRow, Decision, Status, Zona } from '../model';

/* ---------- seleção múltipla nos filtros: o valor é uma lista codificada em texto; vazio = todos ---------- */
export const SEP = '\u001f';
/** Nada marcado (o usuário desmarcou "Todos"). */
export const NONE = '\u001e';
export const sel = (v: string) => (v && v !== NONE ? v.split(SEP) : []);
export const joinSel = (xs: string[]) => (xs.length ? xs.join(SEP) : NONE);
/** O item passa no filtro: filtro vazio (todos) ou valor entre os marcados. */
export const has = (v: string, x: string) => !v || (v !== NONE && sel(v).includes(x));

/** Filtro com caixas de seleção: marque um ou vários; "Todos" marca e desmarca tudo. */
export function Multi({ id, label, value, onChange, options, all = 'Todos' }: {
  id: string; label: string; value: string; onChange: (v: string) => void; options: Array<[string, string]>; all?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', h); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [open]);
  const cur = sel(value).filter((x) => options.some(([v]) => v === x));
  const none = value === NONE || (!!value && !cur.length);
  const todos = !none && (!cur.length || cur.length === options.length);
  const resumo = todos ? all : none ? 'Nenhum' : cur.length === 1 ? options.find(([v]) => v === cur[0])?.[1] ?? cur[0]
    : cur.length === 2 ? cur.map((x) => options.find(([v]) => v === x)?.[1] ?? x).join(', ') : `${cur.length} selecionados`;
  const toggle = (x: string) => {
    const base = todos ? options.map(([v]) => v) : cur;
    const next = base.includes(x) ? base.filter((y) => y !== x) : [...base, x];
    onChange(next.length === options.length ? '' : joinSel(next));
  };
  const vis = q ? options.filter(([v, l]) => (l + ' ' + v).toLowerCase().includes(q.toLowerCase())) : options;
  return (
    <div class="multi" ref={ref}>
      <label class="l" for={id}>{label}</label>
      <button type="button" id={id} class={`msel ${todos ? '' : 'act'}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{resumo}</span>
      </button>
      {open && (
        <div class="mpop" role="listbox" aria-multiselectable="true" aria-label={label}>
          {options.length > 10 && <input type="search" placeholder="Procurar" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} aria-label={`Procurar em ${label}`} />}
          <label class="mall"><input type="checkbox" checked={todos} onChange={() => onChange(todos ? NONE : '')} /> {all}</label>
          <div class="mlist">
            {vis.map(([v, l]) => <label><input type="checkbox" checked={todos || cur.includes(v)} onChange={() => toggle(v)} /> {l}</label>)}
          </div>
          {!todos && <button type="button" class="sm" onClick={() => onChange('')}>Voltar para todos</button>}
        </div>
      )}
    </div>
  );
}

export const nf = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
export const nf3 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 });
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
export const ZL: Record<string, string> = { VERMELHO: 'Vermelho', AMARELO: 'Amarelo', VERDE: 'Verde', EXCESSO: 'Excesso', SEM: 'Sem buffer' };
/** Status de buffer usado nos filtros: as quatro zonas mais "Sem buffer" (TOG zero ou item com erro). */
export const ZONAS_F = [...ZONES, 'SEM'] as const;
export const zonaF = (r: { z: string; tog: number; err?: string }): string => (r.err || !(r.tog > 0) || !r.z ? 'SEM' : r.z);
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

/** Filtros pedidos por outra aba (drill-down das Análises): lidos uma vez quando a aba de destino abre. */
const preset = new Map<string, string>();
export function setPreset(p: Record<string, string>) { preset.clear(); for (const [k, v] of Object.entries(p)) preset.set(k, v); }
export function takePreset(key: string): string | undefined { const v = preset.get(key); preset.delete(key); return v; }
/** Valor pedido por outra aba; senão o lembrado (que passa a ser o pedido). */
export function initial(key: string, fallback = ''): string {
  const v = takePreset(key);
  if (v != null) { remember(key, v); return v; }
  return remembered(key, fallback);
}

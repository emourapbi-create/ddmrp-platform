import { useEffect, useMemo, useState } from 'preact/hooks';
import { validaPerfil, type FactorProfile, type GroupProfile, type PlannerProfile } from '../../engine';
import type { Grupo } from '../model';
import type { Ctx } from './ctx';
import { cod, fdt, nf } from './parts';

type Sec = 'grupos' | 'perfis' | 'planejadores' | 'itens';
const SECS: Array<[Sec, string]> = [['grupos', 'Grupos de planejamento'], ['perfis', 'Perfis por unidade'], ['planejadores', 'Perfis por planejador'], ['itens', 'Itens alterados']];
const TIPOS = ['MATERIA-PRIMA', 'MANUFATURADO', 'TERCERIZADO', 'PRODUTO-PRONTO', 'CONSUMIVEL'];

/** Colunas do perfil na ordem da planilha: faixas de DLT e de variabilidade com seus fatores. */
export const PCOLS: Array<[keyof FactorProfile, string, string]> = [
  ['dltLimInf', 'DLT até', 'Até este DLT (dias) o item é curto (S)'], ['dltLimSup', 'DLT acima de', 'Acima deste DLT o item é longo (L)'],
  ['dltS', 'LTF S', 'Fator de lead time, DLT curto'], ['dltM', 'LTF M', 'Fator de lead time, DLT médio'], ['dltL', 'LTF L', 'Fator de lead time, DLT longo'],
  ['varLimInf', 'Var. abaixo de', 'Abaixo desta taxa a variabilidade é baixa (L)'], ['varLimSup', 'Var. acima de', 'Acima desta taxa a variabilidade é alta (H)'],
  ['varL', 'VF L', 'Fator de variabilidade baixa'], ['varM', 'VF M', 'Fator de variabilidade média'], ['varH', 'VF H', 'Fator de variabilidade alta'],
];

const numOrU = (v: string) => { const t = v.trim().replace(',', '.'); if (!t) return undefined; const n = Number(t); return Number.isFinite(n) ? n : NaN; };

export function Cadastros({ ctx }: { ctx: Ctx }) {
  const [sec, setSec] = useState<Sec>('grupos');
  return (
    <section>
      <p class="lead">Cadastros da plataforma. O perfil de buffer de cada item vem da camada mais específica: item, depois planejador, depois unidade de negócio × ponto de desacoplamento. Alterações valem a partir da próxima carga do dia.</p>
      <nav class="subtabs" aria-label="Cadastros">
        {SECS.map(([k, l]) => <button type="button" class={sec === k ? 'on' : ''} aria-pressed={sec === k} onClick={() => setSec(k)}>{l}</button>)}
      </nav>
      {sec === 'grupos' ? <Grupos ctx={ctx} /> : sec === 'perfis' ? <PerfisBase ctx={ctx} /> : sec === 'planejadores' ? <PerfisPlanejador ctx={ctx} /> : <ItensAlterados ctx={ctx} />}
    </section>
  );
}

function useSaver(ctx: Ctx) {
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<void>, ok = 'Salvo.') => {
    setBusy(true); setMsg('');
    try { await f(); setMsg(ok); } catch (e: any) { setMsg('Erro: ' + e.message); } finally { setBusy(false); }
  };
  return { msg, setMsg, busy, run, ro: !ctx.canPublish };
}

/* ---------------- grupos ---------------- */

function Grupos({ ctx }: { ctx: Ctx }) {
  const sv = useSaver(ctx);
  const [list, setList] = useState<Grupo[]>(ctx.config.grupos);
  useEffect(() => setList(ctx.config.grupos), [ctx.config.grupos]);
  const known = useMemo(() => [...new Set(ctx.rows.map((r) => r.pl).filter(Boolean))].sort(), [ctx.rows]);
  const used = new Set(list.flatMap((g) => g.planejadores));
  const dirty = JSON.stringify(list) !== JSON.stringify(ctx.config.grupos);
  const upd = (i: number, g: Partial<Grupo>) => setList(list.map((x, j) => (j === i ? { ...x, ...g } : x)));

  return (
    <div>
      {!known.length && <p class="warn">A rodada aberta não traz o planejador MRP dos itens. Inclua a coluna Planejador MRP no relatório de cadastro do SAP e refaça a carga.</p>}
      {known.length > 0 && <p class="note">Planejadores MRP na rodada: {known.join(', ')}. {known.filter((k) => !used.has(k)).length ? `Sem grupo: ${known.filter((k) => !used.has(k)).join(', ')}.` : 'Todos estão em algum grupo.'}</p>}
      <div class="cards">
        {list.map((g, i) => (
          <div class="card">
            <div class="frm">
              <div><label class="l" for={`gn${i}`}>Nome do grupo</label><input id={`gn${i}`} value={g.nome} disabled={sv.ro} onInput={(e) => upd(i, { nome: (e.target as HTMLInputElement).value })} /></div>
              <div><label class="l" for={`gp${i}`}>Planejadores MRP (códigos do SAP)</label>
                <input id={`gp${i}`} value={g.planejadores.join(', ')} disabled={sv.ro} placeholder="Ex.: A01, A02" list="plans"
                  onInput={(e) => upd(i, { planejadores: (e.target as HTMLInputElement).value.split(/[,;\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean) })} /></div>
            </div>
            <label class="l">Usuários</label>
            <Users ids={g.usuarios} ctx={ctx} ro={sv.ro} onChange={(u) => upd(i, { usuarios: u })} />
            {!sv.ro && <button type="button" class="link" onClick={() => setList(list.filter((_, j) => j !== i))}>Remover grupo</button>}
          </div>
        ))}
      </div>
      <datalist id="plans">{known.map((k) => <option value={k} />)}</datalist>
      {!list.length && <p class="empty">Nenhum grupo de planejamento cadastrado.</p>}
      {!sv.ro && (
        <div class="row">
          <button type="button" onClick={() => setList([...list, { id: Math.random().toString(36).slice(2, 10), nome: '', planejadores: [], usuarios: [] }])}>Novo grupo</button>
          <button type="button" class="primary" disabled={!dirty || sv.busy} onClick={() => {
            if (list.some((g) => !g.nome.trim())) { sv.setMsg('Dê um nome a cada grupo.'); return; }
            sv.run(() => ctx.saveConfig('grupos', list.map((g) => ({ ...g, nome: g.nome.trim() }))));
          }}>Salvar grupos</button>
          <span class="note" role="status">{sv.msg}</span>
        </div>
      )}
      {sv.ro && <p class="note">Só editores alteram os grupos.</p>}
    </div>
  );
}

function Users({ ids, ctx, ro, onChange }: { ids: string[]; ctx: Ctx; ro: boolean; onChange: (ids: string[]) => void }) {
  const [q, setQ] = useState(''); const [hits, setHits] = useState<Array<{ id: string; name: string }>>([]);
  const search = (v: string) => { setQ(v); ctx.searchUsers(v).then(setHits, () => setHits([])); };
  return (
    <div>
      <div class="chips">
        {ids.map((id) => <span class="chip">{ctx.name(id)}{!ro && <button type="button" aria-label="Remover" onClick={() => onChange(ids.filter((x) => x !== id))}>×</button>}</span>)}
        {!ids.length && <span class="note">Nenhum usuário.</span>}
      </div>
      {!ro && (
        <div class="usearch">
          <input type="search" placeholder="Buscar pessoa com acesso à aplicação" value={q} onFocus={() => search(q)} onInput={(e) => search((e.target as HTMLInputElement).value)} />
          {hits.filter((h) => !ids.includes(h.id)).slice(0, 6).map((h) => (
            <button type="button" class="sm" onClick={() => { onChange([...ids, h.id]); setQ(''); setHits([]); }}>{h.name || 'Sem nome'}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- perfis base ---------------- */

function PerfisBase({ ctx }: { ctx: Ctx }) {
  const sv = useSaver(ctx);
  const [list, setList] = useState<GroupProfile[]>(ctx.config.base);
  useEffect(() => setList(ctx.config.base), [ctx.config.base]);
  const dirty = JSON.stringify(list) !== JSON.stringify(ctx.config.base);
  const upd = (i: number, k: keyof FactorProfile, v: string) => setList(list.map((x, j) => (j === i ? { ...x, [k]: numOrU(v) ?? 0 } : x)));
  const imp = async (f?: File) => {
    if (!f) return;
    sv.run(async () => { const rows = await ctx.parseGrupos(f); if (!rows.length) throw new Error('nenhuma linha encontrada'); setList(rows); }, 'Planilha lida. Confira e clique em Salvar perfis.');
  };
  return (
    <div>
      <p class="note">{ctx.config.base.length ? 'A carga do dia usa estes perfis.' : 'Ainda sem perfis cadastrados: a carga do dia usa o parametros_de_grupo.xlsx da pasta. Importe a planilha para começar.'}</p>
      {!sv.ro && (
        <div class="row">
          <label class="btn">Importar parametros_de_grupo.xlsx<input type="file" class="hide" accept=".xlsx" onChange={(e) => imp((e.target as HTMLInputElement).files?.[0])} /></label>
          <button type="button" class="primary" disabled={!dirty || sv.busy} onClick={() => {
            const bad = list.map((p) => validaPerfil(p) && `${p.unidade} / ${p.tipoMaterial}: ${validaPerfil(p)}`).find(Boolean);
            if (bad) { sv.setMsg(bad); return; }
            sv.run(() => ctx.saveConfig('base', list));
          }}>Salvar perfis</button>
          {dirty && <button type="button" onClick={() => setList(ctx.config.base)}>Descartar</button>}
          <span class="note" role="status">{sv.msg}</span>
        </div>
      )}
      {list.length > 0 && (
        <div class="scroll mt"><table class="ptab">
          <thead><tr><th>Unidade</th><th>Ponto de desacoplamento</th>{PCOLS.map(([, l, t]) => <th class="n" title={t}>{l}</th>)}</tr></thead>
          <tbody>{list.map((p, i) => (
            <tr><td>{p.unidade}</td><td>{p.tipoMaterial}</td>
              {PCOLS.map(([k, l]) => <td class="n"><input class="num" aria-label={`${p.unidade} ${p.tipoMaterial} ${l}`} disabled={sv.ro} value={String(p[k])} onChange={(e) => upd(i, k, (e.target as HTMLInputElement).value)} /></td>)}</tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

/* ---------------- perfis por planejador ---------------- */

function PerfisPlanejador({ ctx }: { ctx: Ctx }) {
  const sv = useSaver(ctx);
  const [list, setList] = useState<PlannerProfile[]>(ctx.config.planejadores);
  useEffect(() => setList(ctx.config.planejadores), [ctx.config.planejadores]);
  const dirty = JSON.stringify(list) !== JSON.stringify(ctx.config.planejadores);
  const known = useMemo(() => [...new Set(ctx.rows.map((r) => r.pl).filter(Boolean))].sort(), [ctx.rows]);
  const upd = (i: number, p: Partial<PlannerProfile>) => setList(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const setF = (i: number, k: keyof FactorProfile, v: string) => {
    const n = numOrU(v); const x = { ...list[i] } as any;
    if (n === undefined) delete x[k]; else x[k] = n;
    setList(list.map((y, j) => (j === i ? x : y)));
  };
  return (
    <div>
      <p class="note">Preencha só o que muda para o planejador; campo vazio herda o perfil da unidade.</p>
      {list.length > 0 && (
        <div class="scroll mt"><table class="ptab">
          <thead><tr><th>Planejador</th><th>Ponto de desacoplamento</th>{PCOLS.map(([, l, t]) => <th class="n" title={t}>{l}</th>)}<th /></tr></thead>
          <tbody>{list.map((p, i) => (
            <tr>
              <td><input class="code" list="plans2" aria-label="Planejador" disabled={sv.ro} value={p.planejador} onInput={(e) => upd(i, { planejador: (e.target as HTMLInputElement).value.trim().toUpperCase() })} /></td>
              <td><select aria-label="Ponto de desacoplamento" disabled={sv.ro} value={p.tipoMaterial} onChange={(e) => upd(i, { tipoMaterial: (e.target as HTMLSelectElement).value })}>{TIPOS.map((t) => <option>{t}</option>)}</select></td>
              {PCOLS.map(([k, l]) => <td class="n"><input class="num" placeholder="herda" aria-label={`${p.planejador} ${l}`} disabled={sv.ro} value={p[k] == null ? '' : String(p[k])} onChange={(e) => setF(i, k, (e.target as HTMLInputElement).value)} /></td>)}
              <td>{!sv.ro && <button type="button" class="sm" onClick={() => setList(list.filter((_, j) => j !== i))}>Remover</button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <datalist id="plans2">{known.map((k) => <option value={k} />)}</datalist>
      {!list.length && <p class="empty">Nenhum perfil por planejador. Todos herdam o perfil da unidade.</p>}
      {!sv.ro && (
        <div class="row mt">
          <button type="button" onClick={() => setList([...list, { planejador: known[0] ?? '', tipoMaterial: TIPOS[0] }])}>Nova linha</button>
          <button type="button" class="primary" disabled={!dirty || sv.busy} onClick={() => {
            const keys = list.map((p) => `${p.planejador}|${p.tipoMaterial}`);
            if (list.some((p) => !p.planejador)) { sv.setMsg('Informe o planejador em cada linha.'); return; }
            if (new Set(keys).size < keys.length) { sv.setMsg('Há planejador e ponto de desacoplamento repetidos.'); return; }
            const bad = list.map((p) => validaPerfil(p) && `${p.planejador} / ${p.tipoMaterial}: ${validaPerfil(p)}`).find(Boolean);
            if (bad) { sv.setMsg(bad); return; }
            sv.run(() => ctx.saveConfig('planejadores', list));
          }}>Salvar</button>
          <span class="note" role="status">{sv.msg}</span>
        </div>
      )}
      {sv.ro && <p class="note">Só editores alteram os perfis por planejador. Para mudar um item específico, abra a ficha do item.</p>}
    </div>
  );
}

/* ---------------- itens alterados ---------------- */

const FL: Record<string, string> = { ltFab: 'LT fab.', ltNest: 'LT nest', ltTerc: 'LT terc.', cicloDdmrp: 'Ciclo DDMRP', tem: 'TEM', pep: 'PEP', ltPmp: 'LT PMP', moq: 'Lote mín.', loteMultiplo: 'Lote múlt.', cicloDesejado: 'Ciclo desej.', diasDemanda: 'Dias ADU', tipoDia: 'Tipo de dia', daf: 'DAF', perfil: 'Faixas' };

function ItensAlterados({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState('');
  const byM = useMemo(() => new Map(ctx.rows.map((r) => [r.m, r])), [ctx.rows]);
  const list = [...ctx.items.values()].filter((e) => !q || e.m.includes(q) || (byM.get(e.m)?.d ?? '').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.at.localeCompare(a.at));
  return (
    <div>
      <p class="note">Itens com parâmetros diferentes do SAP ou com faixas próprias. Para alterar um item, abra a ficha dele no Planejamento.</p>
      <div class="filters f1"><div><label class="l" for="iq">Buscar</label><input id="iq" type="search" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></div></div>
      <div class="scroll"><table>
        <thead><tr><th>Material</th><th>Descrição</th><th>Planejador</th><th>Alterado</th><th>Por</th><th>Quando</th></tr></thead>
        <tbody>
          {list.length ? list.map((e) => {
            const r = byM.get(e.m);
            const what = Object.keys(e).filter((k) => FL[k] && (k !== 'perfil' || Object.keys(e.perfil ?? {}).length))
              .map((k) => (k === 'perfil' ? `${FL[k]} (${Object.keys(e.perfil!).length})` : `${FL[k]} ${typeof (e as any)[k] === 'number' ? nf.format((e as any)[k]) : (e as any)[k]}`));
            return (
              <tr>
                <td>{r ? <button type="button" class="link" onClick={() => ctx.open(e.m)}>{cod(e.m)}</button> : cod(e.m)}</td>
                <td class="desc">{r?.d ?? <span class="note">fora da rodada aberta</span>}</td><td>{r?.pl}</td>
                <td class="desc">{what.join(' · ')}</td><td class="note">{ctx.name(e.by)}</td><td class="note">{fdt(e.at)}</td>
              </tr>
            );
          }) : <tr><td colSpan={6} class="empty">Nenhum item alterado.</td></tr>}
        </tbody>
      </table></div>
    </div>
  );
}

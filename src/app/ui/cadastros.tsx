import { useEffect, useMemo, useState } from 'preact/hooks';
import type { FactorProfile } from '../../engine';
import { Perfis } from './perfis';
import { Ajustes } from './ajustes';
import { Calendario } from './calendario';
import { DIAS_MAX, limiteDias, type Grupo, type LimiteDias } from '../model';
import { TIPO_LABEL } from './perfis';
import type { Ctx } from './ctx';
import { cod, fdt, nf } from './parts';

type Sec = 'grupos' | 'perfis' | 'ajustes' | 'calendario' | 'limites' | 'itens';
const SECS: Array<[Sec, string]> = [['perfis', 'Perfis de buffer'], ['ajustes', 'Parâmetros dos itens'], ['calendario', 'Calendário'], ['limites', 'Limite de cobertura'], ['grupos', 'Grupos de planejamento'], ['itens', 'Itens alterados']];

/** Colunas do perfil na ordem da planilha: faixas de DLT e de variabilidade com seus fatores. */
export const PCOLS: Array<[keyof FactorProfile, string, string]> = [
  ['dltLimInf', 'DLT até', 'Até este DLT (dias) o item é curto (S)'], ['dltLimSup', 'DLT acima de', 'Acima deste DLT o item é longo (L)'],
  ['dltS', 'LTF S', 'Fator de lead time, DLT curto'], ['dltM', 'LTF M', 'Fator de lead time, DLT médio'], ['dltL', 'LTF L', 'Fator de lead time, DLT longo'],
  ['varLimInf', 'Var. abaixo de', 'Abaixo desta taxa a variabilidade é baixa (L)'], ['varLimSup', 'Var. acima de', 'Acima desta taxa a variabilidade é alta (H)'],
  ['varL', 'VF L', 'Fator de variabilidade baixa'], ['varM', 'VF M', 'Fator de variabilidade média'], ['varH', 'VF H', 'Fator de variabilidade alta'],
];


export function Cadastros({ ctx }: { ctx: Ctx }) {
  const [sec, setSec] = useState<Sec>('perfis');
  return (
    <section>
      <p class="lead">Cadastros da plataforma. Alterações valem a partir da próxima carga do dia.</p>
      <nav class="subtabs" aria-label="Cadastros">
        {SECS.map(([k, l]) => <button type="button" class={sec === k ? 'on' : ''} aria-pressed={sec === k} onClick={() => setSec(k)}>{l}</button>)}
      </nav>
      {sec === 'grupos' ? <Grupos ctx={ctx} /> : sec === 'perfis' ? <Perfis ctx={ctx} /> : sec === 'limites' ? <Limites ctx={ctx} /> : sec === 'ajustes' ? <Ajustes ctx={ctx} /> : sec === 'calendario' ? <Calendario ctx={ctx} /> : <ItensAlterados ctx={ctx} />}
    </section>
  );
}

export function useSaver(ctx: Ctx) {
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

/* ---------------- limite de cobertura do disparo ---------------- */

/** Dias de consumo acima dos quais um disparo só é aprovado com motivo: padrão, por desacoplamento e por unidade × desacoplamento. */
function Limites({ ctx }: { ctx: Ctx }) {
  const sv = useSaver(ctx);
  const [list, setList] = useState<LimiteDias[]>(ctx.config.limites ?? []);
  useEffect(() => setList(ctx.config.limites ?? []), [ctx.config.limites]);
  const us = useMemo(() => [...new Set(ctx.rows.map((r) => r.u).filter(Boolean))].sort(), [ctx.rows]);
  const ts = useMemo(() => [...new Set([...ctx.rows.map((r) => r.t), ...ctx.config.base.map((b) => b.tipoMaterial)].filter(Boolean))].sort(), [ctx.rows, ctx.config.base]);
  const get = (u: string, t: string) => list.find((x) => x.u === u && x.t === t)?.dias;
  const set = (u: string, t: string, v: string) => {
    const n = Math.round(Number(v.replace(',', '.')));
    const rest = list.filter((x) => !(x.u === u && x.t === t));
    setList(v.trim() && n > 0 ? [...rest, { u, t, dias: n }] : rest);
  };
  const dirty = JSON.stringify([...list].sort((a, b) => (a.u + a.t).localeCompare(b.u + b.t))) !== JSON.stringify([...(ctx.config.limites ?? [])].sort((a, b) => (a.u + a.t).localeCompare(b.u + b.t)));
  const cell = (u: string, t: string, label: string) => (
    <input type="number" min={1} step={1} inputMode="numeric" aria-label={label} disabled={sv.ro} value={get(u, t) ?? ''}
      placeholder={String(limiteDias(list.filter((x) => !(x.u === u && x.t === t)), u, t))} onInput={(e) => set(u, t, (e.target as HTMLInputElement).value)} />
  );
  return (
    <div>
      <p class="note">Um disparo que cobre mais dias de consumo (quantidade ÷ ADU) do que o limite aparece em alerta no Planejamento e só pode ser aprovado com motivo.
        Vale o valor mais específico: unidade × desacoplamento, depois desacoplamento, depois o padrão. Campo vazio herda (o número cinza é o valor que vale).</p>
      <div class="frm lim0">
        <div><label class="l" for="limpad">Padrão (dias de consumo)</label>
          <input id="limpad" type="number" min={1} step={1} inputMode="numeric" disabled={sv.ro} value={get('', '') ?? ''} placeholder={String(DIAS_MAX)} onInput={(e) => set('', '', (e.target as HTMLInputElement).value)} /></div>
      </div>
      <div class="scroll"><table class="lims">
        <thead><tr><th>Unidade</th>{ts.map((t) => <th class="n">{TIPO_LABEL[t] ?? t}</th>)}</tr></thead>
        <tbody>
          <tr class="todas"><td>Todas as unidades</td>{ts.map((t) => <td class="n">{cell('', t, `${TIPO_LABEL[t] ?? t}, todas as unidades`)}</td>)}</tr>
          {us.map((u) => <tr><td>{u}</td>{ts.map((t) => <td class="n">{cell(u, t, `${u}, ${TIPO_LABEL[t] ?? t}`)}</td>)}</tr>)}
        </tbody>
      </table></div>
      {!us.length && <p class="note">As unidades aparecem aqui depois da primeira carga do dia.</p>}
      <div class="row">
        {!sv.ro && <button type="button" class="primary" disabled={!dirty || sv.busy} onClick={() => sv.run(() => ctx.saveConfig('limites', list))}>Salvar limites</button>}
        {!sv.ro && dirty && <button type="button" onClick={() => setList(ctx.config.limites ?? [])}>Descartar</button>}
        <span class="note" role="status">{sv.ro ? 'Só editores alteram os limites.' : sv.msg}</span>
      </div>
    </div>
  );
}

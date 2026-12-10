import { useEffect, useMemo, useState } from 'preact/hooks';
import type { FactorProfile } from '../../engine';
import { Perfis } from './perfis';
import { DIAS_MAX, dafSituacao, limiteDias, type DafCad, type Grupo, type LimiteDias } from '../model';
import { TIPO_LABEL } from './perfis';
import type { Ctx } from './ctx';
import { cod, fd, fdt, nf, nf0, today } from './parts';

type Sec = 'grupos' | 'perfis' | 'limites' | 'daf' | 'itens';
const SECS: Array<[Sec, string]> = [['perfis', 'Perfis de buffer'], ['daf', 'DAF'], ['limites', 'Limite de cobertura'], ['grupos', 'Grupos de planejamento'], ['itens', 'Itens alterados']];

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
      {sec === 'grupos' ? <Grupos ctx={ctx} /> : sec === 'perfis' ? <Perfis ctx={ctx} /> : sec === 'limites' ? <Limites ctx={ctx} /> : sec === 'daf' ? <Daf ctx={ctx} /> : <ItensAlterados ctx={ctx} />}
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

/* ---------------- DAF ---------------- */

const SIT_DAF: Record<string, string> = { vigente: 'Vigente', futuro: 'Futuro', vencido: 'Vencido' };
const numBr = (v: string) => Number(v.replace(/\./g, '').replace(',', '.'));

/** Cadastro de DAF (fator de ajuste de demanda) por item e período. Substitui o daf.xlsx da carga do dia. */
function Daf({ ctx }: { ctx: Ctx }) {
  const sv = useSaver(ctx);
  const [list, setList] = useState<DafCad[]>(ctx.config.daf ?? []);
  useEffect(() => setList(ctx.config.daf ?? []), [ctx.config.daf]);
  const [q, setQ] = useState('');
  const [so, setSo] = useState<'vigente' | ''>('vigente');
  const [imp, setImp] = useState<DafCad[] | null>(null);
  const [novo, setNovo] = useState({ m: '', f: '', ini: today(), fim: '', obs: '' });
  const dia = ctx.runId || today();
  const desc = useMemo(() => new Map(ctx.rows.map((r) => [r.m, r])), [ctx.rows]);
  const dirty = JSON.stringify(list) !== JSON.stringify(ctx.config.daf ?? []);
  const view = list.map((x, i) => ({ x, i })).filter(({ x }) => (!so || dafSituacao(x, dia) === so)
    && (!q || cod(x.m).includes(q.trim().replace(/^0+/, '')) || (desc.get(x.m)?.d ?? '').toLowerCase().includes(q.toLowerCase()) || (x.u ?? '').toLowerCase().includes(q.toLowerCase())));
  const cnt = { vigente: 0, futuro: 0, vencido: 0 } as Record<string, number>;
  for (const x of list) cnt[dafSituacao(x, dia)]++;
  const upd = (i: number, p: Partial<DafCad>) => setList(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  /** Código digitado como no SAP (18 dígitos com zeros) ou sem os zeros: procura o item na rodada. */
  const material = (s: string) => {
    const t = s.trim(); if (!t) return '';
    const hit = ctx.rows.find((r) => r.m === t || cod(r.m) === t.replace(/^0+(?=\d)/, ''));
    return hit ? hit.m : /^\d+$/.test(t) ? t.padStart(18, '0') : t;
  };
  const fNovo = numBr(novo.f);
  const okNovo = !!novo.m.trim() && fNovo > 0 && !!novo.ini && !!novo.fim && novo.fim >= novo.ini;
  const add = () => {
    if (!okNovo) return;
    setList([...list, { m: material(novo.m), f: fNovo, ini: novo.ini, fim: novo.fim, ...(novo.obs.trim() ? { obs: novo.obs.trim() } : {}) }]);
    setNovo({ m: '', f: '', ini: today(), fim: '', obs: '' }); setSo('');
  };
  const ler = (f?: File | null) => { if (f) sv.run(async () => setImp(await ctx.lerDaf(f)), 'Planilha lida. Confira e confirme a substituição.'); };

  return (
    <div>
      <p class="note">O DAF multiplica o ADU do item enquanto estiver vigente (início e fim inclusos, na data da rodada). Se houver mais de uma linha vigente para o mesmo item, vale a última da lista.
        Este cadastro substitui o daf.xlsx da carga do dia. A importação de planilha substitui o cadastro inteiro.</p>
      <div class="kpis k5 dafk">
        <div class="kpi"><b>{nf0.format(list.length)}</b><span>Linhas</span></div>
        <div class="kpi"><b>{nf0.format(cnt.vigente)}</b><span>Vigentes em {fd(dia)}</span></div>
        <div class="kpi"><b>{nf0.format(cnt.futuro)}</b><span>Futuras</span></div>
        <div class="kpi"><b>{nf0.format(cnt.vencido)}</b><span>Vencidas</span></div>
        <div class="kpi"><b>{nf0.format(new Set(list.map((x) => x.m)).size)}</b><span>Itens</span></div>
      </div>
      {!sv.ro && <div class="dafimp">
        <label class="btnfile">Importar planilha de DAF<input type="file" accept=".xlsx,.xls" onChange={(e) => { ler((e.target as HTMLInputElement).files?.[0]); (e.target as HTMLInputElement).value = ''; }} /></label>
        <span class="note">Mesmo layout do daf.xlsx: CÓDIGO, DT.INÍCIO, DT.FIM, %, descrição, Unidade.</span>
        {imp && <div class="impok">
          <span><b>{nf0.format(imp.length)}</b> linhas lidas ({nf0.format(imp.filter((x) => dafSituacao(x, dia) === 'vigente').length)} vigentes). Substituir as {nf0.format((ctx.config.daf ?? []).length)} linhas atuais?</span>
          <button type="button" class="primary" disabled={sv.busy} onClick={() => sv.run(async () => { await ctx.saveConfig('daf', imp); setImp(null); }, 'Cadastro de DAF substituído pela planilha.')}>Substituir cadastro</button>
          <button type="button" onClick={() => setImp(null)}>Cancelar</button>
        </div>}
      </div>}
      <div class="filters f3">
        <div><label class="l" for="dq">Buscar material, descrição ou unidade</label><input id="dq" type="search" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></div>
        <div><label class="l" for="ds">Situação</label>
          <select id="ds" value={so} onChange={(e) => setSo((e.target as HTMLSelectElement).value as any)}><option value="vigente">Só vigentes</option><option value="">Todas</option></select></div>
      </div>
      <div class="scroll"><table class="daft">
        <thead><tr><th>Material</th><th>Unidade · descrição</th><th class="n">DAF</th><th>Início</th><th>Fim</th><th>Situação</th><th>Observação</th>{!sv.ro && <th class="act"><span class="sr">Remover</span></th>}</tr></thead>
        <tbody>
          {view.length ? view.map(({ x, i }) => {
            const r = desc.get(x.m); const s = dafSituacao(x, dia);
            return (
              <tr class={s === 'vigente' ? '' : 'done'}>
                <td>{r ? <button type="button" class="link" onClick={() => ctx.open(x.m)}>{cod(x.m)}</button> : cod(x.m)}</td>
                <td class="it2">{(r?.u || x.u) && <b class="un">{r?.u || x.u}</b>}{r ? ` · ${r.d}` : <span class="note"> · fora da rodada</span>}</td>
                <td class="n">{sv.ro ? nf.format(x.f) : <input class="qtd" inputMode="decimal" aria-label={`DAF de ${cod(x.m)}`} value={String(x.f).replace('.', ',')}
                  onChange={(e) => { const n = numBr((e.target as HTMLInputElement).value); if (n > 0) upd(i, { f: n }); }} />}</td>
                <td>{sv.ro ? fd(x.ini) : <input type="date" aria-label="Início" value={x.ini} onChange={(e) => upd(i, { ini: (e.target as HTMLInputElement).value })} />}</td>
                <td>{sv.ro ? fd(x.fim) : <input type="date" aria-label="Fim" value={x.fim} onChange={(e) => upd(i, { fim: (e.target as HTMLInputElement).value })} />}</td>
                <td><span class={`sit-${s}`}>{SIT_DAF[s]}</span></td>
                <td class="obs" title={x.obs}>{x.obs}</td>
                {!sv.ro && <td class="act"><button type="button" class="ico no" title="Remover linha" aria-label={`Remover DAF de ${cod(x.m)}`} onClick={() => setList(list.filter((_, j) => j !== i))}>✗</button></td>}
              </tr>
            );
          }) : <tr><td colSpan={8} class="empty">{list.length ? 'Nenhuma linha com esses filtros.' : 'Cadastro vazio. Importe a planilha de DAF ou inclua linhas abaixo.'}</td></tr>}
        </tbody>
      </table></div>
      {!sv.ro && <form class="dafnovo" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <div><label class="l" for="dn-m">Material</label><input id="dn-m" value={novo.m} onInput={(e) => setNovo({ ...novo, m: (e.target as HTMLInputElement).value })} placeholder="Ex.: 1035172" /></div>
        <div><label class="l" for="dn-f">DAF</label><input id="dn-f" inputMode="decimal" value={novo.f} onInput={(e) => setNovo({ ...novo, f: (e.target as HTMLInputElement).value })} placeholder="Ex.: 1,15" /></div>
        <div><label class="l" for="dn-i">Início</label><input id="dn-i" type="date" value={novo.ini} onInput={(e) => setNovo({ ...novo, ini: (e.target as HTMLInputElement).value })} /></div>
        <div><label class="l" for="dn-x">Fim</label><input id="dn-x" type="date" value={novo.fim} onInput={(e) => setNovo({ ...novo, fim: (e.target as HTMLInputElement).value })} /></div>
        <div class="grow"><label class="l" for="dn-o">Observação</label><input id="dn-o" value={novo.obs} onInput={(e) => setNovo({ ...novo, obs: (e.target as HTMLInputElement).value })} placeholder="Ex.: solicitado por…" /></div>
        <button type="submit" disabled={!okNovo}>Incluir linha</button>
      </form>}
      <div class="row">
        {!sv.ro && <button type="button" class="primary" disabled={!dirty || sv.busy} onClick={() => sv.run(() => ctx.saveConfig('daf', list))}>Salvar DAF</button>}
        {!sv.ro && dirty && <button type="button" onClick={() => setList(ctx.config.daf ?? [])}>Descartar</button>}
        <span class="note" role="status">{sv.ro ? 'Só editores alteram o DAF.' : sv.msg}</span>
      </div>
    </div>
  );
}

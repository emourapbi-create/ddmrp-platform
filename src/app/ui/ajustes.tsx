import { useEffect, useMemo, useState } from 'preact/hooks';
import { type AjusteCad, type AjustesMeta } from '../model';
import type { Ctx } from './ctx';
import { useSaver } from './cadastros';
import { Multi, Pager, cod, fdt, has, nf0, sel as selOf, NONE } from './parts';

const PS = 100;
const brl2 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 4 });
const NUMK: Array<[keyof AjusteCad, string, string]> = [
  ['ltFab', 'LT fab.', 'Lead time de fabricação (dias)'], ['ltNest', 'LT nest', 'Lead time de nesting (dias)'], ['ltTerc', 'LT terc.', 'Lead time de terceiros (dias)'],
  ['cicloDdmrp', 'Ciclo DDMRP', 'Ciclo que soma ao DLT (dias)'], ['ltPmp', 'LT PMP', 'Lead time PMP (dias)'], ['cicloDes', 'Ciclo desej.', 'Ciclo de pedido desejado: verde = ADU × ciclo (dias)'],
  ['diasDem', 'Dias ADU', 'Horizonte de demanda do ADU'],
];
const CALCS: Array<[string, string]> = [['DDMRP', 'DDMRP'], ['MRP', 'MRP'], ['PMP', 'PMP']];
const TIPOS: Array<[string, string]> = [['UTIL', 'Úteis'], ['CORRIDO', 'Corridos']];
const vazio = (): AjusteCad => ({ m: '', calc: 'DDMRP', ltFab: 0, ltNest: 0, ltTerc: 0, cicloDdmrp: 0, ltPmp: 0, cicloDes: 10, diasDem: 25, tipoDia: 'UTIL' });

/** Cadastro dos parâmetros dos itens (antigo ajustes.xlsx). Substitui o arquivo na carga do dia; dá para importar uma base nova. */
export function Ajustes({ ctx }: { ctx: Ctx }) {
  const sv = useSaver(ctx);
  const [meta, setMeta] = useState<AjustesMeta | null>(null);
  const [orig, setOrig] = useState<AjusteCad[]>([]);
  const [list, setList] = useState<AjusteCad[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [imp, setImp] = useState<{ rows: AjusteCad[]; aj: boolean; nCusto: number; semCusto: number; nomes: string } | null>(null);
  const [semC, setSemC] = useState(false);
  const [alertaT, setAlertaT] = useState(false);
  const [impT, setImpT] = useState<{ codes: string[]; antes: number; novos: number; saem: number } | null>(null);
  const [tl, setTl] = useState<{ n: number; at: string; by: string } | null>(null);
  const [tlCodes, setTlCodes] = useState<string[]>([]);
  useEffect(() => { ctx.store.loadTerc().then((t) => { setTl(t.meta); setTlCodes(t.codes); }, () => {}); }, [ctx.store]);
  const [q, setQ] = useState(''); const [calc, setCalc] = useState('DDMRP'); const [td, setTd] = useState(''); const [u, setU] = useState('');
  const [page, setPage] = useState(0);
  const [novo, setNovo] = useState<AjusteCad>(vazio());
  const recarrega = () => ctx.store.loadAjustes().then((a) => { setMeta(a.meta); setOrig(a.rows); setList(a.rows); setCarregando(false); }, (e) => { sv.setMsg('Erro: ' + e.message); setCarregando(false); });
  useEffect(() => { recarrega(); }, [ctx.store]);

  const rowOf = useMemo(() => new Map(ctx.rows.map((r) => [r.m, r])), [ctx.rows]);
  /** Terceirizado pela estrutura (filho imediato na lista), calculado na última rodada; sem LT terc. = alerta. */
  const ehTerc = (a: AjusteCad) => !!rowOf.get(a.m)?.tc;
  const tercSemLt = (a: AjusteCad) => ehTerc(a) && !(a.ltTerc > 0);
  const origOf = useMemo(() => new Map(orig.map((a) => [a.m, JSON.stringify(a)])), [orig]);
  const mudou = (a: AjusteCad) => origOf.get(a.m) !== JSON.stringify(a);
  const nMud = useMemo(() => list.filter(mudou).length + Math.max(0, orig.length - list.length), [list, origOf]);
  const dirty = nMud > 0 || list.length !== orig.length;
  const cnt = useMemo(() => { const c: Record<string, number> = { DDMRP: 0, MRP: 0, PMP: 0, sem: 0, terc: 0, tsl: 0 }; for (const a of list) { c[a.calc] = (c[a.calc] ?? 0) + 1; if (a.calc === 'DDMRP' && !(a.pu ?? 0)) c.sem++; if (a.calc === 'DDMRP' && ehTerc(a)) c.terc++; if (a.calc === 'DDMRP' && tercSemLt(a)) c.tsl++; } return c; }, [list, rowOf]);
  const us = useMemo(() => [...new Set(ctx.rows.map((r) => r.u).filter(Boolean))].sort().map((x) => [x, x] as [string, string]), [ctx.rows]);

  const view = useMemo(() => list.map((a, i) => ({ a, i })).filter(({ a }) => {
    if (calc && (calc === NONE || !selOf(calc).includes(a.calc))) return false;
    if (td && (td === NONE || !selOf(td).includes(a.tipoDia))) return false;
    if (u && !has(u, rowOf.get(a.m)?.u ?? '')) return false;
    if (semC && (a.pu ?? 0) > 0) return false;
    if (alertaT && !tercSemLt(a)) return false;
    if (!q) return true;
    const t = q.trim().toLowerCase();
    return a.m.toLowerCase().includes(t) || cod(a.m).includes(t.replace(/^0+/, '')) || (a.d ?? rowOf.get(a.m)?.d ?? '').toLowerCase().includes(t);
  }), [list, q, calc, td, u, rowOf, semC, alertaT]);
  const pages = Math.max(1, Math.ceil(view.length / PS)); const pg = Math.min(page, pages - 1);
  const slice = view.slice(pg * PS, pg * PS + PS);

  const upd = (i: number, p: Partial<AjusteCad>) => setList(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const num = (v: string) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : 0; };
  const salvar = (rows: AjusteCad[], ok: string) => sv.run(async () => {
    await ctx.store.saveAjustes(rows, ctx.me, (d, t) => sv.setMsg(`Gravando ${d} de ${t}…`));
    await recarrega(); setImp(null); setImpT(null);
  }, ok);
  /** Lê ajustes.xlsx e/ou custo.xlsx. Só ajustes: troca os parâmetros e mantém os custos salvos. Só custo: atualiza o custo dos itens do cadastro. */
  const ler = (kind: 'ajustes' | 'custo', file?: File | null) => {
    if (!file) return;
    const custoF = kind === 'custo' ? file : undefined, ajF = kind === 'ajustes' ? file : undefined;
    const files = [file];
    sv.run(async () => {
      const r = await ctx.lerAjustes({ ajustes: ajF, custo: custoF }, orig.map((a) => a.m), (t) => sv.setMsg(t));
      const puVelho = new Map(orig.map((a) => [a.m, a.pu ?? 0]));
      const puNovo = r.custo ? new Map(r.custo) : null;
      const base = r.rows ?? orig;
      const rows: AjusteCad[] = base.map((a): AjusteCad => { const pu = puNovo ? puNovo.get(a.m) ?? 0 : puVelho.get(a.m) ?? 0; const { pu: _, terc: _t, ...x } = a; return { ...x, ...(pu > 0 ? { pu } : {}) }; });
      setImp({ rows, aj: !!r.rows, nCusto: puNovo ? rows.filter((a) => (a.pu ?? 0) > 0).length : -1, semCusto: rows.filter((a) => a.calc === 'DDMRP' && !(a.pu ?? 0)).length, nomes: files.map((x) => x.name).join(' e ') });
    }, 'Arquivos lidos. Confira e confirme.');
  };
  const material = (s: string) => {
    const t = s.trim(); const hit = ctx.rows.find((r) => r.m === t || cod(r.m) === t.replace(/^0+(?=\d)/, ''));
    return hit ? hit.m : /^\d+$/.test(t) ? t.padStart(18, '0') : t;
  };
  /** Importação à parte do tercerizados.xlsx: guarda a lista; a carga do dia marca o item cujo filho imediato na estrutura está nela (regra V3). */
  const lerT = (f?: File | null) => {
    if (!f) return;
    sv.run(async () => {
      const codes = await ctx.lerTerc(f);
      const antes = new Set(tlCodes), novo = new Set(codes);
      setImpT({ codes, antes: antes.size, novos: codes.filter((c) => !antes.has(c)).length, saem: tlCodes.filter((c) => !novo.has(c)).length });
    }, 'Lista de terceirizados lida. Confira e confirme.');
  };
  const salvarT = (codes: string[]) => sv.run(async () => {
    await ctx.store.saveTerc(codes, ctx.me);
    const t = await ctx.store.loadTerc(); setTl(t.meta); setTlCodes(t.codes); setImpT(null);
  }, 'Lista de terceirizados salva. Os itens são marcados na próxima carga do dia, pela estrutura.');
  const jaExiste = !!novo.m.trim() && list.some((a) => a.m === material(novo.m));
  const dlt = (a: AjusteCad) => a.ltFab + a.ltNest + a.ltTerc + a.cicloDdmrp + a.ltPmp;

  return (
    <div>
      <p class="note">Parâmetros de cada item: lead times, ciclos, horizonte do ADU, se o item entra no cálculo DDMRP e o custo standard usado em todos os valores em R$. Este cadastro substitui o ajustes.xlsx e o custo.xlsx da carga do dia.
        O DLT do item soma estes lead times com PEP e TEM do cadastro SAP (coluna DLT: cadastro + SAP, da última rodada). Ajustes feitos na ficha de um item continuam valendo por cima deste cadastro.</p>
      <div class="kpis k7">
        <div class="kpi"><b>{nf0.format(list.length)}</b><span>Itens no cadastro</span></div>
        {CALCS.map(([k]) => <button type="button" class={`kpi ${calc === k ? 'sel' : ''}`} aria-pressed={calc === k} onClick={() => { setCalc(calc === k ? '' : k); setPage(0); }}><b>{nf0.format(cnt[k] ?? 0)}</b><span>{k}</span></button>)}
        <button type="button" class={`kpi ${semC ? 'sel' : ''}`} aria-pressed={semC} onClick={() => { setSemC(!semC); setPage(0); }}><b class={cnt.sem ? 'atr-t' : ''}>{nf0.format(cnt.sem)}</b><span>DDMRP sem custo</span></button>
        <button type="button" class={`kpi ${alertaT ? 'sel' : ''}`} aria-pressed={alertaT} onClick={() => { setAlertaT(!alertaT); setPage(0); }} title={`${nf0.format(cnt.terc)} itens DDMRP terceirizados`}><b class={cnt.tsl ? 'atr-t' : ''}>{nf0.format(cnt.tsl)}</b><span>Terceirizados sem LT terc.</span></button>
        <div class="kpi"><b class="sm">{meta?.at ? fdt(meta.at) : '·'}</b><span>{meta ? `Atualizado por ${ctx.name(meta.by)}` : 'Sem base importada'}</span></div>
      </div>
      {!sv.ro && <div class="dafimp">
        <div class="imps">
          <label class="btnfile">1. Parâmetros (ajustes.xlsx)<input type="file" accept=".xlsx,.xls" onChange={(e) => { ler('ajustes', (e.target as HTMLInputElement).files?.[0]); (e.target as HTMLInputElement).value = ''; }} /></label>
          <label class="btnfile">2. Custo standard (custo.xlsx)<input type="file" accept=".xlsx,.xls" onChange={(e) => { ler('custo', (e.target as HTMLInputElement).files?.[0]); (e.target as HTMLInputElement).value = ''; }} /></label>
          <label class="btnfile">3. Terceirizados (tercerizados.xlsx)<input type="file" accept=".xlsx,.xls" onChange={(e) => { lerT((e.target as HTMLInputElement).files?.[0]); (e.target as HTMLInputElement).value = ''; }} /></label>
        </div>
        <span class="note">Cada botão atualiza só a sua parte e mantém o resto: parâmetros substituem a lista de itens e os lead times (custos e terceirizados ficam); custo atualiza o custo standard (Prç.standard ÷ por); terceirizados guardam a lista de códigos{tl ? ` (${nf0.format(tl.n)} códigos, ${fdt(tl.at)})` : ' (ainda não importada)'}: na carga do dia, o item com filho imediato na lista vira terceirizado (regra V3) e entra no alerta se estiver sem LT terc.</span>
        {impT && <div class="impok">
          <span>Lista com <b>{nf0.format(impT.codes.length)}</b> códigos terceirizados (antes {nf0.format(impT.antes)}; {nf0.format(impT.novos)} novos, {nf0.format(impT.saem)} saem). Na próxima carga do dia, cada item com algum filho imediato na lista vira terceirizado, e os DDMRP sem LT terc. aparecem no alerta. Confirmar?</span>
          <button type="button" class="primary" disabled={sv.busy} onClick={() => salvarT(impT.codes)}>Confirmar terceirizados</button>
          <button type="button" onClick={() => setImpT(null)}>Cancelar</button>
        </div>}
        {imp && <div class="impok">
          <span>{imp.nomes}: {imp.aj ? <><b>{nf0.format(imp.rows.length)}</b> itens ({nf0.format(imp.rows.filter((a) => a.calc === 'DDMRP').length)} DDMRP) substituem os {nf0.format(orig.length)} atuais</> : <>parâmetros mantidos</>}
            {imp.nCusto >= 0 ? <>; custo standard para <b>{nf0.format(imp.nCusto)}</b> itens</> : <>; custos salvos mantidos</>}; {nf0.format(imp.semCusto)} DDMRP sem custo. Confirmar?</span>
          <button type="button" class="primary" disabled={sv.busy} onClick={() => salvar(imp.rows, 'Base atualizada.')}>Confirmar atualização</button>
          <button type="button" onClick={() => setImp(null)}>Cancelar</button>
        </div>}
      </div>}
      <div class="filters">
        <div><label class="l" for="aq">Buscar material ou descrição</label><input id="aq" type="search" value={q} onInput={(e) => { setQ((e.target as HTMLInputElement).value); setPage(0); }} /></div>
        <Multi id="ac" label="Calcular item" value={calc} onChange={(v) => { setCalc(v); setPage(0); }} options={CALCS} all="Todos" />
        <Multi id="at" label="Tipo de dia" value={td} onChange={(v) => { setTd(v); setPage(0); }} options={TIPOS} all="Todos" />
        {us.length > 0 && <Multi id="au" label="Unidade (da rodada)" value={u} onChange={(v) => { setU(v); setPage(0); }} options={us} all="Todas" />}
      </div>
      {carregando ? <p class="empty" role="status">Carregando o cadastro…</p> : <>
        <div class="scroll"><table class="ajt">
          <colgroup><col style={{ width: '16%' }} /><col style={{ width: '8.5%' }} />{NUMK.map(() => <col />)}<col style={{ width: '7%' }} /><col style={{ width: '9.5%' }} /><col style={{ width: '4.5%' }} /><col style={{ width: '8%' }} />{!sv.ro && <col style={{ width: '40px' }} />}</colgroup>
          <thead><tr><th>Item · descrição</th><th>Calcular</th>{NUMK.map(([, l, t]) => <th class="n" title={t}>{l}</th>)}<th class="n" title="DLT = LT deste cadastro (fab + nest + terc + ciclo DDMRP + LT PMP) + PEP + TEM do cadastro SAP (da última rodada)">DLT · cad. + SAP</th><th class="n" title="Custo standard por unidade (R$)">Custo std</th><th title="Terceirizado pela estrutura: algum filho imediato está na lista de terceirizados (última rodada)">Terc.</th><th>Tipo de dia</th>{!sv.ro && <th class="act"><span class="sr">Remover</span></th>}</tr></thead>
          <tbody>
            {slice.length ? slice.map(({ a, i }) => {
              const r = rowOf.get(a.m);
              return (
                <tr class={mudou(a) ? 'mud' : ''}>
                  <td class="it"><div class="it1">{r ? <button type="button" class="link" onClick={() => ctx.open(a.m)}>{cod(a.m)}</button> : cod(a.m)}</div>
                    <div class="it2" title={a.d ?? r?.d}>{r?.u && <b class="un">{r.u} · </b>}{a.d ?? r?.d ?? ''}</div></td>
                  <td>{sv.ro ? a.calc : <select aria-label={`Calcular ${cod(a.m)}`} value={a.calc} onChange={(e) => upd(i, { calc: (e.target as HTMLSelectElement).value })}>{CALCS.map(([k, l]) => <option value={k}>{l}</option>)}</select>}</td>
                  {NUMK.map(([k, l]) => <td class="n">{sv.ro ? nf0.format(a[k] as number) : <input class={`qtd ${k === 'ltTerc' && tercSemLt(a) ? 'semc' : ''}`} title={k === 'ltTerc' && tercSemLt(a) ? 'Item terceirizado sem lead time de terceiro' : undefined} inputMode="decimal" aria-label={`${l} de ${cod(a.m)}`} value={String(a[k])} onChange={(e) => upd(i, { [k]: num((e.target as HTMLInputElement).value) } as any)} />}</td>)}
                  <td class="n">{(() => {
                    const sap = r ? (r.lt[4] ?? 0) + (r.lt[5] ?? 0) : null;
                    return <span class="dltc" title={r ? `Cadastro ${nf0.format(dlt(a))} + PEP ${nf0.format(r.lt[5] ?? 0)} + TEM ${nf0.format(r.lt[4] ?? 0)} (SAP)` : 'Item fora da rodada: sem PEP/TEM do SAP'}>
                      <b>{sap == null ? nf0.format(dlt(a)) : nf0.format(dlt(a) + sap)}</b>
                      <small>{nf0.format(dlt(a))} + {sap == null ? '·' : nf0.format(sap)}</small></span>;
                  })()}</td>
                  <td class="n">{sv.ro ? ((a.pu ?? 0) > 0 ? brl2.format(a.pu!) : <span class="note">sem custo</span>) : <input class={`qtd ${(a.pu ?? 0) > 0 ? '' : 'semc'}`} inputMode="decimal" aria-label={`Custo standard de ${cod(a.m)}`} placeholder="sem custo" value={(a.pu ?? 0) > 0 ? String(a.pu).replace('.', ',') : ''}
                    onChange={(e) => { const n = num((e.target as HTMLInputElement).value); const { pu: _, ...x } = a; setList(list.map((y, j) => (j === i ? (n > 0 ? { ...x, pu: n } : x) : y))); }} />}</td>
                  <td class="ctr" title={ehTerc(a) ? 'Filho imediato na lista de terceirizados (última rodada)' : undefined}>{ehTerc(a) ? <b class={tercSemLt(a) ? 'atr-t' : ''}>Sim</b> : r ? '' : <span class="note">·</span>}</td>
                  <td>{sv.ro ? (a.tipoDia === 'CORRIDO' ? 'Corridos' : 'Úteis') : <select aria-label={`Tipo de dia de ${cod(a.m)}`} value={a.tipoDia} onChange={(e) => upd(i, { tipoDia: (e.target as HTMLSelectElement).value as any })}>{TIPOS.map(([k, l]) => <option value={k}>{l}</option>)}</select>}</td>
                  {!sv.ro && <td class="act"><button type="button" class="ico no" title="Remover item do cadastro" aria-label={`Remover ${cod(a.m)}`} onClick={() => setList(list.filter((_, j) => j !== i))}>✗</button></td>}
                </tr>
              );
            }) : <tr><td colSpan={14} class="empty">{list.length ? 'Nenhum item com esses filtros.' : 'Cadastro vazio. Atualize a base com o ajustes.xlsx e o custo.xlsx.'}</td></tr>}
          </tbody>
        </table></div>
        <div class="pager"><Pager page={pg} pages={pages} total={view.length} setPage={setPage} /></div>
      </>}
      {!sv.ro && !carregando && <form class="ajnovo" onSubmit={(e) => { e.preventDefault(); if (!novo.m.trim() || jaExiste) return; setList([...list, { ...novo, m: material(novo.m), d: novo.d?.trim() || rowOf.get(material(novo.m))?.d }]); setNovo(vazio()); setQ(novo.m.trim()); setCalc(''); }}>
        <div><label class="l" for="an-m">Novo item (material)</label><input id="an-m" value={novo.m} onInput={(e) => setNovo({ ...novo, m: (e.target as HTMLInputElement).value })} placeholder="Ex.: 1035172" /></div>
        <div><label class="l" for="an-c">Calcular</label><select id="an-c" value={novo.calc} onChange={(e) => setNovo({ ...novo, calc: (e.target as HTMLSelectElement).value })}>{CALCS.map(([k, l]) => <option value={k}>{l}</option>)}</select></div>
        {NUMK.map(([k, l]) => <div><label class="l" for={`an-${k}`}>{l}</label><input id={`an-${k}`} class="qtd" inputMode="decimal" value={String(novo[k])} onInput={(e) => setNovo({ ...novo, [k]: num((e.target as HTMLInputElement).value) })} /></div>)}
        <div><label class="l" for="an-t">Tipo de dia</label><select id="an-t" value={novo.tipoDia} onChange={(e) => setNovo({ ...novo, tipoDia: (e.target as HTMLSelectElement).value as any })}>{TIPOS.map(([k, l]) => <option value={k}>{l}</option>)}</select></div>
        <button type="submit" disabled={!novo.m.trim() || jaExiste} title={jaExiste ? 'Item já está no cadastro' : ''}>Incluir</button>
      </form>}
      <div class="row">
        {!sv.ro && <button type="button" class="primary" disabled={!dirty || sv.busy} onClick={() => salvar(list, 'Parâmetros salvos. Valem a partir da próxima carga do dia.')}>Salvar parâmetros{nMud ? ` (${nf0.format(nMud)} alterados)` : ''}</button>}
        {!sv.ro && dirty && <button type="button" onClick={() => setList(orig)}>Descartar</button>}
        <span class="note" role="status">{sv.ro ? 'Só quem publica a carga altera os parâmetros.' : sv.msg}</span>
      </div>
    </div>
  );
}

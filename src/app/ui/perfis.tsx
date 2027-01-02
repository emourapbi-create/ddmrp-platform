import { useMemo, useState } from 'preact/hooks';
import { AMOSTRAS_PADRAO, completaMatriz, matrixKey, sameProfile, validaPerfil, type FactorProfile, type GroupProfile, type MatrixProfile } from '../../engine';
import type { Ctx } from './ctx';
import { nf0, remember, remembered } from './parts';

const nf = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });

export const TIPO_LABEL: Record<string, string> = {
  'MATERIA-PRIMA': 'Matéria-prima', MANUFATURADO: 'Manufaturado', TERCERIZADO: 'Terceirizado', 'PRODUTO-PRONTO': 'Produto pronto', CONSUMIVEL: 'Consumível',
};
const ORDEM = ['MATERIA-PRIMA', 'TERCERIZADO', 'MANUFATURADO', 'PRODUTO-PRONTO', 'CONSUMIVEL'];
const pick = (p: FactorProfile): FactorProfile => ({
  dltLimInf: p.dltLimInf, dltLimSup: p.dltLimSup, dltS: p.dltS, dltM: p.dltM, dltL: p.dltL,
  varLimInf: p.varLimInf, varLimSup: p.varLimSup, varL: p.varL, varM: p.varM, varH: p.varH,
  amostras: p.amostras ?? AMOSTRAS_PADRAO,
});

/** Cadastro dos perfis de buffer: padrão por unidade × ponto de desacoplamento e a matriz por planejador. */
export function Perfis({ ctx }: { ctx: Ctx }) {
  const { base, matriz } = ctx.config;
  const unidades = useMemo(() => [...new Set(base.map((b) => b.unidade))], [base]);
  const [u, setU0] = useState(remembered('perfis.u'));
  const unidade = unidades.includes(u) ? u : unidades[0] ?? '';
  const setU = (v: string) => { setU0(v); remember('perfis.u', v); };
  const [edit, setEdit] = useState('');
  const [msg, setMsg] = useState('');
  const admin = ctx.canPublish;

  const itens = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of ctx.rows) { const k = matrixKey(r.u, r.t, r.pl); c.set(k, (c.get(k) ?? 0) + 1); }
    return c;
  }, [ctx.rows]);
  const faltam = useMemo(() => completaMatriz(matriz, base,
    ctx.rows.filter((r) => r.pl).map((r) => ({ unidade: r.u, tipoMaterial: r.t, planejador: r.pl }))), [ctx.rows, matriz, base]);

  const save = async (what: 'base' | 'matriz', rows: any[], ok: string) => {
    setMsg('');
    try { await ctx.saveConfig(what, rows); setEdit(''); setMsg(ok); } catch (e: any) { setMsg('Erro: ' + e.message); }
  };

  if (!base.length) return <p class="empty">Os perfis de buffer ainda não foram cadastrados.</p>;

  const tipos = base.filter((b) => b.unidade === unidade).sort((a, b) => ORDEM.indexOf(a.tipoMaterial) - ORDEM.indexOf(b.tipoMaterial));
  return (
    <div>
      <p class="note">Cada unidade tem um padrão por ponto de desacoplamento, replicado para os planejadores que atendem aquela unidade. Um planejador pode ter valores próprios, e um item pode ter faixas próprias na ficha dele.</p>
      {admin && faltam.length > 0 && (
        <div class="callout">
          <span>{nf0.format(faltam.length)} combinação(ões) de unidade, ponto e planejador da rodada ainda não estão na matriz e usam o padrão da unidade.</span>
          <button type="button" class="sm" onClick={() => save('matriz', [...matriz, ...faltam], 'Combinações adicionadas com o padrão da unidade.')}>Adicionar à matriz</button>
        </div>
      )}
      <nav class="subtabs" aria-label="Unidade de negócio">
        {unidades.map((x) => <button type="button" class={x === unidade ? 'on' : ''} aria-pressed={x === unidade} onClick={() => { setU(x); setEdit(''); }}>{x}</button>)}
      </nav>
      <p class="note" role="status">{msg}</p>
      {tipos.map((b) => {
        const kb = `b|${b.unidade}|${b.tipoMaterial}`;
        const plans = matriz.filter((m) => m.unidade === b.unidade && m.tipoMaterial === b.tipoMaterial).sort((x, y) => x.planejador.localeCompare(y.planejador));
        const iguais = plans.filter((p) => sameProfile(p, b));
        return (
          <article class="pcard">
            <header class="row sp">
              <h3>{TIPO_LABEL[b.tipoMaterial] ?? b.tipoMaterial}</h3>
              <span class="note">{plans.length} planejador(es) · {nf0.format(plans.reduce((a, p) => a + (itens.get(matrixKey(p.unidade, p.tipoMaterial, p.planejador)) ?? 0), 0))} itens na rodada</span>
            </header>
            {edit === kb ? (
              <BandEditor value={b} titulo={`Padrão de ${b.unidade}`} replicar={iguais.length} personalizados={plans.length - iguais.length}
                onCancel={() => setEdit('')}
                onSave={(v, rep) => {
                  const nb = base.map((x) => (x === b ? { ...x, ...v } : x));
                  const nm = rep ? matriz.map((m) => (iguais.includes(m) ? { ...m, ...v } : m)) : matriz;
                  save('base', nb, 'Padrão salvo.').then(() => rep && iguais.length ? ctx.saveConfig('matriz', nm).then(() => setMsg(`Padrão salvo e aplicado a ${iguais.length} planejador(es).`)) : undefined)
                    .catch((e) => setMsg('Erro: ' + e.message));
                }} />
            ) : (
              <div class="prow pdef">
                <div><b>Padrão da unidade</b></div>
                <BandView p={b} />
                <div>{admin && <button type="button" class="sm" onClick={() => setEdit(kb)}>Editar</button>}</div>
              </div>
            )}
            {plans.map((p) => {
              const kp = `p|${matrixKey(p.unidade, p.tipoMaterial, p.planejador)}`;
              const igual = sameProfile(p, b);
              return edit === kp ? (
                <BandEditor value={p} titulo={`Planejador ${p.planejador}`} onCancel={() => setEdit('')}
                  onReset={igual ? undefined : () => save('matriz', matriz.map((m) => (m === p ? { ...m, ...pick(b) } : m)), `Planejador ${p.planejador} voltou ao padrão.`)}
                  onSave={(v) => save('matriz', matriz.map((m) => (m === p ? { ...m, ...v } : m)), `Planejador ${p.planejador} salvo.`)} />
              ) : (
                <div class="prow">
                  <div><b>{p.planejador || 'sem planejador'}</b> <span class="note">{nf0.format(itens.get(matrixKey(p.unidade, p.tipoMaterial, p.planejador)) ?? 0)} itens</span>
                    <br /><span class={igual ? 'tag' : 'tag cust'}>{igual ? 'igual ao padrão' : 'personalizado'}</span></div>
                  <BandView p={p} ref0={b} />
                  <div>{admin && <button type="button" class="sm" onClick={() => setEdit(kp)}>Editar</button>}</div>
                </div>
              );
            })}
            {!plans.length && <p class="note">Nenhum planejador com itens nesta combinação.</p>}
          </article>
        );
      })}
      {!admin && <p class="note">Só editores alteram os perfis. Para mudar as faixas de um item, use a ficha do item.</p>}
    </div>
  );
}

/** Leitura compacta das faixas: lead time e variabilidade, cada uma em três zonas com seu fator. */
export function BandView({ p, ref0 }: { p: FactorProfile; ref0?: FactorProfile }) {
  const d = (k: keyof FactorProfile) => (ref0 && ref0[k] !== p[k] ? 'diff' : '');
  return (
    <div class="bands">
      <div class="band3" aria-label="Lead time">
        <span class="bl">Lead time</span>
        <span class={`seg s1 ${d('dltLimInf')} ${d('dltS')}`}>até {nf.format(p.dltLimInf)} d <b>{nf.format(p.dltS)}</b></span>
        <span class={`seg s2 ${d('dltM')}`}>médio <b>{nf.format(p.dltM)}</b></span>
        <span class={`seg s3 ${d('dltLimSup')} ${d('dltL')}`}>acima de {nf.format(p.dltLimSup)} d <b>{nf.format(p.dltL)}</b></span>
      </div>
      <div class="band3" aria-label="Variabilidade">
        <span class="bl">Variabilidade</span>
        <span class={`seg s1 ${d('varLimInf')} ${d('varL')}`}>abaixo de {nf.format(p.varLimInf)} <b>{nf.format(p.varL)}</b></span>
        <span class={`seg s2 ${d('varM')}`}>média <b>{nf.format(p.varM)}</b></span>
        <span class={`seg s3 ${d('varLimSup')} ${d('varH')}`}>acima de {nf.format(p.varLimSup)} <b>{nf.format(p.varH)}</b></span>
      </div>
      <p class={`note bam ${ref0 && (ref0.amostras ?? AMOSTRAS_PADRAO) !== (p.amostras ?? AMOSTRAS_PADRAO) ? 'diff' : ''}`}>Com menos de <b>{nf.format((p.amostras ?? AMOSTRAS_PADRAO) * 100)}%</b> dos dias com consumo, vale o fator neutro (o da faixa média).</p>
    </div>
  );
}

/** Editor das faixas em linguagem do planejador. */
function BandEditor({ value, titulo, onSave, onCancel, onReset, replicar, personalizados }: {
  value: FactorProfile; titulo: string; onSave: (v: FactorProfile, replicar: boolean) => void; onCancel: () => void; onReset?: () => void;
  replicar?: number; personalizados?: number;
}) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(pick(value)).map(([k, x]) => [k, k === 'amostras' ? String(Math.round((x as number) * 1000) / 10).replace('.', ',') : String(x)])));
  const [rep, setRep] = useState(true);
  const [err, setErr] = useState('');
  const inp = (k: keyof FactorProfile, label: string) => (
    <input class="num" inputMode="decimal" aria-label={label} value={v[k] ?? ''} onInput={(e) => setV({ ...v, [k]: (e.target as HTMLInputElement).value })} />
  );
  const submit = () => {
    const out: Record<string, number> = {};
    for (const [k, s] of Object.entries(v)) { const n = Number(s.trim().replace(',', '.')); if (s.trim() === '' || !Number.isFinite(n)) { setErr('Preencha todos os campos com números.'); return; } out[k] = n; }
    out.amostras = Math.round(out.amostras * 10) / 1000;
    const e = validaPerfil(out); if (e) { setErr(e); return; }
    onSave(out as unknown as FactorProfile, rep);
  };
  return (
    <div class="peditor">
      <h4>{titulo}</h4>
      <fieldset>
        <legend>Lead time desacoplado (DLT, em dias) e fator de lead time (LTF)</legend>
        <div class="erow"><span class="z s1">Curto</span> DLT até {inp('dltLimInf', 'DLT curto até')} dias, fator {inp('dltS', 'LTF curto')}</div>
        <div class="erow"><span class="z s2">Médio</span> entre os dois limites, fator {inp('dltM', 'LTF médio')}</div>
        <div class="erow"><span class="z s3">Longo</span> DLT acima de {inp('dltLimSup', 'DLT longo acima de')} dias, fator {inp('dltL', 'LTF longo')}</div>
      </fieldset>
      <fieldset>
        <legend>Variabilidade (desvio ÷ média do consumo diário) e fator de variabilidade (VF)</legend>
        <div class="erow"><span class="z s1">Baixa</span> abaixo de {inp('varLimInf', 'Variabilidade baixa abaixo de')}, fator {inp('varL', 'VF baixa')}</div>
        <div class="erow"><span class="z s2">Média</span> entre os dois limites, fator {inp('varM', 'VF média')}</div>
        <div class="erow"><span class="z s3">Alta</span> acima de {inp('varLimSup', 'Variabilidade alta acima de')}, fator {inp('varH', 'VF alta')}</div>
        <div class="erow"><span>Pouco histórico:</span> com menos de {inp('amostras', 'Mínimo de dias com consumo, em %')} % dos 90 dias com consumo, vale o fator neutro (o da faixa média)</div>
      </fieldset>
      {replicar != null && (
        <label class="chk"><input type="checkbox" checked={rep} onChange={(e) => setRep((e.target as HTMLInputElement).checked)} />
          Aplicar também aos {replicar} planejador(es) que estão iguais ao padrão{personalizados ? ` (os ${personalizados} personalizados não mudam)` : ''}</label>
      )}
      {err && <p class="warn" role="alert">{err}</p>}
      <div class="row">
        <button type="button" class="primary" onClick={submit}>Salvar</button>
        <button type="button" onClick={onCancel}>Cancelar</button>
        {onReset && <button type="button" class="link" onClick={onReset}>Voltar ao padrão da unidade</button>}
      </div>
    </div>
  );
}

export type { GroupProfile, MatrixProfile };

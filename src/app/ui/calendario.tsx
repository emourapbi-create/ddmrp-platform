import { useEffect, useMemo, useState } from 'preact/hooks';
import type { DiaBloqueado } from '../model';
import type { Ctx } from './ctx';
import { useSaver } from './cadastros';
import { fd, nf0, today } from './parts';

const DSEM = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const dsem = (d: string) => DSEM[new Date(d + 'T00:00:00Z').getUTCDay()];

/** Calendário: dias bloqueados (feriados, férias coletivas). Substitui o calendario.xlsx da carga do dia. */
export function Calendario({ ctx }: { ctx: Ctx }) {
  const sv = useSaver(ctx);
  const salvo = ctx.config.calendario ?? [];
  const [list, setList] = useState<DiaBloqueado[]>(salvo);
  useEffect(() => setList(ctx.config.calendario ?? []), [ctx.config.calendario]);
  const [ini, setIni] = useState(''); const [fim, setFim] = useState(''); const [obs, setObs] = useState('');
  const [imp, setImp] = useState<DiaBloqueado[] | null>(null);
  const [passados, setPassados] = useState(false);
  const hoje = today();
  const ord = (l: DiaBloqueado[]) => [...l].sort((a, b) => a.d.localeCompare(b.d));
  const dirty = JSON.stringify(ord(list)) !== JSON.stringify(ord(salvo));
  const view = useMemo(() => ord(list).filter((x) => passados || x.d >= hoje), [list, passados, hoje]);
  const futuros = list.filter((x) => x.d >= hoje).length;

  /** Inclui um dia ou um período (início a fim), sem repetir datas. */
  const add = () => {
    if (!ini) return;
    const a = new Date(ini + 'T00:00:00Z'), b = new Date((fim || ini) + 'T00:00:00Z');
    if (b < a) return;
    const tem = new Set(list.map((x) => x.d)); const novos: DiaBloqueado[] = [];
    for (let d = a; d <= b; d = new Date(d.getTime() + 864e5)) {
      const k = d.toISOString().slice(0, 10);
      if (!tem.has(k)) novos.push(obs.trim() ? { d: k, obs: obs.trim() } : { d: k });
    }
    setList([...list, ...novos]); setIni(''); setFim(''); setObs('');
  };
  const ler = (f?: File | null) => { if (f) sv.run(async () => setImp(await ctx.lerCalendario(f)), 'Planilha lida. Confira e confirme a substituição.'); };

  return (
    <div>
      <p class="note">Dias bloqueados (feriados, férias coletivas). Eles não contam no horizonte do ADU e a data de entrega da NIP nunca cai neles. Fins de semana já são pulados nos itens em dias úteis.
        Este cadastro substitui o calendario.xlsx da carga do dia.</p>
      <div class="kpis calk">
        <div class="kpi"><b>{nf0.format(list.length)}</b><span>Dias bloqueados</span></div>
        <div class="kpi"><b>{nf0.format(futuros)}</b><span>A partir de hoje</span></div>
        <div class="kpi"><b class="sm">{view.find((x) => x.d >= hoje) ? fd(view.find((x) => x.d >= hoje)!.d) : '·'}</b><span>Próximo bloqueio</span></div>
      </div>
      {!sv.ro && <div class="dafimp">
        <label class="btnfile">Importar calendário<input type="file" accept=".xlsx,.xls" onChange={(e) => { ler((e.target as HTMLInputElement).files?.[0]); (e.target as HTMLInputElement).value = ''; }} /></label>
        <span class="note">Layout do calendario.xlsx (uma data por linha, coluna DIAS BLOQUEADOS). Substitui o cadastro inteiro.</span>
        {imp && <div class="impok">
          <span><b>{nf0.format(imp.length)}</b> dias lidos. Substituir os {nf0.format(salvo.length)} dias atuais?</span>
          <button type="button" class="primary" disabled={sv.busy} onClick={() => sv.run(async () => { await ctx.saveConfig('calendario', imp); setImp(null); }, 'Calendário substituído.')}>Substituir</button>
          <button type="button" onClick={() => setImp(null)}>Cancelar</button>
        </div>}
      </div>}
      {!sv.ro && <form class="calnovo" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <div><label class="l" for="cal-i">Dia (ou início do período)</label><input id="cal-i" type="date" value={ini} onInput={(e) => setIni((e.target as HTMLInputElement).value)} /></div>
        <div><label class="l" for="cal-f">Fim do período (opcional)</label><input id="cal-f" type="date" value={fim} min={ini} onInput={(e) => setFim((e.target as HTMLInputElement).value)} /></div>
        <div><label class="l" for="cal-o">Motivo</label><input id="cal-o" value={obs} onInput={(e) => setObs((e.target as HTMLInputElement).value)} placeholder="Ex.: férias coletivas" /></div>
        <button type="submit" disabled={!ini || (!!fim && fim < ini)}>Incluir</button>
      </form>}
      <label class="chk"><input type="checkbox" checked={passados} onChange={(e) => setPassados((e.target as HTMLInputElement).checked)} /> Mostrar dias que já passaram</label>
      <div class="scroll"><table class="calt">
        <thead><tr><th>Data</th><th>Dia da semana</th><th>Motivo</th>{!sv.ro && <th class="act"><span class="sr">Remover</span></th>}</tr></thead>
        <tbody>
          {view.length ? view.map((x) => (
            <tr class={x.d < hoje ? 'done' : ''}>
              <td><b>{fd(x.d)}</b></td><td>{dsem(x.d)}</td>
              <td>{sv.ro ? x.obs ?? '' : <input value={x.obs ?? ''} aria-label={`Motivo de ${fd(x.d)}`} onChange={(e) => { const v = (e.target as HTMLInputElement).value.trim(); setList(list.map((y) => (y.d === x.d ? (v ? { d: y.d, obs: v } : { d: y.d }) : y))); }} />}</td>
              {!sv.ro && <td class="act"><button type="button" class="ico no" title="Remover" aria-label={`Remover ${fd(x.d)}`} onClick={() => setList(list.filter((y) => y.d !== x.d))}>✗</button></td>}
            </tr>
          )) : <tr><td colSpan={4} class="empty">{list.length ? 'Nenhum dia bloqueado daqui para frente.' : 'Calendário vazio. Importe o calendario.xlsx ou inclua dias acima.'}</td></tr>}
        </tbody>
      </table></div>
      <div class="row">
        {!sv.ro && <button type="button" class="primary" disabled={!dirty || sv.busy} onClick={() => sv.run(() => ctx.saveConfig('calendario', ord(list)))}>Salvar calendário</button>}
        {!sv.ro && dirty && <button type="button" onClick={() => setList(salvo)}>Descartar</button>}
        <span class="note" role="status">{sv.ro ? 'Só quem publica a carga altera o calendário.' : sv.msg}</span>
      </div>
    </div>
  );
}

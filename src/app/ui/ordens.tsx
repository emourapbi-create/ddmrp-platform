import type { AppRow } from '../model';
import { fd, nf, nf0 } from './parts';

type Od = [string, string, string, number, string];
const dias = (d: string, hoje: string) => Math.round((Date.parse(hoje) - Date.parse(d)) / 86_400_000);

/** NIPs (o planejamento) e ordens OP/OC (a execução) do item, lado a lado, por data de entrega; atrasadas em destaque. */
export function OrdensItem({ r, hoje }: { r: AppRow; hoje: string }) {
  const od = (r.od ?? []) as Od[];
  const nips = od.filter((x) => x[0] === 'N');
  const ords = od.filter((x) => x[0] !== 'N');
  return (
    <div class="ords2">
      <Quadro titulo="NIPs (planejamento)" cls="q-nip" lista={nips} hoje={hoje} umb={r.umb} vazio="Sem NIPs em aberto." />
      <Quadro titulo="Ordens" cls="q-ord" lista={ords} hoje={hoje} umb={r.umb} tipo
        vazio={r.op == null ? 'Ordens de produção e compra não vieram na carga desta rodada.' : 'Sem OPs nem OCs em aberto.'} />
    </div>
  );
}

function Quadro({ titulo, cls, lista, hoje, umb, tipo, vazio }: { titulo: string; cls: string; lista: Od[]; hoje: string; umb: string; tipo?: boolean; vazio: string }) {
  const late = (d: string) => !!d && d < hoje;
  const tot = lista.reduce((s, x) => s + x[3], 0), atr = lista.reduce((s, x) => s + (late(x[2]) ? x[3] : 0), 0);
  return (
    <section class={`quadro ${cls}`}>
      <header>
        <h4>{titulo}</h4>
        <span><b>{nf0.format(tot)}</b> {umb} em aberto{lista.length ? ` · ${nf0.format(lista.length)} ${tipo ? (lista.length === 1 ? 'ordem' : 'ordens') : (lista.length === 1 ? 'NIP' : 'NIPs')}` : ''}{atr > 0 && <> · <span class="atr-t">{nf0.format(atr)} em atraso</span></>}</span>
      </header>
      {lista.length ? (
        <table class="ordt">
          <thead><tr>{tipo && <th>Tipo</th>}<th>Número</th><th>Entrega</th><th class="n">Qtd.</th><th>Situação</th>{tipo && <th>Detalhe</th>}</tr></thead>
          <tbody>
            {lista.map(([k, n, d, q, x]) => (
              <tr class={late(d) ? 'late' : ''}>
                {tipo && <td><span class={`otp otp-${k}`}>{k === 'P' ? 'OP' : 'OC'}</span></td>}
                <td>{n || '·'}</td>
                <td>{d ? fd(d) : '·'}</td>
                <td class="n">{nf.format(q)}</td>
                <td>{late(d) ? <b class="atr-t">{nf0.format(dias(d, hoje))} d atraso</b> : d === hoje ? <span class="note">hoje</span> : d ? <span class="note">em {nf0.format(-dias(d, hoje))} d</span> : '·'}</td>
                {tipo && <td class="note" title={x}>{x}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p class="note">{vazio}</p>}
    </section>
  );
}

/** Botão "+" que abre (e "−" que fecha) as NIPs e ordens do item na própria tabela. */
export function Mais({ on, onClick }: { on: boolean; onClick: () => void }) {
  return <button type="button" class="mais" aria-expanded={on} aria-label={on ? 'Fechar NIPs e ordens do item' : 'Ver NIPs e ordens do item'} title={on ? 'Fechar NIPs e ordens' : 'Ver NIPs e ordens em aberto'} onClick={(e) => { e.stopPropagation(); onClick(); }}>{on ? '−' : '+'}</button>;
}

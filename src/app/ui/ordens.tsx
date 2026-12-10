import type { AppRow } from '../model';
import { fd, nf, nf0 } from './parts';

const TIPO: Record<string, string> = { N: 'NIP', P: 'OP', C: 'OC' };
const dias = (d: string, hoje: string) => Math.round((Date.parse(hoje) - Date.parse(d)) / 86_400_000);

/** NIPs e ordens (OPs, OCs) em aberto do item, por data de entrega; atrasadas em destaque. */
export function OrdensItem({ r, hoje }: { r: AppRow; hoje: string }) {
  const od = r.od ?? [];
  if (!od.length) return <p class="note">{r.op == null ? 'Sem NIPs em aberto. Ordens de produção e compra não vieram na carga desta rodada.' : 'Sem NIPs nem ordens em aberto.'}</p>;
  const tot = (k: string, atr: boolean) => od.reduce((s, x) => s + (x[0] === k && (!atr || (x[2] && x[2] < hoje)) ? x[3] : 0), 0);
  return (
    <div class="ords">
      <ul class="mini">
        {(['N', 'P', 'C'] as const).map((k) => od.some((x) => x[0] === k) && (
          <li><b>{TIPO[k]}</b> {nf0.format(tot(k, false))} em aberto{tot(k, true) > 0 && <> · <span class="atr-t">{nf0.format(tot(k, true))} em atraso</span></>}</li>
        ))}
      </ul>
      <table class="ordt">
        <thead><tr><th>Tipo</th><th>Número</th><th>Entrega</th><th class="n">Quantidade</th><th>Situação</th><th>Detalhe</th></tr></thead>
        <tbody>
          {od.map(([k, n, d, q, x]) => {
            const late = !!d && d < hoje;
            return (
              <tr class={late ? 'late' : ''}>
                <td><span class={`otp otp-${k}`}>{TIPO[k] ?? k}</span></td>
                <td>{n || '·'}</td>
                <td>{d ? fd(d) : '·'}</td>
                <td class="n">{nf.format(q)} {r.umb}</td>
                <td>{late ? <b class="atr-t">{nf0.format(dias(d, hoje))} d em atraso</b> : d === hoje ? <span class="note">hoje</span> : d ? <span class="note">em {nf0.format(-dias(d, hoje))} d</span> : '·'}</td>
                <td class="note">{x}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

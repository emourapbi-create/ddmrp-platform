/// <reference lib="webworker" />
/** Worker do artefato: lê os XLSX no navegador, roda o piloto e devolve linhas enxutas. Nada sai do computador. */
import * as XLSX from 'xlsx';
import * as P from '../pipeline';

let last: P.PilotRow[] = [];
const post = (m: any, t?: Transferable[]) => (self as any).postMessage(m, t ?? []);

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data;
  try {
    if (msg.type === 'run') {
      const f = msg.files as Record<string, ArrayBuffer>;
      const step = (s: string) => post({ type: 'progress', text: s });
      const hoje = new Date(msg.hoje + 'T00:00:00Z');
      step('Lendo cadastro e ajustes'); const cadastro = P.parseCadastro(f.cadastro); const ajustes = P.parseAjustes(f.ajustes);
      step('Lendo parâmetros de grupo, DAF e calendário');
      const grupos = P.parseGrupos(f.grupos); const daf = P.parseDaf(f.daf); const bloqueados = P.parseCalendario(f.calendario);
      step('Lendo estrutura'); const estrutura = P.parseEstrutura(f.estrutura);
      step('Lendo carteira de demanda'); const carteira = P.parseCarteira(f.demanda);
      step('Lendo estoque, kanban e NIPs');
      const estoque = P.parseEstoque(f.estoque); const kanban = P.parseKanban(f.kanban); const nips = P.parseNips(f.nips);
      step('Calculando buffers');
      last = P.runPilot({ hoje, cadastro, ajustes, grupos, daf, bloqueados, estrutura, carteira, estoque, kanban, nips });
      post({ type: 'done', rows: last.map((r) => ({
        m: r.material, d: r.item.descricao, u: r.item.unidade, t: r.item.tipoMaterial, umb: r.item.umb,
        dlt: r.dlt, adu: r.aduAjustado, daf: r.daf, hml: r.hml, lms: r.lms,
        tor: r.tor, toy: r.toy, tog: r.tog, est: r.estoque, nips: r.nips, fl: r.fluxoLiquido,
        pr: r.prioridade, z: r.zona, nip: r.nipSugerida, de: r.dataEntrega, err: r.erro ?? '',
      })) });
    } else if (msg.type === 'txt') {
      post({ type: 'file', name: msg.name, data: P.cargaTxt(last) });
    } else if (msg.type === 'xlsx') {
      const rows = last.map((r) => ({
        Material: r.material, Descrição: r.item.descricao, Unidade: r.item.unidade, Tipo: r.item.tipoMaterial, UMB: r.item.umb,
        DLT: r.dlt, 'Dias demanda': r.diasDemanda, 'Tipo de dia': r.tipoDia, ADU: r.adu, DAF: r.daf, 'ADU ajustado': r.aduAjustado,
        HML: r.hml, LMS: r.lms, Vermelho: r.r, Amarelo: r.y, Verde: r.g, TOR: r.tor, TOY: r.toy, TOG: r.tog,
        Estoque: r.estoque, NIPs: r.nips, 'Fluxo líquido': r.fluxoLiquido, 'Prioridade %': r.prioridade, Zona: r.zona,
        'NIP sugerida': r.nipSugerida, 'Data entrega': r.nipSugerida > 0 ? r.dataEntrega : '', Erro: r.erro ?? '',
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'DDMRP');
      const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
      post({ type: 'file', name: msg.name, data: buf }, [buf]);
    }
  } catch (e: any) {
    post({ type: 'error', text: e?.message ?? String(e) });
  }
};

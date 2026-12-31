/// <reference lib="webworker" />
/** Worker da aplicação: lê os XLSX do dia no navegador, roda o motor e monta o Excel de saída. */
import * as XLSX from 'xlsx';
import * as P from '../pipeline';
import { aderencia, atrasoDisparo, toAppRow, type AppRow, type Decision } from './model';

const post = (m: any, t?: Transferable[]) => (self as any).postMessage(m, t ?? []);
/** Base do processo aberto, já descompactada (evita reenviar a cada recálculo). */
let cache: { id: string; base: P.PilotBase } | null = null;

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data;
  try {
    if (msg.type === 'prepare') {
      // Carga do dia: lê os relatórios e monta a base do processo (sem parâmetros) e o log de inconsistências.
      const f = msg.files as Record<string, ArrayBuffer>;
      const step = (s: string) => post({ type: 'progress', text: s });
      const hoje = new Date(msg.hoje + 'T00:00:00Z');
      const ajustes = msg.ajustes as P.PilotInputs['ajustes'];
      step('Lendo cadastro'); const cadastro = P.parseCadastro(f.cadastro);
      step('Lendo estrutura'); const estrutura = P.parseEstrutura(f.estrutura);
      step('Lendo carteira de demanda'); const carteira = P.parseCarteira(f.demanda);
      step('Lendo estoque, kanban e NIPs');
      const estoque = P.parseEstoque(f.estoque); const kanban = P.parseKanban(f.kanban); const nips = P.parseNips(f.nips);
      let consumo: Map<string, Map<string, number>> | undefined, consumoDesde: string | undefined;
      if (f.consumo) {
        step('Lendo consumo real (arquivo grande, pode levar alguns segundos)');
        const ate = new Date(hoje.getTime() - 86_400_000).toISOString().slice(0, 10), desde = new Date(hoje.getTime() - P.DIAS_CALIBRA * 86_400_000).toISOString().slice(0, 10);
        const tot = f.consumo.byteLength * 7.5;
        const c = await P.parseConsumoStream(f.consumo, desde, ate, (n) => step(`Lendo consumo real ${Math.min(99, Math.round(n / tot * 100))}%`));
        consumo = c.porDia; consumoDesde = c.primeira > desde ? c.primeira : desde;
      }
      let ordens: Map<string, P.OrdensAbertas> | undefined;
      if (f.ops || f.ocs) {
        step('Lendo ordens abertas'); ordens = new Map();
        if (f.ops) P.parseOps(f.ops, ordens);
        if (f.ocs) P.parseOcs(f.ocs, ordens);
      }
      const terceirizados = msg.terc?.length ? new Set<string>(msg.terc) : undefined;
      step('Montando a base do dia');
      const base = P.prepareBase({ hoje, cadastro, ajustes, estrutura, carteira, estoque, kanban, nips, ordens, consumo, consumoDesde, terceirizados });
      const dd = P.dedupCadastro(cadastro);
      const cad = new Map(cadastro.map((c) => [c.material, c]));
      const log = P.inconsistencias(cadastro, ajustes, carteira, estrutura, dd.duplicados)
        .map((x) => { const c = cad.get(x.material); return { ...x, ...(c?.unidade ? { u: c.unidade } : {}), ...(c?.planejador ? { pl: c.planejador } : {}) }; });
      const packed = P.packBase(base);
      cache = { id: msg.procId ?? '', base };
      post({ type: 'done', base: packed, hoje: base.hoje, n: base.itens.length, log });
    } else if (msg.type === 'compute') {
      // Cálculo sobre a base do processo com os parâmetros informados (versão de trabalho ou versão salva).
      const step = (s: string) => post({ type: 'progress', text: s });
      if (msg.base) cache = { id: msg.procId, base: P.unpackBase(msg.hoje, msg.base) };
      if (!cache || cache.id !== msg.procId) throw new Error('Base do processo não carregada.');
      const m = msg.master ?? {};
      if (!m.base?.length) throw new Error('Sem perfis de buffer cadastrados. Cadastre-os em Cadastros › Perfis de buffer.');
      step('Calculando buffers');
      const hoje = msg.hoje as string;
      const daf = ((msg.daf ?? []) as Array<{ m: string; f: number; ini: string; fim: string }>).map((x) => ({ material: x.m, fator: x.f, inicio: new Date(x.ini + 'T00:00:00Z'), fim: new Date(x.fim + 'T00:00:00Z') }));
      const bloqueados = new Set<string>(((msg.calendario ?? []) as Array<{ d: string }>).map((x) => x.d));
      const master = { base: m.base ?? [], matriz: m.matriz ?? [], itens: new Map<string, any>(m.itens ?? []) };
      const custo: Map<string, number> | undefined = msg.custo ? new Map(msg.custo as Array<[string, number]>) : undefined;
      const aduFixa = new Map<string, number>();
      for (const x of (msg.adufixa ?? []) as Array<{ m: string; a: number; ini: string; fim: string }>) if (x.ini <= hoje && hoje <= x.fim && x.a >= 0) aduFixa.set(x.m, x.a);
      const rows = P.computeBase(cache.base, { ajustes: msg.ajustes, grupos: [], daf, bloqueados, master, custo, aduFixa });
      const semPerfil = rows.filter((r) => r.erro && /perfil/i.test(r.erro)).map((r) => ({ tipo: 'semPerfil', material: r.material, detalhe: `${r.item.unidade} / ${r.item.tipoMaterial}`, u: r.item.unidade, ...(r.item.planejador ? { pl: r.item.planejador } : {}) }));
      post({ type: 'done', rows: rows.map(toAppRow), semPerfil });
    } else if (msg.type === 'ajustes') {
      // Importação do cadastro de parâmetros dos itens: ajustes.xlsx e/ou custo.xlsx (só o custo dos itens do cadastro).
      const step = (t: string) => post({ type: 'progress', text: t });
      let rows: any[] | undefined;
      if (msg.ajustes) {
        step('Lendo parâmetros (ajustes)');
        const raw = P.readSheet(msg.ajustes).filter((r: any) => r.MATERIAL != null && String(r.MATERIAL).trim());
        const desc = new Map(raw.map((r: any) => [String(r.MATERIAL).trim(), String(r['DESCRIÇÃO'] ?? '').trim()]));
        rows = P.parseAjustes(msg.ajustes).map((a) => ({ m: a.material, ...(desc.get(a.material) ? { d: desc.get(a.material) } : {}), calc: a.calcular.toUpperCase(),
          ltFab: a.ltFab || 0, ltNest: a.ltNest || 0, ltTerc: a.ltTerc || 0, cicloDdmrp: a.cicloDdmrp || 0, ltPmp: a.ltPmp || 0, cicloDes: a.cicloDesejado || 0, diasDem: a.diasDemanda || 0, tipoDia: a.tipoDia }));
      }
      let custo: Array<[string, number]> | undefined;
      if (msg.custo) {
        step('Lendo custos (custo standard)');
        const c = P.parseCusto(msg.custo);
        const mats: string[] = rows ? rows.map((r) => r.m) : msg.materiais ?? [];
        custo = mats.map((m) => [m, Math.round((c.get(m) ?? 0) * 1e4) / 1e4]);
      }
      post({ type: 'done', rows, custo });
    } else if (msg.type === 'terc') {
      // tercerizados.xlsx: Material com SuE 30 (subcontratação). A marcação do item pai (filho imediato na lista) é feita na carga do dia, com a estrutura.
      const lista = [...new Set(P.readSheet(msg.file).map((r: any) => String(r.Material ?? '').trim()).filter(Boolean))];
      post({ type: 'done', codes: lista });
    } else if (msg.type === 'calendario') {
      post({ type: 'done', rows: [...P.parseCalendario(msg.file)].sort().map((d) => ({ d })) });
    } else if (msg.type === 'daf') {
      // Importação do cadastro de DAF (mesmo layout do daf.xlsx do modelo antigo).
      const iso = (d: Date) => d.toISOString().slice(0, 10);
      const rows = P.parseDaf(msg.file).filter((r) => r.material && r.fator > 0)
        .map((r) => ({ m: r.material, f: Math.round(r.fator * 1e4) / 1e4, ini: iso(r.inicio), fim: iso(r.fim), ...(r.unidade ? { u: r.unidade } : {}), ...(r.obs ? { obs: r.obs } : {}) }));
      post({ type: 'done', rows });
    } else if (msg.type === 'sheet') {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(msg.rows), msg.sheet ?? 'Dados');
      const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
      post({ type: 'file', name: msg.name, data: buf }, [buf]);
    } else if (msg.type === 'xlsx') {
      const rows = msg.rows as AppRow[];
      const dec = new Map((msg.decisions as Decision[]).map((d) => [d.m, d]));
      const names = msg.names as Record<string, string>;
      const out = rows.map((r) => {
        const d = dec.get(r.m);
        return {
          Material: r.m, Descrição: r.d, Unidade: r.u, Planejador: r.pl, 'Origem do perfil': r.po, 'Alterado no cadastro': r.alt.join(', '), Tipo: r.t, Família: r.fam, UMB: r.umb,
          DLT: r.dlt, 'Dias demanda': r.dd, 'Tipo de dia': r.td, 'ADU ajustado': r.adu, DAF: r.daf, HML: r.hml, LMS: r.lms,
          TOR: r.tor, TOY: r.toy, TOG: r.tog, Estoque: r.est, NIPs: r.ab, 'Fluxo líquido': r.fl,
          'Prioridade %': Math.round(r.pr * 1000) / 10, 'Custo unitário': r.pu || '', Zona: r.z, 'NIP sugerida': r.sug || '', 'Entrega sugerida': r.sug > 0 ? r.de : '', 'Disparo além do verde': atrasoDisparo(r).excedente ? Math.round(atrasoDisparo(r).excedente) : '', '% do amarelo consumido': atrasoDisparo(r).excedente && Number.isFinite(atrasoDisparo(r).pctAmarelo) ? Math.round(atrasoDisparo(r).pctAmarelo * 1000) / 10 : '', 'Excesso OTOG': r.tog > 0 && r.fl > r.tog ? Math.round(r.fl - r.tog) : '', 'OPs abertas': r.op ?? '', 'OCs abertas': r.oc ?? '', 'Aderência': ({ abrir: 'Abrir ordem', ok: 'OK', corte: 'Potencial de corte', sem: '' } as const)[aderencia(r).st], 'Diferença ordens x planejado': r.op == null ? '' : aderencia(r).dif,
          Decisão: d?.st ?? (r.sug > 0 ? 'pendente' : ''), 'Qtd decidida': d && d.st !== 'recusada' ? d.q : '',
          'Entrega decidida': d && d.st !== 'recusada' ? d.de : '', Motivo: d?.mot ?? '', 'Decidido por': d ? names[d.by] ?? '' : '',
          'Decidido em': d?.at ?? '', Erro: r.err,
        };
      });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(out), 'DDMRP');
      const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
      post({ type: 'file', name: msg.name, data: buf }, [buf]);
    }
  } catch (e: any) {
    post({ type: 'error', text: e?.message ?? String(e) });
  }
};

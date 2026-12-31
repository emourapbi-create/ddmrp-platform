import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { TOOLS, dominio, executa } from '../assist';
import type { Ctx } from './ctx';
import { fd } from './parts';
import { TIPO_LABEL } from './perfis';

type Msg = { role: 'user' | 'assistant'; content: string };
const KEY = 'ddmrp.chat';

const SUGESTOES = [
  'Onde estão as maiores oportunidades de redução de estoque hoje?',
  'Quais itens estão em vermelho com NIP ou OP atrasada?',
  'Compare as unidades: OTOG, críticos e aderência.',
  'Quais disparos estão comendo o amarelo e quanto isso vale?',
  'Quais itens têm DAF e quanto o DAF pesa no TOG?',
];

function instrucoes(ctx: Ctx) {
  const run = ctx.runs.find((r) => r.id === ctx.runId);
  const dom = dominio(ctx.rows);
  return [
    'Você é o assistente de planejamento DDMRP da Bruning, dentro da aplicação do planejador. Responda sempre em português do Brasil, curto e direto, como um colega analista.',
    `Rodada aberta: ${run ? fd(run.hoje) : ctx.runId} (${ctx.rows.length} itens). Valores em R$ usam o custo standard por unidade de medida básica.`,
    ctx.meus.size ? `O usuário trabalha com os planejadores MRP ${[...ctx.meus].join(', ')}. Se ele disser "meus itens", filtre por esses planejadores.` : '',
    `Unidades: ${dom.unidades.join(', ')}. Desacoplamentos: ${dom.desacoplamentos.map((t) => `${t} (${TIPO_LABEL[t] ?? t})`).join(', ')}. Planejadores: ${dom.planejadores.join(', ')}.`,
    'Regras do modelo: buffer = vermelho (TOR), amarelo (TOY), verde (TOG); fluxo líquido (FL) = estoque + NIPs abertas; zona pelo FL; disparo = TOG − FL quando FL ≤ TOY. OTOG = FL acima do TOG (excesso de planejamento). Execução olha só o estoque físico: crítico até TOR/2, alerta inferior até TOR, OK até TOR + verde (estoque máximo), excesso acima; estoque médio esperado, no centro da faixa, = TOR + verde/2. Disparo maior que o verde "come o amarelo" (atraso do disparo). Aderência: ordens abertas (OP+OC) contra NIPs + disparo; "abrir" = faltam ordens, "corte" = ordens a mais.',
    'Use SEMPRE as ferramentas para buscar números; nunca invente valores. Prefira poucas chamadas bem filtradas. Quando listar itens, escreva o código do material como aparece nos dados (ele vira link na tela). Traga o valor em R$ e diga o que fazer (ex.: rever disparo, segurar OP, revisar DAF). Use tabelas markdown curtas quando ajudar. Não use cabeçalhos grandes.',
  ].filter(Boolean).join('\n');
}

/* ---------- markdown mínimo, sem HTML: negrito, itálico, código, listas, tabelas, materiais como link ---------- */
function inline(s: string, link: (t: string) => ComponentChildren | null): ComponentChildren[] {
  const out: ComponentChildren[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;
  let i = 0, m: RegExpExecArray | null;
  const txt = (t: string) => {
    const parts = t.split(/(\b[0-9A-Z][0-9A-Z.\-]{4,}\b)/g);
    parts.forEach((p, k) => { const l = k % 2 ? link(p) : null; out.push(l ?? p); });
  };
  while ((m = re.exec(s))) {
    if (m.index > i) txt(s.slice(i, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(<b>{inline(t.slice(2, -2), link)}</b>);
    else if (t.startsWith('`')) { const l = link(t.slice(1, -1)); out.push(l ?? <code>{t.slice(1, -1)}</code>); }
    else out.push(<i>{t.slice(1, -1)}</i>);
    i = m.index + t.length;
  }
  if (i < s.length) txt(s.slice(i));
  return out;
}

function Md({ text, link }: { text: string; link: (t: string) => ComponentChildren | null }) {
  const lines = text.split('\n');
  const blocks: ComponentChildren[] = [];
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(lines[i].trim().slice(1, -1).split('|').map((c) => c.trim())); i++; }
      const body = rows.filter((r) => !r.every((c) => /^:?-{2,}:?$/.test(c)));
      const [head, ...rest] = body;
      const num = (c: string) => !link(c) && /^[-+]?[R$\s]*[\d.,]+\s*(%|mi|mil|d|dias)?$/.test(c);
      blocks.push(<div class="scroll"><table class="chatt"><thead><tr>{head.map((c) => <th>{inline(c, link)}</th>)}</tr></thead><tbody>{rest.map((r) => <tr>{r.map((c) => <td class={num(c) ? 'n' : ''}>{inline(c, link)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ord = /^\s*\d+\./.test(l); const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, '')); i++; }
      const li = items.map((t) => <li>{inline(t, link)}</li>);
      blocks.push(ord ? <ol>{li}</ol> : <ul>{li}</ul>);
      continue;
    }
    if (!l.trim()) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*\|/.test(lines[i]) && !/^\s*([-*]|\d+\.)\s+/.test(lines[i])) { para.push(lines[i].replace(/^#+\s*/, '')); i++; }
    blocks.push(<p>{para.flatMap((p, k) => (k ? [<br />, ...inline(p, link)] : inline(p, link)))}</p>);
  }
  return <>{blocks}</>;
}

const NOMES: Record<string, string> = { resumo: 'indicadores', listar_itens: 'itens', agrupar: 'comparação por grupo', detalhe_item: 'ficha do item' };

export function Assistente({ ctx }: { ctx: Ctx }) {
  const [sample, setSample] = useState<any>(undefined);
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]'); } catch { return []; } });
  const [txt, setTxt] = useState('');
  const [busy, setBusy] = useState(false);
  const [parcial, setParcial] = useState('');
  const [passos, setPassos] = useState<string[]>([]);
  const [erro, setErro] = useState('');
  const ab = useRef<AbortController | null>(null);
  const fim = useRef<HTMLDivElement>(null);
  const ult = useRef('');

  useEffect(() => { let vivo = true; (window.claude?.use('sample') ?? Promise.resolve(null)).then((s) => vivo && setSample(() => s)).catch(() => vivo && setSample(null)); return () => { vivo = false; }; }, []);
  useEffect(() => { try { sessionStorage.setItem(KEY, JSON.stringify(msgs.slice(-30))); } catch { /* */ } }, [msgs]);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [msgs, parcial, passos]);

  const codigos = useMemo(() => { const m = new Map<string, string>(); for (const r of ctx.rows) { m.set(r.m, r.m); m.set(r.m.replace(/^0+(?=\d)/, ''), r.m); } return m; }, [ctx.rows]);
  const link = (t: string) => { const m = codigos.get(t); return m ? <button type="button" class="link" onClick={() => ctx.open(m)}>{t}</button> : null; };

  async function enviar(q: string) {
    q = q.trim(); if (!q || busy || !sample) return;
    const hist: Msg[] = [...msgs, { role: 'user', content: q }];
    setMsgs(hist); setTxt(''); setBusy(true); setParcial(''); ult.current = ''; setPassos([]); setErro('');
    const ctl = new AbortController(); ab.current = ctl;
    const envio = hist.map((m, i) => (i === 0 ? { ...m, content: `${instrucoes(ctx)}\n\n---\nPergunta do planejador:\n${m.content}` } : m));
    const tools = TOOLS.map((t) => ({ ...t, inputSchema: t.inputSchema as any, execute: async (input: any) => {
      setPassos((p) => [...p, NOMES[t.name] ?? t.name]);
      return executa(t.name, input, ctx.rows, ctx.decisions);
    } }));
    try {
      const r = await sample(envio, { tools, signal: ctl.signal, cache: false, modelTier: 'default', onText: ({ text }: { text: string }) => { ult.current = text; setParcial(text); } });
      setMsgs([...hist, { role: 'assistant', content: r.text || '(sem resposta)' }]);
    } catch (e: any) {
      if (e?.name === 'AbortError' || ctl.signal.aborted) setMsgs([...hist, { role: 'assistant', content: (ult.current || '') + '\n\n*(interrompido)*' }]);
      else if (e?.code === 'not_granted') { setErro('O acesso ao Claude não foi liberado para esta página.'); setMsgs(msgs); }
      else if (e?.code === 'rate_limited') { setErro('Muitas perguntas seguidas. Espere um pouco e tente de novo.'); setMsgs(msgs); setTxt(q); }
      else { setErro(e?.message || 'Não consegui responder agora.'); if (e?.text) setMsgs([...hist, { role: 'assistant', content: e.text }]); else { setMsgs(msgs); setTxt(q); } }
    } finally { setBusy(false); setParcial(''); ab.current = null; }
  }

  if (sample === null) return <p class="empty">O assistente não está disponível nesta visualização. Abra a aplicação pelo Claude para conversar com os dados.</p>;
  if (!ctx.rows.length) return <p class="empty">Nenhuma rodada aberta para analisar.</p>;

  return (
    <section class="chat">
      <div class="chatlog" aria-live="polite">
        {!msgs.length && (
          <div class="chatvazio">
            <p class="lead">Pergunte sobre a rodada aberta: oportunidades, riscos, comparações entre unidades e planejadores, ou um item específico. O assistente consulta os dados da tela e responde com os números.</p>
            <div class="chips">{SUGESTOES.map((s) => <button type="button" class="chipq" disabled={!sample} onClick={() => enviar(s)}>{s}</button>)}</div>
          </div>
        )}
        {msgs.map((m) => (m.role === 'user'
          ? <div class="cm cu"><p>{m.content}</p></div>
          : <div class="cm ca"><Md text={m.content} link={link} /></div>))}
        {busy && (
          <div class="cm ca">
            {passos.length > 0 && <p class="note">Consultando {passos.join(', ')}…</p>}
            {parcial ? <Md text={parcial} link={link} /> : !passos.length && <p class="note">Pensando…</p>}
          </div>
        )}
        <div ref={fim} />
      </div>
      {erro && <p class="warn" role="alert">{erro}</p>}
      <form class="chatin" onSubmit={(e) => { e.preventDefault(); enviar(txt); }}>
        <label class="sr" for="chatq">Pergunta</label>
        <textarea id="chatq" rows={2} value={txt} placeholder={sample === undefined ? 'Conectando ao Claude…' : 'Ex.: quais itens do 505 estão em excesso e quanto valem?'}
          onInput={(e) => setTxt((e.target as HTMLTextAreaElement).value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(txt); } }} />
        {busy ? <button type="button" onClick={() => ab.current?.abort()}>Parar</button> : <button type="submit" class="primary" disabled={!txt.trim() || !sample}>Enviar</button>}
        {msgs.length > 0 && !busy && <button type="button" onClick={() => { setMsgs([]); setErro(''); }}>Nova conversa</button>}
      </form>
    </section>
  );
}

/**
 * Leitura em fluxo de planilhas XLSX muito grandes (ex.: consumo.xlsx do SAP, ~1 milhão de linhas e
 * ~800 MB de XML), que estouram o limite de texto do navegador/Node quando lidas inteiras pelo SheetJS.
 * Lê o ZIP direto (diretório central), descompacta só a aba e as strings compartilhadas com
 * DecompressionStream e percorre as linhas em pedaços, entregando um array de valores por linha.
 */

interface ZipEntry { name: string; method: number; csize: number; offset: number }

function zipEntries(buf: Uint8Array): ZipEntry[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Arquivo XLSX inválido (ZIP sem diretório central).');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: ZipEntry[] = [];
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Arquivo XLSX inválido (diretório central).');
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const offset = dv.getUint32(p + 42, true);
    out.push({ name: dec.decode(buf.subarray(p + 46, p + 46 + nl)), method, csize, offset });
    p += 46 + nl + xl + cl;
  }
  return out;
}

/** Texto de uma entrada do ZIP, em pedaços. */
async function* entryText(buf: Uint8Array, e: ZipEntry): AsyncGenerator<string> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const start = e.offset + 30 + dv.getUint16(e.offset + 26, true) + dv.getUint16(e.offset + 28, true);
  const raw = buf.subarray(start, start + e.csize);
  if (e.method === 0) { yield new TextDecoder().decode(raw); return; }
  const CH = 1 << 20;
  const src = new ReadableStream<Uint8Array>({
    start(c) { for (let i = 0; i < raw.length; i += CH) c.enqueue(raw.slice(i, i + CH)); c.close(); },
  });
  const reader = src.pipeThrough(new DecompressionStream('deflate-raw') as any).pipeThrough(new TextDecoderStream() as any).getReader() as ReadableStreamDefaultReader<string>;
  for (;;) { const { done, value } = await reader.read(); if (done) break; yield value; }
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = (s: string) => (s.includes('&') ? s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, x) =>
  ENT[x] ?? String.fromCodePoint(x[1] === 'x' || x[1] === 'X' ? parseInt(x.slice(2), 16) : parseInt(x.slice(1), 10))) : s);

/** Percorre os elementos <tag>…</tag> de um texto em pedaços. */
async function* elements(chunks: AsyncGenerator<string>, close: string): AsyncGenerator<string> {
  let rest = '';
  for await (const c of chunks) {
    rest += c;
    const last = rest.lastIndexOf(close);
    if (last < 0) continue;
    const cut = last + close.length;
    yield rest.slice(0, cut);
    rest = rest.slice(cut);
  }
  if (rest) yield rest;
}

const colIdx = (ref: string) => { let n = 0; for (const ch of ref) { const c = ch.charCodeAt(0); if (c < 65 || c > 90) break; n = n * 26 + c - 64; } return n - 1; };

/**
 * Percorre a primeira aba linha a linha. Strings compartilhadas e inline viram texto; números ficam number.
 * O callback recebe o índice da linha (0 = cabeçalho) e os valores por coluna.
 */
export async function streamSheet(data: ArrayBuffer | Uint8Array, onRow: (i: number, cells: Array<string | number | null>) => void,
  onProgress?: (frac: number) => void): Promise<number> {
  const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
  const ents = zipEntries(buf);
  const sheetE = ents.find((e) => /^xl\/worksheets\/sheet1\.xml$/i.test(e.name)) ?? ents.find((e) => /^xl\/worksheets\/.*\.xml$/i.test(e.name));
  if (!sheetE) throw new Error('XLSX sem aba de dados.');
  const sstE = ents.find((e) => /^xl\/sharedStrings\.xml$/i.test(e.name));
  const sst: string[] = [];
  if (sstE) {
    const reSi = /<si>([\s\S]*?)<\/si>|<si\/>/g, reT = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t\/>/g;
    for await (const part of elements(entryText(buf, sstE), '</si>')) {
      reSi.lastIndex = 0;
      for (let m; (m = reSi.exec(part));) {
        const body = m[1] ?? '';
        if (!body.includes('<r>') && !body.includes('<r ')) { const t = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/.exec(body); sst.push(t ? unesc(t[1]) : ''); continue; }
        let s = ''; reT.lastIndex = 0; for (let t; (t = reT.exec(body));) s += t[1] ?? ''; sst.push(unesc(s));
      }
    }
  }
  const reRow = /<row[^>]*>([\s\S]*?)<\/row>/g;
  const reC = /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let i = 0, seen = 0;
  for await (const part of elements(entryText(buf, sheetE), '</row>')) {
    seen += part.length;
    reRow.lastIndex = 0;
    for (let m; (m = reRow.exec(part));) {
      const cells: Array<string | number | null> = [];
      reC.lastIndex = 0;
      for (let c; (c = reC.exec(m[1]));) {
        const k = colIdx(c[1]), attrs = c[2], body = c[3] ?? '';
        const t = /\bt="(\w+)"/.exec(attrs)?.[1];
        let v: string | number | null = null;
        if (t === 'inlineStr') { const x = /<t[^>]*>([\s\S]*?)<\/t>/.exec(body); v = x ? unesc(x[1]) : ''; }
        else {
          const x = /<v>([\s\S]*?)<\/v>/.exec(body);
          if (x) v = t === 's' ? sst[+x[1]] ?? '' : t === 'str' || t === 'e' || t === 'd' ? unesc(x[1]) : t === 'b' ? x[1] : Number(x[1]);
        }
        cells[k] = v;
      }
      onRow(i++, cells);
    }
    onProgress?.(seen);
  }
  return i;
}

/** Data serial do Excel (sistema 1900) como AAAA-MM-DD. */
export const serialToKey = (n: number) => new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);

/** Consumo diário por material (sinal invertido: saída do estoque = positivo), só a partir de `desde` (AAAA-MM-DD). */
export async function parseConsumoStream(data: ArrayBuffer | Uint8Array, desde: string, ate: string,
  onProgress?: (n: number) => void): Promise<{ porDia: Map<string, Map<string, number>>; linhas: number; primeira: string; ultima: string }> {
  let iM = -1, iD = -1, iQ = -1;
  const porDia = new Map<string, Map<string, number>>();
  let primeira = '9999', ultima = '0000';
  const linhas = await streamSheet(data, (i, c) => {
    if (i === 0) {
      const h = c.map((x) => String(x ?? '').trim());
      iM = h.findIndex((x) => x === 'Material');
      iD = h.findIndex((x) => /^data de entrada$/i.test(x));
      if (iD < 0) iD = h.findIndex((x) => /^data de lan/i.test(x));
      iQ = h.findIndex((x) => /^qtd\.?\s+um registro$/i.test(x.replace(/\s+/g, ' ')));
      if (iM < 0 || iD < 0 || iQ < 0) throw new Error('consumo: faltam as colunas Material, Data de entrada e Qtd. UM registro.');
      return;
    }
    const d = c[iD];
    const k = typeof d === 'number' ? serialToKey(d) : String(d ?? '').slice(0, 10);
    if (!k) return;
    if (k < primeira) primeira = k;
    if (k > ultima) ultima = k;
    if (k < desde || k > ate) return;
    const m = String(c[iM] ?? '').trim(); const q = -Number(c[iQ] ?? 0);
    if (!m || !q) return;
    const byDay = porDia.get(m) ?? porDia.set(m, new Map()).get(m)!;
    byDay.set(k, (byDay.get(k) ?? 0) + q);
  }, onProgress);
  return { porDia, linhas: linhas - 1, primeira, ultima };
}

/** Média, desvio (populacional) e coeficiente de variação do consumo diário nos dias informados (sem consumo = 0; saldo negativo do dia = 0). */
export function variabilidadeConsumo(byDay: Map<string, number> | undefined, dias: string[]): { media: number; desvio: number; cv: number | null; dias: number; n: number } {
  const vals = dias.map((k) => Math.max(0, byDay?.get(k) ?? 0));
  const n = vals.length || 1;
  const media = vals.reduce((a, b) => a + b, 0) / n;
  const desvio = Math.sqrt(vals.reduce((a, v) => a + (v - media) ** 2, 0) / n);
  return { media, desvio, cv: media > 0 ? desvio / media : null, dias: vals.filter((v) => v > 0).length, n };
}
/**
 * Pouco histórico (Eduardo, 02/01/2027): junta numa só série o consumo diário da janela e a demanda diária futura e calcula o CV
 * sobre ela. O consumo entra pela média, pelo desvio e pelo número de dias, que bastam para somar as duas partes.
 */
export function cvComposto(c: { media: number; desvio: number; n: number }, demanda: number[]): number | null {
  const n = c.n + demanda.length, soma = c.media * c.n + demanda.reduce((a, b) => a + b, 0);
  if (!(soma > 0)) return null;
  const q = c.n * (c.desvio ** 2 + c.media ** 2) + demanda.reduce((a, b) => a + b * b, 0), m = soma / n;
  return Math.sqrt(Math.max(0, q / n - m * m)) / m;
}

// Gera as páginas de arquivo único: dist/ddmrp-piloto.html (piloto) e dist/ddmrp-app.html (aplicação do planejador).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const opts = { bundle: true, format: 'iife', minify: true, write: false, target: 'es2020', jsx: 'automatic', jsxImportSource: 'preact', legalComments: 'none' };
const js = async (entry) => (await build({ ...opts, entryPoints: [entry] })).outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
mkdirSync('dist', { recursive: true });
const pages = [
  ['web/page.html', 'dist/ddmrp-piloto.html', { WORKER: 'src/web/worker.ts' }],
  ['web/app.html', 'dist/ddmrp-app.html', { WORKER: 'src/app/worker.ts', APP: 'src/app/main.tsx' }],
];
for (const [tpl, out, parts] of pages) {
  let html = readFileSync(tpl, 'utf8');
  for (const [k, entry] of Object.entries(parts)) { const code = await js(entry); html = html.replace(`/*__${k}__*/`, () => code); }
  writeFileSync(out, html);
  console.log(`${out} ${(html.length / 1024).toFixed(0)} KB`);
}

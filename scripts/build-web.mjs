// Gera dist/ddmrp-piloto.html: a página com o motor embutido num Web Worker (arquivo único).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const r = await build({ entryPoints: ['src/web/worker.ts'], bundle: true, format: 'iife', minify: true, write: false, target: 'es2020' });
const worker = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('web/page.html', 'utf8').replace('/*__WORKER__*/', () => worker);
mkdirSync('dist', { recursive: true });
writeFileSync('dist/ddmrp-piloto.html', html);
console.log(`dist/ddmrp-piloto.html ${(html.length / 1024).toFixed(0)} KB`);

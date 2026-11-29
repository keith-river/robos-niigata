// 使い方：node single/build.mjs  → single/dist/robos-niigata-single.html（これ1枚で動く。サーバ不要・外部通信なし）
import { build } from 'esbuild';
import fs from 'node:fs'; import path from 'node:path'; import url from 'node:url';
const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const v = path.join(root, 'public/vendor/three');
const r = await build({
  entryPoints: [path.join(root, 'single/entry.js')], bundle: true, write: false, format: 'iife', minify: true, target: 'es2020',
  define: { 'process.env': '{}' },
  alias: { three: path.join(v, 'three.module.js'), 'three/addons': v },
  legalComments: 'none', logLevel: 'warning'
});
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
let html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
html = html.replace(/<link rel="stylesheet"[^>]*>/, () => `<style>\n${css}\n</style>`)
  .replace(/<script type="importmap">[\s\S]*?<\/script>/, '')
  .replace(/<!-- three\.js[^>]*-->\s*/, '')
  .replace(/<script src="\/socket\.io\/socket\.io\.js"><\/script>\s*/, '')
  .replace(/<script src="\/data\/[a-z]+\.js"><\/script>\s*/g, '')
  .replace(/<script type="module" src="\/main\.js"><\/script>/, () => `<script>\n${js}\n</script>`)
  .replace('<div id="toast" class="toast hidden"></div>', '<div id="toast" class="toast hidden"></div>\n    <div id="seed-note" class="muted small" style="position:fixed;left:8px;bottom:30px;z-index:5"></div>')
  .replace('<title>ロボ箱庭ツボすごろく 新潟</title>', '<title>ロボ箱庭ツボすごろく 新潟（単体HTML版）</title>');
fs.mkdirSync(path.join(root, 'single/dist'), { recursive: true });
const out = path.join(root, 'single/dist/robos-niigata-single.html');
fs.writeFileSync(out, html);
console.log(out, (html.length / 1024).toFixed(0) + ' KB', 'external refs:', (html.match(/(?:src|href)="https?:/g) || []).length);

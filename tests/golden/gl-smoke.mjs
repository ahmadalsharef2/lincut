// W4 GL smoke test: bundles tests/golden/gl-smoke.entry.ts with esbuild and runs it in headless Chromium
// (SwiftShader WebGL2). Fails when any shader does not compile/link or a GL error is raised.
// Usage: node tests/golden/gl-smoke.mjs
import { build } from 'esbuild';
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'lincut-gl-'));
await build({ entryPoints: [path.join(here, 'gl-smoke.entry.ts')], bundle: true, format: 'esm', platform: 'browser', outfile: path.join(outdir, 'bundle.mjs'), logLevel: 'error' });
fs.writeFileSync(path.join(outdir, 'index.html'), '<html><body><script type="module" src="./bundle.mjs"></script></body></html>');

function findChrome() {
  const root = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    const dirs = fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse();
    for (const d of dirs) {
      const exe = path.join(root, d, 'chrome-linux64', 'chrome');
      if (fs.existsSync(exe)) return exe;
    }
  } catch { /* none */ }
  return undefined;
}

const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files'];
let browser;
try { browser = await chromium.launch({ headless: true, args }); }
catch { browser = await chromium.launch({ headless: true, args, executablePath: findChrome() }); }
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto('file://' + path.join(outdir, 'index.html'));
await page.waitForFunction(() => !!window.runGlTest, null, { timeout: 30000 });
const out = await page.evaluate(() => window.runGlTest());
await browser.close();
console.log(`renderer: ${out.renderer}`);
for (const [k, v] of Object.entries(out.res)) console.log(`${k.padEnd(24)} mean=${v}`);
console.log('yuv bytes', out.yuvLen, 'expected', out.yuvExpected);
if (out.errors.length || out.yuvLen !== out.yuvExpected || out.previewErr !== 0) {
  console.error('FAILED:\n' + out.errors.join('\n'));
  process.exit(1);
}
console.log('OK');

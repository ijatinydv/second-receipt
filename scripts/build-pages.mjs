import { build } from 'esbuild';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadDashboard } from '../dist/src/dashboard-data.js';

const out = 'dist/pages';
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await writeFile(join(out, '.nojekyll'), '');
const staged = await mkdtemp(join(tmpdir(), 'second-receipt-public-'));
try {
  const source = join(process.cwd(), 'runs', 'public');
  const target = join(staged, 'runs', 'public');
  await mkdir(target, { recursive: true });
  let ids = [];
  try { ids = await readdir(source, { withFileTypes: true }); } catch { /* no public runs */ }
  for (const entry of ids) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || !/^[a-zA-Z0-9_-]{1,100}$/.test(entry.name)) continue;
    const src = join(source, entry.name);
    const dest = join(target, entry.name);
    await mkdir(dest, { recursive: true });
    for (const file of ['summary.json', 'events.jsonl']) {
      try {
        const stat = await lstat(join(src, file));
        if (stat.isFile() && !stat.isSymbolicLink()) await cp(join(src, file), join(dest, file));
      } catch { throw new Error('Public evidence is incomplete'); }
    }
  }
  const { runs: publicOvernights } = await loadDashboard(staged);
  const examples = JSON.parse(await readFile('web/example.json', 'utf8'));
  const publicShifts = examples.filter(run => run.kind === 'shift');
  await writeFile(join(out, 'runs.json'), JSON.stringify([...publicShifts, ...publicOvernights.filter(run => run.kind === 'overnight' && run.complete && run.elapsedMs >= 21600000)]));
} finally {
  await rm(staged, { recursive: true, force: true });
}

const bundle = await build({
  entryPoints: ['web/main.ts'], bundle: true, write: false, outdir: out,
  format: 'esm', target: 'es2022', loader: { '.woff2': 'file' }, minify: true,
  define: { __PUBLIC_RECEIPT__: 'true' },
});
for (const file of bundle.outputFiles) await writeFile(join(out, basename(file.path)), file.contents);
await cp('web/index.html', join(out, 'index.html'));
await cp('web/mark.svg', join(out, 'mark.svg'));

for (const name of ['lucide', '@fontsource-variable/geist', '@fontsource-variable/geist-mono']) {
  await cp(join('node_modules', name, 'LICENSE'), join(out, basename(name) + '-LICENSE.txt'));
}

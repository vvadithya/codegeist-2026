import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const srcDir = resolve(rootDir, 'static', 'topology-map', 'src');
const outDir = resolve(rootDir, 'static', 'topology-map', 'dist');

mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [resolve(srcDir, 'main.tsx')],
  bundle: true,
  minify: true,
  platform: 'browser',
  target: ['es2020'],
  format: 'esm',
  outfile: resolve(outDir, 'app.js'),
  jsx: 'automatic',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
});

copyFileSync(
  resolve(rootDir, 'static', 'topology-map', 'index.html'),
  resolve(outDir, 'index.html'),
);
copyFileSync(
  resolve(srcDir, 'styles.css'),
  resolve(outDir, 'styles.css'),
);

console.log('Built zero-egress Topology Canvas static bundle at static/topology-map/dist');

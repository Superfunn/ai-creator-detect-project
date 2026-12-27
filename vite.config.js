import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

function localAssets() {
  const root = 'node_modules/';
  const files = new Map([
    ['ocr/worker.min.js', root + 'tesseract.js/dist/worker.min.js'],
    ...['eng', 'chi_tra'].map(lang => [
      'ocr/' + lang + '.traineddata.gz',
      root + '@tesseract.js-data/' + lang + '/4.0.0_best_int/' + lang + '.traineddata.gz',
    ]),
    ...readdirSync(root + 'tesseract.js-core').filter(name => /\.wasm(?:\.js)?$/.test(name))
      .map(name => ['ocr/' + name, root + 'tesseract.js-core/' + name]),
  ]);
  return {
    name: 'local-analysis-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const filename = files.get(request.url?.slice(1));
        if (!filename) return next();
        response.setHeader('Content-Type', filename.endsWith('.js') ? 'text/javascript' :
          filename.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
        response.end(readFileSync(filename));
      });
    },
    generateBundle(_, bundle) {
      const version = createHash('sha256');
      for (const [fileName, path] of files) {
        const source = readFileSync(path);
        version.update(fileName).update(source);
        this.emitFile({ type: 'asset', fileName, source });
      }
      const publicAssets = ['manifest.webmanifest', 'icons/app-192.png', 'icons/app-512.png'];
      for (const name of publicAssets) version.update(name).update(readFileSync('public/' + name));
      for (const [name, entry] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
        version.update(name).update(entry.type === 'chunk' ? entry.code : entry.source);
      }
      const assets = ['./', './index.html', ...publicAssets.map(name => './' + name),
        ...Object.keys(bundle).map(name => './' + name), ...[...files.keys()].map(name => './' + name)];
      const worker = readFileSync('src/sw.js', 'utf8');
      const source = worker.replace('BUILD_ASSETS', JSON.stringify([...new Set(assets)]))
        .replace('BUILD_VERSION', JSON.stringify(version.update(worker).digest('hex')));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  base: './',
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
  plugins: [localAssets()],
  build: { assetsInlineLimit: 0 },
});

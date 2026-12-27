import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('新版清除同範圍舊快取，寫入失敗仍交回已下載資源', async () => {
  const handlers = {};
  const removed = [];
  const scope = 'https://example.org/app/';
  const response = { ok: true, clone: () => ({}) };
  const local = scope + 'ocr/worker.min.js';
  const worker = readFileSync(new URL('../src/sw.js', import.meta.url), 'utf8')
    .replace('BUILD_ASSETS', '["./ocr/worker.min.js"]').replace('BUILD_VERSION', '"new"');
  runInNewContext(worker, {
    URL,
    self: { registration: { scope }, clients: { claim() {} }, addEventListener(type, fn) { handlers[type] = fn; } },
    caches: {
      keys: async () => ['creator:' + scope + ':old', 'creator:' + scope + ':new', 'unrelated'],
      delete: async key => removed.push(key),
      open: async key => {
        assert.equal(key, 'creator:' + scope + ':new');
        return { match: async () => undefined, put: async () => { throw new Error('QuotaExceededError'); } };
      },
    },
    fetch: async request => { assert.equal(request.url, local); return response; },
  });
  let eventResult;
  handlers.activate({ waitUntil: promise => { eventResult = promise; } });
  await eventResult;
  assert.deepEqual(removed, ['creator:' + scope + ':old']);
  handlers.fetch({ request: { url: local, method: 'GET' }, respondWith: promise => { eventResult = promise; } });
  assert.equal(await eventResult, response);
});

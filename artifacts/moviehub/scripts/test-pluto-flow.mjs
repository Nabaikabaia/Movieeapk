import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-pluto-tests-'));
const require = createRequire(import.meta.url);
const Module = require('node:module');
const config = {
  MOVIEBOX_STREAM_SOURCE_ENDPOINTS: [],
  MOVIEBOX_SUBTITLES_API: '',
  PLUTO_API: 'https://pluto.example.test',
  SUPABASE_PUBLISHABLE_KEY: '',
  SUPABASE_URL: '',
};
const providersSource = readFileSync(path.join(projectDir, 'lib/providers.ts'), 'utf8');
const compiled = ts.transpileModule(providersSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const filename = path.join(tempDir, 'providers.cjs');
const loaded = new Module(filename);
loaded.filename = filename;
loaded.paths = Module._nodeModulePaths(projectDir);
const originalRequire = loaded.require.bind(loaded);
loaded.require = (request) => {
  if (request === './config') return config;
  if (request === './userErrors') {
    return { userSafeErrorMessage: (error, fallback) => error?.message || fallback };
  }
  return originalRequire(request);
};
loaded._compile(compiled, filename);
const { getPluto, verifyPluto } = loaded.exports;

const response = (payload, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
});

try {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => response({
      data: {
        channels: [
          { id: 'clean', name: 'News', category: 'World' },
          { id: 'closed', name: 'Closed', status: 'closed' },
          { id: 'nsfw-flag', name: 'Adult', is_nsfw: true },
          { id: 'adult-genre', name: 'Late Night', genres: ['Drama', 'Erotic'] },
          { id: 'inactive', name: 'Inactive', disabled: 'true' },
        ],
      },
    });
    assert.deepEqual((await getPluto()).map(({ id }) => id), ['clean'],
      'nested channel results should omit closed, unavailable, and adult entries');

    globalThis.fetch = async (url) => {
      assert.match(String(url), /verify\?id=channel%20one$/);
      return response({ ok: true, m3u8: 'https://stream.example.test/live.m3u8' });
    };
    assert.equal(await verifyPluto('channel one'), 'https://stream.example.test/live.m3u8');

    globalThis.fetch = async () => response({ ok: false, m3u8: '' });
    await assert.rejects(verifyPluto('offline'), /temporarily offline/i);

    globalThis.fetch = async () => response({}, 502);
    await assert.rejects(getPluto(), /channels could not be loaded/i);
    await assert.rejects(verifyPluto('unreachable'), /temporarily offline/i);
  } finally {
    globalThis.fetch = originalFetch;
  }

  const plutoScreen = readFileSync(path.join(projectDir, 'app/(tabs)/pluto.tsx'), 'utf8');
  const player = readFileSync(path.join(projectDir, 'app/player.tsx'), 'utf8');
  assert.match(plutoScreen, /channelId: id, kind: 'pluto', live: '1'/,
    'selecting a channel should route it to the live player');
  assert.match(player, /verifyPluto\(String\(params\.channelId\)\)/,
    'the live player should verify the channel before playback');
  assert.match(player, /setPlutoRetry\(\(attempt\) => attempt \+ 1\)/,
    'retrying a failed live stream should request a fresh feed');
  assert.match(player, /This live channel could not be played/,
    'failed playback should show a readable message instead of stream details');

  console.log('Pluto checks passed: channel filtering, selection routing, feed verification, failure messages, and fresh-feed retry.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

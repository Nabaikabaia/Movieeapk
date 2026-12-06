import assert from 'node:assert/strict';
import { createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = path.resolve(projectDir, '../..');
const appConfig = JSON.parse(readFileSync(path.join(projectDir, 'app.json'), 'utf8')).expo;
const releaseTag = `v${appConfig.version}`;
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-update-test-'));
const moduleDir = path.join(projectDir, '.test-update-build');
const modulePath = path.join(moduleDir, 'androidReleaseManifest.cjs');
const manifestScript = path.join(projectDir, 'scripts', 'prepare-android-release.mjs');
const checksumPath = path.join(tempDir, 'Nabees-Moviehub.apk.sha256');
const manifestPath = path.join(tempDir, 'update-manifest.json');

function rawEd25519PublicKey(key) {
  const publicKey = key.type === 'public' ? key : createPublicKey(key);
  return publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
}

function runReleaseScript(envOverrides = {}) {
  return spawnSync(process.execPath, [manifestScript, 'manifest'], {
    cwd: repoDir,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_REF_NAME: releaseTag,
      GITHUB_REPOSITORY: 'nabees/moviehub',
      APK_CHECKSUM_FILE: checksumPath,
      MANIFEST_OUTPUT_PATH: manifestPath,
      MOVIEHUB_UPDATE_MANIFEST_PRIVATE_KEY: envOverrides.privateKey,
      MOVIEHUB_UPDATE_MANIFEST_PUBLIC_KEY: envOverrides.publicKey,
    },
  });
}

try {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const { publicKey: otherPublicKey, privateKey: otherPrivateKey } = generateKeyPairSync('ed25519');
  const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const publicKeyBase64 = rawEd25519PublicKey(publicKey).toString('base64');
  const wrongPublicKeyBase64 = rawEd25519PublicKey(otherPublicKey).toString('base64');

  mkdirSync(moduleDir, { recursive: true });
  const source = readFileSync(path.join(projectDir, 'lib', 'androidReleaseManifest.ts'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  writeFileSync(modulePath, compiled);
  const requireFromProject = createRequire(modulePath);
  const {
    fetchSignedAndroidReleaseManifest,
    getAndroidReleaseCompatibility,
    verifyAndroidReleaseManifest,
  } = requireFromProject(modulePath);

  writeFileSync(checksumPath, `${'a'.repeat(64)}  Nabees-Moviehub.apk\n`);
  const successfulRun = runReleaseScript({ privateKey: privatePem, publicKey: publicKeyBase64 });
  assert.equal(successfulRun.status, 0, successfulRun.stderr || successfulRun.stdout);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.payload.version, appConfig.version);
  assert.equal(manifest.payload.versionCode, appConfig.android.versionCode);
  assert.ok(manifest.payload.apkUrl.endsWith(`/releases/download/${releaseTag}/Nabees-Moviehub.apk`));
  assert.equal(verifyAndroidReleaseManifest(manifest, publicKeyBase64).appId, 'online.nabees.moviehub');
  assert.equal(getAndroidReleaseCompatibility(manifest.payload, appConfig.android.versionCode - 1, 24), 'available');
  assert.equal(getAndroidReleaseCompatibility(manifest.payload, appConfig.android.versionCode, 24), 'current');
  assert.equal(getAndroidReleaseCompatibility(manifest.payload, 0, 23), 'unsupported');
  const fetchedManifest = await fetchSignedAndroidReleaseManifest(
    'https://github.com/nabees/moviehub/releases/latest/download/update-manifest.json',
    publicKeyBase64,
    undefined,
    async () => new Response(JSON.stringify(manifest), { status: 200 }),
  );
  assert.equal(fetchedManifest.versionCode, appConfig.android.versionCode);
  await assert.rejects(
    fetchSignedAndroidReleaseManifest(
      'https://github.com/nabees/moviehub/releases/latest/download/update-manifest.json',
      publicKeyBase64,
      undefined,
      async () => { throw new Error('offline'); },
    ),
    /offline/,
  );
  await assert.rejects(
    fetchSignedAndroidReleaseManifest(
      'https://github.com/nabees/moviehub/releases/latest/download/update-manifest.json',
      publicKeyBase64,
      undefined,
      async () => new Response('', { status: 503 }),
    ),
    /HTTP 503/,
  );

  const tamperedManifest = structuredClone(manifest);
  tamperedManifest.payload.versionCode += 1;
  assert.throws(() => verifyAndroidReleaseManifest(tamperedManifest, publicKeyBase64), /signature/i);
  assert.throws(() => verifyAndroidReleaseManifest(manifest, wrongPublicKeyBase64), /signature/i);

  const wrongHostPayload = { ...manifest.payload, apkUrl: 'https://example.com/Nabees-Moviehub.apk' };
  const wrongHostManifest = {
    payload: wrongHostPayload,
    signature: {
      algorithm: 'Ed25519',
      value: sign(null, Buffer.from(JSON.stringify(wrongHostPayload)), otherPrivateKey).toString('base64'),
    },
  };
  assert.throws(() => verifyAndroidReleaseManifest(wrongHostManifest, wrongPublicKeyBase64), /trusted download host/i);

  const mismatchedSignerRun = runReleaseScript({ privateKey: privatePem, publicKey: wrongPublicKeyBase64 });
  assert.notEqual(mismatchedSignerRun.status, 0);
  assert.match(mismatchedSignerRun.stderr, /does not match/i);

  const mismatchedTagRun = spawnSync(process.execPath, [manifestScript, 'validate'], {
    cwd: repoDir,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_REF_NAME: `${releaseTag}-wrong` },
  });
  assert.notEqual(mismatchedTagRun.status, 0);
  assert.match(mismatchedTagRun.stderr, /tag must be/i);

  console.log('Android release checks passed: signature, network failure, tampering, signer pairing, trusted host, version detection, and Android compatibility.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
  rmSync(moduleDir, { recursive: true, force: true });
}

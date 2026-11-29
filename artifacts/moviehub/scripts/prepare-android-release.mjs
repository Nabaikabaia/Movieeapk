import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = path.resolve(projectDir, '../..');
const appConfig = JSON.parse(readFileSync(path.join(projectDir, 'app.json'), 'utf8')).expo;
const appPackage = JSON.parse(readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
const rootPackage = JSON.parse(readFileSync(path.join(repoDir, 'package.json'), 'utf8'));
const tag = process.env.GITHUB_REF_NAME || '';

function fail(message) {
  console.error(`Android release setup failed: ${message}`);
  process.exit(1);
}

function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(value);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3]), match[4] || ''] : null;
}

function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  if (left[3] === right[3]) return 0;
  if (!left[3]) return 1;
  if (!right[3]) return -1;
  return left[3].localeCompare(right[3]);
}

function publicKeyFromRawBase64(value) {
  const raw = Buffer.from(value.trim(), 'base64');
  if (raw.length !== 32) fail('MOVIEHUB_UPDATE_MANIFEST_PUBLIC_KEY must be a base64-encoded 32-byte Ed25519 public key.');
  const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
  return createPublicKey({ key: Buffer.concat([spkiPrefix, raw]), format: 'der', type: 'spki' });
}

function validateVersioning() {
  if (!appConfig || !appConfig.android || !appPackage || !rootPackage) fail('App version metadata is missing.');
  if (appConfig.version !== '1.0.0' && !parseVersion(appConfig.version)) fail('Set a valid semantic app version in app.json.');
  if (appPackage.version !== appConfig.version || rootPackage.version !== appConfig.version) {
    fail('Root package.json, app package.json, and Expo app.json versions must match.');
  }
  const code = appConfig.android.versionCode;
  if (!Number.isSafeInteger(code) || code < 1 || code > 2100000000) {
    fail('android.versionCode must be a positive Android-compatible integer.');
  }
  if (!tag) fail('A version tag is required for a durable GitHub Release.');
  if (tag !== `v${appConfig.version}`) {
    fail(`The pushed tag must be v${appConfig.version} to match app.json.`);
  }

  const current = parseVersion(tag);
  const tags = execFileSync('git', ['tag', '--list', 'v*', '--sort=-version:refname'], { cwd: repoDir, encoding: 'utf8' })
    .split(/\r?\n/)
    .filter((candidate) => candidate && candidate !== tag)
    .map((candidate) => ({ tag: candidate, version: parseVersion(candidate) }))
    .filter((candidate) => candidate.version && compareVersions(candidate.version, current) < 0)
    .sort((left, right) => compareVersions(right.version, left.version));

  if (tags.length) {
    let previousConfig;
    try {
      previousConfig = JSON.parse(execFileSync('git', ['show', `${tags[0].tag}:artifacts/moviehub/app.json`], {
        cwd: repoDir,
        encoding: 'utf8',
      })).expo;
    } catch {
      fail(`Could not read Android version metadata from the previous release tag ${tags[0].tag}.`);
    }
    if (!Number.isSafeInteger(previousConfig?.android?.versionCode)
      || code <= previousConfig.android.versionCode) {
      fail(`android.versionCode must be greater than ${tags[0].tag}'s versionCode (${previousConfig?.android?.versionCode}).`);
    }
  }

  console.log(`Validated ${tag} (Android versionCode ${code}).`);
}

function getReleaseNotes() {
  const suppliedNotes = (process.env.MOVIEHUB_RELEASE_NOTES || '').trim();
  if (suppliedNotes) return suppliedNotes.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 12);

  try {
    const tagBody = execFileSync('git', ['for-each-ref', '--format=%(contents:body)', `refs/tags/${tag}`], {
      cwd: repoDir,
      encoding: 'utf8',
    }).trim();
    if (tagBody) return tagBody.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 12);
  } catch {
    // Fall back to a useful signed note for lightweight tags.
  }

  const commitSubject = execFileSync('git', ['show', '-s', '--format=%s', 'HEAD'], {
    cwd: repoDir,
    encoding: 'utf8',
  }).trim();
  return [commitSubject || `Nabees Moviehub ${appConfig.version} for Android.`];
}

function createManifest() {
  if (!process.env.MOVIEHUB_UPDATE_MANIFEST_PRIVATE_KEY) {
    fail('Set the protected MOVIEHUB_UPDATE_MANIFEST_PRIVATE_KEY GitHub Actions secret before tagging a release.');
  }
  const publicKeyBase64 = process.env.MOVIEHUB_UPDATE_MANIFEST_PUBLIC_KEY || '';
  const publicKey = publicKeyFromRawBase64(publicKeyBase64);
  const privateKey = createPrivateKey(process.env.MOVIEHUB_UPDATE_MANIFEST_PRIVATE_KEY);
  const challenge = Buffer.from('Nabees Moviehub release signing key check');
  const testSignature = sign(null, challenge, privateKey);
  if (!verify(null, challenge, publicKey, testSignature)) {
    fail('The public update key does not match MOVIEHUB_UPDATE_MANIFEST_PRIVATE_KEY.');
  }

  const repository = process.env.GITHUB_REPOSITORY;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository || '')) {
    fail('GitHub repository metadata is missing.');
  }
  const releaseBase = `https://github.com/${repository}/releases`;
  const payload = {
    schemaVersion: 1,
    appId: appConfig.android.package,
    version: appConfig.version,
    versionCode: appConfig.android.versionCode,
    minimumAndroidApi: 24,
    apkUrl: `${releaseBase}/download/${tag}/Nabees-Moviehub.apk`,
    releaseUrl: `${releaseBase}/tag/${tag}`,
    sha256: readFileSync(process.env.APK_CHECKSUM_FILE, 'utf8').trim().split(/\s+/)[0],
    releaseNotes: getReleaseNotes(),
  };

  if (!/^[a-f0-9]{64}$/i.test(payload.sha256)) fail('The APK checksum file is missing or invalid.');
  const signature = sign(null, Buffer.from(JSON.stringify(payload)), privateKey).toString('base64');
  const manifest = {
    payload,
    signature: {
      algorithm: 'Ed25519',
      value: signature,
    },
  };
  writeFileSync(process.env.MANIFEST_OUTPUT_PATH, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o644 });
  console.log(`Created signed update manifest for ${payload.version}.`);
}

if (process.argv[2] === 'validate') {
  validateVersioning();
} else if (process.argv[2] === 'manifest') {
  validateVersioning();
  createManifest();
} else {
  fail('Use the validate or manifest command.');
}

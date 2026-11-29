import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appConfig = JSON.parse(readFileSync(path.join(projectDir, 'app.json'), 'utf8')).expo;
const apkPath = path.resolve(process.argv[2] || path.join(
  projectDir,
  'android',
  'app',
  'build',
  'outputs',
  'apk',
  'release',
  'app-release.apk',
));
const requiredAbis = ['armeabi-v7a', 'arm64-v8a'];

function findAapt() {
  if (process.env.AAPT_PATH) return process.env.AAPT_PATH;

  const sdkRoot = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (sdkRoot) {
    const buildToolsDir = path.join(sdkRoot, 'build-tools');
    if (existsSync(buildToolsDir)) {
      const versions = readdirSync(buildToolsDir).sort((left, right) => {
        const a = left.split('.').map(Number);
        const b = right.split('.').map(Number);
        for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
          const difference = (a[index] || 0) - (b[index] || 0);
          if (difference) return difference;
        }
        return 0;
      });
      const candidates = versions.reverse().map((version) => path.join(buildToolsDir, version, 'aapt'));
      const candidate = candidates.find((file) => existsSync(file));
      if (candidate) return candidate;
    }
  }

  const probe = spawnSync('aapt', ['version'], { encoding: 'utf8' });
  if (probe.status === 0) return 'aapt';
  throw new Error('Android build-tools aapt was not found. Set AAPT_PATH or ANDROID_HOME.');
}

function parseBadging(output) {
  const packageLine = output.match(/^package: name='([^']+)' versionCode='([^']+)' versionName='([^']*)'/m);
  const minSdk = output.match(/^sdkVersion:'(\d+)'$/m);
  const targetSdk = output.match(/^targetSdkVersion:'(\d+)'$/m);
  const nativeCode = output.match(/^native-code:(.*)$/m);
  if (!packageLine || !minSdk || !targetSdk) {
    throw new Error('APK metadata is missing the package name, minimum SDK, or target SDK.');
  }

  return {
    packageName: packageLine[1],
    versionCode: Number(packageLine[2]),
    versionName: packageLine[3],
    minSdkVersion: Number(minSdk[1]),
    targetSdkVersion: Number(targetSdk[1]),
    badgingAbis: nativeCode
      ? [...nativeCode[1].matchAll(/'([^']+)'/g)].map((match) => match[1])
      : [],
  };
}

function collectApkAbis(entries) {
  return [...new Set(
    entries
      .split(/\r?\n/)
      .map((entry) => entry.match(/^lib\/([^/]+)\/[^/]+\.so$/)?.[1])
      .filter(Boolean),
  )].sort();
}

function assertApkCompatible(metadata, packagedAbis) {
  if (metadata.packageName !== appConfig.android.package) {
    throw new Error(`Unexpected package name: ${metadata.packageName}`);
  }
  if (metadata.versionName !== appConfig.version || metadata.versionCode !== appConfig.android.versionCode) {
    throw new Error(`APK version ${metadata.versionName} (${metadata.versionCode}) does not match app.json.`);
  }
  if (metadata.minSdkVersion !== 24) {
    throw new Error(`Expected Android 7 minimum (API 24), found API ${metadata.minSdkVersion}.`);
  }

  for (const abi of requiredAbis) {
    if (!metadata.badgingAbis.includes(abi) || !packagedAbis.includes(abi)) {
      throw new Error(`APK is missing required phone ABI ${abi}. Badging: ${metadata.badgingAbis.join(', ') || 'none'}; packaged: ${packagedAbis.join(', ') || 'none'}.`);
    }
  }
}

function main() {
  if (!existsSync(apkPath)) throw new Error(`APK not found: ${apkPath}`);
  if (statSync(apkPath).size === 0) throw new Error('APK file is empty.');
  try {
    accessSync(apkPath, constants.R_OK);
  } catch {
    throw new Error('APK file is not readable.');
  }

  const aapt = findAapt();
  const badging = execFileSync(aapt, ['dump', 'badging', apkPath], { encoding: 'utf8' });
  const archiveEntries = execFileSync('unzip', ['-Z1', apkPath], { encoding: 'utf8' });
  const metadata = parseBadging(badging);
  const packagedAbis = collectApkAbis(archiveEntries);
  assertApkCompatible(metadata, packagedAbis);

  const checksum = createHash('sha256').update(readFileSync(apkPath)).digest('hex');
  console.log(JSON.stringify({
    apk: path.basename(apkPath),
    packageName: metadata.packageName,
    versionName: metadata.versionName,
    versionCode: metadata.versionCode,
    minSdkVersion: metadata.minSdkVersion,
    targetSdkVersion: metadata.targetSdkVersion,
    abis: packagedAbis,
    sha256: checksum,
    result: 'compatible metadata and 32/64-bit ARM libraries verified',
  }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`Android APK verification failed: ${error.message}`);
    process.exitCode = 1;
  }
}

export { assertApkCompatible, collectApkAbis, parseBadging };

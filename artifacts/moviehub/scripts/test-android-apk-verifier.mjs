import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertApkCompatible, collectApkAbis, parseBadging } from './verify-android-apk.mjs';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appConfig = JSON.parse(readFileSync(path.join(projectDir, 'app.json'), 'utf8')).expo;
const sampleBadging = [
  `package: name='${appConfig.android.package}' versionCode='${appConfig.android.versionCode}' versionName='${appConfig.version}'`,
  "sdkVersion:'24'",
  "targetSdkVersion:'36'",
  "native-code: 'armeabi-v7a' 'arm64-v8a' 'x86' 'x86_64'",
].join('\n');
const metadata = parseBadging(sampleBadging);
const packagedAbis = collectApkAbis([
  'lib/armeabi-v7a/libexample.so',
  'lib/arm64-v8a/libexample.so',
  'lib/x86/libexample.so',
  'lib/x86_64/libexample.so',
].join('\n'));

assert.equal(metadata.packageName, 'online.nabees.moviehub');
assert.equal(metadata.minSdkVersion, 24);
assert.deepEqual(packagedAbis, ['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64']);
assert.doesNotThrow(() => assertApkCompatible(metadata, packagedAbis));
assert.throws(
  () => assertApkCompatible({ ...metadata, minSdkVersion: 23 }, packagedAbis),
  /Expected Android 7 minimum/,
);
assert.throws(
  () => assertApkCompatible(metadata, packagedAbis.filter((abi) => abi !== 'armeabi-v7a')),
  /missing required phone ABI armeabi-v7a/,
);

console.log('APK verifier checks passed: Android 7 floor and both ARM ABIs.');

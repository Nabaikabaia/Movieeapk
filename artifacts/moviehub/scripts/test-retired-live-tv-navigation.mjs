import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appDir = path.join(projectDir, 'app');
const layout = readFileSync(path.join(appDir, '(tabs)/_layout.tsx'), 'utf8');
const home = readFileSync(path.join(appDir, '(tabs)/index.tsx'), 'utf8');
const quickPanel = readFileSync(path.join(projectDir, 'components/MoreQuickPanel.tsx'), 'utf8');
const notFound = readFileSync(path.join(appDir, '+not-found.tsx'), 'utf8');
const retiredServicePattern = /iptv|globe\s*tv/i;

function walk(directory) {
  return readdirSync(directory).flatMap((name) => {
    const filePath = path.join(directory, name);
    return statSync(filePath).isDirectory() ? walk(filePath) : [filePath];
  });
}

function routeForFile(filePath) {
  const segments = path.relative(appDir, filePath).split(path.sep);
  const filename = segments.pop().replace(/\.(tsx?|jsx?)$/, '');
  const routeSegments = [
    ...segments.filter((segment) => !/^\(.*\)$/.test(segment)),
    ...(filename === 'index' ? [] : [filename]),
  ];
  return `/${routeSegments.join('/')}`;
}

assert.match(layout, /<Tabs\.Screen name="pluto" options=\{\{ title: 'Pluto TV' \}\}/,
  'the navigation route should expose Pluto TV');
assert.match(quickPanel, /\{\s*destination: 'pluto', label: 'Pluto TV'/,
  'the More shortcuts should expose Pluto TV');
assert.match(home, /\{\s*icon: 'planet-outline', label: 'Pluto TV', path: '\/\(tabs\)\/pluto'/,
  'the Home channel shortcuts should expose Pluto TV');

const routes = walk(appDir)
  .filter((filePath) => /\.(tsx?|jsx?)$/.test(filePath))
  .filter((filePath) => !path.basename(filePath).startsWith('+'))
  .map(routeForFile);
assert(!routes.includes('/iptv'), 'the removed /iptv deep link must not resolve to an app route');
assert(!routes.includes('/globetv'), 'the retired GlobeTV route must not be restored');
assert.match(notFound, /This screen doesn&apos;t exist\./,
  'unknown deep links should use the app’s normal not-found screen');

const productSourceFiles = [
  ...walk(appDir),
  ...walk(path.join(projectDir, 'components')),
  ...walk(path.join(projectDir, 'lib')),
  path.join(projectDir, 'API-PROVIDERS.md'),
];
for (const filePath of productSourceFiles) {
  if (!/\.(tsx?|jsx?|md)$/.test(filePath)) continue;
  const source = readFileSync(filePath, 'utf8');
  assert(!retiredServicePattern.test(source),
    `retired live-TV service reference found in ${path.relative(projectDir, filePath)}`);
}

console.log('Retired live-TV navigation checks passed: Pluto shortcuts remain available, removed routes fall back to not-found, and product copy contains no retired service references.');

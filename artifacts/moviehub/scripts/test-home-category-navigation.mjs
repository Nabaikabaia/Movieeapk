import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = readFileSync(path.join(projectDir, 'app', '(tabs)', 'index.tsx'), 'utf8');
const rail = readFileSync(path.join(projectDir, 'lib', 'ui.tsx'), 'utf8');

assert.match(home, /action=\{\(\)\s*=>\s*openCategory\(category\.slug\)\}/,
  'each home category rail should open its matching Explore category');
assert.match(home, /actionTestID=\{`home-category-view-more-\$\{category\.slug\}`\}/,
  'category links should be uniquely identifiable for accessibility and UI tests');
assert.match(rail, /actionLabel='View more'/,
  'category rail actions should use the requested View more label');
assert.match(rail, /accessibilityRole="button"/,
  'the View more action should be exposed as a button');

console.log('Home category View more navigation checks passed.');

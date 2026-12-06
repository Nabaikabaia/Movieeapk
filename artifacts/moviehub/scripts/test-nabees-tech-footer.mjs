import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (relativePath) => readFileSync(path.join(projectDir, relativePath), 'utf8');
const footer = source('components/NabeesTechFooter.tsx');
const downloads = source('components/DownloadsScreen.tsx');
const me = source('app/(tabs)/me.tsx');

assert.match(footer, /https:\/\/whatsapp\.com\/channel\/0029VawtjOXJpe8X3j3NCZ3j/);
assert.match(footer, /Linking\.openURL\(NABEES_TECH_CHANNEL_URL\)/);
assert.match(footer, /accessibilityRole="link"/);
assert.match(footer, /accessibilityLabel="Open Nabees Tech WhatsApp channel"/);
assert.match(footer, /accessibilityHint="Opens the Nabees Tech channel in WhatsApp\."/);
assert.match(footer, /Crafted by/);
assert.match(footer, />\s*Nabees Tech\s*</);
assert.match(downloads, /<NabeesTechFooter\s*\/>/);
assert.match(me, /<NabeesTechFooter\s*\/>/);

console.log('Nabees Tech footer checks passed: exact channel URL, accessible link, and placement on Downloads and Me.');

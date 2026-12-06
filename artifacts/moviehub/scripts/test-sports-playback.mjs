import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = readFileSync(path.join(projectDir, 'lib/config.ts'), 'utf8');
const sports = readFileSync(path.join(projectDir, 'lib/sports.ts'), 'utf8');
const sportsScreen = readFileSync(path.join(projectDir, 'app/(tabs)/sports.tsx'), 'utf8');
const player = readFileSync(path.join(projectDir, 'app/player.tsx'), 'utf8');

assert.match(config, /SPORTS_API_BASES\s*=\s*\[\s*'https:\/\/movieapi1\.nabeestech\.com\/sport4'\s*,\s*'https:\/\/movieapi2\.nabeestech\.com\/sport4'/,
  'the sports API should retain the primary and fallback servers in order');
assert.match(sports, /for\s*\(const base of SPORTS_API_BASES\)/,
  'sports requests should try the fallback server when the primary fails');
assert.match(sports, /sports\/live\?page=1&perPage=100/,
  'the live match list should come from the current sports API');
assert.match(sports, /sports\/match\/\$\{encodeURIComponent\(matchId\)\}\/stream/,
  'match details should request the selected fixture’s stream options');
assert.match(sports, /playerPage\s*=\s*\/\\\.\(\?:html\?\|php\)/,
  'HTML player pages should not be mistaken for direct video streams');
assert.match(sportsScreen, /kind:\s*'sports',\s*live:\s*'1'/,
  'a selected match feed should launch as a live sports stream');
assert.match(sportsScreen, /sources:\s*JSON\.stringify\(sourceList\.map/,
  'available match sources should be passed to the player for retry/fallback');
assert.match(player, /isLive\s*\?\s*\{\s*uri:\s*sourceUrl,\s*contentType:\s*'hls'/,
  'live streams should be opened using HLS playback');
assert.match(player, /This live match stream is unavailable right now\. Return to Match Center to try another match\./,
  'failed sports playback should show a useful match-specific message');
assert.match(player, /isSportsLive\s*\?\s*'Live match coverage'\s*:\s*'Playing live channel'/,
  'the live player caption should distinguish sports from TV channels');

console.log('Sports playback checks passed: API fallback, live fixture stream routing, HLS playback, and safe match-specific failure messaging.');

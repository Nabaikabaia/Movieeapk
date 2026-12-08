import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = readFileSync(path.join(projectDir, 'lib/config.ts'), 'utf8');
const sports = readFileSync(path.join(projectDir, 'lib/sports.ts'), 'utf8');
const sportsScreen = readFileSync(path.join(projectDir, 'app/(tabs)/sports.tsx'), 'utf8');
const player = readFileSync(path.join(projectDir, 'app/player.tsx'), 'utf8');

assert.match(config, /SPORTS_API_BASES\s*=\s*\[\s*'https:\/\/movieapi1\.nabeestech\.com\/sport3'\s*,\s*'https:\/\/movieapi2\.nabeestech\.com\/sport3'/,
  'Sport3 should use the requested primary and fallback servers in order');
assert.match(sports, /for\s*\(const base of SPORTS_API_BASES\)/,
  'sports requests should try the fallback server when the primary fails');
assert.match(sports, /schedule\?\$\{params\.toString\(\)\}/,
  'fixtures should come from the Sport3 schedule endpoint');
assert.match(sports, /export async function getLiveMatches[\s\S]*fetchSports\('live'/,
  'the live feed should load independently from the slower daily schedule');
assert.doesNotMatch(sports, /optionalRequest\('live'\)/,
  'the schedule request should not wait on a second live-feed request');
assert.match(sportsScreen, /queryKey:\s*\['sports', 'live', todayDate\][\s\S]*getLiveMatches\(signal\)/,
  'the current day should request Sport3 live matches as soon as possible');
assert.match(sportsScreen, /const allMatches = useMemo[\s\S]*liveMatchesQuery\.data/,
  'live results should render while full-day fixtures continue loading');
assert.match(sports, /`events\/\$\{encodeURIComponent\(matchId\)\}`/,
  'match details should use Sport3 event responses');
assert.match(sports, /`stream\/\$\{encodeURIComponent\(matchId\)\}`/,
  'match playback should resolve through Sport3 stream responses');
assert.match(sports, /function getSport3StreamUrl/,
  'the Sport3 expiring HLS URL should be read from its stream envelope');
assert.match(sports, /async function hasPlayableHlsSegment/,
  'direct HLS feeds should be checked before they are presented as playable');
assert.match(sports, /content-range[\s\S]*isVideoSegment/,
  'a direct feed should be accepted only after inspecting a media segment');
assert.match(sports, /function getSport3EmbedUrl/,
  'the API documented embed should be available when direct HLS is not playable');
assert.match(sports, /function getActiveSport3Channel[\s\S]*channel\.playing === true[\s\S]*channel\.dead !== true[\s\S]*channel\.embed_url/,
  'the match center should select only an active channel with a supported embed');
assert.match(sports, /activeChannel\?\.embed_url \|\| stream\.embed_url/,
  'the active channel player should be preferred over the match-level channel picker');
assert.ok(sports.includes('const allowedHosts') && sports.includes('match|channel'),
  'only Sport3 documented embed URLs should be accepted');
assert.match(sportsScreen, /kind:\s*stream\.playback\s*===\s*'embed'\s*\?\s*'sports-embed'\s*:\s*'sports'/,
  'documented event embeds should open in the embedded-player route');
assert.match(sportsScreen, /live:\s*'1'/,
  'a selected match feed should launch as live coverage');
assert.match(sportsScreen, /sources:\s*JSON\.stringify\(sourceList\.map/,
  'available match sources should be passed to the player for retry/fallback');
assert.match(player, /isLive\s*\?\s*\{\s*uri:\s*sourceUrl,\s*contentType:\s*'hls'/,
  'live streams should be opened using HLS playback');
assert.match(player, /<WebView[\s\S]*source=\{\{\s*uri:\s*url\s*\}\}/,
  'documented Sport3 embeds should play inside Moviehub on mobile');
assert.match(player, /thirdPartyCookiesEnabled[\s\S]*sharedCookiesEnabled/,
  'the Android embedded player should allow the official provider session needed by its channel player');
assert.match(player, /Platform\.OS === 'web'[\s\S]*'iframe'/,
  'the live Expo web preview should render official coverage instead of an unsupported WebView');
assert.match(player, /WebBrowser\.openBrowserAsync\(url\)/,
  'Expo web preview should offer a top-level official-player fallback when third-party iframe playback is blocked');
assert.match(player, /testID="sports-open-in-browser"/,
  'the official-player fallback should be accessible and testable');
assert.match(player, /isSport3EmbedUrl\(initialUrl\)/,
  'only supported Sport3 embed URLs should be loaded in the web view');
assert.match(player, /This live match stream is unavailable right now\. Return to Match Center to try another match\./,
  'failed sports playback should show a useful match-specific message');
assert.match(player, /isSportsLive\s*\?\s*'Live match coverage'\s*:\s*'Playing live channel'/,
  'the live player caption should distinguish sports from TV channels');
assert.match(player, /!isSportsContent/,
  'the player should not offer video downloads for live sports');
assert.match(player, /testID="player-custom-fullscreen"/,
  'fullscreen should use the in-app orientation control');
assert.doesNotMatch(player, /fullscreenOptions|enterFullscreen\(/,
  'fullscreen should not hand playback to the native fullscreen player');

console.log('Sports/player checks passed: Sport3 fallback, verified HLS, official embeds, and live sports routing.');

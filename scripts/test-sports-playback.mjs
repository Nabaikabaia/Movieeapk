import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = readFileSync(path.join(projectDir, 'lib/config.ts'), 'utf8');
const sports = readFileSync(path.join(projectDir, 'lib/sports.ts'), 'utf8');
const sportsScreen = readFileSync(path.join(projectDir, 'components/sports/Sport808LiveSportsScreen.tsx'), 'utf8');
const matchDetails = readFileSync(path.join(projectDir, 'components/sports/SportsMatchDetailsModal.tsx'), 'utf8');
const miniPlayer = readFileSync(path.join(projectDir, 'components/sports/SportsMatchMiniPlayer.tsx'), 'utf8');
const player = readFileSync(path.join(projectDir, 'app/player.tsx'), 'utf8');

assert.match(config, /SPORT808_API_BASE\s*=\s*'https:\/\/movieapi1\.nabeestech\.com\/sport808'/,
  'the sports client should use only the requested Sport808 API');
assert.doesNotMatch(config + sports + sportsScreen + player, /sport3|SPORTS_API_BASES/i,
  'the retired Sport3 client and its fallback servers should be removed');
assert.match(sports, /fetchSport808\('matches\/live'/,
  'the live list should use the documented matches/live route');
assert.match(sports, /payload\.success !== true/,
  'API errors should fail explicitly instead of creating fallback matches');
assert.match(sports, /payload\.matches[\s\S]*mapSport808Match/,
  'live cards should be mapped only from the response match array');
assert.match(sports, /1: 'Live'[\s\S]*2: 'Live'[\s\S]*3: 'Live'/,
  'Sport808 live status codes should map to live status labels');
assert.match(sports, /match\/\$\{sportPath\}\/detail\/\$\{encodeURIComponent\(matchId\)\}/,
  'match details should use the documented sport-specific detail endpoint');
assert.match(sports, /data\.technicCount/,
  'packed live technical statistics should be read from the provider detail response');
assert.match(sports, /data\.event/,
  'provider event records should be read from the singular event field');
assert.match(sports, /SPORT808_STAT_NAMES/,
  'packed technical-stat identifiers should display their documented labels');
assert.match(sports, /SPORT808_EVENT_NAMES/,
  'numeric event kinds should display their documented labels');
assert.match(sports, /raw\.nameEn/,
  'Sport808 event records should map player names');
assert.match(sports, /raw\.time/,
  'Sport808 event records should map match minutes');
assert.match(sports, /raw\.isHome/,
  'Sport808 event records should map the team side');
assert.match(matchDetails, /details\?\.predictions/,
  'the redesigned match center should render predictions when the API provides them');
assert.match(matchDetails, /details\?\.topPerformers/,
  'the redesigned match center should render performers when the API provides them');
assert.match(matchDetails, /details\?\.trends/,
  'the redesigned match center should render feed trends when the API provides them');
assert.match(matchDetails, /details\?\.events/,
  'the redesigned match center should render events when the API provides them');
assert.match(matchDetails, /details\?\.stats/,
  'the redesigned match center should render statistics when the API provides them');
assert.match(matchDetails, /selectedTeam\.lineups\?\.length/,
  'the Lineups tab should render only team sheets supplied by the API');
assert.match(matchDetails, /function FootballPitch[\s\S]*function PlayerList/,
  'football lineups should use a pitch view with a companion player list');
assert.match(matchDetails, /key: 'overview'[\s\S]*key: 'stats'[\s\S]*key: 'lineups'[\s\S]*key: 'h2h'[\s\S]*key: 'table'/,
  'match details should expose the requested API-backed tabs');
assert.match(matchDetails, /accessibilityRole="tab"[\s\S]*accessibilityState=\{\{ selected: active \}\}/,
  'match tabs should expose their selected state to assistive technology');
assert.match(matchDetails, /playerImage\(player\)[\s\S]*styles\.fieldPhoto/,
  'the pitch should use provider player images when present');
assert.match(matchDetails, /formationRows\(team, starters\)/,
  'pitch positions should use provider formation and lineup data');
assert.match(matchDetails, /<SportsMatchMiniPlayer[\s\S]*<View style=\{\[styles\.tabBar/,
  'the inline player should appear above the tabs and match details');
assert.match(matchDetails, /refetchInterval:[\s\S]*30_000/,
  'upcoming fixtures should refresh until the live state and feeds are available');
assert.match(miniPlayer, /if \(!live \|\| !currentStream \|\| !match\)[\s\S]*resolveSportsStream/,
  'the mini player should resolve feeds only after the API reports a live match');
assert.match(miniPlayer, /getMatchStartDate\(match\)[\s\S]*formatCountdown\(remaining\)/,
  'upcoming matches should show a countdown based on the API start time');
assert.match(miniPlayer, /streams\.length > 1[\s\S]*sports-mini-player-stream-\$\{index\}/,
  'the mini player should expose controls when multiple API streams are available');
assert.match(miniPlayer, /onWatch\(currentStream\)[\s\S]*sports-mini-player-expand/,
  'viewers should be able to open the selected stream in the full player');
assert.match(miniPlayer, /sports-mini-player-mute/);
assert.match(miniPlayer, /video\.muted = nextMuted/,
  'web autoplay should provide an accessible mute control');
assert.match(sports, /mapChannels\(data\.channels \|\| rawMatch\.channels/,
  'live channel choices should come from channels returned by actual match details');
assert.match(sports, /stream\/resolve\?\$\{params\.toString\(\)\}/,
  'the stream should be resolved using the documented channel and match identifiers');
assert.match(sports, /payload\.m3u8[\s\S]*payload\.url[\s\S]*resolvedItems\.find/,
  'resolver responses should support both the documented URL field and the observed m3u8 response');
assert.match(sports, /Sports service is temporarily unavailable/,
  'provider errors should be replaced with a safe message without service URLs');
assert.match(sportsScreen, /queryKey:\s*\['sports', 'live', todayDate\][\s\S]*getLiveMatches\(signal\)/,
  'the sports tab should refresh the live feed and cache it for offline display');
assert.doesNotMatch(sportsScreen, /getSportsHighlights|fixtures for|Results|UPCOMING/,
  'the live-only page should not request unsupported schedule or replay feeds');
assert.match(sportsScreen, /sportChannelId:\s*stream\.channelId[\s\S]*sportLeagueId:[\s\S]*sportMatchTime:[\s\S]*sportMatchType:/,
  'the player route should carry the selected channel and the API-required resolver inputs');
assert.match(player, /resolveSportsChannel\(\{[\s\S]*sportChannelId[\s\S]*sportLeagueId[\s\S]*sportMatchTime[\s\S]*sportMatchType/,
  'the player should resolve a fresh signed URL when playback starts');
assert.match(player, /import\('hls\.js'\)/,
  'the Expo web player should use HLS.js for live HLS streams');
assert.match(player, /contentType: 'hls'/,
  'native playback should identify the direct live stream as HLS');
assert.match(player, /This live match stream could not be loaded|This live match stream could not be started/,
  'playback failures should explain the problem without exposing stream URLs');

console.log('Sport808 sports checks passed: live feed, mapped match details, channel resolution, Expo HLS playback, and match-center sections.');

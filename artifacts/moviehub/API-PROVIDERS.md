# Moviehub content providers

Moviehub uses the Nabees content catalog and Pluto TV for live channels. Provider
errors are surfaced in the app rather than replaced with sample content.

| Source | App features | Notes |
| --- | --- | --- |
| Nabees rapid-function movie API | Home rails, all catalog categories, genre search, search suggestions, details, cast and recommendations | The title-details response supplies trailer and staff metadata when available. |
| MovieBox source servers | Movie and series playback, and supported file downloads | Source lookup tries the configured primary server first, then the fallback server if the request fails or returns no playable streams. Results vary by title and episode. |
| Nabees Sport4 primary and fallback servers | Live fixtures, leagues, match events, lineups, statistics, standings, head-to-head results, odds, highlights, and direct media streams | Sport categories and match details come from the current API response. The service has no editorial-news route, so the app shows API-provided highlights and replays instead of sample news. Only direct media URLs are offered to the native player; player-page wrappers are excluded. |
| Pluto TV | Dedicated Pluto live-channel list and verified playback | The channel is verified when selected; availability varies by channel and region. |
| MovieBox caption service | Caption lookup for supported streams | Subtitle playback depends on the caption format and Android video player. |
| Staff filmography | Related-title metadata | Retained as an imported provider; current movie detail pages prioritize cast and recommendations. |

The app does not include alternate Moviebox v1/v3 providers or a WWE section.
Playback-source servers are configured in priority order so additional
fallbacks can be added without changing the player screens. User-facing network
errors are sanitized and do not display provider or Supabase URLs. A successful
source response may still contain media URLs that a CDN refuses to serve to a
particular network or player.

## Local files and offline playback

Users can browse device videos with video-only media-library access or choose
specific files with Android's document picker. Moviehub does not request broad
“all files” access. Files chosen through the picker are copied into the app's
private library; device-library videos remain in their original location.
Download progress and pause/resume state are stored locally. If a provider does
not support resumable transfers, Android or the provider may refuse to continue.
Completed downloads can be explicitly copied to Android's video library after
the user grants media-library permission. An HLS `.m3u8` stream is a playlist,
not a single offline movie file, so it is not marked as a completed download.

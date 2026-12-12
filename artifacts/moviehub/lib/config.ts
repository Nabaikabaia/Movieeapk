// Endpoints for the external Nabees services. Values can be overridden with
// EXPO_PUBLIC_* variables (the native replacement for the old import.meta.env).
const env = process.env;

export const SUPABASE_PROJECT_ID = env.EXPO_PUBLIC_SUPABASE_PROJECT_ID || 'luefcuffcojxcqdmrngi';
export const SUPABASE_URL = env.EXPO_PUBLIC_SUPABASE_URL || `https://${SUPABASE_PROJECT_ID}.supabase.co`;
// Public anon (publishable) key that the original web client shipped with.
export const SUPABASE_PUBLISHABLE_KEY = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imx1ZWZjdWZmY29qeGNxZG1ybmdpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjYyNzQxNDEsImV4cCI6MjA4MTg1MDE0MX0.AeAsdjzttMtweZZWsYbfzm8D_5Kg5bPDveg8Qytzu5w';

export const NABEES_URL = 'https://spcytnumhpqpiwfwhycx.supabase.co/functions/v1/rapid-function';
export const SUGGEST_URL = 'https://mumubmrvkqcgzidqubcc.supabase.co/functions/v1/movies/search-suggest';
export const MOVIEBOX_WEB_ORIGIN = 'https://moviebox.ph';
export const MOVIEBOX_BFF_BASE_URL = 'https://h5-api.aoneroom.com/wefeed-h5api-bff';
export const MOVIEBOX_BFF_HOST = 'moviebox.ph';
// These services are a last resort after MovieBox reports a regional restriction
// or returns no playable stream. Keep the requested order: API2, then API1.
export const MOVIEBOX_STREAM_SOURCE_ENDPOINTS = [
  'https://movieapi2.nabeestech.com/moviebox/sources',
  'https://movieapi1.nabeestech.com/moviebox/sources',
] as const;
export const MOVIEBOX_SUBTITLES_ENDPOINTS = [
  'https://movieapi2.nabeestech.com/moviebox/subtitles',
  'https://movieapi1.nabeestech.com/moviebox/subtitles',
] as const;
export const MOVIEBOX_STREAM_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  Accept: 'video/mp4,*/*;q=0.8',
  'Accept-Language': 'en-GB,en-US;q=0.9,en;q=0.8',
  Origin: MOVIEBOX_WEB_ORIGIN,
  Referer: `${MOVIEBOX_WEB_ORIGIN}/`,
  'Sec-Fetch-Site': 'cross-site',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Dest': 'video',
};
// Sport3 servers are ordered: use the first as primary and the second as fallback.
export const SPORTS_API_BASES = [
  'https://movieapi1.nabeestech.com/sport3',
  'https://movieapi2.nabeestech.com/sport3',
] as const;
// Prefer the user's Pluto servers. The final entry matches the verified resolver
// used by nabees-stream when those catalogs contain no playable channel ids.
export const PLUTO_API_BASES = [
  'https://movieapi1.nabeestech.com/pluto',
  'https://movieapi2.nabeestech.com/pluto',
  'https://movieapi.freesrv.com/pluto',
] as const;
export const PLUTO_WEB_STREAM_PROXY_URL = 'https://stream.nabees.online/api/pluto/stream';

export type CaptionCue = { start: number; end: number; text: string };
export type SubtitleFileFormat = 'srt' | 'vtt';

export type SubtitleSelection =
  | { source: 'off' }
  | { source: 'native'; trackId: string; language: string }
  | { source: 'provider' | 'url'; url: string; language: string }
  | { source: 'local'; text: string; language: string };

export const SUBTITLE_FONT_SIZE_MIN = 12;
export const SUBTITLE_FONT_SIZE_MAX = 28;
export const SUBTITLE_OFFSET_STEP_SECONDS = 0.5;
export const SUBTITLE_OFFSET_LIMIT_SECONDS = 10;
export const SUBTITLE_COLORS = [
  { label: 'White', value: '#ffffff' },
  { label: 'Yellow', value: '#ffe66d' },
  { label: 'Cyan', value: '#8be9fd' },
] as const;
export const SUBTITLE_POSITIONS = ['bottom', 'middle', 'top'] as const;
export type SubtitlePosition = (typeof SUBTITLE_POSITIONS)[number];

export function adjustSubtitleFontSize(current: number, change: number): number {
  return Math.max(SUBTITLE_FONT_SIZE_MIN, Math.min(SUBTITLE_FONT_SIZE_MAX, current + change));
}

export function adjustSubtitleOffset(current: number, change: number): number {
  const next = (Number.isFinite(current) ? current : 0) + change * SUBTITLE_OFFSET_STEP_SECONDS;
  return Math.max(-SUBTITLE_OFFSET_LIMIT_SECONDS, Math.min(SUBTITLE_OFFSET_LIMIT_SECONDS, next));
}

export function clampSubtitleOffset(offsetSeconds: number): number {
  if (!Number.isFinite(offsetSeconds)) return 0;
  return Math.max(-SUBTITLE_OFFSET_LIMIT_SECONDS, Math.min(SUBTITLE_OFFSET_LIMIT_SECONDS, offsetSeconds));
}

export function selectSubtitlesOff(): SubtitleSelection {
  return { source: 'off' };
}

export function selectNativeSubtitles(trackId: string, language: string): SubtitleSelection {
  return { source: 'native', trackId, language };
}

export function selectProviderSubtitles(url: string, language: string): SubtitleSelection {
  return { source: 'provider', url, language };
}

export function selectLocalSubtitles(text: string, language: string): SubtitleSelection {
  return { source: 'local', text, language };
}

export function selectUrlSubtitles(url: string, language: string): SubtitleSelection {
  return { source: 'url', url, language };
}

export function getSubtitleMediaKey(
  subjectId: string,
  kind: string,
  season: number,
  episode: number,
  downloadId = '',
): string {
  const subject = String(subjectId || '').trim();
  if (subject) {
    const encodedSubject = encodeURIComponent(subject);
    if (kind.toLowerCase() === 'series') {
      return `series:${encodedSubject}:s${Math.max(1, Math.floor(season || 1))}:e${Math.max(1, Math.floor(episode || 1))}`;
    }
    return `movie:${encodedSubject}`;
  }
  return downloadId ? `download:${encodeURIComponent(downloadId)}` : '';
}

function normalizeSubtitleLanguage(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
}

function hashSubtitleIdentity(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function getSubtitleTimingTrackKey(selection: SubtitleSelection): string {
  if (selection.source === 'off') return '';
  const language = normalizeSubtitleLanguage(selection.language);
  if (language && !['online subtitles', 'subtitle', 'subtitles', 'unknown'].includes(language)) {
    return `language:${encodeURIComponent(language)}`;
  }
  if (selection.source === 'provider' || selection.source === 'url') {
    return `file:${hashSubtitleIdentity(selection.url)}`;
  }
  if (selection.source === 'local') {
    return `file:${hashSubtitleIdentity(selection.text)}`;
  }
  if (selection.source === 'native') {
    return `track:${hashSubtitleIdentity(selection.trackId)}`;
  }
  return '';
}

export function findPreferredSubtitle<T extends { language?: string; code?: string }>(
  tracks: T[],
  preferredLanguage: string,
): T | undefined {
  const preferred = normalizeSubtitleLanguage(preferredLanguage);
  if (!preferred) return undefined;
  return tracks.find((track) => (
    normalizeSubtitleLanguage(String(track.language || '')) === preferred
    || normalizeSubtitleLanguage(String(track.code || '')) === preferred
  )) || tracks.find((track) => normalizeSubtitleLanguage(String(track.language || '')).startsWith(`${preferred} `));
}

export function detectSubtitleFormat(content: string, sourceUrl = ''): SubtitleFileFormat | null {
  const normalized = content.replace(/^\uFEFF/, '').trimStart();
  if (/^WEBVTT(?:\s|$)/i.test(normalized)) return 'vtt';
  if (/^(?:\d+\s*\n)?\d{1,2}:\d{2}(?::\d{2})?[,.]\d+\s*-->/m.test(normalized)) return 'srt';
  try {
    const path = new URL(sourceUrl).pathname.toLocaleLowerCase();
    if (path.endsWith('.vtt')) return 'vtt';
    if (path.endsWith('.srt')) return 'srt';
  } catch {
    // Content validation is authoritative when the URL has no file extension.
  }
  return null;
}

export function getActiveCaption(
  selection: SubtitleSelection,
  cues: CaptionCue[],
  currentTime: number,
  cuesForSelection: SubtitleSelection | null,
  offsetSeconds = 0,
): string | undefined {
  if (selection.source !== 'local' && selection.source !== 'url' && selection.source !== 'provider') {
    return undefined;
  }
  if (cuesForSelection !== selection) return undefined;
  const captionTime = currentTime - (Number.isFinite(offsetSeconds) ? offsetSeconds : 0);
  return cues.find((cue) => captionTime >= cue.start && captionTime <= cue.end)?.text;
}

function secondsFromTimestamp(value: string): number | null {
  const match = value.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d+))?$/);
  if (!match) return null;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (minutes >= 60 || seconds >= 60) return null;
  const fraction = match[4] ? Number(`0.${match[4]}`) : 0;
  return hours * 3600 + minutes * 60 + seconds + fraction;
}

export function parseCaptions(input: string): CaptionCue[] {
  const body = input.replace(/^\uFEFF/, '').replace(/\r/g, '').replace(/^WEBVTT[^\n]*\n/i, '');
  return body
    .split(/\n{2,}/)
    .flatMap((block) => {
      const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
      const timingIndex = lines.findIndex((line) => line.includes('-->'));
      if (timingIndex < 0) return [];
      const timing = lines[timingIndex].split('-->');
      if (timing.length < 2) return [];
      const start = secondsFromTimestamp(timing[0]);
      const end = secondsFromTimestamp(timing[1].trim().split(/\s+/)[0]);
      const text = lines.slice(timingIndex + 1)
        .join('\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .trim();
      return start !== null && end !== null && end > start && text ? [{ start, end, text }] : [];
    })
    .sort((a, b) => a.start - b.start);
}

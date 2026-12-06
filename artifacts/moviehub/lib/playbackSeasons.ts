import { getStreams, type Movie } from './providers';
import type { PlaybackSeason } from '@/components/PlaybackOptionsPanel';

export function buildPlaybackSeasons(input: any[]): PlaybackSeason[] {
  return (Array.isArray(input) ? input : []).map((item: any, index: number) => {
    const number = Number(item.se ?? item.season ?? index + 1) || index + 1;
    const rawEpisodes = item.episodes || item.episodeList || item.eps || item.allEp;
    const episodeRows = Array.isArray(rawEpisodes)
      ? rawEpisodes
      : typeof rawEpisodes === 'string'
        ? rawEpisodes.split(/[|,;]/).map((entry) => entry.trim()).filter(Boolean)
        : [];
    const count = Math.min(60, Math.max(episodeRows.length, Number(item.maxEp || item.episodeCount || 0)));
    const episodes = Array.from({ length: count }, (_, episodeIndex) => {
      const source = episodeRows[episodeIndex];
      const episodeNumber = typeof source === 'object'
        ? Number(source.ep ?? source.episode ?? source.number ?? episodeIndex + 1)
        : Number(String(source || '').match(/\d+/)?.[0] || episodeIndex + 1);
      const title = typeof source === 'object'
        ? String(source.title || source.name || source.episodeName || `Episode ${String(episodeNumber).padStart(2, '0')}`)
        : `Episode ${String(episodeNumber).padStart(2, '0')}`;
      return {
        number: episodeNumber || episodeIndex + 1,
        title,
        summary: typeof source === 'object' ? String(source.description || source.summary || '') : '',
        duration: typeof source === 'object' ? Number(source.duration) || undefined : undefined,
      };
    });
    return { number, label: String(item.name || item.title || `Season ${number}`), episodes };
  });
}

export type EpisodeSourceSize = { quality: string; size: string; format: string };

export async function loadEpisodeSizes(
  movie: Movie,
  season: number,
  episodes: PlaybackSeason['episodes'],
): Promise<Record<number, EpisodeSourceSize[]>> {
  const sizes: Record<number, EpisodeSourceSize[]> = {};
  for (let offset = 0; offset < episodes.length; offset += 4) {
    const batch = episodes.slice(offset, offset + 4);
    const rows = await Promise.all(batch.map(async (item) => {
      try {
        const streams = await getStreams(movie, season, item.number);
        return [item.number, streams.map(({ quality, size, format }) => ({ quality, size, format }))] as [number, EpisodeSourceSize[]];
      } catch {
        return [item.number, []] as [number, EpisodeSourceSize[]];
      }
    }));
    rows.forEach(([episodeNumber, resources]) => { sizes[episodeNumber] = resources; });
  }
  return sizes;
}

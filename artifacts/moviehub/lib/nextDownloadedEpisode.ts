import type { DownloadItem } from './Downloads';
import { episodeBelongsToSeries, getEpisodeIdentity, type EpisodeIdentity } from './downloadEpisodes';
import { normalizeDownloadResolution } from './downloadVariants';

type LocatedEpisode = {
  item: DownloadItem;
  identity: EpisodeIdentity & { season: number; episode: number };
};

export type CurrentEpisodeReference = {
  seriesKey?: string;
  seriesTitle?: string;
  season: number;
  episode: number;
  audioVariantKey?: string;
  resolution?: string;
};

export function isAutoplayEpisodeLoadFailure(
  activeUrl: string,
  pendingAutoplayUrl: string,
  failedAutoplayUrl: string,
): boolean {
  return !!activeUrl && (activeUrl === pendingAutoplayUrl || activeUrl === failedAutoplayUrl);
}

export function findNextDownloadedEpisode(
  items: readonly DownloadItem[],
  current: CurrentEpisodeReference,
): DownloadItem | undefined {
  if (!Number.isFinite(current.season) || current.season < 1
    || !Number.isFinite(current.episode) || current.episode < 1) return undefined;

  const candidates: LocatedEpisode[] = items.flatMap((item) => {
    if (item.state !== 'complete' || !(item.localUri || item.uri)
      || !episodeBelongsToSeries(item, current.seriesKey, current.seriesTitle)) return [];
    const identity = getEpisodeIdentity(item);
    if (!identity || typeof identity.season !== 'number' || typeof identity.episode !== 'number') return [];
    if (identity.season < current.season
      || (identity.season === current.season && identity.episode <= current.episode)) return [];
    return [{ item, identity: identity as EpisodeIdentity & { season: number; episode: number } }];
  }).sort((left, right) => (
    left.identity.season - right.identity.season
    || left.identity.episode - right.identity.episode
  ));

  const nextIdentity = candidates[0]?.identity;
  if (!nextIdentity) return undefined;

  const nextVariants = candidates.filter(({ identity }) => (
    identity.season === nextIdentity.season && identity.episode === nextIdentity.episode
  ));
  const preferredAudio = current.audioVariantKey || 'auto';
  const preferredResolution = normalizeDownloadResolution(current.resolution);

  nextVariants.sort((left, right) => {
    const leftAudio = left.item.audioVariantKey || 'auto';
    const rightAudio = right.item.audioVariantKey || 'auto';
    const audioScore = Number(leftAudio !== preferredAudio) - Number(rightAudio !== preferredAudio);
    if (audioScore) return audioScore;

    if (preferredResolution) {
      const leftMatches = normalizeDownloadResolution(left.item.resolution) === preferredResolution;
      const rightMatches = normalizeDownloadResolution(right.item.resolution) === preferredResolution;
      const resolutionScore = Number(rightMatches) - Number(leftMatches);
      if (resolutionScore) return resolutionScore;
    }
    return 0;
  });

  return nextVariants[0]?.item;
}

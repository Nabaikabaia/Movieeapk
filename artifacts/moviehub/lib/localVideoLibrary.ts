export type LocalVideo = {
  id: string;
  name: string;
  uri: string;
  modifiedAt: number;
  source: 'picked' | 'device';
  folder?: string;
};

export type LocalVideoCategory = 'all' | 'series' | 'movies';
export type LocalVideoSort = 'newest' | 'oldest' | 'name';

export type EpisodeMatch = {
  series: string;
  season: number;
  episode: number;
};

export type LocalVideoFolderGroup = {
  folder: string;
  recent: number;
  series: { title: string; videos: LocalVideo[]; recent: number }[];
  other: LocalVideo[];
  count: number;
};

export function getEpisodeIdentity(name: string): EpisodeMatch | null {
  const clean = name.replace(/\.[^.]+$/, '');
  const match = clean.match(/^(.*?)\s*[\[({._ -]*S(\d{1,2})[._ -]*E(\d{1,3})\b/i)
    || clean.match(/^(.*?)\s*[\[({._ -]*(\d{1,2})x(\d{1,3})\b/i);
  if (!match || !match[1].trim()) return null;
  const season = Number(match[2]);
  const episode = Number(match[3]);
  return season > 0 && episode > 0
    ? { series: match[1].replace(/[._-]+/g, ' ').trim(), season, episode }
    : null;
}

export function groupLocalVideos(
  videos: LocalVideo[],
  options: {
    search?: string;
    category?: LocalVideoCategory;
    sort?: LocalVideoSort;
  } = {},
): LocalVideoFolderGroup[] {
  const term = String(options.search || '').trim().toLocaleLowerCase();
  const category = options.category || 'all';
  const sort = options.sort || 'newest';
  const folders = new Map<string, {
    folder: string;
    recent: number;
    series: Map<string, { title: string; videos: LocalVideo[]; recent: number }>;
    other: LocalVideo[];
  }>();

  for (const video of videos) {
    const folder = String(video.folder || (video.source === 'picked' ? 'Picked files' : 'Other videos')).trim()
      || 'Other videos';
    const episode = getEpisodeIdentity(video.name);
    const matchesSearch = !term
      || video.name.toLocaleLowerCase().includes(term)
      || folder.toLocaleLowerCase().includes(term)
      || !!episode?.series.toLocaleLowerCase().includes(term);
    if (!matchesSearch) continue;
    if (episode && category === 'movies') continue;
    if (!episode && category === 'series') continue;

    const key = folder.toLocaleLowerCase();
    const group = folders.get(key) || {
      folder,
      recent: 0,
      series: new Map<string, { title: string; videos: LocalVideo[]; recent: number }>(),
      other: [],
    };
    group.recent = Math.max(group.recent, video.modifiedAt || 0);
    if (!episode) {
      group.other.push(video);
    } else {
      const seriesKey = episode.series.toLocaleLowerCase();
      const series = group.series.get(seriesKey) || { title: episode.series, videos: [], recent: 0 };
      series.videos.push(video);
      series.recent = Math.max(series.recent, video.modifiedAt || 0);
      group.series.set(seriesKey, series);
    }
    folders.set(key, group);
  }

  const compareVideos = (left: LocalVideo, right: LocalVideo) => (
    sort === 'name'
      ? left.name.localeCompare(right.name)
      : sort === 'newest'
        ? right.modifiedAt - left.modifiedAt
        : left.modifiedAt - right.modifiedAt
  );
  const compareRecent = (left: { recent: number }, right: { recent: number }) => (
    sort === 'newest'
      ? right.recent - left.recent
      : sort === 'oldest'
        ? left.recent - right.recent
        : 0
  );

  return [...folders.values()]
    .map((folder) => {
      const series = [...folder.series.values()].map((item) => ({
        ...item,
        videos: item.videos.sort((left, right) => {
          const leftEpisode = getEpisodeIdentity(left.name)!;
          const rightEpisode = getEpisodeIdentity(right.name)!;
          return leftEpisode.season - rightEpisode.season
            || leftEpisode.episode - rightEpisode.episode
            || left.name.localeCompare(right.name);
        }),
      }));
      series.sort((left, right) => (
        sort === 'name'
          ? left.title.localeCompare(right.title)
          : compareRecent(left, right)
      ));
      return {
        ...folder,
        series,
        other: folder.other.sort(compareVideos),
        count: folder.other.length + series.reduce((total, item) => total + item.videos.length, 0),
      };
    })
    .sort((left, right) => (
      sort === 'name'
        ? left.folder.localeCompare(right.folder)
        : compareRecent(left, right)
    ));
}

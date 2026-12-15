export interface NovelCover {
  id?: string;
  url: string;
  width?: number;
  height?: number;
  blurHash?: string;
  averageHueLight?: string;
  averageHueDark?: string;
}

export interface Novel {
  novelId: string;
  novelType?: number;
  title: string;
  cover?: NovelCover;
  summary?: string;
  score?: string;
  totalViews?: string;
  totalChapters?: number;
  genres?: string[];
  tags?: string[];
  totalWords?: number;
  totalWordsFormat?: string;
  detailPath: string;
  author?: string;
  language?: string;
  novelStatus?: number;
  novelStatusDesc?: string;
}

export interface NovelGenre {
  genreId: string;
  title?: string;
  name?: string;
  link?: string;
}

export interface NovelPager {
  hasMore: boolean;
  nextPage: string;
  page: string;
  perPage: number;
  totalCount: number;
}

export interface NovelChapter {
  chapterId: string;
  chapterName: string;
  seq: number;
  totalWords: number;
  novelId: string;
  fileUrl?: string;
}

export interface NovelChapterContent extends NovelChapter {
  content: string;
}

export interface NovelListResponse {
  title?: string;
  contentList?: Novel[];
  list?: Novel[];
  pager?: NovelPager;
}

export interface NovelRankingsResponse extends NovelListResponse {
  rankings?: { rankingId: number; title: string }[];
}

export interface NovelGenreResponse extends NovelListResponse {
  genreId: string;
  genres: NovelGenre[];
}

export interface NovelChaptersResponse {
  chapterList: NovelChapter[];
  pager?: NovelPager;
}

export interface NovelApiHealth {
  status: string;
  version?: string;
  endpoints_available?: number;
}

type ApiEnvelope<T> = {
  code: number;
  message?: string;
  data: T;
};

const NOVEL_API_BASE = 'https://novel-api.nabaikabaiaguo.workers.dev';
const SAFE_API_ERROR = 'Novels are temporarily unavailable. Check your connection and try again.';

export class NovelApiError extends Error {
  constructor(message = SAFE_API_ERROR) {
    super(message);
    this.name = 'NovelApiError';
  }
}

async function fetchEnvelope<T>(path: string, signal?: AbortSignal): Promise<T> {
  try {
    const response = await fetch(`${NOVEL_API_BASE}${path}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) throw new NovelApiError();

    const envelope = await response.json() as ApiEnvelope<T>;
    if (envelope?.code !== 0 || envelope.data == null) throw new NovelApiError();
    return envelope.data;
  } catch {
    throw new NovelApiError();
  }
}

function pageQuery(page: number, limit: number): string {
  const params = new URLSearchParams({ p: String(page), l: String(limit) });
  return params.toString();
}

export const novelsApi = {
  search(query: string, page = 1, limit = 20, signal?: AbortSignal): Promise<NovelListResponse> {
    const params = new URLSearchParams({ q: query, p: String(page), l: String(limit) });
    return fetchEnvelope(`/search?${params.toString()}`, signal);
  },

  getNovel(detailPath: string, signal?: AbortSignal): Promise<Novel> {
    return fetchEnvelope(`/novel/${encodeURIComponent(detailPath)}`, signal);
  },

  getChapters(
    novelId: string,
    order: 'ASC' | 'DESC' = 'ASC',
    page = 1,
    limit = 100,
    signal?: AbortSignal,
  ): Promise<NovelChaptersResponse> {
    const params = new URLSearchParams({ id: novelId, order, p: String(page), l: String(limit) });
    return fetchEnvelope(`/chapters?${params.toString()}`, signal);
  },

  getChapter(chapterId: string, signal?: AbortSignal): Promise<NovelChapterContent> {
    return fetchEnvelope(`/chapter/${encodeURIComponent(chapterId)}`, signal);
  },

  getRecommendations(novelId: string, page = 1, limit = 10, signal?: AbortSignal): Promise<NovelListResponse> {
    const params = new URLSearchParams({ id: novelId, p: String(page), l: String(limit) });
    return fetchEnvelope(`/recommend?${params.toString()}`, signal);
  },

  getFeatured(page = 1, limit = 20, signal?: AbortSignal): Promise<NovelListResponse> {
    return fetchEnvelope(`/featured?${pageQuery(page, limit)}`, signal);
  },

  getRankings(rank: 1 | 2 | 3, page = 1, limit = 20, signal?: AbortSignal): Promise<NovelRankingsResponse> {
    const params = new URLSearchParams({ rank: String(rank), p: String(page), l: String(limit) });
    return fetchEnvelope(`/rankings?${params.toString()}`, signal);
  },

  getGenre(
    genreId: string,
    status: 0 | 1 | 2 = 0,
    sort: 1 | 2 = 1,
    page = 1,
    limit = 20,
    signal?: AbortSignal,
  ): Promise<NovelGenreResponse> {
    const params = new URLSearchParams({
      status: String(status),
      sort: String(sort),
      p: String(page),
      l: String(limit),
    });
    return fetchEnvelope(`/genre/${encodeURIComponent(genreId)}?${params.toString()}`, signal);
  },

  getCurated(operationId = 52, page = 1, limit = 10, signal?: AbortSignal): Promise<NovelListResponse> {
    const params = new URLSearchParams({ op: String(operationId), p: String(page), l: String(limit) });
    return fetchEnvelope(`/operation/content?${params.toString()}`, signal);
  },

  async getAllGenres(signal?: AbortSignal): Promise<NovelGenre[]> {
    const response = await this.getGenre('1009', 0, 1, 1, 1, signal);
    return Array.isArray(response.genres)
      ? response.genres.map((genre) => ({
        ...genre,
        title: String(genre.title || genre.name || genre.genreId),
      }))
      : [];
  },

  async health(signal?: AbortSignal): Promise<NovelApiHealth> {
    try {
      const response = await fetch(`${NOVEL_API_BASE}/health`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });
      if (!response.ok) throw new NovelApiError();
      const body = await response.json() as NovelApiHealth;
      if (body.status !== 'healthy') throw new NovelApiError();
      return body;
    } catch {
      throw new NovelApiError();
    }
  },
};

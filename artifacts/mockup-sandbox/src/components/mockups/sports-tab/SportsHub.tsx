import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  ArrowDownRight,
  Bell,
  CalendarDays,
  ChevronRight,
  CircleUserRound,
  Clock3,
  Compass,
  Ellipsis,
  Flame,
  Home,
  Info,
  Play,
  Radio,
  Search,
  Trophy,
  X,
} from "lucide-react";
import "./_sports-hub.css";

type MatchStatus = "Live" | "Upcoming" | "Results";
type ApiObject = Record<string, any>;

type SportCategory = {
  id: string;
  name: string;
  slug: string;
};

type Match = {
  id: string;
  sport: string;
  sportSlug: string;
  competition: string;
  round: string;
  status: MatchStatus;
  clock: string;
  home: string;
  away: string;
  homeScore: string | null;
  awayScore: string | null;
  homeColor: string;
  awayColor: string;
  startTime: string;
  matchPageUrl: string;
};

type NewsItem = {
  id: string;
  title: string;
  image: string;
  publishedAt: string;
  sourceUrl: string;
};

const filters: ("All" | MatchStatus)[] = ["All", "Live", "Upcoming", "Results"];
const SPORTS_API_BASES = [
  "https://movieapi1.nabeestech.com/sports2",
  "https://movieapi2.nabeestech.com/sports2",
];

function record(value: unknown): ApiObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value as ApiObject : {};
}

function list(value: unknown): ApiObject[] {
  return Array.isArray(value) ? value.map(record) : [];
}

function text(value: unknown, fallback = ""): string {
  return value === null || value === undefined ? fallback : String(value);
}

function normalizeSlug(value: unknown): string {
  const slug = text(value, "other").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug === "soccer" ? "football" : slug || "other";
}

function unwrap(value: unknown): ApiObject {
  const outer = record(value);
  return Object.keys(record(outer.data)).length ? record(outer.data) : outer;
}

async function fetchSports(path: string, signal?: AbortSignal): Promise<ApiObject> {
  for (const base of SPORTS_API_BASES) {
    if (signal?.aborted) throw new Error("Sports request cancelled.");
    try {
      const response = await fetch(`${base}/${path}`, {
        signal,
        headers: { Accept: "application/json" },
      });
      const payload = unwrap(await response.json());
      if (!response.ok || payload.error) continue;
      return payload;
    } catch {
      if (signal?.aborted) throw new Error("Sports request cancelled.");
    }
  }
  throw new Error("Sports service is temporarily unavailable.");
}

function statusFromApi(raw: ApiObject): MatchStatus {
  const status = `${text(raw.shortStatus)} ${text(raw.status)}`;
  const group = Number(raw.statusGroup);
  if (group === 3 || /\b(live|half|period|quarter|inning|set|overtime)\b/i.test(status)) return "Live";
  if (group === 4 || /\b(final|full time|ended|finished|result|cancelled|abandoned)\b/i.test(status)) return "Results";
  return "Upcoming";
}

function mapMatch(raw: ApiObject, categories: SportCategory[]): Match | null {
  const id = text(raw.id || raw.gameId);
  if (!id) return null;
  const category = categories.find((item) => item.id === text(raw.sportId))
    || categories.find((item) => normalizeSlug(item.name) === normalizeSlug(raw.sport));
  const home = record(raw.home);
  const away = record(raw.away);
  const score = record(raw.score);
  const homeScore = home.score ?? score.home;
  const awayScore = away.score ?? score.away;
  const safeColor = (value: unknown) => /^#[\da-f]{3,8}$/i.test(text(value)) ? text(value) : "#586662";
  const matchPageUrl = [raw.matchPageUrl, raw.matchUrl, raw.pageUrl, raw.url].find((value) => /^https?:\/\//i.test(text(value)));
  return {
    id,
    sport: category?.name || text(raw.sport, "Sports"),
    sportSlug: category?.slug || normalizeSlug(raw.sport),
    competition: text(raw.competition, "Competition"),
    round: text(raw.roundName || raw.round || raw.groupName),
    status: statusFromApi(raw),
    clock: text(raw.gameTime || raw.preciseGameTime || raw.shortStatus || raw.status),
    home: text(home.name || home.longName || home.shortName, "Home"),
    away: text(away.name || away.longName || away.shortName, "Away"),
    homeScore: homeScore === null || homeScore === undefined ? null : text(homeScore),
    awayScore: awayScore === null || awayScore === undefined ? null : text(awayScore),
    homeColor: safeColor(home.color),
    awayColor: safeColor(away.color),
    startTime: text(raw.startTime),
    matchPageUrl: text(matchPageUrl),
  };
}

function mapNews(raw: ApiObject, index: number): NewsItem | null {
  const title = text(raw.title || raw.headline);
  if (!title) return null;
  const image = typeof raw.image === "string" ? raw.image : text(record(raw.image).url);
  const sourceUrl = text(raw.sourceUrl || raw.url);
  return {
    id: text(raw.id || raw.newsId || raw.sourceId, `news-${index + 1}`),
    title,
    image: /^https?:\/\//i.test(image) ? image : "",
    publishedAt: text(raw.publishDate || raw.publishedAt || raw.date || raw.createTime),
    sourceUrl: /^https?:\/\//i.test(sourceUrl) ? sourceUrl : "",
  };
}

function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function displayNewsDate(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();
}

export function SportsHub() {
  const [sport, setSport] = useState<string>("all");
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const [activeNav, setActiveNav] = useState("Sports");
  const [categories, setCategories] = useState<SportCategory[]>([]);
  const [fixtures, setFixtures] = useState<Match[]>([]);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [selectedDetails, setSelectedDetails] = useState<ApiObject | null>(null);
  const [detailsReload, setDetailsReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [feedError, setFeedError] = useState("");
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const todayLabel = new Date().toLocaleDateString([], { month: "short", day: "numeric" });

  const loadLiveData = useCallback(async (signal?: AbortSignal) => {
    setRefreshing(true);
    try {
      const [sportsPayload, gamesPayload, newsPayload] = await Promise.all([
        fetchSports("sports", signal),
        fetchSports(`games?date=${localDateString(new Date())}&days=0`, signal),
        fetchSports("news?limit=8", signal),
      ]);
      const nextCategories = list(sportsPayload.sports || sportsPayload.categories)
        .map((item, index) => ({
          id: text(item.id, `sport-${index + 1}`),
          name: text(item.name || item.title, "Sport"),
          slug: normalizeSlug(item.slug || item.name),
        }))
        .filter((item) => item.slug !== "other");
      const rawMatches = list(gamesPayload.matches || gamesPayload.games);
      const nextMatches = rawMatches
        .map((item) => mapMatch(item, nextCategories))
        .filter((item): item is Match => !!item)
        .sort((left, right) => {
          const order = { Live: 0, Upcoming: 1, Results: 2 };
          if (order[left.status] !== order[right.status]) return order[left.status] - order[right.status];
          return left.status === "Results"
            ? Date.parse(right.startTime) - Date.parse(left.startTime)
            : Date.parse(left.startTime) - Date.parse(right.startTime);
        });
      const nextNews = list(newsPayload.news || newsPayload.articles)
        .map(mapNews)
        .filter((item): item is NewsItem => !!item);
      setCategories(nextCategories);
      setFixtures(nextMatches);
      setNews(nextNews);
      setFeedError("");
    } catch {
      if (!signal?.aborted) setFeedError("Live sports data is temporarily unavailable.");
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadLiveData(controller.signal);
    const interval = window.setInterval(() => void loadLiveData(), 60_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [loadLiveData]);

  useEffect(() => {
    if (!selectedMatch) {
      setSelectedDetails(null);
      return undefined;
    }
    const controller = new AbortController();
    setSelectedDetails(null);
    setDetailsLoading(true);
    setDetailsError("");
    void fetchSports(`match/details?gameId=${encodeURIComponent(selectedMatch.id)}`, controller.signal)
      .then(setSelectedDetails)
      .catch(() => {
        if (!controller.signal.aborted) setDetailsError("Match details are temporarily unavailable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailsLoading(false);
      });
    return () => controller.abort();
  }, [selectedMatch?.id, detailsReload]);

  const visibleFixtures = useMemo(
    () =>
      fixtures.filter(
        (match) =>
          (sport === "all" || match.sportSlug === sport) &&
          (filter === "All" || match.status === filter),
      ),
    [fixtures, sport, filter],
  );
  const liveCount = fixtures.filter((match) => match.status === "Live").length;
  const featured = fixtures.find((match) => match.status === "Live")
    || fixtures.find((match) => match.status === "Upcoming")
    || fixtures[0]
    || null;
  const selectedDetailMatch = record(selectedDetails?.match);
  const selectedStreams = [
    ...(Array.isArray(selectedDetails?.streams) ? selectedDetails.streams : []),
    ...(Array.isArray(selectedDetails?.sources) ? selectedDetails.sources : []),
  ]
    .map((source) => typeof source === "string" ? source : text(record(source).streamUrl || record(source).url || record(source).path || record(source).src))
    .filter((url) => /^https?:\/\//i.test(url));
  const homeLineups = list(record(selectedDetailMatch.home).lineups);
  const awayLineups = list(record(selectedDetailMatch.away).lineups);
  const missingPlayers = record(selectedDetailMatch.missingPlayers);
  const predictions = list(selectedDetailMatch.predictions);
  const topPerformers = list(selectedDetailMatch.topPerformers);
  const trends = list(selectedDetailMatch.trends);
  const matchNews = list(selectedDetailMatch.news);
  const venueValue = selectedDetailMatch.venue;
  const venueName = typeof venueValue === "string"
    ? venueValue
    : text(record(venueValue).name || selectedDetailMatch.stadium);

  return (
    <main className="sports-hub-frame relative mx-auto min-h-[100dvh] w-full max-w-[430px] overflow-hidden">
      <div className="sports-hub-scroll min-h-[100dvh] overflow-y-auto pb-28">
        <header className="px-5 pt-12">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="grid h-8 w-8 place-items-center rounded-[11px] bg-[#f04c3b] text-white shadow-[0_5px_18px_rgba(240,76,59,.28)]">
                <Radio size={16} strokeWidth={2.5} />
              </div>
              <span className="text-[13px] font-extrabold tracking-[-.4px] text-[#f7f3ea]">moviehub</span>
              <span className="h-3 w-px bg-white/15" />
              <span className="text-[10px] font-bold uppercase tracking-[1.5px] text-[#aeb1b1]">Sports</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                aria-label="Search sports"
                className="grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/[.045] text-[#d5d8d6]"
                onClick={() => setSelectedMatch(featured)}
              >
                <Search size={16} />
              </button>
              <button
                aria-label="Notifications"
                className="relative grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/[.045] text-[#d5d8d6]"
                onClick={() => void loadLiveData()}
              >
                <Bell size={16} />
                <span className="absolute right-[8px] top-[7px] h-1.5 w-1.5 rounded-full bg-[#f04c3b]" />
              </button>
            </div>
          </div>
          <div className="mt-8 flex items-end justify-between">
            <div>
              <p className="flex items-center gap-1.5 text-[9px] font-extrabold uppercase tracking-[2px] text-[#f16b55]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#f16b55]" />
                The action is on
              </p>
              <h1 className="mt-1 text-[34px] font-black leading-[1.02] tracking-[-1.5px] text-[#faf7ef]">
                Matchday<span className="text-[#f04c3b]">.</span>
              </h1>
            </div>
            <button
              onClick={() => void loadLiveData()}
              className="mb-0.5 flex h-9 items-center gap-2 rounded-full border border-white/10 bg-white/[.045] px-3 text-[10px] font-semibold text-[#d6d8d5]"
            >
              <CalendarDays size={14} />
              {refreshing ? "Updating…" : `Today, ${todayLabel}`}
            </button>
          </div>
          {feedError && !fixtures.length ? (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-white/10 bg-white/[.04] px-3.5 py-3 text-[11px] text-[#b9c0bb]">
              <span>{feedError}</span>
              <button onClick={() => void loadLiveData()} className="font-bold text-[#ff8b76]">Retry</button>
            </div>
          ) : null}
        </header>

        <section className="mt-6 px-4" aria-label="Featured live match">
          {featured ? (
            <button
              onClick={() => setSelectedMatch(featured)}
              className="sports-hero relative block min-h-[224px] w-full overflow-hidden rounded-[24px] border border-white/10 p-4 text-left"
            >
              <div className="sports-hero-lines pointer-events-none absolute inset-0" />
              <div className="relative flex items-center justify-between">
                <span className="flex items-center gap-2 rounded-full border border-[#ff725f]/35 bg-[#2d2223]/80 px-2.5 py-1.5 text-[9px] font-extrabold uppercase tracking-[1.15px] text-[#ff8b76]">
                  {featured.status === "Live" ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ff705d]" /> : null}
                  {featured.status}
                </span>
                <span className="text-[9px] font-semibold tracking-[.45px] text-[#d2d0ca]">{featured.sport} · {featured.competition}</span>
              </div>
              <div className="relative mt-5 flex items-center justify-between">
                <div className="w-[35%]">
                  <div className="sports-crest" style={{ "--crest": featured.homeColor } as CSSProperties}>{initials(featured.home)}</div>
                  <p className="mt-2 text-[11px] font-bold leading-tight text-[#f8f5ee]">{featured.home}</p>
                </div>
                <div className="flex flex-1 items-center justify-center gap-3">
                  <span className="sports-score">{featured.homeScore ?? "—"}</span>
                  <span className="mt-1 text-[10px] font-bold text-white/35">:</span>
                  <span className="sports-score">{featured.awayScore ?? "—"}</span>
                </div>
                <div className="w-[35%] text-right">
                  <div className="sports-crest ml-auto" style={{ "--crest": featured.awayColor } as CSSProperties}>{initials(featured.away)}</div>
                  <p className="mt-2 text-[11px] font-bold leading-tight text-[#f8f5ee]">{featured.away}</p>
                </div>
              </div>
              <div className="relative mt-4 flex items-center justify-between border-t border-white/10 pt-3">
                <span className="flex items-center gap-1.5 text-[9px] font-bold tracking-[.65px] text-[#ff9a84]">
                  <Clock3 size={12} /> {featured.clock || featured.startTime}
                </span>
                <span className="flex items-center gap-1 text-[9px] font-semibold text-[#cccac3]">
                  Match center <ChevronRight size={13} />
                </span>
              </div>
            </button>
          ) : (
            <div className="sports-hero rounded-[24px] border border-white/10 px-5 py-8 text-center text-[11px] text-[#aeb5b0]">
              {loading ? "Loading live fixtures…" : "No match data is available right now."}
            </div>
          )}
        </section>

        <section className="mt-6">
          <div className="mb-3 flex items-end justify-between px-5">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[1.8px] text-[#888f8d]">Find your game</p>
              <h2 className="mt-1 text-[16px] font-extrabold tracking-[-.35px] text-[#f5f2ea]">Sports</h2>
            </div>
            <span className="pb-0.5 text-[9px] font-semibold text-[#858c89]">{categories.length} categories</span>
          </div>
          <div className="sports-chip-row flex gap-2 overflow-x-auto px-5 pb-2">
            <button
              onClick={() => setSport("all")}
              className={`sports-chip ${sport === "all" ? "sports-chip-active" : ""}`}
            >All</button>
            {categories.map((item, index) => (
              <button
                key={item.slug}
                onClick={() => setSport(item.slug)}
                className={`sports-chip ${sport === item.slug ? "sports-chip-active" : ""}`}
              >
                <span className={`sports-chip-mark mark-${index}`} />
                {item.name}
              </button>
            ))}
          </div>
        </section>

        <section className="mt-6 px-4">
          <div className="flex items-end justify-between px-1">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[1.7px] text-[#888f8d]">Between the lines</p>
              <h2 className="mt-1 text-[17px] font-extrabold tracking-[-.5px] text-[#f5f2ea]">From the touchline</h2>
            </div>
            <button onClick={() => void loadLiveData()} className="pb-1 text-[9px] font-bold uppercase tracking-[.8px] text-[#c6c9c4]">{refreshing ? "Updating…" : "Refresh"} <ChevronRight size={12} className="inline" /></button>
          </div>
          <div className="mt-3 space-y-2.5">
            {news.map((item) => (
              <button
                key={item.id}
                disabled={!item.sourceUrl}
                onClick={() => item.sourceUrl && window.open(item.sourceUrl, "_blank", "noopener,noreferrer")}
                className="flex w-full items-center gap-3 rounded-[17px] border border-white/[.075] bg-[#181d1d] p-3 text-left"
              >
                {item.image ? (
                  <img src={item.image} alt="" className="h-[58px] w-[58px] shrink-0 rounded-[13px] object-cover" />
                ) : (
                  <span className="grid h-[58px] w-[58px] shrink-0 place-items-center rounded-[13px] bg-white/[.06]">
                    <Flame size={20} className="text-white/45" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-[8px] font-extrabold tracking-[1px] text-[#e78b76]">{displayNewsDate(item.publishedAt)}</span>
                  <span className="mt-1 block text-[11px] font-bold leading-[1.35] text-[#f0eee7]">{item.title}</span>
                  <span className="mt-1 block text-[9px] text-[#858e89]">{item.sourceUrl ? "Read story" : "Story link unavailable"}</span>
                </span>
                <ChevronRight size={14} className="shrink-0 text-[#77817c]" />
              </button>
            ))}
            {!news.length ? (
              <p className="rounded-[17px] border border-white/[.075] bg-[#181d1d] p-4 text-[10px] text-[#aeb5b0]">
                {loading ? "Loading sports news…" : feedError ? feedError : "No news items were returned by the sports feed."}
              </p>
            ) : null}
          </div>
        </section>

        <section className="mt-5 px-4" aria-label="Match fixtures">
          <div className="flex items-end justify-between px-1">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[17px] font-extrabold tracking-[-.5px] text-[#f5f2ea]">Fixtures</h2>
                {liveCount > 0 && (
                  <span className="flex items-center gap-1 rounded-full bg-[#e94e3d]/15 px-2 py-1 text-[8px] font-extrabold uppercase tracking-[.8px] text-[#ff806e]">
                    <span className="h-1 w-1 rounded-full bg-[#ff705d]" /> {liveCount} live
                  </span>
                )}
              </div>
              <p className="mt-1 text-[10px] text-[#828a87]">{visibleFixtures.length} {visibleFixtures.length === 1 ? "match" : "matches"} · sorted by kickoff</p>
            </div>
            <button
              onClick={() => setFilter("All")}
              className="flex items-center gap-1 pb-1 text-[9px] font-bold uppercase tracking-[.8px] text-[#c6c9c4]"
            >All matches <ArrowDownRight size={12} /></button>
          </div>
          <div className="mt-3 flex gap-1.5">
            {filters.map((item) => (
              <button
                key={item}
                onClick={() => setFilter(item)}
                className={`sports-status-tab ${filter === item ? "sports-status-tab-active" : ""}`}
              >
                {item === "Live" && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                {item}
              </button>
            ))}
          </div>

          <div className="mt-3 space-y-2.5">
            {visibleFixtures.map((match) => (
              <article
                key={match.id}
                onClick={() => setSelectedMatch(match)}
                onKeyDown={(event) => event.key === "Enter" && setSelectedMatch(match)}
                role="button"
                tabIndex={0}
                className="sports-match-card cursor-pointer rounded-[18px] border border-white/[.085] bg-[#181d1d] px-3.5 py-3.5 text-left transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div className="flex items-center justify-between">
                  <p className="truncate pr-2 text-[9px] font-semibold text-[#98a09d]">{match.competition}</p>
                  <span className={`flex shrink-0 items-center gap-1.5 text-[8px] font-extrabold uppercase tracking-[.8px] ${match.status === "Live" ? "text-[#ff806e]" : "text-[#a8aeaa]"}`}>
                    {match.status === "Live" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#f36350]" />}
                    {match.status}
                  </span>
                </div>
                <div className="mt-3 flex items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <div className="sports-mini-crest" style={{ "--crest": match.homeColor } as CSSProperties}>{initials(match.home)}</div>
                    <span className="truncate text-[11px] font-bold text-[#ecebe4]">{match.home}</span>
                  </div>
                  <div className="flex min-w-[62px] items-center justify-center gap-2">
                    {match.status === "Upcoming" ? (
                      <span className="text-[9px] font-bold text-[#d2b58a]">{match.clock}</span>
                    ) : (
                      <>
                        <span className="text-[15px] font-extrabold tracking-[-.5px] text-[#f7f3ea]">{match.homeScore}</span>
                        <span className="text-[9px] text-[#78807d]">—</span>
                        <span className="text-[15px] font-extrabold tracking-[-.5px] text-[#f7f3ea]">{match.awayScore}</span>
                      </>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
                    <span className="truncate text-right text-[11px] font-bold text-[#ecebe4]">{match.away}</span>
                    <div className="sports-mini-crest" style={{ "--crest": match.awayColor } as CSSProperties}>{initials(match.away)}</div>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-white/[.07] pt-2.5">
                  <span className="text-[8px] font-semibold uppercase tracking-[.8px] text-[#818986]">{match.round}</span>
                  <span className="flex items-center gap-1 text-[9px] font-bold text-[#c7cbc5]">Details <ChevronRight size={12} /></span>
                </div>
              </article>
            ))}
            {visibleFixtures.length === 0 && (
              <div className="rounded-[18px] border border-dashed border-white/15 bg-white/[.025] px-5 py-8 text-center">
                <Trophy size={20} className="mx-auto text-[#8e9994]" />
                <p className="mt-2 text-[12px] font-bold text-[#e8e6de]">
                  {loading ? "Loading fixtures…" : feedError ? feedError : "No fixtures in this view"}
                </p>
                {!loading && !feedError ? <p className="mt-1 text-[10px] text-[#89918d]">Try another sport or match status.</p> : null}
                {feedError ? <button onClick={() => void loadLiveData()} className="mt-3 text-[10px] font-bold text-[#ff8b76]">Retry live feed</button> : null}
                {!loading && !feedError ? <button onClick={() => { setSport("all"); setFilter("All"); }} className="mt-3 text-[10px] font-bold text-[#ff8b76]">Reset filters</button> : null}
              </div>
            )}
          </div>
        </section>

        <footer className="px-5 pb-4 pt-6 text-center text-[8px] font-semibold uppercase tracking-[1.25px] text-[#65706b]">
          Your front row, wherever you are
        </footer>
      </div>

      <nav className="sports-bottom-nav absolute bottom-3 left-1/2 z-20 flex h-[66px] w-[calc(100%-28px)] max-w-[402px] -translate-x-1/2 items-center justify-around rounded-[22px] border border-white/10 bg-[#151a1a]/95 px-1">
        {[
          { label: "Home", Icon: Home },
          { label: "Explore", Icon: Compass },
          { label: "Sports", Icon: Trophy },
          { label: "More", Icon: Ellipsis },
          { label: "Me", Icon: CircleUserRound },
        ].map(({ label, Icon }) => (
          <button
            key={label}
            onClick={() => setActiveNav(label)}
            aria-current={activeNav === label ? "page" : undefined}
            className={`flex min-w-[54px] flex-col items-center gap-1 rounded-[15px] px-2.5 py-2 ${activeNav === label ? "bg-[#ef4d3c] text-white" : "text-[#9ba39e]"}`}
          >
            <Icon size={16} />
            <span className="text-[8px] font-semibold">{label}</span>
          </button>
        ))}
      </nav>

      {selectedMatch && (
        <div className="absolute inset-0 z-30 flex items-end bg-black/65" onClick={() => setSelectedMatch(null)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedMatch.home} versus ${selectedMatch.away} match center`}
            onClick={(event) => event.stopPropagation()}
            className="sports-detail-sheet w-full rounded-t-[28px] border-t border-white/10 px-5 pb-8 pt-4"
          >
            <div className="mx-auto mb-5 h-1 w-9 rounded-full bg-white/20" />
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[9px] font-extrabold uppercase tracking-[1.25px] text-[#f07862]">{selectedMatch.competition}</p>
                <h2 className="mt-1 text-[20px] font-extrabold tracking-[-.6px] text-[#faf7ef]">Match center</h2>
              </div>
              <button aria-label="Close match details" onClick={() => setSelectedMatch(null)} className="grid h-8 w-8 place-items-center rounded-full bg-white/[.08] text-white/75"><X size={16} /></button>
            </div>
            <div className="mt-5 rounded-[18px] border border-white/[.08] bg-white/[.035] p-4">
              <div className="flex items-center justify-between text-[8px] font-bold uppercase tracking-[1px] text-[#8d9691]">
                <span>{selectedMatch.round}</span>
                <span className={selectedMatch.status === "Live" ? "text-[#ff806e]" : "text-[#c1c5bf]"}>{selectedMatch.status} · {selectedMatch.clock}</span>
              </div>
              <div className="mt-4 flex items-center justify-between text-center">
                <div className="w-[36%]">
                  <div className="sports-crest mx-auto" style={{ "--crest": selectedMatch.homeColor } as CSSProperties}>{initials(selectedMatch.home)}</div>
                  <p className="mt-2 text-[11px] font-bold text-[#f5f2ea]">{selectedMatch.home}</p>
                </div>
                <div className="flex items-center gap-2 text-[22px] font-black text-[#f9f5eb]">
                  <span>{selectedDetails ? text(record(selectedDetailMatch.home).score, selectedMatch.homeScore || "—") : selectedMatch.homeScore ?? "—"}</span>
                  <span className="text-[12px] text-white/30">:</span>
                  <span>{selectedDetails ? text(record(selectedDetailMatch.away).score, selectedMatch.awayScore || "—") : selectedMatch.awayScore ?? "—"}</span>
                </div>
                <div className="w-[36%]">
                  <div className="sports-crest mx-auto" style={{ "--crest": selectedMatch.awayColor } as CSSProperties}>{initials(selectedMatch.away)}</div>
                  <p className="mt-2 text-[11px] font-bold text-[#f5f2ea]">{selectedMatch.away}</p>
                </div>
              </div>
              {venueName ? <p className="mt-4 border-t border-white/[.08] pt-3 text-center text-[10px] text-[#aeb5b0]">{venueName}</p> : null}
            </div>
            {detailsLoading ? <p className="mt-4 text-[10px] text-[#aeb5b0]">Refreshing match details from the live feed…</p> : null}
            {detailsError ? (
              <div className="mt-4 flex items-center justify-between gap-3 rounded-[14px] border border-white/10 bg-white/[.04] p-3 text-[10px] text-[#b9c0bb]">
                <span>{detailsError}</span>
                <button onClick={() => setDetailsReload((count) => count + 1)} className="font-bold text-[#ff8b76]">Retry</button>
              </div>
            ) : null}
            <div className="mt-4 rounded-[14px] border border-white/[.08] bg-white/[.025] p-3.5">
              <h3 className="text-[11px] font-bold text-[#f1eee7]">Players & formations</h3>
              {selectedDetails ? (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  {(["home", "away"] as const).map((side) => {
                    const team = record(selectedDetailMatch[side]);
                    const players = side === "home" ? homeLineups : awayLineups;
                    return (
                      <div key={side} className="min-w-0">
                        <p className="truncate text-[9px] font-bold text-[#e5e2da]">{text(team.name, side === "home" ? selectedMatch.home : selectedMatch.away)}</p>
                        <p className="mt-1 text-[8px] text-[#9da69f]">Formation: {text(team.formation, "Not supplied")}</p>
                        <div className="mt-2 space-y-1.5">
                          {players.slice(0, 7).map((player, index) => (
                            <p key={text(player.id || player.athleteId, `${side}-${index}`)} className="truncate text-[8px] text-[#c8ccc5]">
                              {text(player.jerseyNumber) ? `#${text(player.jerseyNumber)} ` : ""}{text(player.name || player.shortName, "Player")}
                            </p>
                          ))}
                          {!players.length ? <p className="text-[8px] text-[#89918d]">Lineup not supplied</p> : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : !detailsLoading ? <p className="mt-2 text-[9px] text-[#9da69f]">No lineup data has been returned for this match.</p> : null}
            </div>
            <div className="mt-3 rounded-[14px] border border-white/[.08] bg-white/[.025] p-3.5">
              <h3 className="text-[11px] font-bold text-[#f1eee7]">Predictions</h3>
              {predictions.length ? predictions.map((prediction, index) => (
                <div key={text(prediction.id, `prediction-${index}`)} className="mt-3 border-t border-white/[.08] pt-2.5">
                  <p className="text-[9px] font-semibold text-[#e5e2da]">{text(prediction.title, "Prediction")}</p>
                  {list(prediction.options).map((option, optionIndex) => (
                    <p key={`${text(option.name, "option")}-${optionIndex}`} className="mt-1 flex justify-between gap-2 text-[8px] text-[#aeb5b0]">
                      <span>{text(option.name, "Option")}</span><span>{text(option.percentage, "—")}%</span>
                    </p>
                  ))}
                </div>
              )) : <p className="mt-2 text-[9px] text-[#9da69f]">No predictions were returned for this match.</p>}
            </div>
            {topPerformers.length ? (
              <div className="mt-3 rounded-[14px] border border-white/[.08] bg-white/[.025] p-3.5">
                <h3 className="text-[11px] font-bold text-[#f1eee7]">Top performers</h3>
                {topPerformers.map((performer, index) => (
                  <p key={`${text(performer.category, "performer")}-${index}`} className="mt-2 text-[9px] text-[#c8ccc5]">
                    {text(performer.category, "Category")}: {text(record(performer.home).name, "—")} · {text(record(performer.away).name, "—")}
                  </p>
                ))}
              </div>
            ) : null}
            {trends.length || Array.isArray(missingPlayers.home) || Array.isArray(missingPlayers.away) || matchNews.length ? (
              <div className="mt-3 rounded-[14px] border border-white/[.08] bg-white/[.025] p-3.5">
                <h3 className="text-[11px] font-bold text-[#f1eee7]">Additional match data</h3>
                {trends.map((trend, index) => (
                  <p key={text(trend.id, `trend-${index}`)} className="mt-2 text-[9px] text-[#bfc5be]">{text(trend.text || trend.cause, "Trend")}</p>
                ))}
                {[...list(missingPlayers.home), ...list(missingPlayers.away)].map((player, index) => (
                  <p key={text(player.id || player.athleteId, `missing-${index}`)} className="mt-2 text-[9px] text-[#d8b897]">
                    {text(player.name, "Player")} · {text(record(player.injury).reason || player.status, "Unavailable")}
                  </p>
                ))}
                {matchNews.map((item, index) => (
                  <p key={text(item.id, `news-${index}`)} className="mt-2 text-[9px] text-[#c8ccc5]">{text(item.title, "Match news")}</p>
                ))}
              </div>
            ) : null}
            {selectedStreams.length ? (
              <button onClick={() => window.open(selectedStreams[0], "_blank", "noopener,noreferrer")} className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-[13px] bg-[#ed4e3c] text-[11px] font-extrabold text-white">
                <Play size={15} fill="currentColor" /> Watch live
              </button>
            ) : (
              <div className="mt-5 flex gap-2.5 rounded-[14px] border border-[#d7aa70]/20 bg-[#d7aa70]/[.07] p-3.5">
                <Info size={16} className="mt-0.5 shrink-0 text-[#dfb37b]" />
                <div>
                  <p className="text-[10px] font-bold text-[#edd4b4]">No live feed available</p>
                  <p className="mt-1 text-[9px] leading-relaxed text-[#b4a18a]">No playable source was returned by the live match data.</p>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

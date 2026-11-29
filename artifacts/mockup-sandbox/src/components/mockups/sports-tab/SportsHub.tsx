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
  Home,
  Info,
  Play,
  Radio,
  Search,
  Trophy,
  X,
} from "lucide-react";
import "./_sports-hub.css";

type Sport = string;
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

type Highlight = {
  id: string;
  title: string;
  image: string;
  videoUrl: string;
  duration: string;
};

const filters: ("All" | MatchStatus)[] = ["All", "Live", "Upcoming", "Results"];
const SPORTS_API_BASES = [
  "https://movieapi1.nabeestech.com/sport4",
  "https://movieapi2.nabeestech.com/sport4",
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
  if (Number(outer.code) !== 0 && outer.code !== undefined) {
    throw new Error(text(outer.message, "Sports request failed."));
  }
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
  const status = `${text(raw.shortStatus)} ${text(raw.status)}`.toLowerCase();
  const group = Number(raw.statusGroup);
  if (group === 3 || /match(?:ing|live)|\b(live|half|period|quarter|inning|set|overtime)\b/i.test(status)) return "Live";
  if (group === 4 || /matchended|\b(final|full time|ended|finished|result|cancelled|abandoned)\b/i.test(status)) return "Results";
  return "Upcoming";
}

function mapMatch(raw: ApiObject): Match | null {
  const id = text(raw.id || raw.matchId);
  if (!id) return null;
  const home = record(raw.team1 || raw.home);
  const away = record(raw.team2 || raw.away);
  const score = record(raw.score);
  const homeScore = home.score ?? score.home;
  const awayScore = away.score ?? score.away;
  const safeColor = (value: unknown) => /^#[\da-f]{3,8}$/i.test(text(value)) ? text(value) : "#586662";
  const sport = text(raw.type || raw.sport || raw.sportName, "Sports");
  const league = typeof raw.league === "string" ? raw.league : text(record(raw.league).name);
  const startTime = Number(raw.startTime || raw.arrangedTime) || 0;
  return {
    id,
    sport,
    sportSlug: normalizeSlug(sport),
    competition: text(league || raw.competition || raw.leagueName, "Competition"),
    round: text(raw.matchRound || raw.roundName || raw.round || raw.groupName),
    status: statusFromApi(raw),
    clock: text(raw.gameTime || raw.preciseGameTime || raw.shortStatus || raw.status),
    home: text(home.name || home.longName || home.shortName, "Home"),
    away: text(away.name || away.longName || away.shortName, "Away"),
    homeScore: homeScore === null || homeScore === undefined ? null : text(homeScore),
    awayScore: awayScore === null || awayScore === undefined ? null : text(awayScore),
    homeColor: safeColor(home.color),
    awayColor: safeColor(away.color),
    startTime: String(startTime),
    matchPageUrl: "",
  };
}

function mapHighlight(raw: ApiObject, index: number): Highlight | null {
  const title = text(raw.title || raw.name);
  if (!title) return null;
  const image = typeof raw.cover === "string" ? raw.cover : text(record(raw.cover).url || raw.image);
  const videoUrl = text(raw.path || raw.videoUrl);
  const durationValue = Number(raw.duration);
  return {
    id: text(raw.id || raw.matchId, `highlight-${index + 1}`),
    title,
    image: /^https?:\/\//i.test(image) ? image : "",
    videoUrl: /^https?:\/\//i.test(videoUrl) ? videoUrl : "",
    duration: Number.isFinite(durationValue) && durationValue > 0
      ? `${Math.floor(durationValue / 60)}:${String(Math.floor(durationValue % 60)).padStart(2, "0")}`
      : "",
  };
}

function directMediaUrl(value: unknown): string {
  const raw = typeof value === "string" ? { url: value } : record(value);
  const url = text(raw.streamUrl || raw.url || raw.path || raw.src);
  if (!/^https?:\/\//i.test(url)) return "";
  try {
    const parsed = new URL(url);
    if (/\.(?:html?|php)$/i.test(parsed.pathname)
      || /\/(?:play|player|watch)(?:\/|$)/i.test(parsed.pathname)
      || /(?:^|\.)88player\.top$/i.test(parsed.hostname)) return "";
    const directPath = /\.(?:m3u8|m3u|mp4|m4v|mov|mpd|ism)$/i.test(parsed.pathname);
    return directPath || Boolean(raw.streamUrl || raw.src) ? url : "";
  } catch {
    return "";
  }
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
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [selectedDetails, setSelectedDetails] = useState<ApiObject | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [feedError, setFeedError] = useState("");
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const todayLabel = new Date().toLocaleDateString([], { month: "short", day: "numeric" });

  const loadLiveData = useCallback(async (signal?: AbortSignal) => {
    setRefreshing(true);
    try {
      const [matchesPayload, livePayload, highlightsPayload] = await Promise.all([
        fetchSports("sports/matches?page=1&perPage=100", signal),
        fetchSports("sports/live?page=1&perPage=100", signal),
        fetchSports("sports/highlights", signal).catch(() => fetchSports("sports/aggregate", signal)),
      ]);
      const rawMatches = [...list(matchesPayload.list), ...list(livePayload.list)];
      const seenMatchIds = new Set<string>();
      const nextMatches = rawMatches
        .map(mapMatch)
        .filter((item): item is Match => !!item)
        .filter((item) => !seenMatchIds.has(item.id) && Boolean(seenMatchIds.add(item.id)))
        .sort((left, right) => {
          const order = { Live: 0, Upcoming: 1, Results: 2 };
          if (order[left.status] !== order[right.status]) return order[left.status] - order[right.status];
          return left.status === "Results"
            ? Number(right.startTime) - Number(left.startTime)
            : Number(left.startTime) - Number(right.startTime);
        });
      const nextCategories = [...new Map(nextMatches.map((match) => [match.sportSlug, {
        id: match.sportSlug,
        name: match.sport,
        slug: match.sportSlug,
      }])).values()];
      const rawHighlights = list(highlightsPayload.bannerList || highlightsPayload.highlightList);
      const nextHighlights = rawHighlights
        .map(mapHighlight)
        .filter((item): item is Highlight => !!item);
      setCategories(nextCategories);
      setFixtures(nextMatches);
      setHighlights(nextHighlights);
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
    setDetailsLoading(true);
    setDetailsError("");
    const optional = (path: string): Promise<ApiObject> =>
      fetchSports(path, controller.signal).catch((): ApiObject => ({}));
    void Promise.all([
      fetchSports(`sports/match/${encodeURIComponent(selectedMatch.id)}`, controller.signal),
      optional(`sports/match/${encodeURIComponent(selectedMatch.id)}/stream`),
      optional(`sports/match/${encodeURIComponent(selectedMatch.id)}/events`),
      optional(`sports/match/${encodeURIComponent(selectedMatch.id)}/lineup`),
      optional(`sports/match/${encodeURIComponent(selectedMatch.id)}/stats`),
    ])
      .then(([match, stream, events, lineup, stats]) => {
        setSelectedDetails({
          match: match.match || match,
          stream,
          events: events.events || [],
          lineup,
          stats: stats.periods || [],
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setDetailsError("Match details are temporarily unavailable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailsLoading(false);
      });
    return () => controller.abort();
  }, [selectedMatch?.id]);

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
  const selectedStreams = [...new Set([
    directMediaUrl(selectedDetailMatch.playPath),
    directMediaUrl(record(selectedDetails?.stream).playPath),
    ...list(selectedDetailMatch.playSource).map(directMediaUrl),
    ...list(record(selectedDetails?.stream).playSource).map(directMediaUrl),
  ].filter(Boolean))];
  const detailEvents = list(selectedDetails?.events);
  const detailStats = list(selectedDetails?.stats).flatMap((period) => list(period.items));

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

        <section className="mt-6 px-4">
          <div className="flex items-end justify-between px-1">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[1.7px] text-[#888f8d]">From the Sport4 feed</p>
              <h2 className="mt-1 text-[17px] font-extrabold tracking-[-.5px] text-[#f5f2ea]">Highlights & replays</h2>
            </div>
            <button onClick={() => void loadLiveData()} className="pb-1 text-[9px] font-bold uppercase tracking-[.8px] text-[#c6c9c4]">{refreshing ? "Updating…" : "Refresh"} <ChevronRight size={12} className="inline" /></button>
          </div>
          <div className="mt-3 space-y-2.5">
            {highlights.map((item) => (
              <button
                key={item.id}
                disabled={!item.videoUrl}
                onClick={() => item.videoUrl && window.open(item.videoUrl, "_blank", "noopener,noreferrer")}
                className="flex w-full items-center gap-3 rounded-[17px] border border-white/[.075] bg-[#181d1d] p-3 text-left"
              >
                {item.image ? (
                  <img src={item.image} alt="" className="h-[58px] w-[58px] shrink-0 rounded-[13px] object-cover" />
                ) : (
                  <span className="grid h-[58px] w-[58px] shrink-0 place-items-center rounded-[13px] bg-white/[.06]">
                    <Play size={20} className="text-white/45" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="mt-1 block text-[11px] font-bold leading-[1.35] text-[#f0eee7]">{item.title}</span>
                  <span className="mt-1 block text-[9px] text-[#858e89]">{item.duration || "Replay"}</span>
                </span>
                <Play size={14} className="shrink-0 text-[#f16b55]" />
              </button>
            ))}
            {!highlights.length ? (
              <p className="rounded-[17px] border border-white/[.075] bg-[#181d1d] p-4 text-[10px] text-[#aeb5b0]">
                {loading ? "Loading highlights…" : feedError ? feedError : "No highlights are available right now."}
              </p>
            ) : null}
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
                  <span>{selectedMatch.homeScore ?? "—"}</span>
                  <span className="text-[12px] text-white/30">:</span>
                  <span>{selectedMatch.awayScore ?? "—"}</span>
                </div>
                <div className="w-[36%]">
                  <div className="sports-crest mx-auto" style={{ "--crest": selectedMatch.awayColor } as CSSProperties}>{initials(selectedMatch.away)}</div>
                  <p className="mt-2 text-[11px] font-bold text-[#f5f2ea]">{selectedMatch.away}</p>
                </div>
              </div>
              {text(selectedDetailMatch.venue || selectedDetailMatch.stadium) ? (
                <p className="mt-4 border-t border-white/[.08] pt-3 text-center text-[10px] text-[#aeb5b0]">
                  {typeof selectedDetailMatch.venue === "string" ? selectedDetailMatch.venue : text(record(selectedDetailMatch.venue).name || selectedDetailMatch.stadium)}
                </p>
              ) : null}
            </div>
            {detailEvents.length ? (
              <div className="mt-4 rounded-[16px] border border-white/[.08] bg-white/[.025] p-3">
                <p className="mb-2 text-[9px] font-extrabold uppercase tracking-[1px] text-[#c6c9c4]">Match events</p>
                {detailEvents.slice(0, 5).map((event, index) => (
                  <p key={text(event.id, `event-${index}`)} className="border-t border-white/[.06] py-2 text-[10px] text-[#d6d8d2]">
                    {text(event.eventTime || event.time)}′ · {text(event.playerName || record(event.player).name || event.eventType, "Match update")}
                  </p>
                ))}
              </div>
            ) : null}
            {detailStats.length ? (
              <div className="mt-4 rounded-[16px] border border-white/[.08] bg-white/[.025] p-3">
                <p className="mb-2 text-[9px] font-extrabold uppercase tracking-[1px] text-[#c6c9c4]">Match statistics</p>
                {detailStats.slice(0, 5).map((stat, index) => (
                  <p key={text(stat.statCode, `stat-${index}`)} className="flex justify-between border-t border-white/[.06] py-2 text-[10px] text-[#d6d8d2]">
                    <span>{text(stat.statName || stat.statCode, "Stat")}</span>
                    <span>{text(stat.homeValue, "—")} · {text(stat.awayValue, "—")}</span>
                  </p>
                ))}
              </div>
            ) : null}
            {selectedStreams.length ? (
              <a href={selectedStreams[0]} target="_blank" rel="noreferrer" className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-[13px] bg-[#ed4e3c] text-[11px] font-extrabold text-white">
                <Play size={15} fill="currentColor" /> Watch live
              </a>
            ) : (
              <div className="mt-5 flex gap-2.5 rounded-[14px] border border-[#d7aa70]/20 bg-[#d7aa70]/[.07] p-3.5">
                <Info size={16} className="mt-0.5 shrink-0 text-[#dfb37b]" />
                <div>
                  <p className="text-[10px] font-bold text-[#edd4b4]">No live feed available</p>
                  <p className="mt-1 text-[9px] leading-relaxed text-[#b4a18a]">A broadcast stream has not been provided for this fixture. Follow the score and match updates here.</p>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

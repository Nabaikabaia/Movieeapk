import { useState } from "react";
import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Ellipsis,
  Film,
  HardDrive,
  Home,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Trophy,
  UserRound,
  X,
} from "lucide-react";
import "./_group.css";

type TransferState = "downloading" | "paused" | "cancelled";

function Progress({ value, subdued = false }: { value: number; subdued?: boolean }) {
  return (
    <div className="h-[5px] overflow-hidden rounded-full bg-[#292929]">
      <div
        className={`h-full rounded-full transition-[width] duration-500 ${subdued ? "bg-[#718076]" : "bg-[#ed292d]"}`}
        style={{ width: `${Math.max(value, value > 0 ? 3 : 0)}%` }}
      />
    </div>
  );
}

function formatTransferState(state: TransferState) {
  if (state === "paused") return "Paused";
  if (state === "cancelled") return "Canceled";
  return "Downloading";
}

export function DownloadsMockup() {
  const [movieState, setMovieState] = useState<TransferState>("downloading");
  const [episodeState, setEpisodeState] = useState<TransferState>("downloading");
  const [seriesOpen, setSeriesOpen] = useState(true);
  const [playingEpisode, setPlayingEpisode] = useState(false);
  const moviePercent = 47;
  const episodePercent = 35;

  return (
    <main className="downloads-current-frame relative mx-auto min-h-[100dvh] w-full max-w-[430px] overflow-hidden bg-[#0a0a0a] text-[#fafafa]">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[330px] bg-[radial-gradient(ellipse_at_top,_rgba(143,27,29,0.2),_transparent_68%)]" />
      <div className="relative h-[100dvh] min-h-[820px] overflow-y-auto px-[19px] pb-32 pt-8">
        <header className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 text-[9px] font-bold tracking-[1.7px] text-[#ff6264]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#ed292d]" />
              YOUR OFFLINE LIBRARY
            </div>
            <h1 className="mt-1 text-[31px] font-extrabold leading-tight tracking-[-1.3px]">Downloads</h1>
            <p className="mt-1 text-[12px] text-[#aaa]">
              <span className="font-semibold text-white">1 ready</span>
              <span className="px-1.5 text-[#555]">/</span>
              <span className="font-semibold text-white">
                {(movieState === "downloading" ? 1 : 0) + (episodeState === "downloading" ? 1 : 0)} active
              </span>
              <span className="text-[#888]"> · 2 queued items</span>
            </p>
          </div>
          <button
            aria-label="More download options"
            className="mt-1 grid h-10 w-10 place-items-center rounded-[14px] border border-[#303030] bg-[#171717] text-[#c6c6c6] transition hover:bg-[#222]"
            onClick={() => setSeriesOpen((open) => !open)}
          >
            <MoreHorizontal size={19} />
          </button>
        </header>

        <section className="mt-5 rounded-[19px] border border-[#332526] bg-[linear-gradient(110deg,#201617,#171516_62%,#171717)] p-3.5">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#ed292d]/15 text-[#ff6467]">
              <HardDrive size={17} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold">Saved for the long way home</p>
                <span className="text-[9px] font-medium text-[#d5aaaa]">ILLUSTRATIVE QUEUE</span>
              </div>
              <p className="mt-1 text-[10px] text-[#aaa]">Offline files stay here, ready when signal isn’t.</p>
            </div>
          </div>
        </section>

        <section className="mt-4">
          <div className="mb-2 flex items-end justify-between">
            <div>
              <p className="text-[9px] font-bold tracking-[1.4px] text-[#ff6264]">IN PROGRESS</p>
              <h2 className="mt-0.5 text-[17px] font-bold tracking-[-.35px]">Saving to this device</h2>
            </div>
            <span className="pb-0.5 text-[10px] text-[#929292]">2 transfers</span>
          </div>

          <article className="overflow-hidden rounded-[21px] border border-[#3b2a2a] bg-[#171515] shadow-[0_14px_36px_rgba(0,0,0,.2)]">
            <div className="relative h-[116px] overflow-hidden">
              <img
                src="/__mockup/images/movie-orbit-poster.jpg"
                alt="Orbitfall movie artwork"
                className="absolute inset-0 h-full w-full object-cover object-[center_44%]"
              />
              <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(9,10,12,.92)_0%,rgba(9,10,12,.63)_58%,rgba(9,10,12,.08)_100%),linear-gradient(0deg,rgba(8,8,8,.68),transparent_70%)]" />
              <div className="absolute inset-0 flex items-center gap-3.5 p-3.5">
                <img
                  src="/__mockup/images/movie-orbit-poster.jpg"
                  alt=""
                  className="h-[82px] w-[62px] shrink-0 rounded-[10px] border border-white/15 object-cover shadow-lg"
                />
                <div className="min-w-0 flex-1 self-center">
                  <div className="mb-1 flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[1.1px] text-[#ff8586]">
                    <Film size={11} /> Movie
                  </div>
                  <h3 className="truncate text-[17px] font-bold leading-tight">Orbitfall</h3>
                  <p className="mt-1 text-[10px] text-white/75">Feature film <span className="px-1">·</span> 2025</p>
                </div>
                <span className="mb-auto mt-1 rounded-full border border-white/20 bg-black/30 px-2 py-1 text-[9px] font-semibold text-white/90">
                  {movieState === "downloading" ? "ACTIVE" : formatTransferState(movieState).toUpperCase()}
                </span>
              </div>
            </div>
            <div className="px-4 pb-3.5 pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                  {movieState === "downloading" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ed292d]" />}
                  {movieState === "cancelled" ? "Canceled · retry available" : formatTransferState(movieState)}
                </span>
                <span className="font-mono text-[11px] font-semibold text-[#f3c5c5]">{moviePercent}%</span>
              </div>
              <Progress value={moviePercent} subdued={movieState !== "downloading"} />
              <div className="mt-2 flex items-center justify-between text-[10px] text-[#a9a3a3]">
                <span>2.1 GB <span className="text-[#666]">of</span> 4.5 GB</span>
                <span>{movieState === "downloading" ? "About 18 min left" : movieState === "paused" ? "Waiting to resume" : "Transfer stopped"}</span>
              </div>
              <div className="mt-3 flex items-center gap-2">
                {movieState !== "cancelled" ? (
                  <button
                    onClick={() => setMovieState((state) => state === "downloading" ? "paused" : "downloading")}
                    aria-label={movieState === "downloading" ? "Pause Orbitfall download" : "Resume Orbitfall download"}
                    className="flex h-9 flex-1 items-center justify-center gap-2 rounded-xl bg-[#ed292d] text-[11px] font-bold text-white transition hover:bg-[#ff4447] active:scale-[.98]"
                  >
                    {movieState === "downloading" ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                    {movieState === "downloading" ? "Pause transfer" : "Resume transfer"}
                  </button>
                ) : (
                  <button
                    onClick={() => setMovieState("downloading")}
                    className="flex h-9 flex-1 items-center justify-center gap-2 rounded-xl bg-[#ed292d] text-[11px] font-bold text-white transition hover:bg-[#ff4447]"
                  >
                    <RotateCcw size={14} /> Retry download
                  </button>
                )}
                {movieState !== "cancelled" && (
                  <button
                    onClick={() => setMovieState("cancelled")}
                    aria-label="Cancel Orbitfall download"
                    className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#454040] bg-[#201e1e] px-3 text-[10px] font-semibold text-[#d0caca] transition hover:border-[#8a4545] hover:text-white"
                  >
                    <X size={14} /> Cancel
                  </button>
                )}
              </div>
            </div>
          </article>
        </section>

        <section className="mt-4">
          <div className="mb-2.5 flex items-end justify-between">
            <div>
              <p className="text-[9px] font-bold tracking-[1.4px] text-[#ff6264]">SERIES FOLDER</p>
              <h2 className="mt-0.5 text-[17px] font-bold tracking-[-.35px]">The Beacon</h2>
            </div>
            <span className="pb-0.5 text-[10px] text-[#929292]">2 episodes · 1 ready</span>
          </div>

          <div className="overflow-hidden rounded-[21px] border border-[#303030] bg-[#151515]">
            <button
              onClick={() => setSeriesOpen((open) => !open)}
              aria-expanded={seriesOpen}
              className="flex w-full items-center gap-3 p-3 text-left transition hover:bg-white/[.025]"
            >
              <div className="relative h-[66px] w-[52px] shrink-0 overflow-hidden rounded-[11px]">
                <img src="/__mockup/images/series-beacon-poster.jpg" alt="The Beacon series artwork" className="h-full w-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
                <span className="absolute bottom-1.5 left-1.5 rounded bg-black/55 px-1 py-0.5 text-[7px] font-bold tracking-wide">S01</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="truncate text-[14px] font-bold">The Beacon</h3>
                  <span className="rounded-full bg-[#ed292d]/15 px-1.5 py-0.5 text-[8px] font-bold tracking-wide text-[#ff7779]">1 ACTIVE</span>
                </div>
                <p className="mt-1 text-[10px] text-[#aaa]">Season 1 <span className="px-1 text-[#555]">·</span> 1 of 2 ready offline</p>
                <div className="mt-2.5 flex items-center gap-2">
                  <div className="flex-1"><Progress value={35} /></div>
                  <span className="text-[9px] text-[#aaa]">episode transfer</span>
                </div>
              </div>
              {seriesOpen ? <ChevronUp size={17} className="shrink-0 text-[#888]" /> : <ChevronDown size={17} className="shrink-0 text-[#888]" />}
            </button>

            {seriesOpen && (
              <div className="border-t border-[#292929] px-3 pb-3 pt-2">
                <div className="flex items-start gap-3 py-2.5">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[#2a2020] text-[#ef5a5d]"><ArrowDownToLine size={16} /></div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] font-bold tracking-wide text-[#9d9d9d]">S01 · E02</span>
                      <span className={`flex items-center gap-1 text-[8px] font-bold tracking-wide ${episodeState === "downloading" ? "text-[#ff7779]" : episodeState === "paused" ? "text-[#d0b873]" : "text-[#aaa]"}`}>
                        {episodeState === "downloading" && <span className="h-1 w-1 animate-pulse rounded-full bg-[#ed292d]" />}
                        {episodeState === "cancelled" ? "CANCELED" : episodeState === "paused" ? "PAUSED" : "DOWNLOADING"}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] font-semibold">Low Tide</p>
                    <p className="mt-1 text-[9px] text-[#aaa]">
                      {episodeState === "cancelled" ? "Transfer stopped · retry available" : `420 MB of 1.2 GB · ${episodePercent}%`}
                    </p>
                    <div className="mt-2"><Progress value={episodePercent} subdued={episodeState !== "downloading"} /></div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {episodeState === "cancelled" ? (
                      <button onClick={() => setEpisodeState("downloading")} aria-label="Retry Low Tide download" className="grid h-8 w-8 place-items-center rounded-full text-[#ed5a5d] hover:bg-white/5">
                        <RotateCcw size={15} />
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() => setEpisodeState((state) => state === "downloading" ? "paused" : "downloading")}
                          aria-label={episodeState === "downloading" ? "Pause Low Tide download" : "Resume Low Tide download"}
                          className="grid h-8 w-8 place-items-center rounded-full text-[#ddd] hover:bg-white/5"
                        >
                          {episodeState === "downloading" ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
                        </button>
                        <button
                          onClick={() => setEpisodeState("cancelled")}
                          aria-label="Cancel Low Tide download"
                          className="grid h-8 w-8 place-items-center rounded-full text-[#898989] hover:bg-white/5 hover:text-white"
                        >
                          <X size={15} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div className="my-0.5 h-px bg-[#292929]" />
                <div className="flex items-center gap-3 py-2">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[#242724] text-[#85c79a]"><Check size={16} /></div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] font-bold tracking-wide text-[#9d9d9d]">S01 · E01</span>
                      <span className="rounded-full bg-[#25372c] px-1.5 py-0.5 text-[8px] font-semibold text-[#9bd2a9]">READY OFFLINE</span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] font-semibold">{playingEpisode ? "Playing offline · First Signal" : "First Signal"}</p>
                  </div>
                  <button
                    onClick={() => setPlayingEpisode((playing) => !playing)}
                    aria-label={playingEpisode ? "Pause First Signal playback" : "Play First Signal offline"}
                    className="grid h-8 w-8 place-items-center rounded-full text-[#ef5658] hover:bg-white/5"
                  >
                    {playingEpisode ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[9px] text-[#777]">
          <Radio size={11} /> Queue can continue over Wi-Fi or mobile data
        </div>
      </div>

      <nav aria-label="Main navigation" className="absolute bottom-3 left-1/2 z-20 flex h-[68px] w-[calc(100%-28px)] max-w-[402px] -translate-x-1/2 items-center justify-around rounded-[25px] border border-[#303030] bg-[#101010]/95 px-1 shadow-[0_10px_32px_rgba(0,0,0,.55)] backdrop-blur-xl">
        {[
          { label: "Home", Icon: Home },
          { label: "Explore", Icon: Compass },
          { label: "Sports", Icon: Trophy },
          { label: "More", Icon: Ellipsis, active: true },
          { label: "Me", Icon: UserRound },
        ].map(({ label, Icon, active }) => (
          <button
            key={label}
            aria-current={active ? "page" : undefined}
            className={`flex min-w-[54px] flex-col items-center gap-1 rounded-full px-3 py-2 transition ${active ? "bg-[#ed292d] text-white" : "text-[#9b9b9b] hover:text-white"}`}
          >
            <Icon size={17} />
            <span className="text-[9px] font-medium">{label}</span>
          </button>
        ))}
      </nav>
    </main>
  );
}

import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Ellipsis,
  Film,
  Home,
  Pause,
  Play,
  Trash2,
  Trophy,
  UserRound,
  X,
} from "lucide-react";
import "./_group.css";

function Progress({ value, watched = false }: { value: number; watched?: boolean }) {
  return (
    <div className="h-1 overflow-hidden rounded-full bg-[#262626]">
      <div
        className={`h-full rounded-full ${watched ? "bg-[#67c78b]" : "bg-[#e41111]"}`}
        style={{ width: `${Math.max(value, value > 0 ? 3 : 0)}%` }}
      />
    </div>
  );
}

export function Current() {
  const [seriesOpen, setSeriesOpen] = useState(false);
  const [moviePaused, setMoviePaused] = useState(false);
  const [movieVisible, setMovieVisible] = useState(true);

  return (
    <main className="downloads-current-frame relative mx-auto w-full max-w-[430px] overflow-hidden pb-24">
      <div className="h-[100dvh] min-h-[844px] overflow-y-auto px-[18px] pb-28 pt-12">
        <header className="flex items-center justify-between">
          <div>
            <p className="text-[9px] font-bold tracking-[1.5px] text-[#e41111]">YOUR OFFLINE LIBRARY</p>
            <h1 className="mt-1 text-[29px] font-extrabold leading-tight tracking-tight">Downloads</h1>
            <p className="mt-1 text-xs text-[#a6a6a6]">1 ready · 2 in progress</p>
          </div>
          <button aria-label="Delete all downloads" className="grid h-[42px] w-[42px] place-items-center rounded-[14px] border border-[#2e2e2e] bg-[#141414] text-[#ff5c61]">
            <Trash2 size={18} />
          </button>
        </header>

        <div className="mt-5 flex items-center gap-3 rounded-[18px] border border-[#2e2e2e] bg-[#141414] p-[15px]">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-[#e4111126] text-[#e41111]">
            <Play size={17} fill="currentColor" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold">Keep watching while it saves</p>
            <p className="mt-1 text-[10px] leading-4 text-[#a6a6a6]">Downloaded episodes stay together in their series folder.</p>
          </div>
        </div>

        <button
          onClick={() => setSeriesOpen((open) => !open)}
          className="mt-4 flex w-full items-center gap-3 rounded-[21px] border border-[#2e2e2e] bg-[#141414] p-[13px] text-left"
          aria-expanded={seriesOpen}
        >
          <img
            src="/__mockup/images/series-beacon-poster.jpg"
            alt="The Beacon series artwork"
            className="h-[78px] w-[62px] shrink-0 rounded-xl object-cover"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold">The Beacon</span>
            <span className="mt-1 block text-[10px] text-[#a6a6a6]">2 episodes · 1 ready</span>
            <span className="mt-1 block text-[9px] text-[#a6a6a6]">0 watched · 0% series progress</span>
            <span className="mt-2 block"><Progress value={0} /></span>
          </span>
          {seriesOpen ? <ChevronUp size={18} className="text-[#a6a6a6]" /> : <ChevronDown size={18} className="text-[#a6a6a6]" />}
        </button>

        {seriesOpen && (
          <div className="mt-2 space-y-2 rounded-[19px] border border-[#2e2e2e] bg-[#141414] p-2">
            <div className="rounded-[17px] border border-[#2e2e2e] bg-[#0a0a0a] p-3">
              <div className="flex items-center gap-2">
                <div className="grid h-11 w-9 shrink-0 place-items-center rounded-lg bg-[#1f1f1f] text-[#67c78b]"><Film size={18} /></div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold">S01 · E01</p>
                  <p className="mt-1 truncate text-[10px]">First Signal</p>
                  <p className="mt-1 text-[9px] text-[#a6a6a6]">Ready offline · 1.4 GB</p>
                </div>
                <Play size={18} className="text-[#e41111]" />
              </div>
            </div>
            <div className="rounded-[17px] border border-[#2e2e2e] bg-[#0a0a0a] p-3">
              <div className="flex items-center gap-2">
                <div className="grid h-11 w-9 shrink-0 place-items-center rounded-lg bg-[#1f1f1f] text-[#e41111]"><Film size={18} /></div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold">S01 · E02</p>
                  <p className="mt-1 truncate text-[10px]">Low Tide</p>
                  <p className="mt-1 text-[9px] text-[#a6a6a6]">Downloading · 420 MB of 1.2 GB</p>
                </div>
                <Pause size={19} />
                <X size={17} className="text-[#a6a6a6]" />
              </div>
              <div className="mt-3"><Progress value={35} /></div>
              <p className="mt-2 text-[9px] text-[#a6a6a6]">35% downloaded</p>
            </div>
          </div>
        )}

        {movieVisible && (
          <section className="mt-5 space-y-3">
            <h2 className="text-base font-bold">Movies</h2>
            <article className="rounded-[20px] border border-[#2e2e2e] bg-[#141414] p-[14px]">
              <div className="flex items-center gap-3">
                <img
                  src="/__mockup/images/movie-orbit-poster.jpg"
                  alt="Orbitfall movie artwork"
                  className="h-[70px] w-[58px] shrink-0 rounded-xl object-cover"
                />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[13px] font-semibold">Orbitfall</h3>
                  <p className="mt-1 line-clamp-2 text-[10px] leading-[15px] text-[#a6a6a6]">
                    {moviePaused ? "Paused" : "Downloading"} · 2.1 GB of 4.5 GB
                  </p>
                </div>
                <button aria-label={moviePaused ? "Resume download" : "Pause download"} onClick={() => setMoviePaused((paused) => !paused)} className="p-1.5 text-white">
                  {moviePaused ? <Play size={22} fill="currentColor" /> : <Pause size={22} />}
                </button>
                <button aria-label="Cancel download" onClick={() => setMovieVisible(false)} className="p-1.5 text-[#a6a6a6]"><X size={19} /></button>
              </div>
              <div className="mt-3">
                <Progress value={47} />
                <p className="mt-1.5 text-[9px] text-[#a6a6a6]">47% downloaded</p>
              </div>
              <div className="mt-2">
                <Progress value={0} watched />
                <p className="mt-1.5 text-[9px] text-[#a6a6a6]">Not started</p>
              </div>
              <button className="mt-3 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-[14px] border border-[#e4111155] bg-[#e4111120] text-[11px] font-semibold text-white">
                <Play size={14} className="text-[#e41111]" />
                Preparing preview
              </button>
            </article>
          </section>
        )}
      </div>

      <nav className="fixed bottom-3 left-1/2 flex h-[70px] w-[calc(100%-28px)] max-w-[402px] -translate-x-1/2 items-center justify-around rounded-[28px] border border-[#2e2e2e] bg-[#090909ed] px-2 shadow-[0_8px_30px_#0009]">
        {[
          { label: "Home", Icon: Home },
          { label: "Explore", Icon: Compass },
          { label: "Sports", Icon: Trophy },
          { label: "More", Icon: Ellipsis, active: true },
          { label: "Me", Icon: UserRound },
        ].map(({ label, Icon, active }) => (
          <div key={label} className={`flex min-w-[52px] flex-col items-center gap-1 rounded-full px-3 py-2 ${active ? "bg-[#e41111] text-white" : "text-[#a6a6a6]"}`}>
            <Icon size={18} />
            <span className="text-[9px]">{label}</span>
          </div>
        ))}
      </nav>
    </main>
  );
}

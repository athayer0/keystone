import { useCallback, useEffect, useMemo, useState } from "react";
import { AppCtx, loadData, type AppState, type Data, type Route } from "./data";
import Workspace from "./pages/Workspace";
import EvidencePage from "./pages/EvidencePage";

function readRoute(): Route {
  return window.location.hash.replace(/^#\/?/, "") === "evidence" ? "evidence" : "network";
}

export default function App() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [route, setRoute] = useState<Route>(readRoute);
  const [inspected, setInspected] = useState<number | null>(null);
  const [marked, setMarkedState] = useState<number[]>([]);
  const [replay, setReplayState] = useState(false);

  useEffect(() => {
    loadData().then(setData).catch((e) => setError(String(e)));
    const onHash = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = useCallback((r: Route) => {
    window.location.hash = r === "network" ? "/" : `/${r}`;
    window.scrollTo({ top: 0 });
  }, []);
  const setMarked = useCallback((ids: number[]) => {
    setReplayState(false);
    setMarkedState(ids);
  }, []);
  const toggleMark = useCallback((i: number) => {
    setReplayState(false);
    setMarkedState((m) => (m.includes(i) ? m.filter((x) => x !== i) : [...m, i]));
  }, []);
  const setReplay = useCallback((v: boolean) => {
    setReplayState(v);
    if (v) {
      setMarkedState([]);
      setInspected(null);
    }
  }, []);

  const ctx = useMemo<AppState | null>(
    () =>
      data
        ? { data, go, inspected, inspect: setInspected, marked, toggleMark, setMarked, replay, setReplay }
        : null,
    [data, go, inspected, marked, toggleMark, setMarked, replay, setReplay],
  );

  const tab = (r: Route, text: string) => (
    <button
      onClick={() => go(r)}
      aria-current={route === r ? "page" : undefined}
      className={
        route === r
          ? "border-b-2 border-ink pb-1 text-sm font-semibold text-ink"
          : "border-b-2 border-transparent pb-1 text-sm text-ink-soft hover:text-ink"
      }
    >
      {text}
    </button>
  );

  return (
    <div className={route === "network" ? "flex h-full flex-col lg:h-screen" : "min-h-full"}>
      <header className="flex shrink-0 items-center justify-between gap-6 border-b border-line bg-white px-5 py-3">
        <div className="flex items-baseline gap-3">
          <span className="flex items-center gap-2 text-[1.05rem] font-extrabold tracking-[-0.01em]">
            <svg viewBox="0 0 32 32" className="h-4 w-4" aria-hidden="true">
              <path d="M9 27 L13 5 H19 L23 27 Z" fill="currentColor" />
            </svg>
            Keystone
          </span>
          <span className="hidden text-sm text-muted sm:inline">Who your referral network depends on</span>
        </div>
        <nav className="flex gap-5">
          {tab("network", "Network")}
          {tab("evidence", "Evidence")}
        </nav>
      </header>
      <main className={route === "network" ? "min-h-0 flex-1" : ""}>
        {error && <p className="p-6 text-loss">Couldn't load the data: {error}</p>}
        {!ctx && !error && <p className="p-6 text-muted">Loading the network…</p>}
        {ctx && (
          <AppCtx.Provider value={ctx}>{route === "network" ? <Workspace /> : <EvidencePage />}</AppCtx.Provider>
        )}
      </main>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppCtx, loadData, type AppState, type Data, type Route, type Scenario } from "./data";
import { cx } from "./components/ui";
import Home from "./pages/Home";
import MapPage from "./pages/MapPage";
import RiskPage from "./pages/RiskPage";
import SimulatePage from "./pages/SimulatePage";
import EvidencePage from "./pages/EvidencePage";

const NAV: { route: Route; label: string; icon: string }[] = [
  { route: "home", label: "Overview", icon: "◎" },
  { route: "map", label: "Network map", icon: "⌘" },
  { route: "risk", label: "Who's at risk", icon: "▲" },
  { route: "simulate", label: "What if they leave?", icon: "✂" },
  { route: "evidence", label: "Did it work?", icon: "✓" },
];

function readRoute(): Route {
  const r = window.location.hash.replace(/^#\/?/, "") as Route;
  return NAV.some((n) => n.route === r) ? r : "home";
}

export default function App() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [route, setRoute] = useState<Route>(readRoute);
  const [picked, setPicked] = useState<number[]>([]);
  const [scenario, setScenario] = useState<Scenario>("top");

  useEffect(() => {
    loadData().then(setData).catch((e) => setError(String(e)));
    const onHash = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = useCallback((r: Route) => {
    window.location.hash = `/${r === "home" ? "" : r}`;
    window.scrollTo({ top: 0 });
  }, []);
  const simulate = useCallback(
    (ids: number[]) => {
      setPicked(ids);
      setScenario("picked");
      go("simulate");
    },
    [go],
  );

  const ctx = useMemo<AppState | null>(
    () => (data ? { data, route, go, picked, setPicked, scenario, setScenario, simulate } : null),
    [data, route, go, picked, scenario, simulate],
  );

  return (
    <div className="flex min-h-full flex-col lg:flex-row">
      {/* Sidebar (desktop) / top bar (mobile) */}
      <aside className="sticky top-0 z-20 shrink-0 border-b border-slate-200 bg-white/90 backdrop-blur lg:h-screen lg:w-64 lg:border-b-0 lg:border-r">
        <div className="flex items-center gap-3 px-5 py-4 lg:py-6">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-rose-600 text-white shadow-sm">
            <svg viewBox="0 0 32 32" className="h-5 w-5" fill="currentColor">
              <path d="M8 26 L12 6 H20 L24 26 Z" />
            </svg>
          </div>
          <div>
            <p className="text-lg font-bold leading-none tracking-tight text-slate-900">Keystone</p>
            <p className="mt-1 text-xs text-slate-500">Provider network risk</p>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible lg:pb-0">
          {NAV.map((n) => (
            <button
              key={n.route}
              onClick={() => go(n.route)}
              className={cx(
                "flex shrink-0 items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition",
                route === n.route ? "bg-rose-50 text-rose-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
              )}
            >
              <span className="w-4 text-center opacity-70">{n.icon}</span>
              {n.label}
            </button>
          ))}
        </nav>
        <div className="hidden px-5 pt-8 text-xs leading-relaxed text-slate-500 lg:block">
          <p className="font-semibold text-slate-700">{data?.summary.region ?? "Madison, WI"}</p>
          <p>Dartmouth Hospital Referral Region</p>
          <p className="mt-3">Medicare data 2013–2024 · shared-patient network from 2015</p>
          <p className="mt-3">Doctors are shown by NPI only.</p>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 lg:py-10">
        <div className="mx-auto max-w-6xl">
          {error && <p className="text-rose-600">Couldn't load data: {error}</p>}
          {!ctx && !error && (
            <div className="grid h-[60vh] place-items-center text-slate-400">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-rose-500" />
            </div>
          )}
          {ctx && (
            <AppCtx.Provider value={ctx}>
              {route === "home" && <Home />}
              {route === "map" && <MapPage />}
              {route === "risk" && <RiskPage />}
              {route === "simulate" && <SimulatePage />}
              {route === "evidence" && <EvidencePage />}
            </AppCtx.Provider>
          )}
        </div>
      </main>
    </div>
  );
}

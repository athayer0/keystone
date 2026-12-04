import { useMemo, useState } from "react";
import { label, num, pct, useApp, type Scenario } from "../data";
import { makeSimulator } from "../sim";
import NetworkMap from "../components/NetworkMap";
import { Card, CompareBars, PageHeader, RiskBar, Segmented } from "../components/ui";

let simCache: { key: unknown; sim: ReturnType<typeof makeSimulator> } | null = null;

export default function SimulatePage() {
  const { data, picked, setPicked, scenario, setScenario, go } = useApp();
  const sim = useMemo(() => {
    if (simCache?.key !== data) simCache = { key: data, sim: makeSimulator(data) };
    return simCache.sim;
  }, [data]);
  const [n, setN] = useState(10);
  const [query, setQuery] = useState("");

  const removedIds = useMemo(() => {
    if (scenario === "top") return data.cohort.slice(0, n).map((d) => d.i);
    if (scenario === "picked") return picked;
    return data.doctors.filter((d) => d.exited2018).map((d) => d.i);
  }, [scenario, n, picked, data]);
  const removed = useMemo(() => new Set(removedIds), [removedIds]);
  const res = useMemo(() => sim.run(removed), [sim, removed]);
  const showRandom = scenario !== "history" && removed.size > 0 && removed.size <= 50;
  const rand = useMemo(() => (showRandom ? sim.randomBaseline(removed.size) : 0), [sim, removed.size, showRandom]);
  const ratio = rand > 0 ? res.cut / rand : 0;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return data.cohort
      .filter((d) => !removed.has(d.i) && (d.npi.includes(q) || d.specialty.toLowerCase().includes(q)))
      .slice(0, 8);
  }, [query, data, removed]);

  const many = removed.size === 1 ? "this doctor" : `these ${num(removed.size)} doctors`;
  const randLabel = removed.size === 1 ? "1 random doctor" : `${removed.size} random doctors`;

  return (
    <div>
      <PageHeader eyebrow="What if they leave?" title="See which connections break">
        Remove doctors from the network and watch which primary-care doctors lose their path to a specialist.
      </PageHeader>

      <div className="mb-5 flex flex-wrap items-center gap-4">
        <Segmented<Scenario>
          value={scenario}
          onChange={setScenario}
          options={[
            { value: "top", label: "Most at-risk doctors" },
            { value: "picked", label: `Doctors I picked${picked.length ? ` (${picked.length})` : ""}` },
            { value: "history", label: "Replay what really happened" },
          ]}
        />
        {scenario === "top" && (
          <label className="flex items-center gap-3 text-sm text-slate-600">
            Top
            <input type="range" min={1} max={30} value={n} onChange={(e) => setN(Number(e.target.value))} className="w-40" />
            <span className="w-6 font-semibold tabular-nums text-slate-900">{n}</span>
          </label>
        )}
      </div>

      {scenario === "picked" && (
        <Card className="mb-5 p-4">
          <div className="flex flex-wrap items-center gap-2">
            {picked.map((i) => {
              const d = data.doctors[i];
              return (
                <span key={i} className="inline-flex items-center gap-2 rounded-full bg-slate-900 py-1 pl-3 pr-1 text-xs text-white">
                  {d.specialty} · {label(d)}
                  <button onClick={() => setPicked(picked.filter((x) => x !== i))} className="grid h-5 w-5 place-items-center rounded-full hover:bg-white/20" aria-label="Remove">
                    ✕
                  </button>
                </span>
              );
            })}
            <div className="relative">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="+ Add a doctor (specialty or NPI)"
                className="w-64 rounded-full border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-rose-400"
              />
              {matches.length > 0 && (
                <div className="absolute z-10 mt-1 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                  {matches.map((d) => (
                    <button
                      key={d.i}
                      onClick={() => {
                        setPicked([...picked, d.i]);
                        setQuery("");
                      }}
                      className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
                    >
                      <span>
                        {d.specialty} <span className="text-xs text-slate-400">{label(d)}</span>
                      </span>
                      <span className="text-xs text-slate-500">{pct(d.pExit)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {picked.length === 0 && (
            <p className="mt-3 text-sm text-slate-500">
              Add doctors above, click one on the{" "}
              <button className="font-semibold text-rose-600" onClick={() => go("map")}>map</button>, or tick rows in{" "}
              <button className="font-semibold text-rose-600" onClick={() => go("risk")}>Who's at risk</button>.
            </p>
          )}
        </Card>
      )}

      {removed.size > 0 && (
        <>
          <Card className="mb-5 overflow-hidden">
            <div className="grid gap-0 lg:grid-cols-[1.2fr_1fr]">
              <div className="p-6 sm:p-8">
                <p className="text-sm font-medium text-slate-500">Losing {many} cuts</p>
                <p className="mt-1 text-6xl font-extrabold tracking-tight text-rose-600 tabular-nums">{num(res.cut)}</p>
                <p className="mt-1 text-lg font-semibold text-slate-900">primary-care → specialist connections</p>
                {showRandom && rand > 0 && ratio >= 1.5 && (
                  <p className="mt-4 inline-block rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">
                    {ratio.toFixed(0)}× more than losing {randLabel}
                  </p>
                )}
                {scenario === "history" && (
                  <p className="mt-4 text-sm leading-relaxed text-slate-600">
                    These are the {num(removed.size)} clinicians who really stopped billing Medicare between 2015 and
                    2018. Most had few ties, so <b>who</b> leaves matters far more than <b>how many</b>: Keystone's top
                    10 alone cut {num(sim.run(new Set(data.cohort.slice(0, 10).map((d) => d.i))).cut)}.
                  </p>
                )}
                <p className="mt-4 text-xs text-slate-500">
                  A connection is cut when a primary-care doctor loses every tie they had into a specialty.
                </p>
              </div>
              <div className="border-t border-slate-100 bg-slate-50/60 p-6 sm:p-8 lg:border-l lg:border-t-0">
                {showRandom ? (
                  <>
                    <p className="mb-4 text-sm font-semibold text-slate-700">Targeted vs random loss</p>
                    <CompareBars
                      max={Math.max(res.cut, rand, 1)}
                      format={(v) => v.toFixed(v < 10 && v % 1 ? 1 : 0)}
                      rows={[
                        { label: scenario === "top" ? `Keystone's top ${removed.size}` : "Your selection", value: res.cut, highlight: true },
                        { label: `${randLabel} (average)`, value: rand },
                      ]}
                    />
                  </>
                ) : (
                  <p className="text-sm text-slate-500">Random comparison is shown for up to 50 doctors.</p>
                )}
                <dl className="mt-6 grid grid-cols-2 gap-4">
                  <div>
                    <dt className="text-xs text-slate-500">Primary-care doctors left without a specialty link</dt>
                    <dd className="text-2xl font-bold text-slate-900">{num(res.pcpsCutOff)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Working relationships lost</dt>
                    <dd className="text-2xl font-bold text-slate-900">
                      {num(res.edgesLost)} <span className="text-sm font-medium text-slate-400">({pct(res.edgesLost / res.totalEdges, 1)})</span>
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </Card>

          <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
            <div>
              <h2 className="mb-3 font-semibold text-slate-900">Where the loss lands</h2>
              <NetworkMap data={data} colorBy="risk" removed={removed} height={460} showGroupLabels={false} />
              <p className="mt-2 text-xs text-slate-500">Dark dots are the doctors removed; red lines are the relationships that disappear.</p>
            </div>
            <div>
              <h2 className="mb-3 font-semibold text-slate-900">Which specialties become harder to reach</h2>
              <Card className="divide-y divide-slate-100">
                {res.bySpecialty.slice(0, 10).map((s) => (
                  <div key={s.specialty} className="px-5 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="font-medium text-slate-900">{s.specialty}</p>
                      <p className="shrink-0 text-sm">
                        {s.orphaned > 0 ? (
                          <span className="font-semibold text-rose-600">
                            {s.orphaned} PCP{s.orphaned > 1 ? "s" : ""} cut off
                          </span>
                        ) : (
                          <span className="text-slate-400">no PCP cut off</span>
                        )}
                        <span className="text-slate-400"> / {s.pcpsBefore} linked</span>
                      </p>
                    </div>
                    <div className="mt-2 flex items-center gap-3">
                      <RiskBar value={s.pctLost} color="bg-slate-700" />
                      <span className="w-32 shrink-0 whitespace-nowrap text-right text-xs text-slate-500">{pct(s.pctLost)} of patients lost</span>
                    </div>
                  </div>
                ))}
                {res.bySpecialty.length === 0 && <p className="p-5 text-sm text-slate-500">No primary-care → specialist ties are affected.</p>}
              </Card>
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Ties are shared Medicare patients within 30 days (2015), not confirmed referrals. Remaining doctors may absorb
            some patients; this shows which relationships disappear, not who goes unserved.
          </p>
        </>
      )}
    </div>
  );
}

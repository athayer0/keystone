import { useMemo, useState } from "react";
import { num, pct, useApp, type Doctor } from "../data";
import { makeSimulator, type SimResult } from "../sim";
import NetworkMap, { RAMP_CSS, RISK_MAX, riskColor } from "../components/NetworkMap";

let simCache: { key: unknown; sim: ReturnType<typeof makeSimulator> } | null = null;

function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

function RiskMeter({ p, wide }: { p: number | null; wide?: boolean }) {
  const w = p == null ? 0 : Math.min(1, p / RISK_MAX) * 100;
  return (
    <span className={cx("inline-block h-1.5 overflow-hidden rounded-full bg-[#e8eeec] align-middle", wide ? "w-full" : "w-14")}>
      <span className="block h-full rounded-full" style={{ width: `${w}%`, background: riskColor(p) }} />
    </span>
  );
}

function PrimaryButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded-md bg-ink px-3.5 py-2 text-sm font-semibold text-white hover:bg-ink-soft">
      {children}
    </button>
  );
}

function TextButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="text-sm font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- briefing (nothing marked)
function Briefing() {
  const { data, setMarked, setReplay } = useApp();
  const keyAtRisk = useMemo(() => {
    const s = data.cohort.map((d) => d.strength).sort((a, b) => a - b);
    const q90 = s[Math.floor(s.length * 0.9)];
    return data.cohort.filter((d) => d.strength >= q90 && (d.pExit ?? 0) >= 0.25).length;
  }, [data]);
  return (
    <section className="border-b border-line px-6 pb-6 pt-6">
      <p className="text-sm text-muted">{data.summary.region} referral region, 2015</p>
      <h1 className="mt-2 text-[1.65rem] font-bold leading-[1.2] tracking-[-0.01em]">
        {keyAtRisk} doctors carry much of this region's specialist access and have a real chance of leaving within
        three years.
      </h1>
      <p className="mt-3 text-[0.95rem] leading-relaxed text-ink-soft">
        Each dot is a clinician. Lines join colleagues who treated the same Medicare patients. Darker blue means more
        likely to stop practicing. Mark doctors as leaving to see which primary-care doctors lose their path to a
        specialist.
      </p>
      {data.summary.scoring?.mode === "transfer" && (
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Scores come from a model trained only on {data.summary.scoring.trainedOn} data. No outcome from this region
          was used to build it.
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <PrimaryButton onClick={() => setMarked(data.cohort.slice(0, 10).map((d) => d.i))}>
          Mark the 10 most at risk as leaving
        </PrimaryButton>
        <TextButton onClick={() => setReplay(true)}>Replay real departures, 2015–2018</TextButton>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- live impact (something marked)
function Impact({ res, removedCount, rand }: { res: SimResult; removedCount: number; rand: number | null }) {
  const { data, replay, setReplay, setMarked, marked } = useApp();
  const top10Cut = useMemo(
    () => (replay ? simCache!.sim.run(new Set(data.cohort.slice(0, 10).map((d) => d.i))).cut : 0),
    [replay, data],
  );
  const who = replay
    ? `If the ${num(removedCount)} clinicians who really left by 2018 had gone at once`
    : removedCount === 1
      ? "If this doctor leaves"
      : `If these ${removedCount} doctors leave`;
  const hit = res.bySpecialty.filter((s) => s.orphaned > 0).slice(0, 6);
  return (
    <section className="border-b border-line bg-loss-soft/60 px-6 pb-6 pt-6" aria-live="polite">
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm font-semibold text-ink">{who}</p>
        <button
          onClick={() => {
            setReplay(false);
            setMarked([]);
          }}
          className="shrink-0 text-sm text-muted underline underline-offset-4 hover:text-ink"
        >
          Clear
        </button>
      </div>
      <p className="mt-2 text-[3.5rem] font-bold leading-none tracking-[-0.02em] text-loss">{num(res.cut)}</p>
      <p className="mt-1 font-semibold">primary-care-to-specialist connections are cut</p>
      <p className="mt-3 text-[0.95rem] leading-relaxed text-ink-soft">
        {num(res.pcpsCutOff)} primary-care doctors lose every colleague they had in at least one specialty, and{" "}
        {num(res.edgesLost)} working relationships end ({pct(res.edgesLost / res.totalEdges, 1)} of the region's).
      </p>
      {rand != null && (
        <p className="mt-3 text-[0.95rem] leading-relaxed text-ink-soft">
          Losing {removedCount === 1 ? "one doctor" : `${removedCount} doctors`} at random cuts about{" "}
          <b className="text-ink">{rand.toFixed(1)}</b>.
          {rand > 0 && res.cut / rand >= 1.5 && (
            <>
              {" "}
              This loss is <b className="text-ink">{Math.round(res.cut / rand)} times</b> as damaging.
            </>
          )}
        </p>
      )}
      {replay && (
        <p className="mt-3 text-[0.95rem] leading-relaxed text-ink-soft">
          Most of them had few colleagues. Keystone's ten most at-risk doctors alone would cut {top10Cut}: who leaves
          matters more than how many.
        </p>
      )}
      {hit.length > 0 && (
        <div className="mt-5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <p className="font-semibold">Hardest to reach afterwards</p>
            <p className="text-xs text-muted">Primary-care doctors cut off</p>
          </div>
          <ul className="mt-2 divide-y divide-line/70 border-y border-line/70 text-sm">
            {hit.map((s) => (
              <li key={s.specialty} className="flex items-baseline justify-between gap-3 py-2">
                <span className="font-medium">{s.specialty}</span>
                <span className="shrink-0 tabular-nums text-ink-soft">
                  <b className="text-loss">{s.orphaned}</b> of {s.pcpsBefore}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {replay && marked.length === 0 && (
        <p className="mt-4 text-xs text-muted">Showing actual 2015–2018 departures. Clear to go back.</p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- one doctor
function Dossier({ d, res, count }: { d: Doctor; res: SimResult | null; count: number }) {
  const { data, inspect, marked, toggleMark } = useApp();
  const isMarked = marked.includes(d.i);
  const partners = useMemo(() => {
    const m = new Map<string, number>();
    for (const { j } of data.adj[d.i]) {
      if (data.doctors[j].service) continue;
      const s = data.doctors[j].specialty;
      m.set(s, (m.get(s) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [d, data]);
  const facts: [string, string][] = [
    ["Primary-care doctors linked", num(d.pcpsLinked)],
    ["Colleagues sharing patients", num(d.degree)],
    ["Shared Medicare patients", num(d.strength)],
    ["Years since graduating", d.yearsInPractice == null ? "Unknown" : String(d.yearsInPractice)],
  ];
  return (
    <section className="px-6 py-6">
      <button onClick={() => inspect(null)} className="text-sm text-muted underline underline-offset-4 hover:text-ink">
        Back to the list
      </button>
      {res && (
        <p className="mt-4 rounded-md bg-loss-soft px-3 py-2 text-sm text-ink">
          With {count === 1 ? "1 doctor" : `${num(count)} doctors`} marked as leaving,{" "}
          <b className="text-loss">{num(res.cut)}</b> primary-care-to-specialist connections are cut.
        </p>
      )}
      <h2 className="mt-4 text-[1.5rem] font-bold leading-tight">{d.specialty}</h2>
      <p className="mt-1 text-sm text-ink-soft">{d.careGroup}</p>
      <p className="text-xs text-muted">NPI {d.npi}</p>
      <div className="mt-6">
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-ink-soft">Chance of leaving within three years</span>
          <span className="text-2xl font-bold">{d.inCohort ? pct(d.pExit) : "Not scored"}</span>
        </div>
        <div className="mt-2">
          <RiskMeter p={d.pExit} wide />
        </div>
        {d.why && <p className="mt-3 text-sm leading-relaxed text-ink-soft">Driven mostly by {d.why.replace(/, ([^,]*)$/, " and $1")}.</p>}
      </div>
      <dl className="mt-6 divide-y divide-line border-y border-line text-sm">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between py-2.5">
            <dt className="text-ink-soft">{k}</dt>
            <dd className="font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {partners.length > 0 && (
        <>
          <p className="mt-6 text-sm font-semibold">Works most with</p>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            {partners.map(([s, n]) => `${s} (${n})`).join(", ")}
          </p>
        </>
      )}
      <div className="mt-6">
        {isMarked ? (
          <button onClick={() => toggleMark(d.i)} className="rounded-md border border-loss px-3.5 py-2 text-sm font-semibold text-loss hover:bg-loss-soft">
            Marked as leaving. Undo
          </button>
        ) : (
          <PrimaryButton onClick={() => toggleMark(d.i)}>Mark as leaving</PrimaryButton>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- ranked list
function RankedList() {
  const { data, inspect, marked, toggleMark } = useApp();
  const [group, setGroup] = useState("");
  const [limit, setLimit] = useState(25);
  const rows = useMemo(
    () => (group ? data.cohort.filter((d) => d.careGroup === group) : data.cohort),
    [data, group],
  );
  return (
    <section className="px-6 pb-10 pt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-bold">Most at risk, weighted by reach</h2>
        <select
          value={group}
          onChange={(e) => {
            setGroup(e.target.value);
            setLimit(25);
          }}
          className="max-w-[11rem] truncate rounded-md border border-line bg-white px-2 py-1 text-sm"
          aria-label="Filter by care group"
        >
          <option value="">All care groups</option>
          {data.careGroups.slice(0, 15).map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </div>
      <p className="mt-1 text-sm text-muted">Chance of leaving multiplied by the patients flowing through them.</p>
      <ol className="mt-3 divide-y divide-line border-y border-line">
        {rows.slice(0, limit).map((d, k) => {
          const on = marked.includes(d.i);
          return (
            <li key={d.i} className={cx("flex items-center gap-3 py-2.5", on && "bg-loss-soft/60")}>
              <span className="w-6 shrink-0 text-right text-xs tabular-nums text-muted">{k + 1}</span>
              <button onClick={() => inspect(d.i)} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm font-semibold hover:underline">{d.specialty}</span>
                <span className="block truncate text-xs text-muted">{d.careGroup}</span>
              </button>
              <span className="flex shrink-0 items-center gap-2 text-sm tabular-nums">
                <span className="hidden sm:inline">
                  <RiskMeter p={d.pExit} />
                </span>
                <span className="w-9 text-right">{pct(d.pExit)}</span>
              </span>
              <button
                onClick={() => toggleMark(d.i)}
                aria-pressed={on}
                className={cx(
                  "w-[4.5rem] shrink-0 rounded-md border px-2 py-1 text-xs font-semibold",
                  on ? "border-loss bg-loss text-white" : "border-line text-ink-soft hover:border-ink hover:text-ink",
                )}
              >
                {on ? "Leaving" : "Mark"}
              </button>
            </li>
          );
        })}
      </ol>
      {rows.length > limit && (
        <button onClick={() => setLimit((l) => l + 50)} className="mt-3 text-sm font-semibold underline underline-offset-4">
          Show 50 more of {num(rows.length)}
        </button>
      )}
      <p className="mt-6 text-xs leading-relaxed text-muted">
        Radiology, anesthesia, pathology and emergency medicine are left out. They share patients with nearly everyone
        without being part of how primary care reaches specialists. Doctors are identified by NPI only.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- workspace
export default function Workspace() {
  const { data, inspected, inspect, marked, replay } = useApp();
  const sim = useMemo(() => {
    if (simCache?.key !== data) simCache = { key: data, sim: makeSimulator(data) };
    return simCache.sim;
  }, [data]);
  const removed = useMemo(
    () => new Set(replay ? data.doctors.filter((d) => d.exited2018).map((d) => d.i) : marked),
    [replay, marked, data],
  );
  const res = useMemo(() => (removed.size ? sim.run(removed) : null), [sim, removed]);
  const rand = useMemo(
    () => (!replay && removed.size > 0 && removed.size <= 50 ? sim.randomBaseline(removed.size) : null),
    [sim, removed.size, replay],
  );
  const doc = inspected != null ? data.doctors[inspected] : null;

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <div className="relative h-[58vh] min-h-[360px] border-b border-line lg:h-auto lg:flex-1 lg:border-b-0 lg:border-r">
        <NetworkMap data={data} inspected={inspected} onInspect={inspect} removed={removed} />
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-white/90 px-3 py-2 text-xs text-ink-soft">
          <div className="flex items-center gap-2">
            <span>Chance of leaving</span>
            <span className="h-1.5 w-24 rounded-full" style={{ background: RAMP_CSS }} />
            <span>0 to {pct(RISK_MAX)}+</span>
          </div>
          <div className="mt-1">Larger dot: more shared patients. Nearby: share many patients.</div>
          {removed.size > 0 && (
            <div className="mt-1 flex items-center gap-2">
              <span className="h-0.5 w-5 bg-loss" />
              <span>Relationships lost</span>
            </div>
          )}
        </div>
      </div>
      <aside className="w-full bg-white lg:h-full lg:w-[440px] lg:overflow-y-auto">
        {doc ? (
          <Dossier d={doc} res={res} count={removed.size} />
        ) : (
          <>
            {res ? <Impact res={res} removedCount={removed.size} rand={rand} /> : <Briefing />}
            <RankedList />
          </>
        )}
      </aside>
    </div>
  );
}

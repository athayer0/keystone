import { useMemo, useState } from "react";
import { label, num, pct, useApp, type Doctor } from "../data";
import NetworkMap, { GROUP_COLORS, riskColor, type ColorBy } from "../components/NetworkMap";
import { Button, Card, PageHeader, Pill, RiskBar, Segmented } from "../components/ui";

function DoctorPanel({ d, onClose }: { d: Doctor; onClose: () => void }) {
  const { data, simulate } = useApp();
  const partners = useMemo(() => {
    const m = new Map<string, number>();
    for (const { j } of data.adj[d.i]) {
      if (data.doctors[j].service) continue; // radiology, anesthesia etc. are hidden everywhere
      const s = data.doctors[j].specialty;
      m.set(s, (m.get(s) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [d, data]);
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{label(d)}</p>
          <h3 className="mt-1 text-lg font-bold text-slate-900">{d.specialty}</h3>
          <p className="text-sm text-slate-500">{d.careGroup}</p>
        </div>
        <button onClick={onClose} className="rounded-lg px-2 text-slate-400 hover:bg-slate-100" aria-label="Close">
          ✕
        </button>
      </div>
      <div className="mt-5">
        <div className="mb-1 flex justify-between text-sm">
          <span className="text-slate-500">Chance of leaving within 3 years</span>
          <span className="font-bold text-slate-900">{d.inCohort ? pct(d.pExit) : "n/a"}</span>
        </div>
        <RiskBar value={d.pExit} max={0.6} />
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-4">
        {[
          ["Primary-care doctors linked", num(d.pcpsLinked)],
          ["Doctors they work with", num(d.degree)],
          ["Shared patients", num(d.strength)],
          ["Years in practice", d.yearsInPractice ?? "–"],
        ].map(([k, v]) => (
          <div key={k as string}>
            <dt className="text-xs text-slate-500">{k}</dt>
            <dd className="text-lg font-semibold text-slate-900">{v}</dd>
          </div>
        ))}
      </dl>
      {d.why && (
        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">What drives the risk</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {d.why.split(", ").map((w) => (
              <Pill key={w} tone="amber">
                {w}
              </Pill>
            ))}
          </div>
        </div>
      )}
      {partners.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Works most with</p>
          <ul className="mt-2 space-y-1 text-sm">
            {partners.map(([s, n]) => (
              <li key={s} className="flex justify-between">
                <span className="text-slate-700">{s}</span>
                <span className="tabular-nums text-slate-400">{n}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Button className="mt-6 w-full" onClick={() => simulate([d.i])}>
        ✂ Simulate losing this doctor
      </Button>
    </Card>
  );
}

export default function MapPage() {
  const { data } = useApp();
  const [colorBy, setColorBy] = useState<ColorBy>("risk");
  const [selected, setSelected] = useState<number | null>(null);
  const [query, setQuery] = useState("");

  const shown = useMemo(() => data.doctors.filter((d) => d.x != null), [data]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return shown
      .filter((d) => d.npi.includes(q) || d.specialty.toLowerCase().includes(q))
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 8);
  }, [query, shown]);
  const sel = selected != null ? data.doctors[selected] : null;

  return (
    <div>
      <PageHeader eyebrow="Network map" title="Who holds the network together?">
        The {shown.length} clinicians with the most shared patients in the region. <b>Click a dot</b> to see who
        depends on them; hover to light up their connections.
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          value={colorBy}
          onChange={setColorBy}
          options={[
            { value: "risk", label: "Color by risk of leaving" },
            { value: "group", label: "Color by care group" },
          ]}
        />
        <div className="relative">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a specialty or NPI…"
            className="w-64 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
          />
          {matches.length > 0 && (
            <div className="absolute z-10 mt-1 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
              {matches.map((d) => (
                <button
                  key={d.i}
                  onClick={() => {
                    setSelected(d.i);
                    setQuery("");
                  }}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
                >
                  <span>
                    <span className="font-medium text-slate-800">{d.specialty}</span>
                    <span className="ml-2 text-xs text-slate-400">{label(d)}</span>
                  </span>
                  <span className="text-xs text-slate-500">{d.inCohort ? pct(d.pExit) : ""}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div>
          <NetworkMap data={data} colorBy={colorBy} selected={selected} onSelect={setSelected} height={640} />
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500">
            <span><b className="text-slate-700">Close together</b> = share many patients</span>
            <span><b className="text-slate-700">Bigger dot</b> = more patients flow through them</span>
            {colorBy === "risk" ? (
              <span className="flex items-center gap-2">
                <b className="text-slate-700">Chance of leaving</b>
                <span className="h-2 w-28 rounded-full" style={{ background: `linear-gradient(90deg, ${[0, 0.15, 0.3, 0.45, 0.6].map((v) => riskColor(v)).join(",")})` }} />
                <span>0% → 60%+</span>
              </span>
            ) : (
              <span className="flex flex-wrap items-center gap-3">
                {data.careGroups.slice(0, 6).map((g, k) => (
                  <span key={g} className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: GROUP_COLORS[k] }} />
                    {g}
                  </span>
                ))}
              </span>
            )}
          </div>
          <p className="mt-2 text-xs text-slate-400">
            Position has no meaning beyond who sits near whom. Hospital-based services (radiology, anesthesia,
            pathology, ED) are left out because they share patients with nearly everyone.
          </p>
        </div>
        <div>
          {sel ? (
            <DoctorPanel d={sel} onClose={() => setSelected(null)} />
          ) : (
            <Card className="p-6 text-center">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-rose-50 text-xl text-rose-500">👆</div>
              <h3 className="mt-4 font-semibold text-slate-900">Click any dot</h3>
              <p className="mt-1 text-sm text-slate-500">
                See the doctor's specialty, how likely they are to leave, and how many primary-care doctors rely on
                them, plus a button to simulate losing them.
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

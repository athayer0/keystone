import { useMemo, useState } from "react";
import { label, num, pct, useApp, type Doctor } from "../data";
import { Button, Card, PageHeader, Pill, RiskBar, cx } from "../components/ui";

type SortKey = "fragility" | "pExit" | "strength" | "pcpsLinked";

export default function RiskPage() {
  const { data, simulate } = useApp();
  const [spec, setSpec] = useState("");
  const [group, setGroup] = useState("");
  const [details, setDetails] = useState(false);
  const [sort, setSort] = useState<SortKey>("fragility");
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [limit, setLimit] = useState(50);

  const specs = useMemo(() => [...new Set(data.cohort.map((d) => d.specialty))].sort(), [data]);
  const rows = useMemo(() => {
    let r = data.cohort;
    if (spec) r = r.filter((d) => d.specialty === spec);
    if (group) r = r.filter((d) => d.careGroup === group);
    return [...r].sort((a, b) => ((b[sort] as number) ?? 0) - ((a[sort] as number) ?? 0));
  }, [data, spec, group, sort]);

  const toggle = (i: number) =>
    setChecked((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });

  const Th = ({ k, children, className }: { k?: SortKey; children: React.ReactNode; className?: string }) => (
    <th
      onClick={k ? () => setSort(k) : undefined}
      className={cx(
        "whitespace-nowrap px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500",
        k && "cursor-pointer select-none hover:text-slate-800",
        sort === k && "text-rose-600",
        className,
      )}
    >
      {children}
      {k && sort === k && " ↓"}
    </th>
  );

  const exportCsv = () => {
    const head = ["npi", "specialty", "care_group", "chance_of_leaving_3yr", "shared_patients", "pcps_linked", "risk_drivers"];
    const lines = rows.map((d: Doctor) =>
      [d.npi, d.specialty, d.careGroup, d.pExit, d.strength, d.pcpsLinked, `"${d.why}"`].join(","),
    );
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "keystone_at_risk.csv";
    a.click();
  };

  return (
    <div className="pb-24">
      <PageHeader eyebrow="Who's at risk" title="Ranked by how much it would hurt to lose them">
        Doctors at the top combine <b>a real chance of leaving</b> with <b>many patients flowing through them</b>.
        Tick rows, then simulate losing them.
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select value={spec} onChange={(e) => setSpec(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
          <option value="">All specialties</option>
          {specs.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
          <option value="">All care groups</option>
          {data.careGroups.slice(0, 20).map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={details} onChange={(e) => setDetails(e.target.checked)} className="accent-rose-600" />
          Show details
        </label>
        <span className="ml-auto text-sm text-slate-500">{num(rows.length)} doctors</span>
        <Button variant="secondary" onClick={exportCsv}>
          Download CSV
        </Button>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50/60">
            <tr>
              <Th className="w-10"> </Th>
              <Th className="w-10">#</Th>
              <Th>Doctor</Th>
              <Th k="pExit">Chance of leaving</Th>
              <Th k="strength">Patients flowing through</Th>
              {details && <Th k="pcpsLinked">PCPs linked</Th>}
              {details && <Th>Care group</Th>}
              {details && <Th>Years in practice</Th>}
              <Th>What drives the risk</Th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((d, k) => (
              <tr
                key={d.i}
                onClick={() => toggle(d.i)}
                className={cx("cursor-pointer border-b border-slate-100 transition hover:bg-slate-50", checked.has(d.i) && "bg-rose-50/60 hover:bg-rose-50")}
              >
                <td className="px-3 py-3">
                  <input type="checkbox" readOnly checked={checked.has(d.i)} className="accent-rose-600" />
                </td>
                <td className="px-3 py-3 tabular-nums text-slate-400">{k + 1}</td>
                <td className="px-3 py-3">
                  <p className="font-semibold text-slate-900">{d.specialty}</p>
                  <p className="text-xs text-slate-400">{label(d)}</p>
                </td>
                <td className="w-44 px-3 py-3">
                  <div className="flex items-center gap-2">
                    <RiskBar value={d.pExit} max={0.6} />
                    <span className="w-10 text-right font-semibold tabular-nums text-slate-700">{pct(d.pExit)}</span>
                  </div>
                </td>
                <td className="px-3 py-3 tabular-nums text-slate-700">{num(d.strength)}</td>
                {details && <td className="px-3 py-3 tabular-nums text-slate-700">{d.pcpsLinked}</td>}
                {details && <td className="px-3 py-3 text-slate-600">{d.careGroup}</td>}
                {details && <td className="px-3 py-3 tabular-nums text-slate-600">{d.yearsInPractice ?? "–"}</td>}
                <td className="px-3 py-3">
                  <div className="flex flex-wrap gap-1">
                    {d.why
                      .split(", ")
                      .filter(Boolean)
                      .map((w) => (
                        <Pill key={w}>{w}</Pill>
                      ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > limit && (
          <div className="p-3 text-center">
            <Button variant="ghost" onClick={() => setLimit((l) => l + 100)}>
              Show more
            </Button>
          </div>
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-500">
        Ranking = chance of leaving × patients flowing through them. Chances come from a model that never saw that
        doctor's outcome. Radiology, anesthesia, pathology and emergency medicine are left out: they share patients with
        nearly everyone without being part of how primary care reaches specialists.
      </p>

      {checked.size > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-30 mx-auto flex w-fit items-center gap-4 rounded-2xl bg-slate-900 px-5 py-3 text-white shadow-xl">
          <span className="text-sm">{checked.size} selected</span>
          <button onClick={() => setChecked(new Set())} className="text-sm text-slate-400 hover:text-white">
            Clear
          </button>
          <Button onClick={() => simulate([...checked])}>✂ Simulate losing them</Button>
        </div>
      )}
    </div>
  );
}

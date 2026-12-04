import { useMemo } from "react";
import { BASELINE, KEYSTONE, num, pct, useApp } from "../data";
import { Button, Card, Stat } from "../components/ui";

export default function Home() {
  const { data, go } = useApp();
  const { cohort, summary, doctors, edges } = data;

  const stats = useMemo(() => {
    const s = cohort.map((d) => d.strength).sort((a, b) => a - b);
    const q90 = s[Math.floor(s.length * 0.9)];
    const risky = cohort.filter((d) => d.strength >= q90 && (d.pExit ?? 0) >= 0.25);
    return { risky: risky.length, pcps: risky.reduce((t, d) => t + d.pcpsLinked, 0) };
  }, [cohort]);
  const h = summary.model.holdout;

  return (
    <div className="space-y-10">
      <section className="relative overflow-hidden rounded-3xl bg-slate-900 px-6 py-10 text-white sm:px-10 sm:py-14">
        <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-rose-600/30 blur-3xl" />
        <div className="absolute -bottom-32 left-1/3 h-72 w-72 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="relative max-w-3xl">
          <p className="mb-3 text-sm font-semibold uppercase tracking-wider text-rose-300">
            {summary.region} · {num(doctors.length)} clinicians · {num(edges.u.length)} working relationships
          </p>
          <h1 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">
            Which doctors does your network depend on, and who might you lose next?
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-slate-300">
            Keystone maps how clinicians share patients, finds the few that many others rely on, predicts who is
            likely to stop practicing, and shows which primary-care doctors lose their path to a specialist if they go.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button onClick={() => go("evidence")}>Did our predictions come true? →</Button>
            <Button variant="secondary" onClick={() => go("simulate")} className="!border-white/20 !bg-white/10 !text-white hover:!bg-white/20">
              Try the what-if simulator
            </Button>
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <Stat
          tone="accent"
          label="Key doctors at high risk of leaving"
          value={stats.risky}
          sub="Top 10% for shared patients, ≥25% chance of leaving within 3 years"
        />
        <Stat
          label="Primary-care links to those doctors"
          value={num(stats.pcps)}
          sub="Ties between primary-care doctors and the at-risk group"
        />
        <Stat
          label="Of our top 25 flags, share who actually left"
          value={pct(h[KEYSTONE]["p@25"])}
          sub={`vs ${pct(h[BASELINE]["p@25"])} when guessing by age, on doctors the model never saw`}
        />
      </section>

      <section>
        <h2 className="mb-4 text-lg font-bold text-slate-900">How it works</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {[
            ["1", "Map the network", "Two doctors are linked when they treated the same Medicare patients within 30 days of each other.", "map"],
            ["2", "Predict who leaves", "A model trained on career stage, patient volume and network position estimates who stops practicing within 3 years.", "risk"],
            ["3", "Simulate the loss", "Remove doctors and see which primary-care doctors lose their only connection to a specialty.", "simulate"],
          ].map(([n, t, body, r]) => (
            <Card key={n} className="group flex flex-col p-6 transition hover:-translate-y-0.5 hover:shadow-md">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-rose-50 text-sm font-bold text-rose-600">{n}</span>
              <h3 className="mt-4 font-semibold text-slate-900">{t}</h3>
              <p className="mt-1 flex-1 text-sm leading-relaxed text-slate-600">{body}</p>
              <button onClick={() => go(r as never)} className="mt-4 self-start text-sm font-semibold text-rose-600 group-hover:underline">
                Open →
              </button>
            </Card>
          ))}
        </div>
      </section>

      <p className="text-xs leading-relaxed text-slate-500">
        Limits: shared patients aren't confirmed referrals · Medicare fee-for-service only · the network is from 2015,
        the last year CMS published it · leaving Medicare billing isn't always retirement.
      </p>
    </div>
  );
}

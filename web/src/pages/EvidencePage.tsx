import { BASELINE, KEYSTONE, NO_NET, label, num, pct, useApp } from "../data";
import { Card, CompareBars, Details, PageHeader, Pill, RiskBar, Stat } from "../components/ui";

export default function EvidencePage() {
  const { data } = useApp();
  const { summary, cohort } = data;
  const m = summary.model;
  const h = m.holdout;
  const ks = h[KEYSTONE];
  const bl = h[BASELINE];
  const top = cohort.slice(0, 50);
  const hits = top.filter((d) => d.exited2018).length;
  const base = cohort.filter((d) => d.exited2018).length / cohort.length;
  const T = summary.transfer;
  const maxShap = Math.max(...summary.shap.map((s) => s.value));

  return (
    <div className="space-y-10">
      <PageHeader eyebrow="Did it work?" title="We predicted the past, then checked">
        Everything was built from <b>2015 data only</b>. Then we looked at who actually stopped practicing by <b>2018</b>.
      </PageHeader>

      <Card className="relative overflow-hidden p-8 sm:p-10">
        <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-rose-100 blur-2xl" />
        <div className="relative">
          <p className="text-sm font-medium text-slate-500">Of the 50 doctors we ranked most at risk</p>
          <p className="mt-2 text-5xl font-extrabold tracking-tight text-slate-900 sm:text-6xl">
            <span className="text-rose-600">{hits}</span> actually left
          </p>
          <p className="mt-3 text-lg text-slate-600">
            within 3 years: {pct(hits / 50)}, <b>{(hits / 50 / base).toFixed(1)}× the normal rate</b> of {pct(base)}.
          </p>
        </div>
      </Card>

      <section>
        <h2 className="text-lg font-bold text-slate-900">Better than guessing by age</h2>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          The obvious shortcut is "older doctors retire." We compared both on {num(m.test_size)} doctors the model never
          saw during training.
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Card className="p-6">
            <p className="mb-4 text-sm font-semibold text-slate-700">Of the top 25 flagged, share who actually left</p>
            <CompareBars
              max={1}
              format={(v) => pct(v)}
              rows={[
                { label: "Keystone", value: ks["p@25"], highlight: true },
                { label: "Guess by age", value: bl["p@25"] },
                { label: "Random pick", value: m.test_exit_rate, muted: true },
              ]}
            />
          </Card>
          <Card className="p-6">
            <p className="mb-4 text-sm font-semibold text-slate-700">Ranking score (AUC)</p>
            <CompareBars
              max={1}
              format={(v) => v.toFixed(2)}
              rows={[
                { label: "Keystone", value: ks.auc, highlight: true },
                { label: "Guess by age", value: bl.auc },
                { label: "Coin flip", value: 0.5, muted: true },
              ]}
            />
            <p className="mt-4 text-xs text-slate-500">
              AUC is the chance the model ranks a doctor who left above one who stayed. Gain over age: +
              {(ks.auc - bl.auc).toFixed(2)} (95% CI +{m.auc_diff_ci95[0].toFixed(2)} to +{m.auc_diff_ci95[1].toFixed(2)}).
            </p>
          </Card>
        </div>
      </section>

      {T && (
        <section>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900">Does it work in another city?</h2>
            <Pill tone="emerald">External validation</Pill>
          </div>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            We trained <b>only on Madison</b> and scored {num(T.test_size)} clinicians in <b>{T.test_region}</b> with no
            retraining. That's a different state and a different market: one dominant health system, with a referral
            region reaching into Idaho, Wyoming and Nevada.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Stat
              tone="accent"
              label="Top 25 flags who actually left"
              value={pct(T.results[KEYSTONE]["p@25"])}
              sub={`vs ${pct(T.results[BASELINE]["p@25"])} guessing by age`}
            />
            <Stat label="Ranking score (AUC)" value={T.results[KEYSTONE].auc.toFixed(2)} sub={`vs ${T.results[BASELINE].auc.toFixed(2)} guessing by age`} />
            <Stat
              label="Top 50 most fragile who left"
              value={`${T.fragility_top50_exited} of 50`}
              sub={`${(T.fragility_top50_rate / T.view_exit_rate).toFixed(1)}× the normal rate`}
            />
          </div>
          {T.test_region_trained_on_itself && (
            <p className="mt-3 text-xs text-slate-500">
              A model trained on {T.test_region} itself scores AUC {T.test_region_trained_on_itself[KEYSTONE].toFixed(2)}, so
              switching cities costs only about {(T.test_region_trained_on_itself[KEYSTONE] - T.results[KEYSTONE].auc).toFixed(2)}.
            </p>
          )}
        </section>
      )}

      <section>
        <h2 className="text-lg font-bold text-slate-900">The 50 doctors we flagged, and what happened</h2>
        <Card className="mt-4 max-h-[420px] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 border-b border-slate-200 bg-white">
              <tr className="text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Doctor</th>
                <th className="px-4 py-3">Care group</th>
                <th className="px-4 py-3">Predicted chance</th>
                <th className="px-4 py-3">By 2018</th>
              </tr>
            </thead>
            <tbody>
              {top.map((d, k) => (
                <tr key={d.i} className="border-b border-slate-100">
                  <td className="px-4 py-2.5 tabular-nums text-slate-400">{k + 1}</td>
                  <td className="px-4 py-2.5">
                    <span className="font-medium text-slate-900">{d.specialty}</span>
                    <span className="ml-2 text-xs text-slate-400">{label(d)}</span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{d.careGroup}</td>
                  <td className="w-48 px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <RiskBar value={d.pExit} max={0.6} />
                      <span className="w-10 text-right tabular-nums">{pct(d.pExit)}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5">{d.exited2018 ? <Pill tone="rose">Left</Pill> : <Pill>Stayed</Pill>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section className="space-y-3">
        <Details title="What drives the predictions">
          <p className="mb-4">
            Average impact of each factor on the prediction (SHAP). Career stage, specialty, patient complexity and a
            falling patient count between 2013 and 2015 matter most: doctors winding down tend to see fewer patients
            before they stop. Network position adds a smaller, consistent boost.
          </p>
          <div className="space-y-2">
            {summary.shap.map((s) => (
              <div key={s.feature} className="grid grid-cols-[200px_1fr] items-center gap-3">
                <span className="truncate text-slate-700 first-letter:uppercase">{s.feature}</span>
                <div className="h-2.5 rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-indigo-500" style={{ width: `${(s.value / maxShap) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Details>
        <Details title="Full model comparison">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-slate-500">
                  <th className="py-2">Model (Madison held-out test)</th>
                  <th>ROC AUC</th>
                  <th>PR AUC</th>
                  <th>P@25</th>
                  <th>P@50</th>
                  <th>P@100</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {[BASELINE, NO_NET, KEYSTONE].map((k) => (
                  <tr key={k} className="border-t border-slate-100">
                    <td className="py-2 pr-4">{k}</td>
                    {(["auc", "pr_auc", "p@25", "p@50", "p@100"] as const).map((c) => (
                      <td key={c} className="pr-4">
                        {h[k][c].toFixed(2)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3">
            5-fold cross-validated AUC: age only {m.cv_auc.base[0].toFixed(2)} ± {m.cv_auc.base[1].toFixed(2)}, Keystone{" "}
            {m.cv_auc.full[0].toFixed(2)} ± {m.cv_auc.full[1].toFixed(2)}. Cohort: {num(m.cohort_size)} clinicians with 30+
            Medicare patients in 2015; {pct(m.exit_rate, 1)} left by 2018 and {pct(m.exit_rate_2024, 1)} by 2024.
          </p>
        </Details>
        <Details title="How we kept the test honest">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Graduation year comes from a <b>2015 snapshot</b> of the CMS clinician file. Today's file only lists doctors
              still practicing, which would leak the answer.
            </li>
            <li>Every input is from 2015 or earlier; outcomes are from 2018 and 2024.</li>
            <li>A doctor who moved to another state is not counted as leaving.</li>
            <li>Doctors with fewer than 30 Medicare patients are excluded, because CMS hides small counts and they'd look like false exits.</li>
            <li>Each doctor's score comes from a model that never saw their outcome (out-of-fold).</li>
          </ul>
        </Details>
        <Details title="Limits">
          <ul className="list-disc space-y-1 pl-5">
            <li><b>Shared patients ≠ confirmed referrals.</b></li>
            <li><b>Medicare fee-for-service only:</b> commercial, Medicaid and Medicare Advantage patients aren't visible.</li>
            <li><b>The network is from 2015,</b> the last year CMS published it. The method works on any current data a hospital holds.</li>
            <li><b>Leaving Medicare billing isn't always retirement:</b> it can mean a salaried or non-billing role.</li>
          </ul>
        </Details>
      </section>
    </div>
  );
}

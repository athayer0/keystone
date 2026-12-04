import { BASELINE, KEYSTONE, NO_NET, num, pct, useApp } from "../data";
import { riskColor } from "../components/NetworkMap";

/** Horizontal bars on one shared 0..1 axis: thin marks, the model's bar in ink, comparisons in gray. */
function Bars({ rows, format }: { rows: { label: string; value: number; main?: boolean }[]; format: (v: number) => string }) {
  return (
    <div className="space-y-2.5 font-sans">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[7.5rem_1fr_3rem] items-center gap-3 text-sm">
          <span className={r.main ? "font-semibold text-ink" : "text-ink-soft"}>{r.label}</span>
          <span className="h-2 rounded-r-[4px] bg-[#e8eeec]">
            <span
              className="block h-full rounded-r-[4px]"
              style={{ width: `${r.value * 100}%`, background: r.main ? "#17302a" : "#a9b6b2" }}
            />
          </span>
          <span className={r.main ? "text-right font-semibold tabular-nums" : "text-right tabular-nums text-ink-soft"}>
            {format(r.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

function Figure({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <figure className="my-8 rounded-md border border-line bg-white p-5">
      <figcaption className="mb-4 font-sans text-sm font-semibold text-ink">{title}</figcaption>
      {children}
      {note && <p className="mt-4 font-sans text-xs leading-relaxed text-muted">{note}</p>}
    </figure>
  );
}

function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-14 font-sans text-xl font-bold tracking-[-0.01em] text-ink">{children}</h2>;
}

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
    <article className="mx-auto max-w-[44rem] px-5 pb-24 pt-12 font-serif text-[1.075rem] leading-[1.7] text-ink-soft">
      <h1 className="font-sans text-[2.25rem] font-bold leading-[1.15] tracking-[-0.02em] text-ink">
        We predicted 2018 using only 2015 data, then checked.
      </h1>
      <p className="mt-5">
        Keystone was built entirely from what a hospital could have known in 2015: who billed Medicare, how many patients
        they saw, when they trained, and which colleagues shared their patients. We then looked up who actually stopped
        billing Medicare by 2018.
      </p>

      <p className="mt-8 font-sans text-[1.35rem] font-semibold leading-snug text-ink">
        Of the 50 doctors ranked most at risk, {hits} left within three years. That is {pct(hits / 50)}, against{" "}
        {pct(base)} across the region as a whole.
      </p>

      <H2>It beats the obvious shortcut</H2>
      <p className="mt-3">
        The rule of thumb is that older doctors retire. We trained a simple model on years since graduation alone and
        compared it with Keystone on {num(m.test_size)} doctors that neither model saw during training.
      </p>
      <Figure title="Of the 25 doctors each method flagged first, how many actually left" note={`A random pick would find about ${pct(m.test_exit_rate)}.`}>
        <Bars
          format={(v) => pct(v)}
          rows={[
            { label: "Keystone", value: ks["p@25"], main: true },
            { label: "Age alone", value: bl["p@25"] },
          ]}
        />
      </Figure>
      <p>
        Across every doctor, not just the top 25, Keystone ranks someone who left above someone who stayed{" "}
        {pct(ks.auc)} of the time (AUC {ks.auc.toFixed(2)}), compared with {pct(bl.auc)} for age alone. A coin flip
        scores 50%. The gain is {(ks.auc - bl.auc).toFixed(2)}, with a 95% confidence interval of{" "}
        {m.auc_diff_ci95[0].toFixed(2)} to {m.auc_diff_ci95[1].toFixed(2)}.
      </p>

      {T && (
        <>
          <H2>It still works when trained somewhere else</H2>
          <p className="mt-3">
            A model that only works where it was built is not much use to another hospital. So we trained a second copy
            of Keystone on {T.train_region} alone and scored all {num(T.test_size)} clinicians here without changing
            anything. The two markets are very different. {T.train_region} has three health systems of similar size in
            one state. Here one system dominates, and the referral region reaches into Idaho, Wyoming and Nevada.
          </p>
          <Figure title={`Trained only on ${T.train_region}: of the 25 doctors flagged first, how many actually left`}>
            <Bars
              format={(v) => pct(v)}
              rows={[
                { label: "Keystone", value: T.results[KEYSTONE]["p@25"], main: true },
                { label: "Age alone", value: T.results[BASELINE]["p@25"] },
              ]}
            />
          </Figure>
          <p>
            Ranked by that borrowed model, {T.fragility_top50_exited} of the 50 most fragile doctors here left by 2018,
            about {(T.fragility_top50_rate / T.view_exit_rate).toFixed(1)} times the usual rate. Its ranking score was{" "}
            {T.results[KEYSTONE].auc.toFixed(2)}
            {T.test_region_trained_on_itself &&
              `, close to the ${T.test_region_trained_on_itself[KEYSTONE].toFixed(2)} of the model trained on this region's own data`}
            .
          </p>
        </>
      )}

      <H2>The 50 doctors we flagged</H2>
      <p className="mt-3">Ranked by chance of leaving multiplied by the patients that flow through them.</p>
      <div className="mt-5 max-h-[26rem] overflow-auto rounded-md border border-line bg-white font-sans text-sm">
        <table className="w-full">
          <thead className="sticky top-0 bg-white text-left text-xs text-muted">
            <tr className="border-b border-line">
              <th className="px-4 py-2.5 font-medium">Rank</th>
              <th className="px-4 py-2.5 font-medium">Specialty and care group</th>
              <th className="px-4 py-2.5 text-right font-medium">Predicted</th>
              <th className="px-4 py-2.5 font-medium">By 2018</th>
            </tr>
          </thead>
          <tbody>
            {top.map((d, k) => (
              <tr key={d.i} className="border-b border-line/70 last:border-0">
                <td className="px-4 py-2 tabular-nums text-muted">{k + 1}</td>
                <td className="px-4 py-2">
                  <span className="font-semibold text-ink">{d.specialty}</span>
                  <span className="block text-xs text-muted">{d.careGroup}</span>
                </td>
                <td className="px-4 py-2 text-right tabular-nums">
                  <span className="mr-2 inline-block h-2 w-2 rounded-full align-middle" style={{ background: riskColor(d.pExit) }} />
                  {pct(d.pExit)}
                </td>
                <td className={d.exited2018 ? "px-4 py-2 font-semibold text-loss" : "px-4 py-2 text-muted"}>
                  {d.exited2018 ? "Left" : "Stayed"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <H2>What the model pays attention to</H2>
      <p className="mt-3">
        Career stage matters most, followed by specialty, how complex a doctor's patients are, and whether their patient
        count was falling between 2013 and 2015. Doctors winding down tend to see fewer patients before they stop.
        Network position adds a smaller but consistent improvement.
      </p>
      <Figure title="Average influence on the prediction (mean absolute SHAP value)">
        <div className="space-y-2 font-sans text-sm">
          {summary.shap.slice(0, 10).map((s) => (
            <div key={s.feature} className="grid grid-cols-[13rem_1fr] items-center gap-3">
              <span className="truncate text-ink-soft first-letter:uppercase">{s.feature}</span>
              <span className="h-2 rounded-r-[4px] bg-[#e8eeec]">
                <span className="block h-full rounded-r-[4px] bg-[#2370cd]" style={{ width: `${(s.value / maxShap) * 100}%` }} />
              </span>
            </div>
          ))}
        </div>
      </Figure>

      <H2>How we kept the test honest</H2>
      <ul className="mt-3 list-disc space-y-2 pl-5">
        <li>
          Graduation years come from a 2015 copy of the CMS clinician file. Today's file only lists doctors who are still
          practicing, so using it would quietly hand the model the answer.
        </li>
        <li>Every input describes 2015 or earlier. Outcomes come from 2018 and 2024.</li>
        <li>A doctor who moved to another state still counts as practicing.</li>
        <li>
          Doctors with fewer than 30 Medicare patients are left out. CMS suppresses small counts, so they would look like
          they had left when they hadn't.
        </li>
        <li>Every score shown in the app comes from a model that never saw that doctor's outcome.</li>
      </ul>

      <H2>What this can't tell you</H2>
      <ul className="mt-3 list-disc space-y-2 pl-5">
        <li>Sharing patients is not the same as a confirmed referral.</li>
        <li>Only traditional Medicare is visible. Commercial, Medicaid and Medicare Advantage patients are not.</li>
        <li>
          The network is from 2015, the last year CMS published it. The method applies to any current data a hospital
          already holds.
        </li>
        <li>Leaving Medicare billing is not always retirement. It can mean a move into a salaried or non-billing role.</li>
      </ul>

      <details className="mt-12 rounded-md border border-line bg-white p-5 font-sans text-sm">
        <summary className="cursor-pointer font-semibold text-ink">Full results table</summary>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left tabular-nums">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-2 pr-4 font-medium">Model, Madison held-out test</th>
                <th className="pr-4 font-medium">ROC AUC</th>
                <th className="pr-4 font-medium">PR AUC</th>
                <th className="pr-4 font-medium">P@25</th>
                <th className="pr-4 font-medium">P@50</th>
                <th className="font-medium">P@100</th>
              </tr>
            </thead>
            <tbody>
              {[BASELINE, NO_NET, KEYSTONE].map((k) => (
                <tr key={k} className="border-t border-line">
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
        <p className="mt-3 text-ink-soft">
          Five-fold cross-validated AUC: age alone {m.cv_auc.base[0].toFixed(2)} ± {m.cv_auc.base[1].toFixed(2)},
          Keystone {m.cv_auc.full[0].toFixed(2)} ± {m.cv_auc.full[1].toFixed(2)}. Cohort: {num(m.cohort_size)} clinicians
          with at least 30 Medicare patients in 2015. {pct(m.exit_rate, 1)} had left by 2018 and{" "}
          {pct(m.exit_rate_2024, 1)} by 2024.
        </p>
      </details>
    </article>
  );
}

"""Step 4 (external validation): train on one region, test on another with no retraining.

    python keystone/pipeline/s04_transfer.py --train 449 --test 423

Both regions must have been through steps 1-2 first. Network measures like PageRank and degree
depend on network size, so for transfer they are converted to within-region percentile ranks.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from config import MIN_BENES_2015, REGIONS, SEED, proc_dir  # noqa: E402
from pipeline.s03_model import (FEATURES, LABEL, NETWORK, PRETTY, baseline_X, evaluate,  # noqa: E402
                                featurize, lgb_model)


def cohort(hrr, categories=None):
    p = featurize(pd.read_parquet(proc_dir(hrr) / "providers_graph.parquet"))
    c = p[p["benes_2015"] >= MIN_BENES_2015].reset_index(drop=True)
    for f in NETWORK:                       # size-free network features
        c[f] = c[f].rank(pct=True)
    if categories is not None:              # test region uses the training region's specialty list
        s = c["specialty"].where(c["specialty"].isin(categories), "Other")
        c["specialty_cat"] = pd.Categorical(s, categories=categories)
    return c


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--train", type=int, default=449)
    ap.add_argument("--test", type=int, default=423)
    a = ap.parse_args()

    tr = cohort(a.train)
    cats = list(tr["specialty_cat"].cat.categories)
    te = cohort(a.test, cats)
    ytr, yte = tr[LABEL].astype(int).values, te[LABEL].astype(int).values
    ks = [25, 50, 100]

    med = tr["years_since_grad"].median()
    base = LogisticRegression(max_iter=1000).fit(baseline_X(tr, med), ytr)
    s_base = base.predict_proba(baseline_X(te, med))[:, 1]

    full = lgb_model().fit(tr[FEATURES], ytr)
    s_full = full.predict_proba(te[FEATURES])[:, 1]

    nonet = [f for f in FEATURES if f not in NETWORK]
    s_nonet = lgb_model().fit(tr[nonet], ytr).predict_proba(te[nonet])[:, 1]

    rng = np.random.default_rng(SEED)
    diffs = []
    for _ in range(1000):
        b = rng.integers(0, len(yte), len(yte))
        diffs.append(roc_auc_score(yte[b], s_full[b]) - roc_auc_score(yte[b], s_base[b]))

    # Fragility backtest in the test region, using the transferred model
    te["p_exit_transfer"] = s_full
    raw_strength = pd.read_parquet(proc_dir(a.test) / "providers_graph.parquet").set_index("npi")["strength"]
    te["fragility"] = te["p_exit_transfer"] * te["npi"].map(raw_strength)
    service = {"Diagnostic Radiology", "Anesthesiology", "CRNA", "Pathology", "Emergency Medicine",
               "Interventional Radiology", "Nuclear Medicine", "Radiation Oncology", "Anesthesiology Assistant",
               "Hospitalist", "Critical Care (Intensivists)", "Clinical Laboratory",
               "Certified Registered Nurse Anesthetist (CRNA)"}
    view = te[~te["specialty"].isin(service)].sort_values("fragility", ascending=False)
    top50 = view.head(50)

    out = {
        "train_region": REGIONS.get(a.train, a.train), "test_region": REGIONS.get(a.test, a.test),
        "train_size": int(len(tr)), "test_size": int(len(te)),
        "train_exit_rate": float(ytr.mean()), "test_exit_rate": float(yte.mean()),
        "results": {
            "Age-only logistic (baseline)": evaluate(yte, s_base, ks),
            "LightGBM without network features": evaluate(yte, s_nonet, ks),
            "LightGBM full (Keystone)": evaluate(yte, s_full, ks),
        },
        "auc_diff_ci95": [float(np.percentile(diffs, 2.5)), float(np.percentile(diffs, 97.5))],
        "fragility_top50_exited": int(top50[LABEL].sum()),
        "fragility_top50_rate": float(top50[LABEL].mean()),
        "view_exit_rate": float(view[LABEL].mean()),
    }
    # Per-clinician scores from the transferred model, with the top SHAP drivers pushing risk up,
    # so the web app can show the test region scored entirely by a model that never saw it.
    import shap
    sv = shap.TreeExplainer(full).shap_values(te[FEATURES])
    sv = sv[1] if isinstance(sv, list) else sv
    drivers = [", ".join(PRETTY[FEATURES[i]] for i in np.argsort(-row)[:3] if row[i] > 0) for row in sv]
    pd.DataFrame({"npi": te["npi"], "p_exit": s_full, "fragility": te["fragility"], "risk_drivers": drivers})         .to_parquet(proc_dir(a.test) / f"scores_trained_on_{a.train}.parquet", index=False)

    in_region = proc_dir(a.test) / "model_results.json"
    if in_region.exists():
        r = json.loads(in_region.read_text())["holdout"]
        out["test_region_trained_on_itself"] = {k: r[k]["auc"] for k in r}
    path = proc_dir(a.train) / f"transfer_{a.train}_to_{a.test}.json"
    path.write_text(json.dumps(out, indent=2))
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()

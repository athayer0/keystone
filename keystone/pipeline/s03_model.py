"""Step 3: predict which 2015 clinicians stop billing Medicare by 2018, compare with an
age-only baseline on a held-out split, explain with SHAP, and compute fragility scores."""
import json
import sys
from pathlib import Path

import lightgbm as lgb
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import shap  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.metrics import average_precision_score, roc_auc_score  # noqa: E402
from sklearn.model_selection import StratifiedKFold, train_test_split  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from config import PROC, SEED, MIN_BENES_2015  # noqa: E402

LABEL = "exit_2018"
NETWORK = ["degree", "strength", "pagerank", "betweenness", "clustering", "communities_bridged",
           "participation", "external_partners"]
CAREER = ["years_since_grad", "grad_year_missing"]
PRACTICE = ["solo", "max_group_size", "n_groups", "n_hospital_affils", "is_female", "is_md_do",
            "is_app", "is_pcp", "ruca"]
VOLUME = ["benes_2015", "log_benes_trend", "services_per_bene", "n_hcpcs_2015", "no_2013_record",
          "panel_avg_age", "panel_risk", "panel_dual_share"]
FEATURES = CAREER + PRACTICE + VOLUME + NETWORK + ["specialty_cat"]

PRETTY = {
    "years_since_grad": "Years since med/professional school", "grad_year_missing": "Grad year missing",
    "solo": "Solo practice", "max_group_size": "Group practice size", "n_groups": "# group affiliations",
    "n_hospital_affils": "# hospital affiliations", "is_female": "Female", "is_md_do": "MD/DO",
    "is_app": "NP/PA", "is_pcp": "Primary care", "ruca": "Rurality (RUCA)",
    "benes_2015": "Medicare patients 2015", "log_benes_trend": "Patient volume trend 2013→15",
    "services_per_bene": "Services per patient", "n_hcpcs_2015": "Breadth of services (HCPCS)",
    "no_2013_record": "Not billing in 2013", "panel_avg_age": "Avg patient age",
    "panel_risk": "Avg patient risk score", "panel_dual_share": "Dual-eligible share",
    "degree": "Network degree", "strength": "Shared-patient volume (weighted degree)",
    "pagerank": "PageRank", "betweenness": "Betweenness", "clustering": "Clustering",
    "communities_bridged": "Communities bridged", "participation": "Participation coefficient",
    "external_partners": "Partners outside region", "specialty_cat": "Specialty",
}


def featurize(p: pd.DataFrame) -> pd.DataFrame:
    p = p.copy()
    p["years_since_grad"] = 2015 - p["grad_year"]
    p.loc[(p["years_since_grad"] < 0) | (p["years_since_grad"] > 70), "years_since_grad"] = np.nan
    p["grad_year_missing"] = p["years_since_grad"].isna().astype(int)
    p["solo"] = (p["max_group_size"].fillna(1) <= 1).astype(int)
    p["is_female"] = (p["gender"] == "F").astype(int)
    cred = p["credential"].fillna(p["credential_mup"]).fillna("").str.upper().str.replace(".", "", regex=False)
    p["is_md_do"] = cred.str.contains(r"\bMD\b|\bDO\b").astype(int)
    p["is_app"] = (p["role"] == "NP / PA").astype(int)
    p["is_pcp"] = (p["role"] == "Primary care").astype(int)
    p["no_2013_record"] = p["benes_2013"].isna().astype(int)
    p["log_benes_trend"] = np.log((p["benes_2015"] + 1) / (p["benes_2013"] + 1))
    p["services_per_bene"] = p["services_2015"] / p["benes_2015"]
    top = p["specialty"].value_counts()
    keep = top[top >= 25].index
    p["specialty_cat"] = p["specialty"].where(p["specialty"].isin(keep), "Other").astype("category")
    return p


def precision_at_k(y, s, k):
    idx = np.argsort(-s)[:k]
    return float(np.asarray(y)[idx].mean())


def lgb_model():
    return lgb.LGBMClassifier(n_estimators=400, learning_rate=0.03, num_leaves=15, min_child_samples=25,
                              subsample=0.8, subsample_freq=1, colsample_bytree=0.8, reg_lambda=1.0,
                              random_state=SEED, verbose=-1)


def baseline_X(df, med):
    a = df["years_since_grad"].fillna(med)
    return np.c_[a, a ** 2, df["grad_year_missing"]]


def evaluate(y, s, ks):
    out = {"auc": roc_auc_score(y, s), "pr_auc": average_precision_score(y, s)}
    for k in ks:
        out[f"p@{k}"] = precision_at_k(y, s, k)
    return out


def main():
    raw = pd.read_parquet(PROC / "providers_graph.parquet")
    p = featurize(raw)
    cohort = p[p["benes_2015"] >= MIN_BENES_2015].reset_index(drop=True)
    y = cohort[LABEL].astype(int).values
    print(f"Cohort {len(cohort)} clinicians; exit rate by 2018 = {y.mean():.3f}")

    tr, te = train_test_split(np.arange(len(cohort)), test_size=0.3, stratify=y, random_state=SEED)
    X = cohort[FEATURES]
    ks = [25, 50, 100]
    med = cohort.loc[tr, "years_since_grad"].median()

    # Baseline: age (years since graduation) only, logistic regression
    base = LogisticRegression(max_iter=1000).fit(baseline_X(cohort.loc[tr], med), y[tr])
    s_base = base.predict_proba(baseline_X(cohort.loc[te], med))[:, 1]

    # Full gradient-boosted model
    gbm = lgb_model().fit(X.iloc[tr], y[tr])
    s_gbm = gbm.predict_proba(X.iloc[te])[:, 1]

    # Ablation: same model without network features (does the graph add signal?)
    nonet = [f for f in FEATURES if f not in NETWORK]
    gbm_nonet = lgb_model().fit(cohort.loc[tr, nonet], y[tr])
    s_nonet = gbm_nonet.predict_proba(cohort.loc[te, nonet])[:, 1]

    rand_rate = y[te].mean()
    results = {
        "Age-only logistic (baseline)": evaluate(y[te], s_base, ks),
        "LightGBM without network features": evaluate(y[te], s_nonet, ks),
        "LightGBM full (Keystone)": evaluate(y[te], s_gbm, ks),
    }
    # Bootstrap 95% CI for AUC difference full vs baseline
    rng = np.random.default_rng(SEED)
    diffs = []
    yt = y[te]
    for _ in range(1000):
        b = rng.integers(0, len(yt), len(yt))
        if yt[b].min() == yt[b].max():
            continue
        diffs.append(roc_auc_score(yt[b], s_gbm[b]) - roc_auc_score(yt[b], s_base[b]))
    # 5-fold CV AUC for stability
    cv = {"base": [], "full": []}
    skf = StratifiedKFold(5, shuffle=True, random_state=SEED)
    oof = np.zeros(len(cohort))
    for a, b in skf.split(X, y):
        mm = cohort.loc[a, "years_since_grad"].median()
        lb = LogisticRegression(max_iter=1000).fit(baseline_X(cohort.loc[a], mm), y[a])
        cv["base"].append(roc_auc_score(y[b], lb.predict_proba(baseline_X(cohort.loc[b], mm))[:, 1]))
        g = lgb_model().fit(X.iloc[a], y[a])
        oof[b] = g.predict_proba(X.iloc[b])[:, 1]
        cv["full"].append(roc_auc_score(y[b], oof[b]))

    summary = {
        "label": LABEL, "cohort_size": int(len(cohort)), "test_size": int(len(te)),
        "exit_rate": float(y.mean()), "test_exit_rate": float(rand_rate),
        "exit_rate_2024": float(cohort["exit_2024"].mean()),
        "holdout": results,
        "auc_diff_ci95": [float(np.percentile(diffs, 2.5)), float(np.percentile(diffs, 97.5))],
        "cv_auc": {k: [float(np.mean(v)), float(np.std(v))] for k, v in cv.items()},
        "nppes_deactivated_share_of_exits": float(cohort.loc[cohort[LABEL], "deact_date"].notna().mean()),
    }
    print(json.dumps(summary, indent=2))
    (PROC / "model_results.json").write_text(json.dumps(summary, indent=2))

    # SHAP on the held-out set
    expl = shap.TreeExplainer(gbm)
    sv = expl.shap_values(X.iloc[te])
    sv = sv[1] if isinstance(sv, list) else sv
    imp = pd.Series(np.abs(sv).mean(0), index=FEATURES).sort_values(ascending=False)
    imp.rename(index=PRETTY).rename("mean_abs_shap").to_frame().to_parquet(PROC / "shap_importance.parquet")
    plt.figure()
    shap.summary_plot(sv, X.iloc[te].rename(columns=PRETTY), show=False, max_display=15)
    plt.tight_layout()
    plt.savefig(PROC / "shap_summary.png", dpi=150, bbox_inches="tight")
    plt.close()

    # Scores for every cohort clinician come from out-of-fold predictions (never scored by a model
    # that saw their label). Per-clinician top drivers from a model fit on all data.
    final = lgb_model().fit(X, y)
    sv_all = shap.TreeExplainer(final).shap_values(X)
    sv_all = sv_all[1] if isinstance(sv_all, list) else sv_all
    drivers = []
    for row in sv_all:
        idx = np.argsort(-row)[:3]
        drivers.append(", ".join(PRETTY[FEATURES[i]] for i in idx if row[i] > 0))
    cohort["p_exit"] = oof
    cohort["risk_drivers"] = drivers
    # Fragility = P(exit) x centrality, with centrality measured as shared-patient volume inside the
    # region (weighted degree). Units: expected shared-Medicare-patient links disrupted by an exit.
    cohort["fragility"] = cohort["p_exit"] * cohort["strength"]

    keep = ["npi", "p_exit", "risk_drivers", "fragility", "years_since_grad", "solo", "log_benes_trend"]
    scored = raw.merge(cohort[keep], on="npi", how="left")
    scored["in_cohort"] = scored["p_exit"].notna()
    scored.to_parquet(PROC / "providers_scored.parquet", index=False)

    # Backtest: of the 50 most fragile hubs, how many actually left by 2018?
    top50 = cohort.nlargest(50, "fragility")
    print(f"Top-50 fragility: {int(top50[LABEL].sum())} actually exited by 2018 "
          f"(base rate would give {50 * y.mean():.1f})")
    summary["top50_fragility_exited"] = int(top50[LABEL].sum())
    # Hubs = top decile of shared-patient volume. Precision among hubs, model vs age-only ranking
    hubs = cohort[cohort["strength"] >= cohort["strength"].quantile(0.9)].copy()
    mm = cohort["years_since_grad"].median()
    hubs["p_age"] = base.predict_proba(baseline_X(hubs, mm))[:, 1]
    k = 25
    summary["hubs"] = {
        "n": int(len(hubs)), "exit_rate": float(hubs[LABEL].mean()),
        f"keystone_p@{k}": float(hubs.nlargest(k, "p_exit")[LABEL].mean()),
        f"age_only_p@{k}": float(hubs.nlargest(k, "p_age")[LABEL].mean()),
        "shared_patients_held_by_exiting_hubs": float(hubs.loc[hubs[LABEL], "strength"].sum()),
    }
    print(summary["hubs"])
    (PROC / "model_results.json").write_text(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

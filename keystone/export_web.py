"""Export the processed Madison results to compact JSON for the static React site (web/public/data/).

Doctor names are deliberately NOT exported: on a static site every data file is publicly downloadable,
and a list of named clinicians with predicted exit probabilities shouldn't be published.
"""
import json
import os
import sys
from pathlib import Path

import networkx as nx
import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from config import PROC, HRR_NAME, REGIONS, SEED, proc_dir  # noqa: E402
from netlib import PRIMARY_CARE, NON_DESTINATION, build_graph  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "web" / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

SERVICE_SPECS = {"Diagnostic Radiology", "Anesthesiology", "CRNA", "Pathology", "Emergency Medicine",
                 "Interventional Radiology", "Nuclear Medicine", "Radiation Oncology", "Anesthesiology Assistant",
                 "Hospitalist", "Critical Care (Intensivists)", "Clinical Laboratory",
                 "Certified Registered Nurse Anesthetist (CRNA)"}
HOSPITAL_NAMES = {
    "UNIVERSITY OF WISCONSIN HOSPITALS AND CLINICS AUTHORITY": "UW Health",
    "SSM HEALTHCARE OF WISCONSIN INC": "SSM Health",
    "MERITER HOSPITAL INC": "Meriter",
    "MERCY HEALTH SYSTEM CORPORATION": "Mercy Health",
    "BELOIT HEALTH SYSTEM INC": "Beloit Health",
    "THE MONROE CLINIC, INC.": "Monroe Clinic",
    "DIVINE SAVIOR HEALTHCARE, INC": "Divine Savior",
    "UPLAND HILLS HEALTH INC": "Upland Hills Health",
    "GREATER WATERTOWN COMMUNITY HEALTH FOUNDATION INC": "Watertown Regional",
    "BEAVER DAM COMMUNITY HOSPITALS, INC": "Beaver Dam Community",
    "SAUK PRAIRIE MEMORIAL HOSPITAL INC": "Sauk Prairie",
    # Salt Lake City region
    "IHC HEALTH SERVICES INC": "Intermountain",
    "UNIVERSITY OF UTAH": "University of Utah Health",
    "NORTHERN UTAH HEALTHCARE CORPORATION": "St. Mark's",
    "POCATELLO HOSPITAL, LLC": "Portneuf",
    "TETON COUNTY HOSPITAL DISTRICT": "St. John's Health",
    "UINTAH BASIN MEDICAL CENTER, INC.": "Uintah Basin Medical Center",
    "TOOELE HOSPITAL CORPORATION": "Tooele hospital",
    "COUNTY OF SWEETWATER": "Sweetwater County hospital",
    "PHC-ELKO INC": "Elko hospital",
    "SALT LAKE REGIONAL MEDICAL CENTER LP": "Salt Lake Regional",
}
DRIVER_WORDS = {
    "Years since med/professional school": "career stage", "Patient volume trend 2013→15": "patient volume trend",
    "Avg patient risk score": "patient complexity", "Medicare patients 2015": "patient volume",
    "Dual-eligible share": "share of low-income patients", "Avg patient age": "patient age",
    "Services per patient": "services per patient", "Specialty": "specialty",
    "Shared-patient volume (weighted degree)": "network ties", "Group practice size": "practice size",
    "Partners outside region": "ties outside region", "Clustering": "tight-knit ties",
    "Rurality (RUCA)": "rural location", "Breadth of services (HCPCS)": "range of services",
    "PageRank": "network position", "Not billing in 2013": "new to region", "Solo practice": "solo practice",
    "Grad year missing": "missing career data", "Betweenness": "network position",
    "Communities bridged": "links between groups", "Participation coefficient": "links between groups",
    "Network degree": "network ties", "# hospital affiliations": "hospital affiliations",
    "# group affiliations": "group affiliations", "Female": "gender", "MD/DO": "credential",
    "NP/PA": "credential", "Primary care": "specialty",
}
SHAP_WORDS = DRIVER_WORDS | {"Patient volume trend 2013→15": "Patient volume trend (2013→15)"}


def clean_hospital(s):
    if not isinstance(s, str) or not s:
        return ""
    if s in HOSPITAL_NAMES:
        return HOSPITAL_NAMES[s]
    out = s.title()
    for junk in [", Inc.", ", Inc", " Inc.", " Inc", " Corporation", " Corp", ", Llc", " Llc", "The "]:
        out = out.replace(junk, "")
    return out.strip(" ,")


def plain(s):
    if not isinstance(s, str) or not s:
        return ""
    words = []
    for part in s.split(", "):
        w = DRIVER_WORDS.get(part, part.lower())
        if w not in words:
            words.append(w)
    return ", ".join(words)


def r(x, nd=4):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), nd)


def group_layout(H, group_of, order):
    """Place care groups with a spring layout on the group-level graph, lay out each group internally,
    then push overlapping group discs apart. Returns an (n, 2) array scaled to 0..1000, in `order`."""
    rng = np.random.default_rng(SEED)
    groups = {}
    for n in H.nodes:
        groups.setdefault(group_of[n], []).append(n)
    # Group-level graph weighted by shared patients between groups
    GG = nx.Graph()
    GG.add_nodes_from(groups)
    for u, v, d in H.edges(data=True):
        a, b = group_of[u], group_of[v]
        if a != b:
            w = GG.get_edge_data(a, b, {"weight": 0})["weight"]
            GG.add_edge(a, b, weight=w + d["weight"])
    centers = nx.spring_layout(GG, weight="weight", seed=SEED, k=1.2, iterations=300)
    radius = {g: 0.06 * np.sqrt(len(m)) for g, m in groups.items()}
    c = {g: np.array(centers[g]) * 0.9 for g in groups}
    names = list(groups)
    for _ in range(400):                                   # resolve overlaps between group discs
        moved = False
        for i, a in enumerate(names):
            for b in names[i + 1:]:
                d = c[b] - c[a]
                dist = np.linalg.norm(d) + 1e-9
                need = 1.25 * (radius[a] + radius[b]) + 0.03
                if dist < need:
                    push = (need - dist) / 2 * d / dist
                    c[a] -= push
                    c[b] += push
                    moved = True
        if not moved:
            break
    pos = {}
    for g, members in groups.items():
        sub = H.subgraph(members)
        if len(members) == 1:
            local = {members[0]: np.zeros(2)}
        else:
            for _, _, d in sub.edges(data=True):
                d["lw"] = float(np.log1p(d["weight"]))
            local = nx.spring_layout(sub, weight="lw", seed=SEED, k=1.6 / np.sqrt(len(members)), iterations=200)
        arr = np.array([local[n] for n in members])
        arr = arr - np.median(arr, 0)
        norms = np.linalg.norm(arr, axis=1)
        scale = np.percentile(norms, 85) or 1.0           # robust to a few far-flung members
        arr = arr / scale * radius[g]
        norms = np.linalg.norm(arr, axis=1, keepdims=True)
        arr = np.where(norms > 1.25 * radius[g], arr / np.maximum(norms, 1e-9) * 1.25 * radius[g], arr)
        for n, xy in zip(members, arr):
            pos[n] = c[g] + xy + rng.normal(0, 0.002, 2)
    xy = np.array([pos[n] for n in order])
    xy = (xy - xy.min(0)) / (xy.max(0) - xy.min(0)).max() * 1000
    return xy


def main():
    p = pd.read_parquet(PROC / "providers_scored.parquet").reset_index(drop=True)
    e = pd.read_parquet(PROC / "edges.parquet")
    res = json.loads((PROC / "model_results.json").read_text())
    shap_imp = pd.read_parquet(PROC / "shap_importance.parquet")

    # Which model's scores to display. KEYSTONE_SCORES=trained_on_449 shows this region scored by the
    # model trained only on Madison (no outcome from this region was used to build it).
    scoring = {"mode": "own"}
    mode = os.environ.get("KEYSTONE_SCORES", "own")
    if mode.startswith("trained_on_"):
        train = int(mode.rsplit("_", 1)[1])
        t = pd.read_parquet(PROC / f"scores_{mode}.parquet").set_index("npi")

        def top50(df):
            v = df[df["in_cohort"].fillna(False) & ~df["specialty"].isin(SERVICE_SPECS)]
            v = v.sort_values("fragility", ascending=False)
            return int(v.head(50)["exit_2018"].sum()), float(v["exit_2018"].mean())

        own_hits, own_rate = top50(p)
        for c in ["p_exit", "fragility", "risk_drivers"]:
            p[c] = p["npi"].map(t[c])
        scoring = {"mode": "transfer", "trainedOn": REGIONS.get(train, str(train)),
                   "own": {"holdout": res["holdout"], "test_size": res["test_size"],
                           "top50_exited": own_hits, "view_exit_rate": own_rate}}
        shap_imp = pd.read_parquet(proc_dir(train) / "shap_importance.parquet")
    G = build_graph(p, e)

    # Care-group names
    names, used = {}, {}
    for c in p["community"].value_counts().index:
        s = p[p["community"] == c]
        if len(s) < 20:
            names[c] = "Small / independent group"
            continue
        hosp = clean_hospital(s["primary_hospital"].dropna().mode().iat[0]) if s["primary_hospital"].notna().any() else ""
        city = s["city"].str.title().mode().iat[0]
        base = f"{hosp}, {city}" if hosp else city
        used[base] = used.get(base, 0) + 1
        names[c] = base if used[base] == 1 else f"{base} (group {used[base]})"
    p["care_group"] = p["community"].map(names)
    p["service"] = p["specialty"].isin(SERVICE_SPECS)
    spec = dict(zip(p["npi"], p["specialty"]))
    p["pcps_linked"] = [sum(1 for nb in G[n] if spec.get(nb) in PRIMARY_CARE) for n in p["npi"]]

    # Map layout: the 500 non-service clinicians with the most shared patients
    top = p[~p["service"]].nlargest(500, "strength")["npi"].tolist()
    H = G.subgraph(top).copy()
    # Group-aware layout: each care group is its own cluster; groups sharing more patients sit closer.
    xy = group_layout(H, dict(zip(p["npi"], p["care_group"])), top)
    lay = dict(zip(top, map(tuple, xy)))

    idx = {n: i for i, n in enumerate(p["npi"])}
    doctors = {
        "npi": p["npi"].tolist(),
        "specialty": p["specialty"].fillna("Unknown").tolist(),
        "role": p["role"].tolist(),
        "careGroup": p["care_group"].tolist(),
        "service": p["service"].astype(int).tolist(),
        "inCohort": p["in_cohort"].astype(int).tolist(),
        "pExit": [r(x) for x in p["p_exit"]],
        "fragility": [r(x, 1) for x in p["fragility"]],
        "strength": p["strength"].astype(int).tolist(),
        "degree": p["degree"].astype(int).tolist(),
        "pcpsLinked": p["pcps_linked"].astype(int).tolist(),
        "groupsBridged": p["communities_bridged"].astype(int).tolist(),
        "yearsInPractice": [None if np.isnan(x) else int(x) for x in (2015 - p["grad_year"])],
        "patients2015": p["benes_2015"].astype(int).tolist(),
        "why": [plain(x) for x in p["risk_drivers"]],
        "exited2018": p["exit_2018"].astype(int).tolist(),
        "billing2024": p["billed_2024"].astype(int).tolist(),
        "x": [r(lay[n][0], 1) if n in lay else None for n in p["npi"]],
        "y": [r(lay[n][1], 1) if n in lay else None for n in p["npi"]],
    }
    edges = {"u": [idx[u] for u in e["u"]], "v": [idx[v] for v in e["v"]], "w": e["benecount"].astype(int).tolist()}

    transfer = None
    tf = proc_dir(449) / "transfer_449_to_423.json"
    if tf.exists():
        transfer = json.loads(tf.read_text())
    summary = {
        "region": HRR_NAME,
        "model": res,
        "transfer": transfer,
        "scoring": scoring,
        "shap": [{"feature": SHAP_WORDS.get(f, f), "value": r(v)} for f, v in
                 shap_imp["mean_abs_shap"].head(12).items()],
        "primaryCare": sorted(PRIMARY_CARE),
        "nonDestination": sorted(NON_DESTINATION),
    }
    for name, obj in [("doctors", doctors), ("edges", edges), ("summary", summary)]:
        (OUT / f"{name}.json").write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        print(f"{name}.json  {(OUT / f'{name}.json').stat().st_size / 1e3:.0f} KB")


if __name__ == "__main__":
    main()

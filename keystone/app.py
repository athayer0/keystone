"""Keystone: find the doctors a referral network depends on, predict who may leave,
and simulate what breaks if they do.   Run:  python -m streamlit run keystone/app.py
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import plotly.graph_objects as go
import streamlit as st

sys.path.insert(0, str(Path(__file__).resolve().parent))
from config import PROC, HRR_NAME  # noqa: E402
from netlib import build_graph, simulate_removal, PRIMARY_CARE, NON_DESTINATION  # noqa: E402

st.set_page_config(page_title="Keystone", page_icon="🧱", layout="wide")

# Hospital-based "service" specialties (imaging reads, anesthesia, ...) share patients with almost
# everyone, so they look central without being part of how primary care reaches specialists.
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
}
# Plain-language names for the model's risk drivers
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
PAGES = ["🏠 Start here", "🗺️ Network map", "⚠️ Who's at risk", "✂️ What if they leave?", "✅ Did it work?"]
SCENARIOS = ["Top 10 most at risk", "Doctors I picked", "Replay what really happened (2015→2018)"]


def clean_hospital(s):
    if not isinstance(s, str) or not s:
        return ""
    if s in HOSPITAL_NAMES:
        return HOSPITAL_NAMES[s]
    out = s.title()
    for junk in [", Inc.", ", Inc", " Inc.", " Inc", " Corporation", " Corp", ", Llc", " Llc", "The "]:
        out = out.replace(junk, "")
    return out.strip(" ,")


def plain_drivers(s):
    if not isinstance(s, str) or not s:
        return ""
    words = []
    for part in s.split(", "):
        w = DRIVER_WORDS.get(part, part.lower())
        if w not in words:
            words.append(w)
    return ", ".join(words)


@st.cache_resource
def load():
    p = pd.read_parquet(PROC / "providers_scored.parquet")
    e = pd.read_parquet(PROC / "edges.parquet")
    lay = pd.read_parquet(PROC / "layout.parquet")
    res = json.loads((PROC / "model_results.json").read_text())
    G = build_graph(p, e)
    if {"first_name", "last_name"} <= set(p.columns):
        p["name"] = (p["first_name"].fillna("").str.title() + " " + p["last_name"].fillna("").str.title()).str.strip()
    else:
        p["name"] = ""
    p["service_specialty"] = p["specialty"].isin(SERVICE_SPECS)
    p["years_since_grad"] = 2015 - p["grad_year"]
    p["why"] = p["risk_drivers"].map(plain_drivers)

    # Readable care-group names: "<main hospital> · <main city>", biggest group first
    names, used = {}, {}
    for c in p["community"].value_counts().index:
        s = p[p["community"] == c]
        if len(s) < 20:
            names[c] = "Small / independent group"
            continue
        hosp = clean_hospital(s["primary_hospital"].dropna().mode().iat[0]) if s["primary_hospital"].notna().any() else ""
        city = s["city"].str.title().mode().iat[0]
        base = f"{hosp} · {city}" if hosp else city
        used[base] = used.get(base, 0) + 1
        names[c] = base if used[base] == 1 else f"{base} (group {used[base]})"
    p["care_group"] = p["community"].map(names)

    spec = dict(zip(p["npi"], p["specialty"]))
    p["pcps_linked"] = [sum(1 for nb in G[n] if spec.get(nb) in PRIMARY_CARE) for n in p["npi"]]
    return p, e, lay, res, G, spec


P, E, LAYOUT, RES, G, SPEC = load()
COHORT = P[P["in_cohort"] & ~P["service_specialty"]].sort_values("fragility", ascending=False)


def pcps_cut_off(removed):
    """Distinct primary-care doctors who lose every tie into at least one specialty."""
    removed = set(removed)
    n = 0
    for p in G.nodes:
        if SPEC.get(p) not in PRIMARY_CARE or p in removed:
            continue
        had = {SPEC.get(x) for x in G[p]} - NON_DESTINATION
        has = {SPEC.get(x) for x in G[p] if x not in removed} - NON_DESTINATION
        n += bool(had - has)
    return n


# ---------------------------------------------------------------- navigation state
ss = st.session_state
ss.setdefault("page", PAGES[0])
ss.setdefault("sim_npis", [])
ss.setdefault("scenario", SCENARIOS[0])


def go_to(page):
    ss.page = page


def simulate(npis):
    ss.sim_npis = list(npis)
    ss.scenario = SCENARIOS[1]
    ss.page = PAGES[3]


st.sidebar.title("🧱 Keystone")
st.sidebar.radio("Go to", PAGES, key="page", label_visibility="collapsed")
st.sidebar.divider()
HAS_NAMES = bool(P["name"].str.len().gt(0).any())
show_names = HAS_NAMES and st.sidebar.toggle(
    "Show doctor names", value=False, help="Names are public in CMS files but hidden by default for screen-sharing.")
st.sidebar.caption(f"**Region:** {HRR_NAME} (Dartmouth Hospital Referral Region)  \n"
                   "**Data:** Medicare 2013–2024, shared-patient network from 2015")


def who(r):
    return r["name"] if show_names and r["name"] else f"NPI {r['npi']}"


def pct(x):
    return f"{x:.0%}"


# ================================================================ START HERE
if ss.page == PAGES[0]:
    st.title("Which doctors does your network depend on, and who might you lose next?")
    st.markdown(f"Keystone maps how **{len(P):,} clinicians** in the **{HRR_NAME}** region share patients. "
                "It finds the few doctors many others rely on, predicts which of them are likely to stop "
                "practicing soon, and shows what breaks if they do.")

    hubs = COHORT[COHORT["strength"] >= COHORT["strength"].quantile(0.9)]
    risky_hubs = hubs[hubs["p_exit"] >= 0.25]
    h = RES["holdout"]
    st.write("")
    a, b, c = st.columns(3)
    a.metric("Key doctors at high risk of leaving", f"{len(risky_hubs)}",
             help="Doctors in the top 10% for shared patients with at least a 25% predicted chance of "
                  "leaving within 3 years.")
    b.metric("Primary-care doctors who rely on them", f"{risky_hubs['pcps_linked'].sum():,}",
             help="Ties between primary-care doctors and these at-risk doctors (a PCP tied to two counts twice).")
    c.metric("Of our top 25 flags, share who actually left",
             pct(h["LightGBM full (Keystone)"]["p@25"]),
             f"vs {pct(h['Age-only logistic (baseline)']['p@25'])} when guessing by age",
             help="Tested on doctors the model never saw during training.")

    st.write("")
    st.subheader("How it works")
    s1, s2, s3 = st.columns(3)
    s1.markdown("**1 · Map the network**  \nTwo doctors are linked if they treated the same Medicare "
                "patients within 30 days of each other.")
    s2.markdown("**2 · Predict who leaves**  \nA model looks at career stage, patient volume and network "
                "position to estimate who stops practicing within 3 years.")
    s3.markdown("**3 · Simulate the loss**  \nRemove doctors and see which primary-care doctors lose "
                "their only connection to a specialty.")

    st.write("")
    st.button("✅  Did our predictions come true?  →", type="primary", on_click=go_to, args=(PAGES[4],))
    b1, b2, b3, _ = st.columns([1, 1, 1, 1])
    b1.button("🗺️ See the network map", on_click=go_to, args=(PAGES[1],), width="stretch")
    b2.button("⚠️ See who's at risk", on_click=go_to, args=(PAGES[2],), width="stretch")
    b3.button("✂️ What if they leave?", on_click=go_to, args=(PAGES[3],), width="stretch")
    st.caption("Limits: shared patients aren't confirmed referrals · Medicare only · network is from 2015 · "
               "leaving Medicare billing isn't always retirement.")

# ================================================================ NETWORK MAP
elif ss.page == PAGES[1]:
    st.header("🗺️ Who holds the network together?")
    st.info("**Click any dot** to see who that doctor is and who depends on them.", icon="👆")
    k1, k2, k3, k4 = st.columns([1.1, 1.1, 1, 1.4])
    k1.markdown("**Close together** = share many patients")
    k2.markdown("**Bigger dot** = more patients flow through them")
    k3.markdown("**Redder** = more likely to leave")
    color_by = k4.radio("Color by", ["Risk of leaving", "Care group"], horizontal=True,
                        label_visibility="collapsed")

    nodes = LAYOUT.merge(P, on="npi")
    nodes = nodes[~nodes["service_specialty"]].reset_index(drop=True)
    pos = nodes.set_index("npi")[["x", "y"]]
    sel = ss.get("map_npi")

    def segs(df):
        xs, ys = [], []
        for u, v in zip(df["u"], df["v"]):
            xs += [pos.at[u, "x"], pos.at[v, "x"], None]
            ys += [pos.at[u, "y"], pos.at[v, "y"], None]
        return xs, ys

    inside = E["u"].isin(pos.index) & E["v"].isin(pos.index)
    xs, ys = segs(E[inside & (E["benecount"] >= 40)])
    fig = go.Figure()
    fig.add_trace(go.Scatter(x=xs, y=ys, mode="lines", line=dict(width=0.5, color="rgba(140,140,140,0.25)"),
                             hoverinfo="skip", showlegend=False))
    if sel in pos.index:
        fx, fy = segs(E[inside & ((E["u"] == sel) | (E["v"] == sel))])
        fig.add_trace(go.Scatter(x=fx, y=fy, mode="lines", line=dict(width=1.8, color="#111"),
                                 hoverinfo="skip", showlegend=False))
    size = 6 + 26 * np.sqrt(nodes["strength"] / nodes["strength"].max())
    hover = [f"<b>{who(r)}</b> · {r['specialty']}<br>{r['care_group']}<br>"
             f"Chance of leaving: {'n/a' if pd.isna(r['p_exit']) else pct(r['p_exit'])}<br>"
             f"Primary-care doctors linked: {r['pcps_linked']}" for _, r in nodes.iterrows()]
    if color_by == "Risk of leaving":
        fig.add_trace(go.Scatter(
            x=nodes["x"], y=nodes["y"], mode="markers", customdata=nodes["npi"], hovertext=hover,
            hoverinfo="text", showlegend=False,
            marker=dict(size=size, color=nodes["p_exit"].fillna(0), colorscale="YlOrRd", cmin=0, cmax=0.5,
                        colorbar=dict(title="Chance<br>of leaving", tickformat=".0%"),
                        line=dict(width=0.5, color="#333"))))
    else:
        groups = [g for g in nodes["care_group"].value_counts().index if g != "Small / independent group"][:9]
        for g in groups + ["Other"]:
            sub = nodes[~nodes["care_group"].isin(groups)] if g == "Other" else nodes[nodes["care_group"] == g]
            if sub.empty:
                continue
            fig.add_trace(go.Scatter(
                x=sub["x"], y=sub["y"], mode="markers", name=g, customdata=sub["npi"],
                hovertext=[hover[i] for i in sub.index], hoverinfo="text",
                marker=dict(size=size[sub.index], line=dict(width=0.5, color="#333"),
                            color="#c8c8c8" if g == "Other" else None)))
    # Label the biggest care groups directly on the map
    for g, s in nodes[nodes["care_group"] != "Small / independent group"].groupby("care_group"):
        if len(s) >= 15:
            fig.add_annotation(x=s["x"].median(), y=s["y"].quantile(0.9) + 0.04, text=f"<b>{g}</b>",
                               showarrow=False, font=dict(size=12, color="#222"),
                               bgcolor="rgba(255,255,255,0.8)")
    fig.update_layout(height=680, margin=dict(l=0, r=0, t=10, b=0), plot_bgcolor="white",
                      xaxis=dict(visible=False), yaxis=dict(visible=False, scaleanchor="x"),
                      legend=dict(orientation="h", y=-0.02))

    left, right = st.columns([2.6, 1])
    with left:
        ev = st.plotly_chart(fig, width="stretch", on_select="rerun", selection_mode="points", key="map_chart")
    try:
        pts = ev["selection"]["points"]
    except (KeyError, TypeError):
        pts = []
    for pnt in pts:
        cd = pnt.get("customdata")
        cd = cd[0] if isinstance(cd, (list, tuple)) else cd
        if cd and cd != sel:
            ss.map_npi = cd
            st.rerun()

    with right:
        if sel and sel in G:
            r = P.set_index("npi").loc[sel].to_dict() | {"npi": sel}
            st.subheader(who(r))
            st.caption(f"{r['specialty']} · {r['care_group']}")
            c1, c2 = st.columns(2)
            c1.metric("Chance of leaving", "n/a" if pd.isna(r["p_exit"]) else pct(r["p_exit"]),
                      help="Within 3 years")
            c2.metric("Primary-care doctors linked", int(r["pcps_linked"]))
            c1.metric("Doctors they work with", int(r["degree"]))
            c2.metric("Shared patients", f"{int(r['strength']):,}")
            if r.get("why"):
                st.markdown(f"**What drives the risk:** {r['why']}")
            nb = pd.Series([SPEC.get(x) for x in G[sel]]).value_counts().head(4)
            if len(nb):
                st.markdown("**Works most with:** " + ", ".join(f"{s} ({n})" for s, n in nb.items()))
            st.button("✂️ Simulate losing this doctor", type="primary", on_click=simulate, args=([sel],),
                      width="stretch")
        else:
            st.markdown("#### Click a dot")
            st.write("You'll see the doctor's specialty, how likely they are to leave, and how many "
                     "primary-care doctors are linked to them, plus a button to simulate losing them.")
    st.caption("Shows the clinicians with the most shared patients. Lines are strong ties (40+ shared "
               "patients). Position on the page has no meaning beyond who sits near whom.")

# ================================================================ WHO'S AT RISK
elif ss.page == PAGES[2]:
    st.header("⚠️ Who's at risk, ranked by how much it would hurt to lose them")
    st.write("Doctors at the top combine **a real chance of leaving** with **many patients flowing through "
             "them**. Tick rows, then press *Simulate losing selected* to see the impact.")
    t = COHORT.copy()
    f1, f2 = st.columns(2)
    specs = f1.multiselect("Filter by specialty", sorted(t["specialty"].dropna().unique()), placeholder="All")
    groups = f2.multiselect("Filter by care group",
                            [g for g in t["care_group"].value_counts().index if g != "Small / independent group"],
                            placeholder="All")
    if specs:
        t = t[t["specialty"].isin(specs)]
    if groups:
        t = t[t["care_group"].isin(groups)]
    t = t.head(300).reset_index(drop=True)
    t["Doctor"] = [who(r) for _, r in t.iterrows()]
    details = st.toggle("Show details", value=False)
    cols = {"Doctor": "Doctor", "specialty": "Specialty", "p_exit": "Chance of leaving (3 yrs)",
            "strength": "Patients flowing through them", "why": "What drives the risk"}
    if details:
        cols |= {"care_group": "Care group", "pcps_linked": "Primary-care doctors linked",
                 "years_since_grad": "Years in practice", "benes_2015": "Own Medicare patients",
                 "degree": "Doctors they work with", "communities_bridged": "Groups they connect",
                 "fragility": "Risk × reach score"}
    out = t[list(cols)].rename(columns=cols)
    ev = st.dataframe(out, width="stretch", hide_index=True, height=560, on_select="rerun",
                      selection_mode="multi-row", key=f"risk_table_{details}", column_config={
                          "Chance of leaving (3 yrs)": st.column_config.ProgressColumn(
                              format="percent", min_value=0, max_value=1),
                          "Patients flowing through them": st.column_config.NumberColumn(format="%d"),
                          "Years in practice": st.column_config.NumberColumn(format="%d"),
                          "Risk × reach score": st.column_config.NumberColumn(format="%.0f")})
    try:
        rows = list(ev["selection"]["rows"])
    except (KeyError, TypeError):
        rows = []
    b1, b2, _ = st.columns([1.2, 1, 2])
    b1.button(f"✂️ Simulate losing selected ({len(rows)})", type="primary", disabled=not rows,
              on_click=simulate, args=(t.loc[rows, "npi"].tolist(),), width="stretch")
    b2.download_button("Download list (CSV)", out.to_csv(index=False), "keystone_at_risk.csv", width="stretch")
    st.caption("Ranking = chance of leaving × patients flowing through them. Radiology, anesthesia, pathology "
               "and emergency medicine are left out: they share patients with nearly everyone, so they look "
               "central without being part of how primary care reaches specialists.")

# ================================================================ WHAT IF THEY LEAVE
elif ss.page == PAGES[3]:
    st.header("✂️ What if they leave?")
    scen = st.radio("Scenario", SCENARIOS, key="scenario", horizontal=True, label_visibility="collapsed")
    if scen == SCENARIOS[0]:
        n = st.slider("How many of the most at-risk doctors leave?", 1, 30, 10)
        removed = COHORT.head(n)["npi"].tolist()
    elif scen == SCENARIOS[1]:
        opts = {f"{who(r)} · {r['specialty']} · {pct(r['p_exit'])} chance [{r['npi']}]": r["npi"]
                for _, r in COHORT.head(400).iterrows()}
        for x in ss.sim_npis:
            if x not in opts.values():
                r = P.set_index("npi").loc[x].to_dict() | {"npi": x}
                opts[f"{who(r)} · {r['specialty']} [{x}]"] = x
        default = [k for k, v in opts.items() if v in ss.sim_npis]
        pick = st.multiselect("Doctors who leave", list(opts), default=default,
                              placeholder="Type a specialty or NPI…")
        removed = [opts[k] for k in pick]
    else:
        removed = P.loc[P["exit_2018"], "npi"].tolist()
        st.caption(f"These are the {len(removed):,} clinicians in the region who actually stopped billing "
                   "Medicare between 2015 and 2018, removed from the 2015 network.")
    if not removed:
        st.info("Pick at least one doctor, click one on the map, or tick rows in *Who's at risk*.")
        st.stop()

    sim = simulate_removal(G, SPEC, set(removed))
    bs = sim["by_specialty"]
    cut = int(bs["pcps_orphaned"].sum())

    @st.cache_data(show_spinner=False)
    def random_baseline(k, draws=20):
        rng = np.random.default_rng(0)
        pool = COHORT["npi"].to_numpy()
        return [int(simulate_removal(G, SPEC, set(rng.choice(pool, k, replace=False)))["by_specialty"]
                    ["pcps_orphaned"].sum()) for _ in range(draws)]

    lead = "Losing this doctor" if len(removed) == 1 else f"Losing these {len(removed):,} doctors"
    st.markdown(f"## {lead} cuts **{cut} primary-care → specialist connections**.")
    if scen != SCENARIOS[2] and len(removed) <= 30:
        rb = float(np.mean(random_baseline(len(removed))))
        rand = "1 random doctor" if len(removed) == 1 else f"{len(removed)} random doctors"
        if rb > 0 and cut / rb >= 1.5:
            st.markdown(f"#### That's **{cut / rb:.0f}× more** than losing {rand} (about {rb:.1f} on average).")
        else:
            st.markdown(f"Losing {rand} cuts about {rb:.1f} on average.")
    if scen == SCENARIOS[2]:
        st.markdown("#### Most of the doctors who really left had few ties, so *who* leaves matters far more "
                    "than *how many*. Compare: Keystone's top 10 alone cut 51.")
    st.caption("A connection is cut when a primary-care doctor loses every tie they had to a specialty. "
               "Ties are shared Medicare patients, not confirmed referrals.")

    m1, m2, m3 = st.columns(3)
    m1.metric("Doctors leaving", f"{len(removed):,}")
    m2.metric("Primary-care doctors left without a specialty link", f"{pcps_cut_off(removed):,}")
    m3.metric("Working relationships lost", f"{sim['edges_lost']:,}",
              f"{sim['edges_lost'] / sim['frag_before']['edges']:.1%} of all", delta_color="off")

    hit = bs[(bs["pcps_orphaned"] > 0) | (bs["shared_patients_lost"] > 0)]
    if hit.empty:
        st.info("This loss doesn't touch any primary-care → specialist ties.")
    else:
        st.subheader("Which specialties become harder to reach")
        hit = hit.sort_values(["pcps_orphaned", "pct_patients_lost"], ascending=False).head(15)
        show = pd.DataFrame({
            "Specialty": hit.index,
            "Primary-care doctors cut off": hit["pcps_orphaned"].astype(int).values,
            "Primary-care doctors linked before": hit["pcps_connected_before"].astype(int).values,
            "Shared patients lost": hit["pct_patients_lost"].values,
        })
        st.dataframe(show, width="stretch", hide_index=True, column_config={
            "Shared patients lost": st.column_config.ProgressColumn(format="percent", min_value=0, max_value=1)})

# ================================================================ DID IT WORK
else:
    st.header("✅ Did our predictions come true?")
    st.write("We built everything using **2015 data only**, then checked what really happened by **2018**.")
    k = 50
    top = COHORT.head(k)
    hit, base = top["exit_2018"].mean(), COHORT["exit_2018"].mean()
    st.markdown(f"## Of the {k} doctors we ranked most at risk, **{int(top['exit_2018'].sum())} actually left** "
                "within 3 years.")
    st.markdown(f"#### That's {hit:.0%}, **{hit / base:.1f}× the normal rate** of {base:.0%}.")

    h = RES["holdout"]
    ks, bl = h["LightGBM full (Keystone)"], h["Age-only logistic (baseline)"]
    st.write("")
    st.subheader("Better than guessing by age")
    st.write("The obvious shortcut is *\"older doctors retire.\"* We tested both approaches on "
             f"{RES['test_size']:,} doctors the model never saw during training.")
    c1, c2 = st.columns(2)
    fig = go.Figure(go.Bar(x=["Guess by age", "Keystone"], y=[bl["p@25"], ks["p@25"]],
                           marker_color=["#bbb", "#c0392b"], text=[pct(bl["p@25"]), pct(ks["p@25"])],
                           textposition="outside"))
    fig.update_layout(title="Of the top 25 flagged, share who actually left",
                      yaxis=dict(tickformat=".0%", range=[0, 1]), height=360, margin=dict(t=50, b=10))
    c1.plotly_chart(fig, width="stretch")
    fig2 = go.Figure(go.Bar(x=["Coin flip", "Guess by age", "Keystone"], y=[0.5, bl["auc"], ks["auc"]],
                            marker_color=["#eee", "#bbb", "#c0392b"],
                            text=["0.50", f"{bl['auc']:.2f}", f"{ks['auc']:.2f}"], textposition="outside"))
    fig2.update_layout(title="Ranking score (AUC)", yaxis=dict(range=[0, 1]), height=360, margin=dict(t=50, b=10))
    c2.plotly_chart(fig2, width="stretch")
    st.caption("AUC = the chance the model ranks a doctor who left above one who stayed. 0.5 is a coin flip, "
               f"1.0 is perfect. Gain over age alone: +{ks['auc'] - bl['auc']:.2f} "
               f"(95% confidence interval +{RES['auc_diff_ci95'][0]:.2f} to +{RES['auc_diff_ci95'][1]:.2f}).")

    tf = PROC / "transfer_449_to_423.json"
    if tf.exists():
        T = json.loads(tf.read_text())
        tk, tb = T["results"]["LightGBM full (Keystone)"], T["results"]["Age-only logistic (baseline)"]
        st.subheader(f"Does it work in another city? Trained on Madison, tested on {T['test_region']}")
        st.write(f"We took the model trained **only on Madison** and scored {T['test_size']:,} clinicians in "
                 f"{T['test_region']} with no retraining. That's a different state and a different market: one "
                 "dominant health system, with a referral region reaching into Idaho, Wyoming and Nevada.")
        t1, t2, t3 = st.columns(3)
        t1.metric("Of the top 25 flags, share who left", pct(tk["p@25"]), f"vs {pct(tb['p@25'])} guessing by age")
        t2.metric("Ranking score (AUC)", f"{tk['auc']:.2f}", f"vs {tb['auc']:.2f} guessing by age")
        t3.metric("Top 50 most fragile who actually left", f"{T['fragility_top50_exited']} of 50",
                  f"{T['fragility_top50_rate'] / T['view_exit_rate']:.1f}× the normal rate", delta_color="off")
        st.caption(f"A model trained on Salt Lake City itself scores AUC "
                   f"{T['test_region_trained_on_itself']['LightGBM full (Keystone)']:.2f}, so moving cities "
                   f"costs only about {T['test_region_trained_on_itself']['LightGBM full (Keystone)'] - tk['auc']:.2f}.")

    st.subheader(f"The {k} doctors we flagged, and what happened")
    tt = top.copy()
    tt["Doctor"] = [who(r) for _, r in tt.iterrows()]
    tt["What happened by 2018"] = np.where(tt["exit_2018"], "✅ Left", "Stayed")
    st.dataframe(tt[["Doctor", "specialty", "care_group", "p_exit", "What happened by 2018"]].rename(columns={
        "specialty": "Specialty", "care_group": "Care group", "p_exit": "Predicted chance of leaving"}),
        width="stretch", hide_index=True, height=360, column_config={
            "Predicted chance of leaving": st.column_config.ProgressColumn(format="percent", min_value=0,
                                                                           max_value=1)})

    with st.expander("What drives the predictions"):
        st.write("Biggest factors: career stage, specialty, patient complexity and a falling patient volume "
                 "between 2013 and 2015. Doctors winding down tend to see fewer patients before they stop. "
                 "Network position adds a smaller, consistent boost.")
        st.image(str(PROC / "shap_summary.png"))
    with st.expander("Full model comparison"):
        tbl = pd.DataFrame(h).T[["auc", "pr_auc", "p@25", "p@50", "p@100"]]
        tbl.columns = ["ROC AUC", "PR AUC", "Precision@25", "Precision@50", "Precision@100"]
        st.dataframe(tbl.style.format("{:.2f}"), width="stretch")
        cvb, cvf = RES["cv_auc"]["base"], RES["cv_auc"]["full"]
        st.write(f"5-fold cross-validated AUC: age only {cvb[0]:.2f} ± {cvb[1]:.2f}, "
                 f"Keystone {cvf[0]:.2f} ± {cvf[1]:.2f}. Cohort: {RES['cohort_size']:,} clinicians with ≥30 "
                 f"Medicare patients in 2015; {RES['exit_rate']:.1%} left by 2018, {RES['exit_rate_2024']:.1%} "
                 "by 2024.")
    with st.expander("How we kept the test honest"):
        st.markdown(
            "- Graduation year comes from a **2015 snapshot** of the CMS clinician file. Today's file only lists "
            "doctors still practicing, which would leak the answer.\n"
            "- Every input is from 2015 or earlier; outcomes are from 2018 and 2024.\n"
            "- A doctor who moved to another state is **not** counted as leaving.\n"
            "- Doctors with fewer than 30 Medicare patients are excluded: CMS hides small counts, so they'd "
            "look like false exits.\n"
            "- Each doctor's score comes from a model that never saw their outcome.")
    with st.expander("Limits"):
        st.markdown(
            "- **Shared patients ≠ confirmed referrals.**\n"
            "- **Medicare only:** commercial, Medicaid and Medicare Advantage patients aren't visible.\n"
            "- **The network is from 2015,** the last year CMS published it. The method works on any current "
            "data a hospital holds.\n"
            "- **Leaving Medicare billing isn't always retirement:** it can mean a move to a salaried or "
            "non-billing role.")

"""Graph helpers shared by the pipeline and the Streamlit simulator."""
import networkx as nx
import pandas as pd

PRIMARY_CARE = {"Family Practice", "Internal Medicine", "General Practice", "Geriatric Medicine"}
APP = {"Nurse Practitioner", "Physician Assistant", "Certified Clinical Nurse Specialist",
       "Clinical Nurse Specialist"}
# Not "destination" specialties for a PCP->specialist access question
NON_DESTINATION = PRIMARY_CARE | APP | {
    "Diagnostic Radiology", "Anesthesiology", "Pathology", "Emergency Medicine", "Clinical Laboratory",
    "Certified Registered Nurse Anesthetist (CRNA)", "CRNA", "Anesthesiology Assistant",
    "Interventional Radiology", "Nuclear Medicine", "Radiation Therapy", "Hospitalist",
    "Physical Therapist in Private Practice", "Occupational Therapist in Private Practice",
    "Speech Language Pathologist", "Licensed Clinical Social Worker", "Clinical Psychologist",
    "Psychologist, Clinical", "Chiropractic", "Podiatry", "Optometry", "Audiologist",
    "Registered Dietitian or Nutrition Professional", "Ambulance Service Provider",
    "Certified Nurse Midwife", "Mass Immunizer Roster Biller", "Critical Care (Intensivists)",
}


def role(specialty: str) -> str:
    if specialty in PRIMARY_CARE:
        return "Primary care"
    if specialty in APP:
        return "NP / PA"
    return "Specialist"


def build_graph(providers: pd.DataFrame, edges: pd.DataFrame) -> nx.Graph:
    G = nx.Graph()
    for r in providers.itertuples(index=False):
        G.add_node(r.npi, specialty=r.specialty)
    G.add_weighted_edges_from(edges[["u", "v", "benecount"]].itertuples(index=False, name=None))
    for _, _, d in G.edges(data=True):
        d["dist"] = 1.0 / d["weight"]          # strong ties = short distances for path metrics
    return G


def pcp_specialty_access(G: nx.Graph, spec: dict, removed=frozenset()) -> pd.DataFrame:
    """For each destination specialty: how many primary-care clinicians have a direct shared-patient
    tie to it, how many such PCP->specialist ties exist, and how many shared Medicare patients flow on them."""
    pcps = [n for n in G.nodes if spec.get(n) in PRIMARY_CARE and n not in removed]
    rows = {}
    for p in pcps:
        seen = set()
        for nbr, d in G[p].items():
            if nbr in removed:
                continue
            s = spec.get(nbr)
            if s is None or s in NON_DESTINATION:
                continue
            r = rows.setdefault(s, {"pcps": set(), "ties": 0, "shared_patients": 0})
            r["ties"] += 1
            r["shared_patients"] += d["weight"]
            if s not in seen:
                r["pcps"].add(p)
                seen.add(s)
    out = pd.DataFrame([{"specialty": s, "pcps_connected": len(r["pcps"]), "pcp_ties": r["ties"],
                         "shared_patients": r["shared_patients"]} for s, r in rows.items()])
    if out.empty:
        return pd.DataFrame(columns=["specialty", "pcps_connected", "pcp_ties", "shared_patients"])
    return out.set_index("specialty").sort_values("shared_patients", ascending=False)


def fragmentation(G: nx.Graph, removed=frozenset()) -> dict:
    H = G.subgraph([n for n in G.nodes if n not in removed])
    comps = sorted((len(c) for c in nx.connected_components(H)), reverse=True)
    n = H.number_of_nodes()
    return {
        "nodes": n,
        "edges": H.number_of_edges(),
        "components": len(comps),
        "largest_component_share": comps[0] / n if n else 0.0,
        "isolated_nodes": sum(1 for c in comps if c == 1),
    }


def simulate_removal(G: nx.Graph, spec: dict, removed) -> dict:
    removed = frozenset(removed)
    before = pcp_specialty_access(G, spec)
    after = pcp_specialty_access(G, spec, removed)
    cmp = before.join(after, lsuffix="_before", rsuffix="_after", how="left").fillna(0)
    for c in ["pcps_connected", "pcp_ties", "shared_patients"]:
        cmp[f"{c}_lost"] = cmp[f"{c}_before"] - cmp[f"{c}_after"]
    cmp["pct_patients_lost"] = (cmp["shared_patients_lost"] / cmp["shared_patients_before"]).fillna(0)
    # Primary-care clinicians who lose *every* tie to a specialty they used to reach
    orphaned = {}
    for p in [n for n in G.nodes if spec.get(n) in PRIMARY_CARE and n not in removed]:
        had = {spec.get(x) for x in G[p]} - NON_DESTINATION
        has = {spec.get(x) for x in G[p] if x not in removed} - NON_DESTINATION
        for s in had - has:
            orphaned[s] = orphaned.get(s, 0) + 1
    cmp["pcps_orphaned"] = pd.Series(orphaned, dtype=float).reindex(cmp.index).fillna(0).astype(int)
    lost_edges = sum(1 for u, v in G.edges if u in removed or v in removed)
    lost_pat = sum(d["weight"] for u, v, d in G.edges(data=True) if u in removed or v in removed)
    return {
        "by_specialty": cmp.sort_values(["pcps_orphaned", "shared_patients_lost"], ascending=False),
        "frag_before": fragmentation(G),
        "frag_after": fragmentation(G, removed),
        "edges_lost": lost_edges,
        "shared_patient_links_lost": lost_pat,
    }

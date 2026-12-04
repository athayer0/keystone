"""Step 2: build the shared-patient graph and compute centrality, communities and bridge-ness."""
import sys
import time
from pathlib import Path

import networkx as nx
import numpy as np
import pandas as pd
import community as community_louvain

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from config import PROC, SEED  # noqa: E402
from netlib import build_graph, role  # noqa: E402


def main():
    prov = pd.read_parquet(PROC / "providers_raw.parquet")
    edges = pd.read_parquet(PROC / "edges.parquet")
    G = build_graph(prov, edges)
    print(f"Graph: {G.number_of_nodes()} nodes, {G.number_of_edges()} edges")

    t = time.time()
    deg = dict(G.degree())
    strength = dict(G.degree(weight="weight"))
    pr = nx.pagerank(G, weight="weight")
    k = min(600, G.number_of_nodes())
    btw = nx.betweenness_centrality(G, k=k, weight="dist", seed=SEED, normalized=True)
    clus = nx.clustering(G, weight="weight")
    print(f"centrality done in {time.time() - t:.0f}s")

    part = community_louvain.best_partition(G, weight="weight", random_state=SEED)
    sizes = pd.Series(part).value_counts()
    print(f"Louvain: {len(sizes)} communities; largest {sizes.head(8).tolist()}")

    # Bridge-ness: number of *other* communities a clinician ties into, and the
    # participation coefficient (0 = all ties inside own community, ->1 = spread evenly).
    n_bridged, particip = {}, {}
    for n in G.nodes:
        w = {}
        for nbr, d in G[n].items():
            c = part[nbr]
            w[c] = w.get(c, 0) + d["weight"]
        own = part[n]
        n_bridged[n] = sum(1 for c in w if c != own)
        tot = sum(w.values())
        particip[n] = 1 - sum((x / tot) ** 2 for x in w.values()) if tot else 0.0

    m = pd.DataFrame({
        "npi": list(G.nodes),
        "degree": [deg[n] for n in G.nodes],
        "strength": [strength[n] for n in G.nodes],
        "pagerank": [pr[n] for n in G.nodes],
        "betweenness": [btw[n] for n in G.nodes],
        "clustering": [clus[n] for n in G.nodes],
        "community": [part[n] for n in G.nodes],
        "communities_bridged": [n_bridged[n] for n in G.nodes],
        "participation": [particip[n] for n in G.nodes],
    })
    ext = pd.read_parquet(PROC / "external_degree.parquet")
    m = m.merge(ext, on="npi", how="left").fillna({"external_partners": 0})

    # Composite centrality (percentile average): the "hub" score
    for c in ["strength", "pagerank", "betweenness", "communities_bridged"]:
        m[f"{c}_pct"] = m[c].rank(pct=True, method="min")
    m["hub_score"] = m[["strength_pct", "pagerank_pct", "betweenness_pct", "communities_bridged_pct"]].mean(axis=1)
    m.loc[m["degree"] == 0, "hub_score"] = 0.0

    # Human-readable community labels: dominant city + dominant hospital
    p = prov.merge(m[["npi", "community"]], on="npi")
    lab = p.groupby("community").agg(
        city=("city", lambda s: s.mode().iat[0].title() if len(s.mode()) else ""),
        hospital=("primary_hospital", lambda s: s.dropna().mode().iat[0].title() if s.notna().any() else ""),
        size=("npi", "size"))
    lab["community_label"] = [f"C{c} · {r.city}" + (f" · {r.hospital[:28]}" if r.hospital else "")
                              for c, r in lab.iterrows()]
    m = m.merge(lab[["community_label"]], left_on="community", right_index=True, how="left")

    prov = prov.merge(m, on="npi", how="left")
    prov["role"] = prov["specialty"].map(role)
    prov.to_parquet(PROC / "providers_graph.parquet", index=False)

    # Layout for the network map: draw the top hubs plus the strongest ties among them
    top = set(m.nlargest(350, "strength")["npi"])
    H = G.subgraph(top).copy()
    pos = nx.spring_layout(H, weight="weight", seed=SEED, k=0.35, iterations=200)
    pd.DataFrame([{"npi": n, "x": xy[0], "y": xy[1]} for n, xy in pos.items()]) \
        .to_parquet(PROC / "layout.parquet", index=False)
    print("saved providers_graph.parquet, layout.parquet")


if __name__ == "__main__":
    main()

"""Step 1: cut every national raw file down to one Hospital Referral Region and join on NPI.

Outputs (data/processed/):
  providers_raw.parquet   one row per clinician billing Medicare in the HRR in 2015
  edges.parquet           undirected shared-patient edges among those clinicians (2015, 30-day window)
  external_degree.parquet per-clinician count of shared-patient partners outside the HRR
"""
import os
import sys
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from config import RAW, PROC, HRR_NUM, HRR_NAME  # noqa: E402

MUP_COLS = [
    "Rndrng_NPI", "Rndrng_Prvdr_Last_Org_Name", "Rndrng_Prvdr_First_Name", "Rndrng_Prvdr_Crdntls",
    "Rndrng_Prvdr_Ent_Cd", "Rndrng_Prvdr_City", "Rndrng_Prvdr_State_Abrvtn", "Rndrng_Prvdr_Zip5",
    "Rndrng_Prvdr_RUCA", "Rndrng_Prvdr_Type", "Tot_HCPCS_Cds", "Tot_Benes", "Tot_Srvcs",
    "Tot_Mdcr_Pymt_Amt", "Bene_Avg_Age", "Bene_Avg_Risk_Scre", "Bene_Dual_Cnt",
]


def hrr_zips() -> set:
    x = pd.read_excel(RAW / "ZipHsaHrr15.xls")
    x["zip"] = x["zipcode15"].astype(str).str.zfill(5)
    return set(x.loc[x["hrrnum"] == HRR_NUM, "zip"])


def load_mup(year: int, cols=None) -> pd.DataFrame:
    return pd.read_csv(RAW / f"mup_{year}.csv", usecols=cols or MUP_COLS, dtype=str, low_memory=False)


def main():
    zips = hrr_zips()
    print(f"{HRR_NAME}: {len(zips)} ZIP codes")

    # --- 2015 Medicare billing: defines the cohort --------------------------------
    m15 = load_mup(2015)
    m15 = m15[(m15["Rndrng_Prvdr_Ent_Cd"] == "I") & m15["Rndrng_Prvdr_Zip5"].isin(zips)].copy()
    num = ["Tot_HCPCS_Cds", "Tot_Benes", "Tot_Srvcs", "Tot_Mdcr_Pymt_Amt", "Bene_Avg_Age",
           "Bene_Avg_Risk_Scre", "Bene_Dual_Cnt", "Rndrng_Prvdr_RUCA"]
    for c in num:
        m15[c] = pd.to_numeric(m15[c], errors="coerce")
    m15 = m15.rename(columns={
        "Rndrng_NPI": "npi", "Rndrng_Prvdr_Last_Org_Name": "last_name", "Rndrng_Prvdr_First_Name": "first_name",
        "Rndrng_Prvdr_Crdntls": "credential_mup", "Rndrng_Prvdr_City": "city", "Rndrng_Prvdr_State_Abrvtn": "state",
        "Rndrng_Prvdr_Zip5": "zip5", "Rndrng_Prvdr_RUCA": "ruca", "Rndrng_Prvdr_Type": "specialty",
        "Tot_HCPCS_Cds": "n_hcpcs_2015", "Tot_Benes": "benes_2015", "Tot_Srvcs": "services_2015",
        "Tot_Mdcr_Pymt_Amt": "payment_2015", "Bene_Avg_Age": "panel_avg_age", "Bene_Avg_Risk_Scre": "panel_risk",
        "Bene_Dual_Cnt": "panel_dual_cnt",
    }).drop(columns=["Rndrng_Prvdr_Ent_Cd"])
    m15["panel_dual_share"] = (m15["panel_dual_cnt"] / m15["benes_2015"]).clip(0, 1)
    # Names are dropped by default so processed files (committed to a public repo) don't pair named
    # clinicians with predicted exit risk. Set KEYSTONE_KEEP_NAMES=1 for a local, private run.
    if os.environ.get("KEYSTONE_KEEP_NAMES") != "1":
        m15 = m15.drop(columns=["last_name", "first_name"])
    npis = set(m15["npi"])
    print(f"2015 clinicians billing Medicare in HRR: {len(npis)}")

    # --- 2013 volume (national, so movers into the HRR still have history) -----------
    m13 = load_mup(2013, ["Rndrng_NPI", "Tot_Benes", "Tot_Srvcs"]).rename(
        columns={"Rndrng_NPI": "npi", "Tot_Benes": "benes_2013", "Tot_Srvcs": "services_2013"})
    m13 = m13[m13["npi"].isin(npis)]
    for c in ["benes_2013", "services_2013"]:
        m13[c] = pd.to_numeric(m13[c], errors="coerce")

    # --- Outcome years: national presence (a move to another state is not an exit) ----
    def present(year):
        s = pd.read_csv(RAW / f"mup_{year}.csv", usecols=["Rndrng_NPI"], dtype=str)["Rndrng_NPI"]
        return set(s)
    p18, p24 = present(2018), present(2024)
    m18_region = pd.read_csv(RAW / "mup_2018.csv", usecols=["Rndrng_NPI", "Rndrng_Prvdr_Zip5"], dtype=str)
    in_region_18 = set(m18_region.loc[m18_region["Rndrng_Prvdr_Zip5"].isin(zips), "Rndrng_NPI"])

    # --- NPPES deactivations (label check only; never a feature) ---------------------
    zf = zipfile.ZipFile(RAW / "nppes_deact.zip")
    deact = pd.read_excel(zf.open(zf.namelist()[0]), skiprows=1, dtype=str)
    deact.columns = ["npi", "deact_date"]
    deact["deact_date"] = pd.to_datetime(deact["deact_date"], errors="coerce")
    deact = deact[deact["npi"].isin(npis)]

    # --- Physician Compare, December 2015 snapshot (archived by NBER) ----------------
    # Using the 2015 snapshot, NOT today's file: today's file only lists clinicians still
    # active, so graduation year would be missing for exactly the people who exited (leakage).
    pc_cols = ["NPI", "Gender", "Credential", "Medical school name", "Graduation year", "Primary specialty",
               "Group Practice PAC ID", "Number of Group Practice members",
               "Claims based hospital affiliation CCN 1", "Claims based hospital affiliation LBN 1",
               "Claims based hospital affiliation CCN 2", "Claims based hospital affiliation CCN 3",
               "Claims based hospital affiliation CCN 4", "Claims based hospital affiliation CCN 5",
               "Organization legal name"]
    with zipfile.ZipFile(RAW / "pc_2015_12.zip") as z:
        pc = pd.read_csv(z.open("National_Downloadable_File.csv"), usecols=pc_cols, dtype=str, low_memory=False)
    pc = pc[pc["NPI"].isin(npis)].copy()
    pc["group_size"] = pd.to_numeric(pc["Number of Group Practice members"], errors="coerce")
    ccn_cols = [c for c in pc_cols if "CCN" in c]
    n_hosp = pc.melt(id_vars="NPI", value_vars=ccn_cols).dropna().groupby("NPI")["value"].nunique()
    pc_agg = pc.groupby("NPI").agg(
        gender=("Gender", "first"),
        credential=("Credential", "first"),
        med_school=("Medical school name", "first"),
        grad_year=("Graduation year", lambda s: pd.to_numeric(s, errors="coerce").min()),
        pc_specialty=("Primary specialty", "first"),
        n_groups=("Group Practice PAC ID", lambda s: s.dropna().nunique()),
        max_group_size=("group_size", "max"),
        primary_hospital=("Claims based hospital affiliation LBN 1", "first"),
    )
    pc_agg["n_hospital_affils"] = n_hosp.reindex(pc_agg.index).fillna(0)
    pc_agg.index.name = "npi"
    pc_agg = pc_agg.reset_index()
    print(f"Matched to Physician Compare 2015: {len(pc_agg)} / {len(npis)}")

    prov = (m15.merge(m13, on="npi", how="left")
               .merge(pc_agg, on="npi", how="left")
               .merge(deact, on="npi", how="left"))
    prov["billed_2018"] = prov["npi"].isin(p18)
    prov["billed_2024"] = prov["npi"].isin(p24)
    prov["in_region_2018"] = prov["npi"].isin(in_region_18)
    prov["exit_2018"] = ~prov["billed_2018"]          # primary label: gone from Medicare billing within ~3 yrs
    prov["exit_2024"] = ~prov["billed_2024"]          # secondary label: gone within ~9 yrs
    prov.to_parquet(PROC / "providers_raw.parquet", index=False)
    print(prov[["exit_2018", "exit_2024"]].mean())

    # --- Shared-patient edges ---------------------------------------------------------
    keep, ext = [], []
    with zipfile.ZipFile(RAW / "pspp2015_30.zip") as z:
        name = z.namelist()[0]   # headerless CMS text file: npi1,npi2,pair,bene,sameday
        for i, ch in enumerate(pd.read_csv(z.open(name), header=None,
                                           names=["npi1", "npi2", "paircount", "benecount", "samedaycount"],
                                           dtype={"npi1": str, "npi2": str}, chunksize=4_000_000)):
            a, b = ch["npi1"].isin(npis), ch["npi2"].isin(npis)
            keep.append(ch[a & b])
            # partners outside the region (counts toward "external reach")
            ext.append(pd.concat([ch.loc[a & ~b, "npi1"], ch.loc[b & ~a, "npi2"]]))
            print(f"  chunk {i}: kept {int((a & b).sum())}")
    e = pd.concat(keep, ignore_index=True)
    # The CMS file is directional (npi1 saw the patient first). Collapse to undirected edges.
    u = np.where(e["npi1"] < e["npi2"], e["npi1"], e["npi2"])
    v = np.where(e["npi1"] < e["npi2"], e["npi2"], e["npi1"])
    e = e.assign(u=u, v=v).groupby(["u", "v"], as_index=False).agg(
        paircount=("paircount", "sum"), benecount=("benecount", "max"), samedaycount=("samedaycount", "sum"))
    e = e[e["u"] != e["v"]]
    e.to_parquet(PROC / "edges.parquet", index=False)
    pd.concat(ext).value_counts().rename("external_partners").rename_axis("npi").reset_index() \
        .to_parquet(PROC / "external_degree.parquet", index=False)
    print(f"Edges within HRR: {len(e)}")


if __name__ == "__main__":
    main()

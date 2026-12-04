# Keystone

**Find the clinicians a referral network depends on, predict which of them are likely to leave, and simulate what breaks if they do.**

Daentra Healthcare Data Hackathon · Track 2: Provider networks and access (Problem 4: compare changes to a provider network)

---

## Memo

### User and decision
**Users:** a hospital's **physician recruitment** and **strategy / network development** teams.
**Decision:** where to put succession planning, recruitment dollars and retention conversations *before* a departure happens. The question is "which clinicians would leave holes in how our primary-care doctors reach specialists, and how likely is each one to leave?"

Headcount doesn't answer this. A region can lose 600 clinicians and barely notice, or lose 10 and cut dozens of primary-care doctors off from a specialty. Keystone ranks clinicians by **fragility = P(exit) × load carried in the shared-patient network**, and lets the team test "what if" scenarios.

### What we built
1. **A shared-patient network** for one metro area (the **Madison, WI Hospital Referral Region**, 190 ZIP codes): 4,513 clinicians who billed Medicare there in 2015, linked by 31,674 ties. A tie means the pair shared ≥11 Medicare patients within 30 days of each other in 2015.
2. **Network measures** for every clinician (NetworkX): degree, weighted degree (shared-patient volume), PageRank, sampled betweenness, clustering, Louvain care communities, and bridge-ness. Bridge-ness is the number of other communities a clinician ties into, plus a participation coefficient.
3. **An exit-prediction model** (LightGBM) for whether a clinician stopped billing Medicare **anywhere in the US** by 2018. It uses only information available in 2015: career stage, practice structure, volume trend, patient panel and network position. It's compared against an **age-only logistic regression baseline** on a held-out 30% split, and explained with SHAP.
4. **A removal simulator** that deletes clinicians from the graph and reports:
   - PCP→specialist ties and shared patients lost, by specialty
   - how many primary-care clinicians are left with **no** tie into a specialty they used to reach
   - fragmentation of the network
5. **A Streamlit app** for non-technical users: a start page, a clickable network map with doctor cards, a ranked at-risk list, a what-if simulator (preloaded with the top-10 scenario and a random-loss comparison), and a "Did it work?" backtest page.

### Results (held-out test set: 1,193 clinicians, 10.8% exit rate)

| Model | ROC AUC | PR AUC | Precision@25 | Precision@50 | Precision@100 |
|---|---|---|---|---|---|
| Age-only logistic (baseline) | 0.66 | 0.22 | 0.36 | 0.38 | 0.33 |
| LightGBM, no network features | 0.75 | 0.34 | 0.60 | 0.56 | 0.42 |
| **LightGBM full (Keystone)** | **0.77** | **0.35** | **0.68** | 0.54 | 0.41 |

- **AUC gain over baseline:** +0.11, 95% bootstrap CI [+0.05, +0.16]. 5-fold CV AUC: 0.65 ± 0.04 (baseline) vs **0.75 ± 0.02** (Keystone).
- **Network features add a small, consistent lift** on top of the non-network model (+0.02 AUC, best precision@25). Most of the predictive power comes from career stage, specialty, patient-panel risk and the **2013→2015 volume trend**: clinicians winding down see fewer patients before they stop.
- **Backtest:** of the 50 most fragile clinicians (excluding hospital-based service specialties), 12 actually stopped billing Medicare by 2018: 24%, versus an 11% base rate (2.1×).
- **Targeted vs. random loss:** removing the **10 most fragile** clinicians cuts **51** PCP→specialty connections. Removing 10 random clinicians from the same pool cuts **~3.5–3.9** on average, depending on the random draws (≈13–14×).
- **Replaying history:** the 621 clinicians who actually left by 2018 took 12% of the region's shared-patient ties with them, but cut only 77 PCP→specialty connections. Most were weakly connected, so *who* leaves matters far more than *how many*.

### External validation: train on Madison, test on Salt Lake City
To check that Keystone isn't tuned to one city, we trained on **all of Madison** and scored the **Salt Lake City HRR** (HRR 423: 4,936 clinicians, 11.4% exit rate) with **no retraining**. It's a different market: one dominant system (Intermountain), with a referral region spanning Utah, Idaho, Wyoming and Nevada. Network features were converted to within-region percentiles so they're comparable across regions of different size.

| Model (trained on Madison, tested on SLC) | ROC AUC | PR AUC | Precision@25 | Precision@50 | Precision@100 |
|---|---|---|---|---|---|
| Age-only logistic (baseline) | 0.66 | 0.20 | 0.32 | 0.32 | 0.36 |
| LightGBM, no network features | 0.73 | 0.27 | 0.52 | 0.52 | 0.47 |
| **LightGBM full (Keystone)** | **0.74** | **0.28** | **0.60** | **0.58** | **0.48** |

- **AUC gain over age-only in the new city:** +0.08, 95% bootstrap CI [+0.05, +0.10].
- **Small cost of switching cities:** a model trained on SLC itself scores 0.78, so the transfer loses about 0.04 AUC.
- **Fragility backtest in SLC:** 12 of the 50 most fragile clinicians left by 2018 (24% vs 12% base rate, 2×). Same result as in Madison.
- **Network features help more after transfer:** precision@25 rises from 0.52 to 0.60 when they're added.

Reproduce: `KEYSTONE_HRR=423 python keystone/run_pipeline.py`, then `python keystone/pipeline/s04_transfer.py --train 449 --test 423`.

### Data sources and years
| Source | Years | Used for |
|---|---|---|
| CMS Physician Shared Patient Patterns, via [NBER](https://www.nber.org/research/data/physician-shared-patient-patterns-data) | 2015, 30-day window | Network edges (observed) |
| [Medicare Physician & Other Practitioners: by Provider](https://data.cms.gov/provider-summary-by-type-of-service/medicare-physician-other-practitioners) | 2013, 2015, 2018, 2024 | Cohort, specialty, location, volume, panel mix (2013/2015); exit labels (2018, 2024) |
| CMS Physician Compare / Doctors & Clinicians national file, **December 2015 snapshot** ([NBER archive](https://data.nber.org/compare/physician/)) | 2015 | Graduation year, gender, group practice size, hospital affiliations |
| [NPPES](https://download.cms.gov/nppes/NPI_Files.html) deactivated-NPI report | Nov 2026 | Sanity check of exit label only (not a feature) |
| [Dartmouth Atlas](https://data.dartmouthatlas.org/) ZIP→HSA→HRR crosswalk | 2015 | Defining the metro area (HRR 449, Madison WI) |

Everything is **observed** public administrative data. Nothing is synthetic. **Estimated** quantities: P(exit), fragility, and simulated removals, which are counterfactuals on the 2015 graph.

### Guardrails against leakage (what we got right that's easy to get wrong)
- **Graduation year comes from the 2015 snapshot, not today's Doctors & Clinicians file.** Today's file only lists clinicians who are still active, so grad year would be missing for exactly the people who left. The model would then "predict" exit from missingness. For the same reason we don't use fields from the current NPPES file, because deactivated records are blanked.
- All features are measured in 2015 or earlier. Labels come from 2018 and 2024.
- Exit is checked **nationally**, so moving to another state isn't counted as exit.
- The cohort requires ≥30 Medicare patients in 2015, because CMS suppresses small cells and low-volume clinicians would look like false exits.
- Risk-table scores are **out-of-fold**: no clinician is scored by a model trained on their own outcome.

### Limits
- **Shared patients ≠ confirmed referrals.** A tie means two clinicians billed for the same Medicare patients within 30 days. It doesn't show who referred whom or why ([CMS methodology](https://downloads.cms.gov/foia/physician_shared_patient_patterns_technical_requirements.pdf)). Hospital-based services (radiology, anesthesia, pathology, ED) look central for this reason, so the app hides them by default.
- **Medicare fee-for-service only.** Medicare Advantage, commercial and Medicaid patients are invisible, and pediatrics and obstetrics are largely missing.
- **The graph is from 2015.** CMS stopped publishing this file after 2015, so today's network differs. The method transfers to current data (affiliation files, claims a hospital already holds). The 2015 numbers are a validated historical demonstration, not a 2026 forecast.
- **Exit from Medicare billing ≠ certain retirement.** It also covers leaving Medicare, moving into a non-billing or salaried role, billing under a facility, or death. Only 5% of 2015→2018 exits show an NPPES deactivation.
- **No appointment or capacity data.** A lost tie doesn't mean patients go unserved, because remaining clinicians may absorb them.
- **Two regions.** The app shows Madison; Salt Lake City is used for external validation. Other regions are one environment variable away (`KEYSTONE_HRR`), but results aren't reported for them.

---

## Run it

```bash
pip install -r requirements.txt
python -m streamlit run keystone/app.py  # uses the processed data committed in data/processed/
```

To rebuild from raw public data (~2.5 GB download, ~5 min of processing):

```bash
python keystone/download_data.py
python keystone/run_pipeline.py          # extract -> graph -> model
```

To run another region, set `KEYSTONE_HRR=<HRR number>` (HRR numbers are in the Dartmouth crosswalk). Output goes to `data/processed_hrr<NUM>/`, so Madison's results are never overwritten.

### Web app (React, GitHub Pages)
`web/` is a static React + TypeScript site (Vite, Tailwind, Sigma.js) with two views, showing the **Salt Lake City** region (the Streamlit app shows Madison). **Network** is one workspace: a live map plus a side panel where you mark doctors as leaving and watch which relationships break. **Evidence** is a short report on how well the predictions held up. The what-if simulator runs in the browser using a TypeScript port of `netlib.simulate_removal`, which gives identical results to the Python version. No server is needed.

```bash
KEYSTONE_HRR=423 python keystone/export_web.py   # Salt Lake City results -> web/public/data/*.json (no doctor names)
cd web && npm install && npm run dev
```

**Deploy:** push to GitHub, then go to repo **Settings → Pages → Source: GitHub Actions**. `.github/workflows/deploy-pages.yml` builds `web/` and publishes it on every push to `main`. Routes use `#/…`, and asset paths are relative, so the site works under any repo name.

**Privacy:** every file on a static site is publicly downloadable, so the export contains NPIs and specialties but no names.

## Repo layout
```
keystone/
  config.py            region + paths (KEYSTONE_HRR selects the region)
  download_data.py     fetch all raw public files
  run_pipeline.py      runs steps 1-3
  pipeline/s01_extract.py   filter national files to the HRR, join on NPI, build edge list
  pipeline/s02_graph.py     centrality, Louvain communities, bridge-ness, layout
  pipeline/s03_model.py     LightGBM vs age-only baseline, SHAP, out-of-fold scores, fragility
  pipeline/s04_transfer.py  train on one region, test on another (external validation)
  netlib.py            graph construction + removal simulator
  export_web.py        JSON export + group-aware map layout for the web app
  app.py               Streamlit app
web/                   React app for GitHub Pages (src/, public/data/)
data/processed/        small derived files (~2 MB)
.github/workflows/     GitHub Pages deploy
```

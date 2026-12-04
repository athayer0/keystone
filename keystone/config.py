"""Shared configuration for the Keystone pipeline and app.

The region defaults to Madison, WI. Run any step for another Hospital Referral Region with
the KEYSTONE_HRR environment variable, e.g.  KEYSTONE_HRR=423 python keystone/run_pipeline.py
Other regions write to data/processed_hrr<NUM>/ so the Madison outputs are never overwritten.
"""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"

# Hospital Referral Regions (Dartmouth Atlas 2015 ZIP->HSA->HRR crosswalk)
REGIONS = {449: "Madison, WI", 423: "Salt Lake City, UT"}
DEFAULT_HRR = 449

HRR_NUM = int(os.environ.get("KEYSTONE_HRR", DEFAULT_HRR))
HRR_NAME = REGIONS.get(HRR_NUM, f"HRR {HRR_NUM}")


def proc_dir(hrr: int) -> Path:
    return ROOT / "data" / ("processed" if hrr == DEFAULT_HRR else f"processed_hrr{hrr}")


PROC = proc_dir(HRR_NUM)
PROC.mkdir(parents=True, exist_ok=True)

# Minimum 2015 Medicare beneficiaries for a clinician to enter the prediction cohort.
# Low-volume providers fall under CMS small-cell suppression and look like false "exits".
MIN_BENES_2015 = 30

SEED = 42

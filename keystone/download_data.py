"""Download every raw public file Keystone uses into data/raw/ (~2.5 GB total)."""
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from config import RAW  # noqa: E402

RAW.mkdir(parents=True, exist_ok=True)
FILES = {
    # NBER mirror of CMS Physician Shared Patient Patterns, 2015, 30-day window (headerless text in zip)
    "pspp2015_30.zip": "https://data.nber.org/physician-shared-patient-patterns/2015/pspp2015_30.zip",
    # Medicare Physician & Other Practitioners - by Provider
    "mup_2013.csv": "https://data.cms.gov/sites/default/files/2025-11/4fe919a0-94d4-4681-b076-4106f3766eef/MUP_PHY_R25_P05_V20_D13_Prov.csv",
    "mup_2015.csv": "https://data.cms.gov/sites/default/files/2025-11/efb7e2f9-b903-4f54-b57f-742f436c316f/MUP_PHY_R25_P05_V20_D15_Prov.csv",
    "mup_2018.csv": "https://data.cms.gov/sites/default/files/2025-11/57ea60f2-ef4b-46f2-8778-c7a50fab1737/MUP_PHY_R25_P07_V20_D18_Prov.csv",
    "mup_2024.csv": "https://data.cms.gov/sites/default/files/2026-05/7323ba02-52e7-4a86-b2ce-ad210c25d9aa/MUP_PHY_R26_P05_V10_D24_Prov.csv",
    # CMS Physician Compare (now "Doctors & Clinicians") national file, December 2015 snapshot archived by NBER
    "pc_2015_12.zip": "https://data.nber.org/compare/physician/2015/12/application%252Fzip%253B%2520charset%253Dbinary",
    # NPPES deactivated-NPI report (used only to sanity-check the exit label)
    "nppes_deact.zip": "https://download.cms.gov/nppes/NPPES_Deactivated_NPI_Report_110926_V2.zip",
    # Dartmouth Atlas ZIP -> HSA -> HRR crosswalk, 2015
    "ZipHsaHrr15.xls": "https://data.dartmouthatlas.org/downloads/geography/ZipHsaHrr15.xls",
}

if __name__ == "__main__":
    for name, url in FILES.items():
        dest = RAW / name
        if dest.exists() and dest.stat().st_size > 1000:
            print(f"have {name}")
            continue
        print(f"downloading {name} ...", flush=True)
        urllib.request.urlretrieve(url, dest)
    print("done")

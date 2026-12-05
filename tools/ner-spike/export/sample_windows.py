"""Write made-up sample windows for parity and bench runs, until the harness writes the real ones.

    uv run python -m export.sample_windows [out.jsonl]

Every name, address and number here is invented. Default output:
~/redactorator-data/phase-6/runs/windows-sample/sample.jsonl (same line format as the harness's
windows: doc, page, window, text).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from export.gliner_onnx import DATA

ROWS = [
    "EMP001 | Priya Venkataraman | Senior Accountant | 85,000.00 | 6,800.00 | 78,200.00",
    "EMP002 | Marcus J. Whitfield | Payroll Clerk | 42,500.00 | 3,100.00 | 39,400.00",
    "EMP003 | Anjali Deshmukh | Audit Associate | 51,000.00 | 4,050.00 | 46,950.00",
    "EMP004 | Daniel O'Connell | Tax Manager | 97,250.00 | 8,900.00 | 88,350.00",
]
WINDOWS = [
    "Name of the employee: Rohan Mehta",
    "Employee's name, address, and ZIP code\nLaura K. Brennan\n4417 Cedar Hollow Rd Apt 3\nMadison, WI 53711",
    "Employer's name, address, and ZIP code\nNorthbridge Logistics Inc\n900 Harbor Blvd\nOakland, CA 94607",
    "PAN of the deductee\nAKZPR4821K\nName and address of the deductee\nSuresh Babu Iyer\nNo. 12, 3rd Cross, Indiranagar\nBengaluru, Karnataka 560038",
    "Flat 702, Sai Krupa Heights, Plot 44, Sector 17, Vashi, Navi Mumbai, Maharashtra 400703",
    "Date of birth\n14/08/1986\nFather's name\nHarish Chandra Gupta",
    "\n".join(ROWS),
    "\n".join(ROWS[:2]),
    "Dear Mr. Okafor,\nThank you for choosing Hale & Pruitt CPAs to prepare your 2025 federal and state returns. "
    "This letter confirms the services we will provide to you and your spouse, Adaeze Okafor, at 27 Willow Lane, "
    "Princeton, NJ 08540. Please send your W-2 forms from Meridian Health Partners and any 1099 forms to our office "
    "at 310 Nassau Street, Suite 4, Princeton, NJ 08542 by February 15.\nSincerely,\nGregory Hale, CPA",
    "UPI/DR/412398765432/KAVITA SHAR/HDFC/kavita.s@okhdfc\nNEFT CR-SBIN0004521-RAMESH KUMAR PATIL-SALARY NOV\n"
    "IMPS/P2A/309871234567/Anil Joshi/ICICI",
    "Received with thanks from Mr. Vikram Singh Rathore a sum of Rs. 18,000 towards rent for the month of October "
    "for the premises at House No. 56, Gali No. 4, Shastri Nagar, Jaipur, Rajasthan 302016. Landlord: Meena Kumari "
    "Agarwal, PAN BQWPA7712M.",
    "Client intake\nFirst name: Tomas\nLast name: Alvarez-Reyes\nPhone: (512) 555-0187\nEmail: t.alvarez@example.com\n"
    "Street: 1803 Barton Springs Rd\nCity: Austin\nState: TX\nZIP: 78704",
    "GSTIN 27AAJCS4471B1Z8\nLegal name of business: Shreeji Agro Exports Private Limited\nAddress of principal place "
    "of business: Gat No. 211, Pune Nashik Highway, Chakan, Pune, Maharashtra 410501",
    "Signature of the person responsible for deduction of tax\nFull name: Lakshmi Narayanan Subramaniam\nDesignation: "
    "Director, Coastal Shipping Agencies Pvt Ltd\nPlace: Chennai\nDate: 31/05/2026",
    "Total",
    ("Partner's name, address, city, state, and ZIP code\nEleanor V. Castellano\n2290 Ridgecrest Drive\nBoulder, CO 80305\n"
     "Partnership's name: Front Range Dental Group LLP\n1450 Pearl Street, Boulder, CO 80302\n") * 3,
]


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else DATA / "runs" / "windows-sample" / "sample.jsonl"
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w") as f:
        for i, text in enumerate(WINDOWS):
            f.write(json.dumps({"doc": "sample", "page": 0, "window": i, "text": text}) + "\n")
    print(out, len(WINDOWS), "windows")


if __name__ == "__main__":
    main()

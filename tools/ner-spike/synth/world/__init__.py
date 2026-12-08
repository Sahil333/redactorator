"""The made-up world every document generator draws from. See README.md."""

from .addresses import INAddress, USAddress, in_address, us_address
from .checks import check
from .ids import (
    GST_STATE_CODES, TAN_CITIES, Ident, Value, aadhaar, ein, email, gstin, ifsc, in_account, in_phone, itin, pan, pan_for, ptin,
    routing, ssn, tan, uan, upi, us_account, us_phone,
)  # fmt: skip
from .orgs import Org, bank, in_business, in_ca_firm, in_huf, in_proprietorship, organisation, public_body, us_business, us_firm
from .people import IN_ORIGINS, US_ORIGINS, Person, child_of, huf_name, in_person, origin_cycle, person, spouse_of, spread, us_person
from .values import (
    REF_ROLES, amount, card, date, designation, gender_word, money, nationality, period, ref, relationship, status, tax_year, when,
)  # fmt: skip

ORIGINS = US_ORIGINS + IN_ORIGINS
from .ids import IN_DL_STATES, US_DL_STATES, in_driving_licence, in_passport, us_drivers_license, us_passport

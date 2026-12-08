"""Our kinds: what a model's label can be scored as, and which plants each one counts for.

An adapter maps each kind to the model's labels for it (`Adapter.labels`). A model row of a kind
is true when it overlaps a plant that kind counts for. A plant type may be counted by more than
one kind (a UAN is an identifier and also an account id); a kind may count for many plant types
(a tax id label is right on an SSN, an EIN or a PAN). The tables print this mapping.

Plant types are the ground-truth schema's types and the side kinds of `synth/common.py`.
"""

from __future__ import annotations

# Identifier types the app's pattern packs already find: engine/detect/README.md, "The packs"
# (universal, us, uk, in, ca, au, finance, legal, medical). Read on 5 December 2026.
PATTERN_PACKS = frozenset(
    """payment-card iban email phone date-of-birth
    us-ssn us-itin us-ein us-ptin us-routing-number us-bank-account us-passport us-drivers-license us-npi us-dea-number us-mbi
    uk-nino uk-nhs-number uk-utr uk-vat-number uk-driving-licence uk-passport uk-sort-code-account uk-vehicle-registration
    in-aadhaar in-aadhaar-vid in-pan in-gstin in-voter-id in-passport in-driving-licence in-vehicle-registration in-bank-account
    in-ifsc in-upi-id in-tan in-uan in-abha-number
    ca-sin ca-business-number ca-bc-phn ca-bank-account ca-passport ca-drivers-licence
    au-tfn au-abn au-acn au-medicare-number au-bank-account au-passport au-drivers-licence
    bic lei isin cusip crypto-wallet-address us-court-case-number ip-address url mac-address imei
    us-provider-tax-id health-insurance-member-id insurance-claim-number prescription-number""".split()
)

GOVERNMENT_IDS = """government-id us-ssn us-itin us-ein us-ptin us-npi us-mbi us-dea-number us-provider-tax-id
    uk-nino uk-nhs-number uk-utr uk-vat-number in-aadhaar in-aadhaar-vid in-pan in-tan in-gstin in-voter-id in-uan
    in-abha-number ca-sin ca-business-number ca-bc-phn au-tfn au-abn au-acn au-medicare-number lei""".split()

RELATIVE_ROLES = frozenset({"father", "mother", "spouse", "husband", "wife", "guardian", "relative"})

# kind -> (plant types it counts for, the roles it is limited to or None)
KINDS: dict[str, tuple[frozenset[str], frozenset[str] | None]] = {
    "person": (frozenset({"person"}), None),
    "relative-name": (frozenset({"person"}), RELATIVE_ROLES),
    "address": (frozenset({"address"}), None),
    "date-of-birth": (frozenset({"date-of-birth"}), None),
    "date": (frozenset({"date"}), None),
    "email": (frozenset({"email"}), None),
    "phone": (frozenset({"phone"}), None),
    "government-or-tax-id": (frozenset(GOVERNMENT_IDS), None),
    # Follow-up round: the owner's identifier groups as kinds of their own (same meaning as above).
    "tax-id": (frozenset(GOVERNMENT_IDS), None),
    "government-id": (frozenset(GOVERNMENT_IDS), None),
    "iban": (frozenset({"iban"}), None),
    # The label map of D65 (9 December 2026): bank account takes iban and routing_number too.
    "financial-account": (frozenset({"financial-account", "us-bank-account", "in-bank-account", "ca-bank-account", "au-bank-account", "uk-sort-code-account", "iban", "us-routing-number", "in-ifsc", "bic"}), None),
    "passport": (frozenset({"us-passport", "uk-passport", "in-passport", "ca-passport", "au-passport"}), None),
    "licence": (frozenset({"us-drivers-license", "uk-driving-licence", "in-driving-licence", "ca-drivers-licence", "au-drivers-licence"}), None),
    "bank-account": (frozenset({"financial-account", "us-bank-account", "in-bank-account", "ca-bank-account", "au-bank-account", "uk-sort-code-account", "iban"}), None),
    "bank-routing": (frozenset({"us-routing-number", "in-ifsc", "bic"}), None),
    "payment-card": (frozenset({"payment-card"}), None),
    "account-id": (frozenset({"in-upi-id", "in-uan", "reference-number", "health-insurance-member-id", "insurance-claim-number", "credential"}), None),
    "ip-address": (frozenset({"ip-address"}), None),
    "credential": (frozenset({"credential"}), None),
    "organisation": (frozenset({"organisation"}), None),
    "designation": (frozenset({"designation"}), None),
    "amount": (frozenset({"amount"}), None),
    "gender": (frozenset({"gender"}), None),
    "nationality": (frozenset({"nationality"}), None),
    "status": (frozenset({"status"}), None),
    "relationship": (frozenset({"relationship"}), None),
    "reference-number": (frozenset({"reference-number"}), None),
}

HEADLINE = ("person", "address", "date-of-birth", "organisation")
# The kinds the owner decided to show (8 December 2026); every other label is asked but makes no row.
IDENTIFIER_GROUPS = ("bank-account", "tax-id", "government-id", "passport", "licence")
SHOWN = ("person", "address", "organisation", *IDENTIFIER_GROUPS)


def counts_for(kind: str, plant: dict) -> bool:
    types, roles = KINDS[kind]
    return plant["type"] in types and (roles is None or plant.get("role") in roles)

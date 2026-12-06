"""The PAN application on the official page: Form 49A (1962 rules), Form 93 (its
2026 form for individuals) and Form 94 (for companies and other entities). The
blank is chosen from the doc id: in-pan-49a-NN, in-pan-93-NN, in-pan-94-NN.

Pages kept: form-49A-rules-1962.pdf pages 1-2 (the form; pages 3-8 are
instructions and annexures). form-no-93.pdf pages 1-3 (the form with its
declaration and notes; page 4, the rest of the notes, is dropped).
form-no-94.pdf pages 1-3 (all of it: page 3 holds the signature lines).
"""

from __future__ import annotations

import datetime

import pymupdf

from .. import world as W
from ..common import Doc, rng_for, save_pdf
from ..flatform import label_rect, open_blank
from .kit import FONTS, Writer, cells, copy_number, fresh_copy, leader_near, new_doc, origins_for

ORDER = ["49a-01", "49a-02", "93-01", "93-02", "93-03", "94-01", "94-02", "94-03"]


def kind_of(doc_id: str) -> str:
    tail = doc_id.removeprefix("in-pan-")
    return "pan-application" if tail in ("49a-01", "49a-02", "93-01", "94-01") else ("form93" if tail.startswith("93") else "form94")


def make(doc_id: str, seed: int) -> Doc:
    tail = doc_id.removeprefix("in-pan-")
    position = ORDER.index(tail)
    rng = rng_for(seed, doc_id)
    origins = origins_for(seed, "pan", len(ORDER), 3)[position]
    font = FONTS[position % 3]
    copy = copy_number(doc_id)
    if tail.startswith("49a"):
        return form49a(doc_id, seed, rng, origins, font, copy)
    if tail.startswith("93"):
        return form93(doc_id, seed, rng, origins, font, copy)
    return form94(doc_id, seed, rng, origins, font, copy)


def address_fitting(rng, limit: int, **kw) -> W.INAddress:
    """An address whose every field fits a row of `limit` boxes."""
    for _ in range(200):
        address = W.in_address(rng, **kw)
        if all(len(value) <= limit for value in address.fields().values()):
            return address
    raise RuntimeError("no address fits the boxes")


def fits(text: str, width: float, font: str, size: float) -> bool:
    return pymupdf.get_text_length(text, fontname=font, fontsize=size) <= width


def tick(w: Writer, box_x0: float, box_y1: float) -> None:
    w.text("X", box_x0 + 3.6, box_y1 - 3.4, 8, size=9)


# ------------------------------------------------------------------ Form 49A


def form49a(doc_id: str, seed: int, rng, origins: list[str], font: str, copy: int) -> Doc:
    blank = "form-49A-rules-1962.pdf"
    doc = new_doc(doc_id, kind_of(doc_id), blank, seed, f"Form 49A, block capitals, {font}")
    document = fresh_copy(blank, [0, 1])
    applicant = W.in_person(rng, origin=origins[0], age=(19, 70))
    while max(len(applicant.first), len(applicant.middle), len(applicant.last), len(applicant.upper)) > 25:
        applicant = W.in_person(rng, origin=origins[0], age=(19, 70))
    mother = W.in_person(rng, origin=origins[0], gender="f", age=(applicant.age + 20, applicant.age + 40))
    father_words = applicant.father.upper().split()
    home = address_fitting(rng, 25, origin=origins[0])
    employer = W.in_business(rng)
    while len(employer.name) > 25:
        employer = W.in_business(rng)
    office = address_fitting(rng, 25)
    with_mother = copy == 1

    page = document[0]
    w = Writer(doc, page, 0, font, True)

    def row(label: str, nth: int = 0) -> tuple[list[float], float]:
        rect = label_rect(page, label, nth)
        return cells(page, (rect.y0 + rect.y1) / 2, 180), rect.y1 - 3.2

    def name_rows(person, parts: dict[str, str], nth: int, role: str, link: str, origin: str) -> None:
        for label, value in (("Last Name / Surname", parts["last"]), ("First Name", parts["first"]), ("Middle Name", parts["middle"])):
            if value:
                xs, baseline = row(label, nth)
                w.boxes("person", value.upper(), f"{role}-{label.split()[0].lower()}", link, xs, baseline, origin=origin, role=role)

    titles = sorted((r for r in boxes_small(page) if 205 < r.y0 < 226 and r.x0 > 150), key=lambda r: r.x0)
    tick(w, titles[0 if applicant.gender == "m" else 1].x0, titles[0].y1)
    name_rows(applicant, {"last": applicant.last, "first": applicant.first, "middle": applicant.middle}, 0, "applicant", "person:1", applicant.origin)
    card = applicant.upper if len(applicant.upper) <= 37 else applicant.initials_form.upper()
    rect = label_rect(page, "Abbreviations of the above name")
    w.boxes("person", card, "name-on-card", "person:1", cells(page, rect.y1 + 9, 30), rect.y1 + 13, origin=applicant.origin, role="applicant")
    other = sorted((r for r in boxes_small(page) if 320 < r.y0 < 338), key=lambda r: r.x0)
    tick(w, other[1].x0, other[1].y1)  # "No": known by no other name
    genders = sorted((r for r in boxes_small(page) if 410 < r.y0 < 427), key=lambda r: r.x0)
    tick(w, genders[0 if applicant.gender == "m" else 1].x0, genders[0].y1)
    dob = label_rect(page, "Day")
    w.boxes("date-of-birth", applicant.dob.strftime("%d %m %Y"), "date-of-birth", "dob:1", cells(page, dob.y1 + 7, 40, 200), dob.y1 + 11.5)
    single = sorted((r for r in boxes_small(page) if 495 < r.y0 < 512), key=lambda r: r.x0)
    tick(w, single[1].x0, single[1].y1)  # "No": not a single parent
    father = {"last": father_words[-1], "first": father_words[0], "middle": " ".join(father_words[1:-1])}
    if len(father_words) == 1:
        father = {"last": "", "first": father_words[0], "middle": ""}
    name_rows(None, father, 2, "father", "person:2", applicant.origin)
    if with_mother:
        name_rows(mother, {"last": mother.last, "first": mother.first, "middle": mother.middle}, 3, "mother", "person:3", mother.origin)
    printed = sorted((r for r in boxes_small(page) if 645 < r.y0 < 662), key=lambda r: r.x0)
    tick(w, printed[0].x0, printed[0].y1)  # father's name on the card
    address_rows(w, page, home, 0, "address:1")
    state = label_rect(page, "State / Union Territory")
    baseline = state.y1 + 11.8
    w.put("address", home.state.upper(), "address-state", "address:1", 48, baseline, 190, size=9, role="part:state")
    w.boxes("address", home.pin, "address-pin", "address:1", cells(page, baseline - 4, 240, 345)[:6], baseline, role="part:pin")
    w.put("address", "INDIA", "address-country", "address:1", 347, baseline, 165, size=9, role="part:country")

    page = document[1]
    w = Writer(doc, page, 1, font, True)
    rect = label_rect(page, "Name of office")
    w.boxes("organisation", employer.name.upper(), "office-name", "org:1", cells(page, (rect.y0 + rect.y1) / 2, 180), rect.y1 - 3.2, org_kind="employer-or-client")
    address_rows(w, page, office, 0, "address:2")
    state = label_rect(page, "State / Union Territory")
    baseline = state.y1 + 12.6
    w.put("address", office.state.upper(), "office-state", "address:2", 51, baseline, 190, size=9, role="part:state")
    w.boxes("address", office.pin, "office-pin", "address:2", cells(page, baseline - 4, 240, 350)[:6], baseline, role="part:pin")
    w.put("address", "INDIA", "office-country", "address:2", 350, baseline, 170, size=9, role="part:country")
    communication = sorted((r for r in boxes_small(page) if 140 < r.y0 < 160), key=lambda r: r.x0)
    tick(w, communication[0].x0, communication[0].y1)  # residence
    numbers = cells(page, 190, 80, 450)
    baseline = 194.2
    w.text("9", numbers[0] - 2.5, baseline, 6, size=9)  # the country code, 91, is not made up
    w.text("1", numbers[1] - 2.5, baseline, 6, size=9)
    mobile = W.in_phone(rng).form("plain")
    w.boxes("phone", mobile, "mobile", "phone:1", [x for x in numbers if x > 257][:10], baseline)
    email = [r for r in wide_boxes(page) if 198 < r.y0 < 202][0]
    w.put("email", W.email(rng, person=applicant).value.upper(), "email", "email:1", email.x0 + 4, email.y1 - 3.4, email.width - 8, size=9)
    status = sorted((r for r in boxes_small(page) if 244 < r.y0 < 262), key=lambda r: r.x0)
    tick(w, status[0].x0, status[0].y1)  # Individual
    aadhaar_label = label_rect(page, "Please mention your AADHAAR number")
    w.boxes("in-aadhaar", W.aadhaar(rng).form("plain"), "aadhaar", "aadhaar:1", cells(page, (aadhaar_label.y0 + aadhaar_label.y1) / 2, 225, 410), aadhaar_label.y1 - 2.5)
    as_aadhaar = label_rect(page, "Name as per AADHAAR")
    w.boxes("person", applicant.upper, "name-as-per-aadhaar", "person:1", cells(page, as_aadhaar.y1 + 8, 190), as_aadhaar.y1 + 12, origin=applicant.origin, role="applicant")
    income = sorted((r for r in boxes_small(page) if 426 < r.y0 < 444), key=lambda r: r.x0)
    tick(w, income[0].x0, income[0].y1)  # salary
    proofs = sorted((r for r in wide_boxes(page) if 695 < r.y0 < 726), key=lambda r: (round(r.y0), r.x0))
    for box, text in zip(proofs, ("AADHAAR CARD", "AADHAAR CARD", "PASSPORT")):
        w.text(text, box.x0 + 3, box.y1 - 2.6, box.width - 6, size=8)
    declaration = sorted((r for r in wide_boxes(page) if 745 < r.y0 < 762), key=lambda r: r.x0)
    w.put("person", applicant.titled.upper(), "declaration-name", "person:1", declaration[0].x0 + 3, declaration[0].y1 - 2.6, declaration[0].width - 6, size=8.5, origin=applicant.origin, role="applicant")
    w.put("designation", "SELF", "declaration-capacity", "designation:1", declaration[1].x0 + 3, declaration[1].y1 - 2.6, declaration[1].width - 6, size=8.5, role="capacity")
    place = [r for r in wide_boxes(page) if 775 < r.y0 < 780][0]
    w.put("address", home.town.upper(), "place", "address:1", place.x0 + 3, place.y1 - 3.2, place.width - 6, size=9, role="part:place")
    signed = datetime.date(2026, rng.randint(4, 11), rng.randint(1, 28))
    w.boxes("date", signed.strftime("%d%m%Y"), "signed-on", "date:signed", cells(page, 809, 90, 205), 813.4, role="application")
    save_pdf(document, doc.pdf_path)
    return doc


def address_rows(w: Writer, page, address, nth: int, link: str) -> None:
    labels = (("flat", "Flat / Room / Door / Block No."), ("premises", "Name of Premises / Building / Village"), ("road", "Road / Street / Lane/Post Office"),
              ("area", "Area / Locality / Taluka/ Sub- Division"), ("town", "Town / City / District"))  # fmt: skip
    for part, label in labels:
        value = address.fields()[part]
        if value:
            rect = label_rect(page, label, nth)
            w.boxes("address", value.upper(), f"address-{part}", link, cells(page, (rect.y0 + rect.y1) / 2, 180), rect.y1 - 3.2, role=f"part:{part}")


def boxes_small(page) -> list[pymupdf.Rect]:
    """Tick boxes: small squares drawn as rectangles."""
    out = []
    for drawing in page.get_drawings():
        for item in drawing["items"]:
            if item[0] in ("re", "qu"):
                rect = item[1] if item[0] == "re" else item[1].rect
                if 10 < rect.width < 16 and 10 < rect.height < 16:
                    out.append(pymupdf.Rect(rect))
    return out


def wide_boxes(page) -> list[pymupdf.Rect]:
    out = []
    for drawing in page.get_drawings():
        for item in drawing["items"]:
            if item[0] in ("re", "qu"):
                rect = item[1] if item[0] == "re" else item[1].rect
                if rect.width > 30 and 5 < rect.height < 30:
                    out.append(pymupdf.Rect(rect))
    return out


# ------------------------------------------------------------- Forms 93, 94


class Rows:
    """Writes in the value column of Forms 93 and 94: after a label's italic note, or under it."""

    def __init__(self, w: Writer, right: float):
        self.w, self.page, self.right = w, w.page, right

    def after(self, type: str, value: str, slot: str, link: str, label: pymupdf.Rect, size: float = 8.5, **tags) -> str:
        return self.w.put(type, value, slot, link, label.x1 + 4, label.y1 - 2.6, self.right - label.x1 - 6, size=size, min_size=6, **tags)

    def at(self, type: str, value: str, slot: str, link: str, x: float, baseline: float, size: float = 8.5, **tags) -> str:
        return self.w.put(type, value, slot, link, x, baseline, self.right - x - 2, size=size, min_size=6, **tags)


def notes(page, text: str, clip=None) -> list[pymupdf.Rect]:
    return sorted(page.search_for(text, clip=clip), key=lambda r: (round(r.y0), r.x0))


def address_lines(w: Writer, value: str, slot: str, link: str, x: float, baseline: float, width: float, rows: int, leading: float = 11.5) -> str:
    """A whole address in one run: on one line if it fits at 7 pt, else wrapped at commas over `rows` lines."""
    if fits(value, width, w.font, 7) or rows == 1:
        return w.put("address", value, slot, link, x, baseline, width, size=8.5, min_size=6, role="full")
    lines: list[str] = []
    for chunk in value.split(", "):
        candidate = f"{lines[-1]}, {chunk}" if lines else chunk
        if lines and fits(candidate + ",", width, w.font, 7.5):
            lines[-1] = candidate
        else:
            if lines:
                lines[-1] += ","
            lines.append(chunk)
    if len(lines) > rows:
        raise RuntimeError(f"address needs {len(lines)} lines, room for {rows}")
    return w.lines("address", lines, slot, link, x, baseline, width, leading, size=7.5, min_size=6.5, role="full")


def form93(doc_id: str, seed: int, rng, origins: list[str], font: str, copy: int) -> Doc:
    blank = "form-no-93.pdf"
    upper = copy == 2
    minor = copy == 3
    doc = new_doc(doc_id, kind_of(doc_id), blank, seed, f"Form 93, {font}{', capitals' if upper else ''}{', minor with a representative' if minor else ''}")
    document = open_blank(blank, [0, 1, 2])
    case = (lambda s: s.upper()) if upper else (lambda s: s)
    if minor:
        parent = W.in_person(rng, origin=origins[0], age=(32, 48))
        applicant = W.child_of(rng, parent, age=(4, 15))
    else:
        applicant = W.in_person(rng, origin=origins[0], age=(19, 75))
        parent = None
    mother = parent if parent and parent.gender == "f" else W.in_person(rng, origin=origins[0], gender="f", age=(applicant.age + 20, applicant.age + 38))
    home = W.in_address(rng, length="long" if copy != 2 else None, origin=origins[0])
    office = W.in_address(rng)
    while not fits(office.one_line, 265, font, 6.5):
        office = W.in_address(rng)
    style = rng.choice(["in_slash", "in_dash"])

    page = document[0]
    w = Writer(doc, page, 0, font, upper)
    r = Rows(w, 502)
    name = case(applicant.titled if copy == 1 else applicant.full)
    r.after("person", name, "applicant-name", "person:1", notes(page, "(Refer Note 1 and 2)")[0], origin=applicant.origin, role="applicant")
    r.at("gender", case(W.gender_word(applicant)), "gender", "gender:1", 250, label_rect(page, "Gender").y1 - 2.6)
    r.after("date-of-birth", applicant.dob.strftime("%d/%m/%Y"), "date-of-birth", "dob:1", notes(page, "dd/mm/yyyy")[0])
    r.at("in-aadhaar", W.aadhaar(rng).form("spaced"), "aadhaar", "aadhaar:1", 167, label_rect(page, "Aadhaar Number").y1 - 2.6)
    note3 = notes(page, "(Refer Note 3)")
    address_lines(w, case(home.one_line), "residence-address", "address:1", note3[0].x1 + 4, note3[0].y1 - 2.6, 500 - note3[0].x1 - 4, 2)
    if not minor:
        address_lines(w, case(office.one_line), "office-address", "address:2", note3[1].x1 + 4, note3[1].y1 - 2.6, 500 - note3[1].x1 - 4, 1)
    r.after("status", case("Resident"), "residential-status", "status:1", notes(page, "(Refer Note 4)")[0], role="residential")
    number = label_rect(page, "Number", clip=pymupdf.Rect(207, 515, 300, 540))  # the mobile number column's heading
    mobile_owner = parent if minor else applicant
    r.at("phone", W.in_phone(rng).form("plain"), "mobile", "phone:1", number.x0 + 2, number.y1 + 10)
    r.at("email", W.email(rng, person=mobile_owner).value, "email", "email:1", 167, label_rect(page, "Email ID").y1 - 2.6)
    if copy != 1:
        r.at("phone", W.in_phone(rng, landline=True).form("std_dash"), "landline", "phone:2", 167, label_rect(page, "Landline").y1 - 2.6)

    page = document[1]
    w = Writer(doc, page, 1, font, upper)
    r = Rows(w, 502)
    note1 = notes(page, "(Refer Note 1)")
    # A minor's representative is a parent: the same person as the father's or mother's row.
    father = case(parent.full if parent and parent.gender == "m" else applicant.father)
    r.after("person", father, "father-name", "person:2", note1[0], origin=applicant.origin, role="father")
    if copy != 2:
        r.after("person", case(mother.full), "mother-name", "person:3", note1[1], origin=mother.origin, role="mother")
    if minor:
        r.after("person", case(parent.full), "representative-name", "person:3" if parent is mother else "person:2", note1[2], origin=parent.origin, role="representative")
        r.at("in-pan", W.pan_for(rng, parent).value, "representative-pan", "pan:2", 167, label_rect(page, "Permanent", clip=pymupdf.Rect(80, 360, 165, 380)).y1 - 2.6)
        rep_address = notes(page, "(Refer Note 3)")[0]
        address_lines(w, case(home.one_line), "representative-address", "address:1", rep_address.x1 + 4, rep_address.y1 - 2.6, 500 - rep_address.x1 - 4, 2)
        number = label_rect(page, "Number", clip=pymupdf.Rect(207, 515, 300, 535))
        r.at("phone", W.in_phone(rng).form("plain"), "representative-mobile", "phone:3", number.x0 + 2, number.y1 + 10)
        r.at("email", W.email(rng, person=parent).value, "representative-email", "email:2", 167, label_rect(page, "Email ID").y1 - 2.6)

    page = document[2]
    w = Writer(doc, page, 2, font, upper)
    signer = parent if minor else applicant
    first_line = [x for x in w.leader_list if x.baseline < 280]
    w.on_leader_first("person", [case(signer.full), case(signer.initials_form)], "declaration-name", "person:1" if not minor else ("person:3" if parent is mother else "person:2"), first_line[0], size=7.5, min_size=6, origin=signer.origin, role="applicant" if not minor else "representative")
    capacity = "Representative Assessee" if minor else "Self"
    w.on_leader_first("designation", [case(capacity), case("RA")], "declaration-capacity", "designation:1", first_line[1], size=7.5, min_size=6, role="capacity")
    place = label_rect(page, "Place")
    date = label_rect(page, "Date", clip=pymupdf.Rect(80, 360, 200, 380))
    w.on_leader("address", case(home.town), "place", "address:1", leader_near(page, place), extend_to=300, size=9, role="part:place")
    signed = datetime.date(2026, rng.randint(4, 11), rng.randint(1, 28))
    w.on_leader("date", W.when(signed, "IN").form(style), "signed-on", "date:signed", leader_near(page, date), extend_to=300, size=9, role="application")
    line = [x for x in w.leader_list if 480 < x.y0 < 500][0]
    printed = signer.upper
    width = pymupdf.get_text_length(printed, fontname=font, fontsize=9)
    w.put("person", printed, "signature-name", "person:1" if not minor else ("person:3" if parent is mother else "person:2"), (line.x0 + line.x1 - width) / 2, line.y0 - 2, width + 1, size=9, origin=signer.origin, role="applicant" if not minor else "representative")
    save_pdf(document, doc.pdf_path)
    return doc


def entity_status(org) -> str:
    name = org.name.lower()
    if "llp" in name.split() or name.endswith("llp"):
        return "Limited Liability Partnership"
    if "ltd" in name or "limited" in name:
        return "Company"
    if "trust" in name:
        return "Trust"
    return "Firm"


def form94(doc_id: str, seed: int, rng, origins: list[str], font: str, copy: int) -> Doc:
    blank = "form-no-94.pdf"
    upper = copy == 3
    doc = new_doc(doc_id, kind_of(doc_id), blank, seed, f"Form 94, {font}{', capitals' if upper else ''}")
    document = open_blank(blank, [0, 1, 2])
    case = (lambda s: s.upper()) if upper else (lambda s: s)
    wanted = ("Company", "Limited Liability Partnership", "Firm")[copy - 1]
    entity = W.in_business(rng)
    while entity_status(entity) != wanted or not fits(entity.name, 210, font, 8):
        entity = W.in_business(rng)
    status = entity_status(entity)
    office = W.in_address(rng)
    while not fits(case(office.one_line), 215, font, 6.5):
        office = W.in_address(rng)
    communication = W.in_address(rng, state=office.state)
    while not fits(case(communication.one_line), 215, font, 6.5):
        communication = W.in_address(rng, state=office.state)
    signer = W.in_person(rng, origin=origins[0], age=(30, 68))
    home = W.in_address(rng, origin=origins[0])
    while not fits(case(home.one_line), 215, font, 6.5):
        home = W.in_address(rng, origin=origins[0])
    capacity = {"Company": "Director", "Limited Liability Partnership": "Designated Partner", "Firm": "Partner"}[status]
    style = rng.choice(["in_slash", "in_dash"])
    formed = datetime.date(rng.randint(1985, 2025), rng.randint(1, 12), rng.randint(1, 28))

    page = document[0]
    w = Writer(doc, page, 0, font, upper)
    r = Rows(w, 512)
    note1 = notes(page, "(Refer Note 1)")
    r.after("organisation", case(entity.name), "entity-name", "org:1", note1[0], org_kind="employer-or-client")
    r.after("date", formed.strftime("%d/%m/%Y"), "date-of-incorporation", "date:formed", notes(page, "dd/mm/yyyy")[0], role="incorporation")
    note2 = notes(page, "(Refer Note 2)")
    r.after("address", case(office.one_line), "office-address", "address:1", note2[0], size=8, role="full")
    if copy == 2:
        r.after("address", case(office.one_line), "communication-address", "address:1", note2[1], size=8, role="full")
    else:
        r.after("address", case(communication.one_line), "communication-address", "address:2", note2[1], size=8, role="full")
    r.after("status", case(status), "status", "status:1", notes(page, "(Refer Note 3)")[0], role="entity")
    if status == "Company":
        r.after("reference-number", W.ref(rng, "cin", state=office.state).value, "registration-number", "ref:cin", notes(page, "(Refer Note 4)")[0], role="cin")
    elif status == "Limited Liability Partnership":
        llpin = f"{''.join(rng.choice('ABCDEFGHJKLMNPQRSTUVWXYZ') for _ in range(3))}-{rng.randint(1000, 9999)}"
        r.after("reference-number", llpin, "registration-number", "ref:llpin", notes(page, "(Refer Note 4)")[0], role="llpin")
    drop = notes(page, "(drop down)")[0]
    w.text("+91", drop.x1 + 6, drop.y1 - 2.6, 40, size=8.5)
    number = label_rect(page, "Number", clip=pymupdf.Rect(335, 370, 400, 388))
    r.at("phone", W.in_phone(rng).form("plain"), "mobile", "phone:1", number.x0 + 2, drop.y1 - 2.6)
    r.at("email", W.email(rng, org=entity).value, "email", "email:1", 233, label_rect(page, "Email ID").y1 - 2.6)
    r.at("phone", W.in_phone(rng, landline=True).form("std_paren"), "landline", "phone:2", 233, label_rect(page, "Landline No. with STD").y1 - 2.6)
    # Part D: the person who signs for the entity.
    r.after("person", case(signer.full), "representative-name", "person:1", note1[1], origin=signer.origin, role="signatory")
    pan_label = label_rect(page, "Permanent Account Number, if")
    r.at("in-pan", W.pan_for(rng, signer).value, "representative-pan", "pan:2", 233, pan_label.y1 - 2.6)

    page = document[1]
    w = Writer(doc, page, 1, font, upper)
    r = Rows(w, 512)
    r.after("address", case(home.one_line), "representative-address", "address:3", notes(page, "(Refer Note 2)")[0], size=8, role="full")
    drop = notes(page, "(drop down)")[0]
    w.text("+91", drop.x1 + 14, drop.y1 - 2.6, 30, size=8.5)
    r.at("phone", W.in_phone(rng).form("plain"), "representative-mobile", "phone:3", 345, drop.y1 - 2.6)
    r.at("email", W.email(rng, person=signer).value, "representative-email", "email:2", 233, label_rect(page, "Email ID").y1 - 2.6)
    found = [x for x in w.leader_list if 480 < x.y0 < 510]
    w.on_leader_first("person", [case(signer.full), case(signer.initials_form)], "declaration-name", "person:1", found[0], size=7.5, min_size=6, origin=signer.origin, role="signatory")
    w.on_leader_first("designation", [case("Authorized Representative"), case("Auth. Rep.")], "declaration-capacity", "designation:2", found[1], size=7.5, min_size=6, role="capacity")
    w.on_leader("designation", case(capacity), "designation", "designation:1", leader_near(page, label_rect(page, "Designation")), extend_to=420, size=9, role="signatory")
    w.on_leader("address", case(office.town), "place", "address:1", leader_near(page, label_rect(page, "Place")), extend_to=420, size=9, role="part:place")
    signed = datetime.date(2026, rng.randint(4, 11), rng.randint(1, 28))
    w.on_leader("date", W.when(signed, "IN").form(style), "signed-on", "date:signed", leader_near(page, label_rect(page, "Date", clip=pymupdf.Rect(80, 625, 200, 650))), extend_to=420, size=9, role="application")

    page = document[2]
    w = Writer(doc, page, 2, font, upper)
    lines = [x for x in w.leader_list if x.y0 < 150]
    w.on_leader("person", signer.upper, "signature-name", "person:1", lines[0], extend_to=512, size=9, origin=signer.origin, role="signatory")
    w.on_leader("designation", case(capacity), "signature-designation", "designation:1", lines[1], extend_to=512, size=9, role="signatory")
    save_pdf(document, doc.pdf_path)
    return doc

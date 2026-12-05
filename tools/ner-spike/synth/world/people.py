"""Made-up people, with the spellings documents print them in.

    us_person(rng, origin="us-hispanic")      in_person(rng, origin="in-tamil")

Every function takes a `random.Random` and uses nothing else, so one seed gives
the same people. Ages are counted from a fixed day, never from the clock.
"""

from __future__ import annotations

import dataclasses
import datetime
import random
from collections.abc import Iterator

from . import names as N

REFERENCE_DAY = datetime.date(2026, 4, 1)  # the day ages are counted from
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

US_ORIGINS = ("us-anglo", "us-hispanic", "us-african-american", "us-east-asian", "us-south-asian", "us-arabic", "us-eastern-european", "us-west-african")
IN_ORIGINS = ("in-hindi-belt", "in-gujarati-marathi", "in-tamil", "in-telugu", "in-kannada-malayalam", "in-bengali-odia-assamese", "in-muslim-christian-parsi")
IN_SUBGROUPS = {
    "in-hindi-belt": ("hindi", "hindi", "punjabi", "sikh"),
    "in-gujarati-marathi": ("gujarati", "marathi"),
    "in-tamil": ("tamil",),
    "in-telugu": ("telugu",),
    "in-kannada-malayalam": ("kannada", "malayalam"),
    "in-bengali-odia-assamese": ("bengali", "bengali", "odia", "assamese"),
    "in-muslim-christian-parsi": ("muslim", "muslim", "christian", "parsi"),
}


def _initial(word: str) -> str:
    return word[0].upper()


def _initials(text: str, dots: bool = True) -> str:
    return " ".join(_initial(word) + ("." if dots else "") for word in text.split())


@dataclasses.dataclass(frozen=True)
class Person:
    country: str  # "US" or "IN"
    origin: str  # the name-origin group, for example "us-hispanic" or "in-tamil"
    subgroup: str  # finer than origin, for example "sikh", "marathi", "vietnamese"
    gender: str  # "m" or "f"
    first: str  # the first-name box of a form
    middle: str  # the middle-name box; "" when there is none
    last: str  # the surname box; for a name with no surname, what a PAN record puts there
    suffix: str  # "Jr.", "III"; "" when there is none
    full: str  # the name as the person writes it: "Maria T. Okafor", "K. Ramasamy"
    expanded: str  # initials written out, as on a PAN record; equal to `full` when it has none
    alt: str  # the same name with the surname's other common spelling; equal to `full` when it has none
    honorific: str  # "Mr.", "Ms.", "Dr."; India: "Shri", "Smt", "Kum", "Dr", "CA"
    father: str  # India: the father's full name; US: ""
    relation: str  # India: "S/o", "D/o" or "W/o"; US: ""
    relation_name: str  # India: the father's or husband's name that follows `relation`
    dob: datetime.date

    # ---- spellings

    @property
    def upper(self) -> str:
        """All capitals, as tax records print it."""
        return self.full.upper()

    @property
    def titled(self) -> str:
        """With the honorific: "Shri Rajesh Kumar Sharma", "Dr. Emily Hartwell"."""
        return f"{self.honorific} {self.full}"

    @property
    def first_mi(self) -> str:
        """First name and middle initial, the first box of a 1040: "Maria T"."""
        return f"{self.first} {_initial(self.middle)}" if self.middle else self.first

    @property
    def first_middle(self) -> str:
        """First and middle names together: "Sunil Kumar"."""
        return f"{self.first} {self.middle}".strip()

    @property
    def last_suffix(self) -> str:
        """The last-name box of a form: "Okafor", "Hartwell Jr."."""
        return f"{self.last} {self.suffix}".strip()

    def last_first(self, upper: bool = True) -> str:
        """Surname first with a comma, as a payroll register lists people: "OKAFOR, MARIA T"."""
        text = f"{self.last_suffix}, {self.first_mi}"
        return text.upper() if upper else text

    @property
    def surname_first(self) -> str:
        """Surname first with no comma, as Indian official records often do: "Patel Jignesh Rameshbhai"."""
        return " ".join(part for part in (self.last, self.first, self.middle) if part)

    @property
    def initials_form(self) -> str:
        """Every word but the last as an initial: "M. T. Okafor", "S. K. Yadav"."""
        tail = self.last_suffix if self.last and self.full.endswith(self.last_suffix) else self.full.split()[-1]
        if len(tail.rstrip(".")) == 1:
            return self.full  # the name already ends in an initial: "Sreeja K. P."
        head = self.full[: len(self.full) - len(tail)].split()
        return " ".join([_initial(word) + "." for word in head] + [tail])

    @property
    def care_of(self) -> str:
        """India: "C/o Ramesh Chand Sharma", for an address's first line. US: ""."""
        return f"C/o {self.relation_name}" if self.relation_name else ""

    @property
    def relation_line(self) -> str:
        """India: "S/o Ramesh Chand Sharma". US: ""."""
        return f"{self.relation} {self.relation_name}".strip()

    # ---- the date of birth, in the formats forms use

    @property
    def dob_us(self) -> str:
        return self.dob.strftime("%m/%d/%Y")

    @property
    def dob_in_slash(self) -> str:
        return self.dob.strftime("%d/%m/%Y")

    @property
    def dob_in_dash(self) -> str:
        return self.dob.strftime("%d-%m-%Y")

    @property
    def dob_in_mon(self) -> str:
        return f"{self.dob.day:02d}-{MONTHS[self.dob.month - 1]}-{self.dob.year}"

    @property
    def age(self) -> int:
        years = REFERENCE_DAY.year - self.dob.year
        return years - ((REFERENCE_DAY.month, REFERENCE_DAY.day) < (self.dob.month, self.dob.day))

    def spellings(self) -> dict[str, str]:
        """Every spelling above by name, for a generator that picks one at random."""
        out = {
            "full": self.full, "upper": self.upper, "titled": self.titled, "last_first": self.last_first(),
            "initials_form": self.initials_form, "expanded": self.expanded, "alt": self.alt, "surname_first": self.surname_first,
        }  # fmt: skip
        return {name: value for name, value in out.items() if value}


def birth_date(rng: random.Random, age: tuple[int, int] = (22, 80)) -> datetime.date:
    """A date of birth for someone whose age on REFERENCE_DAY is in the range given (both ends included)."""
    years = rng.randint(*age)
    latest = REFERENCE_DAY.replace(year=REFERENCE_DAY.year - years)
    return latest - datetime.timedelta(days=rng.randint(0, 364))


def spread(rng: random.Random, origins: tuple[str, ...], n: int) -> list[str]:
    """`n` origin tags, each group `n // len(origins)` or one more times, in a shuffled order."""
    order = list(origins)
    rng.shuffle(order)
    out = [order[i % len(order)] for i in range(n)]
    rng.shuffle(out)
    return out


def origin_cycle(rng: random.Random, origins: tuple[str, ...], start: int | None = None) -> Iterator[str]:
    """Origins in turn, for ever, so every group gets its share. With `start` (a document's copy
    number, say) the turn begins there and moves on by one each document, which spreads the groups
    evenly over a kind's copies; without it the order is shuffled once from `rng`."""
    order = list(origins)
    if start is None:
        rng.shuffle(order)
        start = 0
    index = start
    while True:
        yield order[index % len(order)]
        index += 1


# ---------------------------------------------------------------- United States


def _us_east_asian(rng: random.Random, gender: str) -> tuple[str, str, str, str]:
    """subgroup, first, last, full. Some Vietnamese names keep the surname first."""
    subgroup = rng.choice(("chinese", "chinese", "vietnamese", "korean"))
    parts = N.US_EAST_ASIAN[subgroup]
    last = rng.choice(parts["last"])
    if rng.random() < 0.3:
        return subgroup, rng.choice(N.US_EAST_ASIAN["western"][gender]), last, ""
    first = rng.choice(parts[gender])
    if subgroup == "korean" and rng.random() < 0.4:
        first = first.replace("-", " ").title()  # "Min Jun"
    if subgroup == "vietnamese" and rng.random() < 0.3:
        return subgroup, first, last, f"{last} {'Van' if gender == 'm' else 'Thi'} {first}"
    return subgroup, first, last, ""


def us_person(rng: random.Random, origin: str | None = None, gender: str | None = None, age: tuple[int, int] = (22, 80), last: str | None = None) -> Person:
    """A made-up person with a US name. `last` gives a family's surname to a spouse or child."""
    origin = origin or rng.choice(US_ORIGINS)
    gender = gender or rng.choice("mf")
    subgroup, natural = origin.removeprefix("us-"), ""
    if origin == "us-east-asian":
        subgroup, first, own_last, natural = _us_east_asian(rng, gender)
    else:
        parts = N.US[origin]
        first, own_last = rng.choice(parts[gender]), rng.choice(parts["last"])
        if origin == "us-hispanic" and rng.random() < 0.45:
            second = rng.choice([name for name in parts["last"] if name != own_last and " " not in name])
            own_last = f"{own_last}{rng.choice((' ', ' ', '-'))}{second}"  # two surnames
        elif origin != "us-hispanic" and rng.random() < 0.06 and " " not in own_last:
            other = rng.choice(N.US[rng.choice(tuple(N.US))]["last"])
            if " " not in other and other != own_last:
                own_last = f"{own_last}-{other}"  # a hyphenated surname
    surname = last or own_last
    if last:
        natural = ""
    roll = rng.random()
    middle = "" if natural or roll < 0.3 else rng.choice(N.US_MIDDLE[gender]) if roll < 0.45 else rng.choice("ABCDEFGHJKLMNPRSTW")
    suffix = rng.choice(N.US_SUFFIXES) if gender == "m" and not natural and rng.random() < 0.05 else ""
    middle_text = f"{middle}." if len(middle) == 1 else middle
    full = natural or " ".join(part for part in (first, middle_text, surname, suffix) if part)
    honorific = "Dr." if rng.random() < 0.06 else "Mr." if gender == "m" else rng.choice(("Ms.", "Ms.", "Mrs."))
    return Person("US", origin, subgroup, gender, first, middle, surname, suffix, full, full, full, honorific, "", "", "", birth_date(rng, age))


# ------------------------------------------------------------------------ India


def _in_parts(rng: random.Random, subgroup: str, gender: str, last: str | None, father_given: str | None) -> dict:
    """The name of one person of a subgroup: first, middle, last, full, expanded, alt and the father's name."""
    pick = rng.choice
    if subgroup in ("hindi", "punjabi"):
        parts = N.IN_HINDI if subgroup == "hindi" else N.IN_PUNJABI
        first, surname = pick(parts[gender]), last or pick(parts["last"])
        middle = pick(N.IN_HINDI[f"mid_{gender}"]) if subgroup == "hindi" and rng.random() < 0.5 else ""
        if middle in ("Kumar", "Kumari") and not last and rng.random() < 0.2:
            middle, surname = "", middle  # "Rakesh Kumar": no family name at all
        father_first = father_given or pick(N.IN_HINDI["m"] if subgroup == "hindi" else N.IN_PUNJABI["m"])
        father = f"{father_first} {pick(N.IN_HINDI['mid_m'])} {surname}" if subgroup == "hindi" and surname not in ("Kumar", "Kumari") else f"{father_first} {surname}"
        return {"first": first, "middle": middle, "last": surname, "father": father.replace("Kumari", "Kumar")}
    if subgroup == "sikh":
        first, title = pick(N.IN_SIKH["given"]), "Singh" if gender == "m" else "Kaur"
        surname = last or (pick(N.IN_SIKH["last"]) if rng.random() < 0.65 else "")
        father = " ".join(part for part in (father_given or pick(N.IN_SIKH["given"]), "Singh", surname) if part)
        return {"first": first, "middle": title if surname else "", "last": surname or title, "father": father}
    if subgroup in ("gujarati", "marathi"):
        parts = N.IN_GUJARATI if subgroup == "gujarati" else N.IN_MARATHI
        first, surname, father_first = pick(parts[gender]), last or pick(parts["last"]), father_given or pick(parts["father"])
        if subgroup == "gujarati" and gender == "f" and rng.random() < 0.3:
            first += "ben"
        return {"first": first, "middle": father_first, "last": surname, "father": f"{father_first} {surname}"}
    if subgroup == "tamil":
        given, father_first, village = pick(N.IN_TAMIL[gender]), father_given or pick(N.IN_TAMIL["father"]), pick(N.IN_TAMIL["village"])
        roll = rng.random()
        if roll < 0.55:
            full = f"{_initial(father_first)}. {given}"
        elif roll < 0.7:
            full = f"{_initial(village)}. {_initial(father_first)}. {given}"
        elif roll < 0.82:
            full = f"{given} {_initial(father_first)}"
        else:
            full = f"{given} {father_first}"
        return {"first": given, "middle": "", "last": father_first, "full": full, "expanded": f"{given} {father_first}", "father": f"{_initial(village)}. {father_first}"}
    if subgroup == "telugu":
        family, given = last or pick(N.IN_TELUGU["family"]), pick(N.IN_TELUGU[gender])
        words = given.split()
        roll = rng.random()
        if roll < 0.4:
            full = f"{family} {given}"
        elif roll < 0.75:
            full = f"{_initial(family)}. {given}"
        elif roll < 0.9:
            full = " ".join([_initial(family), *[_initial(word) for word in words[:-1]], words[-1]])  # "G V Ramana"
        else:
            full = f"{given} {family}"
        father_first = father_given or pick(N.IN_TELUGU["m"])
        return {"first": words[0], "middle": " ".join(words[1:]), "last": family, "full": full, "expanded": f"{family} {given}", "father": f"{family} {father_first}"}
    if subgroup in ("kannada", "malayalam"):
        parts = N.IN_KANNADA if subgroup == "kannada" else N.IN_MALAYALAM
        given, place, father_first = pick(parts[gender]), pick(parts["place"]), father_given or pick(parts["father"])
        surname = last or (pick(parts["last"]) if rng.random() < 0.6 else "")
        two = f"{_initial(place)}. {_initial(father_first)}."
        roll = rng.random()
        if roll < 0.3:
            full = f"{two} {given}"  # "H. S. Nagaraj"
        elif roll < 0.5:
            full = f"{given} {two}"  # "Sreeja K. P."
        elif roll < 0.75 or not surname:
            full = " ".join(part for part in (place, given, surname) if part)  # "Thottathil Rajan Nair"
        else:
            full = f"{given} {surname}"
        expanded = " ".join(part for part in (place, given, surname or father_first) if part)
        father = " ".join(part for part in (place, father_first, surname) if part)
        return {"first": given, "middle": "", "last": surname or father_first, "full": full, "expanded": expanded, "father": father}
    if subgroup in ("bengali", "odia", "assamese"):
        parts = {"bengali": N.IN_BENGALI, "odia": N.IN_ODIA, "assamese": N.IN_ASSAMESE}[subgroup]
        if last:
            pair = next((p for p in parts["last"] if last in p), (last, last))
            surname, other = last, pair[1] if pair[0] == last else pair[0]
        else:
            pair = pick(parts["last"])
            surname, other = pair if rng.random() < 0.7 else pair[::-1]
        first, middle = pick(parts[gender]), pick(("", "", "Kumar" if gender == "m" else "Rani"))
        father = f"{father_given or pick(parts['m'])} {surname}"
        return {"first": first, "middle": middle, "last": surname, "alt": " ".join(part for part in (first, middle, other) if part), "father": father}
    if subgroup == "muslim":
        surname = last or pick(N.IN_MUSLIM["last"])
        father = f"{pick(N.IN_MUSLIM['prefix'])} {father_given or pick(N.IN_MUSLIM['m'])} {surname}"
        if gender == "f":
            first = pick(N.IN_MUSLIM["f"])
            return {"first": first, "middle": "", "last": pick(N.IN_MUSLIM["f_last"]) if not last and rng.random() < 0.5 else surname, "father": father}
        given = pick(N.IN_MUSLIM["m"])
        roll = rng.random()
        if roll < 0.45:
            first, middle = pick(N.IN_MUSLIM["prefix"]), given  # "Md. Arif Hussain"
        elif roll < 0.6:
            first, middle = "Abdul", pick(N.IN_MUSLIM["abdul"])
        else:
            first, middle = given, ""
        return {"first": first, "middle": middle, "last": surname, "father": father}
    if subgroup == "christian":
        surname, first = last or pick(N.IN_CHRISTIAN["last"]), pick(N.IN_CHRISTIAN[gender])
        middle = pick([name for name in N.IN_CHRISTIAN[gender] if name != first]) if rng.random() < 0.6 else ""
        return {"first": first, "middle": middle, "last": surname, "father": f"{father_given or pick(N.IN_CHRISTIAN['m'])} {surname}"}
    if subgroup == "parsi":
        surname, first, father_first = last or pick(N.IN_PARSI["last"]), pick(N.IN_PARSI[gender]), father_given or pick(N.IN_PARSI["m"])
        middle = father_first if rng.random() < 0.4 else ""
        return {"first": first, "middle": middle, "last": surname, "father": f"{father_first} {surname}"}
    raise ValueError(subgroup)


def _family_name(subgroup: str, last: str) -> str | None:
    """The surname a spouse or child would share, or None when the group's names have none to share."""
    if subgroup in ("tamil", "kannada", "malayalam") or last in ("Kumar", "Kumari", "Singh", "Kaur") + N.IN_MUSLIM["f_last"]:
        return None
    return last


def in_person(
    rng: random.Random,
    origin: str | None = None,
    gender: str | None = None,
    age: tuple[int, int] = (22, 80),
    subgroup: str | None = None,
    last: str | None = None,
    father_given: str | None = None,
) -> Person:
    """A made-up person with an Indian name. `subgroup` narrows the origin ("sikh", "parsi", ...).
    `last` and `father_given` give a family's surname and the father's given name to a child, where
    the group's names use them."""
    if subgroup and not origin:
        origin = next(tag for tag, subgroups in IN_SUBGROUPS.items() if subgroup in subgroups)
    origin = origin or rng.choice(IN_ORIGINS)
    subgroup = subgroup or rng.choice(IN_SUBGROUPS[origin])
    gender = gender or rng.choice("mf")
    parts = _in_parts(rng, subgroup, gender, last, father_given)
    plain = " ".join(part for part in (parts["first"], parts["middle"], parts["last"]) if part)
    full = parts.get("full", plain)
    born = birth_date(rng, age)
    roll = rng.random()
    married = gender == "f" and (REFERENCE_DAY - born).days > 26 * 365 and rng.random() < 0.6
    honorific = "Dr" if roll < 0.05 else "CA" if roll < 0.09 else "Shri" if gender == "m" else "Smt" if married else "Kum"
    relation, relation_name = ("S/o" if gender == "m" else "D/o"), parts["father"]
    if married and rng.random() < 0.6:
        husband = _in_parts(rng, subgroup, "m", _family_name(subgroup, parts["last"]), None)
        relation, relation_name = "W/o", husband.get("full", " ".join(p for p in (husband["first"], husband["middle"], husband["last"]) if p))
    return Person(
        "IN", origin, subgroup, gender, parts["first"], parts["middle"], parts["last"], "", full,
        parts.get("expanded", full), parts.get("alt", full), honorific, parts["father"], relation, relation_name, born,
    )  # fmt: skip


def person(rng: random.Random, origin: str, **kw) -> Person:
    """A person of either country, chosen by the origin's prefix."""
    return (us_person if origin.startswith("us-") else in_person)(rng, origin, **kw)


def huf_name(rng: random.Random, karta: Person) -> str:
    """The name of a Hindu undivided family, after its karta: "Rajesh Kumar Sharma HUF"."""
    return rng.choice(("{} HUF", "{} (HUF)", "{} HUF", "M/s {} HUF")).format(karta.expanded)


# --------------------------------------------------------------------- families


def spouse_of(rng: random.Random, person: Person, same_surname: float = 0.8) -> Person:
    """A husband or wife of the same origin, with an age near the person's. Most share the surname
    where the group's names have one."""
    gender = "f" if person.gender == "m" else "m"
    age = (max(21, person.age - 6), min(90, person.age + 6))
    shares = rng.random() < same_surname
    if person.country == "US":
        return us_person(rng, person.origin, gender, age, last=person.last if shares else None)
    return in_person(rng, person.origin, gender, age, subgroup=person.subgroup, last=_family_name(person.subgroup, person.last) if shares else None)


def child_of(rng: random.Random, parent: Person, age: tuple[int, int] = (1, 17)) -> Person:
    """A child of the person: the family's surname, and for Indian groups whose names carry the
    father's name, the parent's given name there (when the parent is the father)."""
    if parent.country == "US":
        return us_person(rng, parent.origin, None, age, last=parent.last)
    is_father = parent.gender == "m"
    patronymic = parent.subgroup in ("tamil", "gujarati", "marathi")
    return in_person(rng, parent.origin, None, age, subgroup=parent.subgroup, last=_family_name(parent.subgroup, parent.last), father_given=parent.first if is_father and patronymic else None)

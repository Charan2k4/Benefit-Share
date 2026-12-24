"""Compare the names of cities and areas that people typed by hand.

No map service is used: nobody's place leaves this server. Capital letters,
commas and spaces do not matter, and the common spellings of large cities
(old names, Hindi) count as one.
"""

import re
import unicodedata

_SEPARATORS = re.compile(r"[\s.,;:()/'\"-]+")
_SAME_CITY = {
    "bengaluru": ("bangalore", "बेंगलुरु", "बेंगलूरु", "बैंगलोर", "बंगलौर"),
    "mumbai": ("bombay", "मुंबई", "मुम्बई"),
    "delhi": ("new delhi", "दिल्ली", "नई दिल्ली"),
    "hyderabad": ("हैदराबाद",),
    "chennai": ("madras", "चेन्नई"),
    "kolkata": ("calcutta", "कोलकाता"),
    "pune": ("poona", "पुणे"),
    "gurugram": ("gurgaon", "गुरुग्राम", "गुड़गाँव", "गुड़गांव"),
    "noida": ("नोएडा",),
    "ahmedabad": ("अहमदाबाद",),
    "jaipur": ("जयपुर",),
    "lucknow": ("लखनऊ",),
    "visakhapatnam": ("vizag", "विशाखापत्तनम"),
    "vadodara": ("baroda", "वडोदरा"),
    "kochi": ("cochin", "कोच्चि"),
    "mysuru": ("mysore", "मैसूर"),
    "thiruvananthapuram": ("trivandrum",),
}


def _key(name: str | None) -> str:
    # NFC: keyboards write some Hindi letters in two different ways.
    return _SEPARATORS.sub(" ", unicodedata.normalize("NFC", name or "")).strip().casefold()


_SPELLINGS = {_key(other): city for city, others in _SAME_CITY.items() for other in others}


def same_city(one: str | None, other: str | None) -> bool:
    first, second = (_SPELLINGS.get(key, key) for key in (_key(one), _key(other)))
    return bool(first) and first == second


def same_area(one: str | None, other: str | None) -> bool:
    """ "Madhapur" and "near Madhapur" are the same area."""
    first, second = f" {_key(one)} ", f" {_key(other)} "
    return bool(first.strip() and second.strip()) and (first in second or second in first)

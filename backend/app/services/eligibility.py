"""Does a scheme suit somebody? Pure functions without database access.

A rule looks at one answer of the short questions (see schemas/welfare.Answers):

    {"q": "age", "min": 18, "max": 40}
    {"q": "pays_income_tax", "is": false}
    {"q": "family_income", "in": ["up_to_3_lakh"], "unsure": ["up_to_8_lakh"]}
    {"any": [rule, rule, null]}          one of them is enough
    null                                 nobody can know it from the answers

The result is a hint for the worker. It is never a decision about a scheme:
that is made by the office that runs it.
"""

from collections.abc import Mapping, Sequence

from app.schemas.welfare import Match

Rule = Mapping | None


def fits(rule: Rule, answers: Mapping) -> bool | None:
    """True, False, or None when the answers do not say."""
    if rule is None:
        return None
    if "any" in rule:
        results = [fits(one, answers) for one in rule["any"]]
        return True if True in results else (None if None in results else False)
    answer = answers.get(rule["q"])
    if answer is None or answer in rule.get("unsure", ()):
        return None
    if "is" in rule:
        return answer == rule["is"]
    if "in" in rule:
        return answer in rule["in"]
    return rule.get("min", answer) <= answer <= rule.get("max", answer)


def match(rules: Sequence[Rule], have_rule: Rule, answers: Mapping) -> Match:
    if have_rule is not None and fits(have_rule, answers):
        return "have"
    results = [fits(rule, answers) for rule in rules]
    if False in results:
        return "not_now"
    return "maybe" if None in results else "suits"

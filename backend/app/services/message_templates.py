"""Message templates: the only texts that can leave the app, by WhatsApp and by SMS.

WhatsApp delivers messages that a business starts only when they use a template
that Meta has approved. This file is the single source for those templates:

* `python -m app.cli whatsapp-templates` prints them, ready to copy into
  WhatsApp Manager (category "Utility", languages English and Hindi).
* `messaging.py` sends the template name plus the values for {{1}}, {{2}}...
  An SMS carries the same sentence as plain text.

Rules for texts: at most 1024 characters, no variable at the very start or end.
A message can be read on a locked phone by somebody else. So it never holds an
amount, says nothing about papers or checks, and does not say what kind of help
somebody asked for. That is on the page in the app.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation

LANGUAGES = ("en", "hi")

_MONTHS = {
    "en": "January February March April May June July August September October November December".split(),
    "hi": "जनवरी फ़रवरी मार्च अप्रैल मई जून जुलाई अगस्त सितंबर अक्तूबर नवंबर दिसंबर".split(),
}


@dataclass(frozen=True)
class MessageTemplate:
    topic: str  # which switch in the preferences: work, money, leave or help
    params: tuple[str, ...]  # notification params, in the order {{1}}, {{2}}...
    en: str
    hi: str

    def text(self, language: str) -> str:
        return self.hi if language == "hi" else self.en


# Key: the notification code. The template's name in WhatsApp Manager is "benefitshare_<code>".
TEMPLATES: dict[str, MessageTemplate] = {
    # --- work ---------------------------------------------------------------------------
    "connection_request_received": MessageTemplate(
        "work",
        ("worker_name",),
        "BenefitShare: {{1}} wants to join your household. Open the app to answer.",
        "BenefitShare: {{1}} आपके घर से जुड़ना चाहते हैं। जवाब देने के लिए ऐप खोलें।",
    ),
    "connection_approved": MessageTemplate(
        "work",
        ("employer_name",),
        "Good news from BenefitShare: {{1}} approved your request. Open the app to see your work details.",
        "BenefitShare से अच्छी खबर: {{1}} ने आपका अनुरोध मंज़ूर कर दिया है। काम की जानकारी देखने के लिए ऐप खोलें।",
    ),
    "connection_rejected": MessageTemplate(
        "work",
        ("employer_name",),
        "BenefitShare: {{1}} did not approve your request. Open the app to see more.",
        "BenefitShare: {{1}} ने आपका अनुरोध मंज़ूर नहीं किया। ज़्यादा जानने के लिए ऐप खोलें।",
    ),
    "employment_updated": MessageTemplate(
        "work",
        ("employer_name",),
        "BenefitShare: {{1}} changed your work details. Please open the app and check them.",
        "BenefitShare: {{1}} ने आपके काम की जानकारी बदली है। कृपया ऐप खोलकर देख लें।",
    ),
    "schedule_changed": MessageTemplate(
        "work",
        ("employer_name", "from_date"),
        "BenefitShare: {{1}} changed your working times from {{2}}. Please open the app and check them.",
        "BenefitShare: {{1}} ने {{2}} से आपके काम का समय बदला है। कृपया ऐप खोलकर देख लें।",
    ),
    "employment_ended": MessageTemplate(
        "work",
        ("name",),
        "BenefitShare: {{1}} ended the work. Your records stay in the app.",
        "BenefitShare: {{1}} ने काम समाप्त कर दिया है। आपके रिकॉर्ड ऐप में बने रहेंगे।",
    ),
    "employment_end_confirmed": MessageTemplate(
        "work",
        ("name",),
        "BenefitShare: {{1}} confirmed the last working day. Open the app to see it.",
        "BenefitShare: {{1}} ने काम के आखिरी दिन की पुष्टि कर दी है। देखने के लिए ऐप खोलें।",
    ),
    "other_account_closed": MessageTemplate(
        "work",
        ("name",),
        "BenefitShare: {{1}} closed the account, so the work has ended in the app. Your records stay.",
        "BenefitShare: {{1}} ने अपना खाता बंद कर दिया है, इसलिए ऐप में काम समाप्त हो गया है। आपके रिकॉर्ड बने रहेंगे।",
    ),
    "employment_questioned": MessageTemplate(
        "work",
        ("worker_name",),
        "BenefitShare: {{1}} says that a detail of the work is not right. Open the app to answer.",
        "BenefitShare: {{1}} का कहना है कि काम की एक जानकारी सही नहीं है। जवाब देने के लिए ऐप खोलें।",
    ),
    "employment_question_answered": MessageTemplate(
        "work",
        ("employer_name",),
        "BenefitShare: {{1}} answered your question about the work details. Open the app to read it.",
        "BenefitShare: {{1}} ने काम की जानकारी के बारे में आपके सवाल का जवाब दिया है। पढ़ने के लिए ऐप खोलें।",
    ),
    "schedule_change_asked": MessageTemplate(
        "work",
        ("name", "from_date"),
        "BenefitShare: {{1}} suggests new working times from {{2}}. Open the app to say yes or no.",
        "BenefitShare: {{1}} ने {{2}} से काम का नया समय सुझाया है। हाँ या ना कहने के लिए ऐप खोलें।",
    ),
    "schedule_change_accepted": MessageTemplate(
        "work",
        ("name", "from_date"),
        "BenefitShare: {{1}} agreed to the new working times from {{2}}. Open the app to see them.",
        "BenefitShare: {{1}} {{2}} से काम के नए समय के लिए मान गए हैं। देखने के लिए ऐप खोलें।",
    ),
    "schedule_change_declined": MessageTemplate(
        "work",
        ("name", "from_date"),
        "BenefitShare: {{1}} did not agree to the new working times from {{2}}. The old times stay.",
        "BenefitShare: {{1}} {{2}} से काम के नए समय के लिए नहीं माने। पुराना समय बना रहेगा।",
    ),
    "letter_created": MessageTemplate(
        "work",
        ("employer_name",),
        "Good news from BenefitShare: {{1}} created your employment letter. Open the app to read or print it.",
        "BenefitShare से अच्छी खबर: {{1}} ने आपका काम का पत्र बना दिया है। पढ़ने या छापने के लिए ऐप खोलें।",
    ),
    "letter_requested": MessageTemplate(
        "work",
        ("worker_name",),
        "BenefitShare: {{1}} asks for an employment letter. Open the app to create it.",
        "BenefitShare: {{1}} ने काम का पत्र माँगा है। बनाने के लिए ऐप खोलें।",
    ),
    "organisation_invited": MessageTemplate(
        "work",
        ("organisation",),
        "BenefitShare: {{1}} wants to add you to their list. Open the app to say yes or no.",
        "BenefitShare: {{1}} आपको अपनी सूची में जोड़ना चाहते हैं। हाँ या ना कहने के लिए ऐप खोलें।",
    ),
    "placement_proposed": MessageTemplate(
        "work",
        ("agency", "household"),
        "BenefitShare: {{1}} suggests work for you at {{2}}. Open the app to say yes or no.",
        "BenefitShare: {{1}} ने आपके लिए {{2}} में काम सुझाया है। हाँ या ना कहने के लिए ऐप खोलें।",
    ),
    "placement_on_leave": MessageTemplate(
        "work",
        ("agency", "worker", "from_date"),
        "BenefitShare: {{1}} tells you that {{2}} is on leave from {{3}}. Open the app to see more.",
        "BenefitShare: {{1}} ने बताया है कि {{2}} {{3}} से छुट्टी पर हैं। ज़्यादा जानने के लिए ऐप खोलें।",
    ),
    "not_checked_in": MessageTemplate(
        "work",
        ("household", "agreed_time"),
        "BenefitShare: You have not checked in at {{1}} yet. The agreed time was {{2}}. "
        "Open the app to check in or to ask for leave.",
        "BenefitShare: आपने {{1}} में अभी तक काम शुरू नहीं किया है। तय समय {{2}} था। काम शुरू करने या छुट्टी माँगने के लिए ऐप खोलें।",
    ),
    "worker_not_checked_in": MessageTemplate(
        "work",
        ("worker_name", "agreed_time"),
        "BenefitShare: {{1}} has not checked in yet. The agreed time was {{2}}. Open the app to see more.",
        "BenefitShare: {{1}} ने अभी तक काम शुरू नहीं किया है। तय समय {{2}} था। ज़्यादा जानने के लिए ऐप खोलें।",
    ),
    "worker_arrived_late": MessageTemplate(
        "work",
        ("worker_name", "arrival_time", "agreed_time"),
        "BenefitShare: {{1}} checked in at {{2}}. The agreed time was {{3}}.",
        "BenefitShare: {{1}} ने {{2}} पर काम शुरू किया। तय समय {{3}} था।",
    ),
    "attendance_disputed": MessageTemplate(
        "work",
        ("employer_name", "work_date"),
        "BenefitShare: {{1}} does not agree with your working times of {{2}}. Open the app to see why.",
        "BenefitShare: {{1}} {{2}} के आपके काम के समय से सहमत नहीं हैं। कारण देखने के लिए ऐप खोलें।",
    ),
    "attendance_corrected": MessageTemplate(
        "work",
        ("worker_name", "work_date"),
        "BenefitShare: {{1}} corrected the working times of {{2}}. Open the app to check them.",
        "BenefitShare: {{1}} ने {{2}} के काम का समय ठीक किया है। देखने के लिए ऐप खोलें।",
    ),
    "society_home_invited": MessageTemplate(
        "work",
        ("society",),
        "BenefitShare: {{1}} asks if your home belongs to this society. Open the app to say yes or no.",
        "BenefitShare: {{1}} पूछ रही है कि क्या आपका घर इस सोसाइटी में है। हाँ या ना कहने के लिए ऐप खोलें।",
    ),
    "society_work_ask_home": MessageTemplate(
        "work",
        ("society", "worker"),
        "BenefitShare: {{1}} asks if {{2}} works in your home. Open the app to say yes or no.",
        "BenefitShare: {{1}} पूछ रही है कि क्या {{2}} आपके घर में काम करते हैं। हाँ या ना कहने के लिए ऐप खोलें।",
    ),
    "society_work_ask_worker": MessageTemplate(
        "work",
        ("society", "household"),
        "BenefitShare: {{1}} asks if you work at {{2}}. Open the app to say yes or no.",
        "BenefitShare: {{1}} पूछ रही है कि क्या आप {{2}} में काम करते हैं। हाँ या ना कहने के लिए ऐप खोलें।",
    ),
    "staff_changed": MessageTemplate(
        "work",
        ("society",),
        "BenefitShare: {{1}} changed your job details. Please open the app and check them.",
        "BenefitShare: {{1}} ने आपके काम की जानकारी बदली है। कृपया ऐप खोलकर देख लें।",
    ),
    "check_recorded": MessageTemplate(
        "work",
        ("society",),
        "BenefitShare: {{1}} added a note about you to its list. Open the app to see it.",
        "BenefitShare: {{1}} ने अपनी सूची में आपके बारे में कुछ लिखा है। देखने के लिए ऐप खोलें।",
    ),
    # --- leave --------------------------------------------------------------------------
    "leave_requested": MessageTemplate(
        "leave",
        ("worker_name", "leave_days"),
        "BenefitShare: {{1}} asks for leave: {{2}}. Open the app to answer.",
        "BenefitShare: {{1}} ने छुट्टी माँगी है: {{2}}। जवाब देने के लिए ऐप खोलें।",
    ),
    "leave_approved": MessageTemplate(
        "leave",
        ("employer_name", "leave_days"),
        "Good news from BenefitShare: {{1}} approved your leave: {{2}}. Open the app to see it.",
        "BenefitShare से अच्छी खबर: {{1}} ने आपकी छुट्टी मंज़ूर कर दी है: {{2}}। देखने के लिए ऐप खोलें।",
    ),
    "leave_rejected": MessageTemplate(
        "leave",
        ("employer_name", "leave_days"),
        "BenefitShare: {{1}} did not approve your leave: {{2}}. Open the app to see more.",
        "BenefitShare: {{1}} ने आपकी छुट्टी मंज़ूर नहीं की: {{2}}। ज़्यादा जानने के लिए ऐप खोलें।",
    ),
    "leave_cancelled": MessageTemplate(
        "leave",
        ("worker_name", "leave_days"),
        "BenefitShare: {{1}} cancelled the leave: {{2}}. Open the app to see the calendar.",
        "BenefitShare: {{1}} ने अपनी छुट्टी रद्द कर दी है: {{2}}। कैलेंडर देखने के लिए ऐप खोलें।",
    ),
    "holiday_added": MessageTemplate(
        "leave",
        ("household", "holiday", "holiday_days"),
        "BenefitShare: {{1}} gives you a holiday: {{2}}, {{3}}. You do not need to come to work.",
        "BenefitShare: {{1}} ने आपको छुट्टी दी है: {{2}}, {{3}}। आपको काम पर आने की ज़रूरत नहीं है।",
    ),
    "holiday_cancelled": MessageTemplate(
        "leave",
        ("household", "holiday", "holiday_days"),
        "BenefitShare: {{1}} cancelled the holiday: {{2}}, {{3}}. Please come to work as usual.",
        "BenefitShare: {{1}} ने छुट्टी रद्द कर दी है: {{2}}, {{3}}। कृपया रोज़ की तरह काम पर आएँ।",
    ),
    "holiday_tomorrow": MessageTemplate(
        "leave",
        ("household", "holiday"),
        "BenefitShare: Tomorrow is your holiday at {{1}}: {{2}}. You do not need to come to work.",
        "BenefitShare: कल {{1}} में आपकी छुट्टी है: {{2}}। आपको काम पर आने की ज़रूरत नहीं है।",
    ),
    # --- money --------------------------------------------------------------------------
    "salary_set": MessageTemplate(
        "money",
        ("employer_name", "month"),
        "BenefitShare: {{1}} set your salary from {{2}}. Open the app to see the amount.",
        "BenefitShare: {{1}} ने {{2}} से आपका वेतन तय किया है। रकम देखने के लिए ऐप खोलें।",
    ),
    "payment_recorded": MessageTemplate(
        "money",
        ("employer_name", "month"),
        "BenefitShare: {{1}} recorded a salary payment for {{2}}. Please open the app and check it.",
        "BenefitShare: {{1}} ने {{2}} के वेतन का भुगतान लिखा है। कृपया ऐप खोलकर देख लें।",
    ),
    "salary_due": MessageTemplate(
        "money",
        ("household",),
        "BenefitShare: Your salary from {{1}} is due today. Open the app to see the details.",
        "BenefitShare: {{1}} से आपका वेतन आज मिलना है। जानकारी देखने के लिए ऐप खोलें।",
    ),
    "salary_due_employer": MessageTemplate(
        "money",
        ("worker_name",),
        "BenefitShare: The salary for {{1}} is due today. Open the app to record the payment.",
        "BenefitShare: {{1}} का वेतन आज देना है। भुगतान लिखने के लिए ऐप खोलें।",
    ),
    "payment_to_confirm": MessageTemplate(
        "money",
        ("household",),
        "BenefitShare: {{1}} is waiting for your answer. Please open the app and check the last entry.",
        "BenefitShare: {{1}} आपके जवाब का इंतज़ार कर रहे हैं। कृपया ऐप खोलकर आखिरी रिकॉर्ड देख लें।",
    ),
    "record_corrected": MessageTemplate(
        "money",
        ("employer_name",),
        "BenefitShare: {{1}} corrected a money record. Please open the app and check it.",
        "BenefitShare: {{1}} ने पैसों का एक रिकॉर्ड ठीक किया है। कृपया ऐप खोलकर देख लें।",
    ),
    "record_answered": MessageTemplate(
        "money",
        ("employer_name",),
        "BenefitShare: {{1}} answered you about a money record. Open the app to read it.",
        "BenefitShare: {{1}} ने पैसों के एक रिकॉर्ड के बारे में आपको जवाब दिया है। पढ़ने के लिए ऐप खोलें।",
    ),
    "record_disputed": MessageTemplate(
        "money",
        ("worker_name",),
        "BenefitShare: {{1}} says a money record is not correct. Open the app to look at it.",
        "BenefitShare: {{1}} का कहना है कि पैसों का एक रिकॉर्ड सही नहीं है। देखने के लिए ऐप खोलें।",
    ),
    # --- help ---------------------------------------------------------------------------
    "assistance_asked": MessageTemplate(
        "help",
        ("worker_name",),
        "BenefitShare: {{1}} sent you a request. Open the app to read it.",
        "BenefitShare: {{1}} ने आपको एक अनुरोध भेजा है। पढ़ने के लिए ऐप खोलें।",
    ),
    "assistance_pledged": MessageTemplate(
        "help",
        ("employer_name",),
        "Good news from BenefitShare: {{1}} answered your request. Open the app to see more.",
        "BenefitShare से अच्छी खबर: {{1}} ने आपके अनुरोध का जवाब दिया है। ज़्यादा जानने के लिए ऐप खोलें।",
    ),
    "assistance_received": MessageTemplate(
        "help",
        ("employer_name",),
        "BenefitShare: {{1}} added something to your request. Please open the app and check it.",
        "BenefitShare: {{1}} ने आपके अनुरोध में कुछ लिखा है। कृपया ऐप खोलकर देख लें।",
    ),
    "scheme_follow_up": MessageTemplate(
        "help",
        (),
        "BenefitShare: You wanted to be reminded of something today. Open the app to see it.",
        "BenefitShare: आप चाहते थे कि आज आपको एक बात याद दिलाई जाए। देखने के लिए ऐप खोलें।",
    ),
    "file_shared": MessageTemplate(
        "help",
        ("worker_name",),
        "BenefitShare: {{1}} shared something with you. Open the app to see it.",
        "BenefitShare: {{1}} ने आपके साथ कुछ साझा किया है। देखने के लिए ऐप खोलें।",
    ),
    "paper_help_wanted": MessageTemplate(
        "help",
        ("city",),
        "BenefitShare: A worker in {{1}} needs help with papers. Open the app to see if you can help.",
        "BenefitShare: {{1}} में किसी कामगार को कागज़ों में मदद चाहिए। आप मदद कर सकते हैं या नहीं, यह देखने के लिए ऐप खोलें।",
    ),
    "volunteer_offered": MessageTemplate(
        "help",
        ("volunteer_name",),
        "BenefitShare: {{1}} offers to help you with your papers. Open the app to say yes or no.",
        "BenefitShare: {{1}} कागज़ों में आपकी मदद करना चाहते हैं। हाँ या ना कहने के लिए ऐप खोलें।",
    ),
    "volunteer_accepted": MessageTemplate(
        "help",
        ("worker_name",),
        "BenefitShare: {{1}} would like your help with papers. Open the app to see how to reach them.",
        "BenefitShare: {{1}} कागज़ों में आपकी मदद चाहते हैं। उनसे कैसे बात करें, यह देखने के लिए ऐप खोलें।",
    ),
}


def template_name(code: str) -> str:
    return f"benefitshare_{code}"


# --------------------------------------------------------------------------- values
def _amount(value: object) -> str:
    """7000.00 -> ₹7,000 and 123456.5 -> ₹1,23,456.50 (Indian grouping)."""
    try:
        number = Decimal(str(value))
    except InvalidOperation:
        return str(value)
    whole, _, paise = f"{abs(number):.2f}".partition(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    text = ",".join([*groups, tail]) + (f".{paise}" if paise != "00" else "")
    return f"{'-' if number < 0 else ''}₹{text}"


def _month(value: str, language: str) -> str:
    year, month = value.split("-")[:2]
    return f"{_MONTHS[language][int(month) - 1]} {year}"


def _day(value: str, language: str) -> str:
    day = date.fromisoformat(value)
    return f"{day.day} {_MONTHS[language][day.month - 1]} {day.year}"


def _days(value: str, language: str) -> str:
    """2026-12-05/2026-12-07 -> 5 December 2026 to 7 December 2026 (one date if both are the same)."""
    first, last = value.split("/")
    if first == last:
        return _day(first, language)
    joined = " से " if language == "hi" else " to "
    return f"{_day(first, language)}{joined}{_day(last, language)}"


def _time(value: str) -> str:
    """08:05 -> 8:05 am, the way it is written in India in both languages."""
    hour, minute = value.split(":")[:2]
    return f"{int(hour) % 12 or 12}:{minute} {'am' if int(hour) < 12 else 'pm'}"


def format_value(name: str, value: object, language: str) -> str:
    """The same rule as in the app: the end of a parameter's name says what it is."""
    if value is None or value == "":
        return "-"
    if name.endswith("amount"):
        return _amount(value)
    if name.endswith("month"):
        return _month(str(value), language)
    if name.endswith("date"):
        return _day(str(value), language)
    if name.endswith("days"):
        return _days(str(value), language)
    if name.endswith("time"):
        return _time(str(value))
    return " ".join(str(value).split())  # WhatsApp refuses line breaks and long gaps in values


def values_for(code: str, params: dict, language: str) -> list[str]:
    return [format_value(name, params.get(name), language) for name in TEMPLATES[code].params]


def render(code: str, params: dict, language: str) -> str:
    """The message as the reader sees it. Used by the test mode and by tests."""
    text = TEMPLATES[code].text(language)
    for index, value in enumerate(values_for(code, params, language), start=1):
        text = text.replace(f"{{{{{index}}}}}", value)
    return text

# Bug fix report

"Checked by" names the test that fails if the problem returns.

## Reported by the student

| Problem | Cause | Correction | Checked by |
|---|---|---|---|
| The large card on the worker's Home was white on white | Two background colours were joined, and the white one won | The card is gone; Home starts with alerts and money. Class names are now merged correctly (`cn.ts`) | `dashboards.test.tsx` |
| The language could not be changed on a phone after login | The switch was hidden on small screens | It is in the header on every screen size, and the first screen asks for the language | `e2e/accounts.spec.ts` |
| Workers needed an email address | Only email login existed | Login with mobile number and SMS code | `test_accounts.py`, `e2e/accounts.spec.ts` |
| Several product names and descriptions | Old names were never replaced | **BenefitShare** and one description everywhere | `i18n.test.ts` |
| Different words for the household's code | Each text was written on its own | **Household Code** (घर कोड) everywhere | `i18n.test.ts` |
| The phone number was optional, and then Home demanded it | Registration and profile rules did not fit together | The number is confirmed when joining. Older accounts are asked to confirm one | `test_onboarding.py`, `test_accounts.py` |
| Society registration could not be found | It worked only with an invitation, and no page said so | Societies and agencies can apply on the first page and are approved | `e2e/accounts.spec.ts` |
| `ImportError: cannot import name 'UTC'` on the Mac | Apple's Python 3.9 was used | The README uses `python3.12` in every step and explains the message | |

## Found during the audit

| Problem | Cause | Correction | Checked by |
|---|---|---|---|
| The last salary could not be recorded after work had ended | The page hid every form for ended work | What is still due can be paid and recorded | `employment.test.tsx`, `test_salary.py` |
| "Joined on" changed whenever a household edited its profile | The date of the last change was shown | The date of joining is stored | `test_society_management.py` |
| "Your profile is verified" stayed as an alert forever | A state was shown as an alert | Alerts only ask for something that can be done | `test_texts.py`, `dashboards.test.tsx` |
| Errors from the server were in English for Hindi users | Only page texts were translated | Every error has a code and words in Hindi | `test_texts.py` |
| No way back after a forgotten password | Not built | *I forgot my password* | `e2e/accounts.spec.ts` |

## Security

| Problem | Correction | Checked by |
|---|---|---|
| Anybody could enter any phone number as their own | A number counts only after its SMS code, read from Supabase and never from a form | `test_accounts.py` |
| Household Codes could be tried without limit and never expired | 20 tries in 10 minutes, end date, switch off | `test_agencies.py`, `test_schedules.py` |
| A household could place itself in any society, and was counted there | Both sides must agree; only confirmed homes count | `test_society_management.py` |
| The spreadsheet of the salary statement could run formulas: a name that begins with `=` was calculated by Excel | Such cells are written as plain text, in every download | `test_society_management.py` |
| Packages with known vulnerabilities, one of them in the app itself | `zod`, `vitest` and `jsdom` updated | `npm audit`: 0 |
| Android would have copied the login into Google's backup | Backups are switched off for the app | `AndroidManifest.xml` |

## Found while building and testing

| Problem | Correction | Checked by |
|---|---|---|
| A month with an impossible year crashed the server | A clear message instead | `test_planning.py` |
| After logging out and in, Profile opened instead of Home | The old address is forgotten when logging out | `e2e/accounts.spec.ts` |
| Ticks in the list of papers came back after a slow answer | The newest choice wins | `help.test.tsx` |
| The Employment Passport counted months twice when two jobs overlapped | Each month counts once | `test_passport.py` |
| Three errors had no Hindi words | Added, and a test now looks for missing words | `test_texts.py` |
| Saving the household's profile without a society silently refused an invitation | Only an answer is an answer | `test_society_management.py` |
| The first download was large (592 kB main file) | Languages and pages load when needed; the main file is now 223 kB | |
| A page left open during an update would have failed on the next click | It loads the new version by itself | |
| In the phone app, printing, downloads and the back button would have done nothing | The phone's own functions are used | `phone.test.tsx` |
| Browser tests used up the computer's memory | Three browsers at a time | |

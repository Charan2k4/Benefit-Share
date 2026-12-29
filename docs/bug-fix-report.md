# Bug fix report

The newest corrections come first. "Checked by" names the test that fails if the problem returns.

## December 29, 2026: the student's feedback

| Problem | Cause | Correction | Checked by |
|---|---|---|---|
| Nobody knew who approves an agency, a volunteer or a society, and where. Applicants waited for ever at *We are checking your details* | Approving was possible only with commands on the server | An operator account with its own dashboard: applications, invitations, accounts, lost numbers, history | `test_operator.py`, `operator.test.tsx`, `e2e/operator.spec.ts` |
| *Your account is already set up*, without saying which account | The server refused a second role with one general sentence | The page names the role of this login, says why a second one is not possible and what to do. Only after logging in | `auth-pages.test.tsx`, `guards.test.tsx`, `test_onboarding.py` |
| A person could not see which kind of account was open | The role was nowhere on the page | *Signed in as: …* in the header of every page, from the server's answer | `guards.test.tsx`, `e2e/screens.spec.ts` |
| Employers landed at the login for workers, and everybody saw both ways of logging in | One login page with two tabs for all | Workers see only the mobile number, everybody else only email and password. The answer on the first page decides which page opens | `auth-pages.test.tsx`, `e2e/accounts.spec.ts` |
| Somebody who manages a society could register like an agency | One form for both kinds of organisation | Societies join only with an invitation. The page says how to get one. Earlier applications can still be answered | `test_accounts.py`, `test_invitations.py`, `e2e/accounts.spec.ts` |
| A wrong, old, used or taken-back invitation gave the same message | One error for all cases | Four messages, each with the next step | `test_invitations.py`, `test_office_helpers.py` |
| People who help in a society's office had to use the administrator's login | There was no such role | Office helper: invitation, joining, approval by the administrator, up to three rights, end of access, history | `test_office_helpers.py`, `office.test.tsx`, `e2e/operator.spec.ts` |
| A volunteer needed a worker or household account | Volunteering existed only inside other roles | An own registration and area. Offering help from an existing account still works | `test_operator.py`, `volunteers.test.tsx`, `e2e/assistance.spec.ts` |
| A wrong kind of account could only be repaired in the database | No procedure | The operator can let an **unused** worker or household account start again. With a reason, in the history. Accounts with records are never touched | `test_an_unused_account_with_the_wrong_role_can_start_again`, `test_an_account_with_records_keeps_its_role` |
| Two questions of the survey had the same number, and others were missed | The place was stored as a number, while the list of questions became longer or shorter with the answers | The place is stored as the name of the question; the number is counted from the questions that are really shown | `help.test.tsx` *counts every question once* |
| *Save and see the schemes* appeared after the first question, without a word about what that means | The button was always there | A first result after five questions, with how many answers it is based on, and *Continue* or *See the schemes now* | `help.test.tsx`, `e2e/help.spec.ts` |
| Answers were lost when the page was reloaded | Saved only at the end | Saved after every answer. After a reload the survey continues at the same question | `help.test.tsx` *continues at the same question after a refresh* |
| *I am not sure* looked like a wrong answer, and nobody knew what the result makes of it | The result did not say which condition was still open | *Not sure / Skip this one*. The scheme moves to *One more thing to check* and names the open condition. Unknown is never *no* | `test_schemes.py`, `help.test.tsx` |
| *How much does your whole family earn* was understood differently | Unclear words | *How much do all of you earn together in a year? Everyone who lives in your home and earns.* It says why it is asked and that it can be skipped | `help.test.tsx` *says why it asks about money* |
| The question filled the whole screen, and every answer was a box | Large headings and bordered cards | Smaller heading, simple rows with thin lines | pictures of `e2e/help.spec.ts` |
| A new employer read *no worker yet* and did not know how a worker joins | One button without the steps | The first steps with the Household Code: share it, approve the request, enter the salary | `dashboards.test.tsx` |
| Some pages had no way back and no explanation | Each page made its own heading | Every page has a title and one line of explanation; pages outside the menu have *Back* | `guards.test.tsx`, `e2e/screens.spec.ts` |
| The page about a lost number said that the identity *is checked*, but not how | | It says what really happens: the team calls the new number, asks about homes and work, and may ask a household | `auth-pages.test.tsx` |
| A paused account read *Your account is not active. Please contact support* | Support does not exist under that name | *Your account is paused*, by the BenefitShare team, and all records stay | `e2e/operator.spec.ts` |

### Found while working on it

| Problem | Correction | Checked by |
|---|---|---|
| "Volunteers" ran into the word next to it in the operator's menu on small phones | Slightly closer letters in the bottom menu | `e2e/operator.spec.ts` measures the menu on every page |
| Google Play asks for a public address about deleting an account. The page existed only behind the login | `/delete-account`, open to everybody, leads to the right login and then to *Close my account* | `account-pages.test.tsx`, `schedule.test.ts`, `e2e/screens.spec.ts` |
| The first visit to `/privacy` asked for a language before showing the text. A store's reviewer would have seen only that question | The privacy policy, the terms and `/delete-account` open directly | `e2e/screens.spec.ts` |
| The iOS project had no privacy manifest, which Apple requires for `@capacitor/filesystem` | `ios/App/App/PrivacyInfo.xcprivacy`, also in the Xcode project | needs a Mac |
| Links for office helpers would not have opened the Android app | `/register/office` in `AndroidManifest.xml` | needs a phone |

## December 26, 2026

| Problem | Cause | Correction | Checked by |
|---|---|---|---|
| `Failed to resolve import "@capacitor/core" from "src/phone/phoneApp.ts"` | The package was in `package.json`, but `npm install` had not been run after `git pull` | Capacitor stays. `npm run dev`, `build` and `test` first look whether every package is there and say *run npm install* | `scripts/check-install.mjs` |
| A payment looked received although only the household had written it down: on the worker's Home, in the money plan and in the printed statement | Recorded and confirmed amounts were added together | A payment counts as received only after the worker confirmed it. Everything else is shown as waiting or disputed, in every total and on paper | `dashboards.test.tsx`, `test_planning.py`, `e2e/help.spec.ts` |
| A worker could only say that a payment is wrong, not what arrived | There was only one button | *I got a different amount*, *I did not get this money*, *Something else*. The recorded amount stays, the household answers or corrects | `employment.test.tsx`, `test_work_records.py` |
| Corrected work details lost the old value | The row was overwritten | Old and new value are stored and shown in the history | `test_work_records.py` |
| One side could change the working times alone | The change counted at once | New times are a suggestion until the other side agrees. Earlier days keep the old times | `test_work_records.py`, `ending.test.tsx` |
| Ending work was one button | | Seven steps: day, salary, payments, advances, open days, letter, check. The other side confirms the last day | `ending.test.tsx`, `e2e/household.spec.ts` |
| A confirmed work day could not be taken back | | *Undo my confirmation*, kept in the history | `test_work_records.py` |
| Households, societies and agencies needed an email | Only workers had the phone login | Everybody logs in with a mobile number; email is the second way | `auth-pages.test.tsx`, `e2e/accounts.spec.ts` |
| A lost connection showed an error on every part of the page | Each part reported it for itself | One line at the top; the page stays readable and says when it was loaded | `apiClient.test.ts` |
| Long forms were empty after a reload | | What was typed is kept for this window and marked as *not sent yet* | `useDraft.test.tsx` |
| Replacements stood among the placements and were not linked with the leave | One list for everything | Own page. A leave and the search for somebody are one step with the same dates | `test_agencies.py`, `e2e/agency.spec.ts` |
| The monthly report of an agency and the salary statement were wider than a phone | Tables with five columns | Rows that fit; the columns are in the spreadsheet | `e2e/agency.spec.ts`, `e2e/household.spec.ts` |
| Words of the agency's menu ran into each other at the bottom of a phone | Five long words in 360 pixels | Shorter words in the bottom bar. The browser tests now measure the menu on every page | `e2e/screens.spec.ts` |
| Lists of workers, homes and placements could only be scrolled | No search | A search field for more than eight entries | `society.test.tsx` |
| The arrow to the next month did nothing in reports of this month | The tap was ignored without a sign | The arrow is switched off where there is nothing more | `society.test.tsx` |
| The menu of the worker had more than four entries | Every new area got its own | Home, Work, Money, Help. *Help* has four choices | `dashboards.test.tsx` |
| No way to close an account, no privacy policy, no terms | Not built | All three exist. See [authentication.md](authentication.md#closing-an-account) | `test_account_closing.py`, `account-pages.test.tsx` |
| The app kept the login in a readable file of the phone | The same storage as in a browser was used | Android Keystore and iOS Keychain | `papers.test.tsx` |
| The Android and iOS projects did not list the package for the safe login storage | It was added to `package.json`, but `cap sync` had not been run | The project files list it now. `npm run mobile` always updates them | |
| After a worker stopped a passport link, the page still said *Your link is ready* and showed it | The page remembered the link it had just made | The text and the link go away as soon as this link is stopped | `passport.test.tsx`, `e2e/help.spec.ts` |
| Three pages were tested against a time limit that a busy computer misses | The limit was one second | Five seconds. The test does not say less than before | |

# Corrections of the version before (24 December 2026)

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

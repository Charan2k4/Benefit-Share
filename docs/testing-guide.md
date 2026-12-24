# Testing guide

Part 1 are tests you do by hand, for every role and milestone. Part 2 are the automatic tests.

# Part 1: by hand

**Preparation.** Backend and app run (README), the database is up to date, the schemes are loaded, and Supabase has two test
numbers (see [authentication.md](authentication.md#test-numbers-for-development)).

Use one browser profile for each person, so that all can be logged in at once: Chrome > profile picture > *Add*. Make the
windows narrow like a phone: View > Developer > Developer Tools, then Command + Shift + M.

| Person | Role | Login |
|---|---|---|
| Lakshmi | Worker | test number 1 |
| Sunita | Worker | test number 2 |
| Ravi | Household | email |
| Meera | Second household | email |
| Anita | Society | email |
| Asha | Staffing agency | email |

Emails: Supabase's own service sends only to members of your Supabase organisation. Many mail services accept
`name+ravi@…` for several accounts with one mailbox. With `seed-demo` the accounts and their data are already there.

## M1 and M2: start, login, roles

| # | Who | Do | Expect |
|---|---|---|---|
| 1 | new | Open the app | First question: the language, each in its own script |
| 2 | Lakshmi | *I work in homes*, number, wrong code `000000` | "This code is not correct" |
| 3 | Lakshmi | The right code, then the name | Home greets her by name. No email was needed |
| 4 | Lakshmi | Reload. Close the browser, open it again | Still logged in |
| 5 | Lakshmi | Open `/employer/dashboard` in the address bar | "This page is not for your account" |
| 6 | Ravi | Register. Try to log in before opening the email | Not possible. After the link it is |
| 7 | Ravi | *I forgot my password* | Email, new password, login works |
| 8 | Anita, Asha | *I manage a society or a staffing agency*, fill in the form | "We are checking your details". No access |
| 9 | operator | `list-applications`, `approve-application` for both | *Check again* opens their Home |
| 10 | all | Log out (Profile), press the browser's Back button | No private page appears |

## M3: profile and language

| # | Who | Do | Expect |
|---|---|---|---|
| 11 | Lakshmi | Change the language at the top | Everything changes at once, also after a new login |
| 12 | Lakshmi | Profile: place and work, save, reload | Kept |
| 13 | Lakshmi | Profile: add a backup email | Counts only after the link was opened |
| 14 | all | Every page at 320 to 400 pixels width | Nothing is cut off, no sideways scrolling |

## M4: households

| # | Who | Do | Expect |
|---|---|---|---|
| 15 | Ravi | Profile: name the household. Requests: Household Code, QR code, WhatsApp | The same code everywhere |
| 16 | Lakshmi | *My Households*: scan the QR code, or type the code | Name of the household, then *Yes, send my request* |
| 17 | Ravi | Requests: *Approve* with work, start on the first of last month, times, salary 6000 | Lakshmi sees it and confirms the details |
| 18 | Ravi | Decline a request of Sunita with a reason, then approve a new one | Sunita sees the reason |
| 19 | Meera | Connect Lakshmi too, salary 3000 | Lakshmi has two households, each with its own page |
| 20 | Ravi | Make a new code. Lakshmi uses the old one | The old code does not work any more |
| 21 | both | *Employment letter* > *Print or save as PDF* | Both can open it |

## M5: salary (Ravi and Lakshmi, last month)

| # | Do | Expect |
|---|---|---|
| 22 | Record a payment of 4000 | Still to be paid: ₹2,000 |
| 23 | Record a payment of 2500 | Refused: more than is still due |
| 24 | Advance of 1000 today. Deduct 500 from **this** month | This month: ₹5,500 to be paid. Advance: ₹500 left |
| 25 | Bonus of 500 | Shown on its own. What is due stays the same |
| 26 | Cancel the bonus with a reason | It stays visible, crossed out |
| 27 | Lakshmi: *Not correct* on the payment, with a note | Ravi sees the note on Home |
| 28 | Lakshmi: Earnings, last month | Due 9,000 in two households, paid 4,000 |
| 29 | Lakshmi: tap *Send* twice quickly on any form | Only one record |
| 30 | Salary statement: print, and download the spreadsheet | The numbers are the same as in the app |

## M6: attendance and leave

| # | Who | Do | Expect |
|---|---|---|---|
| 31 | Lakshmi | Home: *Start work*, later *Finish work* | Home shows how long she worked |
| 32 | Lakshmi | Open the household's days and add yesterday | "The family has not confirmed this yet." |
| 33 | Ravi | Confirm the day. Question another one | Lakshmi sees both |
| 34 | Lakshmi | Ask for leave next week in both households | Ravi and Meera answer separately |
| 35 | Ravi | Enter a household holiday | It is in both calendars |
| 36 | both | Look at the salary | Attendance and leave did not change it |

## M7: schemes, money, passport (Lakshmi)

| # | Do | Expect |
|---|---|---|
| 37 | Help > government schemes, answer the questions | "May suit you", never "you will get it". Date of the last check, link to the official page |
| 38 | Tick the papers she has | The list shows what is missing. No copy is uploaded |
| 39 | Enter an expense and a savings goal, put money in | Money in, money out and what is left |
| 40 | Employment Passport: make a link, open it in another browser | Only the parts she chose. After *Stop* the link is dead |
| 41 | Ravi, Anita, Asha: look for her expenses and savings | Nowhere |

## M8: help

| # | Who | Do | Expect |
|---|---|---|---|
| 42 | Lakshmi | Ask Ravi for help with 5000 for school | Meera does not see it unless she was asked |
| 43 | Ravi | Promise 2000, then write down 2000 as given | The salary is unchanged |
| 44 | Lakshmi | Confirm the money | 2,000 of 5,000 |
| 45 | Meera | Profile > *Volunteer*: city, areas and kind of help | Waiting for approval |
| 46 | operator | `list-volunteers`, `approve-volunteer --id … --identity-checked` | Meera sees matching requests without names or numbers |
| 47 | Lakshmi | Ask for help with papers, then accept Meera | Only now both see each other's number |

Before approving a volunteer: speak to the person, check who they are, and explain the rules (no money, no original papers,
no photos of papers).

## M9: society and agency

| # | Who | Do | Expect |
|---|---|---|---|
| 48 | Ravi | Profile: choose the society and the flat | Anita is asked and accepts |
| 49 | Anita | Homes: add a building, invite Meera's home with its code | Meera is asked |
| 50 | Anita | Workers: add Sunita by number, connect her with Ravi's home | First Sunita says yes, then Ravi |
| 51 | Anita | Enter housekeeping staff with job and times; record an identity check | No field for wages or document numbers |
| 52 | Anita | Report: print and download | Counts and names. No money, no phone numbers |
| 53 | Asha | Add Sunita, offer her a placement at Meera's home | Nothing happens before Sunita and then Meera agree |
| 54 | Sunita | Decline once, accept once | Both are possible |
| 55 | Asha | Look for salary, other homes, passport | Nothing |
| 56 | Sunita | Leave the agency | The history stays |

## M10: safety and phones

| # | Do | Expect |
|---|---|---|
| 57 | Copy the address of Lakshmi's work page into Meera's window | "Not found" |
| 58 | Stop the backend, press *Save* on a form | A clear message, and what you typed is still there |
| 59 | Install the website, switch the internet off, open it | It opens and says it cannot reach the server |
| 60 | The checklists in [deployment.md](deployment.md) and [mobile-app.md](mobile-app.md) | |

# Part 2: automatic tests

## Quick, nothing to set up

```bash
cd backend && source .venv/bin/activate
ruff check . && ruff format --check .
pytest                                # SQLite; 140 tests are skipped, they need PostgreSQL

cd ../frontend
npm run lint && npm run typecheck && npm test && npm run build
```

## With a real PostgreSQL: migrations, triggers, access rules

**Never use the address of your Supabase project.** These tests delete everything in the database they get. They need a
superuser, because they switch triggers off while cleaning up; a PostgreSQL from Homebrew makes you one.

```bash
brew install postgresql@17 && brew services start postgresql@17
export PATH="$(brew --prefix postgresql@17)/bin:$PATH"
createdb benefitshare_test
cd backend && source .venv/bin/activate
TEST_DATABASE_URL="postgresql+psycopg://$(whoami)@localhost:5432/benefitshare_test" pytest
```

## In a real browser: all four roles together

17 stories (register, work together, salary, leave, help, society …) and three tests of the installed app, on a phone-sized
Chrome with the real backend. Only Supabase Auth is replaced by a stand-in, so no SMS or email is sent.

```bash
cd frontend
export E2E_DATABASE_URL="postgresql://$(whoami)@localhost:5432/postgres"
npm run test:e2e
npx playwright test society           # only one file
```

* Needs Google Chrome. Takes about two minutes and starts everything itself. The ports 8100, 8101 and 4173 must be free.
* It makes its own database `benefitshare_e2e` and refuses any server that is not on this computer.
* Three browsers run side by side. If the Mac has little memory: `npx playwright test --workers=1`.
* `frontend/node_modules/.e2e/screens/` has pictures of every page in English and Hindi. The tests also check each
  page for sideways scrolling, buttons that are too small, and missing translations.

## What the automatic tests do not cover

Real SMS and email, WhatsApp delivery, the camera of a real phone, the Android and iOS apps on a device, and the hosted
website. Those are in the checklists above.

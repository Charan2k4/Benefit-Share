# Testing guide

Part 1 are tests you do by hand, for every role and milestone. Part 2 are the automatic tests.

# Part 1: by hand

A shorter list for each of the seven roles, with evidence to keep, is in
[OWNER_MANUAL_COMPLETION_GUIDE.md](OWNER_MANUAL_COMPLETION_GUIDE.md#11-final-test-by-hand). This one covers every feature.

**Preparation.** Backend and app run (README), the database is up to date (`alembic current` shows
`0013_roles_and_office_helpers`), the schemes are loaded, Supabase has a test number for each worker (see
[authentication.md](authentication.md#test-numbers-for-development)), and there is an
[operator](authentication.md#the-platform-operator). Use a test project, not one with real people.

Use one browser profile for each person, so that all can be logged in at once: Chrome > profile picture > *Add*. Make the
windows narrow like a phone: F12, then Control + Shift + M (Mac: Command + Option + I, then Command + Shift + M).

| Person | Role | Login |
|---|---|---|
| Lakshmi | Worker | test number 1 |
| Sunita | Worker | test number 2 |
| Ravi | Household | email |
| Meera | Second household | email |
| Anita | Society administrator | email, by invitation |
| Kiran | Office helper of the society | email, by invitation |
| Asha | Staffing agency | email |
| Dev | Volunteer | email |
| Team | Platform operator | made with `create-operator` |

Emails: Supabase's own service sends only to members of your Supabase organisation. Many mail services accept
`name+meera@…` for several accounts with one mailbox. With `seed-demo` the accounts and their data are already there.

## M1 and M2: start, login, roles

| # | Who | Do | Expect |
|---|---|---|---|
| 1 | new | Open the app | First question: the language, each in its own script |
| 2 | Lakshmi | *I work in homes*, number, wrong code `000000` | "This code is not correct" |
| 3 | Lakshmi | The right code, then the name. *Continue* without the tick, then with it | First "Please tick the box first.", then Home greets her by name. No email was needed |
| 4 | Lakshmi | Reload. Close the browser, open it again | Still logged in |
| 5 | Lakshmi | Open `/employer/dashboard` in the address bar | "This page is not for your account" |
| 6 | Ravi | *Someone works in my home* > *Join*, email, link in the email, name | Home of a household with the first steps. *Signed in as: Employer*. Nobody has to approve |
| 7 | Meera | Create an account with an email. Log in before opening the email | Not possible. After the link it is |
| 8 | Meera | *I forgot my password* | Email, new password, login works |
| 9 | Ravi | Still logged in, open `/register?as=staffing_agency` | "You already have an account", with the role of this login. Nothing changes |
| 10 | Asha | *I manage a residential society or staffing agency* > *I run a staffing agency*, email, form | "Your application is waiting for review." No access |
| 11 | Team | `/login?for=operator` > *Agencies*: refuse with a reason. After Asha sent it again: approve | Asha reads the reason; later *Check again* opens her Home |
| 11a | Team, Anita | *Societies* > add a society, invite Anita. Anita opens the link | She is in at once. The same link a second time: "already used" |
| 11b | Anita, Kiran | *Office helpers* > invite Kiran, who joins. Then approve *Homes* only | Before: "Waiting for approval" and nothing else. After: homes, but not workers |
| 11c | Team | *Accounts* > Meera > pause, later let it work again | "Your account is paused". Afterwards everything is still there |
| 11d | all but Team | Open `/operator/dashboard` | "This page is not for your account" |
| 12 | any | Phone provider off in Supabase, then ask for a code | The app says that no code was sent. It never lets anybody in |
| 13 | all | Log out (Profile), press the browser's Back button | No private page appears |

## M3: profile, Home and language

| # | Who | Do | Expect |
|---|---|---|---|
| 14 | Lakshmi | Change the language at the top | Everything changes at once, also after a new login |
| 15 | Lakshmi | Profile: place and work, save, reload | Kept |
| 16 | Lakshmi | Look at the menu | Four entries: Home, Work, Money, Help |
| 17 | all | *Needs you today* on Home, after some of the tests below | Only what waits for this person. A tap leads to the place |
| 18 | all | *What you have done with BenefitShare* | Numbers from their own records |
| 19 | all | Every page at 320 to 400 pixels width | Nothing is cut off, no sideways scrolling |

## M4: households

| # | Who | Do | Expect |
|---|---|---|---|
| 20 | Ravi | Profile: name the household. Requests: Household Code, QR code, WhatsApp | The same code everywhere |
| 21 | Lakshmi | Work: scan the QR code, or type the code | Name of the household, then *Yes, send my request* |
| 22 | Ravi | Requests > *Approve*: work, first of last month, times; salary 6000; last look | Three steps. Nothing is saved before the last *Approve* |
| 23 | Lakshmi | Work > the home: *Yes, this is correct* | *Confirmed by both* |
| 24 | Ravi | Decline a request of Sunita with a reason, then approve a new one | Sunita sees the reason |
| 25 | Meera | Connect Lakshmi too, salary 3000 | Lakshmi has two households, each with its own page |
| 26 | Ravi | Make a new code. Lakshmi uses the old one | The old code does not work any more |
| 27 | Lakshmi | *Something is not right* > First day of work, enter another day | Ravi can take the value over, correct it himself, or say why it stays. The old value stays in the history |
| 28 | Ravi | *Create the employment letter*, then change the work | Lakshmi can open and print it. The letter says that a detail changed after it was created |
| 29 | Lakshmi | Write down earlier work | "Entered by the worker". Never *confirmed* |

## M5: salary (Ravi and Lakshmi, last month)

| # | Do | Expect |
|---|---|---|
| 30 | Record a payment of 4000 | "Please check once more" with name and amount. After saving: still to be paid ₹2,000 |
| 31 | Lakshmi: Home and Money, before she answers | "₹4,000 is recorded as paid. Did you get it?" It is **not** counted as received |
| 32 | Lakshmi: *Yes, correct* | Now it is received. *Confirmed by both* |
| 33 | Record a payment of 2500 | Refused: more than is still due |
| 34 | Record 1500. Lakshmi: *No, not correct*, *I got a different amount*, 1000 | *Disputed*. Ravi can correct the amount or answer. The old record stays visible |
| 35 | Advance of 1000. Take 500 of it back from the salary of this month | Advance: ₹500 left. This month is ₹500 less |
| 36 | Bonus of 500 | Shown on its own. What is due stays the same |
| 37 | Cancel the bonus with a reason | It stays visible, crossed out |
| 38 | Lakshmi: Money, last month | Both households, each with what is received and what is still to come |
| 39 | Tap *Save* twice quickly on any form | Only one record |
| 40 | Salary statement: print, and download the spreadsheet | The numbers are the same as in the app |

## M6: attendance, leave, working times

| # | Who | Do | Expect |
|---|---|---|---|
| 41 | Lakshmi | Home: *Start work*, later *Finish work* | Ravi's Home shows when she started |
| 42 | Lakshmi | Open the household's days and add yesterday | Waiting for confirmation |
| 43 | Ravi | Confirm the day. Question another one. Undo the confirmation | Lakshmi sees all three in the history |
| 44 | Lakshmi | Ask for leave next week in both households: kind *Sick*, with a reason for the family | Ravi and Meera answer separately and see only what she wrote |
| 45 | Ravi | Suggest new working times | They count only after Lakshmi said yes. Earlier days keep the old times |
| 46 | Ravi | Enter a household holiday | It is in both calendars |
| 47 | both | Look at the salary | Attendance and leave did not change it |

## M7: Help (Lakshmi)

| # | Do | Expect |
|---|---|---|
| 48 | Help > government schemes, answer the questions. Skip one. Reload in the middle | *Question 1 of …* without a number twice. After five answers a first result; *Continue* goes on. A skipped question never counts as "no". "May be relevant to you", never "you will get it". Date of the last check, link to the official page |
| 49 | Help > Papers: tick the papers she has | The schemes show what is missing |
| 50 | Help > Papers > *Copies of my papers*: photo of a paper that is not real | Saved, opened, deleted. A file over 5 MB or a Word file is refused |
| 51 | Supabase > Storage > `worker-files`: copy the address of the file into another browser | Does not open |
| 52 | Help > Money > money plan: an expense. Savings: a goal, put money in | Only confirmed payments count as money in |
| 53 | Help > Employment Passport: tick a home, look at it, make a link, open it in another browser | Only what she ticked. After *Stop this link* it is dead |
| 54 | Ravi, Anita, Asha: look for her expenses, savings, papers | Nowhere |

## M8: help from others

| # | Who | Do | Expect |
|---|---|---|---|
| 55 | Lakshmi | Help > Money > Help with money: 5000 for school, ask only Ravi | A last look: "These homes will see it". Meera sees nothing |
| 56 | Ravi | Promise 2000, then write down 2000 as given | The salary is unchanged |
| 57 | Lakshmi | Confirm the money | "You got ₹2,000 so far." Not before |
| 58 | Lakshmi | Share one copy of a paper with Ravi, stop it again | Ravi can open this one copy, and only until she stops it |
| 59 | Dev | First page: *I want to help workers with papers and forms* > *Join*, email, city, areas and kind of help | Waiting for approval |
| 60 | Team | *Volunteers* > approve, with *I spoke to this person* | Dev sees matching requests without names or numbers |
| 61 | Lakshmi | Help > Papers > help with papers, then accept Dev | Only now both see each other's number |
| 62 | Lakshmi | *Everything is done* | The numbers are gone again |

Before approving a volunteer: speak to the person, check who they are, and explain the rules (no money, no original papers,
no photos of papers).

## M9: society, agency, messages

| # | Who | Do | Expect |
|---|---|---|---|
| 63 | Ravi | Profile: choose the society and the flat | Anita is asked and accepts |
| 64 | Anita | Homes: add a building, invite Meera's home with its code | Meera is asked |
| 65 | Anita | Workers: add Sunita by number, connect her with Ravi's home | First Sunita says yes, then Ravi |
| 66 | Anita | Enter housekeeping staff with job and times; record an identity check with a 12-digit number in the note | The number is refused. No field for wages |
| 67 | Anita | Report: print and download | Counts and names. No money, no phone numbers |
| 68 | Asha | Workers: ask Sunita. Placements: suggest her to Meera | Nothing happens before Sunita and then Meera agree |
| 69 | Asha | *On leave* for Sunita, with *Find somebody for this time*. Replacements: suggest Lakshmi | Meera needs to agree. Lakshmi comes only for these days |
| 70 | Asha | *Working today* and *Reports* | Who works where. No wages |
| 71 | Sunita | Leave the agency | The history stays |
| | Anita, Asha | With more than eight entries on *Workers* or *Homes*: type a part of a name, number or flat | Only what fits is shown |
| 72 | Lakshmi | Profile > messages outside the app | WhatsApp and SMS are off until she switches them on. Not offered if the backend has no provider |

## M10: privacy and safety

| # | Do | Expect |
|---|---|---|
| 73 | Copy the address of Lakshmi's work page into Meera's window | "Not found" |
| 74 | Type something in a long form, reload the page | The text is still there, marked as not sent yet |
| 75 | Stop the backend, press *Save* on a form | A clear message, and what you typed is still there |
| 76 | Install the website, switch the internet off, open it | It opens and says that there is no connection. No old salary or names |
| 77 | *Privacy policy* and *Terms of use* at the bottom of the first page, and `/delete-account` without a login | Both languages. No gaps marked any more, once `VITE_OPERATOR_…` and `VITE_GRIEVANCE_…` are set |
| 78 | Ravi: end the work of Lakshmi | Seven steps with everything that is still open. Lakshmi confirms the last day. Both still see all records |
| 79 | Sunita: Profile > *Close my account*, then *Keep my account* | What is deleted and what is kept, the date, and a way back |
| 80 | Close a test account. After seven days run `python -m app.cli run-jobs` | Login does not work. The household still has the work records, without the name |
| 81 | The checklists in [deployment.md](deployment.md) and [mobile-app.md](mobile-app.md) | |

# Part 2: automatic tests

## Quick, nothing to set up

```bash
cd backend && source .venv/bin/activate
ruff check . && ruff format --check .
pytest                                # SQLite; 157 tests are skipped, they need PostgreSQL

cd ../frontend
npm run lint && npm run typecheck && npm test && npm run build
```

On Windows activate with `.\.venv\Scripts\Activate.ps1` and enter the commands one by one: older PowerShell versions do not know `&&`.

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

## In a real browser: all seven roles together

25 tests on a phone-sized Chrome with the real backend: joining and logging in, the operator's approvals, office helpers, work together from the invitation to the end, salary,
leave, schemes, help, volunteers, society, agency, every page in both languages, and the installed app. Only Supabase Auth is
replaced by a stand-in, so no SMS or email is sent.

```bash
cd frontend
export E2E_DATABASE_URL="postgresql://$(whoami)@localhost:5432/postgres"
npm run test:e2e
npx playwright test society           # only one file
```

* Needs Google Chrome. Takes about six minutes and starts everything itself. The ports 8100, 8101 and 4173 must be free.
* It makes its own database `benefitshare_e2e` and refuses any server that is not on this computer.
* Three browsers run side by side, which needs about 6 GB of free memory and some free space on the system drive. If a test stops with *out of memory* or
  *Unable to capture screenshot*: `npx playwright test --workers=1`, and close other programs.
* `frontend/node_modules/.e2e/screens/` has pictures of every page in English and Hindi. The tests also check each
  page for sideways scrolling, buttons that are too small, and missing translations.

## What the automatic tests do not cover

Real SMS and email, WhatsApp delivery, Supabase Storage, the camera of a real phone, the Android and iOS apps on a device, and the
hosted website. Those are in the checklists above.

# What is still missing

The code for M1 to M10 is written and tested on a computer. This list is everything that needs your accounts, your decisions or
a real phone. Work from top to bottom.

## Needed to use the new version at all

| # | What | Where |
|---|---|---|
| 1 | `npm install` in `frontend/` (three new packages) | [README](../README.md) |
| 2 | Back up and update the database (0012 and 0013), then `load-schemes` | [database/README.md](../database/README.md#update-supabase) |
| 3 | Supabase: switch on the **Phone** provider and add test numbers | [authentication.md](authentication.md#test-numbers-for-development) |
| 4 | Supabase: `/verify-email` and `/reset-password` in the redirect URLs | [README](../README.md#5-settings-in-the-supabase-dashboard-once) |
| 5 | Work through the manual test once on your project | [testing-guide.md](testing-guide.md) |

Do 1 and 2 together. The new backend does not work with the old database, and the old one does not know the new tables.

## Needed before real people use it

| # | What | Needs | Guide |
|---|---|---|---|
| 6 | Real SMS codes for the login | Account at an SMS provider, SMS limit in Supabase, code valid for 10 minutes, for India DLT registration | [authentication.md](authentication.md#real-sms) |
| 7 | Real login emails | Your own SMTP service in Supabase | [authentication.md](authentication.md#email-and-password) |
| 8 | **Your details** in the privacy policy and the terms | Name, address, grievance officer, in `frontend/.env`. Until then the pages mark the gaps | `frontend/.env.example` |
| 9 | **Legal check** of both texts | A lawyer who knows India's Digital Personal Data Protection Act. The texts describe what the app really does, but nobody with legal training has read them | `frontend/src/legal/` |
| 10 | Hosting | Accounts at Render and Vercel, their addresses in Supabase | [deployment.md](deployment.md) |
| 11 | Reminders, messages and account deletions on time | A paid Render plan, or a scheduler that runs `run-jobs` | [deployment.md](deployment.md) |
| 12 | Closing accounts | `SUPABASE_SECRET_KEY` where `run-jobs` runs. Never in the frontend. Without it nothing is deleted, and `list-deletions` shows who is waiting | [authentication.md](authentication.md#closing-an-account) |
| 13 | Backups | A Supabase plan with backups, or a regular `pg_dump` | [database/README.md](../database/README.md) |
| 14 | Hindi | A native speaker reads all texts. They were written with care, but not checked by one | `frontend/src/i18n/hi/`, `frontend/src/legal/` |
| 15 | Government schemes | Compare all 13 with the official pages again. Three are marked in the app as *please check*: cooking gas, own home, school scholarship | see below |

## Optional

| # | What | Needs | Guide |
|---|---|---|---|
| 16 | Automatic WhatsApp messages | Meta Business account, phone number, 51 approved texts in 2 languages, webhook | [whatsapp-setup.md](whatsapp-setup.md) |
| 17 | News by SMS | Twilio account and sender, for India DLT registration | [whatsapp-setup.md](whatsapp-setup.md#sms-for-news-about-work-and-money) |
| 18 | A demo website | A second Supabase project and `DEMO_MODE=true` | [deployment.md](deployment.md#a-demo-website) |
| 19 | Moving a lost number, sample accounts | `SUPABASE_SECRET_KEY` in `backend/.env` on the operator's computer | [authentication.md](authentication.md#lost-number) |

## Android and iOS

| # | What | Needs |
|---|---|---|
| 20 | Build and try the Android app | Android Studio (free), a phone |
| 21 | Build and try the iOS app | A Mac with Xcode, an iPhone |
| 22 | App ID `in.benefitshare.app` | Your decision **before** the first release: it can never change |
| 23 | Google Play | Developer account (paid once), signing key, closed test with 12 people for 14 days for new personal accounts, the address of the privacy policy |
| 24 | App Store | Apple Developer Program (paid yearly), signing certificates made by Xcode, the address of the privacy policy |
| 25 | Links that open the app | Two files on the website, *Associated Domains* in Xcode |

Steps: [mobile-app.md](mobile-app.md). Both stores require that people can delete their account in the app. This is built; number 12
must work before you hand in the app.

## Decisions that were made for you

The specification left these open. Tell the developer if you want one changed.

* **After closing an account, work and salary records stay without the name**, because the other side needs them too.
* **Closing takes seven days**, and a login within the last 10 minutes is needed to ask for it.
* **Copies of papers** are only for the worker. The worker can share a single copy with a volunteer they accepted or a home they asked
  for help, until they stop it or the help is over. No society or agency can open one. At most 5 MB each, a photo or a PDF.
* **A payment is received only when the worker says so.** Nothing is confirmed automatically, however long it takes.
* **New working times need the yes of the other side.**
* **A household is one account.** Two people of a family share one login.
* **Attendance never changes the salary.** Money for missed or extra days is entered by the household as a visible record.
* **Volunteers** are approved by the operator and can come from every role. They see open requests of their area without name, number or
  details, so that they can offer help. Everything else only after the worker accepts them.
* **Societies and agencies** never see wages, also not of their own housekeeping staff.
* **The demo** can only be looked at. Nothing a visitor enters is saved.
* **No push notifications.** Messages are in the app and, if set up, on WhatsApp or by SMS.
* **No CAPTCHA** for SMS codes. Supabase's limits protect until then; see [authentication.md](authentication.md#real-sms).
* **Schemes of single states** are not included. The app links to myscheme.gov.in.

## Keeping the schemes up to date

The facts are in `backend/app/data/welfare_schemes.json`, with the official pages they come from. Look at them every few months:
open each address under `sources`, compare the conditions and amounts, change the text in English **and** Hindi, set
`last_verified_on` to today, and run `python -m app.cli load-schemes`. If something is unclear, set `needs_check`; the app then tells
the worker to ask first. Never write that somebody *will get* a benefit: only the office decides.

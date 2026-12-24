# What is still missing

The code for M1 to M10 is written and tested on a computer. This list is everything that needs your accounts, your decisions or
a real phone. Work from top to bottom.

## Needed to use the new version at all

| # | What | Where |
|---|---|---|
| 1 | Back up and update the database (migrations 0006 to 0011), then `load-schemes` | [database/README.md](../database/README.md) |
| 2 | Supabase: switch on the **Phone** provider and add test numbers | [authentication.md](authentication.md#test-numbers-for-development) |
| 3 | Supabase: add `/reset-password` to the redirect URLs, next to `/verify-email` | [README](../README.md#5-settings-in-the-supabase-dashboard-once) |
| 4 | Work through the manual test once on your project | [testing-guide.md](testing-guide.md) |

## Needed before real people use it

| # | What | Needs | Guide |
|---|---|---|---|
| 5 | Real SMS for workers | Account at an SMS provider, DLT registration for India, SMS limit in Supabase, code valid for 10 minutes | [authentication.md](authentication.md#real-sms) |
| 6 | Real login emails | Your own SMTP service in Supabase | [authentication.md](authentication.md) |
| 7 | Hosting | Accounts at Render and Vercel, their addresses in Supabase | [deployment.md](deployment.md) |
| 8 | Reminders without gaps | A paid Render plan, or a scheduler that runs `run-jobs` | [deployment.md](deployment.md) |
| 9 | Backups | A Supabase plan with backups, or a regular `pg_dump` | [database/README.md](../database/README.md) |
| 10 | Two texts on public pages: privacy policy and terms | Your decision, ideally with legal advice (India's Digital Personal Data Protection Act) | |
| 11 | Hindi | A native speaker reads all texts. They were written with care, but not checked by one | `frontend/src/i18n/hi/` |
| 12 | Government schemes | Compare all 12 with the official pages again. Two are marked in the app as *please check*: cooking gas and own home | see below |

## Optional

| # | What | Needs | Guide |
|---|---|---|---|
| 13 | Automatic WhatsApp messages | Meta Business account, phone number, 36 approved texts in 2 languages, webhook | [whatsapp-setup.md](whatsapp-setup.md) |
| 14 | `approve-recovery` and `seed-demo` | `SUPABASE_SECRET_KEY` in `backend/.env` on the operator's computer only | |

## Android and iOS

| # | What | Needs |
|---|---|---|
| 15 | Build and try the Android app | Android Studio (free), a phone |
| 16 | Build and try the iOS app | A Mac with Xcode, an iPhone |
| 17 | App ID `in.benefitshare.app` | Your decision **before** the first release: it can never change |
| 18 | Google Play | Developer account (paid once), signing key, closed test with 12 people for 14 days for new personal accounts |
| 19 | App Store | Apple Developer Program (paid yearly), signing certificates made by Xcode |
| 20 | Links that open the app | Two files on the website, *Associated Domains* in Xcode |
| 21 | **Deleting an account in the app** | Both stores require it. Not built, because it needs your decision: work and salary records belong to the household too, so what is deleted and what stays without a name? |

Steps for 15 to 20: [mobile-app.md](mobile-app.md).

## Decisions that were made for you

Tell the developer if you want one changed.

* **No copies of papers are stored.** Workers tick which papers they have. The scope document mentions file storage; leaving it out
  protects workers best, and nothing in the app needs the files.
* **A household is one account.** Two people of a family share one login.
* **Attendance never changes the salary.** Money for missed or extra days is entered by the household as a visible record.
* **Volunteers** are approved by the operator, can come from every role, and see names and numbers only after the worker accepts.
* **Societies** never see wages, also not of their own housekeeping staff.
* **Insurance and pension contributions** by households are entered as help with money, apart from the salary.
* **No push notifications.** Messages are in the app and, if set up, on WhatsApp.
* **A CAPTCHA** for SMS codes is not built. Supabase's limits protect until then.

## Keeping the schemes up to date

The facts are in `backend/app/data/welfare_schemes.json`, with the official pages they come from. Look at them every few months:
open each address under `sources`, compare the conditions and amounts, change the text in English **and** Hindi, set
`last_verified_on` to today, and run `python -m app.cli load-schemes`. If something is unclear, set `needs_check`; the app then tells
the worker to ask first. Never write that somebody *will get* a benefit: only the office decides.

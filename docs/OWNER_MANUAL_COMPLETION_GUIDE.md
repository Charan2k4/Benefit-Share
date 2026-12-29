# Owner guide: what only you can do

The program is written. This guide covers everything that needs your accounts, your passwords, your phone or your decision. Nothing in it
was done for you: no migration was applied, no message was sent, nothing was deployed.

**How to read a task.** Every task has the same points: *What*, *Why*, *Open* (the website), *Go to*, *Set* (setting and value), *Variable and file*,
*Command*, *Done when*, *Check*, *If it fails*. "None" means that there is nothing to do for this point.

**Order**

| Before | Tasks | Time-critical |
|---|---|---|
| testing on your computer | 0, 1.1 to 1.9, 5, then 11 | |
| other people use it (deployment) | 2, 4, 7, 6, 1.7 again, 10 | Start the DLT registration (2.2) early: other companies decide how long it takes |
| the Android release | 8, 10 | New personal Google accounts need a closed test of 14 days |
| the iPhone release | 9, 10 | Needs a Mac |
| optional | 3 (WhatsApp) | Meta checks your business |

**Three rules for secrets**

1. Passwords and keys go only into `backend/.env`, `frontend/.env.local`, or the settings page of Render and Vercel. Never into the code, a chat, an
   email or GitHub. Both files are ignored by Git.
2. Never put these into anything that starts with `VITE_`: the database password, `sb_secret_…`, the `service_role` key, Meta or Twilio tokens.
   Everything with `VITE_` can be read by every visitor.
3. If a secret was shown to somebody: make a new one on the website where it came from, replace it, and delete the old one.

Website menus change. If a name is slightly different from this guide, look for the closest one, or use the linked page.

---

# 0. Prepare your computer

- **What:** free space, the right folder, new packages.
- **Why:** drive C: had about **250 MB free** on 28 December 2026. Builds and browsers stop with "out of memory" or "no space left". Android
  Studio alone needs 10 GB or more.
- **Open:** Windows Settings.
- **Go to:** System > Storage > *Cleanup recommendations*. Then *Installed apps* for programs you do not need.
- **Set:** at least 10 GB free on C: (20 GB if you want to build Android). Your drive D: has space for the Android tools, see task 8.
- **Variable and file:** none.
- **Command**, in PowerShell. Every other task starts in one of these two folders:

```powershell
# Window 1: backend
cd "D:\CreatED\Gyaana Khanna - Benefit share\Benefit Share Project\backend"
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt

# Window 2: app
cd "D:\CreatED\Gyaana Khanna - Benefit share\Benefit Share Project\frontend"
npm install
```

- **Done when:** both end without red text, and the first window shows `(.venv)` in front of the line.
- **Check:** `python --version` shows 3.11 or newer, `node -v` shows v22.13 or newer.
- **If it fails:** *running scripts is disabled*: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, once. *ENOSPC* or *no space left*: free more space on C:.

---

# 1. Supabase

Everything in this part is at <https://supabase.com/dashboard> > your project.

## 1.1 Back up the database

- **What:** a complete copy of your data in a file.
- **Why:** the next task changes the live database. There is no command that goes back. The backup is the way back.
- **Open:** the Supabase dashboard, your project.
- **Go to:** button **Connect** at the top > **Session pooler**. You need the host and the user from there. On a paid plan also: *Database > Backups*.
- **Set:** nothing.
- **Variable and file:** none.
- **Command.** `pg_dump` came with PostgreSQL on your computer. Replace host and user; it asks for the database password and shows nothing while you type:

```powershell
$dump = "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"
$file = "D:\benefitshare-backup-$(Get-Date -Format yyyy-MM-dd-HHmm).sql"
& $dump -h aws-0-YOUR-REGION.pooler.supabase.com -p 5432 -U postgres.YOUR-PROJECT-REF -d postgres --schema=public --file=$file
```

- **Done when:** the command ends without a message and the file exists.
- **Check:** this prints a number above 40 (one for every table):

```powershell
(Select-String -Path $file -Pattern "^COPY public\.").Count
```

- **If it fails:** *password authentication failed*: the user must be `postgres.` followed by your project reference, not only `postgres`. A forgotten password: *Project
  Settings > Database > Reset database password*, then change `DATABASE_URL` too. *could not translate host name*: copy the host again. *Network is unreachable*: you
  used the direct address; take the Session pooler.
- **Keep the file private.** It contains names, numbers and salaries. Do not put it into the project folder.

## 1.2 See which migrations are waiting

- **What:** compare your database with the program.
- **Why:** so that you know what the next step will do.
- **Open:** nothing, this is in PowerShell.
- **Go to:** window 1 (`backend`, `(.venv)` active).
- **Set:** nothing.
- **Variable and file:** `DATABASE_URL` in `backend/.env` must be your live project.
- **Command:**

```powershell
alembic current
alembic history -r current:head
```

- **Done when:** the first line shows `0010_society_management`. The second command lists three newer ones:

| Alembic | SQL file in `database/migrations/` | Adds |
|---|---|---|
| `0011_shared_records_and_consent` | `0012_…` | letters, corrections, consent, closing an account |
| `0012_private_file_storage` | `0013_…` | the private place for copies of papers |
| `0013_roles_and_office_helpers` | `0014_…` | operator, volunteer and office helper |

- **Check:** open the three SQL files. They add tables, columns and rules. None removes a table or a record.
- **If it fails:** *Can't locate revision*: your code is older than the database, `git pull`. *could not connect*: see 1.1.

## 1.3 Apply the migrations

- **What:** run the three waiting migrations on your live database.
- **Why:** the new version does not work without them. Operator, volunteers and office helpers cannot be saved.
- **Open / Go to:** window 1. Stop the running backend first (Control + C).
- **Set:** nothing.
- **Variable and file:** `DATABASE_URL` in `backend/.env`.
- **Command** (only after 1.1):

```powershell
alembic upgrade head
python -m app.cli load-schemes
```

- **Done when:** three lines *Running upgrade …*, and `13 schemes are in the app now.`
- **Check:** task 1.4.
- **If it fails:** every migration runs completely or not at all, so a message leaves the database as it was before that step.
  *must be owner of table objects* in `0012_private_file_storage`: Supabase refused the storage rules. Follow *By hand instead* in
  [database/README.md](../database/README.md#update-supabase). *lock timeout* or it hangs: another backend is still running, stop it and try again.

## 1.4 Verify the database

- **What:** confirm version, tables and access rules. This only reads.
- **Why:** the public key of the app must not open any table it should not.
- **Open:** Supabase > **SQL Editor** > *New query*.
- **Go to:** paste, then *Run*, one statement at a time.
- **Set / Variable and file:** none.
- **Command:**

```sql
select version_num from public.alembic_version;
select count(*) as tables, count(*) filter (where rowsecurity) as with_rls from pg_tables where schemaname = 'public';
select count(*) as policies from pg_policies where schemaname = 'public';
select role, count(*) from public.profiles group by role;
```

- **Done when:** `0013_roles_and_office_helpers`; `62` and `62`; `26`; and as many people as before, with their old roles.
- **Check:** in PowerShell, `alembic check` says *No new upgrade operations detected.* In the dashboard, **Advisors > Security Advisor** lists no table with
  *RLS disabled*. It may list *RLS enabled, no policy*: this is intended for tables that only the backend may read.
- **If it fails:** two different numbers for the tables: a table without protection exists. Do not go online; ask the developer.

## 1.5 Switch on login by mobile number

- **What:** the Phone provider, with test numbers for the beginning.
- **Why:** workers can only log in this way. With test numbers no SMS is sent and nothing costs money.
- **Open:** Supabase dashboard.
- **Go to:** **Authentication > Sign In / Providers > Phone**.
- **Set:**

| Setting | Value |
|---|---|
| Enable Phone provider | on |
| SMS provider | *Twilio* or *Twilio Verify*. For test numbers alone, invented text in its fields is enough |
| Enable phone confirmations | on |
| SMS OTP Expiry | `600` seconds |
| SMS OTP Length | `6` |
| Test Phone Numbers and OTPs | `919000000001=123456,919000000002=123456` (country code, no plus sign, no spaces) |
| Test OTPs Valid Until | a day next month |

- **Variable and file:** none. The app reads this from Supabase.
- **Command:** none.
- **Done when:** *Phone* shows *Enabled* in the list of providers.
- **Check:** app > *I work in homes* > `90000 00001` > code `123456`. The app asks for your name.
- **If it fails:** *Login by SMS is not switched on yet*: the provider is off or not saved. *This code is not correct*: the test number is written with `+` or a
  space, or its date is over. Any other number fails until task 2 is done. This is normal.
- More: [Supabase, phone login](https://supabase.com/docs/guides/auth/phone-login), [test numbers](https://supabase.com/docs/guides/auth/testing-auth-flows).

## 1.6 Switch on login by email

- **What:** the Email provider.
- **Why:** employers, societies, office helpers, agencies, volunteers and operators log in with email and password.
- **Open:** Supabase dashboard.
- **Go to:** **Authentication > Sign In / Providers > Email**.
- **Set:** *Enable Email provider* on, *Confirm email* **on**, *Secure email change* on, *Minimum password length* `8`.
- **Variable and file / Command:** none.
- **Done when:** saved without a message.
- **Check:** register as a household with your own email. The app says that a link was sent, and you cannot log in before you opened it.
- **If it fails:** no email: until task 4, Supabase sends only to members of your Supabase organisation, and only
  [a few per hour](https://supabase.com/docs/guides/auth/rate-limits). Never switch *Confirm email* off instead: then anybody could use somebody else's email.

## 1.7 Addresses that emails may lead to

- **What:** the allowed addresses.
- **Why:** links in emails lead back to the app. Supabase ignores addresses that are not on this list.
- **Open:** Supabase dashboard.
- **Go to:** **Authentication > URL Configuration**.
- **Set:**

| | On your computer | After deployment |
|---|---|---|
| Site URL | `http://localhost:5173` | `https://YOUR-APP` |
| Redirect URLs | `http://localhost:5173/verify-email` and `http://localhost:5173/reset-password` | add `https://YOUR-APP/verify-email` and `https://YOUR-APP/reset-password` |

- **Variable and file / Command:** none.
- **Done when:** all addresses are in the list.
- **Check:** *I forgot my password*, open the link in the same browser. The page asks for a new password.
- **If it fails:** the link opens the first page: the address is missing or has a typing mistake (`http` or `https`, a `/` at the end). *The link does not
  work any more*: it was already used, or your mail program opened it. Ask for a new one.

## 1.8 The private place for copies of papers

- **What:** check the storage bucket. Migration `0013_private_file_storage.sql` creates it.
- **Why:** photos of identity papers must never be public.
- **Open:** Supabase dashboard.
- **Go to:** **Storage > Buckets** and **Storage > Policies**.
- **Set:** nothing, if it is there. By hand only after the message in 1.3: a **private** bucket `worker-files`, 5 MB, types `image/jpeg`, `image/png`, `image/webp`,
  `application/pdf`, and the three rules from the SQL file.
- **Variable and file:** none.
- **Command** (SQL Editor):

```sql
select id, public, file_size_limit, allowed_mime_types from storage.buckets;
select policyname from pg_policies where schemaname = 'storage' and policyname like 'worker_files%';
```

- **Done when:** `worker-files`, `public = false`, and three rules.
- **Check:** as a worker *Help > Papers > Copies of my papers*, save a photo of something harmless. In Supabase > Storage copy its address into a private window: it does
  not open.
- **If it fails:** *Copies of papers are not switched on here yet* in the app: the bucket is missing. *public = true*: switch it off at once under *Edit bucket*.

## 1.9 Keys, and the connection of the program

- **What:** the values the program needs.
- **Why:** without them neither the backend nor the app starts.
- **Open:** Supabase dashboard.
- **Go to:** **Project Settings > API Keys** (and *Data API* or *API* for the project address), and **Connect > Session pooler**.
- **Set / Variable and file:**

| Variable | File | Value |
|---|---|---|
| `SUPABASE_URL` | `backend/.env` | `https://YOUR-REF.supabase.co` |
| `DATABASE_URL` | `backend/.env` | Session pooler address. In the password write `@` as `%40` and `#` as `%23` |
| `SUPABASE_SECRET_KEY` | `backend/.env` | *Secret keys* (`sb_secret_…`). Only needed to close accounts and to move lost numbers. **Never** in the app |
| `VITE_SUPABASE_URL` | `frontend/.env.local` | the same address as `SUPABASE_URL` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `frontend/.env.local` | *Publishable key* (`sb_publishable_…`) |

- **Command**, one in each window:

```powershell
uvicorn app.main:app --reload     # window 1
npm run dev                       # window 2
```

- **Done when:** both keep running, and <http://localhost:5173> opens.
- **Check:** <http://127.0.0.1:8000/api/v1/health/ready> shows `"database":"ok"` and `"auth":"configured"`.
- **If it fails:** *The Supabase settings are missing*: a value in `frontend/.env.local` is missing; restart `npm run dev` after every change. *This is a secret key*: you
  entered the wrong key. *BenefitShare cannot be reached right now*: window 1 is not running.

## 1.10 Before real people use it

- **What:** protective settings and regular backups.
- **Why:** SMS cost money, and data must survive a mistake.
- **Open:** Supabase dashboard.
- **Go to and set:**

| Where | Value |
|---|---|
| Authentication > Sign In / Providers > Phone | delete **all** test numbers: whoever knows one can log in with it |
| Authentication > Rate Limits | SMS per hour: about twice what you expect. Emails per hour: the same |
| Database > Backups | a plan with daily backups, or task 1.1 every week |
| Organization > Team | only people who need it, everybody with two-factor login |

- **Variable and file:** none.
- **Command:** the backup command of 1.1.
- **Done when:** the list of test numbers is empty.
- **Check:** log in with an old test number: it fails.
- **If it fails:** *Too many tries* for real people: the SMS limit is too low.

---

# 2. SMS codes for real mobile numbers

## 2.1 Choose a provider

- **What:** an account at a company that sends SMS.
- **Why:** Supabase makes the code, but another company sends it.
- **Open:** Supabase supports Twilio, Twilio Verify, MessageBird, Vonage and Textlocal. The simplest start is [Twilio](https://www.twilio.com/try-twilio).
- **Go to:** Twilio Console > *Account > API keys & tokens* (or the first page): *Account SID* and *Auth Token*. Then **Verify > Services > Create new**.
- **Set:** name `BenefitShare`, channel **SMS** on. Copy the *Service SID* (`VA…`). Upgrade from the trial account: a trial sends only to numbers you confirmed.
  Under *Messaging > Settings > Geo permissions* allow **India**, and only the countries you need.
- **Variable and file:** none. These values go into Supabase, not into our files.
- **Command:** none.
- **Done when:** you have the three values.
- **Check:** Verify > your service has a test form. Send a code to your own phone.
- **If it fails:** *unverified number*: still a trial account. *region not enabled*: Geo permissions.

## 2.2 Registration for India (DLT)

- **What:** register your organisation and your messages with a telephone company.
- **Why:** India's regulator TRAI requires it for business SMS over the domestic route. Unregistered messages are dropped without any error on your side.
- **Open:** the DLT website of one telephone company, for example Jio, Airtel, Vi or BSNL. Your SMS provider names the right page and helps.
- **Go to and set**, in this order: **1.** *Principal Entity*: your organisation, with its PAN or registration papers. **2.** *Header*: six letters, the sender people see. **3.** *Content
  template*: the exact text, for example `{#var#} is your BenefitShare code.` as *Service Implicit*. **4.** Link the provider's *telemarketer ID* if asked.
- **Variable and file / Command:** none. Enter the numbers you get (entity ID, template ID) at the SMS provider.
- **Done when:** entity, header and template are *approved*. This can take days.
- **Check:** a code arrives on phones of two different telephone companies.
- **If it fails:** a text that differs by one letter from the registered one is dropped. **Ask the provider first:** Twilio's
  [page about India](https://www.twilio.com/en-us/guidelines/in/sms) says that the domestic route needs DLT and the international route does not. It does not say how *Twilio Verify* is handled,
  so ask their support before you pay for anything.

## 2.3 Connect the provider with Supabase

- **What:** enter the values.
- **Why:** from now on real codes are sent.
- **Open:** Supabase dashboard.
- **Go to:** **Authentication > Sign In / Providers > Phone**.
- **Set:** SMS provider **Twilio Verify**; *Account SID*, *Auth Token*, *Verify Service SID*. Expiry `600`, length `6`. Then **Authentication > Rate Limits**: SMS per hour.
- **Variable and file / Command:** none.
- **Done when:** saved without a message.
- **Check:** log in as a worker with a number that is not a test number. The SMS arrives within a minute. Ask again after 60 seconds: the app allows it. Look at the price
  in the Twilio Console.
- **If it fails:** *The SMS could not be sent* in the app: open Supabase > *Logs > Auth*. There is Twilio's own message. `60200`: wrong number format. `20003`: wrong token.

## 2.4 SMS for news (optional, a different thing)

Salary and leave news can also go out by SMS. This uses other settings (`SMS_MODE`, `TWILIO_…` in `backend/.env`) and needs its own registered texts:
[whatsapp-setup.md](whatsapp-setup.md#sms-for-news-about-work-and-money). The app works completely without it.

---

# 3. WhatsApp (optional)

Sharing a household link by WhatsApp already works without any setup. This part is only for **automatic** messages.

## 3.1 Meta account, app and number

- **What:** a business account at Meta and an app with WhatsApp.
- **Why:** only Meta can send WhatsApp messages automatically.
- **Open:** <https://developers.facebook.com/apps>. Guide: [Cloud API, Get started](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started).
- **Go to:** *Create app* > use case **Connect with customers through WhatsApp** > choose or create a *business portfolio*. Then *WhatsApp > API Setup*.
- **Set:** add a phone number that is **not** used in any WhatsApp app, and confirm it by SMS or call. Add a payment method.
- **Variable and file:** `WHATSAPP_PHONE_NUMBER_ID` in `backend/.env`: the *Phone number ID* on this page, not the number itself.
- **Command:** none.
- **Done when:** the number is in the list on *API Setup*.
- **Check:** *Send message* on this page sends Meta's sample text to your own phone.
- **If it fails:** *number already registered*: delete the WhatsApp account on that number first, or use another one.

## 3.2 Permanent access and app secret

- **What:** a key that does not end.
- **Why:** the token shown on *API Setup* ends soon and is only for a first try.
- **Open:** <https://business.facebook.com/settings>.
- **Go to:** *Users > System users > Add*. Then *Assign assets*: your app (*Manage app*) and your WhatsApp account (full control). Then *Generate token*.
- **Set:** permissions `whatsapp_business_messaging` and `whatsapp_business_management`, expiry *Never*.
- **Variable and file**, all in `backend/.env`:

| Variable | Value |
|---|---|
| `WHATSAPP_ACCESS_TOKEN` | the token you just made |
| `WHATSAPP_APP_SECRET` | developers.facebook.com > your app > *App settings > Basic > App secret* |
| `WHATSAPP_VERIFY_TOKEN` | a long text you invent, see the command |

- **Command:** `python -c "import secrets; print(secrets.token_hex(24))"`
- **Done when:** the three values are saved.
- **Check:** task 3.5.
- **If it fails:** *Permission denied* later: the system user does not have the WhatsApp account as an asset.

## 3.3 Register the 51 texts

- **What:** message templates, each in English and Hindi.
- **Why:** WhatsApp allows a first message only with an approved text.
- **Open:** <https://business.facebook.com/wa/manage/message-templates>.
- **Go to:** *Create template*.
- **Set:** category **Utility**, exactly the name and text the command prints, once with language *English* (`en`) and once with *Hindi* (`hi`).
- **Variable and file:** none.
- **Command:** `python -m app.cli whatsapp-templates > D:\whatsapp-templates.txt`
- **Done when:** all are *Active* or *Approved*.
- **Check:** compare the number of values (`{{1}}`, `{{2}}`) with the printed text.
- **If it fails:** *Rejected, variables at the beginning or end*: change the text here **and** in `backend/app/services/message_templates.py`; the number and order of the values must stay the same.

## 3.4 Webhook

- **What:** the address where Meta reports what happened to a message.
- **Why:** without it the app knows only that Meta accepted a message, not that it arrived.
- **Open:** developers.facebook.com > your app.
- **Go to:** *WhatsApp > Configuration > Webhook > Edit*.
- **Set:** address `https://YOUR-BACKEND/api/v1/webhooks/whatsapp`, and your `WHATSAPP_VERIFY_TOKEN`. *Verify and save*. Then *Manage* > subscribe to **messages**.
- **Variable and file:** the values of 3.1 and 3.2 must already be on Render (task 7), because Meta calls the address at once.
- **Command:** none.
- **Done when:** Meta shows the address without an error.
- **Check:** task 3.5.
- **If it fails:** *couldn't be validated*: the backend sleeps (open it in the browser first), or the two verify tokens are different.

## 3.5 Test, then switch on

- **What:** first pretend, then really send.
- **Why:** a mistake would reach real people and cost money.
- **Open / Go to:** window 1.
- **Set / Variable and file:** `backend/.env`: `WHATSAPP_MODE=dry-run` and `BACKGROUND_JOBS=true`. Later `WHATSAPP_MODE=live`, also on Render.
- **Command:** restart the backend.
- **Done when:** with `live`, a message arrives on your phone within a minute.
- **Check:** as a worker *Profile > Messages outside the app*, switch WhatsApp on. As the household record a payment. In the SQL Editor:
  `select status, error_code, created_at from public.message_deliveries order by created_at desc limit 10;` shows `simulated`, later `delivered`.
- **If it fails:** the backend's log names a missing value. `error_code` 132001: template missing in that language. 131030: with Meta's test number you can only write to numbers you added.
- **Production approval:** *Business settings > Security center > Start verification*, with your registration papers. Until then Meta limits how many people you can write to in a day.

---

# 4. Emails

## 4.1 Email service and domain

- **What:** an account that may send emails in your name.
- **Why:** Supabase's own service sends only to your team, and a few emails per hour.
- **Open:** any service with SMTP. Example: <https://resend.com>. You need your own domain, for example `benefitshare.in`; a Gmail address is not enough.
- **Go to:** Resend > **Domains > Add domain**.
- **Set:** copy the shown DNS records (SPF, DKIM, later DMARC) into the settings of the company where you bought the domain.
- **Variable and file / Command:** none.
- **Done when:** Resend shows **Verified**. This takes from minutes to a day.
- **Check:** *API Keys > Create*, permission *Sending access*. Keep the key for the next task.
- **If it fails:** *Pending* for more than a day: many domain companies add your domain to the name by themselves. Then enter only the first part.

## 4.2 Connect it with Supabase

- **What:** SMTP settings.
- **Why:** links for confirming an email and for a new password then reach everybody.
- **Open:** Supabase dashboard.
- **Go to:** **Authentication > Emails > SMTP Settings > Enable custom SMTP**. ([Supabase's guide](https://supabase.com/docs/guides/auth/auth-smtp), [Resend's guide](https://resend.com/docs/send-with-supabase-smtp))
- **Set:** sender `no-reply@YOUR-DOMAIN`, name `BenefitShare`, host `smtp.resend.com`, port `465`, user `resend`, password = the API key. Then
  **Authentication > Rate Limits**: raise the emails per hour (it starts at 30).
- **Variable and file:** none. Our backend sends no emails itself.
- **Command:** none.
- **Done when:** saved without a message.
- **Check:** (a) register a household with an email that is **not** in your Supabase team; the link arrives and works. (b) *I forgot my password* with the same email; set a new
  password and log in with it. (c) Make a society invitation (task 5.3), open the link, register with the invited email: the confirmation email arrives.
- **If it fails:** nothing arrives: Supabase > *Logs > Auth*, and *Emails* in Resend. In the spam folder: finish DKIM and add DMARC. *Email rate limit exceeded*: raise the limit.
- **Good to know:** the **invitation link itself is never sent by the app**. The operator or the administrator copies it and passes it on. Only the confirmation email is sent, by Supabase.

---

# 5. The first operator account

The operator approves agencies and volunteers, invites societies and helps with lost numbers. Nobody can register as an operator, and no password is in the code.

## 5.1 Make the login

- **What:** an email with a password for you.
- **Why:** the next command gives the role only to a login that exists and is confirmed.
- **Open:** Supabase dashboard.
- **Go to:** **Authentication > Users > Add user > Create new user**.
- **Set:** an email that is **not used in BenefitShare yet**, a password of at least 12 characters from a password manager, *Auto Confirm User* ticked.
- **Variable and file / Command:** none.
- **Done when:** the email is in the list, with a date under *Confirmed at*.
- **Check:** see above.
- **If it fails:** without this button: in the app *Someone works in my home > Join*, open the link in the email, and close the page **before** entering a name.

## 5.2 Give it the role

- **What:** one command.
- **Why:** it needs the database password, so only you can do it. A visitor of the website never can.
- **Open / Go to:** window 1, after task 1.3.
- **Set:** nothing.
- **Variable and file:** `DATABASE_URL` in `backend/.env` must be the project where you made the login.
- **Command:**

```powershell
python -m app.cli create-operator --email YOUR-EMAIL --name "Your Name"
python -m app.cli list-operators
```

- **Done when:** the second command shows your name.
- **Check:** task 5.3.
- **If it fails:** *There is no confirmed login*: 5.1 is not finished, or it was another Supabase project. *This login already has an account*: use another email; one login has one role.
  `ck_profiles_role_valid`: migration 0014 is missing (1.3).
- **To end it:** `python -m app.cli stop-operator --email …` works at once.

## 5.3 Log in and try an approval

- **What:** see that approvals work.
- **Why:** agencies and volunteers wait until somebody answers here.
- **Open:** `http://localhost:5173/login?for=operator` (later `https://YOUR-APP/login?for=operator`). Save it as a bookmark: the first page does not link to it.
- **Go to:** the first time, agree to the terms. Then *BenefitShare team* opens, and the line at the top says *Signed in as: Platform operator*.
- **Set / Variable and file / Command:** none.
- **Do:**
  1. *Societies* > add a society > *Invite an administrator* with your second email > copy the link. It is shown only once. Open it in another browser and register.
  2. In a third browser: *I manage a residential society or staffing agency* > *I run a staffing agency*, with a third email. Send the form. It says *Your application is waiting for review.*
  3. As operator: *Agencies* > *Approve* > *Yes, approve*. In the third browser press *Check again*: the agency's Home opens.
- **Done when:** both accounts work.
- **Check:** *Home > History* shows every step with your name. Open `/operator/dashboard` as the agency: *This page is not for your account.*
- **If it fails:** the invitation page names the reason (used, too old, taken back, another email). Make a new link.
- **Your old application of a society** (the one that always said *We are checking your details*) is on the operator's Home under *Earlier applications of societies*. A tap opens the list, with *Wants to be: Society administrator*. Approve it there.

---

# 6. The app on Vercel

Do task 7 first: the app needs the address of the backend.

## 6.1 Project

- **What:** the website for everybody.
- **Why:** phones cannot open `localhost`. QR codes, installing on a phone and the camera need `https`.
- **Open:** <https://vercel.com>, log in **with GitHub**.
- **Go to:** *Add New > Project* > your repository > *Import*. If it is missing: *Adjust GitHub App Permissions*.
- **Set:**

| Setting | Value |
|---|---|
| Root Directory | `frontend` (press *Edit*. This is the most common mistake) |
| Framework | *Vite* |
| Build command | `npm run build` (comes from `vercel.json`) |
| Output directory | `dist` (comes from `vercel.json`) |
| Node.js version | 22.x (*Settings > Build and Deployment*) |

- **Variable and file:** *Environment Variables* on the same page, for *Production*. `VITE_API_BASE_URL` is on your computer in `frontend/.env.local`, online only here:

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | as in `frontend/.env.local` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | as in `frontend/.env.local` |
| `VITE_API_BASE_URL` | `https://YOUR-SERVICE.onrender.com` |
| `VITE_APP_URL` | `https://YOUR-APP.vercel.app`, or your own domain |
| `VITE_OPERATOR_NAME`, `VITE_OPERATOR_ADDRESS`, `VITE_GRIEVANCE_NAME`, `VITE_GRIEVANCE_CONTACT` | task 10.1 |

- **Command:** none. The code must be on GitHub (`git push`).
- **Done when:** *Congratulations*, and the preview shows the first page.
- **Check:** open the address on a phone, open *Privacy policy*, reload the page. It must not say *404*.
- **If it fails:** *No package.json found*: the root directory is wrong. *The Supabase settings are missing*: a variable is missing; add it and press **Redeploy** (*Deployments > ⋯*).
  Values are built into the files, so [every change needs a new deployment](https://vercel.com/docs/environment-variables).

## 6.2 Your own domain (recommended before the phone apps)

- **What:** `app.your-domain.in` instead of `….vercel.app`.
- **Why:** the address is built into the phone apps, QR codes and passport links. Changing it later breaks the old ones.
- **Open / Go to:** Vercel > your project > *Settings > Domains > Add*.
- **Set:** enter the DNS record that Vercel shows at the company where you bought the domain.
- **Variable and file:** `VITE_APP_URL` in Vercel, `FRONTEND_URL` and `CORS_ORIGINS` in Render (7.2), both addresses in Supabase (1.7).
- **Command:** none. Redeploy in Vercel.
- **Done when:** *Valid Configuration*.
- **Check:** the address opens with a lock.
- **If it fails:** wait one hour. DNS changes are not immediate.

## 6.3 Check the website

- [ ] Log in as a worker, as an employer and as the operator.
- [ ] F12 > *Console*: nothing about *CORS* or *Content Security Policy*.
- [ ] `https://YOUR-APP/delete-account` and `/privacy` open without a login.
- [ ] Android: *Profile > Put BenefitShare on my phone*. iPhone, Safari: *Share > Add to Home Screen*.

---

# 7. The backend on Render

## 7.1 Service

- **What:** the server program.
- **Why:** it checks every permission. The app does nothing without it.
- **Open:** <https://dashboard.render.com>, log in **with GitHub**.
- **Go to:** **New > Blueprint** > your repository.
- **Set:** Render reads [render.yaml](../render.yaml): runtime Python 3.12, folder `backend`, build `pip install -r requirements.txt`, start
  `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, health check `/api/v1/health`, region Singapore. You change nothing there.
- **Variable and file:** Render asks for these values. On your computer they are in `backend/.env`:

| Name | Value |
|---|---|
| `SUPABASE_URL` | as in `backend/.env` |
| `SUPABASE_JWT_SECRET` | empty, unless it is filled in `backend/.env` |
| `DATABASE_URL` | the **Session pooler** address. Render cannot reach the direct one |
| `FRONTEND_URL` | the address of the app. Until you know it: `http://localhost:5173` |
| `CORS_ORIGINS` | the address of the app, then the two fixed addresses of the phone apps, without spaces: `https://YOUR-APP,https://localhost,capacitor://localhost` |

- **Command:** none.
- **Done when:** the service shows **Live**.
- **Check:** `https://YOUR-SERVICE.onrender.com/api/v1/health/ready` shows `"database":"ok"` and `"auth":"configured"`.
- **If it fails:** open *Logs*. *password authentication failed*: `@` in the password must be `%40`. *Network is unreachable*: direct address instead of the pooler.
  `UndefinedColumn` or `UndefinedTable`: task 1.3 is missing.

## 7.2 After Vercel gave you the address

- **What / Why:** the backend answers only addresses it knows.
- **Open / Go to:** Render > your service > *Environment*.
- **Set / Variable:** `FRONTEND_URL` and `CORS_ORIGINS`, without `/` at the end. *Save, rebuild and deploy*.
- **File:** also `FRONTEND_URL` in `backend/.env` on your computer, before you use `invite-admin` there.
- **Command:** none.
- **Done when / Check:** logging in on the website works.
- **If it fails:** *BenefitShare cannot be reached right now*, and the console says *CORS*: the address differs by one character.

## 7.3 Reminders and closing accounts on time

- **What:** something that works every minute.
- **Why:** the free service [sleeps after 15 minutes](https://render.com/docs/llms-full.txt) without visitors. Then no reminder and no message goes out, no account is closed, and the next
  visitor waits about a minute.
- **Open / Go to:** Render > your service > *Settings > Instance Type*.
- **Set:** a paid type. Or stay free and run the command below once a day.
- **The secret key on Render** also lets the operator move lost numbers on the website. Without it there, use `approve-recovery` in window 1. Whoever can open your Render account can
  then read this key, so switch on two-factor login at Render.
- **Variable and file:** `BACKGROUND_JOBS=true` (already in `render.yaml`). `SUPABASE_SECRET_KEY` where the jobs run: in Render's *Environment*, **or** only in `backend/.env` if you run the
  command yourself.
- **Command:** `python -m app.cli run-jobs`
- **Done when:** it prints numbers, without *skipped* or an error.
- **Check:** operator > *Lost numbers and closing* shows no account under *Accounts that could not be closed*. Or `python -m app.cli list-deletions`.
- **If it fails:** *SUPABASE_SECRET_KEY is not set*: see 1.9.

---

# 8. The Android app

This works on Windows. **State: the project is complete, but it was never built and never ran on a phone.** The first build is this task. Google Play needs tasks 6 and 7 first.

## 8.1 Tools

- **What:** Android Studio and the Android SDK.
- **Why:** only they can build the app.
- **Open:** <https://developer.android.com/studio>.
- **Go to:** install. In the first start choose **Custom**.
- **Set:** *SDK Location* `D:\Android\Sdk`, because C: is full. SDK platform **API 36**. Accept all licences.
- **Variable and file:** Windows > *Edit environment variables for your account*. New: `ANDROID_HOME` = `D:\Android\Sdk`, `JAVA_HOME` = `C:\Program Files\Android\Android Studio\jbr`,
  `GRADLE_USER_HOME` = `D:\Android\gradle`.
- **Command**, in a **new** PowerShell window: `& "$env:JAVA_HOME\bin\java.exe" -version`
- **Done when:** a version number is shown.
- **Check:** `Test-Path "$env:ANDROID_HOME\platform-tools\adb.exe"` says `True`.
- **If it fails:** *No space left*: the tools are still on C:. Repeat with D:.

## 8.2 Settings and pages

- **What:** build your addresses into the app.
- **Why:** a phone cannot reach `localhost`.
- **Open / Go to:** window 2 (`frontend`).
- **Set / Variable and file:**

| File | Value |
|---|---|
| `frontend/.env.mobile.local` | `VITE_API_BASE_URL=https://YOUR-SERVICE.onrender.com` and `VITE_APP_URL=https://YOUR-APP` |
| `frontend/android/gradle.properties` | `benefitshareHost=YOUR-APP` (without `https://`) |

- **Command:**

```powershell
Copy-Item .env.mobile.example .env.mobile.local   # only the first time
notepad .env.mobile.local
notepad android\gradle.properties
npm run mobile
```

- **Done when:** the last line says *Sync finished*. Repeat `npm run mobile` after every change of the code.
- **Check:** the folder `frontend/android/app/src/main/assets/public` has new files.
- **If it fails:** the message names the missing setting.

## 8.3 First build, on a real phone

- **What:** a test version (debug).
- **Why:** camera, SMS, keyboard and back button can only be judged on a phone.
- **Open:** Android Studio.
- **Go to:** `npx cap open android`. Wait until the line at the bottom is quiet.
- **Set, on the phone:** *Settings > About phone* > tap *Build number* seven times. Then *Developer options > USB debugging*. Connect the cable and allow it.
- **Variable and file:** none.
- **Command:** press **Run** (green arrow), or:

```powershell
cd android
.\gradlew.bat assembleDebug
& "$env:ANDROID_HOME\platform-tools\adb.exe" install -r app\build\outputs\apk\debug\app-debug.apk
```

- **Done when:** BenefitShare opens on the phone.
- **Check:** the list *Test on a real phone* in [mobile-app.md](mobile-app.md#7-test-on-a-real-phone).
- **If it fails:** *SDK location not found*: `ANDROID_HOME`, then a new window. *Unsupported class file major version*: `JAVA_HOME` points to another Java. A message about the path or
  spaces: copy the whole project to `D:\benefitshare` and build there. *BenefitShare cannot be reached* in the app: `CORS_ORIGINS` (7.1) lacks `https://localhost`.

## 8.4 Key for releases

- **What:** a key file that proves that updates come from you.
- **Why:** Google accepts updates only with the same key.
- **Open / Go to:** PowerShell.
- **Set:** a long password from your password manager.
- **Variable and file:** `frontend/android/keystore.properties` (Git ignores it):

```properties
storeFile=D:/keys/benefitshare-release.jks
storePassword=YOUR-PASSWORD
keyAlias=benefitshare
keyPassword=YOUR-PASSWORD
```

- **Command:**

```powershell
New-Item -ItemType Directory -Force D:\keys
& "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -v -keystore D:\keys\benefitshare-release.jks -alias benefitshare -keyalg RSA -keysize 4096 -validity 10000
```

- **Done when:** the file `.jks` exists.
- **Check:** a second copy of file and password in another safe place, for example a USB stick.
- **If it fails:** a lost key can only be replaced through Google's support, and only with *Play App Signing*.

## 8.5 The file for Google Play (AAB)

- **What / Why:** Google Play takes only this kind of file.
- **Set / File:** `frontend/android/app/build.gradle`: `versionCode` one higher for every upload, `versionName` for example `"1.0.1"`.
- **Decide first:** the app ID `in.benefitshare.app` can **never** change after the first upload.
- **Open / Go to:** window 2.
- **Variable:** none.
- **Command:**

```powershell
npm run mobile
cd android
.\gradlew.bat bundleRelease
```

- **Done when:** `android\app\build\outputs\bundle\release\app-release.aab` exists.
- **Check:** `& "$env:JAVA_HOME\bin\jarsigner.exe" -verify app\build\outputs\bundle\release\app-release.aab` says *jar verified*.
- **If it fails:** *jar is unsigned*: `keystore.properties` is missing or has a wrong path (use `/`, not `\`).

## 8.6 Google Play

- **What:** developer account and store page.
- **Why:** this is how people get the app.
- **Open:** <https://play.google.com/console>. The registration is paid once, and Google checks your identity.
- **Go to:** *Create app*. Then work through *Dashboard > Set up your app*.
- **Set:** category *Business* or *Finance* as you decide, free, *App access*: a test number with its fixed code for the reviewers. The rest is in task 10.
- **Variable and file:** `assetlinks.json`, so that links open the app: [mobile-app.md](mobile-app.md#5-links-that-open-the-app).
- **Command:** none. Upload the `.aab` under *Testing > Internal testing* first.
- **Done when:** the internal test can be installed from Google Play.
- **Check:** install it on a second phone and repeat 8.3.
- **If it fails:** *version code already used*: raise `versionCode`. **Personal accounts created after 13 November 2023** cannot publish at once: they need
  [12 testers for 14 days in a row](https://support.google.com/googleplay/android-developer/answer/14151465).

---

# 9. The iPhone app

**Windows cannot do this.** What works where:

| Task | Windows | Mac with Xcode |
|---|---|---|
| Change the code, `npm run mobile` (updates the iOS project too) | yes | yes |
| Open the project, simulator, build, sign, archive, upload | **no** | yes |
| App Store Connect: texts, pictures, privacy questions | yes (website) | yes |
| Test on an iPhone without a store: website > *Share > Add to Home Screen* | yes | yes |

**State: never built.** Without a Mac: borrow one, or rent one by the hour from a cloud Mac company.

## 9.1 Tools and project (Mac)

- **What / Why:** Apple allows building only with Xcode.
- **Open:** App Store on the Mac > **Xcode** 26 or newer. Start it once and let it install iOS.
- **Go to:** Terminal, in the folder `frontend`.
- **Set / Variable and file:** `frontend/.env.mobile.local` as in 8.2, and `.env.local`. Copy them by a safe way; they are not on GitHub.
- **Command:** `npm install && npm run mobile && npx cap open ios`
- **Done when:** Xcode shows the project *App*.
- **Check:** in Xcode, *App > App* contains `PrivacyInfo.xcprivacy`, with a tick at *Target Membership: App*.
- **If it fails:** *Package resolution failed*: *File > Packages > Reset Package Caches*.

## 9.2 Simulator and your own iPhone

- **What / Why:** see it before Apple does.
- **Open / Go to:** Xcode > target *App* > **Signing & Capabilities**.
- **Set:** *Automatically manage signing* on, *Team*: your Apple ID. A free one is enough for your own phone, for 7 days at a time.
- **Variable and file / Command:** none. Choose a simulator or your iPhone at the top, then **Run**.
- **Done when:** the app opens.
- **Check:** the list in [mobile-app.md](mobile-app.md#7-test-on-a-real-phone). The simulator has no camera.
- **If it fails:** *Untrusted developer*: iPhone > *Settings > General > VPN & Device Management*. *Developer Mode disabled*: *Settings > Privacy & Security > Developer Mode*. *Bundle identifier
  not available*: somebody else uses it; decide on another one now (`capacitor.config.ts`, Xcode, and the Android project).

## 9.3 App Store

- **What:** membership, app entry, upload.
- **Why:** there is no other public way to iPhones.
- **Open:** <https://developer.apple.com/programs/> (paid every year; an organisation needs a D-U-N-S number), then <https://appstoreconnect.apple.com>.
- **Go to:** *Apps > + > New App*, Bundle ID `in.benefitshare.app`. In Xcode: *Any iOS Device* > **Product > Archive** > *Distribute App > App Store Connect*.
- **Set:** in Xcode > *General*: *Version* and a higher *Build* for every upload. For links that open the app: *+ Capability > Associated Domains* > `applinks:YOUR-APP`.
- **Variable and file:** `apple-app-site-association`: [mobile-app.md](mobile-app.md#5-links-that-open-the-app).
- **Command:** none.
- **Done when:** the version appears under *TestFlight*.
- **Check:** install it with TestFlight, then *Submit for review* with a test login for the reviewers.
- **If it fails:** the email from Apple names the rule. *Guideline 5.1.1(v)* asks for [closing the account inside the app](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/): it is under *Profile > Close my account*.

---

# 10. Privacy, legal and store pages

## 10.1 Who runs BenefitShare

- **What:** four facts that only you know.
- **Why:** the privacy policy must name who is responsible. The program does not invent it: the pages say *details are missing* until you fill them in.
- **Open:** Vercel. **Go to:** *Settings > Environment Variables*.
- **Set / Variable and file** (online in Vercel; on your computer in `frontend/.env.local`):

| Name | What to enter |
|---|---|
| `VITE_OPERATOR_NAME` | the legal name of the person or organisation |
| `VITE_OPERATOR_ADDRESS` | postal address |
| `VITE_GRIEVANCE_NAME` | the person who answers complaints about personal data |
| `VITE_GRIEVANCE_CONTACT` | an email address that is really read. It is also the support contact |

- **Command:** none. Redeploy. For the phone apps run `npm run mobile` again.
- **Done when / Check:** `https://YOUR-APP/privacy` shows no yellow notice, in English and Hindi.
- **If it fails:** a value is empty, or you did not redeploy.

## 10.2 Legal review

- **What:** a lawyer reads `/privacy` and `/terms`, and a native speaker reads the Hindi.
- **Why:** the texts describe what the app does, but nobody with legal training has checked them. Ask about: India's Digital Personal Data Protection Act; the law for household workers in your
  state; how long salary records may be kept; showing 13 government schemes; volunteers who see papers; identity checks by societies.
- **File:** `frontend/src/legal/en.ts` and `hi.ts`. After a change, raise `LEGAL_VERSION` in `LegalPage.tsx` and `TERMS_VERSION` in `backend/app/core/constants.py` to the same
  value: everybody is asked again.
- **Done when:** you have a written *yes*. **Open, Go to, Set, Command, If it fails:** none.
- **Check:** the version on the page is the one that was reviewed.

## 10.3 Addresses for the stores

| The store asks for | Enter |
|---|---|
| Privacy policy | `https://YOUR-APP/privacy` |
| Terms | `https://YOUR-APP/terms` |
| Delete an account (Google: *Data safety > Account deletion URL*) | `https://YOUR-APP/delete-account` |
| Support | your support email (10.1) |

How closing works: the person logs in, reads what is deleted and what is kept, and has 7 days to change their mind. Then the account is closed by task 7.3. Work and salary records stay without the name,
because the other side needs them too. **Tell the stores this openly.** Try it with a test account before you hand in the app.

## 10.4 Data safety (Google) and App Privacy (Apple)

- **What:** questions about data.
- **Why:** wrong answers can remove the app from the store.
- **Open / Go to:** Play Console > *Policy > App content > Data safety*. App Store Connect > *App Privacy*.
- **Set:** these are the facts of the program:

| Data | Collected | Why | Shared with others |
|---|---|---|---|
| Name, phone number, email, address or area | yes | account, contact | the household, society or agency the person joins |
| Work, attendance, salary records | yes (*financial info, other*) | the purpose of the app | only the two sides of the work |
| Savings, expenses, answers about schemes (age, gender, pregnancy, young children, income of the family) | yes, voluntary | planning, schemes | nobody |
| Photos of papers | yes, voluntary | storing own papers | only somebody the worker chooses |
| Place (GPS), contacts, advertising ID, payment cards | **no** | | |
| Encrypted on the way | yes | | |
| People can ask for deletion | yes | | |

  Companies that process data for you: Supabase, Render, Vercel, your SMS and email service, and Meta if you use WhatsApp.
- **Variable and file / Command:** none.
- **Done when:** the form is accepted. **Check:** compare it with your privacy policy: both must say the same. **If it fails:** the store names the answer.

## 10.5 Permissions, pictures and texts

| What | Value |
|---|---|
| Permissions | Internet and camera (QR code, photos of papers). iPhone also asks for photos. No place, no contacts, no microphone |
| Icon | `frontend/public/icons/`, made by `npm run icons`. Google Play wants 512 x 512 PNG |
| Feature graphic (Google) | [1024 x 500, required](https://support.google.com/googleplay/android-developer/answer/9866151). **You need to make this** |
| Screenshots | At least 2 for Google, at least 1 for Apple in the size App Store Connect shows. Use accounts with invented names, never real people |
| Title | BenefitShare |
| Short description | Work and salary records for domestic workers and the homes they work in. |
| Do not claim | a government service, a guarantee of any benefit, or that BenefitShare pays salaries |
| Age | 18 and older, as in the terms |

---

# 11. Final test by hand

Do this once on your computer (after tasks 0, 1 and 5), and again on the website. Take a picture where *Evidence* says so. More steps for every feature: [testing-guide.md](testing-guide.md).

**Accounts.** One login has one role, so you need several. Many mail services accept `name+employer@…`, `name+agency@…` for one mailbox. Use one browser profile for each person (Chrome > picture at the
top > *Add*).

| Person | Role | Login | Must exist before |
|---|---|---|---|
| T1 | Worker | test number 1 | 1.5 |
| T2 | Employer | email | 1.6 |
| T3 | Second employer | email | 1.6 |
| T4 | Society administrator | invitation | T8 |
| T5 | Office helper | invitation | T4 |
| T6 | Staffing agency | email | T8 |
| T7 | Volunteer | email | T8 |
| T8 | Platform operator | task 5 | |

## 11.1 Platform operator (T8)

| # | Do | Expected | Evidence |
|---|---|---|---|
| O1 | Log in at `/login?for=operator` | *Signed in as: Platform operator*, numbers of accounts | picture of Home |
| O2 | Add a society, invite T4 | A link, shown once | |
| O3 | Refuse the application of T6 with a reason, approve it after the correction | T6 reads the reason, then gets in | picture of the refusal |
| O4 | *Accounts* > T3 > pause, with a reason. T3 reloads. Then let it work again | T3 reads *Your account is paused*. Later everything is there | picture |
| O5 | Look for a salary or a paper anywhere | Not found | |
| O6 | *History* | O2 to O4, with name and time | picture |

## 11.2 Employer (T2, T3)

| # | Do | Expected | Evidence |
|---|---|---|---|
| E1 | *Someone works in my home > Join*, email, open the link, name | *Signed in as: Employer*. No waiting for approval | |
| E2 | *Requests*: show the QR code. After W2 approve T1, salary 6000, first of last month | T1 is in *Workers* | |
| E3 | Record a payment of 4000 for last month | *still to be paid ₹2,000* | picture |
| E4 | T3: open the address of T1's page of T2 | Nothing about T1 is shown | picture |
| E5 | T2, still logged in: open the invitation link of T4 | *You already have an account*. The role stays *Employer* | picture |

## 11.3 Worker (T1)

| # | Do | Expected | Evidence |
|---|---|---|---|
| W1 | *I work in homes*, number, code, name | *Signed in as: Worker*. Never asked *Who are you?* again | |
| W2 | *Work* > scan or type the Household Code | *Waiting for approval* | |
| W3 | Home after E3 | *₹4,000 is recorded as paid. Did you get it?* Not counted as received before *Yes* | picture |
| W4 | *Start work*, *Finish work*, ask for leave | T2 sees both | |
| W5 | *Help > Schemes > questions*: answer five | *Question 1 of …*, *Your first result* after five. Then *Continue* or *See the schemes now* | picture |
| W6 | Skip a question with *Not sure / Skip this one* | The scheme is under *One more thing to check*. A skipped question never counts as *no* | |
| W7 | *Papers > Copies*: save a photo, delete it | Works, and nobody else sees it | |
| W8 | Change to Hindi | Everything changes, also after the next login | picture |

## 11.4 Society administrator (T4)

| # | Do | Expected | Evidence |
|---|---|---|---|
| S1 | Open the link of O2 with **another** email | Refused | |
| S2 | With the invited email: password, link in the email | *Signed in as: Society administrator* | |
| S3 | Open the same link again | *Already used* | picture |
| S4 | Add a building, invite T2's home by its code. T2 agrees | The home is in the list | |
| S5 | Look for wages, also in the report | Nowhere | picture of the report |

## 11.5 Office helper (T5)

| # | Do | Expected | Evidence |
|---|---|---|---|
| H1 | T4: *Manage office helpers* > invite T5. T5 joins | *Waiting for approval*. Nothing of the society | picture |
| H2 | T5 opens `/office/households` | Nothing is shown | |
| H3 | T4 approves only *Homes* | T5 sees homes. `/office/workers` stays closed | |
| H4 | T4: *End the access* | T5's next click: *Your work in this office has ended* | picture |

## 11.6 Staffing agency (T6)

| # | Do | Expected | Evidence |
|---|---|---|---|
| A1 | *I run a staffing agency*, email, form | *Your application is waiting for review.* `/agency/workers` does not open | picture |
| A2 | After O3 | *Signed in as: Staffing agency* | |
| A3 | Invite T1. T1 agrees. Suggest T1 to T3 | Nothing starts before T1 **and** T3 said yes | |
| A4 | Look for salary | Nowhere | |

## 11.7 Volunteer (T7)

| # | Do | Expected | Evidence |
|---|---|---|---|
| V1 | *I want to help workers with papers and forms > Join*, form | Waiting for approval | |
| V2 | T8 approves after *I spoke to this person* | Requests of the area, **without** name and number | picture |
| V3 | T1 asks for help with papers, T7 offers, T1 accepts | Only now both see each other's number | |
| V4 | T1: *Everything is done* | The number is gone | |

## 11.8 Finish

- [ ] Close the account of T3: *Profile > Close my account*. Read the date. Press *Keep my account*.
- [ ] Keep the pictures in a folder with the date. If something is different from *Expected*, note number, page, time and what you saw.
- [ ] After testing on the live project: do not delete rows in Supabase. Close the test accounts in the app, or pause them as operator.

---

# Short list

**Before testing:** 0 space and packages · 1.1 backup · 1.2 to 1.4 migrations · 1.5 phone with test numbers · 1.6 email · 1.7 addresses · 1.8 storage · 1.9 keys · 5 operator · 11 test.

**Before deployment:** 2 real SMS and DLT · 4 emails · 7 Render · 6 Vercel · 1.7 real addresses · 1.10 test numbers off, backups · 10.1 your details · 10.2 lawyer and Hindi · 11 again · 3 WhatsApp, if wanted.

**Before the Android release:** 6.2 domain · 8.1 to 8.5 · app ID decided · 10.3 to 10.5 · 8.6 closed test.

**Before the iPhone release:** a Mac · Apple membership · 9.1 to 9.3 · 10.3 to 10.5.

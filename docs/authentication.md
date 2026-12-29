# Login and roles

Supabase Auth proves who somebody is (SMS code, or email and password). The BenefitShare backend decides what the person may
do. The role is stored in `profiles.role`, set only by the backend, and read from the database on every request. A role
sent by the browser is ignored.

| Role | How the account starts | Who says yes | Login |
|---|---|---|---|
| **Worker** | Alone, with a confirmed mobile number | nobody | mobile number and SMS code |
| **Employer** (household) | Alone, with a confirmed email | nobody | email and password |
| **Society administrator** | Only with an invitation link, bound to one email | the platform operator, or an administrator of the same society, by inviting | email and password |
| **Office helper** | Only with an invitation link of a society | its administrator, **after** the helper joined. Before that the helper sees nothing | email and password |
| **Staffing agency** | Application after confirming an email | the platform operator | email and password |
| **Volunteer** | Application after confirming an email | the platform operator, after speaking to the person | email and password |
| **Platform operator** | Only with a command on the server. No page of the website can create one | whoever has the database password | email and password |

Every page after the login says *Signed in as: …*. A worker who has added an email as a backup can use it if the number is lost.

## One login, one role

A login gets its role once and keeps it. No page and no function of the API changes a role, and a login that asks for a second one is
refused: somebody who opens a society invitation while logged in as a household sees *You already have an account*, with the role of
this login and the way out (another login with another email). This is on purpose: a household must never become the administrator of
a society by accident.

**Somebody chose the wrong kind of account:** the operator opens the account under *Accounts* and presses *Let this person choose again*. This
works only for a worker or household account without any record. The login stays, the empty account is removed, and the
person chooses again. In every other case the person uses another email or number.

## The login pages

| Page | For | Address |
|---|---|---|
| Worker | Workers | `/login?for=worker` |
| Household | Employers | `/login?for=employer` |
| Societies and staffing agencies | Administrators, office helpers, agencies | `/login?for=organisation` |
| Volunteer | Volunteers | `/login?for=volunteer` |
| BenefitShare team | Operators. Not linked from the first page, because nobody can join there | `/login?for=operator` |

The page only decides the words and the way of logging in. Where the person lands is decided by the role the server returns, so a
household that uses the page for societies still lands on the household's Home.

**Accounts that were opened with a mobile number before December 2026.** Households, societies and agencies could join by SMS then. Their accounts still
work: `/login?for=employer&with=phone`, also linked on the page *I forgot my password*. They can add an email under *Profile > How you log in*.

## Workers: mobile number and SMS code

1. On the first page the person chooses *I work in homes*. This choice is not asked again.
2. They type ten digits; India (+91) is preselected. Supabase sends a code with 6 digits, and the app sends it off by itself after
   the sixth digit.
3. New number: the app asks for a name, and the person agrees to the terms. Known number: Home opens.

A number that was confirmed this way is not asked for again in the profile. Built in: a pause of 60 seconds between two codes, at most
5 codes per hour on one phone, clear messages for a wrong or expired code and for too many tries, and the code page stays
open when the phone reloads it. The limits that really protect against abuse are Supabase's own, see below.

If the Phone provider is off, the app says that no code was sent. It never shows or accepts a made-up code.

### Test numbers for development

No SMS and no cost. In the Supabase dashboard, **Authentication > Sign In / Providers > Phone**:

1. Switch on **Enable Phone provider**.
2. Choose an SMS provider, for example Twilio. For test numbers alone, placeholder credentials are enough
   ([Supabase guide](https://supabase.com/docs/guides/auth/phone-login)).
3. Under **Test Phone Numbers and OTPs**, enter number and code without the plus sign, for example
   `919000000001=123456,919000000002=123456`, and choose a date until which they are valid.
4. Leave the code length at 6 digits. The app expects exactly six.

These numbers then log in with the code you chose. Any other number fails until a real SMS provider is set up. Remove
the test numbers before real people use the project: whoever knows one can log in with it.

### Real SMS

Supabase supports Twilio, MessageBird, Vonage and Textlocal. You need:

1. An account and credentials of one of them, entered on the same page of the dashboard. The simplest start is
   [Twilio Verify](https://supabase.com/docs/guides/auth/phone-login/twilio), which sends its own registered text.
2. For India with your own text: registration under TRAI's DLT rules (a registered sender and a registered message text). The
   SMS provider explains the steps.
3. **Authentication > Rate Limits:** a limit for SMS per hour that fits your users and your budget.
4. **Authentication > Attack Protection:** consider a CAPTCHA, because every SMS costs money. This needs a small addition to
   the app (the CAPTCHA token must be sent with the request), which is not built.
5. A code that is valid for 10 minutes (600 seconds) on the Phone provider page. Supabase's default is one hour.

**Status:** the whole flow was tested in a browser against a stand-in for Supabase Auth. No real SMS was sent.

### Changing the number

*Profile > How you log in > Change my number.* The new number counts only after its SMS code was entered. The profile
always takes the number from Supabase, never from a form.

### Lost number

* **With a backup email** (*Profile > Add an email*): log in by email link, then change the number.
* **Without:** the worker logs in with the new number, chooses *I do not have my old number any more* and says who they are.
  The operator sees the request under *Lost numbers and closing*, together with the households that can confirm the person. The same
  from the command line:

```bash
python -m app.cli list-recoveries
# Call one of the households. Only when you are sure:
python -m app.cli approve-recovery --id <id> --identity-checked
python -m app.cli reject-recovery --id <id> --reason "We could not reach you"
```

  Approving moves the account to the new number and needs `SUPABASE_SECRET_KEY` where the backend runs (for the page), or in
  `backend/.env` (for the command).

### Workers who joined with an email earlier

They keep their account and their records. Do **not** delete and register again: open `/login?for=employer`, log in with the email, then
*Profile > How you log in > Verify my mobile number*. The app opens the worker's Home, because the role comes from the server.

## Everybody else: email and password

* The email must be confirmed before anything works. Links open `/verify-email`; a new password is set on
  `/reset-password`. Both addresses must be in **Authentication > URL Configuration > Redirect URLs**, once for every
  address the app runs on.
* A login link works only in the browser that asked for it (PKCE). In another browser the email still gets confirmed and
  the person logs in with the password.
* Before real use: **Authentication > Emails > SMTP Settings**, with your own email service. Supabase's own is only for tests.

## Terms

Everybody ticks *I have read the terms and the privacy policy, and I agree* once, when the account starts or, for older
accounts, at the next login. The date and the version are stored (`profiles.terms_accepted_at`, `terms_version`). After changing
the texts in `frontend/src/legal/`, raise `LEGAL_VERSION` in `LegalPage.tsx` and `TERMS_VERSION` in `backend/app/core/constants.py`
together: then everybody is asked again.

## The platform operator

The operator answers applications, invites societies, moves lost numbers and pauses accounts. The dashboard is at
`/operator/dashboard`.

| The operator can | The operator cannot |
|---|---|
| see name, contact details, role and state of an account | see salaries, payments, savings, requests for help, scheme answers or papers: no function of the operator returns them |
| approve or refuse agencies and volunteers, with a reason | change a role, or make another operator on the website |
| add a society, create and take back invitations of administrators | read a society's homes and workers |
| answer requests about lost numbers | edit or delete any record |
| pause an account and let it work again, with a reason | pause themselves or another operator |

Everything an operator does is written down in *History* and cannot be changed.

### Make the first operator

1. The login: **Supabase > Authentication > Users > Add user > Create new user**, with the operator's email, a long password, and *Auto Confirm User* ticked.
   Without this button: register in the app as a household with this email, open the link in the email, and close the page **before**
   entering a name.
2. The role, on the computer that has `backend/.env`:

```bash
python -m app.cli create-operator --email team@example.com --name "Full Name"
python -m app.cli list-operators
```

3. Open `/login?for=operator` and log in.

The command refuses an email that has no confirmed login or already has another role. `stop-operator --email …` ends the access at
once. There is no password in the code and none is printed.

## Societies: invitation only

1. The operator adds the society under *Societies and invitations*, after checking that it exists and who speaks for it.
2. The operator enters the administrator's email and passes the link on. It is shown once, works once, only for this email, for
   72 hours (`INVITATION_TTL_HOURS`). Nothing is sent by the app itself.
3. The administrator opens the link, chooses a password, confirms the email and is in.

Administrators can invite further administrators of their own society on the *Society* page. An invitation that is used, too old, taken
back or meant for another email says so, in its own words.

From the command line: `create-society --name … --address … --city … --state …` and `invite-admin --society-id … --email …`.

**Applications that societies sent earlier** are not lost. They are on the operator's Home under *Earlier applications of societies*, and can
still be approved or refused.

## Office helpers

1. The administrator: *Society > Manage office helpers > Invite a helper*. The link goes to one email, like the one above.
2. The helper joins and sees *Waiting for approval*, and nothing of the society.
3. The administrator ticks what this person may do and presses *Yes, approve*:

| Right | Opens |
|---|---|
| Homes | buildings and homes, requests of homes |
| Workers | the list of workers, housekeeping staff, identity checks |
| Reports | the monthly report |

The server checks these rights on every request. Helpers cannot invite anybody, change the society or see other helpers. *End the access* works from
the next click.

## Staffing agencies and volunteers: approval

The person confirms the email, fills in the form and reads *Your application is waiting for review.* The operator calls them, then approves or
refuses with a reason. The applicant reads the reason, can correct the details and send them again. That is also the way to ask for
missing information.

Before approving a volunteer: speak to the person, check who they are, and explain the rules (no money, no original papers, no photos of
papers). The page asks the operator to confirm this.

A household or an agency that also wants to help keeps its account and asks inside it. That is not a second role: only the page for volunteers opens.

The same from the command line: `list-applications`, `approve-application`, `reject-application`, `list-volunteers`,
`approve-volunteer`, `reject-volunteer`, `stop-volunteer`.

## Sessions

supabase-js renews the login. A browser keeps it in its local storage. The Android and iOS app keeps it in the Keystore or
Keychain of the phone (`frontend/src/phone/secureSession.ts`).

*Log out* is on the Profile page (on computers also at the top). It also clears unfinished forms and everything the page kept in
memory. If a login ends, the app returns to the login page with a message. After logging out, a copied access token still works
until it expires, by default for up to one hour. A shorter time can be set under **Authentication > Sessions / JWT settings**.

## Closing an account

*Profile > Close my account.* The page says what is deleted and what is kept. The person must have logged in within the last 10
minutes, ticks a box, and has 7 days to change their mind. Then:

* **Deleted:** name, number, email and address in the profile, money plan, savings, answers about schemes, copies of papers,
  passport links, messages. Running work and placements end, and the other side is told.
* **Kept:** work, attendance and salary records, without the name, because they belong to the other side too. Employment letters stay
  as they were created.
* **The login** in Supabase is closed, not deleted. Deleting the row would take the records of the other side with it.

The last step needs `SUPABASE_SECRET_KEY` on the server or computer that runs `run-jobs`. Without it nothing is touched, and
`python -m app.cli list-deletions` shows who is waiting.

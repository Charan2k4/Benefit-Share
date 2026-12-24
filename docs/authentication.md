# Login and roles

Supabase Auth proves who somebody is (SMS code or email link). The BenefitShare backend decides what the person may
do. The role is stored in `profiles.role`, set only by the backend, and read from the database on every request. A role
sent by the browser is ignored.

| Role | Logs in with | How the account starts |
|---|---|---|
| Worker | Mobile number and SMS code. No email needed | Alone, after the number is confirmed |
| Household (employer) | Email and password | Alone, after the email is confirmed |
| Society administrator | Email and password | Applies and is approved by the operator, or opens an invitation |
| Staffing agency | Email and password | Applies and is approved by the operator |

There is no open registration for society administrators or agencies. An application gives no access until it is approved.

## Workers: SMS codes

1. The worker types ten digits; India (+91) is preselected.
2. Supabase sends a code with 6 digits. The app sends it off by itself after the sixth digit.
3. New number: the app asks for a name. Known number: Home opens.

Built in: a pause of 60 seconds between two codes, at most 5 codes per hour on one phone, clear messages for a wrong or
expired code and for too many tries, and the code page stays open when the phone reloads it. The limits that really
protect against abuse are Supabase's own, see below.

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

1. An account and credentials of one of them, entered on the same page of the dashboard.
2. For India: registration under TRAI's DLT rules. SMS to Indian numbers need a registered sender and a registered
   message text. The SMS provider explains the steps and will ask for the DLT numbers.
3. **Authentication > Rate Limits:** a limit for SMS per hour that fits your users and your budget.
4. **Authentication > Attack Protection:** consider a CAPTCHA, because every SMS costs money. This needs a small addition to
   the app (the CAPTCHA token must be sent with the request), which is not built.
5. A code that is valid for 10 minutes (600 seconds) on the Phone provider page. Supabase's default is one hour.

**Status:** the whole flow was tested in a browser against a stand-in for Supabase Auth. It was not tested with real
SMS, because the Phone provider of the project is switched off and no provider account exists.

### Changing the number

*Profile > How you log in > Change my number.* The new number counts only after its SMS code was entered. The profile
always takes the number from Supabase, never from a form.

### Lost number

* **With a backup email** (*Profile > Add an email*): log in by email link, then change the number.
* **Without:** the worker logs in with the new number, chooses *I do not have my old number any more* and says who they are.
  The operator sees the request together with the households that can confirm the person:

```bash
python -m app.cli list-recoveries
# Call one of the households. Only when you are sure:
python -m app.cli approve-recovery --id <id> --identity-checked
python -m app.cli reject-recovery --id <id> --reason "We could not reach you"
```

  Approving moves the account to the new number and needs `SUPABASE_SECRET_KEY` in `backend/.env`.

### Workers who joined with an email earlier

They keep their account and their email login. Home reminds them to add and confirm a mobile number.

## Households, societies and agencies: email

* The email must be confirmed before anything works. Links open `/verify-email`; a new password is set on
  `/reset-password`. Both addresses must be in **Authentication > URL Configuration > Redirect URLs**, once for every
  address the app runs on.
* A login link works only in the browser that asked for it (PKCE). In another browser the email still gets confirmed and
  the person logs in with the password.
* Before real use: **Authentication > Emails > SMTP Settings**, with your own email service. Supabase's own is only for tests.

## Societies and agencies: approval

```bash
python -m app.cli list-applications
python -m app.cli approve-application --id <id>
python -m app.cli reject-application --id <id> --reason "Please add your GST number"
```

Call the phone number in the application first. Approval creates the society or agency and gives the role. The applicant
sees the decision, or your reason, in the app.

Inviting a society administrator directly:

```bash
python -m app.cli create-society --name "Green Meadows" --address "Plot 12, MG Road" --city Hyderabad --state Telangana
python -m app.cli invite-admin --society-id <id> --email admin@example.com
```

The link is shown once, works once, only for that email address, and for 72 hours. Administrators can invite others for
their own society on the *Society* page.

## Sessions

supabase-js keeps the login on the device and renews it. *Log out* is on the Profile page (on computers also at the top).
If a login ends, the app returns to the login page with a message. After logging out, a copied access token still works
until it expires, by default for up to one hour. A shorter time can be set under **Authentication > Sessions / JWT settings**.

# Put BenefitShare online

The backend goes to Render, the app to Vercel, the database stays on Supabase. Both hosts have a free plan that is
enough for a demonstration. The configuration files are ready: [render.yaml](../render.yaml) and
[frontend/vercel.json](../frontend/vercel.json).

**Status:** the files were written and the security rules in `vercel.json` were tested in a browser with the production
build. Nothing has been deployed, because that needs your accounts.

Order: database, backend, app, and then the addresses in both directions. Every click is described in
[OWNER_MANUAL_COMPLETION_GUIDE.md](OWNER_MANUAL_COMPLETION_GUIDE.md), tasks 1, 6 and 7.

## 1. Database

Update Supabase as described in [database/README.md](../database/README.md) and load the schemes.

## 2. Backend on Render

1. Push the project to GitHub. At <https://render.com> choose **New > Blueprint** and select the repository.
2. Render asks for the values that `render.yaml` marks as private:

| Name | Value |
|---|---|
| `SUPABASE_URL` | As in `backend/.env` |
| `SUPABASE_JWT_SECRET` | Only for projects with the legacy JWT secret, otherwise empty |
| `DATABASE_URL` | Session pooler address, as in `backend/.env` |
| `FRONTEND_URL` | Address of the app, for example `https://benefitshare.vercel.app`. Until you know it: `http://localhost:5173` |
| `CORS_ORIGINS` | The same address, then the two fixed addresses of the phone apps: `https://benefitshare.vercel.app,https://localhost,capacitor://localhost` |

3. Open `https://<your-service>.onrender.com/api/v1/health/ready`. It must show `"database":"ok"`.

**Free plan.** The server sleeps after 15 minutes without visitors, and the next visitor waits about a minute. Reminders,
WhatsApp messages, SMS and the closing of accounts also wait while it sleeps. For real use, choose a paid plan. `BACKGROUND_JOBS=true` then sends
them every minute. (Alternative: set it to `false` and run `python -m app.cli run-jobs` from a scheduler.)

**The operator** works on the website: `https://<app>/login?for=operator`. Only the first operator account is made with a command on your own
computer, with the project's `DATABASE_URL` in `backend/.env` ([authentication.md](authentication.md#the-platform-operator)). The free plan has no shell.
Invitation links use `FRONTEND_URL`: on Render for the website, and in `backend/.env` for the command `invite-admin`.

`SUPABASE_SECRET_KEY` is optional on Render. Without it there, the operator can answer everything on the website except one thing: moving an account to
a new number, which then needs `approve-recovery` on a computer that has the key. The key is also needed where accounts are closed: that happens in `run-jobs`, 7 days after a
person asked for it. Either set it on Render, or leave it out and run `python -m app.cli run-jobs` regularly on a computer that has it.
Without it nothing is deleted, and `python -m app.cli list-deletions` shows who is waiting. The key opens everything, so
never put it into the app or into Git.

WhatsApp and SMS for news have their own values: [whatsapp-setup.md](whatsapp-setup.md).

## 3. App on Vercel

1. At <https://vercel.com> choose **Add New > Project** and select the repository.
2. **Root Directory:** `frontend`. The rest comes from `vercel.json`.
3. Environment variables:

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | As in `frontend/.env.local` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | The publishable key. Never the secret key: the app refuses to use it |
| `VITE_API_BASE_URL` | `https://<your-service>.onrender.com` |
| `VITE_APP_URL` | The address of the app |
| `VITE_OPERATOR_NAME`, `VITE_OPERATOR_ADDRESS` | Who runs BenefitShare. Shown in the privacy policy and the terms |
| `VITE_GRIEVANCE_NAME`, `VITE_GRIEVANCE_CONTACT` | The person for complaints about personal data, and how to reach them |

The last four are never invented: while one is empty, the page marks the gap and says that details are missing. The texts are in
`frontend/src/legal/`. They describe what the app does, but nobody with legal training has read them yet.

4. Deploy. After changing a variable, deploy again: the values are built into the files.

## 4. Connect them

1. Render: put the final address into `FRONTEND_URL` and `CORS_ORIGINS`.
2. Supabase > Authentication > Emails > SMTP Settings: your own email service. Everybody except workers joins with an email, and Supabase's own service
   sends only to your team.
3. Supabase > Authentication > URL Configuration: set the **Site URL** to the app's address and add
   `https://<app>/verify-email` and `https://<app>/reset-password` to the **Redirect URLs**.

## 5. Check

- [ ] Open the app, choose a language, open a page and reload it. It must not show "404".
- [ ] Log in as a worker with a test number, and create a household with a real email address and the link in the email.
- [ ] Log in at `/login?for=operator`. Every page says *Signed in as: Platform operator*. Log in as a household and open `/operator/dashboard`: *This page is not for your account*.
- [ ] Make a society invitation as the operator. The link must begin with the address of the website, not with `localhost`.
- [ ] Open *Privacy policy* and *Terms of use* on the first page. No gap may be marked.
- [ ] As the worker: *Help > Papers > Copies of my papers*, add a photo, open it, share it with the household, take it back.
- [ ] Make a Household Code, open the QR code, scan it with another phone.
- [ ] Open the browser's developer tools > Console: no message about "Content Security Policy" or "CORS".
- [ ] Android, Chrome: *Profile > Put BenefitShare on my phone*. iPhone, Safari: Share > *Add to Home Screen*.
- [ ] `curl -I https://<app>/connect/ABCD2345` shows `x-robots-tag: noindex, nofollow`.

## What happens without internet or without the backend

* **A page that is open** stays readable. One line at the top says that BenefitShare cannot be reached and when the information
  was loaded, and the app tries again by itself. What was loaded is kept only in the memory of the page.
* **Saving** does not work and does not pretend to. The form stays as it was typed and says that nothing was saved. Long forms keep
  what was typed when the page reloads (`sessionStorage`), marked as *not sent yet*, until they are sent or the person logs out.
  Nothing is sent later on its own.
* **After opening the app again** it opens and says that it cannot reach the server. The service worker
  ([frontend/public/sw.js](../frontend/public/sw.js)) keeps only the app's own files. Personal, salary and login data are never
  stored by it; a browser test checks that. Installing needs https, which Vercel provides.

## A demo website

Visitors choose *worker*, *household*, *society* or *agency* and look around in sample data, without a password. They can open
everything and change nothing. Every page says that the people are invented.

The demo is a second installation with **its own Supabase project**. It can never touch real data: the backend refuses to start with
`DEMO_MODE=true` and `ENVIRONMENT=production` together, and `seed-demo` refuses to run in production.

1. Create a new Supabase project. Fill `backend/.env` on your computer with **its** values, `ENVIRONMENT=development`,
   `SUPABASE_SECRET_KEY` and `DEMO_MODE=true`. Look twice at `SUPABASE_URL`.
2. ```bash
   alembic upgrade head
   python -m app.cli load-schemes
   python -m app.cli seed-demo --confirm
   ```
3. Render: a second service with these values and `ENVIRONMENT=staging` (without the secret key). Vercel: a second project with
   `VITE_DEMO_MODE=true` and the address of that service.
4. Put the old values back into `backend/.env`.

## Before real people use it

Work through [remaining-setup.md](remaining-setup.md), remove the test phone numbers in Supabase, and never run
`seed-demo` on this project.

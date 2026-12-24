# Put BenefitShare online

The backend goes to Render, the app to Vercel, the database stays on Supabase. Both hosts have a free plan that is
enough for a demonstration. The configuration files are ready: [render.yaml](../render.yaml) and
[frontend/vercel.json](../frontend/vercel.json).

**Status:** the files were written and the security rules in `vercel.json` were tested in a browser with the production
build. Nothing has been deployed, because that needs your accounts.

Order: database, backend, app, and then the addresses in both directions.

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

**Free plan.** The server sleeps after 15 minutes without visitors, and the next visitor waits about a minute. Reminders
and WhatsApp messages also wait while it sleeps. For real use, choose a paid plan. `BACKGROUND_JOBS=true` then sends
them every minute. (Alternative: set it to `false` and run `python -m app.cli run-jobs` from a scheduler.)

**Operator commands** run on your own computer, with the project's `DATABASE_URL` in `backend/.env`. The free plan has no
shell. Also set `FRONTEND_URL` there to the real address before you create invitation links.

`SUPABASE_SECRET_KEY` is not needed on Render. Only two commands on your computer use it.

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

4. Deploy. After changing a variable, deploy again: the values are built into the files.

## 4. Connect them

1. Render: put the final address into `FRONTEND_URL` and `CORS_ORIGINS`.
2. Supabase > Authentication > URL Configuration: set the **Site URL** to the app's address and add
   `https://<app>/verify-email` and `https://<app>/reset-password` to the **Redirect URLs**.

## 5. Check

- [ ] Open the app, choose a language, open a page and reload it. It must not show "404".
- [ ] Register a household with a real email address and open the link in the email.
- [ ] Log in as a worker with a test number.
- [ ] Make a Household Code, open the QR code, scan it with another phone.
- [ ] Open the browser's developer tools > Console: no message about "Content Security Policy" or "CORS".
- [ ] Android, Chrome: *Profile > Put BenefitShare on my phone*. iPhone, Safari: Share > *Add to Home Screen*.
- [ ] `curl -I https://<app>/connect/ABCD2345` shows `x-robots-tag: noindex, nofollow`.

## What the installed website does without internet

It opens and says that it cannot reach the server. Nothing can be read or recorded offline. The service worker
([frontend/public/sw.js](../frontend/public/sw.js)) keeps only the app's own files. Personal, salary and login data are
never stored by it; a browser test checks that. Installing needs https, which Vercel provides.

## Before real people use it

Work through [remaining-setup.md](remaining-setup.md), remove the test phone numbers in Supabase, and never run
`seed-demo` on this project.

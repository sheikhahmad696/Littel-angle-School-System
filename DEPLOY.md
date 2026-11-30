# Deploy to Vercel (free tier) — step by step

You need: a Vercel account (free), this repo on GitHub, and about 10 minutes.
Vercel is **not** connected to Muse, so these steps are done by you in the
Vercel dashboard. Nothing here costs money if you stay on the free tiers.

## 1. Push this code to GitHub

(Do this only after you have reviewed the code in
`~/workspace/little-angel-build/new/` and approved the push.)

Push the contents of `new/` to the `sheikhahmad696/Littel-angle-School-System`
repo, main branch — replacing the old `backend/`, `frontend/`, `db (1).sql`
and root `package.json` layout with this new layout. Keep the old `School/`
folder if you still want the public marketing site; the new code links to
`/school/index.html` but does not include that folder.

## 2. Import the repo into Vercel

1. Go to https://vercel.com/new — sign in with the same account you use
   for Vercel (the free Hobby plan is enough).
2. **Import Git Repository** → choose `sheikhahmad696/Littel-angle-School-System`.
3. Framework Preset: **Other**. Root Directory: leave as the repo root.
   Build Command: leave empty. Output Directory: leave empty.
   (The `vercel.json` in this repo does the routing.)
4. **Do not deploy yet** — first add the database and environment variables.

## 3. Create the free database

1. In the Vercel project, go to **Storage → Create Database**.
2. Choose **Neon Postgres** (this is Vercel Postgres, powered by Neon).
3. Pick the free tier, any region close to you, and create it.
4. Vercel will add a `DATABASE_URL` (and related) environment variable
   to the project automatically. Check under **Settings → Environment
   Variables** that `DATABASE_URL` is present for Production.

If Vercel does not add it automatically, create a Neon account at
https://neon.tech (free tier), create a project/database, copy its
connection string, and add it in Vercel as `DATABASE_URL`.

## 4. Set the environment variables

In Vercel: **Settings → Environment Variables**. Add these (names exactly):

| Name | Value — what to put |
|---|---|
| `DATABASE_URL` | Added automatically by the Neon integration (see step 3). |
| `JWT_SECRET` | A long random string. Generate one locally with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` — paste the output, never share it. |
| `ADMIN_EMAIL` | The first admin's email, e.g. the admin email you gave Muse. Used only once, by the seed step below. |
| `ADMIN_PASSWORD` | The first admin's password (at least 8 characters). Used only once, by the seed step below. **Remove this variable after seeding.** |
| `ALLOWED_ORIGIN` | Your deployed URL, e.g. `https://little-angel-school.vercel.app` (Vercel shows it after the first deploy). |

## 5. Deploy, then create the database tables

1. Click **Deploy** in Vercel. Wait for it to finish and note the URL.
2. On your own computer, in this project folder, with the same values:
   ```bash
   cp .env.example .env
   # edit .env: paste DATABASE_URL and JWT_SECRET (do NOT commit .env)
   npm install
   npm run setup-db
   ```
   This creates the tables. It seeds **nothing** — the database stays empty.
   (If you prefer, run the SQL in `db/schema.sql` directly in the Neon
   dashboard's SQL editor instead.)

## 6. Create the first admin — once only

With the same `.env` (including `ADMIN_EMAIL` and `ADMIN_PASSWORD`):

```bash
npm run seed-admin
```

This creates exactly one admin user, with the password bcrypt-hashed.
Then **delete `ADMIN_PASSWORD` from Vercel** (Settings → Environment
Variables) and from your local `.env`. The admin must change their
password on first sign-in.

## 7. Sign in and add real data

1. Open your Vercel URL → **Sign In** → choose **Admin**, sign in with
   the admin email and password.
2. You will be asked to change the password. Do that.
3. Add a class first, then students, then teachers. Fee vouchers and
   attendance only work once students exist — the screens will show an
   empty state until then, which is correct.

## 8. Forgot password (no mail service)

There is no email service on the free tier, so password recovery works
like this: an admin signs in, resets a user's password to a temporary
one (API: `POST /api/auth/reset-password`, admin only), gives it to the
user, and the user is forced to change it on next sign-in.
Use the **Change Password** flow on the login page after a reset.

## Local development

```bash
cp .env.example .env   # DATABASE_URL = your Neon URL (or a local Postgres URL)
npm install
npm run setup-db
npm run seed-admin     # once
npm start              # http://localhost:5000
```

## Troubleshooting

- **"DATABASE_URL is not set" / 503 on /api/health** — the variable is
  missing in Vercel, or the Neon database was not created. Check step 3–4.
- **"JWT_SECRET is not set" on login** — add `JWT_SECRET` in Vercel and
  redeploy.
- **Login says "Invalid username or password"** — the admin was not
  seeded, or the password was typed wrong. Re-run `seed-admin` (it will
  say the admin already exists if it did) or use the admin reset flow.
- **Pages show "Session expired"** — sign in again; tokens last 24 hours.

# Secret Santa 🎅

A mobile-first Secret Santa web app for a small friends group (5 to 20 people).
Next.js (App Router) + TypeScript + Tailwind on Vercel, Supabase Postgres for data.

## Features

- **Admin (organiser)**: sets a PIN on first launch, adds names, gets a 6-character code per person
  (no look-alike letters such as O/0, I/1), shares each code with a **WhatsApp** button or **Copy**.
  The admin also plays, with their own code.
- **Members**: no signup, no email. Enter the code once, stay logged in on that phone (httpOnly cookie).
- **The draw** runs once on the server for everyone: nobody gets themselves, everyone gives and
  receives exactly once, no two people get each other (3+ people), and **keep-apart pairs**
  (e.g. a couple) are respected. If the pairs make it impossible, the admin sees a clear error.
  The database checks every rule again before saving.
- After Start, the list is locked. **Reset draw** works only before anyone has seen their name.
  The admin never sees who got whom, only who has joined and who has spun.
- **Spin**: slot-machine reel lands on your person, then confetti. The result always comes from the
  server and is saved, so the next visit shows the same name. No re-spin.
- **Reveal day countdown** and **Reveal all**: everyone sees "who was whose Santa" with an animation.
- **Anonymous messages**: Santa to their person and replies back, 300 characters max, refreshes every 15 seconds.
- **Christmas look**: falling snow, fairy lights, gold foil text, confetti, optional "Jingle Bells"
  music (off by default). Three themes the admin can switch: **Evergreen Gold** (default),
  **Midnight Frost** and **Candy Cane**.
- **PWA**: manifest, icons and service worker, so "Add to Home Screen" opens it full screen.
  Each code is tied to the first browser that uses it (a cookie), and on iPhone the home screen
  app keeps its own cookies apart from Safari. So members should add it to the home screen first
  and enter their code there. Otherwise they see "already opened in another browser" and the admin
  must tap **Reset phone** for them.

## How the data is protected

- Tables live in a private `santa` schema that the Supabase Data API does not expose, with
  Row Level Security on and no policies.
- The app only calls Postgres functions named `ss_*` (SECURITY DEFINER). Each one checks a session
  token, the member code or the admin PIN (stored as a bcrypt hash).
- So the app needs only the **publishable key**, never the service role key.
- Code guessing is slowed twice: a per-IP limit on the login route, and in the database a per-IP limit
  (30 wrong codes or 10 wrong PINs per 15 minutes or less) plus a much higher shared limit. A stranger
  can no longer lock everyone out, and a phone already linked to its code always gets back in.
- Note: anyone with access to the Supabase dashboard can still open the tables, so the organiser
  should not browse `santa.members` if they want to stay surprised.

## Setup

1. **Supabase**: create a project, open **SQL Editor**, paste `supabase/schema.sql` and run it.
2. Copy the project URL and the publishable key (Project Settings > API Keys).
3. **Vercel**: Add New > Project > import this GitHub repo, add the env vars below, Deploy.
4. Open the site, go to `/admin`, set your name and PIN, add people, share codes, press **Start draw**.

Env vars (see `.env.example`):

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` |

Every push to `main` redeploys automatically once the repo is connected to Vercel.

## Develop

```bash
npm install
cp .env.example .env.local   # fill in the two values
npm run dev                  # http://localhost:3000
npm test                     # draw tests: 1000 runs per group size 3 to 20, with and without exclusions
npm run build
```

Main files: `src/lib/draw.ts` (the draw), `src/app/api/*` (server routes), `src/components/*` (UI),
`supabase/schema.sql` (database and functions), `public/sw.js` (service worker).

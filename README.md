# Gym Tracker

A mobile-first workout tracker: log lifts, run periodized programs (5/3/1, a custom 4-day
powerlifting split, or your own routines), track bodyweight/training maxes, and follow friends in a
social feed. Self-hosted from one laptop, reachable from anywhere via Tailscale — not a public SaaS.

## Stack

- **Frontend**: React 18 + TypeScript + Vite, Tailwind CSS, `react-router-dom` (`apps/web`)
- **Backend**: Node/Express + TypeScript (`apps/server`)
- **Database**: PostgreSQL via Prisma ORM (`apps/server/prisma/schema.prisma`)
- **Monorepo**: npm workspaces — `apps/web`, `apps/server`, `packages/shared` (the pure
  calculation engine for programs/power-split, shared by both ends)

## Getting started

Requires a local Postgres instance (see `apps/server/.env` for the connection string) and
`apps/server/.env` filled in from `.env.example`.

```bash
npm install
npm run db:migrate   # apply Prisma migrations
npm run db:seed      # seed exercise library + a pre-built 5/3/1 program
npm run dev:server   # http://localhost:4000
npm run dev:web      # http://localhost:5173
```

The first account needs to be created by hand (via `prisma studio` or a direct insert) with
`isAdmin: true`, since signup normally requires an invite code minted by an existing admin — see
"Accounts & invites" below.

## Accounts & invites

Every person has a real account (email + password, bcrypt-hashed, session via signed cookie) — not
a shared household password. Signup is **invite-only**: an admin mints a code from
**Settings → Account → Invites**, and whoever signs up with it gets their own profile, workouts, and
follow relationships.

- Accounts are **public** (anyone can view your profile/workouts) or **private** (only approved
  followers can) — set during onboarding, changeable later.
- A follow request on a private account needs approval; public accounts auto-accept.
- Admins get a **Users** section in Account Settings listing every account, with a detail page and
  the ability to grant/revoke admin access.
- First-time signup lands on a one-time Onboarding screen (username/name/age/birthday) before the
  rest of the app unlocks.

The in-app **Settings → Read Me** page has the user-facing version of all of this plus phone-specific
install instructions — keep that in sync if this section changes.

## Database & backups

Postgres is the system of record; Prisma migrations live in `apps/server/prisma/migrations/` (never
hand-edit an already-applied one — add a new migration instead).

- **Daily backups**: `apps/server/scripts/backup-db.ps1` runs `pg_dump` (reads `DATABASE_URL`
  straight from `.env`, nothing duplicated) into `apps/server/backups/` (gitignored, 14-day
  retention, auto-pruned each run). Registered as a Windows scheduled task, **"GymTracker DB
  Backup"**, daily at 23:00 (`-StartWhenAvailable`, so a sleeping/off laptop still catches up once
  it's next awake — 23:00 specifically because the laptop is reliably on by then, unlike early
  morning). Recreate the task with:
  ```powershell
  $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument '-ExecutionPolicy Bypass -File "<repo path>\apps\server\scripts\backup-db.ps1"'
  $trigger = New-ScheduledTaskTrigger -Daily -At 11:00PM
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
  Register-ScheduledTask -TaskName "GymTracker DB Backup" -Action $action -Trigger $trigger -Settings $settings -Description "Daily pg_dump of the gymtracker Postgres database, 14-day retention." -RunLevel Limited
  ```
  Backups live inside the OneDrive-synced project folder on purpose — every dump gets a free offsite
  copy, which is the actual point of a backup.
- **Restore**: stop the app server first, then
  `pg_restore -h 127.0.0.1 -U gym -d gymtracker --clean --if-exists <dump file>`.
- **Manual backup**: `powershell -ExecutionPolicy Bypass -File apps\server\scripts\backup-db.ps1`, or
  `Start-ScheduledTask -TaskName "GymTracker DB Backup"`.

## Version control

The repo is on git, pushed to `github.com/Aziz-Fahmi/gym-tracker` (private). `gh auth setup-git`
configures the credential helper so pushes don't prompt for login. `.gitignore` excludes
`node_modules/`, build output, `.env`, the Postgres DB files/backups/data-export, the exercise media
library (`apps/server/media/` — third-party, see ATTRIBUTION.md, rebuilt via `npm run
setup:exercises`), and Claude Code's local/machine-specific state.

## Running it in production / from your phone

The Vite dev server binds `host: true`, so it's reachable on the LAN at `http://<laptop-IP>:5173/`.
To reach it from **outside** the LAN too (e.g. at the gym), this project uses
[Tailscale](https://tailscale.com): install it on the laptop and phone, sign into the same account on
both, and on the phone browse to the laptop's Tailscale MagicDNS address instead of its LAN IP.
**Both ends need Tailscale actually open** — nothing is exposed publicly, only devices on your own
Tailscale account can reach it.

**Use the HTTPS address, not plain IP**, to install it as a home-screen app (Chrome only offers
install on a secure origin): `https://<your-machine>.<your-tailnet>.ts.net:5173/` — your own
MagicDNS name, shown by `tailscale status` on the laptop. This needs a Tailscale HTTPS cert issued
once:
```bash
tailscale cert --cert-file launcher/tls-cert.pem --key-file launcher/tls-key.pem <your-machine>.<your-tailnet>.ts.net
```
(gitignored; regenerate if the project ever moves machines — the cert is tied to that MagicDNS name).
Set `TAILSCALE_APP_HOST` in `apps/server/.env` to that same hostname — `launcher/control-server.js`
reads it from there so the dashboard links to the right address.
`vite.config.ts` picks the cert up automatically if present, falling back to plain HTTP otherwise.
Certs auto-renew on Tailscale's side but aren't re-issued by anything running locally — redo the
command above if the phone ever shows a cert warning.

### Remote control (start/stop/restart from your phone)

`launcher/control-server.js` — a tiny, dependency-free Node HTTP server, **separate from the app
itself**, always listening on port `4999`. It exists so the app has a "start" button reachable even
when the app itself is stopped.

- Auto-starts at Windows login (Startup-folder shortcut → `launcher/start-control-server-hidden.vbs`,
  no visible console window). If that shortcut is ever lost (e.g. after moving the project folder),
  recreate it via a `WScript.Shell` COM call in PowerShell.
- Reachable at `http://<tailscale-address>:4999/` — **Start**/**Stop**/**Restart** buttons plus a
  live status line.
- **Start/Restart** run `npm run prod:server` + `npm run prod:web` (production builds, not the dev
  servers — meaningfully faster/less janky on a phone connection) detached, and start Tailscale's
  tray app if it isn't running. **Restart** is what you want after any code change, since it rebuilds
  first.
- **Stop** kills whatever's listening on ports 4000/5173 by PID (`netstat`/`taskkill`), not by
  tracking child-process references — survives the control server itself restarting.
- `GET /status` → `{ backendUp, frontendUp }`.

`Gym Tracker.exe` (project root, compiled from `launcher/start-gym-tracker.ps1` via `ps2exe`) is a
one-click way to start Tailscale + the app from the laptop itself, fully backgrounded — re-run
`Invoke-ps2exe -inputFile .\launcher\start-gym-tracker.ps1 -outputFile ".\Gym Tracker.exe"` if you
edit the source script.

## Live workout notifications

Installed as a PWA (`public/manifest.json`, service worker at `public/sw.js`). While a workout or
activity is in progress, the current exercise/set is pushed to a real OS notification with
**Complete set**/**Skip** action buttons, updating in place (one notification, `silent: true`, never
re-created) rather than re-alerting every update. Android/Chrome only — iOS Safari doesn't support
actionable notifications from installed web apps. See `src/lib/workoutNotification.ts` and
`public/sw.js` for the implementation; `ExerciseRestTimer`'s `onRemainingChange` feeds the live rest
countdown into it.

## Exercise library & media

Exercises carry muscle groups, equipment, and an optional image — your own upload, or a synced demo
image from ExerciseDB (RapidAPI). The sync is entirely offline/batch, never called from a live
request:

- `npm run import:exercises` — bulk-imports the library from ExerciseDB for a curated set of body
  parts, safe to re-run (skips/backfills rather than duplicating).
- `npm run sync:exercise-media` — fills in `demoImageUrl` for exercises missing one, via fuzzy
  name-matching (`apps/server/src/services/exerciseNameMatch.ts`) with a confidence threshold; logs
  anything it's not confident about instead of guessing.
- `npm run fix:exercise-names` — a second pass for exercises that still have no match, trying name
  variants (strips parentheticals, expands abbreviations like "OHP").
- `EntityImage` resolves, in order: your uploaded `imageUrl` → synced `demoImageUrl` → a static
  `/exercise-images/<slug>` convention → a placeholder icon.

See `apps/server/src/services/exerciseDbTaxonomy.ts` for how ExerciseDB's vocabularies map onto this
app's smaller equipment/muscle-group lists, and `apps/server/scripts/` for the handful of one-off
backfill scripts from building out the library (each has its own doc comment explaining what it was
for).

## App structure

Four bottom-nav sections:

- **Home** — your feed of completed workouts/activities (yours and people you follow), a
  muscle-recovery diagram, and quick access to the exercise library.
- **Workout** — start a routine, the 4-Day Powerlifting Split generator (`/workout/power-split`),
  5/3/1 block builder, browse public programs (Explore), or build/edit a custom routine.
- **Progress** — stats, workout-frequency chart, bodyweight tracking, PR table, and workout history
  (calendar + list/gallery views).
- **Profile** (yours, or `/u/:handle` for anyone else) — bio, stats, best lifts, and (if public or
  you're an approved follower) their workout history. **Friends** (`/friends`) is the
  follow/follow-request/search screen; **Notifications** covers likes/comments/follow activity.

A gear icon opens **Settings**: Account (profile, invites, admin-only Users list), Theme
(dark/light), Import/Export (CSV, four datasets — workouts/bodyweight/activities/routines), Data
(unit preferences), Trash (soft-deleted items, restorable for a window before permanent deletion),
Read Me, About.

Starting a workout opens `/session/:id` — auto-populated from the program, editable live, swipe a
set left to delete, one exercise expanded at a time with the rest collapsed to tap-to-focus rows. A
floating bar shows the in-progress workout/activity on every other page so you can jump back in.
Tapping a feed card opens that workout **read-only**; editing only happens from Progress's workout
history.

## Known gaps / explicitly deferred

- CSV import/export covers workouts, bodyweight, activities, and custom routines — not the exercise
  library itself as a standalone list, and not 5/3/1 programs (their `%TM` sets don't fit the fixed
  sets/reps CSV shape).
- UI language is English-only for now (`User.language` exists in the schema for later; no
  translated strings yet beyond the scaffolding).
- The laptop has to be **on and awake** (not just powered on) for the app or remote control to
  respond — no Wake-on-LAN support here.
- The `.exe` launcher and control server assume Tailscale is installed at its default path
  (`C:\Program Files\Tailscale\`) and that the project folder hasn't moved relative to where the
  Startup shortcut points.
- ExerciseDB name-matching only catches exercises whose name overlaps enough with ExerciseDB's own —
  short/generic/oddly-worded names are intentionally left unmatched rather than guessed; fix by hand
  via `npm run db:studio` or by renaming to something closer to ExerciseDB's naming.

## License

All rights reserved — see [LICENSE](./LICENSE). This is a personal project, not open source; the
code is public for reference only, not for reuse or redistribution.

# Gym Tracker

A mobile-first workout tracking app: log lifts, run periodized programs (e.g. 5/3/1) or simple
custom routines, track bodyweight and training maxes, and review progress over time. Built for
local, single-user use.

## Stack

- **Frontend**: React + TypeScript + Vite, Tailwind CSS, `react-router-dom` (`apps/web`)
- **Backend**: Node/Express + TypeScript (`apps/server`)
- **Database**: SQLite via Prisma ORM (swap the datasource to Postgres later with no schema changes)
- **Monorepo**: npm workspaces (`apps/web`, `apps/server`, `packages/shared`)

## Getting started

```bash
npm install
npm run db:migrate   # apply Prisma migrations
npm run db:seed      # seed exercise library + a pre-built 5/3/1 program
npm run dev:server   # http://localhost:4000
npm run dev:web      # http://localhost:5173
```

There's no login — the app runs as a single local user (`getDefaultUser()` on the backend
auto-creates it). Auth can be layered in later without a schema rewrite (see `User` model).

### Exercise demo images (ExerciseDB / RapidAPI)

Optional — the app works fine without it. To pull in demo images for your exercise library from
[ExerciseDB v2 by AscendAPI on RapidAPI](https://rapidapi.com/ascendapi/api/edb-with-videos-and-images-by-ascendapi)
(the integration is built and confirmed against this specific listing):

1. Subscribe to that ExerciseDB listing on RapidAPI and copy your key.
2. Copy `apps/server/.env.example` to `apps/server/.env` (already gitignored) if you haven't, and
   fill in `RAPIDAPI_KEY` and `RAPIDAPI_HOST` (defaults to
   `edb-with-videos-and-images-by-ascendapi.p.rapidapi.com`).
3. Run `npm run sync:exercise-media` — a one-off script that searches ExerciseDB by name for every
   exercise already in your database and writes back a matched image, logging anything it wasn't
   confident about so you can fix it by hand.

This is the **only** place in the codebase that calls RapidAPI — normal app usage (including the
`GET /api/exercises/:id/media` route) only ever reads back what the sync script already wrote, so
using the app doesn't consume your RapidAPI rate limit. See "ExerciseDB media sync" below for
details.

**One-click launcher**: double-click `Gym Tracker.exe` in the project root instead of running the
two `npm run dev:*` commands by hand — it starts Tailscale (see below) if it isn't already running,
then opens `dev:server` and `dev:web` each in their own console window. It's compiled from
`launcher/start-gym-tracker.ps1` (via the `ps2exe` PowerShell module) — re-run
`Invoke-ps2exe -inputFile .\launcher\start-gym-tracker.ps1 -outputFile ".\Gym Tracker.exe"` if you
edit that script.

### Using it from your phone

The Vite dev server binds `host: true` (`apps/web/vite.config.ts`), so it's reachable from any
device on the same network at `http://<laptop-LAN-IP>:5173/` — find the IP with `ipconfig`. To reach
it from **outside** that network too (e.g. at the gym), this project uses
[Tailscale](https://tailscale.com) (free for personal use): install it on both the laptop and the
phone and sign into the same account on both, then on the phone browse to the laptop's Tailscale
address instead of its LAN IP (`tailscale ip -4` on the laptop to find it) — it works over mobile
data or any Wi-Fi, not just your home network. **Tailscale has to be open on both ends** and the
laptop has to be on with the dev servers running; nothing is exposed publicly, only devices signed
into your own Tailscale account can reach it. The same instructions live in-app under
**Settings → Read Me**.

**To install it as an app on your phone (recommended — see "Live notification" below), you must use
the HTTPS MagicDNS address, not the plain IP:** `https://bratan.taila30b39.ts.net:5173/`. Chrome only
offers "Add to Home screen"/install for a secure origin (HTTPS or `localhost`) — plain `http://<ip>`
never shows an install prompt, PWA manifest or not. This required enabling **HTTPS Certificates**
once in the Tailscale admin console (`login.tailscale.com/admin/dns`) and issuing a cert for the
laptop's MagicDNS name:
```
tailscale cert --cert-file launcher/tls-cert.pem --key-file launcher/tls-key.pem bratan.taila30b39.ts.net
```
`vite.config.ts` picks those files up automatically if present (falls back to plain HTTP if they're
missing) — see `launcher/tls-cert.pem`/`tls-key.pem` (gitignored; regenerate with the command above if
the project ever moves machines, since the cert is tied to that specific MagicDNS name). Tailscale
certs auto-renew but aren't renewed by anything running continuously — re-run the command above if the
phone ever shows a certificate warning.

### Starting/stopping it remotely from your phone

`launcher/control-server.js` is a tiny, dependency-free Node HTTP server (plain `http`/`child_process`,
no Express) that runs **separately from the app itself**, on port `4999`. It exists because the app
can't have a "start" button inside it — if the dev servers are stopped, there's no running server to
load that button from in the first place. The control server solves that by being always-on:

- Auto-starts at Windows login via a Startup-folder shortcut (`Gym Tracker Control Server.lnk` →
  `launcher/start-control-server-hidden.vbs`, which runs it with no visible console window) — set up
  once via `New-Object -ComObject WScript.Shell` in PowerShell; see git history / ask if you need to
  recreate it (e.g. after moving the project folder).
- Reachable at the same Tailscale address as the app, just on port 4999
  (`http://<tailscale-ip>:4999/`) — a minimal page with **Start**/**Stop** buttons and a live status
  line, no build step. Gated by HTTP Basic Auth using the same `APP_PASSWORD` as the app (see
  "Login / logout" below) — your browser's native login prompt, not a custom form.
- `GET /start` spawns `npm run dev:server` and `npm run dev:web` detached (plus starts Tailscale's
  tray app if it isn't already running) and returns immediately — give it 5–10 seconds before opening
  the main app link.
- `GET /stop` kills whatever's actually listening on ports 4000/5173 (via `netstat`/`taskkill /T /F`
  on those PIDs), rather than tracking child-process references — robust even if the control server
  itself gets restarted (e.g. after a reboot) without losing track of what it started earlier.
- `GET /status` returns `{ backendUp, frontendUp }` as JSON (quick TCP connect check on each port).
- Every spawned child process has an `error` listener attached, and the process has global
  `uncaughtException`/`unhandledRejection` handlers — found the hard way while building this: an
  unhandled `error` event on a `ChildProcess` throws and kills the whole Node process by default,
  which would silently take down the one thing that's supposed to always be reachable.
- Same instructions live in-app under **Settings → Read Me**.

### Backups

`apps/server/scripts/backup-db.ps1` runs `pg_dump` against the live Postgres database (reads
`DATABASE_URL` straight out of `apps/server/.env`, so there's no password duplicated anywhere else)
and writes a timestamped, compressed, `pg_restore`-able dump to `apps/server/backups/` (gitignored).
It also deletes anything older than 14 days on each run, so the folder doesn't grow forever.

- Registered as a Windows scheduled task, **"GymTracker DB Backup"**, daily at 03:30 (`-StartWhenAvailable`,
  so it still runs shortly after if the laptop's asleep/off at that time). Recreate it with:
  ```powershell
  $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument '-ExecutionPolicy Bypass -File "<repo path>\apps\server\scripts\backup-db.ps1"'
  $trigger = New-ScheduledTaskTrigger -Daily -At 3:30AM
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
  Register-ScheduledTask -TaskName "GymTracker DB Backup" -Action $action -Trigger $trigger -Settings $settings -Description "Daily pg_dump of the gymtracker Postgres database, 14-day retention." -RunLevel Limited
  ```
- `apps/server/backups/` lives inside the OneDrive-synced project folder on purpose — every dump gets
  an automatic offsite copy for free, with no extra setup, which is the actual point of a backup (a
  laptop-local-only backup doesn't protect against the laptop itself failing).
- To restore: `pg_restore -h 127.0.0.1 -U gym -d gymtracker --clean --if-exists <dump file>` (stop the
  app server first so nothing's writing to the DB mid-restore).
- Run it manually any time with `powershell -ExecutionPolicy Bypass -File apps\server\scripts\backup-db.ps1`,
  or trigger the scheduled task on demand with `Start-ScheduledTask -TaskName "GymTracker DB Backup"`.

### Login / logout

There's still only one local user (`getDefaultUser()` — see below), so "login" is a single shared
password (`APP_PASSWORD` in `apps/server/.env`) rather than accounts — a "someone picks up my phone"
deterrent, not real multi-user auth:

- `apps/server/src/lib/auth.ts` — session tokens are `<expiryTimestamp>.<hmac>`, HMAC-signed with
  `APP_PASSWORD` itself (via Node's built-in `crypto`, no JWT library). Changing the password
  invalidates every existing session automatically, as a side effect of the signing key changing —
  a deliberate "log everyone out" escape hatch, not just a password change.
- `POST /api/auth/login` sets an `httpOnly` cookie (no `secure` flag, so it still works whether the
  page loaded over Vite's HTTPS or plain HTTP — a non-`secure` cookie is sent over both; the backend
  API itself is still plain HTTP on localhost, reached via Vite's `/api` proxy either way);
  `POST /api/auth/logout` clears it; `GET /api/auth/me` lets the frontend check on load.
  `apps/server/src/lib/requireAuth.ts` gates every other `/api/*` route — mounted in `index.ts` after
  `/api/health` and `/api/auth/*` specifically so those two stay reachable pre-login.
- Password comparison and session-token verification both use `crypto.timingSafeEqual` rather than
  `===`, so a wrong guess can't be narrowed down via response-time differences.
- Frontend: `App.tsx` calls `GET /api/auth/me` on load and renders `Login.tsx` instead of the router
  if it comes back unauthenticated; **Settings → Log out** calls `POST /api/auth/logout` then reloads.
- The control server (above) checks the same `APP_PASSWORD` for Basic Auth by reading
  `apps/server/.env` directly with a few lines of hand-rolled parsing (`readAppPassword()` in
  `control-server.js`) — deliberately not the `dotenv` package, since `launcher/` isn't its own npm
  workspace and depending on hoisting resolving correctly felt fragile for one env var.
- Changing `APP_PASSWORD` requires restarting **both** the main server and the control server to take
  effect — `tsx watch` (the main server) only restarts on `.ts` file changes, not `.env` changes, and
  `control-server.js` re-reads the file on every request so it doesn't need restarting at all, but the
  main server does.

## App structure

Three bottom-nav sections:

- **Home** (`/`) — quick "Start New Workout"; a collapsed-by-default **Activities** section
  (Running/Walking/Swimming, plus custom ones you add) for managing the list — a 3-dot menu per
  row (Edit, Copy, Delete; editing lets you change the name and upload/change a photo) — starting
  one happens from the Workout tab instead; and a collapsed-by-default Exercise Library:
  searchable/filterable (by muscle category and equipment, both multi-select and cross-synced)
  exercises grouped into collapsible sections per muscle group. Add/copy/edit/delete exercises via
  a 3-dot menu — editing expands the exercise's own card in place (not a separate form) — including
  flagging an exercise as **timed** (e.g. Plank) and uploading/changing its photo. A timed exercise
  gets a simplified 3-column set table (Set / Time / Previous Record) with no warmup set, a
  tap-to-start in-cell stopwatch that logs the duration when stopped, and the last time you did
  that exercise (from an earlier session) shown for reference.
- **Workout** (`/workout`) — your routines (5/3/1 + custom) and your activities, both start from
  here. Tapping a routine expands its day picker **inline, right under that routine** (an accordion —
  only one routine's days show at a time); pick a day, then press **Start Workout** to begin
  (selecting a day previews it — it doesn't auto-start). Each routine has a 3-dot menu (Edit for
  custom routines, Delete). The Activities section here is collapsed by default, same as Home's.
  "New Routine" builds a custom routine day-by-day with a multi-select exercise picker; each
  exercise's sets are edited individually (its own reps + optional fixed weight per set, with
  +/- Add/Remove set), so a pyramid or any other non-uniform rep scheme can be built directly in the
  UI rather than only via CSV import. The Activities section here lists every activity with a
  **Start Activity** button that begins a live-timed distance/duration log (`/activity/:id`).
- **Profile** (`/profile`) — stats (workouts completed, hours trained), a workout-frequency chart
  (date range selector, real x/y axes), a calendar (`RangeCalendar` — tap a day, then another, to
  filter every section on the page — stats, chart, and the workout list — down to that range; tap the
  start day again to clear it), a collapsible bodyweight card (range pills + a prominent "Add weight"
  button opening the full-screen ruler `WeightPicker`; the chart has no header label, just the line
  with each shown point's weight labeled in white directly above it and the date — "Jul 16" style —
  beneath that; "Compare" and "Edit entries" sit as a centered secondary pair below the chart), and
  the workout history. **"Previous workouts" defaults to just the current week** (Monday-first) with
  a "Show all workouts" button to reveal everything — an explicit date range picked from the calendar
  above overrides that default instead of compounding with it. Each
  past workout has a 3-dot menu: **Save as Routine**, **Add to Routine** (append as a new day to
  one or more existing custom routines), **Copy Workout**, **Edit Workout**, **Delete Workout**.
  Standalone activities (cardio logged with no attached workout) count as their own completed
  "workout" in the stat tile, the frequency chart, and the calendar's dots — an activity attached
  *to* a workout doesn't add a second count, since that day is already represented by the workout.

A gear icon (top-right of Home/Workout/Profile) opens **Settings** (`/settings`):

- **Account** — picture, name, age, bio, sex, birthday; 3-dot menu to edit or clear.
- **Theme** — dark (default) or light, applied instantly and persisted (`localStorage`).
- **Import / Export Data** — a guided, selective CSV workflow driven by one schema
  (`apps/web/src/lib/csvSchema.ts`) shared by every part of the page, covering four datasets:
  **Workouts** (one row per logged set), **Bodyweight**, **Activities** (standalone or
  workout-attached), and **Routines** (custom routines only — 5/3/1's `%TM` sets don't fit the fixed
  sets/reps CSV shape). Routines are one row per **set**, so unlike the "New Routine" builder (which
  targets the same reps/weight for every set of an exercise), a CSV-imported routine can give each
  set its own reps and weight — e.g. a pyramid (10×40kg, 8×50kg, 6×60kg on the same exercise).
  - **Export**: tick which datasets to include, then tick/untick individual columns within each.
    Columns needed to re-import a file later are badged; unchecking one shows a warning that the
    resulting file won't be re-importable, but doesn't block the export (e.g. exporting just
    exercise/weight/reps for a spreadsheet).
  - **Blank templates**: a "Download blank template" button per dataset produces a header-only CSV
    to fill in by hand, paired with a collapsible table listing every column's Required/Optional
    status and what to put in it.
  - **Import**: accepts the four files independently (any combination). Runs routines → workouts →
    activities → bodyweight, recreating everything with original dates/statuses preserved (not
    "today"). Exercises/activities/routine exercises are matched by name and created on the fly if
    missing. A newly created exercise's category (normalized to "compound"/"accessory", defaulting to
    accessory if the CSV value isn't one of those) and muscle group (from the optional
    `exerciseMuscleGroup` column) are set from the file too, so it's grouped and filterable in the
    Exercise Library right away instead of falling into an ungrouped bucket. Before creating anything,
    if the file references exercise/activity names that don't already exist, a confirmation dialog
    lists what's about to be added and lets you cancel with nothing changed. Anything the import does
    create shows a "New" tag next to it in the Exercise Library / Activities lists on Home for about a
    day afterward (`apps/web/src/lib/recentImport.ts`, tracked client-side — not part of the data
    model). Rows missing a required field are skipped and counted rather than silently imported with
    blanks; a bad row never aborts the rest of the file. The summary reports per-dataset counts plus
    the first ~20 actual error
    messages (e.g. which row, which routine name collided).
  - Weights are always kilograms and distances always kilometers inside every CSV, regardless of
    your display unit.
- **Parameters** — weight unit (kg/lbs) and distance unit (km/miles) are fully wired up: every
  weight and distance shown or entered anywhere in the app (bodyweight chart, workout set table
  and volume, routine builder's fixed-weight field, activity distance) converts to/from your
  selected unit. Storage stays canonical (kg/km) forever — switching the unit only changes display
  and how new input is interpreted, never rewrites history. Length unit (cm/inches) is stored but has
  no feature surface yet (no length measurements exist). Language is **English only** — the dropdown
  isn't offered with untranslated languages that would silently do nothing if picked.
- **Read Me** — its own settings page (not nested inside Parameters) explaining the app's layout and,
  importantly, that Tailscale needs to be open on both the laptop and the phone for remote access to
  work.
- **About** — what the app is, what it does, what it's built with, and a note that everything stays
  local (no external services).

### Active workout

Starting a workout opens `/session/:id`. It auto-populates sets from the program's `%TM` targets
(or a warmup + 2 working sets for freeform additions — timed exercises skip the warmup and just get
3 working sets), lets you rename the workout inline, add/edit sets and exercises (multi-select
picker with the same category/equipment filters), run a per-exercise rest timer, and pause/resume
the elapsed-time clock. Each non-timed set has a **checkbox** (`SetLog.isDone`) marking it done —
ticking it **starts that exercise's rest timer automatically** (unticking doesn't stop it, so an
accidental toggle mid-rest doesn't reset your countdown); done sets dim slightly to show progress at
a glance. Weight and reps are each their own light-bordered chip, **tap either one independently** to
edit just that value inline (auto-saves on blur/Enter, no shared "edit the whole row" form) — and the
set-number/warmup badge is itself tappable to toggle warmup, which renumbers the remaining working
sets automatically (labels are computed sequentially from `isWarmup` + order, not a stored "set
number" you'd otherwise have to edit by hand). **Swipe a set left to reveal Delete**
(`SwipeToDelete` — pointer-events based, no library; distinguishes a drag from a tap so it doesn't
fight with tap-to-edit on the weight/reps chips) instead of an always-visible × button, with the usual
**confirm dialog** before it actually deletes. **Only one exercise is expanded at a time** — the rest collapse to a
tap-to-focus summary row, so the workout reads as one exercise at a time instead of a long scroll.
"Finished — next exercise" collapses the current one and expands whichever comes next; tapping any
collapsed row jumps straight to it. You can also **add an activity to the same workout** (e.g. 10 min of indoor
cycling after lifting) via "+ Add Activity" — pick the activity (searchable, with a "Show more" for
the full list beyond the first 3), enter how long it took as hours + minutes, then log it — the same
"enter the numbers, then mark it done" flow as a set, not a live start/stop clock. There's no target
duration to set up front; the activity is recorded as already-completed the moment you log it, with
distance/notes editable afterward and a Discard button to remove it. A program day's planned
activities show up the same way, as a card waiting for you to enter the time and complete it, rather
than auto-starting a ticking timer. Clicking **Finish** pops up a
summary — time spent, number of exercises, and an optional photo/video upload — which you can skip
with "Done". A "Workout media" section on the session page itself lets you add, change, or remove
that photo/video at any time afterward too (not just right when you finish), the same way exercise
and activity photos work elsewhere (uploaded as a data URL, no separate file storage). While a workout *or* a
standalone activity is in progress, a floating bar appears above the bottom nav on every other page
— showing the name, live timer, and (for workouts) the next not-yet-logged exercise — tap it to
jump back in, or discard from there. Completed standalone activities (not attached to a workout)
show up alongside workouts in Profile's "Previous workouts" list, sorted together by date.

### Feed

Not a separate tab — per the Nocturne redesign, **Home itself is the feed** (`FeedSection.tsx`),
a social-feed-style view of every **completed** workout/activity, newest first. Each card: your
profile picture/name/date (from `GET /api/user`) at the top, the workout's name, then
**duration · volume · sets** (volume = Σ `weight × reps` over **working sets only** — warmups are
excluded, same convention most training logs use, shown compact as `10.2k` past 1000 via
`formatCompactWeight`), the workout's attached photo/video if it has one (tap to open full-screen via
the same `MediaLightbox` used elsewhere, or in the Gallery view a tap opens a lightbox with a
separate "View workout"/"View activity" button rather than navigating straight there), and the first
few exercises logged with their name.

**Tapping a card opens the workout/activity read-only** (`/session/:id?readonly=1` or
`/activity/:id?readonly=1`) — every value is shown exactly as logged, but every mutating control
(rename, add/remove exercise or set, weight/reps steppers, pause/finish/discard, media
change/crop/remove, duration edit, superset link/unlink) is hidden or disabled. `readOnly` is read
once via `useSearchParams()` at the top of `ActiveSession.tsx`/`ActiveActivity.tsx` and threaded down
as a prop/gate rather than forking into two separate page components. **Editing only happens from
Profile's "Previous workouts" list**, which links to the same routes with no `readonly` param.

### Live notification while a workout/activity is running

The app is now an installable **PWA** (`public/manifest.json` + `public/icon.svg` linked from
`index.html`, service worker at `public/sw.js`, registered in `src/main.tsx`). While a workout is
`in_progress`, the currently-focused exercise's next not-done set is pushed to a real OS notification
(via `ServiceWorkerRegistration.showNotification`, not the plain `Notification` constructor — only a
service-worker notification can have action buttons): app name, exercise name, `Set N · weight ×
reps`, and two buttons — **Complete set** (marks that set done and starts its rest timer, same as
tapping the checkbox in the app) and **Skip** (moves focus to the next exercise, same as "Finished —
next exercise"). While the rest timer is actually counting down, the same notification switches to
showing **"Resting — mm:ss left"** with a **Skip rest** button instead, then flips back to the next
set's details once rest ends (`restRemainingSeconds` in `showWorkoutNotification`, mirrored up from
`ExerciseRestTimer` via its `onRemainingChange` prop). It's marked `silent: true` and `renotify:
false`, so updating it (including every second while resting) doesn't buzz/alert each time — it's a
status display, not a stream of alerts. It uses a fixed `tag` so each update replaces the previous one
instead of stacking notifications. A standalone in-progress activity gets a simpler version (elapsed
time + a single "Finish" action), updated every 15s rather than every second. See
`src/lib/workoutNotification.ts` for the show/clear/permission helpers and `public/sw.js` for the
`notificationclick` handling.

**Rest duration is editable per exercise.** `ExerciseRestTimer` still defaults to 2 min, but its
duration is now a small tap-to-edit chip (same pattern as the weight/reps chips) — tap it to type a
new value in minutes (e.g. `3.5`) either before starting (changes what the next start uses) or while
it's actively counting down (extends/shortens the current rest immediately). This is session-scoped
state in `ActiveSession.tsx` (`restDurations`, keyed by entry id) — not saved to the exercise itself,
so it resets to 2 min next workout; if you want a heavier lift to always default to a longer rest,
that'd need a persisted `restSeconds` field on `Exercise`, which doesn't exist yet.

How it resolves a tap: if the app has any open tab (foreground or backgrounded), the service worker
relays the action to it via `postMessage`, and the real page-level handlers run (`handleToggleSetDone`
/ `focusNextEntry` for workouts, `handleFinish` for activities) — this is the only path that can
actually start the visual rest timer, since that state lives in React, not in the service worker. If
no tab is open at all, "Complete set" falls back to a direct `fetch()` from the service worker
straight to `PATCH /api/sessions/sets/:setId` (with the session cookie, so it still respects login) —
enough to mark the set done server-side, but it can't start the rest timer since there's no page to
show it in.

**Caveats, honestly stated:**
- This needs **notification permission**, requested automatically the moment a workout/activity
  actually starts (not on page load) — the phone will prompt once.
- For it to be reliable, **add the app to your home screen** (Chrome menu → "Add to Home screen")
  after this update, so it registers as an installed PWA rather than a random tab.
- This is **Android/Chrome territory**. iOS Safari does not support actionable web notifications from
  home-screen web apps, so on an iPhone you'd only ever get a plain notification with no buttons (if
  that).
- Aggressive Android battery optimization can still kill a backgrounded tab entirely; if that
  happens, only the direct-fetch fallback above still works (mark-done, no live timer). This is a
  platform limitation, not something fixable from the web app.
- I (the assistant) cannot test actual phone-side notification behavior — the permission prompt, how
  it renders in the shade, whether the action buttons work as expected — since I have no browser or
  device access. The underlying APIs are wired correctly and the build/typecheck are clean, but please
  test the real behavior on your phone and report back if something doesn't look right.
- **Two bugs found and fixed after real phone testing:** (1) `ExerciseRestTimer`'s old rest-complete
  handler fired its own separate `new Notification(...)` plus an audible beep, entirely bypassing the
  silent, service-worker-based notification above — that was the actual source of the sound/heads-up
  popup on every completed set, not the main notification. It's now a no-op; the shade notification
  itself flipping from "Resting" back to the next set is the cue. (2) Switching focus to an
  already-finished exercise and back used to **close** the notification (nothing to show) and later
  **re-create** it — and re-creating a tag'd notification counts as "new" to Android, which can alert
  again even with `silent: true`. It's now a single notification that's always alive while a workout
  is in progress and just updates its content in place (adding a "done here, tap Skip" state for a
  finished exercise) instead of closing/reopening. If a sound still comes through after this, it's
  likely the phone's own **notification channel settings** for the site overriding `silent` (Android
  Settings → Apps → Chrome → Notifications → the site's channel → Sound) — a device-side setting, not
  something the web app can control.
- **Samsung Internet specifically** is known to be less reliable here than Chrome — there are
  long-standing reports of it ignoring the web `silent` option outright regardless of what the page
  sends. There's no further code fix on our side for that (confirmed: the app has exactly one
  `showNotification` call site left, already `silent: true`, and zero other audio/notification
  sources — grepped for both). If muting the notification channel for Samsung Internet (Settings →
  Apps → Samsung Internet → Notifications → the site's channel → turn off Sound) doesn't help, try
  Chrome for this feature instead.

## Database schema (high level)

- `User` — single local user; also holds profile fields and parameters (units/language/theme is
  client-only, not stored here).
- `Exercise` — library entries (seeded + custom), with muscle groups and equipment. `imageUrl` is
  your own uploaded photo; `externalId`/`demoImageUrl`/`lastSynced` are set by the optional
  ExerciseDB sync (`npm run sync:exercise-media`) and only used as a fallback when `imageUrl` isn't
  set — the two never overwrite each other.
- `Program` / `ProgramWeek` / `ProgramDay` / `ProgramExerciseSlot` / `ProgramSet` — routine
  templates. 5/3/1 programs use `percentOfTM` sets across 4 weeks (deload on week 4); custom
  routines use fixed `targetReps`/`fixedWeight` sets, always a single week.
- `TrainingMax` — append-only history (a new row per change, never overwritten) so TM trends are
  free to chart.
- `WorkoutSession` / `WorkoutExerciseEntry` / `SetLog` — actual logged workouts. Session names are
  either user-set or derived from the program day's label. A session can optionally carry a
  `mediaUrl`/`mediaType` (photo or video) from the finish-workout prompt.
- `BodyMetricLog` — bodyweight (and optional body-fat%) entries, each with an optional `imageUrl`
  progress photo.
- `Activity` / `ActivityLog` — cardio activities (seeded + custom) and their logged sessions,
  tracked by duration/distance rather than sets — a separate model from `Exercise`/`SetLog` since
  the two are fundamentally different shapes of data.

Uniqueness is enforced (case-insensitively) on exercise names and routine names — duplicates are
rejected with a clear error rather than silently created.

## ExerciseDB media sync

- `apps/server/src/services/exerciseMedia.service.ts` — the only code that calls RapidAPI. Built
  against **ExerciseDB v2 by AscendAPI** (`edb-with-videos-and-images-by-ascendapi.p.rapidapi.com`),
  confirmed live: `GET /api/v1/exercises/search?search=<query>`, response wrapped as
  `{ success, data: [...] }`, image URLs coming back either as a flat string or as an
  `imageUrls`/`gifUrls` object keyed by resolution (`"360p"/"480p"/"720p"/"1080p"` — the service picks
  480p as a reasonable thumbnail size, falling back to whatever resolution is present). If you're on
  a different ExerciseDB listing, this is the one file to adjust.
- `apps/server/src/services/exerciseNameMatch.ts` — dependency-free fuzzy matching: normalizes both
  names (lowercase, strip punctuation, drop equipment words like "barbell"/"dumbbell"/"machine"),
  then scores exact match or word-overlap ratio (intersection/union of the remaining words). Below
  `CONFIDENCE_THRESHOLD` (0.6), the sync script won't write the match — it logs the exercise for
  manual review instead. (An earlier version also had a flat-bonus "substring" rule — dropped after a
  live run showed it wrongly matching "Barbell Curl" to "Cross Body Hammer Curl" and "Deadlift" to
  "Romanian Deadlift": a single leftover word being a substring of a much longer, different exercise
  name isn't a reliable signal on its own. Word-overlap alone naturally penalizes that case.)
- `apps/server/scripts/sync-exercise-media.ts` (`npm run sync:exercise-media`) — loops every exercise
  in the DB, searches, picks the best-scoring candidate, and writes `externalId`/`demoImageUrl`/
  `lastSynced` on a confident match. A fixed delay between requests respects RapidAPI's per-second
  rate limits (tune `DELAY_BETWEEN_REQUESTS_MS` if your plan allows faster). Fails fast with one
  clear error if `RAPIDAPI_KEY`/`RAPIDAPI_HOST` aren't set, rather than repeating the same error once
  per exercise. Safe to re-run any time: since these three fields are only ever written by this
  script, a low-confidence/no-match result on a re-run actively clears anything a previous run wrote
  for that exercise, rather than leaving stale data behind — re-running after a matching-logic fix
  (or after ExerciseDB's data changes) self-corrects instead of accumulating mistakes. Prints a
  summary (matched/skipped/errored) and lists every unmatched exercise by name at the end — fix those
  up by hand via `npm run db:studio` if you want them matched (there's no in-app UI for
  `demoImageUrl`, only for your own uploaded `imageUrl`).
- `GET /api/exercises/:id/media` returns the cached `demoImageUrl`/`externalId`/`lastSynced` for one
  exercise — it never calls RapidAPI itself. In practice the frontend doesn't even need this route
  day-to-day, since `demoImageUrl` already comes back on the normal `GET /api/exercises` list/detail
  responses; it exists for cases that want to check media status for a single exercise without
  fetching the whole list.
- `EntityImage` picks the first available of: your uploaded `imageUrl` → the synced `demoImageUrl` →
  the static `/exercise-images/<slug>` convention → a placeholder icon. Wired in everywhere an
  exercise is shown: the Exercise Library cards, the exercise picker (adding to a routine/workout),
  and the active-workout logging screen (both the focused exercise and the collapsed accordion rows).
- `apps/server/src/services/exerciseDbTaxonomy.ts` — maps ExerciseDB's controlled vocabularies
  (confirmed live against `/api/v1/bodyparts`, `/api/v1/equipments`, `/api/v1/muscles` on this
  listing) onto this app's much smaller ones: 28 equipment types → the 8-option
  `exerciseOptions.ts` list, 46 muscles → the 12-bucket `MUSCLE_GROUPS` list (one best-fit bucket
  per muscle, since this app only ever stores a single muscle group per exercise), and a
  keyword-based compound/accessory guess (multi-joint lift words like "squat"/"press"/"row"/
  "deadlift" → compound) — approximations, reviewable/editable per exercise afterward like any other.
- `apps/server/scripts/import-exercises-from-api.ts` (`npm run import:exercises`) — pulls every
  exercise for a curated set of body parts (`IMPORT_BODY_PARTS`: chest, back, shoulders, biceps,
  triceps, forearms, thighs, hamstrings, quadriceps, calves, waist, hips — skips neck/hands/feet/
  face/full-body as not relevant to a lifting-focused tracker), cursor-paginated 25 at a time, dedupes
  across body parts by `exerciseId` (one exercise often spans several), and creates a new `Exercise`
  row for anything not already present — with `category`/`equipment`/`muscleGroups` mapped via
  `exerciseDbTaxonomy.ts` and `demoImageUrl`/`externalId`/`lastSynced` set immediately (no separate
  sync run needed for these). Safe to re-run: an exercise already present (matched by `externalId`,
  or by an existing exercise sharing its name) is skipped rather than duplicated; if that existing row
  had no image yet, this backfills it instead of skipping outright.
- `apps/server/scripts/rename-unmatched-exercises.ts` (`npm run fix:exercise-names`) — for every
  exercise still missing a `demoImageUrl`, tries harder before giving up: strips trailing
  parentheticals (`"Bench press (technique)"` → `"Bench press"`), expands a small known-abbreviation
  table (`"OHP"` → `"overhead press"`), searches every variant, and scores each candidate against the
  *variant that found it* (not the raw original name — otherwise "Squat (heavy)" scores against
  "Squat" with "heavy" still diluting the word-overlap). On a confident match: renames in place if the
  target name is free, or **only merges into an already-existing exercise of that name if the one
  being renamed has zero logged history** (no sets, no routine slots, no training-max entries) —
  otherwise it's left untouched and reported, since forcing that merge would silently reassign real
  training data to a different exercise identity. Run against this project's own seed+custom data:
  0 renames, 2 blocked-by-history (`Squat (heavy)`/`(light)` both confidently matched ExerciseDB's
  plain `"Squat"` but have 9 and 4 logged sets respectively — correctly left alone), 35 still
  unmatched — the API's own search/filter genuinely doesn't have confident matches for names like
  `"OHP"`, `"Leg Press"`, or `"Wall Sit"` in this dataset (verified by trying the alternate
  `/api/v1/exercises?name=` fuzzy-filter endpoint too — its results were worse, not better). This
  script does not force through a low-confidence rename just to make a number go up.
- The 37 exercises above went through three attempts before landing correctly — worth recording since
  the first two are exactly the kind of shortcut worth *not* repeating:
  1. `apps/server/scripts/fill-picture-substitutes.ts` (`npm run fill:picture-substitutes`) — a
     hand-picked *semantically similar* stand-in per exercise (e.g. `"Leg Press"` → `"Squat"`'s image).
     Rejected on review: showing the wrong exercise's picture is worse than no picture, even if the
     movement pattern is loosely related.
  2. `apps/server/scripts/fill-missing-from-v1.ts` (`npm run fill:from-v1`) — tried ExerciseDB v1 (a
     free, no-key AscendAPI tier with a much broader classic-lift catalog, same animated-character
     style as v2). Found one genuine match (`"Deadlift"` → `"smith deadlift"`) before the free tier
     started returning 503s consistently and had to be abandoned mid-run — a real external outage, not
     a bug in this codebase.
  3. `apps/server/scripts/fill-from-open-source-db.ts` (`npm run fill:open-source`) — pulled real,
     *correctly-named* images from the open-source
     [free-exercise-db](https://github.com/yuhonas/free-exercise-db) dataset (876 exercises, no key,
     no rate limit, served via jsdelivr's GitHub CDN). Every one of the 37 mappings in its
     `SUBSTITUTES` table was verified to exist verbatim in that dataset (and two were spot-checked by
     actually viewing the image) before being applied — e.g. `"Overhead Press"` →
     `"Standing Military Press"`, `"Leg Press"` → `"Leg Press"` (exact). Trade-off: these are real
     photos, not the illustrated character the rest of the library uses, so they look visually
     different from the ExerciseDB-sourced images — accepted deliberately in favor of being correct.
     One exception: `"Wall Sit"` has no literal match in this dataset either, so it still points at
     `"Bodyweight Squat"` as the closest available real photo — flagged in the script's own comments.

## Visual design — "Nocturne"

The app's look was redesigned from a Claude Design handoff (`design-handoff/design-system-kickoff-form/`
in this repo — the original HTML/CSS/JS prototype + its own README explaining the handoff format).
Near-black background, a neon yellow-green accent, the Saira display font for headings, Phosphor
icons, pill-shaped buttons, and the set of `gt*` motion keyframes all come from that file's inline
`.ga` style block, not from `nocturne.css` in the same folder (that file is a generic/unrelated design
system scaffold the handoff tool also includes — the actual Gym Tracker palette is the inline one).

- **Tokens**: `apps/web/src/index.css` defines the whole palette as CSS custom properties
  (`--color-bg`, `--color-surface`, `--color-text`, `--color-accent`/`--neon`, a `--color-neutral-*`
  and `--color-accent-*` 100-900 ramp, `--danger`, `--font-display`). Every component reads these via
  inline `style={{...}}` (not Tailwind's color classes) so the exact hex values stay traceable back to
  the design file. `html.light` redefines the same variables for light mode — no per-component
  overrides needed.
- **Fonts/icons are self-hosted**, not loaded from Google Fonts/unpkg at runtime, to keep with this
  app's "nothing external" principle: `@fontsource/saira` (bundled at build time) and
  `@phosphor-icons/react` (real SVG React components, not an icon font from a CDN).
- **IA change, not just a reskin**: Home dropped its "Start Workout" button and exercise/activity
  management entirely — those moved to a new Workout hub (`/workout`) with four dedicated screens
  (`/workout/start`, `/workout/routines`, `/workout/activities`, `/workout/library`), matching the
  design's navigation. Home is now purely a feed: a muscle-recovery card (computed from your actual
  logged sets' muscle groups and how long ago each was trained — a real new feature, not mock data),
  search/filter, and a List/Gallery toggle over your workout/activity history.
- **New features added to match the design** (beyond pure styling): the muscle-recovery diagram
  (Home), a weekly workout-goal ring (Profile, target stored in `localStorage` since it's single-user
  and not worth a DB migration), a muscle-distribution bar (Profile, aggregated from logged sets — sets
  on an exercise with no tagged muscle group are bucketed into an explicit "Unassigned" slice rather
  than silently dropped, since several library exercises have an empty `muscleGroups` array), a
  shared `RangeCalendar` component (Monday-first, supports selecting a single day or a start/end range,
  used by both Home's filter panel and Profile's calendar — ported from the design's `pick()` logic:
  tap a day to start a range, tap another to complete it, tap the start day again to clear it), and a
  full-screen scroll-snap "ruler" `WeightPicker` for logging bodyweight (replacing a plain inline
  date+number form) that always logs against today's date, with backdating still available via the
  existing "Edit entries" list; and a hand-rolled pan/zoom `ImageCropper` (no external cropper
  library — a transformed `<img>` inside a fixed-aspect viewport, with canvas math to extract the
  visible region on confirm) that every photo upload goes through before saving (bodyweight progress
  photos, workout finish photos), paired with a `PhotoActionsSheet` two-button ("Crop photo" /
  "Remove photo") bottom sheet that opens when tapping an *already-saved* photo, rather than a handful
  of small icon buttons next to it.
- **Theme persistence bug found and fixed**: `lib/theme.ts`'s `getTheme()` only ever *read* the saved
  preference — nothing applied the `.light` class to `<html>` on load, so picking Light in Settings
  worked until the next full reload (new tab, PWA relaunch), at which point everything silently
  reverted to dark regardless of the saved choice. Fixed in `main.tsx`, applying the saved theme
  before React even mounts (also avoids a flash of the wrong theme on first paint). Relatedly, a pass
  was made to replace hardcoded hex colors that had crept into a few places (the bodyweight/
  workout-frequency SVG chart grid lines and series color, the calendar's range-select highlight,
  several `accent-color` checkbox/slider styles) with the `var(--color-*)` tokens — those are the only
  things that correctly flip between dark and light, so anything hardcoded silently broke in light
  mode no matter how correct it looked in dark.
- **Deliberately not built** — see "Known gaps" below (just a plate calculator popup at this point).

## Notable implementation details

- Every backend route is wrapped in a shared `asyncHandler` so a thrown/rejected promise reaches a
  central error handler (mapped to sensible HTTP codes: 404 for not-found, 409 for uniqueness/FK
  conflicts) instead of hanging the request or crashing the process.
- `ActiveSession.tsx`'s startup effect (auto-adding entries for a program day's exercises) takes an
  `isCancelled` check, set by the effect's cleanup function — needed because `main.tsx` has
  `React.StrictMode` on, which **intentionally double-invokes effects in dev** (mount → cleanup →
  mount again) to surface exactly this kind of bug: without the guard, both invocations would see the
  same "session has 0 entries yet" snapshot and both would auto-add every exercise, silently doubling
  the whole workout every single time (not intermittently — dev mode always runs this way). Any other
  effect here that creates/mutates data as a side effect of mounting needs the same guard; effects that
  only read data or that run in response to a user action (a click handler, not a mount) don't.
- The light theme is applied as a CSS override layer (`index.css`, scoped under `html.light`)
  rather than a full `dark:`-variant rewrite of every component — same components, remapped colors.
- The dataviz-driven charts (bodyweight, workout frequency) use plain inline SVG with a validated
  accessible color, hover tooltips, and date-range filtering — no charting library dependency.
- Unit conversion (`apps/web/src/lib/units.ts`) is a pure display/input-boundary concern: a
  `useUserUnits()` hook (same one-fetch-per-page convention as the rest of the app) plus
  `toDisplayWeight`/`toStoredWeight`/`toDisplayDistance`/`toStoredDistance`. Every value that
  touches the DB stays in kg/km; components convert only when rendering or when interpreting what
  the user typed.
- Exercise/activity photos reuse the same "upload → base64 data URL → store directly on the row"
  pattern as the account profile picture — no file upload endpoint or static storage needed. A
  shared `EntityImage` component resolves, in order: an uploaded `imageUrl` → the static
  `/exercise-images/<slug>.jpg`/`.png` convention → a placeholder icon. Workout finish-media and
  bodyweight progress photos follow the same data-URL pattern directly (no `EntityImage`, since
  there's no slug/placeholder convention for them). The JSON body limit is 50mb to leave room for a
  short video — fine for personal single-user use, but base64-in-SQLite isn't a real media pipeline;
  a phone-recorded video of more than a few tens of seconds could hit that limit. Every one of these
  photos is tap-to-fullscreen via a shared `MediaLightbox` component. Reading a photo into a data URL
  is asynchronous, so the bodyweight add/edit forms track a "still reading the photo" flag that
  disables Save until it resolves — otherwise tapping Save immediately after picking a photo could
  save the entry without it.
- A minimal `SplashScreen` (a line-icon logo + wordmark, fading out after under a second) shows on
  every fresh page load/reload — purely cosmetic, it doesn't gate on any data loading.

## Known gaps / explicitly deferred

- CSV import/export covers workouts, bodyweight, activities, and custom routines — the exercise
  library itself (as a standalone list, outside of what's referenced by those) isn't directly
  exportable/importable, and 5/3/1 programs aren't included (their `%TM` sets don't fit the fixed
  sets/reps CSV shape).
- Language is English-only (the `language` field/`User.language` column still exists for later, but
  the Parameters dropdown only offers "English" until real translations exist); length unit
  (cm/inches) is stored but no feature measures length yet.
- Light theme: every component now reads color via CSS custom properties (`var(--color-bg)`,
  `var(--color-surface)`, `var(--color-text)`, etc., defined in `index.css`) rather than hardcoded
  Tailwind classes, and `html.light` simply redefines those variables — so light mode "just works" for
  any new component as long as it uses the tokens instead of a hardcoded hex/Tailwind color.
- A few things visible in the Nocturne design file were deliberately **not** built, since they're real
  new features rather than a visual reskin: a plate-calculator popup, and the swipe-gesture's exact
  pointer-drag live-preview offset (set-row swipe-to-delete already exists separately via
  `SwipeToDelete` and covers the everyday case). Everything else — the weekly workout goal ring, the
  muscle-distribution bar on Profile, calendar date-**range** selection (`RangeCalendar`, used in both
  Home's filter and Profile), a full-screen ruler-style bodyweight quick-add (`WeightPicker`), a
  progress-photos before/after comparison slider (`ProgressPhotoCompare`, also pulls in workout-finish
  photos alongside dedicated bodyweight-log ones), exercise supersets/circuits (link/unlink any two
  exercises mid-workout, shared rest timer across the group), the **Exercise Detail page**
  (`/exercise/:exerciseId` — heaviest weight / est. 1RM / best-set-volume / session-count stats, an
  estimated-1RM trend chart with PRs called out, and session history), and the **"Last time" progressive-
  overload hint** shown while logging a weighted exercise (suggests +1 rep or the next weight increment
  based on your last session, with an Apply button) — *were* all built to match the design.
- The `Gym Tracker.exe` launcher and `control-server.js` both assume Tailscale is installed at its
  default path (`C:\Program Files\Tailscale\`). `Gym Tracker.exe` itself lives directly in the project
  root (its `.ps1` source is in `launcher/`, one level down) and resolves the project root by checking
  for `package.json` next to itself first, then one level up — it's a personal convenience script, not
  a general installer, and moving the compiled exe somewhere unrelated to the project will break that.
- The Startup-folder shortcut that auto-launches `control-server.js` was created once via a PowerShell
  `WScript.Shell` COM call, not checked into the repo (Windows Startup shortcuts live outside the
  project folder, in `%APPDATA%\...\Startup`) — if you ever remove or reinstall the project, that
  shortcut needs recreating (or deleting, if you don't want the remote-control feature at all).
- The ExerciseDB media sync only matches exercises whose name overlaps enough with what ExerciseDB
  calls the same movement — a live run against the seed data matched 17/54 confidently and correctly
  left 37 short, generic, or oddly-worded names (`"OHP"`, `"DB flat press"`, `"Squat (heavy)"`, etc.)
  for manual review rather than guessing. Renaming exercises to be closer to ExerciseDB's naming (or
  fixing the skipped ones by hand via `npm run db:studio`) before re-running will improve the match
  rate — this is expected behavior, not a bug to fix in the matcher.
- The laptop has to be **on and awake**, not just powered on, for the app or the remote-control page
  to respond — sleep drops network connectivity like anything else. There's no Wake-on-LAN support
  here; if the laptop sleeping is a recurring problem, adjust its Windows power settings (keep-awake
  while plugged in) separately.
- The single shared password (`APP_PASSWORD`) is a "someone picks up my phone" deterrent, not real
  multi-user auth — there's still only one local user (`getDefaultUser()`), and anyone who has the
  password (or is already logged in) sees/can edit everything. Fine for a personal device on your own
  Tailscale network; still shouldn't be put on a public URL without something stronger.

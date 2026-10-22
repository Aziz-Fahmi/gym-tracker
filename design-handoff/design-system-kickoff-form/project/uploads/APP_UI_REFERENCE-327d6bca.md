# Gym Tracker — Full UI Reference

Every screen, button, control, and its exact behavior, as the app exists today. Written for design
purposes (e.g. planning a visual redesign) — it describes *what things do*, not code internals, but
notes states/edge-cases a redesign needs to preserve.

Current visual baseline (so a redesign knows what it's changing): dark theme by default
(`bg-slate-950` / `slate-900` cards / `slate-800` borders), one accent blue (`#3987e5`-ish /
`blue-600`), Tailwind utility classes only (no component library), rounded-lg cards, no custom
font (system default via Tailwind), a bottom tab bar + a gear-icon settings button repeated on every
top-level page, `max-w-lg mx-auto` — i.e. designed mobile-first/mobile-only, centered on wider screens.

---

## 1. Global / shared chrome

### Bottom navigation bar (`Nav`)
- Fixed to the bottom of the screen, 3 tabs: **Home** (house icon), **Workout** (dumbbell icon),
  **Profile** (person icon). Present on Home, Workout, Profile, and Create/Edit Routine.
- Active tab: blue icon+label. Inactive: slate-gray, brightens slightly on hover.
- Tapping a tab is a full route change (not a modal/overlay).

### Settings button (gear icon)
- Top-right corner of Home, Workout, and Profile. Always the same icon, links to `/settings`.

### Back button (chevron-left, circular)
- Top-left on every non-tab page (Settings and all its subpages, Active Session, Active Activity,
  Create/Edit Routine). Behavior: browser/router **back** (`navigate(-1)`), not "go to a fixed
  parent" — so it retraces however you actually arrived.

### Floating workout/activity bar
- Appears pinned above the bottom nav, on **every page except the in-progress session/activity's own
  page**, whenever a workout or standalone activity is `in_progress`.
- Shows: title (workout name or activity name), a live `mm:ss`/`h:mm:ss` elapsed timer ticking every
  second, and — for workouts only — "Next: `<exercise name>`" (the first exercise that still has an
  unfilled/placeholder set).
- Tapping the bar (anywhere except the trash icon) navigates straight into that session/activity.
- A trash-can icon button on the right: opens a **confirm dialog** ("Are you sure you want to discard
  \"X\"? This can't be undone.") — confirming deletes the session/activity outright (not just marks
  it stopped) and the bar disappears.
- Re-evaluated on every route change (no global store) — so it can lag by one navigation in edge
  cases, but always self-corrects.

### Splash screen
- Full-screen, shown once per app load. A blue outline "H"-like barbell glyph + "Gym Tracker"
  wordmark, centered, on the dark background. Auto-fades (CSS opacity transition) starting at 700ms,
  fully removed at 1000ms. Not skippable, not a loading gate (data loads independently).

### Confirm dialog (used everywhere a delete/destructive action exists)
- Centered modal, dark backdrop (60% black). Message text, then **Cancel** (gray) and a **red**
  affirmative button labeled "Delete" (always literally "Delete", regardless of what's being
  confirmed — e.g. discarding a workout also shows a red "Delete" button, not "Discard").
- Promise-based: the calling code `await`s a boolean; dismissing via Cancel resolves `false`.

### Prompt dialog (used for "name this routine" when saving a workout as a routine)
- Same modal chrome as Confirm, but with a single text input (pre-filled with a default value,
  autofocused, Enter submits/Escape cancels) instead of a message-only body. Buttons: **Cancel** /
  **Save** (blue).

### Dropdown / overflow menu (the "⋮" three-dot icon)
- Used on: workout cards, activity-type rows, exercise cards, routine rows, Account settings.
- Click opens a small floating menu below the button; click-outside closes it. Items with
  `danger: true` (e.g. "Delete") render in red. Clicking an item closes the menu and fires its action.
- Nested inside clickable cards/links in a few places (workout history row) — deliberately calls
  `preventDefault`/`stopPropagation` so opening the menu never also navigates the parent link.

### Collapsible section (used for Activities, Exercise Library, per-muscle-group lists, Calendar,
Bodyweight, the CSV import/export help blocks)
- A text header row with a chevron that rotates 180° when open/closed.
- **Peek behavior (current, recently added):** when collapsed, instead of hiding content entirely,
  either (a) a custom compact preview is shown (Calendar → a Monday–Sunday week strip; Bodyweight →
  last logged weight + date), or (b) if no custom preview is defined, the section's real content is
  rendered but visually clipped to a short height (~72px) with a bottom gradient fade-to-background,
  giving a "there's more below" hint. Tapping the peek area itself also expands it (not just the
  header).
- Nesting: Exercise Library contains one Collapsible per muscle group, each independently
  collapsible/peekable.

### Exercise/activity image (`EntityImage`)
- Square, rounded corners, `object-cover`, slate-800 placeholder background.
- Resolution order: (1) a user-uploaded `imageUrl` (data URL) → (2) a synced `demoImageUrl`
  (ExerciseDB) → (3) a static file convention `/exercise-images/<slugified-name>.{jpg,png,svg}` tried
  in that order → (4) a generic placeholder icon (dimmed, centered) if all of the above 404.
- No skeleton/shimmer loading state currently — it either shows instantly (cached) or pops in.

### Swipe-to-delete row (used for sets inside an active workout)
- Custom pointer-events implementation (no library). Swiping left reveals a red "Delete" button
  underneath (76px wide); releasing past the halfway point snaps fully open, otherwise snaps closed.
  A plain tap (movement below a 6px threshold) either closes an already-open reveal, or — if the row
  wasn't swiped open — does nothing itself (the row's *own* tappable sub-elements handle taps; see
  Active Session below).
- Deleting still requires tapping the revealed red button — swiping alone never deletes.

---

## 2. Login screen
- Centered, single-column form on the dark background: "Gym Tracker" heading, one password input
  (autofocused, obscured), and a full-width blue **Log in** button (disabled while empty or while a
  request is in flight, label becomes "Checking…").
- Wrong password: a red inline error line appears under the input ("Wrong password"); the field is
  not cleared.
- No "forgot password" — this is a single shared household password, not per-user accounts.
- Successful login sets a session cookie; the whole app SPA remounts into the router (no visible
  transition/redirect animation).

---

## 3. Home page (`/`)
Header: "Home" title + gear icon. Below that, in order:

### "Start New Workout" button
- Full-width, large, blue, rounded-xl, bold text. Tapping immediately creates a new freeform
  (program-less) workout session and navigates into it — no confirmation, no picker. Shows no loading
  state beyond the `disabled` attribute while the request is in flight (button text doesn't change).

### Activities (Collapsible section)
- Header row: small gray helper text ("Cardio, tracked by distance/time — start one from the Workout
  tab") + a **minimalist round "+" icon button** (no text label) that toggles an inline add-activity
  form open/closed (the "+" becomes "×" while the form is open).
- Add-activity form (inline, appears above the list): a **photo gallery picker** — existing photos
  shown as 64×64 thumbnails each with a small circular "×" in the top-right corner to remove
  individually, plus a dashed-border "+" tile at the end to add more (multi-select file input, each
  selected file is read and appended as its own thumbnail — supports adding several activity photos,
  not just one cover image). Below that: a name text input, then **Cancel** / **Save activity**
  buttons.
- Each existing activity row: small square icon (via EntityImage — currently falls back to one of the
  new hand-drawn SVGs for Running/Walking/Swimming/Cycling/Martial Arts, or the generic placeholder
  for anything else), name, an optional "New" badge (blue pill) if it was just created by a CSV
  import, and a "⋮" overflow menu with **Edit** / **Copy** / **Delete**.
  - Edit re-opens the same inline form pre-filled, in-place.
  - Copy creates "`Name` (copy)" (or "(copy 2)", etc. on collision) and refreshes the list.
  - Delete opens the shared confirm dialog first.
- Empty state: "No activities yet." (plain gray text, no illustration).

### Exercise Library (Collapsible section)
- Header row: helper text + the same minimalist round **"+"** button (Add exercise), toggling an
  inline add-exercise form.
- Add/edit exercise form: photo (single image, "Change photo" text link under a preview thumbnail —
  this one is still single-photo, unlike Activities), name text input, two side-by-side `<select>`
  dropdowns (Category: Compound/Accessory; Equipment: from a fixed option list), a Muscle Group
  `<select>`, an "This is a timed exercise" checkbox (changes how it behaves in a workout — reps
  become seconds, gets a Start/Stop timer instead of a plain number input), then Cancel/Save.
- A search input ("Search exercises…") filters the whole library live as you type.
- Two rows of **filter chips** (Category, Equipment) — multi-select toggle chips; a chip that has zero
  matching exercises given the current other-filters is dimmed/disabled (not hidden); a small "Clear"
  text link appears next to a filter's label only once at least one chip in that row is selected.
- Results are grouped into one nested Collapsible per muscle group, titled "`MuscleGroup` (`count`)".
  Inside each: a 2-column grid of exercise cards — icon, name (+ "New" badge if recently imported),
  category/equipment/timed metadata line, muscle-group tag chips, and a "⋮" menu (**Copy exercise** /
  **Edit** / **Delete**).
- Empty state: "No exercises found." if filters/search produce nothing.

### Feed (Collapsible section, **defaults open** — unlike the others, which default closed)
- A vertical, Instagram-style feed of every **completed** workout and every completed **standalone**
  activity (one not attached to a workout — those show inside their workout's own feed card instead),
  newest first.
- Each card: circular avatar (your uploaded profile picture, or a single-letter initial fallback) on
  the left, your **name** and the **date + start time** to its right, on the same row (e.g. "Sat, Sep
  27 · 6:32 PM"). Below that:
  - **Workout card:** the workout's name (tappable link straight to that session), then a stats line
    "`Xh Ym` · `N`kg volume · `M` sets" (volume = working-set weight×reps, warmups excluded), then a
    media gallery if a photo/video was attached (tap to open full-screen), then up to the first 3
    exercises logged, each with its own small icon + name.
  - **Activity card:** activity icon + name (tappable link to that log), a stats line "`Xh Ym`
    [`·` distance]", then its own multi-photo/video gallery (grid: 1 item = full width, 2+ = 2-column
    grid), tap any tile to open full-screen.
- Tapping any media thumbnail opens a full-screen lightbox (dark backdrop, tap anywhere or the "×" in
  the corner to close; video has native controls and autoplays).
- Empty state: "Finish a workout or activity and it'll show up here."

---

## 4. Workout tab (`/workout`, page title "Workout")
Header: "Workout" + gear icon.

- **Start Empty Workout** — full-width blue button, identical behavior to Home's "Start New Workout".
- **New Routine** — full-width secondary (gray) button/link to the routine builder.
- **Routines** section: each saved routine (5/3/1 or custom) is a card you tap to expand in place
  (not navigate away) — expanding reveals its weeks/days as a 2-column grid of day buttons; tapping a
  day selects it (highlighted blue), then a **Start Workout** button appears/enables at the bottom of
  the expanded card. A "⋮" menu offers **Edit** (custom routines only — 5/3/1 programs can't be
  edited this way) and **Delete** (confirm dialog first, warns it removes all days/sets).
- **Activities** (Collapsible, closed by default): each activity shows icon + name + a **Start
  Activity** button (blue, becomes "Starting…" and disables while the request is in flight) that
  immediately creates an in-progress activity log and navigates to its live page.

---

## 5. Create / Edit Routine (`/routines/new`, `/routines/:id/edit`)
- Name text input, optional description textarea.
- A horizontal row of pill buttons, one per day ("Day 1", "Day 2", …) plus a dashed **"+ Add day"**
  pill at the end. Tapping a day pill switches which day's editor is shown below (only one day visible
  at a time). The active day's pill is solid blue; inactive ones are outlined.
- Active day panel: an editable day-name text input + (if more than one day exists) a "Remove day"
  text link (confirm dialog first).
- Each exercise within the day: name, a small header row of column labels (#, Reps, Weight), then one
  row per set — set number, a reps number input, a weight number input (optional, converts
  display↔stored unit live), and a small "×" to remove that specific set (disabled/grayed if it's the
  last remaining set — every exercise needs at least one). A **"+ Add set"** text link below duplicates
  the last set's values as a starting point for the new one. An "×" next to the exercise name removes
  the whole exercise (confirm dialog).
- **"+ Add exercises"** (dashed border button) opens the shared exercise picker inline (search +
  category/equipment filter chips + checkbox multi-select list + Cancel/Add(`n`) buttons).
- **Save routine** — full-width blue button at the very bottom; validates a name is present and every
  day has ≥1 exercise before submitting (inline red error text otherwise, no toast).

---

## 6. Active Workout Session (`/session/:id`) — the most complex screen

### Header
- Workout name is itself editable inline: tapping the title (with a small pencil icon next to it)
  turns it into a text input with **Save**/**Cancel** text buttons beside it (Enter = Save, Escape =
  Cancel).
- Top-right: **Finish** button (blue) while in progress; a static "Completed" blue pill badge once
  done — the badge is not a button.
- Below the title: "Started `<date/time>`" and, once finished, "· Finished `<date/time>`".
- A stats row: a live elapsed-time clock with a clock icon (blue while running, gray while paused) +
  a **Pause/Resume** text button beside it (only shown while in progress), then set count and total
  volume (both in the display unit), always visible.
- If this session came from a program day, a small gray line shows "Week `N` — `label`".

### Workout media
- A card titled "Workout media". If empty: a full-width dashed-border "+ Add a photo or video" tap
  target (file input, accepts image or video). If filled: a 112×112 thumbnail (image, click to open
  lightbox; video has native controls inline) + a "Change" text link + (while non-empty) a "Remove"
  text link in the header.
- This is still **single-media** for the workout itself (one photo/video total) — unlike the newer
  Activity-log media, which supports a full multi-item gallery. A redesign should decide whether to
  unify these.

### Exercise list — one exercise "focused" (expanded) at a time
- Collapsed rows (every exercise except the focused one): a full-width tappable card — icon, name,
  and a "`N` sets" count on the right. Tapping it focuses that exercise (collapses whichever was
  focused before).
- The **focused** exercise's card:
  - Header: icon, name, and (only for freeform-added exercises, not ones from a program day) a small
    "×" remove-exercise button (confirm dialog, names the exercise in the message).
  - **Rest timer** (only while the workout is in progress) — see dedicated section below.
  - **Timed exercises** (e.g. Plank) get a 3-column table: Set / Time / Previous Record. The Time
    cell is a live-updating `Start` → running mm:ss with a red `Stop` button → once stopped, the
    recorded time becomes a clickable button that re-opens the timer if tapped again ("click to
    re-time"). Previous Record pulls the last time you logged for that exercise in an earlier
    session, or "—".
  - **Regular (weight×reps) exercises** get a per-set row, NOT a `<table>`:
    - A standalone checkbox (not part of the swipe area) marks the set **done** — checking it
      **starts that exercise's rest timer automatically**; unchecking does *not* stop the timer (so
      an accidental double-tap mid-rest doesn't wipe your countdown). A done set's row dims to ~50%
      opacity.
    - The rest of the row is wrapped in the swipe-to-delete component and contains three
      independently-tappable, light-bordered chips:
      1. **Set label / warmup toggle** — shows the sequential working-set number, or "W" if marked
         warmup (amber border+text instead of the default slate). Tapping it toggles warmup on/off;
         remaining working-set numbers renumber automatically (warmups don't count toward numbering).
      2. **Weight chip** — shows the current value (already unit-converted); tapping swaps it for an
         inline number input (autofocus, blue border) that commits on blur or Enter, discards on an
         empty value.
      3. **Reps chip** — identical pattern to weight, separate input.
    - A small amber "+" appears inline for AMRAP sets (no numeric target shown, just the marker).
    - Swiping the row left reveals **Delete**; tapping it opens the confirm dialog before actually
      deleting the set.
  - **"+ Add set"** (dashed outline button) appends a new blank set to the focused exercise.
  - A per-exercise notes textarea (auto-saves on blur, no explicit save button, placeholder "Notes
    (e.g. form cues)").
  - **"Finished — next exercise"** (full-width blue button, only while in progress) collapses the
    current exercise and expands whichever one is next in order (or none, if it was the last).

### Rest timer (per focused exercise)
- Idle state: a compact "⏱ Rest" pill button + a separate **duration chip** next to it (defaults
  "2:00"). Tapping "Rest" starts the countdown at that duration. Tapping the duration chip (idle *or*
  mid-countdown) swaps it for a small numeric input where you type a number of **minutes** (e.g.
  "3.5") — committing it either sets what the *next* start will use, or, if a countdown is already
  running, immediately extends/shortens that live countdown.
- Running state: mm:ss countdown (blue, turns **red** at ≤5 seconds remaining, greys out while
  paused), a thin horizontal progress bar filling down as time elapses, the same duration chip, a
  **Pause/Resume** text button, and a **Skip** text button (ends the rest immediately).
- Rest timers now persist per-exercise **in the background** even if you switch focus to a different
  exercise mid-countdown — switching back shows the correct remaining time, it never silently resets
  or stops (this was a recently-fixed bug).
- No sound/vibration/browser popup on completion inside the app itself — the *only* completion signal
  is visual (the bar empties, the phone notification — see §9 — flips back to showing the next set).

### Attached activities (e.g. cycling logged inside this same workout)
- Rendered as its own mini card per activity, below the exercise list: name, Finish/Completed badge,
  started/finished timestamps, a live mm:ss/h:mm:ss timer while in progress, a distance number input
  (placeholder shows the unit), and a notes textarea (both auto-save on blur). A "Discard" text link
  (red) while in progress removes that activity entry entirely, no confirm dialog on this specific
  one (unlike most other deletes in the app — worth reconciling in a redesign).

### Bottom actions
- **"+ Add exercise"** (dashed button) opens the shared exercise picker inline.
- **"+ Add Activity (e.g. cycling after the gym)"** (dashed button, only while in progress) opens an
  inline list of your activity types as plain text buttons to tap-to-start one inside this workout,
  plus a Cancel button.

### Finish summary modal
- Appears once, right after tapping **Finish**. Dark backdrop, centered card: "Workout complete! 🎉",
  the workout name, a 2-up stat grid (Time, Exercise count), the same photo/video add-or-change UI as
  the inline "Workout media" card (duplicated, not shared state visually but same data), and a single
  **Done** button that just closes the modal (all the data is already saved — this is purely a
  celebratory recap, not a required step).

---

## 7. Active Activity (`/activity/:id`)
- Header: activity name, **Finish** button (blue) while in progress / a "Completed" badge otherwise.
  "Started `<date/time>`" underneath.
- While in progress: a big centered mono-space elapsed-time readout (blue) in its own card, with a
  **Pause/Resume** button beneath it. (Note: pausing here is purely a *display* pause — it stops the
  visible counter but, unlike the workout session's pause, doesn't appear to be wired to actually
  freeze what gets recorded at Finish; worth double-checking during redesign/QA.)
- Once completed: the same big counter, static, showing the final duration.
- A card with a Distance number input (unit-labeled placeholder) and a Notes textarea — both
  auto-save on blur, both editable even after the activity is completed (no separate "edit mode").
- **"Photos / videos" gallery card**: 64×64 thumbnails (image or video, each individually removable
  via a small circular "×") plus a dashed "+" tile to add more — multi-select, supports mixing photos
  and videos in the same activity log. Tapping any existing thumbnail opens it full-screen.
- **Discard activity** (red text link, only while in progress) — confirm dialog, then deletes the
  whole log and navigates back to Home.

---

## 8. Profile (`/profile`)
Header: "Profile" + gear icon.

- If a calendar day is selected (see Calendar below), a dismissible blue banner appears at the top:
  "Showing `<full date>`" + a "Show all" text link to clear the filter. Every section below (stats,
  frequency chart, previous-workouts list) is scoped to that single day while active.
- **Stat tiles** (2-up grid): "Workouts completed" and "Hours trained" (both big bold numbers,
  small gray label above).
- **Statistics**: a bar chart of workouts-per-week (`WorkoutFrequencyChart`) with 1M/3M/6M/1Y range
  toggle buttons and hover tooltips (bar highlights, shows week + exact count).
- **Calendar** (Collapsible, peek = compact current-week strip): expanded view is a full month grid
  (Mon–Sun columns), a workout day gets a small dot under the date number and a bolder date color;
  today gets a blue ring; tapping a day with a workout selects/deselects it (filters the page, see
  above); ‹ › arrows change month.
- **Bodyweight** (Collapsible, peek = last logged weight + date): expanded view is `WeightChart` — a
  line chart with hover-to-inspect (dashed guide line + tooltip), 1M/3M/6M/1Y/All range buttons, a
  **"+ Add"** button (inline date/weight/photo form) and an **"Edit entries"** toggle that reveals a
  scrollable list of every past entry, each independently editable (its own date/weight/photo/Save/
  Cancel) or deletable ("×", with a confirm dialog).
- **Previous workouts** list header has a **"+ New workout"** text link (top-right of that section).
  Each row (workout or standalone activity, chronologically merged) is a full card:
  - Name, a status pill ("completed" blue / "in_progress" amber), and a "⋮" menu.
    - Workout menu: **Save as Routine** (prompt dialog for a name) / **Add to Routine** (opens a modal
      checklist of your custom routines, multi-select, "Add (`n`)" button) / **Copy Workout**
      (duplicates it, navigates into the copy) / **Edit Workout** (just navigates to it) / **Delete
      Workout** (confirm dialog).
    - Standalone activity menu: **Edit** / **Delete**.
  - Date, then a stats line (workout: time + exercise/set counts + any attached activities inline;
    standalone activity: time + distance if present).

---

## 9. Settings (`/settings`) and subpages
Settings hub: a vertical list of link rows (label + small gray description + a "›" chevron), then a
separate, visually distinct **Log out** button (full width, red text, bottom of the page, outside the
list group) — logging out does a hard `window.location.reload()` rather than a client-side route
change, so it fully resets app state.

- **Account** (`/settings/account`): view mode shows a centered avatar (photo or initial-letter
  fallback), name, email, an inline row of age/sex/birthday if set, and bio text — plus a "⋮" menu
  (**Edit** / **Delete**, the latter clearing all profile fields via confirm dialog). If completely
  empty, a "+ Fill in your profile" text link appears instead of the "⋮" menu. Edit mode: avatar with
  a "Change picture" upload link, then Name/Age/Birthday(date picker)/Sex(dropdown)/Bio(textarea)
  fields, Cancel/Save at the bottom.
- **Theme** (`/settings/theme`): two big selectable cards, Dark / Light, each showing a one-line
  description; the currently active one gets a blue border/tint and a "Selected" tag. Selecting
  applies instantly (no separate Save).
- **Import / Export Data** (`/settings/data`): two big toggle buttons (Export / Import) switch which
  panel shows below; nothing shows until one is picked.
  - **Export**: an expandable "How to export" numbered how-to; one card per dataset (Workouts,
    Bodyweight, Activities, Routines) with a checkbox to include it and a nested "Customize columns"
    Collapsible listing every column as its own checkbox (columns needed to re-import the file are
    badged, and unchecking one shows an inline amber warning); a big **Export selected** button
    downloads one CSV per checked dataset.
  - **Import**: a "How to import" how-to, a "Blank templates" section (one card per dataset with a
    "Download blank template" link and a nested table of every column marked Required/Optional with a
    plain-English hint), then four independent file pickers (routines/workouts/activities/bodyweight
    — any subset), an **Import selected files** button, and — after running — a text summary of
    counts plus up to the first ~20 specific per-row error messages if anything failed. If the file
    references brand-new exercise/activity names not already in your library, a confirm dialog lists
    them and asks before creating anything.
- **Parameters** (`/settings/parameters`): four dropdown rows (Weight unit kg/lbs, Distance unit
  km/miles, Length unit cm/inches — currently unused by any feature, Language — English only) that
  save individually and instantly on change, with a small green "Saved" confirmation text that
  appears briefly.
- **Read Me** (`/settings/readme`): plain informational page — how the app runs (single laptop, no
  cloud), the login/password model, step-by-step phone access via Tailscale (including the exact
  HTTPS URL to use, and a warning that the plain-IP URL won't offer PWA install), the remote
  start/stop control page instructions, and how to install as a home-screen PWA + what the live
  workout notification does and its Android-only caveat.
- **About** (`/settings/about`): static text — what the app is, feature bullet list, tech stack,
  a data-privacy note, and a version line.

---

## 10. Phone notification (while a workout/activity is running)
Not an in-app screen — this renders in the phone's OS notification shade via a installed PWA +
service worker.
- Title "Gym Tracker"; body switches between three states for the same notification (same tag, never
  closed/reopened, so it never re-alerts): (1) exercise name + "Set `N` · `weight``unit` × `reps`
  reps" with **Complete set** / **Skip** action buttons, (2) "Resting — `mm:ss` left" with a single
  **Skip rest** button while a rest timer is actually counting down, or (3) "All sets done — tap Skip
  to move on" with a **Skip**/"Next exercise" button once every set in the focused exercise is
  checked off.
- Marked silent (no sound/vibration by design) — see the README for known OS-level caveats where some
  Android browsers (notably Samsung Internet) may still play a sound regardless.
- Tapping **Complete set** in the notification does the exact same thing as tapping the in-app
  checkbox (marks it done, starts the rest timer) if the app has any open tab; if not, it falls back
  to a direct server call that marks it done but can't start the visible timer.
- A simpler version exists for standalone activities: activity name + elapsed time, single **Finish**
  action button, updates every 15s instead of live.

---

## 11. Remote control page (phone-accessible, separate from the app itself, port 4999)
- Minimal, unstyled-by-comparison HTML page (not part of the React app) — dark background, centered
  text, big rounded buttons. Gated by the browser's native HTTP Basic Auth popup (not a custom form),
  same shared password as the main app.
- Home view: "Status: Running ✅ / Stopped ⛔" line, a **Start** button and a **Stop** button (blue /
  red).
- Start view: "Starting Gym Tracker…" + "Give it 5–10 seconds, then open the app.", an **Open Gym
  Tracker** button (direct link to the app's HTTPS URL) and a **Back** button.
- Stop view: "Stopped." confirmation + a **Back** button.
- This is deliberately the plainest-looking screen in the whole product — it exists purely as a
  utility, and would be a reasonable one to intentionally under-design even after a full app
  redesign (or, conversely, a quick win to reskin lightly for visual consistency).

---

## Design-relevant patterns to carry into a redesign

- **One focused item at a time** is a recurring pattern (active session's exercise list, routine
  builder's day tabs) — the redesign should keep some clear "this one is expanded, others are
  collapsed to a summary row" affordance, not necessarily this exact accordion.
- **Inline editing over separate edit screens** — names, notes, set values, bodyweight entries all
  edit in place (tap → becomes an input → blur/Enter commits) rather than navigating to a form page.
  Worth preserving as an interaction principle even if the visual chip/button styling changes.
- **Confirm-before-destroy is inconsistent** — most deletes get the shared confirm dialog, but a few
  don't (discarding an attached in-workout activity). A redesign pass is a good time to audit and
  standardize this.
- **No loading skeletons anywhere** — every list/chart either shows instantly or briefly shows nothing
  until data arrives. A redesign could deliberately add skeleton states for a more "finished" feel.
- **No toasts/snackbars** — all feedback is either inline text (errors in red, "Saved" in green) or a
  modal. There's no transient non-blocking notification pattern in the current design system at all.
- **Icons are hand-drawn inline SVGs**, not an icon library/font — consistent stroke width (2–2.5) and
  style already exists; a redesign should either keep this convention or deliberately swap to a
  library, not mix both.

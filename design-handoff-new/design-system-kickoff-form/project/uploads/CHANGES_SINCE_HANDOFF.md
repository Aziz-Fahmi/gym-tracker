# Changes since the original Nocturne handoff

This describes the **current, live state** of the real app (not the original `Gym Tracker App.dc.html`
mockup) after a full implementation pass plus several rounds of user feedback. Upload this alongside
(or instead of re-reading) the original `.dc.html` when starting the next design round — it tells you
what's actually built, what was deliberately changed from the original spec and why, and what's still
open. Screenshots aren't included; this is a structured text description per the handoff's own
"read the source, don't rely on renders" convention.

## 1. Information architecture (confirmed, now live)

- **Home** is a feed-only screen: search/filter (muscle chips + a date-range calendar, see §3), a
  List/Gallery toggle, and the workout/activity feed. It no longer has "Start workout" or any
  exercise/activity/library management — those moved to a dedicated **Workout** tab with four screens
  (Start, Routines, Activities, Library).
- **Profile** carries: avatar/bio header, Weekly goal ring + Workouts/Hours-trained stat cards,
  **Muscle recovery** (moved here from Home, see §6), Workouts-per-week bar chart, **Muscle
  distribution**, a **Calendar** section (range-select, see §3), a **Bodyweight** section (see §5),
  and **Previous workouts**.
- The Settings gear only appears on Profile (not Home/Workout) per the original spec's actual header
  designs.
- **Home's feed is now read-only.** Tapping a workout/activity from Home opens it in a locked-down
  view: all the same data (sets, weights, notes, media, duration) but no rename, add/remove
  exercise-or-set, pause/finish/discard, media change/crop/remove, duration edit, or superset
  link/unlink. The exact same screens opened from **Profile → Previous workouts** stay fully editable.
  Implemented as a `?readonly=1` query param gate on the existing session/activity screens, not a
  forked view-only component.
- **Previous workouts** (Profile) now defaults to showing only the **current week** (Monday-start),
  with a "Show all workouts" button to reveal full history. An explicit calendar date-range selection
  overrides the current-week default rather than stacking with it.
- **Profile-wide date sync**: Muscle distribution and the entire Bodyweight section (chart, "last
  logged" preview, entries list) now filter to whatever range is selected in Profile's Calendar, same
  as the stat cards, Workouts chart, and Previous workouts already did. Weekly Goal and Muscle Recovery
  deliberately stay unfiltered (always "this real calendar week" / "actual real last-trained time" —
  filtering those would change what they mean, not just what they show).

## 2. New real features (not in the original mockup's interactive scope)

- **Superset linking** in the live workout screen: link any exercise to any other exercise in the
  session (not just the adjacent one) into a superset — colored ring/badge, "Superset A/B" label,
  position ("1 of 2"), swipe/prev-next paging between exercises within the open card, "Rest starts
  after X" hint, unlink. Rest timer is **shared across the whole superset group**, attributed to the
  last exercise in the group (you only actually rest once you've cycled the whole rotation). Backend
  gained a `WorkoutExerciseEntry.supersetGroup` column to persist this.
- **"Last time" progressive-overload hint**: while logging a non-timed exercise mid-workout, a card
  shows "Last time · X kg × Y reps" / "Try Z kg × Y reps" (double progression: +1 rep under 8 reps,
  else +2.5 kg / +5 lb) with an Apply button that fills every not-yet-done working set; turns into a
  "✓ Applied" confirmation once matched.
- **PR tracking + a new Exercise Detail page** (tap any exercise in the Library, previously did
  nothing): 4 stat cards (Heaviest weight, Est. 1RM, Best set volume, Sessions), an estimated-1RM
  trend line chart with PR sessions shown as bigger accent-filled dots vs. regular ones, and a
  tap-to-open history list. PR = a session whose best estimated-1RM (Epley formula) beats every prior
  session's.
- **Image cropper** (self-built, no external library): pan + pinch-equivalent zoom-slider crop tool
  used everywhere a photo gets attached — bodyweight progress photos and workout finish photos — both
  for new uploads and for re-cropping an already-saved photo in place.
- **Progress photo comparison** (Bodyweight section): drag-reveal before/after slider pulling from
  both dedicated bodyweight-log photos *and* workout-finish photos (the realistic source of most
  progress photos). Each side now has **independent** pan/zoom framing — "Adjust before" / "Adjust
  after" toggle buttons, so each photo can be positioned separately before comparing, not a single
  shared zoom.
- **Muscle recovery**: now a drag-to-rotate CSS-3D flip card (perspective + `rotateY`, a real
  `backface-visibility` face-swap, a contact shadow and brightness dip as it turns edge-on) instead of
  static side-by-side front/back diagrams — not an actual 3D mesh/engine (deliberately, to avoid this
  app's first heavy dependency), but it genuinely rotates in 3D space rather than crossfading. Color is
  a continuous **red → yellow → blue** gradient per muscle: solid red while more than 24h remain on
  that muscle's recovery cycle, fading through yellow and into a muted blue over exactly the final 24
  hours, blue once fully recovered. The muscle *list* now tracks all 12 of the app's actual granular
  tags (chest, back, shoulders, biceps, triceps, forearms, quads, hamstrings, glutes, calves, core,
  traps) individually, even though the diagram itself still only has 6 paintable regions (each region
  shows whichever of its sub-muscles is least recovered).
- **Bodyweight section redesign**: a full-screen scroll-snap "ruler" picker for logging weight (ported
  from the generic weight/height picker spec) instead of a plain form; weight values shown directly on
  each chart point (white, legible against light/dark); dates moved to a proper x-axis row rather than
  stacked under each point; "Edit entries" now opens as its own full-screen view (matching Compare's
  pattern) with every row's actions behind one consistent three-dot menu (Edit weight / Crop /
  Replace / Remove photo / Delete) instead of a scattered inline row of tiny icon buttons.
- **Routine editor**: exercise sets/reps now use the same stepper-pill layout as the live workout's
  `SetRow` (+/- weight and reps steppers) instead of plain number inputs.
- **Exercise Library muscle tiles** now show a real photo (from one of that muscle's actual exercises)
  instead of a striped placeholder.
- **CSV export/import** (workouts, bodyweight, activities, custom routines) — not in original scope,
  added separately; not detailed here since it's a Settings/data feature, not a visual design concern.

## 3. Calendar (range-select)

The original mockup's calendar logic already specified range-select (`pick()`, `isA`/`isB` trimming,
`band`/`bandL`/`bandR`), but it had a few rough edges once actually built at real screen sizes that
were corrected from the literal spec:

- A lone, no-end-yet selected day used to show a square band behind the circle (the original
  `isA`/`isB` trim only kicks in once `end != null`, same bug exists in the literal spec) — fixed by
  not rendering a band at all until a real two-day range exists.
- The connecting band between two selected days is now **rounded only on its true outer edge**, square
  on the side that must connect flush to the next day — round-everything made multi-day ranges look
  asymmetric (a rounded notch where two segments should meet flush).
- Band color is `color-mix(var(--color-accent) ~30%, transparent)` rather than the spec's literal
  `--color-accent-900` — at the spec's literal value the band was nearly invisible against the dark
  calendar background in practice (too close in darkness to the container's own neutral-900).
- A per-section "Showing X – Y · Show all" banner was moved to sit directly above the calendar inside
  its own collapsible section, rather than floating at the very top of the whole Profile page.

## 4. Theming (dark/light)

A real bug, not a design question: the light-theme toggle (`lib/theme.ts`) only read the saved
preference, never *applied* it on app boot — so picking Light worked until the next full reload, then
silently reverted to dark. Fixed. Separately, several components had the dark-mode hex values
hardcoded instead of reading the `--color-*` tokens (bodyweight/frequency chart grid lines and series
color, the calendar's accent usage, several checkbox/slider `accent-color`s) — all now correctly flip
between the dark (`--neon #e2ff1a`-based) and light (`--color-accent #5f7000`-based) palettes defined
in the original `.ga`/`.ga.light` style block.

## 5. Deliberately not built / still open

- **True 3D muscle model** — user explicitly chose the lighter CSS-flip version over adding Three.js
  + a 3D mesh asset, given this app's "no heavy dependencies" pattern. If design wants real 3D, that's
  a bigger follow-on decision (new dependency, new asset pipeline).
- **Plate calculator popup**, **progress-photos auto-suggestion of which photo pairs to compare** —
  not built.
- Everything else previously flagged as deferred in the original handoff period (exercise-detail page,
  calendar range-select, PR tracking, the progressive-overload hint) **is now built** — see §2.

## 6. Where things physically live now (for cross-reference)

- Home: `apps/web/src/pages/Home.tsx` + `components/FeedSection.tsx` / `GallerySection.tsx`
- Profile: `apps/web/src/pages/Profile.tsx` (+ `WeeklyGoalRing`, `MuscleRecovery`, `WorkoutFrequencyChart`,
  `MuscleDistribution`, `RangeCalendar`, `WeightChart`, `BodyweightEntriesSheet` components)
- Live workout / superset / overload hint: `apps/web/src/pages/ActiveSession.tsx`
- Exercise Detail / PR: `apps/web/src/pages/ExerciseDetail.tsx`, route `/exercise/:exerciseId`
- Image crop / photo actions / compare: `components/ImageCropper.tsx`, `PhotoActionsSheet.tsx`,
  `ProgressPhotoCompare.tsx`

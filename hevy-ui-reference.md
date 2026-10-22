# Hevy UI reference (for the gym app)

Source: Hevy's public feature docs (hevyapp.com/features/*). This is a written description of the mobile app's screens and behaviors, not pixel measurements. Treat layout as a guide and adapt it to our own design; do not copy Hevy's branding or assets.

Design goal: mobile-first (phone viewport), fast one-handed logging in the gym, low visual clutter, blue as the single accent color.

## 1. Global structure

- Bottom tab navigation. Tabs referenced in the docs: Home (feed), Workout, Profile (plus Explore/discovery on the social side). For our app, keep three that matter: Workout, History/Profile, and Stats.
- Settings live behind a gear icon at the top right of the Profile tab, with a "Workouts" sub-section for logging preferences.
- Accent color is blue: primary buttons (Start Routine, + Add Exercise), workout days on the calendar, trained muscles on the body diagram, and the drop-set badge. Secondary actions (New Routine, + Add Set) are grey. Destructive actions are red.
- Dark mode is supported.
- Branded loading state: a subtle logo animation rather than a generic spinner.

## 2. Workout tab (home of routines)

- Top: a prominent "+ Start Empty Workout" button.
- Beside/below it: a small folder icon to create a routine folder, and a grey "New Routine" button. If there are 2+ folders, New Routine first asks which folder to save into.
- Body: routines grouped in folders. Each routine is a card with its name, a short exercise summary and a blue "Start Routine" button.
- Routine card three-dot menu: Share, Duplicate, Edit, Delete.
- Folder three-dot menu: Share, Rename, Reorder (drag and drop), Add New Routine, Delete. A "+ Add new routine" text link sits inside each folder.
- Long-press a routine to drag it to reorder or move it into another folder.
- "Explore" opens a routine/program library with filters (level, goal, equipment), a "Save Program" button, and per-routine share/save. Saved programs appear as folders.

## 3. Routine builder (template editor)

- Fields: routine name, then exercises. Each exercise has: sets, set type, target load, target reps or a rep range (or a time target for duration exercises), and a rest timer.
- Columns per set: SET | KG or LBS | REPS or REP RANGE | (TIME for duration exercises).
- Bottom of the list: a blue "+ Add Exercise" button that opens the exercise picker (search + filters, includes custom and recently used exercises).
- Under each exercise: a grey "+ Add Set" button.
- Swipe a set row left to reveal a red Delete button.
- Exercise three-dot menu: reorder, replace, remove, add to superset, add warm-up sets, notes.
- Per-exercise note field, shown every time the routine is used. Notes can contain a clickable link (e.g. a form video). RPE targets are not set in routines, only logged live.
- After finishing a live workout started from a routine, ask "update the saved routine with your changes?" (keep original vs. update).

## 4. Live workout screen (the core loop)

- Header: running stopwatch at top left, next to it completed-set count and total volume. "Finish" button at top right. Tapping the stopwatch opens options: edit duration, edit start date/time, pause/resume timer.
- Each exercise block: exercise name (tappable to its detail), three-dot menu, note area, rest timer selector, then the set table.
- Set table columns: SET | PREVIOUS | KG/LBS | REPS | checkmark. Optional RPE column when RPE tracking is enabled in settings.
- PREVIOUS column shows what was done last time for that set number. A setting chooses between "last time you did the exercise, anywhere" and "last time within this routine".
- When adding an exercise done before, sets/weight/reps are pre-filled from history and stay editable.
- Tap the set number to open a menu that changes the set type: Normal (default), Warm Up, Drop Set, Failure Set. Drop sets show a blue "D" badge. The automatic rest timer does NOT start when the next set is a drop set.
- Tap the checkmark to complete a set. This starts the exercise's automatic rest timer (can be off globally or per exercise).
- Numeric keyboard has a calculator button at bottom left (above the phone keyboard) for barbell exercises: pick bar weight and available plates, get the plate breakdown for the target weight.
- Warm-up calculator: "Add Warm Up Sets" from the exercise menu generates warm-up sets from a configurable formula.
- Superset: exercise menu > "Add To Superset", pair 2+ exercises. Smart scrolling jumps to the next exercise in the superset after completing a set.
- Live PR notification when a completed set beats a record (1RM, reps, duration). Optional setting.
- Bottom: "+ Add Exercise" and a cancel/discard option.

## 5. Finish/save workout screen

- Editable workout name.
- Summary: total volume, number of sets, duration (editable), start date/time (editable, for logging a past session).
- Media: up to three photos or two photos and one video (optional).
- Workout note.
- Private/public toggle for this workout.
- After saving: a celebration screen with the workout ordinal number (e.g. "472nd"), active weekly streak, highlighted PRs, and share options (background choice: transparent, light, dark), then a seven-day consistency summary.

## 6. Profile / history

- Recent workouts listed newest first, each with three-dot menu: Create Routine from Workout, Copy Workout (starts a new live session with the same details), Edit Workout (edit sets, reps, weight, RPE, add/remove exercises and sets, notes), Delete Workout.
- Profile sub-sections: Statistics, Exercises, Measures, Calendar.

## 7. Statistics screen

- "Last 7 days" body graph: number of workouts in the past week plus a muscle diagram highlighting trained muscles in blue.
- Sets per muscle group: bar/line graph with filters for period (30 days, 3 months, year, all time) and granularity (weekly, monthly, annual), and a selector for which muscles to show.
- Muscle distribution chart: split of training volume across muscles, plus number of workouts, duration, volume, completed sets for the chosen period.
- Main exercises: most-logged exercises over the chosen period.
- Free tier limits graphs to the last 3 months; longer ranges are paid. (Not relevant for our single-user app.)

## 8. Exercise library and exercise detail

- Library: search bar and filters at the top, then recently logged and custom exercises.
- Custom exercise creation: name, image, type (weight+reps, reps only, duration, etc.), equipment, primary and secondary muscle groups. Muscle assignments drive the stats.
- Exercise detail tabs/sections:
  - Summary: heaviest weight, projected or true 1RM, best set volume, best session volume, most reps. Tapping a best opens the workout where it happened.
  - Charts: full-screen line graphs of volume, best weight, total reps over time.
  - Set Records: heaviest weight for each rep count (1, 2, 3...).
  - Strength Level (squat/bench/deadlift only): compares against others by age, weight, sex, labeled Beginner / Intermediate / Advanced / Elite.
  - History: per-workout performance list, tappable to open the full session.
- Share icon (upward arrow) at top right shares an exercise summary.

## 9. Calendar and consistency

- Calendar under Profile: workout days marked with blue circles, scrollable back to the first workout. Tap a day to open that workout.
- "+" at top right logs a past workout for a chosen day.
- Active streak (consecutive weeks with at least one session) shown top left.
- Zoom-out views: whole year and multi-year heatmap.

## 10. Body measurements and progress photos

- Measures screen: "+" top right creates an entry for today or another date. Entry can hold weight, body fat, 14 circumference measurements, and/or a photo. Any subset is valid.
- Weight graph over the last 3 months (selectable).
- Photos section with "See All", tap for compare, edit entry, replace, delete.

## 11. Reports

- Monthly report (available the month after): workouts, volume, sets vs. previous month, PRs of the month, active days and streak, muscle distribution, most-logged exercises, shareable.
- Year in review: totals, best month, personal bests, consistency.

## 12. Workout settings (gear > Workouts)

Default rest timer, RPE tracking toggle, warm-up calculator (with formula), plate calculator, live PR notification, previous workout values mode, weight unit (kg/lbs).

## 13. Out of scope for us

Social feed, follows/likes/comments, leaderboards, coach platform, paywall, Apple Watch/widgets, Strava integration.

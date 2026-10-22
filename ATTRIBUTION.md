# Attribution — Exercise media & data

This app's exercise library (GIFs, thumbnails, primary/secondary muscles, and
step-by-step instructions) is imported from the open-source dataset:

> **hasaneyldrm/exercises-dataset** — https://github.com/hasaneyldrm/exercises-dataset

Imported via `apps/server/scripts/fetch-exercise-dataset.ts` +
`apps/server/scripts/import-exercises.ts` (run together as `npm run
setup:exercises`). Media is copied into `apps/server/media/exercises/` and
served locally by Express at `/api/media/exercises/...` — it is never
hotlinked from GitHub or any third-party CDN, and the cache/media folders are
excluded from version control (see `.gitignore`).

## Media license — © Gym visual

The exercise **media** (thumbnail images and GIFs) is **not** covered by the
dataset repo's MIT license. Per that repo's own `NOTICE.md`:

> The exercise media (thumbnail images and animation GIFs) is the property of
> **Gym visual** (https://gymvisual.com/) and is redistributed by the dataset
> author **with permission**, at **180×180** resolution only, with the
> attribution **"© Gym visual — https://gymvisual.com/"** required on every
> use.

This app stores that exact attribution string per exercise in the
`mediaLicense` column (`Exercise.mediaLicense` in `prisma/schema.prisma`), so
it travels with the record it belongs to.

**Cloning the dataset repo, and by extension importing it into this app, does
not grant any license to the media beyond what Gym visual's own terms allow**
(https://gymvisual.com/content/3-terms-and-conditions-of-use). This media
must be replaced with independently-licensed/owned assets, or a direct
license must be obtained from Gym visual, before this app (or any build of
it) is released publicly or distributed to anyone outside this development
environment.

## Dataset (non-media) license — MIT

The exercise **data** — names, body parts, equipment, target/secondary
muscles, and multilingual instructions — is separate from the media and is
released by the dataset author under the MIT License. See that repository's
`LICENSE` file for the full text.

## What this app keeps vs. discards

- Stored: English instructions/instruction steps only (`Exercise.instructions`,
  `Exercise.instructionSteps`) — the dataset ships 10 languages, but this app
  has no language-switching UI yet, so the other 9 are not imported.
- Stored: the dataset's own id (`Exercise.gymvisualId`), muscle targets
  (`primaryMuscles`, `secondaryMuscles`), equipment, and local media paths
  (`gifPath`, `thumbPath`).
- Pre-existing, hand-entered exercises in this app are matched to the dataset
  by name (exact, then fuzzy) and then fully overwritten in place — name,
  category, muscleGroups, equipment, and any old picture (`imageUrl` or a
  hotlinked `demoImageUrl`) are replaced with the dataset's data/media, per
  an explicit decision to standardize on this dataset rather than keep both
  sources side by side.

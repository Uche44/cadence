# Cadence

An AI wellness companion that plans **one day at a time** around your actual routine and the things you enjoy. Fixed weekly plans break the moment a day goes sideways; Cadence re-plans instead of asking you to catch up.

Tagline: *Exercise that keeps pace with your life.*

## Status

**Milestone 15 of 15 implemented, pending review** — progress, profile, hardening, and deploy.

See [MILESTONES.md](MILESTONES.md) for the full plan and [overview.md](overview.md) for the product brief. Each milestone is gated on review.

M2 gave you: the Serene Pebble design system in Tailwind, the reference welcome screen, a design-system page at `/design`, a self-hosted font, generated app icons, a web manifest, an offline-capable service worker, and checks that prove the design contract, installability, and real layout at three phone widths.

M3 gave you: `compute_free_windows` — the waking-day model, buffered and clipped commitments, merged busy spans, minimum-window filtering, typed errors, and a Hypothesis suite checked against an independent minute-by-minute oracle.

M4 gave you: five authored condition packs that resolve into one most-restrictive rule set, a conservative fallback for any condition we have not written rules for, a notice that says so, and validation strict enough that a malformed pack stops the app at boot.

M5 gave you: `validate_plan`, a gate that reports every way a candidate plan breaks the rules; `build_fallback_plan`, a deterministic gentle reference plan (the live pipeline uses strict AI and rejects rather than substitutes); and `red_flag_stop`, which ends the day instead of planning one.

M6 gave you: ten tables covering the whole flow, with integrity enforced by SQLite rather than by convention, and Alembic migrations that apply from empty, re-run safely, and are checked against the models for drift.

M7 gives you: real accounts, hardened session cookies, a server-side logout, sign-up and log-in screens, and a gate that keeps every app screen closed to anonymous requests.

M8 gives you: four ordered onboarding steps for health, interests, and routine; server-side validation and step resumption; the resolved safety caps shown back to the user; a real doctor-clearance gate that explains itself instead of failing; a versioned consent record that closes the app until accepted; and profile edits that re-resolve the rules and mark plans built under old rules as stale.

M9 gives you: a 30-second morning check-in for energy, symptoms, notes, and fixed commitments; one record per user's local day, updated in place; merged free-window previews that refresh as commitments are added, edited, or deleted; and an immediate red-flag stop signal from the check-in endpoint before any planning begins.

M10 gives you: a stop state triggered by the morning check-in or from a later session; a screen that lists the user's own red flags, their emergency contact with a working `tel:` link (or explicit local-emergency guidance when there is none), and timestamped symptom notes; a day that closes as rested without a completion, skip, or streak penalty; and navigation guards that keep every movement route closed until a fresh check-in clears the stop.

M11 gives you: one provider boundary that speaks the OpenAI-compatible chat-completions shape; a prompt that carries the free windows, caps, blocked tags, interests, energy, and tone without any profile identifiers; strict parsing into the block schema; typed timeout, rate-limit, provider, parse, schema, and budget errors; exactly one backoff retry for a 429 or 5xx; and hard latency and token ceilings that abort with the budget named.

M12 gives you: one generation pipeline from free windows and resolved rules to a persisted plan; gates that make zero provider calls when there is no check-in, no free time, no doctor clearance, or an active stop; strict validation of every candidate; one regeneration when the first answer breaks a cap or uses a blocked tag; and strict AI rejection with neutral failure copy instead of a silent deterministic substitute. Home derives its counts and total minutes from the stored blocks rather than from anything the model claims, while the timeline merges fixed commitments as non-actionable context, orders everything chronologically, and offers Start only for a block that is still ahead.

M13 gives you: a session player with a wall-clock countdown that pauses, resumes, and survives a throttled tab without lying; a short warm-up, main movement, and cool-down derived from the block; step-by-step skipping; a safety route to the stop screen from every step; and a wake lock while running that degrades quietly when the browser refuses. Leaving early writes nothing, so a partial attempt stays planned, while reaching the end records the block as done with the actual elapsed time.

M14 gives you: re-planning that changes only the future — completed blocks keep their identity, passed windows are never reused, and “energy dropped”, “only 5 minutes left”, and “shift ran late” each reshape the remaining plan without skipping the validator. The evening wrap-up counts what actually happened, asks for a reason when a session is skipped, records one felt rating, and locks the day. Reopening is explicit and recorded, and a re-plan cannot touch a locked day.

M15 gives you: a progress screen where active minutes come only from completed blocks, pacing has a stated definition and a defined zero, the streak treats rest as neutral and a missed day as a reset, and the movement breakdown rounds to exactly 100%. A profile that edits conditions, interests, equipment, or routine re-resolves the rules and marks old plans stale; account deletion removes every row in one sweep. Offline, a reload restores the last read-only plan with an explicit “saved copy” banner and no actions. Production checks cover the health endpoint, same-origin static assets, secure cookies, a credential scan of the built bundle, installability, and a repo-wide persona-name scan, plus one end-to-end journey from sign-up to progress.

## Requirements

- Python 3.11+
- Node 20+
- Chromium (only for the layout check; set `CHROMIUM_PATH` if it is not at `/usr/bin/chromium`)
- `make` (optional, but every command below has a make target)

## Install

```bash
make install
```

## Run in development

Two terminals. The frontend proxies `/api` to the API, so the browser sees a single origin and there is no CORS configuration anywhere.

```bash
make dev-api    # terminal 1 — http://127.0.0.1:8000
make dev-web    # terminal 2 — http://127.0.0.1:5173
```

Open http://127.0.0.1:5173. The header shows a connection status drawn from `GET /api/health`.

The service worker is disabled in development on purpose, so a stale cache never hides your changes. It only exists in a production build.

## Run as production

One process serves both the API and the built frontend.

```bash
make build
cd backend && .venv/bin/uvicorn app.asgi:app --port 8000
```

Open http://127.0.0.1:8000 — the same URL serves the app and the API. Load it once with the network available, then reload with the network disabled: the shell still renders and the header says **Offline**.

## Tests and checks

```bash
make test         # backend + frontend suites
make lint         # ruff, eslint, prettier, design contract, typecheck
make check-pwa    # manifest, icons, service worker, precache, font
make check-layout # real Chromium at 320/390/430px, writes screenshots/
make harness      # proves both runners fail when a test fails
make verify       # everything above, plus a production build
```

The design contract is a real check, not a convention. `tools/design-checks.mjs` fails the build when:

- a required token disappears from the Tailwind theme
- a colour literal appears anywhere under `src/` except the theme file
- a quoted token name does not exist in the theme
- a reference colour drifts from the documented value
- any text pair falls below its contrast floor

Each of those checks is itself tested with a synthetic failing case, because a check that cannot fail is not a check.

Computed layout is verified separately in a real browser by `tools/layout-check.mjs`: 48px minimum touch targets, no horizontal overflow, no clipped headings, and the resolved body font — at 320, 390, and 430px.

The scheduler suite adds 33 cases, three of them property-based over 250–300 generated days, and checks the scheduler against an independent brute-force oracle that marks every minute of the day free or busy. The safety and plan-gate suites add 105 more, including properties that build real schedules with the scheduler and real rule sets from the packs, then assert the fallback is always accepted by the gate.

## Scheduling model

The planning day is the user's waking day — wake to bedtime — not midnight to midnight, so sleep is never offered as available time and midnight is not a special case.

All arithmetic is whole minutes; seconds are floored. Each commitment is padded by a buffer and clipped to the day, overlapping and adjacent commitments merge into single busy spans, and gaps shorter than the minimum window are discarded rather than offered as two-minute exercise slots.

Bedtimes after midnight are not representable in a same-day model. Onboarding maps them to 23:59, which only discards the tail of the evening.

## Design system

The theme lives in `frontend/src/styles/index.css` as Tailwind v4 `@theme` variables, so tokens generate utilities directly: `bg-lavender`, `text-headline-lg`, `rounded-pill`, `shadow-card`, `max-w-app`. Spacing uses Tailwind's numeric scale, so the 48px touch floor is `min-h-12`.

Primitives live in `frontend/src/components/` and are composed from utilities. `lib/cn.ts` wraps `clsx` plus `tailwind-merge`, extended with this project's type and colour token names — without that, `tailwind-merge` cannot tell `text-label-lg` (a size) from `text-on-ink` (a colour) and silently drops one.

Visit `/design` in a running build to see every token value, the type scale, radii, shadows, and every primitive in every state.

| Primitive | Notes |
|---|---|
| `PillButton` | four variants, two sizes, icon slots; `pillButtonClasses()` for links |
| `Card` | six pastel tones plus surface |
| `Chip` / `Tag` | selectable chip exposes `aria-pressed`; tag is static |
| `Input` | label, hint, error, icon; error is announced via `role="alert"` |
| `Toggle` | `role="switch"` with a visible label as its accessible name |
| `BottomNav` | four destinations, floating or inline, `aria-current` |
| `Sheet` | modal dialog: focus held, Escape closes, focus returns |
| `StatTile` | four tones, tabular numerals |
| `StatusBadge` | five semantic tones |

Deliberate deviations from the reference screens, so they are not mistaken for oversights:

- Body type is **Nunito**, self-hosted via `@fontsource-variable/nunito`, replacing the reference's Plus Jakarta Sans. Nunito's rounder forms suit the pebble language; swap the theme token and the import to change it back.
- Styling is **Tailwind v4** utilities rather than the hand-written CSS in the reference export. The theme file is still the single home for tokens.
- Muted text uses `#4b5563` rather than `#64748b`. The reference tone measures 4.34:1 on the periwinkle canvas, below the 4.5:1 floor, so the accessible slate is the only muted colour exposed as a utility.
- Icons are inline SVG rather than a Material Symbols webfont, so the offline shell has no third-party font dependency.
- The 3D artwork is cropped and alpha-preserved from the reference asset rather than re-rendered.

## Safety rules

Rules are data, not prompt text. Each condition is a JSON file in `backend/app/safety/packs/` carrying an intensity cap, block and daily duration limits, blocked exercise tags, red-flag symptoms, published sources, and guidance notes for the planner.

Resolution takes the most restrictive value of every field: the lowest intensity cap, the shortest maximum block, the smallest daily total, the largest minimum block, and the union of every blocked tag and red flag. Declaring a second condition can therefore only tighten a plan, never widen it — which the test suite asserts as a property rather than by example.

Two things are deliberate:

- The general-fitness baseline always applies, so a user with no conditions still gets sensible limits and no doctor-clearance gate.
- A condition we have not authored adds the conservative pack (low intensity, 10-minute blocks, 20 minutes a day) and a notice naming it. It never silently becomes a general fitness plan. `"diabetes"` without a type is treated as unauthored on purpose, because type 1 and type 2 need different guidance.

Packs are validated when the app boots. An unknown field, a bad intensity label, a clinical pack without a citation, or two packs claiming the same alias raises an error naming the offending file, and the app refuses to start. Adding a condition is dropping a JSON file into the directory — no code change.

**These limits are illustrative.** They are drawn from published guidance and are not a substitute for clinical review before real use.

## The plan gate

Every candidate plan is validated before it can reach a person. The gate reports all of: intensity above the cap, a block longer than the maximum, a block shorter than the minimum, a daily total over the limit, a blocked exercise tag, a block outside a free window, and overlapping blocks. It reports every problem at once rather than stopping at the first, and it names the offending block by index and title.

The plan pipeline is strict-AI: when generation fails validation, times out, or returns something unparseable, the candidate is rejected and no substitute plan is shown. The response is a 502 with a neutral explanation and the reason code, so the user can explicitly retry. `build_fallback_plan` remains available as a provably safe deterministic reference, but it is not used to replace a live AI plan. Red-flag handling is unchanged.

Red-flag symptoms short-circuit the whole pipeline: `red_flag_stop` returns a stop signal and no plan is generated, validated, or shown. Matching tolerates honest wording — "lightheaded" against "lightheadedness", "chest pain" against "chest pain, pressure or tightness" — but not bare body parts, so "knee pain" stays an ordinary report.

## Red-flag stop

A stop is a state, not a deletion. When a red flag arrives, the check-in and any existing plan stay in the database: the check-in gains `stopped_at`, and the plan moves to `stopped`. A later export can therefore tell the truth about what happened that day.

The stop screen never shares a page with a recommendation. It lists the union of red flags from the active packs, shows the saved emergency contact with a normalised `tel:` link, or falls back to explicit guidance to call local emergency services when no dialable contact exists. Symptom notes are timestamped and kept for a later appointment.

"I'm feeling better, rest for today" writes `rested_at` and touches nothing else: no completion, no skip, no streak change. A fresh check-in with no red flag clears the stop so the day can continue, while the original stop note remains as history. While a stop is active, `/today`, `/plan`, and `/progress` redirect to `/stop`, so a bookmark or a bottom-nav tap cannot walk around the decision.

## LLM service

Everything that talks to a model lives in `backend/app/llm/`. The rest of the app uses the `CompletionProvider` interface, so a second provider is a new client rather than a change to prompt assembly, parsing, or the safety gate. `OpenAICompatibleProvider` is the one HTTP implementation; the suite swaps it for `httpx.MockTransport` at two different base URLs to prove the boundary is real.

The prompt carries the free windows, the resolved intensity and duration caps, blocked tags, interests, energy, and the tone constraints. It never carries a user id, email address, or display name. The model is asked for a JSON object containing blocks with a title, intensity, duration, start, end, and tag list.

Parsing is strict rather than forgiving. Malformed JSON is a typed parse error; a missing field is a schema error whose `field` names the dotted path, such as `blocks.0.title`. A duration that contradicts its start and end is rejected rather than quietly accepted.

A 429 or a 5xx gets exactly one backoff retry before the typed error propagates. Latency and token budgets are enforced around every call; exceeding one aborts and names the budget (`latency`, `prompt_tokens`, `completion_tokens`, or `total_tokens`). Token counts come from the provider when reported, and fall back to a documented four-characters-per-token estimate only when they are not. The API key appears only in the request header: never in logs, exception messages, or the request body.

## Plan generation

`GET /api/plan` is a read: it returns the stored plan or the state that explains why there is none, and it never calls a provider. `POST /api/plan` runs the pipeline and is also how a day is regenerated.

The pipeline checks its gates before any model call. No check-in returns `no_checkin`; missing or stale doctor clearance returns `blocked`; an active red-flag stop returns `stopped`; no free windows, or only windows shorter than the minimum block, returns `empty` with `no_free_windows` or `windows_too_short`. Each of those paths makes zero provider calls.

A generated candidate is validated by the same gate as any other plan. Invalid output, a blocked tag, zero blocks, malformed JSON, a timeout, or a provider error gets exactly one more attempt. If the second attempt is still unusable, the plan is rejected: the API returns a 502 with a reason code — `intensity_above_cap`, `blocked_exercise_tag`, `invalid_plan`, `empty_output`, `malformed_output`, `timeout`, `provider_error`, `budget`, or `not_configured` — and neutral copy. No deterministic plan is persisted in its place. A plan left by an older fallback build is treated as not generated and is replaced on the next `POST`. Regeneration replaces unfinished blocks, preserves completed ones, and reindexes positions chronologically.

`GET /api/home` embeds the same summary: state, block count, total minutes, completed and remaining counts, fallback, staleness, and generation time. The frontend uses those stored values directly. Home builds a plan on mount only when the state is `empty` and the reason is `not_generated`; every other state renders its explanation without a write. The timeline shows commitments as context with no action, and the server decides `can_start` so a block whose time has passed never offers Start, even if the browser clock disagrees.

## Session player

Starting a session writes nothing. The player fetches today's plan, finds the block, and splits its duration into a warm-up, main movement, and cool-down. The countdown is a wall-clock deadline, not a tick counter, so a backgrounded or throttled tab cannot make it drift; pause stores the remaining time and resume starts a new deadline from it.

Skipping a step advances without marking it complete. Reaching the end records the block as done with `elapsed_seconds`, the time actually spent rather than the planned duration. Skipping every step records the block as skipped. Leaving early performs no write, so the block stays planned and the day carries no false completion. The stop screen is one tap away from every step, and the wake lock is released on pause, exit, and completion.

## Re-plan and wrap-up

`POST /api/plan` accepts an optional reason: `energy_dropped`, `five_minutes`, or `shift_ran_late`. A re-plan keeps completed blocks by identity, rebuilds only unfinished ones, and clips every window to the current local minute, so the morning cannot reappear at noon. Energy dropped lowers the intensity cap one step; five minutes caps the remaining daily total and block length at five; shift ran late uses the commitments as they stand after the check-in was updated. Every path still goes through the same validator and strict-AI rejection policy.

The wrap-up reads its counts from block statuses, so “2 of 3” and 67% cannot disagree with the timeline. A planned block can be marked done or skipped; a skip needs one of the offered reasons and that reason is stored on the completion. One felt rating is recorded for the day, and wrapping up sets `wrapped_at`, which locks re-planning. Reopening sets `reopened_at` and is recorded rather than erased.

## Progress, profile, and offline

`GET /api/progress` aggregates the user's local calendar week (Monday to Sunday). Active minutes and completed sessions count only blocks whose status is `done`; planned and skipped blocks contribute zero. Pacing rate is the share of finished sessions that were completed, stated in the response as `pacing_definition`; with no finished sessions it is `0`, never `NaN`. The streak counts consecutive days with at least one completion, skips rested or stopped days without extending or breaking it, and stops at the first fully missed day. Breakdown percentages use largest-remainder rounding, so they sum to exactly 100. There is no clinical-insight element: the field is always `null` because Cadence does not infer correlations from a handful of sessions.

The profile screen edits the same intake the onboarding steps collect. Saving conditions, interests, equipment, or routine re-resolves the rule set immediately; if the fingerprint changed, every plan still in play is marked stale in the same transaction. Deleting the account runs one `DELETE` on the user row, and SQLite foreign keys cascade through the profile, consent, sessions, check-ins, commitments, plans, blocks, completions, and notes. The test sweeps every table afterwards.

The service worker precaches the app shell and never handles `/api/`. On a reload without a network, the shell restores the last known user, setup, stop state, and plan from validated local caches, then shows the plan as a read-only “saved copy” with the time it was saved and no Start, build, or re-plan actions. The banner says plainly that it is not today's current plan. Signing out or deleting the account clears those caches.

## Deployment checks

Production refuses to boot without `CADENCE_SECRET_KEY`, `CADENCE_LLM_API_KEY`, and `CADENCE_LLM_MODEL`, naming each missing value. The same process serves the API and the built frontend, so no CORS configuration exists. Under HTTPS the session cookie is `Secure`, `HttpOnly`, `SameSite=Lax`, and `Path=/`. `/api/health` reports only status, version, and time.

`make build` produces the bundle, `make check-pwa` verifies the manifest, icons, service worker, precache, and self-hosted font, and `make verify` runs lint, both suites, the build, the PWA check, real Chromium layout checks, and the harness. The credential scanner reads the source and, when a build is present, the shipped JavaScript, HTML, and CSS. A separate scan fails if the reference persona's name appears in shipped strings.

## Database

SQLite through SQLAlchemy 2, with Alembic migrations in `backend/migrations/`. Run them before the first boot:

```bash
make migrate
```

The app does not migrate itself. Migrations are a deploy step, and an app that silently alters its own schema is an app you cannot reason about.

Three PRAGMAs are applied on every connection, because SQLite's defaults are wrong for this:

- `foreign_keys=ON` — SQLite ignores foreign keys unless asked, so a cascade test would otherwise pass while orphans accumulated.
- `journal_mode=WAL` — readers do not block the writer, which matters once a plan is being generated while someone is checking in.
- `busy_timeout` — a brief write collision waits instead of failing.

Time is stored as **minutes since midnight** rather than as SQLite time strings. The scheduler and validator already work in whole minutes, so storing anything else would invite rounding at the boundary. Timestamps are stored in UTC and read back timezone-aware; a naive datetime is rejected rather than silently assumed to be local.

Uniqueness and ordering are database constraints, not conventions: one account per email (case-insensitively), one profile per user, one check-in per local day, one plan per check-in, one completion per block, one consent per version, ordered start and end minutes on commitments and blocks, bedtime after wake time, and a session that expires after it begins. Deleting a user cascades to everything they own.

The suite also compares the migrated schema against the SQLAlchemy models, because drift between the two is a silent production break.

## Accounts and sessions

Passwords are hashed with Argon2id. A session is a random token the browser holds; the database stores only its SHA-256 hash, so a database dump cannot be replayed as a login.

The cookie is `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` whenever the environment is production. Expiry is absolute, not sliding: a session ends when it ends, which makes "replaying an old cookie" a testable statement.

Signing out deletes the session row, so the old cookie stops working even if a browser kept a copy. Wrong password and unknown email return the same status and the same body, and the unknown-email path still verifies against a dummy hash so the response time does not reveal whether an account exists.

State-changing auth requests are refused when a browser says they came from another origin. `next` return paths are only honoured when they point inside this site; anything absolute, protocol-relative, or containing a scheme falls back to `/today`.

Deliberately not built: biometric sign-in and "forgot password". Password reset needs email delivery, and a dead button that promises it would be worse than its absence.

Every app route is wrapped in `RequireAuth`; anonymous visitors are redirected to log in, and the API answers them with a JSON 401 rather than an HTML page.

## Configuration

Copy `backend/.env.example` to `backend/.env`. Development needs no secrets to boot.

In production the app **refuses to start** unless `CADENCE_SECRET_KEY`, `CADENCE_LLM_API_KEY`, and `CADENCE_LLM_MODEL` are set, and the error names every missing variable at once.

| Variable | Default | Purpose |
|---|---|---|
| `CADENCE_ENVIRONMENT` | `development` | `development`, `test`, or `production` |
| `CADENCE_DATABASE_URL` | `sqlite:///./cadence.db` | Database location |
| `CADENCE_SECRET_KEY` | — | Session signing; required in production |
| `CADENCE_LLM_BASE_URL` | Groq's OpenAI-compatible endpoint | Any OpenAI-compatible provider |
| `CADENCE_LLM_API_KEY` | — | Provider key; required in production |
| `CADENCE_LLM_MODEL` | — | Model id; required in production |
| `CADENCE_STATIC_DIR` | `frontend/dist` | Where the built frontend lives |
| `CADENCE_SAFETY_PACKS_DIR` | `backend/app/safety/packs` | Condition packs to load and validate at boot |

## Layout

```
backend/    FastAPI app, tests, configuration
frontend/   Vite + React + TypeScript, design system, tests, build tools
scripts/    harness verification, icon and artwork generation
design_reference/   the 16 reference screens
```

## Notes

- No seeded data and no placeholder personas. The app starts empty and is filled in by a real person.
- The LLM never decides safety. That distinction arrives with the safety packs in M4.
- Times are minute-resolution and the planning day is **wake to bedtime**, not midnight.
- The four bottom-nav destinations exist as honest empty states until their milestones land.

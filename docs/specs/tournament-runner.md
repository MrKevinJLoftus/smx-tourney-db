# Spec: Tournament Runner

Status: agreed. Nothing here is built yet.

## Summary

A page in this app where an organizer runs a StepManiaX tournament from signup to published results without leaving it. The organizer's lead device keeps working if venue internet drops. Players and spectators follow along on a public live page.

start.gg is used only to import signups, and only if the event exists there. blamethepads and ddr.tools are not needed on the day.

## Decisions

All decisions below were confirmed by the project owner.

| Topic | Decision |
|---|---|
| Where it lives | Page in the existing Angular app, state on the server |
| Offline | One lead device keeps full control; everyone else is view-only until it reconnects |
| Who runs it | New organizer accounts, limited to their own tournaments. Admins create accounts and grant the role by hand, as today |
| Helpers | Join by shared link or QR code; no account |
| Formats | Single/double elimination, round robin pools, group heats, Swiss |
| Heat rules | Points by placement, drop-last gauntlet, and points with losers bracket; picked per phase |
| Seeding | StatManiaX leaderboard and/or manual, adjustable before the bracket is generated |
| Signup | start.gg import, or no import at all |
| Song picking | Random draw, protect/veto/pocket pick, free player pick; set per round |
| 1v1 win rule | Most songs won, with a tiebreaker song |
| Scores | Suggested from smx.573.no, confirmed by staff; manual entry always available |
| Day-of extras | Cabinet queue, public live bracket, TV and stream views |
| Players' phones | View only |
| Results | Organizer submits at the end; an admin approves before anything is published; ratings update once |
| Retention | Nothing is deleted automatically; submitted tournaments wait for approval indefinitely |
| Seeding from this site's ratings | Also offered, since the seed generator already does it |
| Phases | A tournament is a sequence of phases, e.g. pools then double elimination |
| Demo mode | Anyone can try the runner without an account; nothing is written to the server |
| Feature guide | An info dialog in both the real runner and the demo; in the demo it marks what is live app only |

### Out of scope for version 1

- Multiple divisions in one tournament; events do not usually need this. Run each division as its own tournament; cabinet conflicts between them are not detected.
- Fixed song lists set in advance per round.
- Player self check-in, self-service bans or score reporting.
- Sending results back to start.gg.
- Payments, registration forms and prize tracking.
- Text or push notifications.

## Roles

| Role | Can do |
|---|---|
| Admin (exists) | Everything, on every tournament. Creates accounts, grants the organizer role, and approves results. |
| Organizer (new) | Create tournaments; full control of ones they own; share and revoke the helper link; submit results for approval |
| Helper (new, per tournament) | Check in entrants, run draws and bans, enter and confirm scores, move the queue. Cannot change setup, seeds, or the bracket structure, and cannot submit results |
| Public | Read-only live pages for tournaments that are not private; the demo |

### Helper link

- The organizer shows a QR code or copies a link. Opening it asks for a name, then goes straight to the helper view.
- Each person who joins appears in a list with their name and last activity, so every change has a name behind it. The name is self-reported, not verified.
- Anyone holding the link can join, so the organizer can remove one helper, or replace the link, which signs out every helper.
- The link works for that tournament only, and stops working when results are submitted or the tournament is deleted. If an admin sends the results back, the organizer shares a new link.
- The helper link and the public live link look clearly different, and the helper QR code never appears on public, TV or stream views.

## The page

Route: `/run/:tournamentId`, with `/run` listing the organizer's tournaments. A stepper shows each stage; earlier stages stay reachable.

### Feature guide

An info button in the page header opens a dialog that describes what the runner can do. It is available on every stage, in both the real runner and the demo.

- Features are grouped by stage, with one or two plain sentences each. The dialog opens at the group for the current stage.
- In the demo, features that need the server carry a "Live app only" label. The real runner shows the same list without labels.
- It lists only features that have been built, so it grows with each build step.
- It opens by itself on a visitor's first demo. In the real runner it opens only from the button.

### 1. Setup

- Name, date, location, description, visibility (public or private until started).
- Phases, in order. Each has a format, its settings, and how many advance.
- Round rules, set as a phase default with overrides per round:
  - songs per match (best of 1, 3, 5, 7, or a fixed count for heats)
  - song picking method, difficulty modes and level range
  - number of charts drawn; protects, vetoes and pocket picks per player; the order they happen in
- Cabinets: name, and whether each is on stream.
- Copy settings from a previous tournament: phases, round rules and cabinets, not entrants or results.

### 2. Entrants

- Add by start.gg event URL, by search of existing players, by pasted list, or as a new name.
- Re-importing from start.gg adds new signups and never removes or overwrites entrants edited here.
- Each entrant can link to an existing player record and to an SMX account. The page suggests exact name matches and flags anything ambiguous; it never guesses silently.
- An entrant without an SMX account is allowed. They need manual scores and manual seeding.
- Check-in list with counts. "Drop everyone not checked in" asks for confirmation and lists the names.

### 3. Seeding

1. Pick a starting order: a StatManiaX leaderboard (Beginner, Easy, Hard, Wild, Dual, Full or Total), this site's ratings, or blank.
2. The page fetches ranks for linked entrants and shows the source and fetch time.
3. Unranked entrants go to the bottom in signup order, clearly marked.
4. The organizer drags to reorder or types a seed number. Moved entrants are marked.
5. Re-fetching asks whether to keep manual changes.
6. "Generate bracket" saves the seeds as a snapshot. Later leaderboard changes have no effect.

After the first match starts, changing seeds requires resetting that phase.

### 4. Bracket

Common rules: byes go to top seeds; a late entrant can be added only while an unplayed bye or pool place exists; every advancement is computed from match results, never edited directly.

| Format | Behavior |
|---|---|
| Single elimination | Standard seed placement; optional third-place match |
| Double elimination | Losers bracket ordered to delay rematches; grand final reset on by default |
| Round robin | Snake seeding into pools; ranked by match wins, then head-to-head, song difference, total score |
| Swiss | Paired by record, no rematches while avoidable; odd player gets one bye at most; ranked by match wins, then opponents' win rate, song difference |
| Heats: points | Each song awards a configurable scale, e.g. 7-5-4-3; top N advance; total score breaks ties |
| Heats: gauntlet | Lowest score on each song is out until N remain |
| Heats: losers bracket | As points, but non-advancing players drop to losers heats; a second failure eliminates |

Ties that these rules leave unresolved are flagged for a tiebreaker song. The software does not pick a winner.

### 5. Match

One screen, usable on a phone or tablet:

1. **Players:** who is playing, seeds, cabinet, and pad side.
2. **Songs:** draw charts, then step through protects, vetoes and pocket picks in the configured order, or choose charts freely within the round's limits. Redrawing is allowed and recorded. Protecting a song only stops it from being vetoed: pocket picks are played first, then protected songs, then the rest in draw order, up to the length of the match.
3. **Scores:** one row per song, one cell per player. Suggested scores appear in place and need a tap to confirm.
4. **Result:** running tally; the match ends as soon as it is decided. Confirming the result advances the bracket.

1v1 scoring: the higher score takes the song. A tied song counts for neither player. If all songs are played and the match is level, a tiebreaker song is drawn from the same pool.

A no-show or disqualification records a walkover: the opponent advances and no songs are saved. Players can be disqualified from one match or the whole tournament.

**Corrections:** any result can be reopened. If later matches depend on it, the page lists them and requires confirmation before resetting them. Every change is logged with who and when.

### 6. Floor

- Matches become "ready" when all players are known. The queue orders them by round, and the organizer can drag to reorder.
- Assign a ready match to a cabinet; it moves through *ready*, *called*, *playing*, *done*.
- Warns if a player is already playing or called elsewhere.
- Shows waiting time per match, and an estimated finish based on the average match length so far.

### 7. Submit and publish

- Review screen: placements, unlinked entrants, missing scores and walkovers.
- For each unlinked entrant, choose an existing player or mark them as new. New players are created only on approval.
- **Submit** locks the tournament and adds it to an approval list in the admin panel. The organizer can withdraw it while it waits.
- The admin sees the same review screen and either approves, or sends it back with a note. Admins get a count of waiting tournaments in the app; there is no email.
- Until approval nothing reaches the permanent database, player pages or ratings. The public live page keeps showing the result, marked "unofficial".
- Someone who is both the organizer and an admin can approve their own tournament.
- Approval publishes. Publishing is one database transaction that creates the event, entrants with seed and placement, matches, songs and scores, then rebuilds ratings.
- Publishing twice must not duplicate anything. "Reopen", for admins only, removes the published event after confirmation, rebuilds ratings, then returns the tournament to editable.
- Walkovers are kept in the tournament record but not published as matches, so they never affect ratings.
- Heats are published but do not affect ratings, because ratings count only 1v1 matches today.

## Public views

| View | Route | Content |
|---|---|---|
| Live page | `/live/:slug` | Bracket or standings, queue, current matches, results; works on phones; find a player by name |
| TV | `/live/:slug/tv` | Full screen, no controls; rotates bracket, queue and now playing |
| Stream overlay | `/live/:slug/overlay?cabinet=…` | Transparent background for OBS; players, drawn songs with bans, scores for that cabinet |

Only confirmed scores are public; suggestions stay on staff screens. All views show "last updated" and a clear notice if the lead device is offline.

## Demo mode

Route: `/run/demo`, public, no login. It lets organizers try the runner before they have an account. The link is shared directly; the site's navigation does not show it.

The demo uses the same pages, feature guide and rules engine as the real runner. It differs only in where the tournament is stored: in the visitor's browser, never on the server. It survives a reload. It reads the public song and chart catalog, and makes no write requests.

- A banner on every stage says that this is a demo and nothing is saved to the site.
- The visitor picks a starting point: empty, ready to start, or partway through the bracket. Sample players have made-up names.
- "Fill in scores" plays out a match or a round, so a visitor can reach the end quickly. It does not exist in the real runner.
- "Start over" clears the demo after confirmation.

| Area | In the demo | Live app only |
|---|---|---|
| Setup | Phases, round rules, cabinets | Copying settings from a past tournament |
| Entrants | Typed or pasted names, check-in | start.gg import, linking player records and SMX accounts |
| Seeding | Manual order | StatManiaX leaderboards, this site's ratings |
| Bracket | Every built format, corrections, disqualifications | None |
| Match | Draws, protect/veto/pocket pick, manual scores | Score suggestions |
| Floor | Cabinet assignment, queue, estimated finish | None |
| Helpers | None | Helper link and QR code |
| Audience | None | Live page, TV view, stream overlay |
| Results | Review screen | Submitting for approval, publishing, rating changes |
| Devices | One browser | Lead device, syncing between devices |

A live-only control stays visible but disabled, with the same "Live app only" label as the feature guide. Both read from one shared feature list, so they cannot disagree.

## Offline behavior

- The lead device stores the tournament, chart catalog and app itself, so a reload works with no internet.
- Offline, the lead can do everything except fetch (start.gg, leaderboards, score suggestions), add or remove helpers, or submit results.
- The lead checks in with the server every 10 seconds. After 30 seconds of silence, helper editing pauses.
- On reconnect, the lead's changes upload in order. If a helper's change was accepted in that 30-second gap and conflicts, the lead sees both and chooses.
- An organizer can take over as lead from another device, for example if the first one dies. Changes that never uploaded from the old device are then offered for review, not applied automatically.
- A visible indicator always shows: synced, offline with N unsent changes, or view-only.

## Technical design

### Shared rules engine

Bracket and match rules live in one dependency-free JavaScript package in the workspace, `tourney-engine/`, used by both the Angular page and the API. The lead device needs the rules offline and the server needs them to check changes; two copies would drift. It is a pure function: current state plus a command gives a new state or an error. Random draws are stored as results in the command, so replaying a command gives the same charts.

### Data

New tables, separate from the permanent results until publishing:

- `tournament`: owner, name, status, public slug, start.gg event ID, published `event_id`, `state` (JSON), `revision`, lead device and last check-in.
- `tournament_command`: tournament, revision, client-generated ID (unique), user or helper, device, command (JSON), time. Provides history, safe retries and offline sync.
- `tournament_helper`: tournament, display name, hashed session token, last activity, revoked time.

`tournament` also holds the helper-link token (readable by the owner only, so the QR code can be shown again) and the submission: status (*draft*, *running*, *submitted*, *published*), submitted and approved by and when, and the admin's note.

`user.role` gains the value `organizer`. `player` gains a nullable SMX account ID, so an account is linked once and reused at every event. One ID is enough: StatManiaX and smx.573.no used the same ID for all six players compared on 2026-12-22.

Published events use the existing `external_source` / `external_id` columns, and matches use `match_external_source`. Those unique keys prevent duplicate publishing.

### API

Under `/api/tournament`:

- list, create, read, delete
- `POST /:id/commands`: apply commands on top of a known revision; a stale revision returns 409 with the missed commands
- `POST /:id/lead`: claim or renew the lead
- `GET /:id/score-suggestions`
- `POST /:id/seed-ranks`: fetch leaderboard ranks
- `POST /:id/submit`, `POST /:id/withdraw`
- `POST /:id/approve`, `POST /:id/send-back`, `POST /:id/reopen`: admin only
- `POST /join`: exchange a helper-link token and name for a helper session; rate limited
- `POST /:id/helper-link`: create or replace; list and remove helpers
- `GET /live/:slug` and `GET /live/:slug/stream`: public, filtered state

Every write checks on the server that the caller is an admin, that tournament's owner, or a helper with an active session for it. The demo calls none of these routes, so it needs no exception to these checks. Helper sessions are accepted only by the tournament routes, and only for the commands helpers are allowed. The link token goes in the URL fragment (`/join#…`) so it stays out of server request logs.

### Live updates

Server-sent events, with polling as the fallback. This needs no new dependency. It assumes one web process; running several would need a shared channel.

### Leaderboard seeding

`GET https://statmaniax.com/api/users/:id` returns a player's rank for every mode as JSON (`rank_wild`, `rank_dual`, and so on; `rank` is Total). Fetch it once per linked entrant, a few at a time. A rank of 0 means unranked, so it must sort last, not first. The full ranking page is about 6 MB of HTML and is not needed.

### Score suggestions

The server polls smx.573.no only while a match is *playing*. It looks for plays by that match's linked players, on that match's charts, since the match was called, at 100% speed or faster. Results are shared across viewers so several open screens cause one request.

- If a player has several matching plays, all are listed and none is preselected.
- If the service is slow or down, manual entry is unaffected.

In a spot check on 2026-12-22, new plays appeared within about 35 seconds of being recorded there. That was a handful of plays, not a load test.

### Retention

Tournaments are never deleted automatically, whether draft, running or submitted. A submitted one waits for an admin for as long as it takes. An organizer can delete their own unpublished tournament after confirmation. Published tournaments keep their bracket and settings, so they can still be viewed and copied.

### Reused from this repo

| Need | Existing code |
|---|---|
| Rating-based seeds | `ratingService.generateSeeding` |
| Ratings after publishing | `ratingService.rebuildRatings` |
| start.gg entrants | `startGgImportQueries` (the entrants query exists) |
| Player name matching | `playerResolver` |
| Chart matching | `chartResolver` |
| Song winner and win-loss counts | `matchScoring`; move shared rules into the engine rather than copying |
| SMX account search | `statmaniaxClient.searchUsers`, `resolveUser` |
| Leaderboard ranks | `statmaniaxClient.getUserById`, extended to keep the rank fields it currently discards |
| Feature guide dialog | Follow `ScoutHelpDialogComponent` and `RatingsHelpDialogComponent` |
| Demo storage | Follow `SeedGeneratorStorageService`, which keeps a versioned copy in the browser |
| Score fetching | `smx573Client`, which needs a new "by player and chart" query |

### Related work, tracked separately

**Forgot my password.** Accounts stay admin-created, but organizers will need to recover them without an admin. The app sends no email today, so this needs a mail provider plus single-use, expiring reset links. The runner does not depend on it.

### Existing issues this depends on

- `AuthService.autoAuthUser` does not restore `isAdmin` after a page reload. The organizer role would hit the same problem, so fix it as part of the role work.
- The local `song_x_chart` table has no official SMX chart ID. Matching plays needs a mapping by title, artist and difficulty, with unmatched charts reported.
- The API has no automated tests. The engine should have them from the start.

## Acceptance checks

1. A 13-player double elimination runs from entrants to published results, including a grand final reset, with correct byes and placements.
2. Pools of 4 feeding an 8-player bracket advance the right players, including a three-way tie.
3. Each heat rule and a 5-round Swiss with an odd number of players complete correctly.
4. With the network off, the lead reloads the page, finishes three matches and reconnects; the server ends up identical, with no duplicates.
5. A helper cannot edit while the lead is offline, and cannot edit another organizer's tournament through the API.
6. Correcting an early result resets exactly the dependent matches, after a warning.
7. A warm-up play before the match was called is never suggested, and no suggestion counts until confirmed.
8. An organizer cannot publish, including through the API. Submitting changes no ratings; approving does. Approving twice creates one event. Walkovers do not change ratings.
9. A helper joins by QR code without an account, is limited to helper actions on that one tournament, and loses access when removed or when the link is replaced.
10. No tournament is ever deleted automatically, including one waiting for approval.
11. A tournament with no start.gg event and no linked accounts can be completed by hand.
12. A signed-out visitor takes a demo from the sample tournament to the review screen, on a phone and on a laptop, without the browser sending a single write request. A reload keeps their progress.
13. The feature guide opens on every stage in both modes. In the demo, its "Live app only" labels match the disabled controls; the real runner shows none.

## Build order

Each step is usable on its own.

1. Rules engine with tests; single/double elimination first.
2. Organizer role, tournament storage, setup, entrants, manual and rating-based seeding, feature guide.
3. Match screen with manual scores, song picking, corrections, submission and admin approval. *First version that can run a real event, online only.*
4. Helper link and QR code, public live page, cabinet queue.
5. Offline lead device.
6. Pools, Swiss, then heats.
7. Leaderboard seeding and score suggestions.
8. TV and stream views.

Demo mode ([#87](https://github.com/MrKevinJLoftus/smx-tourney-db/issues/87)) can follow step 3 and does not depend on the later steps. The page must therefore load and save through one storage interface from step 2, with a server version and, later, a browser version.

The command log in step 2 must be designed for offline use even though offline arrives in step 5; adding it later would mean rewriting storage.

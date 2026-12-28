# tourney-engine

Bracket and match rules for the tournament runner, shared by the API and the Angular UI. No dependencies and no I/O. See the [spec](../docs/specs/tournament-runner.md).

```js
const { createTournament, applyCommand, getPhase, drawCharts } = require('tourney-engine');

const result = applyCommand(state, { type: 'confirmResult', phaseId: 'main', matchKey: 'W1-1' });
if (result.ok) save(result.state);
else show(result.error.message);
```

- **State** is plain JSON holding only what people entered: entrants, seeds, songs, scores and confirmed results. Who plays whom is always worked out from those by `getPhase`.
- **Commands** are listed in [`src/index.d.ts`](src/index.d.ts). The same state and command always give the same result. For random draws, call `drawCharts` first and put the charts in the command.
- **Song draws:** `drawSongs` starts a draw, then `songAction` records each protect, veto and pocket pick (or a pass). `match.draft.next` says what is due. `setSongs` chooses songs by hand instead.
- **Resets:** a command that would discard later matches fails with `RESETS_NOT_CONFIRMED` and lists them. Send it again with that list as `resets` to go ahead.
- **Match keys** are `W2-1` (winners round 2, match 1), `L…` (losers), `F1-1` (grand final), `F2-1` (its reset) and `T1-1` (third place).

Run the tests with `npm test -w tourney-engine` from the repository root.

/**
 * Saves weekly challenge results for the all-time leaderboard.
 *
 *   node -r dotenv/config scripts/finalize-weekly-challenge.js
 *       Saves every ended week since WEEKLY_CHALLENGE_LAUNCH_WEEK that isn't saved yet.
 *   node -r dotenv/config scripts/finalize-weekly-challenge.js --week 2026-11-02 [--replace]
 *       Saves one week; --replace deletes and re-saves it if it was saved already.
 *   node -r dotenv/config scripts/finalize-weekly-challenge.js --all
 *       Recalculates every ended week since launch, replacing saved results. A week whose charts
 *       no longer match the saved ones (e.g. wrong WEEKLY_CHALLENGE_SALT) is left untouched, and
 *       the script exits with 1.
 */

const history = require('../services/weeklyChallengeHistory');

function parseArgs(argv) {
  const args = { week: null, replace: false, all: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--week') args.week = argv[++i] || null;
    else if (argv[i] === '--replace') args.replace = true;
    else if (argv[i] === '--all') args.all = true;
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  if (args.all && (args.week || args.replace)) throw new Error('--all cannot be combined with other options.');
  if (args.replace && !args.week) throw new Error('--replace needs --week.');
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!history.launchWeek()) {
    throw new Error('Set WEEKLY_CHALLENGE_LAUNCH_WEEK (a Monday, YYYY-MM-DD) first.');
  }

  let results;
  if (args.all) results = await history.refinalizeAllWeeks();
  else if (args.week) results = [await history.finalizeWeek(args.week, { replace: args.replace })];
  else results = await history.finalizeDueWeeks();

  if (!results.length) {
    console.log(args.all ? 'No week has ended yet.' : 'Nothing to save: every ended week is already saved.');
  }
  for (const r of results) console.log(`${r.weekKey}: ${r.status} (${r.rows} rows)`);

  if (results.some((r) => r.status === 'charts-differ')) {
    console.error(
      'Weeks marked charts-differ were not changed: they no longer draw their saved charts. ' +
        'Check WEEKLY_CHALLENGE_SALT and WEEKLY_CHALLENGE_TZ, then run scripts/verify-weekly-challenge-draw.js.'
    );
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

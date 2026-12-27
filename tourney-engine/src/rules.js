const { fail } = require('./errors');

const DIFFICULTIES = ['Beginner', 'Easy', 'Hard', 'Wild', 'Dual', 'Full'];
const SONG_ACTIONS = ['protect', 'veto', 'pocketPick'];

/** Used for anything a phase leaves out. */
const DEFAULT_RULES = {
  bestOf: 3,
  songPicking: 'draw',
  difficulties: ['Wild'],
  levelMin: 1,
  levelMax: 30,
  drawCount: 5,
  protects: 0,
  vetoes: 1,
  pocketPicks: 0,
  actionOrder: SONG_ACTIONS,
};

const LABELS = {
  bestOf: 'Best of',
  levelMin: 'Lowest level',
  levelMax: 'Highest level',
  drawCount: 'Charts drawn',
  protects: 'Protects',
  vetoes: 'Vetoes',
  pocketPicks: 'Pocket picks',
};

function requireWhole(rules, key, min, max) {
  const value = rules[key];
  if (!Number.isInteger(value) || value < min || value > max) {
    fail('INVALID_COMMAND', `${LABELS[key]} must be a whole number from ${min} to ${max}.`);
  }
}

function isPermutation(values, all) {
  return Array.isArray(values) && values.length === all.length && all.every((v) => values.includes(v));
}

/**
 * Fills in and checks the rules for one round. `changes` wins over `base`.
 * Protects, vetoes and pocket picks are counts per player.
 */
function parseRules(changes, base = DEFAULT_RULES) {
  if (changes !== undefined && (!changes || typeof changes !== 'object' || Array.isArray(changes))) {
    fail('INVALID_COMMAND', 'Rules must be an object.');
  }
  const unknown = Object.keys(changes || {}).find((key) => !Object.hasOwn(DEFAULT_RULES, key));
  if (unknown) fail('INVALID_COMMAND', `Unknown rule "${unknown}".`);

  const rules = { ...base, ...changes };
  requireWhole(rules, 'bestOf', 1, 15);
  if (rules.bestOf % 2 === 0) fail('INVALID_COMMAND', 'Best of must be an odd number.');
  if (!['draw', 'free'].includes(rules.songPicking)) fail('INVALID_COMMAND', 'songPicking must be "draw" or "free".');

  const { difficulties } = rules;
  if (!Array.isArray(difficulties) || !difficulties.length || new Set(difficulties).size !== difficulties.length
    || !difficulties.every((d) => DIFFICULTIES.includes(d))) {
    fail('INVALID_COMMAND', 'Choose at least one difficulty.');
  }
  requireWhole(rules, 'levelMin', 1, 30);
  requireWhole(rules, 'levelMax', 1, 30);
  if (rules.levelMin > rules.levelMax) fail('INVALID_COMMAND', 'The lowest level is above the highest.');

  requireWhole(rules, 'drawCount', 1, 30);
  for (const key of ['protects', 'vetoes', 'pocketPicks']) requireWhole(rules, key, 0, 5);
  if (!isPermutation(rules.actionOrder, SONG_ACTIONS)) {
    fail('INVALID_COMMAND', `actionOrder must list ${SONG_ACTIONS.join(', ')} once each.`);
  }
  if (rules.songPicking === 'draw') {
    const left = rules.drawCount - 2 * rules.vetoes;
    if (left < rules.bestOf) {
      fail('INVALID_COMMAND', `Drawing ${rules.drawCount} charts leaves ${Math.max(left, 0)} after vetoes, but best of ${rules.bestOf} needs ${rules.bestOf}.`);
    }
    if (2 * rules.pocketPicks > rules.bestOf) {
      fail('INVALID_COMMAND', `Pocket picks from both players do not fit in a best of ${rules.bestOf}.`);
    }
    if (2 * (rules.protects + rules.vetoes) > rules.drawCount) {
      fail('INVALID_COMMAND', `Drawing ${rules.drawCount} charts is not enough for every protect and veto.`);
    }
  }
  return rules;
}

/** Whether a chart can be played in a round. "Hard+" counts as Hard. */
function isAllowedChart(rules, chart) {
  return rules.difficulties.includes(chart.mode.replace(/\+$/, ''))
    && chart.level >= rules.levelMin && chart.level <= rules.levelMax;
}

module.exports = { isAllowedChart, DIFFICULTIES, SONG_ACTIONS, DEFAULT_RULES, parseRules };

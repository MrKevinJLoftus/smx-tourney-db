/** Turns a random draw plus protects, vetoes and pocket picks into the songs a match plays. */

const COUNT_RULES = { protect: 'protects', veto: 'vetoes', pocketPick: 'pocketPicks' };

/**
 * The action to take now and how many each player has left, or null when the draft is done.
 * Either player can go first; events differ on that, so it is left to them.
 */
function nextAction(draft, players, rules) {
  for (const action of rules.actionOrder) {
    const left = players.map(
      (id) => rules[COUNT_RULES[action]] - draft.actions.filter((a) => a.action === action && a.entrantId === id).length
    );
    if (left.some((n) => n > 0)) {
      return { action, left: { [players[0]]: left[0], [players[1]]: left[1] } };
    }
  }
  return null;
}

function songsOf(draft, action) {
  return draft.actions.filter((a) => a.action === action && a.song).map((a) => a.song.id);
}

/**
 * Songs to play once the draft is done: pocket picks, then protected songs, then the rest in the
 * order they were drawn, up to the length of the match. Protecting only stops a veto, so when the
 * match is too short a protected song is not played.
 */
function draftedSongs(draft, rules) {
  const picks = draft.actions.filter((a) => a.action === 'pocketPick' && a.song).map((a) => a.song);
  const isProtected = new Set(songsOf(draft, 'protect'));
  const vetoed = new Set(songsOf(draft, 'veto'));
  const open = draft.charts.filter((s) => !vetoed.has(s.id));
  return [
    ...picks,
    ...open.filter((s) => isProtected.has(s.id)),
    ...open.filter((s) => !isProtected.has(s.id)),
  ].slice(0, rules.bestOf);
}

/** The draft as shown to people. */
function describeDraft(draft, players, rules) {
  const by = (action, songId) =>
    draft.actions.find((a) => a.action === action && a.song?.id === songId)?.entrantId ?? null;
  return {
    charts: draft.charts.map((s) => ({ ...s, protectedBy: by('protect', s.id), vetoedBy: by('veto', s.id) })),
    pocketPicks: draft.actions
      .filter((a) => a.action === 'pocketPick' && a.song)
      .map((a) => ({ ...a.song, entrantId: a.entrantId })),
    actionCount: draft.actions.length,
    next: nextAction(draft, players, rules),
    redraws: draft.redraws,
  };
}

module.exports = { nextAction, songsOf, draftedSongs, describeDraft };

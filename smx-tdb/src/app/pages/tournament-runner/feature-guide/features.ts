export type Stage = 'setup' | 'entrants' | 'seeding' | 'bracket' | 'results';

export const STAGES: { id: Stage; label: string }[] = [
  { id: 'setup', label: 'Setup' },
  { id: 'entrants', label: 'Entrants' },
  { id: 'seeding', label: 'Seeding' },
  { id: 'bracket', label: 'Bracket' },
  { id: 'results', label: 'Results' },
];

/** What the runner can do, for the feature guide. List only features that are built. */
export const FEATURES: { stage: Stage; title: string; description: string }[] = [
  {
    stage: 'setup',
    title: 'Phases',
    description: 'Play one bracket, or chain several so the top players of one move on to the next. Single and double elimination are available.',
  },
  {
    stage: 'setup',
    title: 'Round rules',
    description: 'Choose the match length, how songs are picked, difficulties, levels, and protects, vetoes and pocket picks. Any round can differ, such as a longer final.',
  },
  { stage: 'setup', title: 'Cabinets', description: 'List the cabinets at the venue and mark which ones are on stream.' },
  {
    stage: 'setup',
    title: 'Copy settings',
    description: 'Reuse the phases, round rules and cabinets of another tournament. Entrants and results are not copied.',
  },
  {
    stage: 'entrants',
    title: 'Add entrants',
    description: 'Search for players already on this site, type new names, or paste a whole list.',
  },
  {
    stage: 'entrants',
    title: 'Import from start.gg',
    description: 'Bring in signups with an event link. Import again later to add new signups; your own changes are kept.',
  },
  {
    stage: 'entrants',
    title: 'Links',
    description: 'Connect entrants to their record on this site and to their SMX account. An SMX account is remembered for future events.',
  },
  { stage: 'entrants', title: 'Check-in', description: 'Tick people off as they arrive, then drop everyone who did not show up.' },
  {
    stage: 'seeding',
    title: 'Seed from ratings',
    description: 'Order linked players by their rating on this site. Players without a rating go to the bottom in signup order.',
  },
  { stage: 'seeding', title: 'Adjust by hand', description: 'Drag players or type a seed number. This works until the bracket is generated.' },
  {
    stage: 'bracket',
    title: 'Generate the bracket',
    description: 'Creates the bracket from the current seeds and gives byes to the top seeds. You can undo it to change entrants or seeds.',
  },
  {
    stage: 'bracket',
    title: 'Draw songs',
    description: 'Open a match to draw songs at random, then record protects, vetoes and pocket picks. You can draw again, or choose the songs by hand.',
  },
  {
    stage: 'bracket',
    title: 'Enter scores',
    description: 'Type each score and see who leads. The match ends as soon as it is decided, and confirming the result moves the winner on. A level match gets a tiebreaker song.',
  },
  {
    stage: 'bracket',
    title: 'Correct a result',
    description: 'Reopen any match to fix it. If later matches depend on it, they are listed first and reset only if you agree.',
  },
  {
    stage: 'bracket',
    title: 'Forfeits and disqualifications',
    description: 'Record a no-show for one match, or remove a player from the rest of the tournament. A disqualified player can be reinstated under Entrants.',
  },
  {
    stage: 'results',
    title: 'Submit for approval',
    description: 'Check the placements, link each player or mark them as new, then send the results to an admin. You can withdraw them while they wait.',
  },
  {
    stage: 'results',
    title: 'Publishing',
    description: 'When an admin approves, the event, matches and scores appear on this site and ratings are updated. Forfeits are not published as matches.',
  },
];

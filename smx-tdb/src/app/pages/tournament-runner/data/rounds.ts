import { Format } from 'tourney-engine';

/** Rounds that can have their own rules, before the size of the bracket is known. */
export function roundChoices(format: Format, thirdPlaceMatch: boolean): { key: string; label: string }[] {
  const start = [1, 2, 3, 4];
  if (format === 'singleElimination') {
    return [
      { key: 'W-1', label: 'Final' },
      ...(thirdPlaceMatch ? [{ key: 'T1', label: 'Third-place match' }] : []),
      { key: 'W-2', label: 'Semifinals' },
      { key: 'W-3', label: 'Quarterfinals' },
      ...start.map((n) => ({ key: `W${n}`, label: `Round ${n}` })),
    ];
  }
  return [
    { key: 'F1', label: 'Grand final' },
    { key: 'F2', label: 'Grand final reset' },
    { key: 'W-1', label: 'Winners final' },
    { key: 'W-2', label: 'Winners semifinals' },
    { key: 'L-1', label: 'Losers final' },
    { key: 'L-2', label: 'Losers semifinal' },
    ...start.map((n) => ({ key: `W${n}`, label: `Winners round ${n}` })),
    ...start.map((n) => ({ key: `L${n}`, label: `Losers round ${n}` })),
  ];
}

/** Name of a round in a bracket whose size is known. */
export function roundLabel(format: Format, bracket: string, round: number, lastRound: number): string {
  if (bracket === 'final') return round === 1 ? 'Grand final' : 'Grand final reset';
  if (bracket === 'third') return 'Third-place match';
  const fromEnd = lastRound - round + 1;
  const letter = bracket === 'winners' ? 'W' : 'L';
  const named = roundChoices(format, false).find((c) => c.key === `${letter}-${fromEnd}`);
  if (named) return named.label;
  if (format === 'singleElimination') return `Round ${round}`;
  return `${bracket === 'winners' ? 'Winners' : 'Losers'} round ${round}`;
}

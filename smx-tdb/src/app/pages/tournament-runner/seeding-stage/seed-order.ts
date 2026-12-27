/**
 * Puts entrants in a new order while those placed by hand keep their seed numbers.
 * @param order the new order of everyone
 * @param current the present seeds
 * @param pinned entrants placed by hand
 */
export function keepPlaced(order: string[], current: string[], pinned: string[]): string[] {
  const placed = new Set(pinned);
  const others = order.filter((id) => !placed.has(id));
  return current.map((id) => (placed.has(id) ? id : others.shift()!));
}

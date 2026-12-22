/**
 * Picks charts at random without repeats. Call this when creating a command, never while applying
 * one: the drawn charts go in the command, so replaying it gives the same songs.
 * @template T
 * @param {T[]} pool
 * @param {number} count
 * @param {() => number} [random] returns a number in [0, 1)
 * @returns {T[]}
 */
function drawCharts(pool, count, random = Math.random) {
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError('count must be a positive whole number.');
  }
  if (pool.length < count) {
    throw new RangeError(`Cannot draw ${count} charts from a pool of ${pool.length}.`);
  }
  const rest = [...pool];
  return Array.from({ length: count }, () => rest.splice(Math.floor(random() * rest.length), 1)[0]);
}

module.exports = { drawCharts };

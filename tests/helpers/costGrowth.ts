/**
 * How much more a piece of work costs on four times the input, measured so a
 * loaded machine cannot change the answer much: each size is run several
 * times and only its fastest run counts, and the two sizes take turns.
 *
 * `prepare(size)` builds the input outside the clock and returns the work.
 * Linear work answers about 4 (less with a fixed cost), quadratic about 16.
 */
export function costGrowth(prepare: (size: number) => () => unknown, size: number): number {
  const small = prepare(size);
  const large = prepare(size * 4);
  const fastest = { small: Infinity, large: Infinity };
  const time = (work: () => unknown): number => {
    const started = performance.now();
    work();
    return performance.now() - started;
  };
  for (let round = 0; round < 5; round += 1) {
    fastest.small = Math.min(fastest.small, time(small));
    fastest.large = Math.min(fastest.large, time(large));
  }
  // A clock that cannot see the small run says nothing about growth.
  return fastest.large / Math.max(fastest.small, 0.05);
}

export const HOUR = 3_600_000;
export const LIMIT = 2 ** 24;

/** Select the next contiguous slice, stopping before the 24-bit trace counter wraps. */
export function nextSlice(offset: number, completed: number, remaining: number, rehearsal: boolean) {
  if (completed >= LIMIT || remaining <= 0) return undefined;
  const start = (offset + completed) % LIMIT;
  const count = Math.min(16, LIMIT - start, (rehearsal ? 6 : LIMIT) - completed);
  return count > 0 ? {start, count} : undefined;
}

export function timeLeft(cycle: number, elapsedMs: number, rehearsal: boolean) {
  const cutoff = rehearsal ? 120_000 : Math.min(cycle + 1, 8) * HOUR;
  return Math.max(0, cutoff - elapsedMs);
}

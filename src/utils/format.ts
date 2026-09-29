/**
 * Formats a number with standard commas deterministically across server and client,
 * avoiding React hydration locale mismatches.
 */
export function formatCount(num: number): string {
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}


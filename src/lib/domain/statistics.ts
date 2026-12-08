export function percentile(values: readonly number[], q: number): number | null {
  if (!values.length) return null;
  if (!Number.isFinite(q) || q < 0 || q > 1 || values.some((value) => !Number.isFinite(value))) {
    throw new RangeError("Percentile needs finite values and a fraction between zero and one");
  }
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  return sorted[lower] + (sorted[Math.ceil(position)] - sorted[lower]) * (position - lower);
}

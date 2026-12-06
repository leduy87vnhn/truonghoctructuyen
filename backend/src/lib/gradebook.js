export function computeWeightedAverage(items, scale, roundingDigits = 2) {
  let sum = 0;
  let totalWeight = 0;
  for (const item of items) {
    if (item.state !== 'SCORED' || item.score == null || item.max_score == null) continue;
    const max = Number(item.max_score);
    const weight = Number(item.weight);
    if (!(max > 0) || !(weight > 0)) continue;
    sum += (Number(item.score) / max) * Number(scale) * weight;
    totalWeight += weight;
  }
  return totalWeight ? Number((sum / totalWeight).toFixed(roundingDigits)) : null;
}

export function isWithinQuietHours(localMinutes, startMinutes, endMinutes) {
  if (startMinutes === endMinutes) return false;
  return startMinutes < endMinutes
    ? localMinutes >= startMinutes && localMinutes < endMinutes
    : localMinutes >= startMinutes || localMinutes < endMinutes;
}

export function retryDelayMinutes(attemptNo) {
  return [1, 5, 30][attemptNo - 1] ?? null;
}

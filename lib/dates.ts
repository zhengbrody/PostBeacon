/** Format the real calendar date for a launch-sequence day, given a launch date. */
export function scheduleDate(launchDate: string, day: number): string {
  if (!launchDate) return "";
  const base = new Date(launchDate + "T00:00:00");
  if (isNaN(base.getTime())) return "";
  base.setDate(base.getDate() + (day - 1)); // day 1 = launch day
  return base.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/**
 * A calendar date ("2027-02-01") as "Feb 1, 2027": the same words in every
 * locale and time zone, for one-line summaries. Unreadable input is returned
 * as typed rather than guessed at.
 */
export function shortCalendarDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

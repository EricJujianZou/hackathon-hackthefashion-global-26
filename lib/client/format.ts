// Dates shown in the Run header. The locale is fixed so the words do not
// change with the visitor's browser settings.

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

const TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

/** "20 December 2026, 15:42" in the visitor's time zone. */
export function runDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${DAY.format(date)}, ${TIME.format(date)}`;
}

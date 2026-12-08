const dayFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "America/Edmonton", day: "numeric", month: "long", year: "numeric",
});

export function formatWorkerDate(value) {
  const date = new Date(typeof value === "string" && value.length === 10 ? value + "T12:00:00Z" : value);
  return Number.isNaN(date.getTime()) ? "" : dayFormat.format(date);
}

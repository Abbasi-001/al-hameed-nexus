const FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Karachi",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hour12: false,
});

/** "2026-12-12 17:56 PKT": always an explicit zone so audit times are never mistaken for UTC. */
export function stampPkt(d: Date): string {
  const p = Object.fromEntries(FMT.formatToParts(d).map((x) => [x.type, x.value]));
  const hour = p.hour === "24" ? "00" : p.hour;
  return `${p.year}-${p.month}-${p.day} ${hour}:${p.minute} PKT`;
}

/** "2026-12-12" in Pakistan time (date-only values the user typed are stored at UTC midnight/end-of-day, so format them in UTC). */
export function dayPkt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Wall-clock times in the user's own time zone. Daily tasks ("07:30 every day") are stored as the
 * next UTC instant of that local time, recomputed each run, so daylight-saving shifts keep the
 * local time instead of drifting an hour.
 */
const DAY = 86400000;
export const DEFAULT_TZ = "Asia/Seoul";

const formats = new Map<string, Intl.DateTimeFormat>();
function format(tz: string) {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formats.set(tz, f);
  }
  return f;
}
/** A zone name Intl knows, else the default. */
export function zone(tz: string | undefined) {
  if (!tz) return DEFAULT_TZ;
  try {
    format(tz);
    return tz;
  } catch {
    return DEFAULT_TZ;
  }
}
/** Milliseconds the zone is ahead of UTC at instant `at`. */
export function offset(tz: string, at: number) {
  const p = Object.fromEntries(
    format(zone(tz))
      .formatToParts(at)
      .map((x) => [x.type, Number(x.value)]),
  );
  const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return local - Math.floor(at / 1000) * 1000;
}
/** The next instant after `now` at which the clock in `tz` reads `hhmm`. */
export function nextLocal(now: number, hhmm: string, tz: string | undefined) {
  const z = zone(tz);
  const [h, m] = hhmm.split(":").map(Number);
  const today = Math.floor((now + offset(z, now)) / DAY) * DAY;
  for (let day = today; ; day += DAY) {
    const wall = day + h * 3600000 + m * 60000;
    // Two passes settle the offset at the target instant (it differs from now's across a DST change).
    let at = wall - offset(z, wall - offset(z, now));
    at = wall - offset(z, at);
    if (at > now) return at;
  }
}
/** "07:30 KST" for Korea, otherwise the zone's own name. */
export function zoneLabel(tz: string | undefined) {
  const z = zone(tz);
  return z === "Asia/Seoul" ? "KST" : z;
}

export type Point = {
  lon: number;
  lat: number;
  full_name: string;
  patient_id?: number;
};
function metres(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
// Exact shortest open tour with fixed car and clinic endpoints, using a bit mask
// for the unvisited patients. Large groups must be split before running.
export function plan(start: Point, stops: Point[], end: Point) {
  if (stops.length > 12) throw new Error("Group too large");
  const points = [...stops, start, end];
  const costs = points.map((a) => points.map((b) => metres(a, b)));
  const cache = new Map<number, { distance: number; next: number }>();
  function visit(at: number, mask: number): { distance: number; next: number } {
    if (!mask)
      return { distance: costs[at][stops.length + 1], next: stops.length + 1 };
    const key = mask * points.length + at;
    const cached = cache.get(key);
    if (cached) return cached;
    let best = { distance: Infinity, next: -1 };
    for (let i = 0; i < stops.length; i++) {
      if (!(mask & (1 << i))) continue;
      const distance = costs[at][i] + visit(i, mask ^ (1 << i)).distance;
      if (distance < best.distance) best = { distance, next: i };
    }
    cache.set(key, best);
    return best;
  }
  let at = stops.length,
    mask = (1 << stops.length) - 1;
  const rows = [];
  while (at !== stops.length + 1) {
    const next = visit(at, mask).next;
    const a = points[at],
      b = points[next];
    rows.push({
      stop: mask ? rows.length + 1 : "Clinic",
      destination: b.full_name,
      patient_id: b.patient_id,
      metres: Math.round(costs[at][next]),
      path:
        "LINESTRING(" + a.lon + " " + a.lat + ", " + b.lon + " " + b.lat + ")",
    });
    if (mask) mask ^= 1 << next;
    at = next;
  }
  return rows;
}
